import { campusClassroomWindows, roomNameplates } from "./campus-room-details";
import { exteriorStorey } from "./exterior-storey";
import { windowOverlapsOpening } from "./window-placement";
import { findSceneWallHit } from "./scene-wall-hit";
import { interiorElementModel } from "./interior-element-model";
import { INTERIOR_ELEMENTS, stairDirectionFacing, type InteriorElement } from "@/lib/map/interior-elements";
import { campusEntranceModel } from "./campus-entrance";
import { buildCampusGrounds } from "./campus-grounds";
import { entranceFacade, frontEntrance, isCampusOffice, receptionPlacement, STOREY_HEIGHT } from "@/lib/map/entrance-facade";
import { linkedDestinations } from "@/lib/map/editor-checks";
import { wallDoorOpening } from "./door-opening";
import { readSurfaceTexture, repeatSurface, terrazzoTexture } from "./surface-textures";
import type { ReactNode } from "react";
import type { RouteLeg } from "@/lib/map/pathfind";
import { roomShell, fixtureModel, floorRoof, windowFrame, doorFrame, stairModel, tracedStairs, campusLift, campusStairWalls, courtyardGarden, courtyardParapets, stairThreshold } from "./room-shell";
import { canFinishFloor, fittedFurniture } from "@/lib/map/finish-floor";
import { containsPoint } from "@/lib/map/pathfind";
import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { SITE_TYPES, TYPE_LABEL, CONNECTORS, type Floor, type MapObject, type ObjType, type RaisedBlock } from "@/lib/map/types";

import {
  overlaps,
  colors,
  snapBeside,
  presets,
  roomPieces,
  sizes,
  unit,
  type Piece,
  type Position,
  type Preset,
  type Size,
} from "@/lib/map/block-layout";
type Props = {
  floor: Floor;
  floors: Floor[];
  objects: MapObject[];
  onFloor: (id: string) => void;
  onExit: () => void;
  readOnly?: boolean;
  allObjects?: MapObject[];
  walkMode?: boolean;
  walkArrival?: string;
  onWalkMode?: (enabled: boolean) => void;
  onWalkTransition?: (destination: MapObject) => void;
  routeControls?: ReactNode;
  routeLegs?: RouteLeg[];
  onTexture?: (surface: "floor" | "wall", url?: string) => void;
  undo?: () => void;
  redo?: () => void;
  onPlace?: (pieces: Piece[]) => void;
  onFinish?: (id: string) => void;
  onJoin?: (from: Position, to: Position) => void;
  onBreak?: (cell: Position) => void;
  onBreakWall?: (roomId: string, edgeIndex: number) => void;
  onBreakObject?: (id: string) => void;
  onPlaceInterior?: (kind: InteriorElement, location: { x: number; y: number; w: number; h: number; elevation: number; rotation: number }) => void;
  onFaceStair?: (id: string, direction: NonNullable<MapObject["stairDirection"]>) => void;
  onRotateInterior?: (id: string, rotation: number) => void;
  onReplaceBlock?: (cell: Position, pieces: Piece[]) => void;
  onPlaceWall?: (
    type: "wall" | "glass_wall",
    points: [number, number][],
    height: number,
    color?: string,
  ) => void;
  onMountOpening?: (
    hostEdge: string,
    p1: [number, number],
    p2: [number, number],
    kind: "door" | "window",
    layer: number,
    height: number,
    style?: MapObject["windowStyle"],
  ) => void;
  onPaint?: (target: { objectId?: string; cell?: Position }, color: string) => void;
};

const palette = Object.keys(colors) as ObjType[];

const button =
  "rounded border border-white/25 bg-slate-900/90 px-3 py-2 text-sm text-white hover:bg-slate-700";

const indoorFinishes: Partial<Record<ObjType, string>> = {
  corridor: "#ded8c7",
  entrance: "#c6c3b5",
  lobby: "#d2ccba",
  room: "#d0c4ae",
  lab: "#b9c6c4",
  restroom: "#c9d1cf",
  wall: "#e6dfd3",
};

function isDoorHeader(door: MapObject, block: RaisedBlock) {
  return door.type === "door" && !!door.points && door.points.length === 2
    && (block.type === "wall" || block.type === "glass_wall")
    && Math.abs(block.layer - (door.blockHeight ?? 2.1)) < 0.015
    && Math.abs(block.x - door.x) < 0.015 && Math.abs(block.y - door.y) < 0.015
    && Math.abs((block.w ?? unit.w) - door.w) < 0.015 && Math.abs((block.h ?? unit.h) - door.h) < 0.015;
}

function campusStairDirection(stair: MapObject) {
  if (stair.connector === "S-SOUTH" && stair.stairDirection === "south") return "north";
  if (stair.connector === "S-EAST" && stair.stairDirection === "east") return "west";
  return stair.stairDirection;
}

function liftPortal(lift: MapObject) {
  const group = new T.Group();
  const width = Math.min(2.2, lift.w * 0.9);
  const panel = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshLambertMaterial({ color }));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  panel(width, 2.55, 0.16, 0, 1.275, 0, "#48525b");
  for (const side of [-1, 1]) {
    panel(width * 0.415, 2.15, 0.04, side * width * 0.212, 1.075, -0.1, "#abb9c0");
  }
  panel(width * 0.25, 0.13, 0.04, 0, 2.35, -0.1, "#293e49");
  panel(0.07, 0.05, 0.03, 0, 2.35, -0.13, "#83dfbd");
  group.position.set(lift.x + lift.w / 2, lift.floorThickness ?? 0.01, lift.y + lift.h - 0.12);
  return group;
}

function planGeometry(o: MapObject, fixtures: MapObject[]) {
  const pts = o.points?.length
    ? o.points
    : [
        [o.x, o.y],
        [o.x + o.w, o.y],
        [o.x + o.w, o.y + o.h],
        [o.x, o.y + o.h],
      ];
  if (o.type === "outline") {
    const group = new T.Group();
    const mat = new T.MeshBasicMaterial({ color: o.color ?? "#f59e0b" });
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i],
        [nx, nz] = pts[(i + 1) % pts.length];
      const span = Math.hypot(nx - x, nz - z);
      if (span < 0.01) continue;
      const bar = new T.Mesh(new T.BoxGeometry(span + 0.12, 0.05, 0.14), mat);
      bar.position.set((x + nx) / 2, 0.025, (z + nz) / 2);
      bar.rotation.y = -Math.atan2(nz - z, nx - x);
      group.add(bar);
    }
    return group;
  }
  if (o.type === "door" || o.type === "window") {
    const group = new T.Group();
    group.userData["objectId"] = o.id;
    const base = o.type === "window" ? o.windowSill ?? 0.95 : 0;
    const opening = (width: number, depth: number) => o.type === "door"
      ? doorFrame(width, o.blockHeight ?? 2.1, depth, o.doorSwing)
      : windowFrame(width, o.blockHeight ?? 1.1, depth, o.windowStyle === "office");
    if (o.points && o.points.length >= 2) {
      const [x, z] = o.points[0],
        [nx, nz] = o.points[1];
      const span = Math.hypot(nx - x, nz - z);
      const frame = opening(Math.max(0.2, span), 0.16);
      frame.position.set((x + nx) / 2, base, (z + nz) / 2);
      frame.rotation.y = -Math.atan2(nz - z, nx - x);
      group.add(frame);
      const header = (o.doorWallHeight ?? 0) - (o.blockHeight ?? 2.1);
      if (header > 0.01) {
        const cap = new T.Mesh(new T.BoxGeometry(span, header, 0.16), new T.MeshLambertMaterial({ color: "#e6dfd3" }));
        cap.position.copy(frame.position);
        cap.position.y = (o.blockHeight ?? 2.1) + header / 2;
        cap.rotation.y = frame.rotation.y;
        group.add(cap);
      }
    } else {
      const frame = opening(Math.max(o.w, o.h), Math.min(0.18, o.w, o.h));
      frame.position.set(o.x + o.w / 2, base, o.y + o.h / 2);
      if (o.h > o.w) frame.rotation.y = Math.PI / 2;
      group.add(frame);
    }
    return group;
  }
  if (o.type === "wall" || o.type === "glass_wall") {
    const group = new T.Group();
    const wallPoints = o.points && o.points.length >= 2 ? o.points : o.w >= o.h
      ? [[o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]]
      : [[o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h]];
    for (let i = 1; i < wallPoints.length; i++) {
      const [x, z] = wallPoints[i - 1],
        [nx, nz] = wallPoints[i];
      const span = Math.hypot(nx - x, nz - z);
      if (span < 0.01) continue;
      const edge = new T.Group();
      edge.position.set(x, 0, z);
      edge.rotation.y = -Math.atan2(nz - z, nx - x);
      edge.userData["span"] = span;
      edge.userData["objectId"] = o.id;
      if (o.id) edge.userData["hostEdge"] = `${o.id}:${i - 1}`;
      edge.userData["mapOrigin"] = [x, z];
      const height = o.blockHeight ?? 3;
      const dx = (nx - x) / span, dz = (nz - z) / span;
      const openings = fixtures.flatMap((fixture) => {
        if (fixture.fixtureEdge && o.id && fixture.fixtureEdge !== `${o.id}:${i - 1}`) return [];
        const gap = wallDoorOpening(fixture, x, z, dx, dz, span);
        if (!gap) return [];
        const sill = fixture.type === "window" ? fixture.windowSill ?? 0.95 : 0;
        return [{ ...gap, sill, top: sill + (fixture.blockHeight ?? (fixture.type === "window" ? 1.1 : 2.1)) }];
      }).sort((a, b) => a.start - b.start || a.sill - b.sill);
      const panel = (start: number, end: number, base = 0, top = height) => {
        if (end - start < 0.001 || top - base < 0.001) return;
        if (o.type === "glass_wall") {
          const glass = windowFrame(end - start, top - base, 0.16);
          glass.position.set((start + end) / 2, base, 0);
          edge.add(glass);
        } else {
          const wall = new T.Mesh(new T.BoxGeometry(end - start, top - base, 0.16));
          wall.position.set((start + end) / 2, (top + base) / 2, 0);
          edge.add(wall);
        }
      };
      let cursor = 0;
      for (const gap of openings) {
        panel(cursor, gap.start);
        panel(Math.max(cursor, gap.start), gap.end, Math.min(height, gap.top));
        if (gap.sill > 0) panel(Math.max(cursor, gap.start), gap.end, 0, Math.min(height, gap.sill));
        cursor = Math.max(cursor, gap.end);
      }
      panel(cursor, span);
      group.add(edge);
    }
    return group;
  }
  const shape = new T.Shape(pts.map(([x, y]) => new T.Vector2(x, -y)));
  const slabDepth =
    o.floorThickness ??
    (/^(room|lab|restroom|corridor|lobby|entrance)$/.test(o.type) ? 0.08 : 0);
  const mesh = new T.Mesh(
    slabDepth > 0
      ? new T.ExtrudeGeometry(shape, { depth: slabDepth, bevelEnabled: false })
      : new T.ShapeGeometry(shape),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

export default function BlockBuilder(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const [interior, setInterior] = useState<InteriorElement | "office-window" | "">("");
  const [interiorRotation, setInteriorRotation] = useState(0);
  const [material, setMaterial] = useState<ObjType>("corridor");
  const [preset, setPreset] = useState<Preset | "">("");
  const [custom, setCustom] = useState<Partial<Record<ObjType, Size>>>({});
  const [customColors, setCustomColors] = useState<Partial<Record<ObjType, string>>>({});
  const [notice, setNotice] = useState("");
  const size = preset ? presets[preset] : (custom[material] ?? sizes[material] ?? unit);
  const activeColor = customColors[material] ?? colors[material];
  const [connect, setConnect] = useState(true);
  const [overview, setOverview] = useState(false);
  const [spreadFloors, setSpreadFloors] = useState(false);
  const overviewActive = useRef(false);
  const [showRoof, setShowRoof] = useState(true);
  const [liftStops, setLiftStops] = useState<MapObject[]>([]);
  const [spanStart, setSpanStart] = useState<[number, number] | null>(null);
  const selected = useRef({
    interior, interiorRotation,
    material,
    preset,
    size,
    connect,
    wallStart: spanStart,
    color: customColors[material],
    activeColor,
  });
  selected.current = {
    interior, interiorRotation,
    material,
    preset,
    size,
    connect,
    wallStart: spanStart,
    color: customColors[material],
    activeColor,
  };
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState("");
  const actions = useRef({
    refresh: () => {},
    showRouteStart: () => {},
    faceStair: () => {},
    viewEntrance: (_inside: boolean) => {},
    showAllFloors: (_active: boolean) => {},
    spreadFloors: (_spread: boolean) => {},
    setRoof: (_visible: boolean) => {},
    join: () => {},
    finish: () => {},
    edit: (_place: boolean) => {},
    move: (_key: string, _down: boolean) => {},
  });

  useEffect(() => {
    const root = host.current!;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true });
    } catch {
      setError(
        "3D rendering requires WebGL. Enable hardware acceleration in your browser to open the builder.",
      );
      return;
    }
    const touchDevice = window.matchMedia("(pointer: coarse)").matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio, touchDevice ? 1.25 : 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    const canvas = renderer.domElement;
    canvas.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
    root.append(canvas);
    let needsFrame = true;
    const scene = new T.Scene();
    const stacked = new T.Group();
    scene.add(stacked);
    let stackedObjects: MapObject[] | undefined;
    let groundsGroup: T.Group | undefined;
    const disposeTree = (rootNode: T.Object3D) => {
      rootNode.traverse((node) => {
        if (node instanceof T.Mesh) {
          if (node instanceof T.InstancedMesh) node.dispose();
          if (!node.geometry.userData?.["shared"]) {
            node.geometry.dispose();
          }
          if (node.material instanceof T.Material && !node.material.userData?.["shared"]) {
            node.material.dispose();
          }
        }
      });
    };
    const clearGrounds = () => {
      if (!groundsGroup) return;
      stacked.remove(groundsGroup);
      disposeTree(groundsGroup);
      groundsGroup = undefined;
    };
    const clearStack = (includeGrounds = true) => {
      if (includeGrounds) {
        clearGrounds();
        disposeTree(stacked);
        stacked.clear();
        return;
      }
      for (const child of [...stacked.children]) {
        if (child === groundsGroup) continue;
        stacked.remove(child);
        disposeTree(child);
      }
    };
    const defaultFloor = terrazzoTexture(renderer);
    const loader = new T.TextureLoader();
    const surfaceTextures: Partial<Record<"floor" | "wall", T.Texture>> = {};
    const surfaceUrls: Partial<Record<"floor" | "wall", string>> = {};
    function updateTextures() {
      let changed = false;
      for (const surface of ["floor", "wall"] as const) {
        const url = live.current.floor.surfaceTextures?.[surface];
        if (url === surfaceUrls[surface]) continue;
        changed = true;
        surfaceUrls[surface] = url;
        surfaceTextures[surface]?.dispose();
        surfaceTextures[surface] = url
          ? repeatSurface(loader.load(url, () => { needsFrame = true; }, undefined, () => setNotice("Could not load the saved surface texture.")), renderer)
          : undefined;
      }
      return changed;
    }
    scene.background = new T.Color("#abd0e3");
    scene.fog = new T.FogExp2("#d3e2e6", 0.007);
    const routeGroup = new T.Group();
    const routeMaterial = new T.MeshBasicMaterial({ color: "#177e91", side: T.DoubleSide });
    const markerMaterial = new T.MeshBasicMaterial({ color: "#e4fffa", side: T.DoubleSide });
    let routeSurfaces: MapObject[] = [];
    const routeLevel = (x: number, y: number) => routeSurfaces.reduce((top, o) => {
      if (!containsPoint(o, x, y)) return top;
      let height = o.floorThickness ?? 0;
      if (o.type === "stairs" || o.type === "escalator") {
        const direction = o.stairDirection ?? (o.w > o.h ? "east" : "south");
        const run = direction === "east" || direction === "west" ? o.w : o.h;
        const along = direction === "east" ? x - o.x : direction === "west" ? o.x + run - x
          : direction === "south" ? y - o.y : o.y + run - y;
        const climb = run - T.MathUtils.clamp(o.stairLanding ?? 0, 0, run * 0.6);
        const rise = o.blockHeight ?? 3;
        const count = T.MathUtils.clamp(Math.ceil(rise / 0.18), 3, 24);
        height = (o.floorThickness ?? 0.02) + rise * Math.min(count, 1 + Math.floor(along / climb * count)) / count;
      }
      return Math.max(top, height + 0.055);
    }, 0.055);
    scene.add(routeGroup);
    let displayedLegs: RouteLeg[] | undefined;
    const clearRoute = () => {
      for (const mesh of routeGroup.children as T.Mesh[]) {
        mesh.geometry.dispose();
        if (mesh instanceof T.InstancedMesh) mesh.dispose();
      }
      routeGroup.clear();
    };
    const renderRoute = (legs: RouteLeg[] | undefined) => {
      clearRoute();
      routeSurfaces = live.current.objects.filter((o) => !o.block && (o.floorThickness || o.type === "stairs" || o.type === "escalator"));
      for (const leg of legs ?? []) {
        const points = leg.points.filter(([x, y], index, all) =>
          index === 0 || x !== all[index - 1][0] || y !== all[index - 1][1]);
        if (points.length < 2) continue;
        const path = new T.CurvePath<T.Vector3>();
        const vertices = points.map(([x, y]) => new T.Vector3(x, 0, y));
        for (let i = 1; i < vertices.length; i++) path.add(new T.LineCurve3(vertices[i - 1], vertices[i]));
        const length = path.getLength();
        const steps = Math.max(2, Math.ceil(length / 0.12));
        const positions: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i <= steps; i++) {
          const at = i / steps;
          const p = path.getPoint(at);
          const tangent = path.getPoint(Math.min(1, at + 0.002)).sub(path.getPoint(Math.max(0, at - 0.002))).normalize();
          const y = routeLevel(p.x, p.z);
          positions.push(p.x + tangent.z * 0.095, y, p.z - tangent.x * 0.095,
            p.x - tangent.z * 0.095, y, p.z + tangent.x * 0.095);
          const j = i * 2;
          if (i) indices.push(j - 2, j, j - 1, j - 1, j, j + 1);
        }
        const ribbon = new T.BufferGeometry();
        ribbon.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
        ribbon.setIndex(indices);
        routeGroup.add(new T.Mesh(ribbon, routeMaterial));
        const arrow = new T.Shape()
          .moveTo(-0.055, -0.07).lineTo(0, -0.018).lineTo(0.055, -0.07)
          .lineTo(0.055, -0.015).lineTo(0, 0.07).lineTo(-0.055, -0.015).closePath();
        const arrowCount = Math.max(0, Math.ceil((length - 0.8) / 1.35));
        if (arrowCount) {
          const geometry = new T.ShapeGeometry(arrow);
          geometry.rotateX(Math.PI / 2);
          const arrows = new T.InstancedMesh(geometry, markerMaterial, arrowCount);
          const pose = new T.Object3D();
          for (let i = 0; i < arrowCount; i++) {
            const at = (0.6 + i * 1.35) / length;
            const p = path.getPoint(at);
            const direction = path.getPoint(Math.min(1, at + 0.002)).sub(p);
            pose.rotation.y = Math.atan2(direction.x, direction.z);
            pose.position.set(p.x, routeLevel(p.x, p.z) + 0.003, p.z);
            pose.updateMatrix();
            arrows.setMatrixAt(i, pose.matrix);
          }
          routeGroup.add(arrows);
        }
        for (const point of [vertices[0], vertices[vertices.length - 1]]) {
          const ring = new T.Mesh(new T.RingGeometry(0.12, 0.18, 24), markerMaterial);
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(point.x, routeLevel(point.x, point.z) + 0.004, point.z);
          routeGroup.add(ring);
        }
      }
    };
    const camera = new T.PerspectiveCamera(70, 1, 0.04, 450);
    camera.rotation.order = "YXZ";
    const arrival = live.current.objects.find((o) => o.id === live.current.walkArrival);
    const featuredEntrance = frontEntrance(live.current.objects);
    const spawn = arrival ?? featuredEntrance ??
      live.current.objects.find((o) => o.type === "entrance") ?? live.current.objects[0];
    camera.position.set((spawn?.x ?? 0) + 0.5, 2.8, (spawn?.y ?? 0) + 4);
    if (arrival) camera.position.set(arrival.x + arrival.w / 2, 1.65, arrival.y + arrival.h / 2);
    camera.rotation.x = -0.52;
    const viewEntrance = (inside: boolean) => {
      const entrance = frontEntrance(live.current.objects);
      const geometry = entrance && entranceFacade(entrance, live.current.floors);
      if (!geometry) return;
      const [x, z] = geometry.position(0.5);
      const [nx, nz] = geometry.outward;
      const distance = inside ? -Math.min(4.4, geometry.length * 0.31) : Math.max(5, geometry.length * 0.65);
      const offset = inside ? Math.min(1.8, geometry.length * 0.15) : 0;
      camera.position.set(x + nx * distance - nz * offset, 1.65, z + nz * distance + nx * offset);
      const desk = live.current.objects.find((o) => o.interiorElement === "reception");
      const reception = desk ? { x: desk.x + desk.w / 2, y: desk.y + desk.h / 2 }
        : entrance && receptionPlacement(entrance, live.current.objects);
      camera.lookAt(inside && reception ? (reception.x + x) / 2 : x, inside ? 1.95 : geometry.height * 0.43,
        inside && reception ? (reception.y + z) / 2 : z);
    };
    if (featuredEntrance && !arrival) viewEntrance(!!live.current.readOnly);
    scene.add(new T.HemisphereLight(0xfffdf6, 0xe8e1d2, 2.05));
    scene.add(new T.AmbientLight(0xfff8ec, 0.72));
    // Warm architectural bounce lights illuminating the entrance foyer and stairwell landings
    const foyerLight = new T.PointLight(0xffe8c2, 18, 36, 1.5);
    foyerLight.position.set(42, 3.2, 42);
    const northHallLight = new T.PointLight(0xfff2da, 14, 34, 1.5);
    northHallLight.position.set(70, 3.2, 20);
    const southHallLight = new T.PointLight(0xfff2da, 14, 34, 1.5);
    southHallLight.position.set(20, 3.2, 70);
    scene.add(foyerLight, northHallLight, southHallLight);
    const sun = new T.DirectionalLight(0xfff5dc, 2.15);
    sun.position.set(-45, 72, 55);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 260;
    sun.shadow.camera.left = -120;
    sun.shadow.camera.right = 120;
    sun.shadow.camera.top = 120;
    sun.shadow.camera.bottom = -120;
    scene.add(sun, sun.target);
    const fillLight = new T.DirectionalLight(0xd7e7ff, 0.55);
    fillLight.position.set(50, 38, -45);
    scene.add(fillLight);
    const ground = new T.Mesh(
      new T.PlaneGeometry(800, 800),
      new T.MeshStandardMaterial({ color: "#789169", roughness: 0.96, metalness: 0 }),
    );
    ground.receiveShadow = true;
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.25;
    const grid = new T.GridHelper(300, 300, 0x708371, 0x819780);
    grid.material.transparent = true;
    grid.material.opacity = 0.18;
    grid.position.y = 0.004;
    scene.add(ground, grid);
    // Floor overlays use the same bounds and center rotation as the SVG editor.
    const overlay = live.current.floor.overlay;
    let blueprint: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> | undefined;
    if (overlay?.url && overlay.visible !== false) {
      const texture = new T.TextureLoader().load(overlay.url, () => { needsFrame = true; });
      texture.colorSpace = T.SRGBColorSpace;
      const material = new T.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: overlay.opacity,
        depthWrite: false,
      });
      blueprint = new T.Mesh(new T.PlaneGeometry(overlay.w, overlay.h), material);
      blueprint.rotation.order = "YXZ";
      blueprint.rotation.x = -Math.PI / 2;
      blueprint.rotation.y = (-(overlay.rotation ?? 0) * Math.PI) / 180;
      blueprint.position.set(overlay.x + overlay.w / 2, 0.009, overlay.y + overlay.h / 2);
      scene.add(blueprint);
    }
    const cube = new T.BoxGeometry(1, 1, 1);
    const blockMat = new T.MeshLambertMaterial();
    const outline = new T.LineSegments(
      new T.EdgesGeometry(cube),
      new T.LineBasicMaterial({ color: 0xffffff }),
    );
    outline.scale.setScalar(1.012);
    scene.add(outline);
    const legacy = new T.Group();
    scene.add(legacy);
    let oldObjects: MapObject[] = [];
    const clearPlan = () => {
      legacy.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.LineLoop) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      legacy.clear();
    };
    let blocks: Piece[] = [];
    let mesh: T.InstancedMesh | undefined;
    let visibleBlockPieces: Piece[] = [];
    let visibleBlocks: T.InstancedMesh | undefined;
    const detail = new T.Group();
    scene.add(detail);
    const blockDetails = new T.Group();
    scene.add(blockDetails);
    function clearBlockDetails() {
      blockDetails.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          if (o.material instanceof T.Material && !o.material.userData?.["shared"]) {
            o.material.dispose();
          }
        }
      });
      blockDetails.clear();
    }
    const roof = new T.Group();
    let roofEnabled = true;
    roof.visible = roofEnabled;
    scene.add(roof);
    function clearRoof() {
      roof.traverse((o) => {
        if (o instanceof T.Mesh) {
          if (o instanceof T.InstancedMesh) o.dispose();
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      roof.clear();
    }
    function clearDetails() {
      detail.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          if (o.material instanceof T.Material && !o.material.userData?.["shared"]) {
            o.material.dispose();
          }
        }
      });
      detail.clear();
      if (visibleBlocks) {
        scene.remove(visibleBlocks);
        visibleBlocks.dispose();
      }
    }
    let oldBlocks: Floor["blocks"];
    let oldInteriors: MapObject[] = [];
    let lastFloor: Floor | undefined;
    let lastObjects: MapObject[] | undefined;
    let walkingSurfaces: MapObject[] = [];
    let connectors: MapObject[] = [];
    let collisionParts: { node: T.Object3D; bounds: T.Box3 }[] = [];
    function populateFloorPlan(
      target: T.Group,
      plan: MapObject[],
      fixtures: MapObject[],
      targetFloor: Floor,
      floorTexture: T.Texture,
      wallTexture?: T.Texture,
      tagPlan = false,
    ) {
      [...plan, ...campusClassroomWindows(plan)].forEach((o, i) => {
        if (o.openToSky) {
          if (targetFloor.level === 0) target.add(courtyardGarden(o));
          return;
        }
        if (SITE_TYPES.includes(o.type)) return;
        if (o.type === "stairs" && ["S-CENTER","S-SOUTH","S-EAST"].includes(o.connector ?? "")) return;
        const legacyHeader =
          o.type === "door" && !o.doorWallHeight && o.points?.length === 2
            ? targetFloor.blocks?.find((b) => isDoorHeader(o, b))
            : undefined;
        const shape = planGeometry(
          legacyHeader ? { ...o, doorWallHeight: legacyHeader.layer + (legacyHeader.height ?? unit.height) } : o,
          fixtures,
        );
        shape.position.y = o.floorThickness
          ? 0
          : /^(room|lab|restroom|corridor|lobby|entrance)$/.test(o.type)
            ? (targetFloor.level > 0 ? 0.006 : -0.074)
            : 0.006;
        if (tagPlan) {
          shape.userData["floorThickness"] = o.floorThickness;
          shape.userData["objectId"] = o.id;
        }
        if (o.type !== "glass_wall" && o.type !== "outline" && o.type !== "door" && o.type !== "window") {
          shape.traverse((part) => {
            if (part instanceof T.Mesh) {
              part.renderOrder = i + 1;
              part.castShadow = o.type === "wall";
              part.receiveShadow = true;
              part.material.dispose();
              const matMap =
                o.type === "wall"
                  ? wallTexture
                  : /^(room|lab|restroom|corridor|lobby|entrance)$/.test(o.type)
                    ? floorTexture
                    : undefined;
              part.material = new T.MeshStandardMaterial({
                color: /^#[0-9a-f]{3,8}$/i.test(o.color ?? "") ? o.color : indoorFinishes[o.type] ?? colors[o.type],
                ...(matMap ? { map: matMap } : {}),
                roughness: o.type === "wall" ? 0.86 : 0.55,
                metalness: 0.04,
                polygonOffset: true,
                polygonOffsetFactor: -1,
                polygonOffsetUnits: -1,
                depthWrite: true,
                side: T.DoubleSide,
              });
            }
          });
        }
        target.add(shape);
      });
    }
    function populateFloorDetails(
      target: T.Group,
      objects: MapObject[],
      plan: MapObject[],
      wallTexture?: T.Texture,
    ) {
      const level = live.current.floors.find(f => f.id === objects[0]?.floorId)?.level ?? 0;
      target.add(courtyardParapets(objects, level));
      const names = roomNameplates(objects);
      if (names) target.add(names);
      const wallFixtures = [...objects, ...campusClassroomWindows(plan)];
      for (const object of objects.filter((o) => o.interiorElement)) target.add(interiorElementModel(object));
      for (const lift of plan.filter((o) => o.type === "elevator")) target.add(lift.connector === "E1" ? campusLift(lift) : liftPortal(lift));
      for (const room of plan.filter(
        (o) =>
          ["room", "lab", "restroom"].includes(o.type) ||
          (!o.block && ["lobby", "corridor"].includes(o.type) && isCampusOffice(o)),
      ))
        target.add(roomShell(room, wallFixtures, wallTexture));
      for (const stair of plan.filter((o) => o.type === "stairs" || o.type === "escalator")) {
        if (Math.min(stair.w, stair.h) <= 0) continue;
        const campus = ["S-CENTER","S-SOUTH","S-EAST"].includes(stair.connector ?? "");
        if (campus) {
          target.add(campusStairWalls(stair, level));
          const threshold = level > 0 && stairThreshold(stair);
          if (threshold) target.add(threshold);
        }
        if (campus && live.current.floors.find(f => f.id === stair.floorId)?.level === 2) continue;
        const direction = campusStairDirection(stair);
        const model = stair.stairFlights ? tracedStairs(stair, STOREY_HEIGHT) : stairModel(
          stair.w,
          stair.h,
          campus ? STOREY_HEIGHT : stair.blockHeight ?? 3,
          stair.floorThickness ?? 0.02,
          direction,
          stair.stairLanding,
        );
        model.userData["stairId"] = stair.id;
        model.traverse((part) => {
          part.userData["walkThrough"] = true;
        });
        model.position.x = stair.x + stair.w / 2;
        model.position.z = stair.y + stair.h / 2;
        target.add(model);
      }
      target.traverse((part) => {
        if (part instanceof T.Mesh) {
          part.castShadow = !part.material.transparent;
          part.receiveShadow = true;
        }
      });
    }
    function refresh() {
      const { objects, floor, floors } = live.current;
      if (lastFloor === floor && lastObjects === objects) return;
      lastFloor = floor;
      lastObjects = objects;
      walkingSurfaces = objects.filter((o) => !o.block && !!o.floorThickness);
      connectors = objects.filter((o) => CONNECTORS.includes(o.type) && !!o.connector);
      needsFrame = true;
      const texturesChanged = updateTextures();
      const plan = objects.filter((o) => !SITE_TYPES.includes(o.type) && !o.interiorElement && (!o.block || o.type === "door" || (o.type === "window" && o.fixtureEdge)));
      const doors = plan.filter((o) => o.type === "door");
      const fixtures = plan.filter((o) => o.type === "door" || o.type === "window");
      const interiors = objects.filter((o) => o.interiorElement);
      const planChanged =
        texturesChanged ||
        plan.length !== oldObjects.length ||
        plan.some((o, i) => o !== oldObjects[i]);
      const interiorChanged =
        interiors.length !== oldInteriors.length ||
        interiors.some((o, i) => o !== oldInteriors[i]);
      oldBlocks = floor.blocks;
      if (planChanged) {
        clearPlan();
        populateFloorPlan(legacy, plan, fixtures, floor, surfaceTextures.floor ?? defaultFloor, surfaceTextures.wall, true);
        oldObjects = plan;
      }
      if (planChanged || interiorChanged) {
        clearDetails();
      clearBlockDetails();
        populateFloorDetails(detail, objects, plan, surfaceTextures.wall);
        oldInteriors = interiors;
        clearRoof();
        const entrance = frontEntrance(objects);
        const roofGroup = floorRoof(objects, entrance, floors, floor.level === Math.max(...floors.map(f => f.level)));
        roofGroup.traverse((part) => {
          if (part instanceof T.Mesh) {
            part.castShadow = true;
            part.receiveShadow = true;
          }
        });
        roof.add(roofGroup);
        if (objects.length) {
          const minX = Math.min(...objects.map((o) => o.x));
          const maxX = Math.max(...objects.map((o) => o.x + o.w));
          const minZ = Math.min(...objects.map((o) => o.y));
          const maxZ = Math.max(...objects.map((o) => o.y + o.h));
          const cx = (minX + maxX) / 2;
          const cz = (minZ + maxZ) / 2;
          const half = Math.max(45, (maxX - minX) * 0.75, (maxZ - minZ) * 0.75);
          sun.target.position.set(cx, 0, cz);
          sun.position.set(cx - half * 0.45, Math.max(55, half * 0.8), cz + half * 0.55);
          sun.shadow.camera.left = -half;
          sun.shadow.camera.right = half;
          sun.shadow.camera.top = half;
          sun.shadow.camera.bottom = -half;
          sun.shadow.camera.far = half * 3.5;
          sun.shadow.camera.updateProjectionMatrix();
          sun.target.updateMatrixWorld();
        }
        renderer.shadowMap.needsUpdate = true;
      } else if (visibleBlocks) {
        scene.remove(visibleBlocks);
        visibleBlocks.dispose();
        visibleBlocks = undefined;
      }
      clearBlockDetails();
      blocks = [
        ...objects
          .filter((o) => o.block && !o.interiorElement && o.type !== "door" && !(o.type === "window" && o.fixtureEdge))
          .map((o) => ({
            x: o.x,
            y: o.y,
            layer: 0,
            type: o.type,
            w: o.w,
            h: o.h,
            height: o.blockHeight ?? 1,
            color: o.color,
          })),
        ...(floor.blocks ?? []).filter((b) => !plan.some((o) => isDoorHeader(o, b))).map((b) => ({ ...unit, ...b })),
      ].filter((b) => {
        if (b.type !== "window") return true;
        const alongX = b.w >= b.h;
        const x = b.x + (alongX ? 0 : b.w / 2), y = b.y + (alongX ? b.h / 2 : 0);
        const span = alongX ? b.w : b.h;
        return !doors.some((door) => {
          const opening = wallDoorOpening(door, x, y, Number(alongX), Number(!alongX), span);
          return opening && b.layer < opening.top;
        });
      });

      if (mesh) {
        scene.remove(mesh);
        mesh.dispose();
      }
      mesh = new T.InstancedMesh(cube, blockMat, blocks.length);
      visibleBlocks = new T.InstancedMesh(cube, blockMat, blocks.length);
      visibleBlockPieces = [];
      let count = 0;
      const matrix = new T.Matrix4(),
        tint = new T.Color();
      blocks.forEach((b, i) => {
        mesh!.setMatrixAt(
          i,
          matrix
            .makeScale(b.w, b.height, b.h)
            .setPosition(b.x + b.w / 2, b.layer + b.height / 2, b.y + b.h / 2),
        );
        if ((b.type === "wall" || b.type === "glass_wall") && b.layer === 0) {
          const alongX = b.w >= b.h;
          const x = b.x + (alongX ? 0 : b.w / 2), y = b.y + (alongX ? b.h / 2 : 0);
          const span = alongX ? b.w : b.h;
          if (fixtures.some((fixture) => wallDoorOpening(fixture, x, y, Number(alongX), Number(!alongX), span))) {
            const model = planGeometry({
              id: "", floorId: floor.id, type: b.type, name: "", x: b.x, y: b.y, w: b.w, h: b.h,
              points: [[x, y], [x + (alongX ? span : 0), y + (alongX ? 0 : span)]], blockHeight: b.height,
            }, fixtures);
            model.userData["blockCell"] = { x: b.x, y: b.y, layer: b.layer };
            model.traverse((part) => { if (part.userData["span"]) part.userData["mountBlock"] = b; });
            model.traverse((part) => {
              if (!(part instanceof T.Mesh)) return;
              if (b.type === "wall") {
                part.material.dispose();
                part.material = new T.MeshLambertMaterial({ color: b.color ?? indoorFinishes.wall, map: surfaceTextures.wall });
              }
              part.scale.z = (alongX ? b.h : b.w) / 0.16;
            });
            blockDetails.add(model);
            return;
          }
        }
        if (
          b.type === "urinal" ||
          b.type === "window" ||
          b.type === "glass_wall" ||
          b.type === "door" || b.type === "stairs" || b.type === "escalator"
        ) {
          const model = b.type === "stairs" || b.type === "escalator"
            ? stairModel(b.w, b.h, b.height, b.layer) : fixtureModel(b);
          if (b.type === "stairs" || b.type === "escalator") {
            model.position.x = b.x + b.w / 2;
            model.position.z = b.y + b.h / 2;
          }
          model.userData["blockCell"] = { x: b.x, y: b.y, layer: b.layer };
          if (b.type === "glass_wall") model.userData["mountBlock"] = b;
          blockDetails.add(model);
        }
        else {
          visibleBlockPieces.push(b);
          visibleBlocks!.setMatrixAt(count, matrix);
          visibleBlocks!.setColorAt(count++, tint.set(b.color ?? colors[b.type]));
        }
      });
      visibleBlocks.count = count;
      scene.add(visibleBlocks);
      if (live.current.walkMode) {
        collisionParts = [...legacy.children, ...detail.children, ...blockDetails.children, visibleBlocks]
          .filter(node => !node.userData["stairId"])
          .map(node => ({ node, bounds: new T.Box3().setFromObject(node) }));
      }
    }
    const ray = new T.Raycaster();
    ray.far = 300;
    const center = new T.Vector2();
    let entryModel: T.Object3D | undefined;
    const sceneHits = () => ray.intersectObjects(entryModel
      ? [entryModel, ...detail.children, ...blockDetails.children, ...legacy.children] : [...detail.children, ...blockDetails.children, ...legacy.children], true);
    const findWallHit = () => {
      const wall = findSceneWallHit(sceneHits(), false);
      return wall?.edge ? { hit: wall.hit, edge: wall.edge } : null;
    };
    let mountProblem = "";
    function target() {
      mountProblem = "";
      camera.updateMatrixWorld();
      ray.setFromCamera(center, camera);
      if (
        !selected.current.preset &&
        (selected.current.material === "window" || selected.current.material === "door")
      ) {
        const isDoor = selected.current.material === "door";
        const officeWindow = selected.current.interior === "office-window";
        // The builder also keeps uncut hit boxes for block editing. Window placement must
        // use the visible scene so a hidden box cannot intercept the wall under the crosshair.
        const wall = findSceneWallHit(sceneHits(), true);
        const blockHit = visibleBlocks && ray.intersectObject(visibleBlocks)[0];
        const nearWall = wall && (!blockHit || wall.hit.distance <= blockHit.distance + 0.01) ? wall : null;
        const wallHit = nearWall?.hit;
        const edge = nearWall?.edge;
        const windowsAndDoors = officeWindow ? [
          ...live.current.objects,
          ...blocks.filter((b) => b.type === "window" || b.type === "door").map((b): MapObject => ({
            id: "", floorId: live.current.floor.id, name: "", type: b.type, x: b.x, y: b.y, w: b.w, h: b.h,
            blockHeight: b.height, windowSill: b.layer,
          })),
        ] : [];
        if (officeWindow && nearWall && !edge) {
          mountProblem = "That surface blocks the wall behind it. Aim at a clear part of the wall.";
          return null;
        }
        if (edge && wallHit && edge.userData["hostEdge"]) {
          const span = Number(edge.userData["span"]);
          const requested = selected.current.size;
          const size = selected.current.interior === "office-window" && span >= 1.2
            ? { ...requested, w: Math.min(requested.w, span - 0.14) } : requested;
          const hostEdge = edge.userData["hostEdge"] as string | undefined;
          const side = Math.abs(Math.sin(edge.rotation.y));
          if (span >= size.w && hostEdge) {
            const local = edge.worldToLocal(wallHit.point.clone());
            local.x = T.MathUtils.clamp(local.x, size.w / 2, span - size.w / 2);
            local.z = 0;
            const center = edge.localToWorld(local.clone());
            const origin = edge.userData["mapOrigin"] as [number, number];
            const mountPoint = (x: number): [number, number] => [
              origin[0] + x * Math.cos(edge.rotation.y), origin[1] - x * Math.sin(edge.rotation.y),
            ];
            const p1 = mountPoint(local.x - size.w / 2);
            const p2 = mountPoint(local.x + size.w / 2);
            const w = side > 0.999 ? size.h : size.w,
              h = side > 0.999 ? size.w : size.h;
            const layer = isDoor
              ? 0
              : selected.current.interior === "office-window" ? 0.85 : T.MathUtils.clamp(center.y - size.height / 2, 0.05, 3 - size.height - 0.05);
            if (officeWindow && windowOverlapsOpening(windowsAndDoors, p1, p2, layer, size.height)) {
              mountProblem = "A window or door already occupies this spot. Aim farther along the wall.";
              return null;
            }
            return {
              hit: null,
              next: { x: center.x - w / 2, y: center.z - h / 2, layer },
              mounted: { w, h, height: size.height },
              hostEdge, p1, p2,
            };
          }
        }
        const mountedBlock = edge?.userData["mountBlock"] as Piece | undefined;
        const block = mountedBlock ?? (blockHit?.instanceId !== undefined ? visibleBlockPieces[blockHit.instanceId] : undefined);
        const blockPoint = mountedBlock ? wallHit?.point : blockHit?.point;
        if (block && blockPoint && (!edge || mountedBlock)) {
          const b = block;
          const requested = selected.current.size;
          const span = Math.max(b.w, b.h);
          const size = selected.current.interior === "office-window" && span >= 1.2
            ? { ...requested, w: Math.min(requested.w, span - 0.14) } : requested;
          if (
            (b.type === "wall" || b.type === "glass_wall") &&
            (isDoor ? b.height >= 0.5 : b.height >= size.height + 0.1) &&
            Math.max(b.w, b.h) >= size.w
          ) {
            const mountHeight = isDoor ? Math.min(size.height, b.height) : size.height;
            const layer = isDoor
              ? b.layer
              : T.MathUtils.clamp(
                  selected.current.interior === "office-window" ? b.layer + 0.85 : blockPoint.y - mountHeight / 2,
                  b.layer + 0.05,
                  b.layer + b.height - mountHeight - 0.05,
                );
            const alongX = b.w >= b.h;
            const x = alongX ? T.MathUtils.clamp(blockPoint.x - size.w / 2, b.x, b.x + b.w - size.w) : b.x;
            const y = alongX ? b.y : T.MathUtils.clamp(blockPoint.z - size.w / 2, b.y, b.y + b.h - size.w);
            const start: [number, number] = alongX ? [x, y + b.h / 2] : [x + b.w / 2, y];
            const end: [number, number] = alongX ? [start[0] + size.w, start[1]] : [start[0], start[1] + size.w];
            if (officeWindow && windowOverlapsOpening(windowsAndDoors, start, end, layer, mountHeight)) {
              mountProblem = "A window or door already occupies this spot. Aim farther along the wall.";
              return null;
            }
            return {
              hit: b,
              next: { x, y, layer },
              mounted: { w: alongX ? size.w : b.w, h: alongX ? b.h : size.w, height: mountHeight },
              wallBlock: b,
            };
          }
        }
        if (officeWindow) return null;
      }
      const hit = mesh && ray.intersectObject(mesh)[0];
      if (selected.current.preset) {
        const p = ray.ray.intersectPlane(plane, point);
        const room =
          p &&
          p.distanceTo(camera.position) <= ray.far &&
          live.current.objects.find(
            (o) =>
              !o.block &&
              (o.type === "room" || o.type === "lab" || o.type === "restroom") &&
              containsPoint(o, p.x, p.z),
          );
        if (room)
          return {
            hit: hit?.instanceId === undefined ? null : blocks[hit.instanceId],
            next: { x: room.x, y: room.y, layer: 0 },
            room,
          };
      }
      const slab = ray.intersectObjects(
        legacy.children.filter((child) => child.userData["floorThickness"]),
        false,
      )[0];
      if (slab && (!hit || slab.distance < hit.distance)) {
        const size = selected.current.size;
        return {
          hit: null,
          next: {
            x: slab.point.x - size.w / 2,
            y: slab.point.z - size.h / 2,
            layer: slab.object.userData["floorThickness"] as number,
          },
        };
      }
      if (hit && hit.instanceId !== undefined && hit.face) {
        const b = blocks[hit.instanceId],
          n = hit.face.normal;
        const { size, connect, material, preset } = selected.current;
        // On thin floor tiles, the top rim is easier to aim at than the vertical face.
        if (connect && !preset && material === b.type && n.y > 0.5 && b.height <= 0.3) {
          const u = (hit.point.x - b.x) / b.w - 0.5;
          const v = (hit.point.z - b.y) / b.h - 0.5;
          if (Math.max(Math.abs(u), Math.abs(v)) > 0.3) {
            const next = { x: b.x, y: b.y, layer: b.layer };
            if (Math.abs(u) > Math.abs(v)) next.x += u > 0 ? b.w : -size.w;
            else next.y += v > 0 ? b.h : -size.h;
            if (!blocks.some((other) => overlaps(other, { ...next, ...size })))
              return { hit: b, next };
          }
        }
        const along = (pos: number, start: number, span: number, length: number) =>
          start +
          Math.max(0, Math.min(Math.round((pos - start - length / 2) * 10) / 10, span - length));
        return {
          hit: b,
          next: {
            x:
              n.x > 0.5
                ? b.x + b.w
                : n.x < -0.5
                  ? b.x - size.w
                  : along(hit.point.x, b.x, b.w, size.w),
            y:
              n.z > 0.5
                ? b.y + b.h
                : n.z < -0.5
                  ? b.y - size.h
                  : along(hit.point.z, b.y, b.h, size.h),
            layer:
              n.y > 0.5
                ? b.layer + b.height
                : n.y < -0.5
                  ? b.layer - size.height
                  : along(hit.point.y, b.layer, b.height, size.height),
          },
        };
      }
      const nearestEdge = (px: number, pz: number, maxDist = 0.45) => {
        let best: { p1: [number, number]; p2: [number, number]; angle: number; span: number; dist: number } | null = null;
        const size = selected.current.size;
        for (const o of live.current.objects) {
          if (o.block || o.type === "wall" || o.type === "glass_wall" || o.type === "door" || o.type === "window" || o.type === "poi" || o.type === "label") continue;
          const pts = o.points?.length
            ? o.points
            : [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
          for (let i = 0; i < pts.length; i++) {
            const a = pts[i], b = pts[(i + 1) % pts.length];
            const dx = b[0] - a[0], dz = b[1] - a[1];
            const len = Math.hypot(dx, dz);
            if (len < 0.2) continue;
            const ux = dx / len, uz = dz / len;
            const t = (px - a[0]) * ux + (pz - a[1]) * uz;
            if (t < -0.2 || t > len + 0.2) continue;
            const projX = a[0] + T.MathUtils.clamp(t, 0, len) * ux;
            const projZ = a[1] + T.MathUtils.clamp(t, 0, len) * uz;
            const dist = Math.hypot(px - projX, pz - projZ);
            if (dist <= maxDist && (!best || dist < best.dist)) {
              const span = Math.min(len, size.w);
              const centerT = T.MathUtils.clamp(t, span / 2, len - span / 2);
              const p1: [number, number] = [+(a[0] + (centerT - span / 2) * ux).toFixed(2), +(a[1] + (centerT - span / 2) * uz).toFixed(2)];
              const p2: [number, number] = [+(a[0] + (centerT + span / 2) * ux).toFixed(2), +(a[1] + (centerT + span / 2) * uz).toFixed(2)];
              best = { p1, p2, angle: Math.atan2(dz, dx), span, dist };
            }
          }
        }
        return best;
      };
      const p = ray.ray.intersectPlane(plane, point);
      if (p && p.distanceTo(camera.position) <= ray.far) {
        const { size, preset, connect, material, wallStart: ws } = selected.current;
        if (!preset && ws) {
          const px = +p.x.toFixed(2),
            pz = +p.z.toFixed(2);
          if (material === "wall" || material === "glass_wall") {
            const span = Math.max(0.2, Math.hypot(px - ws[0], pz - ws[1]));
            const angle = Math.atan2(pz - ws[1], px - ws[0]);
            return {
              hit: null,
              next: { x: (ws[0] + px) / 2 - span / 2, y: (ws[1] + pz) / 2 - size.h / 2, layer: 0 },
              rotated: {
                w: span,
                h: size.h,
                height: size.height,
                angle,
                p1: ws,
                p2: [px, pz] as [number, number],
              },
            };
          }
          const rawW = +Math.abs(px - ws[0]).toFixed(2),
            rawH = +Math.abs(pz - ws[1]).toFixed(2);
          const w = rawW < 0.25 ? size.w : rawW,
            h = rawH < 0.25 ? size.h : rawH;
          const x = rawW < 0.25 ? +(ws[0] - size.w / 2).toFixed(2) : Math.min(ws[0], px);
          const y = rawH < 0.25 ? +(ws[1] - size.h / 2).toFixed(2) : Math.min(ws[1], pz);
          return {
            hit: null,
            next: { x, y, layer: 0 },
            spanBox: { w, h, height: size.height },
          };
        }
        if (!preset && (material === "wall" || material === "glass_wall")) {
          const edge = nearestEdge(p.x, p.z);
          if (edge) {
            return {
              hit: null,
              next: { x: (edge.p1[0] + edge.p2[0]) / 2 - edge.span / 2, y: (edge.p1[1] + edge.p2[1]) / 2 - size.h / 2, layer: 0 },
              rotated: { w: edge.span, h: size.h, height: size.height, angle: edge.angle, p1: edge.p1, p2: edge.p2 },
            };
          }
        }
        const at = {
          x: Math.round((p.x - size.w / 2) * 10) / 10,
          y: Math.round((p.z - size.h / 2) * 10) / 10,
          layer: 0,
        };
        return {
          hit: null,
          next: connect && !preset ? snapBeside(at, size, material, blocks) : at,
        };
      }
      return null;
    }
    const plane = new T.Plane(new T.Vector3(0, 1, 0), 0),
      point = new T.Vector3();
    const interiorRay = new T.Raycaster();
    const interiorHit = new T.Vector3();
    const surfacePlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    function aimedDetail(key: "stairId" | "objectId") {
      camera.updateMatrixWorld();
      interiorRay.setFromCamera(center, camera);
      const hit = interiorRay.intersectObjects(
        visibleBlocks ? [legacy, detail, blockDetails, visibleBlocks] : [legacy, detail, blockDetails],
        true,
      )
        .find((item) => !(item.object instanceof T.Mesh) || item.object.geometry.type !== "ShapeGeometry");
      if (!hit) return undefined;
      let node: T.Object3D | null = hit.object;
      while (node && node !== detail) {
        const id = node.userData[key] as string | undefined;
        if (id) return live.current.objects.find((o) => o.id === id);
        node = node.parent;
      }
      return undefined;
    }
    function faceStair() {
      if (live.current.readOnly || live.current.walkMode || overviewActive.current) return;
      const item = aimedDetail("objectId");
      if (item?.interiorElement) {
        const cx = item.x + item.w / 2, cz = item.y + item.h / 2;
        const deg = Math.round((Math.atan2(camera.position.x - cx, camera.position.z - cz) * 180) / Math.PI);
        live.current.onRotateInterior?.(item.id, deg);
        setNotice(`${INTERIOR_ELEMENTS[item.interiorElement].name} now faces you.`);
        return;
      }
      const stair = aimedDetail("stairId");
      if (!stair) { setNotice("Aim at a stair or interior element (like Ganesha idol) first."); return; }
      if (stair.stairFlights) { setNotice("This stair follows the lift and landings on the blueprint."); return; }
      live.current.onFaceStair?.(stair.id, stairDirectionFacing(stair.x + stair.w / 2, stair.y + stair.h / 2, camera.position.x, camera.position.z));
      setNotice("The bottom step now faces your position.");
    }
    function interiorPlacement() {
      const { interior: kind, interiorRotation: rotation } = selected.current;
      if (!kind || kind === "office-window") return null;
      camera.updateMatrixWorld();
      interiorRay.setFromCamera(center, camera);
      const support = kind === "ganesha" ? aimedDetail("objectId") : undefined;
      const plinth = support?.interiorElement === "plinth" ? support : undefined;
      if (!plinth && (!interiorRay.ray.intersectPlane(surfacePlane, interiorHit) || interiorHit.distanceTo(camera.position) > ray.far)) return null;
      const dimensions = INTERIOR_ELEMENTS[kind];
      const turned = rotation % 180 !== 0;
      const w = turned ? dimensions.h : dimensions.w, h = turned ? dimensions.w : dimensions.h;
      const x = plinth ? plinth.x + plinth.w / 2 : Math.round(interiorHit.x * 10) / 10;
      const y = plinth ? plinth.y + plinth.h / 2 : Math.round(interiorHit.z * 10) / 10;
      const finalRotation =
        kind === "ganesha"
          ? Math.round((Math.atan2(camera.position.x - x, camera.position.z - y) * 180) / Math.PI)
          : rotation;
      const elevation = plinth ? (plinth.interiorElevation ?? 0) + (plinth.blockHeight ?? INTERIOR_ELEMENTS.plinth.height)
        : walkingSurfaces.reduce((top, area) => containsPoint(area, x, y) ? Math.max(top, area.floorThickness ?? 0) : top, 0) + 0.014;
      return { kind, height: dimensions.height, location: { x: x - w / 2, y: y - h / 2, w, h, elevation, rotation: finalRotation } };
    }
    const findSiteHit = () => {
      const grounds = stacked.getObjectByName("campus-grounds");
      if (!grounds) return undefined;
      camera.updateMatrixWorld();
      ray.setFromCamera(center, camera);
      for (const hit of ray.intersectObject(grounds, true)) {
        const ids = hit.object.userData["objectIds"] as string[] | undefined;
        const id =
          ids && hit.instanceId !== undefined
            ? ids[hit.instanceId]
            : (hit.object.userData["objectId"] as string | undefined);
        if (id) return { id, distance: hit.distance };
      }
      return undefined;
    };
    function edit(place: boolean) {
      if (live.current.readOnly || live.current.walkMode || overviewActive.current) return;
      const kind = selected.current.interior;
      if (place && kind && kind !== "office-window") {
        const placement = interiorPlacement();
        if (placement) { live.current.onPlaceInterior?.(placement.kind, placement.location); setNotice(""); }
        else setNotice("Aim at the floor to place this element.");
        return;
      }
      const aim = target();
      if (!place) {
        const element = aimedDetail("objectId");
        if (element?.interiorElement) { live.current.onBreakObject?.(element.id); setNotice(""); return; }
        const wall = findWallHit();
        const blockHit = mesh && ray.intersectObject(mesh)[0];
        if (wall && (!blockHit || wall.hit.distance <= blockHit.distance + 0.01)) {
          if (
            wall.edge.userData["roomId"] !== undefined &&
            wall.edge.userData["edgeIndex"] !== undefined
          ) {
            live.current.onBreakWall?.(
              wall.edge.userData["roomId"] as string,
              wall.edge.userData["edgeIndex"] as number,
            );
            setNotice("");
            return;
          }
          if (wall.edge.userData["blockCell"]) {
            live.current.onBreak?.(wall.edge.userData["blockCell"] as Position);
            setNotice("");
            return;
          }
          if (wall.edge.userData["objectId"]) {
            live.current.onBreakObject?.(wall.edge.userData["objectId"] as string);
            setNotice("");
            return;
          }
        }
        const siteHit = findSiteHit();
        if (siteHit && (!blockHit || siteHit.distance <= blockHit.distance + 0.01)) {
          live.current.onBreakObject?.(siteHit.id);
          setNotice("Removed campus site element.");
          return;
        }
        if (aim?.hit) {
          live.current.onBreak?.(aim.hit);
          setNotice("");
        } else {
          setNotice("Aim at a wall, block, or site element to delete it.");
        }
        return;
      }
      if (!aim) {
        setNotice(kind === "office-window"
          ? mountProblem || "Aim directly at a wall. A white frame appears when the window fits."
          : "Aim down at the floor or at a block to place a piece.");
        return;
      }
      const { size, preset, material, color } = selected.current;
      if (kind === "office-window" && (!aim.mounted || (!aim.hostEdge && !aim.wallBlock))) {
        setNotice("Aim at a wall to mount the office window.");
        return;
      }
      if (aim.rotated && (material === "wall" || material === "glass_wall")) {
        live.current.onPlaceWall?.(
          material,
          [aim.rotated.p1, aim.rotated.p2],
          aim.rotated.height,
          color,
        );
        setSpanStart(null);
        setNotice("");
        return;
      }
      if (aim.spanBox) {
        live.current.onPlace?.([{ ...aim.next, ...aim.spanBox, type: material, color, ...(SITE_TYPES.includes(material) ? { surface: true } : {}) }]);
        setSpanStart(null);
        setNotice("");
        return;
      }
      if (aim.mounted) {
        const mountType = material === "door" ? "door" : "window";
        if (aim.hostEdge && aim.p1 && aim.p2) {
          live.current.onMountOpening?.(
            aim.hostEdge,
            aim.p1,
            aim.p2,
            mountType,
            aim.next.layer,
            aim.mounted.height,
            kind === "office-window" ? "office" : undefined,
          );
          setNotice("");
          return;
        }
        const pane: Piece = { ...aim.next, ...aim.mounted, type: mountType, windowStyle: kind === "office-window" ? "office" : undefined };
        if (aim.wallBlock) {
          const b = aim.wallBlock;
          const pieces: Piece[] = [pane];
          if (pane.layer > b.layer + 0.01)
            pieces.push({
              x: pane.x,
              y: pane.y,
              w: pane.w,
              h: pane.h,
              layer: b.layer,
              height: pane.layer - b.layer,
              type: b.type,
            });
          if (b.layer + b.height > pane.layer + pane.height + 0.01)
            pieces.push({
              x: pane.x,
              y: pane.y,
              w: pane.w,
              h: pane.h,
              layer: pane.layer + pane.height,
              height: b.layer + b.height - (pane.layer + pane.height),
              type: b.type,
            });
          if (b.w >= b.h) {
            if (pane.x > b.x + 0.01)
              pieces.push({
                x: b.x,
                y: b.y,
                w: pane.x - b.x,
                h: b.h,
                layer: b.layer,
                height: b.height,
                type: b.type,
              });
            if (b.x + b.w > pane.x + pane.w + 0.01)
              pieces.push({
                x: pane.x + pane.w,
                y: b.y,
                w: b.x + b.w - (pane.x + pane.w),
                h: b.h,
                layer: b.layer,
                height: b.height,
                type: b.type,
              });
          } else {
            if (pane.y > b.y + 0.01)
              pieces.push({
                x: b.x,
                y: b.y,
                w: b.w,
                h: pane.y - b.y,
                layer: b.layer,
                height: b.height,
                type: b.type,
              });
            if (b.y + b.h > pane.y + pane.h + 0.01)
              pieces.push({
                x: b.x,
                y: pane.y + pane.h,
                w: b.w,
                h: b.y + b.h - (pane.y + pane.h),
                layer: b.layer,
                height: b.height,
                type: b.type,
              });
          }
          live.current.onReplaceBlock?.(b, pieces);
          setNotice("");
          return;
        }
        const pieces: Piece[] = [pane];
        if (pane.layer > 0.01)
          pieces.push({ ...pane, type: "wall", layer: 0, height: pane.layer });
        if (3 > pane.layer + pane.height + 0.01)
          pieces.push({
            ...pane,
            type: "wall",
            layer: pane.layer + pane.height,
            height: 3 - pane.layer - pane.height,
          });
        if (pieces.some((p) => blocks.some((b) => overlaps(p, b)))) {
          setNotice("This opening overlaps another block.");
          return;
        }
        live.current.onPlace?.(pieces);
        setNotice("");
        return;
      }
      if (preset && aim.room) {
        const pieces = fittedFurniture(aim.room, preset, live.current.objects);
        if (!pieces.length) {
          setNotice("No clear space for more furniture.");
          return;
        }
        live.current.onPlace?.(pieces);
        setNotice("Fitted " + presets[preset].name + " to " + aim.room.name);
        return;
      }
      if (aim.next.layer < 0 || (preset && aim.next.layer !== 0)) {
        setNotice("Aim at the ground to place this piece.");
        return;
      }
      if (SITE_TYPES.includes(material)) {
        live.current.onPlace?.([{ ...aim.next, ...size, type: material, color, surface: true }]);
        setNotice(`Placed ${TYPE_LABEL[material]}.`);
        return;
      }
      if (blocks.some((b) => overlaps(b, { ...aim.next, ...size }))) {
        setNotice("Placement overlaps another block.");
        return;
      }
      setNotice("");
      live.current.onPlace?.(
        preset ? roomPieces(preset, aim.next) : [{ ...aim.next, ...size, type: material, color }],
      );
    }
    const keys = new Set<string>();
    const move = (key: string, down: boolean) => {
      if (down) keys.add(key);
      else keys.delete(key);
    };
    function join() {
      if (live.current.readOnly || live.current.walkMode || overviewActive.current) return;
      const piece = target()?.hit;
      if (!piece) {
        setNotice("Aim at the existing block you want to connect.");
        return;
      }
      const next = snapBeside(
        piece,
        piece,
        piece.type,
        blocks.filter((b) => b !== piece),
      );
      if (next.x === piece.x && next.y === piece.y) {
        setNotice("Already aligned, or no matching block close enough.");
        return;
      }
      live.current.onJoin?.(piece, next);
      setNotice("");
    }
    function finish() {
      if (!live.current.onFinish) return;
      camera.updateMatrixWorld();
      ray.setFromCamera(center, camera);
      const p = ray.ray.intersectPlane(plane, point);
      const area =
        p &&
        [...live.current.objects]
          .reverse()
          .find((o) => canFinishFloor(o) && containsPoint(o, p.x, p.z));
      if (!area) {
        setNotice("Aim inside a mapped entrance, corridor, lobby, room, lab or restroom.");
        return;
      }
      live.current.onFinish(area.id);
      setNotice("Finished floor: " + (area.name || TYPE_LABEL[area.type]));
    }
    function paint() {
      if (live.current.readOnly || overviewActive.current || !live.current.onPaint) return;
      camera.updateMatrixWorld();
      ray.setFromCamera(center, camera);
      const wall = findWallHit();
      const blockHit = mesh && ray.intersectObject(mesh)[0];
      if (wall && wall.edge.userData["objectId"] && (!blockHit || wall.hit.distance <= blockHit.distance + 0.01)) {
        live.current.onPaint(
          { objectId: wall.edge.userData["objectId"] as string },
          selected.current.activeColor,
        );
        setNotice("Painted wall.");
        return;
      }
      if (blockHit && blockHit.instanceId !== undefined) {
        live.current.onPaint({ cell: blocks[blockHit.instanceId] }, selected.current.activeColor);
        setNotice("Painted block.");
        return;
      }
      const siteHit = findSiteHit();
      if (siteHit) {
        live.current.onPaint({ objectId: siteHit.id }, selected.current.activeColor);
        setNotice("Painted campus site element.");
        return;
      }
      const floorHit = ray.intersectObjects(
        legacy.children.filter((c) => c.userData["objectId"] || c.userData["floorThickness"]),
        false,
      )[0];
      if (floorHit && floorHit.object.userData["objectId"]) {
        live.current.onPaint(
          { objectId: floorHit.object.userData["objectId"] as string },
          selected.current.activeColor,
        );
        setNotice("Painted area.");
        return;
      }
      setNotice("Aim at a wall, corridor, or block to paint it.");
    }
    const rotate = () => {
      if (selected.current.interior && selected.current.interior !== "office-window") {
        setInteriorRotation((angle) => (angle + 90) % 360);
        return;
      }
      if (selected.current.preset) return;
      const m = selected.current.material;
      setCustom((last) => {
        const cur = last[m] ?? sizes[m] ?? unit;
        return { ...last, [m]: { ...cur, w: cur.h, h: cur.w } };
      });
    };
    const toggleWallSpan = () => {
      if (live.current.readOnly || live.current.walkMode || overviewActive.current) return;
      if (selected.current.wallStart) {
        setSpanStart(null);
        setNotice("");
        return;
      }
      if (["door", "window", "urinal", "poi", "label"].includes(selected.current.material)) {
        setNotice("Span mode is for walls, corridors, and floor areas.");
        return;
      }
      camera.updateMatrixWorld();
      ray.setFromCamera(center, camera);
      const p = ray.ray.intersectPlane(plane, point);
      if (!p || p.distanceTo(camera.position) > ray.far) {
        setNotice("Aim at the floor to start a span.");
        return;
      }
      setPreset("");
      setSpanStart([+p.x.toFixed(2), +p.z.toFixed(2)]);
      setNotice(
        selected.current.material === "wall" || selected.current.material === "glass_wall"
          ? "Wall start set — aim at end point and click or press E."
          : "Corner 1 set — aim at opposite corner and click or press E.",
      );
    };
    const savedView = { position: new T.Vector3(), rotation: new T.Quaternion() };
    let envelopeAreas: MapObject[] = [];
    let spreadActive = false;
    let stackNonBlocks: MapObject[] = [];
    let stackSiteObjects: MapObject[] = [];
    let lastStackFloorId = "";
    let lastVisKey = "";
    function rebuildStack() {
      const { allObjects, floor, floors } = live.current;
      const source = allObjects ?? live.current.objects;
      if (stackedObjects === source) return;
      const ranked = [...floors].sort((a, b) => a.level - b.level);
      const groundObjects = source.filter(o => o.floorId === ranked[0]?.id);
      const siteObjects = groundObjects.filter(o => SITE_TYPES.includes(o.type));
      const nonBlocks = source.filter(
        (o) => !SITE_TYPES.includes(o.type) && (!o.block || o.type === "door" || (o.type === "window" && o.fixtureEdge)),
      );
      const buildingChanged =
        lastStackFloorId !== floor.id ||
        nonBlocks.length !== stackNonBlocks.length ||
        nonBlocks.some((o, i) => o !== stackNonBlocks[i]);
      const siteChanged =
        siteObjects.length !== stackSiteObjects.length ||
        siteObjects.some((o, i) => o !== stackSiteObjects[i]);

      if (!buildingChanged && !siteChanged) {
        stackedObjects = source;
        return;
      }

      stackedObjects = source;
      lastVisKey = "";

      if (buildingChanged) {
        clearStack(false);
        entryModel = undefined;
        stackNonBlocks = nonBlocks;
        lastStackFloorId = floor.id;
        const baseIndex = ranked.findIndex((item) => item.id === floor.id);
        const entrance = frontEntrance(groundObjects);
        const envelope = groundObjects.filter(o => o.type === "outline");
        envelopeAreas = envelope;
        ranked.forEach((other, index) => {
          const objects = source.filter(o => o.floorId === other.id);
          const outlines = objects.filter(o => o.type === "outline");
          const footprints = entrance && envelope.length === 1 && !objects.some(o => o.openToSky) ? envelope : outlines.length ? outlines
            : objects.filter(o => ["room", "lab", "restroom", "lobby", "corridor"].includes(o.type));
          const level = new T.Group();
          level.userData["floorOffset"] = index - baseIndex;
          level.userData["topStorey"] = index === ranked.length - 1;
          level.position.y = (index - baseIndex) * (spreadActive ? 8.5 : STOREY_HEIGHT);
          for (const footprint of footprints) {
            const storey = exteriorStorey(footprint, entrance, floors, index === 0, index === ranked.length - 1, objects);
            storey.traverse((part) => {
              if (part instanceof T.Mesh) {
                part.castShadow = !part.material.transparent;
                part.receiveShadow = true;
              }
            });
            level.add(storey);
          }
          if (other.id !== floor.id && objects.length) {
            const interiorGroup = new T.Group();
            interiorGroup.name = "storey-interior";
            const plan = objects.filter((o) => !SITE_TYPES.includes(o.type) && !o.interiorElement && (!o.block || o.type === "door" || (o.type === "window" && o.fixtureEdge)));
            const fixtures = plan.filter((o) => o.type === "door" || o.type === "window");
            populateFloorPlan(interiorGroup, plan, fixtures, other, surfaceTextures.floor ?? defaultFloor, surfaceTextures.wall, false);
            populateFloorDetails(interiorGroup, objects, plan, surfaceTextures.wall);
            level.add(interiorGroup);
          }
          if (index === 0 && entrance) {
            const frontage = campusEntranceModel(entrance, floors, groundObjects, surfaceTextures.floor ?? defaultFloor);
            if (frontage) { frontage.name = "campus-entrance"; level.add(frontage); entryModel = frontage; }
          }
          stacked.add(level);
        });
      }

      if (siteChanged || !groundsGroup) {
        clearGrounds();
        stackSiteObjects = siteObjects;
        if (groundObjects.some((o) => o.openToSky || SITE_TYPES.includes(o.type))) {
          groundsGroup = buildCampusGrounds(groundObjects);
          groundsGroup.position.y = -ranked.findIndex((item) => item.id === floor.id) * (spreadActive ? 8.5 : STOREY_HEIGHT);
          stacked.add(groundsGroup);
          ground.visible = false;
          grid.visible = false;
        }
      }
      if (groundsGroup) {
        const baseIndex = ranked.findIndex((item) => item.id === floor.id);
        groundsGroup.userData["floorOffset"] = -baseIndex;
        groundsGroup.position.y = -baseIndex * (spreadActive ? 8.5 : STOREY_HEIGHT);
      }
    };
    const showAllFloors = (active: boolean) => {
      if (active === overviewActive.current) return;
      overviewActive.current = active;
      if (active) {
        savedView.position.copy(camera.position);
        savedView.rotation.copy(camera.quaternion);
        rebuildStack();
        const lowest = [...live.current.floors].sort((a,b) => a.level-b.level)[0];
        const entrance = frontEntrance((live.current.allObjects ?? []).filter(o => o.floorId === lowest?.id));
        const front = entrance && entranceFacade(entrance, live.current.floors);
        if (front) {
          const [x,z] = front.position(0.5), [nx,nz] = front.outward;
          const base = Number(stacked.children[0]?.userData["floorOffset"] ?? 0) * STOREY_HEIGHT;
          const height = live.current.floors.length * STOREY_HEIGHT;
          const distance = Math.max(18, height * 1.8, front.length * 1.2);
          camera.position.set(x + nx*distance, base + height*0.75, z + nz*distance);
          camera.lookAt(x, base + height*0.48, z);
        } else {
          camera.position.y += 8;
          camera.rotation.x = -0.48;
        }
      } else {
        spreadActive = false;
        camera.position.copy(savedView.position);
        camera.quaternion.copy(savedView.rotation);
        for (const level of stacked.children) level.position.y = level.userData["floorOffset"] * STOREY_HEIGHT;
      }

      const hasGrounds = Boolean(groundsGroup);
      ground.visible = !hasGrounds && (!overviewActive.current || live.current.floor.level === Math.min(...live.current.floors.map(f => f.level)));
      grid.visible = !active && !hasGrounds;
      roof.visible = !active && roofEnabled;
      lastVisKey = "";
      renderer.shadowMap.needsUpdate = true;
      needsFrame = true;
    };
    function showBuildingAtCamera() {
      const outside = envelopeAreas.length > 0 && !envelopeAreas.some(o => containsPoint(o, camera.position.x, camera.position.z));
      const visKey = `${outside ? 1 : 0}:${overviewActive.current ? 1 : 0}:${roofEnabled ? 1 : 0}:${spreadActive ? 1 : 0}`;
      if (visKey === lastVisKey) return;
      lastVisKey = visKey;
      const hasGrounds = Boolean(groundsGroup);
      ground.visible = !hasGrounds;
      if (hasGrounds) grid.visible = false;
      else if (live.current.objects.some(o => o.openToSky)) grid.visible = outside && !overviewActive.current;
      const allFloorsLive = hasGrounds || live.current.objects.some(o => o.openToSky);
      for (const level of stacked.children) {
        if (level === groundsGroup) { level.visible = true; continue; }
        const current = level.userData["floorOffset"] === 0;
        const above = Number(level.userData["floorOffset"]) > 0;
        level.visible = allFloorsLive || overviewActive.current || current || outside || (above && roofEnabled) || level.getObjectByName("campus-entrance") !== undefined;
        for (const part of level.children) {
          const isInterior = part.name === "storey-interior";
          part.visible = allFloorsLive || part.name === "campus-entrance" || part.name === "campus-grounds" || isInterior || overviewActive.current || outside || current || (above && roofEnabled);
          const cap = part.getObjectByName("storey-cap");
          if (cap) {
            const top = level.userData["topStorey"] === true;
            cap.visible = !spreadActive && (top ? roofEnabled : (overviewActive.current || outside || above || (current && roofEnabled)));
          }
        }
      }
      renderer.shadowMap.needsUpdate = true;
    }
    actions.current = {
      refresh: () => {
        refresh();
        rebuildStack();
        collisionParts = collisionParts.filter(p => p.node.name !== "campus-entrance");
        if (entryModel && (live.current.walkMode || live.current.onWalkMode)) {
          entryModel.updateWorldMatrix(true, true);
          collisionParts.push({node: entryModel, bounds: new T.Box3().setFromObject(entryModel)});
        }
        needsFrame = true;
      },
      faceStair,
      viewEntrance,
      showAllFloors,
      spreadFloors: (spread) => {
        spreadActive = spread;
        for (const level of stacked.children) {
        if (level === groundsGroup) {
          level.position.y = -Math.max(0, live.current.floor.level) * (spread ? 8.5 : STOREY_HEIGHT);
          continue;
        }
        level.position.y = Number(level.userData["floorOffset"]) * (spread ? 8.5 : STOREY_HEIGHT);
      }
        lastVisKey = "";
        showBuildingAtCamera();
        needsFrame = true;
      },
      showRouteStart: () => {
        const points = live.current.routeLegs?.[0]?.points;
        if (!points?.length) return;
        const [x, y] = points[0];
        const [nextX, nextY] = points.find(([px, py]) => Math.hypot(px - x, py - y) > 1.5)
          ?? points[points.length - 1];
        camera.position.set(x, routeLevel(x, y) + 1.65, y);
        camera.lookAt(nextX, routeLevel(nextX, nextY) + 0.35, nextY);
        needsFrame = true;
      },
      setRoof: (visible: boolean) => {
        roofEnabled = visible;
        roof.visible = visible && !overviewActive.current;
        lastVisKey = "";
        renderer.shadowMap.needsUpdate = true;
        needsFrame = true;
      },
      edit,
      move,
      join,
      finish,
    };
    const keyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).matches("select,input"))
        return;
      if (
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "Space",
          "KeyC",
          "ShiftLeft",
          "ShiftRight",
          "ArrowLeft",
          "ArrowRight",
          "ArrowUp",
          "ArrowDown",
        ].includes(e.code)
      ) {
        e.preventDefault();
        move(e.code, true);
      }
      if (e.code === "KeyF" && !e.repeat) finish();
      if (e.code === "KeyG" && !e.repeat) join();
      if (e.code === "KeyP" && !e.repeat) paint();
      if (e.code === "KeyU" && !e.repeat) faceStair();
      if (e.code === "KeyR" && !e.repeat && !live.current.readOnly) rotate();
      if (e.code === "KeyT" && !e.repeat && !live.current.readOnly) toggleWallSpan();
      if (
        (e.code === "KeyX" || e.code === "Delete" || e.code === "Backspace") &&
        !e.repeat &&
        !live.current.readOnly
      ) {
        e.preventDefault();
        edit(false);
      }
      if (e.code === "KeyE" && !e.repeat && !live.current.readOnly) {
        e.preventDefault();
        edit(true);
      }
      if (/^Digit[1-9]$/.test(e.code)) {
        setInterior("");
        setPreset("");
        setSpanStart(null);
        setMaterial(palette[Number(e.code.slice(-1)) - 1]);
      }
    };
    const keyUp = (e: KeyboardEvent) => move(e.code, false);
    const reset = () => keys.clear();
    const lockChange = () => {
      setLocked(document.pointerLockElement === canvas);
      reset();
    };
    const turn = (dx: number, dy: number) => {
      camera.rotation.y -= dx * 0.0024;
      camera.rotation.x = T.MathUtils.clamp(camera.rotation.x - dy * 0.0024, -1.53, 1.53);
    };
    const mouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === canvas) turn(e.movementX, e.movementY);
    };
    let last: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      if (document.pointerLockElement === canvas) {
        if (e.button === 0 || e.button === 2) edit(e.button === 0);
        return;
      }
      if (e.button === 0 && e.pointerType === "mouse" && selected.current.interior === "office-window" &&
        !overviewActive.current && !live.current.readOnly && !live.current.walkMode) {
        edit(true);
      }
      last = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
      if (e.pointerType === "mouse") canvas.requestPointerLock?.()?.catch(() => {});
    };
    const drag = (e: PointerEvent) => {
      if (!last || document.pointerLockElement === canvas) return;
      turn(e.clientX - last.x, e.clientY - last.y);
      last = { x: e.clientX, y: e.clientY };
    };
    const up = () => {
      last = null;
    };
    canvas.onpointerdown = down;
    canvas.onpointermove = drag;
    canvas.onpointerup = up;
    canvas.onpointercancel = up;
    canvas.oncontextmenu = (e) => e.preventDefault();
    document.addEventListener("mousemove", mouseMove);
    document.addEventListener("pointerlockchange", lockChange);
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", reset);
    const resize = new ResizeObserver(() => {
      renderer.setSize(root.clientWidth, root.clientHeight, false);
      camera.aspect = root.clientWidth / Math.max(1, root.clientHeight);
      camera.updateProjectionMatrix();
      needsFrame = true;
    });
    resize.observe(root);
    const previousCamera = new T.Vector3(NaN, NaN, NaN);
    const previousRotation = new T.Quaternion();
    const collisionRay = new T.Raycaster();
    const moveDirection = new T.Vector3();
    let lastSelection = selected.current;
    let lastWalkMode = false;
    let connectorLatch = !!arrival;
    let liftId: string | undefined;
    const canStep = (dx: number, dz: number) => {
      const distance = Math.hypot(dx, dz);
      if (!distance) return true;
      moveDirection.set(dx / distance, 0, dz / distance);
      collisionRay.set(camera.position, moveDirection);
      collisionRay.far = distance + 0.22;
      const nearby = collisionParts.filter(part => part.bounds.distanceToPoint(camera.position) <= collisionRay.far);
      return !collisionRay.intersectObjects(nearby.map(part => part.node), true)
        .some((hit) => !hit.object.userData["walkThrough"]);
    };
    let prev = performance.now();
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
      turn(axis("ArrowRight", "ArrowLeft") * 650 * dt, axis("ArrowDown", "ArrowUp") * 650 * dt);
      const f = axis("KeyW", "KeyS"),
        r = axis("KeyD", "KeyA"),
        yaw = camera.rotation.y;
      const speed = live.current.walkMode
        ? (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 8.5 : 5.2)
        : (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 18 : 7);
      const step = (dt * speed) / Math.max(1, Math.hypot(f, r));
      const dx = (Math.cos(yaw) * r - Math.sin(yaw) * f) * step;
      const dz = (-Math.sin(yaw) * r - Math.cos(yaw) * f) * step;
      const walking = !!live.current.walkMode && !overviewActive.current;
      if (walking && (dx || dz || !lastWalkMode || needsFrame)) {
        if (canStep(dx, 0)) camera.position.x += dx;
        if (canStep(0, dz)) camera.position.z += dz;
        const { x, z } = camera.position;
        const connector = connectors.find((o) => containsPoint(o, x, z));
        const surface = walkingSurfaces.reduce((top, o) => containsPoint(o, x, z) ? Math.max(top, o.floorThickness ?? 0) : top, 0);
        let progress = 0, climbInput = 0;
        if (connector && connector.type === "stairs") {
          const direction = campusStairDirection(connector) ?? (connector.w > connector.h ? "east" : "south");
          const acrossX = direction === "east" || direction === "west";
          const run = acrossX ? connector.w : connector.h;
          const span = acrossX ? connector.h : connector.w;
          const rawRun = direction === "east" ? (x - connector.x) / connector.w
            : direction === "west" ? 1 - (x - connector.x) / connector.w
            : direction === "south" ? (z - connector.y) / connector.h : 1 - (z - connector.y) / connector.h;
          climbInput = direction === "east" ? dx : direction === "west" ? -dx : direction === "south" ? dz : -dz;
          if (connector.stairFlights?.length) {
            const flights = connector.stairFlights;
            const total = flights.reduce((sum, flight) => sum + flight.steps, 0);
            let completed = 0;
            for (const [index, flight] of flights.entries()) {
              const next = flights[index+1];
              const within = x >= flight.x && x <= flight.x+flight.w && z >= flight.y && z <= flight.y+flight.h;
              if (within) {
                const fx = (x-flight.x)/flight.w, fz = (z-flight.y)/flight.h;
                const dir = flight.direction;
                const fraction = dir === "east" ? fx : dir === "west" ? 1-fx : dir === "north" ? 1-fz : fz;
                progress = (completed+fraction*flight.steps)/total;
                climbInput = dir === "east" ? dx : dir === "west" ? -dx : dir === "north" ? -dz : dz;
                break;
              }
              completed += flight.steps;
              if (next && x < flights[0].x && (index === 0 ? z > next.y+next.h : z < flight.y)) {
                progress = completed/total;
                break;
              }
            }
          } else if (span >= 2.0 && run >= 2.8) {
            const landingD = connector.stairLanding && connector.stairLanding > 0
              ? Math.min(run * 0.45, connector.stairLanding)
              : Math.max(1.2, Math.min(run * 0.34, 2.8));
            const climbFrac = (run - landingD) / run;
            const lateral = acrossX
              ? (direction === "east" ? 1 - (z - connector.y) / span : (z - connector.y) / span)
              : (direction === "south" ? (x - connector.x) / span : 1 - (x - connector.x) / span);
            if (rawRun >= climbFrac) {
              progress = 0.5;
            } else if (lateral >= 0.5) {
              progress = 0.5 * (rawRun / climbFrac);
            } else {
              progress = 0.5 + 0.5 * (1 - rawRun / climbFrac);
              climbInput = -climbInput;
            }
          } else {
            progress = rawRun;
          }
        }
        camera.position.y = surface + 1.65 + (connector?.type === "stairs" ? progress * (connector.blockHeight ?? (connector.connector?.startsWith("S-") ? STOREY_HEIGHT : 3)) : 0);
        if (!connector || (connector.type === "stairs" && progress > 0.3 && progress < 0.7)) connectorLatch = false;
        const nextLift = connector?.type === "elevator" ? connector.id : undefined;
        if (nextLift !== liftId) {
          liftId = nextLift;
          if (nextLift && document.pointerLockElement === canvas) document.exitPointerLock();
          setLiftStops(connector && nextLift ? linkedDestinations(connector, live.current.allObjects ?? []) : []);
        }
        if (connector && !connectorLatch && (dx || dz)) {
          const level = (floorId: string) => live.current.floors.find((floor) => floor.id === floorId)?.level ?? 0;
          const candidates = linkedDestinations(connector, live.current.allObjects ?? [])
            .sort((a, b) => Math.abs(level(a.floorId) - live.current.floor.level) - Math.abs(level(b.floorId) - live.current.floor.level));
          const destination = connector.type === "stairs"
            ? candidates.find((o) => level(o.floorId) > live.current.floor.level ? progress >= 0.72 && climbInput > 0 : progress <= 0.28 && climbInput < 0)
            : connector.type === "elevator" ? undefined : candidates[0];
          if (destination) {
            connectorLatch = true;
            live.current.onWalkTransition?.(destination);
          }
        }
      } else if (!walking) {
        camera.position.x += dx;
        camera.position.z += dz;
        camera.position.y = Math.max(0.35, camera.position.y + dt * speed * (Number(keys.has("Space")) - Number(keys.has("KeyC"))));
      }
      const routeChanged = displayedLegs !== live.current.routeLegs;
      if (!needsFrame && !routeChanged && lastSelection === selected.current && lastWalkMode === walking
          && previousCamera.equals(camera.position) && previousRotation.equals(camera.quaternion)) return;
      needsFrame = false;
      previousCamera.copy(camera.position);
      previousRotation.copy(camera.quaternion);
      lastSelection = selected.current;
      lastWalkMode = walking;
      const elevation = live.current.objects.some(o => o.openToSky) ? -live.current.floor.level * STOREY_HEIGHT : 0;
      ground.position.set(Math.floor(camera.position.x), elevation, Math.floor(camera.position.z));
      grid.position.set(ground.position.x, elevation + 0.004, ground.position.z);
      showBuildingAtCamera();
      const canEdit = !live.current.readOnly && !walking && !overviewActive.current;
      const prop = canEdit ? interiorPlacement() : null;
      const aim = canEdit && !prop ? target() : null;
      outline.visible = !!prop || !!aim;
      if (prop) {
        const { x, y, w, h, elevation } = prop.location;
        outline.rotation.y = 0;
        outline.position.set(x + w / 2, elevation + prop.height / 2, y + h / 2);
        outline.scale.set(w, prop.height, h);
      } else if (aim?.p1 && aim.p2 && aim.hostEdge && aim.mounted) {
        const [x, z] = aim.p1, [nx, nz] = aim.p2;
        outline.rotation.y = -Math.atan2(nz - z, nx - x);
        outline.position.set((x + nx) / 2, aim.next.layer + aim.mounted.height / 2, (z + nz) / 2);
        outline.scale.set(Math.hypot(nx - x, nz - z), aim.mounted.height, 0.2);
      } else if (aim) {
        const c = aim.next;
        const height = aim.mounted?.height ?? selected.current.size.height;
        const { w, h } = aim.rotated ?? aim.spanBox ?? aim.mounted ?? aim.room ?? selected.current.size;
        outline.rotation.y = aim.rotated ? -aim.rotated.angle : 0;
        outline.position.set(c.x + w / 2, c.layer + height / 2, c.y + h / 2);
        outline.scale.set(w, height, h);
      }
      if (displayedLegs !== live.current.routeLegs) {
        displayedLegs = live.current.routeLegs;
        renderRoute(displayedLegs);
        if (live.current.readOnly && !arrival && !overviewActive.current && displayedLegs?.length) actions.current.showRouteStart();
      }
      renderer.render(scene, camera);
    });
    return () => {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      renderer.setAnimationLoop(null);
      resize.disconnect();
      document.removeEventListener("mousemove", mouseMove);
      document.removeEventListener("pointerlockchange", lockChange);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", reset);
      clearPlan();
      mesh?.dispose();
      clearDetails();
      clearBlockDetails();
      clearRoof();
      clearStack();
      blueprint?.material.map?.dispose();
      blueprint?.material.dispose();
      blueprint?.geometry.dispose();
      cube.dispose();
      blockMat.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      grid.dispose();
      outline.geometry.dispose();
      outline.material.dispose();
      clearRoute();
      routeMaterial.dispose();
      markerMaterial.dispose();
      defaultFloor.dispose();
      surfaceTextures.floor?.dispose();
      surfaceTextures.wall?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, []);
  useEffect(() => {
    actions.current.refresh();
  }, [props.objects, props.floor, props.allObjects]);
  useEffect(() => {
    actions.current.setRoof(showRoof);
  }, [showRoof]);
  return (
    <section
      aria-label="First-person block builder"
      className="fixed inset-0 z-50 bg-slate-900 text-white"
    >
      <div ref={host} className="absolute inset-0" />
      <div className="absolute inset-x-3 top-3 flex flex-wrap items-center gap-2">
        <button className={button} onClick={props.onExit}>
          {props.readOnly ? "Back to student map" : "Back to map editor"}
        </button>
        <select
          className={button}
          aria-label="Building floor"
          value={props.floor.id}
          onChange={(e) => { if (e.target.value !== props.floor.id) props.onFloor(e.target.value); }}
        >
          {props.floors.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        {props.floors.length > 1 && props.allObjects && <button className={button} aria-pressed={overview}
          onClick={() => {

            actions.current.showAllFloors(!overview);
            setSpreadFloors(false);
            setOverview(!overview);
          }}>{overview ? "Single floor" : "All floors"}</button>}
        {overview && <label className={button}>
          <input type="checkbox" checked={spreadFloors} onChange={(e) => {
            setSpreadFloors(e.target.checked);
            actions.current.spreadFloors(e.target.checked);
          }} /> Spread floors
        </label>}
        {!overview && !props.readOnly && props.onFaceStair &&
          <button className={button} title="Aim at a stair or interior element (such as Ganesha idol) and press U, or click here"
            onClick={() => actions.current.faceStair()}>Face toward me (U)</button>}
        {!overview && props.walkMode && liftStops.map(stop =>
          <button className={button} key={stop.id} onClick={() => props.onWalkTransition?.(stop)}>
            Lift to {props.floors.find(f => f.id === stop.floorId)?.name}
          </button>)}
        {!overview && props.routeControls}
        {!overview && frontEntrance(props.objects) && <>
          <button className={button} onClick={() => {
            if (props.allObjects && props.floors.length > 1) { actions.current.showAllFloors(true); setSpreadFloors(false); setOverview(true); }
            else actions.current.viewEntrance(false);
          }}>Entrance exterior</button>
          <button className={button} onClick={() => { setShowRoof(true); actions.current.viewEntrance(true); }}>Entrance interior</button>
        </>}
        {!overview && props.onWalkMode && <button className={button} aria-pressed={props.walkMode} onClick={() => props.onWalkMode?.(!props.walkMode)}>
          {props.walkMode ? "End walk test" : "Walk test"}
        </button>}
        {props.onTexture && <details className={button}>
          <summary className="cursor-pointer">Surface textures</summary>
          {(["floor", "wall"] as const).map((surface) => <div key={surface} className="mt-2 flex items-center gap-2">
            <label className="capitalize">{surface}
              <input type="file" className="ml-2 max-w-56" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (!file) return;
                try { props.onTexture?.(surface, await readSurfaceTexture(file)); setNotice("Texture applied."); }
                catch (error) { setNotice(error instanceof Error ? error.message : "Could not apply texture."); }
              }} />
            </label>
            {props.floor.surfaceTextures?.[surface] && <button className={button} onClick={() => props.onTexture?.(surface)}>Reset</button>}
          </div>)}
        </details>}
        {!!props.routeLegs?.length && <button className={button} onClick={() => actions.current.showRouteStart()}>
          Jump to route
        </button>}
        {props.readOnly && !overview && <label className={button}>
          <input type="checkbox" checked={showRoof} onChange={e => setShowRoof(e.target.checked)} /> Show roof
        </label>}
        {!props.readOnly && (
          <>
            <label className={button}>
              <input
                type="checkbox"
                checked={connect}
                onChange={(e) => setConnect(e.target.checked)}
              />{" "}
              Connect same blocks
            </label>
            <label className={button}>
              <input
                type="checkbox"
                checked={showRoof}
                onChange={(e) => setShowRoof(e.target.checked)}
              />{" "}
              Show roof
            </label>
            <button className={button} onClick={() => actions.current.finish()}>
              Finish floor to edges (F)
            </button>
            <button className={button} onClick={() => actions.current.join()}>
              Join aimed block (G)
            </button>
            <button className={button} onClick={props.undo}>
              Undo
            </button>
            <button className={button} onClick={props.redo}>
              Redo
            </button>
          </>
        )}
      </div>
      {error ? (
        <p role="alert" className="absolute inset-x-8 top-1/3 text-center">
          {error}
        </p>
      ) : (
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 font-mono text-2xl text-white drop-shadow-md"
        >
          +
        </span>
      )}
      <div className="absolute inset-x-3 bottom-3 mx-auto flex max-w-3xl flex-col items-center gap-2">
        <div className="flex flex-wrap justify-center gap-1">
          {!locked &&
            [
              ["←", "KeyA"],
              ["↑", "KeyW"],
              ["↓", "KeyS"],
              ["→", "KeyD"],
              ["Rise", "Space"],
              ["Lower", "KeyC"],
            ].filter(([, key]) => overview || !props.walkMode || !["Space", "KeyC"].includes(key)).map(([label, key]) => (
              <button
                className={button + " touch-none"}
                key={key}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  actions.current.move(key, true);
                }}
                onLostPointerCapture={() => actions.current.move(key, false)}
              >
                {label}
              </button>
            ))}
          {!overview && !props.readOnly && !locked && (
            <>
              <button className={button} onClick={() => actions.current.edit(true)}>
                Place
              </button>
              <button className={button} onClick={() => actions.current.edit(false)}>
                Break
              </button>
            </>
          )}
        </div>
        {notice && (
          <p role="status" className={button}>
            {notice}
          </p>
        )}
        {!overview && !props.readOnly && !props.walkMode && (
          <div className="flex max-w-full flex-wrap justify-center items-center gap-2 rounded bg-slate-950/90 p-2">
            <select
              aria-label="Room preset"
              className={button}
              value={preset}
              onChange={(e) => {
                setInterior("");
                setPreset(e.target.value as Preset | "");
                setNotice("");
              }}
            >
              <option value="">Individual block</option>
              {Object.entries(presets).map(([key, p]) => (
                <option key={key} value={key}>
                  {p.name} &middot; {p.w} &times; {p.h} m
                </option>
              ))}
            </select>
            {!preset && (
              <>
                <label className="ml-1 flex items-center gap-1" title="Pick color for this material">
                  <input
                    aria-label="Block color"
                    className="h-7 w-7 cursor-pointer rounded border border-white/40 bg-transparent p-0"
                    type="color"
                    value={activeColor}
                    onInput={(e) => {
                      const val = e.currentTarget.value;
                      setCustomColors((last) => ({ ...last, [material]: val }));
                    }}
                  />
                  {customColors[material] && (
                    <button
                      type="button"
                      className="text-xs text-white/70 hover:text-white"
                      title="Reset color"
                      onClick={() =>
                        setCustomColors((last) => {
                          const next = { ...last };
                          delete next[material];
                          return next;
                        })
                      }
                    >
                      ✕
                    </button>
                  )}
                </label>
                <select className={button} aria-label="Interior element" value={interior} onChange={(e) => {
                  const kind = e.target.value as typeof interior;
                  setInterior(kind);
                  setPreset("");
                  setSpanStart(null);
                  setInteriorRotation(0);
                  if (kind === "office-window") {
                    setMaterial("window");
                    setCustom((current) => ({ ...current, window: { w: 3.4, h: 0.16, height: 1.66 } }));
                  }
                }}>
                  <option value="">Interior elements</option>
                  <option value="office-window">Large office window</option>
                  {Object.entries(INTERIOR_ELEMENTS).map(([id, element]) => <option key={id} value={id}>{element.name}</option>)}
                </select>
                {interior && interior !== "office-window" && <button className={button}
                  onClick={() => setInteriorRotation((angle) => (angle + 90) % 360)}>Rotate element (R)</button>}
                <select
                  aria-label="Block material"
                  className={button}
                  value={material}
                  onChange={(e) => {
                    const next = e.target.value as ObjType;
                    setInterior("");
                    setMaterial(next);
                    if (["door", "window", "urinal", "poi", "label"].includes(next)) setSpanStart(null);
                  }}
                >
                  {palette.map((type, i) => (
                    <option key={type} value={type}>
                      {SITE_TYPES.includes(type) ? "Site · " : i < 9 ? i + 1 + " · " : ""}
                      {TYPE_LABEL[type]}
                    </option>
                  ))}
                </select>
                {(["w", "h", "height"] as const).map((axis, i) => (
                  <label className="flex flex-col text-xs" key={axis}>
                    {["Width", "Depth", "Height"][i]} (m)
                    <input
                      key={material + ":" + size.w + ":" + size.h}
                      className="w-16 rounded bg-slate-800 px-1 py-1 text-white"
                      type="number"
                      min=".01"
                      max="100"
                      step="any"
                      defaultValue={size[axis]}
                      onInput={(e) => {
                        const n = e.currentTarget.valueAsNumber;
                        if (Number.isFinite(n) && n >= 0.01 && n <= 100)
                          setCustom((last) => ({
                            ...last,
                            [material]: {
                              ...(last[material] ?? sizes[material] ?? unit),
                              [axis]: n,
                            },
                          }));
                      }}
                      onBlur={(e) => {
                        e.currentTarget.value = String(size[axis]);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                    />
                  </label>
                ))}
              </>
            )}
          </div>
        )}
        <p className="rounded bg-slate-950/80 px-3 py-1 text-center text-xs">
          {locked ? "Esc releases mouse" : "Click to capture mouse or drag to look"} · WASD move ·
          {props.walkMode && !overview ? "Follow the stairs to change floors or choose a stop inside a lift."
            : "Space / C fly ? Shift sprint"}
          {!props.readOnly && !props.walkMode && !overview && " | Left click or E to place | Right click or X to break | R rotate | T span | P paint"}
        </p>
      </div>
    </section>
  );
}
