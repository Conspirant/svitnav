import { interiorElementModel } from "./interior-element-model";
import { INTERIOR_ELEMENTS, type InteriorElement } from "@/lib/map/interior-elements";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { entranceFacade, receptionPlacement, STOREY_HEIGHT } from "@/lib/map/entrance-facade";
import type { Floor, MapObject } from "@/lib/map/types";

function ensureCCW(points: [number, number][]): T.Vector2[] {
  const vecs = points.map(([x, z]) => new T.Vector2(x, -z));
  return T.ShapeUtils.area(vecs) < 0 ? vecs.reverse() : vecs;
}

function normalizeForMerge(raw: T.BufferGeometry, matrix: T.Matrix4): T.BufferGeometry {
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  geo.applyMatrix4(matrix);
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  // Strip tangent/uv2 mismatches so mergeGeometries always succeeds cleanly.
  for (const attr of Object.keys(geo.attributes)) {
    if (attr !== "position" && attr !== "normal" && attr !== "uv") {
      geo.deleteAttribute(attr);
    }
  }
  return geo;
}

export function campusEntranceModel(
  entrance: MapObject,
  floors: Floor[],
  objects: MapObject[] = [],
  floorTexture?: T.Texture,
) {
  const layout = entranceFacade(entrance, floors);
  if (!layout) return null;

  const group = new T.Group();
  const wood = new T.MeshStandardMaterial({ color: "#8c4a2d", roughness: 0.62 });
  const steel = new T.MeshStandardMaterial({ color: "#253c48", roughness: 0.32, metalness: 0.38 });
  const concrete = new T.MeshStandardMaterial({ color: "#b0b0ac", roughness: 0.78 });
  const tile = new T.MeshStandardMaterial({
    color: "#e7c99e",
    ...(floorTexture ? { map: floorTexture } : {}),
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const plaster = new T.MeshStandardMaterial({ color: "#fff2da", roughness: 0.9 });
  const light = new T.MeshBasicMaterial({ color: "#fff0cf" });
  const glass = new T.MeshPhysicalMaterial({
    color: "#487d9e",
    transparent: true,
    opacity: 0.74,
    metalness: 0.16,
    roughness: 0.1,
    clearcoat: 0.85,
    depthWrite: false,
  });

  const box = (
    parent: T.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: T.Material,
  ) => {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  const { length, height, position, outward, footprint } = layout;
  const middleSpan = Math.min(3.4, length * 0.56);
  const halfOpening = middleSpan / length / 2;
  const stops = [0];
  const divisions = Math.max(1, Math.min(12, Math.round((length - middleSpan) / 2.5)));
  for (let i = 1; i <= divisions; i++) stops.push(((0.5 - halfOpening) * i) / divisions);
  stops.push(0.5 + halfOpening);
  for (let i = 1; i <= divisions; i++) {
    stops.push(0.5 + halfOpening + ((0.5 - halfOpening) * i) / divisions);
  }

  const openingTop = Math.min(2.75, height * 0.72);
  const ordinaryRows = Math.max(1, Math.round((height - openingTop) / 1.35));
  const levels = [
    0,
    openingTop * 0.52,
    openingTop,
    ...Array.from({ length: ordinaryRows }, (_, i) => openingTop + ((height - openingTop) * (i + 1)) / ordinaryRows),
  ];

  // Solid thin extruded entrance paving slab (eliminates DoubleSide z-fighting).
  const paving = stops.map(position);
  const rawPavingPts: [number, number][] = [
    ...paving,
    ...footprint.slice(layout.index + 2),
    ...footprint.slice(layout.index === footprint.length - 1 ? 1 : 0, layout.index),
  ];
  if (rawPavingPts.length >= 3) {
    const slabGeo = new T.ExtrudeGeometry(new T.Shape(ensureCCW(rawPavingPts)), {
      depth: 0.04,
      bevelEnabled: false,
    });
    slabGeo.computeVertexNormals();
    const slab = new T.Mesh(slabGeo, tile);
    slab.name = "entrance-paving";
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = (entrance.floorThickness ?? 0.006) + 0.005;
    group.add(slab);
  }

  stops.slice(1).forEach((t, i) => {
    const a = paving[i];
    const b = position(t);
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const bay = new T.Group();
    bay.position.set((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
    bay.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    group.add(bay);

    const doorway = i === divisions;
    for (let j = 1; j < levels.length; j++) {
      const bottom = levels[j - 1];
      const top = levels[j];
      if (doorway && top <= openingTop) continue;
      box(bay, Math.max(0.03, span - 0.06), top - bottom - 0.05, 0.034, 0, (bottom + top) / 2, 0, glass);
      box(bay, span + 0.02, 0.06, 0.1, 0, top, 0, steel);
    }

    // Structural vertical steel mullions.
    box(bay, 0.09, height, 0.12, -span / 2, height / 2, 0, steel);
    if (i === stops.length - 2) {
      box(bay, 0.09, height, 0.12, span / 2, height / 2, 0, steel);
    }

    const interiorSide = Math.sign(Math.cos(bay.rotation.y) * outward[1] + Math.sin(bay.rotation.y) * outward[0]) || 1;
    const interior = -interiorSide;

    // Exterior pressure plates sit proud of the seal, catching light along the edges.
    box(bay, .055, height, .09, -span/2, height/2, interiorSide*.096, steel);
    const edgeBay = Math.abs(i-divisions) >= divisions-1;
    if (edgeBay && length > 13) {
      const blades = Math.max(1, Math.round(span/.38));
      for (let blade=0; blade<blades; blade++) {
        const x = span*((blade+.5)/blades-.5);
        box(bay, .064, height-.26, .29, x, height/2, interiorSide*.24, wood).rotation.y = .45;
      }
    }
    // Warm cove soffit light strip & storey-aligned spandrel bands.
    box(bay, span * 0.96, 0.045, 0.18, 0, height - 0.24, interior * 0.14, light);
    for (let storey = 1; storey < Math.ceil(height / STOREY_HEIGHT); storey++) {
      const bandY = storey * STOREY_HEIGHT - 0.12;
      if (bandY + 0.22 >= height) continue;
      box(bay, span + 0.02, 0.36, 0.16, 0, bandY, interior * 0.1, plaster);
    }

    // Top concrete crown fascia.
    box(bay, span + 0.06, 0.36, 0.26, 0, height + 0.18, 0, concrete);

    if (doorway) {
      const trim = Math.min(0.22, span * 0.1);
      for (const sign of [-1, 1]) {
        box(bay, trim, openingTop, 0.42, sign * ((span - trim) / 2), openingTop / 2, 0, wood);
      }
      box(bay, span + 0.08, trim, 0.42, 0, openingTop, 0, wood);

      // Solid cantilevered entrance canopy projecting outward over the doors.
      box(bay, span + 1.4, 0.22, 1.9, 0, openingTop + 0.32, interiorSide * 0.95, concrete);
      box(bay, span + 1.46, 0.06, 1.96, 0, openingTop + 0.45, interiorSide * 0.95, steel);

      for (let j=0;j<14;j++) {
        box(bay,span+1.25,.036,.095,0,openingTop+.187,interiorSide*(.32+j*.115),wood);
      }
      for (const side of [-1,1]) {
        const rod = box(bay,.042,2.25,.042,side*(span/2+.36),openingTop+1.1,interiorSide*.94,steel);
        rod.rotation.x = -interiorSide*.76;
      }
      // Double glass doors with vertical steel pull handles.
      for (const sign of [-1, 1]) {
        const paneX = sign * (span / 2 - trim - 0.05);
        box(bay, 0.032, openingTop * 0.86, Math.min(0.95, span * 0.28), paneX, openingTop * 0.44, interiorSide * 0.42, glass);
        box(bay, 0.065, 0.48, 0.04, paneX, 1.05, interiorSide * 0.74, steel);
      }
    }
  });

  // Solid extruded lobby floor tile slab behind the entrance.
  const center = footprint.reduce(([x, z], [px, pz]) => [x + px / footprint.length, z + pz / footprint.length], [0, 0]);
  const lobby = objects
    .filter((o) => o.floorId === entrance.floorId && o.type === "lobby")
    .sort(
      (a, b) =>
        Math.hypot(a.x + a.w / 2 - center[0], a.y + a.h / 2 - center[1]) -
        Math.hypot(b.x + b.w / 2 - center[0], b.y + b.h / 2 - center[1]),
    )[0];

  if (lobby && lobby.w > 3 && lobby.h > 3) {
    const wall: [number, number][] = lobby.points?.length
      ? lobby.points
      : [
          [lobby.x, lobby.y],
          [lobby.x + lobby.w, lobby.y],
          [lobby.x + lobby.w, lobby.y + lobby.h],
          [lobby.x, lobby.y + lobby.h],
        ];
    const lobbyGeo = new T.ExtrudeGeometry(new T.Shape(ensureCCW(wall)), {
      depth: 0.03,
      bevelEnabled: false,
    });
    lobbyGeo.computeVertexNormals();
    const waitingFloor = new T.Mesh(lobbyGeo, tile);
    waitingFloor.name = "lobby-floor";
    waitingFloor.rotation.x = -Math.PI / 2;
    waitingFloor.position.y = (lobby.floorThickness ?? 0.006) + 0.002;
    group.add(waitingFloor);
  }

  // Reception desk in the Main Entrance foyer, facing toward the Main Lift.
  const placement = receptionPlacement(entrance, objects);
  if (placement && !objects.some((o) => o.floorId === entrance.floorId && o.interiorElement === "reception")) {
    const reception = new T.Group();
    const lift = objects.find(
      (o) => o.floorId === entrance.floorId && o.type === "elevator",
    );
    const rot = lift
      ? Math.atan2(
          lift.x + lift.w / 2 - placement.x,
          lift.y + lift.h / 2 - placement.y,
        )
      : placement.rotation;
    reception.position.set(placement.x, placement.elevation, placement.y);
    reception.rotation.y = rot;
    reception.scale.set(placement.widthScale, 1, placement.depthScale);
    reception.updateMatrix();
    group.userData["receptionTransform"] = reception.matrix.clone();
    group.add(reception);
    const add = (kind: InteriorElement, x: number, z: number) => {
      const { w, h, height: elH, name } = INTERIOR_ELEMENTS[kind];
      reception.add(
        interiorElementModel({
          id: "",
          floorId: entrance.floorId,
          type: "obstacle",
          name,
          interiorElement: kind,
          x: x - w / 2,
          y: z - h / 2,
          w,
          h,
          blockHeight: elH,
        }),
      );
    };
    add("reception", 0, 0);
    add("backdrop", 0, -0.61);
    add("plant", -0.97, 0.49);
    add("plant", 1, 0.47);
  }

  // Batch repeated glazing, mullions, trims, and canopy into a minimal set of draw calls.
  group.updateMatrixWorld(true);
  const batches = new Map<T.Material, T.BufferGeometry[]>();
  const keep: T.Object3D[] = [];
  // Retain the exact oriented panels for walking after flattening the visual mesh.
  const panels: T.Matrix4[] = [];
  group.userData["collisionPanels"] = panels;
  group.traverse((part) => {
    if (!(part instanceof T.Mesh)) return;
    if (part.material === tile || Array.isArray(part.material)) {
      if (part.parent === group) keep.push(part);
      return;
    }
    if (part.geometry instanceof T.BoxGeometry) {
      const { width, height, depth } = part.geometry.parameters;
      panels.push(part.matrixWorld.clone().scale(new T.Vector3(width, height, depth)));
    }
    const list = batches.get(part.material) ?? [];
    list.push(normalizeForMerge(part.geometry, part.matrixWorld));
    batches.set(part.material, list);
  });

  group.clear();
  for (const obj of keep) group.add(obj);

  for (const [material, geometries] of batches) {
    if (!geometries.length) continue;
    const merged = mergeGeometries(geometries, false);
    if (merged) {
      merged.computeBoundingSphere();
      const mesh = new T.Mesh(merged, material);
      mesh.castShadow = !material.transparent;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    for (const g of geometries) g.dispose();
  }

  return group;
}
