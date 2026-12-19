import { useCallback, useEffect, useRef, useState } from "react";
import type { MapObject } from "@/lib/map/types";

export interface View { x: number; y: number; k: number }

export function useViewport() {
  const ref = useRef<SVGSVGElement | null>(null);
  const [view, setView] = useState<View>({ x: 40, y: 40, k: 8 });
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    const onWindowWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    window.addEventListener("wheel", onWindowWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWindowWheel);
  }, []);

  const svgRef = useCallback((el: SVGSVGElement | null) => {
    ref.current = el;
    if (!el) return;

    const onSvgWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const d = e.deltaY || e.deltaX;
        setView((v) => ({ ...v, x: v.x - d }));
        return;
      }

      // Delta calculation supporting trackpads and mouse wheels
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 24;
      else if (e.deltaMode === 2) dy *= 100;

      // Tight clamp and gentle gain so slight mouse scrolls or trackpad flicks stay controlled
      const clamped = Math.max(-60, Math.min(60, dy));
      const isCtrl = e.ctrlKey || e.metaKey;
      const factor = isCtrl
        ? Math.exp(-clamped * 0.0012)
        : Math.exp(-clamped * 0.00035);

      setView((v) => {
        const k = Math.min(200, Math.max(0.5, v.k * factor));
        const f = k / v.k;
        return { k, x: px - (px - v.x) * f, y: py - (py - v.y) * f };
      });
    };

    el.addEventListener("wheel", onSvgWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onSvgWheel);
      ref.current = null;
    };
  }, []);

  const toWorld = useCallback((clientX: number, clientY: number): [number, number] => {
    const rect = ref.current!.getBoundingClientRect();
    const v = viewRef.current;
    return [(clientX - rect.left - v.x) / v.k, (clientY - rect.top - v.y) / v.k];
  }, [ref]);

  const fit = useCallback((objs: MapObject[]) => {
    const el = ref.current; if (!el || !objs.length) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const padding = Math.min(40, rect.width / 6, rect.height / 6);
    const minX = Math.min(...objs.map((o) => o.x)), minY = Math.min(...objs.map((o) => o.y));
    const maxX = Math.max(...objs.map((o) => o.x + o.w)), maxY = Math.max(...objs.map((o) => o.y + o.h));
    const k = Math.min(200, (rect.width - padding * 2) / (maxX - minX || 1), (rect.height - padding * 2) / (maxY - minY || 1));
    setView({ k, x: (rect.width - (maxX - minX) * k) / 2 - minX * k, y: (rect.height - (maxY - minY) * k) / 2 - minY * k });
  }, [ref]);

  const zoomBy = useCallback((f: number) => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect(); const px = r.width / 2, py = r.height / 2;
    setView((v) => { const k = Math.min(200, Math.max(0.5, v.k * f)); const g = k / v.k; return { k, x: px - (px - v.x) * g, y: py - (py - v.y) * g }; });
  }, [ref]);

  return { svgRef, view, setView, toWorld, fit, zoomBy };
}
