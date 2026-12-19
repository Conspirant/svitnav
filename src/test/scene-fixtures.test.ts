import { windowOverlapsOpening } from "@/components/map/window-placement";
import { findSceneWallHit } from "@/components/map/scene-wall-hit";
import { wallDoorOpening } from "@/components/map/door-opening";
import type { MapObject } from "@/lib/map/types";
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { doorFrame, roomShell, stairModel } from "@/components/map/room-shell";

describe("3D fixtures", () => {
  it("keeps each swung door leaf inside its own width without detached glass or trim", () => {
    const frame = doorFrame(2.4, 2.1, 0.16);
    const leaves = frame.children.filter((part): part is Group => part instanceof Group);

    expect(leaves).toHaveLength(2);
    for (const leaf of leaves) {
      leaf.rotation.y = 0;
      leaf.position.set(0, 0, 0);
      const bounds = new Box3().setFromObject(leaf);
      const width = bounds.max.x - bounds.min.x;
      expect(width).toBeCloseTo(1.11);
      expect(Math.min(Math.abs(bounds.min.x), Math.abs(bounds.max.x))).toBeCloseTo(0);
      const solid = leaf.children.slice(0, 4).map((part) => new Box3().setFromObject(part));
      expect(solid[0].clone().expandByScalar(0.001).intersectsBox(solid[2])).toBe(true);
      expect(solid[1].clone().expandByScalar(0.001).intersectsBox(solid[2])).toBe(true);
    }
  });

  it("builds stepped treads up to the requested rise inside the map footprint", () => {
    const stairs = stairModel(5, 2, 3, 0.1);
    const bounds = new Box3().setFromObject(stairs);
    expect(bounds.min.x).toBeCloseTo(-2.5);
    expect(bounds.max.x).toBeCloseTo(2.5);
    expect(bounds.min.z).toBeCloseTo(-1);
    expect(bounds.max.z).toBeCloseTo(1);
    expect(bounds.min.y).toBeCloseTo(0.1);
    expect(bounds.max.y).toBeGreaterThan(3.8);
  });
});

describe("door openings through solid walls", () => {
  const door: MapObject = {
    id: "door", floorId: "floor", type: "door", name: "Room entrance",
    x: 2, y: 0.2, w: 1.6, h: 0.48, block: true, blockHeight: 2.1,
  };

  it("cuts a wall overlapped by the older 3D door footprint and rejects a perpendicular wall", () => {
    const gap = wallDoorOpening(door, 0, 0.1, 1, 0, 6);
    expect(gap?.start).toBeCloseTo(2);
    expect(gap?.end).toBeCloseTo(3.6);
    expect(gap?.top).toBe(2.1);
    expect(wallDoorOpening(door, 2.5, 0, 0, 1, 5)).toBeNull();
  });

  it("leaves a clear passage below the header instead of installing an automatic window there", () => {
    const room: MapObject = { id: "room", floorId: "floor", type: "room", name: "Room", x: 0, y: 0, w: 6, h: 5 };
    const shell = roomShell(room, [door]);
    shell.updateMatrixWorld(true);
    const through = (height: number) => new Raycaster(new Vector3(2.8, height, -1), new Vector3(0, 0, 1), 0, 2)
      .intersectObject(shell, true);
    expect(through(1.4)).toHaveLength(0);
    expect(through(2.5).length).toBeGreaterThan(0);
  });
});

it("cuts the mounted office window on its selected edge near a corner", () => {
  const room: MapObject = { id: "office", floorId: "floor", type: "room", name: "Office", x: 0, y: 0, w: 5, h: 5 };
  const window: MapObject = {
    id: "window", floorId: "floor", type: "window", name: "Office window",
    x: -0.09, y: 0.05, w: 0.18, h: 2.6, points: [[0, 2.65], [0, 0.05]], fixtureEdge: "office:3",
    windowSill: 0.85, blockHeight: 1.66, windowStyle: "office",
  };
  const shell = roomShell(room, [window]);
  shell.updateMatrixWorld(true);
  const onHostWall = new Raycaster(new Vector3(-1, 1.5, 1), new Vector3(1, 0, 0), 0, 1.5);
  const onNeighborWall = new Raycaster(new Vector3(1, 1.5, -1), new Vector3(0, 0, 1), 0, 1.5);
  expect(onHostWall.intersectObject(shell, true)).toHaveLength(0);
  expect(onNeighborWall.intersectObject(shell, true).length).toBeGreaterThan(0);
});

it("ignores tagged floor surfaces when looking for a window mount", () => {
  const floor = new Group();
  floor.userData["objectId"] = "floor";
  const wall = new Group();
  wall.userData["span"] = 9;
  wall.userData["hostEdge"] = "room:1";
  const panel = new Group();
  wall.add(panel);

  const point = new Vector3();
  const hits = [{ object: floor, distance: 3, point }, { object: panel, distance: 4, point }];
  expect(findSceneWallHit(hits, true)?.edge).toBe(wall);
  expect(findSceneWallHit(hits, false)?.edge).toBe(floor);
  expect(findSceneWallHit(hits.slice(0, 1), true)).toBeNull();
});


it("does not target a wall through an unmountable vertical surface", () => {
  const wall = new Group();
  wall.userData["span"] = 9;
  wall.userData["hostEdge"] = "room:1";
  const solid = new Mesh(new BoxGeometry(1, 2, 0.2), new MeshBasicMaterial());
  const point = new Vector3();
  const face = { a: 0, b: 1, c: 2, normal: new Vector3(0, 0, 1), materialIndex: 0 };
  const result = findSceneWallHit([
    { object: solid, distance: 2, point, face },
    { object: wall, distance: 4, point },
  ], true);
  expect(result?.hit.object).toBe(solid);
  expect(result?.edge).toBeNull();
});

it("rejects crossing an existing window and accepts an adjacent clear span", () => {
  const existing: MapObject = {
    id: "window", type: "window", floorId: "floor", name: "", x: 2, y: -0.1, w: 3.4, h: 0.2,
    points: [[2, 0], [5.4, 0]], blockHeight: 1.66, windowSill: 0.85,
  };
  expect(windowOverlapsOpening([existing], [4, 0], [7.4, 0], 0.85, 1.66)).toBe(true);
  expect(windowOverlapsOpening([existing], [5.6, 0], [9, 0], 0.85, 1.66)).toBe(false);
  expect(windowOverlapsOpening([existing], [4, 1], [7.4, 1], 0.85, 1.66)).toBe(false);
});
