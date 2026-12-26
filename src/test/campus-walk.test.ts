import { campusStairWalls } from "@/components/map/room-shell";
import { campusEntranceModel } from "@/components/map/campus-entrance";
import { entranceFacade } from "@/lib/map/entrance-facade";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import clipping from "polygon-clipping";
import * as T from "three";
import { planRing } from "@/components/map/slab-shapes";
import { walkCollision } from "@/components/map/walk-collision";
import { stairApproach, stairProgress } from "@/lib/map/stairs";
import { buildGraph, findRoute } from "@/lib/map/pathfind";
import type { MapDoc, MapObject } from "@/lib/map/types";

const doc: MapDoc = JSON.parse(readFileSync("public/svit/campus.json", "utf8"));
const graph = buildGraph(doc)!;

describe("SVIT walkthrough", () => {
  it("covers the entire floor plate except the first-floor atrium", () => {
    const atrium = doc.objects.find((o) => o.name === "Main Entrance")!;
    for (const f of doc.floors) {
      const objects = doc.objects.filter((o) => o.floorId === f.id);
      const plate = objects.find((o) => o.type === "outline")!;
      const areas = objects.filter((o) =>
        [
          "room",
          "lab",
          "restroom",
          "corridor",
          "lobby",
          "entrance",
          "stairs",
          "elevator",
          "obstacle",
        ].includes(o.type),
      );
      if (f.level === 1) areas.push(atrium);
      expect(
        clipping.difference([planRing(plate)], ...areas.map((o) => [planRing(o)])),
        f.name,
      ).toEqual([]);
    }
  });

  it("keeps the turn level and both flights continuous in either direction", () => {
    const paths: Record<string, number[][]> = {
      "S-SOUTH": [
        [15.62, 97.51],
        [15.62, 92.1],
        [18.12, 92.1],
        [18.12, 97.51],
      ],
      "S-EAST": [
        [97.233, 18.25],
        [91.95, 18.25],
        [91.95, 15.77],
        [97.233, 15.77],
      ],
      "S-CENTER": [
        [20.47, 41.63],
        [16.59, 41.63],
        [16.59, 37.621],
      ],
    };
    for (const stair of doc.objects.filter((o) => o.type === "stairs")) {
      const path = paths[stair.connector!];
      let previous = 0;
      for (let i = 1; i < path.length; i++) {
        for (let j = 0; j <= 100; j++) {
          const [x, z] = path[i].map(
            (end, k) => path[i - 1][k] + ((end - path[i - 1][k]) * j) / 100,
          );
          const progress = stairProgress(stair, x, z);
          expect(progress - previous).toBeGreaterThanOrEqual(-0.00001);
          expect(progress - previous).toBeLessThan(0.01);
          previous = progress;
        }
      }
      expect(previous).toBeCloseTo(1, 3);
    }
  });

  it("routes to the correct lane instead of the shaft center", () => {
    for (const stair of doc.objects.filter(
      (o) => o.type === "stairs" && o.floorId === doc.floors[0].id,
    )) {
      const point = (upper: boolean): MapObject => {
        const [x, y] = stairApproach(stair, upper)!;
        return {
          ...stair,
          connector: undefined,
          type: "poi",
          points: undefined,
          floorId: doc.floors[Number(upper)].id,
          x: x - 0.05,
          y: y - 0.05,
          w: 0.1,
          h: 0.1,
        };
      };
      for (const up of [true, false]) {
        const route = findRoute(doc, graph, point(!up), point(up))!;
        expect(route.transitions.map((t) => t.via.connector)).toEqual([stair.connector]);
        const [x, y] = route.legs[0].points.at(-1)!;
        const [a, b] = stairApproach(stair, !up)!;
        expect(Math.hypot(x - a, y - b)).toBeLessThan(0.4);
      }
    }
  });

  it("blocks merged entrance glazing while leaving the paired doors open", () => {
    const entry = doc.objects.find((o) => o.name === "Main Entrance")!;
    const layout = entranceFacade(entry, doc.floors)!;
    const facade = campusEntranceModel(entry, doc.floors, doc.objects)!;
    const canWalk = walkCollision([facade]);
    const [nx, nz] = layout.outward;
    const cross = (t: number) => {
      const [x, z] = layout.position(t);
      return canWalk(new T.Vector3(x + 0.08 * nx, 1.65, z + 0.08 * nz), x, z, 0);
    };
    expect(cross(0.5)).toBe(true);
    expect(cross(0.2)).toBe(false);
    expect(cross(0.8)).toBe(false);
  });

  it("guards the top-floor drop while leaving the down flight clear", () => {
    for (const o of doc.objects.filter(
      (o) => o.type === "stairs" && o.floorId === doc.floors[2].id,
    )) {
      const canWalk = walkCollision([campusStairWalls(o, 2)]);
      const approach = (upper: boolean) => {
        const [x, z] = stairApproach(o, upper)!;
        const toX = x > o.x + o.w ? x - 0.32 : x;
        const toZ = z > o.y + o.h ? z - 0.32 : z < o.y ? z + 0.32 : z;
        return canWalk(new T.Vector3(x, 1.65, z), toX, toZ, 0);
      };
      expect(approach(false), o.name).toBe(false);
      expect(approach(true), o.name).toBe(true);
    }
  });

  it("stops the body at low and instanced barriers and leaves doorways clear", () => {
    const rail = new T.Mesh(new T.BoxGeometry(3, 0.8, 0.1));
    rail.position.set(0, 0.4, 1);
    const wall = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 2);
    for (const [i, x] of [-1, 1].entries())
      wall.setMatrixAt(i, new T.Matrix4().makeScale(1, 3, 0.1).setPosition(x, 1.5, 0));
    const step = walkCollision([rail, wall]);
    const start = new T.Vector3(0, 1.65, 0.5);
    expect(step(start, 0, 0.82, 0)).toBe(false);
    expect(step(start, 0.39, 0.1, 0)).toBe(false);
    expect(step(start, 0, 0.1, 0)).toBe(true);
  });
});
