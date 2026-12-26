import type { MapObject } from "./types";

export function stairDirection(o: MapObject) {
  // Older SVIT drafts stored the approach direction backwards.
  if (o.connector === "S-SOUTH" && o.stairDirection === "south") return "north";
  if (o.connector === "S-EAST" && o.stairDirection === "east") return "west";
  return o.stairDirection ?? (o.w > o.h ? "east" : "south");
}

export function landingDepth(run: number, landing = 0) {
  return landing > 0 ? Math.min(run * 0.45, landing) : Math.max(1.2, Math.min(run * 0.34, 2.8));
}

/** Continuous tread envelope in storeys. Coordinates match stairModel's rotated local axes. */
export function stairProgress(o: MapObject, x: number, z: number) {
  const flights = o.stairFlights;
  if (flights?.length) {
    const total = flights.reduce((n, f) => n + f.steps, 0);
    let done = 0;
    for (const f of flights) {
      const u = (x - f.x) / f.w,
        v = (z - f.y) / f.h;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
        const t =
          f.direction === "east"
            ? u
            : f.direction === "west"
              ? 1 - u
              : f.direction === "south"
                ? v
                : 1 - v;
        return (done + t * f.steps) / total;
      }
      done += f.steps;
      // The two flat corner platforms on the west side of the lift shaft.
      if (x < flights[0].x && z >= f.y) return done / total;
    }
    return 1;
  }
  const dir = stairDirection(o);
  const across = dir === "east" || dir === "west";
  const run = across ? o.w : o.h,
    span = across ? o.h : o.w;
  const u = x - o.x,
    v = z - o.y;
  const along = dir === "east" ? u : dir === "west" ? run - u : dir === "south" ? v : run - v;
  if (span < 2 || run < 2.8)
    return Math.min(1, along / (run - Math.min(run * 0.6, Math.max(0, o.stairLanding ?? 0))));
  const lateral = dir === "east" ? span - v : dir === "west" ? v : dir === "south" ? u : span - u;
  const climb = run - landingDepth(run, o.stairLanding);
  if (along >= climb) return 0.5;
  // Keep the player off the gap and the two inner handrails.
  if (Math.abs(lateral - span / 2) < Math.min(0.12, span * 0.02) + 0.18) return NaN;
  return lateral > span / 2 ? along / (2 * climb) : 1 - along / (2 * climb);
}

/** Door-side points on the flat floor, clear of the open stairwell. */
export function stairApproach(o: MapObject, upper: boolean): [number, number] | undefined {
  if (o.connector === "S-SOUTH") return [o.x + o.w * (upper ? 0.75 : 0.25), o.y + o.h + 0.4];
  if (o.connector === "S-EAST") return [o.x + o.w + 0.4, o.y + o.h * (upper ? 0.25 : 0.75)];
  if (o.connector === "S-CENTER" && o.stairFlights?.length) {
    const flights = o.stairFlights;
    const f = flights[upper ? flights.length - 1 : 0];
    return f.direction === "north" ? [f.x + f.w / 2, f.y - 0.4] : [f.x + f.w + 0.4, f.y + f.h / 2];
  }
  return undefined;
}
