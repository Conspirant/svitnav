import { describe, expect, it } from "vitest";
import { finishFloor, fittedFurniture } from "@/lib/map/finish-floor";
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
