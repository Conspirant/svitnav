import { addTrees } from "./campus-trees";
import { landingDepth } from "@/lib/map/stairs";
import { slabShapes } from "./slab-shapes";
import { CLEAR_HEIGHT, entranceFacade, isCampusOffice, STOREY_HEIGHT } from "@/lib/map/entrance-facade";
import type { Floor } from "@/lib/map/types";
import { wallDoorOpening } from "./door-opening";
import * as T from "three";
import { containsPoint } from "@/lib/map/pathfind";
import type { MapObject } from "@/lib/map/types";
import type { Piece } from "@/lib/map/block-layout";

const boxMaterialCache = new Map<string, T.MeshStandardMaterial>();

function boxMaterial(color: string, glass: boolean) {
  const key = `${color}:${glass ? 1 : 0}`;
  let mat = boxMaterialCache.get(key);
  if (!mat) {
    const metal =
      color === "#cbd5e1" ||
      color === "#879598" ||
      color === "#a6afb0" ||
      color === "#576b73" ||
      color === "#465250" ||
      color === "#3d4a49" ||
      color === "#1e293b";
    const wood = color === "#856047" || color === "#b07d4f";
    mat = new T.MeshStandardMaterial({
      color,
      transparent: glass,
      opacity: glass ? 0.36 : 1,
      depthWrite: !glass,
      roughness: glass ? 0.08 : metal ? 0.34 : wood ? 0.62 : 0.85,
      metalness: glass ? 0.15 : metal ? 0.58 : 0.04,
    });
    mat.userData["shared"] = true;
    boxMaterialCache.set(key, mat);
  }
  return mat;
}

function box(
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
  glass = false,
) {
  const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), boxMaterial(color, glass));
  mesh.position.set(x, y, z);
  return mesh;
}

// Local origin at the bottom center; framed glass fits either orientation of a block.
export function windowFrame(w: number, h: number, d: number, office = false) {
  const group = new T.Group(),
    t = Math.min(0.055, w / 5, h / 5);
  const color = office ? "#576b73" : "#576b73";
  group.add(box(w, h, d * 0.4, office ? "#41675f" : "#98d9e5", 0, h / 2, 0, true));
  for (const x of [-w / 2 + t / 2, 0, w / 2 - t / 2])
    group.add(box(t, h, d, color, x, h / 2, 0));
  for (const y of [t / 2, h - t / 2]) group.add(box(w, t, d, color, 0, y, 0));
  if (office) {
    group.add(box(w, t * 0.85, d + 0.025, color, 0, h * 0.28, 0));
    group.add(box(w + 0.1, 0.035, d + 0.12, "#424a49", 0, -0.018, 0));
    for (let i = 1; i < 8; i++) group.add(box(w - t, 0.012, 0.018, color, 0, h * i / 8, d * 0.22));
  }
  return group;
}

export function doorFrame(w: number, h: number, d: number, swing: MapObject["doorSwing"] = "in") {
  const group = new T.Group(),
    jamb = Math.min(0.08, w / 8),
    frameD = d + 0.04,
    innerW = Math.max(0.2, w - jamb * 2),
    innerH = Math.max(0.4, h - jamb);
  // Outer architectural frame + bronze threshold
  group.add(
    box(jamb, h, frameD, "#1e293b", -w / 2 + jamb / 2, h / 2, 0),
    box(jamb, h, frameD, "#1e293b", w / 2 - jamb / 2, h / 2, 0),
    box(w, jamb, frameD, "#1e293b", 0, h - jamb / 2, 0),
    box(w, 0.025, frameD, "#b07d4f", 0, 0.0125, 0),
  );
  const leaf = (lw: number, hingeX: number, dir: number, openAngle: number) => {
    const pivot = new T.Group();
    pivot.position.set(hingeX, 0.025, 0);
    pivot.rotation.y = openAngle;
    const leafHeight = innerH - 0.045;
    const panelWidth = lw * 0.72;
    const stile = (lw - panelWidth) / 2;
    const sill = leafHeight * 0.62;
    const paneHeight = leafHeight * 0.26;
    const wood = "#856047";
    pivot.add(
      box(stile, leafHeight, 0.044, wood, dir * stile / 2, leafHeight / 2, 0),
      box(stile, leafHeight, 0.044, wood, dir * (lw - stile / 2), leafHeight / 2, 0),
      box(panelWidth, sill, 0.044, wood, dir * lw / 2, sill / 2, 0),
      box(panelWidth, leafHeight - sill - paneHeight, 0.044, wood, dir * lw / 2, (leafHeight + sill + paneHeight) / 2, 0),
      box(panelWidth, paneHeight, 0.02, "#a1d6df", dir * lw / 2, sill + paneHeight / 2, 0, true),
      box(Math.min(0.12, lw / 4), 0.026, 0.085, "#cbd5e1", dir * lw * 0.82, leafHeight * 0.49, 0),
    );
    return pivot;
  };
  const angle = swing === "closed" ? 0 : swing === "out" ? -0.95 : 0.95;
  if (innerW >= 1.35) {
    const half = innerW / 2 - 0.01;
    group.add(leaf(half, -innerW / 2, 1, angle), leaf(half, innerW / 2, -1, -angle));
  } else {
    group.add(leaf(innerW, -innerW / 2, 1, angle));
  }
  return group;
}

export function fixtureModel(b: Piece) {
  let group = new T.Group();
  if (b.type === "door") {
    group = doorFrame(Math.max(b.w, b.h), b.height, Math.min(b.w, b.h));
    if (b.h > b.w) group.rotation.y = Math.PI / 2;
  } else if (b.type === "window" || b.type === "glass_wall") {
    group = windowFrame(Math.max(b.w, b.h), b.height, Math.min(b.w, b.h), b.windowStyle === "office");
    if (b.h > b.w) group.rotation.y = Math.PI / 2;
  } else {
    // Porcelain back, projecting basin and flush plate.
    group.add(box(0.88, 0.76, 0.19, "#e0e9ed", 0, 0.59, -0.35));
    const bowl = new T.Mesh(
      new T.SphereGeometry(1, 20, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new T.MeshStandardMaterial({ color: "#e4eff2", roughness: 0.25, metalness: 0.05, side: T.DoubleSide }),
    );
    bowl.position.set(0, 0.48, 0);
    bowl.scale.set(0.5, 0.31, 0.49);
    group.add(bowl);
    group.add(box(0.26, 0.085, 0.035, "#879598", 0, 0.9, -0.24));
    group.scale.set(b.w, b.height, b.h);
  }
  group.position.set(b.x + b.w / 2, b.layer, b.y + b.h / 2);
  return group;
}

export function roomShell(room: MapObject, objects: MapObject[], wallTexture?: T.Texture) {
  const group = new T.Group();
  const pts = room.points?.length
    ? room.points
    : [
        [room.x, room.y],
        [room.x + room.w, room.y],
        [room.x + room.w, room.y + room.h],
        [room.x, room.y + room.h],
      ];
  const isCampusFloor = objects.some((o) => o.floorId === room.floorId && o.openToSky);
  // Extend campus walls through the 0.25m slab band (CLEAR_HEIGHT..STOREY_HEIGHT) so zero gap
  // ever shows along courtyard voids or stairwells between floors.
  const wallHeight = isCampusFloor ? STOREY_HEIGHT : room.explicitWindows ? CLEAR_HEIGHT : 3;
  const fixtures = objects.filter(
    (o) =>
      o.floorId === room.floorId &&
      (o.type === "door" || o.type === "window" || o.type === "wall" || o.type === "glass_wall") &&
      o.x <= room.x + room.w + 0.5 && o.x + o.w >= room.x - 0.5 &&
      o.y <= room.y + room.h + 0.5 && o.y + o.h >= room.y - 0.5,
  );
  const office = isCampusOffice(room);
  const orientation = Math.sign(
    pts.reduce((sum, p, i) => {
      const q = pts[(i + 1) % pts.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0),
  );
  const outlines = objects.filter((o) => o.floorId === room.floorId && o.type === "outline");
  const outlineEdges = outlines.flatMap((o) => {
    const opts = o.points?.length
      ? o.points
      : [
          [o.x, o.y],
          [o.x + o.w, o.y],
          [o.x + o.w, o.y + o.h],
          [o.x, o.y + o.h],
        ];
    return opts.map((oa, idx) => {
      const ob = opts[(idx + 1) % opts.length];
      const oLen = Math.hypot(ob[0] - oa[0], ob[1] - oa[1]);
      return { oa, ob, oLen, odx: oLen ? (ob[0] - oa[0]) / oLen : 0, odz: oLen ? (ob[1] - oa[1]) / oLen : 0 };
    }).filter((e) => e.oLen > 0.05);
  });
  const onOutlinePerimeter = (a: number[], b: number[], dx: number, dz: number, length: number) => {
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    return outlineEdges.some(({ oa, oLen, odx, odz }) => {
      if (Math.abs(dx * odx + dz * odz) < 0.98) return false;
      const perp = Math.abs((mx - oa[0]) * odz - (mz - oa[1]) * odx);
      if (perp > 0.35) return false;
      const pa = (a[0] - oa[0]) * odx + (a[1] - oa[1]) * odz;
      const pb = (b[0] - oa[0]) * odx + (b[1] - oa[1]) * odz;
      const overlap = Math.min(oLen, Math.max(pa, pb)) - Math.max(0, Math.min(pa, pb));
      return overlap >= length * 0.5;
    });
  };
  for (let i = 0; i < pts.length; i++) {
    if (room.hiddenWalls?.includes(i)) continue;
    const a = pts[i],
      b = pts[(i + 1) % pts.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.01) continue;
    const dx = (b[0] - a[0]) / length,
      dz = (b[1] - a[1]) / length;
    if (onOutlinePerimeter(a, b, dx, dz, length)) continue;
    const edge = new T.Group();
    edge.position.set(a[0] - orientation * dz * 0.065, 0, a[1] + orientation * dx * 0.065);
    edge.rotation.y = -Math.atan2(dz, dx);
    edge.userData["span"] = length;
    edge.userData["roomId"] = room.id;
    edge.userData["edgeIndex"] = i;
    edge.userData["hostEdge"] = `${room.id}:${i}`;
    edge.userData["mapOrigin"] = a;
    group.add(edge);
    const gaps: { start: number; end: number }[] = [];
    const doorGaps = fixtures.filter((fixture) => fixture.type === "door")
      .map((door) => ({ door, gap: wallDoorOpening(door, edge.position.x, edge.position.z, dx, dz, length) }))
      .filter((opening) => opening.gap !== null);
    for (const o of fixtures) {
      const rect = (x: number, y: number, w: number, h: number) => {
        const rx = x + w / 2 - a[0],
          rz = y + h / 2 - a[1],
          along = rx * dx + rz * dz;
        const half = (Math.abs(dx) * w + Math.abs(dz) * h) / 2;
        if (
          Math.abs(-rx * dz + rz * dx) <= (Math.abs(dz) * w + Math.abs(dx) * h) / 2 + 0.12 &&
          along + half > 0 &&
          along - half < length
        )
          gaps.push({ start: Math.max(0, along - half), end: Math.min(length, along + half) });
      };
      if ((o.type === "wall" || o.type === "glass_wall") && o.points) {
        o.points.slice(1).forEach((q, k) => {
          const p = o.points![k];
          if (Math.abs((q[0] - p[0]) * dz - (q[1] - p[1]) * dx) < 0.05)
            rect(
              Math.min(p[0], q[0]),
              Math.min(p[1], q[1]),
              Math.abs(q[0] - p[0]),
              Math.abs(q[1] - p[1]),
            );
        });
      } else if (o.type === "door") {
        const gap = doorGaps.find((opening) => opening.door === o)?.gap;
        if (!gap) continue;
        const { start, end, top } = gap;
        gaps.push(gap);
        if (!o.doorWallHeight && top < wallHeight) edge.add(box(end - start, wallHeight - top, 0.12, "#e6dfd3", (start + end) / 2, (wallHeight + top) / 2, 0));
      } else if (o.type === "window") {
        if (o.fixtureEdge?.startsWith(`${room.id}:`) && o.fixtureEdge !== edge.userData["hostEdge"]) continue;
        const window = wallDoorOpening(o, edge.position.x, edge.position.z, dx, dz, length);
        if (window && !doorGaps.some(({ gap }) => gap && gap.start < window.end && gap.end > window.start)) {
          gaps.push(window);
          const sill = o.windowSill ?? 0.95;
          const top = sill + (o.blockHeight ?? 1.1);
          const width = window.end - window.start, mid = (window.end + window.start) / 2;
          if (sill >= .14 && top < wallHeight - .075) trimPanel(width, mid);
          if (sill > 0) edge.add(box(width, sill, 0.12, "#e6dfd3", mid, sill / 2, 0));
          if (top < wallHeight) edge.add(box(width, wallHeight - top, 0.12, "#e6dfd3", mid, (wallHeight + top) / 2, 0));
        }
      } else rect(o.x, o.y, o.w, o.h);
    }
    if (
      !fixtures.some(
        (o) =>
          o.type === "door" &&
          o.x + o.w >= room.x - 0.2 &&
          o.x <= room.x + room.w + 0.2 &&
          o.y + o.h >= room.y - 0.2 &&
          o.y <= room.y + room.h + 0.2,
      ) &&
      i === pts.length - 2
    )
      gaps.push({ start: Math.max(0, length / 2 - 0.6), end: Math.min(length, length / 2 + 0.6) });
    function trimPanel(span: number, mid: number) {
      // The campus uses a continuous painted dado. Raised strips expose cut ends at atriums.
      if (isCampusFloor) return;
      edge.add(box(span, 0.095, 0.128, "#777c78", mid, 0.0475, 0));
      edge.add(box(span, 0.035, 0.125, "#a39e92", mid, 0.115, 0));
      edge.add(box(span, 0.075, 0.128, "#d8d1c4", mid, wallHeight - 0.0375, 0));
    }
    function panel(start: number, end: number) {
      const span = end - start,
        mid = (start + end) / 2,
        height = wallHeight;
      if (span < 0.001) return;
      trimPanel(span, mid);
      if (room.explicitWindows || span < 3 || room.type === "restroom" || office) {
        edge.add(box(span, height, 0.12, "#e6dfd3", mid, height / 2, 0));
        return;
      }
      const opening = Math.min(span * 0.6, 3);
      const sill = 0.95;
      const paneHeight = 1.25;
      const top = sill + paneHeight;
      edge.add(
        box(span, sill, 0.12, "#e6dfd3", mid, sill / 2, 0),
        box(span, height - top, 0.12, "#e6dfd3", mid, (height + top) / 2, 0),
      );
      for (const side of [-1, 1]) edge.add(
        box((span - opening) / 2, paneHeight, 0.12, "#e6dfd3", mid + side * (span + opening) / 4, sill + paneHeight / 2, 0),
      );
      const pane = windowFrame(opening, paneHeight, 0.12);
      pane.position.set(mid, sill, 0);
      edge.add(pane);
    }
    let cursor = 0;
    for (const gap of gaps.sort((a, b) => a.start - b.start)) {
      panel(cursor, gap.start);
      cursor = Math.max(cursor, gap.end);
    }
    panel(cursor, length);
  }
  if (wallTexture) group.traverse((part) => {
    if (!(part instanceof T.Mesh) || !(part.material instanceof T.MeshStandardMaterial)) return;
    if (part.material.color.getHexString() !== "e6dfd3") return;
    const uv = part.geometry.getAttribute("uv");
    const { width, height } = part.geometry.parameters as { width: number; height: number };
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width, uv.getY(i) * height);
    part.material = part.material.clone();
    part.material.userData["shared"] = false;
    part.material.color.set("#ffffff");
    part.material.map = wallTexture;
  });
  return group;
}

const ROOF_AREAS = new Set(["room", "lab", "restroom", "corridor", "lobby", "entrance"]);

/** Builds flush recessed square LED panel lights across indoor spaces as two InstancedMeshes (2 draw calls). */
function addSquareCeilingLights(group: T.Group, objects: MapObject[], ceilingY: number, atrium: MapObject[] = []) {
  const openings = objects.filter((o) => !o.block && (o.openToSky || o.type === "stairs"));
  openings.push(...atrium);
  const lightMatrices: { housing: T.Matrix4; diffuser: T.Matrix4 }[] = [];
  const pose = new T.Object3D();
  const seen = new Set<string>();
  const pushLight = (x: number, z: number, w: number, d: number) => {
    if (openings.some((s) => containsPoint(s, x, z))) return;
    const key = `${Math.round(x * 2)}:${Math.round(z * 2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    pose.position.set(x, ceilingY - 0.018, z);
    pose.scale.set(w, 0.036, d);
    pose.updateMatrix();
    const housing = pose.matrix.clone();
    pose.position.set(x, ceilingY - 0.039, z);
    pose.scale.set(Math.max(0.1, w - 0.075), 0.012, Math.max(0.1, d - 0.075));
    pose.updateMatrix();
    lightMatrices.push({ housing, diffuser: pose.matrix.clone() });
  };
  for (const area of objects.filter(
    (o) => !o.block && !o.openToSky && ["corridor", "lobby", "entrance", "room", "lab", "restroom"].includes(o.type),
  )) {
    const step = area.type === "corridor" || area.type === "lobby" || area.type === "entrance" ? 3.8 : 4.4;
    const cols = Math.min(18, Math.max(1, Math.round(area.w / step)));
    const rows = Math.min(18, Math.max(1, Math.round(area.h / step)));
    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        const x = area.x + ((ix + 0.5) * area.w) / cols;
        const z = area.y + ((iz + 0.5) * area.h) / rows;
        if (containsPoint(area, x, z)) pushLight(x, z, 0.68, 0.68);
      }
    }
  }
  if (!lightMatrices.length) return;
  const unitBox = new T.BoxGeometry(1, 1, 1);
  const housings = new T.InstancedMesh(
    unitBox,
    new T.MeshStandardMaterial({ color: "#b6bcc0", roughness: 0.35, metalness: 0.45 }),
    lightMatrices.length,
  );
  housings.name = "Ceiling light housings";
  housings.userData["skipShadow"] = true;
  housings.castShadow = false;
  housings.receiveShadow = false;
  const diffusers = new T.InstancedMesh(
    unitBox,
    new T.MeshBasicMaterial({ color: "#fffdf6" }),
    lightMatrices.length,
  );
  diffusers.name = "Ceiling light panels";
  diffusers.userData["skipCampusPbr"] = true;
  diffusers.userData["skipShadow"] = true;
  diffusers.castShadow = false;
  diffusers.receiveShadow = false;
  lightMatrices.forEach((m, idx) => {
    housings.setMatrixAt(idx, m.housing);
    diffusers.setMatrixAt(idx, m.diffuser);
  });
  housings.instanceMatrix.needsUpdate = true;
  diffusers.instanceMatrix.needsUpdate = true;
  housings.computeBoundingSphere();
  diffusers.computeBoundingSphere();
  group.add(housings, diffusers);
}

/** 3D-only roof slabs covering outlines and enclosed floor areas at ceiling height. */
export function floorRoof(objects: MapObject[], entrance?: MapObject, floors: Floor[] = [], top = false) {
  const group = new T.Group();
  const campusOutline = objects.some(o => o.openToSky) && objects.find(o => o.type === "outline");
  if (campusOutline) {
    // Cut out the triangular Main Entrance foyer ONLY on Ground floor so the 1st floor
    // opens into a double-height atrium while the 2nd floor slab stays solid overhead.
    const groundAtrium = entrance && (entrance.points?.length ?? 0) === 3 &&
      objects.some((o) => o.id === entrance.id)
      ? [entrance]
      : [];
    const openings = [
      ...objects.filter(o => o.openToSky || (!top && o.type === "stairs" && o.connector)),
      ...groundAtrium,
    ];
    const slab = new T.Mesh(
      new T.ExtrudeGeometry(slabShapes(campusOutline, openings), { depth: .25, bevelEnabled: false }),
      new T.MeshStandardMaterial({ color: "#e0d8c8", roughness: .88 }),
    );
    slab.name = "Roof over rooms and corridors";
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = CLEAR_HEIGHT;
    slab.castShadow = slab.receiveShadow = true;
    group.add(slab);
    addSquareCeilingLights(group, objects, CLEAR_HEIGHT, groundAtrium);
    return group;
  }
  const atrium = entrance && entranceFacade(entrance, floors);
  const outlines = objects.filter((o) => !o.block && o.type === "outline");
  const covered = objects.filter(
    (o) =>
      !o.block && o.id !== entrance?.id &&
      ROOF_AREAS.has(o.type) &&
      !outlines.some((out) => containsPoint(out, o.x + o.w / 2, o.y + o.h / 2)),
  );
  const footprints = [...outlines, ...covered];
  for (const o of footprints) {
    const pts = o.points?.length
      ? o.points
      : [
          [o.x, o.y],
          [o.x + o.w, o.y],
          [o.x + o.w, o.y + o.h],
          [o.x, o.y + o.h],
        ];
    if (pts.length < 3) continue;
    const shape = new T.Shape(pts.map(([x, y]) => new T.Vector2(x, -y)));
    for (const stair of objects.filter((object) => (object.type === "stairs" || object.openToSky) && !object.block)) {
      const inset = 0.035;
      const left = stair.x + inset, right = stair.x + stair.w - inset;
      const top = stair.y + inset, bottom = stair.y + stair.h - inset;
      const corners = [[left, top], [right, top], [right, bottom], [left, bottom]];
      if (right > left && bottom > top && corners.every(([x, y]) => containsPoint(o, x, y))) {
        shape.holes.push(new T.Path((stair.points ?? corners).map(([x, y]) => new T.Vector2(x, -y))));
      }
    }
    if (atrium) {
      const center = atrium.footprint.reduce(([x, y], [px, py]) => [
        x + px / atrium.footprint.length, y + py / atrium.footprint.length,
      ], [0, 0]);
      const cutout = atrium.footprint.map(([x, y]) => [
        x * 0.995 + center[0] * 0.005, y * 0.995 + center[1] * 0.005,
      ]);
      if (cutout.every(([x, y]) => containsPoint(o, x, y))) {
        shape.holes.push(new T.Path(cutout.map(([x, y]) => new T.Vector2(x, -y))));
      }
    }
    const slab = new T.Mesh(
      new T.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false }),
      new T.MeshStandardMaterial({
        color: "#f2efe8",
        emissive: "#2b2822",
        emissiveIntensity: 0.35,
        roughness: 0.88,
        metalness: 0.02,
        side: T.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = objects.some(o => o.openToSky) ? CLEAR_HEIGHT : 3;
    group.add(slab);
  }
  if (atrium) {
    const canopy = new T.Mesh(
      new T.ShapeGeometry(new T.Shape(atrium.footprint.map(([x, y]) => new T.Vector2(x, -y)))),
      new T.MeshStandardMaterial({ color: "#f5e9d9", roughness: 0.84, metalness: 0.03, side: T.DoubleSide }),
    );
    canopy.rotation.x = -Math.PI / 2;
    canopy.position.y = atrium.height;
    group.add(canopy);
  }
  const stairsList = objects.filter((o) => o.type === "stairs" && !o.block);
  const lightMatrices: { housing: T.Matrix4; diffuser: T.Matrix4 }[] = [];
  const pose = new T.Object3D();
  const pushLight = (x: number, z: number, w: number, d: number) => {
    if (stairsList.some((s) => containsPoint(s, x, z))) return;
    pose.position.set(x, 2.97, z);
    pose.scale.set(w, 0.055, d);
    pose.updateMatrix();
    const housing = pose.matrix.clone();
    pose.position.set(x, 2.937, z);
    pose.scale.set(Math.max(0.1, w - 0.07), 0.015, Math.max(0.1, d - 0.07));
    pose.updateMatrix();
    lightMatrices.push({ housing, diffuser: pose.matrix.clone() });
  };
  for (const corridor of objects.filter((o) => o.type === "corridor" && !o.block)) {
    const alongX = corridor.w >= corridor.h;
    const length = alongX ? corridor.w : corridor.h;
    const count = Math.min(60, Math.max(1, Math.floor(length / 4)));
    for (let i = 0; i < count; i++) {
      const offset = (i + 0.5) * length / count;
      const x = corridor.x + (alongX ? offset : corridor.w / 2);
      const z = corridor.y + (alongX ? corridor.h / 2 : offset);
      if (containsPoint(corridor, x, z)) pushLight(x, z, alongX ? 1.15 : 0.34, alongX ? 0.34 : 1.15);
    }
  }
  for (const area of objects.filter((o) => !o.block && ["lobby", "room", "lab", "restroom"].includes(o.type))) {
    const cols = Math.min(12, Math.max(1, Math.round(area.w / 4.8)));
    const rows = Math.min(12, Math.max(1, Math.round(area.h / 4.8)));
    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        const x = area.x + ((ix + 0.5) * area.w) / cols;
        const z = area.y + ((iz + 0.5) * area.h) / rows;
        if (containsPoint(area, x, z)) pushLight(x, z, 0.72, 0.72);
      }
    }
  }
  if (lightMatrices.length) {
    const unitBox = new T.BoxGeometry(1, 1, 1);
    const housings = new T.InstancedMesh(
      unitBox,
      new T.MeshStandardMaterial({ color: "#78817d", roughness: 0.45, metalness: 0.35 }),
      lightMatrices.length,
    );
    const diffusers = new T.InstancedMesh(
      unitBox,
      new T.MeshBasicMaterial({ color: "#fffaf0" }),
      lightMatrices.length,
    );
    lightMatrices.forEach((m, idx) => {
      housings.setMatrixAt(idx, m.housing);
      diffusers.setMatrixAt(idx, m.diffuser);
    });
    group.add(housings, diffusers);
  }
  return group;
}

export function stairModel(width: number, depth: number, rise: number, base: number, direction?: MapObject["stairDirection"], landing = 0) {
  const group = new T.Group();
  const acrossX = direction ? direction === "east" || direction === "west" : width > depth;
  const run = acrossX ? width : depth;
  const span = acrossX ? depth : width;
  const addFlightRail = (x: number, yStart: number, yEnd: number, zStart: number, zEnd: number, steps: number) => {
    const dz = zEnd - zStart;
    const dy = yEnd - yStart;
    const stepRise = dy / steps;
    const firstY = yStart + stepRise;
    for (const progress of [0, 0.33, 0.67, 1]) {
      const y = firstY + (yEnd - firstY) * progress;
      const z = zStart + dz * progress;
      group.add(box(0.035, 0.88, 0.035, "#465250", x, y + 0.44, z));
    }
    const len = Math.hypot(dz, yEnd - firstY);
    const rail = box(0.055, 0.05, len, "#3d4a49", x, 0.88 + (firstY + yEnd) / 2, (zStart + zEnd) / 2);
    rail.rotation.x = -Math.atan2(yEnd - firstY, dz);
    group.add(rail);
  };

  if (span >= 2.0 && run >= 2.8) {
    // Switchback (dog-leg) staircase: lower flight -> mid-landing platform turn -> upper flight.
    const midRise = rise / 2;
    const landingD = landingDepth(run, landing);
    const climb = run - landingD;
    const gap = Math.min(0.24, span * 0.04);
    const flightW = (span - gap) / 2;
    const halfCount = Math.max(4, Math.min(14, Math.ceil(midRise / 0.18)));
    const tread = climb / halfCount;
    const leftX = (flightW + gap) / 2;
    const rightX = -(flightW + gap) / 2;

    // Lower flight (ascending toward +Z landing)
    for (let i = 0; i < halfCount; i++) {
      const h = (midRise * (i + 1)) / halfCount;
      const z = (i + 0.5) * tread - run / 2;
      group.add(box(flightW, h, tread, "#9b9a91", leftX, h / 2, z));
      group.add(box(flightW, 0.025, Math.min(tread, 0.055), "#424a49", leftX, h + 0.0125, z - tread / 2 + 0.026));
    }
    for (const rx of [leftX - flightW * 0.46, leftX + flightW * 0.46]) {
      const stringer = box(0.06, 0.16, Math.hypot(climb - tread, midRise - midRise / halfCount), "#7d7c74", rx, (midRise + midRise / halfCount) / 2 - 0.08, -landingD / 2);
      stringer.rotation.x = -Math.atan2(midRise - midRise / halfCount, climb - tread);
      group.add(stringer);
      addFlightRail(rx, 0, midRise, -(run - tread) / 2, run / 2 - landingD - tread / 2, halfCount);
    }

    // Solid structural mid-landing platform + full-height anchor columns down to ground (no floating legs).
    const landingZ = (run - landingD) / 2;
    group.add(box(span, 0.22, landingD, "#c8c4ba", 0, midRise - 0.11, landingZ));
    if (midRise > 0.25) {
      // Columns extend cleanly below this storey base so upper flights connect seamlessly to the floor below.
      const colH = midRise - 0.22;
      for (const cx of [-(span / 2 - 0.08), span / 2 - 0.08]) {
        group.add(box(0.16, colH, 0.16, "#9d9a91", cx, colH / 2, run / 2 - 0.08));
      }
    }
    // Landing back & side guardrails (solid dark steel balusters + top rail)
    group.add(box(span - 0.06, 0.055, 0.055, "#2f3d44", 0, midRise + 0.9, run / 2 - 0.05));
    for (const px of [-(span / 2 - 0.03), -span * 0.23, 0, span * 0.23, span / 2 - 0.03]) {
      group.add(box(0.036, 0.9, 0.036, "#465250", px, midRise + 0.45, run / 2 - 0.05));
    }
    for (const sx of [-(span / 2 - 0.03), span / 2 - 0.03]) {
      group.add(box(0.055, 0.055, landingD - 0.06, "#2f3d44", sx, midRise + 0.9, landingZ));
      group.add(box(0.036, 0.9, 0.036, "#465250", sx, midRise + 0.45, landingZ - landingD * 0.35));
    }

    // Upper flight (turning 180 deg, ascending from +Z landing back toward -Z) with solid waist slab.
    const upperWaistLen = Math.hypot(climb - tread, midRise - midRise / halfCount);
    const upperWaist = box(flightW - 0.02, 0.18, upperWaistLen, "#b8b4aa", rightX, midRise + (midRise + midRise / halfCount) / 2 - 0.16, -landingD / 2);
    upperWaist.rotation.x = Math.atan2(midRise - midRise / halfCount, climb - tread);
    group.add(upperWaist);
    for (let i = 0; i < halfCount; i++) {
      const topY = midRise + (midRise * (i + 1)) / halfCount;
      const stepH = Math.max(0.22, midRise / halfCount + 0.08);
      const z = run / 2 - landingD - (i + 0.5) * tread;
      group.add(box(flightW, stepH, tread, "#9b9a91", rightX, topY - stepH / 2, z));
      group.add(box(flightW, 0.025, Math.min(tread, 0.055), "#424a49", rightX, topY + 0.0125, z + tread / 2 - 0.026));
    }
    for (const rx of [rightX - flightW * 0.46, rightX + flightW * 0.46]) {
      const stringer = box(0.06, 0.18, Math.hypot(climb - tread, midRise - midRise / halfCount), "#7d7c74", rx, midRise + (midRise + midRise / halfCount) / 2 - 0.09, -landingD / 2);
      stringer.rotation.x = Math.atan2(midRise - midRise / halfCount, climb - tread);
      group.add(stringer);
      addFlightRail(rx, midRise, rise, run / 2 - landingD - tread / 2, -(run - tread) / 2, halfCount);
    }
  } else {
    const count = Math.max(3, Math.min(24, Math.ceil(rise / 0.18)));
    const landingDepth = Math.min(run * 0.6, Math.max(0, landing));
    const climb = run - landingDepth;
    const tread = climb / count;
    if (landingDepth > 0) group.add(box(span, rise, landingDepth, "#9b9a91", 0, rise / 2, (run - landingDepth) / 2));
    for (let i = 0; i < count; i++) {
      const height = rise * (i + 1) / count;
      const z = (i + 0.5) * tread - run / 2;
      group.add(box(span, height, tread, "#9b9a91", 0, height / 2, z));
      group.add(box(span, 0.025, Math.min(tread, 0.055), "#424a49", 0, height + 0.0125, z - tread / 2 + 0.026));
    }
    for (const x of [-span * 0.45, span * 0.45]) {
      const length = Math.hypot(climb - tread, rise - rise / count);
      const stringer = box(0.06, 0.16, length, "#7d7c74", x, (rise + rise / count) / 2 - 0.08, -landingDepth / 2);
      stringer.rotation.x = -Math.atan2(rise - rise / count, climb - tread);
      group.add(stringer);
      addFlightRail(x, 0, rise, -(run - tread) / 2, climb - tread - (run - tread) / 2, count);
    }
  }
  group.rotation.y = direction === "north" ? Math.PI : direction === "west" ? -Math.PI / 2 : acrossX ? Math.PI / 2 : 0;
  group.position.y = base;
  return group;
}

/** Three separate flights wrap the central lift shaft. */
export function tracedStairs(stair: MapObject, rise: number) {
  const group = new T.Group();
  const flights = stair.stairFlights ?? [];
  const steps = flights.reduce((sum, flight) => sum + flight.steps, 0);
  let riser = 0;
  const inset = 0.11;
  for (const [index, flight] of flights.entries()) {
    const across = flight.direction === "east" || flight.direction === "west";
    const run = (across ? flight.w : flight.h) / flight.steps;
    const reversed = flight.direction === "north" || flight.direction === "west";
    // Inset outer flight edge slightly clear of solid shaft/parapet walls so zero step teeth bleed through.
    const stepW = across ? run : Math.max(.6, flight.w - inset);
    const stepD = across ? Math.max(.6, flight.h - inset) : run;
    const shiftX = across ? 0 : inset * .5;
    const shiftZ = across ? inset * .5 : 0;
    for (let i = 0; i < flight.steps; i++) {
      const offset = ((reversed ? flight.steps - i - 1 : i) + .5) * run;
      const x = flight.x - stair.x - stair.w / 2 + (across ? offset : flight.w / 2 + shiftX);
      const z = flight.y - stair.y - stair.h / 2 + (across ? flight.h / 2 + shiftZ : offset);
      const top = (++riser / steps) * rise;
      const thickness = rise / steps + .08;
      group.add(box(stepW, thickness, stepD, "#c2bdb2", x, top - thickness / 2, z));
      const edge = (reversed ? 1 : -1) * (run / 2 - .026);
      group.add(box(across ? .052 : stepW, .012, across ? stepD : .052, "#465250",
        x + (across ? edge : 0), top + .006, z + (across ? 0 : edge)));
    }
    const turn = index < flights.length - 1;
    const side = flights[1];
    if (turn && side) {
      const depth = index === 0 ? flight.h : flight.y - flights[2].y;
      const start = index === 0 ? flight.y : flights[2].y;
      const landY = riser / steps * rise;
      const lcx = side.x + side.w / 2 - stair.x - stair.w / 2 + inset * .5;
      const lcz = start + depth / 2 - stair.y - stair.h / 2;
      group.add(box(Math.max(.6, side.w - inset), .22, depth, "#c8c4ba", lcx, landY - .11, lcz));
    }
    // Outer metal safety rail + solid concrete waist-slab underneath each flight.
    const fcx = flight.x + flight.w / 2 - stair.x - stair.w / 2 + shiftX;
    const fcz = flight.y + flight.h / 2 - stair.y - stair.h / 2 + shiftZ;
    const startY = ((riser - flight.steps) / steps) * rise;
    const endY = (riser / steps) * rise;
    if (flight.steps > 1) {
      const spanLen = across ? flight.w : flight.h;
      const dy = endY - startY;
      const slopeLen = Math.hypot(spanLen, dy);
      const pitch = Math.atan2(dy, spanLen);
      const waist = box(
        across ? slopeLen : Math.max(.55, stepW - .04),
        .16,
        across ? Math.max(.55, stepD - .04) : slopeLen,
        "#cfc8bc",
        fcx,
        (startY + endY) / 2 - .14,
        fcz,
      );
      if (across) {
        waist.rotation.z = reversed ? -pitch : pitch;
      } else {
        waist.rotation.x = reversed ? pitch : -pitch;
      }
      group.add(waist);

      const railY = (startY + endY) / 2 + 0.92;
      const rail = box(across ? slopeLen : .05, .05, across ? .05 : slopeLen, "#2f3d44",
        fcx + (across ? 0 : stepW / 2 - .06),
        railY,
        fcz + (across ? -stepD / 2 + .06 : 0));
      if (across) {
        rail.rotation.z = reversed ? -pitch : pitch;
      } else {
        rail.rotation.x = reversed ? pitch : -pitch;
      }
      group.add(rail);
      for (let i = 0; i < flight.steps; i += 2) {
        const offset = ((i + .5) / flight.steps - .5) * spanLen * (reversed ? -1 : 1);
        const top = startY + dy * (i + .5) / flight.steps + .92;
        group.add(box(.035, .92, .035, "#465250", rail.position.x + (across ? offset : 0),
          top - .46, rail.position.z + (across ? 0 : offset)));
      }
    }
  }
  return group;
}

export function campusLift(lift: MapObject) {
  const group = new T.Group();
  const width = Math.min(2.15, lift.h - .28);
  const frame = "#43545d";
  const shaftPlaster = "#ddd6c8";
  const height = 3.55;
  const centerX = lift.x + lift.w / 2;
  const centerZ = lift.y + lift.h / 2;
  const front = lift.x + lift.w;
  // Clad stair-facing outer shaft walls in warm architectural plaster (offset 0.03m clear of baseboard z-fighting).
  group.add(box(.18, height, lift.h + .04, shaftPlaster, lift.x - .01, height / 2, centerZ));
  for (const sign of [-1, 1]) {
    group.add(box(lift.w + .02, height, .18, shaftPlaster, centerX - .01, height / 2, centerZ + sign * (lift.h / 2 + .01)));
    // Dark steel frame + brushed aluminum doors ONLY on the front elevator entrance face.
    group.add(box(.16, height, (lift.h - width) / 2, frame, front + .02, height / 2, centerZ + sign * (lift.h + width) / 4));
    // Recess the panels to leave a usable lift doorway.
    group.add(box(.13, 2.18, .16, "#abb9c0", front + .065, 1.09, centerZ + sign * (width / 2 - .08)));
  }
  group.add(box(.16, height - 2.18, width, frame, front + .02, (height + 2.18) / 2, centerZ));
  group.add(box(.045, .15, .38, "#263941", front + .12, 2.42, centerZ));
  group.add(box(.05, .05, .11, "#83dfbd", front + .145, 2.42, centerZ));
  return group;
}

export function campusStairWalls(stair: MapObject, level = 0) {
  const group = new T.Group();
  const {x,y,w,h,connector} = stair;
  const wall = (width:number, depth:number, cx:number, cz:number, height=3.55, color="#ddd6c8") =>
    group.add(box(width,height,depth,color,cx,height/2,cz));
  if (connector === "S-CENTER") {
    // Solid west wall spanning flush across the parapet edge and through the floor slab above.
    const towerH = STOREY_HEIGHT;
    wall(.22, h + .08, x - .04, y + h / 2, towerH);
    const entry = stair.stairFlights?.[0];
    if (level >= 2 && entry) {
      // At the top only the north landing has a flight. Guard the exposed east edge.
      const cx = entry.x + entry.w - .085, cz = entry.y + entry.h / 2;
      wall(.17, entry.h, cx, cz, 1.06, "#b7a58e");
      group.add(box(.23, .075, entry.h, "#586661", cx, 1.0975, cz));
    }
  } else if (connector === "S-SOUTH") {
    if (level >= 2) {
      // For direction="north" (rotation.y = PI), upper flight lands on world +x half (x+w/2..x+w).
      // Guard closes ONLY the drop-off half (world -x: x..x+w/2).
      const guardW = w * .52;
      const gcx = x + guardW / 2;
      const gz = y + h - .085;
      wall(guardW, .17, gcx, gz, 1.06, "#b7a58e");
      group.add(box(guardW + .04, .075, .23, "#586661", gcx, 1.0975, gz));
    }
    // Enclose the 3 exposed courtyard sides across ALL 3 levels so the tower locks flush into the roof cap above!
    const towerH = STOREY_HEIGHT;
    wall(.18, h, x - .09, y + h / 2, towerH, "#e6dfd3");
    wall(.18, h, x + w + .09, y + h / 2, towerH, "#e6dfd3");
    wall(w + .36, .18, x + w / 2, y - .09, towerH, "#e6dfd3");
  } else if (connector === "S-EAST") {
    if (level >= 2) {
      // For direction="west" (rotation.y = -PI/2), local rightX < 0 maps to world -z (y..y+h/2)!
      // Upper flight lands on world -z half (KEEP OPEN); guard closes world +z drop-off half (y+h/2..y+h).
      const guardD = h * .52;
      const gx = x + w - .085;
      const gcz = y + h - guardD / 2;
      wall(.17, guardD, gx, gcz, 1.06, "#b7a58e");
      group.add(box(.23, .075, guardD + .04, "#586661", gx, 1.0975, gcz));
    }
    // Enclose the 3 exposed courtyard sides across ALL 3 levels so the tower locks flush into the roof cap above!
    const towerH = STOREY_HEIGHT;
    wall(w, .18, x + w / 2, y - .09, towerH, "#e6dfd3");
    wall(w, .18, x + w / 2, y + h + .09, towerH, "#e6dfd3");
    wall(.18, h + .36, x - .09, y + h / 2, towerH, "#e6dfd3");
  }
  return group;
}

export function courtyardGarden(court: MapObject, canopy?: T.Texture) {
  const garden = new T.Group();
  const points = court.points ?? [[court.x,court.y],[court.x+court.w,court.y],
    [court.x+court.w,court.y+court.h],[court.x,court.y+court.h]];
  const grass = new T.Mesh(
    new T.ShapeGeometry(new T.Shape(points.map(([x,y])=>new T.Vector2(x,-y)))),
    boxMaterial("#517847", false),
  );
  grass.rotation.x = -Math.PI/2;
  grass.position.y = .018;
  grass.receiveShadow = true;
  garden.add(grass);
  if (Math.min(court.w,court.h)<3 || !court.name) return garden;
  // Subtle paving border strip down center of longer courtyards
  const across = court.w > court.h;
  const longLen = Math.max(court.w, court.h);
  const shortLen = Math.min(court.w, court.h);
  if (longLen >= 10 && shortLen >= 6) {
    const walk = box(
      across ? longLen - 1.2 : 1.15,
      0.04,
      across ? 1.15 : longLen - 1.2,
      "#d5cfc3",
      court.x + court.w / 2,
      0.035,
      court.y + court.h / 2,
    );
    walk.receiveShadow = true;
    garden.add(walk);
  }
  const count = Math.max(1, Math.floor(longLen / 5));
  if (canopy) {
    const plants = [];
    for (let i=0;i<count;i++) {
      const offset = shortLen >= 6 ? (i%2 ? 1.65 : -1.65) : 0;
      const x = court.x + court.w * (across ? (i+.5)/count : .5) + (across ? 0 : offset);
      const y = court.y + court.h * (across ? .5 : (i+.5)/count) + (across ? offset : 0);
      if (containsPoint(court,x,y)) plants.push({id:court.id,x:x-1.28,y:y-1.28,w:2.56,h:2.56});
    }
    addTrees(garden,plants,canopy);
    return garden;
  }
  const trunks = new T.InstancedMesh(new T.CylinderGeometry(.08, .13, .95, 6), boxMaterial("#63462d", false), count);
  const canopyGeo = new T.IcosahedronGeometry(.82, 1);
  const cPos = canopyGeo.attributes["position"];
  for (let vi = 0; vi < cPos.count; vi++) {
    const vx = cPos.getX(vi);
    const vy = cPos.getY(vi);
    const vz = cPos.getZ(vi);
    const bump = 1 + Math.sin(vx * 4.1 + vy * 3.1) * 0.09 + Math.cos(vz * 3.7 - vy * 2.5) * 0.07;
    cPos.setXYZ(vi, vx * bump, vy * bump * (vy < 0 ? 0.84 : 1), vz * bump);
  }
  canopyGeo.computeVertexNormals();
  const canopyMat = new T.MeshStandardMaterial({ color: "#ffffff", roughness: 0.94, metalness: 0.0 });
  const canopies = new T.InstancedMesh(canopyGeo, canopyMat, count * 2);
  const shrubs = new T.InstancedMesh(new T.IcosahedronGeometry(.42, 0), boxMaterial("#3c7344", false), count * 2);
  const transform = new T.Object3D();
  const palette = [new T.Color("#3b6440"), new T.Color("#487349"), new T.Color("#315737"), new T.Color("#567f4d")];
  let planted = 0;
  let canopyIdx = 0;
  let shrubIdx = 0;
  for (let i = 0; i < count; i++) {
    const position = (i + .5) / count;
    const x = court.x + court.w * (across ? position : .5);
    const z = court.y + court.h * (across ? .5 : position);
    const offset = shortLen >= 6 ? (i % 2 === 0 ? -1.4 : 1.4) : 0;
    const tx = x + (across ? 0 : offset);
    const tz = z + (across ? offset : 0);
    if (!containsPoint(court, tx, tz)) continue;
    const sc = 0.86 + ((i * 37) % 10) * 0.035;
    transform.rotation.set(0, i * 1.4, 0);
    transform.scale.set(sc, sc, sc);
    transform.position.set(tx, .48 * sc, tz);
    transform.updateMatrix();
    trunks.setMatrixAt(planted, transform.matrix);

    transform.scale.set(sc * 1.05, sc * 0.92, sc * 1.05);
    transform.position.set(tx, 1.25 * sc, tz);
    transform.updateMatrix();
    canopies.setMatrixAt(canopyIdx, transform.matrix);
    canopies.setColorAt(canopyIdx++, palette[i % palette.length]);

    transform.scale.set(sc * 0.78, sc * 0.72, sc * 0.78);
    transform.position.set(tx + (i % 2 ? 0.34 : -0.34), 1.56 * sc, tz + 0.22);
    transform.updateMatrix();
    canopies.setMatrixAt(canopyIdx, transform.matrix);
    canopies.setColorAt(canopyIdx++, palette[(i + 1) % palette.length]);

    // Low ornamental planter shrub alongside
    for (const sSide of [-1, 1]) {
      const sx = tx + (across ? sSide * 0.9 : 0);
      const sz = tz + (across ? 0 : sSide * 0.9);
      if (!containsPoint(court, sx, sz)) continue;
      transform.scale.set(0.85, 0.55, 0.85);
      transform.position.set(sx, 0.22, sz);
      transform.updateMatrix();
      shrubs.setMatrixAt(shrubIdx++, transform.matrix);
    }
    planted++;
  }
  trunks.count = planted;
  canopies.count = canopyIdx;
  shrubs.count = shrubIdx;
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  shrubs.instanceMatrix.needsUpdate = true;
  canopies.castShadow = false;
  shrubs.castShadow = false;
  canopies.receiveShadow = shrubs.receiveShadow = true;
  canopies.userData["isFoliage"] = true;
  shrubs.userData["isFoliage"] = true;
  garden.add(trunks, canopies, shrubs);
  return garden;
}

/** Guard exposed corridor edges without closing doors, landings, or the courtyard. */
export function courtyardParapets(objects: MapObject[], level: number) {
  const group = new T.Group();
  // Build the rectangular courtyard as a continuous frame instead of sampling
  // the much longer surrounding corridors, which left gaps at their intersections.
  const voids = objects.filter(o => o.openToSky);
  const corner = voids.find(o => !o.points && o.x === 11.895 && o.y === 11.895 && o.w === 11.065 && o.h === 11.203);
  if (corner) {
    const {x,y,w,h} = corner;
    const height = level === 0 ? .48 : 1.06;
    for (const [thickness, rise, center, color] of [
      [.17, height, height/2, "#b7a58e"], [.23, .075, height+.0375, "#586661"],
    ] as const) {
      for (const sign of [-1,1]) {
        group.add(box(w+2*thickness,rise,thickness,color,x+w/2,center,y+h/2+sign*(h+thickness)/2));
        group.add(box(thickness,rise,h,color,x+w/2+sign*(w+thickness)/2,center,y+h/2));
      }
    }
    voids.splice(voids.indexOf(corner),1);
  }
  if (!voids.length) return group;
  const corridors = objects.filter(o => o.type === "corridor" || o.type === "lobby");
  const adjoining = objects.filter(o =>
    ["room", "lab", "restroom", "stairs", "elevator", "entrance", "door"].includes(o.type));
  const built = new Set<string>();
  const height = level === 0 ? .48 : 1.06;
  for (const corridor of corridors) {
    const {x,y,w,h} = corridor;
    const points = corridor.points ?? [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
    for (const [[ax,ay],[bx,by]] of points.map((p,i) => [p,points[(i+1)%points.length]])) {
      const length = Math.hypot(bx-ax,by-ay);
      if (length < .2) continue;
      const dx = (bx-ax)/length, dy = (by-ay)/length;
      const mx = (ax+bx)/2, my = (ay+by)/2;
      const sign = containsPoint(corridor,mx-dy*.03,my+dx*.03) ? -1 : 1;
      const nx = -sign*dy, ny = sign*dx;
      function exposed(distance: number) {
        const px = ax+distance*dx, py = ay+distance*dy;
        if (adjoining.some(o => containsPoint(o,px+.13*nx,py+.13*ny)
                             || containsPoint(o,px-.08*nx,py-.08*ny))) return false;
        if (corridors.some(o => o !== corridor && containsPoint(o,px+.09*nx,py+.09*ny))) return false;
        return [.09,.24,.48,.74].some(offset =>
          voids.some(o => containsPoint(o,px+offset*nx,py+offset*ny)));
      }
      function addRun(start: number, end: number) {
        if (end-start < .25) return;
        const mx = ax+dx*(start+end)/2-nx*.085;
        const mz = ay+dy*(start+end)/2-ny*.085;
        const key = [mx,mz,end-start].map(value => Math.round(value*30)).join(",");
        if (built.has(key)) return;
        built.add(key);
        // Seat parapet cleanly flush at y=0 (no 0.23m skirt hanging down past upper-floor slab edge).
        const wall = box(end - start, height, .17, "#b7a58e", mx, height / 2, mz);
        const cap = box(end - start + .025, .075, .23, "#586661", mx, height + .0375, mz);
        wall.rotation.y = cap.rotation.y = -Math.atan2(dy,dx);
        wall.castShadow = cap.castShadow = true;
        group.add(wall,cap);
      }
      const samples = Math.ceil(length/.14), step = length/samples;
      let start = -1;
      for (let i=0;i<=samples;i++) {
        if (i<samples && exposed((i+.5)*step)) {
          if (start<0) start = i*step;
        } else if (start>=0) {
          addRun(start,i*step);
          start = -1;
        }
      }
    }
  }
  return group;
}

export function stairThreshold(stair: MapObject) {
  const {x,y,w,h,connector} = stair;
  // Meet the existing corridor flush at the common entry/landing end of every staircase.
  if (connector === "S-SOUTH") return box(w, .25, .12, "#a69e90", x + w / 2, -.126, y + h + .06);
  if (connector === "S-EAST") return box(.12, .25, h, "#a69e90", x + w + .06, -.126, y + h / 2);
  if (connector === "S-CENTER") return box(2.49, .25, .18, "#a69e90", x + 1.245, -.126, y - .09);
  return undefined;
}
