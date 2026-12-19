import { containsPoint } from "./pathfind";
import { center, type Floor, type MapObject } from "./types";

type Point = [number, number];

/** Canonical storey geometry (meters) shared by 3D exterior, entrance facade, and floor stack. */
export const STOREY_HEIGHT = 3.8;
export const SLAB_THICKNESS = 0.25;
export const CLEAR_HEIGHT = STOREY_HEIGHT - SLAB_THICKNESS;

export function entranceFootprint(entrance: MapObject): Point[] {
  const { x, y, w, h, points } = entrance;
  return points && points.length >= 3 ? points : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

export function entranceFacade(entrance: MapObject, floors: Floor[]) {
  const footprint = entranceFootprint(entrance);
  const edges = footprint.map((a, index) => {
    const b = footprint[(index + 1) % footprint.length];
    return { a, b, index, length: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  }).filter((edge) => edge.length > 0.1);
  const diagonal = edges.filter(({ a, b }) => Math.abs(a[0] - b[0]) > 0.1 && Math.abs(a[1] - b[1]) > 0.1);
  const edge = edges.find((item) => item.index === entrance.facade?.edge)
    ?? [...(diagonal.length ? diagonal : edges)].sort((a, b) => b.length - a.length)[0];
  if (!edge) return null;
  const { a, b, length } = edge;
  const winding = Math.sign(footprint.reduce((sum, p, i) => {
    const q = footprint[(i + 1) % footprint.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0)) || 1;
  const outward: Point = [(b[1] - a[1]) / length * winding, -(b[0] - a[0]) / length * winding];
  const bow = Math.max(0, Math.min(length * 0.22, entrance.facade?.bow ?? Math.min(0.7, length * 0.055)));
  const height = entrance.facade?.height ?? Math.max(3, floors.length) * STOREY_HEIGHT;
  function position(t: number): Point {
    const shift = 4 * t * (1 - t) * bow;
    return [a[0] + (b[0] - a[0]) * t + outward[0] * shift, a[1] + (b[1] - a[1]) * t + outward[1] * shift];
  }
  return { ...edge, outward, height, footprint, position };
}

export function frontEntrance(objects: MapObject[]) {
  const entrances = objects.filter((object) => object.type === "entrance" && object.facade?.enabled !== false && !object.block);
  return entrances.find((o) => o.facade?.enabled)
    ?? entrances.find((o) => /main entrance/i.test(o.name) && (o.points?.length ?? 0) >= 3);
}

export function isCampusOffice(object: MapObject) {
  return /\b(office|administration|accounts|registrar|principal|admissions?)\b/i.test(`${object.name} ${object.category ?? ""}`);
}

export function receptionPlacement(entrance: MapObject, objects: MapObject[]) {
  const layout = entranceFacade(entrance, []);
  if (!layout) return null;
  const [doorX, doorY] = layout.position(0.5);
  const distanceTo = (o: MapObject, x: number, y: number) =>
    Math.hypot(Math.max(o.x - x, x - o.x - o.w, 0), Math.max(o.y - y, y - o.y - o.h, 0));
  const bands = objects.flatMap((area) => {
    if (area.id === entrance.id || area.floorId !== entrance.floorId || area.interiorElement || area.w < 0.55 || area.h < 0.55 ||
      ["label", "poi"].includes(area.type) || (area.block && (area.blockHeight ?? 1) > 0.3)) return [];
    const named = /\breception\b/i.test(area.name);
    const color = area.color?.match(/^#([\da-f]{6})$/i)?.[1];
    const [r, g, b] = color ? [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16)) : [0, 0, 0];
    const purple = b > 100 && b > r + 18 && r > g + 28 && Math.max(area.w, area.h) >= Math.min(area.w, area.h) * 1.25;
    const distance = distanceTo(area, doorX, doorY);
    const maxNamedDist = Math.max(12, layout.length * 1.2);
    return (named && distance <= maxNamedDist) || (purple && distance <= Math.max(6, layout.length * 0.85))
      ? [{ area, named, distance }]
      : [];
  }).sort((a, b) => Number(b.named) - Number(a.named) || a.distance - b.distance);
  const band = bands[0]?.area;
  if (!band) {
    const [x, y] = layout.position(0.29);
    const [nx, ny] = layout.outward;
    const setback = Math.min(1.7, Math.min(entrance.w, entrance.h) * 0.25);
    return {
      x: x - nx * setback, y: y - ny * setback,
      elevation: (entrance.floorThickness ?? 0.006) + 0.025,
      rotation: Math.atan2(-nx, -ny) + (entrance.facade?.receptionFlip ? Math.PI : 0),
      widthScale: Math.min(1, layout.length / 5),
      depthScale: Math.min(1, setback / 1.25),
    };
  }
  const [x, y] = center(band);
  const office = objects.filter((o) => o.floorId === band.floorId && isCampusOffice(o))
    .sort((a, b) => distanceTo(a, x, y) - distanceTo(b, x, y))[0];
  const alongX = band.w >= band.h;
  const depth = alongX ? band.h : band.w;
  const length = alongX ? band.w : band.h;
  const lobby = objects.filter((o) => o.floorId === band.floorId && o.type === "lobby" && o.id !== band.id && !o.block);
  const lobbyScore = (sign: number) => {
    let score = 0;
    for (const along of [-0.32, 0, 0.32]) {
      for (const offset of [0.1, 0.5, 1, 2]) {
        const reach = sign * (depth / 2 + offset);
        const px = x + (alongX ? along * length : reach);
        const py = y + (alongX ? reach : along * length);
        if (lobby.some((o) => containsPoint(o, px, py))) score += 1 / (1 + offset);
      }
    }
    return score;
  };
  const positive = lobbyScore(1), negative = lobbyScore(-1);
  const [backX, backY] = office ? center(office) : [2 * x - doorX, 2 * y - doorY];
  const fallbackFacesPositive = alongX ? backY <= y : backX <= x;
  const facesPositive = positive === negative ? fallbackFacesPositive : positive > negative;
  const towardPositive = entrance.facade?.receptionFlip ? !facesPositive : facesPositive;
  return {
    x, y,
    elevation: (band.floorThickness ?? (band.block ? band.blockHeight ?? 0.1 : 0.006)) + 0.025,
    rotation: alongX ? (towardPositive ? 0 : Math.PI) : (towardPositive ? Math.PI / 2 : -Math.PI / 2),
    widthScale: Math.min(1, (alongX ? band.w : band.h) / 2.5),
    depthScale: Math.min(1, (alongX ? band.h : band.w) / 1.45),
  };
}
