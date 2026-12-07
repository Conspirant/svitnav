import type {
  NeuralCategory,
  NeuralDetection,
  NeuralEngineState,
  NeuralFrameResult,
} from "./types";

const HFOV_RAD = 1.08;
const NEURAL_W = 256;
const NEURAL_H = 192;

export function mapAdeLabelToCategory(label: string): NeuralCategory | null {
  const l = label.toLowerCase();
  if (l.includes("door")) return "door";
  if (l.includes("stair")) return "stairs";
  if (l.includes("escalator")) return "escalator";
  if (l === "floor") return "floor";
  if (l === "wall") return "wall";
  if (
    l.includes("chair") ||
    l.includes("table") ||
    l.includes("desk") ||
    l.includes("bench") ||
    l.includes("cabinet") ||
    l.includes("column") ||
    l.includes("pillar")
  ) {
    return "obstacle";
  }
  return null;
}

export function estimateMetricDistFromDisparity(disparity0to255: number): number {
  // Depth Anything outputs relative inverse depth (higher = closer).
  // Clamp to practical indoor range 1.0m .. 12.0m
  const norm = Math.max(0.08, Math.min(1.0, disparity0to255 / 255));
  return Math.round(Math.max(1.0, Math.min(12.0, 1.35 / norm)) * 10) / 10;
}

/**
 * Pure helper to convert segmentation masks + optional depth map into structured NeuralDetections.
 */
export function parseSegmentationAndDepth(
  segments: { label: string; score: number | null; data: Uint8Array; width: number; height: number }[],
  depthData?: { data: Uint8Array; width: number; height: number }
): NeuralFrameResult {
  const detections: NeuralDetection[] = [];
  let floorSpanRatio = 0;

  for (const seg of segments) {
    const category = mapAdeLabelToCategory(seg.label);
    if (!category) continue;

    const mw = seg.width;
    const mh = seg.height;
    let minX = mw;
    let maxX = -1;
    let minY = mh;
    let maxY = -1;
    let count = 0;
    let depthSum = 0;
    let depthCount = 0;

    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        if (seg.data[y * mw + x] > 127) {
          count++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;

          if (depthData && x % 2 === 0 && y % 2 === 0) {
            const dx = Math.min(depthData.width - 1, Math.floor((x * depthData.width) / mw));
            const dy = Math.min(depthData.height - 1, Math.floor((y * depthData.height) / mh));
            depthSum += depthData.data[dy * depthData.width + dx];
            depthCount++;
          }
        }
      }
    }

    const areaRatio = count / Math.max(1, mw * mh);
    if (areaRatio < 0.008 || maxX <= minX || maxY <= minY) continue;

    const bx = minX / mw;
    const by = minY / mh;
    const bw = (maxX - minX) / mw;
    const bh = (maxY - minY) / mh;

    if (category === "floor") {
      floorSpanRatio = Math.max(floorSpanRatio, bw);
    }

    const midXNorm = bx + bw / 2;
    const bearingRad = (midXNorm - 0.5) * HFOV_RAD;

    const distanceM =
      depthCount > 0
        ? estimateMetricDistFromDisparity(depthSum / depthCount)
        : Math.max(1.2, Math.min(9.0, Math.round((0.95 / Math.max(0.08, bw * HFOV_RAD)) * 10) / 10));

    detections.push({
      label: seg.label.toUpperCase(),
      category,
      bbox: { x: bx, y: by, w: bw, h: bh },
      areaRatio: Math.round(areaRatio * 1000) / 1000,
      bearingRad,
      distanceM,
      confidence: seg.score !== null ? Math.round(seg.score * 100) / 100 : 0.85,
    });
  }

  return {
    detections,
    floorSpanRatio: Math.round(floorSpanRatio * 100) / 100,
    processTimeMs: 0,
  };
}

const WORKER_SOURCE = `
import { pipeline, RawImage, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1";

env.allowLocalModels = false;
env.useBrowserCache = true;

let segmenter = null;
let depthEstimator = null;
let backend = "wasm";

async function initModels() {
  const hasWebGpu = typeof navigator !== "undefined" && "gpu" in navigator && !!(await navigator.gpu.requestAdapter().catch(() => null));
  backend = hasWebGpu ? "webgpu" : "wasm";

  const progressCb = (info) => {
    if (info && typeof info.progress === "number") {
      self.postMessage({ type: "progress", progressPct: Math.round(info.progress) });
    }
  };

  try {
    segmenter = await pipeline("image-segmentation", "Xenova/segformer-b0-finetuned-ade-512-512", {
      device: backend,
      dtype: "q8",
      progress_callback: progressCb,
    });
  } catch (e) {
    backend = "wasm";
    segmenter = await pipeline("image-segmentation", "Xenova/segformer-b0-finetuned-ade-512-512", {
      device: "wasm",
      dtype: "q8",
      progress_callback: progressCb,
    });
  }

  // Depth Anything V2 Small runs right alongside SegFormer for true monocular depth
  try {
    depthEstimator = await pipeline("depth-estimation", "onnx-community/depth-anything-v2-small", {
      device: backend,
      dtype: "q8",
    });
  } catch {
    depthEstimator = null;
  }

  self.postMessage({ type: "ready", backend });
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.type === "init") {
    try {
      await initModels();
    } catch (err) {
      self.postMessage({ type: "error", error: err?.message || "Failed to load neural models" });
    }
    return;
  }

  if (msg.type === "frame" && segmenter) {
    const t0 = performance.now();
    try {
      const rawImg = new RawImage(new Uint8ClampedArray(msg.rgba), msg.width, msg.height, 4);
      const segs = await segmenter(rawImg);
      let depthOut = null;
      if (depthEstimator) {
        const dRes = await depthEstimator(rawImg);
        if (dRes && dRes.depth) {
          depthOut = {
            data: dRes.depth.data,
            width: dRes.depth.width,
            height: dRes.depth.height,
          };
        }
      }

      const compactSegs = segs.map((s) => ({
        label: s.label,
        score: typeof s.score === "number" ? s.score : null,
        data: s.mask.data,
        width: s.mask.width,
        height: s.mask.height,
      }));

      self.postMessage({
        type: "result",
        segments: compactSegs,
        depth: depthOut,
        processTimeMs: Math.round(performance.now() - t0),
      });
    } catch (err) {
      self.postMessage({ type: "frame-error", error: err?.message || "Inference error" });
    }
  }
};
`;

export class ArNeuralClient {
  private worker: Worker | null = null;
  private workerUrl: string | null = null;
  private state: NeuralEngineState = {
    status: "idle",
    backend: "none",
    progressPct: 0,
    lastError: null,
    lastMs: 0,
  };
  private inFlight = false;
  private lastDispatchMs = 0;
  private stateListeners = new Set<(s: NeuralEngineState) => void>();
  private resultListeners = new Set<(r: NeuralFrameResult) => void>();
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  getState(): NeuralEngineState {
    return { ...this.state };
  }

  subscribeState(fn: (s: NeuralEngineState) => void): () => void {
    this.stateListeners.add(fn);
    fn(this.getState());
    return () => this.stateListeners.delete(fn);
  }

  subscribeResult(fn: (r: NeuralFrameResult) => void): () => void {
    this.resultListeners.add(fn);
    return () => this.resultListeners.delete(fn);
  }

  private emitState(patch: Partial<NeuralEngineState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.stateListeners) fn(this.getState());
  }

  init() {
    if (typeof window === "undefined" || typeof Worker === "undefined") return;
    if (this.worker || this.state.status === "loading" || this.state.status === "ready") return;

    this.emitState({ status: "loading", progressPct: 5, lastError: null });
    const blob = new Blob([WORKER_SOURCE], { type: "application/javascript" });
    this.workerUrl = URL.createObjectURL(blob);
    this.worker = new Worker(this.workerUrl, { type: "module" });

    this.worker.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (msg.type === "progress") {
        this.emitState({ progressPct: msg.progressPct });
      } else if (msg.type === "ready") {
        this.emitState({ status: "ready", backend: msg.backend, progressPct: 100 });
      } else if (msg.type === "error") {
        this.emitState({ status: "error", lastError: msg.error });
      } else if (msg.type === "frame-error") {
        this.inFlight = false;
      } else if (msg.type === "result") {
        this.inFlight = false;
        const parsed = parseSegmentationAndDepth(msg.segments, msg.depth ?? undefined);
        parsed.processTimeMs = msg.processTimeMs ?? 0;
        this.emitState({ lastMs: parsed.processTimeMs });
        for (const fn of this.resultListeners) fn(parsed);
      }
    };

    this.worker.onerror = (err) => {
      this.inFlight = false;
      this.emitState({ status: "error", lastError: err.message || "Worker load failed" });
    };

    this.worker.postMessage({ type: "init" });
  }

  /** Dispatch a video frame asynchronously if model is ready and not already running. */
  maybeProcessVideoFrame(video: HTMLVideoElement, minIntervalMs = 500) {
    if (!this.worker || this.state.status !== "ready" || this.inFlight) return;
    const now = performance.now();
    if (now - this.lastDispatchMs < minIntervalMs) return;
    if (video.readyState < 2 || video.videoWidth === 0) return;

    if (!this.canvas && typeof document !== "undefined") {
      this.canvas = document.createElement("canvas");
      this.canvas.width = NEURAL_W;
      this.canvas.height = NEURAL_H;
      this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!this.ctx) return;

    this.ctx.drawImage(video, 0, 0, NEURAL_W, NEURAL_H);
    const img = this.ctx.getImageData(0, 0, NEURAL_W, NEURAL_H);
    const buffer = img.data.buffer;

    this.inFlight = true;
    this.lastDispatchMs = now;
    this.worker.postMessage(
      { type: "frame", rgba: buffer, width: NEURAL_W, height: NEURAL_H },
      [buffer]
    );
  }

  dispose() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.workerUrl) {
      URL.revokeObjectURL(this.workerUrl);
      this.workerUrl = null;
    }
    this.inFlight = false;
    this.emitState({ status: "idle", backend: "none", progressPct: 0 });
  }
}
