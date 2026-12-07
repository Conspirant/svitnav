import { useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Compass,
  DoorOpen,
  Download,
  Grid,
  Layers,
  Move,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Ruler,
  Save,
  SlidersHorizontal,
  Square,
  X,
} from "lucide-react";
import type {
  AnchorPlacement,
  ArAnchorInput,
  ArSessionConfig,
  RoomScanState,
  TrackerDiagnostics,
} from "@/lib/ar/types";

interface ArControlsProps {
  diag: TrackerDiagnostics;
  config: ArSessionConfig;
  roomScan: RoomScanState;
  isSaving: boolean;
  onToggleTracking: () => void;
  onAddAnchor: (input: ArAnchorInput) => void;
  onUpdateConfig: (partial: Partial<ArSessionConfig>) => void;
  onCalibrateHeading: () => void;
  onUndo: () => void;
  onMove: (forwardM: number, strafeM: number, turnRad: number) => void;
  onStartRoomScan: (type: RoomScanState["targetType"]) => void;
  onSampleRoomWall: () => void;
  onCommitRoomScan: (name: string, gender?: ArAnchorInput["gender"], color?: string) => void;
  onCancelRoomScan: () => void;
  onExportJson: () => void;
  onResetPose: () => void;
  onSaveDraft: () => void;
}

const SIDE_CYCLE: AnchorPlacement[] = ["left", "ahead", "right", "back", "here"];

const ALL_TYPES: { type: ArAnchorInput["type"]; label: string; color: string }[] = [
  { type: "room", label: "Room", color: "bg-violet-600/80" },
  { type: "lab", label: "Lab", color: "bg-indigo-600/80" },
  { type: "corridor", label: "Corridor", color: "bg-sky-600/80" },
  { type: "lobby", label: "Lobby", color: "bg-cyan-600/80" },
  { type: "restroom", label: "Restroom", color: "bg-pink-600/80" },
  { type: "entrance", label: "Entrance", color: "bg-orange-600/80" },
  { type: "door", label: "Door", color: "bg-amber-600/80" },
  { type: "stairs", label: "Stairs", color: "bg-emerald-600/80" },
  { type: "elevator", label: "Elevator", color: "bg-teal-600/80" },
  { type: "escalator", label: "Escalator", color: "bg-teal-700/80" },
  { type: "ramp", label: "Ramp", color: "bg-lime-700/80" },
  { type: "wall", label: "Wall", color: "bg-slate-600/80" },
  { type: "obstacle", label: "Obstacle", color: "bg-rose-700/80" },
  { type: "poi", label: "POI", color: "bg-yellow-600/80" },
  { type: "label", label: "Label", color: "bg-slate-700/80" },
];

export function ArControls({
  diag,
  config,
  roomScan,
  isSaving,
  onToggleTracking,
  onAddAnchor,
  onUpdateConfig,
  onCalibrateHeading,
  onUndo,
  onMove,
  onStartRoomScan,
  onSampleRoomWall,
  onCommitRoomScan,
  onCancelRoomScan,
  onExportJson,
  onResetPose,
  onSaveDraft,
}: ArControlsProps) {
  const [placement, setPlacement] = useState<AnchorPlacement>("left");
  const [labelText, setLabelText] = useState("");
  const [drawer, setDrawer] = useState<"none" | "all-types" | "move" | "tools">("none");
  const [connectorId, setConnectorId] = useState("conn_1");
  const [gender, setGender] = useState<ArAnchorInput["gender"]>("unisex");
  const [customW, setCustomW] = useState("");
  const [customD, setCustomD] = useState("");
  const [customColor, setCustomColor] = useState("");

  const quickPlace = (type: ArAnchorInput["type"], defaultName: string) => {
    const wNum = parseFloat(customW);
    const dNum = parseFloat(customD);
    onAddAnchor({
      type,
      name: labelText.trim() || defaultName,
      placement,
      width: Number.isFinite(wNum) && wNum > 0 ? wNum : undefined,
      depth: Number.isFinite(dNum) && dNum > 0 ? dNum : undefined,
      connector:
        type === "stairs" || type === "elevator" || type === "escalator" || type === "ramp"
          ? connectorId.trim() || `${type}_1`
          : undefined,
      gender: type === "restroom" ? gender : undefined,
      color: customColor.trim() || undefined,
    });
    setLabelText("");
  };

  const cycleSide = () => {
    const idx = SIDE_CYCLE.indexOf(placement);
    setPlacement(SIDE_CYCLE[(idx + 1) % SIDE_CYCLE.length]);
  };

  const toggleDrawer = (target: "all-types" | "move" | "tools") => {
    setDrawer((prev) => (prev === target ? "none" : target));
  };

  const isRunning = diag.mode !== "paused";
  const step = config.strideLengthM;

  return (
    <div className="flex flex-col gap-1.5 bg-slate-950/85 px-2.5 py-2 text-slate-100 backdrop-blur">
      {/* Expandable Drawers (appear only when opened) */}
      {drawer === "move" && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/95 p-2.5 text-xs">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-cyan-400">
            <span>MOVE & TURN ({step.toFixed(2)}m)</span>
            <button type="button" onClick={() => setDrawer("none")} className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => onMove(0, 0, -Math.PI / 12)}
              className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 py-2 hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> -15°
            </button>
            <button
              type="button"
              onClick={() => onMove(step, 0, 0)}
              className="flex items-center justify-center gap-1 rounded-lg bg-cyan-600/80 py-2 font-semibold hover:bg-cyan-500"
            >
              <ArrowUp className="h-3.5 w-3.5" /> Fwd
            </button>
            <button
              type="button"
              onClick={() => onMove(0, 0, Math.PI / 12)}
              className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 py-2 hover:bg-slate-700"
            >
              <RotateCw className="h-3.5 w-3.5" /> +15°
            </button>
            <button
              type="button"
              onClick={() => onMove(0, 0, Math.PI / 2)}
              className="rounded-lg bg-slate-800 py-2 hover:bg-slate-700"
            >
              Turn 90°
            </button>

            <button
              type="button"
              onClick={() => onMove(0, -step, 0)}
              className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 py-2 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Left
            </button>
            <button
              type="button"
              onClick={() => onMove(-step, 0, 0)}
              className="flex items-center justify-center gap-1 rounded-lg bg-cyan-800/80 py-2 font-semibold hover:bg-cyan-700"
            >
              <ArrowDown className="h-3.5 w-3.5" /> Back
            </button>
            <button
              type="button"
              onClick={() => onMove(0, step, 0)}
              className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 py-2 hover:bg-slate-700"
            >
              <ArrowRight className="h-3.5 w-3.5" /> Right
            </button>
            <button
              type="button"
              onClick={() => onMove(0, 0, -Math.PI / 2)}
              className="rounded-lg bg-slate-800 py-2 hover:bg-slate-700"
            >
              Turn -90°
            </button>
          </div>
        </div>
      )}

      {drawer === "all-types" && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/95 p-2.5 text-xs">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-violet-300">
            <span>ALL OBJECTS, SIDE & LABEL</span>
            <button type="button" onClick={() => setDrawer("none")} className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-lg bg-slate-800 p-0.5 text-[11px]">
              {SIDE_CYCLE.map((side) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => setPlacement(side)}
                  className={`rounded-md px-2 py-1 capitalize ${
                    placement === side ? "bg-cyan-500 font-semibold text-slate-950" : "text-slate-300"
                  }`}
                >
                  {side}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={labelText}
              onChange={(e) => setLabelText(e.target.value)}
              placeholder="Label (e.g. Lab 204)"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
            />
          </div>

          <div className="mb-2 grid grid-cols-5 gap-1">
            {ALL_TYPES.map((t) => (
              <button
                key={t.type}
                type="button"
                onClick={() => quickPlace(t.type, t.label)}
                className={`rounded-md py-1.5 text-[11px] font-medium text-white hover:opacity-90 ${t.color}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-[11px]">
            <input
              type="text"
              value={customW}
              onChange={(e) => setCustomW(e.target.value)}
              placeholder="W (m)"
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1"
            />
            <input
              type="text"
              value={customD}
              onChange={(e) => setCustomD(e.target.value)}
              placeholder="D (m)"
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1"
            />
            <input
              type="text"
              value={connectorId}
              onChange={(e) => setConnectorId(e.target.value)}
              placeholder="Connector"
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1"
            />
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value as ArAnchorInput["gender"])}
              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1"
            >
              <option value="unisex">Unisex</option>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
              <option value="accessible">Accessible</option>
            </select>
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-[11px]">
            <span className="text-slate-400">Color:</span>
            {["", "#8b5cf6", "#3b82f6", "#10b981", "#f59e0b", "#ec4899"].map((c) => (
              <button
                key={c || "auto"}
                type="button"
                onClick={() => setCustomColor(c)}
                className={`h-5 w-5 rounded-full border ${
                  customColor === c ? "border-white ring-1 ring-cyan-400" : "border-slate-600"
                }`}
                style={{ backgroundColor: c || "#334155" }}
              />
            ))}
          </div>
        </div>
      )}

      {drawer === "tools" && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/95 p-2.5 text-xs">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-amber-300">
            <span>CALIBRATION & FIELD TOOLS</span>
            <button type="button" onClick={() => setDrawer("none")} className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Corridor Width: {config.corridorWidthM.toFixed(1)}m</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig({ corridorWidthM: Math.max(1.0, +(config.corridorWidthM - 0.3).toFixed(1)) })
                  }
                  className="rounded bg-slate-800 px-2.5 py-1"
                >
                  -
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig({ corridorWidthM: Math.min(8.0, +(config.corridorWidthM + 0.3).toFixed(1)) })
                  }
                  className="rounded bg-slate-800 px-2.5 py-1"
                >
                  +
                </button>
              </div>
            </div>
            <label className="flex items-center justify-between gap-2">
              <span className="w-32 text-slate-300">Cam Height: {config.cameraHeightM.toFixed(2)}m</span>
              <input
                type="range"
                min="1.0"
                max="2.0"
                step="0.05"
                value={config.cameraHeightM}
                onChange={(e) => onUpdateConfig({ cameraHeightM: parseFloat(e.target.value) })}
                className="flex-1 accent-cyan-400"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="w-32 text-slate-300">Stride: {config.strideLengthM.toFixed(2)}m</span>
              <input
                type="range"
                min="0.4"
                max="1.2"
                step="0.04"
                value={config.strideLengthM}
                onChange={(e) => onUpdateConfig({ strideLengthM: parseFloat(e.target.value) })}
                className="flex-1 accent-cyan-400"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="w-32 text-slate-300">ML Sens: {Math.round(config.detectSensitivity * 100)}%</span>
              <input
                type="range"
                min="0.3"
                max="0.95"
                step="0.05"
                value={config.detectSensitivity}
                onChange={(e) => onUpdateConfig({ detectSensitivity: parseFloat(e.target.value) })}
                className="flex-1 accent-amber-400"
              />
            </label>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={onCalibrateHeading}
                className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1.5"
              >
                <Compass className="h-3 w-3" /> Zero Heading
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ snap90Deg: !config.snap90Deg })}
                className={`rounded px-2.5 py-1.5 ${config.snap90Deg ? "bg-cyan-700" : "bg-slate-800 text-slate-400"}`}
              >
                90° Snap: {config.snap90Deg ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ autoDetect: !config.autoDetect })}
                className={`rounded px-2.5 py-1.5 ${config.autoDetect ? "bg-amber-700" : "bg-slate-800 text-slate-400"}`}
              >
                Auto ML: {config.autoDetect ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ autoRoomEntry: !config.autoRoomEntry })}
                className={`rounded px-2.5 py-1.5 ${config.autoRoomEntry ? "bg-emerald-700" : "bg-slate-800 text-slate-400"}`}
              >
                Auto Room: {config.autoRoomEntry ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ deepMlEnabled: !config.deepMlEnabled })}
                className={`rounded px-2.5 py-1.5 ${config.deepMlEnabled ? "bg-violet-700" : "bg-slate-800 text-slate-400"}`}
              >
                Deep AI: {config.deepMlEnabled ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ showHudDetails: !config.showHudDetails })}
                className={`rounded px-2.5 py-1.5 ${config.showHudDetails ? "bg-cyan-700" : "bg-slate-800 text-slate-400"}`}
              >
                Debug HUD: {config.showHudDetails ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={onExportJson}
                className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1.5"
              >
                <Download className="h-3 w-3" /> JSON
              </button>
              <button
                type="button"
                onClick={onResetPose}
                className="rounded bg-rose-900/70 px-2.5 py-1.5 text-rose-200"
              >
                Reset (0,0)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimalist Row 1: Room Scan Bar OR Slim 1-Tap Quick Place Strip */}
      {roomScan.active ? (
        <div className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-950/70 px-2 py-1 text-xs">
          <span className="font-mono text-[11px] text-emerald-300">
            {roomScan.autoTriggered ? "AUTO " : ""}
            {roomScan.bounds
              ? `${roomScan.bounds.w.toFixed(1)}×${roomScan.bounds.h.toFixed(1)}m`
              : "Sweep walls..."}
          </span>
          <button
            type="button"
            onClick={onSampleRoomWall}
            className="ml-auto rounded-lg bg-emerald-700 px-2 py-1 text-[11px] font-medium hover:bg-emerald-600"
          >
            +Wall
          </button>
          <button
            type="button"
            onClick={() => {
              onCommitRoomScan(labelText.trim() || "Classroom", gender, customColor || undefined);
              setLabelText("");
            }}
            className="flex items-center gap-1 rounded-lg bg-emerald-400 px-2.5 py-1 text-[11px] font-semibold text-slate-950"
          >
            <Check className="h-3 w-3" /> Lock
          </button>
          <button
            type="button"
            onClick={onCancelRoomScan}
            className="rounded-lg bg-slate-800 p-1 text-slate-300"
            title="Cancel room scan"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={cycleSide}
            title="Tap to cycle side (Left / Ahead / Right / Back / Here)"
            className="rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold capitalize text-cyan-300"
          >
            {placement}
          </button>
          <button
            type="button"
            onClick={() => quickPlace("room", "Room")}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-violet-600/80 py-1.5 font-medium"
          >
            <Square className="h-3 w-3" /> Room
          </button>
          <button
            type="button"
            onClick={() => quickPlace("door", "Door")}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-600/80 py-1.5 font-medium"
          >
            <DoorOpen className="h-3 w-3" /> Door
          </button>
          <button
            type="button"
            onClick={() => quickPlace("stairs", "Stairs")}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600/80 py-1.5 font-medium"
          >
            <Layers className="h-3 w-3" /> Stairs
          </button>
          <button
            type="button"
            onClick={() => onStartRoomScan("room")}
            className="flex items-center justify-center gap-1 rounded-lg bg-teal-600/85 px-2.5 py-1.5 font-medium"
          >
            <Ruler className="h-3 w-3" /> Scan
          </button>
        </div>
      )}

      {/* Minimalist Row 2: Core Actions */}
      <div className="flex items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={onToggleTracking}
          className={`flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold ${
            isRunning ? "bg-rose-600 hover:bg-rose-500" : "bg-cyan-500 text-slate-950 hover:bg-cyan-400"
          }`}
        >
          {isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {isRunning ? "Pause" : "Start"}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer("move")}
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 ${
            drawer === "move" ? "bg-cyan-600 text-white" : "bg-slate-800"
          }`}
        >
          <Move className="h-3.5 w-3.5" /> Move
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer("all-types")}
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 ${
            drawer === "all-types" ? "bg-violet-600 text-white" : "bg-slate-800"
          }`}
        >
          <Grid className="h-3.5 w-3.5" /> All
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer("tools")}
          className={`rounded-lg p-1.5 ${drawer === "tools" ? "bg-amber-600 text-white" : "bg-slate-800"}`}
          title="Tools & Calibration"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onUndo}
          title="Undo"
          className="rounded-lg bg-slate-800 p-1.5"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={isSaving}
          onClick={onSaveDraft}
          className="ml-auto flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {isSaving ? "..." : "Save"}
        </button>
      </div>
    </div>
  );
}
