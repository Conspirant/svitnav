import { WALKABLE, type MapObject } from "./types";

type Axis = "x" | "y";
type Edge = { at: number; low: number; high: number; outward: number };
export const canCloseAreaSeams = (o: MapObject) =>
  !o.block && !o.points?.length && (WALKABLE.includes(o.type) || o.type === "obstacle");

function edges(object: MapObject, axis: Axis): Edge[] {
  const { x, y, w, h } = object;
  const points = object.points?.length ? object.points : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const index = axis === "x" ? 0 : 1;
  const orientation = Math.sign(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0));
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length];
    if (Math.abs(p[index] - q[index]) > 0.000001) return [];
    return [{ at: p[index], outward: orientation * (axis === "x" ? 1 : -1) * Math.sign(q[1 - index] - p[1 - index]), low: Math.min(p[1 - index], q[1 - index]), high: Math.max(p[1 - index], q[1 - index]) }];
  });
}

export function nearbyAreaEdge(objects: MapObject[], axis: Axis, at: number, cross: number, tolerance: number) {
  let best = tolerance;
  let value: number | undefined;
  for (const object of objects) for (const edge of edges(object, axis)) {
    const distance = Math.abs(edge.at - at);
    if (distance < best && cross >= edge.low - tolerance && cross <= edge.high + tolerance) {
      best = distance;
      value = edge.at;
    }
  }
  return value;
}

export function closeAreaSeams(area: MapObject, objects: MapObject[], tolerance = 0.5) {
  if (!canCloseAreaSeams(area)) return area;
  const neighbors = objects.filter((o) => o.id !== area.id && o.floorId === area.floorId &&
    !o.block && (o.type === "outline" || WALKABLE.includes(o.type) || o.type === "obstacle"));
  const side = (axis: Axis, position: number, direction: number, low: number, high: number) => {
    let best = tolerance + 0.000001;
    let result = position;
    for (const object of neighbors) for (const edge of edges(object, axis)) {
      if (edge.outward !== (object.type === "outline" ? direction : -direction)) continue;
      const gap = (edge.at - position) * direction;
      const overlap = Math.min(edge.high, high) - Math.max(edge.low, low);
      if (gap >= -0.000001 && gap < best && overlap >= (high - low) * 0.5) {
        result = gap <= 0.000001 ? position : edge.at;
        best = gap;
      }
    }
    return result;
  };
  const right = area.x + area.w, bottom = area.y + area.h;
  const x = side("x", area.x, -1, area.y, bottom);
  const y = side("y", area.y, -1, area.x, right);
  const w = side("x", right, 1, area.y, bottom) - x;
  const h = side("y", bottom, 1, area.x, right) - y;
  return x === area.x && y === area.y && w === area.w && h === area.h ? area : { ...area, x, y, w, h };
}
