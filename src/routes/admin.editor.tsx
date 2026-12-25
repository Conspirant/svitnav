import { alignSvitTrace } from "@/lib/map/align-svit-trace";
import { windowOverlapsOpening } from "@/components/map/window-placement";
import { INTERIOR_ELEMENTS } from "@/lib/map/interior-elements";
import { entranceFacade, entranceFootprint } from "@/lib/map/entrance-facade";
import { wallDoorOpening } from "@/components/map/door-opening";
import { canCloseAreaSeams, closeAreaSeams, nearbyAreaEdge } from "@/lib/map/area-edges";
import { attachFixture, fixtureEdges, linkedDestinations, type MapIssue } from "@/lib/map/editor-checks";
import { useRoutePreview } from "@/lib/map/use-route-preview";
import { EDITOR_LAYERS, RoutePreviewControls, snapAxis } from "@/components/map/editor-tools";
import { pointsToSmoothPath } from "@/lib/map/pathfind";
import { canFinishFloor, finishFloor, fittedFurniture, joinWalls, footprintFromWalls, mergeAreas } from "@/lib/map/finish-floor";
import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MousePointer2, Square, Rows3, Footprints, ArrowUpDown, Minus, Pentagon, DoorOpen, MapPin,
  LayoutGrid, Bath, ChevronsUp, TrendingUp, LogIn, Ban, Type, Info, RotateCw, RotateCcw, Expand, Shrink,
  Save, Upload, Download, Rocket, Undo2, Redo2, Copy, Trash2, Plus, Maximize, ZoomIn, ZoomOut, Eye, EyeOff, Layers,
  Lock, Unlock, Magnet, Grid3X3, CheckCircle2, Clock, Loader2, AlertTriangle, FlaskConical, Palette,
  Image as ImageIcon, SlidersHorizontal, Ruler, Crosshair, Camera, Trees, Route as RouteIcon, Trophy, Building2, Sprout,
} from "lucide-react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { GridPattern, ObjectShape, sortForRender } from "@/components/map/shapes";
import { CampusGrounds2D } from "@/components/map/CampusGrounds2D";
import { buildSvitCampusSite } from "@/components/map/campus-grounds";
import { useViewport } from "@/components/map/viewport";
import { bboxOf, CONNECTORS, emptyDoc, SITE_TYPES, TYPE_LABEL, uid, type Floor, type FloorOverlay, type MapDoc, type MapObject, type ObjType } from "@/lib/map/types";
import { processOverlayImage, calculateInitialOverlayBounds, fitOverlayToBounds, calibrateOverlayScale } from "@/lib/map/overlay";
import { sampleDoc } from "@/lib/map/sample";
import { isLegacySampleDoc, loadDraft, loadSvitCampusDoc, publishDoc, saveDraft } from "@/lib/map/store";
import { importCSV, importGeoJSON } from "@/lib/map/importers";

export const Route = createFileRoute("/admin/editor")({
  head: () => ({
    meta: [
      { title: "Map Editor — SVIT NAV" },
      { name: "description", content: "Draw floors, rooms, corridors, stairs and lifts for the SVIT indoor map." },
      { property: "og:title", content: "Map Editor — SVIT NAV" },
      { property: "og:description", content: "Build and publish the SVIT indoor campus map." },
    ],
  }),
  ssr: false,
  component: Editor,
});

type Tool = "select" | ObjType;
type ToolDef = { id: Tool; icon: typeof Square; key: string; label: string; how: string; nav: string };
const TOOLS: ToolDef[] = [
  { id: "select", icon: MousePointer2, key: "v", label: "Select / pan", how: "Click a shape to select it. Shift+click or drag empty space to multi-select. Drag to move selected together. Drag corner handles to resize. Drag empty space, hold Space, or hold Ctrl to pan. Ctrl+C/V to copy/paste, Ctrl+D duplicates, Delete removes.", nav: "Doesn't change the map by itself." },
  { id: "outline", icon: Pentagon, key: "o", label: "Building outline", how: "Click each corner of the building, then double-click or press Enter to close it. Lock the outline from the top bar so it doesn't move accidentally.", nav: "Visual only — people can't walk on it. Draw corridors and rooms inside it." },
  { id: "corridor", icon: Rows3, key: "c", label: "Corridor", how: "Drag a rectangle along a hallway. Live width & height show in meters.", nav: "Walkable. The backbone of every route — rooms must touch a corridor (or a door) to be reachable." },
  { id: "room", icon: Square, key: "r", label: "Room", how: "Drag a rectangle. Give it a name and category (Classroom, Office, Dept…) in the right panel.", nav: "Walkable and searchable — students can pick it as a destination." },
  { id: "lab", icon: FlaskConical, key: "k", label: "Laboratory / Lab", how: "Drag a rectangle or click. Dedicated science lab styling with beaker icon.", nav: "Walkable and searchable — students can search for labs specifically." },
  { id: "lobby", icon: LayoutGrid, key: "l", label: "Lobby / open area", how: "Drag over foyers, atriums, courtyards or any open space.", nav: "Walkable and searchable. Routes cut straight across it." },
  { id: "restroom", icon: Bath, key: "t", label: "Restroom", how: "Drag a rectangle. Mark as Boys (🚹), Girls (🚺), Unisex or Accessible in the panel.", nav: "Walkable and searchable — shows up with gender badges when students search \"restroom\"." },
  { id: "entrance", icon: LogIn, key: "n", label: "Entrance / exit", how: "Drag a small rectangle where a doorway to outside is, touching a corridor or lobby.", nav: "Walkable and searchable — a good starting point for visitors." },
  { id: "door", icon: DoorOpen, key: "d", label: "Door", how: "Click near any room to auto-connect a visible preset door, or drag across a wall.", nav: "Opens a gap in walls so routes can pass. High-visibility preset." },
  { id: "wall", icon: Minus, key: "w", label: "Wall", how: "Click points along the wall, double-click or Enter to finish. Live meter length shows while drawing.", nav: "Blocks walking. Add a Door where people can cross it." },
  { id: "obstacle", icon: Ban, key: "b", label: "Obstacle", how: "Drag over pillars, construction, locked zones or anything people can't walk through.", nav: "Blocks walking — routes go around it, even over corridors." },
  { id: "stairs", icon: Footprints, key: "s", label: "Stairs", how: "Drag a rectangle on each floor at the same spot. Give each copy the same Link ID (e.g. S1).", nav: "Connects floors with the same Link ID. Skipped when \"Step-free\" is on." },
  { id: "elevator", icon: ArrowUpDown, key: "e", label: "Elevator", how: "Drag on each floor; use the same Link ID (e.g. E1) on all of them.", nav: "Connects floors. Step-free." },
  { id: "escalator", icon: ChevronsUp, key: "x", label: "Escalator", how: "Drag on both floors; same Link ID on both.", nav: "Connects floors. Skipped when \"Step-free\" is on." },
  { id: "ramp", icon: TrendingUp, key: "m", label: "Ramp", how: "Drag on both levels it connects; same Link ID on both. For a ramp on one floor, just leave it unlinked.", nav: "Walkable, step-free floor connection." },
  { id: "poi", icon: MapPin, key: "p", label: "Point of interest", how: "Click/drag to drop a pin: ATM, water cooler, notice board, help desk… Place it on a walkable area.", nav: "Searchable. Routes lead to the nearest walkable spot." },
  { id: "label", icon: Type, key: "a", label: "Text label", how: "Drag a box, then type the text in Name (e.g. \"BLOCK A\", \"Parking\"). Text size follows box height.", nav: "Visual only — not walkable, not searchable." },
  { id: "grounds", icon: Sprout, key: "g", label: "Grounds / lawn", how: "Drag a rectangle for lawns, gardens or playground areas. Set category to Playground in the inspector for pitch markings.", nav: "Visual site layer — not walkable, won't affect indoor routing." },
  { id: "road", icon: RouteIcon, key: "j", label: "Campus road", how: "Drag a road strip (or switch shape to Polygon for curved bends). Centerlines auto-render in 2D and 3D.", nav: "Visual site layer — outside the college building." },
  { id: "court", icon: Trophy, key: "u", label: "Sports court", how: "Drag a rectangle (e.g. 28 × 15 m). Renders painted keys, arcs and twin 3D basketball hoops along the longer side.", nav: "Visual site layer — rendered identically in 2D and 3D." },
  { id: "building", icon: Building2, key: "h", label: "Campus building", how: "Drag surrounding campus blocks (labs, canteen, hostels). Adjust 3D height and color in the right inspector.", nav: "Visual site layer — solid 3D massing outside the main college." },
  { id: "tree", icon: Trees, key: "y", label: "Tree / palm", how: "Click/drag to place trees or palms. Toggle Leafy / Palm in the right inspector.", nav: "Visual site layer — instanced in 3D for smooth FPS." },
];
const RECT_TOOLS: Tool[] = ["room", "lab", "corridor", "lobby", "restroom", "entrance", "door", "obstacle", "stairs", "elevator", "escalator", "ramp", "label", "grounds", "road", "court", "building", "tree"];
const DEFAULT_NAME: Partial<Record<ObjType, string>> = { room: "Room", lab: "Lab", corridor: "Corridor", lobby: "Lobby", restroom: "Restroom", entrance: "Entrance", stairs: "Stairs", elevator: "Lift", escalator: "Escalator", ramp: "Ramp", label: "Label", grounds: "Lawn", road: "Road", court: "Basketball Court", building: "Block", tree: "Tree" };
const CONN_PREFIX: Partial<Record<ObjType, string>> = { stairs: "S", elevator: "E", escalator: "X", ramp: "R" };

const COLOR_PRESETS = [
  { label: "Default Theme", value: "" },
  { label: "Ocean Blue", value: "#1d4ed8" },
  { label: "Sky Blue", value: "#0284c7" },
  { label: "Teal Cyan", value: "#0d9488" },
  { label: "Emerald Green", value: "#15803d" },
  { label: "Lime", value: "#4d7c0f" },
  { label: "Amber Warm", value: "#b45309" },
  { label: "Orange", value: "#c2410c" },
  { label: "Coral Rose", value: "#be123c" },
  { label: "Purple", value: "#6d28d9" },
  { label: "Indigo", value: "#4338ca" },
  { label: "Dark Slate", value: "#334155" },
];

type Drag =
  | { mode: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { mode: "move"; wx: number; wy: number; origs: MapObject[] }
  | { mode: "resize"; anchor: [number, number]; orig: MapObject; handle?: string; children?: MapObject[] }
  | { mode: "rotate"; c: [number, number]; a0: number; orig: MapObject }
  | { mode: "vertex"; i: number; orig: MapObject; children?: MapObject[] }
  | { mode: "draw"; start: [number, number]; cur: [number, number] }
  | { mode: "box-select"; start: [number, number]; cur: [number, number]; shift: boolean; initialSel: string[] }
  | { mode: "overlay-move"; wx: number; wy: number; orig: FloorOverlay }
  | { mode: "overlay-resize"; anchor: [number, number]; orig: FloorOverlay; handle: string; keepAspect: boolean }
  | { mode: "overlay-rotate"; c: [number, number]; a0: number; origRot: number };

const BlockBuilder = lazy(() => import("@/components/map/BlockBuilder"));
const CampusModel = lazy(() => import("@/components/map/CampusModel"));

function transformObj(o: MapObject, nx: number, ny: number, nw: number, nh: number): MapObject {
  const points = o.points?.map(([px, py]) => [
    +(nx + (o.w ? ((px - o.x) / o.w) * nw : 0)).toFixed(2),
    +(ny + (o.h ? ((py - o.y) / o.h) * nh : 0)).toFixed(2),
  ] as [number, number]);
  return { ...o, x: nx, y: ny, w: nw, h: nh, points };
}

const POINTLIKE: ObjType[] = ["poi", "label"];
const r2 = (v: number) => +v.toFixed(2);
function cornersOf(o: MapObject): [number, number][] {
  return o.points?.length ? o.points : [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
}
/** Rotate around (cx, cy) by deg. Rectangles become polygons so the exact shape is kept. */
function rotateObj(o: MapObject, deg: number, cx: number, cy: number): MapObject {
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const rot = ([x, y]: [number, number]): [number, number] => [r2(cx + (x - cx) * cos - (y - cy) * sin), r2(cy + (x - cx) * sin + (y - cy) * cos)];
  if (POINTLIKE.includes(o.type)) { const [nx, ny] = rot([o.x + o.w / 2, o.y + o.h / 2]); return { ...o, x: r2(nx - o.w / 2), y: r2(ny - o.h / 2) }; }
  const pts = cornersOf(o).map(rot);
  return { ...o, points: pts, ...bboxOf(pts) };
}
function scaleObj(o: MapObject, f: number, cx: number, cy: number): MapObject {
  const sc = ([x, y]: [number, number]): [number, number] => [r2(cx + (x - cx) * f), r2(cy + (y - cy) * f)];
  const [nx, ny] = sc([o.x, o.y]);
  return { ...o, x: nx, y: ny, w: r2(o.w * f), h: r2(o.h * f), points: o.points?.map(sc) };
}
function centerOfAll(objs: MapObject[]): [number, number] {
  const minX = Math.min(...objs.map((o) => o.x)), minY = Math.min(...objs.map((o) => o.y));
  const maxX = Math.max(...objs.map((o) => o.x + o.w)), maxY = Math.max(...objs.map((o) => o.y + o.h));
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

function TransformControls({ onRotate, onScale }: { onRotate: (deg: number) => void; onScale: (f: number) => void }) {
  const [deg, setDeg] = useState("45");
  const [pct, setPct] = useState("150");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        <span className="w-12 text-xs text-muted-foreground">Rotate</span>
        <button className="btn px-2" onClick={() => onRotate(-15)} title="Rotate 15° left ([)"><RotateCcw size={13} /> 15°</button>
        <button className="btn px-2" onClick={() => onRotate(15)} title="Rotate 15° right (])"><RotateCw size={13} /> 15°</button>
        <button className="btn px-2" onClick={() => onRotate(90)} title="Rotate 90°">90°</button>
        <input className="field w-14 px-1 font-mono" type="number" value={deg} onChange={(e) => setDeg(e.target.value)} />
        <button className="btn px-2" onClick={() => { const v = Number(deg); if (v) onRotate(v); }}>Apply</button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="w-12 text-xs text-muted-foreground">Size</span>
        <button className="btn px-2" onClick={() => onScale(1 / 1.1)} title="Shrink 10% (-)"><Shrink size={13} /></button>
        <button className="btn px-2" onClick={() => onScale(1.1)} title="Enlarge 10% (=)"><Expand size={13} /></button>
        <button className="btn px-2" onClick={() => onScale(2)}>×2</button>
        <input className="field w-14 px-1 font-mono" type="number" value={pct} onChange={(e) => setPct(e.target.value)} />
        <span className="text-xs text-muted-foreground">%</span>
        <button className="btn px-2" onClick={() => { const v = Number(pct); if (v > 0) onScale(v / 100); }}>Apply</button>
      </div>
    </div>
  );
}

function Editor() {
  const [doc, setDocRaw] = useState<MapDoc | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [floorId, setFloorId] = useState("");
  const [tool, setTool] = useState<Tool>("select");

  // Multi-select state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const sel = selectedIds.length === 1 ? selectedIds[0] : null;
  const setSel = useCallback((id: string | null) => {
    setSelectedIds(id ? [id] : []);
  }, []);

  // Lock and snap toggles
  const [outlineLocked, setOutlineLocked] = useState(true);
  const [snapping, setSnapping] = useState(true);
  const [world, setWorld] = useState(false);
  const [showModel, setShowModel] = useState(false);
  const [walkMode, setWalkMode] = useState(false);
  const [walkArrival, setWalkArrival] = useState<string>();
  const [validation, setValidation] = useState<{ doc: MapDoc; issues: MapIssue[] }>();
  const [validating, setValidating] = useState(false);
  const docRef = useRef(doc);
  docRef.current = doc;
  const [showGrid, setShowGrid] = useState(true);

  // Autosave status
  const [autoSaveStatus, setAutoSaveStatus] = useState<"saved" | "saving" | "unsaved" | "error">("saved");
  const [lastSaved, setLastSaved] = useState<Date | null>(null);

  const [drag, setDrag] = useState<Drag | null>(null);
  const [poly, setPoly] = useState<[number, number][]>([]);
  const [cursor, setCursor] = useState<[number, number]>([0, 0]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const [showHelp, setShowHelp] = useState(true);
  const [shape, setShape] = useState<"rect" | "poly" | "circle">("rect");
  const [resizeMode, setResizeMode] = useState<"box" | "polygon">("box");
  const polyMode = tool === "wall" || tool === "outline" || (RECT_TOOLS.includes(tool) && shape === "poly");
  const past = useRef<MapDoc[]>([]);
  const future = useRef<MapDoc[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const space = useRef(false);
  const clipboard = useRef<MapObject[]>([]);
  const { svgRef, view, setView, toWorld, fit, zoomBy } = useViewport();

  // Overlay state
  const [overlayAdjustMode, setOverlayAdjustMode] = useState(false);
  const [overlayAspectLock, setOverlayAspectLock] = useState(true);
  const [calibrating, setCalibrating] = useState<{ step: "p1" | "p2"; p1?: [number, number] } | null>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const overlayFileRef = useRef<HTMLInputElement>(null);

  const snapVal = useCallback((v: number) => {
    return snapping ? Math.round(v * 2) / 2 : +v.toFixed(2);
  }, [snapping]);

  useEffect(() => {
    loadDraft()
      .then(async ({ id, doc }) => {
        let d: MapDoc;
        let loadedDefault = false;
        if (!doc || isLegacySampleDoc(doc)) {
          try {
            d = await loadSvitCampusDoc();
            loadedDefault = true;
          } catch {
            d = doc ?? sampleDoc();
          }
        } else {
          d = doc;
        }
        let seeded = false;
        const ground = [...d.floors].sort((a, b) => a.level - b.level)[0];
        if (d.objects.some((o) => o.type === "label" && /u\.?a\.?e\.?\s*here/i.test(o.name))) {
          d = {
            ...d,
            objects: d.objects.filter((o) => !(o.type === "label" && /u\.?a\.?e\.?\s*here/i.test(o.name))),
          };
          seeded = true;
        }
        if (
          ground &&
          d.objects.some((o) => o.openToSky) &&
          !d.objects.some((o) => SITE_TYPES.includes(o.type))
        ) {
          d = { ...d, objects: [...d.objects, ...buildSvitCampusSite(ground.id)] };
          seeded = true;
        }
        // Upgrade older saved Civil / Mech Laboratory site block to 3-floor SVFC Block with SVIT exterior.
        if (
          d.objects.some(
            (o) => o.type === "building" && /civil\s*\/\s*mech/i.test(o.name) && o.category !== "svit",
          )
        ) {
          d = {
            ...d,
            objects: d.objects.map((o) =>
              o.type === "building" && /civil\s*\/\s*mech/i.test(o.name)
                ? {
                    ...o,
                    name: "Civil / Mech Lab · SVFC Block",
                    color: "#f3e4c9",
                    blockHeight: 11.4,
                    category: "svit",
                  }
                : o,
            ),
          };
          seeded = true;
        }
        setDraftId(id); setDocRaw(d); setFloorId(d.floors[0]?.id ?? "");
        if (loadedDefault) {
          saveDraft(id, d).then((savedId) => {
            setDraftId(savedId);
            setDirty(false);
            setAutoSaveStatus("saved");
            setLastSaved(new Date());
          }).catch(() => setDirty(true));
          toast.success("Loaded the full SVIT campus map as default.");
        } else if (!doc || seeded) {
          setDirty(true);
          if (seeded) toast.success("Loaded editable SVIT campus site objects on Ground floor.");
        }
        setTimeout(() => fit(d.objects.filter((o) => o.floorId === d.floors[0]?.id)), 30);
      })
      .catch((e) => { toast.error("Could not load the map: " + e.message); const d = sampleDoc(); setDocRaw(d); setFloorId(d.floors[0].id); });
  }, [fit]);

  const commit = useCallback((fn: (d: MapDoc) => MapDoc, record = true) => {
    setDocRaw((d) => {
      if (!d) return d;
      if (record) { past.current.push(d); if (past.current.length > 100) past.current.shift(); future.current = []; }
      return fn(d);
    });
    setDirty(true);
  }, []);

  // Autosave effect (saves draft every few seconds when dirty)
  useEffect(() => {
    if (!dirty || !doc || busy) return;
    setAutoSaveStatus("unsaved");
    const timer = setTimeout(async () => {
      try {
        setAutoSaveStatus("saving");
        const id = await saveDraft(draftId, doc);
        setDraftId(id);
        setDirty(false);
        setAutoSaveStatus("saved");
        setLastSaved(new Date());
      } catch (e: any) {
        setAutoSaveStatus("error");
        console.error("Autosave error:", e);
      }
    }, 2500);
    return () => clearTimeout(timer);
  }, [dirty, doc, draftId, busy]);

  const snapshot = () => { if (doc) { past.current.push(doc); future.current = []; } };
  const undo = () => { const p = past.current.pop(); if (p && doc) { future.current.push(doc); setDocRaw(p); setDirty(true); } };
  const redo = () => { const n = future.current.pop(); if (n && doc) { past.current.push(doc); setDocRaw(n); setDirty(true); } };

  const updateObj = (id: string, patch: Partial<MapObject>, record = true) =>
    commit((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) }), record);
  const addObj = (o: MapObject) => { commit((d) => ({ ...d, objects: [...d.objects, o] })); setSelectedIds([o.id]); };

  const deleteSel = useCallback(() => {
    if (!selectedIds.length) return;
    const count = selectedIds.length;
    commit((d) => ({ ...d, objects: d.objects.filter((o) => !selectedIds.includes(o.id)) }));
    setSelectedIds([]);
    toast.success(`Deleted ${count} object${count > 1 ? "s" : ""}`);
  }, [commit, selectedIds]);

  const duplicateSel = useCallback(() => {
    if (!selectedIds.length || !doc) return;
    const targets = doc.objects.filter((x) => selectedIds.includes(x.id));
    if (!targets.length) return;
    const copies = targets.map((o) =>
      transformObj({ ...o, id: uid() }, snapVal(o.x + 1), snapVal(o.y + 1), o.w, o.h)
    );
    commit((d) => ({ ...d, objects: [...d.objects, ...copies] }));
    setSelectedIds(copies.map((c) => c.id));
    toast.success(`Duplicated ${copies.length} object${copies.length > 1 ? "s" : ""}`);
  }, [commit, doc, selectedIds, snapVal]);

  const copySel = useCallback(() => {
    if (!doc || !selectedIds.length) return;
    const targets = doc.objects.filter((o) => selectedIds.includes(o.id));
    if (!targets.length) return;
    clipboard.current = targets.map((o) => ({ ...o }));
    toast.success(`Copied ${targets.length} object${targets.length > 1 ? "s" : ""}`);
  }, [doc, selectedIds]);

  const pasteSel = useCallback(() => {
    if (!clipboard.current.length || !doc) return;
    const pasted = clipboard.current.map((o) =>
      transformObj(
        { ...o, id: uid(), floorId },
        snapVal(o.x + 1),
        snapVal(o.y + 1),
        o.w,
        o.h
      )
    );
    commit((d) => ({ ...d, objects: [...d.objects, ...pasted] }));
    setSelectedIds(pasted.map((p) => p.id));
    // Offset for next paste
    clipboard.current = pasted.map((o) => ({ ...o }));
    toast.success(`Pasted ${pasted.length} object${pasted.length > 1 ? "s" : ""}`);
  }, [commit, floorId, snapVal, doc]);

  const rotateSel = (deg: number) => {
    if (!selected) return;
    const [cx, cy] = [selected.x + selected.w / 2, selected.y + selected.h / 2];
    commit((d) => ({ ...d, objects: d.objects.map((o) => (o.id === sel ? rotateObj(o, deg, cx, cy) : o)) }));
  };
  const scaleSel = (f: number) => {
    if (!selected) return;
    const [cx, cy] = [selected.x + selected.w / 2, selected.y + selected.h / 2];
    commit((d) => ({ ...d, objects: d.objects.map((o) => (o.id === sel ? scaleObj(o, f, cx, cy) : o)) }));
  };

  const floorTransform = (fn: (o: MapObject, cx: number, cy: number) => MapObject) => {
    const objs = doc?.objects.filter((o) => o.floorId === floorId) ?? []; if (!objs.length) return;
    const [cx, cy] = centerOfAll(objs);
    commit((d) => ({ ...d, objects: d.objects.map((o) => (o.floorId === floorId ? fn(o, cx, cy) : o)) }));
  };
  const allTransform = (fn: (o: MapObject, cx: number, cy: number) => MapObject) => {
    if (!doc?.objects.length) return; const [cx, cy] = centerOfAll(doc.objects);
    commit((d) => ({ ...d, objects: d.objects.map((o) => fn(o, cx, cy)) }));
  };

  const floorObjs = useMemo(() => sortForRender(doc?.objects.filter((o) => o.floorId === floorId) ?? []), [doc, floorId]);
  const [routeStart, setRouteStart] = useState("");
  const [routeEnd, setRouteEnd] = useState("");
  const [smart, setSmart] = useState(true);
  const [guide, setGuide] = useState<{ x?: number; y?: number }>({});
  const [hidden, setHidden] = useState<ObjType[]>([]);
  const [locked, setLocked] = useState<ObjType[]>([]);
  const [placingPreset, setPlacingPreset] = useState<MapObject | null>(null);
  const [presets, setPresets] = useState<MapObject[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("room-presets") ?? "[]");
      if (Array.isArray(saved)) setPresets(saved);
    }
    catch { setPresets([]); }
  }, []);
  const savePresets = (next: MapObject[]) => {
    setPresets(next);
    try { localStorage.setItem("room-presets", JSON.stringify(next)); }
    catch { toast.error("Could not save presets to browser storage"); }
  };
  const visibleObjects = floorObjs.filter((o) => !hidden.includes(o.type));
  const isLocked = (o: MapObject) => locked.includes(o.type) || (o.type === "outline" && outlineLocked);
  const route = useRoutePreview(doc, routeStart, routeEnd, false, 180);
  const legs = useMemo(() => route?.legs.filter((leg) => leg.floorId === floorId), [route, floorId]);
  const arrange = (axis: "x" | "y", space: boolean) => {
    const size = axis === "x" ? "w" : "h";
    const targets = visibleObjects.filter((o) => selectedIds.includes(o.id) && !isLocked(o)).sort((a, b) => a[axis] - b[axis]);
    if (targets.length < (space ? 3 : 2)) return;
    const start = targets[0][axis];
    const end = Math.max(...targets.map((o) => o[axis] + o[size]));
    const gap = (end - start - targets.reduce((total, o) => total + o[size], 0)) / (targets.length - 1);
    let position = start;
    const updates = new Map(targets.map((o) => {
      const next = space ? position : start;
      position += o[size] + gap;
      return [o.id, transformObj(o, axis === "x" ? next : o.x, axis === "y" ? next : o.y, o.w, o.h)];
    }));
    commit((d) => ({ ...d, objects: d.objects.map((o) => updates.get(o.id) ?? o) }));
  };
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedObjs = useMemo(() => doc?.objects.filter((o) => selectedIdSet.has(o.id)) ?? [], [doc, selectedIdSet]);
  const [referenceId,setReferenceId]=useState("");
  const [wallRoomType, setWallRoomType] = useState<ObjType>("room");
  const [wallRoomName, setWallRoomName] = useState("");
  const matchRooms=selectedObjs.filter(o=>!o.block && o.floorId===floorId && (o.type==="room" || o.type==="lab"));
  const selectedWalls = selectedObjs.filter(o => o.floorId === floorId && (o.type === "wall" || o.type === "glass_wall"));
  const mergeableAreas = useMemo(() => {
    const allowed = new Set<ObjType>(["corridor", "lobby", "entrance", "room", "lab", "restroom"]);
    const areas = selectedObjs.filter(o => o.floorId === floorId && allowed.has(o.type) && !o.points?.length);
    if (areas.length < 2) return [];
    const kind = areas[0].type;
    return areas.every(a => a.type === kind) ? areas : [];
  }, [selectedObjs, floorId]);
  const reference=matchRooms.find(o=>o.id===referenceId) ?? matchRooms[0];
  const selected = selectedObjs.length === 1 ? selectedObjs[0] : null;

  const floor = doc?.floors.find((f) => f.id === floorId);
  const overlay = floor?.overlay;

  const updateOverlay = useCallback((patch: Partial<FloorOverlay>, record = true) => {
    commit((d) => ({
      ...d,
      floors: d.floors.map((f) => {
        if (f.id !== floorId) return f;
        if (!f.overlay && !patch.url) return f;
        return {
          ...f,
          overlay: f.overlay ? { ...f.overlay, ...patch } : (patch as FloorOverlay),
        };
      }),
    }), record);
  }, [commit, floorId]);

  const onUploadOverlay = async (file: File) => {
    if (!doc || !floor) return;
    try {
      toast.loading("Processing blueprint image...", { id: "overlay-upload" });
      const { url, naturalWidth, naturalHeight } = await processOverlayImage(file);
      const [cx, cy] = toWorld(window.innerWidth / 2, window.innerHeight / 2);
      const bounds = calculateInitialOverlayBounds(naturalWidth, naturalHeight, floorObjs, [cx, cy]);
      const newOverlay: FloorOverlay = {
        url,
        ...bounds,
        opacity: 0.35,
        rotation: 0,
        locked: true,
        visible: true,
      };
      updateOverlay(newOverlay);
      toast.success("Blueprint overlaid at 35% opacity! You can now adjust outlines directly over it.", { id: "overlay-upload" });
    } catch (err: any) {
      toast.error("Failed to load overlay image: " + err.message, { id: "overlay-upload" });
    }
  };

  const fitOverlayToOutline = useCallback(() => {
    if (!floor?.overlay || !doc) return;
    const outlines = floorObjs.filter((o) => o.type === "outline");
    const targets = outlines.length > 0 ? outlines : floorObjs;
    if (!targets.length) {
      toast.error("No building outline or shapes found on this floor to fit to");
      return;
    }
    const minX = Math.min(...targets.map((o) => o.x));
    const minY = Math.min(...targets.map((o) => o.y));
    const maxX = Math.max(...targets.map((o) => o.x + o.w));
    const maxY = Math.max(...targets.map((o) => o.y + o.h));
    const fitted = fitOverlayToBounds({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }, floor.overlay, false);
    updateOverlay(fitted);
    toast.success("Fitted blueprint overlay to building outline");
  }, [floor, doc, floorObjs, updateOverlay]);

  const removeOverlay = useCallback(() => {
    if (!confirm("Remove the blueprint overlay image from this floor?")) return;
    commit((d) => ({
      ...d,
      floors: d.floors.map((f) => (f.id === floorId ? { ...f, overlay: undefined } : f)),
    }));
    setOverlayAdjustMode(false);
    toast.success("Overlay image removed");
  }, [commit, floorId]);

  const save = async () => {
    if (!doc) return; setBusy(true); setAutoSaveStatus("saving");
    try {
      const id = await saveDraft(draftId, doc);
      setDraftId(id); setDirty(false); setAutoSaveStatus("saved"); setLastSaved(new Date());
      toast.success("Draft saved");
    }
    catch (e: any) { setAutoSaveStatus("error"); toast.error("Save failed: " + e.message); } finally { setBusy(false); }
  };

  const checkDraft = async (draft: MapDoc) => {
    setValidating(true);
    try {
      const worker = new Worker(new URL("../lib/map/navigation.worker.ts", import.meta.url), { type: "module" });
      try {
        const issues = await new Promise<MapIssue[]>((resolve, reject) => {
          worker.onmessage = ({ data }) => data.error ? reject(new Error("Validation failed")) : resolve(data.issues);
          worker.onerror = () => reject(new Error("Validation worker failed"));
          worker.postMessage({ id: 1, doc: draft, validate: true });
        });
        if (draft !== docRef.current) return undefined;
        setValidation({ doc: draft, issues });
        return issues;
      } finally { worker.terminate(); }
    } catch {
      toast.error("Could not validate the map. Try again.");
      return undefined;
    } finally { setValidating(false); }
  };

  const publish = async (reviewed = false) => {
    if (!doc || validating) return;
    setBusy(true);
    try {
      if (!reviewed || validation?.doc !== doc) {
        const findings = await checkDraft(doc);
        if (!findings || findings.length) return;
      }
      const id = await saveDraft(draftId, doc); setDraftId(id); setDirty(false); setAutoSaveStatus("saved"); setLastSaved(new Date());
      await publishDoc(doc); toast.success("Published — students now see this map");
    } catch (e: any) { toast.error("Publish failed: " + e.message); } finally { setBusy(false); }
  };

  const newObj = (type: ObjType, geo: Pick<MapObject, "x" | "y" | "w" | "h"> & { points?: [number, number][] }): MapObject => {
    const n = (doc?.objects.filter((o) => o.type === type).length ?? 0) + 1;
    const name = DEFAULT_NAME[type] ? `${DEFAULT_NAME[type]} ${n}` : "";
    return {
      id: uid(),
      floorId,
      type,
      name,
      ...geo,
      connector: CONN_PREFIX[type] ? `${CONN_PREFIX[type]}${n}` : undefined,
      ...(type === "building" ? { blockHeight: 7.5 } : {}),
      ...(type === "tree" ? { category: "leafy" } : {}),
    };
  };

  const createPresetDoor = useCallback((targetRoom?: MapObject, atPoint?: [number, number], side?: "auto" | "left" | "right" | "top" | "bottom"): MapObject | null => {
    if (!doc) return null;
    const currentFloorObjs = doc.objects.filter((o) => o.floorId === floorId);

    // If no targetRoom is provided, try to find the closest room/lab/restroom/lobby near atPoint
    let room = targetRoom;
    if (!room && atPoint) {
      const candidateRooms = currentFloorObjs.filter((o) => o.type === "room" || o.type === "lab" || o.type === "restroom" || o.type === "lobby");
      let bestDist = Infinity;
      for (const r of candidateRooms) {
        const cx = Math.max(r.x, Math.min(atPoint[0], r.x + r.w));
        const cy = Math.max(r.y, Math.min(atPoint[1], r.y + r.h));
        const dist = Math.hypot(atPoint[0] - cx, atPoint[1] - cy);
        if (dist < 4.0 && dist < bestDist) {
          bestDist = dist;
          room = r;
        }
      }
    }

    const doorId = uid();
    const n = (doc.objects.filter((o) => o.type === "door").length ?? 0) + 1;

    if (room) {
      let chosenSide = side ?? "auto";
      if (chosenSide === "auto") {
        if (atPoint) {
          const dLeft = Math.abs(atPoint[0] - room.x);
          const dRight = Math.abs(atPoint[0] - (room.x + room.w));
          const dTop = Math.abs(atPoint[1] - room.y);
          const dBottom = Math.abs(atPoint[1] - (room.y + room.h));
          const minD = Math.min(dLeft, dRight, dTop, dBottom);
          if (minD === dLeft) chosenSide = "left";
          else if (minD === dRight) chosenSide = "right";
          else if (minD === dTop) chosenSide = "top";
          else chosenSide = "bottom";
        } else {
          // Detect adjacent corridor or lobby
          const corridors = currentFloorObjs.filter((o) => o.type === "corridor" || o.type === "lobby");
          let bestEdge: "left" | "right" | "top" | "bottom" = "left";
          let bestOverlap = -Infinity;
          for (const c of corridors) {
            if (Math.abs(c.x + c.w - room.x) < 1.2) {
              const overlap = Math.max(0, Math.min(c.y + c.h, room.y + room.h) - Math.max(c.y, room.y));
              if (overlap > bestOverlap) { bestOverlap = overlap; bestEdge = "left"; }
            }
            if (Math.abs(room.x + room.w - c.x) < 1.2) {
              const overlap = Math.max(0, Math.min(c.y + c.h, room.y + room.h) - Math.max(c.y, room.y));
              if (overlap > bestOverlap) { bestOverlap = overlap; bestEdge = "right"; }
            }
            if (Math.abs(c.y + c.h - room.y) < 1.2) {
              const overlap = Math.max(0, Math.min(c.x + c.w, room.x + room.w) - Math.max(c.x, room.x));
              if (overlap > bestOverlap) { bestOverlap = overlap; bestEdge = "top"; }
            }
            if (Math.abs(room.y + room.h - c.y) < 1.2) {
              const overlap = Math.max(0, Math.min(c.x + c.w, room.x + room.w) - Math.max(c.x, room.x));
              if (overlap > bestOverlap) { bestOverlap = overlap; bestEdge = "bottom"; }
            }
          }
          chosenSide = bestEdge;
        }
      }

      let dx = 0, dy = 0, dw = 0, dh = 0;
      const doorThickness = 0.5; // spans across the wall to ensure pathfinding connectivity
      const doorWidth = 0.9;     // clear door passage width

      if (chosenSide === "left") {
        dx = snapVal(room.x - doorThickness / 2);
        const targetY = atPoint ? atPoint[1] : (room.y + room.h / 2);
        dy = snapVal(Math.min(Math.max(targetY - doorWidth / 2, room.y + 0.2), room.y + room.h - doorWidth - 0.2));
        dw = doorThickness;
        dh = doorWidth;
      } else if (chosenSide === "right") {
        dx = snapVal(room.x + room.w - doorThickness / 2);
        const targetY = atPoint ? atPoint[1] : (room.y + room.h / 2);
        dy = snapVal(Math.min(Math.max(targetY - doorWidth / 2, room.y + 0.2), room.y + room.h - doorWidth - 0.2));
        dw = doorThickness;
        dh = doorWidth;
      } else if (chosenSide === "top") {
        dy = snapVal(room.y - doorThickness / 2);
        const targetX = atPoint ? atPoint[0] : (room.x + room.w / 2);
        dx = snapVal(Math.min(Math.max(targetX - doorWidth / 2, room.x + 0.2), room.x + room.w - doorWidth - 0.2));
        dw = doorWidth;
        dh = doorThickness;
      } else {
        dy = snapVal(room.y + room.h - doorThickness / 2);
        const targetX = atPoint ? atPoint[0] : (room.x + room.w / 2);
        dx = snapVal(Math.min(Math.max(targetX - doorWidth / 2, room.x + 0.2), room.x + room.w - doorWidth - 0.2));
        dw = doorWidth;
        dh = doorThickness;
      }

      const doorObj: MapObject = {
        id: doorId,
        floorId,
        type: "door",
        name: `Door ${n} (${room.name || "Room"})`,
        x: dx,
        y: dy,
        w: dw,
        h: dh,
      };
      commit((d) => ({ ...d, objects: [...d.objects, doorObj] }));
      setSelectedIds([doorObj.id]);
      toast.success(`Connected door to ${room.name || "room"}`);
      return doorObj;
    } else {
      const pt = atPoint ?? [0, 0];
      const doorObj: MapObject = {
        id: doorId,
        floorId,
        type: "door",
        name: `Door ${n}`,
        x: snapVal(pt[0] - 0.45),
        y: snapVal(pt[1] - 0.25),
        w: 0.9,
        h: 0.5,
      };
      commit((d) => ({ ...d, objects: [...d.objects, doorObj] }));
      setSelectedIds([doorObj.id]);
      toast.success("Placed preset door");
      return doorObj;
    }
  }, [doc, floorId, snapVal, commit]);

  const finishPoly = useCallback(() => {
    if (tool === "wall" && poly.length >= 2) addObj({ id: uid(), floorId, type: "wall", name: "", points: poly, ...bboxOf(poly) });
    if (tool === "outline" && poly.length >= 3) addObj({ id: uid(), floorId, type: "outline", name: "Building", points: poly, ...bboxOf(poly) });
    if (RECT_TOOLS.includes(tool) && poly.length >= 3) addObj(newObj(tool as ObjType, { points: poly, ...bboxOf(poly) }));
    setPoly([]);
  }, [tool, poly, floorId, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcuts
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
    const mod = e.ctrlKey || e.metaKey;
    if (world && !(mod && ["z", "y", "s"].includes(e.key.toLowerCase()))) return;
    if (e.code === "Space") { space.current = true; return; }
    if (poly.length && ((mod && e.key.toLowerCase() === "z" && !e.shiftKey) || e.key === "Backspace")) { e.preventDefault(); setPoly((p) => p.slice(0, -1)); return; }
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(); return; }
    if (mod && e.key.toLowerCase() === "c") { e.preventDefault(); copySel(); return; }
    if (mod && e.key.toLowerCase() === "v") { e.preventDefault(); pasteSel(); return; }
    if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicateSel(); return; }
    if (e.key === "Delete" || e.key === "Backspace") { deleteSel(); return; }
    if (e.key === "Escape") { setPlacingPreset(null); setPoly([]); setSelectedIds([]); setTool("select"); return; }
    if (e.key === "Enter") { finishPoly(); return; }
    if (selectedIds.length > 0 && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const st = e.shiftKey ? 1 : (snapping ? 0.5 : 0.1);
      const dx = e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0;
      const dy = e.key === "ArrowUp" ? -st : e.key === "ArrowDown" ? st : 0;
      commit((d) => ({
        ...d,
        objects: d.objects.map((o) =>
          selectedIds.includes(o.id) && !isLocked(o)
            ? transformObj(o, snapVal(o.x + dx), snapVal(o.y + dy), o.w, o.h)
            : o
        ),
      }));
      return;
    }
    if (mod && (e.key === "=" || e.key === "+" || e.key === "-")) {
      e.preventDefault();
      zoomBy(e.key === "-" ? 1 / 1.25 : 1.25);
      return;
    }
    if (mod && e.key === "0") {
      e.preventDefault();
      fit(floorObjs);
      return;
    }
    if (selected && !mod && (e.key === "[" || e.key === "]")) { rotateSel((e.key === "]" ? 1 : -1) * (e.shiftKey ? 1 : 15)); return; }
    if (selected && !mod && (e.key === "=" || e.key === "+" || e.key === "-")) { scaleSel(e.key === "-" ? 1 / 1.1 : 1.1); return; }
    if (!mod) { const tl = TOOLS.find((x) => x.key === e.key.toLowerCase()); if (tl) { setTool(tl.id); setPoly([]); } }
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => keyRef.current(e);
    const up = (e: KeyboardEvent) => { if (e.code === "Space") space.current = false; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const snapAreaPoint = (x: number, y: number, ignore?: string): [number, number] => {
    const neighbors = smart ? visibleObjects.filter((o) => o.id !== ignore && (o.type === "outline" || canCloseAreaSeams(o))) : [];
    const tolerance = 7 / Math.max(0.5, view.k);
    return [
      nearbyAreaEdge(neighbors, "x", x, y, tolerance) ?? snapVal(x),
      nearbyAreaEdge(neighbors, "y", y, x, tolerance) ?? snapVal(y),
    ];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!doc) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    if (e.button === 1 || e.button === 2 || space.current || e.ctrlKey || e.metaKey) {
      setDrag({ mode: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y });
      return;
    }
    if (placingPreset && e.button === 0) {
      const { w, h } = placingPreset;
      const object = transformObj({ ...placingPreset, id: uid(), floorId }, snapVal(wx - w / 2), snapVal(wy - h / 2), w, h);
      commit((d) => ({ ...d, objects: [...d.objects, object] }));
      setSelectedIds([object.id]);
      setPlacingPreset(null);
      return;
    }
    const target = e.target as Element;

    // Handle calibration step clicks
    if (calibrating) {
      if (calibrating.step === "p1") {
        setCalibrating({ step: "p2", p1: [snapVal(wx), snapVal(wy)] });
        toast.info("First reference point set! Now click the second reference point.");
        return;
      }
      if (calibrating.step === "p2" && calibrating.p1) {
        const p1 = calibrating.p1;
        const p2: [number, number] = [snapVal(wx), snapVal(wy)];
        const dist = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        setCalibrating(null);
        const input = window.prompt(`Distance between points on canvas is ${dist.toFixed(2)}m.\nEnter real-world distance in meters:`, dist.toFixed(1));
        if (input) {
          const val = parseFloat(input);
          if (val > 0 && floor?.overlay) {
            updateOverlay(calibrateOverlayScale(p1, p2, val, floor.overlay));
            toast.success(`Overlay calibrated to ${val}m!`);
          }
        }
        return;
      }
    }

    // Handle overlay image drag / resize / rotate when in adjust mode and unlocked
    if (overlayAdjustMode && floor?.overlay && !floor.overlay.locked) {
      const oHandle = target.closest("[data-overlay-handle]")?.getAttribute("data-overlay-handle");
      if (oHandle === "rot") {
        const c: [number, number] = [floor.overlay.x + floor.overlay.w / 2, floor.overlay.y + floor.overlay.h / 2];
        snapshot();
        setDrag({ mode: "overlay-rotate", c, a0: Math.atan2(wy - c[1], wx - c[0]), origRot: floor.overlay.rotation ?? 0 });
        return;
      }
      if (oHandle) {
        let ax = floor.overlay.x;
        let ay = floor.overlay.y;
        if (oHandle.includes("w")) ax = floor.overlay.x + floor.overlay.w;
        else if (oHandle.includes("e")) ax = floor.overlay.x;

        if (oHandle.includes("n")) ay = floor.overlay.y + floor.overlay.h;
        else if (oHandle.includes("s")) ay = floor.overlay.y;

        snapshot();
        setDrag({
          mode: "overlay-resize",
          anchor: [ax, ay],
          orig: { ...floor.overlay },
          handle: oHandle,
          keepAspect: overlayAspectLock,
        });
        return;
      }

      if (target.closest("[data-overlay-image]")) {
        snapshot();
        setDrag({ mode: "overlay-move", wx, wy, orig: { ...floor.overlay } });
        return;
      }
    }
    if (tool === "select") {
      const handle = target.closest("[data-handle]")?.getAttribute("data-handle");
      if (handle === "rot" && selected) {
        const c: [number, number] = [selected.x + selected.w / 2, selected.y + selected.h / 2];
        snapshot(); setDrag({ mode: "rotate", c, a0: Math.atan2(wy - c[1], wx - c[0]), orig: selected }); return;
      }
      if (handle && selected && (handle[0] === "v" || handle[0] === "m")) {
        const i = +handle.slice(1); const pts = cornersOf(selected).map((p) => [...p] as [number, number]);
        snapshot();
        if (handle[0] === "v" && e.altKey) {
          if (pts.length > (selected.type === "wall" ? 2 : 3)) { pts.splice(i, 1); commit((d) => ({ ...d, objects: d.objects.map((x) => (x.id === selected.id ? { ...x, points: pts, ...bboxOf(pts) } : x)) }), false); }
          return;
        }
        let vi = i;
        if (handle[0] === "m") { const a = pts[i], b = pts[(i + 1) % pts.length]; pts.splice(i + 1, 0, [r2((a[0] + b[0]) / 2), r2((a[1] + b[1]) / 2)]); vi = i + 1; }
        const orig = { ...selected, points: pts, ...bboxOf(pts) };
        commit((d) => ({ ...d, objects: d.objects.map((x) => (x.id === selected.id ? orig : x)) }), false);
        setDrag({ mode: "vertex", i: vi, orig }); return;
      }
      if (handle && selected) {
        let ax = selected.x;
        let ay = selected.y;
        if (handle.includes("w")) ax = selected.x + selected.w;
        else if (handle.includes("e")) ax = selected.x;
        else ax = selected.x;

        if (handle.includes("n")) ay = selected.y + selected.h;
        else if (handle.includes("s")) ay = selected.y;
        else ay = selected.y;

        snapshot(); setDrag({ mode: "resize", anchor: [ax, ay], orig: selected, handle }); return;
      }

      const id = target.closest("[data-id]")?.getAttribute("data-id");
      const o = id ? doc.objects.find((x) => x.id === id) : null;

      // Handle clicking an object
      if (o && !isLocked(o)) {
        if (e.shiftKey) {
          // Toggle this object in multi-selection
          const next = selectedIds.includes(o.id)
            ? selectedIds.filter((x) => x !== o.id)
            : [...selectedIds, o.id];
          setSelectedIds(next);
          if (next.includes(o.id)) {
            const targets = doc.objects.filter((x) => next.includes(x.id) && !isLocked(x));
            snapshot();
            setDrag({ mode: "move", wx, wy, origs: targets.map((x) => ({ ...x })) });
          }
          return;
        }

        // Without shift:
        if (selectedIds.includes(o.id) && selectedIds.length > 1) {
          // Clicked inside already multi-selected items -> start moving all of them together
          const targets = doc.objects.filter((x) => selectedIds.includes(x.id) && !isLocked(x));
          snapshot();
          setDrag({ mode: "move", wx, wy, origs: targets.map((x) => ({ ...x })) });
          return;
        }

        // Single select this object
        setSelectedIds([o.id]);
        snapshot();
        setDrag({ mode: "move", wx, wy, origs: [{ ...o }] });
        return;
      }

      // Clicked on empty space: start drag box marquee select
      setDrag({
        mode: "box-select",
        start: [wx, wy],
        cur: [wx, wy],
        shift: e.shiftKey,
        initialSel: selectedIds,
      });
      return;
    }

    if (tool === "poi") {
      addObj({ id: uid(), floorId, type: "poi", name: "New place", x: snapVal(wx) - 0.5, y: snapVal(wy) - 0.5, w: 1, h: 1 });
      setTool("select");
      return;
    }
    if (polyMode) {
      setPoly((p) => [...p, [snapVal(wx), snapVal(wy)]]);
      return;
    }
    if (RECT_TOOLS.includes(tool)) {
      const start = tool === "door" || tool === "label" ? [snapVal(wx), snapVal(wy)] as [number, number] : snapAreaPoint(wx, wy);
      setDrag({ mode: "draw", start, cur: start });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    setCursor([wx, wy]);
    if (!drag) return;
    if (drag.mode === "pan") {
      setView((v) => ({ ...v, x: drag.vx + e.clientX - drag.sx, y: drag.vy + e.clientY - drag.sy }));
    } else if (drag.mode === "move") {
      const others = smart ? visibleObjects.filter((o) => !drag.origs.some((source) => source.id === o.id)) : [];
      const x = snapAxis(drag.origs, others, "x", wx - drag.wx, 7 / view.k);
      const y = snapAxis(drag.origs, others, "y", wy - drag.wy, 7 / view.k);
      setGuide({ x: x.guide, y: y.guide });
      const dx = x.guide === undefined ? snapVal(wx - drag.wx) : x.offset;
      const dy = y.guide === undefined ? snapVal(wy - drag.wy) : y.offset;
      commit((d) => ({
        ...d,
        objects: d.objects.map((object) => {
          const orig = drag.origs.find((o) => o.id === object.id);
          if (orig) return transformObj(orig, x.guide === undefined ? snapVal(orig.x + dx) : orig.x + dx, y.guide === undefined ? snapVal(orig.y + dy) : orig.y + dy, orig.w, orig.h);
          return object;
        }),
      }), false);
    } else if (drag.mode === "box-select") {
      setDrag({ ...drag, cur: [wx, wy] });
    } else if (drag.mode === "resize") {
      const [ax, ay] = drag.anchor;
      const [px, py] = canCloseAreaSeams(drag.orig) ? snapAreaPoint(wx, wy, drag.orig.id) : [snapVal(wx), snapVal(wy)];
      const hType = drag.handle || "";
      let nx = Math.min(ax, px), ny = Math.min(ay, py);
      let nw = Math.max(0.5, Math.abs(px - ax)), nh = Math.max(0.5, Math.abs(py - ay));
      if (hType === "e" || hType === "w") {
        ny = drag.orig.y;
        nh = drag.orig.h;
      }
      if (hType === "n" || hType === "s") {
        nx = drag.orig.x;
        nw = drag.orig.w;
      }
      commit((d) => {
        let objs = d.objects.map((x) => (x.id === drag.orig.id ? transformObj(drag.orig, nx, ny, nw, nh) : x));
        // Proportionally scale children when resizing an outline
        if (drag.children?.length && drag.orig.w > 0 && drag.orig.h > 0) {
          const ox = drag.orig.x, oy = drag.orig.y, ow = drag.orig.w, oh = drag.orig.h;
          objs = objs.map((x) => {
            const child = drag.children!.find((c) => c.id === x.id);
            if (!child) return x;
            const cnx = r2(nx + ((child.x - ox) / ow) * nw);
            const cny = r2(ny + ((child.y - oy) / oh) * nh);
            const cnw = r2((child.w / ow) * nw);
            const cnh = r2((child.h / oh) * nh);
            return transformObj(child, cnx, cny, cnw, cnh);
          });
        }
        return { ...d, objects: objs };
      }, false);
    } else if (drag.mode === "vertex") {
      let sx = snapVal(wx), sy = snapVal(wy);
      const tol = Math.max(0.35, 10 / view.k);
      let bestDist = tol;
      for (const o of floorObjs) {
        if (o.id === drag.orig.id || POINTLIKE.includes(o.type)) continue;
        const oPts = cornersOf(o);
        for (const vp of oPts) {
          const d = Math.hypot(wx - vp[0], wy - vp[1]);
          if (d < bestDist) { bestDist = d; sx = vp[0]; sy = vp[1]; }
        }
      }
      if (bestDist === tol) {
        for (const o of floorObjs) {
          if (o.id === drag.orig.id || POINTLIKE.includes(o.type)) continue;
          const oPts = cornersOf(o);
          const closed = o.type !== "wall" && o.type !== "glass_wall";
          for (let k = 0; k < (closed ? oPts.length : oPts.length - 1); k++) {
            const a = oPts[k], b = oPts[(k + 1) % oPts.length];
            const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
            if (len2 < 1e-6) continue;
            const t = Math.max(0, Math.min(1, ((wx - a[0]) * dx + (wy - a[1]) * dy) / len2));
            const px = a[0] + t * dx, py = a[1] + t * dy;
            const d = Math.hypot(wx - px, wy - py);
            if (d < bestDist) { bestDist = d; sx = r2(px); sy = r2(py); }
          }
        }
      }
      const pts = drag.orig.points!.map((p, j) => (j === drag.i ? [sx, sy] : p) as [number, number]);
      const newBbox = bboxOf(pts);
      commit((d) => {
        let objs = d.objects.map((x) => (x.id === drag.orig.id ? { ...x, points: pts, ...newBbox } : x));
        // Proportionally scale children when vertex-dragging an outline
        if (drag.children?.length && drag.orig.w > 0 && drag.orig.h > 0) {
          const ox = drag.orig.x, oy = drag.orig.y, ow = drag.orig.w, oh = drag.orig.h;
          const { x: nx, y: ny, w: nw, h: nh } = newBbox;
          objs = objs.map((x) => {
            const child = drag.children!.find((c) => c.id === x.id);
            if (!child) return x;
            const cnx = r2(nx + ((child.x - ox) / ow) * nw);
            const cny = r2(ny + ((child.y - oy) / oh) * nh);
            const cnw = r2((child.w / ow) * nw);
            const cnh = r2((child.h / oh) * nh);
            return transformObj(child, cnx, cny, cnw, cnh);
          });
        }
        return { ...d, objects: objs };
      }, false);
    } else if (drag.mode === "rotate") {
      let deg = ((Math.atan2(wy - drag.c[1], wx - drag.c[0]) - drag.a0) * 180) / Math.PI;
      deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
      commit((d) => ({ ...d, objects: d.objects.map((x) => (x.id === drag.orig.id ? rotateObj(drag.orig, deg, drag.c[0], drag.c[1]) : x)) }), false);
    } else if (drag.mode === "draw") {
      setDrag({ ...drag, cur: tool === "door" || tool === "label" ? [snapVal(wx), snapVal(wy)] : snapAreaPoint(wx, wy) });
    } else if (drag.mode === "overlay-move") {
      const dx = snapVal(wx - drag.wx);
      const dy = snapVal(wy - drag.wy);
      updateOverlay({ x: snapVal(drag.orig.x + dx), y: snapVal(drag.orig.y + dy) }, false);
    } else if (drag.mode === "overlay-resize") {
      const [ax, ay] = drag.anchor;
      const px = snapVal(wx), py = snapVal(wy);
      let nw = Math.max(1, Math.abs(px - ax));
      let nh = Math.max(1, Math.abs(py - ay));
      if (drag.keepAspect && drag.orig.h > 0) {
        const aspect = drag.orig.w / drag.orig.h;
        if (drag.handle.includes("e") || drag.handle.includes("w")) {
          nh = +(nw / aspect).toFixed(2);
        } else {
          nw = +(nh * aspect).toFixed(2);
        }
      }
      const nx = drag.handle.includes("w") ? ax - nw : ax;
      const ny = drag.handle.includes("n") ? ay - nh : ay;
      updateOverlay({ x: snapVal(nx), y: snapVal(ny), w: snapVal(nw), h: snapVal(nh) }, false);
    } else if (drag.mode === "overlay-rotate") {
      let deg = ((Math.atan2(wy - drag.c[1], wx - drag.c[0]) - drag.a0) * 180) / Math.PI;
      deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
      updateOverlay({ rotation: Math.round(drag.origRot + deg) }, false);
    }
  };

  const onPointerUp = () => {
    if (drag?.mode === "box-select") {
      const [x0, y0] = drag.start;
      const [x1, y1] = drag.cur;
      const x = Math.min(x0, x1), y = Math.min(y0, y1);
      const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
      if (w >= 0.3 || h >= 0.3) {
        // Select all objects intersecting or enclosed in box
        const hits = visibleObjects
          .filter((o) => !isLocked(o) && (o.x < x + w && o.x + o.w > x && o.y < y + h && o.y + o.h > y))
          .map((o) => o.id);
        if (drag.shift) {
          setSelectedIds(Array.from(new Set([...drag.initialSel, ...hits])));
        } else {
          setSelectedIds(hits);
        }
      } else {
        if (!drag.shift) {
          setSelectedIds([]);
        }
      }
    } else if (drag?.mode === "draw") {
      const [x0, y0] = drag.start, [x1, y1] = drag.cur;
      const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
      if (tool === "door" && (w < 0.4 || h < 0.4)) {
        createPresetDoor(undefined, [x0, y0]);
      } else if (w >= 0.5 && h >= 0.5) {
        const x = Math.min(x0, x1), y = Math.min(y0, y1);
        if (shape === "circle" && tool !== "label") {
          const pts = Array.from({ length: 32 }, (_, i) => [r2(x + w / 2 + (w / 2) * Math.cos((i / 32) * 2 * Math.PI)), r2(y + h / 2 + (h / 2) * Math.sin((i / 32) * 2 * Math.PI))] as [number, number]);
          addObj(newObj(tool as ObjType, { points: pts, x, y, w, h }));
        } else addObj(newObj(tool as ObjType, { x, y, w, h }));
      }
    }
    setDrag(null);
  };

  const onImport = async (file: File) => {
    if (!doc) return;
    const text = await file.text();
    try {
      let objs: MapObject[] = [];
      if (file.name.toLowerCase().endsWith(".csv")) objs = importCSV(doc, text, floorId);
      else {
        const json = JSON.parse(text);
        if (json.floors && json.objects) {
          if (!confirm("This file is a full SVIT NAV map. Replace the current map with it?")) return;
          commit(() => alignSvitTrace(json as MapDoc)); setFloorId(json.floors[0]?.id); setTimeout(() => fit(json.objects), 30);
          toast.success("Map replaced"); return;
        }
        objs = importGeoJSON(doc, json, floorId);
      }
      if (!objs.length) { toast.error("No shapes found in that file"); return; }
      commit((d) => ({ ...d, objects: [...d.objects, ...objs] }));
      setTimeout(() => fit(objs.filter((o) => o.floorId === floorId).length ? objs.filter((o) => o.floorId === floorId) : objs), 30);
      toast.success(`Imported ${objs.length} shapes`);
    } catch (e: any) { toast.error("Could not read file: " + e.message); }
  };

  const exportJSON = () => {
    if (!doc) return;
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "svit-map.json"; a.click();
  };

  const addFloor = () => {
    if (!doc) return;
    const level = Math.max(...doc.floors.map((f) => f.level), -1) + 1;
    const f = { id: uid(), name: `Floor ${level}`, level };
    const copies = doc.objects.filter((o) => o.floorId === floorId && (o.type === "outline" || CONNECTORS.includes(o.type)))
      .map((o) => ({ ...o, id: uid(), floorId: f.id }));
    commit((d) => ({ ...d, floors: [...d.floors, f], objects: [...d.objects, ...copies] }));
    setFloorId(f.id); setSelectedIds([]);
    toast.success("Floor added — outline, stairs and lifts were copied");
  };

  // Duplicate current floor (copies outline, corridors, stairs, rooms, etc.)
  const duplicateFloor = () => {
    if (!doc || !floor) return;
    const nextLevel = Math.max(...doc.floors.map((f) => f.level), -1) + 1;
    const newFloorId = uid();
    const newFloor: Floor = {
      id: newFloorId,
      name: `Floor ${nextLevel}`,
      level: nextLevel,
      overlay: floor.overlay ? { ...floor.overlay } : undefined,
    };
    const currentFloorObjs = doc.objects.filter((o) => o.floorId === floorId);
    const copies: MapObject[] = currentFloorObjs.map((o) => ({
      ...o,
      id: uid(),
      floorId: newFloorId,
    }));
    commit((d) => ({
      ...d,
      floors: [...d.floors, newFloor],
      objects: [...d.objects, ...copies],
    }));
    setFloorId(newFloorId);
    setSelectedIds([]);
    setPoly([]);
    toast.success(`Duplicated "${floor.name}" to "${newFloor.name}" (${copies.length} shapes copied)`);
  };

  const deleteFloor = () => {
    if (!doc || doc.floors.length < 2) return;
    if (!confirm("Delete this floor and everything on it?")) return;
    const rest = doc.floors.filter((f) => f.id !== floorId);
    commit((d) => ({ ...d, floors: rest, objects: d.objects.filter((o) => o.floorId !== floorId) }));
    setFloorId(rest[0].id);
    setSelectedIds([]);
  };

  // Simple validation summary
  const issues = useMemo(() => {
    if (!doc) return [];
    const out: string[] = [];
    const unnamed = doc.objects.filter((o) => o.type === "room" && !o.name.trim()).length;
    if (unnamed) out.push(`${unnamed} room(s) without a name`);
    const conns = new Map<string, Set<string>>();
    doc.objects.forEach((o) => { if (CONNECTORS.includes(o.type) && o.connector) { const s = conns.get(o.connector) ?? new Set(); s.add(o.floorId); conns.set(o.connector, s); } });
    if (doc.floors.length > 1) conns.forEach((s, k) => { if (s.size < 2) out.push(`"${k}" only exists on one floor`); });
    return out;
  }, [doc]);

  if (!doc) return <div className="flex h-screen items-center justify-center text-muted-foreground">Loading map…</div>;

  const list = visibleObjects.filter((o) => !isLocked(o)).filter((o) => o.type !== "wall" && (o.name || TYPE_LABEL[o.type]).toLowerCase().includes(filter.toLowerCase())).reverse();
  const drawRect = drag?.mode === "draw" ? {
    x: Math.min(drag.start[0], drag.cur[0]),
    y: Math.min(drag.start[1], drag.cur[1]),
    w: Math.abs(drag.cur[0] - drag.start[0]),
    h: Math.abs(drag.cur[1] - drag.start[1]),
  } : null;
  const hs = 8 / view.k;

  // Active segment distance calculation for polygon/wall
  const activePolySeg = poly.length > 0 ? {
    lastP: poly[poly.length - 1],
    curP: [snapVal(cursor[0]), snapVal(cursor[1])] as [number, number],
    dist: Math.hypot(snapVal(cursor[0]) - poly[poly.length - 1][0], snapVal(cursor[1]) - poly[poly.length - 1][1]),
  } : null;

  const showRouteFloor = (id: string) => {
    setFloorId(id);
    setSelectedIds([]);
    setPoly([]);
  };
  const entranceModel = selected?.type === "entrance" && selected.facade?.enabled !== false
    ? entranceFacade(selected, doc.floors) : null;
  const fixture = selected && (selected.type === "door" || selected.type === "window") ? selected : null;
  const wallEdges = fixture ? fixtureEdges(floorObjs, floorId) : [];
  const hostEdge = wallEdges.find((edge) => edge.id === fixture?.fixtureEdge);
  const fixtureWidth = fixture?.points?.length === 2
    ? Math.hypot(fixture.points[1][0] - fixture.points[0][0], fixture.points[1][1] - fixture.points[0][1])
    : fixture ? Math.max(fixture.w, fixture.h) : 0;
  const routeControls = <RoutePreviewControls doc={doc} start={routeStart} end={routeEnd} route={route}
    setStart={(id) => { setRouteStart(id); const place = doc.objects.find((o) => o.id === id); if (place) showRouteFloor(place.floorId); }}
    setEnd={setRouteEnd} onFloor={showRouteFloor} />;
  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-clip bg-background text-foreground">
      <Toaster />
      <div className="flex max-h-[30dvh] shrink-0 flex-wrap items-start gap-2 overflow-y-auto overscroll-contain p-1">
        <button className="btn" disabled={validating || busy} onClick={() => void checkDraft(doc)}>
          {validating ? "Checking map?" : "Validate draft"}
        </button>
        {validation?.doc === doc && <details open className="max-h-52 max-w-md overflow-auto rounded border p-2 text-sm">
          <summary>{validation.issues.length ? `${validation.issues.length} map issues` : "No issues found"}</summary>
          {validation.issues.map((issue, index) => <button key={index} className="block w-full rounded px-2 py-1 text-left hover:bg-muted" onClick={() => {
            showRouteFloor(issue.floorId);
            const object = doc.objects.find((o) => o.id === issue.objectId);
            if (object) {
              setHidden((types) => types.filter((type) => type !== object.type));
              setLocked((types) => types.filter((type) => type !== object.type));
              setSelectedIds([object.id]);
              fit([object]);
            }
          }}>{issue.message}</button>)}
          {!!validation.issues.length && <button className="btn" disabled={busy} onClick={() => void publish(true)}>Publish with these issues</button>}
        </details>}
        {routeControls}
        {placingPreset && <span role="status" className="p-2 text-sm">
          Click the map to place {placingPreset.name}.
          <button className="btn ml-1" onClick={() => setPlacingPreset(null)}>Cancel</button>
        </span>}
        <details className="rounded border p-2 text-sm">
          <summary className="cursor-pointer">Editing tools</summary>
          <label className="flex gap-2"><input type="checkbox" checked={smart} onChange={(e) => setSmart(e.target.checked)} />Smart guides</label>
          {Object.entries(EDITOR_LAYERS).map(([label, types]) => (
            <div key={label} className="flex items-center gap-2">
              <span className="flex-1">{label}</span>
              {([[hidden, setHidden, "Hide"], [locked, setLocked, "Lock"]] as const).map(([active, set, action]) => (
                <label key={action}><input type="checkbox" checked={types.every((type) => active.includes(type))} onChange={(e) => {
                  set(e.target.checked ? [...new Set([...active, ...types])] : active.filter((type) => !types.includes(type)));
                  if (e.target.checked && placingPreset && types.includes(placingPreset.type)) setPlacingPreset(null);
                  if (e.target.checked) setSelectedIds((ids) => ids.filter((id) => !floorObjs.some((o) => o.id === id && types.includes(o.type))));
                }} /> {action}</label>
              ))}
            </div>
          ))}
          <div className="flex flex-wrap gap-1">
            <button className="btn" disabled={selectedIds.length < 2} onClick={() => arrange("x", false)}>Align left</button>
            <button className="btn" disabled={selectedIds.length < 2} onClick={() => arrange("y", false)}>Align top</button>
            <button className="btn" disabled={selectedIds.length < 3} onClick={() => arrange("x", true)}>Distribute horizontally</button>
            <button className="btn" disabled={selectedIds.length < 3} onClick={() => arrange("y", true)}>Distribute vertically</button>
          </div>
          <button className="btn" onClick={() => {
            const ground = [...doc.floors].sort((a, b) => a.level - b.level)[0];
            if (!ground) return;
            const hasSite = doc.objects.some((o) => SITE_TYPES.includes(o.type));
            if (hasSite && !confirm("Replace existing campus site objects (roads, grounds, court, buildings, trees) with the SVIT signboard layout?")) return;
            const site = buildSvitCampusSite(ground.id);
            commit((d) => ({
              ...d,
              objects: [
                ...d.objects.filter((o) => !SITE_TYPES.includes(o.type) && o.name !== "U.A.E. HERE"),
                ...site,
              ],
            }));
            setFloorId(ground.id);
            toast.success(`Loaded ${site.length} editable SVIT campus site objects on ${ground.name}.`);
          }}>Load / reset SVIT campus site</button>
          <button className="btn" onClick={async () => {
            if (!confirm("Replace the entire editor map with the default 3-floor SVIT campus blueprint?")) return;
            try {
              const svit = await loadSvitCampusDoc();
              commit(() => svit);
              setFloorId(svit.floors[0]?.id ?? "");
              setSelectedIds([]);
              setTimeout(() => fit(svit.objects.filter((o) => o.floorId === svit.floors[0]?.id)), 30);
              toast.success("Loaded the default 3-floor SVIT campus map.");
            } catch (e) {
              toast.error("Could not load SVIT default map: " + (e instanceof Error ? e.message : String(e)));
            }
          }}>Reset map to SVIT default</button>
          <button className="btn" disabled={!selected || !["room", "lab", "restroom"].includes(selected.type)} onClick={() => {
            if (!selected) return;
            const name = window.prompt("Preset name", selected.name || TYPE_LABEL[selected.type])?.trim();
            if (name) savePresets([...presets, { ...selected, id: uid(), name }]);
          }}>Save selected room as preset</button>
          {presets.map((preset) => <div key={preset.id} className="flex gap-1">
            <button className="btn" disabled={hidden.includes(preset.type) || locked.includes(preset.type)} onClick={() => { setCalibrating(null); setPoly([]); setTool("select"); setPlacingPreset(preset); }}>Place {preset.name}</button>
            <button className="btn" onClick={() => savePresets(presets.filter((p) => p.id !== preset.id))}>Remove</button>
          </div>)}
        </details>
      </div>
      {showModel && (
        <Suspense fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-background">Loading 3D model…</div>}>
          <CampusModel doc={doc} close={() => setShowModel(false)} />
        </Suspense>
      )}
      {world && floor && <Suspense fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-background">Loading 3D builder?</div>}>
        <BlockBuilder key={floor.id} floor={floor} floors={doc.floors} objects={floorObjs} allObjects={doc.objects} walkMode={walkMode} walkArrival={walkArrival}
          onWalkMode={setWalkMode} onWalkTransition={(destination) => { setWalkArrival(destination.id); setFloorId(destination.floorId); }}
          routeControls={routeControls} routeLegs={legs}
          onTexture={(surface, url) => commit((d) => ({
            ...d, floors: d.floors.map((f) => f.id === floorId
              ? { ...f, surfaceTextures: { ...f.surfaceTextures, [surface]: url } }
              : f),
          }))}
          onFloor={(id) => { setWalkArrival(undefined); setFloorId(id); }} onExit={() => { setWorld(false); setWalkMode(false); setWalkArrival(undefined); }} undo={undo} redo={redo}
          onFinish={id => commit(d=>finishFloor(d,id))}
          onPlace={pieces => {
            const ground = pieces.filter(p => p.layer === 0).map(p => {
              const obj = newObj(p.type, { x:p.x, y:p.y, w:p.w, h:p.h });
              return { ...obj, name:p.name ?? obj.name, block:!p.surface, blockHeight:p.height, ...(p.color ? { color: p.color } : {}) };
            });
            const raised = pieces.filter(p => p.layer > 0);
            commit(d => ({ ...d, objects:[...d.objects,...ground], floors:raised.length
              ? d.floors.map(f => f.id === floorId ? {...f, blocks:[...(f.blocks ?? []), ...raised]} : f) : d.floors }));
          }}
          onJoin={(from,to) => {
            commit(d => from.layer === 0 ? {...d, objects:d.objects.map(o =>
              o.floorId===floorId && o.block && o.x===from.x && o.y===from.y ? {...o,x:to.x,y:to.y} : o)}
              : {...d,floors:d.floors.map(f=>f.id===floorId ? {...f,blocks:f.blocks?.map(b=>
                b.layer===from.layer && b.x===from.x && b.y===from.y ? {...b,x:to.x,y:to.y} : b)} : f)});
          }}
          onBreak={cell => {
            if (cell.layer === 0) commit(d => ({ ...d, objects:d.objects.filter(o => !(o.block && o.floorId === floorId && o.x === cell.x && o.y === cell.y)) }));
            else commit(d => ({ ...d, floors:d.floors.map(f => f.id === floorId ? {...f, blocks:f.blocks?.filter(b => b.x !== cell.x || b.y !== cell.y || b.layer !== cell.layer)} : f) }));
          }}
          onBreakWall={(roomId, edgeIndex) => {
            commit(d => ({
              ...d,
              objects: d.objects.map(o =>
                o.id === roomId
                  ? { ...o, hiddenWalls: Array.from(new Set([...(o.hiddenWalls ?? []), edgeIndex])) }
                  : o,
              ),
            }));
          }}
          onBreakObject={id => {
            commit(d => ({ ...d, objects: d.objects.filter(o => o.id !== id) }));
          }}
          onPlaceWall={(type, points, height, color) => {
            const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
            const x = Math.min(...xs), y = Math.min(...ys);
            const obj = newObj(type, {
              x,
              y,
              w: Math.max(0.16, Math.max(...xs) - x),
              h: Math.max(0.16, Math.max(...ys) - y),
              points,
            });
            commit(d => ({ ...d, objects: [...d.objects, { ...obj, blockHeight: height, ...(color ? { color } : {}) }] }));
          }}
          onPaint={({ objectId, cell }, color) => {
            if (objectId) {
              commit(d => ({
                ...d,
                objects: d.objects.map(o => o.id === objectId ? { ...o, color } : o),
              }));
              return;
            }
            if (cell) {
              if (cell.layer === 0) {
                commit(d => ({
                  ...d,
                  objects: d.objects.map(o =>
                    o.block && o.floorId === floorId && o.x === cell.x && o.y === cell.y ? { ...o, color } : o,
                  ),
                }));
              } else {
                commit(d => ({
                  ...d,
                  floors: d.floors.map(f =>
                    f.id === floorId
                      ? { ...f, blocks: f.blocks?.map(b => b.layer === cell.layer && b.x === cell.x && b.y === cell.y ? { ...b, color } : b) }
                      : f,
                  ),
                }));
              }
            }
          }}
          onFaceStair={(id, direction) => updateObj(id, { stairDirection: direction })}
          onRotateInterior={(id, rotation) => updateObj(id, { interiorRotation: rotation })}
          onPlaceInterior={(kind, location) => {
            const object: MapObject = {
              ...newObj(kind === "mat" ? "label" : "obstacle", { x: location.x, y: location.y, w: location.w, h: location.h }),
              name: INTERIOR_ELEMENTS[kind].name,
              blockHeight: INTERIOR_ELEMENTS[kind].height, interiorElement: kind,
              interiorElevation: location.elevation, interiorRotation: location.rotation,
            };
            commit((d) => ({ ...d, objects: [...d.objects, object] }));
          }}
          onMountOpening={(hostEdge, p1, p2, kind, layer, height, style) => {
            const middle = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2] as const;
            const hostId = hostEdge.slice(0, hostEdge.lastIndexOf(":"));
            const edge = fixtureEdges(floorObjs.filter((o) => o.id === hostId), floorId)
              .find((candidate) => candidate.id === hostEdge);
            if (!edge) return;
            const draft = newObj(kind, { x: middle[0], y: middle[1], w: 0, h: 0 });
            const opening = attachFixture(draft, edge, Math.hypot(p2[0] - p1[0], p2[1] - p1[1]));
            commit((d) => {
              const floorFixtures = d.objects.filter((object) => object.floorId === floorId);
              if (style === "office" && windowOverlapsOpening(floorFixtures, p1, p2, layer, height)) return d;
              return { ...d, objects: [...d.objects, {
                ...draft, ...opening, blockHeight: height, windowSill: kind === "window" ? layer : undefined, windowStyle: style,
              }] };
            });
          }}
          onReplaceBlock={(cell, pieces) => {
            const ground = pieces.filter(p => p.layer === 0).map(p => {
              const obj = newObj(p.type, { x: p.x, y: p.y, w: p.w, h: p.h });
              return { ...obj, name: p.name ?? obj.name, block: !p.surface, blockHeight: p.height };
            });
            const raised = pieces.filter(p => p.layer > 0);
            commit(d => ({
              ...d,
              objects: [
                ...d.objects.filter(o => !(cell.layer === 0 && o.block && o.floorId === floorId && o.x === cell.x && o.y === cell.y)),
                ...ground,
              ],
              floors: d.floors.map(f =>
                f.id !== floorId
                  ? f
                  : {
                      ...f,
                      blocks: [
                        ...(f.blocks ?? []).filter(b => !(cell.layer > 0 && b.x === cell.x && b.y === cell.y && b.layer === cell.layer)),
                        ...raised,
                      ],
                    },
              ),
            }));
          }} />
      </Suspense>}
      <header className="flex max-h-[30dvh] shrink-0 flex-wrap items-center gap-2 overflow-y-auto overscroll-contain border-b border-border px-4 py-2">
        <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="flex h-7 w-7 items-center justify-center rounded bg-primary text-primary-foreground"><Layers size={15} /></span>
          SVIT NAV <span className="label">editor</span>
        </Link>
        <div className="mx-2 h-6 w-px bg-border" />

        {/* Floor Switcher & Floor Duplication */}
        <div className="flex items-center gap-1 overflow-x-auto">
          {[...doc.floors].sort((a, b) => b.level - a.level).map((f) => (
            <button key={f.id} className="btn" data-active={f.id === floorId} style={f.id === floorId ? { borderColor: "var(--primary)", color: "var(--primary)" } : undefined}
              onClick={() => { setFloorId(f.id); setSelectedIds([]); setPoly([]); }}>{f.name}</button>
          ))}
          <button className="btn btn-ghost" onClick={addFloor} title="Add floor"><Plus size={14} /></button>
          <button className="btn btn-ghost text-xs" onClick={duplicateFloor} title="Duplicate current floor (copies outline, corridors, stairs to start the next floor)">
            <Copy size={13} /> <span className="hidden md:inline">Duplicate floor</span>
          </button>
        </div>

        <div className="mx-2 h-6 w-px bg-border hidden sm:block" />

        {/* Lock Outline Toggle & Snap Toggle */}
        <div className="flex items-center gap-1.5">
          <button className="btn" onClick={() => setShowModel(true)}>3D model</button>
          <button className="btn" onClick={() => setWorld(true)}>First-person builder</button>
          <button
            className={`btn ${outlineLocked ? "border-amber-500/60 bg-amber-500/10 text-amber-400" : ""}`}
            onClick={() => {
              setOutlineLocked((l) => {
                const next = !l;
                toast.info(next ? "Outline locked (cannot move by accident)" : "Outline unlocked");
                return next;
              });
            }}
            title={outlineLocked ? "Outline is locked so it can't move by accident. Click to unlock." : "Outline is unlocked. Click to lock."}
          >
            {outlineLocked ? <Lock size={13} /> : <Unlock size={13} />}
            <span className="text-xs">{outlineLocked ? "Outline locked" : "Outline unlocked"}</span>
          </button>

          <button
            className={`btn ${snapping ? "border-primary text-primary" : "text-muted-foreground"}`}
            onClick={() => {
              setSnapping((s) => {
                const next = !s;
                toast.info(next ? "Snap ON (0.5m grid)" : "Snap OFF");
                return next;
              });
            }}
            title="Toggle grid snapping on/off (0.5m grid)"
          >
            <Magnet size={13} />
            <span className="text-xs">Snap: {snapping ? "ON" : "OFF"}</span>
          </button>

          <button
            className={`btn btn-ghost px-2 ${showGrid ? "text-foreground" : "text-muted-foreground opacity-50"}`}
            onClick={() => setShowGrid((g) => !g)}
            title={showGrid ? "Hide grid" : "Show grid"}
          >
            <Grid3X3 size={14} />
          </button>

          <div className="mx-1 h-5 w-px bg-border hidden md:block" />

          {/* Blueprint Overlay Image Upload / Status Button */}
          <input
            ref={overlayFileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadOverlay(f);
              e.target.value = "";
            }}
          />
          <button
            className={`btn text-xs ${
              floor?.overlay
                ? "border-primary/80 bg-primary/10 text-primary font-medium"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => {
              if (!floor?.overlay) {
                overlayFileRef.current?.click();
              } else {
                const next = floor.overlay.visible === false ? true : false;
                updateOverlay({ visible: next });
                toast.info(next ? "Blueprint overlay shown" : "Blueprint overlay hidden");
              }
            }}
            title={
              floor?.overlay
                ? `Blueprint overlay active (${Math.round((floor.overlay.opacity ?? 0.35) * 100)}% opacity). Click to toggle show/hide.`
                : "Overlay a floor plan blueprint image to trace and adjust outlines"
            }
          >
            <ImageIcon size={13} />
            <span className="hidden sm:inline">
              {floor?.overlay ? `Overlay: ${Math.round((floor.overlay.opacity ?? 0.35) * 100)}%` : "Overlay image"}
            </span>
          </button>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {/* Autosave Status Indicator */}
          <div className="flex items-center gap-1.5 font-mono text-xs">
            {autoSaveStatus === "saving" && (
              <span className="flex items-center gap-1 text-primary">
                <Loader2 size={12} className="animate-spin" /> <span className="hidden sm:inline">Autosaving…</span>
              </span>
            )}
            {autoSaveStatus === "saved" && (
              <span className="flex items-center gap-1 text-emerald-400" title={lastSaved ? `Last saved at ${lastSaved.toLocaleTimeString()}` : "All changes saved"}>
                <CheckCircle2 size={12} /> <span className="hidden sm:inline">{lastSaved ? `Saved ${lastSaved.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : "Draft saved"}</span>
              </span>
            )}
            {autoSaveStatus === "unsaved" && (
              <span className="flex items-center gap-1 text-amber-400" title="Changes will auto-save in a few seconds">
                <Clock size={12} /> <span className="hidden sm:inline">Autosaving soon…</span>
              </span>
            )}
            {autoSaveStatus === "error" && (
              <span className="flex items-center gap-1 text-destructive" title="Autosave error">
                <AlertTriangle size={12} /> <span className="hidden sm:inline">Save error</span>
              </span>
            )}
          </div>

          <button className="btn btn-ghost" onClick={undo} title="Undo (Ctrl+Z)"><Undo2 size={15} /></button>
          <button className="btn btn-ghost" onClick={redo} title="Redo (Ctrl+Shift+Z)"><Redo2 size={15} /></button>
          <input ref={fileRef} type="file" accept=".geojson,.json,.csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = ""; }} />
          <button className="btn hidden lg:inline-flex" title="Clear everything and start with a blank Ground Floor" onClick={() => {
            if (!confirm("Clear the whole map (all floors and shapes)? You can undo with Ctrl+Z until you leave the page.")) return;
            const d = emptyDoc(); commit(() => d); setFloorId(d.floors[0].id); setSelectedIds([]); setPoly([]);
            setView({ x: 40, y: 40, k: 8 }); toast.success("Map cleared — import your outline or start drawing");
          }}><Trash2 size={14} /> New map</button>
          <button className="btn hidden sm:inline-flex" onClick={() => fileRef.current?.click()}><Upload size={14} /> Import</button>
          <button className="btn hidden sm:inline-flex" onClick={exportJSON}><Download size={14} /> Export</button>
          <button className="btn" onClick={save} disabled={busy}><Save size={14} /> <span className="hidden sm:inline">Save</span></button>
          <button className="btn btn-primary" onClick={() => void publish()} disabled={busy || validating}><Rocket size={14} /> <span className="hidden sm:inline">Publish</span></button>
          <Link to="/ar-tracker" className="btn btn-ghost text-cyan-400" title="Open AR Live Tracker"><Camera size={15} /> <span className="hidden md:inline">AR Tracker</span></Link>
          <Link to="/" className="btn btn-ghost" title="Open student view"><Eye size={15} /></Link>
          <button
            className={`btn lg:hidden ${mobileInspectorOpen ? "border-primary bg-primary/20 text-primary font-medium" : "text-muted-foreground"}`}
            onClick={() => setMobileInspectorOpen((o) => !o)}
            title="Toggle Properties & Objects panel"
          >
            <SlidersHorizontal size={14} />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-clip">
        <aside className="flex shrink-0 flex-col gap-1 overflow-y-auto overscroll-contain border-r border-border p-2">
          {TOOLS.map((t) => (
            <button key={t.id} className="tool" data-active={tool === t.id} title={`${t.label} (${t.key.toUpperCase()})`} onClick={() => { setTool(t.id); setPoly([]); }}>
              <t.icon size={18} />
            </button>
          ))}
        </aside>

        <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-map-bg">
          <svg ref={svgRef} className="absolute inset-0 block h-full w-full touch-none select-none" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
            onDoubleClick={() => polyMode && finishPoly()} onContextMenu={(e) => e.preventDefault()}
            style={{ cursor: drag?.mode === "pan" ? "grabbing" : tool === "select" ? "default" : "crosshair" }}>
            <GridPattern />
            {!world && <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {showGrid && <rect x={-500} y={-500} width={2000} height={2000} fill="url(#grid-major)" />}
              {!floorObjs.some((o) => SITE_TYPES.includes(o.type)) && doc.objects.some((o) => o.openToSky || SITE_TYPES.includes(o.type)) && (
                <CampusGrounds2D
                  objects={doc.objects.filter((o) => SITE_TYPES.includes(o.type))}
                  k={view.k}
                  opacity={doc.objects.some((o) => SITE_TYPES.includes(o.type)) ? 0.52 : 0.88}
                />
              )}

              {/* Floor Plan / Blueprint Image Overlay */}
              {floor?.overlay && floor.overlay.visible !== false && (
                <g
                  transform={
                    floor.overlay.rotation
                      ? `rotate(${floor.overlay.rotation} ${floor.overlay.x + floor.overlay.w / 2} ${floor.overlay.y + floor.overlay.h / 2})`
                      : undefined
                  }
                >
                  <image
                    href={floor.overlay.url}
                    x={floor.overlay.x}
                    y={floor.overlay.y}
                    width={floor.overlay.w}
                    height={floor.overlay.h}
                    opacity={floor.overlay.opacity ?? 0.35}
                    preserveAspectRatio="none"
                    style={{
                      pointerEvents: overlayAdjustMode && !floor.overlay.locked ? "all" : "none",
                      cursor: overlayAdjustMode && !floor.overlay.locked ? "move" : "default",
                    }}
                    data-overlay-image="true"
                  />

                  {/* Overlay handles when in adjust mode and unlocked */}
                  {overlayAdjustMode && !floor.overlay.locked && (
                    <g pointerEvents="all">
                      <rect
                        x={floor.overlay.x}
                        y={floor.overlay.y}
                        width={floor.overlay.w}
                        height={floor.overlay.h}
                        fill="none"
                        stroke="var(--primary)"
                        strokeWidth={1.5}
                        strokeDasharray="4 3"
                        vectorEffect="non-scaling-stroke"
                        pointerEvents="none"
                      />
                      {(["nw", "ne", "sw", "se"] as const).map((hd) => (
                        <rect
                          key={hd}
                          data-overlay-handle={hd}
                          x={(hd.includes("w") ? floor.overlay!.x : floor.overlay!.x + floor.overlay!.w) - hs / 2}
                          y={(hd.includes("n") ? floor.overlay!.y : floor.overlay!.y + floor.overlay!.h) - hs / 2}
                          width={hs}
                          height={hs}
                          fill="var(--primary)"
                          stroke="white"
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                          style={{ cursor: hd === "nw" || hd === "se" ? "nwse-resize" : "nesw-resize" }}
                        />
                      ))}
                      {(["n", "s", "w", "e"] as const).map((hd) => (
                        <rect
                          key={hd}
                          data-overlay-handle={hd}
                          x={(hd === "w" ? floor.overlay!.x : hd === "e" ? floor.overlay!.x + floor.overlay!.w : floor.overlay!.x + floor.overlay!.w / 2) - hs / 2}
                          y={(hd === "n" ? floor.overlay!.y : hd === "s" ? floor.overlay!.y + floor.overlay!.h : floor.overlay!.y + floor.overlay!.h / 2) - hs / 2}
                          width={hs}
                          height={hs}
                          fill="var(--primary)"
                          stroke="white"
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                          style={{ cursor: hd === "n" || hd === "s" ? "ns-resize" : "ew-resize" }}
                        />
                      ))}
                      <line
                        x1={floor.overlay.x + floor.overlay.w / 2}
                        y1={floor.overlay.y}
                        x2={floor.overlay.x + floor.overlay.w / 2}
                        y2={floor.overlay.y - hs * 4}
                        stroke="var(--primary)"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                        pointerEvents="none"
                      />
                      <circle
                        data-overlay-handle="rot"
                        cx={floor.overlay.x + floor.overlay.w / 2}
                        cy={floor.overlay.y - hs * 4}
                        r={hs * 0.8}
                        fill="var(--primary)"
                        stroke="white"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                        style={{ cursor: "grab" }}
                      />
                    </g>
                  )}
                </g>
              )}

              {/* Calibration visual guide when measuring scale */}
              {calibrating && calibrating.p1 && (
                <g pointerEvents="none">
                  <circle cx={calibrating.p1[0]} cy={calibrating.p1[1]} r={6 / view.k} fill="var(--primary)" stroke="white" strokeWidth={2 / view.k} />
                  <line x1={calibrating.p1[0]} y1={calibrating.p1[1]} x2={cursor[0]} y2={cursor[1]} stroke="var(--primary)" strokeWidth={2 / view.k} strokeDasharray="4 2" />
                  <circle cx={cursor[0]} cy={cursor[1]} r={4 / view.k} fill="none" stroke="var(--primary)" strokeWidth={2 / view.k} />
                </g>
              )}

              {/* Render objects with lock support */}
              {visibleObjects.map((o) => (
                <ObjectShape
                  key={o.id}
                  o={o}
                  k={view.k}
                  selected={selectedIdSet.has(o.id)}
                  locked={isLocked(o)}
                />
              ))}

              {entranceModel && <polyline points={Array.from({ length: 21 }, (_, i) => entranceModel.position(i / 20).join(",")).join(" ")}
                fill="none" stroke="#67e8f9" strokeWidth={3} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
              {selected?.type === "stairs" && (() => {
                const direction = selected.stairDirection ?? (selected.w > selected.h ? "east" : "south");
                const dx = direction === "east" ? 1 : direction === "west" ? -1 : 0;
                const dy = direction === "south" ? 1 : direction === "north" ? -1 : 0;
                const cx = selected.x + selected.w / 2, cy = selected.y + selected.h / 2;
                const length = (dx ? selected.w : selected.h) * 0.36;
                const x = cx + dx * length, y = cy + dy * length;
                const head = Math.min(length * 0.4, 0.35);
                return <path d={`M ${cx - dx * length} ${cy - dy * length} L ${x} ${y}
                  M ${x - dx * head + dy * head} ${y - dy * head - dx * head} L ${x} ${y}
                  L ${x - dx * head - dy * head} ${y - dy * head + dx * head}`}
                  fill="none" stroke="#fbbf24" strokeWidth={3} vectorEffect="non-scaling-stroke" pointerEvents="none" />;
              })()}
              {hostEdge && fixture?.points && <g pointerEvents="none">
                <line x1={hostEdge.a[0]} y1={hostEdge.a[1]} x2={hostEdge.b[0]} y2={hostEdge.b[1]}
                  stroke="#fbbf24" strokeDasharray="4 4" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <polyline points={fixture.points.map((p) => p.join(",")).join(" ")}
                  stroke="#22d3ee" strokeWidth={5} vectorEffect="non-scaling-stroke" />
              </g>}
              {legs?.map((leg, index) => {
                const path = pointsToSmoothPath(leg.points);
                const start = leg.points[0], end = leg.points[leg.points.length - 1];
                return <g key={index} fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
                  <path d={path} stroke="#092e37" strokeWidth={7} vectorEffect="non-scaling-stroke" />
                  <path d={path} stroke="#62e0d4" strokeWidth={3} vectorEffect="non-scaling-stroke" />
                  {[start, end].map((point, i) => point && <circle key={i} cx={point[0]} cy={point[1]} r={5 / view.k}
                    fill="#62e0d4" stroke="#092e37" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
                </g>;
              })}
              {drag?.mode === "move" && <g stroke="#0ea5e9" strokeDasharray="4 4" pointerEvents="none">
                {guide.x !== undefined && <line x1={guide.x} x2={guide.x} y1={-view.y / view.k} y2={(window.innerHeight - view.y) / view.k} vectorEffect="non-scaling-stroke" />}
                {guide.y !== undefined && <line y1={guide.y} y2={guide.y} x1={-view.x / view.k} x2={(window.innerWidth - view.x) / view.k} vectorEffect="non-scaling-stroke" />}
              </g>}

              {/* Box marquee selection */}
              {drag?.mode === "box-select" && (() => {
                const bx = Math.min(drag.start[0], drag.cur[0]);
                const by = Math.min(drag.start[1], drag.cur[1]);
                const bw = Math.abs(drag.cur[0] - drag.start[0]);
                const bh = Math.abs(drag.cur[1] - drag.start[1]);
                return (
                  <rect
                    x={bx} y={by} width={bw} height={bh}
                    fill="oklch(0.82 0.16 75 / 0.12)"
                    stroke="var(--map-selected)"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                );
              })()}

              {/* Drawing Rectangle with LIVE MEASUREMENTS */}
              {drawRect && (
                <g pointerEvents="none">
                  <rect {...{ x: drawRect.x, y: drawRect.y, width: drawRect.w, height: drawRect.h }} fill="var(--map-draft)" stroke="var(--map-selected)" strokeDasharray="4 3" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />

                  {/* Top width dimension measurement */}
                  {drawRect.w > 0.3 && (
                    <g>
                      <line x1={drawRect.x} y1={drawRect.y - 0.4} x2={drawRect.x + drawRect.w} y2={drawRect.y - 0.4} stroke="var(--primary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <line x1={drawRect.x} y1={drawRect.y - 0.7} x2={drawRect.x} y2={drawRect.y - 0.1} stroke="var(--primary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <line x1={drawRect.x + drawRect.w} y1={drawRect.y - 0.7} x2={drawRect.x + drawRect.w} y2={drawRect.y - 0.1} stroke="var(--primary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <text x={drawRect.x + drawRect.w / 2} y={drawRect.y - 0.6} fill="var(--primary)" fontSize={Math.max(0.6, 11 / view.k)} textAnchor="middle" dominantBaseline="auto" fontWeight={600} style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.85))" }}>
                        {drawRect.w.toFixed(1)} m
                      </text>
                    </g>
                  )}

                  {/* Right height dimension measurement */}
                  {drawRect.h > 0.3 && (
                    <g>
                      <line x1={drawRect.x + drawRect.w + 0.4} y1={drawRect.y} x2={drawRect.x + drawRect.w + 0.4} y2={drawRect.y + drawRect.h} stroke="var(--primary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <line x1={drawRect.x + drawRect.w + 0.1} y1={drawRect.y} x2={drawRect.x + drawRect.w + 0.7} y2={drawRect.y} stroke="var(--primary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <line x1={drawRect.x + drawRect.w + 0.1} y1={drawRect.y + drawRect.h} x2={drawRect.x + drawRect.w + 0.7} y2={drawRect.y + drawRect.h} stroke="var(--primary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <text x={drawRect.x + drawRect.w + 0.6} y={drawRect.y + drawRect.h / 2} fill="var(--primary)" fontSize={Math.max(0.6, 11 / view.k)} dominantBaseline="middle" fontWeight={600} style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.85))" }}>
                        {drawRect.h.toFixed(1)} m
                      </text>
                    </g>
                  )}

                  {/* Floating live dimension badge */}
                  <g transform={`translate(${drawRect.x + drawRect.w / 2}, ${drawRect.y + drawRect.h / 2})`}>
                    <rect x={-45 / view.k} y={-11 / view.k} width={90 / view.k} height={22 / view.k} rx={4 / view.k} fill="rgba(15, 23, 42, 0.88)" stroke="var(--primary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                    <text x={0} y={0} fill="var(--foreground)" fontSize={Math.max(0.5, 10 / view.k)} textAnchor="middle" dominantBaseline="middle" fontFamily="var(--font-mono)" fontWeight={600}>
                      {drawRect.w.toFixed(1)}m × {drawRect.h.toFixed(1)}m
                    </text>
                  </g>
                </g>
              )}

              {/* Polygon / Wall drawing with LIVE SEGMENT MEASUREMENT */}
              {poly.length > 0 && activePolySeg && (
                <g pointerEvents="none">
                  <polyline points={[...poly, activePolySeg.curP].map((p) => p.join(",")).join(" ")} fill={tool === "outline" ? "var(--map-draft)" : "none"}
                    stroke="var(--map-selected)" strokeWidth={tool === "wall" ? 0.3 : 2} vectorEffect={tool === "wall" ? undefined : "non-scaling-stroke"} strokeDasharray={tool === "outline" ? "5 3" : undefined} />
                  {activePolySeg.dist > 0.3 && (
                    <text
                      x={(activePolySeg.lastP[0] + activePolySeg.curP[0]) / 2}
                      y={(activePolySeg.lastP[1] + activePolySeg.curP[1]) / 2 - 0.4}
                      fill="var(--primary)"
                      fontSize={Math.max(0.6, 11 / view.k)}
                      textAnchor="middle"
                      fontWeight={600}
                      style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.9))" }}
                    >
                      {activePolySeg.dist.toFixed(1)} m
                    </text>
                  )}
                </g>
              )}

              {/* Multi-Selection Bounding Box */}
              {selectedObjs.length > 1 && tool === "select" && (() => {
                const xs = selectedObjs.map((o) => o.x);
                const ys = selectedObjs.map((o) => o.y);
                const x2s = selectedObjs.map((o) => o.x + o.w);
                const y2s = selectedObjs.map((o) => o.y + o.h);
                const minX = Math.min(...xs), minY = Math.min(...ys);
                const maxX = Math.max(...x2s), maxY = Math.max(...y2s);
                return (
                  <g pointerEvents="none">
                    <rect x={minX - 0.2} y={minY - 0.2} width={maxX - minX + 0.4} height={maxY - minY + 0.4} fill="none" stroke="var(--map-selected)" strokeDasharray="3 3" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                    <text x={minX - 0.2} y={minY - 0.5} fill="var(--map-selected)" fontSize={Math.max(0.6, 10 / view.k)} fontWeight={600} fontFamily="var(--font-mono)">
                      {selectedObjs.length} objects selected
                    </text>
                  </g>
                );
              })()}

              {/* Single selection transform handles */}
              {selected && selected.floorId === floorId && tool === "select" && !(selected.type === "outline" && outlineLocked) && (
                <g>
                  <rect x={selected.x} y={selected.y} width={selected.w} height={selected.h} fill="none" stroke="var(--map-selected)" strokeDasharray="3 3" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />

                  {/* Live dimensions when resizing */}
                  {drag?.mode === "resize" && (
                    <g pointerEvents="none" transform={`translate(${selected.x + selected.w / 2}, ${selected.y - 1})`}>
                      <rect x={-40 / view.k} y={-9 / view.k} width={80 / view.k} height={18 / view.k} rx={3 / view.k} fill="rgba(15, 23, 42, 0.9)" stroke="var(--primary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <text x={0} y={0} fill="var(--foreground)" fontSize={Math.max(0.5, 9 / view.k)} textAnchor="middle" dominantBaseline="middle" fontFamily="var(--font-mono)" fontWeight={600}>
                        {selected.w.toFixed(1)}m × {selected.h.toFixed(1)}m
                      </text>
                    </g>
                  )}

                  {(["nw", "ne", "sw", "se"] as const).map((hd) => (
                    <rect key={hd} data-handle={hd} x={(hd.includes("w") ? selected.x : selected.x + selected.w) - hs / 2} y={(hd.includes("n") ? selected.y : selected.y + selected.h) - hs / 2}
                      width={hs} height={hs} fill="var(--map-selected)" style={{ cursor: hd === "nw" || hd === "se" ? "nwse-resize" : "nesw-resize" }} />
                  ))}
                  {/* Normal 4 Edge resize handles */}
                  <rect data-handle="n" x={selected.x + selected.w / 2 - hs / 2} y={selected.y - hs / 2} width={hs} height={hs} fill="var(--map-selected)" style={{ cursor: "ns-resize" }}><title>Resize height (top)</title></rect>
                  <rect data-handle="s" x={selected.x + selected.w / 2 - hs / 2} y={selected.y + selected.h - hs / 2} width={hs} height={hs} fill="var(--map-selected)" style={{ cursor: "ns-resize" }}><title>Resize height (bottom)</title></rect>
                  <rect data-handle="w" x={selected.x - hs / 2} y={selected.y + selected.h / 2 - hs / 2} width={hs} height={hs} fill="var(--map-selected)" style={{ cursor: "ew-resize" }}><title>Resize width (left)</title></rect>
                  <rect data-handle="e" x={selected.x + selected.w - hs / 2} y={selected.y + selected.h / 2 - hs / 2} width={hs} height={hs} fill="var(--map-selected)" style={{ cursor: "ew-resize" }}><title>Resize width (right)</title></rect>

                  <line x1={selected.x + selected.w / 2} y1={selected.y} x2={selected.x + selected.w / 2} y2={selected.y - hs * 4} stroke="var(--map-selected)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  <circle data-handle="rot" cx={selected.x + selected.w / 2} cy={selected.y - hs * 4} r={hs * 0.8} fill="var(--map-selected)" style={{ cursor: "grab" }}><title>Drag to rotate (Shift snaps to 15°)</title></circle>
                  
                  {/* Polygon vertex handles only shown when resizeMode === "polygon" */}
                  {resizeMode === "polygon" && !POINTLIKE.includes(selected.type) && (() => {
                    const pts = cornersOf(selected); const closed = selected.type !== "wall" && selected.type !== "glass_wall";
                    return <>
                      {pts.map((a, i) => {
                        if (!closed && i === pts.length - 1) return null;
                        const b = pts[(i + 1) % pts.length];
                        return <circle key={"m" + i} data-handle={"m" + i} cx={(a[0] + b[0]) / 2} cy={(a[1] + b[1]) / 2} r={hs * 0.4} fill="var(--background)" stroke="var(--map-selected)" strokeWidth={1} vectorEffect="non-scaling-stroke" style={{ cursor: "copy" }}><title>Drag to add a corner here</title></circle>;
                      })}
                      {pts.map((p, i) => <circle key={"v" + i} data-handle={"v" + i} cx={p[0]} cy={p[1]} r={hs * 0.6} fill="var(--background)" stroke="var(--map-selected)" strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ cursor: "move" }}><title>Drag to move this corner · Alt+click to remove it</title></circle>)}
                    </>;
                  })()}
                </g>
              )}
            </g>}
          </svg>

          {/* Bottom Coordinates & Live Measurements HUD */}
          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded bg-card/90 px-3 py-1.5 font-mono text-xs text-muted-foreground shadow">
            <span>x {cursor[0].toFixed(1)} m</span>
            <span>y {cursor[1].toFixed(1)} m</span>
            <span>{floorObjs.length} objects</span>
            <span className={snapping ? "text-primary" : "text-muted-foreground"}>Snap: {snapping ? "0.5m" : "OFF"}</span>
            {outlineLocked && <span className="text-amber-400">Outline: Locked</span>}
            {drawRect && (
              <span className="text-primary font-semibold">
                Live: W: {drawRect.w.toFixed(1)} m × H: {drawRect.h.toFixed(1)} m ({(drawRect.w * drawRect.h).toFixed(1)} m²)
              </span>
            )}
            {activePolySeg && (
              <span className="text-primary font-semibold">
                Segment: {activePolySeg.dist.toFixed(1)} m
              </span>
            )}
            {selectedObjs.length > 1 && (
              <span className="text-primary font-semibold">
                {selectedObjs.length} items selected (drag to move together, Ctrl+C to copy)
              </span>
            )}
            {polyMode && <span className="text-primary">click to add points · double-click / Enter to finish · Ctrl+Z / Backspace removes last point</span>}
          </div>

          {showHelp && (() => { const t = TOOLS.find((x) => x.id === tool)!; return (
            <div className="absolute left-3 top-3 max-w-sm rounded border border-border bg-card/95 p-3 text-xs leading-relaxed shadow-lg">
              <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-primary"><t.icon size={14} /> {t.label} <span className="font-mono text-[10px] text-muted-foreground">key {t.key.toUpperCase()}</span>
                <button className="ml-auto text-muted-foreground hover:text-foreground" onClick={() => setShowHelp(false)} title="Hide tips">✕</button></div>
              <div className="text-foreground"><span className="label mr-1">How</span>{t.how}</div>
              <div className="mt-1 text-muted-foreground"><span className="label mr-1">Navigation</span>{t.nav}</div>
            </div>); })()}
          {selected && tool === "select" && !(selected.type === "outline" && outlineLocked) && !POINTLIKE.includes(selected.type) && selected.type !== "wall" ? (
            <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1.5 rounded border border-border bg-card/95 p-1 text-xs shadow-lg">
              {!selected.block && (selected.type === "room" || selected.type === "lab" || selected.type === "restroom") && (() => {
                const preset = selected.type === "room" ? "classroom" : selected.type;
                return (
                  <button className="btn" onClick={() => {
                    const pieces = fittedFurniture(selected, preset, floorObjs);
                    if (!pieces.length) { toast.info("No clear space for more furniture."); return; }
                    const additions = pieces.map(p => ({ ...newObj(p.type, { x: p.x, y: p.y, w: p.w, h: p.h }), name: p.name!, block: true, blockHeight: p.height }));
                    commit(d => ({ ...d, objects: [...d.objects, ...additions] }));
                  }}>Fit {preset} preset</button>
                );
              })()}
              {canCloseAreaSeams(selected) && <button className="btn" title="Extend edges across gaps up to 0.5 m where nearby surfaces share at least half the edge"
                onClick={() => {
                  const repaired = closeAreaSeams(selected, floorObjs);
                  if (repaired === selected) { toast.info("No nearby edge gaps found."); return; }
                  commit((d) => ({ ...d, objects: d.objects.map((o) => {
                    if (o.id === selected.id) return repaired;
                    if (o.floorId !== selected.floorId || (o.type !== "door" && o.type !== "window")) return o;
                    if (o.fixtureEdge && !o.fixtureEdge.startsWith(`${selected.id}:`)) return o;
                    const edge = o.fixtureEdge ? Number(o.fixtureEdge.split(":").at(-1)) : [
                      [selected.x, selected.y, 1, 0, selected.w],
                      [selected.x + selected.w, selected.y, 0, 1, selected.h],
                      [selected.x, selected.y + selected.h, 1, 0, selected.w],
                      [selected.x, selected.y, 0, 1, selected.h],
                    ].findIndex(([x, y, dx, dy, span]) => wallDoorOpening(o, x, y, dx, dy, span));
                    const dx = edge === 1 ? repaired.x + repaired.w - selected.x - selected.w : edge === 3 ? repaired.x - selected.x : 0;
                    const dy = edge === 0 ? repaired.y - selected.y : edge === 2 ? repaired.y + repaired.h - selected.y - selected.h : 0;
                    return transformObj(o, o.x + dx, o.y + dy, o.w, o.h);
                  }) }));
                  toast.success("Closed nearby edge gaps.");
                }}>Close edge gaps</button>}
              {canFinishFloor(selected) && <button className="btn" title="Fill the exact footprint and consolidate matching floor tiles inside it" onClick={()=>commit(d=>finishFloor(d,selected.id))}>Finish floor to edges</button>}
              <span className="label px-1">Resize:</span>
              <button
                className={`btn px-2 py-0.5 text-xs ${resizeMode === "box" ? "border-primary bg-primary/20 text-primary font-medium" : "text-muted-foreground"}`}
                onClick={() => setResizeMode("box")}
                title="Normal 8-handle box resize (clean, no polygon vertex dots)"
              >
                <Square size={12} /> Normal Box
              </button>
              <button
                className={`btn px-2 py-0.5 text-xs ${resizeMode === "polygon" ? "border-primary bg-primary/20 text-primary font-medium" : "text-muted-foreground"}`}
                onClick={() => {
                  setResizeMode("polygon");
                  if (!selected.points) {
                    const pts = cornersOf(selected).map((p) => [...p] as [number, number]);
                    updateObj(selected.id, { points: pts });
                  }
                }}
                title="Edit individual polygon vertices and add points"
              >
                <Pentagon size={12} /> Polygon Points
              </button>
              {selected.points && selected.points.length > 0 && selected.type !== "outline" && (
                <button
                  className="btn btn-ghost px-2 py-0.5 text-xs text-amber-400 hover:text-amber-300"
                  onClick={() => {
                    snapshot();
                    const bbox = bboxOf(selected.points!);
                    updateObj(selected.id, {
                      points: undefined,
                      x: snapVal(bbox.x),
                      y: snapVal(bbox.y),
                      w: Math.max(0.5, snapVal(bbox.w)),
                      h: Math.max(0.5, snapVal(bbox.h)),
                    });
                    setResizeMode("box");
                    toast.success("Converted to clean normal rectangle");
                  }}
                  title="Remove polygon slant/points and convert to a regular rectangle"
                >
                  Convert to Box
                </button>
              )}
            </div>
          ) : tool === "door" ? (
            <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded border border-border bg-card/95 px-3 py-1.5 text-xs shadow-lg">
              <DoorOpen size={14} className="text-primary" />
              <span className="text-foreground font-medium">Door Tool:</span>
              <span className="text-muted-foreground">Click canvas or room edge to place 1m preset door</span>
              <button
                className="btn btn-primary text-xs py-0.5 px-2 ml-1"
                onClick={() => {
                  const [cx, cy] = toWorld(window.innerWidth / 2, window.innerHeight / 2);
                  createPresetDoor(undefined, [cx, cy]);
                }}
              >
                <Plus size={12} /> Add Preset Door
              </button>
            </div>
          ) : RECT_TOOLS.includes(tool) && tool !== "label" && (
            <div className="absolute left-1/2 top-3 flex -translate-x-1/2 gap-1 rounded border border-border bg-card/95 p-1 text-xs shadow-lg">
              <span className="label self-center px-1">Shape</span>
              {([["rect", "Rectangle"], ["poly", "Polygon"], ["circle", "Circle / oval"]] as const).map(([id, l]) => (
                <button key={id} className={`btn ${shape === id ? "border-primary text-primary" : ""}`} onClick={() => { setShape(id); setPoly([]); }}>{l}</button>
              ))}
            </div>
          )}
          {/* Calibration Mode Banner */}
          {calibrating && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-3 rounded-lg border border-primary bg-card/95 backdrop-blur px-4 py-2 text-xs shadow-2xl z-30">
              <Crosshair size={15} className="text-primary animate-pulse" />
              <span className="font-medium text-foreground">
                {calibrating.step === "p1" ? "Step 1 of 2: Click first point on blueprint with known distance" : "Step 2 of 2: Click second point along the known distance"}
              </span>
              <button className="btn btn-ghost px-2 py-0.5 text-xs" onClick={() => setCalibrating(null)}>Cancel</button>
            </div>
          )}

          {/* Floating Blueprint Overlay Toolbar */}
          {floor?.overlay && !calibrating && (
            <div
              className={`absolute left-1/2 -translate-x-1/2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card/95 backdrop-blur px-3 py-1.5 text-xs shadow-xl z-20 transition-all ${
                (selected && tool === "select" && !(selected.type === "outline" && outlineLocked)) || tool === "door" || (RECT_TOOLS.includes(tool) && tool !== "label")
                  ? "top-14"
                  : "top-3"
              }`}
            >
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <ImageIcon size={14} className="text-primary" />
                <span className="font-semibold text-primary">Blueprint</span>
              </div>

              {/* Show / Hide toggle */}
              <button
                className={`btn btn-ghost px-1.5 py-0.5 text-xs ${floor.overlay.visible === false ? "text-muted-foreground opacity-60" : "text-foreground"}`}
                onClick={() => {
                  const next = floor.overlay!.visible === false ? true : false;
                  updateOverlay({ visible: next });
                  toast.info(next ? "Blueprint overlay shown" : "Blueprint overlay hidden");
                }}
                title={floor.overlay.visible === false ? "Show blueprint overlay" : "Hide blueprint overlay"}
              >
                {floor.overlay.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>

              {/* Opacity slider */}
              <div className="flex items-center gap-1.5 border-l border-r border-border/70 px-2">
                <span className="text-[11px] text-muted-foreground font-medium">Opacity</span>
                <input
                  type="range"
                  min="0.05"
                  max="1"
                  step="0.05"
                  value={floor.overlay.opacity ?? 0.35}
                  onChange={(e) => updateOverlay({ opacity: parseFloat(e.target.value) })}
                  className="w-20 sm:w-28 h-1.5 accent-primary cursor-pointer"
                  title={`Opacity: ${Math.round((floor.overlay.opacity ?? 0.35) * 100)}%`}
                />
                <span className="font-mono text-[11px] font-semibold text-primary w-8 text-right">
                  {Math.round((floor.overlay.opacity ?? 0.35) * 100)}%
                </span>
              </div>

              {/* Quick opacity preset chips */}
              <div className="hidden sm:flex items-center gap-1">
                {[0.2, 0.35, 0.5, 0.8].map((val) => (
                  <button
                    key={val}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                      Math.abs((floor.overlay!.opacity ?? 0.35) - val) < 0.06
                        ? "bg-primary text-primary-foreground font-bold"
                        : "text-muted-foreground hover:bg-secondary"
                    }`}
                    onClick={() => updateOverlay({ opacity: val })}
                  >
                    {Math.round(val * 100)}%
                  </button>
                ))}
              </div>

              {/* Lock / Unlock Toggle */}
              <button
                className={`btn px-2 py-0.5 text-xs gap-1 ${
                  floor.overlay.locked !== false
                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400 font-medium"
                    : "border-amber-500/50 bg-amber-500/10 text-amber-300 font-medium"
                }`}
                onClick={() => {
                  const next = floor.overlay!.locked === false ? true : false;
                  updateOverlay({ locked: next });
                  if (next) setOverlayAdjustMode(false);
                  else setOverlayAdjustMode(true);
                  toast.info(next ? "Overlay locked — safe to trace outlines" : "Overlay unlocked — drag or resize handles");
                }}
                title={
                  floor.overlay.locked !== false
                    ? "Overlay is locked: clicks pass through so you can select and adjust outlines directly"
                    : "Overlay is unlocked: drag handles to move or resize the blueprint"
                }
              >
                {floor.overlay.locked !== false ? <Lock size={12} /> : <Unlock size={12} />}
                <span className="hidden md:inline">{floor.overlay.locked !== false ? "Locked (Safe to Trace)" : "Unlocked"}</span>
              </button>

              {/* Adjust Mode Toggle */}
              <button
                className={`btn px-2 py-0.5 text-xs gap-1 ${overlayAdjustMode ? "border-primary bg-primary/20 text-primary font-medium" : "text-muted-foreground"}`}
                onClick={() => {
                  if (overlayAdjustMode) {
                    setOverlayAdjustMode(false);
                    updateOverlay({ locked: true });
                    toast.info("Overlay locked — trace outlines freely");
                  } else {
                    setOverlayAdjustMode(true);
                    updateOverlay({ locked: false });
                    toast.info("Adjust mode: drag image to reposition, drag corner dots to resize");
                  }
                }}
                title={overlayAdjustMode ? "Finish adjusting and lock" : "Reposition or resize overlay image"}
              >
                <SlidersHorizontal size={12} />
                <span className="hidden md:inline">{overlayAdjustMode ? "Done Adjusting" : "Adjust Image"}</span>
              </button>

              {/* Fit to Outline */}
              <button
                className="btn btn-ghost px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground hidden lg:inline-flex"
                onClick={fitOverlayToOutline}
                title="Fit blueprint image to current building outline"
              >
                Fit to outline
              </button>

              {/* Calibrate Scale */}
              <button
                className="btn btn-ghost px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground hidden lg:inline-flex"
                onClick={() => {
                  setCalibrating({ step: "p1" });
                  toast.info("Click the first point of a known length on the blueprint.");
                }}
                title="Calibrate blueprint scale by clicking two points and entering real distance"
              >
                <Ruler size={12} /> Calibrate
              </button>

              {/* Replace & Delete */}
              <button
                className="btn btn-ghost px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => overlayFileRef.current?.click()}
                title="Replace blueprint image"
              >
                Replace
              </button>
              <button
                className="btn btn-ghost px-1.5 py-0.5 text-xs text-destructive hover:bg-destructive/10"
                onClick={removeOverlay}
                title="Remove overlay from this floor"
              >
                <Trash2 size={12} />
              </button>
            </div>
          )}

          {!showHelp && <button className="btn absolute left-3 top-3" onClick={() => setShowHelp(true)} title="Show tool tips"><Info size={14} /> Tips</button>}
          <div className="absolute bottom-3 right-3 flex flex-col gap-1">
            <button className="btn" onClick={() => zoomBy(1.3)}><ZoomIn size={14} /></button>
            <button className="btn" onClick={() => zoomBy(1 / 1.3)}><ZoomOut size={14} /></button>
            <button className="btn" onClick={() => fit(floorObjs)} title="Fit floor"><Maximize size={14} /></button>
          </div>
        </main>

        {/* Right Inspector Panel: static on lg screens, overlay drawer on mobile/tablet */}
        <aside
          className={`fixed inset-y-0 right-0 z-40 w-80 max-w-[85vw] bg-card min-h-0 shrink-0 overflow-y-auto overscroll-contain border-l border-border shadow-2xl transition-transform duration-200 lg:static lg:w-72 lg:translate-x-0 ${
            mobileInspectorOpen ? "translate-x-0" : "translate-x-full lg:translate-x-0"
          }`}
        >
          {/* Mobile close button */}
          <div className="flex items-center justify-between border-b border-border p-2.5 lg:hidden">
            <span className="font-semibold text-xs text-primary flex items-center gap-1.5">
              <SlidersHorizontal size={13} /> Properties & Objects
            </span>
            <button
              onClick={() => setMobileInspectorOpen(false)}
              className="btn btn-ghost px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
            >
              Close ✕
            </button>
          </div>

          {/* Floor Panel with Duplicate Floor Button */}
          <div className="space-y-3 border-b border-border p-4">
            <div className="flex items-center justify-between">
              <div className="label">Floor</div>
              <button className="btn btn-ghost text-xs px-2" onClick={duplicateFloor} title="Duplicate this floor (copy outline, corridors, stairs to start the next floor)">
                <Copy size={12} /> Duplicate floor
              </button>
            </div>
            {floor && (
              <div className="grid grid-cols-[1fr_4rem] gap-2">
                <input className="field" value={floor.name} onChange={(e) => commit((d) => ({ ...d, floors: d.floors.map((f) => (f.id === floorId ? { ...f, name: e.target.value } : f)) }), false)} />
                <input className="field" type="number" title="Level" value={floor.level} onChange={(e) => commit((d) => ({ ...d, floors: d.floors.map((f) => (f.id === floorId ? { ...f, level: Number(e.target.value) } : f)) }), false)} />
              </div>
            )}
            <button className="btn w-full justify-center text-xs" onClick={duplicateFloor} title="Duplicate this floor and its layout">
              <Copy size={13} /> Duplicate this floor
            </button>
            <details className="rounded border border-border p-2">
              <summary className="cursor-pointer text-xs text-muted-foreground">Rotate / resize whole layout</summary>
              <div className="mt-2 space-y-3">
                <div><div className="mb-1 text-xs">This floor only</div>
                  <TransformControls onRotate={(deg) => floorTransform((o, cx, cy) => rotateObj(o, deg, cx, cy))} onScale={(f) => floorTransform((o, cx, cy) => scaleObj(o, f, cx, cy))} /></div>
                {doc.floors.length > 1 && <div><div className="mb-1 text-xs">All floors together (keeps stairs and lifts lined up)</div>
                  <TransformControls onRotate={(deg) => allTransform((o, cx, cy) => rotateObj(o, deg, cx, cy))} onScale={(f) => allTransform((o, cx, cy) => scaleObj(o, f, cx, cy))} /></div>}
              </div>
            </details>

            {/* Blueprint Image Overlay Card */}
            <div className="rounded border border-border/80 bg-secondary/20 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
                  <ImageIcon size={13} /> Blueprint Overlay
                </span>
                {floor?.overlay && (
                  <div className="flex items-center gap-1">
                    <button
                      className={`btn btn-ghost px-1 py-0.5 text-xs ${floor.overlay?.visible === false ? "text-muted-foreground opacity-50" : "text-foreground"}`}
                      onClick={() => updateOverlay({ visible: floor.overlay?.visible === false ? true : false })}
                      title={floor.overlay?.visible === false ? "Show overlay" : "Hide overlay"}
                    >
                      {floor.overlay?.visible === false ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                    <button
                      className={`btn btn-ghost px-1 py-0.5 text-xs ${floor.overlay?.locked !== false ? "text-emerald-400" : "text-amber-300"}`}
                      onClick={() => {
                        const next = floor.overlay?.locked === false ? true : false;
                        updateOverlay({ locked: next });
                        setOverlayAdjustMode(!next);
                      }}
                      title={floor.overlay?.locked !== false ? "Locked (safe to trace outlines)" : "Unlocked (editable)"}
                    >
                      {floor.overlay?.locked !== false ? <Lock size={12} /> : <Unlock size={12} />}
                    </button>
                  </div>
                )}
              </div>

              {!floor?.overlay ? (
                <div className="space-y-1.5 text-xs">
                  <p className="text-[11px] text-muted-foreground leading-normal">
                    Overlay a CAD blueprint or floor plan image to trace and adjust outlines with low opacity.
                  </p>
                  <button
                    className="btn w-full justify-center text-xs gap-1.5 py-1.5"
                    onClick={() => overlayFileRef.current?.click()}
                  >
                    <Upload size={13} /> Upload blueprint image
                  </button>
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  {/* Opacity slider with live value */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted-foreground">Opacity</span>
                      <span className="font-mono text-primary font-semibold">
                        {Math.round((floor.overlay.opacity ?? 0.35) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.05"
                      max="1"
                      step="0.05"
                      value={floor.overlay.opacity ?? 0.35}
                      onChange={(e) => updateOverlay({ opacity: parseFloat(e.target.value) })}
                      className="w-full h-1.5 accent-primary cursor-pointer"
                    />
                    <div className="grid grid-cols-4 gap-1 pt-0.5">
                      {[0.15, 0.35, 0.55, 0.85].map((val) => (
                        <button
                          key={val}
                          className={`rounded py-0.5 text-[10px] font-mono border border-border ${
                            Math.abs((floor.overlay!.opacity ?? 0.35) - val) < 0.08
                              ? "bg-primary text-primary-foreground font-bold"
                              : "text-muted-foreground hover:bg-secondary"
                          }`}
                          onClick={() => updateOverlay({ opacity: val })}
                        >
                          {Math.round(val * 100)}%
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Lock / Adjust status note */}
                  <div className="rounded bg-background/60 p-1.5 text-[11px] text-muted-foreground leading-tight">
                    {floor.overlay.locked !== false
                      ? "🔒 Locked: non-blocking reference — you can click, draw and adjust outlines directly on top."
                      : "🔓 Unlocked: drag the image or corner dots on the canvas to align and scale."}
                  </div>

                  {/* Numeric dimensions */}
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-muted-foreground font-mono">Width (m)</span>
                      <input
                        type="number"
                        step={0.5}
                        className="field font-mono text-xs py-0.5"
                        value={floor.overlay.w}
                        onChange={(e) => {
                          const val = Math.max(1, parseFloat(e.target.value) || 1);
                          if (overlayAspectLock && floor.overlay!.w > 0) {
                            const ratio = floor.overlay!.h / floor.overlay!.w;
                            updateOverlay({ w: val, h: +(val * ratio).toFixed(2) });
                          } else {
                            updateOverlay({ w: val });
                          }
                        }}
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-muted-foreground font-mono">Height (m)</span>
                      <input
                        type="number"
                        step={0.5}
                        className="field font-mono text-xs py-0.5"
                        value={floor.overlay.h}
                        onChange={(e) => {
                          const val = Math.max(1, parseFloat(e.target.value) || 1);
                          if (overlayAspectLock && floor.overlay!.h > 0) {
                            const ratio = floor.overlay!.w / floor.overlay!.h;
                            updateOverlay({ h: val, w: +(val * ratio).toFixed(2) });
                          } else {
                            updateOverlay({ h: val });
                          }
                        }}
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-1">
                    <label className="flex items-center gap-1.5 cursor-pointer text-muted-foreground hover:text-foreground">
                      <input
                        type="checkbox"
                        checked={overlayAspectLock}
                        onChange={(e) => setOverlayAspectLock(e.target.checked)}
                        className="rounded accent-primary"
                      />
                      Lock aspect ratio
                    </label>
                    <button
                      className="text-xs text-primary hover:underline"
                      onClick={fitOverlayToOutline}
                      title="Fit overlay bounds to building outline"
                    >
                      Fit to outline
                    </button>
                  </div>

                  {/* Action buttons */}
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      className="btn text-xs justify-center py-1 gap-1"
                      onClick={() => {
                        setCalibrating({ step: "p1" });
                        toast.info("Click two points on the blueprint to calibrate real-world distance.");
                      }}
                      title="Calibrate scale using 2 known points"
                    >
                      <Ruler size={12} /> Calibrate
                    </button>
                    <button
                      className="btn text-xs justify-center py-1 gap-1"
                      onClick={() => overlayFileRef.current?.click()}
                      title="Replace image"
                    >
                      <Upload size={12} /> Replace
                    </button>
                  </div>

                  <button
                    className="btn btn-ghost w-full justify-center text-xs text-destructive hover:bg-destructive/10 py-1"
                    onClick={removeOverlay}
                  >
                    <Trash2 size={12} /> Remove overlay
                  </button>
                </div>
              )}
            </div>

            {doc.floors.length > 1 && <button className="text-xs text-destructive hover:underline" onClick={deleteFloor}>Delete this floor</button>}
          </div>

          {/* Multi-Selection Panel */}
          {selectedObjs.length > 1 ? (
            <div className="space-y-3 border-b border-border p-4">
              <div className="flex items-center justify-between">
                <div className="label text-primary">{selectedObjs.length} objects selected</div>
                <div className="flex gap-1">
                  <button className="btn btn-ghost px-2" onClick={duplicateSel} title="Duplicate (Ctrl+D)"><Copy size={14} /></button>
                  <button className="btn btn-ghost px-2 text-destructive" onClick={deleteSel} title="Delete (Del)"><Trash2 size={14} /></button>
                </div>
              </div>
              <div className="text-xs text-muted-foreground">
                Selected: {Array.from(new Set(selectedObjs.map((o) => TYPE_LABEL[o.type]))).join(", ")}
              </div>
              {matchRooms.length>1 && reference && <div className="space-y-2">
                <label className="block text-xs">Match dimensions to
                  <select className="input w-full" value={reference.id} onChange={e=>setReferenceId(e.target.value)}>
                    {matchRooms.map(o=><option key={o.id} value={o.id}>{o.name || TYPE_LABEL[o.type]} ({o.w} &times; {o.h} m)</option>)}
                  </select>
                </label>
                <button className="btn" onClick={()=>{
                  const targets=new Set(matchRooms.filter(o=>o.id!==reference.id).map(o=>o.id));
                  commit(d=>({...d,objects:d.objects.map(o=>targets.has(o.id) ? transformObj(o,o.x,o.y,reference.w,reference.h) : o)}));
                }}>Match width and depth</button>
              </div>}
              {mergeableAreas.length >= 2 && (
                <button
                  className="btn btn-primary w-full text-xs justify-center"
                  onClick={() => {
                    const merged = mergeAreas(mergeableAreas);
                    if (!merged) {
                      toast.info("Blocks must touch or overlap to merge into one shape.");
                      return;
                    }
                    const ids = new Set(mergeableAreas.map(a => a.id));
                    commit(d => ({
                      ...d,
                      objects: [...d.objects.filter(o => !ids.has(o.id)), merged],
                    }));
                    setSelectedIds([merged.id]);
                    setResizeMode("polygon");
                    toast.success(`Merged ${mergeableAreas.length} ${TYPE_LABEL[merged.type]} blocks.`);
                  }}
                >
                  Merge selected {TYPE_LABEL[mergeableAreas[0].type]} blocks
                </button>
              )}
              {selectedWalls.length >= 2 && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <button
                    className="btn w-full text-xs justify-center"
                    onClick={() => {
                      const ids = new Set(selectedWalls.map(w => w.id));
                      const merged = joinWalls(selectedWalls);
                      commit(d => ({
                        ...d,
                        objects: [...d.objects.filter(o => !ids.has(o.id)), ...merged],
                      }));
                      setSelectedIds(merged.map(m => m.id));
                      toast.success(`Joined into ${merged.length} wall${merged.length === 1 ? "" : "s"}.`);
                    }}
                  >
                    Join selected walls
                  </button>
                  <div className="space-y-1.5">
                    <span className="text-xs text-muted-foreground font-medium block">Create named area from walls</span>
                    <select className="input w-full text-xs" value={wallRoomType} onChange={e => setWallRoomType(e.target.value as ObjType)}>
                      {(["room", "lab", "restroom", "lobby", "corridor", "entrance"] as ObjType[]).map(t => (
                        <option key={t} value={t}>{TYPE_LABEL[t]}</option>
                      ))}
                    </select>
                    <input
                      className="input w-full text-xs"
                      placeholder="Name (e.g. Room 101, Physics Lab)"
                      value={wallRoomName}
                      onChange={e => setWallRoomName(e.target.value)}
                    />
                    <button
                      className="btn btn-primary w-full text-xs justify-center"
                      onClick={() => {
                        const fp = footprintFromWalls(selectedWalls);
                        const created = { ...newObj(wallRoomType, fp), name: wallRoomName.trim() || TYPE_LABEL[wallRoomType] };
                        commit(d => ({ ...d, objects: [...d.objects, created] }));
                        setSelectedIds([created.id]);
                        setWallRoomName("");
                        toast.success(`Created ${created.name}`);
                      }}
                    >
                      Create {TYPE_LABEL[wallRoomType]} from walls
                    </button>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button className="btn text-xs justify-center" onClick={copySel} title="Copy selected (Ctrl+C)">
                  <Copy size={13} /> Copy (Ctrl+C)
                </button>
                <button className="btn text-xs justify-center" onClick={duplicateSel} title="Duplicate selected (Ctrl+D)">
                  <Copy size={13} /> Duplicate (Ctrl+D)
                </button>
              </div>
              <div className="space-y-2 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground font-medium flex items-center gap-1.5">
                    <Palette size={13} /> Color selected items
                  </span>
                  <button
                    className="text-[11px] text-muted-foreground hover:text-foreground underline"
                    onClick={() => {
                      commit((d) => ({
                        ...d,
                        objects: d.objects.map((o) => (selectedIds.includes(o.id) ? { ...o, color: undefined } : o)),
                      }));
                      toast.success(`Reset color for ${selectedIds.length} objects`);
                    }}
                  >
                    Reset
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {COLOR_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      className="h-5 w-5 rounded border border-border transition-transform hover:scale-110"
                      style={{ background: p.value || "var(--secondary)" }}
                      title={p.label}
                      onClick={() => {
                        commit((d) => ({
                          ...d,
                          objects: d.objects.map((o) => (selectedIds.includes(o.id) ? { ...o, color: p.value || undefined } : o)),
                        }));
                        toast.success(`Applied ${p.label} to ${selectedIds.length} objects`);
                      }}
                    >
                      {!p.value && <span className="text-[10px] text-muted-foreground">∅</span>}
                    </button>
                  ))}
                  <label className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border border-dashed border-border bg-secondary hover:border-primary" title="Pick custom color">
                    <input
                      type="color"
                      className="sr-only"
                      onChange={(e) => {
                        const val = e.target.value;
                        commit((d) => ({
                          ...d,
                          objects: d.objects.map((o) => (selectedIds.includes(o.id) ? { ...o, color: val } : o)),
                        }));
                      }}
                    />
                    <Plus size={11} className="text-muted-foreground" />
                  </label>
                </div>
              </div>
              <div className="flex gap-2">
                <button className="btn text-xs flex-1 justify-center text-destructive" onClick={deleteSel}>
                  <Trash2 size={13} /> Delete all ({selectedObjs.length})
                </button>
                <button className="btn text-xs px-2" onClick={() => setSelectedIds([])}>
                  Deselect
                </button>
              </div>
            </div>
          ) : selected ? (
            /* Single Selected Object Panel */
            <div className="space-y-3 border-b border-border p-4">
              <div className="flex items-center justify-between">
                <div className="label">{TYPE_LABEL[selected.type]}</div>
                <div className="flex gap-1">
                  <button className="btn btn-ghost px-2" onClick={copySel} title="Copy (Ctrl+C)"><Copy size={14} /></button>
                  <button className="btn btn-ghost px-2" onClick={duplicateSel} title="Duplicate (Ctrl+D)"><Copy size={14} /></button>
                  <button className="btn btn-ghost px-2 text-destructive" onClick={deleteSel} title="Delete"><Trash2 size={14} /></button>
                </div>
              </div>
              {selected.type === "outline" && (
                <div className="flex items-center justify-between rounded border border-border p-2 text-xs">
                  <span className="text-muted-foreground">{outlineLocked ? "Outline is locked" : "Outline is unlocked"}</span>
                  <button className="btn px-2 py-0.5 text-xs" onClick={() => setOutlineLocked(!outlineLocked)}>
                    {outlineLocked ? <Unlock size={12} /> : <Lock size={12} />}
                    {outlineLocked ? "Unlock" : "Lock"}
                  </button>
                </div>
              )}
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Name</span>
                <input className="field" value={selected.name} onFocus={snapshot} onChange={(e) => updateObj(selected.id, { name: e.target.value }, false)} /></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Type</span>
                <select className="field" value={selected.type} onChange={(e) => updateObj(selected.id, { type: e.target.value as ObjType })}>
                  {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Category</span>
                <input className="field" placeholder="e.g. Classroom, Lab, Office" value={selected.category ?? ""} onFocus={snapshot} onChange={(e) => updateObj(selected.id, { category: e.target.value }, false)} /></label>

              {/* Restroom Gender / Designation buttons */}
              {selected.type === "restroom" && (
                <div className="space-y-1.5 rounded border border-border bg-secondary/30 p-2.5">
                  <div className="text-xs font-semibold text-primary flex items-center gap-1.5">
                    <Bath size={13} /> Restroom Designation
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      className={`btn text-xs justify-start gap-1.5 py-1 ${
                        selected.gender === "boys" || /boy|men/i.test(selected.category ?? "") ? "border-blue-500 bg-blue-500/20 text-blue-300 font-medium" : ""
                      }`}
                      onClick={() => {
                        snapshot();
                        updateObj(selected.id, {
                          gender: "boys",
                          category: "Boys Restroom",
                          name: selected.name.startsWith("Restroom") ? "Boys Restroom" : selected.name,
                          color: selected.color || "#1e3a8a",
                        });
                        toast.success("Marked as Boys Restroom (🚹)");
                      }}
                    >
                      <span>🚹</span> Boys
                    </button>
                    <button
                      className={`btn text-xs justify-start gap-1.5 py-1 ${
                        selected.gender === "girls" || /girl|women/i.test(selected.category ?? "") ? "border-pink-500 bg-pink-500/20 text-pink-300 font-medium" : ""
                      }`}
                      onClick={() => {
                        snapshot();
                        updateObj(selected.id, {
                          gender: "girls",
                          category: "Girls Restroom",
                          name: selected.name.startsWith("Restroom") ? "Girls Restroom" : selected.name,
                          color: selected.color || "#831843",
                        });
                        toast.success("Marked as Girls Restroom (🚺)");
                      }}
                    >
                      <span>🚺</span> Girls
                    </button>
                    <button
                      className={`btn text-xs justify-start gap-1.5 py-1 ${
                        selected.gender === "unisex" || /unisex/i.test(selected.category ?? "") ? "border-purple-500 bg-purple-500/20 text-purple-300 font-medium" : ""
                      }`}
                      onClick={() => {
                        snapshot();
                        updateObj(selected.id, {
                          gender: "unisex",
                          category: "Unisex Restroom",
                          name: selected.name.startsWith("Restroom") ? "Unisex Restroom" : selected.name,
                        });
                        toast.success("Marked as Unisex Restroom (🚻)");
                      }}
                    >
                      <span>🚻</span> Unisex
                    </button>
                    <button
                      className={`btn text-xs justify-start gap-1.5 py-1 ${
                        selected.gender === "accessible" || /accessible/i.test(selected.category ?? "") ? "border-emerald-500 bg-emerald-500/20 text-emerald-300 font-medium" : ""
                      }`}
                      onClick={() => {
                        snapshot();
                        updateObj(selected.id, {
                          gender: "accessible",
                          category: "Accessible Restroom",
                          name: selected.name.startsWith("Restroom") ? "Accessible Restroom" : selected.name,
                        });
                        toast.success("Marked as Accessible Restroom (♿)");
                      }}
                    >
                      <span>♿</span> Accessible
                    </button>
                  </div>
                </div>
              )}

              {/* Quick Door Connection for Rooms, Labs, Restrooms */}
              {["room", "lab", "restroom", "lobby"].includes(selected.type) && (
                <div className="space-y-1.5 rounded border border-border bg-secondary/30 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
                      <DoorOpen size={13} /> Add Preset Door (1m)
                    </span>
                    <button
                      className="btn btn-ghost px-2 py-0.5 text-xs text-primary"
                      onClick={() => createPresetDoor(selected, undefined, "auto")}
                      title="Auto-detects the adjacent corridor wall and places a standard visible door"
                    >
                      <Plus size={12} /> Auto
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1 text-[11px]">
                    {(["left", "right", "top", "bottom"] as const).map((side) => (
                      <button
                        key={side}
                        className="btn px-1 py-1 justify-center capitalize text-[10px]"
                        onClick={() => createPresetDoor(selected, undefined, side)}
                        title={`Place door on ${side} edge`}
                      >
                        {side}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Color Customization */}
              <div className="space-y-2 rounded border border-border p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Palette size={13} /> Color & Tint
                  </span>
                  {selected.color && (
                    <button
                      className="text-[11px] text-muted-foreground hover:text-foreground underline"
                      onClick={() => updateObj(selected.id, { color: undefined })}
                    >
                      Reset default
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {COLOR_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      className={`h-5 w-5 rounded border transition-transform hover:scale-110 ${
                        (selected.color ?? "") === p.value ? "ring-2 ring-primary ring-offset-1 ring-offset-background" : "border-border"
                      }`}
                      style={{ background: p.value || "var(--secondary)" }}
                      title={p.label}
                      onClick={() => updateObj(selected.id, { color: p.value || undefined })}
                    >
                      {!p.value && <span className="text-[10px] text-muted-foreground">∅</span>}
                    </button>
                  ))}
                  <label className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border border-dashed border-border bg-secondary hover:border-primary" title="Pick custom color">
                    <input
                      type="color"
                      className="sr-only"
                      value={selected.color?.startsWith("#") ? selected.color : "#3b82f6"}
                      onChange={(e) => updateObj(selected.id, { color: e.target.value })}
                    />
                    <Plus size={11} className="text-muted-foreground" />
                  </label>
                </div>
                {selected.color && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <div className="h-3.5 w-3.5 rounded border border-border" style={{ background: selected.color }} />
                    <span className="font-mono text-[11px] text-muted-foreground">{selected.color}</span>
                  </div>
                )}
              </div>

              {selected.type === "entrance" && <fieldset className="space-y-2 rounded border p-2">
                <legend>Campus entrance</legend>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={selected.facade?.enabled ?? (/main entrance/i.test(selected.name) && (selected.points?.length ?? 0) >= 3)}
                    onChange={(e) => updateObj(selected.id, { facade: { ...selected.facade, enabled: e.target.checked } })} />
                  Glass frontage and reception
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={selected.facade?.receptionFlip ?? false}
                    onChange={(e) => updateObj(selected.id, { facade: {
                      ...selected.facade, enabled: selected.facade?.enabled ?? true, receptionFlip: e.target.checked,
                    } })} />
                  Flip reception direction
                </label>
                <label className="block text-xs">Frontage edge
                  <select className="field" value={selected.facade?.edge ?? ""} onChange={(e) =>
                    updateObj(selected.id, { facade: { ...selected.facade, enabled: true, edge: e.target.value === "" ? undefined : Number(e.target.value) } })}>
                    <option value="">Automatic (prefer diagonal)</option>
                    {entranceFootprint(selected).map((_, index) => <option key={index} value={index}>Edge {index + 1}</option>)}
                  </select>
                </label>
                <label className="block text-xs">Outward curve (m)
                  <input className="field" type="number" min="0" step="0.1" value={selected.facade?.bow ?? ""}
                    placeholder="Automatic" onChange={(e) => updateObj(selected.id, {
                      facade: { ...selected.facade, enabled: true, bow: e.target.valueAsNumber >= 0 ? e.target.valueAsNumber : undefined },
                    })} />
                </label>
                <label className="block text-xs">Frontage height (m)
                  <input className="field" type="number" min="3.3" max="24" step="0.1" defaultValue={selected.facade?.height ?? ""} key={selected.id}
                    placeholder={(Math.max(3, doc.floors.length) * 3.3).toFixed(1)} onBlur={(e) => {
                      if (!e.target.value || (e.target.valueAsNumber >= 3.3 && e.target.valueAsNumber <= 24)) updateObj(selected.id, {
                        facade: { ...selected.facade, enabled: true, height: e.target.valueAsNumber || undefined },
                      });
                    }} />
                </label>
              </fieldset>}
              {fixture && <fieldset className="space-y-2 rounded border p-2">
                <legend>Opening inspector</legend>
                <label className="block text-xs">Host wall
                  <select className="field" value={hostEdge?.id ?? ""} onChange={(e) => {
                    const edge = wallEdges.find((item) => item.id === e.target.value);
                    if (edge) updateObj(fixture.id, attachFixture(fixture, edge, fixtureWidth));
                  }}>
                    <option value="" disabled>Choose a wall to reattach</option>
                    {wallEdges.map((edge) => <option key={edge.id} value={edge.id}>{edge.owner} ? edge {Number(edge.id.split(":").at(-1)) + 1}</option>)}
                  </select>
                </label>
                {hostEdge && <button className="btn" onClick={() => updateObj(fixture.id, attachFixture(fixture, hostEdge, fixtureWidth))}>Reattach to host</button>}
                <label className="block text-xs">Opening width (m)
                  <input key={`${fixture.id}:${fixtureWidth}`} className="field" type="number" min="0.2" step="0.05" defaultValue={+fixtureWidth.toFixed(2)}
                    disabled={!hostEdge} onBlur={(e) => {
                      if (hostEdge && e.target.valueAsNumber > 0 && Math.abs(e.target.valueAsNumber - fixtureWidth) > 0.005) updateObj(fixture.id, attachFixture(fixture, hostEdge, e.target.valueAsNumber));
                    }} />
                </label>
                <label className="block text-xs">Opening height (m)
                  <input className="field" type="number" min="0.2" max="6" step="0.05" value={fixture.blockHeight ?? (fixture.type === "door" ? 2.1 : 1.1)}
                    onChange={(e) => { if (e.target.valueAsNumber > 0) updateObj(fixture.id, { blockHeight: e.target.valueAsNumber }); }} />
                </label>
                {fixture.type === "door" ? <label className="block text-xs">Door swing
                  <select className="field" value={fixture.doorSwing ?? "in"} onChange={(e) => updateObj(fixture.id, { doorSwing: e.target.value as MapObject["doorSwing"] })}>
                    <option value="in">Inward</option><option value="out">Outward</option><option value="closed">Closed</option>
                  </select>
                </label> : <label className="block text-xs">Window sill (m)
                  <input className="field" type="number" min="0" step="0.05" value={fixture.windowSill ?? 0.95}
                    onChange={(e) => { if (e.target.valueAsNumber >= 0) updateObj(fixture.id, { windowSill: e.target.valueAsNumber }); }} />
                </label>}
              </fieldset>}
              {selected.type === "building" && (
                <label className="block space-y-1">
                  <span className="text-xs text-muted-foreground">3D Height (m)</span>
                  <input
                    className="field font-mono"
                    type="number"
                    min={1}
                    max={60}
                    step={0.5}
                    value={selected.blockHeight ?? 7.5}
                    onChange={(e) => {
                      if (e.target.valueAsNumber >= 1) updateObj(selected.id, { blockHeight: e.target.valueAsNumber });
                    }}
                  />
                </label>
              )}
              {selected.type === "tree" && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    className={`btn justify-center text-xs py-1 ${selected.category !== "palm" ? "border-primary bg-primary/20 font-medium" : ""}`}
                    onClick={() => updateObj(selected.id, { category: "leafy", name: /palm/i.test(selected.name) ? "Tree" : selected.name })}
                  >Leafy tree</button>
                  <button
                    className={`btn justify-center text-xs py-1 ${selected.category === "palm" ? "border-primary bg-primary/20 font-medium" : ""}`}
                    onClick={() => updateObj(selected.id, { category: "palm", name: selected.name === "Tree" ? "Palm Tree" : selected.name })}
                  >Palm tree</button>
                </div>
              )}
              {selected.type === "grounds" && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    className={`btn justify-center text-xs py-1 ${selected.category !== "playground" ? "border-primary bg-primary/20 font-medium" : ""}`}
                    onClick={() => updateObj(selected.id, { category: "lawn", color: selected.color === "#d8b66f" ? "#38693b" : selected.color })}
                  >Lawn / garden</button>
                  <button
                    className={`btn justify-center text-xs py-1 ${selected.category === "playground" ? "border-primary bg-primary/20 font-medium" : ""}`}
                    onClick={() => updateObj(selected.id, { category: "playground", color: selected.color === "#38693b" ? "#d8b66f" : selected.color })}
                  >Play ground</button>
                </div>
              )}
              {selected.type === "stairs" && <fieldset className="space-y-2 rounded border p-2">
                <legend>Stair geometry</legend>
                <label className="block text-xs">Ascending direction
                  <select className="field" value={selected.stairDirection ?? ""} onChange={(e) => updateObj(selected.id, { stairDirection: (e.target.value || undefined) as MapObject["stairDirection"] })}>
                    <option value="">Automatic</option><option value="north">North ?</option><option value="east">East ?</option>
                    <option value="south">South ?</option><option value="west">West ?</option>
                  </select>
                </label>
                <label className="block text-xs">Rise (m)
                  <input className="field" type="number" min="0.15" max="12" step="0.05" value={selected.blockHeight ?? 3}
                    onChange={(e) => { if (e.target.valueAsNumber >= 0.15) updateObj(selected.id, { blockHeight: e.target.valueAsNumber }); }} />
                </label>
                <label className="block text-xs">Top landing depth (m)
                  <input className="field" type="number" min="0" step="0.05" value={selected.stairLanding ?? 0}
                    onChange={(e) => { if (e.target.valueAsNumber >= 0) updateObj(selected.id, { stairLanding: e.target.valueAsNumber }); }} />
                </label>
                {linkedDestinations(selected, doc.objects).map((destination) => <button key={destination.id} className="btn"
                  onClick={() => { showRouteFloor(destination.floorId); setSelectedIds([destination.id]); }}>
                  Preview {doc.floors.find((f) => f.id === destination.floorId)?.name}
                </button>)}
              </fieldset>}
              {CONNECTORS.includes(selected.type) && (<>
                <label className="block text-xs">Link to another floor
                  <select className="field" value="" onChange={(e) => {
                    const target = doc.objects.find((o) => o.id === e.target.value);
                    if (!target) return;
                    const connector = target.connector || selected.connector || uid();
                    commit((d) => ({ ...d, objects: d.objects.map((o) =>
                      o.id === selected.id || o.id === target.id ? { ...o, connector } : o) }));
                  }}>
                    <option value="">Choose matching connector</option>
                    {doc.objects.filter((o) => o.floorId !== floorId && o.type === selected.type && !isLocked(o)).map((o) =>
                      <option key={o.id} value={o.id}>{doc.floors.find((f) => f.id === o.floorId)?.name} / {o.name || TYPE_LABEL[o.type]}</option>)}
                  </select>
                  {(!selected.connector || !doc.objects.some((o) => o.floorId !== floorId && o.type === selected.type && o.connector === selected.connector)) &&
                    <span className="block text-amber-500">Missing matching connector on another floor</span>}
                </label>
                <label className="block space-y-1"><span className="text-xs text-muted-foreground">Link ID — same ID on each floor connects them</span>
                  <input className="field font-mono" value={selected.connector ?? ""} onFocus={snapshot} onChange={(e) => updateObj(selected.id, { connector: e.target.value }, false)} /></label>
              </>)}
              {/* Resize Mode: Normal 8-handle box vs Polygon points */}
              {!POINTLIKE.includes(selected.type) && selected.type !== "wall" && (
                <div className="space-y-2 rounded border border-border bg-secondary/30 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
                      <Square size={13} /> Resize Mode
                    </span>
                    {selected.points && selected.points.length > 0 && selected.type !== "outline" && (
                      <button
                        className="text-[11px] text-amber-400 hover:text-amber-300 hover:underline"
                        onClick={() => {
                          snapshot();
                          const bbox = bboxOf(selected.points!);
                          updateObj(selected.id, {
                            points: undefined,
                            x: snapVal(bbox.x),
                            y: snapVal(bbox.y),
                            w: Math.max(0.5, snapVal(bbox.w)),
                            h: Math.max(0.5, snapVal(bbox.h)),
                          });
                          setResizeMode("box");
                          toast.success("Converted to clean normal rectangle");
                        }}
                        title="Remove polygon slant/points and flatten to normal rectangle"
                      >
                        Reset to rectangle
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      className={`btn text-xs justify-center py-1 gap-1.5 ${
                        resizeMode === "box" ? "border-primary bg-primary/20 text-primary font-medium" : "text-muted-foreground"
                      }`}
                      onClick={() => setResizeMode("box")}
                      title="Normal 8-handle box resize (clean, no polygon vertex dots)"
                    >
                      <Square size={12} /> Normal Box
                    </button>
                    <button
                      className={`btn text-xs justify-center py-1 gap-1.5 ${
                        resizeMode === "polygon" ? "border-primary bg-primary/20 text-primary font-medium" : "text-muted-foreground"
                      }`}
                      onClick={() => {
                        setResizeMode("polygon");
                        if (!selected.points) {
                          const pts = cornersOf(selected).map((p) => [...p] as [number, number]);
                          updateObj(selected.id, { points: pts });
                        }
                      }}
                      title="Edit individual polygon corner points"
                    >
                      <Pentagon size={12} /> Polygon Points
                    </button>
                  </div>
                  <div className="text-[11px] text-muted-foreground leading-tight">
                    {resizeMode === "box"
                      ? "Normal mode: drag the 8 box handles to stretch width/height cleanly."
                      : "Polygon mode: drag corner dots or midpoints to shape custom angles."}
                  </div>
                </div>
              )}

              <TransformControls onRotate={rotateSel} onScale={scaleSel} />
              <div className="grid grid-cols-4 gap-2">
                {(["x", "y", "w", "h"] as const).map((k) => (
                  <label key={k} className="space-y-1"><span className="font-mono text-xs text-muted-foreground">{k}</span>
                    <input className="field font-mono" type="number" step={0.5} value={selected[k]} onFocus={snapshot} onChange={(e) => {
                      const v = Number(e.target.value); const n = { x: selected.x, y: selected.y, w: selected.w, h: selected.h, [k]: k === "w" || k === "h" ? Math.max(0.5, v) : v };
                      commit((d) => ({ ...d, objects: d.objects.map((o) => (o.id === selected.id ? transformObj(selected, n.x, n.y, n.w, n.h) : o)) }), false);
                    }} /></label>
                ))}
              </div>
            </div>
          ) : (
            <div className="border-b border-border p-4 text-xs leading-relaxed text-muted-foreground">
              Pick a tool on the left and drag on the grid to draw. Drag empty space to box-select, Shift+click for multi-select, Ctrl+C/V to copy/paste.
            </div>
          )}

          {/* Objects List on this Floor */}
          <div className="p-4">
            <div className="label mb-2">Objects on this floor</div>
            <input className="field mb-2" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <div className="space-y-0.5">
              {list.map((o) => {
                const isItemSel = selectedIdSet.has(o.id);
                return (
                  <button
                    key={o.id}
                    onClick={(e) => {
                      if (e.shiftKey) {
                        setSelectedIds((prev) =>
                          prev.includes(o.id) ? prev.filter((id) => id !== o.id) : [...prev, o.id]
                        );
                      } else {
                        setSelectedIds([o.id]);
                      }
                    }}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-sm hover:bg-accent"
                    style={isItemSel ? { background: "var(--accent)", color: "var(--primary)" } : undefined}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      {isItemSel && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                      {o.name || <em className="text-muted-foreground">unnamed</em>}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground flex items-center gap-1">
                      {o.type === "outline" && outlineLocked && <Lock size={10} className="text-amber-400" />}
                      {o.type}
                    </span>
                  </button>
                );
              })}
            </div>
            {issues.length > 0 && (
              <div className="mt-3 rounded border border-border p-2 text-xs text-muted-foreground">
                <div className="label mb-1 text-primary">Checks</div>
                {issues.map((i) => <div key={i}>• {i}</div>)}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
