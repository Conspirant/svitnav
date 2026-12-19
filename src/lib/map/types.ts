import type { InteriorElement } from "./interior-elements";

export type ObjType =
  | "outline"
  | "room"
  | "lab"
  | "corridor"
  | "lobby"
  | "restroom"
  | "stairs"
  | "elevator"
  | "escalator"
  | "ramp"
  | "entrance"
  | "window"
  | "urinal"
  | "wall"
  | "glass_wall"
  | "door"
  | "obstacle"
  | "poi"
  | "label"
  | "grounds"
  | "road"
  | "court"
  | "building"
  | "tree";

export interface MapObject {
  id: string;
  floorId: string;
  type: ObjType;
  name: string;
  /** Ground-level cube placed in the first-person builder. */
  block?: boolean;
  blockHeight?: number;
  /** Full height of the wall that contains a mounted door. */
  doorWallHeight?: number;
  fixtureEdge?: string;
  facade?: { enabled: boolean; edge?: number; bow?: number; height?: number; receptionFlip?: boolean };
  inferred?: boolean;
  openToSky?: boolean;
  explicitWindows?: boolean;
  doorSwing?: "in" | "out" | "closed";
  windowSill?: number;
  windowStyle?: "office";
  interiorElement?: InteriorElement;
  interiorRotation?: number;
  interiorElevation?: number;
  stairFlights?: { x: number; y: number; w: number; h: number; direction: "north" | "south" | "east" | "west"; steps: number }[];
  stairDirection?: "north" | "south" | "east" | "west";
  stairLanding?: number;
  /** Height of a continuous floor extruded from this object footprint, in meters. */
  floorThickness?: number;
  /** Indices of perimeter wall edges hidden in the 3D builder. */
  hiddenWalls?: number[];
  category?: string;
  /** Custom fill color (hex, rgb, oklch, etc.) */
  color?: string;
  /** For restrooms: boys, girls, unisex, or accessible */
  gender?: "boys" | "girls" | "unisex" | "accessible";
  /** Stairs/elevators/escalators/ramps with the same connector link floors together. */
  connector?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Absolute polygon (outline/room) or polyline (wall) points, in meters. */
  points?: [number, number][];
}

export interface FloorOverlay {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Opacity from 0.0 to 1.0 (default 0.35) */
  opacity: number;
  rotation?: number;
  locked?: boolean;
  visible?: boolean;
}

export interface RaisedBlock {
  w?: number;
  h?: number;
  height?: number;
  x: number;
  y: number;
  layer: number;
  type: ObjType;
  windowStyle?: MapObject["windowStyle"];
  color?: string;
}

export interface Floor {
  id: string;
  name: string;
  level: number;
  /** Cubes above the navigation plane, measured in meters. */
  blocks?: RaisedBlock[];
  overlay?: FloorOverlay;
  surfaceTextures?: { floor?: string; wall?: string };
}

export interface MapDoc {
  name: string;
  floors: Floor[];
  objects: MapObject[];
}

export const TYPE_LABEL: Record<ObjType, string> = {
  outline: "Building outline",
  room: "Room",
  lab: "Laboratory / Lab",
  corridor: "Corridor",
  lobby: "Lobby / open area",
  restroom: "Restroom",
  stairs: "Stairs",
  elevator: "Elevator",
  escalator: "Escalator",
  ramp: "Ramp",
  entrance: "Entrance / exit",
  window: "Window",
  urinal: "Urinal",
  wall: "Wall",
  glass_wall: "Glass wall",
  door: "Door",
  obstacle: "Obstacle (blocked)",
  poi: "Point of interest",
  label: "Text label",
  grounds: "Grounds / lawn",
  road: "Campus road",
  court: "Sports court",
  building: "Campus building",
  tree: "Tree / palm",
};

/** Editable campus-site types rendered outside the main academic building. */
export const SITE_TYPES: ObjType[] = ["grounds", "road", "court", "building", "tree"];

/** Types people can walk through. */
export const WALKABLE: ObjType[] = ["room", "lab", "corridor", "lobby", "restroom", "stairs", "elevator", "escalator", "ramp", "entrance"];
/** Types that connect floors via a shared connector ID. */
export const CONNECTORS: ObjType[] = ["stairs", "elevator", "escalator", "ramp"];
/** Connectors that are not step-free. */
export const HAS_STEPS: ObjType[] = ["stairs", "escalator"];
export const SEARCHABLE: ObjType[] = ["room", "lab", "lobby", "restroom", "entrance", "poi", "stairs", "elevator", "escalator", "ramp"];

export function uid() {
  return Math.random().toString(36).slice(2, 10);
}

export function bboxOf(points: [number, number][]) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function center(o: MapObject): [number, number] {
  return [o.x + o.w / 2, o.y + o.h / 2];
}

export function emptyDoc(): MapDoc {
  return { name: "SVIT Campus", floors: [{ id: uid(), name: "Ground Floor", level: 0 }], objects: [] };
}
