import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Camera, ChevronLeft, ChevronRight, CornerUpLeft, CornerUpRight, Footprints, Layers, LocateFixed, MapPin, Maximize, Navigation, Search, Share2, Volume2, VolumeX, X, ZoomIn, ZoomOut, Accessibility, PencilRuler } from "lucide-react";
import { toast } from "sonner";
import { GridPattern, ObjectShape, sortForRender } from "@/components/map/shapes";
import { CampusGrounds2D } from "@/components/map/CampusGrounds2D";
import { useViewport } from "@/components/map/viewport";
import { loadPublished } from "@/lib/map/store";
import { buildGraph, pointsToSmoothPath, type Graph } from "@/lib/map/pathfind";
import { buildShareUrl, buildTurnByTurnSteps, findNearestFacility, parseRouteParams } from "@/lib/map/student-nav";
import { useRoutePreview } from "@/lib/map/use-route-preview";
import { SEARCHABLE, SITE_TYPES, type MapDoc, type MapObject } from "@/lib/map/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "SVIT NAV — Find any room on campus" },
      { name: "description", content: "Search rooms, labs and facilities at Sai Vidya Institute of Technology and get indoor walking directions across floors." },
      { property: "og:title", content: "SVIT NAV — Find any room on campus" },
      { property: "og:description", content: "Indoor walking directions for Sai Vidya Institute of Technology, Bengaluru." },
    ],
  }),
  component: MapPage,
});

function PlacePicker({ label, value, places, floors, floorName, onPick, icon, currentFloorId }: {
  label: string; value: MapObject | null; places: MapObject[]; floors: { id: string; name: string; level: number }[];
  floorName: (id: string) => string; onPick: (o: MapObject | null) => void; icon: React.ReactNode; currentFloorId?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const grouped = useMemo(() => {
    const s = q.toLowerCase().trim();
    let list = places;

    // Quick category filters
    if (typeFilter === "room") list = list.filter((p) => p.type === "room");
    else if (typeFilter === "lab") list = list.filter((p) => p.type === "lab");
    else if (typeFilter === "restroom") list = list.filter((p) => p.type === "restroom");
    else if (typeFilter === "entrance") list = list.filter((p) => p.type === "entrance" || p.type === "poi");

    if (s) {
      list = list.filter((p) => {
        const n = p.name.toLowerCase();
        const c = (p.category ?? "").toLowerCase();
        const t = p.type.toLowerCase();
        const g = (p.gender ?? "").toLowerCase();
        if (n.includes(s) || c.includes(s) || t.includes(s) || g.includes(s)) return true;
        if (s === "girls" || s === "girl" || s === "women" || s === "ladies") {
          return p.type === "restroom" && (g === "girls" || /girl|women|ladies/i.test(n) || /girl|women|ladies/i.test(c));
        }
        if (s === "boys" || s === "boy" || s === "men" || s === "gents") {
          return p.type === "restroom" && (g === "boys" || /boy|men|gents/i.test(n) || /boy|men|gents/i.test(c));
        }
        if (s === "washroom" || s === "toilet" || s === "restroom") {
          return p.type === "restroom" || /restroom|washroom|toilet/i.test(n);
        }
        if (s === "lab" || s === "laboratory") {
          return p.type === "lab" || /lab/i.test(n) || /lab/i.test(c);
        }
        return false;
      });
    }

    const orderedFloors = [...floors].sort((a, b) => a.level - b.level);
    return orderedFloors
      .map((f) => ({
        floor: f,
        items: list
          .filter((p) => p.floorId === f.id)
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
      }))
      .filter((g) => g.items.length > 0);
  }, [q, places, floors, typeFilter]);

  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-md border border-border bg-secondary px-3 py-2 focus-within:border-ring">
        {icon}
        <input className="min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm placeholder:text-muted-foreground" placeholder={label} aria-label={label} enterKeyHint="search"
          value={open ? q : value?.name ?? ""} onFocus={() => { setOpen(true); setQ(""); }} onBlur={() => setTimeout(() => setOpen(false), 200)}
          onChange={(e) => setQ(e.target.value)} />
        {value && <button onClick={() => onPick(null)} aria-label={`Clear ${label}`} className="grid min-h-9 min-w-9 place-items-center text-muted-foreground hover:text-foreground"><X size={14} /></button>}
      </div>
      {open && (
        <div className="panel relative z-20 mt-1 max-h-[25dvh] w-full overflow-y-auto overscroll-contain md:absolute md:max-h-80 p-1.5 shadow-2xl">
          {/* Quick Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto border-b border-border/50 pb-1.5 pt-0.5 text-[11px]">
            {[
              { id: "all", label: "All" },
              { id: "room", label: "Rooms" },
              { id: "lab", label: "Labs" },
              { id: "restroom", label: "Restrooms" },
              { id: "entrance", label: "Entrances" },
            ].map((f) => (
              <button
                key={f.id}
                onMouseDown={(e) => { e.preventDefault(); setTypeFilter(f.id); }}
                className={`rounded px-2 py-2 text-xs transition-colors shrink-0 ${
                  typeFilter === f.id ? "bg-primary text-primary-foreground font-medium" : "bg-secondary text-muted-foreground hover:text-foreground"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="mt-1 space-y-1.5">
            {grouped.length ? grouped.map(({ floor, items }) => (
              <div key={floor.id}>
                <div className={`sticky top-0 z-10 flex items-center justify-between rounded bg-card/95 px-2 py-1 text-[10px] font-bold uppercase tracking-wider backdrop-blur ${floor.id === currentFloorId ? "text-primary" : "text-muted-foreground"}`}>
                  <span>{floor.name}</span>
                  <span>{items.length}</span>
                </div>
                <div className="mt-0.5 space-y-0.5">
                  {items.map((p) => {
                    let iconEmoji = "🚪";
                    if (p.type === "lab") iconEmoji = "🧪";
                    else if (p.type === "restroom") iconEmoji = p.gender === "girls" ? "🚺" : p.gender === "boys" ? "🚹" : "🚻";
                    else if (p.type === "entrance") iconEmoji = "📍";
                    else if (p.type === "stairs" || p.type === "elevator") iconEmoji = "🪜";

                    const hasDuplicateName = places.some((x) => x.id !== p.id && x.name.trim().toLowerCase() === p.name.trim().toLowerCase() && x.floorId === p.floorId);
                    let disambiguation = "";
                    if (hasDuplicateName) {
                      const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
                      let nearDist = Infinity, nearName = "";
                      for (const o of places) {
                        if (o.id === p.id || o.name === p.name) continue;
                        const d = Math.hypot(o.x + o.w / 2 - cx, o.y + o.h / 2 - cy);
                        if (d < nearDist && d < 18) {
                          nearDist = d;
                          nearName = o.name;
                        }
                      }
                      if (nearName) disambiguation = `Near ${nearName}`;
                    }

                    return (
                      <button
                        key={p.id}
                        onMouseDown={() => { onPick(p); setOpen(false); }}
                        className="flex w-full items-center justify-between rounded px-2.5 min-h-10 text-left text-sm hover:bg-accent"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className="text-xs">{iconEmoji}</span>
                          <span className="truncate font-medium">{p.name}</span>
                          {disambiguation && (
                            <span className="text-[11px] text-muted-foreground/80 font-normal">({disambiguation})</span>
                          )}
                        </div>
                        <span className="ml-2 shrink-0 text-xs text-muted-foreground">
                          {p.category || floorName(p.floorId)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )) : (
              <div className="px-3 py-4 text-center text-sm text-muted-foreground">No matching places found</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const StudentMapObject = memo(ObjectShape);
const CampusModel = lazy(() => import("@/components/map/CampusModel"));
async function loadBlueprint() {
  const result = await fetch("/svit/campus.json");
  if (!result.ok) throw new Error("Campus plan unavailable");
  return { doc: await result.json() as MapDoc, at: "preview" };
}

const Walkthrough = lazy(() => import("@/components/map/BlockBuilder"));

function MapPage() {
  const [walkArrival, setWalkArrival] = useState<string>();
  const [tour,setTour] = useState(false);
  const [mapOnly, setMapOnly] = useState(false);
  const preview = useLocation({ select: loc => new URLSearchParams(loc.searchStr).get("map") === "svit" });
  const [model, setModel] = useState(false);
  const [compare, setCompare] = useState(true);
  const { data, isPending: isLoading, error } = useQuery({
    queryKey: [preview ? "svit-preview" : "published-map"],
    queryFn: preview ? loadBlueprint : loadPublished,
    enabled: !preview || typeof window !== "undefined",
  });
  const doc = data?.doc ?? null;
  const [floorId, setFloorId] = useState("");
  const [from, setFrom] = useState<MapObject | null>(null);
  const [to, setTo] = useState<MapObject | null>(null);
  const [avoidStairs, setAvoidStairs] = useState(false);
  const [tappedPlace, setTappedPlace] = useState<MapObject | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [voiceOn, setVoiceOn] = useState(false);

  const { svgRef, view, setView, fit, zoomBy } = useViewport();
  const svgElRef = useRef<SVGSVGElement | null>(null);
  const pendingFocusRef = useRef<[number, number] | null>(null);
  const graphCacheRef = useRef<{ doc: typeof doc; graph: Graph | null }>({ doc: null, graph: null });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x: number; y: number; distance: number; moved: boolean; view: typeof view } | null>(null);

  const places = useMemo(() => (doc?.objects ?? []).filter((o) => SEARCHABLE.includes(o.type) && o.name.trim()).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), [doc]);
  const floorName = (id: string) => doc?.floors.find((f) => f.id === id)?.name ?? "";

  useEffect(() => {
    if (!doc) return;
    const f = [...doc.floors].sort((a, b) => a.level - b.level)[0];
    if (!f) return;
    setFloorId(current => doc.floors.some(item => item.id === current) ? current : f.id);

    const { fromId, toId } = typeof window !== "undefined" ? parseRouteParams(window.location.search) : { fromId: null, toId: null };
    const urlFrom = fromId ? places.find((p) => p.id === fromId) : null;
    const urlTo = toId ? places.find((p) => p.id === toId) : null;

    if (urlFrom) {
      setFrom(urlFrom);
    } else {
      const entrance = places.find((p) => /entrance/i.test(p.name) || /entrance/i.test(p.category ?? ""));
      if (entrance) setFrom(current => places.find(p => p.id === current?.id) ?? entrance);
    }
    if (urlTo) {
      setTo(urlTo);
    }
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps

  const route = useRoutePreview(doc, from?.id, to?.id, avoidStairs);
  const calculating = !!from && !!to && from.id !== to.id && route === undefined;

  useEffect(() => { if (!tour && to && !calculating) setFloorId(from && route ? from.floorId : to.floorId); }, [to, from, route, calculating]);
  useEffect(() => { setActiveStepIdx(0); }, [route]);

  const floorObjs = useMemo(() => sortForRender(doc?.objects.filter((o) => o.floorId === floorId) ?? []), [doc, floorId]);

  const focusWorldPoint = (pt: [number, number]) => {
    const el = svgElRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    setView((v) => {
      const k = Math.max(v.k, 14);
      return { k, x: rect.width / 2 - pt[0] * k, y: rect.height / 2 - pt[1] * k };
    });
  };

  useEffect(() => {
    if (pendingFocusRef.current) {
      const pt = pendingFocusRef.current;
      pendingFocusRef.current = null;
      focusWorldPoint(pt);
      return;
    }
    fit(floorObjs);
  }, [floorObjs, fit, mapOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const leg = route?.legs.find((l) => l.floorId === floorId);
  const tourLegs = useMemo(() => route?.legs.filter(l => l.floorId === floorId), [route, floorId]);
  const nextTransition = route?.transitions.find(t => t.fromFloorId === floorId);
  const otherFloors = new Set(route?.legs.map((l) => l.floorId));

  const steps = useMemo(() => {
    if (!route || !from || !to) return [];
    return buildTurnByTurnSteps(route, from, to, doc?.objects ?? [], floorName);
  }, [route, from, to, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  const speakStep = (text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  };

  useEffect(() => {
    if (!voiceOn) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
      return;
    }
    const step = steps[activeStepIdx];
    if (step) speakStep(step.text);
  }, [voiceOn, activeStepIdx, steps]);

  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") { setTappedPlace(null); return; }
      if (!steps.length) return;
      if (e.key === "ArrowRight" && activeStepIdx < steps.length - 1) goToStep(activeStepIdx + 1);
      else if (e.key === "ArrowLeft" && activeStepIdx > 0) goToStep(activeStepIdx - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const goToStep = (idx: number) => {
    const s = steps[idx];
    if (!s) return;
    setActiveStepIdx(idx);
    if (s.floorId !== floorId) {
      pendingFocusRef.current = s.focusPoint ?? null;
      setFloorId(s.floorId);
    } else if (s.focusPoint) {
      focusWorldPoint(s.focusPoint);
    }
  };

  const pointerGeometry = () => {
    const [a, b] = pointers.current.values();
    if (!a) return null;
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
      : { ...a, distance: 0 };
  };
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || pointers.current.size >= 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const geometry = pointerGeometry();
    if (geometry) gesture.current = { ...geometry, view, moved: pointers.current.size === 2 };
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const start = gesture.current;
    if (!start || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const current = pointerGeometry();
    if (!current) return;
    const dx = current.x - start.x, dy = current.y - start.y;
    if (!start.moved && Math.abs(dx) + Math.abs(dy) <= 6) return;
    start.moved = true;
    const base = start.view;
    const k = start.distance > 0 ? Math.min(200, Math.max(0.5, base.k * current.distance / start.distance)) : base.k;
    const rect = e.currentTarget.getBoundingClientRect();
    const anchorX = start.x - rect.left, anchorY = start.y - rect.top;
    const scale = k / base.k;
    setView({ k, x: anchorX - (anchorX - base.x) * scale + dx, y: anchorY - (anchorY - base.y) * scale + dy });
  };
  const endPointer = (e: React.PointerEvent<SVGSVGElement>, allowTap: boolean) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const tap = allowTap && !gesture.current?.moved;
    const remaining = pointerGeometry();
    gesture.current = remaining ? { ...remaining, view, moved: true } : null;
    if (!tap || remaining) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const id = el?.closest("[data-id]")?.getAttribute("data-id");
    const place = places.find((p) => p.id === id);
    setTappedPlace(place ?? null);
  };

  const minutes = route ? Math.max(1, Math.round(route.total / 1.3 / 60 + route.transitions.length * 0.5)) : 0;

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-map-bg text-foreground">
      {model && doc && <Suspense fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-background">Building model...</div>}>
        <CampusModel doc={doc} close={() => setModel(false)} />
      </Suspense>}
      {tour && doc && doc.floors.some(f=>f.id===floorId) && <Suspense fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-background">Loading walkthrough...</div>}>
        <Walkthrough routeLegs={tourLegs} readOnly walkMode walkArrival={walkArrival}
          onWalkTransition={stop => { setWalkArrival(stop.id); setFloorId(stop.floorId); }}
          routeControls={nextTransition && <button className="rounded bg-slate-800 px-3 py-2 text-white" onClick={() => setFloorId(nextTransition.toFloorId)}>
            {nextTransition.via.name} to {floorName(nextTransition.toFloorId)}
          </button>} floor={doc.floors.find(f=>f.id===floorId)!} floors={doc.floors} objects={floorObjs} allObjects={doc.objects} onFloor={id => { setWalkArrival(undefined); setFloorId(id); }} onExit={()=>{setWalkArrival(undefined);setTour(false);}} />
      </Suspense>}
      <div className={preview ? "relative min-h-0 flex-1 md:absolute md:inset-y-0 md:left-[340px] md:right-[105px]" : "relative min-h-0 flex-1 md:absolute md:inset-0"}>
      <svg aria-label="Campus floor map" ref={(el) => { svgElRef.current = el; svgRef(el); }} className="absolute inset-0 h-full w-full touch-none select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={(e) => endPointer(e, true)} onPointerCancel={(e) => endPointer(e, false)} onLostPointerCapture={(e) => endPointer(e, false)}>
        <GridPattern />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <rect x={-500} y={-500} width={2000} height={2000} fill="url(#grid-major)" opacity={0.5} />
          {doc && !floorObjs.some((o) => SITE_TYPES.includes(o.type)) && doc.objects.some((o) => o.openToSky || SITE_TYPES.includes(o.type)) && (
            <CampusGrounds2D
              objects={doc.objects.filter((o) => SITE_TYPES.includes(o.type))}
              k={view.k}
              opacity={doc.objects.some((o) => SITE_TYPES.includes(o.type)) ? 0.52 : 0.88}
            />
          )}
          {floorObjs.map((o) => <StudentMapObject key={o.id} o={o} k={view.k} highlight={o.id === to?.id || o.id === from?.id} />)}
          {preview && compare && doc?.floors.filter(f => f.id === floorId && f.overlay).map(f =>
            <image key={f.id} href={f.overlay!.url} width={f.overlay!.w} height={f.overlay!.h}
              pointerEvents="none" opacity={1} />)}
          {leg && (() => {
            const pathD = pointsToSmoothPath(leg.points, 1.0);
            const startPt = leg.points[0];
            const endPt = leg.points[leg.points.length - 1];
            return (
              <g pointerEvents="none">
                {/* 1. Google Maps style outer casing / road halo */}
                <path d={pathD} fill="none" stroke="#1e3a8a" strokeOpacity={0.4} strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                
                {/* 2. Google Maps vibrant solid navigation line */}
                <path d={pathD} fill="none" stroke="#2563eb" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />

                {/* 3. Google Maps animated direction pulse / track */}
                <path d={pathD} fill="none" stroke="#93c5fd" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="5 9" vectorEffect="non-scaling-stroke" className="route-dash" />

                {/* 4. Google Maps Start Puck ("You are here" / start position) */}
                <g transform={`translate(${startPt[0]}, ${startPt[1]})`}>
                  {/* Radar pulse wave */}
                  <circle cx={0} cy={0} r={11 / view.k} fill="#3b82f6" opacity={0.25} />
                  {/* White ring */}
                  <circle cx={0} cy={0} r={6.5 / view.k} fill="#ffffff" />
                  {/* Blue core dot */}
                  <circle cx={0} cy={0} r={4.5 / view.k} fill="#2563eb" />
                </g>

                {/* 5. Google Maps Destination Teardrop Pin */}
                <g transform={`translate(${endPt[0]}, ${endPt[1]}) scale(${1 / view.k})`}>
                  {/* Pin drop shadow */}
                  <ellipse cx={0} cy={1.5} rx={5} ry={2.5} fill="rgba(0,0,0,0.45)" />
                  {/* Red pin body */}
                  <path d="M 0,-20 C -5.5,-20 -10,-15.5 -10,-10 C -10,-4 0,0 0,0 C 0,0 10,-4 10,-10 C 10,-15.5 5.5,-20 0,-20 Z" fill="#ef4444" stroke="#7f1d1d" strokeWidth={1} />
                  {/* White pin center */}
                  <circle cx={0} cy={-10.5} r={3.8} fill="#ffffff" />
                </g>
              </g>
            );
          })()}
          {steps[activeStepIdx]?.floorId === floorId && steps[activeStepIdx]?.focusPoint && (
            <g pointerEvents="none" transform={`translate(${steps[activeStepIdx].focusPoint![0]}, ${steps[activeStepIdx].focusPoint![1]})`}>
              <circle cx={0} cy={0} r={14 / view.k} fill="#f59e0b" opacity={0.25} />
              <circle cx={0} cy={0} r={7 / view.k} fill="none" stroke="#f59e0b" strokeWidth={2.5 / view.k} />
            </g>
          )}
        </g>
      </svg>

      {/* Tap-a-room action pill */}
      {tappedPlace && (
        <div className="panel absolute bottom-16 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-card/95 px-3 py-1.5 shadow-2xl backdrop-blur-md md:bottom-6">
          <div className="max-w-[190px] truncate pl-1">
            <div className="truncate text-xs font-semibold leading-tight">{tappedPlace.name}</div>
            <div className="text-[10px] text-muted-foreground leading-tight">{floorName(tappedPlace.floorId)}</div>
          </div>
          <button
            onClick={() => { setFrom(tappedPlace); setTappedPlace(null); }}
            className="rounded-full bg-secondary px-2.5 py-1.5 text-xs font-medium hover:bg-accent transition-colors shrink-0"
          >
            Start here
          </button>
          <button
            onClick={() => { setTo(tappedPlace); setTappedPlace(null); setMapOnly(false); }}
            className="rounded-full bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 transition-opacity shrink-0"
          >
            Go here
          </button>
          <button
            onClick={() => setTappedPlace(null)}
            aria-label="Close room actions"
            className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground hover:text-foreground shrink-0"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Floor switcher (Top right on desktop, horizontal floating bar on mobile top) */}
      {doc && (
        <div className={`panel absolute inset-x-2 top-2 z-10 flex overflow-x-auto md:inset-x-auto ${preview ? "md:-right-24" : "md:right-3"} md:top-3 md:flex-col shadow-xl rounded-lg border-border`}>
          {[...doc.floors].sort((a, b) => b.level - a.level).map((f) => (
            <button
              key={f.id}
              onClick={() => setFloorId(f.id)}
              title={f.name} aria-pressed={f.id === floorId}
              className="relative min-h-11 shrink-0 px-3 py-2 text-center md:text-left text-xs sm:text-sm font-medium transition-colors hover:bg-accent"
              style={f.id === floorId ? { background: "var(--primary)", color: "var(--primary-foreground)" } : undefined}
            >
              {f.name}
              {otherFloors.has(f.id) && f.id !== floorId && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary ring-2 ring-background" />
              )}
            </button>
          ))}
        </div>
      )}

      {/* Floating map controls (Fit, Zoom In, Zoom Out) */}
      <div className={`absolute right-2 bottom-2 ${preview ? "md:-right-24" : "md:right-3"} md:bottom-4 z-10 flex max-w-[95%] flex-wrap justify-end items-center gap-1.5 md:flex-col md:items-end`}>
        {doc && preview && <>
          <button className="btn min-h-11 shadow-lg" aria-pressed={compare} onClick={() => setCompare(!compare)}>{compare ? "Navigation map" : "Blueprint"}</button>
          <button className="btn min-h-11 shadow-lg" onClick={() => setModel(true)}>3D model</button>
        </>}
        {doc && <button className="btn min-h-11 shadow-lg" onClick={()=>setTour(true)}>{preview ? "Walk" : "3D walkthrough"}</button>}
        <button className="btn h-11 w-11 p-0 justify-center shadow-lg" onClick={() => zoomBy(1.22)} aria-label="Zoom in"><ZoomIn size={16} /></button>
        <button className="btn h-11 w-11 p-0 justify-center shadow-lg" onClick={() => zoomBy(1 / 1.22)} aria-label="Zoom out"><ZoomOut size={16} /></button>
        <button className="btn h-11 w-11 p-0 justify-center shadow-lg" onClick={() => fit(floorObjs)} aria-label="Fit map"><Maximize size={16} /></button>
      </div>

      </div>
      <div className={`${preview ? "md:max-w-[320px]" : ""} z-20 flex min-h-0 shrink-0 flex-col md:pointer-events-none md:absolute md:left-4 md:top-4 md:w-[min(380px,calc(100vw-2rem))]`}>
        <div className="panel pointer-events-auto rounded-b-none md:rounded-b-[var(--radius)] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:p-4 shadow-2xl border-x-0 border-b-0 md:border-x md:border-b max-h-[58dvh] md:max-h-[85dvh] overflow-y-auto overscroll-contain">

          <div className="flex flex-wrap items-center justify-between gap-2 md:mb-3">
            <div className="flex items-center gap-2 font-semibold tracking-tight text-sm md:text-base">
              <span className="flex h-7 w-7 items-center justify-center rounded bg-primary text-primary-foreground shadow-sm">
                <Navigation size={14} />
              </span>
              SVIT NAV
            </div>
            <div className="flex items-center gap-1">
              {doc && <button className="btn min-h-11 md:hidden" aria-expanded={!mapOnly}
                onClick={() => setMapOnly((open) => !open)}>{mapOnly ? "Directions" : "Show map"}</button>}
              <a className="text-xs font-semibold text-primary px-2" href={preview ? "/" : "/?map=svit"}>
                {preview ? "Published map" : "SVIT preview"}
              </a>
              <Link to="/ar-tracker" className="flex items-center gap-1 text-xs font-medium text-cyan-500 hover:text-cyan-400 transition-colors min-h-11 px-2 rounded bg-cyan-500/10 hover:bg-cyan-500/20" title="Open AR Live Tracker">
                <Camera size={13} />
                <span>AR Tracker</span>
              </Link>
              <Link to="/admin/editor" className="items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors hidden md:flex min-h-11 px-1.5 rounded hover:bg-secondary">
                <PencilRuler size={13} />
                <span className="hidden sm:inline">Editor</span>
              </Link>
            </div>
          </div>

          {preview && <p className="mb-2 text-xs text-muted-foreground"><span className="text-amber-500">Amber doors</span> have estimated positions.</p>}
          {isLoading && <p className="text-sm text-muted-foreground">Loading campus map…</p>}
          {error && <p className="text-sm text-destructive">Could not load the map. Please refresh.</p>}
          {!isLoading && !doc && !error && (
            <p className="text-sm text-muted-foreground">No map has been published yet. <Link to="/admin/editor" className="text-primary underline">Open the editor</Link> and press Publish.</p>
          )}

          <div className={mapOnly ? "hidden md:block" : undefined}>
          {doc && (
            <div className="space-y-2.5">
              <PlacePicker label="Starting point" value={from} places={places} floors={doc.floors} floorName={floorName} onPick={setFrom} currentFloorId={floorId} icon={<LocateFixed size={15} className="text-primary shrink-0" />} />
              <PlacePicker label="Where to? Search rooms, labs…" value={to} places={places} floors={doc.floors} floorName={floorName} onPick={setTo} currentFloorId={floorId} icon={<Search size={15} className="text-muted-foreground shrink-0" />} />

              {/* Quick Preset Filter Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
                {[
                  { label: "Restrooms", filter: "restroom" },
                  { label: "Labs", filter: "lab" },
                  { label: "Entrances", filter: "entrance" },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    onClick={() => {
                      if (!doc) return;
                      if (graphCacheRef.current.doc !== doc) {
                        graphCacheRef.current = { doc, graph: buildGraph(doc) };
                      }
                      const found = findNearestFacility(doc, from, places, chip.filter, avoidStairs, graphCacheRef.current.graph);
                      if (found) setTo(found);
                    }}
                    className="shrink-0 rounded-full border border-border bg-secondary/80 px-2.5 py-2.5 text-xs text-muted-foreground hover:border-primary/50 hover:text-foreground transition-all"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-1 text-xs">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-muted-foreground hover:text-foreground">
                  <input type="checkbox" checked={avoidStairs} onChange={(e) => setAvoidStairs(e.target.checked)} className="accent-[var(--primary)] h-4 w-4" />
                  <Accessibility size={14} className="text-primary" /> Step-free (lifts & ramps)
                </label>
                <button className="min-h-11 font-medium text-primary hover:underline px-2" onClick={() => { const f = from; setFrom(to); setTo(f); }}>
                  Swap
                </button>
              </div>
            </div>
          )}

          {calculating && <p className="mt-2 text-sm text-muted-foreground" role="status">Finding route?</p>}
          {from && to && route === null && (
            <div className="mt-3 rounded border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
              No walkable route found between these places{avoidStairs ? " without stairs" : ""}.
            </div>
          )}

          {route && (
            <div className="mt-3 border-t border-border/60 pt-3">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-primary tracking-tight">{minutes} min</span>
                  <span className="font-mono text-xs text-muted-foreground">{Math.round(route.total)} m</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground bg-secondary px-2 py-0.5 rounded-full">
                    {route.transitions.length} floor change{route.transitions.length === 1 ? "" : "s"}
                  </span>
                  <button
                    onClick={() => {
                      const next = !voiceOn;
                      setVoiceOn(next);
                      if (next && steps[activeStepIdx]) speakStep(steps[activeStepIdx].text);
                    }}
                    title={voiceOn ? "Mute voice navigation" : "Enable voice navigation"}
                    aria-label={voiceOn ? "Mute voice navigation" : "Enable voice navigation"}
                    aria-pressed={voiceOn}
                    className={`grid h-7 w-7 place-items-center rounded-full transition-colors ${voiceOn ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}
                  >
                    {voiceOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
                  </button>
                  <button
                    onClick={() => { setFrom(null); setTo(null); setActiveStepIdx(0); if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); }}
                    title="Clear route"
                    aria-label="Clear route"
                    className="grid h-7 w-7 place-items-center rounded-full bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <X size={13} />
                  </button>
                  {from && to && (
                    <button
                      onClick={() => {
                        const url = buildShareUrl(window.location.origin, window.location.pathname, from.id, to.id);
                        if (navigator.clipboard?.writeText) {
                          navigator.clipboard.writeText(url).then(() => toast.success("Route link copied")).catch(() => toast.info(url));
                        } else {
                          toast.info(url);
                        }
                      }}
                      title="Copy shareable route link"
                      aria-label="Share route link"
                      className="grid h-7 w-7 place-items-center rounded-full bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <Share2 size={13} />
                    </button>
                  )}
                </div>
              </div>

              {steps.length > 0 && (
                <div className="mt-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                        Step {activeStepIdx + 1} of {steps.length}
                      </div>
                      <div className="truncate font-semibold text-foreground">
                        {steps[activeStepIdx]?.text}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        disabled={activeStepIdx <= 0}
                        onClick={() => goToStep(activeStepIdx - 1)}
                        aria-label="Previous step"
                        className="grid h-7 w-7 place-items-center rounded bg-background/90 text-foreground disabled:opacity-40 hover:bg-accent"
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <button
                        disabled={activeStepIdx >= steps.length - 1}
                        onClick={() => goToStep(activeStepIdx + 1)}
                        aria-label="Next step"
                        className="grid h-7 w-7 place-items-center rounded bg-background/90 text-foreground disabled:opacity-40 hover:bg-accent"
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full bg-primary transition-all duration-300"
                      style={{ width: `${((activeStepIdx + 1) / steps.length) * 100}%` }}
                    />
                  </div>
                </div>
              )}

              <ol className="mt-2 space-y-1 md:max-h-48 md:overflow-y-auto pr-1">
                {steps.map((s, i) => (
                  <li key={i}>
                    <button
                      onClick={() => goToStep(i)}
                      className="flex w-full items-start gap-2.5 rounded-md p-2 text-left text-xs transition-colors hover:bg-accent"
                      style={i === activeStepIdx ? { background: "var(--accent)", color: "var(--foreground)", fontWeight: 600 } : s.floorId === floorId ? { color: "var(--foreground)" } : { color: "var(--muted-foreground)" }}
                    >
                      <span className="mt-0.5 text-primary shrink-0">
                        {s.icon === "walk" ? <Footprints size={14} /> : s.icon === "turn-left" ? <CornerUpLeft size={14} /> : s.icon === "turn-right" ? <CornerUpRight size={14} /> : s.icon === "pin" ? <MapPin size={14} /> : s.icon === "stairs" ? <Layers size={14} /> : <ArrowUpDown size={14} />}
                      </span>
                      <span className="leading-snug">{s.text}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Floor info + North compass badge */}
      {doc && (
        <div className="pointer-events-none hidden md:flex items-center gap-2.5 label absolute bottom-4 left-4 z-10 bg-card/85 px-3 py-1.5 rounded-full backdrop-blur-md border border-border shadow-lg">
          <span className="inline-flex items-center gap-1 font-bold text-primary">
            N <span aria-hidden="true">→</span>
          </span>
          <span className="h-3 w-px bg-border" />
          <span>{floorName(floorId)} · tap a room to set destination</span>
        </div>
      )}
    </div>
  );
}
