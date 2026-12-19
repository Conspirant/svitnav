import { Matrix3, Mesh, type Intersection, type Object3D } from "three";

export function findSceneWallHit(hits: Intersection<Object3D>[], forMount: boolean) {
  for (const hit of hits) {
    let node: Object3D | null = hit.object;
    while (node && !node.userData["span"] && !node.userData["objectId"] && !node.userData["blockCell"]) {
      node = node.parent;
    }
    if (node && (!forMount || node.userData["hostEdge"] || node.userData["mountBlock"])) {
      return { hit, edge: node };
    }
    if (forMount && hit.face && hit.object instanceof Mesh) {
      const materials = Array.isArray(hit.object.material) ? hit.object.material : [hit.object.material];
      const material = materials[hit.face.materialIndex] ?? materials[0];
      const normal = hit.face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(hit.object.matrixWorld));
      if (material.visible && !material.transparent && Math.abs(normal.y) < 0.5) {
        // A visible vertical face in front of the wall blocks the crosshair.
        return { hit, edge: null };
      }
    }
  }
  return null;
}
