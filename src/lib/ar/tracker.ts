import type { ArPose, TrackerDiagnostics, TrackingMode } from "./types";

type PoseListener = (pose: ArPose, diag: TrackerDiagnostics) => void;

export class ArHybridTracker {
  private mode: TrackingMode = "paused";
  private pose: ArPose = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    confidence: 1,
    timestamp: Date.now(),
  };
  private diag: TrackerDiagnostics = {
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
  };

  private strideLengthM = 0.72;
  private yawOffsetRad = 0;
  private rawHeadingRad = 0;
  private lastStepTime = 0;
  private listeners = new Set<PoseListener>();
  private xrSession: XRSession | null = null;
  private xrRefSpace: XRReferenceSpace | null = null;
  private xrOrigin: { x: number; y: number; z: number } | null = null;
  private rafId: number | null = null;
  private frameCount = 0;
  private lastFpsCheck = Date.now();

  constructor(strideLengthM = 0.72) {
    this.strideLengthM = strideLengthM;
  }

  subscribe(fn: PoseListener): () => void {
    this.listeners.add(fn);
    fn({ ...this.pose }, { ...this.diag });
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.diag.mode = this.mode;
    for (const fn of this.listeners) {
      fn({ ...this.pose }, { ...this.diag });
    }
  }

  setStrideLength(m: number) {
    this.strideLengthM = Math.max(0.3, Math.min(1.5, m));
  }

  setCameraActive(active: boolean) {
    this.diag.cameraActive = active;
    this.emit();
  }

  /** Zeroes out current heading or shifts yaw by targetYawRad. */
  calibrateHeading(targetYawRad = 0) {
    this.yawOffsetRad = targetYawRad - this.rawHeadingRad;
    this.pose.yaw = targetYawRad;
    this.emit();
  }

  /** Re-anchors the current (x, y) pose (e.g. when user taps mini-map to fix drift). */
  recenterPose(x: number, y: number) {
    this.pose.x = x;
    this.pose.y = y;
    this.xrOrigin = null;
    this.emit();
  }

  /** Manual step forward/back/turn for desktop testing or fine-tuning on-site. */
  nudge(dxMeters: number, dyMeters: number, dYawRad = 0) {
    this.pose.yaw += dYawRad;
    const dist = Math.hypot(dxMeters, dyMeters);
    this.pose.x += dxMeters;
    this.pose.y += dyMeters;
    this.pose.timestamp = Date.now();
    this.diag.totalDistanceM += dist;
    this.emit();
  }

  /**
   * Fuse optical flow rotation + forward velocity from ArVisionEngine.
   * Keeps camera tracking silky smooth at any angle, even between step spikes.
   */
  feedVisionMotion(deltaYawRad: number, forwardSpeedMps: number, dtSec: number, visionMs: number) {
    this.diag.visionActive = true;
    this.diag.visionMs = visionMs;
    if (this.mode === "paused") {
      this.emit();
      return;
    }

    // In WebXR mode, ARCore owns 6DoF pose directly; only update vision telemetry
    if (this.mode === "webxr") {
      this.emit();
      return;
    }

    // Complementary fusion: if IMU compass is inactive or indoors near steel interference,
    // optical flow carries higher yaw weight; otherwise blend smoothly
    const yawWeight = this.diag.imuActive ? 0.35 : 1.0;
    if (Math.abs(deltaYawRad) > 0.002) {
      this.pose.yaw += deltaYawRad * yawWeight;
    }

    if (forwardSpeedMps > 0.12) {
      const stepDist = Math.min(0.45, forwardSpeedMps * Math.max(0.02, dtSec));
      this.pose.x += Math.cos(this.pose.yaw) * stepDist;
      this.pose.y += Math.sin(this.pose.yaw) * stepDist;
      this.diag.totalDistanceM += stepDist;
      this.pose.confidence = Math.min(0.88, Math.max(this.pose.confidence, 0.72));
    }

    this.pose.timestamp = Date.now();
    this.emit();
  }

  async checkWebXrSupport(): Promise<boolean> {
    if (typeof navigator === "undefined" || !("xr" in navigator) || !navigator.xr) {
      this.diag.webxrSupported = false;
      return false;
    }
    try {
      const ok = await navigator.xr.isSessionSupported("immersive-ar");
      this.diag.webxrSupported = ok;
      return ok;
    } catch {
      this.diag.webxrSupported = false;
      return false;
    }
  }

  async start(preferWebXr = true): Promise<TrackingMode> {
    this.diag.lastError = null;
    const xrOk = preferWebXr ? await this.checkWebXrSupport() : false;

    if (xrOk && navigator.xr) {
      try {
        this.xrSession = await navigator.xr.requestSession("immersive-ar", {
          optionalFeatures: ["local-floor", "hit-test", "dom-overlay"],
        });
        this.xrRefSpace = await this.xrSession.requestReferenceSpace("local");
        this.mode = "webxr";
        this.xrSession.addEventListener("end", () => {
          this.xrSession = null;
          if (this.mode === "webxr") {
            this.startImuFallback();
          }
        });
        this.runXrLoop();
        this.emit();
        return this.mode;
      } catch (err) {
        this.diag.lastError = err instanceof Error ? err.message : "WebXR init failed; using IMU + Vision Flow";
      }
    }

    return this.startImuFallback();
  }

  private runXrLoop() {
    if (!this.xrSession || !this.xrRefSpace) return;
    const onFrame = (_time: number, frame: XRFrame) => {
      if (!this.xrSession || this.mode !== "webxr") return;
      const viewerPose = frame.getViewerPose(this.xrRefSpace!);
      if (viewerPose) {
        const pos = viewerPose.transform.position;
        const q = viewerPose.transform.orientation;
        const siny = 2 * (q.w * q.y - q.z * q.x);
        const cosy = 1 - 2 * (q.y * q.y + q.x * q.x);
        const yaw = -Math.atan2(siny, cosy);
        const sinp = Math.max(-1, Math.min(1, 2 * (q.w * q.x + q.y * q.z)));
        const pitch = Math.asin(sinp);
        const sinr = 2 * (q.w * q.z + q.x * q.y);
        const cosr = 1 - 2 * (q.x * q.x + q.z * q.z);
        const roll = Math.atan2(sinr, cosr);

        if (!this.xrOrigin) {
          this.xrOrigin = { x: pos.x - this.pose.x, y: pos.z - this.pose.y, z: pos.y };
        }
        const nx = pos.x - this.xrOrigin.x;
        const ny = pos.z - this.xrOrigin.y;
        const stepDist = Math.hypot(nx - this.pose.x, ny - this.pose.y);
        if (stepDist > 0.01 && stepDist < 3) {
          this.diag.totalDistanceM += stepDist;
        }
        this.pose = {
          x: nx,
          y: ny,
          z: pos.y - this.xrOrigin.z,
          yaw: yaw + this.yawOffsetRad,
          pitch,
          roll,
          confidence: 0.96,
          timestamp: Date.now(),
        };
      }
      this.tickFps();
      this.emit();
      this.xrSession.requestAnimationFrame(onFrame);
    };
    this.xrSession.requestAnimationFrame(onFrame);
  }

  private startImuFallback(): TrackingMode {
    this.mode = "imu-flow";
    if (typeof window !== "undefined") {
      window.addEventListener("deviceorientation", this.handleOrientation);
      window.addEventListener("devicemotion", this.handleMotion);
      this.diag.imuActive = true;
    }
    const loop = () => {
      if (this.mode !== "imu-flow") return;
      this.tickFps();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
    this.emit();
    return this.mode;
  }

  private handleOrientation = (e: DeviceOrientationEvent) => {
    const webkitHeading = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
    const deg = typeof webkitHeading === "number" ? webkitHeading : e.alpha !== null ? 360 - e.alpha : null;
    if (deg !== null) {
      this.rawHeadingRad = (deg * Math.PI) / 180;
      const targetYaw = this.rawHeadingRad + this.yawOffsetRad;
      // Smooth heading jitter
      const diff = Math.atan2(Math.sin(targetYaw - this.pose.yaw), Math.cos(targetYaw - this.pose.yaw));
      this.pose.yaw += diff * 0.35;
    }
    if (typeof e.beta === "number") {
      // Holding phone upright ~90 deg beta -> pitch 0 rad
      this.pose.pitch = ((e.beta - 90) * Math.PI) / 180;
    }
    if (typeof e.gamma === "number") {
      this.pose.roll = (e.gamma * Math.PI) / 180;
    }
    this.pose.timestamp = Date.now();
    this.emit();
  };

  private handleMotion = (e: DeviceMotionEvent) => {
    const acc = e.accelerationIncludingGravity;
    if (!acc || acc.x === null || acc.y === null || acc.z === null) return;
    const mag = Math.hypot(acc.x, acc.y, acc.z);
    const now = Date.now();
    if (mag > 11.8 && now - this.lastStepTime > 380) {
      this.lastStepTime = now;
      this.diag.stepCount += 1;
      this.diag.totalDistanceM += this.strideLengthM;
      this.pose.x += Math.cos(this.pose.yaw) * this.strideLengthM;
      this.pose.y += Math.sin(this.pose.yaw) * this.strideLengthM;
      this.pose.confidence = 0.7;
      this.pose.timestamp = now;
      this.emit();
    }
  };

  private tickFps() {
    this.frameCount += 1;
    const now = Date.now();
    if (now - this.lastFpsCheck >= 1000) {
      this.diag.fps = this.frameCount;
      this.frameCount = 0;
      this.lastFpsCheck = now;
    }
  }

  stop() {
    this.mode = "paused";
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.xrSession) {
      this.xrSession.end().catch(() => {});
      this.xrSession = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("deviceorientation", this.handleOrientation);
      window.removeEventListener("devicemotion", this.handleMotion);
    }
    this.diag.imuActive = false;
    this.emit();
  }
}
