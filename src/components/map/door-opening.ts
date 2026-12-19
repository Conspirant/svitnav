import type { MapObject } from "@/lib/map/types";

export function wallDoorOpening(
  door: MapObject, x: number, z: number, dx: number, dz: number, length: number,
) {
  const points = door.points;
  const [ax, az] = points?.[0] ?? [door.x + door.w / 2, door.y + door.h / 2];
  const [bx, bz] = points?.[1] ?? [ax, az];
  const along = ((ax + bx) / 2 - x) * dx + ((az + bz) / 2 - z) * dz;
  const distance = Math.abs(-((ax + bx) / 2 - x) * dz + ((az + bz) / 2 - z) * dx);
  const span = Math.hypot(bx - ax, bz - az);
  const across = Math.abs(dz) * door.w + Math.abs(dx) * door.h;
  const projected = Math.abs(dx) * door.w + Math.abs(dz) * door.h;
  if (span > 0.02 && Math.abs((bx - ax) * dz - (bz - az) * dx) > span * 0.2) return null;
  if (span <= 0.02 && projected + 0.05 < across) return null;
  if (distance > Math.max(0.25, across / 2 + 0.17)) return null;
  const half = (span > 0.02 ? Math.abs((bx - ax) * dx + (bz - az) * dz) : projected) / 2;
  const start = Math.max(0, along - half), end = Math.min(length, along + half);
  return end - start > 0.025 ? { start, end, top: door.blockHeight ?? 2.1 } : null;
}
