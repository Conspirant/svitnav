import { containsPoint } from "@/lib/map/pathfind";
import { bboxOf, uid, type Floor, type MapDoc, type MapObject } from "@/lib/map/types";
import type {
  ArAnchorInput,
  ArPose,
  ArSessionConfig,
  NeuralFrameResult,
  RoomScanState,
  VisionFrameResult,
} from "./types";

export const DEFAULT_AR_CONFIG: ArSessionConfig = {
  corridorWidthM: 2.4,
  strideLengthM: 0.72,
  cameraHeightM: 1.45,
  snap90Deg: true,
  minSegmentStepM: 0.6,
  autoDetect: true,
  autoRoomEntry: true,
  autoWidth: true,
  deepMlEnabled: true,
  showHudDetails: false,
  detectSensitivity: 0.68,
};

export function createEmptyMapDoc(buildingName: string, floorNames: string[]): MapDoc {
  const names = floorNames.length > 0 ? floorNames : ["Ground Floor"];
  const floors: Floor[] = names.map((name, idx) => ({
    id: `floor_${uid()}`,
    name: name.trim() || `Floor ${idx}`,
    level: idx,
  }));
  return {
    name: buildingName.trim() || "New AR Mapped Building",
    floors,
    objects: [],
  };
}

/** Snap an angle in radians to the nearest 90 degrees if within threshold (~18 deg). */
export function snapAngle90(yaw: number, thresholdRad = 0.32): number {
  const step = Math.PI / 2;
  const snapped = Math.round(yaw / step) * step;
  return Math.abs(yaw - snapped) <= thresholdRad ? snapped : yaw;
}

/** Build a corridor rectangle polygon (4 points) around a segment (p1 -> p2) with given width. */
export function buildCorridorPolygon(
  p1: [number, number],
  p2: [number, number],
  widthM: number
): [number, number][] {
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    const hw = widthM / 2;
    return [
      [p1[0] - hw, p1[1] - hw],
      [p1[0] + hw, p1[1] - hw],
      [p1[0] + hw, p1[1] + hw],
      [p1[0] - hw, p1[1] + hw],
    ];
  }
  const nx = (-dy / len) * (widthM / 2);
  const ny = (dx / len) * (widthM / 2);
  // Extend ends slightly by half-width so turns overlap cleanly for A* grid
  const ex = (dx / len) * (widthM / 2);
  const ey = (dy / len) * (widthM / 2);

  return [
    [round2(p1[0] - ex + nx), round2(p1[1] - ey + ny)],
    [round2(p2[0] + ex + nx), round2(p2[1] + ey + ny)],
    [round2(p2[0] + ex - nx), round2(p2[1] + ey - ny)],
    [round2(p1[0] - ex - nx), round2(p1[1] - ey - ny)],
  ];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export class ArLayoutBuilder {
  private doc: MapDoc;
  private activeFloorId: string;
  private config: ArSessionConfig;
  private anchorPt: [number, number] | null = null;
  private activeCorridorId: string | null = null;
  private activeHeading: number | null = null;
  private createdOrder: string[] = [];
  private roomScan: RoomScanState = {
    active: false,
    autoTriggered: false,
    targetType: "room",
    wallPoints: [],
    bounds: null,
  };
  private portalApproach: { x: number; y: number; timestamp: number } | null = null;
  private walkedDeepInRoom = false;

  constructor(doc: MapDoc, activeFloorId?: string, config: ArSessionConfig = DEFAULT_AR_CONFIG) {
    this.doc = structuredClone(doc);
    this.activeFloorId = activeFloorId ?? this.doc.floors[0]?.id ?? "floor_0";
    this.config = { ...config };
  }

  getDoc(): MapDoc {
    return this.doc;
  }

  getActiveFloorId(): string {
    return this.activeFloorId;
  }

  setActiveFloor(floorId: string) {
    if (this.doc.floors.some((f) => f.id === floorId)) {
      this.activeFloorId = floorId;
      this.anchorPt = null;
      this.activeCorridorId = null;
      this.activeHeading = null;
    }
  }

  addFloor(name: string): Floor {
    const level = this.doc.floors.length;
    const floor: Floor = { id: `floor_${uid()}`, name: name.trim() || `Floor ${level}`, level };
    this.doc.floors.push(floor);
    return floor;
  }

  renameFloor(floorId: string, name: string) {
    const f = this.doc.floors.find((fl) => fl.id === floorId);
    if (f && name.trim()) f.name = name.trim();
  }

  deleteFloor(floorId: string): boolean {
    if (this.doc.floors.length <= 1) return false;
    this.doc.floors = this.doc.floors.filter((f) => f.id !== floorId);
    this.doc.objects = this.doc.objects.filter((o) => o.floorId !== floorId);
    if (this.activeFloorId === floorId) {
      this.activeFloorId = this.doc.floors[0].id;
    }
    return true;
  }

  getRoomScanState(): RoomScanState {
    return {
      active: this.roomScan.active,
      autoTriggered: this.roomScan.autoTriggered,
      entryPoint: this.roomScan.entryPoint ? [...this.roomScan.entryPoint] : undefined,
      targetType: this.roomScan.targetType,
      wallPoints: [...this.roomScan.wallPoints],
      bounds: this.roomScan.bounds ? { ...this.roomScan.bounds } : null,
    };
  }

  startRoomScan(targetType: RoomScanState["targetType"] = "room", seedPose?: ArPose, autoTriggered = false) {
    this.walkedDeepInRoom = false;
    this.roomScan = {
      active: true,
      autoTriggered,
      entryPoint: seedPose ? [round2(seedPose.x), round2(seedPose.y)] : undefined,
      targetType,
      wallPoints: seedPose ? [[round2(seedPose.x), round2(seedPose.y)]] : [],
      bounds: null,
    };
    if (seedPose) this.recomputeRoomBounds();
  }

  /** Record a raycasted wall point (from camera sweep or WebXR) or walked corner. */
  sampleRoomWall(pose: ArPose, wallDistanceM: number | null) {
    if (!this.roomScan.active) return;
    // Always include walked position if user walks inside the classroom
    const px = round2(pose.x);
    const py = round2(pose.y);
    this.pushScanPoint(px, py);

    if (wallDistanceM !== null && wallDistanceM >= 0.6 && wallDistanceM <= 18) {
      const wx = round2(pose.x + Math.cos(pose.yaw) * wallDistanceM);
      const wy = round2(pose.y + Math.sin(pose.yaw) * wallDistanceM);
      this.pushScanPoint(wx, wy);
    }
    this.recomputeRoomBounds();
  }

  private pushScanPoint(x: number, y: number) {
    const exists = this.roomScan.wallPoints.some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.25);
    if (!exists) this.roomScan.wallPoints.push([x, y]);
  }

  private recomputeRoomBounds() {
    if (this.roomScan.wallPoints.length === 0) {
      this.roomScan.bounds = null;
      return;
    }
    const box = bboxOf(this.roomScan.wallPoints);
    this.roomScan.bounds = {
      x: round2(box.x),
      y: round2(box.y),
      w: round2(Math.max(1.2, box.w)),
      h: round2(Math.max(1.2, box.h)),
    };
  }

  commitRoomScan(name: string, gender?: ArAnchorInput["gender"], color?: string): MapObject | null {
    if (!this.roomScan.active || !this.roomScan.bounds) {
      this.cancelRoomScan();
      return null;
    }
    const b = this.roomScan.bounds;
    const id = `${this.roomScan.targetType}_${uid()}`;
    const obj: MapObject = {
      id,
      floorId: this.activeFloorId,
      type: this.roomScan.targetType,
      name: name.trim() || `${this.roomScan.targetType.toUpperCase()} (${b.w.toFixed(1)}x${b.h.toFixed(1)}m)`,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      ...(gender ? { gender } : {}),
      ...(color ? { color } : {}),
    };
    this.doc.objects.push(obj);
    this.createdOrder.push(id);
    this.cancelRoomScan();
    return obj;
  }

  cancelRoomScan() {
    this.walkedDeepInRoom = false;
    this.roomScan = { active: false, autoTriggered: false, targetType: "room", wallPoints: [], bounds: null };
  }

  updateConfig(partial: Partial<ArSessionConfig>) {
    this.config = { ...this.config, ...partial };
  }

  /**
   * Feed a new camera pose. Automatically creates or extends the active corridor
   * along the walked path (or expands room scan footprint when in Room Scan mode).
   */
  pushPose(pose: ArPose): { changed: boolean; doc: MapDoc } {
    if (this.roomScan.active) {
      this.sampleRoomWall(pose, null);
      if (this.roomScan.autoTriggered && this.roomScan.entryPoint) {
        const distFromEntry = Math.hypot(pose.x - this.roomScan.entryPoint[0], pose.y - this.roomScan.entryPoint[1]);
        if (distFromEntry >= 1.8) {
          this.walkedDeepInRoom = true;
        }
        const b = this.roomScan.bounds;
        if (
          this.walkedDeepInRoom &&
          distFromEntry <= 0.95 &&
          b &&
          b.w >= 2.2 &&
          b.h >= 2.2 &&
          this.roomScan.wallPoints.length >= 4
        ) {
          this.commitRoomScan(`Room ${this.doc.objects.filter((o) => o.type === "room").length + 1} (auto)`);
          return { changed: true, doc: this.doc };
        }
      }
      return { changed: false, doc: this.doc };
    }
    const pt: [number, number] = [round2(pose.x), round2(pose.y)];
    const yaw = this.config.snap90Deg ? snapAngle90(pose.yaw) : pose.yaw;

    if (!this.anchorPt) {
      this.anchorPt = pt;
      this.activeHeading = yaw;
      return { changed: false, doc: this.doc };
    }

    const dist = Math.hypot(pt[0] - this.anchorPt[0], pt[1] - this.anchorPt[1]);
    if (dist < this.config.minSegmentStepM) {
      return { changed: false, doc: this.doc };
    }

    // Check if we turned sharply (> ~40 deg) from the current corridor heading
    const headingDiff =
      this.activeHeading !== null
        ? Math.abs(Math.atan2(Math.sin(yaw - this.activeHeading), Math.cos(yaw - this.activeHeading)))
        : 0;

    if (!this.activeCorridorId || headingDiff > 0.7) {
      // Start a new corridor segment from the previous anchor
      const poly = buildCorridorPolygon(this.anchorPt, pt, this.config.corridorWidthM);
      const box = bboxOf(poly);
      const id = `corridor_${uid()}`;
      const corridor: MapObject = {
        id,
        floorId: this.activeFloorId,
        type: "corridor",
        name: `Corridor ${this.doc.objects.filter((o) => o.type === "corridor").length + 1}`,
        ...box,
        points: poly,
      };
      this.doc.objects.push(corridor);
      this.createdOrder.push(id);
      this.activeCorridorId = id;
      this.activeHeading = yaw;
      this.anchorPt = pt;
      return { changed: true, doc: this.doc };
    }

    // Extend the active corridor segment
    const existing = this.doc.objects.find((o) => o.id === this.activeCorridorId);
    if (existing && existing.points && existing.points.length >= 4) {
      const startMid: [number, number] = [
        (existing.points[0][0] + existing.points[3][0]) / 2,
        (existing.points[0][1] + existing.points[3][1]) / 2,
      ];
      const poly = buildCorridorPolygon(startMid, pt, this.config.corridorWidthM);
      const box = bboxOf(poly);
      existing.points = poly;
      existing.x = box.x;
      existing.y = box.y;
      existing.w = box.w;
      existing.h = box.h;
      this.anchorPt = pt;
      return { changed: true, doc: this.doc };
    }

    return { changed: false, doc: this.doc };
  }

  /** Place a user-labeled object relative to current camera pose (Left, Right, Ahead, Back, Here). */
  addAnchor(pose: ArPose, input: ArAnchorInput): MapObject {
    const yaw = this.config.snap90Deg ? snapAngle90(pose.yaw) : pose.yaw;
    const halfCorr = this.config.corridorWidthM / 2;
    const defaultSize =
      input.type === "door"
        ? [1.0, 0.45]
        : input.type === "poi" || input.type === "label"
          ? [0.8, 0.8]
          : input.type === "wall"
            ? [2.4, 0.25]
            : input.type === "obstacle"
              ? [1.0, 1.0]
              : [4.0, 3.5];

    const w = input.width ?? defaultSize[0];
    const d = input.depth ?? defaultSize[1];

    let cx = pose.x;
    let cy = pose.y;
    const offset = halfCorr + d / 2;

    if (input.placement === "left") {
      cx += Math.sin(yaw) * offset;
      cy -= Math.cos(yaw) * offset;
    } else if (input.placement === "right") {
      cx -= Math.sin(yaw) * offset;
      cy += Math.cos(yaw) * offset;
    } else if (input.placement === "ahead") {
      cx += Math.cos(yaw) * (offset + 0.5);
      cy += Math.sin(yaw) * (offset + 0.5);
    } else if (input.placement === "back") {
      cx -= Math.cos(yaw) * (offset + 0.5);
      cy -= Math.sin(yaw) * (offset + 0.5);
    }

    const id = `${input.type}_${uid()}`;
    const obj: MapObject = {
      id,
      floorId: this.activeFloorId,
      type: input.type,
      name: input.name.trim() || input.type.toUpperCase(),
      x: round2(cx - w / 2),
      y: round2(cy - d / 2),
      w: round2(w),
      h: round2(d),
      ...(input.connector ? { connector: input.connector } : {}),
      ...(input.gender ? { gender: input.gender } : {}),
      ...(input.color ? { color: input.color } : {}),
    };
    this.doc.objects.push(obj);
    this.createdOrder.push(id);
    return obj;
  }

  /** Re-anchor the builder's last point after user taps mini-map to correct drift. */
  reanchor(x: number, y: number) {
    this.anchorPt = [round2(x), round2(y)];
    this.activeCorridorId = null;
  }

  /** Undo the most recently created corridor or anchor object. */
  undoLast(): boolean {
    const lastId = this.createdOrder.pop();
    if (!lastId) return false;
    this.doc.objects = this.doc.objects.filter((o) => o.id !== lastId);
    if (this.activeCorridorId === lastId) {
      this.activeCorridorId = null;
    }
    return true;
  }

  /**
   * Consume confirmed CV detections (doors, openings, corners) and auto-width estimates.
   * Uses world-space Non-Maximum Suppression (>= 2.2m spacing) so repeated frames never duplicate objects.
   */
  applyVisionResult(pose: ArPose, vision: VisionFrameResult): { changed: boolean; added: MapObject[] } {
    if (this.roomScan.active) {
      this.sampleRoomWall(pose, vision.wallDistanceM);
      return { changed: false, added: [] };
    }
    if (!this.config.autoDetect) return { changed: false, added: [] };
    let changed = false;
    const added: MapObject[] = [];

    // Automatic Room-Entry Detection (Portal approach + pass-through + space expansion)
    if (this.config.autoRoomEntry) {
      const portalAhead = vision.detections.some(
        (d) =>
          d.confirmed &&
          (d.kind === "door" || d.kind === "opening") &&
          Math.abs(d.bearingRad) <= 0.45 &&
          (d.distanceM <= 1.8 || d.bbox.w >= 0.3)
      );
      if (portalAhead) {
        this.portalApproach = { x: pose.x, y: pose.y, timestamp: pose.timestamp };
      }

      const floorObjsNow = this.doc.objects.filter((o) => o.floorId === this.activeFloorId);
      const nearMappedDoor = floorObjsNow.some(
        (o) => o.type === "door" && Math.hypot(o.x + o.w / 2 - pose.x, o.y + o.h / 2 - pose.y) <= 1.4
      );
      const insideCorridor = floorObjsNow.some(
        (o) => o.type === "corridor" && containsPoint(o, pose.x, pose.y)
      );
      const wideRoomSpace = (vision.estimatedCorridorWidthM ?? 0) >= 3.3;

      const passedPortal =
        this.portalApproach !== null &&
        pose.timestamp - this.portalApproach.timestamp <= 5000 &&
        Math.hypot(pose.x - this.portalApproach.x, pose.y - this.portalApproach.y) >= 0.9;

      if ((passedPortal && (wideRoomSpace || !insideCorridor)) || (nearMappedDoor && !insideCorridor && wideRoomSpace)) {
        this.portalApproach = null;
        this.startRoomScan("room", pose, true);
        this.sampleRoomWall(pose, vision.wallDistanceM);
        return { changed: false, added: [] };
      }
    }

    if (this.config.autoWidth && vision.estimatedCorridorWidthM !== null) {
      const blended = this.config.corridorWidthM * 0.8 + vision.estimatedCorridorWidthM * 0.2;
      this.config.corridorWidthM = Math.round(blended * 10) / 10;
    }

    const floorObjs = this.doc.objects.filter((o) => o.floorId === this.activeFloorId);

    for (const det of vision.detections) {
      if (!det.confirmed || det.confidence < 0.68) continue;

      const worldAngle = pose.yaw + det.bearingRad;
      const wx = round2(pose.x + Math.cos(worldAngle) * det.distanceM);
      const wy = round2(pose.y + Math.sin(worldAngle) * det.distanceM);

      if (det.kind === "door") {
        const hasNearbyDoor = floorObjs.some(
          (o) => o.type === "door" && Math.hypot(o.x + o.w / 2 - wx, o.y + o.h / 2 - wy) < 2.2
        );
        if (hasNearbyDoor) continue;

        const doorObj: MapObject = {
          id: `door_${uid()}`,
          floorId: this.activeFloorId,
          type: "door",
          name: `Door (${det.distanceM.toFixed(1)}m)`,
          x: round2(wx - 0.5),
          y: round2(wy - 0.25),
          w: 1.0,
          h: 0.5,
        };
        this.doc.objects.push(doorObj);
        floorObjs.push(doorObj);
        this.createdOrder.push(doorObj.id);
        added.push(doorObj);
        changed = true;

        // Auto-stub the room behind the detected door if no room exists nearby
        const rx = round2(wx + Math.cos(worldAngle) * 2.0);
        const ry = round2(wy + Math.sin(worldAngle) * 2.0);
        const hasNearbyRoom = floorObjs.some(
          (o) => (o.type === "room" || o.type === "lab") && Math.hypot(o.x + o.w / 2 - rx, o.y + o.h / 2 - ry) < 3.0
        );
        if (!hasNearbyRoom) {
          const roomObj: MapObject = {
            id: `room_${uid()}`,
            floorId: this.activeFloorId,
            type: "room",
            name: `Room ${this.doc.objects.filter((o) => o.type === "room").length + 1} (auto)`,
            x: round2(rx - 1.8),
            y: round2(ry - 1.6),
            w: 3.6,
            h: 3.2,
          };
          this.doc.objects.push(roomObj);
          floorObjs.push(roomObj);
          this.createdOrder.push(roomObj.id);
          added.push(roomObj);
        }
      } else if (det.kind === "opening") {
        // An open passage/corridor branch
        const hasNearbyBranch = floorObjs.some(
          (o) =>
            (o.type === "corridor" || o.type === "entrance" || o.type === "door") &&
            Math.hypot(o.x + o.w / 2 - wx, o.y + o.h / 2 - wy) < 2.4
        );
        if (hasNearbyBranch) continue;

        const endX = round2(wx + Math.cos(worldAngle) * 2.6);
        const endY = round2(wy + Math.sin(worldAngle) * 2.6);
        const poly = buildCorridorPolygon([wx, wy], [endX, endY], Math.min(2.4, this.config.corridorWidthM));
        const box = bboxOf(poly);
        const branchObj: MapObject = {
          id: `corridor_${uid()}`,
          floorId: this.activeFloorId,
          type: "corridor",
          name: `Passage ${this.doc.objects.filter((o) => o.type === "corridor").length + 1}`,
          ...box,
          points: poly,
        };
        this.doc.objects.push(branchObj);
        floorObjs.push(branchObj);
        this.createdOrder.push(branchObj.id);
        added.push(branchObj);
        changed = true;
      }
    }

    return { changed, added };
  }

  /**
   * Consume real ADE20K SegFormer + Depth Anything V2 predictions from the background Web Worker.
   */
  applyNeuralResult(pose: ArPose, neural: NeuralFrameResult): { changed: boolean; added: MapObject[] } {
    let changed = false;
    const added: MapObject[] = [];

    if (this.roomScan.active) {
      for (const det of neural.detections) {
        if (det.category === "wall" && Math.abs(det.bearingRad) < 0.45) {
          this.sampleRoomWall(pose, det.distanceM);
        }
      }
      return { changed: false, added: [] };
    }

    if (!this.config.autoDetect) return { changed: false, added: [] };

    const floorObjs = this.doc.objects.filter((o) => o.floorId === this.activeFloorId);

    // Neural portal approach + floor-span room entry check
    if (this.config.autoRoomEntry) {
      const neuralDoorAhead = neural.detections.some(
        (d) => d.category === "door" && Math.abs(d.bearingRad) <= 0.48 && (d.distanceM <= 2.0 || d.bbox.w >= 0.28)
      );
      if (neuralDoorAhead) {
        this.portalApproach = { x: pose.x, y: pose.y, timestamp: pose.timestamp };
      }

      const insideCorridor = floorObjs.some((o) => o.type === "corridor" && containsPoint(o, pose.x, pose.y));
      const passedPortal =
        this.portalApproach !== null &&
        pose.timestamp - this.portalApproach.timestamp <= 5500 &&
        Math.hypot(pose.x - this.portalApproach.x, pose.y - this.portalApproach.y) >= 0.9;

      if (passedPortal && (neural.floorSpanRatio >= 0.68 || !insideCorridor)) {
        this.portalApproach = null;
        this.startRoomScan("room", pose, true);
        return { changed: false, added: [] };
      }
    }

    for (const det of neural.detections) {
      if (det.category === "floor" || det.category === "wall") continue;
      if (det.confidence < 0.55) continue;

      const worldAngle = pose.yaw + det.bearingRad;
      const wx = round2(pose.x + Math.cos(worldAngle) * det.distanceM);
      const wy = round2(pose.y + Math.sin(worldAngle) * det.distanceM);

      if (det.category === "door") {
        if (floorObjs.some((o) => o.type === "door" && Math.hypot(o.x + o.w / 2 - wx, o.y + o.h / 2 - wy) < 2.2)) {
          continue;
        }
        const doorObj: MapObject = {
          id: `door_${uid()}`,
          floorId: this.activeFloorId,
          type: "door",
          name: `Door (${det.distanceM.toFixed(1)}m)`,
          x: round2(wx - 0.5),
          y: round2(wy - 0.25),
          w: 1.0,
          h: 0.5,
        };
        this.doc.objects.push(doorObj);
        floorObjs.push(doorObj);
        this.createdOrder.push(doorObj.id);
        added.push(doorObj);
        changed = true;
      } else if (det.category === "stairs" || det.category === "escalator") {
        const objType = det.category;
        if (floorObjs.some((o) => o.type === objType && Math.hypot(o.x + o.w / 2 - wx, o.y + o.h / 2 - wy) < 3.0)) {
          continue;
        }
        const connObj: MapObject = {
          id: `${objType}_${uid()}`,
          floorId: this.activeFloorId,
          type: objType,
          name: `${det.label} (AI)`,
          connector: `${objType}_1`,
          x: round2(wx - 1.2),
          y: round2(wy - 1.2),
          w: 2.4,
          h: 2.4,
        };
        this.doc.objects.push(connObj);
        floorObjs.push(connObj);
        this.createdOrder.push(connObj.id);
        added.push(connObj);
        changed = true;
      } else if (det.category === "obstacle" && det.areaRatio >= 0.035) {
        if (floorObjs.some((o) => o.type === "obstacle" && Math.hypot(o.x + o.w / 2 - wx, o.y + o.h / 2 - wy) < 1.8)) {
          continue;
        }
        const obsObj: MapObject = {
          id: `obstacle_${uid()}`,
          floorId: this.activeFloorId,
          type: "obstacle",
          name: det.label,
          x: round2(wx - 0.45),
          y: round2(wy - 0.45),
          w: 0.9,
          h: 0.9,
        };
        this.doc.objects.push(obsObj);
        floorObjs.push(obsObj);
        this.createdOrder.push(obsObj.id);
        added.push(obsObj);
        changed = true;
      }
    }

    return { changed, added };
  }
}
