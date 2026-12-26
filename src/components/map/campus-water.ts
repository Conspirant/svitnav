import * as T from "three";
import { entranceFacade } from "@/lib/map/entrance-facade";
import type { Floor, MapObject } from "@/lib/map/types";
import { MOOD_PRESETS, type LightingMood } from "./campus-pbr";
import { planRing } from "./slab-shapes";

// ---------------------------------------------------------------------------
// 1. Contact Ambient Occlusion Overlays (Trees, Palms & Building Plinth Skirts)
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
// 2. Subtle Volumetric Sun-Shaft Beams across Entrance Atrium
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
