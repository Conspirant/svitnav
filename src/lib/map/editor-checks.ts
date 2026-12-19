import { CONNECTORS, SEARCHABLE, bboxOf, center, type MapDoc, type MapObject } from "./types";
import { isCampusOffice } from "./entrance-facade";
import { buildGraph, findRoute } from "./pathfind";

type Point = [number, number];
export interface WallEdge { id: string; owner: string; a: Point; b: Point }
export interface MapIssue { objectId: string; floorId: string; message: string }

export function fixtureEdges(objects: MapObject[], floorId: string): WallEdge[] {
  return objects.flatMap((o) => {
    if (o.floorId !== floorId) return [];
    const wall = o.type === "wall" || o.type === "glass_wall";
    if (!wall && !["room", "lab", "restroom"].includes(o.type) && !(["lobby", "corridor"].includes(o.type) && isCampusOffice(o))) return [];
    const points: Point[] = o.points?.length ? o.points : wall
      ? o.w >= o.h ? [[o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]]
        : [[o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h]]
      : [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
    return points.flatMap((a, index) => {
      const b = points[index + 1] ?? (wall ? undefined : points[0]);
      return !b || o.hiddenWalls?.includes(index) || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05
        ? [] : [{ id: `${o.id}:${index}`, owner: o.name || o.type, a, b }];
    });
  });
}

export function attachFixture(fixture: MapObject, edge: WallEdge, width: number): Partial<MapObject> {
  const [first, second] = fixture.points ?? [];
  const [x, y] = first && second ? [(first[0] + second[0]) / 2, (first[1] + second[1]) / 2] : center(fixture);
  const [ax, ay] = edge.a;
  const dx = edge.b[0] - ax, dy = edge.b[1] - ay;
  const length = Math.hypot(dx, dy);
  const half = Math.min(length, Math.max(0.2, width)) / 2;
  const position = Math.max(half, Math.min(length - half, ((x - ax) * dx + (y - ay) * dy) / length));
  const points: Point[] = [position - half, position + half].map((t) => [ax + t * dx / length, ay + t * dy / length]);
  const bounds = bboxOf(points);
  const thickness = fixture.type === "door" ? 0.42 : 0.18;
  const w = Math.max(thickness, bounds.w), h = Math.max(thickness, bounds.h);
  return {
    x: bounds.x - (w - bounds.w) / 2, y: bounds.y - (h - bounds.h) / 2,
    w, h, points, fixtureEdge: edge.id,
  };
}

export function linkedDestinations(object: MapObject, objects: MapObject[]) {
  return object.connector ? objects.filter((other) => other.floorId !== object.floorId
    && other.type === object.type && other.connector === object.connector) : [];
}

export function validateDraft(doc: MapDoc): MapIssue[] {
  const issues: MapIssue[] = [];
  const report = (o: MapObject, text: string) => issues.push({ objectId: o.id, floorId: o.floorId, message: `${o.name || o.type} — ${text}` });
  const byFloor = new Map(doc.floors.map((floor) => [floor.id, fixtureEdges(doc.objects, floor.id)]));
  const fixtures = doc.objects.filter((o) => o.type === "door" || o.type === "window");
  for (const [index, o] of fixtures.entries()) {
    const [x, y] = center(o);
    const candidates = byFloor.get(o.floorId) ?? [];
    const attached = candidates.some((edge) => {
      const dx = edge.b[0] - edge.a[0], dy = edge.b[1] - edge.a[1];
      const len = Math.hypot(dx, dy);
      const along = ((x - edge.a[0]) * dx + (y - edge.a[1]) * dy) / len;
      const away = Math.abs((x - edge.a[0]) * dy - (y - edge.a[1]) * dx) / len;
      return along >= 0 && along <= len && away < 0.35 && (!o.fixtureEdge || o.fixtureEdge === edge.id);
    });
    if (o.type === "door" && !attached) report(o, "door is off its host wall or the host is missing");
    for (let i = index + 1; i < fixtures.length; i++) {
      const p = fixtures[i];
      if (p.floorId === o.floorId && Math.min(o.x + o.w, p.x + p.w) - Math.max(o.x, p.x) > 0.12
          && Math.min(o.y + o.h, p.y + p.h) - Math.max(o.y, p.y) > 0.12) report(o, `opening overlaps ${p.name || p.type}`);
    }
  }
  if (doc.floors.length > 1) for (const o of doc.objects) {
    if (CONNECTORS.includes(o.type) && !linkedDestinations(o, doc.objects).length) report(o, "no matching connector on another floor");
  }
  const origin = doc.objects.find((o) => o.type === "entrance");
  const graph = origin && buildGraph(doc);
  if (origin) for (const o of doc.objects) {
    if (o !== origin && o.name && SEARCHABLE.includes(o.type) && (!graph || !findRoute(doc, graph, origin, o))) {
      report(o, `no route from ${origin.name || "the entrance"}`);
    }
  }
  return issues;
}
