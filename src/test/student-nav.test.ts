import { describe, expect, it } from "vitest";
import { buildShareUrl, buildTurnByTurnSteps, findNearestFacility, parseRouteParams } from "@/lib/map/student-nav";
import type { MapDoc, MapObject } from "@/lib/map/types";
import type { Route } from "@/lib/map/pathfind";

describe("Student Navigation Helpers", () => {
  it("findNearestFacility picks the closest reachable facility instead of the first in the list", () => {
    const doc: MapDoc = {
      name: "Campus",
      floors: [{ id: "f1", name: "Ground", level: 0 }],
      objects: [
        { id: "c1", floorId: "f1", type: "corridor", name: "Main Hall", x: 0, y: 0, w: 40, h: 6 },
        { id: "r_start", floorId: "f1", type: "room", name: "Room 1", x: 2, y: 1, w: 4, h: 4 },
        { id: "wc_far", floorId: "f1", type: "restroom", name: "Far Restroom", x: 34, y: 1, w: 4, h: 4 },
        { id: "wc_near", floorId: "f1", type: "restroom", name: "Near Restroom", x: 10, y: 1, w: 4, h: 4 },
      ],
    };

    const places = doc.objects.filter((o) => o.type === "room" || o.type === "restroom");
    const from = doc.objects[1];
    const nearest = findNearestFacility(doc, from, places, "restroom", false);

    expect(nearest?.id).toBe("wc_near");
  });

  it("buildTurnByTurnSteps detects turns and nearby landmarks", () => {
    const from: MapObject = { id: "r1", floorId: "f1", type: "room", name: "Room 101", x: 0, y: 0, w: 4, h: 4 };
    const to: MapObject = { id: "r2", floorId: "f1", type: "lab", name: "Physics Lab", x: 10, y: 10, w: 4, h: 4 };
    const landmark: MapObject = { id: "lm", floorId: "f1", type: "lobby", name: "Central Lobby", x: 8, y: 0, w: 4, h: 4 };

    const route: Route = {
      total: 20,
      transitions: [],
      legs: [
        {
          floorId: "f1",
          length: 20,
          points: [
            [2, 2],
            [12, 2], // 10m east, then turn right (south in SVG +y)
            [12, 12],
          ],
        },
      ],
    };

    const steps = buildTurnByTurnSteps(route, from, to, [from, to, landmark], () => "Ground");
    expect(steps.some((s) => s.icon === "turn-right" && s.text.includes("Turn right") && s.text.includes("Central Lobby"))).toBe(true);
    expect(steps[steps.length - 1].text).toBe("Arrive at Physics Lab");
  });

  it("buildShareUrl and parseRouteParams round-trip route IDs", () => {
    const url = buildShareUrl("https://svitnav.app", "/", "room_1", "lab_2");
    expect(url).toBe("https://svitnav.app/?from=room_1&to=lab_2");
    const parsed = parseRouteParams("?from=room_1&to=lab_2");
    expect(parsed).toEqual({ fromId: "room_1", toId: "lab_2" });
  });
});
