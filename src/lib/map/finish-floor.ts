import { containsPoint } from "./pathfind";
import { sizes, roomPieces, overlaps, type Preset } from "./block-layout";
import { bboxOf, type MapDoc, type MapObject, type ObjType } from "./types";

const materials: ObjType[] = ["corridor", "entrance", "lobby", "room", "lab", "restroom"];

export function canFinishFloor(area: MapObject) {
  return !area.block && materials.includes(area.type);
}

// A polygon edge crossing the tile interior means that part of the tile falls outside.
// Test the open rectangle so tiles can share an entire edge with the footprint.
function crossesInterior(a: number[], b: number[], tile: Pick<MapObject, "x" | "y" | "w" | "h">) {
  let start = 0,
    end = 1;
  for (const [axis, low, high] of [
    [0, tile.x, tile.x + tile.w],
    [1, tile.y, tile.y + tile.h],
  ]) {
    const min = low + 1e-6,
      max = high - 1e-6,
      delta = b[axis] - a[axis];
    if (!delta) {
      if (a[axis] < min || a[axis] > max) return false;
    } else {
      const t = (min - a[axis]) / delta,
        u = (max - a[axis]) / delta;
      start = Math.max(start, Math.min(t, u));
      end = Math.min(end, Math.max(t, u));
      if (start > end) return false;
    }
  }
  return true;
}

export function finishFloor(doc: MapDoc, id: string): MapDoc {
  const area = doc.objects.find((o) => o.id === id);
  if (!area || !canFinishFloor(area)) return doc;
  const height = area.floorThickness ?? sizes[area.type]?.height ?? 0.1;
  const objects = doc.objects.filter((tile) => {
    if (
      !tile.block ||
      tile.floorId !== area.floorId ||
      tile.type !== area.type ||
      (tile.blockHeight ?? 1) > 0.3 ||
      tile.x < area.x - 1e-6 ||
      tile.y < area.y - 1e-6 ||
      tile.x + tile.w > area.x + area.w + 1e-6 ||
      tile.y + tile.h > area.y + area.h + 1e-6
    )
      return true;
    if (!containsPoint(area, tile.x + tile.w / 2, tile.y + tile.h / 2)) return true;
    return !!area.points?.some((p, i, points) =>
      crossesInterior(p, points[(i + 1) % points.length], tile),
    );
  });
  return {
    ...doc,
    objects: objects.map((o) => (o.id === id ? { ...o, floorThickness: height } : o)),
  };
}

export function fittedFurniture(area: MapObject, preset: Preset, objects: MapObject[]) {
  const occupied = objects.filter(
    (o) =>
      o.floorId === area.floorId &&
      (o.block || o.type === "door" || o.type === "obstacle" || o.type === "wall"),
  );
  return roomPieces(preset, { x: area.x, y: area.y, layer: 0 }, area).filter(
    (p) =>
      (p.type === "obstacle" || p.type === "urinal") &&
      p.x >= area.x &&
      p.y >= area.y &&
      p.x + p.w <= area.x + area.w &&
      p.y + p.h <= area.y + area.h &&
      containsPoint(area, p.x + p.w / 2, p.y + p.h / 2) &&
      !area.points?.some((v, i, pts) => crossesInterior(v, pts[(i + 1) % pts.length], p)) &&
      !occupied.some((o) =>
        o.type === "wall" && o.points
          ? o.points.some((v, i, pts) => i > 0 && crossesInterior(pts[i - 1], v, p))
          : overlaps(p, { ...o, layer: 0, height: o.blockHeight ?? 1 }),
      ),
  );
}

type Pt = [number, number];

function wallSegments(o: MapObject): [Pt, Pt][] {
  if (o.points && o.points.length >= 2) {
    const segs: [Pt, Pt][] = [];
    for (let i = 1; i < o.points.length; i++) segs.push([o.points[i - 1], o.points[i]]);
    return segs;
  }
  return o.w >= o.h
    ? [[[o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]]]
    : [[[o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h]]];
}

function snapEndpoints(segs: { a: Pt; b: Pt; type: "wall" | "glass_wall"; height: number }[], dist = 0.35) {
  const anchors: Pt[] = [];
  const snap = (p: Pt): Pt => {
    for (const q of anchors) {
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= dist) return q;
    }
    const rounded: Pt = [+p[0].toFixed(2), +p[1].toFixed(2)];
    anchors.push(rounded);
    return rounded;
  };
  return segs.map((s) => ({ ...s, a: snap(s.a), b: snap(s.b) })).filter((s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) > 0.01);
}

/** Snap nearby endpoints and merge connected same-type walls into continuous polylines. */
export function joinWalls(walls: MapObject[]): MapObject[] {
  const raw = walls.flatMap((w) => {
    const type: "wall" | "glass_wall" = w.type === "glass_wall" ? "glass_wall" : "wall";
    return wallSegments(w).map(([a, b]) => ({ a, b, type, height: w.blockHeight ?? 3 }));
  });
  const segs = snapEndpoints(raw);
  const used = new Set<number>();
  const chains: { type: "wall" | "glass_wall"; height: number; points: Pt[] }[] = [];
  const same = (p: Pt, q: Pt) => p[0] === q[0] && p[1] === q[1];

  for (let i = 0; i < segs.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const s = segs[i];
    const pts: Pt[] = [s.a, s.b];
    let height = s.height;
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < segs.length; j++) {
        if (used.has(j) || segs[j].type !== s.type) continue;
        const n = segs[j];
        if (same(pts[pts.length - 1], n.a)) {
          pts.push(n.b);
          height = Math.max(height, n.height);
          used.add(j);
          grew = true;
        } else if (same(pts[pts.length - 1], n.b)) {
          pts.push(n.a);
          height = Math.max(height, n.height);
          used.add(j);
          grew = true;
        } else if (same(pts[0], n.b)) {
          pts.unshift(n.a);
          height = Math.max(height, n.height);
          used.add(j);
          grew = true;
        } else if (same(pts[0], n.a)) {
          pts.unshift(n.b);
          height = Math.max(height, n.height);
          used.add(j);
          grew = true;
        }
      }
    }
    chains.push({ type: s.type, height, points: pts });
  }
  const base = walls[0];
  return chains.map((c, idx) => ({
    ...base,
    id: idx === 0 ? base.id : `${base.id}_j${idx}`,
    type: c.type,
    block: undefined,
    blockHeight: c.height,
    points: c.points,
    ...bboxOf(c.points),
  }));
}

/** Derive an enclosed room polygon (or bounding box) from a set of walls. */
export function footprintFromWalls(walls: MapObject[]): { x: number; y: number; w: number; h: number; points?: Pt[] } {
  const segs = snapEndpoints(
    walls.flatMap((w) => wallSegments(w).map(([a, b]) => ({ a, b, type: "wall" as const, height: w.blockHeight ?? 3 }))),
  );
  if (!segs.length) return { x: 0, y: 0, w: 4, h: 4 };
  const key = (p: Pt) => `${p[0]},${p[1]}`;
  const adj = new Map<string, { pt: Pt; segIdx: number }[]>();
  segs.forEach((s, idx) => {
    const ka = key(s.a), kb = key(s.b);
    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka)!.push({ pt: s.b, segIdx: idx });
    adj.get(kb)!.push({ pt: s.a, segIdx: idx });
  });
  // Try walking a closed loop starting from the first segment.
  const loop: Pt[] = [segs[0].a, segs[0].b];
  const visited = new Set<number>([0]);
  while (visited.size < segs.length) {
    const cur = loop[loop.length - 1];
    if (key(cur) === key(loop[0]) && loop.length >= 4) break;
    const next = (adj.get(key(cur)) ?? []).find((e) => !visited.has(e.segIdx));
    if (!next) break;
    visited.add(next.segIdx);
    loop.push(next.pt);
  }
  if (loop.length >= 4 && key(loop[loop.length - 1]) === key(loop[0])) {
    const poly = loop.slice(0, -1);
    return { ...bboxOf(poly), points: poly };
  }
  const allPts = segs.flatMap((s) => [s.a, s.b]);
  return bboxOf(allPts);
}

/** Merge touching or overlapping same-type area blocks into a single polygon MapObject. */
export function mergeAreas(areas: MapObject[]): MapObject | null {
  if (areas.length < 2) return null;
  const xs = Array.from(new Set(areas.flatMap((a) => [a.x, +(a.x + a.w).toFixed(4)]))).sort(
    (a, b) => a - b,
  );
  const ys = Array.from(new Set(areas.flatMap((a) => [a.y, +(a.y + a.h).toFixed(4)]))).sort(
    (a, b) => a - b,
  );
  const nx = xs.length - 1,
    ny = ys.length - 1;
  if (nx < 1 || ny < 1) return null;
  const filled = Array.from({ length: ny }, (_, j) =>
    Array.from({ length: nx }, (__, i) => {
      const cx = (xs[i] + xs[i + 1]) / 2,
        cy = (ys[j] + ys[j + 1]) / 2;
      return areas.some((a) => cx >= a.x && cx <= a.x + a.w && cy >= a.y && cy <= a.y + a.h);
    }),
  );
  // Collect directed boundary edges (CW in screen coords: top L->R, right T->B, bottom R->L, left B->T).
  const edges: [Pt, Pt][] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!filled[j][i]) continue;
      if (j === 0 || !filled[j - 1][i]) edges.push([[xs[i], ys[j]], [xs[i + 1], ys[j]]]);
      if (i === nx - 1 || !filled[j][i + 1]) edges.push([[xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]]]);
      if (j === ny - 1 || !filled[j + 1][i]) edges.push([[xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]]);
      if (i === 0 || !filled[j][i - 1]) edges.push([[xs[i], ys[j + 1]], [xs[i], ys[j]]]);
    }
  }
  if (!edges.length) return null;
  const key = (p: Pt) => `${p[0]},${p[1]}`;
  const byStart = new Map<string, number[]>();
  edges.forEach(([a], idx) => {
    const k = key(a);
    if (!byStart.has(k)) byStart.set(k, []);
    byStart.get(k)!.push(idx);
  });
  const used = new Set<number>();
  const poly: Pt[] = [edges[0][0], edges[0][1]];
  used.add(0);
  while (true) {
    const cur = poly[poly.length - 1];
    if (key(cur) === key(poly[0])) break;
    const nextIdx = (byStart.get(key(cur)) ?? []).find((idx) => !used.has(idx));
    if (nextIdx === undefined) break;
    used.add(nextIdx);
    poly.push(edges[nextIdx][1]);
  }
  if (key(poly[poly.length - 1]) !== key(poly[0])) return null;
  poly.pop();
  // Remove collinear intermediate vertices.
  const clean = poly.filter((p, idx) => {
    const prev = poly[(idx - 1 + poly.length) % poly.length];
    const next = poly[(idx + 1) % poly.length];
    return !((prev[0] === p[0] && p[0] === next[0]) || (prev[1] === p[1] && p[1] === next[1]));
  });
  const base = areas[0];
  const thickness = areas.reduce((m, a) => Math.max(m, a.floorThickness ?? a.blockHeight ?? 0.1), 0.1);
  return {
    ...base,
    block: undefined,
    blockHeight: undefined,
    floorThickness: thickness,
    points: clean,
    ...bboxOf(clean),
  };
}
