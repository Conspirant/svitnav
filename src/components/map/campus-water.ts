import * as T from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { entranceFacade } from "@/lib/map/entrance-facade";
import type { Floor, MapObject } from "@/lib/map/types";
import { MOOD_PRESETS, type GraphicsQuality, type LightingMood } from "./campus-pbr";
import { planRing } from "./slab-shapes";

// ---------------------------------------------------------------------------
// 1. Courtyard Reflecting Pool: Planar Reflection + Fresnel + Normal Ripples + Water Caustics
// ---------------------------------------------------------------------------

export interface ReflectingPoolHandle {
  group: T.Group;
  update: (timeSec: number) => void;
  applyMood: (mood: LightingMood) => void;
  setQuality: (quality: GraphicsQuality) => void;
  setReflectionPaused: (paused: boolean) => void;
  markReflectionDirty: () => void;
  setVisibleForFloor: (visible: boolean) => void;
  dispose: () => void;
}

const WATER_REFLECTOR_SHADER = {
  name: "SvitWaterReflectorShader",
  uniforms: {
    color: { value: new T.Color("#1f6f7f") },
    tDiffuse: { value: null as T.Texture | null },
    textureMatrix: { value: new T.Matrix4() },
    uTime: { value: 0 },
    uSunDir: { value: new T.Vector3(0.6, 0.7, 0.4).normalize() },
    uSunColor: { value: new T.Color("#fff4de") },
    uSkyColor: { value: new T.Color("#cce1f0") },
    uReflectStrength: { value: 0.92 },
    uHasPlanar: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vReflUv;
    varying vec3 vWorldPos;
    varying vec2 vUv;

    void main() {
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      vReflUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;
    uniform float uReflectStrength;
    uniform float uHasPlanar;

    varying vec4 vReflUv;
    varying vec3 vWorldPos;
    varying vec2 vUv;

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

    // Animated dual-layer heightfield for ripple normal mapping
    float waveHeight(vec2 p, float t) {
      float w1 = noise(p * 1.15 + vec2(t * 0.42, t * 0.28));
      float w2 = sin(p.x * 2.1 + t * 1.35) * cos(p.y * 1.7 - t * 1.05) * 0.22;
      float rA = length(p - vec2(-4.2, 0.0));
      float rB = length(p - vec2(4.2, 0.0));
      float ringA = sin(rA * 5.2 - t * 3.8) * exp(-rA * 0.32) * 0.28;
      float ringB = sin(rB * 5.2 - t * 3.8) * exp(-rB * 0.32) * 0.28;
      return w1 * 0.48 + w2 + ringA + ringB;
    }

    // Fast dual-wave caustic interference network (crisp sunlit water caustics)
    float causticNet(vec2 p, float t) {
      vec2 a = p * 1.4 + vec2(t * 0.45, -t * 0.32);
      vec2 b = p * 1.85 + vec2(-t * 0.38, t * 0.41);
      float w = sin(a.x + sin(a.y * 1.25)) + cos(a.y + cos(a.x * 1.15));
      float w2 = sin(b.x * 1.1 - cos(b.y)) + cos(b.y * 1.2 + sin(b.x));
      float ridges = 1.0 - abs(w + w2) * 0.28;
      return pow(clamp(ridges, 0.0, 1.0), 4.2);
    }

    void main() {
      vec2 wp = vWorldPos.xz - vec2(63.0, 59.1);
      float e = 0.09;
      float hc = waveHeight(wp, uTime);
      float hx = waveHeight(wp + vec2(e, 0.0), uTime);
      float hz = waveHeight(wp + vec2(0.0, e), uTime);
      vec3 N = normalize(vec3((hc - hx) * 0.82, 1.0, (hc - hz) * 0.82));

      vec3 V = normalize(cameraPosition - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);

      // Schlick Fresnel reflectivity: calm mirror-neat reflection at grazing angles, subtle caustics below
      float ndv = clamp(dot(N, V), 0.0, 1.0);
      float fresnel = 0.14 + 0.86 * pow(1.0 - ndv, 3.0);

      vec4 distortedUv = vReflUv;
      distortedUv.xy += N.xz * distortedUv.w * 0.022;
      vec3 planarRefl = uHasPlanar > 0.5
        ? texture2DProj(tDiffuse, distortedUv).rgb
        : uSkyColor * 0.72;

      float caustics = causticNet(wp + N.xz * 0.25, uTime);
      vec3 deepWater = color * (0.56 + 0.36 * max(dot(N, L), 0.0));
      vec3 bedWithCaustics = deepWater + mix(vec3(0.42, 0.86, 0.92), uSunColor, 0.28) * caustics * 0.3;

      vec3 col = mix(bedWithCaustics, planarRefl * mix(0.9, 1.0, fresnel), clamp(fresnel * uReflectStrength + 0.3, 0.0, 0.94));

      // Subtle shoreline meniscus ring
      float edgeX = min(vUv.x, 1.0 - vUv.x);
      float edgeY = min(vUv.y, 1.0 - vUv.y);
      float foam = (1.0 - smoothstep(0.0, 0.032, min(edgeX, edgeY))) * 0.18;
      col += uSkyColor * foam;

      // Delicate fountain splash rings right around the two jets
      float dA = length(wp - vec2(-4.2, 0.0));
      float dB = length(wp - vec2(4.2, 0.0));
      float splashA = exp(-dA * 2.2) * (0.45 + 0.35 * sin(dA * 10.0 - uTime * 5.2));
      float splashB = exp(-dB * 2.2) * (0.45 + 0.35 * sin(dB * 10.0 - uTime * 5.2));
      col = mix(col, vec3(0.92, 0.97, 1.0), clamp((splashA + splashB) * 0.55, 0.0, 0.55));

      // Crisp HDR specular sun glint (triggers soft emissive bloom)
      float spec = pow(max(dot(N, H), 0.0), 220.0);
      col += uSunColor * spec * 1.45;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const FOUNTAIN_SPRAY_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewV = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FOUNTAIN_SPRAY_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewV;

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

  void main() {
    float v = vUv.y;
    float radial = vUv.x * 6.28318;
    float streaks = noise(vec2(sin(radial) * 3.5 + cos(radial) * 3.5, v * 5.0 - uTime * 3.2));
    float mist = noise(vec2(vUv.x * 10.0, v * 7.0 - uTime * 4.5));
    float vFade = smoothstep(0.0, 0.16, v) * (1.0 - smoothstep(0.62, 1.0, v));
    float rimFade = pow(abs(dot(vNormalV, vViewV)), 0.72);
    float alpha = vFade * rimFade * (0.35 + 0.65 * (streaks * 0.6 + mist * 0.4)) * uOpacity;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

export function buildReflectingPool(initialQuality: GraphicsQuality): ReflectingPoolHandle {
  const group = new T.Group();
  group.name = "campus-reflecting-pool";

  const cx = 63.0;
  const cz = 59.1;
  const outerW = 19.6;
  const outerD = 11.4;
  const waterW = outerW - 1.3;
  const waterD = outerD - 1.3;
  const rimH = 0.28;
  const waterY = 0.22;

  const ownedGeos: T.BufferGeometry[] = [];
  const ownedMats: T.Material[] = [];
  const track = <G extends T.BufferGeometry>(g: G) => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <M extends T.Material>(m: M) => {
    ownedMats.push(m);
    return m;
  };

  const apronMat = trackMat(
    new T.MeshStandardMaterial({ color: "#d5cfc3", roughness: 0.86, metalness: 0.02 }),
  );
  const apron = new T.Mesh(track(new T.BoxGeometry(outerW + 2.4, 0.06, outerD + 2.4)), apronMat);
  apron.position.set(cx, 0.045, cz);
  apron.receiveShadow = true;
  group.add(apron);

  const stoneMat = trackMat(
    new T.MeshStandardMaterial({ color: "#ede4d3", roughness: 0.8, metalness: 0.03 }),
  );
  const terraMat = trackMat(
    new T.MeshStandardMaterial({ color: "#c99c66", roughness: 0.72, metalness: 0.05 }),
  );
  const rimThickness = 0.65;

  const rimPieces: [number, number, number, number, number, number, T.Material][] = [
    [outerW, rimH, rimThickness, cx, rimH / 2 + 0.04, cz - outerD / 2 + rimThickness / 2, stoneMat],
    [outerW, rimH, rimThickness, cx, rimH / 2 + 0.04, cz + outerD / 2 - rimThickness / 2, stoneMat],
    [
      rimThickness,
      rimH,
      outerD - rimThickness * 2,
      cx - outerW / 2 + rimThickness / 2,
      rimH / 2 + 0.04,
      cz,
      stoneMat,
    ],
    [
      rimThickness,
      rimH,
      outerD - rimThickness * 2,
      cx + outerW / 2 - rimThickness / 2,
      rimH / 2 + 0.04,
      cz,
      stoneMat,
    ],
    [
      outerW + 0.14,
      0.07,
      rimThickness + 0.14,
      cx,
      rimH + 0.075,
      cz - outerD / 2 + rimThickness / 2,
      terraMat,
    ],
    [
      outerW + 0.14,
      0.07,
      rimThickness + 0.14,
      cx,
      rimH + 0.075,
      cz + outerD / 2 - rimThickness / 2,
      terraMat,
    ],
    [
      rimThickness + 0.14,
      0.07,
      outerD - rimThickness * 2 + 0.14,
      cx - outerW / 2 + rimThickness / 2,
      rimH + 0.075,
      cz,
      terraMat,
    ],
    [
      rimThickness + 0.14,
      0.07,
      outerD - rimThickness * 2 + 0.14,
      cx + outerW / 2 - rimThickness / 2,
      rimH + 0.075,
      cz,
      terraMat,
    ],
  ];
  for (const [w, h, d, x, y, z, mat] of rimPieces) {
    const m = new T.Mesh(track(new T.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // Sleek multi-ring animated fountain spray shader (zero hard cone edges!)
  const jetMat = trackMat(
    new T.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new T.Color("#eaf8ff") },
        uOpacity: { value: 0.72 },
      },
      vertexShader: FOUNTAIN_SPRAY_VERTEX,
      fragmentShader: FOUNTAIN_SPRAY_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  const mistMat = trackMat(
    new T.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new T.Color("#dcefff") },
        uOpacity: { value: 0.42 },
      },
      vertexShader: FOUNTAIN_SPRAY_VERTEX,
      fragmentShader: FOUNTAIN_SPRAY_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  const nozzleGeo = track(new T.CylinderGeometry(0.11, 0.2, 0.34, 12));
  const coreJetGeo = track(new T.CylinderGeometry(0.055, 0.11, 1.38, 12, 1, true));
  // Smooth parabolic bell profile for cascading outer spray mist
  const arcPts: T.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = 0.06 + Math.sin(t * Math.PI * 0.78) * 0.56;
    const y = Math.sin(t * Math.PI) * 1.15;
    arcPts.push(new T.Vector2(r, y));
  }
  const sprayGeo = track(new T.LatheGeometry(arcPts, 16));
  const plumeMeshes: T.Mesh[] = [];
  for (const offset of [-4.2, 4.2]) {
    const ped = new T.Mesh(track(new T.CylinderGeometry(0.46, 0.56, 0.24, 14)), stoneMat);
    ped.position.set(cx + offset, 0.19, cz);
    group.add(ped);

    const noz = new T.Mesh(nozzleGeo, terraMat);
    noz.position.set(cx + offset, 0.39, cz);
    group.add(noz);

    const core = new T.Mesh(coreJetGeo, jetMat);
    core.position.set(cx + offset, 1.12, cz);
    core.userData["skipCampusPbr"] = true;
    core.renderOrder = 3;
    group.add(core);
    plumeMeshes.push(core);

    const spray = new T.Mesh(sprayGeo, mistMat);
    spray.position.set(cx + offset, 0.44, cz);
    spray.userData["skipCampusPbr"] = true;
    spray.renderOrder = 3;
    group.add(spray);
    plumeMeshes.push(spray);
  }

  const ledMat = trackMat(
    new T.MeshStandardMaterial({
      color: "#9ff3ff",
      emissive: "#48e5ff",
      emissiveIntensity: 0.3,
      roughness: 0.25,
    }),
  );
  const ledLongGeo = track(new T.BoxGeometry(waterW - 0.8, 0.04, 0.08));
  for (const sign of [-1, 1]) {
    const led = new T.Mesh(ledLongGeo, ledMat);
    led.position.set(cx, waterY + 0.05, cz + sign * (waterD / 2 - 0.06));
    led.userData["skipCampusPbr"] = true;
    group.add(led);
  }

  // Real planar reflection via Reflector — cached between camera moves and paused during drags for zero stutter!
  const waterGeo = track(new T.PlaneGeometry(waterW, waterD));
  const initRtSize = initialQuality === "ultra" ? 512 : 256;
  const reflector = new Reflector(waterGeo, {
    clipBias: 0.004,
    textureWidth: initRtSize,
    textureHeight: initRtSize,
    color: 0x1d7082,
    multisample: 0,
    shader: WATER_REFLECTOR_SHADER,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(cx, waterY, cz);
  reflector.userData["skipCampusPbr"] = true;
  reflector.name = "courtyard-water-reflector";
  const reflMat = reflector.material as T.ShaderMaterial;
  const origBeforeRender = reflector.onBeforeRender;
  let planarEnabled = initialQuality !== "low";
  let reflectionPaused = false;
  let reflectionDirty = true;
  let lastCamHash = "";

  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, groupArg) {
    if (!planarEnabled || reflectionPaused) return;
    const e = camera.matrixWorld.elements;
    const camHash = `${e[12].toFixed(1)},${e[13].toFixed(1)},${e[14].toFixed(1)},${e[8].toFixed(2)},${e[9].toFixed(2)}`;
    if (!reflectionDirty && camHash === lastCamHash) return;
    lastCamHash = camHash;
    reflectionDirty = false;
    origBeforeRender.call(this, renderer, scene, camera, geometry, material, groupArg);
  };
  reflMat.uniforms["uHasPlanar"].value = planarEnabled ? 1.0 : 0.0;
  group.add(reflector);

  const uniforms = reflMat.uniforms;

  return {
    group,
    update(timeSec: number) {
      uniforms["uTime"].value = timeSec;
      jetMat.uniforms["uTime"].value = timeSec;
      mistMat.uniforms["uTime"].value = timeSec;
      for (let i = 0; i < plumeMeshes.length; i++) {
        const pulse = 0.94 + Math.sin(timeSec * 3.8 + i * 1.3) * 0.06;
        plumeMeshes[i].scale.set(1, pulse, 1);
      }
    },
    applyMood(mood: LightingMood) {
      const p = MOOD_PRESETS[mood];
      uniforms["uSunDir"].value.set(...p.sunPos).normalize();
      uniforms["uSunColor"].value.set(p.sunColor);
      uniforms["uSkyColor"].value.set(p.skyHorizon);
      uniforms["uReflectStrength"].value = mood === "night" ? 1.0 : mood === "golden" ? 0.96 : 0.9;
      (uniforms["color"].value as T.Color).set(
        mood === "night" ? "#0d394a" : mood === "golden" ? "#1e5b6e" : "#1b6a7c",
      );
      ledMat.emissiveIntensity = mood === "night" ? 2.6 : mood === "golden" ? 1.2 : 0.2;
      jetMat.uniforms["uColor"].value.set(
        mood === "night" ? "#9ee8ff" : mood === "golden" ? "#ffe9ce" : "#eef9ff",
      );
      jetMat.uniforms["uOpacity"].value = mood === "night" ? 0.65 : 0.72;
      mistMat.uniforms["uColor"].value.set(
        mood === "night" ? "#77d4f5" : mood === "golden" ? "#ffdfc0" : "#e2f3ff",
      );
      mistMat.uniforms["uOpacity"].value = mood === "night" ? 0.36 : 0.42;
      reflectionDirty = true;
    },
    setQuality(quality: GraphicsQuality) {
      planarEnabled = quality !== "low";
      reflMat.uniforms["uHasPlanar"].value = planarEnabled ? 1.0 : 0.0;
      const rtSize = quality === "ultra" ? 512 : 256;
      const rt = reflector.getRenderTarget();
      if (rt.width !== rtSize || rt.height !== rtSize) {
        rt.setSize(rtSize, rtSize);
      }
      reflectionDirty = true;
    },
    setReflectionPaused(paused: boolean) {
      reflectionPaused = paused;
      if (!paused) reflectionDirty = true;
    },
    markReflectionDirty() {
      reflectionDirty = true;
    },
    setVisibleForFloor(visible: boolean) {
      group.visible = visible;
    },
    dispose() {
      reflector.getRenderTarget().dispose();
      reflMat.dispose();
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Contact Ambient Occlusion Overlays (Trees, Palms & Building Plinth Skirts)
// ---------------------------------------------------------------------------

export function buildContactAoOverlays(
  objects: MapObject[],
  contactAoTex: T.CanvasTexture,
): T.Group {
  const group = new T.Group();
  group.name = "campus-contact-ao";

  const trees = objects.filter((o) => o.type === "tree");
  const buildings = objects.filter((o) => o.type === "building");
  const pose = new T.Object3D();

  // Soft radial contact AO discs grounded under every tree & palm (1 draw call!)
  if (trees.length) {
    const discGeo = new T.PlaneGeometry(1, 1);
    const discMat = new T.MeshBasicMaterial({
      map: contactAoTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const discs = new T.InstancedMesh(discGeo, discMat, trees.length);
    discs.renderOrder = 1;
    trees.forEach((t, i) => {
      const cx = t.x + t.w / 2;
      const cz = t.y + t.h / 2;
      const radius = Math.max(2.6, Math.max(t.w, t.h) * 1.15);
      pose.position.set(cx, 0.068, cz);
      pose.rotation.set(-Math.PI / 2, 0, 0);
      pose.scale.set(radius, radius, 1);
      pose.updateMatrix();
      discs.setMatrixAt(i, pose.matrix);
    });
    discs.instanceMatrix.needsUpdate = true;
    discs.computeBoundingSphere();
    group.add(discs);
  }

  // Dark subtle perimeter plinth contact AO skirt hugging building bases
  const aoStrips: T.Matrix4[] = [];
  const addSkirt = (ring: [number, number][]) => {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      const angle = -Math.atan2(bz - az, bx - ax);
      pose.position.set(mx, 0.055, mz);
      pose.rotation.set(0, angle, 0);
      pose.scale.set(len + 0.8, 0.03, 1.35);
      pose.updateMatrix();
      aoStrips.push(pose.matrix.clone());
    }
  };

  const outline = objects.find((o) => o.type === "outline");
  if (outline) addSkirt(planRing(outline));
  for (const b of buildings) addSkirt(planRing(b));

  if (aoStrips.length) {
    const stripGeo = new T.BoxGeometry(1, 1, 1);
    const stripMat = new T.MeshBasicMaterial({
      color: "#111920",
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const inst = new T.InstancedMesh(stripGeo, stripMat, aoStrips.length);
    aoStrips.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }

  return group;
}

// ---------------------------------------------------------------------------
// 3. Subtle Volumetric Sun-Shaft Beams across Entrance Atrium & Reflecting Pool
// ---------------------------------------------------------------------------

export interface VolumetricShaftsHandle {
  group: T.Group;
  update: (timeSec: number) => void;
  applyMood: (mood: LightingMood) => void;
  dispose: () => void;
}

export function buildVolumetricSunShafts(
  mainEntrance: MapObject | undefined,
  floors: Floor[],
): VolumetricShaftsHandle {
  const group = new T.Group();
  group.name = "campus-volumetric-shafts";

  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms: {
      uColor: { value: new T.Color("#ffe7c2") },
      uOpacity: { value: MOOD_PRESETS.day.shaftOpacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // Soft vertical fade at both ends + soft Fresnel silhouette falloff (zero hard cone edges!)
        float vFade = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float edge = pow(abs(dot(vNormal, vViewDir)), 1.65);
        float shimmer = 0.88 + 0.12 * sin(uTime * 0.7 + vUv.x * 12.566);
        float alpha = vFade * edge * uOpacity * shimmer;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const geo = new T.CylinderGeometry(2.6, 8.4, 46, 16, 1, true);
  const facade = mainEntrance && entranceFacade(mainEntrance, floors);
  const anchorX = facade ? facade.position(0.5)[0] + facade.outward[0] * 9 : 54;
  const anchorZ = facade ? facade.position(0.5)[1] + facade.outward[1] * 9 : 52;

  const positions: [number, number, number][] = [
    [anchorX, 20, anchorZ],
    [63, 21, 59],
    [82, 20, 56],
  ];

  for (const [x, y, z] of positions) {
    const beam = new T.Mesh(geo, mat);
    beam.position.set(x, y, z);
    beam.rotation.set(0.32, 0.45, 0.62);
    beam.renderOrder = 4;
    group.add(beam);
  }

  return {
    group,
    update(timeSec: number) {
      mat.uniforms["uTime"].value = timeSec;
    },
    applyMood(mood: LightingMood) {
      const p = MOOD_PRESETS[mood];
      mat.uniforms["uColor"].value.set(
        mood === "night" ? "#6c9be8" : mood === "golden" ? "#ffbb6e" : "#fff1d6",
      );
      mat.uniforms["uOpacity"].value = p.shaftOpacity;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
