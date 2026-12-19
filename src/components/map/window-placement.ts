import type { MapObject } from "@/lib/map/types";
import { wallDoorOpening } from "./door-opening";

type Point = [number, number];
export function windowOverlapsOpening(
  fixtures: MapObject[], a: Point, b: Point, sill: number, height: number,
) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length <= 0.02) return false;
  const dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length;
  return fixtures.some((o) => {
    if (o.type !== "window" && o.type !== "door") return false;
    if (o.points?.length === 2) {
      const [p, q] = o.points;
      const midpointX = (p[0] + q[0]) / 2, midpointY = (p[1] + q[1]) / 2;
      if (Math.abs(-(midpointX - a[0]) * dy + (midpointY - a[1]) * dx) > 0.25) return false;
    }
    const bottom = o.type === "door" ? 0 : o.windowSill ?? 0.95;
    const top = bottom + (o.blockHeight ?? (o.type === "door" ? 2.1 : 1.1));
    if (Math.min(top, sill + height) - Math.max(bottom, sill) < 0.03) return false;
    const opening = wallDoorOpening(o, a[0], a[1], dx, dy, length);
    return opening !== null && opening.end - opening.start >= 0.03;
  });
}
