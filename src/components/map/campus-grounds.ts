import { addTrees, addHorizon } from "./campus-trees";
import * as T from "three";
import { buildSvitCampusSite } from "@/lib/map/campus-site";
import type { MapObject } from "@/lib/map/types";
export { buildSvitCampusSite };

/**
 * Ensures any polygon is wound counter-clockwise in 2D (x, z) so extruded top faces point +Y.
 */
function ensureCCW(pts: [number, number][]): [number, number][] {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    area += x0 * y1 - x1 * y0;
  }
  return area >= 0 ? pts : [...pts].reverse();
}

function buildPalmFrondGeometry(): T.BufferGeometry {
  // Single graceful arching palm frond blade extending along +Z from origin
  const segs = 28;
  const length = 2.65;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < segs; i++) {
    const t = i / segs, t1 = (i + 1) / segs;
    const height = (u: number) => Math.sin(u * Math.PI * .83)*.75 - u*u*1.32;
    const halfW = Math.pow(Math.sin(t*Math.PI),.68)*.48+.04;
    for (const side of [-1,1]) {
      const a=positions.length/3;
      const reach = side*halfW*(1+.11*Math.sin(i*13.4));
      positions.push(0,height(t),t*length, 0,height(t1),t1*length,
        reach,height(t)-.17,t*length+.36, reach*.97,height(t)-.2,t*length+.40);
      uvs.push(0,t,0,t1,1,t,1,t1);
      indices.push(a,a+1,a+2,a+2,a+1,a+3);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Module-level shared GPU resources so editing/deleting a site object rebuilds in a few ms with zero shader recompiles.
const sharedMatCache = new Map<string, T.MeshStandardMaterial>();
const sharedGlassBoard = new T.MeshStandardMaterial({
  color: "#c8e6ef",
  transparent: true,
  opacity: 0.58,
  roughness: 0.14,
  metalness: 0.28,
});
sharedGlassBoard.userData["shared"] = true;
function buildLeafyCrownGeometry(): T.BufferGeometry {
  const geo = new T.IcosahedronGeometry(1, 1);
  const pos = geo.attributes["position"];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Gentle organic foliage lobes + slightly flatter base silhouette
    const lobe =
      1.0 +
      Math.sin(x * 3.1 + y * 2.3) * 0.08 +
      Math.cos(z * 2.9 - y * 2.1) * 0.07 +
      Math.sin((x + z) * 4.2) * 0.04;
    const flattenY = y < 0 ? 0.84 : 1.0;
    pos.setXYZ(i, x * lobe, y * lobe * flattenY, z * lobe);
  }
  geo.computeVertexNormals();
  return geo;
}

const sharedUnitBox = new T.BoxGeometry(1, 1, 1);
const sharedTrunkGeo = new T.CylinderGeometry(0.16, 0.3, 1, 6);
const sharedCrownGeo = buildLeafyCrownGeometry();
const sharedPalmTrunkGeo = new T.CylinderGeometry(0.11, 0.22, 6.4, 6);
const sharedFrondGeo = buildPalmFrondGeometry();
const sharedRimGeo = new T.TorusGeometry(0.23, 0.028, 8, 16);
const sharedNetGeo = new T.CylinderGeometry(0.22, 0.12, 0.42, 8, 1, true);
const sharedLampPoleGeo = new T.CylinderGeometry(0.055, 0.095, 4.4, 6);
const sharedLampBulbGeo = new T.SphereGeometry(0.2, 7, 5);
const sharedWaterTankGeo = new T.CylinderGeometry(0.85, 0.85, 1.65, 10);
const sharedLeafMat = new T.MeshStandardMaterial({
  color: "#ffffff",
  roughness: 0.94,
  metalness: 0.0,
});
const sharedFrondMat = new T.MeshStandardMaterial({
  color: "#ffffff",
  roughness: 0.9,
  metalness: 0.0,
  side: T.DoubleSide,
});
const sharedNetMat = new T.MeshStandardMaterial({
  color: "#e8eef2",
  roughness: 0.7,
  wireframe: true,
});
sharedLeafMat.userData["shared"] = true;
sharedFrondMat.userData["shared"] = true;
sharedNetMat.userData["shared"] = true;
for (const g of [
  sharedUnitBox,
  sharedTrunkGeo,
  sharedCrownGeo,
  sharedPalmTrunkGeo,
  sharedFrondGeo,
  sharedRimGeo,
  sharedNetGeo,
  sharedLampPoleGeo,
  sharedLampBulbGeo,
  sharedWaterTankGeo,
]) {
  g.userData["shared"] = true;
}

/**
 * Builds the 3D SVIT campus surroundings directly from editable MapObject site features
 * (grounds/road/court/building/tree). Falls back to buildSvitCampusSite() when none exist yet.
 */
export function buildCampusGrounds(sourceObjects?: MapObject[], canopy?: T.Texture): T.Group {
  const group = new T.Group();
  group.name = "campus-grounds";

  const site =
    sourceObjects?.filter(
      (o) =>
        o.type === "grounds" ||
        o.type === "road" ||
        o.type === "court" ||
        o.type === "building" ||
        o.type === "tree",
    ) ?? [];
  const items = site.length ? site : buildSvitCampusSite("svit-site");

  const mat = (color: string, roughness = 0.86, metalness = 0.04, polyOffset = 0) => {
    const key = `${color}|${roughness}|${metalness}|${polyOffset}`;
    let m = sharedMatCache.get(key);
    if (!m) {
      m = new T.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        ...(polyOffset
          ? { polygonOffset: true, polygonOffsetFactor: polyOffset, polygonOffsetUnits: polyOffset }
          : {}),
      });
      m.userData["shared"] = true;
      sharedMatCache.set(key, m);
    }
    return m;
  };

  const curbMat = mat("#b7bec2", 0.86, 0.04, -1);
  const dashMat = mat("#eef2f5", 0.7, 0.02, -4);
  const walkMat = mat("#d5cfc3", 0.88, 0.03, -2);
  const courtKey = mat("#b35b3c", 0.72, 0.04, -3);
  const lineWhite = mat("#f3f6f8", 0.55, 0.02, -5);
  const steelMat = mat("#2a353d", 0.35, 0.55);
  const glassBoard = sharedGlassBoard;
  const rimOrange = mat("#d9532f", 0.4, 0.4);
  const wallCream = mat("#ede4d3", 0.88);
  const roofSlate = mat("#48535d", 0.82);
  const trunkMat = mat("#63462d", 0.92);

  const unitBox = sharedUnitBox;
  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: T.Material,
    castShadow = false,
    objectId?: string,
  ) => {
    const mesh = new T.Mesh(unitBox, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (objectId) mesh.userData["objectId"] = objectId;
    group.add(mesh);
    return mesh;
  };

  // Place the terrain beneath the authored site layers.
  let minX = -85,
    maxX = 295,
    minZ = -120,
    maxZ = 132;
  for (const o of items) {
    minX = Math.min(minX, o.x - 14);
    maxX = Math.max(maxX, o.x + o.w + 14);
    minZ = Math.min(minZ, o.y - 14);
    maxZ = Math.max(maxZ, o.y + o.h + 14);
  }
  const siteCx = (minX + maxX) / 2;
  const siteCz = (minZ + maxZ) / 2;
  // Large circular outer terrain disc fading seamlessly 360° into horizon fog (zero visible rectangular corners)
  const horizonDisc = new T.Mesh(new T.CircleGeometry(920, 32), mat("#dfd2b6", 0.98));
  horizonDisc.rotation.x = -Math.PI / 2;
  horizonDisc.position.set(siteCx, -0.18, siteCz);
  horizonDisc.receiveShadow = true;
  group.add(horizonDisc);

  const dashes: T.Matrix4[] = [];
  const lampSpots: [number, number][] = [];
  const waterTankSpots: [number, number, number][] = [];
  const pose = new T.Object3D();
  const plantingBeds: MapObject[] = [];
  const edging: T.Matrix4[] = [];
  const leafyTrees: MapObject[] = [];
  const palmTrees: MapObject[] = [];

  for (const o of items) {
    const cx = o.x + o.w / 2;
    const cz = o.y + o.h / 2;

    if (o.type === "grounds") {
      const color = o.color || "#38693b";
      const isPlay = o.category === "playground" || /play\s*ground/i.test(o.name);
      // Play Ground top = -0.03 (below asphalt roads +0.02); lawns/gardens top = +0.04 (above roads)
      addBox(
        o.w,
        0.06,
        o.h,
        cx,
        isPlay ? -0.06 : 0.01,
        cz,
        mat(color, 0.95, 0.02, isPlay ? 1 : -1),
        false,
        o.id,
      );
      if (isPlay) {
        addBox(o.w + 1.6, 0.06, 1.2, cx, -0.042, o.y, walkMat, false, o.id);
        addBox(o.w + 1.6, 0.06, 1.2, cx, -0.042, o.y + o.h, walkMat, false, o.id);
        // Subtle cricket pitch strip + chalk boundary oval on the sandy athletic field
        addBox(22, 0.06, 3.2, cx, -0.04, cz, curbMat, false, o.id);
        addBox(1.8, 0.062, 0.08, cx - 9.2, -0.035, cz, lineWhite, false, o.id);
        addBox(1.8, 0.062, 0.08, cx + 9.2, -0.035, cz, lineWhite, false, o.id);
        const boundR = Math.min(o.w, o.h) * 0.43;
        const oval = new T.Mesh(new T.RingGeometry(boundR - 0.16, boundR + 0.16, 64), lineWhite);
        oval.rotation.x = -Math.PI / 2;
        oval.scale.set((o.w / Math.min(o.w, o.h)) * 0.92, 1, 1);
        oval.position.set(cx, -0.015, cz);
        oval.userData["objectId"] = o.id;
        group.add(oval);
      } else if (o.w > 20 && o.h > 15) {
        // Narrow precast edging on the inside of the path. Leave access gaps at corners.
        const across = o.w > o.h;
        const run = Math.max(o.w,o.h), span = Math.min(o.w,o.h);
        const segments = Math.floor((run-4)/1.2);
        const step = (run-4)/segments;
        for (const side of [-1,1]) for(let i=0;i<segments;i++) {
          const offset = -run/2+2+(i+.5)*step;
          const edge = side*(span/2-.76);
          const x=cx+(across?offset:edge),z=cz+(across?edge:offset);
          pose.position.set(x,.094,z);
          pose.scale.set(across?step-.012:.14,.13,across?.14:step-.012);
          pose.rotation.set(0,0,0);
          pose.updateMatrix();
          edging.push(pose.matrix.clone());
          if (canopy && i%9<6 && !items.some(item=>item.type==="court" &&
            x>item.x-1.7 && x<item.x+item.w+1.7 && z>item.y-1.7 && z<item.y+item.h+1.7)) {
            const w=.85+.16*Math.sin(i*7.1);
            plantingBeds.push({...o,x:x-(across?0:side*.59)-w/2,y:z-(across?side*.59:0)-w/2,w,h:w});
          }
        }
        // Courtyard concrete walkway perimeter (top = +0.052)
        addBox(o.w + 1.4, 0.06, 1.4, cx, 0.022, o.y, walkMat, false, o.id);
        addBox(o.w + 1.4, 0.06, 1.4, cx, 0.022, o.y + o.h, walkMat, false, o.id);
        addBox(1.4, 0.06, o.h + 1.4, o.x, 0.022, cz, walkMat, false, o.id);
        addBox(1.4, 0.06, o.h + 1.4, o.x + o.w, 0.022, cz, walkMat, false, o.id);
      }
    } else if (o.type === "road") {
      // Asphalt road top = +0.02 (cleanly above ground apron -0.14 & Play Ground -0.03)
      const roadMat = mat(o.color || "#2c3742", 0.92, 0.03, -2);
      if (o.points && o.points.length >= 3) {
        const ccw = ensureCCW(o.points.map(([px, py]) => [px, -py] as [number, number]));
        const shape = new T.Shape(ccw.map(([px, py]) => new T.Vector2(px, py)));
        const mesh = new T.Mesh(
          new T.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false }),
          roadMat,
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = -0.04;
        mesh.receiveShadow = true;
        mesh.userData["objectId"] = o.id;
        group.add(mesh);
      } else {
        addBox(o.w, 0.06, o.h, cx, -0.01, cz, roadMat, false, o.id);
        // Dashed lane markings along longer axis (top = +0.038), clear of zebra crosswalk at t=12
        const alongX = o.w >= o.h;
        const len = alongX ? o.w : o.h;
        const hasCrosswalk = len >= 50;
        for (let t = 4; t <= len - 4; t += 6.5) {
          if (hasCrosswalk && Math.abs(t - 12) < 4.2) continue;
          pose.position.set(alongX ? o.x + t : cx, 0.032, alongX ? cz : o.y + t);
          pose.rotation.set(0, 0, 0);
          pose.scale.set(alongX ? 2.6 : 0.22, 0.012, alongX ? 0.22 : 2.6);
          pose.updateMatrix();
          dashes.push(pose.matrix.clone());
        }
        // Subtle campus streetlamps along major avenues
        if (len >= 45) {
          const step = len > 120 ? 32 : 26;
          for (let t = 14; t <= len - 14; t += step) {
            const side = Math.min(o.w, o.h) / 2 + 0.9;
            lampSpots.push([alongX ? o.x + t : cx + side, alongX ? cz + side : o.y + t]);
          }
        }
        // Crisp pedestrian zebra crossing near the start of key avenues
        if (len >= 50) {
          const stripes = 6;
          const span = Math.min(o.w, o.h) - 1.2;
          for (let s = 0; s < stripes; s++) {
            const off = -span / 2 + ((s + 0.5) * span) / stripes;
            pose.position.set(alongX ? o.x + 12 : cx + off, 0.033, alongX ? cz + off : o.y + 12);
            pose.rotation.set(0, 0, 0);
            pose.scale.set(alongX ? 2.4 : 0.52, 0.012, alongX ? 0.52 : 2.4);
            pose.updateMatrix();
            dashes.push(pose.matrix.clone());
          }
        }
      }
    } else if (o.type === "court") {
      const alongX = o.w >= o.h;
      const courtMat = mat(o.color || "#35628e", 0.68, 0.04, -3);
      // Clean stepped court stack: apron +0.064, surface +0.082, keys +0.094, lines +0.106
      addBox(o.w + 2.2, 0.06, o.h + 2.2, cx, 0.034, cz, walkMat, false, o.id);
      addBox(o.w, 0.06, o.h, cx, 0.052, cz, courtMat, false, o.id);
      const len = alongX ? o.w : o.h;
      const wid = alongX ? o.h : o.w;
      const keyL = Math.min(5.8, len * 0.22);
      const keyW = Math.min(4.9, wid * 0.34);
      for (const s of [-1, 1]) {
        const off = s * (len / 2 - keyL / 2);
        addBox(
          alongX ? keyL : keyW,
          0.06,
          alongX ? keyW : keyL,
          alongX ? cx + off : cx,
          0.064,
          alongX ? cz : cz + off,
          courtKey,
          false,
          o.id,
        );
        // Free-throw circle
        const ftOff = s * (len / 2 - keyL);
        const ftRing = new T.Mesh(new T.RingGeometry(1.72, 1.84, 24), lineWhite);
        ftRing.rotation.x = -Math.PI / 2;
        ftRing.position.set(alongX ? cx + ftOff : cx, 0.109, alongX ? cz : cz + ftOff);
        ftRing.userData["objectId"] = o.id;
        group.add(ftRing);
      }
      addBox(o.w, 0.06, 0.12, cx, 0.076, o.y, lineWhite, false, o.id);
      addBox(o.w, 0.06, 0.12, cx, 0.076, o.y + o.h, lineWhite, false, o.id);
      addBox(0.12, 0.06, o.h, o.x, 0.076, cz, lineWhite, false, o.id);
      addBox(0.12, 0.06, o.h, o.x + o.w, 0.076, cz, lineWhite, false, o.id);
      addBox(alongX ? 0.12 : o.w, 0.06, alongX ? o.h : 0.12, cx, 0.076, cz, lineWhite, false, o.id);

      const rMid = Math.min(1.8, wid * 0.12);
      const centerRing = new T.Mesh(new T.RingGeometry(rMid - 0.08, rMid + 0.04, 32), lineWhite);
      centerRing.rotation.x = -Math.PI / 2;
      centerRing.position.set(cx, 0.11, cz);
      centerRing.userData["objectId"] = o.id;
      group.add(centerRing);

      const arcR = Math.min(6.7, wid * 0.44);
      const arcGeo = new T.RingGeometry(arcR - 0.06, arcR + 0.06, 32, 1, 0, Math.PI);
      for (const s of [-1, 1]) {
        const arc = new T.Mesh(arcGeo, lineWhite);
        arc.rotation.x = -Math.PI / 2;
        arc.rotation.z = alongX ? (s > 0 ? Math.PI / 2 : -Math.PI / 2) : s > 0 ? Math.PI : 0;
        const off = s * (len / 2 - Math.min(1.575, len * 0.06));
        arc.position.set(alongX ? cx + off : cx, 0.11, alongX ? cz : cz + off);
        arc.userData["objectId"] = o.id;
        group.add(arc);
      }

      for (const s of [-1, 1]) {
        const pOff = s * (len / 2 + 0.85);
        const px = alongX ? cx + pOff : cx;
        const pz = alongX ? cz : cz + pOff;
        const bx = alongX ? px - s * 1.72 : px;
        const bz = alongX ? pz : pz - s * 1.72;
        const rx = alongX ? px - s * 1.98 : px;
        const rz = alongX ? pz : pz - s * 1.98;
        addBox(0.22, 3.65, 0.22, px, 1.825, pz, steelMat, true, o.id);
        addBox(
          alongX ? 1.75 : 0.18,
          0.18,
          alongX ? 0.18 : 1.75,
          alongX ? px - s * 0.85 : px,
          3.45,
          alongX ? pz : pz - s * 0.85,
          steelMat,
          true,
          o.id,
        );
        addBox(
          alongX ? 0.06 : 1.8,
          1.05,
          alongX ? 1.8 : 0.06,
          bx,
          3.52,
          bz,
          glassBoard,
          false,
          o.id,
        );
        addBox(
          alongX ? 0.08 : 1.84,
          0.06,
          alongX ? 1.84 : 0.08,
          bx,
          3.0,
          bz,
          steelMat,
          false,
          o.id,
        );
        addBox(
          alongX ? 0.08 : 1.84,
          0.06,
          alongX ? 1.84 : 0.08,
          bx,
          4.04,
          bz,
          steelMat,
          false,
          o.id,
        );
        // White shooter's square on backboard
        addBox(
          alongX ? 0.075 : 0.56,
          0.42,
          alongX ? 0.56 : 0.075,
          bx,
          3.3,
          bz,
          lineWhite,
          false,
          o.id,
        );
        const rim = new T.Mesh(sharedRimGeo, rimOrange);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(rx, 3.05, rz);
        rim.userData["objectId"] = o.id;
        group.add(rim);
        const net = new T.Mesh(sharedNetGeo, sharedNetMat);
        net.position.set(rx, 2.83, rz);
        net.userData["objectId"] = o.id;
        group.add(net);
      }
      // Corner court lamps
      lampSpots.push([o.x - 1.2, o.y - 1.2], [o.x + o.w + 1.2, o.y + o.h + 1.2]);
    } else if (o.type === "building") {
      const isSvitStyle = o.category === "svit" || /\bsvfc\b|civil\s*\/\s*mech/i.test(o.name);
      if (isSvitStyle) {
        const storeyH = 3.8;
        const h = o.blockHeight ?? storeyH * 3;
        const floors = Math.max(1, Math.round(h / storeyH));
        const actualH = floors * storeyH;
        const wallColor = o.color || "#f3e4c9";
        const winBatches = new Map<string, T.Matrix4[]>();
        const pushWin = (
          color: string,
          px: number,
          py: number,
          pz: number,
          angle: number,
          bw: number,
          bh: number,
          bd: number,
        ) => {
          pose.position.set(px, py, pz);
          pose.rotation.set(0, angle, 0);
          pose.scale.set(bw, bh, bd);
          pose.updateMatrix();
          let list = winBatches.get(color);
          if (!list) {
            list = [];
            winBatches.set(color, list);
          }
          list.push(pose.matrix.clone());
        };

        // Solid warm cream masonry core matching the main SVIT college
        addBox(o.w, actualH, o.h, cx, actualH / 2, cz, mat(wallColor, 0.86, 0.02), true, o.id);
        // Terracotta ground plinth & inter-floor cornice bands (exact SVIT palette)
        addBox(o.w + 0.16, 0.42, o.h + 0.16, cx, 0.21, cz, mat("#ae6839", 0.72, 0.05), false, o.id);
        for (let lv = 1; lv < floors; lv++) {
          addBox(
            o.w + 0.22,
            0.26,
            o.h + 0.22,
            cx,
            lv * storeyH,
            cz,
            mat("#d99b58", 0.72, 0.05),
            false,
            o.id,
          );
        }
        // Roof slab + parapet wall + coping strip
        addBox(
          o.w + 0.3,
          0.25,
          o.h + 0.3,
          cx,
          actualH + 0.125,
          cz,
          mat("#e6dfce", 0.85, 0.03),
          true,
          o.id,
        );
        addBox(
          o.w + 0.2,
          0.9,
          0.22,
          cx,
          actualH + 0.7,
          o.y,
          mat(wallColor, 0.86, 0.02),
          false,
          o.id,
        );
        addBox(
          o.w + 0.2,
          0.9,
          0.22,
          cx,
          actualH + 0.7,
          o.y + o.h,
          mat(wallColor, 0.86, 0.02),
          false,
          o.id,
        );
        addBox(
          0.22,
          0.9,
          o.h + 0.2,
          o.x,
          actualH + 0.7,
          cz,
          mat(wallColor, 0.86, 0.02),
          false,
          o.id,
        );
        addBox(
          0.22,
          0.9,
          o.h + 0.2,
          o.x + o.w,
          actualH + 0.7,
          cz,
          mat(wallColor, 0.86, 0.02),
          false,
          o.id,
        );
        addBox(
          o.w + 0.34,
          0.1,
          0.3,
          cx,
          actualH + 1.18,
          o.y,
          mat("#d99b58", 0.72, 0.05),
          false,
          o.id,
        );
        addBox(
          o.w + 0.34,
          0.1,
          0.3,
          cx,
          actualH + 1.18,
          o.y + o.h,
          mat("#d99b58", 0.72, 0.05),
          false,
          o.id,
        );
        addBox(
          0.3,
          0.1,
          o.h + 0.34,
          o.x,
          actualH + 1.18,
          cz,
          mat("#d99b58", 0.72, 0.05),
          false,
          o.id,
        );
        addBox(
          0.3,
          0.1,
          o.h + 0.34,
          o.x + o.w,
          actualH + 1.18,
          cz,
          mat("#d99b58", 0.72, 0.05),
          false,
          o.id,
        );

        // Modular SVIT window bays (aluminum frames, mullions, transoms, tinted glass, chajjas & pilasters) on all 4 sides
        const sides: [number, number, number, number][] = [
          [o.x, o.y, o.x + o.w, o.y],
          [o.x + o.w, o.y, o.x + o.w, o.y + o.h],
          [o.x + o.w, o.y + o.h, o.x, o.y + o.h],
          [o.x, o.y + o.h, o.x, o.y],
        ];
        for (const [x1, z1, x2, z2] of sides) {
          const dx = x2 - x1,
            dz = z2 - z1;
          const length = Math.hypot(dx, dz);
          const angle = -Math.atan2(dz, dx);
          const ux = dx / length,
            uz = dz / length;
          // Outward normal for clockwise winding in (x, z)
          const nx = uz,
            nz = -ux;
          const bays = Math.max(1, Math.round(length / 5.5));
          const bay = length / bays;
          const winW = Math.min(2.2, bay * 0.52);
          const sillY = 1.05,
            lintelY = 2.65,
            winH = lintelY - sillY;

          for (let lv = 0; lv < floors; lv++) {
            const by = lv * storeyH;
            for (let j = 0; j < bays; j++) {
              const dist = (j + 0.5) * bay;
              const mx = x1 + ux * dist,
                mz = z1 + uz * dist;
              // Sill, lintel & sunshade chajja projecting outward
              pushWin(
                "#c99c66",
                mx + nx * 0.06,
                by + sillY - 0.04,
                mz + nz * 0.06,
                angle,
                winW + 0.26,
                0.09,
                0.16,
              );
              pushWin(
                "#dfd2b8",
                mx + nx * 0.05,
                by + lintelY + 0.06,
                mz + nz * 0.05,
                angle,
                winW + 0.22,
                0.12,
                0.14,
              );
              pushWin(
                "#d99b58",
                mx + nx * 0.21,
                by + lintelY + 0.14,
                mz + nz * 0.21,
                angle,
                winW + 0.36,
                0.07,
                0.42,
              );
              // Glass pane slightly outside wall face
              pushWin(
                "#4d8296",
                mx + nx * 0.04,
                by + (sillY + lintelY) / 2,
                mz + nz * 0.04,
                angle,
                Math.max(0.05, winW - 0.09),
                winH - 0.08,
                0.04,
              );
              // Aluminum outer jambs, center mullion & transom bar
              const jOff = winW / 2 - 0.035;
              pushWin(
                "#a5ab9e",
                mx - ux * jOff + nx * 0.06,
                by + (sillY + lintelY) / 2,
                mz - uz * jOff + nz * 0.06,
                angle,
                0.07,
                winH,
                0.07,
              );
              pushWin(
                "#a5ab9e",
                mx + ux * jOff + nx * 0.06,
                by + (sillY + lintelY) / 2,
                mz + uz * jOff + nz * 0.06,
                angle,
                0.07,
                winH,
                0.07,
              );
              pushWin(
                "#a5ab9e",
                mx + nx * 0.06,
                by + (sillY + lintelY) / 2,
                mz + nz * 0.06,
                angle,
                0.055,
                winH,
                0.07,
              );
              pushWin(
                "#a5ab9e",
                mx + nx * 0.06,
                by + sillY + winH * 0.68,
                mz + nz * 0.06,
                angle,
                winW,
                0.05,
                0.07,
              );
              // Vertical pilaster column between bays
              const px = x1 + ux * (j * bay),
                pz = z1 + uz * (j * bay);
              pushWin(
                "#e1ae76",
                px + nx * 0.06,
                by + storeyH / 2,
                pz + nz * 0.06,
                angle,
                0.28,
                storeyH,
                0.14,
              );
            }
          }
        }

        for (const [color, matrices] of winBatches) {
          const isGlass = color === "#4d8296";
          const m = isGlass
            ? mat(color, 0.14, 0.25, -2)
            : mat(color, color === "#a5ab9e" ? 0.34 : 0.74, color === "#a5ab9e" ? 0.6 : 0.04, -1);
          const inst = new T.InstancedMesh(unitBox, m, matrices.length);
          for (let i = 0; i < matrices.length; i++) inst.setMatrixAt(i, matrices[i]);
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingSphere();
          inst.receiveShadow = true;
          inst.userData["objectId"] = o.id;
          group.add(inst);
        }
      } else {
        const h = o.blockHeight ?? 7.5;
        const storeys = Math.max(1, Math.round(h / 3.4));
        const actualStoreyH = h / storeys;
        const wallMat = mat(o.color || "#7f2c4a", 0.84);
        addBox(o.w, h, o.h, cx, h / 2, cz, wallMat, true, o.id);
        // Plinth & horizontal cornice floor bands
        addBox(o.w + 0.24, 0.36, o.h + 0.24, cx, 0.18, cz, mat("#8c877d", 0.88), false, o.id);
        for (let lv = 1; lv < storeys; lv++) {
          addBox(o.w + 0.28, 0.22, o.h + 0.28, cx, lv * actualStoreyH, cz, wallCream, false, o.id);
        }
        // Roof slab + parapet + coping
        addBox(o.w + 0.5, 0.35, o.h + 0.5, cx, h + 0.175, cz, roofSlate, true, o.id);
        addBox(o.w + 0.3, 0.65, 0.25, cx, h + 0.6, o.y, wallCream, false, o.id);
        addBox(o.w + 0.3, 0.65, 0.25, cx, h + 0.6, o.y + o.h, wallCream, false, o.id);
        addBox(0.25, 0.65, o.h + 0.3, o.x, h + 0.6, cz, wallCream, false, o.id);
        addBox(0.25, 0.65, o.h + 0.3, o.x + o.w, h + 0.6, cz, wallCream, false, o.id);

        // Instanced window bays & frames on all 4 sides
        const bGlass: T.Matrix4[] = [];
        const bFrames: T.Matrix4[] = [];
        const bShades: T.Matrix4[] = [];
        const sides: [number, number, number, number][] = [
          [o.x, o.y, o.x + o.w, o.y],
          [o.x + o.w, o.y, o.x + o.w, o.y + o.h],
          [o.x + o.w, o.y + o.h, o.x, o.y + o.h],
          [o.x, o.y + o.h, o.x, o.y],
        ];
        for (const [x1, z1, x2, z2] of sides) {
          const dx = x2 - x1;
          const dz = z2 - z1;
          const length = Math.hypot(dx, dz);
          const angle = -Math.atan2(dz, dx);
          const ux = dx / length;
          const uz = dz / length;
          const nx = uz;
          const nz = -ux;
          const bays = Math.max(1, Math.round(length / 4.8));
          const bay = length / bays;
          const winW = Math.min(1.9, bay * 0.48);
          const winH = Math.min(1.35, actualStoreyH * 0.46);
          for (let lv = 0; lv < storeys; lv++) {
            const wy = lv * actualStoreyH + actualStoreyH * 0.54;
            for (let j = 0; j < bays; j++) {
              const d = (j + 0.5) * bay;
              const mx = x1 + ux * d;
              const mz = z1 + uz * d;
              pose.position.set(mx + nx * 0.045, wy, mz + nz * 0.045);
              pose.rotation.set(0, angle, 0);
              pose.scale.set(winW, winH, 0.05);
              pose.updateMatrix();
              bGlass.push(pose.matrix.clone());

              pose.position.set(mx + nx * 0.06, wy - winH / 2 - 0.04, mz + nz * 0.06);
              pose.scale.set(winW + 0.22, 0.08, 0.16);
              pose.updateMatrix();
              bFrames.push(pose.matrix.clone());

              pose.position.set(mx + nx * 0.18, wy + winH / 2 + 0.08, mz + nz * 0.18);
              pose.scale.set(winW + 0.34, 0.08, 0.38);
              pose.updateMatrix();
              bShades.push(pose.matrix.clone());
            }
          }
        }
        if (bGlass.length) {
          const gInst = new T.InstancedMesh(unitBox, mat("#3b667c", 0.14, 0.28, -2), bGlass.length);
          bGlass.forEach((m, i) => gInst.setMatrixAt(i, m));
          gInst.instanceMatrix.needsUpdate = true;
          gInst.computeBoundingSphere();
          gInst.userData["objectId"] = o.id;
          gInst.userData["isWindowGlass"] = true;
          group.add(gInst);
        }
        if (bFrames.length) {
          const fInst = new T.InstancedMesh(unitBox, wallCream, bFrames.length);
          bFrames.forEach((m, i) => fInst.setMatrixAt(i, m));
          fInst.instanceMatrix.needsUpdate = true;
          fInst.computeBoundingSphere();
          fInst.userData["objectId"] = o.id;
          group.add(fInst);
        }
        if (bShades.length) {
          const sInst = new T.InstancedMesh(unitBox, mat("#d9cbb0", 0.8), bShades.length);
          bShades.forEach((m, i) => sInst.setMatrixAt(i, m));
          sInst.instanceMatrix.needsUpdate = true;
          sInst.computeBoundingSphere();
          sInst.userData["objectId"] = o.id;
          group.add(sInst);
        }
        // Subtle rooftop stair mumty & water tanks on taller hostels
        if (storeys >= 2 && Math.min(o.w, o.h) >= 10) {
          addBox(4.2, 2.3, 3.8, o.x + o.w * 0.22, h + 1.4, o.y + o.h * 0.28, wallCream, true, o.id);
          addBox(
            4.6,
            0.22,
            4.2,
            o.x + o.w * 0.22,
            h + 2.66,
            o.y + o.h * 0.28,
            roofSlate,
            true,
            o.id,
          );
          waterTankSpots.push([o.x + o.w * 0.72, h + 1.18, o.y + o.h * 0.35]);
          if (o.w >= 30) waterTankSpots.push([o.x + o.w * 0.8, h + 1.18, o.y + o.h * 0.35]);
        }
      }
    } else if (o.type === "tree") {
      if (o.category === "palm" || /palm/i.test(o.name)) palmTrees.push(o);
      else leafyTrees.push(o);
    }
  }

  if (edging.length) {
    const curbs=new T.InstancedMesh(sharedUnitBox, mat("#8c877d"),edging.length);
    edging.forEach((matrix,i)=>curbs.setMatrixAt(i,matrix));
    curbs.castShadow = curbs.receiveShadow = true;
    group.add(curbs);
  }
  if (dashes.length) {
    const dashMesh = new T.InstancedMesh(unitBox, dashMat, dashes.length);
    dashes.forEach((m, i) => dashMesh.setMatrixAt(i, m));
    dashMesh.instanceMatrix.needsUpdate = true;
    dashMesh.computeBoundingSphere();
    dashMesh.receiveShadow = true;
    group.add(dashMesh);
  }

  if (waterTankSpots.length) {
    const tankMat = mat("#2d5f8a", 0.48, 0.08);
    const tanks = new T.InstancedMesh(sharedWaterTankGeo, tankMat, waterTankSpots.length);
    waterTankSpots.forEach(([x, y, z], i) => {
      pose.position.set(x, y, z);
      pose.rotation.set(0, 0, 0);
      pose.scale.set(1, 1, 1);
      pose.updateMatrix();
      tanks.setMatrixAt(i, pose.matrix);
    });
    tanks.instanceMatrix.needsUpdate = true;
    tanks.computeBoundingSphere();
    tanks.castShadow = false;
    tanks.receiveShadow = true;
    group.add(tanks);
  }

  if (lampSpots.length) {
    const poles = new T.InstancedMesh(sharedLampPoleGeo, steelMat, lampSpots.length);
    const bulbMat = new T.MeshStandardMaterial({
      color: "#fff4d6",
      emissive: "#ffcb77",
      emissiveIntensity: 0.2,
      roughness: 0.25,
      metalness: 0.05,
    });
    const bulbs = new T.InstancedMesh(sharedLampBulbGeo, bulbMat, lampSpots.length);
    bulbs.userData["isLampBulb"] = true;
    lampSpots.forEach(([lx, lz], i) => {
      pose.position.set(lx, 2.2, lz);
      pose.rotation.set(0, 0, 0);
      pose.scale.set(1, 1, 1);
      pose.updateMatrix();
      poles.setMatrixAt(i, pose.matrix);
      pose.position.set(lx, 4.5, lz);
      pose.scale.set(1, 1, 1);
      pose.updateMatrix();
      bulbs.setMatrixAt(i, pose.matrix);
    });
    poles.instanceMatrix.needsUpdate = bulbs.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    poles.castShadow = false;
    group.add(poles, bulbs);
  }

  if (canopy) {
    addTrees(group, [...leafyTrees,...plantingBeds], canopy);
    addHorizon(group, items, canopy);
  } else if (leafyTrees.length) {
    const trunks = new T.InstancedMesh(sharedTrunkGeo, trunkMat, leafyTrees.length);
    const crowns = new T.InstancedMesh(sharedCrownGeo, sharedLeafMat, leafyTrees.length * 3);
    const shadesDark = [new T.Color("#2b4f2e"), new T.Color("#315734"), new T.Color("#35522f")];
    const shadesMid = [new T.Color("#3d683b"), new T.Color("#436f40"), new T.Color("#4b723f")];
    const shadesLight = [new T.Color("#527e46"), new T.Color("#5c874b"), new T.Color("#638b4e")];

    leafyTrees.forEach((t, i) => {
      const tx = t.x + t.w / 2;
      const tz = t.y + t.h / 2;
      const jitter = ((i * 73) % 13) / 13;
      const sc = Math.max(0.5, Math.min(2.6, Math.min(t.w, t.h) / 3.8)) * (0.9 + jitter * 0.24);
      const trunkH = 4.65 * sc;
      const yaw = (i * 1.73) % (Math.PI * 2);

      pose.position.set(tx, trunkH / 2, tz);
      pose.rotation.set(0.03 * (jitter - 0.5), yaw, 0.03 * (i % 2 ? 1 : -1));
      pose.scale.set(sc, trunkH, sc);
      pose.updateMatrix();
      trunks.setMatrixAt(i, pose.matrix);

      const base = i * 3;
      pose.position.set(tx, trunkH + 1.1 * sc, tz);
      pose.rotation.set(0, yaw, 0);
      pose.scale.set(1.65 * sc, 1.32 * sc, 1.65 * sc);
      pose.updateMatrix();
      crowns.setMatrixAt(base, pose.matrix);
      crowns.setColorAt(base, shadesDark[i % shadesDark.length]);

      pose.position.set(
        tx + Math.cos(yaw) * 0.62 * sc,
        trunkH + 1.62 * sc,
        tz + Math.sin(yaw) * 0.45 * sc,
      );
      pose.scale.set(1.26 * sc, 1.1 * sc, 1.24 * sc);
      pose.updateMatrix();
      crowns.setMatrixAt(base + 1, pose.matrix);
      crowns.setColorAt(base + 1, shadesMid[(i + 1) % shadesMid.length]);

      pose.position.set(
        tx - Math.cos(yaw + 0.6) * 0.5 * sc,
        trunkH + 1.88 * sc,
        tz - Math.sin(yaw + 0.6) * 0.46 * sc,
      );
      pose.scale.set(1.06 * sc, 0.96 * sc, 1.04 * sc);
      pose.updateMatrix();
      crowns.setMatrixAt(base + 2, pose.matrix);
      crowns.setColorAt(base + 2, shadesLight[(i + 2) % shadesLight.length]);
    });
    const leafyIds = leafyTrees.map((t) => t.id);
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    trunks.castShadow = false;
    crowns.castShadow = true;
    trunks.receiveShadow = crowns.receiveShadow = true;
    trunks.userData["objectIds"] = leafyIds;
    crowns.userData["objectIds"] = leafyIds;
    crowns.userData["isFoliage"] = true;
    group.add(trunks, crowns);
  }

  if (palmTrees.length) {
    const frondCount = 13;
    const palmTrunks = new T.InstancedMesh(sharedPalmTrunkGeo, trunkMat, palmTrees.length);
    const fronds = new T.InstancedMesh(
      sharedFrondGeo,
      sharedFrondMat,
      palmTrees.length * frondCount,
    );
    const palmShades = [new T.Color("#3f7c3c"), new T.Color("#4f9142"), new T.Color("#63a34a")];
    let fIdx = 0;

    palmTrees.forEach((p, i) => {
      const px = p.x + p.w / 2;
      const pz = p.y + p.h / 2;
      const sc = Math.max(0.55, Math.min(2.2, Math.min(p.w, p.h) / 4.4));
      const tiltX = 0.07 * ((i % 3) - 1);
      const tiltZ = 0.06 * (i % 2 ? 1 : -1);
      const trunkScale = sc * 1.22;
      pose.position.set(px, 3.15 * trunkScale, pz);
      pose.rotation.set(tiltX, i * 1.1, tiltZ);
      pose.scale.set(sc, trunkScale, sc);
      pose.updateMatrix();
      palmTrunks.setMatrixAt(i, pose.matrix);

      // Crown top offset matching tilted trunk tip
      const tip = new T.Vector3(0,3.13,0).applyMatrix4(pose.matrix);
      const {x:crownX, y:crownY, z:crownZ} = tip;
      for (let f = 0; f < frondCount; f++) {
        const yaw = (f / frondCount) * Math.PI * 2 + i * 0.7;
        const pitch = f % 2 === 0 ? -0.18 : 0.08;
        pose.position.set(crownX, crownY, crownZ);
        pose.rotation.set(pitch, yaw, 0, "YXZ");
        pose.scale.set(sc * (0.92 + (f % 3) * 0.1), sc, sc * (0.88 + (f % 2) * 0.18));
        pose.updateMatrix();
        fronds.setMatrixAt(fIdx, pose.matrix);
        fronds.setColorAt(fIdx++, palmShades[(f + i) % palmShades.length]);
      }
    });
    const palmIds = palmTrees.map((p) => p.id);
    palmTrunks.userData["objectIds"] = palmIds;
    fronds.userData["objectIds"] = palmIds;
    fronds.userData["isFoliage"] = true;
    palmTrunks.instanceMatrix.needsUpdate = true;
    fronds.instanceMatrix.needsUpdate = true;
    if (fronds.instanceColor) fronds.instanceColor.needsUpdate = true;
    palmTrunks.computeBoundingSphere();
    fronds.computeBoundingSphere();
    palmTrunks.castShadow = fronds.castShadow = true;
    fronds.receiveShadow = true;
    group.add(palmTrunks, fronds);
  }

  return group;
}
