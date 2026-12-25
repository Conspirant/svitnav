import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import {
  Box,
  Crosshair,
  Download,
  Layers,
  Moon,
  Move,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
  Sunset,
  X,
} from "lucide-react";
import { buildStorey, rise } from "./campus-model";
import { buildCampusGrounds } from "./campus-grounds";
import { exteriorStorey } from "./exterior-storey";
import { campusEntranceModel } from "./campus-entrance";
import { buildCampusRoofDetails } from "./campus-roof-details";
import {
  applyCampusPbr,
  buildCampusEnvironment,
  createCampusTextures,
  createShaderLightingUniforms,
  createSkyDome,
  MOOD_PRESETS,
  type GraphicsQuality,
  type LightingMood,
  type LiveLightingHandles,
} from "./campus-pbr";
import {
  buildContactAoOverlays,
  buildReflectingPool,
  buildVolumetricSunShafts,
} from "./campus-water";
import { CLEAR_HEIGHT, entranceFacade, frontEntrance } from "@/lib/map/entrance-facade";
import { containsPoint } from "@/lib/map/pathfind";
import type { MapDoc, MapObject } from "@/lib/map/types";

interface SelectedRoom {
  floorName: string;
  floorIndex: number;
  object: MapObject;
  area: number;
}

const INSPECTABLE_TYPES = new Set(["room", "lab", "restroom", "stairs", "elevator", "entrance"]);

function polygonArea(o: MapObject): number {
  const pts = o.points;
  if (!pts || pts.length < 3) return o.w * o.h;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

/** Builds a clean single-storey glass ribbon on the diagonal entrance edge for exploded/cutaway modes. */
function buildCutawayEntranceEdge(outline: MapObject, level: number): T.Group | null {
  if (!outline.points || outline.points.length < 5) return null;
  const [ax, az] = outline.points[3];
  const [bx, bz] = outline.points[4];
  const span = Math.hypot(bx - ax, bz - az);
  if (span < 1) return null;
  const angle = -Math.atan2(bz - az, bx - ax);
  const group = new T.Group();
  group.name = "cutaway-entrance-edge";

  const frameMat = new T.MeshStandardMaterial({
    color: "#253c48",
    roughness: 0.3,
    metalness: 0.65,
  });
  const glassMat = new T.MeshStandardMaterial({
    color: "#487d9e",
    transparent: true,
    opacity: 0.45,
    roughness: 0.08,
    metalness: 0.32,
    depthWrite: false,
  });

  const cx = (ax + bx) / 2;
  const cz = (az + bz) / 2;
  const ribbon = new T.Group();
  ribbon.position.set(cx, 0, cz);
  ribbon.rotation.y = angle;

  const bays = 8;
  const bayW = span / bays;
  for (let i = 0; i <= bays; i++) {
    const px = -span / 2 + i * bayW;
    if (level !== 0 || i !== bays / 2) {
      const mullion = new T.Mesh(new T.BoxGeometry(0.14, CLEAR_HEIGHT, 0.18), frameMat);
      mullion.position.set(px, CLEAR_HEIGHT / 2, 0);
      ribbon.add(mullion);
    }
    if (i === bays || (level === 0 && (i === 3 || i === 4))) continue;
    const pane = new T.Mesh(new T.BoxGeometry(bayW - 0.1, CLEAR_HEIGHT - 0.22, 0.05), glassMat);
    pane.position.set(px + bayW / 2, CLEAR_HEIGHT / 2, 0);
    pane.userData["isWindowGlass"] = true;
    ribbon.add(pane);
  }
  const header = new T.Mesh(
    new T.BoxGeometry(span + 0.3, 0.24, level === 0 ? 1.4 : 0.35),
    frameMat,
  );
  header.position.set(0, CLEAR_HEIGHT - 0.12, 0);
  ribbon.add(header);
  group.add(ribbon);
  return group;
}

export default function CampusModel({ doc, close }: { doc: MapDoc; close: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const actions = useRef({
    setViewMode: (_mode: number) => {},
    setMood: (_mood: LightingMood) => {},
    setQuality: (_q: GraphicsQuality) => {},
    setPreset: (_preset: "aerial" | "entrance" | "pool" | "courtyard") => {},
    setFreeMove: (_on: boolean) => {},
    focusRoom: (_room: SelectedRoom) => {},
    setAutoOrbit: (_on: boolean) => {},
    clearHighlight: () => {},
  });

  const [mode, setMode] = useState(-1);
  const [mood, setMood] = useState<LightingMood>("day");
  const [quality, setQuality] = useState<GraphicsQuality>("balanced");
  const [freeMove, setFreeMove] = useState(false);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [selected, setSelected] = useState<SelectedRoom | null>(null);
  const [failed, setFailed] = useState(false);
  const autoOrbitRef = useRef(false);
  const moodRef = useRef<LightingMood>("day");
  const modeRef = useRef(-1);
  const qualityRef = useRef<GraphicsQuality>("balanced");
  const freeMoveRef = useRef(false);

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    qualityRef.current = quality;
    actions.current.setQuality(quality);
  }, [quality]);
  useEffect(() => {
    freeMoveRef.current = freeMove;
    actions.current.setFreeMove(freeMove);
  }, [freeMove]);
  useEffect(() => {
    autoOrbitRef.current = autoOrbit;
    actions.current.setAutoOrbit(autoOrbit);
  }, [autoOrbit]);

  useEffect(() => {
    const el = canvas.current!;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({
        canvas: el,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      setFailed(true);
      return;
    }

    const startQuality = qualityRef.current;
    const dprCap = startQuality === "ultra" ? 1.5 : 1.0;
    const shadowSize = startQuality === "ultra" ? 2048 : 1024;
    const startMood = moodRef.current;
    const startMode = modeRef.current;
    const initialPreset = MOOD_PRESETS[startMood];

    renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap));
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initialPreset.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    const scene = new T.Scene();
    scene.fog = new T.FogExp2(initialPreset.fogColor, initialPreset.fogDensity);

    const { mesh: skyDome, material: skyMat } = createSkyDome(startMood);
    scene.add(skyDome);

    const envCache = new Map<LightingMood, T.WebGLRenderTarget>();
    const getEnv = (m: LightingMood) => {
      let rt = envCache.get(m);
      if (!rt) {
        rt = buildCampusEnvironment(renderer, m);
        envCache.set(m, rt);
      }
      return rt;
    };
    scene.environment = getEnv(startMood).texture;
    scene.environmentIntensity = initialPreset.envIntensity;

    const camera = new T.PerspectiveCamera(40, 16 / 9, 0.5, 1600);
    camera.position.set(172, 108, 178);

    const controls = new OrbitControls(camera, el);
    controls.enableDamping = true;
    controls.dampingFactor = 0.11;
    controls.screenSpacePanning = false;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minPolarAngle = 0.08;
    controls.minDistance = 6;
    controls.maxDistance = 420;
    controls.zoomSpeed = 0.95;
    controls.rotateSpeed = 0.78;
    controls.panSpeed = 0.95;
    controls.autoRotateSpeed = 0.42;
    controls.target.set(54, 4, 52);

    // Soft PCF directional shadows (autoUpdate = false keeps orbiting/flying fast!)
    const sun = new T.DirectionalLight(initialPreset.sunColor, initialPreset.sunIntensity);
    sun.position.set(...initialPreset.sunPos);
    sun.target.position.set(62, 0, 48);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, {
      left: -135,
      right: 155,
      top: 135,
      bottom: -125,
      near: 10,
      far: 480,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.mapSize.set(
      Math.min(shadowSize, renderer.capabilities.maxTextureSize),
      Math.min(shadowSize, renderer.capabilities.maxTextureSize),
    );
    sun.shadow.radius = startQuality === "ultra" ? 3.2 : 2.6;
    sun.shadow.normalBias = 0.05;
    sun.shadow.bias = -0.00035;

    const fill = new T.DirectionalLight(initialPreset.fillColor, initialPreset.fillIntensity);
    fill.position.set(-95, 78, -95);
    const hemi = new T.HemisphereLight(
      initialPreset.hemiSky,
      initialPreset.hemiGround,
      initialPreset.hemiIntensity,
    );
    const ambient = new T.AmbientLight("#fff8ec", initialPreset.ambientIntensity);
    scene.add(sun, sun.target, fill, hemi, ambient);

    // Full procedural noise PBR quartet library + shared shader uniforms (SSS, Fresnel Rim, Volumetric Height Fog)
    const textures = createCampusTextures(renderer);
    const shaderUniforms = createShaderLightingUniforms(startMood);
    const lightingHandles: LiveLightingHandles = {
      glassMaterials: new Set(),
      lampMaterials: new Set(),
      ownedMaterials: new Set(),
      ownedTextures: new Set(),
      shaderUniforms,
    };

    const sortedFloors = [...doc.floors].sort((a, b) => a.level - b.level);
    const lowestFloor = sortedFloors[0];
    const groundObjects = doc.objects.filter((o) => o.floorId === lowestFloor?.id);
    const groundOutline = groundObjects.find((o) => o.type === "outline");
    const mainEntrance = frontEntrance(groundObjects);

    const floorGroups: T.Group[] = [];
    const interiorWraps: T.Group[] = [];
    const cutawayEdges: T.Group[] = [];
    const topLevel = Math.max(...doc.floors.map((fl) => fl.level));

    doc.floors.forEach((f, idx) => {
      const floorObjs = doc.objects.filter((o) => o.floorId === f.id);
      const outline = floorObjs.find((o) => o.type === "outline") ?? groundOutline;
      const isTop = f.level === topLevel;

      const wrapper = new T.Group();
      wrapper.name = f.name;
      wrapper.userData["floorIndex"] = idx;

      if (outline) {
        const interior = buildStorey(floorObjs, f.level, undefined, { includeFacade: false });
        const roofGroup = interior.getObjectByName("Campus roof");
        if (roofGroup) {
          interior.remove(roofGroup);
          if (isTop) {
            roofGroup.add(buildCampusRoofDetails(floorObjs));
            wrapper.add(roofGroup);
          }
        }
        interior.name = "storey-interior";
        wrapper.add(interior);
        interiorWraps.push(interior);

        const ext = exteriorStorey(
          outline,
          mainEntrance,
          doc.floors,
          f.level === 0,
          false,
          floorObjs,
        );
        ext.name = "storey-exterior";
        const cap = ext.getObjectByName("storey-cap");
        if (cap) cap.visible = false;
        ext.traverse((part) => {
          if (part instanceof T.Mesh) {
            part.castShadow = !part.material.transparent;
            part.receiveShadow = true;
          }
        });
        wrapper.add(ext);

        const cutawayEdge = buildCutawayEntranceEdge(outline, f.level);
        if (cutawayEdge) {
          cutawayEdge.visible = false;
          wrapper.add(cutawayEdge);
          cutawayEdges.push(cutawayEdge);
        }
      }

      floorGroups.push(wrapper);
    });

    // Full bowed architectural glass curtain wall + cantilevered canopy + reception lobby
    const entranceFacadeGroup = mainEntrance
      ? campusEntranceModel(mainEntrance, doc.floors, groundObjects, textures.terrazzo.map)
      : null;
    if (entranceFacadeGroup) {
      entranceFacadeGroup.name = "main-entrance-facade";
      scene.add(entranceFacadeGroup);
    }

    const grounds = buildCampusGrounds(groundObjects);
    const hasCampusSite = groundObjects.some(
      (o) => o.openToSky || o.type === "grounds" || o.type === "court",
    );
    const reflectingPool = hasCampusSite ? buildReflectingPool(startQuality) : null;
    const contactAo = buildContactAoOverlays(groundObjects, textures.contactAo);
    const volumetricShafts = hasCampusSite
      ? buildVolumetricSunShafts(mainEntrance, doc.floors)
      : null;

    scene.add(grounds, contactAo, ...floorGroups);
    if (reflectingPool) scene.add(reflectingPool.group);
    if (volumetricShafts) scene.add(volumetricShafts.group);

    // Selection highlight mesh
    const highlightGroup = new T.Group();
    highlightGroup.name = "room-highlight";
    scene.add(highlightGroup);
    const highlightMat = new T.MeshBasicMaterial({
      color: "#14b8a6",
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const highlightEdgeMat = new T.LineBasicMaterial({ color: "#5eead4" });

    // Upgrade ALL scene meshes with procedural Noise + Normal + Roughness + AO + SSS + Fresnel Rim + Height Fog
    applyCampusPbr(grounds, textures, lightingHandles);
    floorGroups.forEach((g) => applyCampusPbr(g, textures, lightingHandles));
    if (entranceFacadeGroup) applyCampusPbr(entranceFacadeGroup, textures, lightingHandles);
    if (reflectingPool) applyCampusPbr(reflectingPool.group, textures, lightingHandles);

    // HDR Post-processing pipeline: Linear RenderPass -> Emissive UnrealBloomPass -> ACES Filmic OutputPass
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let outputPass: OutputPass | null = null;
    let composerRt: T.WebGLRenderTarget | null = null;

    try {
      const w = Math.max(2, el.clientWidth || window.innerWidth);
      const h = Math.max(2, el.clientHeight || window.innerHeight);
      composerRt = new T.WebGLRenderTarget(w, h, {
        type: T.HalfFloatType,
        samples: 0,
      });
      composer = new EffectComposer(renderer, composerRt);
      composer.setPixelRatio(Math.min(devicePixelRatio, dprCap));
      composer.addPass(new RenderPass(scene, camera));
      const bloomScale = startQuality === "ultra" ? 0.45 : 0.25;
      bloomPass = new UnrealBloomPass(
        new T.Vector2(
          Math.max(2, Math.floor(w * bloomScale)),
          Math.max(2, Math.floor(h * bloomScale)),
        ),
        initialPreset.bloomStrength,
        initialPreset.bloomRadius,
        initialPreset.bloomThreshold,
      );
      outputPass = new OutputPass();
      composer.addPass(bloomPass);
      composer.addPass(outputPass);
    } catch {
      composer = null;
      bloomPass = null;
      outputPass = null;
      composerRt?.dispose();
      composerRt = null;
    }

    function renderFrame() {
      if (composer && qualityRef.current !== "low") {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    }

    // Animation & camera state
    let currentMode = startMode;
    let isFreeMove = freeMoveRef.current;
    let floorTargetY = floorGroups.map((_, i) => i * rise);
    let animFrame = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let disposed = false;

    const euler = new T.Euler(0, 0, 0, "YXZ");
    const velocity = new T.Vector3();
    const moveDir = new T.Vector3();
    const forwardVec = new T.Vector3();
    const rightVec = new T.Vector3();
    const keys = new Set<string>();
    let looking = false;
    let lastLookX = 0;
    let lastLookY = 0;

    interface CameraTransition {
      startTime: number;
      duration: number;
      fromPos: T.Vector3;
      toPos: T.Vector3;
      fromTarget: T.Vector3;
      toTarget: T.Vector3;
      fromFloorY: number[];
      toFloorY: number[];
    }
    let transition: CameraTransition | null = null;
    let isDirty = true;

    function syncInteriorVisibility() {
      const showInteriors = isFreeMove || currentMode !== -1;
      for (const wrap of interiorWraps) {
        wrap.visible = showInteriors;
      }
    }

    function requestRender() {
      isDirty = true;
      if (animFrame || disposed) return;
      lastTime = performance.now();
      animFrame = requestAnimationFrame(tick);
    }

    function clearHighlight() {
      while (highlightGroup.children.length) {
        const child = highlightGroup.children.pop()!;
        if (child instanceof T.Mesh || child instanceof T.LineLoop) {
          child.geometry.dispose();
        }
      }
      requestRender();
    }

    function showHighlight(room: SelectedRoom) {
      clearHighlight();
      const o = room.object;
      const pts: [number, number][] = o.points?.length
        ? o.points
        : [
            [o.x, o.y],
            [o.x + o.w, o.y],
            [o.x + o.w, o.y + o.h],
            [o.x, o.y + o.h],
          ];
      const shape = new T.Shape(pts.map(([x, z]) => new T.Vector2(x, -z)));
      const geo = new T.ShapeGeometry(shape);
      const mesh = new T.Mesh(geo, highlightMat);
      mesh.rotation.x = -Math.PI / 2;
      const baseY = floorGroups[room.floorIndex]?.position.y ?? 0;
      mesh.position.y = baseY + 0.14;
      mesh.renderOrder = 5;
      highlightGroup.add(mesh);

      const borderPts = pts.map(([x, z]) => new T.Vector3(x, baseY + 0.24, z));
      const borderGeo = new T.BufferGeometry().setFromPoints(borderPts);
      const border = new T.LineLoop(borderGeo, highlightEdgeMat);
      border.renderOrder = 6;
      highlightGroup.add(border);
      requestRender();
    }

    function startTransition(
      toPos: T.Vector3,
      toTarget: T.Vector3,
      toFloorY: number[] = floorTargetY,
      duration = 560,
    ) {
      floorTargetY = toFloorY;
      reflectingPool?.setReflectionPaused(true);
      transition = {
        startTime: performance.now(),
        duration,
        fromPos: camera.position.clone(),
        toPos: toPos.clone(),
        fromTarget: controls.target.clone(),
        toTarget: toTarget.clone(),
        fromFloorY: floorGroups.map((g) => g.position.y),
        toFloorY: [...toFloorY],
      };
      requestRender();
    }

    function updateFreeMove(dt: number): boolean {
      const forward =
        (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) -
        (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      const strafe =
        (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) -
        (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      const up =
        (keys.has("Space") || keys.has("KeyE") ? 1 : 0) -
        (keys.has("KeyQ") || keys.has("KeyC") ? 1 : 0);

      const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 46 : 18;
      camera.getWorldDirection(forwardVec);
      forwardVec.y = 0;
      if (forwardVec.lengthSq() > 1e-6) forwardVec.normalize();
      rightVec.crossVectors(forwardVec, T.Object3D.DEFAULT_UP).normalize();

      moveDir.set(0, 0, 0);
      if (forward !== 0) moveDir.addScaledVector(forwardVec, forward);
      if (strafe !== 0) moveDir.addScaledVector(rightVec, strafe);
      if (moveDir.lengthSq() > 0) moveDir.normalize().multiplyScalar(speed);
      moveDir.y = up * speed * 0.72;

      const lerpFactor = 1 - Math.exp(-10 * dt);
      velocity.lerp(moveDir, lerpFactor);
      if (velocity.lengthSq() < 0.0005 && moveDir.lengthSq() === 0) {
        velocity.set(0, 0, 0);
        return false;
      }

      camera.position.addScaledVector(velocity, dt);
      if (camera.position.y < 1.2) {
        camera.position.y = 1.2;
        if (velocity.y < 0) velocity.y = 0;
      }
      return true;
    }

    function tick(now: number) {
      animFrame = 0;
      if (disposed) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsedSec += dt;
      let keepRunning = false;

      const exteriorVisible = currentMode === -1 || currentMode === 0;
      if (exteriorVisible && (reflectingPool || volumetricShafts)) {
        reflectingPool?.update(elapsedSec);
        volumetricShafts?.update(elapsedSec);
      }

      if (transition) {
        const rawT = Math.min(1, (now - transition.startTime) / transition.duration);
        const t = easeOutCubic(rawT);
        camera.position.lerpVectors(transition.fromPos, transition.toPos, t);
        controls.target.lerpVectors(transition.fromTarget, transition.toTarget, t);
        floorGroups.forEach((g, i) => {
          g.position.y =
            transition!.fromFloorY[i] + (transition!.toFloorY[i] - transition!.fromFloorY[i]) * t;
        });
        if (rawT >= 1) {
          transition = null;
          reflectingPool?.setReflectionPaused(false);
          renderer.shadowMap.needsUpdate = true;
        } else {
          keepRunning = true;
        }
        isDirty = true;
      }

      if (isFreeMove) {
        if (updateFreeMove(dt)) {
          isDirty = true;
          keepRunning = true;
        }
        if (looking) keepRunning = true;
      } else {
        if (controls.autoRotate) keepRunning = true;
        const damped = controls.update();
        if (damped) isDirty = true;
        if (damped && !transition) keepRunning = true;
      }

      if (isDirty) {
        renderFrame();
        isDirty = false;
      }

      if (keepRunning) {
        animFrame = requestAnimationFrame(tick);
      }
    }

    // Adaptive non-overlapping ambient shimmer + automatic fallback to Low on slow GPUs
    let idleWaterTimer = 0;
    let slowFrames = 0;
    let autoDowngraded = false;
    function scheduleIdleTick(lastRenderMs = 0) {
      if (disposed) return;
      window.clearTimeout(idleWaterTimer);
      if (lastRenderMs > 55 && !autoDowngraded && qualityRef.current !== "low") {
        slowFrames++;
        if (slowFrames >= 3) {
          autoDowngraded = true;
          setQuality("low");
          applyQuality("low");
          return;
        }
      } else if (lastRenderMs > 0 && lastRenderMs < 35) {
        slowFrames = 0;
      }
      const delay =
        lastRenderMs > 60
          ? Math.min(4000, Math.round(lastRenderMs * 6))
          : lastRenderMs > 20
            ? 450
            : 180;
      idleWaterTimer = window.setTimeout(() => {
        if (disposed) return;
        if (
          animFrame ||
          qualityRef.current === "low" ||
          (currentMode !== -1 && currentMode !== 0)
        ) {
          scheduleIdleTick(0);
          return;
        }
        if (!reflectingPool && !volumetricShafts) return;
        const t0 = performance.now();
        elapsedSec += Math.min(0.45, Math.max(0.08, delay / 1000));
        reflectingPool?.update(elapsedSec);
        volumetricShafts?.update(elapsedSec);
        renderFrame();
        scheduleIdleTick(performance.now() - t0);
      }, delay);
    }
    scheduleIdleTick(0);

    controls.addEventListener("start", () => {
      transition = null;
      reflectingPool?.setReflectionPaused(true);
    });
    controls.addEventListener("end", () => {
      reflectingPool?.setReflectionPaused(false);
      requestRender();
    });
    controls.addEventListener("change", requestRender);

    function resize() {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (composer && bloomPass) {
        composer.setSize(w, h);
        const bloomScale = qualityRef.current === "ultra" ? 0.45 : 0.25;
        bloomPass.setSize(
          Math.max(2, Math.floor(w * bloomScale)),
          Math.max(2, Math.floor(h * bloomScale)),
        );
      }
      requestRender();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    function applyMood(next: LightingMood) {
      const p = MOOD_PRESETS[next];
      skyMat.uniforms["uZenith"].value.set(p.skyZenith);
      skyMat.uniforms["uHorizon"].value.set(p.skyHorizon);
      skyMat.uniforms["uGround"].value.set(p.skyGround);
      skyMat.uniforms["uSunDir"].value.set(...p.sunPos).normalize();
      skyMat.uniforms["uSunColor"].value.set(p.sunColor);
      skyMat.uniforms["uSunStrength"].value =
        next === "night" ? 0.16 : next === "golden" ? 1.18 : 0.78;
      skyMat.uniforms["uStarStrength"].value = next === "night" ? 0.95 : 0.0;

      // Update shared SSS + Fresnel Rim + Volumetric Height Fog uniforms
      shaderUniforms.uSunDir.value.set(...p.sunPos).normalize();
      shaderUniforms.uSunColor.value.set(p.sunColor);
      shaderUniforms.uRimColor.value.set(p.rimColor);
      shaderUniforms.uRimIntensity.value = p.rimIntensity;
      shaderUniforms.uSssColor.value.set(p.sssColor);
      shaderUniforms.uSssIntensity.value = p.sssIntensity;
      shaderUniforms.uFogHeightFalloff.value = p.fogHeightFalloff;
      shaderUniforms.uFogBaseHeight.value = p.fogBaseHeight;

      if (scene.fog instanceof T.FogExp2) {
        scene.fog.color.set(p.fogColor);
        scene.fog.density = p.fogDensity;
      }
      sun.color.set(p.sunColor);
      sun.intensity = p.sunIntensity;
      sun.position.set(...p.sunPos);
      fill.color.set(p.fillColor);
      fill.intensity = p.fillIntensity;
      hemi.color.set(p.hemiSky);
      hemi.groundColor.set(p.hemiGround);
      hemi.intensity = p.hemiIntensity;
      ambient.intensity = p.ambientIntensity;
      renderer.toneMappingExposure = p.exposure;
      scene.environment = getEnv(next).texture;
      scene.environmentIntensity = p.envIntensity;

      if (bloomPass) {
        bloomPass.strength = p.bloomStrength;
        bloomPass.threshold = p.bloomThreshold;
        bloomPass.radius = p.bloomRadius;
      }

      for (const gm of lightingHandles.glassMaterials) {
        gm.emissive.set(p.glassEmissive);
        gm.emissiveIntensity = p.glassEmissiveIntensity;
        gm.opacity = next === "night" ? Math.max(gm.opacity, 0.76) : 0.45;
      }
      for (const lm of lightingHandles.lampMaterials) {
        lm.emissiveIntensity = p.lampIntensity;
      }

      reflectingPool?.applyMood(next);
      volumetricShafts?.applyMood(next);

      renderer.shadowMap.needsUpdate = true;
      requestRender();
    }

    function applyFreeMove(on: boolean) {
      if (isFreeMove === on) return;
      isFreeMove = on;
      transition = null;
      velocity.set(0, 0, 0);
      keys.clear();
      looking = false;
      controls.enabled = !on;
      if (on) {
        controls.autoRotate = false;
        setAutoOrbit(false);
        euler.setFromQuaternion(camera.quaternion, "YXZ");
        if (camera.position.y > 45 && currentMode === -1) {
          const facade = mainEntrance && entranceFacade(mainEntrance, doc.floors);
          if (facade) {
            const [ex, ez] = facade.position(0.5);
            const [nx, nz] = facade.outward;
            camera.position.set(ex + nx * 16 - nz * 12, 3.2, ez + nz * 16 + nx * 12);
            camera.lookAt(ex, 2.8, ez);
            euler.setFromQuaternion(camera.quaternion, "YXZ");
          }
        }
      } else {
        camera.getWorldDirection(forwardVec);
        controls.target.copy(camera.position).addScaledVector(forwardVec, 38);
        if (controls.target.y < 0) controls.target.y = 2;
        controls.update();
      }
      syncInteriorVisibility();
      if (currentMode !== -1) renderer.shadowMap.needsUpdate = true;
      requestRender();
    }

    function applyViewMode(next: number, animate = true) {
      currentMode = next;
      clearHighlight();
      const showExt = next === -1 || next === 0;
      floorGroups.forEach((g, i) => {
        g.visible = next < 0 || next === i;
        const roof = g.getObjectByName("Campus roof");
        if (roof) roof.visible = next === -1;
      });
      if (entranceFacadeGroup) entranceFacadeGroup.visible = next === -1;
      cutawayEdges.forEach((e) => {
        e.visible = next !== -1;
      });
      grounds.visible = showExt;
      contactAo.visible = showExt;
      reflectingPool?.setVisibleForFloor(showExt);
      reflectingPool?.markReflectionDirty();
      if (volumetricShafts) volumetricShafts.group.visible = next === -1;
      syncInteriorVisibility();

      const targetFloorY = floorGroups.map((_, i) =>
        next < 0 ? i * (next === -2 ? 16 : rise) : 0,
      );
      if (isFreeMove) {
        floorGroups.forEach((g, i) => (g.position.y = targetFloorY[i]));
        floorTargetY = targetFloorY;
        renderer.shadowMap.needsUpdate = true;
        requestRender();
        return;
      }

      const target =
        next === -2
          ? new T.Vector3(48, 16, 48)
          : next === -1
            ? new T.Vector3(56, 4, 52)
            : new T.Vector3(52, 0.5, 52);
      const pos =
        next === -2
          ? new T.Vector3(165, 98, 172)
          : next === -1
            ? new T.Vector3(168, 92, 170)
            : new T.Vector3(132, 138, 132);

      if (animate) {
        startTransition(pos, target, targetFloorY, 560);
      } else {
        floorGroups.forEach((g, i) => (g.position.y = targetFloorY[i]));
        floorTargetY = targetFloorY;
        controls.target.copy(target);
        camera.position.copy(pos);
        renderer.shadowMap.needsUpdate = true;
        controls.update();
        requestRender();
      }
    }

    function applyPreset(preset: "aerial" | "entrance" | "pool" | "courtyard") {
      if (isFreeMove) {
        setFreeMove(false);
        applyFreeMove(false);
      }
      if (currentMode !== -1 && preset !== "courtyard") {
        setMode(-1);
        applyViewMode(-1, false);
      }
      if (preset === "aerial") {
        startTransition(new T.Vector3(172, 108, 178), new T.Vector3(56, 3, 50), undefined, 620);
      } else if (preset === "entrance") {
        const facade = mainEntrance && entranceFacade(mainEntrance, doc.floors);
        if (facade) {
          const [ex, ez] = facade.position(0.5);
          const [nx, nz] = facade.outward;
          startTransition(
            new T.Vector3(ex + nx * 14 - nz * 19, 8.2, ez + nz * 14 + nx * 19),
            new T.Vector3(ex, 5.6, ez),
            undefined,
            640,
          );
        } else {
          startTransition(new T.Vector3(64, 8.2, 64), new T.Vector3(42, 5.6, 42), undefined, 640);
        }
      } else if (preset === "pool") {
        // Hero low-angle framing across the reflecting pool toward the bowed glass entrance curtain wall
        startTransition(new T.Vector3(76, 5.2, 68), new T.Vector3(52, 3.2, 50), undefined, 640);
      } else if (preset === "courtyard") {
        startTransition(new T.Vector3(114, 28, 96), new T.Vector3(74, 1.5, 58), undefined, 620);
      }
    }

    function focusRoom(room: SelectedRoom) {
      if (isFreeMove) {
        setFreeMove(false);
        applyFreeMove(false);
      }
      const o = room.object;
      const cx = o.x + o.w / 2;
      const cz = o.y + o.h / 2;
      const baseY = floorGroups[room.floorIndex]?.position.y ?? 0;
      const span = Math.max(o.w, o.h, 8);
      const dist = Math.min(85, Math.max(20, span * 2.4));
      startTransition(
        new T.Vector3(cx + dist * 0.72, baseY + dist * 0.85, cz + dist * 0.72),
        new T.Vector3(cx, baseY + 1.0, cz),
        undefined,
        560,
      );
    }

    function applyQuality(next: GraphicsQuality) {
      const cap = next === "ultra" ? 1.5 : 1.0;
      const pr = Math.min(devicePixelRatio, cap);
      renderer.setPixelRatio(pr);
      const sz = Math.min(next === "ultra" ? 2048 : 1024, renderer.capabilities.maxTextureSize);
      if (sun.shadow.mapSize.x !== sz || sun.shadow.mapSize.y !== sz) {
        sun.shadow.mapSize.set(sz, sz);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      sun.shadow.radius = next === "ultra" ? 3.2 : 2.6;
      if (composer && bloomPass) {
        composer.setPixelRatio(pr);
        const w = Math.max(2, el.clientWidth || window.innerWidth);
        const h = Math.max(2, el.clientHeight || window.innerHeight);
        composer.setSize(w, h);
        const bloomScale = next === "ultra" ? 0.45 : 0.25;
        bloomPass.setSize(
          Math.max(2, Math.floor(w * bloomScale)),
          Math.max(2, Math.floor(h * bloomScale)),
        );
      }
      reflectingPool?.setQuality(next);
      renderer.shadowMap.needsUpdate = true;
      requestRender();
      if (next !== "low") scheduleIdleTick(0);
    }

    actions.current = {
      setViewMode: (m) => applyViewMode(m, true),
      setMood: applyMood,
      setQuality: applyQuality,
      setPreset: applyPreset,
      setFreeMove: applyFreeMove,
      focusRoom,
      setAutoOrbit: (on) => {
        if (isFreeMove && on) return;
        controls.autoRotate = on;
        if (on) requestRender();
      },
      clearHighlight,
    };

    applyMood(startMood);
    applyViewMode(startMode, false);
    if (autoOrbitRef.current) {
      controls.autoRotate = true;
      requestRender();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isFreeMove) return;
      if (
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "KeyQ",
          "KeyE",
          "KeyC",
          "Space",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "ShiftLeft",
          "ShiftRight",
        ].includes(e.code)
      ) {
        if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
        keys.add(e.code);
        requestRender();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };
    const onBlur = () => {
      keys.clear();
      looking = false;
    };

    const ray = new T.Raycaster();
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      if (isFreeMove) {
        looking = true;
        lastLookX = e.clientX;
        lastLookY = e.clientY;
        el.setPointerCapture(e.pointerId);
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isFreeMove || !looking) return;
      const dx = e.clientX - lastLookX;
      const dy = e.clientY - lastLookY;
      lastLookX = e.clientX;
      lastLookY = e.clientY;
      euler.y -= dx * 0.0042;
      euler.x = Math.max(-1.46, Math.min(1.46, euler.x - dy * 0.0042));
      camera.quaternion.setFromEuler(euler);
      requestRender();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (isFreeMove) {
        looking = false;
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      }
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const bounds = el.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2(
          ((e.clientX - bounds.left) * 2) / bounds.width - 1,
          1 - ((e.clientY - bounds.top) * 2) / bounds.height,
        ),
        camera,
      );
      const visibleFloors = floorGroups.filter((g) => g.visible);
      const hit = ray.intersectObjects(visibleFloors, true)[0];
      if (!hit) {
        setSelected(null);
        clearHighlight();
        return;
      }
      let cur: T.Object3D | null = hit.object;
      let floorIndex = -1;
      while (cur) {
        const idx = floorGroups.indexOf(cur as T.Group);
        if (idx >= 0) {
          floorIndex = idx;
          break;
        }
        cur = cur.parent;
      }
      const floor = floorIndex >= 0 ? doc.floors[floorIndex] : undefined;
      const room =
        floor &&
        doc.objects.find(
          (o) =>
            o.floorId === floor.id &&
            INSPECTABLE_TYPES.has(o.type) &&
            o.name?.trim() &&
            containsPoint(o, hit.point.x, hit.point.z),
        );
      if (floor && room) {
        const info: SelectedRoom = {
          floorName: floor.name,
          floorIndex,
          object: room,
          area: polygonArea(room),
        };
        setSelected(info);
        showHighlight(info);
      } else {
        setSelected(null);
        clearHighlight();
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (!isFreeMove) return;
      e.preventDefault();
      camera.getWorldDirection(forwardVec);
      camera.position.addScaledVector(forwardVec, -e.deltaY * 0.045);
      if (camera.position.y < 1.2) camera.position.y = 1.2;
      requestRender();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      disposed = true;
      window.clearTimeout(idleWaterTimer);
      cancelAnimationFrame(animFrame);
      observer.disconnect();
      controls.dispose();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("wheel", onWheel);
      clearHighlight();
      highlightMat.dispose();
      highlightEdgeMat.dispose();
      skyDome.geometry.dispose();
      skyMat.dispose();
      reflectingPool?.dispose();
      volumetricShafts?.dispose();
      bloomPass?.dispose();
      outputPass?.dispose();
      composer?.dispose();
      composerRt?.dispose();
      for (const m of lightingHandles.ownedMaterials) m.dispose();
      for (const t of lightingHandles.ownedTextures) t.dispose();
      textures.dispose();
      for (const rt of envCache.values()) rt.dispose();
      scene.traverse((o) => {
        if (o instanceof T.InstancedMesh) o.dispose();
        if (o instanceof T.Mesh || o instanceof T.LineSegments) {
          if (!o.geometry.userData.shared) o.geometry.dispose();
          for (const m of [o.material].flat()) if (!m.userData.shared) m.dispose();
        }
      });
      sun.shadow.dispose();
      renderer.dispose();
    };
  }, [doc]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selected) {
          setSelected(null);
          actions.current.clearHighlight();
        } else {
          close();
        }
      } else if (e.key === "f" || e.key === "F") {
        setFreeMove((v) => !v);
      } else if (!freeMove && (e.key === "b" || e.key === "B")) {
        setMode(-1);
        setSelected(null);
        actions.current.setViewMode(-1);
      } else if (!freeMove && (e.key === "e" || e.key === "E")) {
        setMode(-2);
        setSelected(null);
        actions.current.setViewMode(-2);
      } else if (e.key === "r" || e.key === "R") {
        actions.current.setPreset("aerial");
      } else if (e.key >= "1" && e.key <= "9") {
        const idx = Number(e.key) - 1;
        if (idx < doc.floors.length) {
          setMode(idx);
          setSelected(null);
          actions.current.setViewMode(idx);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, doc.floors.length, freeMove, selected]);

  const handleMode = (next: number) => {
    setMode(next);
    setSelected(null);
    actions.current.setViewMode(next);
  };

  const handleMood = (next: LightingMood) => {
    setMood(next);
    actions.current.setMood(next);
  };

  return (
    <div
      role="dialog"
      aria-label="SVIT building model"
      className="fixed inset-0 z-[100] select-none overflow-hidden bg-slate-950 text-white"
    >
      <canvas
        className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
        ref={canvas}
      />

      {/* Top frosted-glass bar */}
      <div className="pointer-events-none fixed inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2 sm:inset-x-5 sm:top-4">
        <div className="pointer-events-auto rounded-2xl border border-white/15 bg-slate-950/88 px-3.5 py-2.5 shadow-xl">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-teal-300 shadow-[0_0_8px_rgba(94,234,212,0.9)]" />
            <strong className="text-sm font-semibold tracking-tight text-white">
              SVIT · Campus 3D
            </strong>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-300/90">
            {freeMove
              ? "WASD move · Drag look · Space/Q up/down · Shift sprint"
              : "Drag to orbit · Scroll to zoom · Press F for Free Move"}
          </p>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          {/* Graphics quality tier switcher */}
          <div
            role="group"
            aria-label="Graphics quality"
            className="hidden items-center rounded-xl border border-white/15 bg-slate-950/88 p-1 shadow-xl md:flex"
          >
            <Sparkles className="mx-1.5 h-3.5 w-3.5 text-teal-300" />
            {(
              [
                { id: "low", label: "Low" },
                { id: "balanced", label: "Balanced" },
                { id: "ultra", label: "Ultra" },
              ] as const
            ).map((q) => (
              <button
                key={q.id}
                type="button"
                aria-pressed={quality === q.id}
                onClick={() => setQuality(q.id)}
                className="rounded-lg px-2 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-white/10 aria-pressed:bg-teal-300 aria-pressed:text-slate-950"
              >
                {q.label}
              </button>
            ))}
          </div>

          {/* Lighting mood switcher */}
          <div
            role="group"
            aria-label="Lighting mood"
            className="flex items-center rounded-xl border border-white/15 bg-slate-950/88 p-1 shadow-xl"
          >
            {(
              [
                { id: "day", label: "Day", Icon: Sun },
                { id: "golden", label: "Golden", Icon: Sunset },
                { id: "night", label: "Night", Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={mood === id}
                title={label}
                onClick={() => handleMood(id)}
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 aria-pressed:bg-white aria-pressed:text-slate-950"
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={autoOrbit}
            disabled={freeMove}
            title={autoOrbit ? "Pause orbit" : "Auto-orbit"}
            onClick={() => setAutoOrbit((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-slate-950/88 text-slate-100 shadow-xl transition hover:bg-white/15 disabled:opacity-40 aria-pressed:bg-teal-300 aria-pressed:text-slate-950"
          >
            {autoOrbit ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>

          <a
            className="flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/88 px-3 text-xs font-medium text-slate-100 shadow-xl transition hover:bg-white/15"
            href="/svit/SVIT.glb"
            download
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Save GLB</span>
          </a>

          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/75 px-3 text-xs font-medium text-white shadow-xl transition hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>

      {/* Selected Room Inspector Card */}
      {selected && (
        <div className="pointer-events-auto fixed bottom-24 left-4 right-4 z-10 sm:left-auto sm:right-5 sm:w-72">
          <div className="rounded-2xl border border-teal-300/30 bg-slate-950/75 p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="inline-block rounded-md bg-teal-300/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-teal-200">
                  {selected.floorName} · {selected.object.type}
                </span>
                <h3 className="mt-1.5 truncate text-sm font-semibold text-white">
                  {selected.object.name}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Clear selection"
                onClick={() => {
                  setSelected(null);
                  actions.current.clearHighlight();
                }}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-white/5 p-2.5 text-xs">
              <div>
                <div className="text-[10px] text-slate-400">Footprint</div>
                <div className="mt-0.5 font-medium tabular-nums text-slate-100">
                  {selected.object.w.toFixed(1)} × {selected.object.h.toFixed(1)} m
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Floor area</div>
                <div className="mt-0.5 font-medium tabular-nums text-slate-100">
                  {selected.area.toFixed(1)} m²
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => actions.current.focusRoom(selected)}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-300 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-200"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Zoom to room
            </button>
          </div>
        </div>
      )}

      {failed && (
        <div className="absolute inset-0 grid place-items-center bg-slate-950/90 p-6 text-center">
          <p className="max-w-sm text-sm text-slate-200">
            WebGL is unavailable in this browser. Enable hardware acceleration or try a modern
            browser to explore the 3D campus model.
          </p>
        </div>
      )}

      {/* Bottom floating dock */}
      <div className="pointer-events-none fixed inset-x-2 bottom-4 flex flex-col items-center gap-2 sm:bottom-5">
        <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-white/15 bg-slate-950/65 p-1.5 shadow-2xl">
          <button
            type="button"
            aria-pressed={freeMove}
            title="Toggle Free Move fly/walk mode (F)"
            onClick={() => setFreeMove((v) => !v)}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20 aria-pressed:border-amber-300 aria-pressed:bg-amber-300 aria-pressed:text-slate-950"
          >
            {freeMove ? <Move className="h-3.5 w-3.5" /> : <Orbit className="h-3.5 w-3.5" />}
            {freeMove ? "Free move" : "Orbit"}
          </button>
          <div className="mx-0.5 hidden h-5 w-px bg-white/15 sm:block" />
          <button
            type="button"
            aria-pressed={mode === -2}
            onClick={() => handleMode(-2)}
            className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 aria-pressed:bg-teal-300 aria-pressed:text-slate-950"
          >
            <Layers className="h-3.5 w-3.5" />
            Separate floors
          </button>
          <button
            type="button"
            aria-pressed={mode === -1}
            onClick={() => handleMode(-1)}
            className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 aria-pressed:bg-teal-300 aria-pressed:text-slate-950"
          >
            <Box className="h-3.5 w-3.5" />
            Building
          </button>
          <div className="mx-0.5 hidden h-5 w-px bg-white/15 sm:block" />
          {doc.floors.map((f, i) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={mode === i}
              onClick={() => handleMode(i)}
              className="rounded-xl px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 aria-pressed:bg-teal-300 aria-pressed:text-slate-950"
            >
              {f.name}
            </button>
          ))}
          <div className="mx-0.5 hidden h-5 w-px bg-white/15 md:block" />
          <div className="hidden items-center gap-1 md:flex">
            {(
              [
                { id: "entrance", label: "Entrance" },
                { id: "pool", label: "Pool" },
                { id: "courtyard", label: "Courtyard" },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => actions.current.setPreset(preset.id)}
                className="rounded-xl px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              title="Reset camera (R)"
              onClick={() => actions.current.setPreset("aerial")}
              className="flex h-7 w-7 items-center justify-center rounded-xl text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
