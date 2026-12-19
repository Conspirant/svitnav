import { describe, expect, it } from "vitest";
import { finishFloor, fittedFurniture, joinWalls, footprintFromWalls, mergeAreas } from "@/lib/map/finish-floor";
import type { MapDoc, MapObject } from "@/lib/map/types";

const entrance: MapObject = {
  id: "entry",
  name: "Main entrance",
  type: "entrance",
  floorId: "g",
  x: 0,
  y: 0,
  w: 6,
  h: 6,
  points: [
    [0, 0],
    [6, 6],
    [0, 6],
  ],
};
const tile: MapObject = {
  ...entrance,
  points: undefined,
  block: true,
  blockHeight: 0.05,
  id: "inside",
  x: 0,
  y: 3,
  w: 2,
  h: 1,
};
const doc = (objects: MapObject[]): MapDoc => ({
  name: "School",
  floors: [{ id: "g", level: 0, name: "Ground" }],
  objects,
});

describe("finish floor to edges", () => {
  it("uses the original diagonal and consolidates only contained matching floor blocks", () => {
    const before = doc([
      entrance,
      tile,
      { ...tile, id: "crossing", x: 2.5 },
      { ...tile, id: "upper", floorId: "1" },
      { ...tile, id: "bench", type: "obstacle" },
    ]);
    const after = finishFloor(before, entrance.id);
    expect(after.objects.map((o) => o.id)).toEqual(["entry", "crossing", "upper", "bench"]);
    expect(after.objects[0]).toMatchObject({ ...entrance, floorThickness: 0.05 });
    expect(before.objects).toHaveLength(5);
    expect(finishFloor(after, entrance.id)).toEqual(after);
  });
  it("preserves a tile spanning a notch even when its center is inside the footprint", () => {
    const concave: MapObject = {
      ...entrance,
      points: [
        [0, 0],
        [2, 0],
        [2, 2],
        [3, 2],
        [3, 0],
        [6, 0],
        [6, 6],
        [0, 6],
      ],
    };
    const crossing = { ...tile, x: 1, y: 1.5, w: 4, h: 2 };
    expect(finishFloor(doc([concave, crossing]), concave.id).objects).toContain(crossing);
  });
});

it("fits full-size benches throughout the mapped lab and skips already placed benches", () => {
  const lab: MapObject = {
    ...entrance,
    type: "lab",
    name: "CAED LAB",
    x: 50,
    y: 20,
    w: 24,
    h: 16,
    points: undefined,
  };
  const pieces = fittedFurniture(lab, "lab", [lab]);
  expect(pieces.length).toBeGreaterThan(4);
  expect(
    pieces.every(
      (p) =>
        p.w === 3.2 && p.h === 1.1 && p.x >= 50 && p.x + p.w <= 74 && p.y >= 20 && p.y + p.h <= 36,
    ),
  ).toBe(true);
  expect(Math.max(...pieces.map((p) => p.x))).toBeGreaterThan(66);
  const placed = pieces.map((p, i) => ({
    ...p,
    id: String(i),
    name: "Bench",
    floorId: "g",
    block: true,
  }));
  expect(fittedFurniture(lab, "lab", [lab, ...placed])).toHaveLength(0);
});

it("joins connected walls and derives an enclosed room footprint", () => {
  const w1: MapObject = { id: "w1", name: "Wall", type: "wall", floorId: "g", x: 0, y: 0, w: 6, h: 0.2, points: [[0, 0], [6, 0]] };
  const w2: MapObject = { id: "w2", name: "Wall", type: "wall", floorId: "g", x: 6, y: 0, w: 0.2, h: 4, points: [[6.1, 0.1], [6, 4]] };
  const w3: MapObject = { id: "w3", name: "Wall", type: "wall", floorId: "g", x: 0, y: 4, w: 6, h: 0.2, points: [[6, 4], [0, 4]] };
  const w4: MapObject = { id: "w4", name: "Wall", type: "wall", floorId: "g", x: 0, y: 0, w: 0.2, h: 4, points: [[0, 4], [0, 0]] };

  const joined = joinWalls([w1, w2, w3, w4]);
  expect(joined).toHaveLength(1);
  expect(joined[0].points).toHaveLength(5);

  const fp = footprintFromWalls([w1, w2, w3, w4]);
  expect(fp.x).toBe(0);
  expect(fp.y).toBe(0);
  expect(fp.w).toBe(6);
  expect(fp.h).toBe(4);
  expect(fp.points).toHaveLength(4);
});

it("merges adjacent same-type area blocks into a single polygon", () => {
  const a: MapObject = { id: "a", name: "Lobby", type: "lobby", floorId: "g", block: true, blockHeight: 0.1, x: 0, y: 0, w: 2, h: 2 };
  const b: MapObject = { id: "b", name: "Lobby", type: "lobby", floorId: "g", block: true, blockHeight: 0.1, x: 2, y: 0, w: 2, h: 1 };
  const merged = mergeAreas([a, b]);
  expect(merged).not.toBeNull();
  expect(merged!.block).toBeUndefined();
  expect(merged!.floorThickness).toBe(0.1);
  expect(merged!.points).toHaveLength(6);
});
