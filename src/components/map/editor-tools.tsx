import type { ReactNode } from "react";
import { SITE_TYPES, TYPE_LABEL, WALKABLE, type ObjType, type MapObject, type MapDoc } from "@/lib/map/types";
import type { Route } from "@/lib/map/pathfind";

export const EDITOR_LAYERS: Record<string, ObjType[]> = {
  Walls: ["wall", "glass_wall"],
  "Walkable areas": WALKABLE,
  "Campus site": SITE_TYPES,
  Labels: ["label"],
  "Points of interest": ["poi"],
};

export function snapAxis(
  moving: MapObject[], stationary: MapObject[], axis: "x" | "y", offset: number, tolerance: number,
) {
  const size = axis === "x" ? "w" : "h";
  const anchors = (object: MapObject) => [object[axis], object[axis] + object[size] / 2, object[axis] + object[size]];
  let best = tolerance;
  let guide: number | undefined;
  let correction = 0;
  const targets = stationary.flatMap(anchors);
  for (const source of moving.flatMap(anchors)) {
    for (const target of targets) {
      const delta = target - source - offset;
      if (Math.abs(delta) < best) {
        best = Math.abs(delta);
        guide = target;
        correction = delta;
      }
    }
  }
  return { offset: offset + correction, guide };
}

export function RoutePreviewControls({ doc, start, end, setStart, setEnd, route, onFloor }: {
  doc: MapDoc;
  start: string;
  end: string;
  setStart: (id: string) => void;
  setEnd: (id: string) => void;
  route: Route | null | undefined;
  onFloor: (id: string) => void;
}): ReactNode {
  return (
    <details className="rounded border bg-background p-2 text-sm text-foreground">
      <summary className="cursor-pointer">Route preview</summary>
      <div className="mt-2 flex max-w-sm flex-wrap gap-2">
        {([["Start", start, setStart], ["Destination", end, setEnd]] as const).map(([label, value, change]) => (
          <label key={label} className="block min-w-0 flex-1">
            {label}
            <select className="field w-full" value={value} onChange={(e) => change(e.target.value)}>
              <option value="">Select a place</option>
              {doc.floors.map((floor) => (
                <optgroup key={floor.id} label={floor.name}>
                  {doc.objects.filter((o) => o.floorId === floor.id && (WALKABLE.includes(o.type) || o.type === "poi")).map((o) => (
                    <option key={o.id} value={o.id}>{o.name || TYPE_LABEL[o.type]}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        ))}
        {start && end && <div className="w-full" role="status">
          {start === end ? "Choose two different places." : route
            ? `${Math.round(route.total)} m · ${route.transitions.length} floor changes`
            : route === undefined ? "Finding route?" : "No walkable route found."}
        </div>}
        {route && [...new Set(route.legs.map((leg) => leg.floorId))].map((id) => (
          <button key={id} className="btn" onClick={() => onFloor(id)}>{doc.floors.find((floor) => floor.id === id)?.name}</button>
        ))}
        {(start || end) && <button className="btn" onClick={() => { setStart(""); setEnd(""); }}>Clear route</button>}
      </div>
    </details>
  );
}
