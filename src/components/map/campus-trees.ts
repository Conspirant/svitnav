import * as T from "three";
import frame from "./tree-frame.json";
import type { MapObject } from "@/lib/map/types";

// A reduced branch skeleton and twelve depth slices of the same scanned tree.
// The planes are fixed in object space, so the silhouette changes around corners.
const branches = new T.BufferGeometry();
branches.setAttribute("position", new T.Float32BufferAttribute(frame.vertices, 3));
branches.setIndex(frame.indices);
branches.computeVertexNormals();
branches.userData["shared"] = true;

function canopyGeometry() {
  const p: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (let axis = 0; axis < 3; axis++)
    for (let layer = 0; layer < 4; layer++) {
      const start = p.length / 3;
      const d = (layer - 1.5) * 1.22;
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const a = (u - 0.5) * 5.35,
          b = (v - 0.5) * 5.35;
        if (axis === 0) p.push(a, 2.55 + b, d);
        if (axis === 1) p.push(d, 2.55 + b, a);
        if (axis === 2) p.push(a, 2.55 + d, b);
        uv.push((u + layer) / 4, (2 - axis + v) / 3);
      }
      indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.userData["shared"] = true;
  return geo;
}
const crown = canopyGeometry();

type Plant = Pick<MapObject, "id" | "x" | "y" | "w" | "h"> & Partial<Pick<MapObject, "type">>;
export function addTrees(group: T.Group, plants: Plant[], map: T.Texture, background = false) {
  if (!plants.length) return;
  const frameGeometry = background
    ? new T.CylinderGeometry(0.1, 0.22, 2.7, 5).translate(0, 1.35, 0)
    : branches;
  const trunks = new T.InstancedMesh(
    frameGeometry,
    new T.MeshStandardMaterial({ color: "#63462d", side: T.DoubleSide }),
    plants.length,
  );
  const foliage = new T.MeshBasicMaterial({
    map,
    alphaTest: 0.33,
    side: T.DoubleSide,
    toneMapped: false,
  });
  const leaves = new T.InstancedMesh(crown, foliage, plants.length);
  const pose = new T.Object3D();
  const color = new T.Color();
  plants.forEach((tree, i) => {
    const seed = Math.sin(tree.x * 48.21 + tree.y * 7.13) * 3471.3;
    const jitter = seed - Math.floor(seed);
    const width = Math.min(tree.w, tree.h) / 4.8;
    // Only mapped trees grow above the first storey. Keep shrubs and garden beds low.
    const mature = tree.type === "tree";
    const height = width * (1.1 + 0.34 * jitter) * (mature ? 1.55 : 1);
    const spread = width * (mature ? 1.17 : 1);
    pose.position.set(tree.x + tree.w / 2, -0.17, tree.y + tree.h / 2);
    pose.rotation.set(0, seed, 0);
    pose.scale.set(spread, height, spread);
    pose.updateMatrix();
    trunks.setMatrixAt(i, pose.matrix);
    leaves.setMatrixAt(i, pose.matrix);
    leaves.setColorAt(
      i,
      color.setRGB(0.68 + jitter * 0.6, 0.81 + jitter * 0.32, 0.67 + jitter * 0.25),
    );
  });
  trunks.castShadow = leaves.castShadow = !background;
  trunks.receiveShadow = true;
  leaves.userData["objectIds"] = trunks.userData["objectIds"] = plants.map((o) => o.id);
  group.add(trunks, leaves);
}

/** Forest belt beyond the mapped perimeter, outside all authored footprints. */
export function addHorizon(group: T.Group, items: MapObject[], map: T.Texture) {
  const trees: Plant[] = [];
  let seed = 3521;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 245; i++) {
    const angle = i * 2.399963;
    const radius = 1 + random() * 0.23;
    const x = 108 + Math.cos(angle) * 211 * radius,
      y = 14 + Math.sin(angle) * 162 * radius;
    const w = 7 + random() * 12;
    if (items.some((o) => x > o.x - w && x < o.x + o.w + w && y > o.y - w && y < o.y + o.h + w))
      continue;
    trees.push({ id: "", x: x - w / 2, y: y - w / 2, w, h: w });
  }
  addTrees(group, trees, map, true);
}
