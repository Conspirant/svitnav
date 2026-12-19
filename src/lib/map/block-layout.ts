import type { ObjType } from "./types";

export type Size = { w: number; h: number; height: number };
export type Position = { x: number; y: number; layer: number };

export type Piece = Size & Position & { type: ObjType; name?: string; surface?: boolean; color?: string; windowStyle?: "office" };
export const presets = {
  classroom: { name: "Classroom", w: 12, h: 9, height: 3 },
  lab: { name: "Teaching lab", w: 16, h: 12, height: 3.2 },
  restroom: { name: "Restroom", w: 6, h: 5, height: 2.7 },
  office: { name: "Office", w: 6, h: 5, height: 2.7 },
} as const;
export type Preset = keyof typeof presets;
export const unit: Size = { w: 1, h: 1, height: 1 };
export const sizes: Partial<Record<ObjType, Size>> = {
  room: { w: 4, h: 4, height: 0.12 },
  lab: { w: 6, h: 5, height: 0.15 },
  restroom: { w: 2.2, h: 2, height: 0.1 },
  lobby: { w: 5, h: 4, height: 0.1 },
  entrance: { w: 1.5, h: 1.2, height: 0.05 },
  elevator: { w: 1.6, h: 1.5, height: 2.3 },
  escalator: { w: 1.2, h: 3, height: 0.2 },
  ramp: { w: 1.5, h: 2, height: 0.15 },
  poi: { w: 0.4, h: 0.4, height: 1.3 },
  label: { w: 0.8, h: 0.05, height: 0.3 },
  outline: { w: 4, h: 3, height: 0.05 },
  window: { w: 1.5, h: 0.16, height: 1.2 },
  urinal: { w: 0.48, h: 0.38, height: 1.05 },
  wall: { w: 3, h: 0.2, height: 3 },
  glass_wall: { w: 3, h: 0.16, height: 3 },
  door: { w: 0.9, h: 0.15, height: 2.1 },
  corridor: { w: 2, h: 1, height: 0.1 },
  stairs: { w: 1.2, h: 0.3, height: 0.18 },
  obstacle: { w: 1.2, h: 0.6, height: 0.75 },
  grounds: { w: 18, h: 12, height: 0.08 },
  road: { w: 16, h: 8, height: 0.08 },
  court: { w: 28, h: 15, height: 0.1 },
  building: { w: 20, h: 14, height: 7.5 },
  tree: { w: 3.8, h: 3.8, height: 5.2 },
};
export function overlaps(a: Size & Position, b: Size & Position) {
  const e = 0.00001;
  return (
    a.x < b.x + b.w - e &&
    b.x < a.x + a.w - e &&
    a.y < b.y + b.h - e &&
    b.y < a.y + a.h - e &&
    a.layer < b.layer + b.height - e &&
    b.layer < a.layer + a.height - e
  );
}
export function roomPieces(
  id: Preset,
  at: Position,
  footprint: Pick<Size, "w" | "h"> = presets[id],
): Piece[] {
  const { name, height } = presets[id];
  const { w, h } = footprint;
  const pieces: Piece[] = [
    {
      ...at,
      w,
      h,
      height: 0,
      type: id === "restroom" ? "restroom" : id === "lab" ? "lab" : "room",
      name,
      surface: true,
    },
  ];
  const add = (
    type: ObjType,
    title: string,
    x: number,
    y: number,
    width: number,
    depth: number,
    rise: number,
  ) =>
    pieces.push({
      type,
      name: title,
      x: at.x + x,
      y: at.y + y,
      layer: 0,
      w: width,
      h: depth,
      height: rise,
    });
  const wall = (x: number, y: number, width: number, depth: number) =>
    add("wall", "Wall", x, y, width, depth, height);
  const opening = Math.min(2, w / 3),
    side = (w - opening) / 2;
  wall(0, 0, side, 0.2);
  wall(side + opening, 0, side, 0.2);
  add("wall", "Window sill wall", side, 0, opening, 0.2, 0.9);
  pieces.push({
    type: "window",
    name: "Window",
    x: at.x + side,
    y: at.y,
    w: opening,
    h: 0.2,
    height: 1.2,
    layer: 0.9,
  });
  pieces.push({
    type: "wall",
    name: "Window header",
    x: at.x + side,
    y: at.y,
    w: opening,
    h: 0.2,
    height: height - 2.1,
    layer: 2.1,
  });
  wall(0, 0.2, 0.2, h - 0.4);
  wall(w - 0.2, 0.2, 0.2, h - 0.4);
  // Centered clear opening in the front wall.
  const jamb = (w - 1.2) / 2;
  wall(0, h - 0.2, jamb, 0.2);
  wall(w - jamb, h - 0.2, jamb, 0.2);
  add("door", "Doorway", jamb, h - 0.2, 1.2, 0.2, 0.025);
  if (id === "restroom") {
    for (let x = 0.8; x + 0.48 < w - 0.5; x += 1)
      add("urinal", "Urinal", x, 0.24, 0.48, 0.38, 1.05);
  } else if (id === "office") {
    add("obstacle", "Desk", w * 0.18, h * 0.2, 1.6, 0.75, 0.75);
    add("obstacle", "Cabinet", w - 0.95, h * 0.2, 0.65, 1.25, 1.8);
  } else {
    const lab = id === "lab";
    const width = lab ? 3.2 : 2.1,
      depth = lab ? 1.1 : 0.65;
    const front = lab ? 1 : 2.3;
    const cols = Math.max(0, Math.floor((w - 0.8) / (width + 1.2)));
    const rows = Math.max(0, Math.floor((h - front) / (depth + 1.4)));
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < rows; r++) {
        const x = 0.4 + ((c + 0.5) * (w - 0.8)) / cols - width / 2;
        const y = front + ((r + 0.5) * (h - front - 0.4)) / rows - depth / 2;
        add("obstacle", lab ? "Lab bench" : "Student desk", x, y, width, depth, lab ? 0.9 : 0.75);
      }
    if (!lab) add("obstacle", "Teacher desk", 0.8, 0.6, 1.6, 0.75, 0.75);
  }
  return pieces;
}
/** Pull a ground placement flush with the closest matching horizontal face. */
export function snapBeside(at: Position, size: Size, type: ObjType, blocks: Piece[]): Position {
  let best = at;
  let distance = Math.min(1.2, Math.max(size.w, size.h) * 0.65);
  for (const b of blocks) {
    if (b.type !== type || Math.abs(b.layer - at.layer) > 0.001) continue;
    if (
      Math.abs(b.x - at.x) > b.w + size.w + distance ||
      Math.abs(b.y - at.y) > b.h + size.h + distance
    )
      continue;
    const align = (p: number, start: number, span: number, length: number) =>
      Math.min(Math.max(p, start + Math.min(0, span - length)), start + Math.max(0, span - length));
    const x = align(at.x, b.x, b.w, size.w),
      y = align(at.y, b.y, b.h, size.h);
    for (const pos of [
      { x: b.x + b.w, y },
      { x: b.x - size.w, y },
      { x, y: b.y + b.h },
      { x, y: b.y - size.h },
    ]) {
      const d = Math.hypot(pos.x - at.x, pos.y - at.y);
      const candidate = { ...pos, layer: at.layer };
      if (d <= distance && !blocks.some((other) => overlaps(other, { ...size, ...candidate }))) {
        distance = d;
        best = candidate;
      }
    }
  }
  return best;
}

export const colors: Record<ObjType, string> = {
  corridor: "#d3b68b",
  wall: "#788699",
  room: "#75a6ca",
  door: "#b47c50",
  stairs: "#c49063",
  elevator: "#809abb",
  obstacle: "#645c63",
  entrance: "#72ac82",
  lab: "#66aaa8",
  restroom: "#9c91c0",
  lobby: "#aac89c",
  ramp: "#bc9d78",
  escalator: "#8d9ba3",
  outline: "#879599",
  poi: "#e4ab49",
  label: "#cbc5af",
  window: "#8cd3e1",
  urinal: "#e1ecee",
  glass_wall: "#7ec8db",
  grounds: "#38693b",
  road: "#2c3742",
  court: "#2d547a",
  building: "#7f2c4a",
  tree: "#3d733c",
};
