import { Box3, Mesh, Vector3 } from "three";
import { expect, it } from "vitest";
import { interiorElementModel } from "@/components/map/interior-element-model";
import { INTERIOR_ELEMENTS, stairDirectionFacing } from "@/lib/map/interior-elements";

it("makes the staircase start on the side the viewer is standing on", () => {
  expect(stairDirectionFacing(4, 4, 4, 8)).toBe("north");
  expect(stairDirectionFacing(4, 4, 8, 4)).toBe("west");
  expect(stairDirectionFacing(4, 4, 4, 0)).toBe("south");
  expect(stairDirectionFacing(4, 4, 0, 4)).toBe("east");
});

it("places a rotated bench at the saved footprint and base elevation", () => {
  const bench = INTERIOR_ELEMENTS.bench;
  const model = interiorElementModel({
    id: "bench", type: "obstacle", floorId: "floor", name: bench.name,
    x: 4, y: 6, w: bench.h, h: bench.w, interiorRotation: 90, interiorElevation: 0.15, interiorElement: "bench",
  });
  const bounds = new Box3().setFromObject(model);
  expect(bounds.getCenter(new Vector3()).x).toBeCloseTo(4 + bench.h / 2, 1);
  expect(bounds.getCenter(new Vector3()).z).toBeCloseTo(6 + bench.w / 2, 1);
  expect(bounds.min.y).toBeCloseTo(0.15, 1);
});

it("builds a detailed Ganesha idol with finite geometry inside its footprint", () => {
  const g = INTERIOR_ELEMENTS.ganesha;
  const model = interiorElementModel({
    id: "idol", type: "obstacle", floorId: "floor", name: g.name,
    x: 0, y: 0, w: g.w, h: g.h, blockHeight: g.height, interiorElement: "ganesha",
  });
  const bounds = new Box3().setFromObject(model);
  expect(bounds.min.y).toBeCloseTo(0, 4);
  expect(bounds.max.y).toBeLessThanOrEqual(g.height + 0.005);
  expect(bounds.max.y).toBeGreaterThan(0.64);
  expect(bounds.min.x).toBeGreaterThanOrEqual(0 - 0.005);
  expect(bounds.max.x).toBeLessThanOrEqual(g.w + 0.005);
  expect(bounds.min.z).toBeGreaterThanOrEqual(0 - 0.005);
  expect(bounds.max.z).toBeLessThanOrEqual(g.h + 0.005);

  let meshes = 0;
  let triangles = 0;
  let nonFinite = 0;
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    meshes += 1;
    expect(node.userData["skipCampusPbr"]).toBe(true);
    const pos = node.geometry.getAttribute("position");
    const norm = node.geometry.getAttribute("normal");
    expect(pos.count).toBeGreaterThan(0);
    expect(norm.count).toBe(pos.count);
    for (let i = 0; i < pos.array.length; i++) if (!Number.isFinite(pos.array[i])) nonFinite += 1;
    for (let i = 0; i < norm.array.length; i++) if (!Number.isFinite(norm.array[i])) nonFinite += 1;
    triangles += (node.geometry.index ? node.geometry.index.count : pos.count) / 3;
  });
  expect(nonFinite).toBe(0);
  expect(meshes).toBeLessThanOrEqual(20);
  expect(meshes).toBeGreaterThanOrEqual(10);
  expect(triangles).toBeGreaterThan(5000);
});
