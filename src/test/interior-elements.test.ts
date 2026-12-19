import { Box3, Vector3 } from "three";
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
