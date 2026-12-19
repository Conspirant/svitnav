import { useEffect, useRef, useState } from "react";
import type { Route } from "./pathfind";
import type { MapDoc } from "./types";

export function useRoutePreview(doc: MapDoc | null, from?: string, to?: string, avoidStairs = false, delay = 0) {
  const worker = useRef<Worker | null>(null);
  const sent = useRef<MapDoc | null>(null);
  const sequence = useRef(0);
  const [result, setResult] = useState<{ doc: MapDoc; from: string; to: string; avoidStairs: boolean; value: Route | null }>();

  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => {
    if (!doc || !from || !to || from === to) return;
    const id = ++sequence.current;
    const timer = window.setTimeout(() => {
      const finish = (value: Route | null) => {
        if (sequence.current === id) setResult({ doc, from, to, avoidStairs, value });
      };
      try {
        const current = worker.current ??= new Worker(new URL("./navigation.worker.ts", import.meta.url), { type: "module" });
        current.onmessage = ({ data }) => { if (data.id === id) finish(data.route ?? null); };
        current.onerror = () => { current.terminate(); worker.current = null; sent.current = null; finish(null); };
        current.postMessage({ id, doc: sent.current === doc ? undefined : {
          name: doc.name, objects: doc.objects, floors: doc.floors.map(({ id, name, level }) => ({ id, name, level })),
        }, from, to, avoidStairs });
        sent.current = doc;
      } catch { finish(null); }
    }, delay);
    return () => { ++sequence.current; window.clearTimeout(timer); };
  }, [doc, from, to, avoidStairs, delay]);

  return doc && result && result.doc === doc && result.from === from && result.to === to
    && result.avoidStairs === avoidStairs ? result.value : undefined;
}
