import { useEffect, useRef } from "react";
import type {
  ArPose,
  NeuralFrameResult,
  RoomScanState,
  TrackerDiagnostics,
  VisionFrameResult,
} from "@/lib/ar/types";

interface ArCameraViewProps {
  pose: ArPose;
  diag: TrackerDiagnostics;
  corridorWidthM: number;
  vision: VisionFrameResult | null;
  neural: NeuralFrameResult | null;
  roomScan: RoomScanState;
  showHudDetails?: boolean;
  onVideoFrame: (video: HTMLVideoElement, dtSec: number) => void;
  onCameraReady: (active: boolean) => void;
  onCameraError: (msg: string) => void;
}

const DET_COLOR: Record<string, string> = {
  door: "#fbbf24",
  opening: "#22d3ee",
  corner: "#34d399",
};

export function ArCameraView({
  pose,
  diag,
  corridorWidthM,
  vision,
  neural,
  roomScan,
  showHudDetails = false,
  onVideoFrame,
  onCameraReady,
  onCameraError,
}: ArCameraViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameCbRef = useRef(onVideoFrame);
  frameCbRef.current = onVideoFrame;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;

    async function initCam() {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        onCameraError("Camera API unavailable (requires HTTPS or localhost).");
        onCameraReady(false);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        onCameraReady(true);
      } catch (err) {
        onCameraError(err instanceof Error ? err.message : "Camera permission denied.");
        onCameraReady(false);
      }
    }

    initCam();
    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [onCameraReady, onCameraError]);

  // Run vision processing loop throttled at ~18Hz for battery/thermal efficiency on Android Chrome
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let active = true;

    const tick = (now: number) => {
      if (!active) return;
      const dtMs = now - lastTime;
      if (dtMs >= 55 && videoRef.current && videoRef.current.readyState >= 2) {
        lastTime = now;
        frameCbRef.current(videoRef.current, dtMs / 1000);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, []);

  // Draw AR HUD, optical-flow points, corridor boundaries, and ML detection boxes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = (canvas.width = canvas.clientWidth || 640);
    const h = (canvas.height = canvas.clientHeight || 480);
    ctx.clearRect(0, 0, w, h);

    // 1. Optional debug optical flow vectors (hidden in minimalist mode)
    if (showHudDetails && vision) {
      ctx.lineWidth = 1.5;
      for (const fv of vision.flowVectors) {
        const px = fv.x * w;
        const py = fv.y * h;
        const tx = px + fv.dx * w * 2.5;
        const ty = py + fv.dy * h * 2.5;
        ctx.strokeStyle = "rgba(34,211,238,0.45)";
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.fillStyle = "#22d3ee";
        ctx.beginPath();
        ctx.arc(px, py, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. Optional perspective corridor floor guide (hidden in minimalist mode)
    const cx = w / 2;
    const cy = h / 2;
    if (showHudDetails) {
      const vpX = vision?.vanishingPoint ? vision.vanishingPoint.x * w : cx;
      const vpY = vision?.vanishingPoint
        ? vision.vanishingPoint.y * h
        : Math.max(40, Math.min(h - 60, cy + pose.pitch * h * 0.45));

      const halfSpread = Math.min(w * 0.42, corridorWidthM * 48);
      ctx.strokeStyle = "rgba(34,211,238,0.35)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(cx - halfSpread, h);
      ctx.lineTo(vpX - halfSpread * 0.16, vpY + 12);
      ctx.moveTo(cx + halfSpread, h);
      ctx.lineTo(vpX + halfSpread * 0.16, vpY + 12);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 3. Minimalist confirmed detection boxes (doors & openings)
    if (vision) {
      for (const det of vision.detections) {
        if (!det.confirmed && !showHudDetails) continue;
        if (det.kind === "corner" && !showHudDetails) continue;
        const color = DET_COLOR[det.kind] || "#22d3ee";
        const bx = det.bbox.x * w;
        const by = det.bbox.y * h;
        const bw = det.bbox.w * w;
        const bh = det.bbox.h * h;

        ctx.strokeStyle = color;
        ctx.lineWidth = det.confirmed ? 1.5 : 1;
        if (!det.confirmed) ctx.setLineDash([4, 4]);
        ctx.strokeRect(bx, by, bw, bh);
        ctx.setLineDash([]);

        const tag = `${det.label} ${det.distanceM.toFixed(1)}m`;
        ctx.font = "600 10px monospace";
        const tw = ctx.measureText(tag).width + 8;
        const labelY = Math.max(16, by - 4);
        ctx.fillStyle = "rgba(2, 6, 23, 0.72)";
        ctx.fillRect(bx, labelY - 12, tw, 14);
        ctx.fillStyle = color;
        ctx.textAlign = "left";
        ctx.fillText(tag, bx + 4, labelY - 1);
      }
    }

    // 3b. Minimalist neural semantic boxes (SegFormer ADE20K + Depth V2)
    if (neural) {
      for (const nd of neural.detections) {
        if (nd.category === "floor" || nd.category === "wall") continue;
        const color =
          nd.category === "door" ? "#fbbf24" : nd.category === "stairs" || nd.category === "escalator" ? "#34d399" : "#f472b6";
        const bx = nd.bbox.x * w;
        const by = nd.bbox.y * h;
        const bw = nd.bbox.w * w;
        const bh = nd.bbox.h * h;

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(bx, by, bw, bh);

        const tag = `AI ${nd.label} ${nd.distanceM.toFixed(1)}m`;
        ctx.font = "600 10px monospace";
        const tw = ctx.measureText(tag).width + 8;
        const labelY = Math.max(16, by - 4);
        ctx.fillStyle = "rgba(2, 6, 23, 0.78)";
        ctx.fillRect(bx, labelY - 12, tw, 14);
        ctx.fillStyle = color;
        ctx.textAlign = "left";
        ctx.fillText(tag, bx + 4, labelY - 1);
      }
    }

    // 4. Clean subtle center reticle
    ctx.strokeStyle = diag.mode === "paused" ? "rgba(255,255,255,0.35)" : "rgba(34,211,238,0.75)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.moveTo(cx - 16, cy);
    ctx.lineTo(cx - 6, cy);
    ctx.moveTo(cx + 6, cy);
    ctx.lineTo(cx + 16, cy);
    ctx.stroke();

    // 5. Baseboard distance tick (shown when scanning a room or in detailed HUD)
    if (
      (roomScan.active || showHudDetails) &&
      vision?.baseboardYNorm !== null &&
      vision?.baseboardYNorm !== undefined &&
      vision.wallDistanceM !== null
    ) {
      const by = vision.baseboardYNorm * h;
      ctx.strokeStyle = roomScan.active ? "#34d399" : "rgba(250, 204, 21, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 45, by);
      ctx.lineTo(cx + 45, by);
      ctx.stroke();

      ctx.font = "600 10px monospace";
      ctx.fillStyle = roomScan.active ? "#34d399" : "#facc15";
      ctx.textAlign = "center";
      ctx.fillText(`${vision.wallDistanceM.toFixed(1)}m`, cx, by - 5);
    }

    // 6. Top-left minimal status pill
    const deg = (((pose.yaw * 180) / Math.PI) % 360 + 360) % 360;
    const hudText =
      roomScan.active && roomScan.bounds
        ? `${roomScan.autoTriggered ? "AUTO " : ""}ROOM ${roomScan.bounds.w.toFixed(1)}×${roomScan.bounds.h.toFixed(1)}m`
        : `${deg.toFixed(0)}° • ${diag.totalDistanceM.toFixed(1)}m`;
    ctx.font = "600 11px monospace";
    const hw = ctx.measureText(hudText).width + 14;
    ctx.fillStyle = roomScan.active ? "rgba(6, 78, 59, 0.8)" : "rgba(2, 6, 23, 0.65)";
    ctx.fillRect(10, 10, hw, 22);
    ctx.fillStyle = roomScan.active ? "#34d399" : "#e2e8f0";
    ctx.textAlign = "left";
    ctx.fillText(hudText, 17, 25);
  }, [pose, diag, corridorWidthM, vision, neural, roomScan, showHudDetails]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950">
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className="h-full w-full object-cover"
      />
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
    </div>
  );
}
