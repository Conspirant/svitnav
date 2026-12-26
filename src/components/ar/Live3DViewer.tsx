import { STOREY_HEIGHT } from "@/lib/map/entrance-facade";
import { useEffect, useRef, useState } from "react";
import { Download, RotateCw } from "lucide-react";
import type { MapDoc, MapObject } from "@/lib/map/types";
import type { ArPose } from "@/lib/ar/types";

interface Live3DViewerProps {
  doc: MapDoc;
  pose: ArPose;
  activeFloorId?: string;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface WallQuad {
  p1: [number, number];
  p2: [number, number];
  yBot: number;
  yTop: number;
  color: string;
  alpha: number;
}

const FLOOR_HEIGHT_M = STOREY_HEIGHT;
const DOOR_HEIGHT_M = 2.1;

const TYPE_STYLE: Record<string, { color: string; height: number; alpha: number }> = {
  corridor: { color: "#38bdf8", height: 0.18, alpha: 0.45 },
  lobby: { color: "#0ea5e9", height: 0.18, alpha: 0.45 },
  room: { color: "#a78bfa", height: 2.8, alpha: 0.32 },
  lab: { color: "#818cf8", height: 2.8, alpha: 0.32 },
  restroom: { color: "#f472b6", height: 2.6, alpha: 0.35 },
  door: { color: "#fbbf24", height: DOOR_HEIGHT_M, alpha: 0.72 },
  stairs: { color: "#34d399", height: STOREY_HEIGHT, alpha: 0.6 },
  elevator: { color: "#2dd4bf", height: STOREY_HEIGHT, alpha: 0.65 },
  entrance: { color: "#fb923c", height: 2.6, alpha: 0.55 },
  poi: { color: "#facc15", height: 1.2, alpha: 0.9 },
};

function getObjectFootprint(obj: MapObject): [number, number][] {
  if (obj.points && obj.points.length >= 3) return obj.points;
  return [
    [obj.x, obj.y],
    [obj.x + obj.w, obj.y],
    [obj.x + obj.w, obj.y + obj.h],
    [obj.x, obj.y + obj.h],
  ];
}

/** Split a room wall segment around any nearby door so a real 3D passage + lintel is created. */
function buildRoomWallsWithDoors(
  room: MapObject,
  doors: MapObject[],
  baseY: number,
  wallH: number,
  color: string,
  alpha: number
): WallQuad[] {
  const pts = getObjectFootprint(room);
  const quads: WallQuad[] = [];

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.05) continue;

    // Find doors near this wall edge and project their opening interval [t0, t1]
    const cuts: [number, number][] = [];
    for (const d of doors) {
      const dcx = d.x + d.w / 2;
      const dcy = d.y + d.h / 2;
      const t = ((dcx - a[0]) * dx + (dcy - a[1]) * dy) / (segLen * segLen);
      if (t < -0.1 || t > 1.1) continue;
      const px = a[0] + t * dx;
      const py = a[1] + t * dy;
      const dist = Math.hypot(dcx - px, dcy - py);
      const halfDoor = Math.max(d.w, d.h, 0.9) / 2;
      if (dist <= halfDoor + 0.65) {
        const dt = halfDoor / segLen;
        cuts.push([Math.max(0, t - dt), Math.min(1, t + dt)]);
      }
    }

    if (cuts.length === 0) {
      quads.push({ p1: a, p2: b, yBot: baseY, yTop: baseY + wallH, color, alpha });
      continue;
    }

    cuts.sort((c1, c2) => c1[0] - c2[0]);
    let cursor = 0;
    for (const [t0, t1] of cuts) {
      if (t0 > cursor + 0.02) {
        quads.push({
          p1: [a[0] + dx * cursor, a[1] + dy * cursor],
          p2: [a[0] + dx * t0, a[1] + dy * t0],
          yBot: baseY,
          yTop: baseY + wallH,
          color,
          alpha,
        });
      }
      // Lintel above the doorway opening
      quads.push({
        p1: [a[0] + dx * t0, a[1] + dy * t0],
        p2: [a[0] + dx * t1, a[1] + dy * t1],
        yBot: baseY + DOOR_HEIGHT_M,
        yTop: baseY + wallH,
        color,
        alpha,
      });
      cursor = Math.max(cursor, t1);
    }
    if (cursor < 0.98) {
      quads.push({
        p1: [a[0] + dx * cursor, a[1] + dy * cursor],
        p2: b,
        yBot: baseY,
        yTop: baseY + wallH,
        color,
        alpha,
      });
    }
  }

  return quads;
}

/** Export the entire multi-floor MapDoc as a Wavefront .obj 3D mesh with cut-out doorway walls. */
export function exportMapDocToObj(doc: MapDoc): string {
  const lines: string[] = [`# ${doc.name} - 3D College Model`, `o ${doc.name.replace(/\s+/g, "_")}`];
  let vOffset = 1;
  const floorLevelMap = new Map(doc.floors.map((f) => [f.id, f.level]));

  for (const obj of doc.objects) {
    const level = floorLevelMap.get(obj.floorId) ?? 0;
    const baseY = level * FLOOR_HEIGHT_M;
    const style = TYPE_STYLE[obj.type] ?? { height: 2.4 };
    const pts = getObjectFootprint(obj);
    if (pts.length < 3) continue;

    if (obj.type === "room" || obj.type === "lab" || obj.type === "restroom") {
      const floorDoors = doc.objects.filter((d) => d.floorId === obj.floorId && d.type === "door");
      const walls = buildRoomWallsWithDoors(obj, floorDoors, baseY, style.height, style.color, style.alpha);
      lines.push(`g ${obj.type}_${obj.id}`);
      for (const wq of walls) {
        lines.push(`v ${wq.p1[0].toFixed(3)} ${wq.yBot.toFixed(3)} ${wq.p1[1].toFixed(3)}`);
        lines.push(`v ${wq.p2[0].toFixed(3)} ${wq.yBot.toFixed(3)} ${wq.p2[1].toFixed(3)}`);
        lines.push(`v ${wq.p2[0].toFixed(3)} ${wq.yTop.toFixed(3)} ${wq.p2[1].toFixed(3)}`);
        lines.push(`v ${wq.p1[0].toFixed(3)} ${wq.yTop.toFixed(3)} ${wq.p1[1].toFixed(3)}`);
        lines.push(`f ${vOffset} ${vOffset + 1} ${vOffset + 2} ${vOffset + 3}`);
        vOffset += 4;
      }
      continue;
    }

    const topY = baseY + style.height;
    const n = pts.length;
    lines.push(`g ${obj.type}_${obj.id}`);
    for (const [px, pz] of pts) {
      lines.push(`v ${px.toFixed(3)} ${baseY.toFixed(3)} ${pz.toFixed(3)}`);
    }
    for (const [px, pz] of pts) {
      lines.push(`v ${px.toFixed(3)} ${topY.toFixed(3)} ${pz.toFixed(3)}`);
    }
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      lines.push(`f ${vOffset + i} ${vOffset + next} ${vOffset + n + next} ${vOffset + n + i}`);
    }
    const topIdx = Array.from({ length: n }, (_, i) => vOffset + n + i).join(" ");
    const botIdx = Array.from({ length: n }, (_, i) => vOffset + (n - 1 - i)).join(" ");
    lines.push(`f ${topIdx}`);
    lines.push(`f ${botIdx}`);
    vOffset += n * 2;
  }

  return lines.join("\n");
}

export function Live3DViewer({ doc, pose, activeFloorId }: Live3DViewerProps) {
  const floor = doc.floors.find(f => f.id === activeFloorId) ?? doc.floors[0];
  const [fallback, setFallback] = useState(false);
  const campus = !fallback && doc.objects.some(o => o.floorId === floor?.id && o.type === "outline" && o.points?.length === 7)
    && doc.objects.some(o => o.floorId === floor?.id && o.connector === "S-CENTER");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [orbit, setOrbit] = useState({ yaw: 0.7, pitch: 0.55, zoom: 18 });
  const dragRef = useRef<{ x: number; y: number } | null>(null);

  const draw = useRef<() => void>(() => {});
  const view = useRef({pose, orbit});
  view.current = {pose, orbit};
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !campus || !floor) return;
    let cancelled = false;
    let release: (() => void) | undefined;
    void Promise.all([import("three"), import("../map/campus-model")]).then(([T, {buildStorey}]) => {
      if (cancelled) return;
      const scene = new T.Scene();
      scene.background = new T.Color("#142131");
      const storey = buildStorey(doc.objects.filter(o => o.floorId === floor.id), floor.level, undefined, {
        includeRoof: false,
        atrium: floor.level === 1 ? doc.objects.find(o => o.type === "entrance" && o.points?.length === 3) : undefined,
      });
      scene.add(storey, new T.HemisphereLight(0xffffff, 0xe0d6c1, 2));
      const sun = new T.DirectionalLight(0xfff1dc, 1.7);
      sun.position.set(8,15,4);
      scene.add(sun);
      const marker = new T.Group();
      const paint = new T.MeshBasicMaterial({ color: "#22d3ee", depthTest: false });
      const pin = new T.Mesh(new T.ConeGeometry(.52, 1.7, 12), paint);
      pin.rotation.z = -Math.PI / 2;
      pin.renderOrder = 100;
      marker.add(pin);
      scene.add(marker);
      const renderer = new T.WebGLRenderer({ canvas, antialias: true });
      const camera = new T.OrthographicCamera(-1,1,1,-1,.1,500);
      const resize = new ResizeObserver(() => {
        renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
        draw.current();
      });
      release = () => {
        resize.disconnect();
        draw.current = () => {};
        scene.traverse(node => {
          if (!(node instanceof T.Mesh)) return;
          if (node instanceof T.InstancedMesh) node.dispose();
          if (!node.geometry.userData["shared"]) node.geometry.dispose();
          if (!node.material.userData["shared"]) node.material.dispose();
        });
        renderer.dispose();
      };
      draw.current = () => {
        const { pose: p, orbit: {yaw,pitch,zoom} } = view.current;
        camera.right = Math.max(1,canvas.clientWidth) / (2 * zoom);
        camera.left = -camera.right;
        camera.top = Math.max(1,canvas.clientHeight) / (2 * zoom);
        camera.bottom = -camera.top;
        camera.updateProjectionMatrix();
        const distance = 200 * Math.cos(pitch);
        camera.position.set(p.x + Math.sin(yaw)*distance, 200*Math.sin(pitch), p.y + Math.cos(yaw)*distance);
        camera.lookAt(p.x,0,p.y);
        marker.position.set(p.x,1.5,p.y);
        marker.rotation.y = -p.yaw;
        renderer.render(scene,camera);
      };
      resize.observe(canvas);
      draw.current();
    }).catch(() => { if (!cancelled) setFallback(true); });
    return () => { cancelled = true; release?.(); };
  }, [campus, doc, floor]);

  useEffect(() => {
    if (campus) { draw.current(); return; }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = (canvas.width = canvas.clientWidth || 640);
    const h = (canvas.height = canvas.clientHeight || 480);
    ctx.clearRect(0, 0, w, h);

    const floorLevelMap = new Map(doc.floors.map((f) => [f.id, f.level]));
    const cosY = Math.cos(orbit.yaw);
    const sinY = Math.sin(orbit.yaw);
    const cosP = Math.cos(orbit.pitch);
    const sinP = Math.sin(orbit.pitch);

    const project = (v: Vec3): { x: number; y: number; depth: number } => {
      const dx = v.x - pose.x;
      const dz = v.z - pose.y;
      const dy = v.y;
      const rx = dx * cosY - dz * sinY;
      const rz = dx * sinY + dz * cosY;
      const ry = dy * cosP - rz * sinP;
      const depth = dy * sinP + rz * cosP;
      return {
        x: w / 2 + rx * orbit.zoom,
        y: h / 2 - ry * orbit.zoom,
        depth,
      };
    };

    const sorted = [...doc.objects].sort((a, b) => {
      const la = floorLevelMap.get(a.floorId) ?? 0;
      const lb = floorLevelMap.get(b.floorId) ?? 0;
      const da = project({ x: a.x + a.w / 2, y: la * FLOOR_HEIGHT_M, z: a.y + a.h / 2 }).depth;
      const db = project({ x: b.x + b.w / 2, y: lb * FLOOR_HEIGHT_M, z: b.y + b.h / 2 }).depth;
      return db - da;
    });

    for (const obj of sorted) {
      const level = floorLevelMap.get(obj.floorId) ?? 0;
      const baseY = level * FLOOR_HEIGHT_M;
      const style = TYPE_STYLE[obj.type] ?? { color: "#94a3b8", height: 2.2, alpha: 0.4 };
      const pts = getObjectFootprint(obj);

      ctx.strokeStyle = style.color;
      ctx.fillStyle = style.color;
      ctx.lineWidth = 1.2;

      if (obj.type === "room" || obj.type === "lab" || obj.type === "restroom") {
        // Floor slab
        const bot = pts.map(([px, pz]) => project({ x: px, y: baseY, z: pz }));
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        bot.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();

        // Walls with open doorway cutouts + lintels
        const floorDoors = doc.objects.filter((d) => d.floorId === obj.floorId && d.type === "door");
        const walls = buildRoomWallsWithDoors(obj, floorDoors, baseY, style.height, style.color, style.alpha);
        ctx.globalAlpha = style.alpha * 0.7;
        for (const wq of walls) {
          const a = project({ x: wq.p1[0], y: wq.yBot, z: wq.p1[1] });
          const b = project({ x: wq.p2[0], y: wq.yBot, z: wq.p2[1] });
          const c = project({ x: wq.p2[0], y: wq.yTop, z: wq.p2[1] });
          const d = project({ x: wq.p1[0], y: wq.yTop, z: wq.p1[1] });
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y);
          ctx.lineTo(d.x, d.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      } else {
        const topY = baseY + style.height;
        const bot = pts.map(([px, pz]) => project({ x: px, y: baseY, z: pz }));
        const top = pts.map(([px, pz]) => project({ x: px, y: topY, z: pz }));

        ctx.globalAlpha = style.alpha * 0.6;
        for (let i = 0; i < pts.length; i++) {
          const next = (i + 1) % pts.length;
          ctx.beginPath();
          ctx.moveTo(bot[i].x, bot[i].y);
          ctx.lineTo(bot[next].x, bot[next].y);
          ctx.lineTo(top[next].x, top[next].y);
          ctx.lineTo(top[i].x, top[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        ctx.globalAlpha = style.alpha;
        ctx.beginPath();
        top.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      if (obj.name && obj.type !== "corridor") {
        const center = project({ x: obj.x + obj.w / 2, y: baseY + style.height + 0.3, z: obj.y + obj.h / 2 });
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = "#f8fafc";
        ctx.font = "10px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(obj.name, center.x, center.y);
      }
    }

    // Live camera marker
    ctx.globalAlpha = 1;
    const camPt = project({ x: pose.x, y: 1.5, z: pose.y });
    const lookPt = project({
      x: pose.x + Math.cos(pose.yaw) * 2,
      y: 1.5,
      z: pose.y + Math.sin(pose.yaw) * 2,
    });
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(camPt.x, camPt.y);
    ctx.lineTo(lookPt.x, lookPt.y);
    ctx.stroke();
    ctx.fillStyle = "#22d3ee";
    ctx.beginPath();
    ctx.arc(camPt.x, camPt.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }, [campus, doc, pose, orbit]);

  const handleDownloadObj = () => {
    const objText = exportMapDocToObj(doc);
    const blob = new Blob([objText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${doc.name.replace(/\s+/g, "_").toLowerCase()}_3d.obj`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="relative h-full w-full bg-slate-950">
      <canvas
        key={campus ? "campus" : "trace"}
        ref={canvasRef}
        className="h-full w-full touch-none cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          dragRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          dragRef.current = { x: e.clientX, y: e.clientY };
          setOrbit((o) => ({
            ...o,
            yaw: o.yaw + dx * 0.01,
            pitch: Math.max(0.1, Math.min(1.4, o.pitch + dy * 0.01)),
          }));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onWheel={(e) => {
          setOrbit((o) => ({ ...o, zoom: Math.max(5, Math.min(60, o.zoom - e.deltaY * 0.02)) }));
        }}
      />

      <div className="absolute left-3 top-3 flex items-center gap-2">
        <button
          type="button"
          onClick={handleDownloadObj}
          className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow hover:bg-cyan-400"
        >
          <Download className="h-3.5 w-3.5" /> Export .OBJ 3D
        </button>
        <button
          type="button"
          onClick={() => setOrbit({ yaw: 0.7, pitch: 0.55, zoom: 18 })}
          className="rounded-lg bg-slate-800/90 p-1.5 text-slate-200 hover:bg-slate-700"
          title="Reset 3D camera"
        >
          <RotateCw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
