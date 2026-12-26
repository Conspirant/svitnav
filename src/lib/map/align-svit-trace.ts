import { widenSvitApproach } from "./campus-site";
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
  let objects = widenSvitApproach(doc.objects);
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
  objects = alignCornerCourt(objects);
  return alignStairLandings(objects === doc.objects ? doc : { ...doc, floors, objects });
}

/** Split the former third flight only on the two unedited SVIT shaft traces.
 * The ground stair ends here, so the north bay must be a level exit. */
function alignStairLandings(doc: MapDoc): MapDoc {
  const landings: MapObject[] = [];
  const objects = doc.objects.map((o) => {
    if (
      !(
        (o.id === "sv1-486" && o.floorId === "ioq2c434") ||
        (o.id === "sv2-749" && o.floorId === "hcpmi32m")
      ) ||
      o.connector !== "S-CENTER" ||
      o.stairFlights?.length !== 3 ||
      o.points?.length !== 8 ||
      o.x !== 15.353 ||
      ![34.993, 35].includes(o.y) ||
      ![5.117, 5.118].includes(o.w) ||
      round(o.y + o.h) !== 43.015 ||
      o.stairFlights[1].y !== 37.621 ||
      o.stairFlights[2].direction !== "east" ||
      doc.objects.some((other) => other.id === o.id + "-landing")
    )
      return o;
    landings.push({
      id: o.id + "-landing",
      floorId: o.floorId,
      type: "corridor",
      name: "",
      x: o.x,
      y: o.y,
      w: o.w,
      h: round(37.621 - o.y),
    });
    return {
      ...o,
      y: 37.621,
      h: 5.394,
      stairFlights: o.stairFlights.slice(0, 2),
      points: [[o.x, 37.621] as [number, number], ...o.points.slice(3)],
    };
  });
  return landings.length ? { ...doc, objects: [...objects, ...landings] } : doc;
}

// Saved SVIT revisions used both split and chamfered courts. Match each floor
// independently, since registration and snapping change coordinates and vertices.
export function alignCornerCourt(objects: MapObject[]): MapObject[] {
  const changed = new Map<MapObject, MapObject | null>();
  for (const court of objects) {
    if (!court.openToSky || !/^sv[012]-/.test(court.id) ||
        Math.abs(court.x - 11.895) > .25 || Math.abs(court.y - 11.895) > .25 ||
        Math.abs(court.h - 11.203) > .6 || court.w < 8 || court.w > 11.5) continue;
    const floor = objects.filter(o => o.floorId === court.floorId);
    const split = floor.find(o => o.openToSky && Math.abs(o.x - 20.47) < .25 &&
      Math.abs(o.y - 11.895) < .25 && Math.abs(o.w - 2.49) < .25);
    if (!split && !court.points && court.w === 11.065 && court.h === 11.203) continue;
    const corridors = floor.filter(o => o.type === "corridor");
    const left = corridors.find(o => Math.abs(o.x - 10.235) < .25 && Math.abs(o.y - 11.895) < .25 && o.w < 2);
    const right = corridors.find(o => Math.abs(o.x + o.w - 25.588) < .25 && Math.abs(o.y - 11.895) < .25 && o.h > 10);
    const bottom = corridors.find(o => Math.abs(o.x - 10.235) < .25 && Math.abs(o.y - 23.098) < .55);
    if (!left || !right || !bottom) continue;
    const rect = (o: MapObject, bounds: Partial<MapObject>) => {
      const { points: _points, ...rest } = o;
      changed.set(o, { ...rest, ...bounds });
    };
    const span = { y:11.895, h:11.203 };
    rect(court, { ...span, x:11.895, w:11.065 });
    if (split) changed.set(split, null);
    rect(left, { ...span, w:round(11.895-left.x) });
    rect(right, { ...span, x:22.96, w:round(right.x+right.w-22.96) });
    rect(bottom, { y:23.098, h:round(bottom.y+bottom.h-23.098) });
    for (const o of corridors) {
      if (o.id === "sv1-252") changed.set(o, {...o, h:round(11.895-o.y)});
      if (o.id === "sv2-502" && o.x < 22.96) {
        const x = round(right.x+right.w);
        rect(o, {x, w:round(o.x+o.w-x)});
      }
    }
  }
  return changed.size ? objects.flatMap(o => changed.has(o) ? changed.get(o) ?? [] : o) : objects;
}
