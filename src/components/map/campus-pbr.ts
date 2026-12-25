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
    rimIntensity: 0.34,
    sssColor: "#9ee86a",
    sssIntensity: 0.72,
    exposure: 0.98,
    envIntensity: 0.78,
    glassEmissive: "#000000",
    glassEmissiveIntensity: 0,
    lampIntensity: 0.25,
    bloomStrength: 0.14,
    bloomThreshold: 1.15,
    bloomRadius: 0.38,
    shaftOpacity: 0.055,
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
    sunIntensity: 3.55,
    sunPos: [210, 52, 92],
    fillColor: "#7e9cd1",
    fillIntensity: 0.72,
    hemiSky: "#ffcaa0",
    hemiGround: "#6b4f3c",
    hemiIntensity: 0.82,
    ambientIntensity: 0.12,
    rimColor: "#ffc98c",
    rimIntensity: 0.62,
    sssColor: "#ffd25a",
    sssIntensity: 1.25,
    exposure: 1.02,
    envIntensity: 0.72,
    glassEmissive: "#ffba6e",
    glassEmissiveIntensity: 0.45,
    lampIntensity: 2.6,
    bloomStrength: 0.28,
    bloomThreshold: 0.92,
    bloomRadius: 0.52,
    shaftOpacity: 0.115,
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
    rimIntensity: 0.48,
    sssColor: "#3d6b66",
    sssIntensity: 0.22,
    exposure: 1.06,
    envIntensity: 0.42,
    glassEmissive: "#ffc977",
    glassEmissiveIntensity: 0.95,
    lampIntensity: 4.4,
    bloomStrength: 0.38,
    bloomThreshold: 0.82,
    bloomRadius: 0.56,
    shaftOpacity: 0.028,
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

function periodicWorley(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let minD = 9;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ix + ox;
      const cy = iy + oy;
      const px = cx + hash2Periodic(cx, cy, cells, seed);
      const py = cy + hash2Periodic(cx, cy, cells, seed + 53);
      const dx = x - px;
      const dy = y - py;
      const d = dx * dx + dy * dy;
      if (d < minD) minD = d;
    }
  }
  return Math.min(1, Math.sqrt(minD));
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
  if (isAo) tex.channel = 0;
  tex.userData["shared"] = true;
  tex.needsUpdate = true;
  return tex;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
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

function buildContactAoTexture(): T.CanvasTexture {
  const size = 128;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, "rgba(12, 18, 22, 0.52)");
  grad.addColorStop(0.45, "rgba(12, 18, 22, 0.28)");
  grad.addColorStop(0.8, "rgba(12, 18, 22, 0.08)");
  grad.addColorStop(1.0, "rgba(12, 18, 22, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData["shared"] = true;
  tex.needsUpdate = true;
  return tex;
}

export function createCampusTextures(renderer: T.WebGLRenderer): CampusTextureSet {
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const sz = 128;
  const gsz = 64;

  // 1. Architectural stucco plaster (neutral white-cream tint multiplied by material.color)
  const stucco = synthesizePbrMaps(gsz, aniso, 1.25, (u, v) => {
    const macro = periodicFbm(u, v, 4, 3, 11);
    const fine = periodicFbm(u, v, 8, 2, 47);
    const h = macro * 0.65 + fine * 0.35;
    const tone = 236 + (h - 0.5) * 34;
    return {
      r: tone,
      g: tone - 2,
      b: tone - 6,
      height: h,
      rough: 0.78 + (1 - h) * 0.18,
      ao: 0.88 + h * 0.12,
    };
  });

  // 2. Coursed terracotta / sandstone masonry trim
  const terracotta = synthesizePbrMaps(sz, aniso, 2.2, (u, v) => {
    const rows = 4;
    const cols = 2;
    const ry = v * rows;
    const rowIdx = Math.floor(ry);
    const rx = (u + (rowIdx % 2) * 0.25) * cols;
    const fx = rx - Math.floor(rx);
    const fy = ry - rowIdx;
    const mortar = fx < 0.045 || fx > 0.955 || fy < 0.07 || fy > 0.93 ? 1 : 0;
    const grain = periodicFbm(u, v, 8, 2, 131);
    const blockVar = hash2Periodic(Math.floor(rx), rowIdx, rows, 211) * 0.12 - 0.06;
    const h = mortar ? 0.12 : 0.62 + grain * 0.32 + blockVar;
    const tone = mortar ? 186 : 232 + (grain - 0.5) * 34 + blockVar * 120;
    return {
      r: tone,
      g: tone - (mortar ? 8 : 5),
      b: tone - (mortar ? 16 : 11),
      height: h,
      rough: mortar ? 0.96 : 0.68 + (1 - grain) * 0.2,
      ao: mortar ? 0.62 : 0.88 + grain * 0.12,
    };
  });

  // 3. Weathered asphalt road with mineral aggregate & subtle tire sheen
  const asphalt = synthesizePbrMaps(gsz, aniso, 1.9, (u, v) => {
    const agg = periodicFbm(u, v, 8, 2, 307);
    const patch = periodicFbm(u, v, 3, 2, 419);
    const grit = periodicWorley(u, v, 10, 521);
    const h = agg * 0.5 + grit * 0.35 + patch * 0.15;
    const track = Math.pow(Math.sin(u * Math.PI * 2), 2) * 0.18;
    const lum = 195 + (h - 0.5) * 70 - track * 28;
    return {
      r: lum,
      g: lum + 2,
      b: lum + 6,
      height: h,
      rough: Math.max(0.45, Math.min(0.98, 0.88 - track * 0.9 + (agg - 0.5) * 0.24)),
      ao: 0.78 + h * 0.22,
    };
  });

  // 4. Striped campus lawn grass
  const grass = synthesizePbrMaps(gsz, aniso, 1.65, (u, v) => {
    const blade = periodicFbm(u, v, 12, 2, 613);
    const clump = periodicFbm(u, v, 4, 2, 719);
    const stripe = Math.floor(v * 4) % 2 === 0 ? 12 : -10;
    const h = blade * 0.65 + clump * 0.35;
    return {
      r: 222 + (h - 0.5) * 44 + stripe * 0.6,
      g: 232 + (h - 0.5) * 42 + stripe,
      b: 205 + (h - 0.5) * 34 + stripe * 0.4,
      height: h,
      rough: 0.86 + (1 - blade) * 0.14,
      ao: 0.76 + h * 0.24,
    };
  });

  // 5. Compacted sandy playground / laterite earth
  const playground = synthesizePbrMaps(gsz, aniso, 1.4, (u, v) => {
    const dune = periodicFbm(u, v, 4, 3, 829);
    const pebble = periodicWorley(u, v, 8, 907);
    const h = dune * 0.72 + pebble * 0.28;
    const tone = 232 + (h - 0.5) * 38;
    return {
      r: tone,
      g: tone - 6,
      b: tone - 18,
      height: h,
      rough: 0.88 + (1 - dune) * 0.11,
      ao: 0.82 + h * 0.18,
    };
  });

  // 6. Interlocking concrete pavers
  const paver = synthesizePbrMaps(sz, aniso, 2.3, (u, v) => {
    const rows = 8;
    const cols = 4;
    const ry = v * rows;
    const rIdx = Math.floor(ry);
    const rx = (u + (rIdx % 2) * 0.125) * cols;
    const fx = rx - Math.floor(rx);
    const fy = ry - rIdx;
    const joint = fx < 0.04 || fx > 0.96 || fy < 0.06 || fy > 0.94 ? 1 : 0;
    const grain = periodicFbm(u, v, 8, 2, 1013);
    const blockTint = hash2Periodic(Math.floor(rx), rIdx, rows, 1109) * 18 - 9;
    const h = joint ? 0.1 : 0.65 + grain * 0.28;
    const tone = joint ? 168 : 234 + blockTint + (grain - 0.5) * 18;
    return {
      r: tone,
      g: tone - 3,
      b: tone - 7,
      height: h,
      rough: joint ? 0.97 : 0.72 + (1 - grain) * 0.2,
      ao: joint ? 0.58 : 0.9 + grain * 0.1,
    };
  });

  // 7. Rooftop concrete waterproofing terrace tiles
  const roof = synthesizePbrMaps(sz, aniso, 1.9, (u, v) => {
    const grid = 4;
    const gx = (u * grid) % 1;
    const gy = (v * grid) % 1;
    const seam = gx < 0.03 || gx > 0.97 || gy < 0.03 || gy > 0.97 ? 1 : 0;
    const weather = periodicFbm(u, v, 4, 4, 1217);
    const h = seam ? 0.18 : 0.6 + weather * 0.34;
    const tone = seam ? 185 : 236 + (weather - 0.5) * 32;
    return {
      r: tone,
      g: tone - 4,
      b: tone - 10,
      height: h,
      rough: seam ? 0.96 : 0.74 + (1 - weather) * 0.22,
      ao: seam ? 0.64 : 0.88 + weather * 0.12,
    };
  });

  // 8. Acrylic sports court surface
  const court = synthesizePbrMaps(sz, aniso, 1.1, (u, v) => {
    const grain = periodicFbm(u, v, 16, 3, 1327);
    const h = 0.5 + (grain - 0.5) * 0.5;
    const tone = 238 + (grain - 0.5) * 24;
    return {
      r: tone,
      g: tone,
      b: tone + 2,
      height: h,
      rough: 0.44 + (1 - grain) * 0.26,
      ao: 0.9 + grain * 0.1,
    };
  });

  // 9. Institutional terrazzo interior flooring
  const terrazzo = synthesizePbrMaps(sz, aniso, 1.0, (u, v) => {
    const tiles = 2;
    const gx = (u * tiles) % 1;
    const gy = (v * tiles) % 1;
    const joint = gx < 0.025 || gx > 0.975 || gy < 0.025 || gy > 0.975 ? 1 : 0;
    const chip = periodicWorley(u, v, 16, 1451);
    const base = periodicFbm(u, v, 4, 3, 1511);
    const sparkle = chip < 0.24 ? -28 : 6;
    const h = joint ? 0.15 : 0.65 + base * 0.2;
    const tone = joint ? 182 : 240 + sparkle + (base - 0.5) * 14;
    return {
      r: tone,
      g: tone - 2,
      b: tone - 5,
      height: h,
      rough: joint ? 0.92 : chip < 0.24 ? 0.22 : 0.42 + (1 - base) * 0.18,
      ao: joint ? 0.68 : 0.92 + base * 0.08,
    };
  });

  const contactAo = buildContactAoTexture();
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
  };
}

/**
 * Injects Fresnel Rim Light + Height-aware Volumetric Fog (+ optional foliage Subsurface Scattering)
 * into MeshStandardMaterial while preserving full Three.js PBR, InstancedMesh, shadows, and AO.
 */
function enhanceStandardShader(
  mat: T.MeshStandardMaterial,
  shared: ShaderLightingUniforms,
  opts: { sss?: boolean; rimScale?: number },
) {
  const sss = opts.sss === true;
  const rimScale = opts.rimScale ?? 1.0;

  // Only 2 shared programs total (sss vs arch) instead of compiling 12+ duplicate shaders!
  mat.customProgramCacheKey = () => (sss ? "svit-pbr-sss" : "svit-pbr-arch");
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

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying float vSvitWorldY;
        `,
      )
      .replace(
        "#include <project_vertex>",
        /* glsl */ `
        #include <project_vertex>
        vec4 svitWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          svitWp = instanceMatrix * svitWp;
        #endif
        svitWp = modelMatrix * svitWp;
        vSvitWorldY = svitWp.y;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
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
        varying float vSvitWorldY;
        `,
      )
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `
        #include <lights_fragment_end>
        {
          vec3 vSunView = normalize( ( viewMatrix * vec4( uSunDir, 0.0 ) ).xyz );
          float ndv = clamp( dot( geometryNormal, geometryViewDir ), 0.0, 1.0 );
          // Schlick Fresnel Rim Lighting picking up sky/horizon atmospheric scatter
          float fresnel = pow( 1.0 - ndv, 3.2 );
          float skyUp = clamp( geometryNormal.y * 0.5 + 0.5, 0.15, 1.0 );
          reflectedLight.indirectSpecular += uRimColor * ( fresnel * uRimIntensity * uRimScale * skyUp );
          ${
            sss
              ? /* glsl */ `
          // Foliage Subsurface Scattering: forward translucency + wrap diffuse glow when backlit by sun
          float backScatter = pow( clamp( dot( geometryViewDir, -vSunView ), 0.0, 1.0 ), 2.6 );
          float wrap = clamp( ( dot( geometryNormal, vSunView ) + 0.55 ) / 1.55, 0.0, 1.0 );
          vec3 sssGlow = uSssColor * uSunColor * ( backScatter * 0.85 + wrap * 0.25 ) * uSssIntensity;
          reflectedLight.directDiffuse += sssGlow * diffuseColor.rgb * 0.9;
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
          float svitHeightFactor = exp( -max( 0.0, vSvitWorldY - uFogBaseHeight ) * uFogHeightFalloff );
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
 * Applies full procedural PBR texture quartets (Albedo + Normal + Roughness + AO),
 * foliage Subsurface Scattering, Fresnel Rim Lighting, and height-aware Volumetric Fog
 * directly inside the live viewer without bloating the exported SVIT.glb image count.
 */
export function applyCampusPbr(
  root: T.Object3D,
  textures: CampusTextureSet,
  handles: LiveLightingHandles,
) {
  const materialMap = new Map<T.Material, T.Material>();

  const cloneWithMaps = (
    src: T.MeshStandardMaterial,
    opts: {
      maps?: CampusMaterialMaps;
      normalScale?: number;
      aoIntensity?: number;
      roughness?: number;
      metalness?: number;
      envMapIntensity?: number;
      repeat?: [number, number];
      glass?: boolean;
      lamp?: boolean;
      sss?: boolean;
      rimScale?: number;
    },
  ) => {
    const existing = materialMap.get(src);
    if (existing) return existing;

    const cloned = src.clone();
    cloned.userData["shared"] = false;

    if (opts.maps) {
      const [rx, ry] = opts.repeat ?? [1, 1];
      const useScaled = (tex: T.CanvasTexture) => {
        if (rx === 1 && ry === 1) return tex;
        const copy = scaledTex(tex, rx, ry);
        handles.ownedTextures.add(copy);
        return copy;
      };
      cloned.map = useScaled(opts.maps.map);
      cloned.normalMap = useScaled(opts.maps.normalMap);
      const ns = opts.normalScale ?? 0.72;
      cloned.normalScale.set(ns, ns);
      cloned.roughnessMap = useScaled(opts.maps.roughnessMap);
      cloned.aoMap = useScaled(opts.maps.aoMap);
      cloned.aoMapIntensity = opts.aoIntensity ?? 0.65;
    }

    if (opts.roughness !== undefined) cloned.roughness = opts.roughness;
    if (opts.metalness !== undefined) cloned.metalness = opts.metalness;
    if (opts.envMapIntensity !== undefined) cloned.envMapIntensity = opts.envMapIntensity;

    if (opts.glass) {
      cloned.roughness = 0.08;
      cloned.metalness = 0.35;
      cloned.envMapIntensity = 1.65;
      handles.glassMaterials.add(cloned);
    }
    if (opts.lamp) {
      handles.lampMaterials.add(cloned);
    }

    enhanceStandardShader(cloned, handles.shaderUniforms, {
      sss: opts.sss,
      rimScale: opts.rimScale,
    });

    handles.ownedMaterials.add(cloned);
    materialMap.set(src, cloned);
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
        rimScale: 0.4,
      });
      return;
    }

    // Lush foliage: leafy canopies, palm fronds, courtyard shrubs -> Subsurface Scattering + Fresnel rim!
    if (
      obj.userData["isFoliage"] === true ||
      hex === "#3c7344" ||
      hex === "#3b7345" ||
      hex === "#40754e"
    ) {
      obj.material = cloneWithMaps(obj.material, {
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.38,
        sss: true,
        rimScale: 1.4,
      });
      return;
    }

    // Window glazing & curtain walls (Fresnel rim + emissive night glow + bloom trigger)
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
        rimScale: 1.65,
      });
      return;
    }

    // Asphalt roads
    if (hex === "#2c3742" || hex === "#333d47") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.asphalt,
        normalScale: 0.85,
        aoIntensity: 0.7,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.55,
        repeat: [2.5, 2.5],
        rimScale: 0.35,
      });
      return;
    }

    // Campus lawns & courtyard grass
    if (hex === "#38693b" || hex === "#517847" || hex === "#3e7040") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.grass,
        normalScale: 0.7,
        aoIntensity: 0.58,
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.32,
        repeat: [3, 3],
        sss: true,
        rimScale: 0.45,
      });
      return;
    }

    // Sandy playground & seamless circular horizon terrain
    if (hex === "#d8b66f" || hex === "#e3c17a" || hex === "#dfd2b6") {
      const isHorizon = hex === "#dfd2b6";
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.playground,
        normalScale: isHorizon ? 0.35 : 0.65,
        aoIntensity: isHorizon ? 0.35 : 0.55,
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.28,
        repeat: isHorizon ? [48, 48] : [8, 8],
        rimScale: 0.15,
      });
      return;
    }

    // Interlocking concrete pavers & curbs
    if (hex === "#d5cfc3" || hex === "#b7bec2") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.paver,
        normalScale: 0.85,
        aoIntensity: 0.72,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.4,
        repeat: [3, 3],
        rimScale: 0.45,
      });
      return;
    }

    // Basketball court acrylic sports surface
    if (hex === "#2d547a" || hex === "#b35b3c" || hex === "#35628e") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.court,
        normalScale: 0.45,
        aoIntensity: 0.42,
        roughness: 1.0,
        metalness: 0.06,
        envMapIntensity: 0.65,
        repeat: [3, 2],
        rimScale: 0.55,
      });
      return;
    }

    // Rooftop waterproofing terrace (extruded slabs use meter UVs; instanced walls use unit UVs)
    if (hex === "#e0d8c8" || hex === "#e6dfce" || hex === "#e4e3d8") {
      const isExtrudedSlab = obj.geometry instanceof T.ExtrudeGeometry;
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.roof,
        normalScale: 0.68,
        aoIntensity: 0.65,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.38,
        repeat: isExtrudedSlab ? [0.09, 0.09] : [1.2, 1.2],
        rimScale: 0.55,
      });
      return;
    }

    // SVIT cream stucco masonry & parapet walls
    if (
      hex === "#f3e4c9" ||
      hex === "#e6dfd3" ||
      hex === "#e8dac0" ||
      hex === "#ede4d3" ||
      hex === "#ddd6c8"
    ) {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.stucco,
        normalScale: 0.65,
        aoIntensity: 0.55,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.48,
        repeat: [1.5, 1.5],
        rimScale: 0.85,
      });
      return;
    }

    // Terracotta / sandstone plinth & architectural bands
    if (hex === "#ae6839" || hex === "#d99b58" || hex === "#c99c66" || hex === "#e1ae76") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.terracotta,
        normalScale: 0.92,
        aoIntensity: 0.72,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 0.52,
        repeat: [1.5, 1.5],
        rimScale: 0.95,
      });
      return;
    }

    // Terrazzo corridor & room flooring
    if (hex === "#c4d6cf" || hex === "#dcc5a4" || hex === "#81bdb8" || hex === "#a5bbdb") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.terrazzo,
        normalScale: 0.38,
        aoIntensity: 0.42,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 0.62,
        repeat: [1, 1],
        rimScale: 0.4,
      });
      return;
    }

    // Surrounding hostel / canteen masonry
    if (hex === "#7f2c4a" || hex === "#6b3c8a" || hex === "#2b4a66" || hex === "#48535d") {
      obj.material = cloneWithMaps(obj.material, {
        maps: textures.stucco,
        normalScale: 0.68,
        aoIntensity: 0.6,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.44,
        repeat: [3, 2],
        rimScale: 0.75,
      });
      return;
    }

    // Aluminum & architectural steelwork (crisp rim reflections)
    if (
      hex === "#a5ab9e" ||
      hex === "#abb9c0" ||
      hex === "#334e59" ||
      hex === "#2a353d" ||
      hex === "#253c48" ||
      hex === "#1f272b"
    ) {
      obj.material = cloneWithMaps(obj.material, {
        roughness: 0.28,
        metalness: 0.72,
        envMapIntensity: 1.28,
        rimScale: 1.25,
      });
    }
  });
}
