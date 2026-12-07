import { useState, type MouseEvent } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import type { MapDoc } from "@/lib/map/types";
import type { ArPose, RoomScanState } from "@/lib/ar/types";

interface LiveMiniMapProps {
  doc: MapDoc;
  activeFloorId: string;
  pose: ArPose;
  roomScan?: RoomScanState;
  onReanchor?: (x: number, y: number) => void;
}

const TYPE_COLOR: Record<string, string> = {
  corridor: "#38bdf8",
  room: "#a78bfa",
  lab: "#818cf8",
  door: "#fbbf24",
  stairs: "#34d399",
  elevator: "#2dd4bf",
  restroom: "#f472b6",
  entrance: "#fb923c",
  poi: "#facc15",
};

export function LiveMiniMap({ doc, activeFloorId, pose, roomScan, onReanchor }: LiveMiniMapProps) {
  const [minimized, setMinimized] = useState(true);
  const floorObjs = doc.objects.filter((o) => o.floorId === activeFloorId);
  const viewHalf = 14; // 28m x 28m window centered on camera
  const minX = pose.x - viewHalf;
  const minY = pose.y - viewHalf;
  const size = viewHalf * 2;

  const handleClick = (e: MouseEvent<SVGSVGElement>) => {
    if (!onReanchor) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    onReanchor(minX + nx * size, minY + ny * size);
  };

  const coneLen = 2.2;
  const hx = pose.x + Math.cos(pose.yaw) * coneLen;
  const hy = pose.y + Math.sin(pose.yaw) * coneLen;

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 shadow-lg backdrop-blur hover:bg-slate-800"
      >
        <span>MAP ({floorObjs.length})</span>
        <Maximize2 className="h-3 w-3 text-cyan-400" />
      </button>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900/90 shadow-xl backdrop-blur">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2.5 py-1 text-[10px] font-medium text-slate-300">
        <span>LIVE MAP ({floorObjs.length})</span>
        <div className="flex items-center gap-1.5">
          <span className="text-cyan-400">Tap to snap</span>
          <button
            type="button"
            onClick={() => setMinimized(true)}
            title="Minimize map"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <Minimize2 className="h-3 w-3" />
          </button>
        </div>
      </div>
      <svg
        viewBox={`${minX} ${minY} ${size} ${size}`}
        className="h-40 w-40 cursor-crosshair touch-none sm:h-48 sm:w-48"
        onClick={handleClick}
      >
        {/* 2m grid */}
        <defs>
          <pattern id="ar-grid" width="2" height="2" patternUnits="userSpaceOnUse">
            <path d="M 2 0 L 0 0 0 2" fill="none" stroke="rgba(148,163,184,0.15)" strokeWidth="0.06" />
          </pattern>
        </defs>
        <rect x={minX} y={minY} width={size} height={size} fill="url(#ar-grid)" />

        {floorObjs.map((obj) => {
          const fill = obj.color || TYPE_COLOR[obj.type] || "#94a3b8";
          if (obj.points && obj.points.length >= 3) {
            const pts = obj.points.map((p) => `${p[0]},${p[1]}`).join(" ");
            return (
              <polygon
                key={obj.id}
                points={pts}
                fill={fill}
                fillOpacity={0.35}
                stroke={fill}
                strokeWidth={0.12}
              />
            );
          }
          return (
            <rect
              key={obj.id}
              x={obj.x}
              y={obj.y}
              width={obj.w}
              height={obj.h}
              fill={fill}
              fillOpacity={0.4}
              stroke={fill}
              strokeWidth={0.12}
              rx={0.15}
            />
          );
        })}

        {/* Live Room Scan Boundary & Wall Points */}
        {roomScan?.active && roomScan.bounds && (
          <rect
            x={roomScan.bounds.x}
            y={roomScan.bounds.y}
            width={roomScan.bounds.w}
            height={roomScan.bounds.h}
            fill="#10b981"
            fillOpacity={0.22}
            stroke="#34d399"
            strokeWidth={0.18}
            strokeDasharray="0.4 0.3"
          />
        )}
        {roomScan?.active &&
          roomScan.wallPoints.map(([wx, wy], i) => (
            <circle key={i} cx={wx} cy={wy} r={0.22} fill="#34d399" />
          ))}

        {/* Camera heading & position */}
        <line x1={pose.x} y1={pose.y} x2={hx} y2={hy} stroke="#22d3ee" strokeWidth={0.25} strokeLinecap="round" />
        <circle cx={pose.x} cy={pose.y} r={0.45} fill="#22d3ee" stroke="#0f172a" strokeWidth={0.15} />
      </svg>
    </div>
  );
}
