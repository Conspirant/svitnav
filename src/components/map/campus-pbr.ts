import type { campusScans } from "./campus-scans";
import { STOREY_HEIGHT } from "@/lib/map/entrance-facade";
import * as T from "three";

export type LightingMood = "day" | "golden" | "night";
export type GraphicsQuality = "low" | "balanced" | "ultra";

export interface CampusMaterialMaps {
  map: T.CanvasTexture;
  normalMap: T.CanvasTexture;
  roughnessMap: T.CanvasTexture;
  aoMap: T.CanvasTexture;
}

export interface CampusTextureSet {
  scans?: ReturnType<typeof campusScans>;
  stucco: CampusMaterialMaps;
  terracotta: CampusMaterialMaps;
  asphalt: CampusMaterialMaps;
  grass: CampusMaterialMaps;
  playground: CampusMaterialMaps;
  paver: CampusMaterialMaps;
  roof: CampusMaterialMaps;
  court: CampusMaterialMaps;
  terrazzo: CampusMaterialMaps;
  contactAo: T.CanvasTexture;
  dispose: () => void;
}

export interface MoodPreset {
  id: LightingMood;
  label: string;
  skyZenith: string;
  skyHorizon: string;
  skyGround: string;
  fogColor: string;
  fogDensity: number;
  fogHeightFalloff: number;
  fogBaseHeight: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  fillColor: string;
  fillIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  ambientIntensity: number;
  rimColor: string;
  rimIntensity: number;
  sssColor: string;
  sssIntensity: number;
  exposure: number;
  envIntensity: number;
  glassEmissive: string;
  glassEmissiveIntensity: number;
  lampIntensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
  shaftOpacity: number;
}

export const MOOD_PRESETS: Record<LightingMood, MoodPreset> = {
  day: {
    id: "day",
    label: "Daylight",
    skyZenith: "#2466a8",
    skyHorizon: "#cce1f0",
    skyGround: "#c7d3de",
    fogColor: "#cbe0ef",
    fogDensity: 0.00118,
    fogHeightFalloff: 0.036,
    fogBaseHeight: 1.5,
    sunColor: "#fff4de",
    sunIntensity: 3.1,
    sunPos: [142, 148, 128],
    fillColor: "#a8cdf2",
    fillIntensity: 0.9,
    hemiSky: "#d9eeff",
    hemiGround: "#a49374",
    hemiIntensity: 1.0,
    ambientIntensity: 0.14,
    rimColor: "#c9e8ff",
    rimIntensity: 0.16,
    sssColor: "#8ed45e",
    sssIntensity: 0.36,
    exposure: 0.98,
    envIntensity: 0.7,
    glassEmissive: "#000000",
    glassEmissiveIntensity: 0,
    lampIntensity: 0.25,
    bloomStrength: 0.12,
    bloomThreshold: 1.2,
    bloomRadius: 0.35,
    shaftOpacity: 0.045,
  },
  golden: {
    id: "golden",
    label: "Golden hour",
    skyZenith: "#233c6a",
    skyHorizon: "#f2a46c",
    skyGround: "#8a6850",
    fogColor: "#e6a477",
    fogDensity: 0.00155,
    fogHeightFalloff: 0.032,
    fogBaseHeight: 2.5,
    sunColor: "#ffb86e",
    sunIntensity: 3.45,
    sunPos: [210, 52, 92],
    fillColor: "#7e9cd1",
    fillIntensity: 0.76,
    hemiSky: "#ffcaa0",
    hemiGround: "#6b4f3c",
    hemiIntensity: 0.84,
    ambientIntensity: 0.14,
    rimColor: "#ffc98c",
    rimIntensity: 0.34,
    sssColor: "#f2c65e",
    sssIntensity: 0.68,
    exposure: 1.0,
    envIntensity: 0.68,
    glassEmissive: "#ffba6e",
    glassEmissiveIntensity: 0.45,
    lampIntensity: 2.6,
    bloomStrength: 0.24,
    bloomThreshold: 0.96,
    bloomRadius: 0.48,
    shaftOpacity: 0.095,
  },
  night: {
    id: "night",
    label: "Night",
    skyZenith: "#050b1a",
    skyHorizon: "#162642",
    skyGround: "#0e1726",
    fogColor: "#111f36",
    fogDensity: 0.0016,
    fogHeightFalloff: 0.038,
    fogBaseHeight: 1.0,
    sunColor: "#8fb4ef",
    sunIntensity: 1.15,
    sunPos: [-95, 118, -108],
    fillColor: "#425f91",
    fillIntensity: 0.45,
    hemiSky: "#2e4872",
    hemiGround: "#1e1a15",
    hemiIntensity: 0.56,
    ambientIntensity: 0.16,
    rimColor: "#6fa6f2",
    rimIntensity: 0.26,
    sssColor: "#3d6b66",
    sssIntensity: 0.16,
    exposure: 1.06,
    envIntensity: 0.42,
    glassEmissive: "#ffc977",
    glassEmissiveIntensity: 0.95,
    lampIntensity: 4.4,
    bloomStrength: 0.34,
    bloomThreshold: 0.86,
    bloomRadius: 0.52,
    shaftOpacity: 0.025,
  },
};

// ---------------------------------------------------------------------------
// Seamless periodic 2D procedural noise (value + fBm + cellular)
// ---------------------------------------------------------------------------

function hash2Periodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep01(t: number): number {
  return t * t * (3 - 2 * t);
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep01(x - ix);
  const fy = smoothstep01(y - iy);
  const a = hash2Periodic(ix, iy, period, seed);
  const b = hash2Periodic(ix + 1, iy, period, seed);
  const c = hash2Periodic(ix, iy + 1, period, seed);
  const d = hash2Periodic(ix + 1, iy + 1, period, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function periodicFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += periodicValueNoise(u, v, period, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function makeCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return canvas;
}

function configureTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  srgb: boolean,
  isAo = false,
): T.CanvasTexture {
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  if (isAo) tex.channel = 0;
  tex.userData["shared"] = true;
  tex.needsUpdate = true;
  return tex;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function smoothBevel(distFromEdge: number, bevelWidth: number): number {
  if (distFromEdge >= bevelWidth) return 1.0;
  if (distFromEdge <= 0) return 0.0;
  const t = distFromEdge / bevelWidth;
  return t * t * (3 - 2 * t);
}

/** Builds a full PBR texture quartet (Albedo, Tangent-space Normal, Roughness, AO) from a procedural field generator. */
function synthesizePbrMaps(
  size: number,
  anisotropy: number,
  normalStrength: number,
  sample: (
    u: number,
    v: number,
  ) => {
    r: number;
    g: number;
    b: number;
    height: number;
    rough: number;
    ao: number;
  },
): CampusMaterialMaps {
  const albedoC = makeCanvas(size);
  const normalC = makeCanvas(size);
  const roughC = makeCanvas(size);
  const aoC = makeCanvas(size);

  const aCtx = albedoC.getContext("2d")!;
  const nCtx = normalC.getContext("2d")!;
  const rCtx = roughC.getContext("2d")!;
  const oCtx = aoC.getContext("2d")!;

  const aImg = aCtx.createImageData(size, size);
  const nImg = nCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;
      const s = sample(u, v);
      heights[idx] = s.height;

      aImg.data[p] = clampByte(s.r);
      aImg.data[p + 1] = clampByte(s.g);
      aImg.data[p + 2] = clampByte(s.b);
      aImg.data[p + 3] = 255;

      const rv = clampByte(s.rough * 255);
      rImg.data[p] = rv;
      rImg.data[p + 1] = rv;
      rImg.data[p + 2] = rv;
      rImg.data[p + 3] = 255;

      const av = clampByte(s.ao * 255);
      oImg.data[p] = av;
      oImg.data[p + 1] = av;
      oImg.data[p + 2] = av;
      oImg.data[p + 3] = 255;
    }
  }

  // Sobel tangent-space normal derivation (wrapped seamlessly across borders)
  const hAt = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = (y * size + x) * 4;
      const tl = hAt(x - 1, y - 1);
      const t = hAt(x, y - 1);
      const tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y);
      const r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1);
      const b = hAt(x, y + 1);
      const br = hAt(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      nImg.data[p] = clampByte((-dx * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = clampByte((-dy * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = clampByte((dz * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  return {
    map: configureTex(albedoC, anisotropy, true),
    normalMap: configureTex(normalC, anisotropy, false),
    roughnessMap: configureTex(roughC, anisotropy, false),
    aoMap: configureTex(aoC, anisotropy, false, true),
  };
}

/** Synthesizes crisp architectural terrazzo tiles with hairline grout seams & delicate organic mineral flecks. */
function buildTerrazzoMaps(size: number, anisotropy: number): CampusMaterialMaps {
  const base = synthesizePbrMaps(size, anisotropy, 0.35, (u, v) => {
    const tiles = 2;
    const gx = (u * tiles) % 1;
    const gy = (v * tiles) % 1;
    const edge = Math.min(gx, 1 - gx, gy, 1 - gy);
    const bevel = smoothBevel(edge - 0.008, 0.014);
    const drift = periodicFbm(u, v, 2, 2, 1511) - 0.5;
    const fine =
      (hash2Periodic(Math.floor(u * size), Math.floor(v * size), size, 1607) - 0.5) * 0.04;
    const tone = 212 + (248 + drift * 6 + fine * 16 - 212) * bevel;
    return {
      r: tone,
      g: tone - 1,
      b: tone - 3,
      height: 0.25 + bevel * 0.72 + fine,
      rough: 0.86 - bevel * 0.36 + drift * 0.04,
      ao: 0.85 + bevel * 0.15,
    };
  });

  // Overlay subtle, delicate rounded quartz/marble flecks via Canvas2D (wrapped cleanly across edges)
  const aCtx = (base.map.image as HTMLCanvasElement).getContext("2d")!;
  const rCtx = (base.roughnessMap.image as HTMLCanvasElement).getContext("2d")!;
  const fleckColors = [
    "rgba(182, 188, 186, 0.42)",
    "rgba(198, 194, 186, 0.40)",
    "rgba(164, 172, 170, 0.34)",
    "rgba(255, 255, 252, 0.48)",
    "rgba(212, 204, 192, 0.36)",
  ];
  let seed = 4219;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 360; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    // Skip right on grout line
    const tx = ((cx / size) * 2) % 1;
    const ty = ((cy / size) * 2) % 1;
    if (Math.min(tx, 1 - tx, ty, 1 - ty) < 0.024) continue;
    const rx = 0.7 + rand() * 1.45;
    const ry = 0.6 + rand() * 1.15;
    const rot = rand() * Math.PI;
    const color = fleckColors[Math.floor(rand() * fleckColors.length)];
    aCtx.fillStyle = color;
    // Very slight sheen difference for natural satin marble chips (never harsh blisters!)
    rCtx.fillStyle = rand() > 0.45 ? "rgba(116, 116, 116, 0.25)" : "rgba(142, 142, 142, 0.22)";
    for (const ox of [-size, 0, size]) {
      if (cx + ox < -4 || cx + ox > size + 4) continue;
      for (const oy of [-size, 0, size]) {
        if (cy + oy < -4 || cy + oy > size + 4) continue;
        aCtx.beginPath();
        aCtx.ellipse(cx + ox, cy + oy, rx, ry, rot, 0, Math.PI * 2);
        aCtx.fill();
        rCtx.beginPath();
        rCtx.ellipse(cx + ox, cy + oy, rx, ry, rot, 0, Math.PI * 2);
        rCtx.fill();
      }
    }
  }
  base.map.needsUpdate = true;
  base.roughnessMap.needsUpdate = true;
  return base;
}

function buildContactAoTexture(): T.CanvasTexture {
  const size = 128;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, "rgba(12, 18, 22, 0.46)");
  grad.addColorStop(0.45, "rgba(12, 18, 22, 0.24)");
  grad.addColorStop(0.8, "rgba(12, 18, 22, 0.06)");
  grad.addColorStop(1.0, "rgba(12, 18, 22, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData["shared"] = true;
  tex.needsUpdate = true;
  return tex;
}

let cachedCampusCanvases: {
  stucco: CampusMaterialMaps;
  terracotta: CampusMaterialMaps;
  asphalt: CampusMaterialMaps;
  grass: CampusMaterialMaps;
  playground: CampusMaterialMaps;
  paver: CampusMaterialMaps;
  roof: CampusMaterialMaps;
  court: CampusMaterialMaps;
  terrazzo: CampusMaterialMaps;
  contactAo: HTMLCanvasElement;
} | null = null;

function wrapCachedMaps(src: CampusMaterialMaps, aniso: number): CampusMaterialMaps {
  return {
    map: configureTex(src.map.image as HTMLCanvasElement, aniso, true),
    normalMap: configureTex(src.normalMap.image as HTMLCanvasElement, aniso, false),
    roughnessMap: configureTex(src.roughnessMap.image as HTMLCanvasElement, aniso, false),
    aoMap: configureTex(src.aoMap.image as HTMLCanvasElement, aniso, false, true),
  };
}

export function createCampusTextures(renderer: T.WebGLRenderer): CampusTextureSet {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (cachedCampusCanvases) {
    const c = cachedCampusCanvases;
    const stucco = wrapCachedMaps(c.stucco, aniso);
    const terracotta = wrapCachedMaps(c.terracotta, aniso);
    const asphalt = wrapCachedMaps(c.asphalt, aniso);
    const grass = wrapCachedMaps(c.grass, aniso);
    const playground = wrapCachedMaps(c.playground, aniso);
    const paver = wrapCachedMaps(c.paver, aniso);
    const roof = wrapCachedMaps(c.roof, aniso);
    const court = wrapCachedMaps(c.court, aniso);
    const terrazzo = wrapCachedMaps(c.terrazzo, aniso);
    const contactAo = new T.CanvasTexture(c.contactAo);
    contactAo.colorSpace = T.SRGBColorSpace;
    contactAo.userData["shared"] = true;
    contactAo.needsUpdate = true;
    const sets = [stucco, terracotta, asphalt, grass, playground, paver, roof, court, terrazzo];
    return {
      stucco, terracotta, asphalt, grass, playground, paver, roof, court, terrazzo, contactAo,
      dispose() {
        for (const s of sets) {
          s.map.dispose();
          s.normalMap.dispose();
          s.roughnessMap.dispose();
          s.aoMap.dispose();
        }
        contactAo.dispose();
      },
    };
  }
  const sz = 256;
  const msz = 128;

  // 1. Smooth refined architectural lime stucco plaster (neutral warm white, zero muddy blotches)
  const stucco = synthesizePbrMaps(msz, aniso, 0.24, (u, v) => {
    const macro = periodicFbm(u, v, 2, 2, 11) - 0.5;
    const fine = (hash2Periodic(Math.floor(u * msz), Math.floor(v * msz), msz, 47) - 0.5) * 0.22;
    const h = 0.5 + macro * 0.22 + fine * 0.14;
    const tone = 249 + macro * 7 + fine * 4;
    return {
      r: tone,
      g: tone - 1,
      b: tone - 2,
      height: h,
      rough: 0.88 - macro * 0.05 + fine * 0.03,
      ao: 0.96 + macro * 0.04,
    };
  });

  // 2. Crisp coursed architectural sandstone / terracotta masonry trim
  const terracotta = synthesizePbrMaps(sz, aniso, 0.62, (u, v) => {
    const rows = 4;
    const cols = 2;
    const ry = v * rows;
    const rowIdx = Math.floor(ry);
    const rx = (u + (rowIdx % 2) * 0.5) * cols;
    const colIdx = Math.floor(rx);
    const fx = rx - colIdx;
    const fy = ry - rowIdx;
    const bevelX = smoothBevel(Math.min(fx, 1 - fx) - 0.012, 0.022);
    const bevelY = smoothBevel(Math.min(fy, 1 - fy) - 0.02, 0.035);
    const bevel = Math.min(bevelX, bevelY);
    const grain = periodicFbm(u, v, 4, 2, 131) - 0.5;
    const blockVar = (hash2Periodic(colIdx, rowIdx, rows, 211) - 0.5) * 10;
    const tone = 204 + (244 + blockVar + grain * 8 - 204) * bevel;
    return {
      r: tone,
      g: tone - (1 - bevel) * 6,
      b: tone - (1 - bevel) * 10,
      height: 0.22 + bevel * 0.72 + grain * 0.05,
      rough: 0.93 - bevel * 0.16 - grain * 0.04,
      ao: 0.82 + bevel * 0.18,
    };
  });

  // 3. Smooth refined asphalt road with fine uniform mineral micro-aggregate (zero zebra smears!)
  const asphalt = synthesizePbrMaps(sz, aniso, 0.36, (u, v) => {
    const ix = Math.floor(u * sz);
    const iy = Math.floor(v * sz);
    const speckle = hash2Periodic(ix, iy, sz, 307) - 0.5;
    const fine = hash2Periodic(ix >> 1, iy >> 1, sz >> 1, 419) - 0.5;
    const macro = periodicFbm(u, v, 2, 2, 521) - 0.5;
    const lum = 236 + macro * 9 + fine * 10 + speckle * 14;
    return {
      r: lum,
      g: lum + 1,
      b: lum + 3,
      height: 0.5 + speckle * 0.22 + fine * 0.12 + macro * 0.08,
      rough: Math.max(0.74, Math.min(0.92, 0.83 - macro * 0.06 + speckle * 0.06)),
      ao: 0.93 + macro * 0.04 + fine * 0.03,
    };
  });

  // 4. Manicured lush campus lawn grass (soft mowing bands + fine velvety turf nap, zero moiré!)
  const grass = synthesizePbrMaps(sz, aniso, 0.32, (u, v) => {
    const ix = Math.floor(u * sz);
    const iy = Math.floor(v * sz);
    const blade = hash2Periodic(ix, iy, sz, 613) - 0.5;
    const tuft = periodicFbm(u, v, 8, 2, 719) - 0.5;
    const macro = periodicFbm(u, v, 2, 2, 761) - 0.5;
    // Ultra-soft sinusoidal mowing stripe (smooth transition, zero harsh blocky edges!)
    const mow = Math.sin(u * Math.PI * 2) * 0.5;
    const lum = 240 + mow * 8 + macro * 8 + tuft * 7 + blade * 8;
    return {
      r: lum - 3,
      g: lum + 4,
      b: lum - 5,
      height: 0.5 + tuft * 0.22 + blade * 0.18,
      rough: Math.max(0.86, Math.min(0.97, 0.92 + blade * 0.05)),
      ao: 0.92 + tuft * 0.08,
    };
  });

  // 5. Smooth compacted sandy playground & seamless horizon earth
  const playground = synthesizePbrMaps(msz, aniso, 0.2, (u, v) => {
    const macro = periodicFbm(u, v, 2, 2, 829) - 0.5;
    const fine = (hash2Periodic(Math.floor(u * msz), Math.floor(v * msz), msz, 907) - 0.5) * 0.25;
    const tone = 246 + macro * 7 + fine * 5;
    return {
      r: tone,
      g: tone - 2,
      b: tone - 6,
      height: 0.5 + macro * 0.18 + fine * 0.12,
      rough: 0.92 + macro * 0.04,
      ao: 0.94 + macro * 0.06,
    };
  });

  // 6. Clean modern architectural concrete pavers (4x4 chamfered running-bond slabs)
  const paver = synthesizePbrMaps(sz, aniso, 0.65, (u, v) => {
    const rows = 4;
    const cols = 4;
    const ry = v * rows;
    const rIdx = Math.floor(ry);
    const rx = (u + (rIdx % 2) * 0.5) * cols;
    const cIdx = Math.floor(rx);
    const fx = rx - cIdx;
    const fy = ry - rIdx;
    const bevel = smoothBevel(Math.min(fx, 1 - fx, fy, 1 - fy) - 0.012, 0.03);
    const grain = (hash2Periodic(Math.floor(u * sz), Math.floor(v * sz), sz, 1013) - 0.5) * 0.14;
    const blockTint = (hash2Periodic(cIdx, rIdx, rows, 1109) - 0.5) * 8;
    const tone = 206 + (246 + blockTint + grain * 18 - 206) * bevel;
    return {
      r: tone,
      g: tone - 1,
      b: tone - 3,
      height: 0.2 + bevel * 0.76 + grain * 0.04,
      rough: 0.94 - bevel * 0.14 + grain * 0.06,
      ao: 0.84 + bevel * 0.16,
    };
  });

  // 7. Neat rooftop concrete waterproofing terrace slabs (4x4 grid, hairline expansion joints)
  const roof = synthesizePbrMaps(sz, aniso, 0.48, (u, v) => {
    const grid = 4;
    const rx = u * grid;
    const ry = v * grid;
    const cx = Math.floor(rx);
    const cy = Math.floor(ry);
    const fx = rx - cx;
    const fy = ry - cy;
    const bevel = smoothBevel(Math.min(fx, 1 - fx, fy, 1 - fy) - 0.008, 0.022);
    const macro = periodicFbm(u, v, 2, 2, 1217) - 0.5;
    const slabVar = (hash2Periodic(cx, cy, grid, 1277) - 0.5) * 6;
    const tone = 212 + (246 + slabVar + macro * 9 - 212) * bevel;
    return {
      r: tone,
      g: tone - 1,
      b: tone - 3,
      height: 0.24 + bevel * 0.72 + macro * 0.05,
      rough: 0.94 - bevel * 0.12 - macro * 0.05,
      ao: 0.86 + bevel * 0.14,
    };
  });

  // 8. Smooth matte-satin acrylic sports court surface
  const court = synthesizePbrMaps(msz, aniso, 0.24, (u, v) => {
    const fine = (hash2Periodic(Math.floor(u * msz), Math.floor(v * msz), msz, 1327) - 0.5) * 0.16;
    const macro = periodicFbm(u, v, 2, 2, 1381) - 0.5;
    const tone = 247 + macro * 5 + fine * 8;
    return {
      r: tone,
      g: tone,
      b: tone + 1,
      height: 0.5 + fine * 0.14 + macro * 0.08,
      rough: 0.63 + fine * 0.06 - macro * 0.04,
      ao: 0.96 + macro * 0.04,
    };
  });

  // 9. Crisp polished institutional terrazzo flooring (clean hairline grout + delicate mineral flecks)
  const terrazzo = buildTerrazzoMaps(sz, aniso);

  const contactAo = buildContactAoTexture();
  // Cache raw canvases once per session so switching between 3D view & Builder is instant.
  cachedCampusCanvases = {
    stucco,
    terracotta,
    asphalt,
    grass,
    playground,
    paver,
    roof,
    court,
    terrazzo,
    contactAo: contactAo.image as HTMLCanvasElement,
  };
  const sets = [stucco, terracotta, asphalt, grass, playground, paver, roof, court, terrazzo];
  return {
    stucco,
    terracotta,
    asphalt,
    grass,
    playground,
    paver,
    roof,
    court,
    terrazzo,
    contactAo,
    dispose() {
      for (const s of sets) {
        s.map.dispose();
        s.normalMap.dispose();
        s.roughnessMap.dispose();
        s.aoMap.dispose();
      }
      contactAo.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Procedural Sky Dome + PMREM Environment Reflections
// ---------------------------------------------------------------------------

export function createSkyDome(mood: LightingMood, includeClouds = true) {
  const preset = MOOD_PRESETS[mood];
  const mat = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new T.Color(preset.skyZenith) },
      uHorizon: { value: new T.Color(preset.skyHorizon) },
      uGround: { value: new T.Color(preset.skyGround) },
      uSunDir: { value: new T.Vector3(...preset.sunPos).normalize() },
      uSunColor: { value: new T.Color(preset.sunColor) },
      uSunStrength: { value: mood === "night" ? 0.16 : mood === "golden" ? 1.18 : 0.78 },
      uStarStrength: { value: mood === "night" ? 0.95 : 0.0 },
      uClouds: { value: includeClouds ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunStrength;
      uniform float uStarStrength;
      uniform float uClouds;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;
        vec3 sky = h >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.52))
          : mix(uHorizon, uGround, pow(clamp(-h, 0.0, 1.0), 0.45));

        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        sky += uSunColor * pow(sunAmt, 7.0) * 0.28 * uSunStrength;
        sky += uSunColor * pow(sunAmt, 240.0) * 1.85 * uSunStrength;

        if (uClouds > 0.5 && h > 0.04 && uStarStrength < 0.2) {
          vec2 uv = d.xz / (h + 0.26) * 1.35;
          float c = fbm(uv + vec2(1.4, -0.7));
          float wisps = smoothstep(0.50, 0.84, c) * smoothstep(0.04, 0.28, h) * 0.34;
          vec3 cloudCol = mix(vec3(1.0, 0.98, 0.95), uSunColor * 1.15, pow(sunAmt, 3.0) * 0.65);
          sky = mix(sky, cloudCol, wisps);
        }

        if (uClouds > 0.5 && uStarStrength > 0.01 && h > 0.06) {
          vec2 grid = floor(d.xz / (h + 0.25) * 130.0);
          float s = hash(grid);
          float star = smoothstep(0.9962, 1.0, s) * smoothstep(0.06, 0.3, h);
          sky += vec3(0.86, 0.93, 1.0) * star * uStarStrength * 1.25;
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const mesh = new T.Mesh(new T.SphereGeometry(950, 24, 14), mat);
  mesh.name = "campus-sky-dome";
  mesh.frustumCulled = false;
  return { mesh, material: mat };
}

export function buildCampusEnvironment(renderer: T.WebGLRenderer, mood: LightingMood) {
  const pmrem = new T.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new T.Scene();
  const { mesh, material } = createSkyDome(mood, false);
  envScene.add(mesh);
  const bounce = new T.Mesh(
    new T.PlaneGeometry(1200, 1200),
    new T.MeshBasicMaterial({
      color: mood === "night" ? "#162236" : mood === "golden" ? "#a67d58" : "#c8b996",
    }),
  );
  bounce.rotation.x = -Math.PI / 2;
  bounce.position.y = -20;
  envScene.add(bounce);

  const rt = pmrem.fromScene(envScene, 0.035);
  mesh.geometry.dispose();
  material.dispose();
  bounce.geometry.dispose();
  (bounce.material as T.Material).dispose();
  pmrem.dispose();
  return rt;
}

export function scaledTex(base: T.CanvasTexture, repeatX: number, repeatY: number) {
  const tex = base.clone();
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.channel = base.channel;
  tex.needsUpdate = true;
  tex.userData["shared"] = false;
  return tex;
}

// ---------------------------------------------------------------------------
// Shared Shader Uniforms for SSS + Fresnel Rim Light + Volumetric Height Fog
// ---------------------------------------------------------------------------

export interface ShaderLightingUniforms {
  uSunDir: { value: T.Vector3 };
  uSunColor: { value: T.Color };
  uRimColor: { value: T.Color };
  uRimIntensity: { value: number };
  uSssColor: { value: T.Color };
  uSssIntensity: { value: number };
  uFogHeightFalloff: { value: number };
  uFogBaseHeight: { value: number };
  uFloorSpacing: { value: number };
}

export function createShaderLightingUniforms(mood: LightingMood): ShaderLightingUniforms {
  const p = MOOD_PRESETS[mood];
  return {
    uSunDir: { value: new T.Vector3(...p.sunPos).normalize() },
    uSunColor: { value: new T.Color(p.sunColor) },
    uRimColor: { value: new T.Color(p.rimColor) },
    uRimIntensity: { value: p.rimIntensity },
    uSssColor: { value: new T.Color(p.sssColor) },
    uSssIntensity: { value: p.sssIntensity },
    uFogHeightFalloff: { value: p.fogHeightFalloff },
    uFogBaseHeight: { value: p.fogBaseHeight },
    uFloorSpacing: { value: STOREY_HEIGHT },
  };
}

/**
 * Injects world-space meter-scale box-projected UVs (zero stretching on any geometry or InstancedMesh),
 * Fresnel Rim Light, Height-aware Volumetric Fog, and optional foliage Subsurface Scattering
 * into MeshStandardMaterial while preserving Three.js PBR, shadows, and AO.
 */
function enhanceStandardShader(
  mat: T.MeshStandardMaterial,
  shared: ShaderLightingUniforms,
  opts: { finish?: "paint" | "corridor" | "slab" | "tile"; variation?: boolean; worldUv?: boolean; uvScale?: [number, number]; sss?: boolean; rimScale?: number },
) {
  const worldUv = opts.worldUv === true;
  const sss = opts.sss === true;
  const rimScale = opts.rimScale ?? 1.0;
  const [ux, uy] = opts.uvScale ?? [0.25, 0.25];

  // Only 4 shared programs total across the entire campus scene!
  const key = worldUv
    ? sss
      ? "svit-pbr-wuv-sss"
      : "svit-pbr-wuv"
    : sss
      ? "svit-pbr-sss"
      : "svit-pbr-arch";
  mat.customProgramCacheKey = () => key + (opts.variation ? "-ground" : "") + (opts.finish ?? "");

  mat.onBeforeCompile = (shader) => {
    shader.uniforms["uSunDir"] = shared.uSunDir;
    shader.uniforms["uSunColor"] = shared.uSunColor;
    shader.uniforms["uRimColor"] = shared.uRimColor;
    shader.uniforms["uRimIntensity"] = shared.uRimIntensity;
    shader.uniforms["uRimScale"] = { value: rimScale };
    shader.uniforms["uSssColor"] = shared.uSssColor;
    shader.uniforms["uSssIntensity"] = shared.uSssIntensity;
    shader.uniforms["uFogHeightFalloff"] = shared.uFogHeightFalloff;
    shader.uniforms["uFogBaseHeight"] = shared.uFogBaseHeight;
    shader.uniforms["uFloorSpacing"] = shared.uFloorSpacing;
    if (worldUv) {
      shader.uniforms["uUvScale"] = { value: new T.Vector2(ux, uy) };
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vSvitWorldPos;
        ${worldUv ? "varying vec3 vSvitWorldNormal;" : ""}
        `,
      )
      .replace(
        "#include <project_vertex>",
        /* glsl */ `
        #include <project_vertex>
        vec4 svitWp = vec4( transformed, 1.0 );
        #ifdef USE_BATCHING
          svitWp = batchingMatrix * svitWp;
        #endif
        #ifdef USE_INSTANCING
          svitWp = instanceMatrix * svitWp;
        #endif
        svitWp = modelMatrix * svitWp;
        vSvitWorldPos = svitWp.xyz;
        `,
      );

    if (worldUv) {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <defaultnormal_vertex>",
        /* glsl */ `
        #include <defaultnormal_vertex>
        vec3 svitObjN = objectNormal;
        #ifdef USE_BATCHING
          mat3 svitBm = mat3( batchingMatrix );
          svitObjN /= max( vec3( dot( svitBm[0], svitBm[0] ), dot( svitBm[1], svitBm[1] ), dot( svitBm[2], svitBm[2] ) ), vec3( 1e-6 ) );
          svitObjN = svitBm * svitObjN;
        #endif
        #ifdef USE_INSTANCING
          mat3 svitIm = mat3( instanceMatrix );
          svitObjN /= max( vec3( dot( svitIm[0], svitIm[0] ), dot( svitIm[1], svitIm[1] ), dot( svitIm[2], svitIm[2] ) ), vec3( 1e-6 ) );
          svitObjN = svitIm * svitObjN;
        #endif
        mat3 svitMm = mat3( modelMatrix );
        svitObjN /= max( vec3( dot( svitMm[0], svitMm[0] ), dot( svitMm[1], svitMm[1] ), dot( svitMm[2], svitMm[2] ) ), vec3( 1e-6 ) );
        vSvitWorldNormal = svitMm * svitObjN;
        `,
      );
    }

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      /* glsl */ `
      #include <common>
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uRimColor;
      uniform float uRimIntensity;
      uniform float uRimScale;
      uniform vec3 uSssColor;
      uniform float uSssIntensity;
      uniform float uFogHeightFalloff;
      uniform float uFogBaseHeight;
      uniform float uFloorSpacing;
      varying vec3 vSvitWorldPos;
      ${
        worldUv
          ? /* glsl */ `
      uniform vec2 uUvScale;
      varying vec3 vSvitWorldNormal;
      `
          : ""
      }
      `,
    );

    if (worldUv) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          /* glsl */ `
          vec3 svitWn = normalize( vSvitWorldNormal );
          vec3 svitAn = abs( svitWn );
          vec2 svitUv;
          vec3 svitDpdU;
          vec3 svitDpdV;
          if ( svitAn.y >= svitAn.x && svitAn.y >= svitAn.z ) {
            svitUv = vSvitWorldPos.xz * uUvScale;
            svitDpdU = vec3( 1.0, 0.0, 0.0 );
            svitDpdV = vec3( 0.0, 0.0, 1.0 );
          } else if ( svitAn.x >= svitAn.z ) {
            svitUv = vSvitWorldPos.zy * uUvScale;
            svitDpdU = vec3( 0.0, 0.0, 1.0 );
            svitDpdV = vec3( 0.0, 1.0, 0.0 );
          } else {
            svitUv = vSvitWorldPos.xy * uUvScale;
            svitDpdU = vec3( 1.0, 0.0, 0.0 );
            svitDpdV = vec3( 0.0, 1.0, 0.0 );
          }
          #ifdef USE_MAP
            vec4 sampledDiffuseColor = texture2D( map, svitUv );
            #ifdef DECODE_VIDEO_TEXTURE
              sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
            #endif
            ${opts.variation ? `
            // A second sample at an incommensurate scale breaks up long stretches of repeated turf and road.
            vec2 patchUv = mat2(.8,.6,-.6,.8) * svitUv * .41;
            vec3 patchColor = texture2D(map,patchUv).rgb;
            float patchFactor = sin(patchUv.x * 2.1 + sin(patchUv.y*3.2)) * cos(patchUv.y * 1.7);
            sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb,patchColor,.31 + .15*patchFactor) * (1.0 + .12*patchFactor);
            ` : ""}
            // Retain fine relief under fresh paint. Only the underside of a roof is painted.
            ${opts.finish === "paint" || opts.finish === "corridor" ? "sampledDiffuseColor.rgb = mix(vec3(.84), sampledDiffuseColor.rgb, .12);" : ""}
            ${opts.finish === "corridor" ? `
            // Carry the painted dado across separate sill, jamb and wall meshes.
            float wallY = mod(vSvitWorldPos.y + .01, uFloorSpacing) - .01;
            float edge = max(.002, fwidth(vSvitWorldPos.y) * .5);
            float upper = smoothstep(.96 - edge, .96 + edge, wallY);
            diffuseColor.rgb = mix(vec3(.51, .148, .037), diffuseColor.rgb, upper);
            ` : ""}
            ${opts.finish === "slab" ? "if (svitWn.y < -.9) sampledDiffuseColor.rgb = mix(vec3(.62,.63,.65), sampledDiffuseColor.rgb, .08);" : ""}
            ${opts.finish === "tile" ? "sampledDiffuseColor.rgb = mix(vec3(.21,.22,.24), sampledDiffuseColor.rgb, .58);" : ""}
            diffuseColor *= sampledDiffuseColor;
          #endif
          `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          /* glsl */ `
          float roughnessFactor = roughness;
          #ifdef USE_ROUGHNESSMAP
            vec4 texelRoughness = texture2D( roughnessMap, svitUv );
            roughnessFactor *= texelRoughness.g;
            ${opts.variation ? "roughnessFactor = max(roughnessFactor, 0.78);" : ""}
          #endif
          `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          /* glsl */ `
          #ifdef USE_NORMALMAP_TANGENTSPACE
            vec3 mapN = texture2D( normalMap, svitUv ).xyz * 2.0 - 1.0;
            mapN.xy *= normalScale;
            vec3 svitPerturbedW = normalize( svitWn + svitDpdU * mapN.x - svitDpdV * mapN.y );
            #ifdef FLIP_SIDED
              svitPerturbedW = -svitPerturbedW;
            #endif
            #ifdef DOUBLE_SIDED
              svitPerturbedW = svitPerturbedW * faceDirection;
            #endif
            normal = normalize( ( viewMatrix * vec4( svitPerturbedW, 0.0 ) ).xyz );
          #endif
          `,
        )
        .replace(
          "#include <aomap_fragment>",
          /* glsl */ `
          #ifdef USE_AOMAP
            float ambientOcclusion = ( texture2D( aoMap, svitUv ).r - 1.0 ) * aoMapIntensity + 1.0;
            reflectedLight.indirectDiffuse *= ambientOcclusion;
            #if defined( USE_CLEARCOAT )
              clearcoatSpecularIndirect *= ambientOcclusion;
            #endif
            #if defined( USE_SHEEN )
              sheenSpecularIndirect *= ambientOcclusion;
            #endif
            #if defined( USE_ENVMAP ) && defined( STANDARD )
              float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
              reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
            #endif
          #endif
          `,
        );
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `
        #include <lights_fragment_end>
        {
          vec3 vSunView = normalize( ( viewMatrix * vec4( uSunDir, 0.0 ) ).xyz );
          float ndv = clamp( dot( geometryNormal, geometryViewDir ), 0.0, 1.0 );
          // Subtle Schlick Fresnel Rim Lighting picking up sky/horizon atmospheric scatter
          float fresnel = pow( 1.0 - ndv, 3.6 );
          float skyUp = clamp( geometryNormal.y * 0.5 + 0.5, 0.15, 1.0 );
          reflectedLight.indirectSpecular += uRimColor * ( fresnel * uRimIntensity * uRimScale * skyUp );
          ${
            sss
              ? /* glsl */ `
          // Foliage Subsurface Scattering: gentle forward translucency + wrap diffuse glow
          float backScatter = pow( clamp( dot( geometryViewDir, -vSunView ), 0.0, 1.0 ), 2.6 );
          float wrap = clamp( ( dot( geometryNormal, vSunView ) + 0.5 ) / 1.5, 0.0, 1.0 );
          vec3 sssGlow = uSssColor * uSunColor * ( backScatter * 0.72 + wrap * 0.22 ) * uSssIntensity;
          reflectedLight.directDiffuse += sssGlow * diffuseColor.rgb * 0.75;
          `
              : ""
          }
        }
        `,
      )
      .replace(
        "#include <fog_fragment>",
        /* glsl */ `
        #ifdef USE_FOG
          float svitDist = vFogDepth;
          // Volumetric height-attenuated exponential fog (denser misty veil near ground, clear upper sky)
          float svitHeightFactor = exp( -max( 0.0, vSvitWorldPos.y - uFogBaseHeight ) * uFogHeightFalloff );
          float svitFog = 1.0 - exp( -fogDensity * fogDensity * svitDist * svitDist * ( 0.45 + 1.15 * svitHeightFactor ) );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, clamp( svitFog, 0.0, 1.0 ) );
        #endif
        `,
      );
  };
  mat.needsUpdate = true;
}

export interface LiveLightingHandles {
  glassMaterials: Set<T.MeshStandardMaterial | T.MeshPhysicalMaterial>;
  lampMaterials: Set<T.MeshStandardMaterial>;
  ownedMaterials: Set<T.Material>;
  ownedTextures: Set<T.Texture>;
  shaderUniforms: ShaderLightingUniforms;
}

/**
 * Applies full procedural PBR texture quartets (Albedo + Normal + Roughness + AO) using
 * exact world-space meter-scale UV projection, foliage Subsurface Scattering, Fresnel Rim Lighting,
 * and height-aware Volumetric Fog without bloating the exported SVIT.glb image count.
 */
const sigCacheByHandles = new WeakMap<LiveLightingHandles, Map<string, T.Material>>();

export function applyCampusPbr(
  root: T.Object3D,
  textures: CampusTextureSet,
  handles: LiveLightingHandles,
  sharedMaterialMap?: Map<T.Material, T.Material>,
) {
  const materialMap = sharedMaterialMap ?? new Map<T.Material, T.Material>();
  let matBySig = sigCacheByHandles.get(handles);
  if (!matBySig) {
    matBySig = new Map<string, T.Material>();
    sigCacheByHandles.set(handles, matBySig);
  }

  const cloneWithMaps = (
    src: T.MeshStandardMaterial,
    opts: {
      variation?: boolean;
      maps?: CampusMaterialMaps;
      /** Physical tile size in meters [widthM, heightM] for world-space box projection. */
      tileMeters?: [number, number];
      normalScale?: number;
      aoIntensity?: number;
      roughness?: number;
      metalness?: number;
      envMapIntensity?: number;
      glass?: boolean;
      lamp?: boolean;
      sss?: boolean;
      rimScale?: number;
    },
  ) => {
    const existing = materialMap.get(src);
    if (existing) return existing;

    const [tw, th] = opts.tileMeters ?? [4, 4];
    const canDedupe = !opts.glass && !opts.lamp && !src.map && (!src.emissiveIntensity || src.emissive.getHex() === 0) && !src.polygonOffset && src.depthWrite && !(src instanceof T.MeshPhysicalMaterial);
    const sig = canDedupe
      ? `${src.color.getHexString()}|${opts.roughness ?? src.roughness}|${opts.metalness ?? src.metalness}|${src.transparent ? 1 : 0}|${src.opacity}|${src.side}|${opts.maps ? `${tw}x${th}:${opts.normalScale ?? 0.25}:${opts.aoIntensity ?? 0.55}:${opts.maps.map.uuid}` : "n"}|${opts.sss ? 1 : 0}|${opts.rimScale ?? 0}|${opts.envMapIntensity ?? src.envMapIntensity}`
      : "";
    if (sig) {
      const hit = matBySig.get(sig);
      if (hit) {
        materialMap.set(src, hit);
        return hit;
      }
    }

    const cloned = src.clone();
    // Managed & disposed via handles.ownedMaterials so deduplicated materials are never freed early.
    cloned.userData["shared"] = true;

    const hasMaps = Boolean(opts.maps);
    if (opts.maps) {
      cloned.map = opts.maps.map;
      cloned.normalMap = opts.maps.normalMap;
      const ns = opts.normalScale ?? 0.25;
      cloned.normalScale.set(ns, ns);
      cloned.roughnessMap = opts.maps.roughnessMap;
      cloned.aoMap = opts.maps.aoMap;
      cloned.aoMapIntensity = opts.aoIntensity ?? 0.55;
    }

    if (opts.roughness !== undefined) cloned.roughness = opts.roughness;
    if (opts.metalness !== undefined) cloned.metalness = opts.metalness;
    if (opts.envMapIntensity !== undefined) cloned.envMapIntensity = opts.envMapIntensity;

    if (opts.glass) {
      cloned.roughness = 0.08;
      cloned.metalness = 0.52;
      cloned.envMapIntensity = 1.9;
      handles.glassMaterials.add(cloned);
    }
    if (opts.lamp) {
      handles.lampMaterials.add(cloned);
    }

    enhanceStandardShader(cloned, handles.shaderUniforms, {
      finish: !opts.maps ? undefined : opts.maps === textures.scans?.stucco ? (src.color.getHex() === 0xe6dfd3 ? "corridor" : "paint")
        : opts.maps === textures.scans?.roof ? "slab" : opts.maps === textures.scans?.floor ? "tile" : undefined,
      variation: opts.variation,
      worldUv: hasMaps,
      uvScale: [1 / tw, 1 / th],
      sss: opts.sss,
      rimScale: opts.rimScale,
    });

    handles.ownedMaterials.add(cloned);
    materialMap.set(src, cloned);
    if (sig) matBySig.set(sig, cloned);
    return cloned;
  };

  root.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return;
    if (
      obj.name === "Room nameplates" ||
      obj.name === "campus-sky-dome" ||
      obj.userData["skipCampusPbr"] === true
    )
      return;
    if (Array.isArray(obj.material)) return;
    if (!(obj.material instanceof T.MeshStandardMaterial)) return;

    const hex = "#" + obj.material.color.getHexString();
    const isLamp = obj.userData["isLampBulb"] === true;

    if (isLamp) {
      obj.material = cloneWithMaps(obj.material, {
        roughness: 0.2,
        metalness: 0.05,
        lamp: true,
        rimScale: 0.3,
      });
      return;
    }

    // Lush foliage: velvety matte canopies, palm fronds & shrubs (kills glossy bowling-ball sheen!)
    if (
      obj.userData["isFoliage"] === true ||
      hex === "#3c7344" ||
      hex === "#3b7345" ||
      hex === "#40754e"
    ) {
      obj.material = cloneWithMaps(obj.material, {
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.14,
        sss: true,
        rimScale: 0.26,
      });
      return;
    }

    // Window glazing & curtain walls (clean Fresnel reflections + night emissive glow)
    if (
      hex === "#4d8296" ||
      hex === "#487d9e" ||
      hex === "#98d9e5" ||
      hex === "#41675f" ||
      hex === "#a1d6df" ||
      hex === "#3b667c" ||
      hex === "#2b5266" ||
      obj.userData["isWindowGlass"] === true
    ) {
      obj.material = cloneWithMaps(obj.material, {
        glass: true,
        rimScale: 1.25,
      });
      return;
    }

    const scans = textures.scans;
    if (scans) {
      // Scans contain their own albedo. A second coat of the editor's flat map colour
      // would multiply away most of the lighting response.
      const finish = (maps: CampusMaterialMaps, size: number, gain: number, tint: string,
        relief: number, roughness: number, variation = false) => {
        const mat = cloneWithMaps(obj.material, {
          maps, tileMeters: [size,size], normalScale: relief, aoIntensity: 0,
          roughness, metalness: 0, envMapIntensity: .65, rimScale: .07, variation,
        }) as T.MeshStandardMaterial;
        mat.color.set(tint).multiplyScalar(gain);
        obj.material = mat;
      };
      if (hex === "#2c3742" || hex === "#333d47") return finish(scans.asphalt, 6, .85, "#eef4ff", .65, 1, true);
      if (hex === "#dfd2b6") return finish(scans.grass, 11, .78, "#cad695", .5, 1, true);
      if (["#38693b","#517847","#3e7040"].includes(hex)) return finish(scans.grass, 4, .85, "#b2e68d", .85, 1, true);
      if (hex === "#d8b66f" || hex === "#e3c17a") return finish(scans.field, 7, 1.4, "#ffe3ba", .2, 1, true);
      if (hex === "#d5cfc3" || hex === "#b7bec2") return finish(scans.paver, 2.6, 1.4, "#fff9f2", .72, .96);
      if (hex === "#63462d") return finish(scans.bark, 1.45, .9, "#faefe3", .8, 1);
      if (["#856047","#8c5132","#8c4a2d","#b07d4f"].includes(hex)) return finish(scans.wood, 1.8, 2.6, "#ffeedc", .25, .54);
      if (obj.material.map === textures.terrazzo.map) return finish(scans.floor, 2.4, 3, "#edf5ff", .23, .65);
      if (["#e0d8c8","#e6dfce","#8c877d","#a69e90","#9b9a91","#c2bdb2"].includes(hex))
        return finish(scans.roof, 4, 1.6, "#f8faff", .2, 1);
      if ((hex === "#e6c992" || hex === "#b7a58e") && !obj.material.map)
        return finish(scans.stucco, 3.6, .92, hex, .14, .92);
      if (hex === "#e6dfd3" && !obj.material.map)
        return finish(scans.stucco, 3.6, .94, "#f5c895", .12, .87);
      if (["#f3e4c9","#e8dac0","#ede4d3","#ddd6c8","#fff2da"].includes(hex) && !obj.material.map)
        return finish(scans.stucco, 3.6, .86, "#f1d4a4", .12, .92);
      if (["#ae6839","#d99b58","#c99c66","#e1ae76","#7f2c4a","#6b3c8a","#2b4a66","#48535d"].includes(hex))
        return finish(scans.stucco, 3.6, 1.08, hex, .48, .95);
    }

    // Smooth dark asphalt roads (uniform 5m x 5m world tile, zero zebra stretching!)
    if (hex === "#2c3742" || hex === "#333d47") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.asphalt,
        tileMeters: [5.0, 5.0],
        normalScale: 0.22,
        aoIntensity: 0.45,
        roughness: 1.0,
        metalness: 0.03,
        envMapIntensity: 0.35,
        rimScale: 0.18,
      });
      return;
    }

    // Manicured campus lawns & courtyard grass (8m x 8m world tile -> smooth 4m mowing bands, zero moiré!)
    if (hex === "#38693b" || hex === "#517847" || hex === "#3e7040") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.grass,
        tileMeters: [8.0, 8.0],
        normalScale: 0.18,
        aoIntensity: 0.4,
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.16,
        sss: true,
        rimScale: 0.2,
      });
      return;
    }

    // Smooth sandy playground & seamless circular horizon terrain
    if (hex === "#d8b66f" || hex === "#e3c17a" || hex === "#dfd2b6") {
      const isHorizon = hex === "#dfd2b6";
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.playground,
        tileMeters: isHorizon ? [24.0, 24.0] : [12.0, 12.0],
        normalScale: isHorizon ? 0.1 : 0.16,
        aoIntensity: isHorizon ? 0.22 : 0.35,
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.18,
        rimScale: 0.08,
      });
      return;
    }

    // Crisp architectural concrete pavers & curbs (2.4m x 2.4m -> neat 0.6m x 0.6m slabs everywhere!)
    if (hex === "#d5cfc3" || hex === "#b7bec2") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.paver,
        tileMeters: [2.4, 2.4],
        normalScale: 0.3,
        aoIntensity: 0.55,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.28,
        rimScale: 0.22,
      });
      return;
    }

    // Smooth matte-satin basketball court acrylic sports surface
    if (hex === "#2d547a" || hex === "#b35b3c" || hex === "#35628e") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.court,
        tileMeters: [4.5, 4.5],
        normalScale: 0.16,
        aoIntensity: 0.28,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.42,
        rimScale: 0.3,
      });
      return;
    }

    // Rooftop waterproofing terrace (4m x 4m -> crisp 1m x 1m concrete slabs)
    if (hex === "#e0d8c8" || hex === "#e6dfce" || hex === "#e4e3d8") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.roof,
        tileMeters: [4.0, 4.0],
        normalScale: 0.28,
        aoIntensity: 0.5,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.28,
        rimScale: 0.25,
      });
      return;
    }

    // SVIT cream architectural stucco masonry & interior walls (smooth 6m x 6m plaster)
    if (
      hex === "#f3e4c9" ||
      hex === "#e6dfd3" ||
      hex === "#e8dac0" ||
      hex === "#ede4d3" ||
      hex === "#ddd6c8"
    ) {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.stucco,
        tileMeters: [6.0, 6.0],
        normalScale: 0.24,
        aoIntensity: 0.38,
        roughness: 1.0,
        metalness: 0.01,
        envMapIntensity: 0.28,
        rimScale: 0.32,
      });
      return;
    }

    // Terracotta / sandstone plinth & architectural bands (3.2m x 1.6m ashlar courses)
    if (hex === "#ae6839" || hex === "#d99b58" || hex === "#c99c66" || hex === "#e1ae76") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.terracotta,
        tileMeters: [3.2, 1.6],
        normalScale: 0.34,
        aoIntensity: 0.55,
        roughness: 1.0,
        metalness: 0.03,
        envMapIntensity: 0.34,
        rimScale: 0.4,
      });
      return;
    }

    // Crisp polished institutional terrazzo corridor & room flooring (2.4m x 2.4m -> clean 1.2m slabs!)
    if (hex === "#c4d6cf" || hex === "#dcc5a4" || hex === "#81bdb8" || hex === "#a5bbdb") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.terrazzo,
        tileMeters: [2.4, 2.4],
        normalScale: 0.16,
        aoIntensity: 0.38,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.44,
        rimScale: 0.22,
      });
      return;
    }

    // Surrounding hostel / canteen masonry (smooth 6m x 6m architectural stucco)
    if (hex === "#7f2c4a" || hex === "#6b3c8a" || hex === "#2b4a66" || hex === "#48535d") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.stucco,
        tileMeters: [6.0, 6.0],
        normalScale: 0.24,
        aoIntensity: 0.4,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.28,
        rimScale: 0.32,
      });
      return;
    }

    // Aluminum & architectural steelwork (crisp satin rim reflections)
    if (
      hex === "#a5ab9e" ||
      hex === "#abb9c0" ||
      hex === "#334e59" ||
      hex === "#2a353d" ||
      hex === "#253c48" ||
      hex === "#1f272b"
    ) {
      obj.material = cloneWithMaps(obj.material, {
        roughness: 0.3,
        metalness: 0.72,
        envMapIntensity: 1.15,
        rimScale: 0.9,
      });
    }
  });
}
