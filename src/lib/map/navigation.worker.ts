import { buildGraph, findRoute } from "./pathfind";
import { validateDraft } from "./editor-checks";
import type { MapDoc } from "./types";

let doc: MapDoc | undefined;
let graph: ReturnType<typeof buildGraph> | undefined;
self.onmessage = ({ data }: MessageEvent<{ doc?: MapDoc; id: number; from?: string; to?: string; avoidStairs?: boolean; validate?: boolean }>) => {
  if (data.doc) { doc = data.doc; graph = undefined; }
  try {
    if (data.validate) {
      self.postMessage({ id: data.id, issues: doc ? validateDraft(doc) : [] });
      return;
    }
    const from = doc?.objects.find((o) => o.id === data.from);
    const to = doc?.objects.find((o) => o.id === data.to);
    if (doc && graph === undefined) graph = buildGraph(doc);
    self.postMessage({ id: data.id, route: doc && graph && from && to ? findRoute(doc, graph, from, to, { avoidStairs: data.avoidStairs }) : null });
  } catch {
    self.postMessage({ id: data.id, error: true });
  }
};
