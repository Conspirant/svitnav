import * as T from "three";
import clipping from "polygon-clipping";
import type { MapObject } from "@/lib/map/types";

export function planRing(area: MapObject): [number, number][] {
  const { x, y, w, h } = area;
  return area.points && area.points.length >= 3
    ? area.points
    : [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ];
}

/** Merge adjoining openings before triangulation to remove slivers across the void. */
export function slabShapes(outline: MapObject, openings: MapObject[]) {
  const result = clipping.difference([planRing(outline)], ...openings.map((o) => [planRing(o)]));
  const vectors = (ring: [number, number][]) =>
    ring.slice(0, -1).map(([x, y]) => new T.Vector2(x, -y));
  return result.map(([outer, ...holes]) => {
    const shape = new T.Shape(vectors(outer));
    shape.holes.push(...holes.map((hole) => new T.Path(vectors(hole))));
    return shape;
  });
}
