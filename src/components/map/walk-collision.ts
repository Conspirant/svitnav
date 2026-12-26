import * as T from "three";

const radius = 0.2;
const cell = 3;
type Barrier = {
  min: number;
  max: number;
  x: number;
  z: number;
  cos: number;
  sin: number;
  halfX: number;
  halfZ: number;
};

/** Index individual wall panels, including instanced facade bays, in world metres. */
export function walkCollision(roots: T.Object3D[]) {
  const tiles = new Map<number, Barrier[]>();
  const key = (x: number, z: number) => x * 65536 + z;
  const matrix = new T.Matrix4();
  const bounds = new T.Box3();
  const add = (box: T.Box3, m: T.Matrix4) => {
    bounds.copy(box).applyMatrix4(m);
    const e = m.elements,
      length = Math.hypot(e[0], e[2]);
    if (!length || bounds.max.y - bounds.min.y < 0.025) return;
    const b: Barrier = {
      min: bounds.min.y,
      max: bounds.max.y,
      x: (bounds.min.x + bounds.max.x) / 2,
      z: (bounds.min.z + bounds.max.z) / 2,
      cos: e[0] / length,
      sin: e[2] / length,
      halfX: ((box.max.x - box.min.x) * length) / 2,
      halfZ: ((box.max.z - box.min.z) * Math.hypot(e[8], e[10])) / 2,
    };
    for (
      let x = Math.floor((bounds.min.x - radius) / cell);
      x <= (bounds.max.x + radius) / cell;
      x++
    )
      for (
        let z = Math.floor((bounds.min.z - radius) / cell);
        z <= (bounds.max.z + radius) / cell;
        z++
      ) {
        const k = key(x, z);
        const list = tiles.get(k);
        if (list) list.push(b);
        else tiles.set(k, [b]);
      }
  };
  const unit = new T.Box3(new T.Vector3(-0.5, -0.5, -0.5), new T.Vector3(0.5, 0.5, 0.5));
  const other: T.Mesh[] = [];
  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverse((node) => {
      const panels = node.userData["collisionPanels"] as T.Matrix4[] | undefined;
      if (panels)
        for (const panel of panels) add(unit, matrix.multiplyMatrices(node.matrixWorld, panel));
      if (!(node instanceof T.Mesh) || node.userData["walkThrough"]) return;
      const g = node.geometry;
      if (!(g instanceof T.BoxGeometry)) {
        if (!(node instanceof T.InstancedMesh) && g instanceof T.ExtrudeGeometry) other.push(node);
        return;
      }
      if (!g.boundingBox) g.computeBoundingBox();
      if (node instanceof T.InstancedMesh) {
        for (let i = 0; i < node.count; i++) {
          node.getMatrixAt(i, matrix);
          add(g.boundingBox!, matrix.premultiply(node.matrixWorld));
        }
      } else add(g.boundingBox!, node.matrixWorld);
    });
  }
  const ray = new T.Raycaster(),
    direction = new T.Vector3(),
    origin = new T.Vector3();
  const extrusions = other.map((mesh) => ({ mesh, bounds: new T.Box3().setFromObject(mesh) }));
  return (from: T.Vector3, x: number, z: number, feet: number) => {
    const nearby = tiles.get(key(Math.floor(x / cell), Math.floor(z / cell)));
    if (nearby)
      for (const b of nearby) {
        if (b.max <= feet + 0.26 || b.min >= feet + 1.78) continue;
        const dx = x - b.x,
          dz = z - b.z;
        const u = Math.max(0, Math.abs(dx * b.cos + dz * b.sin) - b.halfX);
        const v = Math.max(0, Math.abs(dz * b.cos - dx * b.sin) - b.halfZ);
        if (u * u + v * v < radius * radius) return false;
      }
    direction.set(x - from.x, 0, z - from.z);
    ray.far = direction.length() + radius;
    direction.normalize();
    for (const part of extrusions) {
      const b = part.bounds;
      if (
        b.max.y <= feet + 0.26 ||
        b.min.y >= feet + 1.78 ||
        x < b.min.x - radius ||
        x > b.max.x + radius ||
        z < b.min.z - radius ||
        z > b.max.z + radius
      )
        continue;
      origin.set(
        from.x,
        (Math.max(feet + 0.26, b.min.y) + Math.min(feet + 1.78, b.max.y)) / 2,
        from.z,
      );
      ray.set(origin, direction);
      if (ray.intersectObject(part.mesh, false).length) return false;
    }
    return true;
  };
}
