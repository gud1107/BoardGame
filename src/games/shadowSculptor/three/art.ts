import * as THREE from "three";
import type { Part } from "../geometry";
import { normalized, silhouetteById, type Prim } from "../shapes";
import { SCREEN_HALF } from "./layout";

/** wood, brass, jade, porcelain, terracotta, and the dark rods that tie them together */
const MATERIALS = ["#b9783f", "#d3a645", "#5f9e86", "#e9dfcd", "#b5533c", "#4b3b31"];

/** All pieces of a sculpture as one flat-shaded mesh, colour per piece. */
export function sculptGeometry(parts: readonly Part[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const d = new THREE.Vector3();
  const n = new THREE.Vector3();
  const e = new THREE.Vector3();
  const mid = new THREE.Vector3();
  for (const part of parts) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < part.p.length; i += 3) pts.push(new THREE.Vector3(part.p[i], part.p[i + 1], part.p[i + 2]).multiplyScalar(0.001));
    const k = pts.length / 2;
    mid.set(0, 0, 0);
    for (const p of pts) mid.addScaledVector(p, 1 / pts.length);
    c.set(MATERIALS[part.m % MATERIALS.length]);
    const tri = (i: number, j: number, m: number) => {
      a.copy(pts[i]);
      b.copy(pts[j]);
      d.copy(pts[m]);
      n.subVectors(b, a).cross(e.subVectors(d, a));
      if (n.lengthSq() < 1e-12) return;
      n.normalize();
      // the solid is convex: a face must look away from its middle
      const out = n.dot(e.subVectors(a, mid)) >= 0;
      if (!out) n.negate();
      for (const v of out ? [a, b, d] : [a, d, b]) {
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
        col.push(c.r, c.g, c.b);
      }
    };
    for (let i = 1; i + 1 < k; i++) {
      tri(0, i, i + 1);
      tri(k, k + i, k + i + 1);
    }
    for (let i = 0; i < k; i++) {
      const j = (i + 1) % k;
      tri(i, j, k + j);
      tri(i, k + j, k + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return [el, el.getContext("2d")!];
}

function texture(el: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const SIZE = 512;
const px = (v: number) => ((v + SCREEN_HALF) / (SCREEN_HALF * 2)) * SIZE;

function trace(g: CanvasRenderingContext2D, prim: Prim) {
  g.beginPath();
  prim.poly.forEach(([x, y], i) => (i ? g.lineTo(px(x), px(-y)) : g.moveTo(px(x), px(-y))));
  g.closePath();
}

/** The wanted shadow as an outline only — readable on lit paper and on shadow. */
export function outlineTexture(shape: string): THREE.CanvasTexture {
  const prims = normalized(silhouetteById(shape));
  const [el, g] = canvas(SIZE, SIZE);
  g.lineJoin = "round";
  for (const [color, w] of [
    ["rgba(255,250,235,0.9)", 15],
    ["#e8590c", 9],
  ] as const) {
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = w;
    for (const p of prims) {
      trace(g, p);
      g.stroke();
    }
  }
  g.globalCompositeOperation = "destination-out";
  g.lineWidth = 1.5;
  for (const p of prims) {
    trace(g, p);
    g.fill();
    g.stroke();
  }
  return texture(el);
}

/** The picture the shadow turns into once it is found. */
export function paintTexture(shape: string): THREE.CanvasTexture {
  const prims = normalized(silhouetteById(shape));
  const [el, g] = canvas(SIZE, SIZE);
  g.lineJoin = "round";
  g.strokeStyle = "#2b1d14";
  g.lineWidth = 9;
  for (const p of prims) {
    trace(g, p);
    g.stroke();
  }
  for (const p of prims) {
    trace(g, p);
    g.fillStyle = p.color;
    g.strokeStyle = p.color;
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
  }
  // a soft light from the upper left keeps it from looking like flat paper
  g.globalCompositeOperation = "source-atop";
  const shade = g.createLinearGradient(SIZE * 0.2, 0, SIZE * 0.8, SIZE);
  shade.addColorStop(0, "rgba(255,255,255,0.28)");
  shade.addColorStop(0.5, "rgba(255,255,255,0)");
  shade.addColorStop(1, "rgba(60,20,40,0.28)");
  g.fillStyle = shade;
  g.fillRect(0, 0, SIZE, SIZE);
  return texture(el);
}

/** Hanji lit from the front: warm middle, long fibres, soft dark edge. */
export function paperTexture(): THREE.CanvasTexture {
  const [el, g] = canvas(SIZE, SIZE);
  const glow = g.createRadialGradient(SIZE * 0.5, SIZE * 0.52, SIZE * 0.06, SIZE * 0.5, SIZE * 0.52, SIZE * 0.74);
  glow.addColorStop(0, "#fff1cf");
  glow.addColorStop(0.5, "#f6d9a0");
  glow.addColorStop(1, "#c98f4e");
  g.fillStyle = glow;
  g.fillRect(0, 0, SIZE, SIZE);
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) {
    const x = rnd() * SIZE;
    const y = rnd() * SIZE;
    const a = rnd() * Math.PI * 2;
    const l = 14 + rnd() * 46;
    g.strokeStyle = rnd() < 0.5 ? "rgba(255,255,255,0.16)" : "rgba(140,90,40,0.10)";
    g.lineWidth = 0.7 + rnd();
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a + 0.7) * l * 1.6, y + Math.sin(a + 0.7) * l * 1.6);
    g.stroke();
  }
  return texture(el);
}

/** Night workshop wall: dark planks with the lamp's warmth in the middle. */
export function wallTexture(): THREE.CanvasTexture {
  const [el, g] = canvas(512, 256);
  g.fillStyle = "#17111a";
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = i % 2 ? "rgba(255,190,120,0.025)" : "rgba(0,0,0,0.14)";
    g.fillRect(i * 32, 0, 30, 256);
  }
  const glow = g.createRadialGradient(290, 120, 10, 290, 120, 250);
  glow.addColorStop(0, "rgba(255,165,80,0.24)");
  glow.addColorStop(1, "rgba(255,150,60,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, 512, 256);
  return texture(el);
}

/** Soft round dot for dust and sparkles. */
export function dotTexture(): THREE.CanvasTexture {
  const [el, g] = canvas(64, 64);
  const r = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  r.addColorStop(0, "rgba(255,244,214,1)");
  r.addColorStop(0.35, "rgba(255,215,140,0.65)");
  r.addColorStop(1, "rgba(255,190,100,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return texture(el);
}
