export const INTERIOR_ELEMENTS = {
  reception: { name: "Reception desk", w: 2.3, h: 0.72, height: 1 },
  backdrop: { name: "Timber reception backdrop", w: 2.5, h: 0.14, height: 2.55 },
  chair: { name: "Chair", w: 0.55, h: 0.57, height: 0.86 },
  bench: { name: "Four-seat waiting bench", w: 2.24, h: 0.62, height: 0.87 },
  pillar: { name: "Cream pillar", w: 0.34, h: 0.34, height: 3 },
  plant: { name: "Potted plant", w: 0.5, h: 0.5, height: 0.78 },
  ganesha: { name: "Ganesha idol", w: 0.52, h: 0.4, height: 0.68 },
  plinth: { name: "Display plinth", w: 0.74, h: 0.69, height: 0.84 },
  mat: { name: "Red entrance mat", w: 1.8, h: 1.2, height: 0.022 },
  noticeboard: { name: "Noticeboard on stand", w: 1.3, h: 0.34, height: 1.84 },
  cabinet: { name: "Timber cabinet", w: 0.9, h: 0.46, height: 0.9 },
} as const;

export type InteriorElement = keyof typeof INTERIOR_ELEMENTS;

export function stairDirectionFacing(x: number, y: number, viewerX: number, viewerY: number) {
  const dx = x - viewerX, dy = y - viewerY;
  return Math.abs(dx) > Math.abs(dy) ? dx > 0 ? "east" : "west" : dy > 0 ? "south" : "north";
}
