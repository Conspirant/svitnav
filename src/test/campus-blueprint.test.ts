import { alignCornerCourt } from "@/lib/map/align-svit-trace";
import { campusClassroomWindows } from "@/components/map/campus-room-details";
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildGraph, containsPoint, findRoute } from "@/lib/map/pathfind";
import { campusStairWalls, courtyardParapets, floorRoof, roomShell } from "@/components/map/room-shell";
import { CLEAR_HEIGHT } from "@/lib/map/entrance-facade";
import { Box3, BoxGeometry, Mesh, Raycaster, Vector3 } from "three";
import type { MapDoc } from "@/lib/map/types";

const mapPath = path.resolve(process.cwd(), "public/svit/campus.json");
const doc = JSON.parse(fs.readFileSync(mapPath, "utf8")) as MapDoc;

describe("recreated 3-floor SVIT blueprint MapDoc", () => {
  it("contains 3 floors with matching 110.65 x 110.65 m outlines", () => {
    expect(doc.floors).toHaveLength(3);
    expect(doc.floors.map((f) => f.level)).toEqual([0, 1, 2]);
    for (const floor of doc.floors) {
      const outline = doc.objects.find((o) => o.floorId === floor.id && o.type === "outline");
      expect(outline).toBeDefined();
      expect(outline?.w).toBeCloseTo(110.65, 2);
      expect(outline?.h).toBeCloseTo(110.65, 2);
      expect(outline?.points?.length).toBeGreaterThanOrEqual(7);
    }
  });

  it("pairs the independently traced stairs and lift across all three floors", () => {
    const connectors = new Map<string, { floorId: string; x: number; y: number }[]>();
    for (const obj of doc.objects) {
      if (!obj.connector) continue;
      const list = connectors.get(obj.connector) ?? [];
      list.push({ floorId: obj.floorId, x: obj.x, y: obj.y });
      connectors.set(obj.connector, list);
    }
    expect(connectors.size).toBe(4);
    for (const [id, entries] of connectors) {
      expect(entries, `connector ${id} floor count`).toHaveLength(3);
      const ref = entries[0];
      for (const e of entries) {
        expect(Math.abs(e.x - ref.x), `${id} x`).toBeLessThan(4);
        expect(Math.abs(e.y - ref.y), `${id} y`).toBeLessThan(4);
      }
    }
  });

  it("stacks the main lift and long courtyard on the same structural lines", () => {
    const footprints = doc.floors.map((f) => {
      const objects = doc.objects.filter((o) => o.floorId === f.id);
      return [
        objects.find((o) => o.connector === "E1")!,
        objects.find((o) => o.openToSky && o.h > 20 && o.w > 6)!,
      ];
    });
    for (const floor of footprints.slice(1))
      for (const [index, area] of floor.entries()) {
        for (const key of ["x", "y", "w", "h"] as const)
          expect(area[key]).toBeCloseTo(footprints[0][index][key], 2);
      }
  });

  it("has valid positive geometry on every object", () => {
    for (const obj of doc.objects) {
      expect(Number.isFinite(obj.x), obj.id).toBe(true);
      expect(Number.isFinite(obj.y), obj.id).toBe(true);
      expect(obj.w, obj.id).toBeGreaterThan(0);
      expect(obj.h, obj.id).toBeGreaterThan(0);
    }
  });

  it("routes from Main Entrance to rooms on Ground, Floor 1, and Floor 2 (including step-free)", () => {
    const graph = buildGraph(doc);
    expect(graph).not.toBeNull();
    const entrance = doc.objects.find((o) => o.type === "entrance" && o.name === "Main Entrance");
    const seminar = doc.objects.find(
      (o) => o.floorId === "e5ni5f8r" && /Main Seminar Hall/i.test(o.name),
    );
    const lab133 = doc.objects.find(
      (o) => o.floorId === "ioq2c434" && /Vikram Sarabhai/i.test(o.name),
    );
    const lh240 = doc.objects.find((o) => o.floorId === "hcpmi32m" && /LH-240/i.test(o.name));
    expect(entrance && seminar && lab133 && lh240).toBeTruthy();

    const rGround = findRoute(doc, graph!, entrance!, seminar!);
    expect(rGround, "Ground route").not.toBeNull();
    expect(rGround!.legs.length).toBeGreaterThanOrEqual(1);
    expect(rGround!.total).toBeGreaterThan(0);

    const rFloor1 = findRoute(doc, graph!, entrance!, lab133!);
    expect(rFloor1, "Floor 1 route").not.toBeNull();
    expect(rFloor1!.legs.length).toBeGreaterThanOrEqual(2);
    expect(rFloor1!.transitions.length).toBeGreaterThanOrEqual(1);

    const rFloor2StepFree = findRoute(doc, graph!, entrance!, lh240!, { avoidStairs: true });
    expect(rFloor2StepFree, "Floor 2 step-free route").not.toBeNull();
    expect(rFloor2StepFree!.legs.length).toBeGreaterThanOrEqual(2);
    expect(rFloor2StepFree!.transitions.every((t) => t.via.type === "elevator")).toBe(true);
  });

  it("keeps rooms clear of courtyards and traces the two L-shaped libraries", () => {
    const rooms = doc.objects.filter((o) => o.explicitWindows);
    expect(doc.floors.map((f) => rooms.filter((o) => o.floorId === f.id).length)).toEqual([
      53, 48, 55,
    ]);
    expect(rooms.filter((o) => o.points?.length === 6).map((o) => o.name)).toEqual([
      "Library Information Center",
      "Library",
    ]);
    for (const room of rooms) {
      for (const court of doc.objects.filter((o) => o.openToSky && o.floorId === room.floorId)) {
        const x = Math.max(room.x, court.x) + 0.05,
          y = Math.max(room.y, court.y) + 0.05;
        expect(containsPoint(room, x, y) && containsPoint(court, x, y), room.name).toBe(false);
      }
    }
  });

  it("builds continuous parapets on both sides of the long courtyards", () => {
    for (const floor of doc.floors) {
      const objects = doc.objects.filter((o) => o.floorId === floor.id);
      const parapets = courtyardParapets(objects, floor.level);
      const sides = parapets.children.filter(
        (child): child is Mesh<BoxGeometry> =>
          child instanceof Mesh &&
          child.geometry instanceof BoxGeometry &&
          child.geometry.parameters.width >= 25 &&
          child.geometry.parameters.depth === 0.17,
      );
      expect(sides.length, floor.name).toBeGreaterThanOrEqual(4);
      for (const side of sides) {
        const top = side.position.y + side.geometry.parameters.height / 2;
        expect(top, floor.name).toBeCloseTo(floor.level === 0 ? 0.48 : 1.06);
      }
    }
  });

  it("repairs an older saved first floor independently of the other floors", () => {
    const old = structuredClone(doc.objects.filter(o => o.floorId === doc.floors[1].id));
    const court = old.find(o => o.id === "sv1-325")!;
    court.h = 10.861;
    court.points = [[11.895,11.894],[22.96,11.894],[22.96,20.35],[20.63,22.755],[11.895,22.755]];
    const aligned = alignCornerCourt(old);
    expect(aligned.find(o => o.id === court.id)?.points).toBeUndefined();
    expect(alignCornerCourt(aligned)).toBe(aligned);
    expect(aligned.find(o => o.id === court.id)?.h).toBe(11.203);
  });

  it("keeps the corner courtyard rectangular through all three slab openings", () => {
    for (const floor of doc.floors) {
      const plan = doc.objects.filter(o => o.floorId === floor.id);
      const court = plan.find(o => o.openToSky && containsPoint(o, 16.6, 17.7))!;
      expect(court).toMatchObject({ x: 11.895, y: 11.895, w: 11.065, h: 11.203 });
      expect(court.points).toBeUndefined();
      const roof = floorRoof(plan, undefined, [], floor.level === 2);
      roof.updateMatrixWorld(true);
      for (const [x,z,covered] of [[12.1,12.1,false],[22.7,22.9,false],[23.2,22.9,true],[22.7,23.3,true]] as const) {
        expect(plan.some(o => o.type === "corridor" && containsPoint(o,x,z))).toBe(covered);
        const ray = new Raycaster(new Vector3(x,8,z), new Vector3(0,-1,0));
        expect(ray.intersectObject(roof,true).length > 0).toBe(covered);
      }
    }
  });

  it("covers second-floor corridors while keeping the courts open to sky", () => {
    const top = doc.objects.filter((o) => o.floorId === doc.floors[2].id);
    const roof = floorRoof(top, undefined, [], true);
    roof.updateMatrixWorld(true);
    const isCovered = (x: number, z: number) =>
      new Raycaster(new Vector3(x, 8, z), new Vector3(0, -1, 0)).intersectObject(roof, true)
        .length > 0;
    expect(isCovered(45, 5)).toBe(true);
    const court = top.filter((o) => o.openToSky).sort((a, b) => b.w * b.h - a.w * a.h)[0];
    expect(isCovered(court.x + court.w / 2, court.y + court.h / 2)).toBe(false);
    const windows = campusClassroomWindows(top);
    expect(windows.length).toBeGreaterThan(15);
    expect(windows.every((w) => w.windowSill === 1.1 && w.blockHeight === 1.2)).toBe(true);
  });

  it("stops campus room and top-floor stair walls at clear height under the roof slab", () => {
    for (const floor of doc.floors) {
      const plan = doc.objects.filter((o) => o.floorId === floor.id);
      for (const room of plan.filter((o) => ["room", "lab", "restroom"].includes(o.type))) {
        const bounds = new Box3().setFromObject(roomShell(room, plan));
        expect(bounds.max.y, `${floor.name}:${room.name}`).toBeLessThanOrEqual(CLEAR_HEIGHT + 1e-4);
      }
    }
    const top = doc.objects.filter((o) => o.floorId === doc.floors[2].id);
    for (const stair of top.filter((o) => o.type === "stairs" && o.connector)) {
      const bounds = new Box3().setFromObject(campusStairWalls(stair, 2));
      expect(bounds.max.y, stair.connector).toBeLessThanOrEqual(CLEAR_HEIGHT + 1e-4);
    }
  });

  it("exports the three storeys with bounded mesh counts and instanced details", () => {
    const file = fs.readFileSync(path.resolve("public/svit/SVIT.glb"));
    expect(file.toString("ascii", 0, 4)).toBe("glTF");
    expect(file.readUInt32LE(8)).toBe(file.length);
    const gltf = JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
    expect(gltf.extensionsUsed).toContain("EXT_mesh_gpu_instancing");
    expect(gltf.meshes.length).toBeLessThan(135);
    expect(
      gltf.nodes.filter((node: { name?: string }) => node.name === "Room nameplates"),
    ).toHaveLength(3);
    expect(gltf.nodes.some((node: { name?: string }) => node.name === "Campus roof")).toBe(true);
    expect(gltf.images).toHaveLength(3);
    expect(gltf.scenes[0].nodes.map((i: number) => gltf.nodes[i].name)).toEqual(
      doc.floors.map((f) => f.name),
    );
  });

  it("reaches all rooms from the entrance", () => {
    const graph = buildGraph(doc)!;
    const start = doc.objects.find((o) => o.name === "Main Entrance")!;
    const missing = doc.objects
      .filter(
        (o) =>
          ["room", "lab", "restroom", "stairs", "elevator"].includes(o.type) &&
          !findRoute(doc, graph, start, o),
      )
      .map((o) => o.name);
    expect(missing).toEqual([]);
  }, 60000);
});
