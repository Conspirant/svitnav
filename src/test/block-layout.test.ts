import { describe, expect, it } from "vitest";
import { snapBeside, overlaps, roomPieces } from "@/lib/map/block-layout";
import { floorRoof, roomShell } from "@/components/map/room-shell";
import type { MapObject } from "@/lib/map/types";

describe("first-person building geometry", () => {
  it("closes small corridor gaps without snapping to different materials or floors", () => {
    const tile = { x: 3, y: 7, layer: 0, w: 2, h: 1, height: 0.1, type: "corridor" as const };
    const at = { x: 5.24, y: 7.1, layer: 0 };
    expect(snapBeside(at, tile, "corridor", [tile])).toEqual({ x: 5, y: 7, layer: 0 });
    expect(snapBeside(at, tile, "lab", [tile])).toEqual(at);
    expect(snapBeside(at, tile, "corridor", [{ ...tile, layer: 1 }])).toEqual(at);
  });

  it("allows flush stacking and rejects partial intersections at different origins", () => {
    const slab = { x: -2, y: 0, layer: 0, w: 3, h: 1, height: 0.15 };
    expect(overlaps(slab, { ...slab, layer: 0.15 })).toBe(false);
    expect(overlaps(slab, { ...slab, x: 0.95, layer: 0.14 })).toBe(true);
  });

  it.each(["classroom", "lab", "office", "restroom"] as const)(
    "%s has a clear entrance and separate fixtures",
    (id) => {
      const [floor, ...fixtures] = roomPieces(id, { x: -4, y: 2, layer: 0 });
      expect(floor.surface).toBe(true);
      expect(fixtures.find((p) => p.type === "door")?.w).toBe(1.2);
      expect(fixtures.some((p) => p.type === (id === "restroom" ? "urinal" : "obstacle"))).toBe(
        true,
      );
      for (const [i, piece] of fixtures.entries()) {
        expect(fixtures.slice(i + 1).some((other) => overlaps(piece, other))).toBe(false);
      }
    },
  );

  it("skips deleted perimeter walls via hiddenWalls and builds 3D-only roof slabs", () => {
    const room: MapObject = {
      id: "r1",
      floorId: "g",
      type: "room",
      name: "Room 101",
      x: 0,
      y: 0,
      w: 6,
      h: 5,
    };
    const full = roomShell(room, [room]);
    const deleted = roomShell({ ...room, hiddenWalls: [0, 2] }, [room]);
    expect(full.children).toHaveLength(4);
    expect(deleted.children).toHaveLength(2);

    const outline: MapObject = {
      id: "o1",
      floorId: "g",
      type: "outline",
      name: "Building",
      x: -1,
      y: -1,
      w: 10,
      h: 10,
    };
    const roof = floorRoof([outline, room]);
    expect(roof.children.length).toBeGreaterThanOrEqual(1);
    expect(roof.children[0].position.y).toBe(3);
  });
});
