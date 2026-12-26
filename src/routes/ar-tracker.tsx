import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Plus, Wifi } from "lucide-react";
import { toast } from "sonner";
import { ArCameraView } from "@/components/ar/ArCameraView";
import { ArControls } from "@/components/ar/ArControls";
import { Live3DViewer } from "@/components/ar/Live3DViewer";
import { LiveMiniMap } from "@/components/ar/LiveMiniMap";
import { ArLayoutBuilder, createEmptyMapDoc, DEFAULT_AR_CONFIG } from "@/lib/ar/layout-builder";
import { ArNeuralClient } from "@/lib/ar/neural-client";
import { ArHybridTracker } from "@/lib/ar/tracker";
import { ArVisionEngine } from "@/lib/ar/vision-engine";
import type {
  ArAnchorInput,
  ArPose,
  ArSessionConfig,
  NeuralEngineState,
  NeuralFrameResult,
  RoomScanState,
  TrackerDiagnostics,
  VisionFrameResult,
} from "@/lib/ar/types";
import { loadDraft, saveDraft } from "@/lib/map/store";
import type { MapDoc } from "@/lib/map/types";

export const Route = createFileRoute("/ar-tracker")({
  component: ArTrackerPage,
});

const AR_AUTOSAVE_KEY = "ar_tracker_autosave_v1";

function ArTrackerPage() {
  const trackerRef = useRef<ArHybridTracker | null>(null);
  const builderRef = useRef<ArLayoutBuilder | null>(null);
  const visionEngineRef = useRef<ArVisionEngine | null>(null);
  const neuralRef = useRef<ArNeuralClient | null>(null);

  const [doc, setDoc] = useState<MapDoc>(() => createEmptyMapDoc("College Building", ["Ground Floor"]));
  const [activeFloorId, setActiveFloorId] = useState<string>("");
  const [pose, setPose] = useState<ArPose>({
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    confidence: 1,
    timestamp: Date.now(),
  });
  const [diag, setDiag] = useState<TrackerDiagnostics>({
    mode: "paused",
    fps: 0,
    webxrSupported: false,
    imuActive: false,
    cameraActive: false,
    visionActive: false,
    visionMs: 0,
    stepCount: 0,
    totalDistanceM: 0,
    lastError: null,
  });
  const [vision, setVision] = useState<VisionFrameResult | null>(null);
  const [neural, setNeural] = useState<NeuralFrameResult | null>(null);
  const [neuralState, setNeuralState] = useState<NeuralEngineState>({
    status: "idle",
    backend: "none",
    progressPct: 0,
    lastError: null,
    lastMs: 0,
  });
  const [roomScan, setRoomScan] = useState<RoomScanState>({
    active: false,
    targetType: "room",
    wallPoints: [],
    bounds: null,
  });
  const [config, setConfig] = useState<ArSessionConfig>(DEFAULT_AR_CONFIG);
  const [showSetup, setShowSetup] = useState(true);
  const [buildingName, setBuildingName] = useState("College Main Block");
  const [floorsText, setFloorsText] = useState("Ground Floor, 1st Floor, 2nd Floor");
  const [isSaving, setIsSaving] = useState(false);
  const [viewMode, setViewMode] = useState<"ar" | "3d">("ar");

  useEffect(() => {
    const tracker = new ArHybridTracker(DEFAULT_AR_CONFIG.strideLengthM);
    trackerRef.current = tracker;
    visionEngineRef.current = new ArVisionEngine();
    const neuralClient = new ArNeuralClient();
    neuralRef.current = neuralClient;

    const unsubNeuralState = neuralClient.subscribeState(setNeuralState);
    const unsubNeuralResult = neuralClient.subscribeResult((res) => {
      setNeural(res);
      if (diagRef.current.mode !== "paused" && builderRef.current) {
        const applied = builderRef.current.applyNeuralResult(poseRef.current, res);
        if (applied.changed) {
          setDoc(structuredClone(builderRef.current.getDoc()));
        }
        setRoomScan(builderRef.current.getRoomScanState());
      }
    });
    if (DEFAULT_AR_CONFIG.deepMlEnabled) {
      neuralClient.init();
    }

    let initialDoc = createEmptyMapDoc("College Building", ["Ground Floor"]);
    try {
      const raw = localStorage.getItem(AR_AUTOSAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { doc?: MapDoc; activeFloorId?: string };
        if (parsed.doc && parsed.doc.floors.length > 0) {
          initialDoc = parsed.doc;
          setShowSetup(false);
        }
      }
    } catch {
      // ignore corrupt autosave
    }

    const builder = new ArLayoutBuilder(initialDoc, initialDoc.floors[0]?.id, DEFAULT_AR_CONFIG);
    builderRef.current = builder;
    setDoc(builder.getDoc());
    setActiveFloorId(builder.getActiveFloorId());

    const unsub = tracker.subscribe((nextPose, nextDiag) => {
      setPose(nextPose);
      setDiag(nextDiag);
      if (nextDiag.mode !== "paused" && builderRef.current) {
        const res = builderRef.current.pushPose(nextPose);
        if (res.changed) {
          setDoc(structuredClone(res.doc));
        }
        setRoomScan(builderRef.current.getRoomScanState());
      }
    });

    tracker.checkWebXrSupport();

    return () => {
      unsub();
      unsubNeuralState();
      unsubNeuralResult();
      neuralClient.dispose();
      tracker.stop();
    };
  }, []);

  // Local autosave every 3 seconds
  useEffect(() => {
    const id = setInterval(() => {
      if (!builderRef.current) return;
      try {
        localStorage.setItem(
          AR_AUTOSAVE_KEY,
          JSON.stringify({
            doc: builderRef.current.getDoc(),
            activeFloorId: builderRef.current.getActiveFloorId(),
            savedAt: new Date().toISOString(),
          })
        );
      } catch {
        // ignore quota errors
      }
    }, 3000);
    return () => clearInterval(id);
  }, []);

  const handleCreateNewSession = () => {
    const floorList = floorsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const freshDoc = createEmptyMapDoc(buildingName, floorList);
    const builder = new ArLayoutBuilder(freshDoc, freshDoc.floors[0]?.id, config);
    builderRef.current = builder;
    setDoc(builder.getDoc());
    setActiveFloorId(builder.getActiveFloorId());
    setRoomScan(builder.getRoomScanState());
    trackerRef.current?.recenterPose(0, 0);
    setShowSetup(false);
    toast.success(`Started new map: ${freshDoc.name}`);
  };

  const handleLoadExistingDraft = async () => {
    const res = await loadDraft();
    if (!res.doc || res.doc.floors.length === 0) {
      toast.error("No existing draft found. Create a new map instead.");
      return;
    }
    const builder = new ArLayoutBuilder(res.doc, res.doc.floors[0].id, config);
    builderRef.current = builder;
    setDoc(builder.getDoc());
    setActiveFloorId(builder.getActiveFloorId());
    setRoomScan(builder.getRoomScanState());
    setShowSetup(false);
    toast.success(`Loaded draft: ${res.doc.name}`);
  };

  const handleToggleTracking = async () => {
    const tracker = trackerRef.current;
    if (!tracker) return;
    if (diag.mode === "paused") {
      const mode = await tracker.start(true);
      toast.info(`Tracking active (${mode === "webxr" ? "WebXR 6DoF" : "IMU + Vision Flow"})`);
    } else {
      tracker.stop();
    }
  };

  const handleAddAnchor = (input: ArAnchorInput) => {
    if (!builderRef.current) return;
    const obj = builderRef.current.addAnchor(pose, input);
    setDoc(structuredClone(builderRef.current.getDoc()));
    toast.success(`Added ${obj.type}: ${obj.name}`);
  };

  const handleUpdateConfig = (partial: Partial<ArSessionConfig>) => {
    const next = { ...config, ...partial };
    setConfig(next);
    builderRef.current?.updateConfig(partial);
    if (partial.strideLengthM) {
      trackerRef.current?.setStrideLength(partial.strideLengthM);
    }
    if (partial.deepMlEnabled === true) {
      neuralRef.current?.init();
    } else if (partial.deepMlEnabled === false) {
      neuralRef.current?.dispose();
      setNeural(null);
    }
  };

  const handleReanchor = (x: number, y: number) => {
    trackerRef.current?.recenterPose(x, y);
    builderRef.current?.reanchor(x, y);
    toast.info(`Re-anchored pose to (${x.toFixed(1)}m, ${y.toFixed(1)}m)`);
  };

  const handleUndo = () => {
    if (builderRef.current?.undoLast()) {
      setDoc(structuredClone(builderRef.current.getDoc()));
      toast.info("Undid last item");
    }
  };

  /** Omnidirectional movement: forward/back, strafe left/right, rotate left/right */
  const handleMove = (forwardM: number, strafeM: number, turnRad: number) => {
    const nextYaw = pose.yaw + turnRad;
    const dx = Math.cos(nextYaw) * forwardM - Math.sin(nextYaw) * strafeM;
    const dy = Math.sin(nextYaw) * forwardM + Math.cos(nextYaw) * strafeM;
    trackerRef.current?.nudge(dx, dy, turnRad);

    if (builderRef.current) {
      const nextPose: ArPose = {
        ...pose,
        x: pose.x + dx,
        y: pose.y + dy,
        yaw: nextYaw,
        timestamp: Date.now(),
      };
      const res = builderRef.current.pushPose(nextPose);
      if (res.changed) setDoc(structuredClone(res.doc));
      setRoomScan(builderRef.current.getRoomScanState());
    }
  };

  const handleStartRoomScan = (type: RoomScanState["targetType"]) => {
    if (!builderRef.current) return;
    builderRef.current.startRoomScan(type, pose);
    setRoomScan(builderRef.current.getRoomScanState());
    toast.info("Room Scan started: sweep walls or walk corners, then tap Lock Room.");
  };

  const handleSampleRoomWall = () => {
    if (!builderRef.current) return;
    builderRef.current.sampleRoomWall(pose, vision?.wallDistanceM ?? 2.5);
    setRoomScan(builderRef.current.getRoomScanState());
  };

  const handleCommitRoomScan = (name: string, gender?: ArAnchorInput["gender"], color?: string) => {
    if (!builderRef.current) return;
    const obj = builderRef.current.commitRoomScan(name, gender, color);
    setRoomScan(builderRef.current.getRoomScanState());
    if (obj) {
      setDoc(structuredClone(builderRef.current.getDoc()));
      toast.success(`Measured ${obj.name}: ${obj.w.toFixed(1)}m × ${obj.h.toFixed(1)}m`);
    }
  };

  const handleCancelRoomScan = () => {
    builderRef.current?.cancelRoomScan();
    if (builderRef.current) setRoomScan(builderRef.current.getRoomScanState());
  };

  const handleExportJson = () => {
    if (!builderRef.current) return;
    const json = JSON.stringify(builderRef.current.getDoc(), null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${doc.name.replace(/\s+/g, "_").toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleResetPose = () => {
    trackerRef.current?.recenterPose(0, 0);
    trackerRef.current?.calibrateHeading(0);
    builderRef.current?.reanchor(0, 0);
    toast.info("Pose reset to (0m, 0m)");
  };

  const handleSaveDraft = async () => {
    if (!builderRef.current) return;
    setIsSaving(true);
    try {
      await saveDraft(null, builderRef.current.getDoc());
      toast.success("Saved to Draft! Open Admin Editor to refine or publish.");
    } catch {
      toast.error("Failed to save draft.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddFloor = () => {
    if (!builderRef.current) return;
    const f = builderRef.current.addFloor(`Floor ${doc.floors.length}`);
    builderRef.current.setActiveFloor(f.id);
    setDoc(structuredClone(builderRef.current.getDoc()));
    setActiveFloorId(f.id);
    toast.success(`Switched to ${f.name}`);
  };

  const onCameraReady = useCallback((active: boolean) => {
    trackerRef.current?.setCameraActive(active);
  }, []);

  const onCameraError = useCallback((msg: string) => {
    toast.error(msg);
  }, []);

  const poseRef = useRef(pose);
  poseRef.current = pose;
  const diagRef = useRef(diag);
  diagRef.current = diag;
  const configRef = useRef(config);
  configRef.current = config;

  const handleVideoFrame = useCallback((video: HTMLVideoElement, dtSec: number) => {
    const engine = visionEngineRef.current;
    if (!engine) return;
    const res = engine.processVideoFrame(
      video,
      poseRef.current.pitch,
      dtSec,
      configRef.current.detectSensitivity,
      configRef.current.cameraHeightM
    );
    if (!res) return;
    setVision(res);

    if (configRef.current.deepMlEnabled) {
      neuralRef.current?.maybeProcessVideoFrame(video, 500);
    }

    trackerRef.current?.feedVisionMotion(res.deltaYawRad, res.forwardSpeedMps, dtSec, res.processTimeMs);

    if (diagRef.current.mode !== "paused" && builderRef.current) {
      const applied = builderRef.current.applyVisionResult(poseRef.current, res);
      if (applied.changed) {
        setDoc(structuredClone(builderRef.current.getDoc()));
      }
      setRoomScan(builderRef.current.getRoomScanState());
    }
  }, []);

  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="z-20 flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/85 px-3 py-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <Link to="/" className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="leading-tight">
            <div className="text-xs font-semibold text-slate-100">{doc.name}</div>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <Wifi className="h-3 w-3 text-cyan-400" />
              <span>{diag.mode.toUpperCase()}</span>
              <span>
                •{" "}
                {neuralState.status === "ready"
                  ? `AI ${neuralState.backend.toUpperCase()}`
                  : neuralState.status === "loading"
                    ? `AI ${neuralState.progressPct}%`
                    : `${diag.visionMs.toFixed(0)}ms CV`}
              </span>
              <span>• {doc.objects.length} objs</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={activeFloorId}
            onChange={(e) => {
              builderRef.current?.setActiveFloor(e.target.value);
              setActiveFloorId(e.target.value);
            }}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
          >
            {doc.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddFloor}
            title="Add floor"
            className="rounded-lg bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode((v) => (v === "ar" ? "3d" : "ar"))}
            className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
              viewMode === "3d" ? "bg-cyan-500 text-slate-950" : "bg-slate-800 text-cyan-300 hover:bg-slate-700"
            }`}
          >
            {viewMode === "3d" ? "AR Cam" : "3D Model"}
          </button>
          <button
            type="button"
            onClick={() => setShowSetup(true)}
            className="rounded-lg bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
          >
            New Map
          </button>
        </div>
      </header>

      {/* Main Camera or 3D Model + Floating MiniMap */}
      <div className="relative flex-1 overflow-hidden">
        {viewMode === "3d" ? (
          <Live3DViewer doc={doc} pose={pose} activeFloorId={activeFloorId} />
        ) : (
          <ArCameraView
            pose={pose}
            diag={diag}
            corridorWidthM={config.corridorWidthM}
            vision={vision}
            neural={neural}
            roomScan={roomScan}
            showHudDetails={config.showHudDetails}
            onVideoFrame={handleVideoFrame}
            onCameraReady={onCameraReady}
            onCameraError={onCameraError}
          />
        )}

        <div className="absolute right-3 top-3 z-10">
          <LiveMiniMap
            doc={doc}
            activeFloorId={activeFloorId}
            pose={pose}
            roomScan={roomScan}
            onReanchor={handleReanchor}
          />
        </div>

        {diag.lastError && (
          <div className="absolute left-3 top-11 z-10 max-w-xs rounded-lg border border-amber-500/40 bg-amber-950/85 px-2.5 py-1.5 text-[11px] text-amber-200">
            {diag.lastError}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="z-20">
        <ArControls
          diag={diag}
          config={config}
          roomScan={roomScan}
          isSaving={isSaving}
          onToggleTracking={handleToggleTracking}
          onAddAnchor={handleAddAnchor}
          onUpdateConfig={handleUpdateConfig}
          onCalibrateHeading={() => trackerRef.current?.calibrateHeading(0)}
          onUndo={handleUndo}
          onMove={handleMove}
          onStartRoomScan={handleStartRoomScan}
          onSampleRoomWall={handleSampleRoomWall}
          onCommitRoomScan={handleCommitRoomScan}
          onCancelRoomScan={handleCancelRoomScan}
          onExportJson={handleExportJson}
          onResetPose={handleResetPose}
          onSaveDraft={handleSaveDraft}
        />
      </div>

      {/* On-Site New Map / Session Setup Modal */}
      {showSetup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl">
            <h2 className="text-lg font-bold text-cyan-400">AR Map Session Setup</h2>
            <p className="mt-1 text-xs text-slate-400">
              Create a new building map on-site or load your existing draft.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Building / College Name</label>
                <input
                  type="text"
                  value={buildingName}
                  onChange={(e) => setBuildingName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Floors (comma-separated)</label>
                <input
                  type="text"
                  value={floorsText}
                  onChange={(e) => setFloorsText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={handleCreateNewSession}
                className="flex-1 rounded-lg bg-cyan-500 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Start New Map
              </button>
              <button
                type="button"
                onClick={handleLoadExistingDraft}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-800 py-2.5 text-sm font-medium hover:bg-slate-700"
              >
                Load Existing Draft
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
