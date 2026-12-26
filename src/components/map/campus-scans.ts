import * as T from "three";
import type { CampusMaterialMaps } from "./campus-pbr";

const base = "/svit/environment/";

/** Photo maps are local. Keep a small neutral texel until the WebP has decoded. */
export function campusScans(
  renderer: T.WebGLRenderer,
  compact: boolean,
  invalidate: (shadow: boolean) => void,
) {
  const owned = new Set<T.Texture>();
  const pending = new Set<HTMLImageElement>();
  const anisotropy = Math.min(compact ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
  function load(name: string, color: boolean, fallback: string, max = 1024) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, 1, 1);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace;
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = anisotropy;
    texture.userData["shared"] = true;
    owned.add(texture);
    if (name) {
      const image = new Image();
      pending.add(image);
      image.decoding = "async";
      image.onload = () => {
        pending.delete(image);
        canvas.width = Math.min(max, image.width);
        canvas.height = Math.round((canvas.width * image.height) / image.width);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        texture.dispose();
        texture.needsUpdate = true;
        invalidate(name === "canopy");
      };
      image.onerror = () => {
        pending.delete(image);
        if (name === "canopy") {
          // A failed foliage request must not leave a plantation of bare trunks.
          canvas.width = 128;
          canvas.height = 96;
          ctx.fillStyle = "#496c37";
          for (let i = 0; i < 3; i++)
            for (let j = 1; j <= 2; j++) {
              ctx.beginPath();
              ctx.ellipse(16 + j * 32, 12 + i * 32, 12, 10, 0, 0, 2 * Math.PI);
              ctx.fill();
            }
          texture.dispose();
          texture.needsUpdate = true;
          invalidate(true);
        }
      };
      image.src = base + name + ".webp";
    }
    return texture;
  }
  const white = load("", false, "#ffffff");
  const flat = load("", false, "#8080ff");
  const maps = (name: string, tint: string, full = true): CampusMaterialMaps => ({
    map: load(name + "-diff", true, tint, compact ? 512 : 1024),
    normalMap: full ? load(name + "-nor_gl", false, "#8080ff", compact ? 256 : 512) : flat,
    roughnessMap: full ? load(name + "-rough", false, "#d0d0d0") : white,
    aoMap: white,
  });
  const canopy = load("canopy", true, "transparent", compact ? 1024 : 2048);
  canopy.wrapS = canopy.wrapT = T.ClampToEdgeWrapping;
  return {
    canopy,
    asphalt: maps("asphalt", "#535152"),
    grass: maps("grass", "#93995d"),
    field: maps("field", "#a28f71", false),
    paver: maps("paver", "#938474"),
    stucco: maps("stucco", "#cec7c1"),
    roof: maps("roof", "#938875"),
    bark: maps("bark", "#79583b"),
    wood: maps("wood", "#653321", false),
    floor: maps("floor", "#887761"),
    dispose() {
      for (const img of pending) img.onload = img.onerror = null;
      pending.clear();
      for (const tex of owned) tex.dispose();
    },
  };
}

/** The bright spot in park.webp is 17 degrees above the south-east horizon. */
export function parkLight(scene: T.Scene, invalidate: () => void) {
  const image = new Image();
  const sky = new T.Texture(image);
  sky.mapping = T.EquirectangularReflectionMapping;
  sky.colorSpace = T.SRGBColorSpace;
  image.onload = () => {
    sky.needsUpdate = true;
    scene.background = sky;
    scene.environment = sky;
    scene.environmentIntensity = 0.82;
    invalidate();
  };
  image.src = base + "park.webp";
  return () => {
    image.onload = null;
    sky.dispose();
  };
}
