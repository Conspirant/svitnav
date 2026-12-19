import * as T from "three";
import type { MapObject } from "@/lib/map/types";

const r2 = (v: number) => +v.toFixed(2);

/**
 * Generates the exact SVIT campus layout outside the untouched 110.65 x 110.65 m
 * L-shaped college building (BLOCK U + BLOCK V + BLOCK A), calibrated directly from
 * the real SVIT CAMPUS LAYOUT signboard (compass: N = +X, S = -X, E = +Y, W = -Y).
 * Every returned element is a real editable MapObject (grounds/road/court/building/tree/label).
 */
export function buildSvitCampusSite(floorId: string): MapObject[] {
  const out: MapObject[] = [];
  let seq = 0;
  const add = (
    type: MapObject["type"],
    name: string,
    x: number,
    y: number,
    w: number,
    h: number,
    extra: Partial<MapObject> = {},
  ) => {
    out.push({
      id: `site-${++seq}`,
      floorId,
      type,
      name,
      x: r2(x),
      y: r2(y),
      w: r2(w),
      h: r2(h),
      ...extra,
    });
  };

  // --- Asphalt road loop matching the signboard blue road (zero overlap inside L-shape) ---
  // 1. South Courtyard Road (passes right in front of East Gate & below Block U)
  add("road", "South Courtyard Road", 35.5, 49.5, 8.8, 61.2, { color: "#2c3742" });

  // 2. Main Entrance Junction (diagonal bevel wrapping Block V corner)
  const jPts: [number, number][] = [
    [35.5, 49.5],
    [49.8, 35.4],
    [52.0, 35.4],
    [52.0, 44.8],
    [44.3, 44.8],
    [44.3, 50.0],
    [35.5, 50.0],
  ];
  add("road", "Main Entrance Junction", 35.5, 35.4, 16.5, 14.6, {
    color: "#2c3742",
    points: jPts,
  });

  // 3. Block A Avenue (runs beside Block A inner face from bevel to North Cross Road)
  add("road", "Block A Avenue", 52.0, 35.4, 59.6, 9.4, { color: "#2c3742" });

  // 4. North Cross Road (runs straight across North Gate edge of Block A)
  add("road", "North Cross Road", 111.6, -1.0, 15.0, 74.5, { color: "#2c3742" });

  // 5. East Main Avenue (long straight road past Civil/Mech Lab, Canteen, Play Ground & Girls Hostel & Mess)
  add("road", "East Main Avenue", 44.3, 73.5, 239.2, 8.8, { color: "#2c3742" });

  // --- Green lawn quad, strips & sandy Play Ground ---
  add("grounds", "Courtyard Lawn", 45.6, 46.0, 64.6, 26.2, { color: "#38693b" });
  add("grounds", "Lab Garden Strip", 46.5, 85.8, 76.5, 7.4, { color: "#38693b" });
  add("grounds", "Play Ground", 130.0, -25.0, 112.0, 96.0, {
    color: "#d8b66f",
    category: "playground",
  });
  add("grounds", "Hostel Garden Strip 1", -1.5, -34.0, 38.0, 4.2, { color: "#38693b" });
  add("grounds", "Hostel Garden Strip 2", -1.5, -42.5, 38.0, 4.2, { color: "#38693b" });

  // --- Regulation Basketball Court (28 x 15 m, long axis N-S inside north half of Courtyard Lawn) ---
  add("court", "Basketball Court", 80.0, 51.6, 28.0, 15.0, {
    color: "#2d547a",
    category: "basketball",
  });

  // --- Surrounding Campus Buildings (exact signboard positions & solid heights) ---
  // Ground = Civil / Mech Lab; Floors 1 & 2 = SVFC Block (3 storeys matching SVIT exterior).
  add("building", "Civil / Mech Lab · SVFC Block", 46.5, 94.2, 78.0, 20.6, {
    color: "#f3e4c9",
    blockHeight: 11.4,
    category: "svit",
  });
  add("building", "Canteen", 148.5, 93.0, 29.5, 18.5, {
    color: "#2b4a66",
    blockHeight: 4.4,
  });
  add("building", "Girls Hostel & Mess", 245.5, 36.0, 37.5, 35.0, {
    color: "#7f2c4a",
    blockHeight: 9.2,
  });
  add("building", "Hostel Annex", 247.5, -25.0, 34.0, 12.0, {
    color: "#6b3c8a",
    blockHeight: 9.2,
  });
  add("building", "Girls Hostel", -26.0, -60.0, 18.2, 30.5, {
    color: "#2b4a66",
    blockHeight: 9.5,
  });
  add("building", "Boys Hostel", -57.5, -102.5, 53.0, 35.0, {
    color: "#6b3c8a",
    blockHeight: 11.4,
  });

  // --- Perimeter leafy trees strictly along signboard green borders ---
  const addTree = (x: number, y: number, palm = false, size?: number) => {
    const d = size ?? (palm ? 4.4 : 3.8);
    add("tree", palm ? "Palm Tree" : "Tree", x - d / 2, y - d / 2, d, d, {
      color: palm ? "#4d8a42" : "#386f38",
      category: palm ? "palm" : "leafy",
    });
  };

  // South outer fence behind Block U & Block V (x = -5.5)
  for (let y = -22; y <= 116; y += 11.5) addTree(-5.5, y);
  // East outer fence behind Block U & Civil/Mech Lab (y = 119.5)
  for (let x = 6; x <= 122; x += 12.5) addTree(x, 119.5);
  // Around Canteen outer edge
  for (let x = 148; x <= 182; x += 11.5) addTree(x, 115.5);
  // West outer fence beside Block A (y = -5.5, gap around West Gate at x=36..41)
  for (let x = 48; x <= 108; x += 12) addTree(x, -5.5);
  // Play Ground perimeter
  for (let x = 132; x <= 240; x += 13.5) {
    addTree(x, 71.5);
    addTree(x, -28.0);
  }
  for (let y = -18; y <= 62; y += 14) addTree(243.5, y);
  // East Main Avenue edge between courtyard & Play Ground
  for (let x = 52; x <= 122; x += 14) addTree(x, 84.0);
  // Hostel compound perimeter (top-right wing on signboard = negative X, negative Y)
  for (let y = -108; y <= -30; y += 13) addTree(-72.0, y);
  for (let x = -60; x <= 44; x += 13) addTree(x, -108.0);
  for (let y = -98; y <= -32; y += 13.2) addTree(50.0, y);
  // Girls Hostel inner edge
  for (let x = -22; x <= -10; x += 12) addTree(x, -26.5);

  // Full continuous border of leafy trees around Courtyard Lawn (mid green yard containing Basketball Court)
  // South border (x = 47.0)
  for (const y of [47.6, 53.8, 60.0, 66.2, 70.6]) addTree(47.0, y, false, 3.1);
  // West & East borders (y = 47.5 & y = 70.7, keeping >=2.5 m clear of Basketball Court sidelines y=51.6..66.6)
  for (let x = 53.2; x <= 108.6; x += 6.15) {
    addTree(x, 47.5, false, 3.1);
    addTree(x, 70.7, false, 3.1);
  }
  // North border (x = 108.9, clear of hoop & glass backboard at y=58..60)
  for (const y of [52.8, 65.4]) addTree(108.9, y, false, 3.1);

  // Palm grove (2 rows x 5 palms) between Girls Hostel & Mess and Hostel Annex
  for (const px of [253, 271]) {
    for (const py of [-6, 4, 14, 24, 31]) addTree(px, py, true);
  }

  return out;
}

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

// Module-level shared GPU resources so editing/deleting a site object rebuilds in a few ms with zero shader recompiles.
const sharedMatCache = new Map<string, T.MeshStandardMaterial>();
const sharedGlassBoard = new T.MeshPhysicalMaterial({
  color: "#c8e6ef",
  transparent: true,
  opacity: 0.62,
  roughness: 0.12,
  metalness: 0.1,
});
sharedGlassBoard.userData["shared"] = true;
const sharedUnitBox = new T.BoxGeometry(1, 1, 1);
const sharedTrunkGeo = new T.CylinderGeometry(0.18, 0.3, 1, 7);
const sharedCrownGeo = new T.IcosahedronGeometry(1, 1);
const sharedPalmTrunkGeo = new T.CylinderGeometry(0.11, 0.2, 6.2, 6);
const sharedFrondGeo = new T.ConeGeometry(2.2, 1.3, 6);
const sharedRimGeo = new T.TorusGeometry(0.23, 0.028, 10, 20);
for (const g of [sharedUnitBox, sharedTrunkGeo, sharedCrownGeo, sharedPalmTrunkGeo, sharedFrondGeo, sharedRimGeo]) {
  g.userData["shared"] = true;
}

/**
 * Builds the 3D SVIT campus surroundings directly from editable MapObject site features
 * (grounds/road/court/building/tree). Falls back to buildSvitCampusSite() when none exist yet.
 */
export function buildCampusGrounds(sourceObjects?: MapObject[]): T.Group {
  const group = new T.Group();
  group.name = "campus-grounds";

  const site =
    sourceObjects?.filter((o) =>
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
        ...(polyOffset ? { polygonOffset: true, polygonOffsetFactor: polyOffset, polygonOffsetUnits: polyOffset } : {}),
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
  const leafDark = mat("#2f6331", 0.9);
  const leafMid = mat("#437f3e", 0.88);
  const leafLight = mat("#609a4b", 0.86);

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

  // Ambient sandy base apron cleanly below all site layers (top = -0.14)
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
  addBox(maxX - minX, 0.08, maxZ - minZ, (minX + maxX) / 2, -0.18, (minZ + maxZ) / 2, mat("#e3c17a", 0.96));

  const dashes: T.Matrix4[] = [];
  const pose = new T.Object3D();
  const leafyTrees: MapObject[] = [];
  const palmTrees: MapObject[] = [];

  for (const o of items) {
    const cx = o.x + o.w / 2;
    const cz = o.y + o.h / 2;

    if (o.type === "grounds") {
      const color = o.color || "#38693b";
      const isPlay = o.category === "playground" || /play\s*ground/i.test(o.name);
      // Play Ground top = -0.03 (below asphalt roads +0.02); lawns/gardens top = +0.04 (above roads)
      addBox(o.w, 0.06, o.h, cx, isPlay ? -0.06 : 0.01, cz, mat(color, 0.95, 0.02, isPlay ? 1 : -1), false, o.id);
      if (isPlay) {
        addBox(o.w + 1.6, 0.06, 1.2, cx, -0.042, o.y, walkMat, false, o.id);
        addBox(o.w + 1.6, 0.06, 1.2, cx, -0.042, o.y + o.h, walkMat, false, o.id);
        addBox(22, 0.06, 3.2, cx, -0.042, cz, curbMat, false, o.id);
      } else if (o.w > 20 && o.h > 15) {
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
        const mesh = new T.Mesh(new T.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false }), roadMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = -0.04;
        mesh.receiveShadow = true;
        mesh.userData["objectId"] = o.id;
        group.add(mesh);
      } else {
        addBox(o.w, 0.06, o.h, cx, -0.01, cz, roadMat, false, o.id);
        // Dashed lane markings along longer axis (top = +0.038)
        const alongX = o.w >= o.h;
        const len = alongX ? o.w : o.h;
        for (let t = 4; t <= len - 4; t += 6.5) {
          pose.position.set(alongX ? o.x + t : cx, 0.032, alongX ? cz : o.y + t);
          pose.rotation.set(0, 0, 0);
          pose.scale.set(alongX ? 2.6 : 0.22, 0.012, alongX ? 0.22 : 2.6);
          pose.updateMatrix();
          dashes.push(pose.matrix.clone());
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
        addBox(alongX ? keyL : keyW, 0.06, alongX ? keyW : keyL, alongX ? cx + off : cx, 0.064, alongX ? cz : cz + off, courtKey, false, o.id);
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
        addBox(alongX ? 1.75 : 0.18, 0.18, alongX ? 0.18 : 1.75, alongX ? px - s * 0.85 : px, 3.45, alongX ? pz : pz - s * 0.85, steelMat, true, o.id);
        addBox(alongX ? 0.06 : 1.8, 1.05, alongX ? 1.8 : 0.06, bx, 3.52, bz, glassBoard, false, o.id);
        addBox(alongX ? 0.08 : 1.84, 0.06, alongX ? 1.84 : 0.08, bx, 3.0, bz, steelMat, false, o.id);
        addBox(alongX ? 0.08 : 1.84, 0.06, alongX ? 1.84 : 0.08, bx, 4.04, bz, steelMat, false, o.id);
        const rim = new T.Mesh(sharedRimGeo, rimOrange);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(rx, 3.05, rz);
        rim.userData["objectId"] = o.id;
        group.add(rim);
      }
    } else if (o.type === "building") {
      const isSvitStyle = o.category === "svit" || /\bsvfc\b|civil\s*\/\s*mech/i.test(o.name);
      if (isSvitStyle) {
        const storeyH = 3.8;
        const h = o.blockHeight ?? storeyH * 3;
        const floors = Math.max(1, Math.round(h / storeyH));
        const actualH = floors * storeyH;
        const wallColor = o.color || "#f3e4c9";
        const winBatches = new Map<string, T.Matrix4[]>();
        const pushWin = (color: string, px: number, py: number, pz: number, angle: number, bw: number, bh: number, bd: number) => {
          pose.position.set(px, py, pz);
          pose.rotation.set(0, angle, 0);
          pose.scale.set(bw, bh, bd);
          pose.updateMatrix();
          let list = winBatches.get(color);
          if (!list) { list = []; winBatches.set(color, list); }
          list.push(pose.matrix.clone());
        };

        // Solid warm cream masonry core matching the main SVIT college
        addBox(o.w, actualH, o.h, cx, actualH / 2, cz, mat(wallColor, 0.86, 0.02), true, o.id);
        // Terracotta ground plinth & inter-floor cornice bands (exact SVIT palette)
        addBox(o.w + 0.16, 0.42, o.h + 0.16, cx, 0.21, cz, mat("#ae6839", 0.72, 0.05), false, o.id);
        for (let lv = 1; lv < floors; lv++) {
          addBox(o.w + 0.22, 0.26, o.h + 0.22, cx, lv * storeyH, cz, mat("#d99b58", 0.72, 0.05), false, o.id);
        }
        // Roof slab + parapet wall + coping strip
        addBox(o.w + 0.3, 0.25, o.h + 0.3, cx, actualH + 0.125, cz, mat("#e6dfce", 0.85, 0.03), true, o.id);
        addBox(o.w + 0.2, 0.9, 0.22, cx, actualH + 0.7, o.y, mat(wallColor, 0.86, 0.02), false, o.id);
        addBox(o.w + 0.2, 0.9, 0.22, cx, actualH + 0.7, o.y + o.h, mat(wallColor, 0.86, 0.02), false, o.id);
        addBox(0.22, 0.9, o.h + 0.2, o.x, actualH + 0.7, cz, mat(wallColor, 0.86, 0.02), false, o.id);
        addBox(0.22, 0.9, o.h + 0.2, o.x + o.w, actualH + 0.7, cz, mat(wallColor, 0.86, 0.02), false, o.id);
        addBox(o.w + 0.34, 0.1, 0.3, cx, actualH + 1.18, o.y, mat("#d99b58", 0.72, 0.05), false, o.id);
        addBox(o.w + 0.34, 0.1, 0.3, cx, actualH + 1.18, o.y + o.h, mat("#d99b58", 0.72, 0.05), false, o.id);
        addBox(0.3, 0.1, o.h + 0.34, o.x, actualH + 1.18, cz, mat("#d99b58", 0.72, 0.05), false, o.id);
        addBox(0.3, 0.1, o.h + 0.34, o.x + o.w, actualH + 1.18, cz, mat("#d99b58", 0.72, 0.05), false, o.id);

        // Modular SVIT window bays (aluminum frames, mullions, transoms, tinted glass, chajjas & pilasters) on all 4 sides
        const sides: [number, number, number, number][] = [
          [o.x, o.y, o.x + o.w, o.y],
          [o.x + o.w, o.y, o.x + o.w, o.y + o.h],
          [o.x + o.w, o.y + o.h, o.x, o.y + o.h],
          [o.x, o.y + o.h, o.x, o.y],
        ];
        for (const [x1, z1, x2, z2] of sides) {
          const dx = x2 - x1, dz = z2 - z1;
          const length = Math.hypot(dx, dz);
          const angle = -Math.atan2(dz, dx);
          const ux = dx / length, uz = dz / length;
          // Outward normal for clockwise winding in (x, z)
          const nx = uz, nz = -ux;
          const bays = Math.max(1, Math.round(length / 5.5));
          const bay = length / bays;
          const winW = Math.min(2.2, bay * 0.52);
          const sillY = 1.05, lintelY = 2.65, winH = lintelY - sillY;

          for (let lv = 0; lv < floors; lv++) {
            const by = lv * storeyH;
            for (let j = 0; j < bays; j++) {
              const dist = (j + 0.5) * bay;
              const mx = x1 + ux * dist, mz = z1 + uz * dist;
              // Sill, lintel & sunshade chajja projecting outward
              pushWin("#c99c66", mx + nx * 0.06, by + sillY - 0.04, mz + nz * 0.06, angle, winW + 0.26, 0.09, 0.16);
              pushWin("#dfd2b8", mx + nx * 0.05, by + lintelY + 0.06, mz + nz * 0.05, angle, winW + 0.22, 0.12, 0.14);
              pushWin("#d99b58", mx + nx * 0.21, by + lintelY + 0.14, mz + nz * 0.21, angle, winW + 0.36, 0.07, 0.42);
              // Glass pane slightly outside wall face
              pushWin("#4d8296", mx + nx * 0.04, by + (sillY + lintelY) / 2, mz + nz * 0.04, angle, Math.max(0.05, winW - 0.09), winH - 0.08, 0.04);
              // Aluminum outer jambs, center mullion & transom bar
              const jOff = winW / 2 - 0.035;
              pushWin("#a5ab9e", mx - ux * jOff + nx * 0.06, by + (sillY + lintelY) / 2, mz - uz * jOff + nz * 0.06, angle, 0.07, winH, 0.07);
              pushWin("#a5ab9e", mx + ux * jOff + nx * 0.06, by + (sillY + lintelY) / 2, mz + uz * jOff + nz * 0.06, angle, 0.07, winH, 0.07);
              pushWin("#a5ab9e", mx + nx * 0.06, by + (sillY + lintelY) / 2, mz + nz * 0.06, angle, 0.055, winH, 0.07);
              pushWin("#a5ab9e", mx + nx * 0.06, by + sillY + winH * 0.68, mz + nz * 0.06, angle, winW, 0.05, 0.07);
              // Vertical pilaster column between bays
              const px = x1 + ux * (j * bay), pz = z1 + uz * (j * bay);
              pushWin("#e1ae76", px + nx * 0.06, by + storeyH / 2, pz + nz * 0.06, angle, 0.28, storeyH, 0.14);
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
        const wallMat = mat(o.color || "#7f2c4a", 0.84);
        addBox(o.w, h, o.h, cx, h / 2, cz, wallMat, true, o.id);
        if (h <= 6.8) addBox(o.w + 0.35, Math.min(1.4, h * 0.25), o.h + 0.35, cx, h * 0.34, cz, wallCream, false, o.id);
        addBox(o.w + 0.5, 0.35, o.h + 0.5, cx, h + 0.175, cz, roofSlate, true, o.id);
        addBox(o.w + 0.3, 0.55, 0.25, cx, h + 0.5, o.y, wallCream, false, o.id);
        addBox(o.w + 0.3, 0.55, 0.25, cx, h + 0.5, o.y + o.h, wallCream, false, o.id);
        addBox(0.25, 0.55, o.h + 0.3, o.x, h + 0.5, cz, wallCream, false, o.id);
        addBox(0.25, 0.55, o.h + 0.3, o.x + o.w, h + 0.5, cz, wallCream, false, o.id);
      }
    } else if (o.type === "tree") {
      if (o.category === "palm" || /palm/i.test(o.name)) palmTrees.push(o);
      else leafyTrees.push(o);
    }
  }

  if (dashes.length) {
    const dashMesh = new T.InstancedMesh(unitBox, dashMat, dashes.length);
    dashes.forEach((m, i) => dashMesh.setMatrixAt(i, m));
    dashMesh.instanceMatrix.needsUpdate = true;
    dashMesh.computeBoundingSphere();
    dashMesh.receiveShadow = true;
    group.add(dashMesh);
  }

  if (leafyTrees.length) {
    const trunks = new T.InstancedMesh(sharedTrunkGeo, trunkMat, leafyTrees.length);
    const crownsA = new T.InstancedMesh(sharedCrownGeo, leafDark, leafyTrees.length);
    const crownsB = new T.InstancedMesh(sharedCrownGeo, leafMid, leafyTrees.length);
    const crownsC = new T.InstancedMesh(sharedCrownGeo, leafLight, leafyTrees.length);

    leafyTrees.forEach((t, i) => {
      const tx = t.x + t.w / 2;
      const tz = t.y + t.h / 2;
      const sc = Math.max(0.5, Math.min(2.6, Math.min(t.w, t.h) / 3.8));
      const trunkH = 2.8 * sc;
      pose.position.set(tx, trunkH / 2, tz);
      pose.rotation.set(0, (i * 1.7) % (Math.PI * 2), 0);
      pose.scale.set(sc, trunkH, sc);
      pose.updateMatrix();
      trunks.setMatrixAt(i, pose.matrix);

      pose.position.set(tx, trunkH + 1.15 * sc, tz);
      pose.scale.set(1.65 * sc, 1.35 * sc, 1.65 * sc);
      pose.updateMatrix();
      crownsA.setMatrixAt(i, pose.matrix);

      pose.position.set(tx + 0.55 * sc, trunkH + 1.65 * sc, tz - 0.35 * sc);
      pose.scale.set(1.25 * sc, 1.1 * sc, 1.25 * sc);
      pose.updateMatrix();
      crownsB.setMatrixAt(i, pose.matrix);

      pose.position.set(tx - 0.45 * sc, trunkH + 1.9 * sc, tz + 0.42 * sc);
      pose.scale.set(1.05 * sc, 0.95 * sc, 1.05 * sc);
      pose.updateMatrix();
      crownsC.setMatrixAt(i, pose.matrix);
    });
    const leafyIds = leafyTrees.map((t) => t.id);
    for (const m of [trunks, crownsA, crownsB, crownsC]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      m.castShadow = m !== trunks;
      m.receiveShadow = true;
      m.userData["objectIds"] = leafyIds;
      group.add(m);
    }
  }

  if (palmTrees.length) {
    const palmTrunks = new T.InstancedMesh(sharedPalmTrunkGeo, trunkMat, palmTrees.length);
    const fronds = new T.InstancedMesh(sharedFrondGeo, leafLight, palmTrees.length);
    palmTrees.forEach((p, i) => {
      const px = p.x + p.w / 2;
      const pz = p.y + p.h / 2;
      const sc = Math.max(0.55, Math.min(2.2, Math.min(p.w, p.h) / 4.4));
      pose.position.set(px, 3.1 * sc, pz);
      pose.rotation.set(0.06 * ((i % 3) - 1), i * 1.1, 0.05 * (i % 2 ? 1 : -1));
      pose.scale.set(sc, sc, sc);
      pose.updateMatrix();
      palmTrunks.setMatrixAt(i, pose.matrix);

      pose.position.set(px, 6.1 * sc, pz);
      pose.rotation.set(Math.PI, i * 0.9, 0);
      pose.scale.set(sc, 0.7 * sc, sc);
      pose.updateMatrix();
      fronds.setMatrixAt(i, pose.matrix);
    });
    const palmIds = palmTrees.map((p) => p.id);
    palmTrunks.userData["objectIds"] = palmIds;
    fronds.userData["objectIds"] = palmIds;
    palmTrunks.instanceMatrix.needsUpdate = true;
    fronds.instanceMatrix.needsUpdate = true;
    palmTrunks.computeBoundingSphere();
    fronds.computeBoundingSphere();
    palmTrunks.castShadow = fronds.castShadow = true;
    group.add(palmTrunks, fronds);
  }

  return group;
}
