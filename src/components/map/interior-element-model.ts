import * as T from "three";
import { INTERIOR_ELEMENTS } from "@/lib/map/interior-elements";
import type { MapObject } from "@/lib/map/types";

export function interiorElementModel(object: MapObject) {
  const group = new T.Group();
  const kind = object.interiorElement;
  if (!kind || !(kind in INTERIOR_ELEMENTS)) return group;
  const dimensions = INTERIOR_ELEMENTS[kind];
  const materials = new Map<string, T.MeshStandardMaterial>();
  const material = (color: string) => {
    let entry = materials.get(color);
    if (!entry) {
      entry = new T.MeshStandardMaterial({ color, roughness: 0.66 });
      materials.set(color, entry);
    }
    return entry;
  };
  const mesh = (geometry: T.BufferGeometry, color: string, x: number, y: number, z: number) => {
    const part = new T.Mesh(geometry, material(color));
    part.position.set(x, y, z);
    group.add(part);
    return part;
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
    mesh(new T.BoxGeometry(w, h, d), color, x, y, z);
  const oval = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) => {
    const part = mesh(new T.SphereGeometry(1, 12, 8), color, x, y, z);
    part.scale.set(w, h, d);
    return part;
  };
  const wood = "#8c5132", frame = "#515e61", cream = "#f4e8d6";
  switch (kind) {
    case "reception":
      box(1.54, 0.92, 0.58, -0.32, 0.46, 0, "#b6ada7");
      box(1.61, 0.075, 0.68, -0.32, 0.94, 0, cream);
      box(0.7, 0.69, 0.52, 0.79, 0.345, 0, wood);
      box(0.77, 0.075, 0.62, 0.77, 0.7, 0, cream);
      break;
    case "backdrop":
      box(2.5, 2.55, 0.09, 0, 1.275, -0.02, wood);
      box(1.76, 2.02, 0.04, -0.23, 1.16, 0.032, "#c9b9b0");
      for (let i = 0; i < 23; i++) box(0.015, 2, 0.024, -1.04 + i * 0.073, 1.16, 0.055, "#ddcec2");
      break;
    case "bench":
    case "chair": {
      const count = kind === "bench" ? 4 : 1;
      const width = count * 0.54;
      box(width, 0.055, 0.09, 0, 0.39, 0, frame);
      for (const x of [-width * 0.42, width * 0.42]) {
        box(0.045, 0.39, 0.06, x, 0.195, 0, frame);
        box(0.035, 0.045, 0.5, x, 0.025, 0, frame);
      }
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) / 2) * 0.54;
        box(0.49, 0.05, 0.43, x, 0.45, 0, "#9baeb6");
        box(0.49, 0.36, 0.035, x, 0.65, -0.23, "#a8b9bf").rotation.x = -0.17;
      }
      break;
    }
    case "pillar":
      box(0.32, 3, 0.32, 0, 1.5, 0, "#e6c992");
      box(0.34, 0.11, 0.34, 0, 0.055, 0, "#aaa298");
      break;
    case "plant":
      mesh(new T.CylinderGeometry(0.22, 0.15, 0.28, 10), "#a75333", 0, 0.14, 0);
      for (let i = 0; i < 7; i++) {
        const angle = i * Math.PI * 2 / 7;
        const part = oval(0.13 * Math.cos(angle), 0.5 + (i % 3) * 0.05, 0.13 * Math.sin(angle), 0.067, 0.22, 0.037, "#4e7738");
        part.rotation.set(0, angle, 0.53);
      }
      break;
    case "ganesha": {
      const brass = "#be8542", gold = "#e5ad56";
      box(0.5, 0.07, 0.35, 0, 0.035, 0, "#604537");
      oval(0, 0.27, 0, 0.14, 0.155, 0.12, brass);
      for (const side of [-1, 1]) {
        oval(side * 0.125, 0.146, 0.054, 0.105, 0.058, 0.105, brass);
        oval(side * 0.147, 0.29, 0.03, 0.064, 0.108, 0.059, gold).rotation.z = -side * 0.36;
        oval(side * 0.125, 0.473, 0.01, 0.067, 0.091, 0.033, gold).rotation.z = -side * 0.26;
        oval(side * 0.054, 0.481, 0.102, 0.013, 0.01, 0.008, "#513520");
      }
      oval(0, 0.479, 0.024, 0.109, 0.112, 0.093, brass);
      const curve = new T.CatmullRomCurve3([
        new T.Vector3(0, 0.47, 0.085), new T.Vector3(0, 0.4, 0.141),
        new T.Vector3(0.011, 0.328, 0.151), new T.Vector3(0.066, 0.319, 0.151), new T.Vector3(0.091, 0.35, 0.144),
      ]);
      mesh(new T.TubeGeometry(curve, 14, 0.026, 8), gold, 0, 0, 0);
      mesh(new T.CylinderGeometry(0.037, 0.073, 0.104, 10), gold, 0, 0.603, 0.013);
      break;
    }
    case "plinth":
      box(0.66, 0.79, 0.6, 0, 0.395, 0, wood);
      box(0.74, 0.07, 0.69, 0, 0.805, 0, cream);
      break;
    case "mat":
      box(1.8, 0.022, 1.2, 0, 0.011, 0, "#93292c");
      break;
    case "noticeboard":
      for (const x of [-0.56, 0.56]) {
        box(0.042, 1.81, 0.042, x, 0.905, 0, frame);
        box(0.08, 0.035, 0.34, x, 0.02, 0, frame);
      }
      box(1.3, 0.91, 0.055, 0, 1.385, 0, wood);
      for (const [index, color] of ["#eee7d2", "#b3cbd2", "#e2c492"].entries())
        box(0.28, 0.38, 0.004, (index - 1) * 0.36, 1.47 - index * 0.085, 0.03, color);
      break;
    case "cabinet":
      box(0.9, 0.9, 0.46, 0, 0.45, 0, wood);
      for (const y of [0.24, 0.51, 0.77]) box(0.21, 0.029, 0.038, 0, y, 0.238, "#c6c7bd");
      break;
  }
  const rot = object.interiorRotation ?? 0;
  const exactQuarter = Math.abs(rot) % 180 === 90;
  const isDiagonal = Math.abs(rot) % 90 !== 0;
  group.scale.set(
    isDiagonal ? 1 : (exactQuarter ? object.h : object.w) / dimensions.w,
    (object.blockHeight ?? dimensions.height) / dimensions.height,
    isDiagonal ? 1 : (exactQuarter ? object.w : object.h) / dimensions.h,
  );
  group.rotation.y = (rot * Math.PI) / 180;
  group.position.set(object.x + object.w / 2, object.interiorElevation ?? 0, object.y + object.h / 2);
  group.userData["objectId"] = object.id;
  return group;
}
