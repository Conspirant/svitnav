import { buildSvitCampusSite } from "@/lib/map/campus-site";
import { ObjectShape, sortForRender } from "./shapes";
import type { MapObject } from "@/lib/map/types";

/**
 * Renders non-interactive 2D SVG campus surroundings as background context
 * (used on upper floors when site objects live on Ground, or as a fallback
 * for older drafts that haven't imported editable site objects yet).
 */
export function CampusGrounds2D({
  objects,
  k = 6,
  opacity = 0.88,
}: {
  objects?: MapObject[];
  k?: number;
  opacity?: number;
}) {
  const site = objects?.length ? objects : buildSvitCampusSite("svit-site");
  return (
    <g pointerEvents="none" opacity={opacity}>
      {sortForRender(site).map((o) => (
        <ObjectShape key={o.id} o={o} k={k} locked />
      ))}
    </g>
  );
}
