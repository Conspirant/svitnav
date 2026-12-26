import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type MatKey =
  | "woodDark"
  | "woodTrim"
  | "bronzeDark"
  | "brassBody"
  | "brassMid"
  | "gold"
  | "dhotiCrimson"
  | "kumkum"
  | "ivory"
  | "modak"
  | "obsidian"
  | "eyeWhite"
  | "ruby"
  | "emerald"
  | "marigold"
  | "flame";

const MAT_SPECS: Record<MatKey, T.MeshStandardMaterialParameters> = {
  woodDark: { color: "#341f14", roughness: 0.56, metalness: 0.04, envMapIntensity: 0.45 },
  woodTrim: { color: "#4e301f", roughness: 0.5, metalness: 0.05, envMapIntensity: 0.5 },
  bronzeDark: { color: "#4d3219", roughness: 0.4, metalness: 0.64, envMapIntensity: 0.95 },
  brassBody: { color: "#c68936", roughness: 0.29, metalness: 0.66, envMapIntensity: 1.12 },
  brassMid: { color: "#9c6626", roughness: 0.35, metalness: 0.68, envMapIntensity: 1.0 },
  gold: { color: "#e9b94f", roughness: 0.2, metalness: 0.84, envMapIntensity: 1.28 },
  dhotiCrimson: { color: "#8e1c1c", roughness: 0.68, metalness: 0.03, envMapIntensity: 0.38 },
  kumkum: { color: "#d6271a", roughness: 0.56, metalness: 0.02, envMapIntensity: 0.3 },
  ivory: { color: "#f3e7cb", roughness: 0.38, metalness: 0.03, envMapIntensity: 0.6 },
  modak: { color: "#e5cb8b", roughness: 0.62, metalness: 0.02, envMapIntensity: 0.4 },
  obsidian: { color: "#19110c", roughness: 0.14, metalness: 0.16, envMapIntensity: 1.05 },
  eyeWhite: { color: "#e0d5c2", roughness: 0.28, metalness: 0.0, envMapIntensity: 0.45 },
  ruby: {
    color: "#b81226",
    roughness: 0.11,
    metalness: 0.18,
    envMapIntensity: 1.35,
    emissive: "#280206",
  },
  emerald: {
    color: "#156d46",
    roughness: 0.15,
    metalness: 0.18,
    envMapIntensity: 1.25,
    emissive: "#02180c",
  },
  marigold: { color: "#f08518", roughness: 0.78, metalness: 0.0, envMapIntensity: 0.25 },
  flame: {
    color: "#ffbe3b",
    roughness: 0.2,
    metalness: 0.0,
    emissive: "#ff8c16",
    emissiveIntensity: 1.7,
  },
};

function normalizeGeo(raw: T.BufferGeometry): T.BufferGeometry {
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (geo !== raw) raw.dispose();
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  // Strip unused attributes so every bucket merges cleanly with identical layout.
  for (const key of Object.keys(geo.attributes)) {
    if (key !== "position" && key !== "normal") geo.deleteAttribute(key);
  }
  return geo;
}

class IdolBuilder {
  private buckets = new Map<MatKey, T.BufferGeometry[]>();

  add(key: MatKey, geo: T.BufferGeometry, matrix?: T.Matrix4) {
    const target = normalizeGeo(geo);
    if (matrix) target.applyMatrix4(matrix);
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    list.push(target);
  }

  addAt(
    key: MatKey,
    geo: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) {
    const m = new T.Matrix4().compose(
      new T.Vector3(x, y, z),
      new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)),
      new T.Vector3(sx, sy, sz),
    );
    this.add(key, geo, m);
  }

  box(
    key: MatKey,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    this.addAt(key, new T.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  }

  sphere(
    key: MatKey,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    ws = 14,
    hs = 10,
    ex = 0,
    ey = 0,
    ez = 0,
  ) {
    this.addAt(key, new T.SphereGeometry(1, ws, hs), x, y, z, ex, ey, ez, rx, ry, rz);
  }

  build(): T.Group {
    const group = new T.Group();
    group.name = "Ganesha idol";
    for (const [key, geos] of this.buckets) {
      if (!geos.length) continue;
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (geos.length > 1) {
        for (const g of geos) g.dispose();
      }
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mat = new T.MeshStandardMaterial(MAT_SPECS[key]);
      const mesh = new T.Mesh(merged, mat);
      mesh.userData["skipCampusPbr"] = true;
      mesh.name = `ganesha-${key}`;
      group.add(mesh);
    }
    return group;
  }
}

/**
 * Parallel-transport tapered tube along a Catmull-Rom curve.
 * Supports variable radius, elliptical cross-section, and optional end caps.
 */
function taperedTube(
  points: T.Vector3[],
  segments: number,
  radialSegments: number,
  radiusFn: (t: number) => number,
  opts?: {
    capStart?: boolean;
    capEnd?: boolean;
    flatten?: (t: number) => [number, number];
    upHint?: T.Vector3;
    ridgeFn?: (t: number, angle: number) => number;
  },
): T.BufferGeometry {
  const curve = new T.CatmullRomCurve3(points);
  const centers: T.Vector3[] = [];
  const tangents: T.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    centers.push(curve.getPoint(t));
    tangents.push(curve.getTangent(t).normalize());
  }

  // Parallel transport frames keep limbs and trunk twist-free.
  const normals: T.Vector3[] = [];
  const binormals: T.Vector3[] = [];
  const ref = opts?.upHint?.clone().normalize() ?? new T.Vector3(0, 0, 1);
  let n0 = new T.Vector3().crossVectors(ref, tangents[0]);
  if (n0.lengthSq() < 1e-5) {
    n0 = new T.Vector3().crossVectors(new T.Vector3(1, 0, 0), tangents[0]);
  }
  n0.normalize();
  normals.push(n0);
  binormals.push(new T.Vector3().crossVectors(tangents[0], n0).normalize());

  for (let i = 1; i <= segments; i++) {
    const prevT = tangents[i - 1];
    const currT = tangents[i];
    const nPrev = normals[i - 1].clone();
    const axis = new T.Vector3().crossVectors(prevT, currT);
    const axisLen = axis.length();
    if (axisLen > 1e-6) {
      axis.divideScalar(axisLen);
      const dot = Math.max(-1, Math.min(1, prevT.dot(currT)));
      nPrev.applyAxisAngle(axis, Math.acos(dot));
    }
    nPrev.normalize();
    normals.push(nPrev);
    binormals.push(new T.Vector3().crossVectors(currT, nPrev).normalize());
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const stride = radialSegments + 1;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const baseR = radiusFn(t);
    const [sx, sy] = opts?.flatten ? opts.flatten(t) : [1, 1];
    const c = centers[i];
    const n = normals[i];
    const b = binormals[i];
    for (let j = 0; j <= radialSegments; j++) {
      const theta = (j / radialSegments) * Math.PI * 2;
      const ridge = opts?.ridgeFn ? opts.ridgeFn(t, theta) : 1;
      const rx = baseR * sx * ridge * Math.cos(theta);
      const ry = baseR * sy * ridge * Math.sin(theta);
      positions.push(
        c.x + n.x * rx + b.x * ry,
        c.y + n.y * rx + b.y * ry,
        c.z + n.z * rx + b.z * ry,
      );
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  if (opts?.capStart !== false) {
    const ci = positions.length / 3;
    const c0 = centers[0];
    positions.push(c0.x, c0.y, c0.z);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(ci, j + 1, j);
    }
  }

  if (opts?.capEnd !== false) {
    const ci = positions.length / 3;
    const ce = centers[segments];
    const base = segments * stride;
    positions.push(ce.x, ce.y, ce.z);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(ci, base + j, base + j + 1);
    }
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Closed solid curved lotus petal pointing along +Y from origin,
 * with outward face facing +Z and a raised center keel ridge.
 */
function sculptedPetal(
  length: number,
  width: number,
  thickness: number,
  curl: number,
  cup: number,
): T.BufferGeometry {
  const segU = 6;
  const segV = 8;
  const positions: number[] = [];
  const indices: number[] = [];

  const sampleSurface = (u: number, v: number, front: boolean): [number, number, number] => {
    // u in [-1, 1] across width, v in [0, 1] root to pointed tip
    const env = Math.sin(Math.pow(v, 0.72) * Math.PI) * (1 - 0.16 * v * v);
    const tipPinch = 1 - Math.pow(v, 3.2);
    const halfW = width * 0.5 * (0.28 * (1 - v) + env * 0.92) * Math.max(0.02, tipPinch);
    const x = u * halfW;
    const y = v * length;
    const ridge = (1 - Math.abs(u)) * 0.55;
    const zCurve = curl * v * v * (0.35 + 0.65 * v) + cup * (1 - u * u) * env;
    const halfT =
      thickness *
      0.5 *
      (0.32 + 0.68 * Math.sin(Math.pow(v, 0.6) * Math.PI)) *
      (0.55 + 0.45 * (1 - u * u));
    const z = zCurve + (front ? halfT + ridge * thickness * 0.35 : -halfT);
    return [x, y, z];
  };

  const stride = segU + 1;
  const backOffset = (segV + 1) * stride;

  for (const front of [true, false]) {
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      for (let iu = 0; iu <= segU; iu++) {
        const u = (iu / segU) * 2 - 1;
        positions.push(...sampleSurface(u, v, front));
      }
    }
  }

  // Front faces (+Z normal)
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // Back faces (-Z normal)
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = backOffset + iv * stride + iu;
      const b = a + 1;
      const c = backOffset + (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Stitch outer rim so petals are completely watertight.
  for (let iv = 0; iv < segV; iv++) {
    const lf0 = iv * stride;
    const lf1 = (iv + 1) * stride;
    const lb0 = backOffset + lf0;
    const lb1 = backOffset + lf1;
    indices.push(lf0, lf1, lb0, lf1, lb1, lb0);

    const rf0 = iv * stride + segU;
    const rf1 = (iv + 1) * stride + segU;
    const rb0 = backOffset + rf0;
    const rb1 = backOffset + rf1;
    indices.push(rf0, rb0, rf1, rf1, rb0, rb1);
  }
  for (let iu = 0; iu < segU; iu++) {
    const tf0 = segV * stride + iu;
    const tf1 = tf0 + 1;
    const tb0 = backOffset + tf0;
    const tb1 = backOffset + tf1;
    indices.push(tf0, tf1, tb0, tf1, tb1, tb0);

    const bf0 = iu;
    const bf1 = iu + 1;
    const bb0 = backOffset + bf0;
    const bb1 = backOffset + bf1;
    indices.push(bf0, bb0, bf1, bf1, bb0, bb1);
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Cupped fan-shaped elephant ear (Shurpakarna) with subtle scalloped edge,
 * recessed inner dish, and thickened outer rolled rim.
 */
function sculptedEar(side: -1 | 1): { outer: T.BufferGeometry; dish: T.BufferGeometry } {
  const segU = 12; // inner hinge -> outer rim
  const segV = 18; // lower lobe -> top dome

  const sample = (u: number, v: number): { x: number; y: number; z: number; thick: number } => {
    // Vertical span centered around ear attach point
    const ang = (v - 0.45) * Math.PI * 0.94;
    const crown = Math.pow(Math.max(0, Math.sin(v * Math.PI)), 0.56);
    const upperFlare = 1 + 0.18 * Math.sin((v - 0.35) * Math.PI);
    const scallop = 1 + 0.048 * Math.sin(v * Math.PI * 5.2) * u * u;
    const lobeTuck = v < 0.22 ? 0.52 + 0.48 * (v / 0.22) : 1;
    const reach = 0.096 * crown * upperFlare * scallop * lobeTuck;

    const xLocal = u * reach;
    const yLocal =
      Math.sin(ang) * 0.082 * (0.48 + 0.52 * Math.sin(u * Math.PI * 0.62 + 0.38)) +
      (v - 0.5) * 0.018;
    // Slight concave forward dish curving smoothly back near outer flare.
    const cupZ = Math.sin(u * Math.PI) * -0.012 + u * u * 0.012 - (1 - v) * u * 0.006;
    const rimRoll = u > 0.78 ? Math.sin(((u - 0.78) / 0.22) * Math.PI * 0.5) * 0.0045 : 0;
    const thick = 0.007 + 0.006 * (1 - u) + rimRoll;
    return { x: side * xLocal, y: yLocal, z: cupZ, thick };
  };

  const stride = segU + 1;
  const makeShell = (isDishOnly: boolean): T.BufferGeometry => {
    const pos: number[] = [];
    const idx: number[] = [];
    const uMax = isDishOnly ? 0.8 : 1.0;
    const uMin = isDishOnly ? 0.12 : 0.0;
    const vMin = isDishOnly ? 0.14 : 0.0;
    const vMax = isDishOnly ? 0.88 : 1.0;
    const sU = isDishOnly ? 8 : segU;
    const sV = isDishOnly ? 12 : segV;
    const st = sU + 1;

    if (isDishOnly) {
      // Slightly recessed inner bronze dish sitting gently inside the ear front face.
      for (let iv = 0; iv <= sV; iv++) {
        const v = vMin + (iv / sV) * (vMax - vMin);
        for (let iu = 0; iu <= sU; iu++) {
          const u = uMin + (iu / sU) * (uMax - uMin);
          const p = sample(u, v);
          const crease = Math.sin((v - 0.5) * 18) * 0.0014 * u;
          pos.push(p.x, p.y, p.z + p.thick * 0.52 + 0.0014 + crease);
        }
      }
      for (let iv = 0; iv < sV; iv++) {
        for (let iu = 0; iu < sU; iu++) {
          const a = iv * st + iu;
          const b = a + 1;
          const c = (iv + 1) * st + iu;
          const d = c + 1;
          if (side === 1) idx.push(a, b, c, b, d, c);
          else idx.push(a, c, b, b, c, d);
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }

    const backOff = (segV + 1) * stride;
    for (const front of [true, false]) {
      for (let iv = 0; iv <= segV; iv++) {
        const v = iv / segV;
        for (let iu = 0; iu <= segU; iu++) {
          const u = iu / segU;
          const p = sample(u, v);
          pos.push(p.x, p.y, p.z + (front ? p.thick * 0.5 : -p.thick * 0.5));
        }
      }
    }
    const pushQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    };
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * stride + iu;
        pushQuad(a, a + 1, (iv + 1) * stride + iu, (iv + 1) * stride + iu + 1, side === -1);
        const ab = backOff + a;
        pushQuad(
          ab,
          ab + 1,
          backOff + (iv + 1) * stride + iu,
          backOff + (iv + 1) * stride + iu + 1,
          side === 1,
        );
      }
    }
    // Stitch outer, top, bottom, and hinge seams.
    for (let iv = 0; iv < segV; iv++) {
      const f0 = iv * stride + segU;
      const f1 = (iv + 1) * stride + segU;
      pushQuad(f0, backOff + f0, f1, backOff + f1, side === -1);
      const h0 = iv * stride;
      const h1 = (iv + 1) * stride;
      pushQuad(h0, h1, backOff + h0, backOff + h1, side === -1);
    }
    for (let iu = 0; iu < segU; iu++) {
      const t0 = segV * stride + iu;
      pushQuad(t0, t0 + 1, backOff + t0, backOff + t0 + 1, side === -1);
      const b0 = iu;
      pushQuad(b0, backOff + b0, b0 + 1, backOff + b0 + 1, side === -1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  return { outer: makeShell(false), dish: makeShell(true) };
}

/** Sculpted pleated sacred sweet (Modak) with pinched top tip. */
function modakGeo(radius: number, height: number): T.BufferGeometry {
  const segR = 16;
  const segH = 10;
  const pos: number[] = [];
  const idx: number[] = [];
  const stride = segR + 1;
  for (let ih = 0; ih <= segH; ih++) {
    const v = ih / segH;
    // Rounded belly at bottom tapering to pinched finial peak
    const rBase =
      Math.pow(Math.sin(Math.pow(v, 0.56) * Math.PI), 0.72) * (1 - 0.58 * Math.pow(v, 2.2));
    const y = v * height;
    const pleatAmp = 0.08 * Math.sin(v * Math.PI);
    for (let ir = 0; ir <= segR; ir++) {
      const theta = (ir / segR) * Math.PI * 2;
      const r = radius * Math.max(0.002, rBase * (1 + pleatAmp * Math.cos(theta * 8)));
      pos.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
    }
  }
  for (let ih = 0; ih < segH; ih++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = ih * stride + ir;
      const b = a + 1;
      const c = (ih + 1) * stride + ir;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  // Bottom cap
  const ci = pos.length / 3;
  pos.push(0, 0, 0);
  for (let ir = 0; ir < segR; ir++) idx.push(ci, ir, ir + 1);
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Small flame tongue finial (jwala) for the Prabhavali halo arch. */
function flameTongue(height: number, width: number, depth: number): T.BufferGeometry {
  const pts = [
    new T.Vector3(0, 0, 0),
    new T.Vector3(width * 0.12, height * 0.34, 0),
    new T.Vector3(-width * 0.1, height * 0.7, 0),
    new T.Vector3(width * 0.05, height, 0),
  ];
  return taperedTube(
    pts,
    10,
    8,
    (t) => width * 0.42 * Math.sin(Math.pow(1 - t, 0.72) * Math.PI * 0.85) * (1 - 0.82 * t) + 0.001,
    {
      flatten: () => [1, depth / width],
      upHint: new T.Vector3(0, 0, 1),
    },
  );
}

function buildSteppedBase(b: IdolBuilder) {
  // Bottom carved plinth (y: 0 -> 0.018)
  b.box("woodDark", 0.5, 0.018, 0.36, 0, 0.009, 0);
  // Stepped bevel & brass base rail
  b.box("woodTrim", 0.484, 0.007, 0.344, 0, 0.0215, 0);
  b.box("gold", 0.476, 0.003, 0.336, 0, 0.0265, 0);
  // Recessed ornamental waist (kantha)
  b.box("woodDark", 0.456, 0.022, 0.316, 0, 0.039, 0);

  // Carved bronze pilasters & diamond gold rosettes around all four waist sides
  for (const sx of [-1, 1]) {
    for (const x of [-0.18, -0.09, 0, 0.09, 0.18]) {
      b.box("bronzeDark", 0.012, 0.022, 0.005, x, 0.039, sx * 0.159);
    }
    for (const x of [-0.135, -0.045, 0.045, 0.135]) {
      b.addAt(
        "gold",
        new T.OctahedronGeometry(0.006, 0),
        x,
        0.039,
        sx * 0.16,
        0,
        0,
        Math.PI / 4,
        1,
        1,
        0.45,
      );
    }
    for (const z of [-0.11, -0.037, 0.037, 0.11]) {
      b.box("bronzeDark", 0.005, 0.022, 0.012, sx * 0.229, 0.039, z);
    }
    for (const z of [-0.073, 0, 0.073]) {
      b.addAt(
        "gold",
        new T.OctahedronGeometry(0.006, 0),
        sx * 0.23,
        0.039,
        z,
        0,
        Math.PI / 2,
        Math.PI / 4,
        1,
        1,
        0.45,
      );
    }
  }

  // Upper cornice molding & top deck (top exactly at y = 0.068)
  b.box("woodTrim", 0.478, 0.008, 0.338, 0, 0.054, 0);
  b.box("woodDark", 0.492, 0.01, 0.352, 0, 0.063, 0);

  // Subtle inlaid brass border rails flush on pedestal deck perimeter
  const rimY = 0.0682;
  for (const sz of [-1, 1]) b.box("gold", 0.474, 0.0018, 0.004, 0, rimY, sz * 0.166);
  for (const sx of [-1, 1]) b.box("gold", 0.004, 0.0018, 0.336, sx * 0.236, rimY, 0);
  // Corner gold rosette bosses
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.addAt(
        "gold",
        new T.CylinderGeometry(0.011, 0.013, 0.006, 10),
        sx * 0.232,
        0.071,
        sz * 0.162,
      );
      b.sphere("ruby", sx * 0.232, 0.0745, sz * 0.162, 0.0038, 0.0028, 0.0038, 8, 6);
    }
  }
}

function buildDoubleLotusPedestal(b: IdolBuilder) {
  const cz = 0.005;
  const scaleZ = 0.82;

  // Molded lotus core profile (y: 0.068 -> 0.136)
  const lathePts = [
    new T.Vector2(0.0, 0.068),
    new T.Vector2(0.132, 0.068),
    new T.Vector2(0.136, 0.076),
    new T.Vector2(0.108, 0.094),
    new T.Vector2(0.096, 0.103),
    new T.Vector2(0.108, 0.112),
    new T.Vector2(0.132, 0.128),
    new T.Vector2(0.126, 0.136),
    new T.Vector2(0.0, 0.136),
  ];
  b.addAt("bronzeDark", new T.LatheGeometry(lathePts, 28), 0, 0, cz, 0, 0, 0, 1, 1, scaleZ);

  // Gleaming oval seat deck and central calyx gold rings
  b.addAt(
    "brassMid",
    new T.CylinderGeometry(0.124, 0.128, 0.007, 28),
    0,
    0.134,
    cz,
    0,
    0,
    0,
    1,
    1,
    scaleZ,
  );
  b.addAt(
    "gold",
    new T.TorusGeometry(0.101, 0.0046, 8, 32),
    0,
    0.103,
    cz,
    Math.PI / 2,
    0,
    0,
    1,
    scaleZ,
    1,
  );
  b.addAt(
    "gold",
    new T.TorusGeometry(0.126, 0.0032, 8, 32),
    0,
    0.136,
    cz,
    Math.PI / 2,
    0,
    0,
    1,
    scaleZ,
    1,
  );

  // Beaded pearl rim wrapping the lotus waist
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    b.sphere(
      "gold",
      Math.cos(a) * 0.105,
      0.103,
      cz + Math.sin(a) * 0.105 * scaleZ,
      0.0032,
      0.0032,
      0.0032,
      5,
      4,
    );
  }

  // Lower downward-curled lotus petals (18)
  const lowerPetal = sculptedPetal(0.044, 0.042, 0.008, -0.013, 0.006);
  // Upper upward-cupped lotus petals (18)
  const upperPetal = sculptedPetal(0.048, 0.043, 0.0085, 0.014, 0.006);
  // Inner gold accent petals (14)
  const innerPetal = sculptedPetal(0.036, 0.033, 0.006, 0.011, 0.0045);

  const count = 18;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const rx = 0.112;
    const rz = rx * scaleZ;
    const px = Math.sin(a) * rx;
    const pz = cz + Math.cos(a) * rz;
    const yaw = Math.atan2(Math.sin(a) * (1 / rx), Math.cos(a) * (1 / rz));

    // Downward skirt petal
    const mLow = new T.Matrix4()
      .makeTranslation(px, 0.101, pz)
      .multiply(new T.Matrix4().makeRotationY(yaw))
      .multiply(new T.Matrix4().makeRotationX(Math.PI - 0.56));
    b.add("brassMid", lowerPetal.clone(), mLow);

    // Upward crown petal staggered half-step
    const a2 = a + Math.PI / count;
    const px2 = Math.sin(a2) * 0.11;
    const pz2 = cz + Math.cos(a2) * 0.11 * scaleZ;
    const yaw2 = Math.atan2(Math.sin(a2) * (1 / 0.11), Math.cos(a2) * (1 / (0.11 * scaleZ)));
    const mUp = new T.Matrix4()
      .makeTranslation(px2, 0.103, pz2)
      .multiply(new T.Matrix4().makeRotationY(yaw2))
      .multiply(new T.Matrix4().makeRotationX(0.46));
    b.add("brassBody", upperPetal.clone(), mUp);
  }
  lowerPetal.dispose();
  upperPetal.dispose();

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const px = Math.sin(a) * 0.119;
    const pz = cz + Math.cos(a) * 0.119 * scaleZ;
    const yaw = Math.atan2(Math.sin(a) * (1 / 0.119), Math.cos(a) * (1 / (0.119 * scaleZ)));
    const mIn = new T.Matrix4()
      .makeTranslation(px, 0.11, pz)
      .multiply(new T.Matrix4().makeRotationY(yaw))
      .multiply(new T.Matrix4().makeRotationX(0.28));
    b.add("gold", innerPetal.clone(), mIn);
  }
  innerPetal.dispose();

  // Five fresh marigold blossoms resting visibly on the pedestal deck right along the front lotus rim
  for (const [mx, mz] of [
    [-0.108, 0.116],
    [-0.072, 0.132],
    [0.0, 0.14],
    [0.072, 0.132],
    [0.108, 0.116],
  ]) {
    b.sphere("marigold", mx, 0.0765, cz + mz, 0.011, 0.0085, 0.011, 8, 6);
    b.sphere("kumkum", mx, 0.084, cz + mz, 0.0042, 0.0028, 0.0042, 5, 4);
  }
}

function buildPrabhavaliArch(b: IdolBuilder) {
  const z = -0.106;

  // Flanking carved temple pilasters rising from pedestal deck to arch springing
  for (const side of [-1, 1]) {
    const x = side * 0.186;
    b.box("bronzeDark", 0.036, 0.022, 0.03, x, 0.079, z);
    b.box("gold", 0.04, 0.006, 0.034, x, 0.092, z);
    const shaftPts = [
      new T.Vector2(0.0, 0.095),
      new T.Vector2(0.015, 0.095),
      new T.Vector2(0.013, 0.16),
      new T.Vector2(0.016, 0.168),
      new T.Vector2(0.012, 0.175),
      new T.Vector2(0.011, 0.258),
      new T.Vector2(0.018, 0.275),
      new T.Vector2(0.022, 0.288),
      new T.Vector2(0.0, 0.288),
    ];
    b.addAt("bronzeDark", new T.LatheGeometry(shaftPts, 12), x, 0, z);
    b.addAt("gold", new T.TorusGeometry(0.0145, 0.0028, 7, 16), x, 0.168, z, Math.PI / 2);
    b.addAt("gold", new T.TorusGeometry(0.0175, 0.0032, 7, 16), x, 0.286, z, Math.PI / 2);
    // Outward Makara-style decorative bracket scroll
    b.sphere("gold", x + side * 0.019, 0.289, z + 0.006, 0.011, 0.0095, 0.01, 8, 6);
    b.sphere("ruby", x + side * 0.019, 0.289, z + 0.0145, 0.0036, 0.0036, 0.0024, 5, 4);
  }

  // Smooth sacred ogee Prabhavali curve (kept strictly within |x| <= 0.255 with flames)
  const archPts = [
    new T.Vector3(-0.186, 0.285, z),
    new T.Vector3(-0.206, 0.375, z),
    new T.Vector3(-0.204, 0.468, z),
    new T.Vector3(-0.168, 0.556, z),
    new T.Vector3(-0.094, 0.614, z),
    new T.Vector3(0, 0.635, z),
    new T.Vector3(0.094, 0.614, z),
    new T.Vector3(0.168, 0.556, z),
    new T.Vector3(0.204, 0.468, z),
    new T.Vector3(0.206, 0.375, z),
    new T.Vector3(0.186, 0.285, z),
  ];
  const archCurve = new T.CatmullRomCurve3(archPts);

  // Dark oxidized bronze backing band for crisp contrast against the cream pillar
  b.add(
    "bronzeDark",
    taperedTube(archPts, 48, 10, (t) => 0.014 + 0.0032 * Math.sin(t * Math.PI), {
      flatten: () => [0.55, 1.38],
      upHint: new T.Vector3(0, 0, 1),
    }),
  );

  // Raised golden inner rim & outer molding hugging the front face of the arch
  const innerPts = archPts.map((p) => {
    const dir = new T.Vector3(0 - p.x, 0.35 - p.y, 0).normalize();
    return new T.Vector3(p.x + dir.x * 0.016, p.y + dir.y * 0.016, z + 0.007);
  });
  b.add(
    "gold",
    taperedTube(innerPts, 44, 7, () => 0.0042, { upHint: new T.Vector3(0, 0, 1) }),
  );

  const frontTrimPts = archPts.map((p) => new T.Vector3(p.x, p.y, z + 0.0085));
  b.add(
    "gold",
    taperedTube(frontTrimPts, 44, 7, () => 0.0034, { upHint: new T.Vector3(0, 0, 1) }),
  );

  // Pearl bead row running along the bronze face
  for (let i = 1; i < 34; i++) {
    const p = archCurve.getPoint(i / 34);
    b.sphere("gold", p.x, p.y, z + 0.01, 0.0035, 0.0035, 0.0028, 5, 4);
  }

  // 13 radiating sacred flame tongues (jwala) around the arch exterior
  const flameCount = 13;
  for (let i = 0; i < flameCount; i++) {
    const t = 0.09 + (i / (flameCount - 1)) * 0.82;
    if (Math.abs(t - 0.5) < 0.04) continue; // Center apex holds the Kirtimukha crest
    const p = archCurve.getPoint(t);
    const tangent = archCurve.getTangent(t);
    const out = new T.Vector3(-tangent.y, tangent.x, 0).normalize();
    if (out.y * (p.y - 0.34) + out.x * p.x < 0) out.negate();
    const angle = Math.atan2(out.y, out.x) - Math.PI / 2;
    const h = 0.025 + 0.005 * Math.sin(t * Math.PI);
    b.addAt(
      "gold",
      flameTongue(h, 0.012, 0.0075),
      p.x + out.x * 0.013,
      p.y + out.y * 0.013,
      z + 0.002,
      0,
      0,
      angle,
    );
  }

  // Apex lotus / Kirtimukha crest reaching y ~ 0.676
  b.addAt(
    "bronzeDark",
    new T.SphereGeometry(0.021, 14, 10),
    0,
    0.641,
    z + 0.001,
    0,
    0,
    0,
    1.35,
    0.92,
    0.52,
  );
  b.addAt(
    "gold",
    new T.TorusGeometry(0.019, 0.004, 8, 20),
    0,
    0.641,
    z + 0.006,
    0,
    0,
    0,
    1.25,
    0.88,
    0.6,
  );
  b.addAt("gold", flameTongue(0.031, 0.016, 0.01), 0, 0.645, z + 0.003);
  b.sphere("ruby", 0, 0.641, z + 0.011, 0.007, 0.006, 0.0045, 8, 6);
  for (const s of [-1, 1]) {
    b.sphere("gold", s * 0.027, 0.634, z + 0.004, 0.007, 0.0055, 0.005, 7, 5);
  }

  // Inner Shiraschakra (radiant lotus head halo) mounted cleanly to the arch via gold struts
  const hz = z;
  const hy = 0.468;
  b.addAt("bronzeDark", new T.CylinderGeometry(0.088, 0.088, 0.008, 28), 0, hy, hz, Math.PI / 2);
  b.addAt("gold", new T.TorusGeometry(0.089, 0.0042, 8, 32), 0, hy, hz + 0.004);
  b.addAt("gold", new T.TorusGeometry(0.068, 0.0026, 7, 28), 0, hy, hz + 0.005);
  // Decorative rear lotus rosette medallion so the back view is finished 360 degrees
  b.addAt("gold", new T.TorusGeometry(0.089, 0.0036, 7, 28), 0, hy, hz - 0.004);
  b.addAt("gold", new T.TorusGeometry(0.052, 0.0028, 6, 22), 0, hy, hz - 0.005);
  b.addAt("gold", new T.TorusGeometry(0.02, 0.003, 6, 14), 0, hy, hz - 0.0055);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.addAt(
      "gold",
      new T.ConeGeometry(0.008, 0.032, 5),
      Math.cos(a) * 0.036,
      hy + Math.sin(a) * 0.036,
      hz - 0.005,
      0,
      0,
      a - Math.PI / 2,
    );
  }
  b.sphere("brassBody", 0, hy, hz - 0.007, 0.011, 0.011, 0.005, 8, 6);
  // Structural horizontal tie-bars + top & bottom struts attaching halo solidly to arch and back
  for (const side of [-1, 1]) {
    b.box("gold", 0.125, 0.006, 0.006, side * 0.145, hy, hz);
    b.box("bronzeDark", 0.12, 0.01, 0.004, side * 0.145, hy, hz - 0.002);
  }
  b.box("gold", 0.007, 0.09, 0.006, 0, hy + 0.125, hz);
  // Clean vertical stem descending straight from halo rim down into the upper back strut
  b.box("bronzeDark", 0.014, 0.088, 0.01, 0, 0.34, hz);
  b.box("gold", 0.018, 0.005, 0.014, 0, 0.382, hz);
  b.box("bronzeDark", 0.012, 0.014, 0.048, 0, 0.304, hz + 0.022);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.addAt(
      "gold",
      new T.ConeGeometry(0.0045, 0.026, 6),
      Math.cos(a) * 0.098,
      hy + Math.sin(a) * 0.098,
      hz + 0.002,
      0,
      0,
      a - Math.PI / 2,
    );
  }
}

function buildBodyAndDhoti(b: IdolBuilder) {
  // Organic Lambodara torso from seated pelvis up through broad shoulders and sturdy neck
  const torsoProfile = [
    new T.Vector2(0.0, 0.142),
    new T.Vector2(0.096, 0.146),
    new T.Vector2(0.112, 0.175),
    new T.Vector2(0.119, 0.215),
    new T.Vector2(0.122, 0.252), // generous lower belly
    new T.Vector2(0.111, 0.292),
    new T.Vector2(0.098, 0.324),
    new T.Vector2(0.106, 0.354), // broad unified chest
    new T.Vector2(0.098, 0.376), // sloped shoulders
    new T.Vector2(0.062, 0.394), // neck base
    new T.Vector2(0.056, 0.415),
    new T.Vector2(0.0, 0.416),
  ];
  b.addAt("brassBody", new T.LatheGeometry(torsoProfile, 30), 0, 0, 0.008, 0, 0, 0, 1.0, 1.0, 0.87);

  // Softly protruding sculpted front potbelly dome + subtle navel recess
  b.sphere("brassBody", 0, 0.246, 0.044, 0.106, 0.086, 0.082, 22, 16);
  // Subtle blended pectoral fullness (no protruding sphere puffs)
  for (const s of [-1, 1]) {
    b.sphere("brassBody", s * 0.042, 0.348, 0.062, 0.048, 0.026, 0.022, 12, 10);
  }
  // Navel dimple ring and recessed shadow center
  b.addAt("brassMid", new T.TorusGeometry(0.0085, 0.0022, 6, 12), 0, 0.246, 0.124, -0.05);
  b.sphere("bronzeDark", 0, 0.246, 0.123, 0.0055, 0.005, 0.003, 7, 5);

  // Lower crimson silk dhoti wrap across hips
  const dhotiHip = [
    new T.Vector2(0.094, 0.142),
    new T.Vector2(0.117, 0.168),
    new T.Vector2(0.124, 0.198),
    new T.Vector2(0.121, 0.214),
    new T.Vector2(0.095, 0.214),
  ];
  b.addAt("dhotiCrimson", new T.LatheGeometry(dhotiHip, 28), 0, 0, 0.009, 0, 0, 0, 1.03, 1.0, 0.91);

  // Folded seated legs (Sukhasana / Lalitasana) wrapped in crimson dhoti + exposed ankles/feet
  // Viewer's left (-X) = Ganesha's right leg, forward outer fold
  const rThigh = [
    new T.Vector3(-0.055, 0.194, 0.014),
    new T.Vector3(-0.112, 0.184, 0.045),
    new T.Vector3(-0.122, 0.168, 0.087),
  ];
  b.add(
    "dhotiCrimson",
    taperedTube(rThigh, 14, 14, (t) => 0.048 - 0.006 * t, { flatten: () => [0.95, 1.02] }),
  );
  // Smooth rounded draped knee cap eliminating any flat cylinder seam
  b.sphere("dhotiCrimson", -0.121, 0.168, 0.088, 0.043, 0.042, 0.042, 14, 10);
  // Draped gold border hugging right knee seam cleanly
  b.addAt("gold", new T.TorusGeometry(0.041, 0.0038, 7, 18), -0.114, 0.166, 0.093, 0.18, 0.62, 0);
  // Right lower shin & ankle tucked forward-inward
  const rShin = [
    new T.Vector3(-0.118, 0.166, 0.09),
    new T.Vector3(-0.072, 0.156, 0.114),
    new T.Vector3(-0.022, 0.153, 0.114),
  ];
  b.add(
    "brassBody",
    taperedTube(rShin, 12, 12, (t) => 0.036 - 0.012 * t),
  );
  // Gold beaded anklet (nupura)
  b.addAt(
    "gold",
    new T.TorusGeometry(0.026, 0.0042, 7, 16),
    -0.028,
    0.154,
    0.114,
    0,
    Math.PI / 2 - 0.08,
    0,
  );
  // Sculpted right foot resting flat-forward
  b.sphere("brassBody", -0.004, 0.152, 0.119, 0.03, 0.017, 0.02, 12, 8, 0, -0.18, 0);
  for (let i = 0; i < 4; i++) {
    b.sphere(
      "brassMid",
      0.018,
      0.149 - i * 0.0005,
      0.109 + i * 0.0065,
      0.006,
      0.0052,
      0.0066,
      6,
      5,
    );
  }

  // Viewer's right (+X) = Ganesha's left leg, tucked slightly behind inside right fold
  const lThigh = [
    new T.Vector3(0.055, 0.194, 0.014),
    new T.Vector3(0.112, 0.184, 0.045),
    new T.Vector3(0.121, 0.168, 0.086),
  ];
  b.add(
    "dhotiCrimson",
    taperedTube(lThigh, 14, 14, (t) => 0.048 - 0.006 * t, { flatten: () => [0.95, 1.02] }),
  );
  b.sphere("dhotiCrimson", 0.12, 0.168, 0.087, 0.043, 0.042, 0.042, 14, 10);
  b.addAt("gold", new T.TorusGeometry(0.041, 0.0038, 7, 18), 0.113, 0.166, 0.091, 0.18, -0.62, 0);
  const lShin = [
    new T.Vector3(0.116, 0.166, 0.088),
    new T.Vector3(0.072, 0.156, 0.098),
    new T.Vector3(0.026, 0.153, 0.088),
  ];
  b.add(
    "brassBody",
    taperedTube(lShin, 12, 12, (t) => 0.035 - 0.011 * t),
  );
  b.addAt(
    "gold",
    new T.TorusGeometry(0.025, 0.004, 7, 16),
    0.035,
    0.154,
    0.09,
    0,
    Math.PI / 2 + 0.18,
    0,
  );

  // Subtle sculpted cloth folds across thighs
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      b.addAt(
        "dhotiCrimson",
        new T.TorusGeometry(0.046 - i * 0.001, 0.003, 6, 14, Math.PI * 0.9),
        s * (0.08 + i * 0.014),
        0.184 - i * 0.005,
        0.042 + i * 0.015,
        0.15,
        s * 0.72,
        -0.4,
      );
    }
  }

  // Front pleated kachcha dhoti fan draping gracefully over the lotus rim
  for (let i = -3; i <= 3; i++) {
    const spread = i * 0.0072;
    const pleatPts = [
      new T.Vector3(spread * 0.55, 0.205, 0.112),
      new T.Vector3(spread * 0.85, 0.156, 0.132 + (i % 2 === 0 ? 0.003 : -0.001)),
      new T.Vector3(spread * 1.15, 0.104, 0.126 + (i % 2 === 0 ? 0.0025 : -0.001)),
    ];
    b.add(
      Math.abs(i) === 3 ? "gold" : "dhotiCrimson",
      taperedTube(pleatPts, 10, 6, (t) => 0.0048 + 0.002 * t, { flatten: () => [0.65, 1.35] }),
    );
  }
  b.box("gold", 0.056, 0.006, 0.009, 0, 0.103, 0.126);

  // Udara-bandha (jeweled golden waist belt snug beneath the belly curve)
  const beltPts: T.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    beltPts.push(
      new T.Vector3(Math.sin(a) * 0.125, 0.214 + Math.cos(a) * -0.006, 0.011 + Math.cos(a) * 0.118),
    );
  }
  b.add(
    "gold",
    taperedTube(beltPts, 32, 8, () => 0.0072, { capStart: false, capEnd: false }),
  );
  for (let i = -7; i <= 7; i++) {
    const a = i * 0.16;
    b.sphere(
      "gold",
      Math.sin(a) * 0.126,
      0.205,
      0.011 + Math.cos(a) * 0.12,
      0.0032,
      0.0032,
      0.0032,
      5,
      4,
    );
  }
  b.addAt("gold", new T.CylinderGeometry(0.016, 0.019, 0.008, 12), 0, 0.21, 0.131, Math.PI / 2);
  b.sphere("ruby", 0, 0.21, 0.136, 0.0085, 0.0085, 0.005, 8, 6);

  // Sacred Thread (Yajnopavita): over Ganesha's LEFT shoulder (+X) down to RIGHT hip (-X), wrapping cleanly outside back
  const threadPts = [
    new T.Vector3(0.068, 0.379, 0.018),
    new T.Vector3(0.066, 0.35, 0.074),
    new T.Vector3(0.036, 0.304, 0.114),
    new T.Vector3(-0.022, 0.258, 0.132),
    new T.Vector3(-0.08, 0.228, 0.107),
    new T.Vector3(-0.121, 0.218, 0.036),
    new T.Vector3(-0.112, 0.236, -0.058),
    new T.Vector3(-0.064, 0.278, -0.088),
    new T.Vector3(-0.012, 0.324, -0.086),
    new T.Vector3(0.04, 0.362, -0.068),
    new T.Vector3(0.068, 0.379, 0.018),
  ];
  b.add(
    "gold",
    taperedTube(threadPts, 42, 6, () => 0.0038, { capStart: false, capEnd: false }),
  );
  const threadPts2 = threadPts.map(
    (p) => new T.Vector3(p.x + 0.003, p.y - 0.003, p.z + (p.z < 0 ? -0.001 : 0.001)),
  );
  b.add(
    "bronzeDark",
    taperedTube(threadPts2, 38, 5, () => 0.002, { capStart: false, capEnd: false }),
  );

  // Tight beaded choker necklace (kanthahara)
  const chokerPts: T.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    chokerPts.push(
      new T.Vector3(
        Math.sin(a) * 0.07,
        0.391 - Math.max(0, Math.cos(a)) * 0.011,
        0.016 + Math.cos(a) * 0.064,
      ),
    );
  }
  b.add(
    "gold",
    taperedTube(chokerPts, 28, 6, () => 0.0052, { capStart: false, capEnd: false }),
  );
  for (let i = -6; i <= 6; i++) {
    const a = i * 0.2;
    b.sphere(
      i % 2 === 0 ? "gold" : "ruby",
      Math.sin(a) * 0.073,
      0.382 - Math.cos(a) * 0.01,
      0.017 + Math.cos(a) * 0.067,
      0.004,
      0.004,
      0.0036,
      5,
      4,
    );
  }

  // Long beaded chest garland (haaram / mala) cleanly proud of chest & belly
  const malaPts = [
    new T.Vector3(-0.078, 0.384, 0.028),
    new T.Vector3(-0.075, 0.348, 0.082),
    new T.Vector3(-0.048, 0.312, 0.114),
    new T.Vector3(0, 0.296, 0.123),
    new T.Vector3(0.048, 0.312, 0.114),
    new T.Vector3(0.075, 0.348, 0.082),
    new T.Vector3(0.078, 0.384, 0.028),
  ];
  const malaCurve = new T.CatmullRomCurve3(malaPts);
  b.add(
    "gold",
    taperedTube(malaPts, 26, 6, () => 0.0044),
  );
  for (let i = 1; i < 19; i++) {
    const p = malaCurve.getPoint(i / 19);
    b.sphere(i % 4 === 0 ? "emerald" : "gold", p.x, p.y, p.z + 0.0015, 0.0056, 0.0056, 0.005, 6, 5);
  }
  // Ornate central teardrop ruby pendant clearly resting on upper belly/sternum
  b.sphere("gold", 0, 0.289, 0.125, 0.0125, 0.015, 0.0068, 9, 7);
  b.sphere("ruby", 0, 0.288, 0.1305, 0.0074, 0.0095, 0.0045, 7, 5);
}

function buildHeadTrunkAndCrown(b: IdolBuilder) {
  const hy = 0.456;
  const hz = 0.02;

  // Sculpted elephant cranium with subtle twin forehead domes (kumbha) and cheeks
  const headGeo = new T.SphereGeometry(1, 30, 22);
  const pos = headGeo.getAttribute("position") as T.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    if (y > 0.25) {
      const kumbha = Math.exp(
        -Math.pow((Math.abs(x) - 0.36) * 3.1, 2) - Math.pow((z - 0.22) * 2.5, 2),
      );
      y += kumbha * 0.068;
    }
    if (y < 0.05 && y > -0.65 && z > 0.05) {
      const cheek = Math.exp(
        -Math.pow((Math.abs(x) - 0.56) * 2.8, 2) - Math.pow((y + 0.22) * 2.5, 2),
      );
      x += Math.sign(x) * cheek * 0.085;
      z += cheek * 0.075;
    }
    if (y < -0.5) {
      const squeeze = 1 - Math.abs(y + 0.5) * 0.28;
      x *= squeeze;
      z *= squeeze;
    }
    pos.setXYZ(i, x * 0.079, y * 0.078, z * 0.075);
  }
  headGeo.computeVertexNormals();
  b.addAt("brassBody", headGeo, 0, hy, hz);

  // Cupped fan-shaped elephant ears (Shurpakarna) with warm recessed dish & gold earrings
  for (const side of [-1, 1] as const) {
    const ear = sculptedEar(side);
    const earMatrix = new T.Matrix4()
      .makeTranslation(side * 0.068, hy - 0.002, hz - 0.008)
      .multiply(new T.Matrix4().makeRotationY(-side * 0.28))
      .multiply(new T.Matrix4().makeRotationZ(-side * 0.05));
    b.add("brassBody", ear.outer, earMatrix);
    b.add("brassMid", ear.dish, earMatrix);

    // Delicate gold edge trim along upper ear arch
    const trimPts = [
      new T.Vector3(side * 0.076, hy + 0.048, hz - 0.002),
      new T.Vector3(side * 0.118, hy + 0.068, hz + 0.008),
      new T.Vector3(side * 0.155, hy + 0.036, hz + 0.018),
      new T.Vector3(side * 0.153, hy - 0.012, hz + 0.014),
    ];
    b.add(
      "gold",
      taperedTube(trimPts, 14, 6, () => 0.003),
    );

    // Hanging gold earring (karnakundala) with tiny ruby stud
    b.addAt(
      "gold",
      new T.TorusGeometry(0.011, 0.003, 7, 14),
      side * 0.095,
      hy - 0.062,
      hz + 0.006,
      0,
      -side * 0.25,
      0,
    );
    b.sphere("ruby", side * 0.096, hy - 0.069, hz + 0.009, 0.0044, 0.0044, 0.0034, 6, 5);
  }

  // Serene gently arched brow ridges & half-lidded lotus eyes (kamala-nayana)
  for (const side of [-1, 1]) {
    const browPts = [
      new T.Vector3(side * 0.019, hy + 0.028, hz + 0.073),
      new T.Vector3(side * 0.041, hy + 0.032, hz + 0.068),
      new T.Vector3(side * 0.062, hy + 0.024, hz + 0.052),
    ];
    b.add(
      "brassMid",
      taperedTube(browPts, 10, 6, (t) => 0.0034 * (1 - 0.25 * Math.abs(t - 0.45))),
    );

    const ex = side * 0.04;
    const ey = hy + 0.014;
    const ez = hz + 0.065;
    const eyeYaw = side * 0.48;
    // Recessed bronze rim + calm narrow almond sclera + dark iris + gentle upper lid
    b.sphere("bronzeDark", ex, ey, ez, 0.0156, 0.0082, 0.0062, 10, 8, 0, eyeYaw, -side * 0.05);
    b.sphere(
      "eyeWhite",
      ex + side * 0.001,
      ey - 0.0005,
      ez + 0.0032,
      0.0128,
      0.0056,
      0.0048,
      10,
      8,
      0,
      eyeYaw,
      -side * 0.05,
    );
    b.sphere(
      "obsidian",
      ex + side * 0.0018,
      ey - 0.0006,
      ez + 0.0064,
      0.007,
      0.0052,
      0.0038,
      9,
      7,
      0,
      eyeYaw,
      0,
    );
    // Tiny upper white reflection glint dot for lifelike warmth
    b.sphere(
      "eyeWhite",
      ex + side * 0.0044,
      ey + 0.0012,
      ez + 0.0094,
      0.0016,
      0.0016,
      0.0012,
      5,
      4,
    );
    // Gently lowered sculpted upper eyelid framing a peaceful serene gaze
    b.addAt(
      "brassBody",
      new T.TorusGeometry(0.0138, 0.0032, 6, 12, Math.PI),
      ex,
      ey + 0.0008,
      ez + 0.0048,
      0.3,
      eyeYaw,
      -side * 0.04,
    );
  }

  // Forehead Tilak / Tripundra (3 curved sandalwood bars + bright vermilion kumkum bindi)
  for (let i = -1; i <= 1; i++) {
    const ty = hy + 0.04 + i * 0.0058;
    const tzBase = hz + 0.066 - Math.abs(i) * 0.002;
    const barPts = [
      new T.Vector3(-0.025, ty - 0.0015, tzBase - 0.001),
      new T.Vector3(0, ty + 0.001, tzBase + 0.009),
      new T.Vector3(0.025, ty - 0.0015, tzBase - 0.001),
    ];
    b.add(
      "ivory",
      taperedTube(barPts, 10, 6, () => 0.0018),
    );
  }
  b.sphere("gold", 0, hy + 0.04, hz + 0.0755, 0.0064, 0.0064, 0.003, 8, 6);
  b.sphere("kumkum", 0, hy + 0.04, hz + 0.0772, 0.0048, 0.0048, 0.0028, 8, 6);

  // Graceful tapered, ridged, leftward-curling trunk (Vamamukhi) clearing eyes, tilak & tusks
  const trunkPts = [
    new T.Vector3(0, hy - 0.006, hz + 0.064),
    new T.Vector3(0, hy - 0.036, hz + 0.095),
    new T.Vector3(0.003, hy - 0.08, hz + 0.114),
    new T.Vector3(0.015, hy - 0.122, hz + 0.124),
    new T.Vector3(0.042, hy - 0.149, hz + 0.124),
    new T.Vector3(0.072, hy - 0.148, hz + 0.118),
    new T.Vector3(0.088, hy - 0.132, hz + 0.106),
  ];
  const trunkCurve = new T.CatmullRomCurve3(trunkPts);
  b.add(
    "brassBody",
    taperedTube(
      trunkPts,
      36,
      16,
      (t) => {
        const base = 0.025 * Math.pow(1 - t, 0.65) + 0.0095;
        const flare = t > 0.86 ? ((t - 0.86) / 0.14) * 0.0034 : 0;
        const bridgeWiden = t < 0.16 ? Math.pow(1 - t / 0.16, 1.4) * 0.0035 : 0;
        return base + flare + bridgeWiden;
      },
      {
        flatten: (t) => [1.02 - 0.08 * t, 0.96 + 0.05 * t],
        upHint: new T.Vector3(1, 0, 0),
        ridgeFn: (t) => (t > 0.16 && t < 0.78 ? 1 + 0.045 * Math.sin(t * Math.PI * 16) : 1),
      },
    ),
  );
  // Subtle recessed nostril hollows at trunk tip
  const tip = trunkCurve.getPoint(0.99);
  for (const s of [-1, 1]) {
    b.sphere(
      "bronzeDark",
      tip.x + s * 0.003,
      tip.y - 0.003,
      tip.z + 0.006,
      0.003,
      0.0028,
      0.0028,
      5,
      4,
    );
  }
  // Ornate gold trunk collar bands sized tightly to the tapered trunk profile
  for (const [t, rScale] of [
    [0.24, 0.0226],
    [0.74, 0.0156],
  ]) {
    const p = trunkCurve.getPoint(t);
    const tang = trunkCurve.getTangent(t).normalize();
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), tang);
    const m = new T.Matrix4().compose(p, q, new T.Vector3(1, 1, 1));
    b.add("gold", new T.TorusGeometry(rScale, 0.0028, 7, 18), m);
  }

  // Tusks (Ekadanta): Ganesha's RIGHT (-X, viewer's left) is BROKEN; LEFT (+X) is INTACT!
  const rightTusk = [
    new T.Vector3(-0.036, hy - 0.034, hz + 0.058),
    new T.Vector3(-0.052, hy - 0.043, hz + 0.078),
    new T.Vector3(-0.062, hy - 0.045, hz + 0.092),
  ];
  b.add(
    "ivory",
    taperedTube(rightTusk, 10, 10, (t) => 0.0112 - 0.0032 * t),
  );
  b.addAt(
    "gold",
    new T.TorusGeometry(0.0124, 0.0028, 6, 14),
    -0.039,
    hy - 0.036,
    hz + 0.062,
    0.3,
    -0.58,
    0,
  );

  const leftTusk = [
    new T.Vector3(0.036, hy - 0.034, hz + 0.058),
    new T.Vector3(0.055, hy - 0.046, hz + 0.078),
    new T.Vector3(0.074, hy - 0.042, hz + 0.096),
    new T.Vector3(0.082, hy - 0.022, hz + 0.106),
  ];
  b.add(
    "ivory",
    taperedTube(leftTusk, 16, 10, (t) => 0.0114 * Math.pow(1 - t, 0.72) + 0.0016),
  );
  b.addAt(
    "gold",
    new T.TorusGeometry(0.0124, 0.0028, 6, 14),
    0.039,
    hy - 0.036,
    hz + 0.062,
    0.3,
    0.58,
    0,
  );

  // Tiered Kiritamukuta crown tilted subtly backward to sit flush on skull
  const crownPivot = new T.Matrix4()
    .makeTranslation(0, hy + 0.056, hz - 0.002)
    .multiply(new T.Matrix4().makeRotationX(-0.08));

  const addCrown = (
    key: MatKey,
    geo: T.BufferGeometry,
    y = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) => {
    const local = new T.Matrix4().compose(
      new T.Vector3(0, y, 0),
      new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)),
      new T.Vector3(sx, sy, sz),
    );
    b.add(key, geo, crownPivot.clone().multiply(local));
  };

  // Multi-tier turned crown body alternating gold lotus moldings & bronze recesses
  const crownGold = [
    new T.Vector2(0.0, 0.0),
    new T.Vector2(0.069, 0.0),
    new T.Vector2(0.0725, 0.012),
    new T.Vector2(0.062, 0.022),
    new T.Vector2(0.0585, 0.044),
    new T.Vector2(0.0505, 0.052),
    new T.Vector2(0.0465, 0.072),
    new T.Vector2(0.0355, 0.082),
    new T.Vector2(0.0315, 0.095),
    new T.Vector2(0.018, 0.104),
    new T.Vector2(0.011, 0.108),
    new T.Vector2(0.0165, 0.116),
    new T.Vector2(0.009, 0.123),
    new T.Vector2(0.001, 0.132), // kalasha spire peak
  ];
  addCrown("gold", new T.LatheGeometry(crownGold, 24));

  // Recessed dark bronze decorative tier collars & gold fluted ridges
  for (const [y, r, h, flutes] of [
    [0.028, 0.0608, 0.012, 16],
    [0.058, 0.0492, 0.01, 14],
    [0.085, 0.0348, 0.008, 12],
  ]) {
    addCrown("bronzeDark", new T.CylinderGeometry(r * 0.96, r, h, 20), y);
    for (let i = 0; i < flutes; i++) {
      const a = (i / flutes) * Math.PI * 2;
      const ribM = crownPivot
        .clone()
        .multiply(new T.Matrix4().makeTranslation(Math.sin(a) * r, y + h * 0.95, Math.cos(a) * r))
        .multiply(new T.Matrix4().makeRotationY(a));
      b.add("gold", new T.ConeGeometry(0.0055, 0.014, 5), ribM);
    }
  }

  // Beaded forehead band (lalata-patta) + scalloped jewel crests
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const local = new T.Matrix4().makeTranslation(Math.sin(a) * 0.072, 0.008, Math.cos(a) * 0.072);
    b.add("gold", new T.SphereGeometry(0.0044, 5, 4), crownPivot.clone().multiply(local));
  }
  for (const [ang, key, h] of [
    [0, "ruby", 0.029],
    [-0.58, "emerald", 0.021],
    [0.58, "emerald", 0.021],
    [-1.18, "gold", 0.016],
    [1.18, "gold", 0.016],
  ] as const) {
    const lx = Math.sin(ang) * 0.071;
    const lz = Math.cos(ang) * 0.071;
    const peakM = crownPivot
      .clone()
      .multiply(new T.Matrix4().makeTranslation(lx, 0.022, lz))
      .multiply(new T.Matrix4().makeRotationY(ang));
    b.add("gold", new T.ConeGeometry(0.011, h, 6), peakM);
    const gemM = crownPivot
      .clone()
      .multiply(new T.Matrix4().makeTranslation(lx * 1.045, 0.016, lz * 1.045));
    b.add(key, new T.SphereGeometry(key === "ruby" ? 0.0072 : 0.0052, 7, 5), gemM);
  }
}

function buildKeyura(b: IdolBuilder, pos: T.Vector3, axis: T.Vector3, facing: T.Vector3) {
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), axis.clone().normalize());
  const ringM = new T.Matrix4().compose(pos, q, new T.Vector3(1, 1, 1));
  b.add(
    "gold",
    new T.TorusGeometry(0.027, 0.0045, 7, 16),
    ringM.clone().multiply(new T.Matrix4().makeRotationX(Math.PI / 2)),
  );
  const crestPos = pos.clone().addScaledVector(facing.clone().normalize(), 0.029);
  b.sphere("gold", crestPos.x, crestPos.y + 0.008, crestPos.z, 0.009, 0.013, 0.006, 8, 6);
  b.sphere(
    "ruby",
    crestPos.x,
    crestPos.y + 0.008,
    crestPos.z + facing.z * 0.005,
    0.0045,
    0.0055,
    0.0032,
    6,
    5,
  );
}

function buildFourArmsAndAttributes(b: IdolBuilder) {
  // === BACK UPPER RIGHT ARM (-X, viewer's left) -> holding Ankusha (goad) ===
  const urPts = [
    new T.Vector3(-0.08, 0.354, -0.022),
    new T.Vector3(-0.15, 0.324, -0.02),
    new T.Vector3(-0.186, 0.368, 0.018),
    new T.Vector3(-0.184, 0.422, 0.044),
  ];
  b.add(
    "brassBody",
    taperedTube(urPts, 20, 12, (t) => 0.026 - 0.009 * t),
  );
  buildKeyura(
    b,
    new T.Vector3(-0.118, 0.338, -0.022),
    new T.Vector3(-1, -0.45, 0),
    new T.Vector3(0, 0, 1),
  );
  b.addAt(
    "gold",
    new T.TorusGeometry(0.0195, 0.0036, 7, 14),
    -0.184,
    0.412,
    0.041,
    Math.PI / 2 - 0.2,
  );
  b.sphere("brassBody", -0.184, 0.43, 0.046, 0.017, 0.018, 0.015, 10, 8);

  // Ankusha (elephant goad): ornate gold shaft + vertical spear point + curved hook
  const ankPivot = new T.Matrix4()
    .makeTranslation(-0.184, 0.432, 0.048)
    .multiply(new T.Matrix4().makeRotationZ(0.14))
    .multiply(new T.Matrix4().makeRotationX(0.06));
  const addAnk = (
    key: MatKey,
    geo: T.BufferGeometry,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    const m = ankPivot
      .clone()
      .multiply(
        new T.Matrix4().compose(
          new T.Vector3(x, y, z),
          new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)),
          new T.Vector3(1, 1, 1),
        ),
      );
    b.add(key, geo, m);
  };
  addAnk("gold", new T.CylinderGeometry(0.0042, 0.005, 0.145, 8), 0, 0.018, 0);
  addAnk("gold", new T.SphereGeometry(0.0085, 8, 6), 0, -0.056, 0);
  addAnk("gold", new T.TorusGeometry(0.0085, 0.0026, 6, 12), 0, 0.066, 0, Math.PI / 2);
  addAnk("emerald", new T.SphereGeometry(0.0055, 7, 6), 0, 0.066, 0.006);
  // Top spear blade
  addAnk("gold", new T.ConeGeometry(0.0068, 0.04, 6), 0, 0.106, 0);
  // Iconic curved elephant goad hook curving inward-downward
  const hookPts = [
    new T.Vector3(0, 0.072, 0),
    new T.Vector3(0.022, 0.088, 0),
    new T.Vector3(0.036, 0.074, 0),
    new T.Vector3(0.029, 0.05, 0),
  ];
  b.add(
    "gold",
    taperedTube(hookPts, 14, 7, (t) => 0.0062 * (1 - 0.72 * t) + 0.001),
    ankPivot,
  );

  // === BACK UPPER LEFT ARM (+X, viewer's right) -> holding Pasha (sacred noose) ===
  const ulPts = [
    new T.Vector3(0.08, 0.354, -0.022),
    new T.Vector3(0.15, 0.324, -0.02),
    new T.Vector3(0.186, 0.368, 0.018),
    new T.Vector3(0.184, 0.422, 0.044),
  ];
  b.add(
    "brassBody",
    taperedTube(ulPts, 20, 12, (t) => 0.026 - 0.009 * t),
  );
  buildKeyura(
    b,
    new T.Vector3(0.118, 0.338, -0.022),
    new T.Vector3(1, -0.45, 0),
    new T.Vector3(0, 0, 1),
  );
  b.addAt(
    "gold",
    new T.TorusGeometry(0.0195, 0.0036, 7, 14),
    0.184,
    0.412,
    0.041,
    Math.PI / 2 - 0.2,
  );
  b.sphere("brassBody", 0.184, 0.43, 0.046, 0.017, 0.018, 0.015, 10, 8);

  // Pasha (braided gold sacred noose loop)
  const pashaM = new T.Matrix4()
    .makeTranslation(0.186, 0.474, 0.05)
    .multiply(new T.Matrix4().makeRotationZ(-0.18))
    .multiply(new T.Matrix4().makeRotationY(-0.22));
  b.add("gold", new T.TorusGeometry(0.028, 0.0046, 8, 22), pashaM);
  b.add(
    "bronzeDark",
    new T.TorusGeometry(0.022, 0.0026, 6, 20),
    pashaM.clone().multiply(new T.Matrix4().makeTranslation(0, -0.002, 0.002)),
  );
  // Handle stem & decorative knot collar with emerald jewel
  b.add(
    "gold",
    new T.CylinderGeometry(0.0055, 0.006, 0.05, 8),
    pashaM.clone().multiply(new T.Matrix4().makeTranslation(0, -0.044, 0)),
  );
  b.add(
    "emerald",
    new T.SphereGeometry(0.0062, 7, 6),
    pashaM.clone().multiply(new T.Matrix4().makeTranslation(0, -0.028, 0.006)),
  );

  // === FRONT LOWER RIGHT ARM (-X, viewer's left) -> Abhaya Mudra (blessing palm) ===
  const frPts = [
    new T.Vector3(-0.092, 0.352, 0.014),
    new T.Vector3(-0.142, 0.264, 0.028),
    new T.Vector3(-0.122, 0.268, 0.098),
    new T.Vector3(-0.114, 0.282, 0.118),
  ];
  b.add(
    "brassBody",
    taperedTube(frPts, 20, 12, (t) => 0.029 - 0.011 * t),
  );
  buildKeyura(
    b,
    new T.Vector3(-0.114, 0.314, 0.02),
    new T.Vector3(-0.55, -1, 0.18),
    new T.Vector3(0, 0, 1),
  );
  b.addAt("gold", new T.TorusGeometry(0.02, 0.0038, 7, 14), -0.117, 0.277, 0.112, 0.72, 0.2, 0);
  // Sculpted open upright palm facing viewer (+Z)
  b.sphere("brassBody", -0.112, 0.304, 0.12, 0.019, 0.023, 0.009, 12, 10, -0.12, 0.08, -0.05);
  // Four upright sculpted blessing fingers + thumb (graceful slightly closed posture)
  for (let i = 0; i < 4; i++) {
    const fx = -0.1225 + i * 0.0072;
    const fh = i === 1 || i === 2 ? 0.026 : i === 0 ? 0.021 : 0.018;
    b.addAt(
      "brassBody",
      new T.CapsuleGeometry(0.0033, fh * 0.72, 5, 8),
      fx,
      0.326 + fh * 0.22,
      0.121,
      0.06,
      0,
      0.03 - i * 0.02,
    );
  }
  b.addAt(
    "brassBody",
    new T.CapsuleGeometry(0.0038, 0.014, 5, 8),
    -0.092,
    0.306,
    0.122,
    0.06,
    0,
    -0.62,
  );
  // Sacred blessing lotus/kumkum emblem centered on palm
  b.sphere("kumkum", -0.112, 0.303, 0.1285, 0.0052, 0.0052, 0.0024, 7, 6);

  // === FRONT LOWER LEFT ARM (+X, viewer's right) -> cradling Modak bowl ===
  const flPts = [
    new T.Vector3(0.092, 0.352, 0.014),
    new T.Vector3(0.144, 0.264, 0.028),
    new T.Vector3(0.116, 0.262, 0.094),
    new T.Vector3(0.092, 0.273, 0.116),
  ];
  b.add(
    "brassBody",
    taperedTube(flPts, 20, 12, (t) => 0.029 - 0.011 * t),
  );
  buildKeyura(
    b,
    new T.Vector3(0.114, 0.314, 0.02),
    new T.Vector3(0.55, -1, 0.18),
    new T.Vector3(0, 0, 1),
  );
  b.addAt("gold", new T.TorusGeometry(0.02, 0.0038, 7, 14), 0.104, 0.268, 0.106, 0.72, -0.3, 0);
  // Cupped palm under bowl
  b.sphere("brassBody", 0.088, 0.275, 0.12, 0.022, 0.01, 0.022, 12, 8);
  for (let i = 0; i < 4; i++) {
    const a = -0.55 + i * 0.35;
    b.addAt(
      "brassBody",
      new T.CapsuleGeometry(0.0033, 0.012, 4, 7),
      0.088 + Math.sin(a) * 0.026,
      0.281,
      0.12 + Math.cos(a) * 0.026,
      -0.65,
      a,
      0,
    );
  }

  // Shallow fluted brass Modak bowl (prasad plate)
  const bx = 0.088;
  const by = 0.28;
  const bz = 0.12;
  const bowlPts = [
    new T.Vector2(0.0, 0.0),
    new T.Vector2(0.018, 0.0),
    new T.Vector2(0.032, 0.008),
    new T.Vector2(0.036, 0.015),
    new T.Vector2(0.031, 0.015),
    new T.Vector2(0.026, 0.007),
    new T.Vector2(0.0, 0.005),
  ];
  b.addAt("gold", new T.LatheGeometry(bowlPts, 20), bx, by, bz);

  // Pyramid of 5 sculpted fluted Modaks in the bowl (top modak meets trunk curl!)
  const modakOne = modakGeo(0.0115, 0.019);
  for (const [ox, oy, oz] of [
    [-0.012, 0.006, 0.009],
    [0.012, 0.006, 0.009],
    [-0.01, 0.006, -0.01],
    [0.011, 0.006, -0.009],
    [0, 0.018, 0.0],
  ]) {
    b.addAt("modak", modakOne.clone(), bx + ox, by + oy, bz + oz);
  }
  modakOne.dispose();
}

function buildMushikaAndDiyas(b: IdolBuilder) {
  // === Mushika (seated brass mouse vahana) on front-left pedestal shelf ===
  const mp = new T.Matrix4()
    .makeTranslation(-0.15, 0.068, 0.138)
    .multiply(new T.Matrix4().makeRotationY(0.75));
  const addM = (
    key: MatKey,
    geo: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) => {
    const m = mp
      .clone()
      .multiply(
        new T.Matrix4().compose(
          new T.Vector3(x, y, z),
          new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)),
          new T.Vector3(sx, sy, sz),
        ),
      );
    b.add(key, geo, m);
  };
  // Plump seated body, haunches, head & tapered snout
  addM(
    "brassBody",
    new T.SphereGeometry(1, 12, 10),
    0,
    0.015,
    -0.004,
    0.25,
    0,
    0,
    0.016,
    0.015,
    0.022,
  );
  addM(
    "brassBody",
    new T.SphereGeometry(1, 10, 8),
    0,
    0.025,
    0.017,
    0.15,
    0,
    0,
    0.0115,
    0.01,
    0.016,
  );
  // Cute round cupped ears
  for (const s of [-1, 1]) {
    addM(
      "brassBody",
      new T.CylinderGeometry(0.0075, 0.0075, 0.003, 10),
      s * 0.0085,
      0.036,
      0.012,
      Math.PI / 2 - 0.3,
      s * 0.35,
      0,
    );
    addM(
      "bronzeDark",
      new T.CylinderGeometry(0.005, 0.005, 0.0025, 8),
      s * 0.0085,
      0.036,
      0.0135,
      Math.PI / 2 - 0.3,
      s * 0.35,
      0,
    );
    addM("obsidian", new T.SphereGeometry(0.0022, 6, 5), s * 0.0068, 0.028, 0.026);
  }
  addM("obsidian", new T.SphereGeometry(0.0026, 6, 5), 0, 0.024, 0.033);
  // Tiny front paws holding a miniature modak offering
  addM("modak", modakGeo(0.0058, 0.0095), 0, 0.008, 0.023);
  // Curled tapered tail wrapping gently behind
  const tailPts = [
    new T.Vector3(0, 0.008, -0.023),
    new T.Vector3(-0.014, 0.005, -0.032),
    new T.Vector3(-0.023, 0.005, -0.016),
    new T.Vector3(-0.021, 0.005, 0.004),
  ];
  b.add(
    "brassMid",
    taperedTube(tailPts, 12, 6, (t) => 0.0036 * (1 - 0.72 * t) + 0.0008),
    mp,
  );

  // === Twin miniature brass Diyas (temple oil lamps) flanking front corners ===
  const diyaProfile = [
    new T.Vector2(0.0, 0.0),
    new T.Vector2(0.014, 0.0),
    new T.Vector2(0.016, 0.004),
    new T.Vector2(0.009, 0.009),
    new T.Vector2(0.019, 0.014),
    new T.Vector2(0.021, 0.021),
    new T.Vector2(0.018, 0.021),
    new T.Vector2(0.015, 0.013),
    new T.Vector2(0.0, 0.012),
  ];
  const flameProfile = [
    new T.Vector2(0.0, 0.0),
    new T.Vector2(0.006, 0.006),
    new T.Vector2(0.0056, 0.014),
    new T.Vector2(0.0028, 0.022),
    new T.Vector2(0.0, 0.03),
  ];
  for (const side of [-1, 1]) {
    const dx = side * 0.214;
    const dz = 0.138;
    const rotY = -side * 0.35;
    b.addAt("gold", new T.LatheGeometry(diyaProfile, 18), dx, 0.068, dz);
    b.addAt("bronzeDark", new T.CylinderGeometry(0.0155, 0.0155, 0.0025, 16), dx, 0.0825, dz);
    // Pointed wick spout facing forward-inward
    const fx = dx + Math.sin(rotY) * 0.02;
    const fz = dz + Math.cos(rotY) * 0.02;
    b.addAt(
      "gold",
      new T.ConeGeometry(0.007, 0.018, 6),
      fx,
      0.085,
      fz,
      Math.PI / 2 - 0.15,
      rotY,
      0,
    );
    b.addAt("flame", new T.LatheGeometry(flameProfile, 10), fx, 0.087, fz);
  }
}

export function ganeshaIdolModel(): T.Group {
  const b = new IdolBuilder();
  buildSteppedBase(b);
  buildDoubleLotusPedestal(b);
  buildPrabhavaliArch(b);
  buildBodyAndDhoti(b);
  buildHeadTrunkAndCrown(b);
  buildFourArmsAndAttributes(b);
  buildMushikaAndDiyas(b);
  return b.build();
}
