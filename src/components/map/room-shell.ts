import * as T from "three";
import { containsPoint } from "@/lib/map/pathfind";
import type { MapObject } from "@/lib/map/types";
import type { Piece } from "@/lib/map/block-layout";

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
  const mesh = new T.Mesh(
    new T.BoxGeometry(w, h, d),
    new T.MeshLambertMaterial({
      color,
      transparent: glass,
      opacity: glass ? 0.36 : 1,
      depthWrite: !glass,
    }),
  );
  mesh.position.set(x, y, z);
  return mesh;
}

// Local origin at the bottom center; framed glass fits either orientation of a block.
export function windowFrame(w: number, h: number, d: number) {
  const group = new T.Group(),
    t = Math.min(0.055, w / 5, h / 5);
  group.add(box(w, h, d * 0.4, "#98d9e5", 0, h / 2, 0, true));
  for (const x of [-w / 2 + t / 2, 0, w / 2 - t / 2])
    group.add(box(t, h, d, "#576b73", x, h / 2, 0));
  for (const y of [t / 2, h - t / 2]) group.add(box(w, t, d, "#576b73", 0, y, 0));
  return group;
}

export function doorFrame(w: number, h: number, d: number) {
  const group = new T.Group(),
    jamb = Math.min(0.08, w / 6);
  group.add(
    box(jamb, h, d + 0.02, "#4a5568", -w / 2 + jamb / 2, h / 2, 0),
    box(jamb, h, d + 0.02, "#4a5568", w / 2 - jamb / 2, h / 2, 0),
    box(w, 0.08, d + 0.02, "#4a5568", 0, h - 0.04, 0),
    box(w, 0.025, d, "#b47c50", 0, 0.0125, 0),
  );
  return group;
}

export function fixtureModel(b: Piece) {
  let group = new T.Group();
  if (b.type === "door") {
    group = doorFrame(Math.max(b.w, b.h), b.height, Math.min(b.w, b.h));
    if (b.h > b.w) group.rotation.y = Math.PI / 2;
  } else if (b.type === "window" || b.type === "glass_wall") {
    group = windowFrame(Math.max(b.w, b.h), b.height, Math.min(b.w, b.h));
    if (b.h > b.w) group.rotation.y = Math.PI / 2;
  } else {
    // Porcelain back, projecting basin and flush plate.
    group.add(box(0.88, 0.76, 0.19, "#e0e9ed", 0, 0.59, -0.35));
    const bowl = new T.Mesh(
      new T.SphereGeometry(1, 20, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new T.MeshLambertMaterial({ color: "#e4eff2", side: T.DoubleSide }),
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

export function roomShell(room: MapObject, objects: MapObject[]) {
  const group = new T.Group();
  const pts = room.points?.length
    ? room.points
    : [
        [room.x, room.y],
        [room.x + room.w, room.y],
        [room.x + room.w, room.y + room.h],
        [room.x, room.y + room.h],
      ];
  const fixtures = objects.filter(
    (o) =>
      o.floorId === room.floorId &&
      (o.type === "door" || o.type === "window" || o.type === "wall" || o.type === "glass_wall"),
  );
  const orientation = Math.sign(
    pts.reduce((sum, p, i) => {
      const q = pts[(i + 1) % pts.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0),
  );
  for (let i = 0; i < pts.length; i++) {
    if (room.hiddenWalls?.includes(i)) continue;
    const a = pts[i],
      b = pts[(i + 1) % pts.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.01) continue;
    const dx = (b[0] - a[0]) / length,
      dz = (b[1] - a[1]) / length;
    const edge = new T.Group();
    edge.position.set(a[0] - orientation * dz * 0.065, 0, a[1] + orientation * dx * 0.065);
    edge.rotation.y = -Math.atan2(dz, dx);
    edge.userData["span"] = length;
    edge.userData["roomId"] = room.id;
    edge.userData["edgeIndex"] = i;
    group.add(edge);
    const gaps: { start: number; end: number }[] = [];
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
    function panel(start: number, end: number) {
      const span = end - start,
        mid = (start + end) / 2,
        height = 3;
      if (span < 0.001) return;
      if (span < 3 || room.type === "restroom") {
        edge.add(box(span, height, 0.12, "#c5beb1", mid, height / 2, 0));
        return;
      }
      const opening = Math.min(span * 0.6, 3);
      edge.add(
        box(span, 0.95, 0.12, "#c5beb1", mid, 0.475, 0),
        box(span, 0.8, 0.12, "#c5beb1", mid, 2.6, 0),
      );
      for (const side of [-1, 1])
        edge.add(
          box(
            (span - opening) / 2,
            1.25,
            0.12,
            "#c5beb1",
            mid + (side * (span + opening)) / 4,
            1.575,
            0,
          ),
        );
      const pane = windowFrame(opening, 1.25, 0.12);
      pane.position.set(mid, 0.95, 0);
      edge.add(pane);
    }
    let cursor = 0;
    for (const gap of gaps.sort((a, b) => a.start - b.start)) {
      panel(cursor, gap.start);
      cursor = Math.max(cursor, gap.end);
    }
    panel(cursor, length);
  }
  return group;
}

const ROOF_AREAS = new Set(["room", "lab", "restroom", "corridor", "lobby", "entrance"]);

/** 3D-only roof slabs covering outlines and enclosed floor areas at ceiling height. */
export function floorRoof(objects: MapObject[]) {
  const group = new T.Group();
  const outlines = objects.filter((o) => !o.block && o.type === "outline");
  const covered = objects.filter(
    (o) =>
      !o.block &&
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
    const slab = new T.Mesh(
      new T.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false }),
      new T.MeshLambertMaterial({
        color: "#cfc9bd",
        side: T.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = 3;
    group.add(slab);
  }
  return group;
}
