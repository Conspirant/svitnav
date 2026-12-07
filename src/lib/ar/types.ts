import type { MapDoc, ObjType } from "@/lib/map/types";

export type TrackingMode = "webxr" | "imu-flow" | "manual" | "paused";

export interface ArPose {
  /** Position in meters (map X = east/right, map Y = south/down on 2D SVG) */
  x: number;
  y: number;
  /** Elevation in meters */
  z: number;
  /** Heading in radians (0 = +X / East, PI/2 = +Y / South) */
  yaw: number;
  /** Camera pitch in radians (0 = level, >0 = tilted up, <0 = tilted down) */
  pitch: number;
  /** Camera roll in radians */
  roll: number;
  /** Confidence 0..1 */
  confidence: number;
  timestamp: number;
}

export type AnchorPlacement = "left" | "right" | "ahead" | "back" | "here";

export interface ArAnchorInput {
  type: Exclude<ObjType, "outline">;
  name: string;
  placement: AnchorPlacement;
  width?: number;
  depth?: number;
  connector?: string;
  gender?: "boys" | "girls" | "unisex" | "accessible";
  color?: string;
}

export type VisionDetectionKind = "door" | "opening" | "corner";

export interface VisionDetection {
  id: string;
  kind: VisionDetectionKind;
  label: string;
  confidence: number;
  /** Normalized screen bounding box (0..1) */
  bbox: { x: number; y: number; w: number; h: number };
  /** Estimated metric distance from camera */
  distanceM: number;
  /** Horizontal bearing offset from camera center (radians, + = right, - = left) */
  bearingRad: number;
  /** True once observed across consecutive frames (Track-Before-Confirm) */
  confirmed: boolean;
}

export interface FlowVector {
  /** Normalized screen coordinates (0..1) */
  x: number;
  y: number;
  /** Normalized frame displacement */
  dx: number;
  dy: number;
}

export interface VisionFrameResult {
  detections: VisionDetection[];
  flowVectors: FlowVector[];
  deltaYawRad: number;
  forwardSpeedMps: number;
  estimatedCorridorWidthM: number | null;
  /** Distance (m) from camera to the center floor-wall baseboard seam */
  wallDistanceM: number | null;
  /** Normalized Y (0..1) of the center floor-wall baseboard seam */
  baseboardYNorm: number | null;
  vanishingPoint: { x: number; y: number } | null;
  processTimeMs: number;
}

export interface RoomScanState {
  active: boolean;
  autoTriggered?: boolean;
  entryPoint?: [number, number];
  targetType: "room" | "lab" | "lobby" | "restroom";
  wallPoints: [number, number][];
  bounds: { x: number; y: number; w: number; h: number } | null;
}

export interface TrackerDiagnostics {
  mode: TrackingMode;
  fps: number;
  webxrSupported: boolean;
  imuActive: boolean;
  cameraActive: boolean;
  visionActive: boolean;
  visionMs: number;
  stepCount: number;
  totalDistanceM: number;
  lastError: string | null;
}

export type NeuralBackendStatus = "idle" | "loading" | "ready" | "error";

export type NeuralCategory = "door" | "stairs" | "escalator" | "obstacle" | "floor" | "wall";

export interface NeuralDetection {
  label: string;
  category: NeuralCategory;
  bbox: { x: number; y: number; w: number; h: number };
  areaRatio: number;
  bearingRad: number;
  distanceM: number;
  confidence: number;
}

export interface NeuralFrameResult {
  detections: NeuralDetection[];
  floorSpanRatio: number;
  processTimeMs: number;
}

export interface NeuralEngineState {
  status: NeuralBackendStatus;
  backend: "webgpu" | "wasm" | "none";
  progressPct: number;
  lastError: string | null;
  lastMs: number;
}

export interface ArSessionConfig {
  corridorWidthM: number;
  strideLengthM: number;
  cameraHeightM: number;
  snap90Deg: boolean;
  minSegmentStepM: number;
  autoDetect: boolean;
  autoRoomEntry: boolean;
  autoWidth: boolean;
  deepMlEnabled: boolean;
  showHudDetails: boolean;
  detectSensitivity: number;
}

export interface ArSessionSnapshot {
  doc: MapDoc;
  activeFloorId: string;
  pose: ArPose;
  trail: [number, number][];
  config: ArSessionConfig;
  savedAt: string;
}
