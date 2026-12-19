import { Box3, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { roomShell, windowFrame } from "@/components/map/room-shell";
import { campusEntranceModel } from "@/components/map/campus-entrance";
import { entranceFacade, frontEntrance, receptionPlacement } from "@/lib/map/entrance-facade";
import type { MapObject } from "@/lib/map/types";

const obj: MapObject = {
  id: "entry", type: "entrance", floorId: "ground", name: "Main Entrance",
  x: 0, y: 0, w: 6, h: 6, points: [[0, 0], [6, 6], [0, 6]],
};

describe("campus entrance frontage", () => {
  it("uses the diagonal entrance edge and bows toward the outside", () => {
    const plan = entranceFacade(obj, [])!;
    expect(plan.index).toBe(0);
    expect(plan.height).toBeCloseTo(11.4);
    const [x, y] = plan.position(0.5);
    expect(x).toBeGreaterThan(3);
    expect(y).toBeLessThan(3);
    expect(frontEntrance([{ ...obj, facade: { enabled: false } }])).toBeUndefined();
  });

  it("leaves a passable portal at eye height and builds glazing above it", () => {
    const plan = entranceFacade(obj, [])!;
    const model = campusEntranceModel(obj, [])!;
    model.updateMatrixWorld(true);
    const [x, z] = plan.position(0.5);
    const [nx, nz] = plan.outward;
    const ray = (height: number) => new Raycaster(
      new Vector3(x + nx, height, z + nz), new Vector3(-nx, 0, -nz), 0, 1.5,
    ).intersectObject(model, true);
    expect(ray(1.65)).toHaveLength(0);
    expect(ray(4.1).length).toBeGreaterThan(0);
    expect(new Box3().setFromObject(model).max.y).toBeGreaterThan(9.9);
    model.traverse((part) => {
      if ("geometry" in part) (part.geometry as { dispose: () => void }).dispose();
    });
  });
});


it("adds the office transom, sill and horizontal rails without changing the window span", () => {
  const standard = windowFrame(3.4, 1.66, 0.12);
  const office = windowFrame(3.4, 1.66, 0.12, true);
  expect(office.children.length).toBeGreaterThan(standard.children.length);
  expect(new Box3().setFromObject(office).getSize(new Vector3()).x).toBeCloseTo(3.5);
});

it("tiles the waiting lobby separately from the entrance", () => {
  const lobby: MapObject = { id: "lobby", type: "lobby", floorId: obj.floorId, name: "Main Lobby", x: 0, y: 6, w: 10, h: 8 };
  const model = campusEntranceModel(obj, [], [lobby])!;
  expect(model.children.filter((part) => part.name === "entrance-paving" || part.name === "lobby-floor")).toHaveLength(2);
});

it("leaves the named office wall solid until a window is placed", () => {
  const band: MapObject = { ...obj, id: "band", name: "", type: "corridor", points: undefined, color: "#6d28d9", x: -2, y: 1, w: 1.2, h: 5 };
  const office: MapObject = { ...band, id: "office", name: "Administration Office", type: "room", color: undefined, x: -7, w: 5 };
  const model = roomShell(office, [obj, band]);
  const windows: Mesh[] = [];
  model.traverse((part) => {
    if (part instanceof Mesh && part.material instanceof MeshStandardMaterial && part.material.transparent) windows.push(part);
  });
  expect(windows).toHaveLength(0);
});

it("restores the reception setup on the purple strip facing away from the office", () => {
  const band: MapObject = { ...obj, id: "strip", name: "", type: "corridor", points: undefined, color: "#6d28d9", x: -2, y: 1, w: 1.2, h: 5 };
  const office: MapObject = { ...band, id: "office", name: "Admin Office", type: "room", x: -7, w: 5, color: undefined };
  expect(receptionPlacement(obj, [band, office])).toMatchObject({ x: -1.4, y: 3.5, rotation: Math.PI / 2 });
  const model = campusEntranceModel(obj, [], [band, office])!;
  model.updateMatrixWorld(true);
  expect(new Box3().setFromObject(model).min.x).toBeLessThan(-1.5);
});

it("faces the real lobby even when the nearest named office is on that same side", () => {
  const band: MapObject = { ...obj, id: "strip", name: "", type: "corridor", points: undefined, color: "#6d28d9", x: 0, y: 1, w: 1.2, h: 5 };
  const lobby: MapObject = { ...band, id: "lobby", name: "Main Lobby", type: "lobby", x: 1.2, y: 0, w: 8, h: 8, color: undefined };
  const office: MapObject = { ...lobby, id: "office", name: "Office", type: "room", x: 1.3, y: -3, w: 3, h: 3 };
  expect(receptionPlacement(obj, [band, lobby, office])?.rotation).toBe(Math.PI / 2);
  expect(receptionPlacement({ ...obj, facade: { enabled: true, receptionFlip: true } }, [band, lobby, office])?.rotation).toBe(-Math.PI / 2);
});
