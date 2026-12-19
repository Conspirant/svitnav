import { describe, expect, it } from "vitest";
import { closeAreaSeams, nearbyAreaEdge } from "@/lib/map/area-edges";
import type { MapObject } from "@/lib/map/types";

const room: MapObject = { id: "room", floorId: "ground", type: "room", name: "", x: 0.2, y: 1, w: 3.6, h: 3 };

describe("map area edges", () => {
  it("extends the selected surface to a facing neighbor and the outside outline", () => {
    const outline = { ...room, id: "floor", type: "outline" as const, x: 0, y: 0, w: 10, h: 10 };
    const obstacle = { ...room, id: "obstacle", type: "obstacle" as const, x: 4 };
    expect(closeAreaSeams(room, [outline, obstacle])).toMatchObject({ x: 0, w: 4, y: 1, h: 3 });
  });

  it("leaves an existing seam and a larger passage alone", () => {
    const touching = { ...room, id: "next", x: room.x + room.w, w: 0.3 };
    const acrossPassage = { ...room, id: "far", x: -4 };
    expect(closeAreaSeams(room, [touching, acrossPassage])).toEqual(room);
  });

  it("only uses edges near the cursor on both axes", () => {
    expect(nearbyAreaEdge([room], "x", 0.3, 2, 0.2)).toBe(0.2);
    expect(nearbyAreaEdge([room], "x", 0.3, 5, 0.2)).toBeUndefined();
  });
});
