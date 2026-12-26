import { describe, it, expect } from "vitest";
import * as T from "three";
import { readFileSync } from "node:fs";
import { addTrees } from "@/components/map/campus-trees";
import { buildSvitCampusSite, widenSvitApproach } from "@/lib/map/campus-site";
import { buildCampusGrounds } from "@/components/map/campus-grounds";
import type { MapDoc } from "@/lib/map/types";

const campus: MapDoc = JSON.parse(readFileSync("public/svit/campus.json", "utf8"));

describe("walkthrough environment", () => {
  it("joins both roads at the widened corner exactly once for old and new maps", () => {
    const upgraded = widenSvitApproach(campus.objects);
    expect(widenSvitApproach(upgraded)).toBe(upgraded);
    for (const objects of [upgraded, buildSvitCampusSite("ground")]) {
      const site = (id: number) => objects.find(o => o.id === "site-" + id)!;
      expect(site(6)).toMatchObject({ x: 46.8, y: 47.2 });
      expect(site(2).points?.slice(-2)).toEqual([
        [site(1).x + site(1).w, site(3).y + site(3).h],
        [site(1).x + site(1).w, site(1).y],
      ]);
    }
  });

  it("keeps all photo maps local and below a four MiB transfer budget", () => {
    const assets = ["canopy", "park", "field-diff", "wood-diff"];
    for (const name of ["asphalt", "bark", "grass", "paver", "stucco", "roof", "floor"])
      for (const suffix of ["diff", "rough", "nor_gl"]) assets.push(name + "-" + suffix);
    let bytes = 0;
    for (const asset of assets) {
      const webp = readFileSync("public/svit/environment/" + asset + ".webp");
      expect(webp.toString("ascii", 8, 12), asset).toBe("WEBP");
      bytes += webp.byteLength;
    }
    expect(bytes).toBeLessThan(4 * 1024 * 1024);
  });

  it("aligns the leaf slices with every trunk in only two instanced draws", () => {
    const group = new T.Group();
    const trees = campus.objects.filter((o) => o.type === "tree" && o.category === "leafy");
    addTrees(group, trees, new T.Texture());
    expect(group.children).toHaveLength(2);
    const [trunks, leaves] = group.children as T.InstancedMesh[];
    expect(trunks.count).toBe(trees.length);
    expect(leaves.instanceMatrix.array).toEqual(trunks.instanceMatrix.array);
    expect(leaves.geometry.index!.count / 3).toBe(24);
    expect(trunks.geometry.index!.count / 3).toBeLessThan(1000);
    expect(trunks.geometry.attributes["position"].array.every(Number.isFinite)).toBe(true);
  });

  it("builds finite site bounds with the same map objects in both views", () => {
    const site = buildCampusGrounds(campus.objects, new T.Texture());
    const bounds = new T.Box3().setFromObject(site);
    expect([...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite)).toBe(true);
    expect(bounds.max.y).toBeGreaterThan(8);
  });
});
