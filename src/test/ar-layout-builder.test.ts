import { describe, expect, it } from "vitest";
import { ArLayoutBuilder, createEmptyMapDoc, DEFAULT_AR_CONFIG } from "@/lib/ar/layout-builder";
import { parseSegmentationAndDepth } from "@/lib/ar/neural-client";
import { ArVisionEngine, VISION_H, VISION_W } from "@/lib/ar/vision-engine";
import { exportMapDocToObj } from "@/components/ar/Live3DViewer";

function makeSyntheticCorridorFrame(shiftX = 0, darkOpening = true): Uint8Array {
  const buf = new Uint8Array(VISION_W * VISION_H);
  // Wall background luminance 170, floor luminance 120
  for (let y = 0; y < VISION_H; y++) {
    for (let x = 0; x < VISION_W; x++) {
      buf[y * VISION_W + x] = y > 68 ? 120 : 170;
    }
  }
  // Draw a crisp rectangular doorway/opening (width 28px) with lintel and jambs
  const xL = 66 + shiftX;
  const xR = 94 + shiftX;
  for (let y = 24; y < 86; y++) {
    for (let x = xL; x <= xR; x++) {
      if (x >= 0 && x < VISION_W) {
        buf[y * VISION_W + x] = darkOpening ? 45 : 195;
      }
    }
  }
  // Add textured feature blocks on side walls so optical flow has corners
  for (let y = 28; y < 40; y++) {
    for (let x = 26 + shiftX; x < 36 + shiftX; x++) {
      if (x >= 0 && x < VISION_W) buf[y * VISION_W + x] = 60;
    }
    for (let x = 124 + shiftX; x < 134 + shiftX; x++) {
      if (x >= 0 && x < VISION_W) buf[y * VISION_W + x] = 60;
    }
  }
  return buf;
}

describe("ArLayoutBuilder", () => {
  it("creates a new MapDoc with custom building name and floors", () => {
    const doc = createEmptyMapDoc("Engineering Block", ["Ground", "First"]);
    expect(doc.name).toBe("Engineering Block");
    expect(doc.floors).toHaveLength(2);
    expect(doc.floors[0].name).toBe("Ground");
    expect(doc.floors[1].level).toBe(1);
  });

  it("auto-extrudes corridors along walked poses and splits on 90-degree turns", () => {
    const doc = createEmptyMapDoc("Test Hall", ["Ground"]);
    const builder = new ArLayoutBuilder(doc, doc.floors[0].id, DEFAULT_AR_CONFIG);

    builder.pushPose({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1 });
    builder.pushPose({ x: 3, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 2 });
    builder.pushPose({ x: 6, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 3 });

    expect(builder.getDoc().objects.filter((o) => o.type === "corridor")).toHaveLength(1);

    builder.pushPose({ x: 6, y: 3, z: 0, yaw: Math.PI / 2, pitch: 0, roll: 0, confidence: 1, timestamp: 4 });
    expect(builder.getDoc().objects.filter((o) => o.type === "corridor")).toHaveLength(2);
  });

  it("places user-input anchors (room, door, stairs) and supports undo", () => {
    const doc = createEmptyMapDoc("Test Hall", ["Ground"]);
    const builder = new ArLayoutBuilder(doc, doc.floors[0].id, DEFAULT_AR_CONFIG);
    const pose = { x: 2, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1 };

    const room = builder.addAnchor(pose, { type: "room", name: "Lab 101", placement: "left" });
    const door = builder.addAnchor(pose, { type: "door", name: "Main Door", placement: "right" });
    expect(room.type).toBe("room");
    expect(door.type).toBe("door");
    expect(builder.getDoc().objects).toHaveLength(2);

    expect(builder.undoLast()).toBe(true);
    expect(builder.getDoc().objects).toHaveLength(1);
  });

  it("auto-maps confirmed door + stubbed room with world-space deduplication", () => {
    const doc = createEmptyMapDoc("ML Hall", ["Ground"]);
    const builder = new ArLayoutBuilder(doc, doc.floors[0].id, DEFAULT_AR_CONFIG);
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1 };

    const vision = {
      detections: [
        {
          id: "trk_1",
          kind: "door" as const,
          label: "DOOR",
          confidence: 0.9,
          bbox: { x: 0.4, y: 0.2, w: 0.2, h: 0.5 },
          distanceM: 2.5,
          bearingRad: 0,
          confirmed: true,
        },
      ],
      flowVectors: [],
      deltaYawRad: 0,
      forwardSpeedMps: 0,
      estimatedCorridorWidthM: 2.6,
      wallDistanceM: null,
      baseboardYNorm: null,
      vanishingPoint: { x: 0.5, y: 0.48 },
      processTimeMs: 1.5,
    };

    const first = builder.applyVisionResult(pose, vision);
    expect(first.changed).toBe(true);
    expect(builder.getDoc().objects.filter((o) => o.type === "door")).toHaveLength(1);
    expect(builder.getDoc().objects.filter((o) => o.type === "room")).toHaveLength(1);

    // Repeating same detection at same location must be deduplicated
    const second = builder.applyVisionResult(pose, vision);
    expect(second.changed).toBe(false);
    expect(builder.getDoc().objects.filter((o) => o.type === "door")).toHaveLength(1);
  });

  it("exports multi-floor rooms with cut-out doorway walls to OBJ", () => {
    const doc = createEmptyMapDoc("OBJ Building", ["Ground"]);
    const builder = new ArLayoutBuilder(doc, doc.floors[0].id, DEFAULT_AR_CONFIG);
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1 };
    builder.addAnchor(pose, { type: "room", name: "Room 1", placement: "left" });
    builder.addAnchor(pose, { type: "door", name: "Door 1", placement: "left" });

    const obj = exportMapDocToObj(builder.getDoc());
    expect(obj).toContain("v ");
    expect(obj).toContain("f ");
    expect(obj).toContain("g room_");
    expect(obj).toContain("g door_");
  });
});

describe("ArVisionEngine", () => {
  it("detects and confirms an opening across 3 consecutive frames and tracks optical flow pan", () => {
    const engine = new ArVisionEngine();
    const frame0 = makeSyntheticCorridorFrame(0, true);

    engine.processGrayBuffer(frame0, 0, 0.05, 0.7);
    engine.processGrayBuffer(frame0, 0, 0.05, 0.7);
    const res3 = engine.processGrayBuffer(frame0, 0, 0.05, 0.7);

    const confirmedOpenings = res3.detections.filter((d) => d.confirmed && d.kind === "opening");
    expect(confirmedOpenings.length).toBeGreaterThanOrEqual(1);

    // Shift image features right by +3px (simulates camera panning left -> deltaYaw < 0)
    const shifted = makeSyntheticCorridorFrame(3, true);
    const panRes = engine.processGrayBuffer(shifted, 0, 0.05, 0.7);
    expect(panRes.flowVectors.length).toBeGreaterThan(0);
    expect(panRes.deltaYawRad).not.toBe(0);
    expect(panRes.wallDistanceM).not.toBeNull();
  });
});

describe("Classroom auto-dimensioning & 5-way placement", () => {
  it("measures classroom width and depth by sweeping 4 wall directions and commits Room", () => {
    const doc = createEmptyMapDoc("Academic Block", ["Ground"]);
    const builder = new ArLayoutBuilder(doc, doc.floors[0].id, DEFAULT_AR_CONFIG);

    const origin = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1 };
    builder.startRoomScan("room", origin);

    // Sweep East 4.0m, West 3.0m, South 2.5m, North 2.5m -> 7.0m x 5.0m classroom
    builder.sampleRoomWall({ ...origin, yaw: 0 }, 4.0);
    builder.sampleRoomWall({ ...origin, yaw: Math.PI }, 3.0);
    builder.sampleRoomWall({ ...origin, yaw: Math.PI / 2 }, 2.5);
    builder.sampleRoomWall({ ...origin, yaw: -Math.PI / 2 }, 2.5);

    const state = builder.getRoomScanState();
    expect(state.bounds?.w).toBeCloseTo(7.0, 1);
    expect(state.bounds?.h).toBeCloseTo(5.0, 1);

    const room = builder.commitRoomScan("Room 204");
    expect(room?.name).toBe("Room 204");
    expect(room?.w).toBeCloseTo(7.0, 1);
    expect(room?.h).toBeCloseTo(5.0, 1);
    expect(builder.getRoomScanState().active).toBe(false);
  });

  it("supports all 5 placements (left, ahead, right, back, here) and restroom/connector fields", () => {
    const doc = createEmptyMapDoc("Campus", ["Ground"]);
    const builder = new ArLayoutBuilder(doc, doc.floors[0].id, DEFAULT_AR_CONFIG);
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1 };

    const back = builder.addAnchor(pose, { type: "entrance", name: "Back Gate", placement: "back" });
    const here = builder.addAnchor(pose, {
      type: "restroom",
      name: "WC",
      placement: "here",
      gender: "accessible",
      color: "#ec4899",
    });
    const elev = builder.addAnchor(pose, {
      type: "elevator",
      name: "Lift A",
      placement: "ahead",
      connector: "lift_a",
    });

    expect(back.x).toBeLessThan(0);
    expect(here.gender).toBe("accessible");
    expect(here.color).toBe("#ec4899");
    expect(elev.connector).toBe("lift_a");
  });

  it("auto-triggers Room Scan when walking through a close portal into wide space, and auto-locks on exit", () => {
    const doc = createEmptyMapDoc("Campus", ["Ground"]);
    const builder = new ArLayoutBuilder(doc, doc.floors[0].id, DEFAULT_AR_CONFIG);

    // Walk along corridor from x=0 to x=3
    builder.pushPose({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 100 });
    builder.pushPose({ x: 3, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 200 });

    // Observe close door straight ahead at (3,0)
    const portalVision = {
      detections: [
        {
          id: "trk_door",
          kind: "door" as const,
          label: "DOOR",
          confidence: 0.92,
          bbox: { x: 0.35, y: 0.2, w: 0.34, h: 0.55 },
          distanceM: 1.2,
          bearingRad: 0,
          confirmed: true,
        },
      ],
      flowVectors: [],
      deltaYawRad: 0,
      forwardSpeedMps: 0.6,
      estimatedCorridorWidthM: 2.4,
      wallDistanceM: 1.4,
      baseboardYNorm: 0.65,
      vanishingPoint: { x: 0.5, y: 0.48 },
      processTimeMs: 1.5,
    };
    builder.applyVisionResult(
      { x: 3, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 300 },
      portalVision
    );

    // Step 1.5m North through the doorway into a wide classroom (estimatedCorridorWidthM = 4.2m)
    const roomVision = {
      ...portalVision,
      detections: [],
      estimatedCorridorWidthM: 4.2,
      wallDistanceM: 3.5,
    };
    builder.applyVisionResult(
      { x: 3, y: -1.5, z: 0, yaw: -Math.PI / 2, pitch: 0, roll: 0, confidence: 1, timestamp: 1200 },
      roomVision
    );
    expect(builder.getRoomScanState().active).toBe(true);
    expect(builder.getRoomScanState().autoTriggered).toBe(true);

    // Sweep walls inside classroom (>= 2.2m x 2.2m, >= 4 points)
    builder.pushPose({ x: 5.5, y: -3.5, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1600 });
    builder.sampleRoomWall({ x: 5.5, y: -3.5, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1700 }, 2.0);
    builder.sampleRoomWall({ x: 3.0, y: -4.2, z: 0, yaw: Math.PI, pitch: 0, roll: 0, confidence: 1, timestamp: 1800 }, 2.5);

    // Walk back out through the doorway entry point (3, -1.5) -> auto-locks room!
    const exitRes = builder.pushPose({
      x: 3.0,
      y: -1.4,
      z: 0,
      yaw: Math.PI / 2,
      pitch: 0,
      roll: 0,
      confidence: 1,
      timestamp: 2500,
    });
    expect(exitRes.changed).toBe(true);
    expect(builder.getRoomScanState().active).toBe(false);
    expect(builder.getDoc().objects.some((o) => o.type === "room")).toBe(true);
  });
});

describe("Neural SegFormer ADE20K & Depth Anything V2 fusion", () => {
  it("parses segmentation masks + disparity depth into metric NeuralDetections", () => {
    const mw = 32;
    const mh = 24;
    const doorMask = new Uint8Array(mw * mh);
    const floorMask = new Uint8Array(mw * mh);
    const depth = new Uint8Array(mw * mh).fill(110);

    for (let y = 4; y < 18; y++) {
      for (let x = 12; x < 20; x++) {
        doorMask[y * mw + x] = 255;
        depth[y * mw + x] = 128; // ~2.7m
      }
    }
    for (let y = 18; y < 24; y++) {
      for (let x = 0; x < 30; x++) {
        floorMask[y * mw + x] = 255;
      }
    }

    const res = parseSegmentationAndDepth(
      [
        { label: "door", score: 0.91, data: doorMask, width: mw, height: mh },
        { label: "floor", score: 0.95, data: floorMask, width: mw, height: mh },
      ],
      { data: depth, width: mw, height: mh }
    );

    const door = res.detections.find((d) => d.category === "door");
    expect(door).toBeDefined();
    expect(door!.distanceM).toBeCloseTo(2.7, 0);
    expect(res.floorSpanRatio).toBeGreaterThan(0.8);
  });

  it("auto-maps neural stairs and obstacles with deduplication", () => {
    const doc = createEmptyMapDoc("Campus", ["Ground"]);
    const builder = new ArLayoutBuilder(doc, doc.floors[0].id, DEFAULT_AR_CONFIG);
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, confidence: 1, timestamp: 1 };

    const res = builder.applyNeuralResult(pose, {
      detections: [
        {
          label: "STAIRS",
          category: "stairs",
          bbox: { x: 0.3, y: 0.2, w: 0.3, h: 0.5 },
          areaRatio: 0.15,
          bearingRad: 0,
          distanceM: 3.0,
          confidence: 0.88,
        },
        {
          label: "DESK",
          category: "obstacle",
          bbox: { x: 0.1, y: 0.5, w: 0.2, h: 0.2 },
          areaRatio: 0.05,
          bearingRad: -0.3,
          distanceM: 2.0,
          confidence: 0.82,
        },
      ],
      floorSpanRatio: 0.4,
      processTimeMs: 180,
    });

    expect(res.changed).toBe(true);
    expect(builder.getDoc().objects.some((o) => o.type === "stairs")).toBe(true);
    expect(builder.getDoc().objects.some((o) => o.type === "obstacle")).toBe(true);
  });
});
