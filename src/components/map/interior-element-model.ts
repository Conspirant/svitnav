import * as T from "three";
import { ganeshaIdolModel } from "./ganesha-idol";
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
      // Recessed plinth, brass reveal and a slim desktop terminal.
      box(1.55, .09, .59, -.32, .045, 0, frame);
      box(1.54, .022, .018, -.32, .83, .295, "#caa05e");
      box(.26, .021, .16, -.68, .989, 0, frame);
      box(.048, .23, .05, -.68, 1.1, 0, frame);
      box(.46, .28, .042, -.68, 1.24, 0, "#202f37");
      box(.43, .25, .008, -.68, 1.24, -.023, "#376476");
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
    case "plant": {
      mesh(new T.CylinderGeometry(.208,.148,.3,28), "#a75333",0,.15,0);
      mesh(new T.CylinderGeometry(.219,.215,.045,28), "#b96139",0,.283,0);
      mesh(new T.CylinderGeometry(.202,.202,.01,28), "#352518",0,.309,0);
      // Narrow folded leaves arc outward from the soil in a golden-angle phyllotaxis.
      const greens=["#3c571e","#506c28","#2e501d","#809141"];
      for (const color of greens) {
        const vertices:number[]=[], indices:number[]=[];
        for (let i=greens.indexOf(color);i<32;i+=greens.length) {
          const theta=i*2.39996;
          const u=Math.sin(theta), v=Math.cos(theta);
          const h=.72-i*.016+.09*Math.sin(3*i), reach=.09+i*.007;
          for(let step=0;step<=7;step++){
            const t=step/7, radius=.025+reach*(.4+.6*t)*t+.035*Math.sin(i);
            const width=(.01+.033*Math.sin(t*Math.PI))*(1-t**6);
            const y=.3+h*t-.17*t*t*i/32;
            const a=vertices.length/3;
            vertices.push(u*radius-v*width,y,v*radius+u*width,
              u*(radius+.01),y+.005,v*(radius+.01),u*radius+v*width,y,v*radius-u*width);
            if(step) indices.push(a-3,a,a-2,a-2,a,a+1,a-2,a+1,a-1,a-1,a+1,a+2);
          }
        }
        const leaves=new T.BufferGeometry();
        leaves.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
        leaves.setAttribute("uv",new T.Float32BufferAttribute(new Float32Array(vertices.length/3*2),2));
        leaves.setIndex(indices);
        leaves.computeVertexNormals();
        const blade=mesh(leaves,color,0,0,0);
        blade.material.side=T.DoubleSide;
      }
      break;
    }
    case "ganesha": {
      group.add(ganeshaIdolModel());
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
