import * as T from "three";

export async function readSurfaceTexture(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 12_000_000) {
    throw new Error("Choose a PNG, JPEG, or WebP image under 12 MB.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not process the texture.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 512, 512);
    ctx.drawImage(bitmap, 0, 0, 512, 512);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    bitmap.close();
  }
}

export function repeatSurface(texture: T.Texture, renderer: T.WebGLRenderer) {
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

export function terrazzoTexture(renderer: T.WebGLRenderer) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#eeeae1";
  context.fillRect(0, 0, 256, 256);
  let seed = 1987;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 3200; i++) {
    const x = random() * 256, y = random() * 256, size = 0.5 + random() * 2;
    context.fillStyle = i % 3 === 0 ? "#c1bdb4" : "#dcd7cd";
    context.fillRect(x, y, size, size * 0.7);
  }
  context.strokeStyle = "#c2bdb2";
  context.strokeRect(0, 0, 256, 256);
  return repeatSurface(new T.CanvasTexture(canvas), renderer);
}
