import * as T from "three";

export type LightingMood = "day" | "golden" | "night";

export interface CampusTextureSet {
  stucco: T.CanvasTexture;
  stuccoBump: T.CanvasTexture;
  terracotta: T.CanvasTexture;
  asphalt: T.CanvasTexture;
  asphaltRough: T.CanvasTexture;
  grass: T.CanvasTexture;
  playground: T.CanvasTexture;
  paver: T.CanvasTexture;
  roof: T.CanvasTexture;
  court: T.CanvasTexture;
  terrazzo: T.CanvasTexture;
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
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  fillColor: string;
  fillIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  ambientIntensity: number;
  exposure: number;
  envIntensity: number;
  glassEmissive: string;
  glassEmissiveIntensity: number;
  lampIntensity: number;
}

export const MOOD_PRESETS: Record<LightingMood, MoodPreset> = {
  day: {
    id: "day",
    label: "Daylight",
    skyZenith: "#2c6ea8",
    skyHorizon: "#c9dfee",
    skyGround: "#c7d3de",
    fogColor: "#c9deec",
    fogDensity: 0.00145,
    sunColor: "#fff4df",
    sunIntensity: 2.85,
    sunPos: [140, 165, 125],
    fillColor: "#b8d7f5",
    fillIntensity: 0.85,
    hemiSky: "#d7ecff",
    hemiGround: "#a89878",
    hemiIntensity: 1.05,
    ambientIntensity: 0.18,
    exposure: 1.02,
    envIntensity: 0.72,
    glassEmissive: "#000000",
    glassEmissiveIntensity: 0,
    lampIntensity: 0.15,
  },
  golden: {
    id: "golden",
    label: "Golden hour",
    skyZenith: "#253e6c",
    skyHorizon: "#f2a672",
    skyGround: "#8f6f58",
    fogColor: "#e6a77c",
    fogDensity: 0.00185,
    sunColor: "#ffbe7a",
    sunIntensity: 3.15,
    sunPos: [215, 58, 92],
    fillColor: "#8ea8d8",
    fillIntensity: 0.72,
    hemiSky: "#ffcda1",
    hemiGround: "#6f5340",
    hemiIntensity: 0.82,
    ambientIntensity: 0.16,
    exposure: 1.05,
    envIntensity: 0.68,
    glassEmissive: "#ffba6e",
    glassEmissiveIntensity: 0.42,
    lampIntensity: 1.9,
  },
  night: {
    id: "night",
    label: "Night",
    skyZenith: "#070f22",
    skyHorizon: "#1c2d4a",
    skyGround: "#101a2b",
    fogColor: "#142238",
    fogDensity: 0.0019,
    sunColor: "#9ab9ec",
    sunIntensity: 1.05,
    sunPos: [-90, 120, -105],
    fillColor: "#4f6d9e",
    fillIntensity: 0.45,
    hemiSky: "#344e78",
    hemiGround: "#231e18",
    hemiIntensity: 0.62,
    ambientIntensity: 0.22,
    exposure: 1.08,
    envIntensity: 0.42,
    glassEmissive: "#ffd592",
    glassEmissiveIntensity: 1.15,
    lampIntensity: 3.2,
  },
};

function makeRng(seedStart: number) {
  let seed = seedStart >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeCanvas(size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return canvas;
}

function configureTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  srgb: boolean,
  repeatX = 1,
  repeatY = 1,
) {
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
  tex.userData["shared"] = true;
  tex.needsUpdate = true;
  return tex;
}

/** Deterministic seamless stucco albedo + bump maps for SVIT masonry. */
function buildStuccoTextures(aniso: number) {
  const size = 256;
  const colorCanvas = makeCanvas(size);
  const bumpCanvas = makeCanvas(size);
  const c = colorCanvas.getContext("2d")!;
  const b = bumpCanvas.getContext("2d")!;
  const rng = makeRng(4109);

  c.fillStyle = "#f4efe5";
  c.fillRect(0, 0, size, size);
  b.fillStyle = "#808080";
  b.fillRect(0, 0, size, size);

  // Subtle trowel blotches wrapped across edges for seamless tiling
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 8 + rng() * 24;
    const tone = rng() > 0.5 ? 255 : 212;
    const bTone = rng() > 0.5 ? 148 : 112;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx + r < 0 || cx - r > size || cy + r < 0 || cy - r > size) continue;
        c.fillStyle = `rgba(${tone},${tone - 4},${tone - 10},0.055)`;
        c.beginPath();
        c.arc(cx, cy, r, 0, Math.PI * 2);
        c.fill();
        b.fillStyle = `rgba(${bTone},${bTone},${bTone},0.06)`;
        b.beginPath();
        b.arc(cx, cy, r * 0.75, 0, Math.PI * 2);
        b.fill();
      }
    }
  }

  // Fine sand grain
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const light = rng() > 0.5;
    c.fillStyle = light ? "rgba(255,252,245,0.12)" : "rgba(130,118,98,0.08)";
    c.fillRect(x, y, 1.5, 1.5);
    b.fillStyle = light ? "rgba(180,180,180,0.18)" : "rgba(85,85,85,0.18)";
    b.fillRect(x, y, 1.4, 1.4);
  }

  return {
    stucco: configureTex(colorCanvas, aniso, true, 1, 1),
    stuccoBump: configureTex(bumpCanvas, aniso, false, 1, 1),
  };
}

/** Coursed sandstone/terracotta trim texture for plinths and architectural bands. */
function buildTerracottaTexture(aniso: number) {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const rng = makeRng(7211);

  ctx.fillStyle = "#e8dfd2";
  ctx.fillRect(0, 0, size, size);

  const rows = 4;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 2;
    const cw = size / cols;
    const offset = r % 2 === 0 ? 0 : cw / 2;
    for (let col = -1; col <= cols; col++) {
      const shade = 222 + Math.floor((rng() - 0.5) * 28);
      ctx.fillStyle = `rgb(${shade},${shade - 6},${shade - 14})`;
      ctx.fillRect(col * cw + offset + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  ctx.strokeStyle = "rgba(100,74,52,0.28)";
  ctx.lineWidth = 2;
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * rh);
    ctx.lineTo(size, r * rh);
    ctx.stroke();
  }
  for (let i = 0; i < 4200; i++) {
    const v = rng() > 0.5 ? 255 : 95;
    ctx.fillStyle = `rgba(${v},${v},${v},0.07)`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }
  return configureTex(canvas, aniso, true, 1, 1);
}

/** Realistic weathered campus asphalt with mineral aggregate & subtle roughness. */
function buildAsphaltTextures(aniso: number) {
  const size = 256;
  const colorCanvas = makeCanvas(size);
  const roughCanvas = makeCanvas(size);
  const c = colorCanvas.getContext("2d")!;
  const r = roughCanvas.getContext("2d")!;
  const rng = makeRng(9931);

  c.fillStyle = "#c8ccd0";
  c.fillRect(0, 0, size, size);
  r.fillStyle = "#d8d8d8";
  r.fillRect(0, 0, size, size);

  for (let i = 0; i < 9000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 0.8 + rng() * 1.9;
    const lum = 148 + Math.floor((rng() - 0.5) * 90);
    c.fillStyle = `rgb(${lum},${lum + 2},${lum + 5})`;
    c.fillRect(x, y, s, s);
    const rv = 190 + Math.floor((rng() - 0.5) * 60);
    r.fillStyle = `rgb(${rv},${rv},${rv})`;
    r.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 140; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 10 + rng() * 22;
    c.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.035)" : "rgba(40,48,58,0.05)";
    c.beginPath();
    c.arc(x, y, rad, 0, Math.PI * 2);
    c.fill();
  }
  return {
    asphalt: configureTex(colorCanvas, aniso, true, 1, 1),
    asphaltRough: configureTex(roughCanvas, aniso, false, 1, 1),
  };
}

/** Multi-tone campus lawn with organic blade texture and subtle mowed striping. */
function buildGrassTexture(aniso: number) {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const rng = makeRng(2801);

  ctx.fillStyle = "#d6dfc7";
  ctx.fillRect(0, 0, size, size);

  // Subtle alternating lawn mower stripes
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,240,0.08)" : "rgba(40,68,32,0.075)";
    ctx.fillRect(0, (i * size) / 4, size, size / 4);
  }

  for (let i = 0; i < 750; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 6 + rng() * 18;
    ctx.fillStyle = rng() > 0.5 ? "rgba(225,245,190,0.07)" : "rgba(48,80,38,0.08)";
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const h = 2 + rng() * 4;
    ctx.fillStyle = rng() > 0.45 ? "rgba(232,248,195,0.22)" : "rgba(38,68,28,0.2)";
    ctx.fillRect(x, y, 1, h);
  }
  return configureTex(canvas, aniso, true, 1, 1);
}

/** Warm compacted earth/laterite texture for the campus playground & ground apron. */
function buildPlaygroundTexture(aniso: number) {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const rng = makeRng(5503);

  ctx.fillStyle = "#ede3cf";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 480; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 8 + rng() * 24;
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,248,232,0.07)" : "rgba(148,118,74,0.065)";
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 5500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,250,240,0.16)" : "rgba(128,96,58,0.14)";
    ctx.fillRect(x, y, 1.5, 1.2);
  }
  return configureTex(canvas, aniso, true, 1, 1);
}

/** Architectural interlocking concrete paver texture for walkways & plazas. */
function buildPaverTexture(aniso: number) {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const rng = makeRng(6113);

  ctx.fillStyle = "#cfcac0";
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw / 2);
    for (let col = -1; col <= cols; col++) {
      const lum = 228 + Math.floor((rng() - 0.5) * 18);
      ctx.fillStyle = `rgb(${lum},${lum - 3},${lum - 7})`;
      ctx.fillRect(col * cw + off + 1.5, r * rh + 1.5, cw - 3, rh - 3);
    }
  }
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.09)" : "rgba(95,88,78,0.07)";
    ctx.fillRect(rng() * size, rng() * size, 1.3, 1.3);
  }
  return configureTex(canvas, aniso, true, 1, 1);
}

/** Waterproofed concrete terrace texture with subtle expansion joints for rooftops. */
function buildRoofTexture(aniso: number) {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const rng = makeRng(8231);

  ctx.fillStyle = "#ece6da";
  ctx.fillRect(0, 0, size, size);

  // Faint weathering & thermal tile squares
  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const lum = 232 + Math.floor((rng() - 0.5) * 14);
      ctx.fillStyle = `rgb(${lum},${lum - 4},${lum - 10})`;
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
    }
  }
  ctx.strokeStyle = "rgba(115,108,96,0.28)";
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  for (let i = 0; i < 3800; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.09)" : "rgba(105,98,86,0.08)";
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }
  return configureTex(canvas, aniso, true, 1, 1);
}

/** Subtle matte acrylic sports-court grain. */
function buildCourtTexture(aniso: number) {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const rng = makeRng(3313);
  ctx.fillStyle = "#eaeef2";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 5800; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.14)" : "rgba(40,56,74,0.08)";
    ctx.fillRect(rng() * size, rng() * size, 1.4, 1.4);
  }
  return configureTex(canvas, aniso, true, 1, 1);
}

/** Clean institutional terrazzo tile grid for interior corridors & rooms. */
function buildTerrazzoTexture(aniso: number) {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d")!;
  const rng = makeRng(1987);
  ctx.fillStyle = "#f2eee6";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 0.6 + rng() * 1.9;
    ctx.fillStyle = i % 3 === 0 ? "rgba(160,154,142,0.28)" : "rgba(218,212,202,0.34)";
    ctx.fillRect(x, y, s, s * 0.8);
  }
  ctx.strokeStyle = "rgba(148,142,130,0.26)";
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= size; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  return configureTex(canvas, aniso, true, 1, 1);
}

export function createCampusTextures(renderer: T.WebGLRenderer): CampusTextureSet {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const { stucco, stuccoBump } = buildStuccoTextures(aniso);
  const terracotta = buildTerracottaTexture(aniso);
  const { asphalt, asphaltRough } = buildAsphaltTextures(aniso);
  const grass = buildGrassTexture(aniso);
  const playground = buildPlaygroundTexture(aniso);
  const paver = buildPaverTexture(aniso);
  const roof = buildRoofTexture(aniso);
  const court = buildCourtTexture(aniso);
  const terrazzo = buildTerrazzoTexture(aniso);
  const all = [
    stucco,
    stuccoBump,
    terracotta,
    asphalt,
    asphaltRough,
    grass,
    playground,
    paver,
    roof,
    court,
    terrazzo,
  ];
  return {
    stucco,
    stuccoBump,
    terracotta,
    asphalt,
    asphaltRough,
    grass,
    playground,
    paver,
    roof,
    court,
    terrazzo,
    dispose() {
      for (const tex of all) tex.dispose();
    },
  };
}

/** Creates a lightweight procedural sky dome shader with smooth gradient, sun disc, soft haze & night stars. */
export function createSkyDome(mood: LightingMood) {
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
      uSunStrength: { value: mood === "night" ? 0.16 : mood === "golden" ? 1.15 : 0.72 },
      uStarStrength: { value: mood === "night" ? 0.9 : 0.0 },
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
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;
        vec3 sky = h >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.52))
          : mix(uHorizon, uGround, pow(clamp(-h, 0.0, 1.0), 0.45));

        // Soft Mie-like atmospheric horizon glow around the sun
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        sky += uSunColor * pow(sunAmt, 8.0) * 0.24 * uSunStrength;
        sky += uSunColor * pow(sunAmt, 220.0) * 1.15 * uSunStrength;

        // Subtle high-altitude cirrus streaks in daylight/golden hour
        if (h > 0.08 && uStarStrength < 0.2) {
          vec2 uv = d.xz / (h + 0.35) * 2.2;
          float band = sin(uv.x * 1.7 + sin(uv.y * 2.3) * 0.8) * 0.5 + 0.5;
          float wisps = smoothstep(0.66, 0.96, band) * smoothstep(0.08, 0.35, h) * 0.12;
          sky = mix(sky, vec3(1.0, 0.97, 0.94), wisps);
        }

        // Crisp subtle stars at night
        if (uStarStrength > 0.01 && h > 0.06) {
          vec2 grid = floor(d.xz / (h + 0.25) * 130.0);
          float s = hash(grid);
          float star = smoothstep(0.9965, 1.0, s) * smoothstep(0.06, 0.3, h);
          sky += vec3(0.86, 0.92, 1.0) * star * uStarStrength;
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const mesh = new T.Mesh(new T.SphereGeometry(950, 32, 20), mat);
  mesh.name = "campus-sky-dome";
  mesh.frustumCulled = false;
  return { mesh, material: mat };
}

/** Bakes a fast procedural PMREM environment texture so glass & metals show crisp sky reflections. */
export function buildCampusEnvironment(renderer: T.WebGLRenderer, mood: LightingMood) {
  const pmrem = new T.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new T.Scene();
  const { mesh, material } = createSkyDome(mood);
  envScene.add(mesh);
  // Subtle warm bounce disc below horizon for realistic architectural underside reflections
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

/** Clones texture with custom repeat scaling (shared GPU image buffer, zero memory duplication). */
export function scaledTex(base: T.CanvasTexture, repeatX: number, repeatY: number) {
  const tex = base.clone();
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  tex.userData["shared"] = false;
  return tex;
}

export interface LiveLightingHandles {
  glassMaterials: Set<T.MeshStandardMaterial | T.MeshPhysicalMaterial>;
  lampMaterials: Set<T.MeshStandardMaterial>;
  ownedMaterials: Set<T.Material>;
  ownedTextures: Set<T.Texture>;
}

/**
 * Applies rich procedural PBR textures & physically-based glass/metal tuning directly
 * in the live viewer without bloating the exported SVIT.glb image count.
 */
export function applyCampusPbr(
  root: T.Object3D,
  textures: CampusTextureSet,
  handles: LiveLightingHandles,
) {
  const materialMap = new Map<T.Material, T.Material>();

  const cloneWithTex = (
    src: T.MeshStandardMaterial,
    opts: {
      map?: T.CanvasTexture;
      bumpMap?: T.CanvasTexture;
      bumpScale?: number;
      roughnessMap?: T.CanvasTexture;
      roughness?: number;
      metalness?: number;
      envMapIntensity?: number;
      repeat?: [number, number];
      glass?: boolean;
      lamp?: boolean;
    },
  ) => {
    const key = src;
    const existing = materialMap.get(key);
    if (existing) return existing;

    const cloned = src.clone();
    cloned.userData["shared"] = false;
    if (opts.map) {
      const [rx, ry] = opts.repeat ?? [1, 1];
      const map = rx === 1 && ry === 1 ? opts.map : scaledTex(opts.map, rx, ry);
      if (map !== opts.map) handles.ownedTextures.add(map);
      cloned.map = map;
    }
    if (opts.bumpMap) {
      const [rx, ry] = opts.repeat ?? [1, 1];
      const bm = rx === 1 && ry === 1 ? opts.bumpMap : scaledTex(opts.bumpMap, rx, ry);
      if (bm !== opts.bumpMap) handles.ownedTextures.add(bm);
      cloned.bumpMap = bm;
      cloned.bumpScale = opts.bumpScale ?? 0.025;
    }
    if (opts.roughnessMap) {
      const [rx, ry] = opts.repeat ?? [1, 1];
      const rm = rx === 1 && ry === 1 ? opts.roughnessMap : scaledTex(opts.roughnessMap, rx, ry);
      if (rm !== opts.roughnessMap) handles.ownedTextures.add(rm);
      cloned.roughnessMap = rm;
    }
    if (opts.roughness !== undefined) cloned.roughness = opts.roughness;
    if (opts.metalness !== undefined) cloned.metalness = opts.metalness;
    if (opts.envMapIntensity !== undefined) cloned.envMapIntensity = opts.envMapIntensity;
    if (opts.glass) {
      cloned.roughness = 0.07;
      cloned.metalness = 0.35;
      cloned.envMapIntensity = 1.65;
      handles.glassMaterials.add(cloned);
    }
    if (opts.lamp) {
      handles.lampMaterials.add(cloned);
    }
    cloned.needsUpdate = true;
    handles.ownedMaterials.add(cloned);
    materialMap.set(key, cloned);
    return cloned;
  };

  root.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return;
    if (obj.name === "Room nameplates" || obj.name === "campus-sky-dome") return;
    if (Array.isArray(obj.material)) return;
    if (!(obj.material instanceof T.MeshStandardMaterial)) return;

    const hex = "#" + obj.material.color.getHexString();
    const isLamp = obj.userData["isLampBulb"] === true;

    if (isLamp) {
      obj.material = cloneWithTex(obj.material, {
        roughness: 0.25,
        metalness: 0.05,
        lamp: true,
      });
      return;
    }

    // Glass glazing & curtain walls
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
      obj.material = cloneWithTex(obj.material, {
        glass: true,
      });
      return;
    }

    // Asphalt roads
    if (hex === "#2c3742" || hex === "#333d47") {
      obj.material = cloneWithTex(obj.material, {
        map: textures.asphalt,
        roughnessMap: textures.asphaltRough,
        roughness: 0.94,
        metalness: 0.04,
        envMapIntensity: 0.45,
        repeat: [2, 2],
      });
      return;
    }

    // Campus lawns & courtyard grass
    if (hex === "#38693b" || hex === "#517847" || hex === "#3e7040") {
      obj.material = cloneWithTex(obj.material, {
        map: textures.grass,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.3,
        repeat: [3, 3],
      });
      return;
    }

    // Sandy playground & ground apron / horizon disc
    if (hex === "#d8b66f" || hex === "#e3c17a" || hex === "#dfd2b6") {
      const isHorizon = hex === "#dfd2b6";
      obj.material = cloneWithTex(obj.material, {
        map: textures.playground,
        roughness: 0.97,
        metalness: 0.0,
        envMapIntensity: 0.25,
        repeat: isHorizon ? [56, 56] : [8, 8],
      });
      return;
    }

    // Concrete walkways & curbs
    if (hex === "#d5cfc3" || hex === "#b7bec2") {
      obj.material = cloneWithTex(obj.material, {
        map: textures.paver,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.35,
        repeat: [3, 3],
      });
      return;
    }

    // Basketball court surface
    if (hex === "#2d547a" || hex === "#b35b3c" || hex === "#35628e") {
      obj.material = cloneWithTex(obj.material, {
        map: textures.court,
        roughness: 0.62,
        metalness: 0.05,
        envMapIntensity: 0.55,
        repeat: [3, 2],
      });
      return;
    }

    // Rooftop waterproofing terrace (extruded slabs use meter UVs; instanced walls use unit UVs)
    if (hex === "#e0d8c8" || hex === "#e6dfce" || hex === "#e4e3d8") {
      const isExtrudedSlab = obj.geometry instanceof T.ExtrudeGeometry;
      obj.material = cloneWithTex(obj.material, {
        map: textures.roof,
        bumpMap: textures.stuccoBump,
        bumpScale: 0.018,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.35,
        repeat: isExtrudedSlab ? [0.09, 0.09] : [1.2, 1.2],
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
      obj.material = cloneWithTex(obj.material, {
        map: textures.stucco,
        bumpMap: textures.stuccoBump,
        bumpScale: 0.022,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.45,
        repeat: [1.5, 1.5],
      });
      return;
    }

    // Terracotta / sandstone plinth & cornice accents
    if (hex === "#ae6839" || hex === "#d99b58" || hex === "#c99c66" || hex === "#e1ae76") {
      obj.material = cloneWithTex(obj.material, {
        map: textures.terracotta,
        bumpMap: textures.stuccoBump,
        bumpScale: 0.028,
        roughness: 0.72,
        metalness: 0.05,
        envMapIntensity: 0.5,
        repeat: [1.5, 1.5],
      });
      return;
    }

    // Interior corridor/room floors
    if (hex === "#c4d6cf" || hex === "#dcc5a4" || hex === "#81bdb8" || hex === "#a5bbdb") {
      obj.material = cloneWithTex(obj.material, {
        map: textures.terrazzo,
        roughness: 0.58,
        metalness: 0.04,
        envMapIntensity: 0.55,
        repeat: [1, 1],
      });
      return;
    }

    // Hostel / surrounding building masonry (subtle plaster grain)
    if (hex === "#7f2c4a" || hex === "#6b3c8a" || hex === "#2b4a66" || hex === "#48535d") {
      obj.material = cloneWithTex(obj.material, {
        map: textures.stucco,
        bumpMap: textures.stuccoBump,
        bumpScale: 0.025,
        roughness: 0.82,
        metalness: 0.04,
        envMapIntensity: 0.42,
        repeat: [3, 2],
      });
      return;
    }

    // Aluminum / steel architectural metalwork
    if (
      hex === "#a5ab9e" ||
      hex === "#abb9c0" ||
      hex === "#334e59" ||
      hex === "#2a353d" ||
      hex === "#253c48" ||
      hex === "#1f272b"
    ) {
      obj.material = cloneWithTex(obj.material, {
        roughness: 0.3,
        metalness: 0.68,
        envMapIntensity: 1.2,
      });
    }
  });
}
