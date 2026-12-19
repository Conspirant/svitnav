import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildStorey, rise } from "./campus-model";
import { buildCampusGrounds } from "./campus-grounds";
import type { MapDoc } from "@/lib/map/types";
import { containsPoint } from "@/lib/map/pathfind";

export default function CampusModel({ doc, close }: { doc: MapDoc; close: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const change = useRef((_mode: number) => {});
  const [mode, setMode] = useState(-1);
  const [label, setLabel] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = canvas.current!;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: el, antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const scene = new T.Scene();
    scene.background = new T.Color("#101d29");
    const camera = new T.OrthographicCamera(-90, 90, 90, -90, 0.1, 600);
    const controls = new OrbitControls(camera, el);
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.zoomSpeed = 0.35;
    controls.minZoom = 0.55;
    controls.maxZoom = 12;
    const sun = new T.DirectionalLight("#fff3dd", 2.25);
    sun.position.set(5, 110, 88);
    sun.target.position.set(50, 0, 50);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, {
      left: -90,
      right: 90,
      top: 90,
      bottom: -90,
      near: 0.1,
      far: 260,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = 0.035;
    const fill = new T.DirectionalLight("#d8ecff", 0.85);
    fill.position.set(-40, 60, -50);
    scene.add(
      sun,
      sun.target,
      fill,
      new T.HemisphereLight("#f2f9ff", "#d4c7b6", 2.1),
      new T.AmbientLight("#fff8ec", 0.5),
    );
    const grid = new T.GridHelper(320, 64, 0x415466, 0x203343);
    grid.position.set(55, -0.55, 55);
    scene.add(grid);
    const groups = doc.floors.map((f) =>
      buildStorey(
        doc.objects.filter((o) => o.floorId === f.id),
        f.level,
      ),
    );
    const lowestFloor = [...doc.floors].sort((a, b) => a.level - b.level)[0];
    const groundObjects = doc.objects.filter((o) => o.floorId === lowestFloor?.id);
    const grounds = buildCampusGrounds(groundObjects);
    scene.add(grounds, ...groups);
    let frame = 0;
    function draw() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        renderer.render(scene, camera);
      });
    }
    controls.addEventListener("change", draw);
    function resize() {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      const half = Math.max(65, (84 * h) / w);
      camera.top = half;
      camera.bottom = -half;
      camera.right = (half * w) / h;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
      draw();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    change.current = (next) => {
      groups.forEach((g, i) => {
        g.visible = next < 0 || next === i;
        const roof = g.getObjectByName("Campus roof");
        if (roof) roof.visible = next === -1;
        g.position.y = next < 0 ? i * (next === -2 ? 19 : rise) : 0;
      });
      grounds.visible = next === -1 || next === 0;
      controls.target.set(39, next === -2 ? 19 : 2, 39);
      camera.position
        .copy(controls.target)
        .add(new T.Vector3(115, next === -2 ? 95 : next === -1 ? 155 : 270, 115));
      camera.zoom = 1;
      camera.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true;
      controls.update();
      draw();
    };
    change.current(-1);
    const ray = new T.Raycaster();
    function pick(event: PointerEvent) {
      const bounds = el.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2(
          ((event.clientX - bounds.left) * 2) / bounds.width - 1,
          1 - ((event.clientY - bounds.top) * 2) / bounds.height,
        ),
        camera,
      );
      const hit = ray.intersectObjects(
        groups.filter((g) => g.visible),
        true,
      )[0];
      const floor = hit && doc.floors[groups.indexOf(hit.object.parent as T.Group)];
      const room =
        floor &&
        doc.objects.find(
          (o) =>
            o.floorId === floor.id &&
            ["room", "lab", "restroom", "stairs", "elevator", "entrance"].includes(o.type) &&
            containsPoint(o, hit.point.x, hit.point.z),
        );
      setLabel(room ? floor.name + " / " + room.name : "");
    }
    el.addEventListener("pointerup", pick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      el.removeEventListener("pointerup", pick);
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
  return (
    <div
      role="dialog"
      aria-label="SVIT building model"
      className="fixed inset-0 z-[100] bg-slate-950 text-white"
    >
      <canvas className="block h-full w-full touch-none" ref={canvas} />
      <div className="absolute inset-x-4 top-4 flex items-center justify-between">
        <div>
          <strong>SVIT / Campus model</strong>
          <p className="text-xs text-teal-200">
            {label || "Drag to orbit · Pinch or scroll to zoom · Tap a room"}
          </p>
        </div>
        <a
          className="ml-auto mr-2 shrink-0 rounded-lg border border-slate-500 px-3 py-2 text-sm"
          href="/svit/SVIT.glb"
          download
        >
          Save GLB
        </a>
        <button className="rounded-lg bg-slate-700 px-4 py-2" onClick={close}>
          Close
        </button>
      </div>
      {failed && (
        <p className="absolute top-1/2 w-full text-center">WebGL is unavailable in this browser.</p>
      )}
      <div className="absolute inset-x-2 bottom-5 flex flex-wrap justify-center gap-1">
        {["Separate floors", "Building", ...doc.floors.map((f) => f.name)].map((title, i) => (
          <button
            key={title}
            aria-pressed={mode === i - 2}
            className="rounded-lg bg-slate-700 px-3 py-2 text-sm aria-pressed:bg-teal-300 aria-pressed:text-slate-950"
            onClick={() => {
              setMode(i - 2);
              setLabel("");
              change.current(i - 2);
            }}
          >
            {title}
          </button>
        ))}
      </div>
    </div>
  );
}
