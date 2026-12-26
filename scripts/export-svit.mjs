import { Canvas, createCanvas } from "@napi-rs/canvas";
// Run after scripts/svit.py with node --import tsx scripts/export-svit.mjs.
import { readFile, writeFile } from "node:fs/promises";
import { Scene } from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { buildStorey, rise } from "../src/components/map/campus-model.ts";

// The Three.js binary writer expects the browser FileReader API.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((data) => {
      this.result = data;
      this.onloadend();
    });
  }
};

globalThis.HTMLCanvasElement = Canvas;
globalThis.document = {
  createElement() {
    const canvas = createCanvas(1, 1);
    canvas.toBlob = (callback) =>
      callback(new Blob([canvas.toBuffer("image/png")], { type: "image/png" }));
    return canvas;
  },
};

const doc = JSON.parse(await readFile("public/svit/campus.json", "utf8"));
const scene = new Scene();
for (const floor of doc.floors) {
  const model = buildStorey(
    doc.objects.filter((o) => o.floorId === floor.id),
    floor.level,
    (width, height) => {
      const canvas = createCanvas(width, height);
      Object.defineProperty(canvas, "data", { value: undefined });
      return canvas;
    },
    { atrium: floor.level === 1 ? doc.objects.find(o => o.type === "entrance" && o.points?.length === 3) : undefined },
  );
  model.name = floor.name;
  model.position.y = floor.level * rise;
  scene.add(model);
}
const binary = await new GLTFExporter().parseAsync(scene, { binary: true });
await writeFile("public/svit/SVIT.glb", new Uint8Array(binary));
