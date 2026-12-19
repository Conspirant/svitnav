import { describe, expect, it } from "vitest";
import { attachFixture, fixtureEdges, linkedDestinations, validateDraft } from "@/lib/map/editor-checks";
import type { MapObject, MapDoc } from "@/lib/map/types";

const wall: MapObject = { id: "wall", name: "Corridor wall", type: "wall", floorId: "ground", x: 0, y: 0, w: 4, h: 0.2 };
const door: MapObject = { id: "door", name: "Room door", type: "door", floorId: "ground", x: 3.8, y: 0.5, w: 0.9, h: 0.2 };
const stairs: MapObject = { ...door, id: "stairs", name: "Stairs", type: "stairs", connector: "A" };
const doc: MapDoc = {
  name: "Test campus", objects: [wall, door, stairs],
  floors: [{ id: "ground", name: "Ground", level: 0 }, { id: "upper", name: "Upper", level: 1 }],
};

describe("map editor checks", () => {
  it("clamps an attached door to the wall segment and centers the navigation footprint", () => {
    const [edge] = fixtureEdges(doc.objects, "ground");
    const attached = attachFixture(door, edge, 0.9);
    expect(attached.fixtureEdge).toBe("wall:0");
    expect(attached.points?.[0][0]).toBeCloseTo(3.1);
    expect(attached.points?.[1][0]).toBeCloseTo(4);
    expect(attached.y! + attached.h! / 2).toBeCloseTo(0.1);
    expect(attached.h).toBeGreaterThan(0.3);
  });

  it("reports fixtures needing reattachment and connectors without another floor", () => {
    expect(validateDraft(doc).map((issue) => issue.objectId)).toEqual(["door", "stairs"]);
    const lift = { ...stairs, id: "lift", floorId: "upper", type: "elevator" as const };
    expect(linkedDestinations(stairs, [...doc.objects, lift])).toEqual([]);
    const matching = { ...stairs, id: "upper stairs", floorId: "upper" };
    expect(linkedDestinations(stairs, [...doc.objects, matching])).toEqual([matching]);
  });
});
