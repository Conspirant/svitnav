import { wallDoorOpening } from "./door-opening";
import * as T from "three";
import { CLEAR_HEIGHT, entranceFacade, entranceFootprint, SLAB_THICKNESS, STOREY_HEIGHT } from "@/lib/map/entrance-facade";
import { slabShapes } from "./slab-shapes";
import type { Floor, MapObject } from "@/lib/map/types";

const materialCache = new Map<string, T.Material>();
const sharedUnitBox = new T.BoxGeometry(1, 1, 1);
sharedUnitBox.userData["shared"] = true;

/** Cached PBR materials — shared across every storey to eliminate duplicate shader/GPU allocations. */
function exteriorMaterial(color: string): T.Material {
  const cached = materialCache.get(color);
  if (cached) return cached;
  let mat: T.Material;
  switch (color) {
    case "#4d8296":
      mat = new T.MeshPhysicalMaterial({
        color,
        roughness: 0.1,
        metalness: 0.22,
        transparent: true,
        opacity: 0.42,
        clearcoat: 0.65,
        depthWrite: false,
      });
      break;
    case "#a5ab9e":
      mat = new T.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.62 });
      break;
    case "#c99c66":
    case "#d99b58":
    case "#e1ae76":
    case "#dfd2b8":
    case "#ae6839":
      mat = new T.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.05 });
      break;
    case "#8c877d":
      mat = new T.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.04 });
      break;
    case "#e6dfce":
      mat = new T.MeshStandardMaterial({
        color,
        roughness: 0.85,
        metalness: 0.03,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      break;
    default:
      mat = new T.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0.02 });
      break;
  }
  mat.userData["shared"] = true;
  materialCache.set(color, mat);
  return mat;
}

/** Ensures polygon runs counter-clockwise in shape space (x, -z) so extruded caps face outward. */
function ensureCCW(points: [number, number][]): T.Vector2[] {
  const vecs = points.map(([x, z]) => new T.Vector2(x, -z));
  const area = T.ShapeUtils.area(vecs);
  return area < 0 ? vecs.reverse() : vecs;
}

export function exteriorStorey(
  footprint: MapObject,
  entrance: MapObject | undefined,
  floors: Floor[],
  ground: boolean,
  top = false,
  objects: MapObject[] = [],
) {
  const group = new T.Group();
  const points = entranceFootprint(footprint);
  const facade = entrance && entranceFacade(entrance, floors);
  const batches = new Map<string, T.Matrix4[]>();
  const pose = new T.Object3D();

  const recordBox = (
    color: string,
    x: number,
    y: number,
    z: number,
    angle: number,
    width: number,
    height: number,
    depth: number,
  ) => {
    if (width <= 0.005 || height <= 0.005 || depth <= 0.005) return;
    pose.position.set(x, y, z);
    pose.rotation.set(0, angle, 0);
    pose.scale.set(width, height, depth);
    pose.updateMatrix();
    let batch = batches.get(color);
    if (!batch) {
      batch = [];
      batches.set(color, batch);
    }
    batch.push(pose.matrix.clone());
  };

  const footprintShape = new T.Shape(ensureCCW(points));

  // Ground plinth seated firmly below y = 0 to prevent floating edges.
  if (ground) {
    const plinthGeo = new T.ExtrudeGeometry(footprintShape, { depth: 0.32, bevelEnabled: false });
    plinthGeo.computeVertexNormals();
    const plinth = new T.Mesh(plinthGeo, exteriorMaterial("#8c877d"));
    plinth.rotation.x = -Math.PI / 2;
    plinth.position.y = -0.32;
    plinth.name = "storey-plinth";
    group.add(plinth);
  }

  // Cut out the triangular Main Entrance foyer on Ground floor ONLY (double-height atrium on 1st floor).
  const groundAtrium = ground && entrance && (entrance.points?.length ?? 0) === 3 ? [entrance] : [];
  const openings = [
    ...objects.filter(o => o.openToSky || (!top && o.type === "stairs" && o.connector)),
    ...groundAtrium,
  ];
  const capShapes = openings.length ? slabShapes(footprint, openings) : footprintShape;
  const slabGeo = new T.ExtrudeGeometry(capShapes, { depth: SLAB_THICKNESS, bevelEnabled: false });
  slabGeo.computeVertexNormals();
  const slab = new T.Mesh(slabGeo, exteriorMaterial("#e6dfce"));
  slab.rotation.x = -Math.PI / 2;
  slab.position.y = CLEAR_HEIGHT;
  slab.name = "storey-cap";
  group.add(slab);

  const wallThickness = 0.24;
  const wallCenterY = STOREY_HEIGHT / 2;

  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.05) continue;

    const angle = -Math.atan2(dz, dx);
    // Outward normal for CCW footprint in (x, -z) map space.
    const nx = dz / length;
    const nz = -dx / length;

    const box = (
      along: number,
      y: number,
      width: number,
      height: number,
      depth: number,
      color: string,
      outOffset = 0,
    ) => {
      recordBox(
        color,
        a[0] + (dx * along) / length + nx * outOffset,
        y,
        a[1] + (dz * along) / length + nz * outOffset,
        angle,
        width,
        height,
        depth,
      );
    };

    const isCurtainEdge =
      facade &&
      Math.hypot(
        (a[0] + b[0] - facade.a[0] - facade.b[0]) / 2,
        (a[1] + b[1] - facade.a[1] - facade.b[1]) / 2,
      ) < 3 &&
      Math.abs(dx * (facade.b[1] - facade.a[1]) - dz * (facade.b[0] - facade.a[0])) /
        (length * facade.length) <
        0.15;

    if (isCurtainEdge) {
      // Join the surveyed outline flush to the bowed curtain-wall endpoints.
      const forward = dx * (facade.b[0] - facade.a[0]) + dz * (facade.b[1] - facade.a[1]) > 0;
      for (const [corner, end] of [
        [a, forward ? facade.a : facade.b],
        [b, forward ? facade.b : facade.a],
      ]) {
        const vx = end[0] - corner[0];
        const vz = end[1] - corner[1];
        const width = Math.hypot(vx, vz);
        if (width > 0.01) {
          recordBox(
            "#f3e4c9",
            (corner[0] + end[0]) / 2,
            wallCenterY,
            (corner[1] + end[1]) / 2,
            -Math.atan2(vz, vx),
            width,
            STOREY_HEIGHT,
            wallThickness,
          );
        }
      }
      continue;
    }

    // Horizontal architectural string courses & base/parapet trims (flush, zero gaps).
    box(length / 2, CLEAR_HEIGHT + SLAB_THICKNESS / 2, length + 0.16, SLAB_THICKNESS + 0.04, wallThickness + 0.08, "#d99b58");
    box(length / 2, CLEAR_HEIGHT - .05, length + .08, .07, wallThickness+.16, "#8c877d");
    box(length / 2, 0.11, length + 0.1, 0.22, wallThickness + 0.04, "#c99c66");
    if (ground && !objects.some(o => o.openToSky)) {
      box(length / 2, 0.34, length + 0.08, 0.68, wallThickness + 0.06, "#ae6839");
    }
    if (top) {
      // Solid parapet wall + coping cap along roofline.
      box(length / 2, STOREY_HEIGHT + 0.36, length + 0.08, 0.72, wallThickness + 0.02, "#e8dac0");
      box(length / 2, STOREY_HEIGHT + 0.76, length + 0.2, 0.1, wallThickness + 0.14, "#c99c66");
    }

    if (objects.some(o => o.openToSky)) {
      // The floor plan already supplies the frames and glass. Cut the masonry around windows, doors, AND Ground gates!
      const openings = objects.filter(o =>
        o.type === "window" ||
        o.type === "door" ||
        (ground && o.type === "entrance" && o !== entrance && !o.points?.length)
      ).flatMap(o => {
        const gap = wallDoorOpening(o, a[0], a[1], dx / length, dz / length, length);
        if (!gap) return [];
        const isGate = o.type === "entrance";
        const sill = o.type === "window" ? o.windowSill ?? .95 : 0;
        const head = isGate ? 2.85 : sill + (o.blockHeight ?? (o.type === "window" ? 1.1 : 2.1));
        return [{ ...gap, sill, head, isGate }];
      }).sort((a, b) => a.start - b.start);

      let cursor = 0;
      for (const gap of openings) {
        const start = Math.max(cursor, gap.start);
        const width = gap.end - start;
        if (width <= 0) continue;
        if (start > cursor) {
          box((start + cursor) / 2, wallCenterY, start - cursor, STOREY_HEIGHT, wallThickness, "#f3e4c9");
          if (ground) box((start + cursor) / 2, .34, start - cursor, .68, wallThickness + .06, "#ae6839");
        }
        const mid = (start + gap.end) / 2;
        if (gap.sill > 0) {
          box(mid, gap.sill / 2, width, gap.sill, wallThickness, "#f3e4c9");
          if (ground) box(mid, .34, width, .68, wallThickness+.06, "#ae6839");
          // Recessed reveals, weather drip, projecting sunshade and slender outriggers.
          box(mid, gap.head + .105, width+.44, .12, .81, "#ddd6c8", .29);
          box(mid, gap.head + .06, width+.45, .07, .06, "#8c877d", .68);
          for (const sign of [-1, 1]) {
            box(mid + sign * (width/2+.025), (gap.head+gap.sill)/2, .09, gap.head-gap.sill+.08, .28, "#ddd6c8", .08);
            box(mid + sign * (width/2-.09), gap.head-.03, .042, .15, .45, "#576b73", .29);
          }
          box(mid, gap.head-.23, width-.05, .034, .08, "#253c48", .11);
          const winH = Math.max(0.2, gap.head - gap.sill);
          box(mid, (gap.sill + gap.head) / 2, Math.max(0.1, width - 0.06), winH - 0.04, 0.04, "#4d8296");
          box(mid, (gap.sill + gap.head) / 2, .045, winH, .08, "#253c48", .11);
          box(mid, gap.sill - .035, width + .22, .085, wallThickness + .25, "#8c877d", .1);
        }
        if (gap.head < STOREY_HEIGHT) box(mid, (STOREY_HEIGHT + gap.head) / 2, width, STOREY_HEIGHT - gap.head, wallThickness, "#f3e4c9");
        if (gap.isGate) {
          // Open portal with a steel transom and side posts.
          for (const edge of [start, gap.end]) box(edge, gap.head / 2, .08, gap.head, .1, "#1f272b");
          box(mid, gap.head - .06, width, .1, .08, "#1f272b");
          // Terracotta jamb accents & concrete approach steps descending outward from the gate.
          box(start - 0.06, gap.head / 2, 0.14, gap.head, wallThickness + 0.08, "#ae6839");
          box(gap.end + 0.06, gap.head / 2, 0.14, gap.head, wallThickness + 0.08, "#ae6839");
          for (let s = 0; s < 4; s++) {
            box(mid, -0.06 - s * 0.075, width + 0.4, 0.08, 0.35 + s * 0.32, "#8c877d", 0.35 + s * 0.22);
          }
        }
        cursor = gap.end;
      }
      if (cursor < length) {
        box((cursor + length) / 2, wallCenterY, length - cursor, STOREY_HEIGHT, wallThickness, "#f3e4c9");
        if (ground) box((cursor + length) / 2, .34, length - cursor, .68, wallThickness + .06, "#ae6839");
      }
      continue;
    }
    // Modular facade bays matching the blueprint's opening rhythm.
    const bays = Math.max(1, Math.round(length / 5.5));
    const bay = length / bays;
    for (let j = 0; j < bays; j++) {
      const bayStart = j * bay;
      const bayEnd = (j + 1) * bay;
      const w = Math.min(2.2, bay * 0.52);
      const mid = (j + 0.5) * bay;
      const winLeft = mid - w / 2;
      const winRight = mid + w / 2;
      const sillY = 1.05;
      const lintelY = 2.65;
      const winH = lintelY - sillY;

      // Solid masonry piers, spandrel, and header framing each real window opening.
      if (winLeft - bayStart > 0.01) {
        box((bayStart + winLeft) / 2, wallCenterY, winLeft - bayStart, STOREY_HEIGHT, wallThickness, "#f3e4c9");
      }
      if (bayEnd - winRight > 0.01) {
        box((winRight + bayEnd) / 2, wallCenterY, bayEnd - winRight, STOREY_HEIGHT, wallThickness, "#f3e4c9");
      }
      box(mid, sillY / 2, w, sillY, wallThickness, "#f3e4c9");
      box(mid, (lintelY + STOREY_HEIGHT) / 2, w, STOREY_HEIGHT - lintelY, wallThickness, "#f3e4c9");

      // Sill projection, lintel band & recessed sunshade chajja.
      box(mid, sillY - 0.04, w + 0.26, 0.09, wallThickness + 0.12, "#c99c66", 0.02);
      box(mid, lintelY + 0.06, w + 0.22, 0.12, wallThickness + 0.1, "#dfd2b8", 0.01);
      box(mid, lintelY + 0.14, w + 0.36, 0.07, 0.42, "#d99b58", 0.22);

      // Aluminum frame, mullion, transom, and tinted architectural glass.
      box(winLeft + 0.035, (sillY + lintelY) / 2, 0.07, winH, wallThickness + 0.02, "#a5ab9e");
      box(winRight - 0.035, (sillY + lintelY) / 2, 0.07, winH, wallThickness + 0.02, "#a5ab9e");
      box(mid, (sillY + lintelY) / 2, 0.055, winH, 0.12, "#a5ab9e");
      box(mid, sillY + winH * 0.68, w, 0.05, 0.12, "#a5ab9e");
      box(mid, (sillY + lintelY) / 2, Math.max(0.05, w - 0.09), winH - 0.08, 0.035, "#4d8296");

      // Vertical pilaster column accent between bays.
      box(j * bay, wallCenterY, 0.28, STOREY_HEIGHT, wallThickness + 0.12, "#e1ae76");
    }
    // Closing pilaster at segment end.
    box(length, wallCenterY, 0.28, STOREY_HEIGHT, wallThickness + 0.12, "#e1ae76");
  }

  for (const [color, instances] of batches) {
    const mesh = new T.InstancedMesh(sharedUnitBox, exteriorMaterial(color), instances.length);
    for (let i = 0; i < instances.length; i++) {
      mesh.setMatrixAt(i, instances[i]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  return group;
}
