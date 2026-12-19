import grid from "./svit-grid.json";
import type { MapDoc, MapObject } from "./types";

const extent = 110.65;
const round = (v: number) => Math.round(v * 1000) / 1000;
function axis(source: number[], reference: number[]) {
  return (v: number) => {
    const px = source[0] + (v * (source[source.length - 1] - source[0])) / extent;
    let i = 0;
    while (i < source.length - 2 && px > source[i + 1]) i++;
    const t = (px - source[i]) / (source[i + 1] - source[i]);
    return round(
      ((reference[i] + t * (reference[i + 1] - reference[i]) - reference[0]) * extent) /
        (reference[reference.length - 1] - reference[0]),
    );
  };
}

/** Upgrade only the original bundled trace, retaining room IDs and user edits. */
export function alignSvitTrace(doc: MapDoc): MapDoc {
  let objects = doc.objects;
  const floors = doc.floors.map((f) => {
    const level = f.level;
    if (
      (level !== 1 && level !== 2) ||
      f.id !== ["", "ioq2c434", "hcpmi32m"][level] ||
      f.overlay?.url !== "/svit/level-" + level + ".webp" ||
      !objects.some((o) => o.floorId === f.id && o.stairFlights?.length)
    )
      return f;
    const x = axis(grid.x[level], grid.x[0]),
      y = axis(grid.y[level], grid.y[0]);
    const northX = axis(grid.northX[level], grid.northX[0]);
    const cutoff =
      (extent * (grid.y[level][7] - grid.y[level][0])) /
      (grid.y[level][grid.y[level].length - 1] - grid.y[level][0]);
    const horizontal = (o: { y: number; h: number }) => (o.y + o.h / 2 < cutoff ? northX : x);
    const bounds = (o: Pick<MapObject, "x" | "y" | "w" | "h">) => ({
      x: horizontal(o)(o.x),
      y: y(o.y),
      w: round(horizontal(o)(o.x + o.w) - horizontal(o)(o.x)),
      h: round(y(o.y + o.h) - y(o.y)),
    });
    objects = objects.map((o) =>
      o.floorId !== f.id
        ? o
        : {
            ...o,
            ...bounds(o),
            ...(o.points && {
              points: o.points.map(([a, b]): [number, number] => [horizontal(o)(a), y(b)]),
            }),
            ...(o.stairFlights && {
              stairFlights: o.stairFlights.map((s) => ({ ...s, ...bounds(s) })),
            }),
          },
    );
    return {
      ...f,
      overlay: { ...f.overlay, url: "/svit/registered-" + level + ".webp" },
      ...(f.blocks && {
        blocks: f.blocks.map((b) => ({ ...b, ...bounds({ ...b, w: b.w ?? 1, h: b.h ?? 1 }) })),
      }),
    };
  });
  return objects === doc.objects ? doc : { ...doc, floors, objects };
}
