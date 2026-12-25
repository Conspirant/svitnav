import { alignSvitTrace } from "./align-svit-trace";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { SITE_TYPES, type MapDoc } from "./types";

const LOCAL_DRAFT_KEY = "svit_map_draft";
const LOCAL_PUBLISHED_KEY = "svit_map_published";

/** Strip trailing " copy" suffixes left by older editor duplicate/paste actions. */
export function cleanCopyNames(doc: MapDoc): MapDoc {
  let changed = false;
  const objects = doc.objects.map((o) => {
    if (!o.name) return o;
    const cleaned = o.name.replace(/(?:\s+copy)+$/i, "");
    if (cleaned === o.name) return o;
    changed = true;
    return { ...o, name: cleaned };
  });
  return alignSvitTrace(changed ? { ...doc, objects } : doc);
}

/** Detect the legacy 2-floor sampleDoc() starter (even with minor edits) so the full SVIT campus replaces it. */
export function isLegacySampleDoc(doc: MapDoc | null | undefined): boolean {
  if (!doc || !Array.isArray(doc.floors) || !Array.isArray(doc.objects)) return false;
  if (doc.floors.length > 2) return false;
  if (doc.objects.some((o) => o.openToSky || SITE_TYPES.includes(o.type))) return false;
  if (doc.objects.length > 80) return false;
  const hasStarterOutline = doc.objects.some(
    (o) =>
      o.type === "outline" &&
      Array.isArray(o.points) &&
      o.points.length === 7 &&
      Math.abs(o.w - 95) < 8 &&
      Math.abs(o.h - 110) < 8,
  );
  if (!hasStarterOutline) return false;
  const names = new Set(doc.objects.map((o) => o.name));
  const starterHits = [
    "Main Corridor",
    "East Corridor",
    "Seminar Hall",
    "Canteen",
    "Restrooms",
    "Main Entrance",
    "Room 101",
    "Room 201",
    "Physics Lab",
    "Auditorium",
  ].filter((n) => names.has(n)).length;
  return starterHits >= 3;
}

/** Load the built-in 3-floor SVIT campus blueprint as the app's default map. */
export async function loadSvitCampusDoc(): Promise<MapDoc> {
  const result = await fetch("/svit/campus.json");
  if (!result.ok) throw new Error("SVIT campus map unavailable");
  const raw = (await result.json()) as MapDoc;
  return cleanCopyNames(raw);
}

export async function loadDraft(): Promise<{ id: string | null; doc: MapDoc | null }> {
  // 1. Check localStorage first so work is preserved locally without needing Supabase
  try {
    if (typeof window !== "undefined") {
      const raw = localStorage.getItem(LOCAL_DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.doc) {
          return { id: parsed.id ?? "local-draft", doc: cleanCopyNames(parsed.doc as MapDoc) };
        }
      }
    }
  } catch (e) {
    console.warn("Local storage draft check failed", e);
  }

  // 2. Fall back to Supabase if available
  try {
    const { data, error } = await supabase
      .from("map_documents").select("id, data").eq("kind", "draft")
      .order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (!error && data) {
      return { id: data.id ?? null, doc: data.data ? cleanCopyNames(data.data as unknown as MapDoc) : null };
    }
  } catch (e) {
    // Supabase optional / not connected
  }

  return { id: null, doc: null };
}

export async function saveDraft(id: string | null, doc: MapDoc): Promise<string> {
  const currentId = id || `draft_${Date.now()}`;

  // 1. Always save to localStorage immediately for reliable, offline autosave
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem(
        LOCAL_DRAFT_KEY,
        JSON.stringify({
          id: currentId,
          doc,
          updated_at: new Date().toISOString(),
        })
      );
    }
  } catch (e) {
    console.warn("Failed to save to localStorage", e);
  }

  // 2. Try Supabase in the background if configured, but do NOT throw if not connected
  try {
    const payload = doc as unknown as Json;
    if (id && !id.startsWith("draft_") && !id.startsWith("local-")) {
      await supabase
        .from("map_documents")
        .update({ data: payload, updated_at: new Date().toISOString() })
        .eq("id", id);
    } else {
      const { data } = await supabase
        .from("map_documents")
        .insert({ kind: "draft", data: payload })
        .select("id")
        .single();
      if (data?.id) return data.id;
    }
  } catch (e) {
    // Supabase not required; local draft is saved
  }

  return currentId;
}

export async function publishDoc(doc: MapDoc, note?: string) {
  // 1. Always save to localStorage for the student view
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem(
        LOCAL_PUBLISHED_KEY,
        JSON.stringify({
          doc,
          at: new Date().toISOString(),
          note: note ?? null,
        })
      );
    }
  } catch (e) {
    console.warn("Failed to publish to localStorage", e);
  }

  // 2. Try Supabase if available
  try {
    await supabase.from("map_documents").insert({
      kind: "published",
      data: doc as unknown as Json,
      note: note ?? null,
    });
  } catch (e) {
    // Supabase not required; published locally
  }
}

export async function loadPublished(): Promise<{ doc: MapDoc; at: string } | null> {
  // 1. Check local published map first
  try {
    if (typeof window !== "undefined") {
      const raw = localStorage.getItem(LOCAL_PUBLISHED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.doc) {
          return { doc: cleanCopyNames(parsed.doc as MapDoc), at: parsed.at || new Date().toISOString() };
        }
      }
    }
  } catch (e) {
    console.warn("Failed to load local published map", e);
  }

  // 2. Fall back to Supabase
  try {
    const { data, error } = await supabase
      .from("map_documents").select("data, created_at").eq("kind", "published")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!error && data) {
      return { doc: cleanCopyNames(data.data as unknown as MapDoc), at: data.created_at };
    }
  } catch (e) {
    // Supabase optional
  }

  return null;
}
