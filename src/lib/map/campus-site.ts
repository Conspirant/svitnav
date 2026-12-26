import type { MapObject } from "./types";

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

  return widenSvitApproach(out);
}

// Keep custom layouts intact. Match the original surveyed approach before shifting its garden edge.
export function widenSvitApproach(objects: MapObject[]): MapObject[] {
  const junction = objects.find(o => o.id === "site-2" && o.name === "Main Entrance Junction");
  if (!junction || junction.h !== 14.6) return objects;
  const site = objects.filter(o => o.floorId === junction.floorId);
  const matches = (id: string, x:number,y:number,w:number,h:number) =>
    site.some(o => o.id === id && o.x === x && o.y === y && o.w === w && o.h === h);
  if (!matches("site-1",35.5,49.5,8.8,61.2) || !matches("site-3",52,35.4,59.6,9.4)
    || !matches("site-6",45.6,46,64.6,26.2)
    || JSON.stringify(junction.points) !== "[[35.5,49.5],[49.8,35.4],[52,35.4],[52,44.8],[44.3,44.8],[44.3,50],[35.5,50]]") return objects;
  return objects.map((o): MapObject => {
    if (o.floorId !== junction.floorId) return o;
    if (o.id === "site-1") return {...o, w:10};
    if (o === junction) return {...o, h:14.1, points:[[35.5,49.5],[49.8,35.4],[52,35.4],[52,46],[45.5,46],[45.5,49.5]]};
    if (o.id === "site-3") return {...o,h:10.6};
    if (o.id === "site-6") return {...o,x:46.8,y:47.2,w:63.4,h:25};
    if (o.type === "tree" && o.id.startsWith("site-") && o.w === 3.1) {
      if (o.x === 45.45 && o.y >= 46 && o.y < 70) return {...o,x:46.65,y:o.y === 46.05 ? 47.25 : o.y};
      if (o.y === 45.95 && o.x > 51 && o.x < 108) return {...o,y:47.15};
    }
    return o;
  });
}
