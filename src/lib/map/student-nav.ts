import { buildGraph, findRoute, type Graph, type Route } from "./pathfind";
import { center, type MapDoc, type MapObject, type ObjType } from "./types";

export interface NavStep {
  text: string;
  floorId: string;
  icon: "walk" | "stairs" | "lift" | "pin" | "turn-left" | "turn-right";
  focusPoint?: [number, number];
}

const LANDMARK_TYPES = new Set<ObjType>(["room", "lab", "restroom", "lobby", "entrance", "poi"]);

/**
 * Finds the nearest walkable facility of a given type from `from` (or falls back to the first match).
 */
export function findNearestFacility(
  doc: MapDoc,
  from: MapObject | null,
  places: MapObject[],
  filter: string,
  avoidStairs: boolean,
  cachedGraph?: Graph | null
): MapObject | null {
  const candidates = places.filter((p) =>
    filter === "entrance" ? p.type === "entrance" || p.type === "poi" : p.type === filter
  );
  if (!candidates.length) return null;
  if (!from) return candidates[0];

  const [fx, fy] = center(from);
  const ranked = candidates
    .filter((c) => c.id !== from.id)
    .slice()
    .sort((a, b) => {
      const aSame = a.floorId === from.floorId ? 0 : 1;
      const bSame = b.floorId === from.floorId ? 0 : 1;
      if (aSame !== bSame) return aSame - bSame;
      const [ax, ay] = center(a);
      const [bx, by] = center(b);
      return Math.hypot(ax - fx, ay - fy) - Math.hypot(bx - fx, by - fy);
    });

  if (!ranked.length) return candidates[0];

  const graph = cachedGraph ?? buildGraph(doc);
  if (!graph) return ranked[0];

  let bestObj: MapObject | null = null;
  let bestDist = Infinity;

  for (const cand of ranked.slice(0, 8)) {
    const r = findRoute(doc, graph, from, cand, { avoidStairs });
    if (r && r.total < bestDist) {
      bestDist = r.total;
      bestObj = cand;
    }
  }

  return bestObj ?? ranked[0];
}

function simplifyPathForTurns(pts: [number, number][], minSegM = 2.0): [number, number][] {
  if (pts.length <= 2) return pts;
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = pts[i];
    if (Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) >= minSegM) {
      out.push(curr);
    }
  }
  const last = pts[pts.length - 1];
  const prev = out[out.length - 1];
  if (Math.hypot(last[0] - prev[0], last[1] - prev[1]) < 0.5 && out.length > 1) {
    out[out.length - 1] = last;
  } else {
    out.push(last);
  }
  return out;
}

function nearestLandmarkName(
  pt: [number, number],
  floorId: string,
  objects: MapObject[],
  excludeIds: Set<string>
): string | null {
  let bestName: string | null = null;
  let bestDist = 8; // meters
  for (const o of objects) {
    if (o.floorId !== floorId || excludeIds.has(o.id) || !o.name.trim()) continue;
    if (!LANDMARK_TYPES.has(o.type)) continue;
    const [cx, cy] = center(o);
    const d = Math.hypot(cx - pt[0], cy - pt[1]);
    if (d < bestDist) {
      bestDist = d;
      bestName = o.name.trim();
    }
  }
  return bestName;
}

/**
 * Converts a multi-floor Route into turn-by-turn steps with landmarks and focus coordinates.
 */
export function buildTurnByTurnSteps(
  route: Route,
  from: MapObject,
  to: MapObject,
  objects: MapObject[],
  floorName: (id: string) => string
): NavStep[] {
  const out: NavStep[] = [];
  const exclude = new Set([from.id, to.id]);

  route.legs.forEach((leg, legIdx) => {
    const t = route.transitions[legIdx];
    const targetName = t ? t.via.name : to.name;
    const pts = simplifyPathForTurns(leg.points, 2.0);

    if (pts.length < 2) {
      const startLabel = legIdx === 0 ? `from ${from.name}` : `on ${floorName(leg.floorId)}`;
      out.push({
        text: `Walk ${Math.max(1, Math.round(leg.length))} m ${startLabel} to ${targetName}`,
        floorId: leg.floorId,
        icon: "walk",
        focusPoint: pts[0] ?? center(legIdx === 0 ? from : to),
      });
    } else {
      let segStartIdx = 0;
      let accumDist = 0;
      let isFirstSegmentOfRoute = legIdx === 0;

      for (let i = 1; i < pts.length; i++) {
        const segLen = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        accumDist += segLen;

        if (i < pts.length - 1) {
          const v1x = pts[i][0] - pts[i - 1][0];
          const v1y = pts[i][1] - pts[i - 1][1];
          const v2x = pts[i + 1][0] - pts[i][0];
          const v2y = pts[i + 1][1] - pts[i][1];
          const len1 = Math.hypot(v1x, v1y);
          const len2 = Math.hypot(v2x, v2y);

          if (len1 > 0.1 && len2 > 0.1) {
            const dot = (v1x * v2x + v1y * v2y) / (len1 * len2);
            const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
            // Significant turn >= 35 degrees
            if (angle >= (35 * Math.PI) / 180) {
              const cross = v1x * v2y - v1y * v2x;
              // In SVG (+x right, +y down): cross > 0 is right, cross < 0 is left
              const isRight = cross > 0;
              const turnWord = angle >= (135 * Math.PI) / 180
                ? "Turn around"
                : angle >= (60 * Math.PI) / 180
                  ? isRight ? "Turn right" : "Turn left"
                  : isRight ? "Bear right" : "Bear left";

              const landmark = nearestLandmarkName(pts[i], leg.floorId, objects, exclude);
              const walkPrefix = isFirstSegmentOfRoute ? ` from ${from.name}` : "";
              if (accumDist >= 2) {
                out.push({
                  text: `Walk ${Math.round(accumDist)} m${walkPrefix}`,
                  floorId: leg.floorId,
                  icon: "walk",
                  focusPoint: pts[segStartIdx],
                });
              }
              out.push({
                text: landmark ? `${turnWord} near ${landmark}` : turnWord,
                floorId: leg.floorId,
                icon: isRight ? "turn-right" : "turn-left",
                focusPoint: pts[i],
              });

              segStartIdx = i;
              accumDist = 0;
              isFirstSegmentOfRoute = false;
            }
          }
        }
      }

      if (accumDist >= 1 || out.length === 0 || out[out.length - 1].floorId !== leg.floorId) {
        const distLabel = Math.max(1, Math.round(accumDist || leg.length));
        const walkPrefix = isFirstSegmentOfRoute ? ` from ${from.name}` : "";
        out.push({
          text: `Walk ${distLabel} m${walkPrefix} to ${targetName}`,
          floorId: leg.floorId,
          icon: "walk",
          focusPoint: pts[segStartIdx],
        });
      }
    }

    if (t) {
      out.push({
        text: `Take ${t.via.name} to ${floorName(t.toFloorId)}`,
        floorId: t.toFloorId,
        icon: t.via.type === "stairs" || t.via.type === "escalator" ? "stairs" : "lift",
        focusPoint: center(t.via),
      });
    }
  });

  out.push({
    text: `Arrive at ${to.name}`,
    floorId: to.floorId,
    icon: "pin",
    focusPoint: center(to),
  });

  return out;
}

export function parseRouteParams(search: string): { fromId: string | null; toId: string | null } {
  const params = new URLSearchParams(search);
  return {
    fromId: params.get("from"),
    toId: params.get("to"),
  };
}

export function buildShareUrl(origin: string, pathname: string, fromId: string, toId?: string | null): string {
  const params = new URLSearchParams();
  params.set("from", fromId);
  if (toId) params.set("to", toId);
  return `${origin}${pathname}?${params.toString()}`;
}
