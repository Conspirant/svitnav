import * as T from "three";
import { containsPoint } from "@/lib/map/pathfind";
import type { MapObject } from "@/lib/map/types";
import { wallDoorOpening } from "./door-opening";
import { planRing } from "./slab-shapes";

type CanvasFactory = (width: number, height: number) => HTMLCanvasElement;
const roomTypes = new Set(["room", "lab", "restroom"]);

function roomEdges(room: MapObject) {
  const points = planRing(room);
  return points
    .map(([x, y], i) => {
      const [endX, endY] = points[(i + 1) % points.length];
      const length = Math.hypot(endX - x, endY - y);
      const dx = (endX - x) / length,
        dy = (endY - y) / length;
      const sign = containsPoint(room, (x + endX) / 2 - dy * 0.04, (y + endY) / 2 + dx * 0.04)
        ? 1
        : -1;
      return {
        x,
        y,
        length,
        dx,
        dy,
        nx: dy * sign,
        ny: -dx * sign,
        hidden: room.hiddenWalls?.includes(i),
      };
    })
    .filter((edge) => edge.length > 0.05 && !edge.hidden);
}

export function campusClassroomWindows(objects: MapObject[]): MapObject[] {
  if (!objects.some((o) => o.openToSky)) return [];
  const passages = objects.filter((o) => o.type === "corridor" || o.type === "lobby");
  const fixtures = objects.filter((o) => o.type === "door" || o.type === "window");
  const result: MapObject[] = [];
  for (const room of objects.filter(
    (o) =>
      o.type === "room" &&
      /class ?room|^LH[- ]|^Room (?:No )?1\d{2}\b|administrative office|\boffice\b/i.test(o.name),
  )) {
    const isOffice = /office/i.test(room.name);
    for (const edge of roomEdges(room)) {
      if (edge.length < 4 || (Math.abs(edge.dx) > 0.01 && Math.abs(edge.dy) > 0.01)) continue;
      const x = edge.x + (edge.dx * edge.length) / 2,
        y = edge.y + (edge.dy * edge.length) / 2;
      if (!passages.some((o) => containsPoint(o, x + edge.nx * 0.3, y + edge.ny * 0.3))) continue;
      const openings = [...fixtures, ...result].flatMap((o) => {
        const opening = wallDoorOpening(o, edge.x, edge.y, edge.dx, edge.dy, edge.length);
        return opening ? [opening] : [];
      });
      const baySpacing = isOffice ? 3.8 : 3.0;
      const count = Math.max(1, Math.floor(edge.length / baySpacing));
      for (let i = 0; i < count; i++) {
        const center = (edge.length * (i + 0.5)) / count;
        const width = isOffice ? Math.min(2.65, edge.length / count - 0.85) : 1.4;
        if (width < 0.9) continue;
        if (
          openings.some(
            (g) => g.start - 0.3 < center + width / 2 && g.end + 0.3 > center - width / 2,
          )
        )
          continue;
        const cx = edge.x + edge.dx * center,
          cy = edge.y + edge.dy * center;
        if (!passages.some((o) => containsPoint(o, cx + edge.nx * 0.25, cy + edge.ny * 0.25)))
          continue;
        const horizontal = Math.abs(edge.dx) > 0.9;
        const w = horizontal ? width : 0.14,
          h = horizontal ? 0.14 : width;
        result.push({
          id: room.id + "-glazing-" + result.length,
          floorId: room.floorId,
          type: "window",
          name: "",
          x: cx - w / 2,
          y: cy - h / 2,
          w,
          h,
          windowSill: isOffice ? 1.05 : 1.1,
          blockHeight: isOffice ? 1.45 : 1.2,
          ...(isOffice ? { windowStyle: "office" as const } : {}),
        });
      }
    }
  }
  return result;
}

export function roomNameplates(
  objects: MapObject[],
  makeCanvas: CanvasFactory = (width, height) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
) {
  const rooms = objects.filter((o) => roomTypes.has(o.type) && o.name?.trim());
  if (!rooms.length) return;
  const doors = objects.filter((o) => o.type === "door");
  const corridors = objects.filter((o) => o.type === "corridor" || o.type === "lobby");
  const columns = 4,
    tileWidth = 384,
    tileHeight = 68;
  const canvas = makeCanvas(columns * tileWidth, Math.ceil(rooms.length / columns) * tileHeight);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const positions: number[] = [],
    uvs: number[] = [];
  for (const [index, room] of rooms.entries()) {
    const edges = roomEdges(room);
    const entries = edges
      .flatMap((edge) =>
        doors.flatMap((door) => {
          const gap = wallDoorOpening(door, edge.x, edge.y, edge.dx, edge.dy, edge.length);
          if (!gap || gap.end - gap.start < 0.45) return [];
          const along = (gap.start + gap.end) / 2;
          const inHall = corridors.some((o) =>
            containsPoint(
              o,
              edge.x + edge.dx * along + edge.nx * 0.55,
              edge.y + edge.dy * along + edge.ny * 0.55,
            ),
          );
          return [{ edge, along, inHall, top: gap.top }];
        }),
      )
      .sort((a, b) => Number(b.inHall) - Number(a.inHall));
    const fallback = edges.find((edge) =>
      corridors.some((o) =>
        containsPoint(
          o,
          edge.x + (edge.dx * edge.length) / 2 + edge.nx * 0.4,
          edge.y + (edge.dy * edge.length) / 2 + edge.ny * 0.4,
        ),
      ),
    );
    const edge = entries[0]?.edge ?? fallback ?? edges[0];
    if (!edge) continue;
    const along = entries[0]?.along ?? edge.length / 2;
    const centerX = edge.x + edge.dx * along + edge.nx * 0.12,
      centerZ = edge.y + edge.dy * along + edge.ny * 0.12;
    const centerY = entries[0] ? Math.min(2.66, entries[0].top + 0.2) : 1.68;
    const width = Math.min(1.9, Math.max(0.76, room.name.length * 0.039)),
      height = 0.19;
    const px = (index % columns) * tileWidth,
      py = Math.floor(index / columns) * tileHeight;
    ctx.fillStyle = "#233b40";
    ctx.fillRect(px, py, tileWidth, tileHeight);
    ctx.fillStyle = "#83a699";
    ctx.fillRect(px + 6, py + 8, 6, tileHeight - 16);
    ctx.font = "bold 33px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(room.name, px + tileWidth / 2 + 7, py + tileHeight / 2, tileWidth - 34);
    for (const [side, top] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      positions.push(
        centerX + (edge.ny * side * width) / 2,
        centerY + (top * height) / 2,
        centerZ - (edge.nx * side * width) / 2,
      );
      uvs.push(
        (px + (side < 0 ? 1 : tileWidth - 1)) / canvas.width,
        1 - (py + (top > 0 ? 1 : tileHeight - 1)) / canvas.height,
      );
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({ map, side: T.DoubleSide });
  material.addEventListener("dispose", () => map.dispose());
  const mesh = new T.Mesh(geometry, material);
  mesh.name = "Room nameplates";
  mesh.userData["walkThrough"] = true;
  return mesh;
}
