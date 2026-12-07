import type { FlowVector, VisionDetection, VisionDetectionKind, VisionFrameResult } from "./types";

export const VISION_W = 160;
export const VISION_H = 120;
const HFOV_RAD = 1.08; // ~62 deg typical Android rear camera horizontal FOV
const VFOV_RAD = 0.84; // ~48 deg typical vertical FOV

interface ActiveTrack {
  id: string;
  kind: VisionDetectionKind;
  label: string;
  confidence: number;
  bbox: { x: number; y: number; w: number; h: number };
  distanceM: number;
  bearingRad: number;
  hits: number;
  misses: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class ArVisionEngine {
  private prevGray = new Uint8Array(VISION_W * VISION_H);
  private currGray = new Uint8Array(VISION_W * VISION_H);
  private gx = new Int16Array(VISION_W * VISION_H);
  private gy = new Int16Array(VISION_W * VISION_H);
  private vertEnergy = new Float32Array(VISION_W);
  private hasPrev = false;
  private smoothedWidthM: number | null = null;
  private smoothedWallDistM: number | null = null;
  private tracks: ActiveTrack[] = [];
  private nextTrackSeq = 1;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private scratchCtx: CanvasRenderingContext2D | null = null;

  reset() {
    this.hasPrev = false;
    this.smoothedWidthM = null;
    this.smoothedWallDistM = null;
    this.tracks = [];
  }

  /** Capture a frame from a live HTMLVideoElement and run full CV/flow analysis. */
  processVideoFrame(
    video: HTMLVideoElement,
    pitchRad = 0,
    dtSec = 0.05,
    sensitivity = 0.65,
    cameraHeightM = 1.45
  ): VisionFrameResult | null {
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }
    if (!this.scratchCanvas && typeof document !== "undefined") {
      this.scratchCanvas = document.createElement("canvas");
      this.scratchCanvas.width = VISION_W;
      this.scratchCanvas.height = VISION_H;
      this.scratchCtx = this.scratchCanvas.getContext("2d", { willReadFrequently: true });
    }
    if (!this.scratchCtx) return null;

    this.scratchCtx.drawImage(video, 0, 0, VISION_W, VISION_H);
    const img = this.scratchCtx.getImageData(0, 0, VISION_W, VISION_H);
    return this.processRgbaBuffer(img.data, VISION_W, VISION_H, pitchRad, dtSec, sensitivity, cameraHeightM);
  }

  /** Process an RGBA buffer (any size, downsampled to 160x120 internally). */
  processRgbaBuffer(
    rgba: Uint8ClampedArray,
    srcW: number,
    srcH: number,
    pitchRad = 0,
    dtSec = 0.05,
    sensitivity = 0.65,
    cameraHeightM = 1.45
  ): VisionFrameResult {
    const startMs = typeof performance !== "undefined" ? performance.now() : Date.now();

    // Swap buffers
    this.prevGray.set(this.currGray);

    // Downsample RGBA -> 160x120 grayscale luminance
    for (let y = 0; y < VISION_H; y++) {
      const sy = Math.min(srcH - 1, Math.floor((y * srcH) / VISION_H));
      for (let x = 0; x < VISION_W; x++) {
        const sx = Math.min(srcW - 1, Math.floor((x * srcW) / VISION_W));
        const si = (sy * srcW + sx) * 4;
        // Fast BT.601 luma
        this.currGray[y * VISION_W + x] = (rgba[si] * 77 + rgba[si + 1] * 150 + rgba[si + 2] * 29) >> 8;
      }
    }

    return this.analyzeCurrGray(pitchRad, dtSec, sensitivity, cameraHeightM, startMs);
  }

  /** Directly analyze a 160x120 grayscale frame (useful for deterministic unit tests). */
  processGrayBuffer(
    gray: Uint8Array,
    pitchRad = 0,
    dtSec = 0.05,
    sensitivity = 0.65,
    cameraHeightM = 1.45
  ): VisionFrameResult {
    const startMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.prevGray.set(this.currGray);
    this.currGray.set(gray.subarray(0, VISION_W * VISION_H));
    return this.analyzeCurrGray(pitchRad, dtSec, sensitivity, cameraHeightM, startMs);
  }

  private analyzeCurrGray(
    pitchRad: number,
    dtSec: number,
    sensitivity: number,
    cameraHeightM: number,
    startMs: number
  ): VisionFrameResult {
    this.computeSobel();

    const { flowVectors, deltaYawRad, forwardSpeedMps } = this.hasPrev
      ? this.computeOpticalFlow(dtSec)
      : { flowVectors: [], deltaYawRad: 0, forwardSpeedMps: 0 };

    this.hasPrev = true;

    // Horizon line shifts dynamically with camera pitch so angled camera views stay accurate
    const horizonY = Math.round(clamp(VISION_H * (0.48 + pitchRad * 0.55), 18, VISION_H - 32));
    const { widthM, vanishingPoint } = this.estimateCorridorGeometry(horizonY);
    const { wallDistanceM, baseboardYNorm } = this.estimateWallBaseboard(horizonY, pitchRad, cameraHeightM);

    const rawDetections = this.detectStructures(horizonY, sensitivity);
    const tracked = this.updateTracks(rawDetections, deltaYawRad);

    const endMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    return {
      detections: tracked,
      flowVectors,
      deltaYawRad,
      forwardSpeedMps,
      estimatedCorridorWidthM: widthM,
      wallDistanceM,
      baseboardYNorm,
      vanishingPoint,
      processTimeMs: Math.round((endMs - startMs) * 100) / 100,
    };
  }

  private computeSobel() {
    const g = this.currGray;
    for (let y = 1; y < VISION_H - 1; y++) {
      const row = y * VISION_W;
      for (let x = 1; x < VISION_W - 1; x++) {
        const i = row + x;
        const tl = g[i - VISION_W - 1], t = g[i - VISION_W], tr = g[i - VISION_W + 1];
        const l = g[i - 1], r = g[i + 1];
        const bl = g[i + VISION_W - 1], b = g[i + VISION_W], br = g[i + VISION_W + 1];
        this.gx[i] = -tl - 2 * l - bl + tr + 2 * r + br;
        this.gy[i] = -tl - 2 * t - tr + bl + 2 * b + br;
      }
    }
  }

  private computeOpticalFlow(dtSec: number): {
    flowVectors: FlowVector[];
    deltaYawRad: number;
    forwardSpeedMps: number;
  } {
    const flowVectors: FlowVector[] = [];
    const dxs: number[] = [];
    const radialTerms: number[] = [];
    const patchHalf = 3;
    const searchR = 6;
    const cols = 6;
    const rows = 4;
    const stepX = Math.floor((VISION_W - 32) / cols);
    const stepY = Math.floor((VISION_H - 28) / rows);
    const cx = VISION_W / 2;
    const cy = VISION_H / 2;

    for (let r = 0; r < rows; r++) {
      const py = 16 + r * stepY;
      for (let c = 0; c < cols; c++) {
        const px = 16 + c * stepX;

        // Require textured corner/edge patch so flat walls don't pollute flow
        let edgeSum = 0;
        for (let dy = -patchHalf; dy <= patchHalf; dy++) {
          for (let dx = -patchHalf; dx <= patchHalf; dx++) {
            const idx = (py + dy) * VISION_W + (px + dx);
            edgeSum += Math.abs(this.gx[idx]) + Math.abs(this.gy[idx]);
          }
        }
        if (edgeSum < 380) continue;

        let bestDx = 0;
        let bestDy = 0;
        let bestSad = Infinity;
        let zeroSad = 0;

        for (let sy = -searchR; sy <= searchR; sy += 2) {
          for (let sx = -searchR; sx <= searchR; sx += 1) {
            let sad = 0;
            for (let dy = -patchHalf; dy <= patchHalf; dy += 2) {
              const prevRow = (py + dy) * VISION_W;
              const currRow = (py + dy + sy) * VISION_W;
              for (let dx = -patchHalf; dx <= patchHalf; dx += 2) {
                sad += Math.abs(this.prevGray[prevRow + px + dx] - this.currGray[currRow + px + dx + sx]);
              }
            }
            if (sx === 0 && sy === 0) zeroSad = sad;
            if (sad < bestSad) {
              bestSad = sad;
              bestDx = sx;
              bestDy = sy;
            }
          }
        }

        // Only accept confident match improvement over zero shift if moving
        if (bestSad < 900 && (bestDx !== 0 || bestDy !== 0 ? bestSad <= zeroSad * 0.92 : true)) {
          dxs.push(bestDx);
          const rx = px - cx;
          const ry = py - cy;
          const r2 = rx * rx + ry * ry;
          if (r2 > 225) {
            radialTerms.push((rx * bestDx + ry * bestDy) / r2);
          }
          flowVectors.push({
            x: px / VISION_W,
            y: py / VISION_H,
            dx: bestDx / VISION_W,
            dy: bestDy / VISION_H,
          });
        }
      }
    }

    if (dxs.length < 3) {
      return { flowVectors, deltaYawRad: 0, forwardSpeedMps: 0 };
    }

    dxs.sort((a, b) => a - b);
    const medianDx = dxs[Math.floor(dxs.length / 2)];
    const deltaYawRad = Math.abs(medianDx) >= 1 ? -(medianDx / VISION_W) * HFOV_RAD : 0;

    let forwardSpeedMps = 0;
    if (radialTerms.length >= 4) {
      radialTerms.sort((a, b) => a - b);
      const medDiv = radialTerms[Math.floor(radialTerms.length / 2)];
      // Positive radial divergence (after subtracting global pan) indicates forward motion
      if (medDiv > 0.015 && Math.abs(medianDx) < 3) {
        const safeDt = Math.max(0.02, dtSec);
        forwardSpeedMps = clamp((medDiv * 0.45) / safeDt, 0, 2.2);
      }
    }

    return { flowVectors, deltaYawRad, forwardSpeedMps };
  }

  private estimateCorridorGeometry(horizonY: number): {
    widthM: number | null;
    vanishingPoint: { x: number; y: number } | null;
  } {
    const scanY = Math.min(VISION_H - 14, horizonY + 26);
    const cx = Math.floor(VISION_W / 2);

    // Sample floor reference brightness around bottom-center
    let floorSum = 0;
    let count = 0;
    for (let y = scanY; y < scanY + 6; y++) {
      for (let x = cx - 8; x <= cx + 8; x++) {
        floorSum += this.currGray[y * VISION_W + x];
        count++;
      }
    }
    const floorMean = floorSum / Math.max(1, count);

    let leftEdge = 6;
    for (let x = cx - 6; x >= 6; x--) {
      const idx = scanY * VISION_W + x;
      const edge = Math.abs(this.gx[idx]);
      const diff = Math.abs(this.currGray[idx] - floorMean);
      if (edge > 95 || diff > 38) {
        leftEdge = x;
        break;
      }
    }

    let rightEdge = VISION_W - 7;
    for (let x = cx + 6; x < VISION_W - 6; x++) {
      const idx = scanY * VISION_W + x;
      const edge = Math.abs(this.gx[idx]);
      const diff = Math.abs(this.currGray[idx] - floorMean);
      if (edge > 95 || diff > 38) {
        rightEdge = x;
        break;
      }
    }

    const spanNorm = (rightEdge - leftEdge) / VISION_W;
    if (spanNorm < 0.16) {
      return { widthM: this.smoothedWidthM, vanishingPoint: null };
    }

    const rawWidth = clamp(spanNorm * 4.4, 1.4, 5.4);
    this.smoothedWidthM =
      this.smoothedWidthM === null ? rawWidth : this.smoothedWidthM * 0.85 + rawWidth * 0.15;

    const vpX = ((leftEdge + rightEdge) / 2) / VISION_W;
    return {
      widthM: Math.round(this.smoothedWidthM * 10) / 10,
      vanishingPoint: { x: vpX, y: horizonY / VISION_H },
    };
  }

  /**
   * Detect the center floor-wall baseboard horizontal seam and estimate metric distance
   * using monocular ground-plane trigonometry: dist = cameraHeight / tan(downAngle).
   */
  private estimateWallBaseboard(
    horizonY: number,
    pitchRad: number,
    cameraHeightM: number
  ): { wallDistanceM: number | null; baseboardYNorm: number | null } {
    const yStart = Math.max(18, horizonY - 8);
    const yEnd = Math.min(VISION_H - 8, horizonY + 46);
    const xStart = Math.floor(VISION_W * 0.38);
    const xEnd = Math.floor(VISION_W * 0.62);
    const span = Math.max(1, xEnd - xStart);

    let bestY = -1;
    let bestScore = 0;

    for (let y = yStart; y <= yEnd; y++) {
      let rowGy = 0;
      for (let x = xStart; x < xEnd; x++) {
        rowGy += Math.abs(this.gy[y * VISION_W + x]);
      }
      const meanGy = rowGy / span;
      if (meanGy > bestScore) {
        bestScore = meanGy;
        bestY = y;
      }
    }

    if (bestY < 0 || bestScore < 24) {
      return { wallDistanceM: this.smoothedWallDistM, baseboardYNorm: null };
    }

    const baseboardYNorm = bestY / VISION_H;
    const pixelDownAngle = (baseboardYNorm - 0.5) * VFOV_RAD;
    const totalDownAngle = -pitchRad + pixelDownAngle;
    if (totalDownAngle < 0.06) {
      return { wallDistanceM: this.smoothedWallDistM, baseboardYNorm };
    }

    const rawDist = clamp(cameraHeightM / Math.tan(totalDownAngle), 0.7, 20.0);
    this.smoothedWallDistM =
      this.smoothedWallDistM === null ? rawDist : this.smoothedWallDistM * 0.7 + rawDist * 0.3;

    return {
      wallDistanceM: Math.round(this.smoothedWallDistM * 10) / 10,
      baseboardYNorm: Math.round(baseboardYNorm * 1000) / 1000,
    };
  }

  private detectStructures(horizonY: number, sensitivity: number): Omit<ActiveTrack, "id" | "hits" | "misses">[] {
    const yTop = Math.max(8, horizonY - 34);
    const yBot = Math.min(VISION_H - 10, horizonY + 32);
    const bandH = Math.max(12, yBot - yTop);

    // 1. Vertical edge column projection
    this.vertEnergy.fill(0);
    for (let x = 6; x < VISION_W - 6; x++) {
      let sum = 0;
      for (let y = yTop; y < yBot; y++) {
        sum += Math.abs(this.gx[y * VISION_W + x]);
      }
      this.vertEnergy[x] = sum / bandH;
    }

    // Threshold scales inversely with sensitivity (0.3..0.95)
    const peakThresh = 78 - sensitivity * 42; // ~38..65

    // 2. Non-max suppression to extract strong vertical seams (jambs / corners)
    const peaks: number[] = [];
    for (let x = 10; x < VISION_W - 10; x++) {
      const v = this.vertEnergy[x];
      if (v < peakThresh) continue;
      let isMax = true;
      for (let k = -5; k <= 5; k++) {
        if (k !== 0 && this.vertEnergy[x + k] > v) {
          isMax = false;
          break;
        }
      }
      if (isMax) peaks.push(x);
    }

    const candidates: Omit<ActiveTrack, "id" | "hits" | "misses">[] = [];
    const usedPeak = new Set<number>();

    // 3. Pair vertical jambs into Doors and Openings/Passages
    for (let i = 0; i < peaks.length; i++) {
      if (usedPeak.has(i)) continue;
      const xL = peaks[i];
      for (let j = i + 1; j < peaks.length; j++) {
        if (usedPeak.has(j)) continue;
        const xR = peaks[j];
        const pw = xR - xL;
        if (pw < 12) continue;
        if (pw > 56) break;

        // Do not pair across another strong vertical seam inside the opening
        const jambMin = Math.min(this.vertEnergy[xL], this.vertEnergy[xR]);
        let straddlesStrongSeam = false;
        for (let k = i + 1; k < j; k++) {
          if (this.vertEnergy[peaks[k]] > jambMin * 0.65) {
            straddlesStrongSeam = true;
            break;
          }
        }
        if (straddlesStrongSeam) continue;

        // Scan upper third of wall band for strongest horizontal lintel edge
        let bestLintel = 0;
        const lintelEnd = Math.min(yBot - 6, yTop + Math.floor(bandH * 0.35));
        for (let ly = Math.max(2, yTop - 3); ly <= lintelEnd; ly++) {
          let rowScore = 0;
          for (let x = xL + 2; x < xR - 2; x++) {
            rowScore += Math.abs(this.gy[ly * VISION_W + x]);
          }
          const meanRow = rowScore / Math.max(1, pw - 4);
          if (meanRow > bestLintel) bestLintel = meanRow;
        }

        // Compare interior luminance vs flanking wall luminance
        const midX = Math.floor((xL + xR) / 2);
        const midY = Math.floor((yTop + yBot) / 2);
        let inSum = 0;
        let inCount = 0;
        for (let y = midY - 6; y <= midY + 6; y += 2) {
          for (let x = xL + 3; x <= xR - 3; x += 2) {
            inSum += this.currGray[y * VISION_W + x];
            inCount++;
          }
        }
        const inLuma = inSum / Math.max(1, inCount);

        let flankSum = 0;
        let flankCount = 0;
        for (let y = midY - 6; y <= midY + 6; y += 2) {
          for (const fx of [Math.max(2, xL - 6), Math.min(VISION_W - 3, xR + 6)]) {
            flankSum += this.currGray[y * VISION_W + fx];
            flankCount++;
          }
        }
        const flankLuma = flankSum / Math.max(1, flankCount);
        const lumaShift = inLuma - flankLuma;

        // Door / opening needs either a clear lintel seam or strong brightness recess
        if (bestLintel < 16 && Math.abs(lumaShift) < 12) continue;

        const isOpening = lumaShift < -16; // darker recessed passage / open doorway
        const kind: VisionDetectionKind = isOpening ? "opening" : "door";
        const rawConf = clamp(
          (this.vertEnergy[xL] + this.vertEnergy[xR]) / 260 +
            Math.min(0.35, bestLintel / 140) +
            Math.min(0.25, Math.abs(lumaShift) / 90),
          0.35,
          0.98
        );

        if (rawConf < 0.9 - sensitivity * 0.45) continue;

        // Apparent width -> rough metric distance (~0.95m standard doorway)
        const appWidthRad = (pw / VISION_W) * HFOV_RAD;
        const distanceM = clamp(0.95 / Math.max(0.08, appWidthRad), 1.0, 9.0);
        const bearingRad = ((midX / VISION_W) - 0.5) * HFOV_RAD;

        candidates.push({
          kind,
          label: isOpening ? "OPENING" : "DOOR",
          confidence: Math.round(rawConf * 100) / 100,
          bbox: {
            x: xL / VISION_W,
            y: yTop / VISION_H,
            w: pw / VISION_W,
            h: bandH / VISION_H,
          },
          distanceM: Math.round(distanceM * 10) / 10,
          bearingRad,
        });

        usedPeak.add(i);
        usedPeak.add(j);
        break;
      }
    }

    // 4. Isolated strong vertical seams with brightness asymmetry -> Wall Corners
    for (let i = 0; i < peaks.length; i++) {
      if (usedPeak.has(i)) continue;
      const x = peaks[i];
      if (this.vertEnergy[x] < peakThresh * 1.2) continue;

      let leftMean = 0;
      let rightMean = 0;
      for (let y = yTop + 4; y < yBot - 4; y += 2) {
        leftMean += this.currGray[y * VISION_W + Math.max(2, x - 6)];
        rightMean += this.currGray[y * VISION_W + Math.min(VISION_W - 3, x + 6)];
      }
      const steps = Math.max(1, Math.floor((bandH - 8) / 2));
      const asym = Math.abs(leftMean - rightMean) / steps;
      if (asym < 12) continue;

      const bearingRad = ((x / VISION_W) - 0.5) * HFOV_RAD;
      const conf = clamp(this.vertEnergy[x] / 160 + asym / 110, 0.4, 0.95);
      candidates.push({
        kind: "corner",
        label: "CORNER",
        confidence: Math.round(conf * 100) / 100,
        bbox: {
          x: Math.max(0, (x - 5) / VISION_W),
          y: yTop / VISION_H,
          w: 10 / VISION_W,
          h: bandH / VISION_H,
        },
        distanceM: clamp(Math.round((3.6 - (this.vertEnergy[x] / 120)) * 10) / 10, 1.2, 6.5),
        bearingRad,
      });
    }

    return candidates;
  }

  /** Temporal Track-Before-Confirm (TBC) filter to eliminate single-frame flicker. */
  private updateTracks(
    raw: Omit<ActiveTrack, "id" | "hits" | "misses">[],
    deltaYawRad: number
  ): VisionDetection[] {
    // Shift predicted bearings by camera rotation between frames
    for (const t of this.tracks) {
      t.bearingRad -= deltaYawRad;
      t.bbox.x -= deltaYawRad / HFOV_RAD;
      t.misses += 1;
    }

    for (const det of raw) {
      let bestMatch: ActiveTrack | null = null;
      let bestDist = 0.16; // ~9 deg angular tolerance
      for (const t of this.tracks) {
        if (t.kind !== det.kind) continue;
        const d = Math.abs(t.bearingRad - det.bearingRad);
        if (d < bestDist) {
          bestDist = d;
          bestMatch = t;
        }
      }

      if (bestMatch) {
        bestMatch.misses = 0;
        bestMatch.hits += 1;
        // Smooth bbox and distance with EMA
        bestMatch.bbox = {
          x: bestMatch.bbox.x * 0.55 + det.bbox.x * 0.45,
          y: bestMatch.bbox.y * 0.55 + det.bbox.y * 0.45,
          w: bestMatch.bbox.w * 0.55 + det.bbox.w * 0.45,
          h: bestMatch.bbox.h * 0.55 + det.bbox.h * 0.45,
        };
        bestMatch.distanceM = Math.round((bestMatch.distanceM * 0.6 + det.distanceM * 0.4) * 10) / 10;
        bestMatch.bearingRad = bestMatch.bearingRad * 0.55 + det.bearingRad * 0.45;
        bestMatch.confidence = Math.min(0.99, Math.round((bestMatch.confidence * 0.6 + det.confidence * 0.4 + 0.04) * 100) / 100);
      } else {
        this.tracks.push({
          ...det,
          id: `trk_${this.nextTrackSeq++}`,
          hits: 1,
          misses: 0,
        });
      }
    }

    // Prune stale tracks
    this.tracks = this.tracks.filter((t) => t.misses <= 2);

    return this.tracks.map((t) => ({
      id: t.id,
      kind: t.kind,
      label: t.label,
      confidence: t.confidence,
      bbox: { ...t.bbox },
      distanceM: t.distanceM,
      bearingRad: t.bearingRad,
      confirmed: t.hits >= 3,
    }));
  }
}
