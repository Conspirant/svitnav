import { containsPoint } from "./pathfind";
import { sizes, roomPieces, overlaps, type Preset } from "./block-layout";
import type { MapDoc, MapObject, ObjType } from "./types";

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
