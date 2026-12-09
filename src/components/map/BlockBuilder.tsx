import { roomShell, fixtureModel, floorRoof, windowFrame, doorFrame } from "./room-shell";
import { canFinishFloor, fittedFurniture } from "@/lib/map/finish-floor";
import { containsPoint } from "@/lib/map/pathfind";
import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { TYPE_LABEL, type Floor, type MapObject, type ObjType } from "@/lib/map/types";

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
  undo?: () => void;
  redo?: () => void;
  onPlace?: (pieces: Piece[]) => void;
  onFinish?: (id: string) => void;
  onJoin?: (from: Position, to: Position) => void;
  onBreak?: (cell: Position) => void;
  onBreakWall?: (roomId: string, edgeIndex: number) => void;
  onBreakObject?: (id: string) => void;
  onReplaceBlock?: (cell: Position, pieces: Piece[]) => void;
  onPlaceWall?: (type: "wall" | "glass_wall", points: [number, number][], height: number) => void;
  onSplitWallObject?: (
    id: string,
    p1: [number, number],
    p2: [number, number],
    kind: "door" | "window",
    layer: number,
    height: number,
  ) => void;
};

const palette = Object.keys(colors) as ObjType[];

const button =
  "rounded border border-white/25 bg-slate-900/90 px-3 py-2 text-sm text-white hover:bg-slate-700";

function planGeometry(o: MapObject) {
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
  if (o.type === "door") {
    const group = new T.Group();
    group.userData["objectId"] = o.id;
    if (o.points && o.points.length >= 2) {
      const [x, z] = o.points[0],
        [nx, nz] = o.points[1];
      const span = Math.hypot(nx - x, nz - z);
      const frame = doorFrame(Math.max(0.2, span), o.blockHeight ?? 2.1, 0.16);
      frame.position.set((x + nx) / 2, 0, (z + nz) / 2);
      frame.rotation.y = -Math.atan2(nz - z, nx - x);
      group.add(frame);
    } else {
      const frame = doorFrame(Math.max(o.w, o.h), o.blockHeight ?? 2.1, Math.min(o.w, o.h));
      frame.position.set(o.x + o.w / 2, 0, o.y + o.h / 2);
      if (o.h > o.w) frame.rotation.y = Math.PI / 2;
      group.add(frame);
    }
    return group;
  }
  if (o.type === "wall" || o.type === "glass_wall") {
    const group = new T.Group();
    for (let i = 1; i < pts.length; i++) {
      const [x, z] = pts[i - 1],
        [nx, nz] = pts[i];
      const span = Math.hypot(nx - x, nz - z);
      if (span < 0.01) continue;
      const edge = new T.Group();
      edge.position.set(x, 0, z);
      edge.rotation.y = -Math.atan2(nz - z, nx - x);
      edge.userData["span"] = span;
      edge.userData["objectId"] = o.id;
      if (o.type === "glass_wall") {
        const glass = windowFrame(span, o.blockHeight ?? 2.7, 0.16);
        glass.position.set(span / 2, 0, 0);
        edge.add(glass);
      } else {
        const wall = new T.Mesh(new T.BoxGeometry(span, 3, 0.16));
        wall.position.set(span / 2, 1.5, 0);
        edge.add(wall);
      }
      group.add(edge);
    }
    return group;
  }
  const shape = new T.Shape(pts.map(([x, y]) => new T.Vector2(x, -y)));
  const mesh = new T.Mesh(
    o.floorThickness
      ? new T.ExtrudeGeometry(shape, { depth: o.floorThickness, bevelEnabled: false })
      : new T.ShapeGeometry(shape),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

export default function BlockBuilder(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const [material, setMaterial] = useState<ObjType>("corridor");
  const [preset, setPreset] = useState<Preset | "">("");
  const [custom, setCustom] = useState<Partial<Record<ObjType, Size>>>({});
  const [notice, setNotice] = useState("");
  const size = preset ? presets[preset] : (custom[material] ?? sizes[material] ?? unit);
  const [connect, setConnect] = useState(true);
  const [showRoof, setShowRoof] = useState(!!props.readOnly);
  const [wallStart, setWallStart] = useState<[number, number] | null>(null);
  const selected = useRef({ material, preset, size, connect, wallStart });
  selected.current = { material, preset, size, connect, wallStart };
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState("");
  const actions = useRef({
    refresh: () => {},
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
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const canvas = renderer.domElement;
    canvas.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
    root.append(canvas);
    const scene = new T.Scene();
    scene.background = new T.Color("#abd0e3");
    scene.fog = new T.FogExp2("#abd0e3", 0.013);
    const camera = new T.PerspectiveCamera(70, 1, 0.04, 450);
    camera.rotation.order = "YXZ";
    const spawn =
      live.current.objects.find((o) => o.type === "entrance") ?? live.current.objects[0];
    camera.position.set((spawn?.x ?? 0) + 0.5, 2.8, (spawn?.y ?? 0) + 4);
    camera.rotation.x = -0.52;
    scene.add(new T.HemisphereLight(0xffffff, 0x8d8974, 2));
    const sun = new T.DirectionalLight(0xfff3d7, 2);
    sun.position.set(-7, 14, 9);
    scene.add(sun);
    const ground = new T.Mesh(
      new T.PlaneGeometry(800, 800),
      new T.MeshLambertMaterial({ color: "#809c71" }),
    );
    ground.rotation.x = -Math.PI / 2;
    const grid = new T.GridHelper(300, 300, 0x516d52, 0x718b69);
    grid.position.y = 0.004;
    scene.add(ground, grid);
    // Floor overlays use the same bounds and center rotation as the SVG editor.
    const overlay = live.current.floor.overlay;
    let blueprint: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> | undefined;
    if (overlay?.url && overlay.visible !== false) {
      const texture = new T.TextureLoader().load(overlay.url);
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
    let visibleBlocks: T.InstancedMesh | undefined;
    const detail = new T.Group();
    scene.add(detail);
    const roof = new T.Group();
    roof.visible = !!live.current.readOnly;
    scene.add(roof);
    function clearRoof() {
      roof.traverse((o) => {
        if (o instanceof T.Mesh) {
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
          o.material.dispose();
        }
      });
      detail.clear();
      if (visibleBlocks) {
        scene.remove(visibleBlocks);
        visibleBlocks.dispose();
      }
    }
    function refresh() {
      const { objects, floor } = live.current;
      const plan = objects.filter((o) => !o.block);
      if (plan.length !== oldObjects.length || plan.some((o, i) => o !== oldObjects[i])) {
        clearPlan();
        plan.forEach((o, i) => {
          const shape = planGeometry(o);
          shape.position.y = o.floorThickness ? 0 : 0.006;
          shape.userData["floorThickness"] = o.floorThickness;
          if (o.type !== "glass_wall" && o.type !== "outline" && o.type !== "door") {
            shape.traverse((part) => {
              if (part instanceof T.Mesh) {
                part.renderOrder = i + 1;
                part.material.dispose();
                part.material = new T.MeshLambertMaterial({
                  color: /^#[0-9a-f]{3,8}$/i.test(o.color ?? "") ? o.color : colors[o.type],
                  polygonOffset: true,
                  polygonOffsetFactor: -1,
                  polygonOffsetUnits: -1,
                  depthWrite: !!o.floorThickness || o.type === "wall",
                  side: T.DoubleSide,
                });
              }
            });
          }
          legacy.add(shape);
        });
        oldObjects = plan;
      }
      clearDetails();
      for (const room of plan.filter((o) => ["room", "lab", "restroom"].includes(o.type)))
        detail.add(roomShell(room, objects));
      clearRoof();
      roof.add(floorRoof(objects));
      blocks = [
        ...objects
          .filter((o) => o.block)
          .map((o) => ({
            x: o.x,
            y: o.y,
            layer: 0,
            type: o.type,
            w: o.w,
            h: o.h,
            height: o.blockHeight ?? 1,
          })),
        ...(floor.blocks ?? []).map((b) => ({ ...unit, ...b })),
      ];

      if (mesh) {
        scene.remove(mesh);
        mesh.dispose();
      }
      mesh = new T.InstancedMesh(cube, blockMat, blocks.length);
      visibleBlocks = new T.InstancedMesh(cube, blockMat, blocks.length);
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
        if (
          b.type === "urinal" ||
          b.type === "window" ||
          b.type === "glass_wall" ||
          b.type === "door"
        )
          detail.add(fixtureModel(b));
        else {
          visibleBlocks!.setMatrixAt(count, matrix);
          visibleBlocks!.setColorAt(count++, tint.set(colors[b.type]));
        }
      });
      visibleBlocks.count = count;
      scene.add(visibleBlocks);
    }
    refresh();
    const ray = new T.Raycaster();
    ray.far = 300;
    const center = new T.Vector2();
    const findWallHit = () => {
      const hits = ray.intersectObjects([...detail.children, ...legacy.children], true);
      for (const h of hits) {
        let node: T.Object3D | null = h.object;
        while (node && !node.userData["span"] && !node.userData["objectId"]) node = node.parent;
        if (node) return { hit: h, edge: node };
      }
      return null;
    };
    function target() {
      camera.updateMatrixWorld();
      ray.setFromCamera(center, camera);
      const hit = mesh && ray.intersectObject(mesh)[0];
      if (
        !selected.current.preset &&
        (selected.current.material === "window" || selected.current.material === "door")
      ) {
        const isDoor = selected.current.material === "door";
        const wall = findWallHit();
        const wallHit = wall?.hit;
        const edge = wall?.edge;
        if (edge && wallHit && (!hit || wallHit.distance + 0.01 < hit.distance)) {
          const span = Number(edge.userData["span"]);
          const size = selected.current.size;
          const wallObjectId = edge.userData["objectId"] as string | undefined;
          const side = Math.abs(Math.sin(edge.rotation.y));
          if (span >= size.w && (wallObjectId || ((side < 0.001 || side > 0.999) && size.height < 2.9))) {
            const local = edge.worldToLocal(wallHit.point.clone());
            local.x = T.MathUtils.clamp(local.x, size.w / 2, span - size.w / 2);
            local.z = 0;
            const center = edge.localToWorld(local);
            const p1World = edge.localToWorld(new T.Vector3(local.x - size.w / 2, 0, 0));
            const p2World = edge.localToWorld(new T.Vector3(local.x + size.w / 2, 0, 0));
            const w = side > 0.999 ? size.h : size.w,
              h = side > 0.999 ? size.w : size.h;
            const layer = isDoor
              ? 0
              : T.MathUtils.clamp(center.y - size.height / 2, 0.05, 3 - size.height - 0.05);
            const angle = -edge.rotation.y;
            return {
              hit: null,
              next: { x: center.x - w / 2, y: center.z - h / 2, layer },
              mounted: { w, h, height: size.height },
              wallObjectId,
              p1: [+p1World.x.toFixed(2), +p1World.z.toFixed(2)] as [number, number],
              p2: [+p2World.x.toFixed(2), +p2World.z.toFixed(2)] as [number, number],
              rotated:
                side >= 0.001 && side <= 0.999
                  ? {
                      w: size.w,
                      h: size.h,
                      height: size.height,
                      angle,
                      p1: [+p1World.x.toFixed(2), +p1World.z.toFixed(2)] as [number, number],
                      p2: [+p2World.x.toFixed(2), +p2World.z.toFixed(2)] as [number, number],
                    }
                  : undefined,
            };
          }
        }
        if (hit && hit.instanceId !== undefined) {
          const b = blocks[hit.instanceId];
          const size = selected.current.size;
          if (
            (b.type === "wall" || b.type === "glass_wall") &&
            (isDoor ? b.height >= 0.5 : b.height >= size.height + 0.1) &&
            Math.max(b.w, b.h) >= size.w
          ) {
            const mountHeight = isDoor ? Math.min(size.height, b.height) : size.height;
            const layer = isDoor
              ? b.layer
              : T.MathUtils.clamp(
                  hit.point.y - mountHeight / 2,
                  b.layer + 0.05,
                  b.layer + b.height - mountHeight - 0.05,
                );
            if (b.w >= b.h) {
              const x = T.MathUtils.clamp(hit.point.x - size.w / 2, b.x, b.x + b.w - size.w);
              return {
                hit: b,
                next: { x, y: b.y, layer },
                mounted: { w: size.w, h: b.h, height: mountHeight },
                wallBlock: b,
              };
            }
            const y = T.MathUtils.clamp(hit.point.z - size.w / 2, b.y, b.y + b.h - size.w);
            return {
              hit: b,
              next: { x: b.x, y, layer },
              mounted: { w: b.w, h: size.w, height: mountHeight },
              wallBlock: b,
            };
          }
        }
      }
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
        if (!preset && (material === "wall" || material === "glass_wall")) {
          if (ws) {
            const px = +p.x.toFixed(2), pz = +p.z.toFixed(2);
            const span = Math.max(0.2, Math.hypot(px - ws[0], pz - ws[1]));
            const angle = Math.atan2(pz - ws[1], px - ws[0]);
            return {
              hit: null,
              next: { x: (ws[0] + px) / 2 - span / 2, y: (ws[1] + pz) / 2 - size.h / 2, layer: 0 },
              rotated: { w: span, h: size.h, height: size.height, angle, p1: ws, p2: [px, pz] as [number, number] },
            };
          }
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
    function edit(place: boolean) {
      const aim = target();
      if (live.current.readOnly) return;
      if (!place) {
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
          if (wall.edge.userData["objectId"]) {
            live.current.onBreakObject?.(wall.edge.userData["objectId"] as string);
            setNotice("");
            return;
          }
        }
        if (aim?.hit) {
          live.current.onBreak?.(aim.hit);
          setNotice("");
        } else {
          setNotice("Aim at a wall or block to delete it.");
        }
        return;
      }
      if (!aim) {
        setNotice("Aim down at the floor or at a block to place a piece.");
        return;
      }
      const { size, preset, material } = selected.current;
      if (aim.rotated && (material === "wall" || material === "glass_wall")) {
        live.current.onPlaceWall?.(material, [aim.rotated.p1, aim.rotated.p2], aim.rotated.height);
        setWallStart(null);
        setNotice("");
        return;
      }
      if (aim.mounted) {
        const mountType = material === "door" ? "door" : "window";
        if (aim.wallObjectId && aim.p1 && aim.p2) {
          live.current.onSplitWallObject?.(
            aim.wallObjectId,
            aim.p1,
            aim.p2,
            mountType,
            aim.next.layer,
            aim.mounted.height,
          );
          setNotice("");
          return;
        }
        const pane: Piece = { ...aim.next, ...aim.mounted, type: mountType };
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
      if (blocks.some((b) => overlaps(b, { ...aim.next, ...size }))) {
        setNotice("Placement overlaps another block.");
        return;
      }
      setNotice("");
      live.current.onPlace?.(
        preset ? roomPieces(preset, aim.next) : [{ ...aim.next, ...size, type: material }],
      );
    }
    const keys = new Set<string>();
    const move = (key: string, down: boolean) => {
      if (down) keys.add(key);
      else keys.delete(key);
    };
    function join() {
      if (live.current.readOnly) return;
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
    const rotate = () => {
      if (selected.current.preset) return;
      const m = selected.current.material;
      setCustom((last) => {
        const cur = last[m] ?? sizes[m] ?? unit;
        return { ...last, [m]: { ...cur, w: cur.h, h: cur.w } };
      });
    };
    const toggleWallSpan = () => {
      if (live.current.readOnly) return;
      if (selected.current.wallStart) {
        setWallStart(null);
        setNotice("");
        return;
      }
      camera.updateMatrixWorld();
      ray.setFromCamera(center, camera);
      const p = ray.ray.intersectPlane(plane, point);
      if (!p || p.distanceTo(camera.position) > ray.far) {
        setNotice("Aim at the floor to start a wall span.");
        return;
      }
      setPreset("");
      if (selected.current.material !== "wall" && selected.current.material !== "glass_wall") {
        setMaterial("wall");
      }
      setWallStart([+p.x.toFixed(2), +p.z.toFixed(2)]);
      setNotice("Wall start set — aim at end point and click or press E.");
    };
    actions.current = {
      refresh,
      setRoof: (visible: boolean) => {
        roof.visible = visible;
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
        setPreset("");
        setWallStart(null);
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
    });
    resize.observe(root);
    let prev = performance.now();
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
      turn(axis("ArrowRight", "ArrowLeft") * 650 * dt, axis("ArrowDown", "ArrowUp") * 650 * dt);
      const f = axis("KeyW", "KeyS"),
        r = axis("KeyD", "KeyA"),
        yaw = camera.rotation.y;
      const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 15 : 5;
      const step = (dt * speed) / Math.max(1, Math.hypot(f, r));
      camera.position.x += (Math.cos(yaw) * r - Math.sin(yaw) * f) * step;
      camera.position.z += (-Math.sin(yaw) * r - Math.cos(yaw) * f) * step;
      camera.position.y = Math.max(
        0.35,
        camera.position.y +
          dt * speed * (Number(keys.has("Space")) - Number(keys.has("KeyC"))),
      );
      ground.position.set(Math.floor(camera.position.x), 0, Math.floor(camera.position.z));
      grid.position.set(ground.position.x, 0.004, ground.position.z);
      const aim = live.current.readOnly ? null : target();
      outline.visible = !!aim;
      if (aim) {
        const c = aim.next;
        const { height } = selected.current.size;
        const { w, h } = aim.rotated ?? aim.mounted ?? aim.room ?? selected.current.size;
        outline.rotation.y = aim.rotated ? -aim.rotated.angle : 0;
        outline.position.set(c.x + w / 2, c.layer + height / 2, c.y + h / 2);
        outline.scale.set(w, height, h);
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
      clearRoof();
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
      renderer.dispose();
      canvas.remove();
    };
  }, []);
  useEffect(() => {
    actions.current.refresh();
  }, [props.objects, props.floor]);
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
          onChange={(e) => props.onFloor(e.target.value)}
        >
          {props.floors.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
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
            ].map(([label, key]) => (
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
          {!props.readOnly && !locked && (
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
        {!props.readOnly && (
          <div className="flex max-w-full flex-wrap justify-center items-center gap-2 rounded bg-slate-950/90 p-2">
            <select
              aria-label="Room preset"
              className={button}
              value={preset}
              onChange={(e) => {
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
                <span
                  className="ml-1 h-6 w-6 rounded-sm border border-white/40"
                  style={{ background: colors[material] }}
                />
                <select
                  aria-label="Block material"
                  className={button}
                  value={material}
                  onChange={(e) => setMaterial(e.target.value as ObjType)}
                >
                  {palette.map((type, i) => (
                    <option key={type} value={type}>
                      {i < 9 ? i + 1 + " · " : ""}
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
          Space / C fly · Shift sprint{" "}
          {props.readOnly
            ? ""
            : " | Left click or E to place | Right click or X to break | R rotate | T wall span"}
        </p>
      </div>
    </section>
  );
}
