import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seededRng } from "@/lib/rng";
import { LILY_R, SEAT_R, type Pt } from "../data";

/** Still scenery and the anglers, each boiled down to one mesh with vertex colours. */

type Part = { g: THREE.BufferGeometry; c: string };
export function weld(parts: Part[]): THREE.BufferGeometry {
  const list = parts.map(({ g, c }) => {
    const flat = g.index ? g.toNonIndexed() : g;
    const n = flat.getAttribute("position").count;
    const col = new THREE.Color(c);
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.toArray(a, i * 3);
    flat.setAttribute("color", new THREE.BufferAttribute(a, 3));
    flat.deleteAttribute("uv");
    return flat;
  });
  const out = mergeGeometries(list)!;
  list.forEach((g) => g.dispose());
  return out;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (a: number, b: number, h: number, x: number, y: number, z: number, n = 10) => new THREE.CylinderGeometry(a, b, h, n).translate(x, y, z);
const ball = (r: number, x: number, y: number, z: number, sy = 1) => new THREE.SphereGeometry(r, 14, 10).scale(1, sy, 1).translate(x, y, z);
/** A capsule from a to b. */
function limb(r: number, a: [number, number, number], b: [number, number, number]): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.CapsuleGeometry(r, len, 4, 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  const mid = A.add(B).multiplyScalar(0.5);
  return g.translate(mid.x, mid.y, mid.z);
}

/** 좌대: planks on barrels, lantern pole, cooler, bait box. Faces −z (the water). */
export function platform(): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (let i = 0; i < 6; i++) parts.push({ g: box(3.4, 0.1, 0.42, 0, 0.42, -1.1 + i * 0.45), c: i % 2 ? "#7a5a3a" : "#8a6845" });
  for (const x of [-1.3, 0, 1.3]) parts.push({ g: new THREE.CylinderGeometry(0.26, 0.26, 2.6, 10).rotateX(Math.PI / 2).translate(x, 0.14, 0), c: "#2f5b78" });
  for (const x of [-1.6, 1.6]) parts.push({ g: cyl(0.06, 0.06, 1, x, 0.8, -1.1), c: "#5b4229" });
  parts.push({ g: box(0.62, 0.42, 0.42, 1.15, 0.68, 0.55), c: "#d8493f" }, { g: box(0.66, 0.09, 0.46, 1.15, 0.92, 0.55), c: "#f4f1e8" });
  parts.push({ g: cyl(0.035, 0.035, 1.9, -1.45, 1.4, -0.75, 6), c: "#3a3f47" }, { g: box(0.4, 0.05, 0.05, -1.28, 2.32, -0.75), c: "#3a3f47" });
  parts.push({ g: cyl(0.13, 0.13, 0.08, -1.1, 2.24, -0.75), c: "#262b33" }, { g: cyl(0.13, 0.13, 0.06, -1.1, 1.93, -0.75), c: "#262b33" });
  return weld(parts);
}
export const LANTERN = new THREE.Vector3(-1.1, 2.08, -0.75);

/** A seated angler with a bucket hat; `coat` is the seat colour. */
export function angler(coat: string): THREE.BufferGeometry {
  const skin = "#e8b88f";
  const pants = "#33415a";
  const dark = new THREE.Color(coat).multiplyScalar(0.62).getStyle();
  return weld([
    { g: box(0.72, 0.07, 0.62, 0, 0.9, 0.42), c: "#3a4452" },
    { g: box(0.72, 0.66, 0.07, 0, 1.28, 0.74), c: "#3a4452" },
    ...[-0.3, 0.3].flatMap((x) => [0.18, 0.66].map((z) => ({ g: cyl(0.03, 0.03, 0.46, x, 0.68, z, 6), c: "#9aa3ad" }))),
    ...[-0.17, 0.17].flatMap((x) => [
      { g: limb(0.13, [x, 1.02, 0.36], [x * 1.2, 1.02, -0.18]), c: pants },
      { g: limb(0.11, [x * 1.2, 0.98, -0.2], [x * 1.2, 0.62, -0.24]), c: pants },
      { g: box(0.2, 0.2, 0.36, x * 1.2, 0.57, -0.33), c: "#20262e" },
    ]),
    { g: new THREE.CapsuleGeometry(0.29, 0.36, 5, 12).scale(1, 1, 0.82).translate(0, 1.42, 0.44), c: coat },
    { g: box(0.09, 0.5, 0.04, 0, 1.42, 0.2), c: dark },
    { g: limb(0.095, [-0.31, 1.6, 0.42], [-0.24, 1.3, 0.02]), c: dark },
    { g: limb(0.095, [0.31, 1.6, 0.42], [0.28, 1.3, 0.04]), c: dark },
    { g: limb(0.08, [-0.24, 1.3, 0.02], [0.02, 1.34, -0.24]), c: coat },
    { g: limb(0.08, [0.28, 1.3, 0.04], [0.1, 1.36, -0.12]), c: coat },
    { g: ball(0.085, 0.02, 1.35, -0.26), c: skin },
    { g: ball(0.085, 0.1, 1.37, -0.13), c: skin },
    { g: ball(0.25, 0, 2.02, 0.4, 1.06), c: skin },
    { g: ball(0.036, -0.09, 2.03, 0.165), c: "#15171c" },
    { g: ball(0.036, 0.09, 2.03, 0.165), c: "#15171c" },
    { g: ball(0.03, -0.14, 1.95, 0.185), c: "#e98f86" },
    { g: ball(0.03, 0.14, 1.95, 0.185), c: "#e98f86" },
    { g: cyl(0.23, 0.265, 0.2, 0, 2.23, 0.4, 16), c: coat },
    { g: cyl(0.26, 0.42, 0.09, 0, 2.13, 0.4, 18), c: coat },
    { g: cyl(0.268, 0.268, 0.05, 0, 2.17, 0.4, 16), c: dark },
  ]);
}

/** Hills all round, dark against the sky. */
export function ridge(radius: number, base: number, amp: number, seed: number): THREE.BufferGeometry {
  const rng = seededRng(seed);
  const ph = Array.from({ length: 5 }, () => rng() * 6.28);
  const N = 120;
  const v: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const h = base + amp * (0.5 + 0.28 * Math.sin(a * 3 + ph[0]) + 0.2 * Math.sin(a * 7 + ph[1]) + 0.1 * Math.sin(a * 17 + ph[2]) + 0.05 * Math.sin(a * 37 + ph[3]));
    v.push(Math.sin(a) * radius, -2, Math.cos(a) * radius, Math.sin(a) * radius, h, Math.cos(a) * radius);
    if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  return g;
}

/** Bank, reeds and pines — clear of the seats. */
export function bank(count: number, high: boolean): THREE.BufferGeometry {
  const rng = seededRng(77);
  const parts: Part[] = [];
  parts.push({ g: new THREE.RingGeometry(15.1, 60, 72, 1).rotateX(-Math.PI / 2).translate(0, 0.06, 0), c: "#14281f" });
  parts.push({ g: new THREE.TorusGeometry(15.2, 0.34, 6, 72).rotateX(Math.PI / 2).scale(1, 0.55, 1), c: "#1d3326" });
  const clear = (a: number, half: number) => Array.from({ length: count }, (_, i) => (i / count) * Math.PI * 2).every((s) => Math.abs(Math.atan2(Math.sin(a - s), Math.cos(a - s))) > half);
  const reeds = high ? 260 : 130;
  for (let i = 0; i < reeds; i++) {
    const a = rng() * Math.PI * 2;
    if (!clear(a, 0.2)) continue;
    const r = 14.3 + rng() * 1.2;
    const h = 0.8 + rng() * 1.3;
    const g = new THREE.ConeGeometry(0.035, h, 3).translate(0, h / 2, 0).rotateZ((rng() - 0.5) * 0.4).translate(Math.sin(a) * r, 0, Math.cos(a) * r);
    parts.push({ g, c: rng() < 0.5 ? "#4a6b3e" : "#6d7f45" });
    if (rng() < 0.22) parts.push({ g: cyl(0.05, 0.05, 0.24, Math.sin(a) * r, h * 0.94, Math.cos(a) * r, 6), c: "#6a4527" });
  }
  const pines = high ? 90 : 54;
  for (let i = 0; i < pines; i++) {
    const a = rng() * Math.PI * 2;
    const r = 21 + rng() * 17;
    const h = 3 + rng() * 4;
    const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    for (let k = 0; k < 3; k++) parts.push({ g: new THREE.ConeGeometry(h * (0.3 - k * 0.07), h * 0.45, 7).translate(x, h * (0.34 + k * 0.24), z), c: ["#122a20", "#16332a", "#1b3b30"][k] });
  }
  return weld(parts);
}

export function lilyPads(lilies: readonly Pt[]): THREE.BufferGeometry {
  const rng = seededRng(5);
  const parts: Part[] = [];
  for (const l of lilies) {
    for (let i = 0; i < 20; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * LILY_R * 0.95;
      const [x, z] = [l.x + Math.sin(a) * r, l.z + Math.cos(a) * r];
      const s = 0.26 + rng() * 0.28;
      parts.push({ g: new THREE.CircleGeometry(s, 14, rng() * 6, 5.7).rotateX(-Math.PI / 2).translate(x, 0.035 + rng() * 0.02, z), c: rng() < 0.5 ? "#2f7a4a" : "#3f8f57" });
      if (i % 5 === 0) {
        for (let k = 0; k < 6; k++) parts.push({ g: new THREE.SphereGeometry(0.1, 6, 5).scale(0.6, 1.3, 0.35).rotateX(-0.55).translate(0, 0.14, 0.1).rotateY((k / 6) * 6.283).translate(x, 0.05, z), c: "#f7b6cf" });
        parts.push({ g: ball(0.055, x, 0.17, z), c: "#ffe08a" });
      }
    }
  }
  return weld(parts);
}

export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.18, "rgba(255,255,255,0.55)");
  r.addColorStop(0.5, "rgba(255,255,255,0.14)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function nameTexture(symbol: string, name: string, color: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 384;
  c.height = 80;
  const g = c.getContext("2d")!;
  g.font = "bold 40px 'Noto Sans KR', sans-serif";
  let label = name;
  while (label.length > 1 && g.measureText(`${symbol} ${label}`).width > 340) label = label.slice(0, -1);
  if (label !== name) label += "…";
  const w = Math.min(384, g.measureText(`${symbol} ${label}`).width + 36);
  g.fillStyle = "rgba(4,10,20,0.72)";
  g.beginPath();
  g.roundRect((384 - w) / 2, 6, w, 66, 33);
  g.fill();
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(symbol, (384 - w) / 2 + 18, 41);
  g.fillStyle = "#ffffff";
  g.fillText(label, (384 - w) / 2 + 18 + g.measureText(`${symbol} `).width, 41);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export { SEAT_R };
