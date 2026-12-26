import { stairDirection } from "@/lib/map/stairs";
import * as T from "three";
import {
  doorFrame,
  roomShell,
  stairModel,
  tracedStairs,
  campusLift,
  campusStairWalls,
  courtyardGarden,
  courtyardParapets,
  windowFrame,
  stairThreshold,
  floorRoof,
} from "./room-shell";
import { slabShapes } from "./slab-shapes";
import { campusClassroomWindows, roomNameplates } from "./campus-room-details";
import type { MapObject } from "@/lib/map/types";

import { STOREY_HEIGHT, CLEAR_HEIGHT, SLAB_THICKNESS } from "@/lib/map/entrance-facade";
export const rise = STOREY_HEIGHT;

// The inspection model is static. Bake nested transforms once and use a unit
// cube per finish, preserving glass separately from opaque wall panels.
export function buildStorey(
  objects: MapObject[],
  level: number,
  makeCanvas?: Parameters<typeof roomNameplates>[1],
  options: { includeFacade?: boolean; includeRoof?: boolean; atrium?: MapObject } = {},
) {
  const { includeFacade = true } = options;
  // Unlike the walkthrough there is no separate facade hiding perimeter walls.
  const extraWindows = campusClassroomWindows(objects);
  const fixtures = [
    ...objects.filter((o) => o.type === "door" || o.type === "window"),
    ...extraWindows,
  ];
  const wallFixtures = [...fixtures, ...objects.filter((item) => item.openToSky)];
  const group = new T.Group();
  const parts = new T.Group();
  parts.add(courtyardParapets(objects, level));
  const batches = new Map<T.Material, { matrix: T.Matrix4; color?: T.Color }[]>();
  const opaque = new Map<string, T.MeshStandardMaterial>();
  const finishes = new Map<string, T.MeshStandardMaterial>();
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    if (!finishes.has(color))
      finishes.set(color, new T.MeshStandardMaterial({ color, roughness: 0.72 }));
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), finishes.get(color)!);
    mesh.position.set(x, y, z);
    parts.add(mesh);
    return mesh;
  }
  const outline = objects.find((o) => o.type === "outline")!;
  const shape = slabShapes(outline, [
    ...objects.filter((o) => o.openToSky || (level > 0 && o.type === "stairs")),
    ...(options.atrium ? [options.atrium] : []),
  ]);
  for (const o of [...objects, ...extraWindows]) {
    const { x, y: z, w, h: d, type } = o;
    const cx = x + w / 2,
      cz = z + d / 2;
    if (o.openToSky) {
      if (!level) group.add(courtyardGarden(o));
    } else if (["room", "lab", "restroom"].includes(type)) {
      parts.add(roomShell(o, wallFixtures));
      const color = type === "lab" ? "#81bdb8" : type === "restroom" ? "#a5bbdb" : "#dcc5a4";
      if (!o.points) box(cx, 0.01, cz, w - 0.08, 0.02, d - 0.08, color);
      else {
        const tile = new T.Mesh(
          new T.ShapeGeometry(new T.Shape(o.points.map(([a, b]) => new T.Vector2(a, -b)))),
          new T.MeshStandardMaterial({ color }),
        );
        tile.rotation.x = -Math.PI / 2;
        tile.position.y = 0.02;
        group.add(tile);
      }
    } else if (type === "window" || type === "door") {
      const window = type === "window",
        width = Math.max(w, d);
      const frame = window
        ? windowFrame(width, o.blockHeight ?? 1.1, 0.16, o.windowStyle === "office")
        : doorFrame(width, 2.1, 0.16, o.doorSwing);
      frame.position.set(cx, window ? (o.windowSill ?? 0.95) : 0, cz);
      if (d > w) frame.rotation.y = Math.PI / 2;
      parts.add(frame);
      if (window) {
        const topY = (o.windowSill ?? 0.95) + (o.blockHeight ?? 1.1) + 0.05;
        const sillY = (o.windowSill ?? 0.95) - 0.045;
        box(cx, topY, cz, w + 0.36, 0.085, d + 0.36, "#597477");
        box(cx, sillY, cz, w + 0.19, 0.09, d + 0.19, "#adb9af");
      }
    } else if (type === "stairs") {
      parts.add(campusStairWalls(o, level));
      const threshold = level > 0 && stairThreshold(o);
      if (threshold) parts.add(threshold);
      if (level >= 2) continue;
      const direction = stairDirection(o);
      const stair = o.stairFlights
        ? tracedStairs(o, rise)
        : stairModel(w, d, rise, 0, direction, o.stairLanding);
      stair.position.set(cx, 0, cz);
      parts.add(stair);
    } else if (type === "elevator") {
      parts.add(campusLift(o));
    } else if (type === "corridor" || type === "lobby") {
      if (!o.points || o.points.length < 3) {
        box(cx, 0.003, cz, w, 0.006, d, "#c4d6cf");
      } else {
        const tile = new T.Mesh(
          new T.ShapeGeometry(new T.Shape(o.points.map(([a, b]) => new T.Vector2(a, -b)))),
          new T.MeshStandardMaterial({ color: "#c4d6cf", roughness: 0.72 }),
        );
        tile.rotation.x = -Math.PI / 2;
        tile.position.y = 0.006;
        tile.receiveShadow = true;
        group.add(tile);
      }
    }
  }
  if (includeFacade) {
    // Frame the diagonal entrance. Leave the central pair of bays open at grade.
    const [ax, az] = outline.points![3],
      [bx, bz] = outline.points![4];
    const span = Math.hypot(bx - ax, bz - az),
      angle = -Math.atan2(bz - az, bx - ax);
    const bays = 10;
    for (let i = 0; i <= bays; i++) {
      const t = i / bays;
      if (level || i !== 5)
        box(
          ax + (bx - ax) * t,
          CLEAR_HEIGHT / 2,
          az + (bz - az) * t,
          0.19,
          CLEAR_HEIGHT,
          0.22,
          "#334e59",
        ).rotation.y = angle;
      if (i === bays || (!level && (i === 4 || i === 5))) continue;
      const glass = windowFrame(span / bays - 0.13, CLEAR_HEIGHT - 0.2, 0.12);
      glass.position.set(ax + (bx - ax) * (t + 0.05), 0.1, az + (bz - az) * (t + 0.05));
      glass.rotation.y = angle;
      parts.add(glass);
    }
    box(
      (ax + bx) / 2,
      CLEAR_HEIGHT - 0.14,
      (az + bz) / 2,
      span + 0.4,
      0.28,
      level ? 0.45 : 2.4,
      "#41626d",
    ).rotation.y = angle;
  }
  const slab = new T.Mesh(
    new T.ExtrudeGeometry(shape, { depth: SLAB_THICKNESS, bevelEnabled: false }),
    new T.MeshStandardMaterial({ color: "#e4e3d8", roughness: 0.8 }),
  );
  slab.rotation.x = -Math.PI / 2;
  slab.position.y = -SLAB_THICKNESS;
  slab.receiveShadow = true;
  slab.castShadow = true;
  group.add(slab);
  parts.updateMatrixWorld(true);
  parts.traverse((part) => {
    if (!(part instanceof T.Mesh) || !(part.geometry instanceof T.BoxGeometry)) return;
    const { width, height, depth } = part.geometry.parameters;
    const matrix = part.matrixWorld.clone().scale(new T.Vector3(width, height, depth));
    let material = part.material;
    let color: T.Color | undefined;
    if (material instanceof T.MeshStandardMaterial && !material.transparent && !material.map) {
      const key = [
        material.roughness,
        material.metalness,
        material.side,
        material.emissive.getHex(),
      ].join("/");
      color = material.color;
      if (!opaque.has(key)) {
        const finish = material.clone();
        finish.color.set(0xffffff);
        finish.userData["shared"] = false;
        opaque.set(key, finish);
      }
      material = opaque.get(key)!;
    }
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material)!.push({ matrix, color });
    part.geometry.dispose();
  });
  const unit = new T.BoxGeometry();
  for (const [material, matrices] of batches) {
    const mesh = new T.InstancedMesh(unit, material, matrices.length);
    matrices.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      if (color) mesh.setColorAt(i, color);
    });
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const plates = roomNameplates(objects, makeCanvas);
  if (plates) group.add(plates);
  if (level === 2 && options.includeRoof !== false) {
    const roof = floorRoof(objects, undefined, [], true);
    roof.name = "Campus roof";
    group.add(roof);
  }
  return group;
}
