import * as T from "three";
import { containsPoint } from "@/lib/map/pathfind";
import { CLEAR_HEIGHT } from "@/lib/map/entrance-facade";
import type { MapObject } from "@/lib/map/types";
import { planRing } from "./slab-shapes";

const sharedUnitBox = new T.BoxGeometry(1, 1, 1);
const sharedTankGeo = new T.CylinderGeometry(0.95, 0.95, 1.9, 18);
const sharedTankLidGeo = new T.CylinderGeometry(0.32, 0.36, 0.2, 12);
for (const g of [sharedUnitBox, sharedTankGeo, sharedTankLidGeo]) {
  g.userData["shared"] = true;
}

/**
 * Adds authentic rooftop architectural detail above the top floor slab:
 * courtyard parapet curbing, stair headroom mumties, lift machine room,
 * overhead water tanks on concrete plinths, angled solar panel arrays,
 * and service HVAC units — heavily instanced for minimal draw calls.
 */
export function buildCampusRoofDetails(objects: MapObject[]): T.Group {
  const group = new T.Group();
  group.name = "Campus roof details";

  const roofY = CLEAR_HEIGHT + 0.25;
  const pose = new T.Object3D();
  const batches = new Map<string, T.Matrix4[]>();

  const pushBox = (
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotX = 0,
    rotY = 0,
  ) => {
    pose.position.set(x, y, z);
    pose.rotation.set(rotX, rotY, 0);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    let list = batches.get(color);
    if (!list) {
      list = [];
      batches.set(color, list);
    }
    list.push(pose.matrix.clone());
  };

  // 1a. Outer perimeter roofline parapet wall & coping cap (skipping diagonal entrance curtain wall)
  const outlineObj = objects.find((o) => o.type === "outline");
  if (outlineObj) {
    const outerRing = planRing(outlineObj);
    for (let i = 0; i < outerRing.length; i++) {
      const [ax, az] = outerRing[i];
      const [bx, bz] = outerRing[(i + 1) % outerRing.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.4) continue;
      // Skip diagonal front entrance edge (handled by bowed curtain wall crown)
      if (Math.abs(bx - ax) > 1 && Math.abs(bz - az) > 1) continue;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      const angle = -Math.atan2(bz - az, bx - ax);
      pushBox("#e8dac0", mx, roofY + 0.4, mz, len + 0.24, 0.8, 0.24, 0, angle);
      pushBox("#c99c66", mx, roofY + 0.84, mz, len + 0.34, 0.1, 0.34, 0, angle);
    }
  }

  // 1b. Parapet walls & sandstone coping lining every open-to-sky courtyard cutout
  const voids = objects.filter((o) => o.openToSky);
  for (const court of voids) {
    const ring = planRing(court);
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.4) continue;
      // Skip shared internal edges between adjacent OTS rectangles
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      const dx = (bx - ax) / len;
      const dz = (bz - az) / len;
      const nx = -dz;
      const nz = dx;
      const insideA = voids.some(
        (v) => v !== court && containsPoint(v, mx + nx * 0.25, mz + nz * 0.25),
      );
      const insideB = voids.some(
        (v) => v !== court && containsPoint(v, mx - nx * 0.25, mz - nz * 0.25),
      );
      if (insideA || insideB) continue;

      const angle = -Math.atan2(dz, dx);
      pushBox("#e8dac0", mx, roofY + 0.42, mz, len + 0.16, 0.84, 0.2, 0, angle);
      pushBox("#c99c66", mx, roofY + 0.88, mz, len + 0.22, 0.09, 0.28, 0, angle);
    }
  }

  // 2. Staircase headroom mumties & lift machine room over real blueprint cores
  const stairs = objects.filter((o) => o.type === "stairs" && o.connector);
  const lifts = objects.filter((o) => o.type === "elevator");
  const waterTankSpots: [number, number][] = [];

  for (const s of stairs) {
    if (s.connector === "S-CENTER") {
      // Combine core penthouse over the central stair/lift cluster
      continue;
    }
    const cx = s.x + s.w / 2;
    const cz = s.y + s.h / 2;
    const mw = s.w + 0.32;
    const md = s.h + 0.32;
    const mh = 2.85;
    pushBox("#f3e4c9", cx, roofY + mh / 2, cz, mw, mh, md);
    pushBox("#ae6839", cx, roofY + 0.22, cz, mw + 0.1, 0.44, md + 0.1);
    pushBox("#e6dfce", cx, roofY + mh + 0.14, cz, mw + 0.65, 0.26, md + 0.65);
    pushBox("#d99b58", cx, roofY + mh + 0.3, cz, mw + 0.72, 0.08, md + 0.72);
    // Steel roof-access door on inner corridor side
    if (s.connector === "S-SOUTH") {
      pushBox("#334e59", cx, roofY + 1.05, s.y + s.h + 0.18, 1.0, 2.05, 0.08);
      waterTankSpots.push([cx - 1.2, cz - 0.8], [cx + 1.15, cz - 0.8]);
    } else if (s.connector === "S-EAST") {
      pushBox("#334e59", s.x + s.w + 0.18, roofY + 1.05, cz, 0.08, 2.05, 1.0);
      waterTankSpots.push([cx - 0.85, cz - 0.9], [cx - 0.85, cz + 0.95]);
    }
  }

  for (const lift of lifts) {
    const cx = lift.x + lift.w / 2;
    const cz = lift.y + lift.h / 2;
    const mw = lift.w + 0.75;
    const md = lift.h + 0.75;
    const mh = 3.25;
    pushBox("#f3e4c9", cx, roofY + mh / 2, cz, mw, mh, md);
    pushBox("#ae6839", cx, roofY + 0.22, cz, mw + 0.12, 0.44, md + 0.12);
    pushBox("#e6dfce", cx, roofY + mh + 0.15, cz, mw + 0.72, 0.28, md + 0.72);
    pushBox("#d99b58", cx, roofY + mh + 0.32, cz, mw + 0.78, 0.09, md + 0.78);
    // Ventilation louver strip & steel door
    pushBox("#334e59", lift.x + lift.w + 0.4, roofY + 1.05, cz, 0.08, 2.05, 0.96);
    pushBox("#586661", cx, roofY + mh - 0.55, lift.y - 0.39, mw * 0.58, 0.48, 0.08);
    waterTankSpots.push([cx - 0.1, cz + md / 2 + 2.1]);
  }

  // 3. Insulated overhead water tanks on concrete plinths
  const tankMats: T.Matrix4[] = [];
  const lidMats: T.Matrix4[] = [];
  for (const [tx, tz] of waterTankSpots) {
    const baseY = tx < 25 && tz < 45 ? roofY : roofY + 2.85 + 0.27;
    pushBox("#8c877d", tx, baseY + 0.18, tz, 2.0, 0.36, 2.0);
    pose.position.set(tx, baseY + 0.36 + 0.95, tz);
    pose.rotation.set(0, 0, 0);
    pose.scale.set(0.88, 0.95, 0.88);
    pose.updateMatrix();
    tankMats.push(pose.matrix.clone());
    pose.position.set(tx, baseY + 0.36 + 1.9 + 0.08, tz);
    pose.scale.set(0.9, 1, 0.9);
    pose.updateMatrix();
    lidMats.push(pose.matrix.clone());
  }

  // 4. Rooftop solar panel arrays on broad sunlit wings (kept clear of O.T.S. openings)
  const outline = objects.find((o) => o.type === "outline");
  const isClearRoof = (x: number, z: number, pad = 1.6) => {
    if (!outline) return false;
    const pts: [number, number][] = [
      [x - pad, z - pad],
      [x + pad, z - pad],
      [x + pad, z + pad],
      [x - pad, z + pad],
    ];
    if (!pts.every(([px, pz]) => containsPoint(outline, px, pz))) return false;
    if (voids.some((v) => pts.some(([px, pz]) => containsPoint(v, px, pz)))) return false;
    if (
      stairs.some(
        (s) => x > s.x - 2.2 && x < s.x + s.w + 2.2 && z > s.y - 2.2 && z < s.y + s.h + 2.2,
      )
    )
      return false;
    if (
      lifts.some(
        (l) => x > l.x - 2.5 && x < l.x + l.w + 2.5 && z > l.y - 2.5 && z < l.y + l.h + 2.5,
      )
    )
      return false;
    return true;
  };

  // North wing solar array (long clean terrace facing sky)
  for (let row = 0; row < 2; row++) {
    for (let x = 56; x <= 98; x += 4.2) {
      const z = 4.6 + row * 3.1;
      if (!isClearRoof(x, z, 1.5)) continue;
      // Aluminum support legs + tilted crystalline panel + silver frame
      pushBox("#7c8791", x - 1.2, roofY + 0.35, z, 0.1, 0.7, 0.1);
      pushBox("#7c8791", x + 1.2, roofY + 0.35, z, 0.1, 0.7, 0.1);
      pushBox("#b8c2cc", x, roofY + 0.62, z, 3.3, 0.08, 1.85, 0.28, 0);
      pushBox("#1e3552", x, roofY + 0.66, z, 3.12, 0.06, 1.68, 0.28, 0);
    }
  }

  // South wing solar array
  for (let col = 0; col < 2; col++) {
    for (let z = 58; z <= 96; z += 4.4) {
      const x = 26.8 + col * 3.6;
      if (!isClearRoof(x, z, 1.4)) continue;
      pushBox("#7c8791", x, roofY + 0.35, z - 0.6, 0.1, 0.7, 0.1);
      pushBox("#7c8791", x, roofY + 0.35, z + 0.6, 0.1, 0.7, 0.1);
      pushBox("#b8c2cc", x, roofY + 0.62, z, 2.55, 0.08, 3.1, 0.26, 0);
      pushBox("#1e3552", x, roofY + 0.66, z, 2.38, 0.06, 2.94, 0.26, 0);
    }
  }

  // 5. Subtle rooftop HVAC condenser units & skylights
  const hvacSpots: [number, number][] = [
    [32, 5.2],
    [36.5, 5.2],
    [41, 5.2],
    [6.5, 48],
    [6.5, 52.5],
    [6.5, 76],
    [6.5, 80.5],
  ];
  for (const [hx, hz] of hvacSpots) {
    if (!isClearRoof(hx, hz, 1.1)) continue;
    pushBox("#c7c9c6", hx, roofY + 0.45, hz, 1.6, 0.9, 1.15);
    pushBox("#3b464f", hx - 0.32, roofY + 0.92, hz, 0.56, 0.06, 0.56);
    pushBox("#3b464f", hx + 0.32, roofY + 0.92, hz, 0.56, 0.06, 0.56);
  }

  // Build instanced meshes
  for (const [color, matrices] of batches) {
    const isSolar = color === "#1e3552";
    const isMetal =
      color === "#7c8791" || color === "#b8c2cc" || color === "#334e59" || color === "#3b464f";
    const mat = new T.MeshStandardMaterial({
      color,
      roughness: isSolar ? 0.12 : isMetal ? 0.34 : 0.84,
      metalness: isSolar ? 0.48 : isMetal ? 0.64 : 0.03,
      ...(isSolar ? { envMapIntensity: 1.55 } : {}),
    });
    const inst = new T.InstancedMesh(sharedUnitBox, mat, matrices.length);
    matrices.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = false;
    inst.receiveShadow = true;
    if (isSolar) inst.userData["isSolar"] = true;
    group.add(inst);
  }

  if (tankMats.length) {
    const tankMat = new T.MeshStandardMaterial({
      color: "#2d5f8a",
      roughness: 0.48,
      metalness: 0.08,
    });
    const lidMat = new T.MeshStandardMaterial({ color: "#1c2833", roughness: 0.6, metalness: 0.1 });
    const tanks = new T.InstancedMesh(sharedTankGeo, tankMat, tankMats.length);
    const lids = new T.InstancedMesh(sharedTankLidGeo, lidMat, lidMats.length);
    tankMats.forEach((m, i) => tanks.setMatrixAt(i, m));
    lidMats.forEach((m, i) => lids.setMatrixAt(i, m));
    tanks.instanceMatrix.needsUpdate = lids.instanceMatrix.needsUpdate = true;
    tanks.computeBoundingSphere();
    lids.computeBoundingSphere();
    tanks.castShadow = lids.castShadow = false;
    tanks.receiveShadow = true;
    group.add(tanks, lids);
  }

  return group;
}
