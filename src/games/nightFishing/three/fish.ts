import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SPECIES, type SpeciesId } from "../data";
import { half, LOOK } from "../FishArt";

/**
 * Fish for the 3D lake, from the same numbers as the drawings (FishArt.tsx):
 * a smooth tube of rings along the body plus flat fins, one mesh with vertex
 * colours over one scale texture. Head at +x, 1 unit long before scaling; the
 * body swims in the vertex shader (`swim`), stiff head, whipping tail.
 */

const cache = new Map<SpeciesId, THREE.BufferGeometry>();
const LEN = 150;

/** `scaled` keeps the part's uv on the scale texture; the rest sits on one plain spot of it. */
function paint(g: THREE.BufferGeometry, color: (y: number, i: number) => THREE.Color, scaled = false): THREE.BufferGeometry {
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  const flat = g.index ? g.toNonIndexed() : g;
  const pos = flat.getAttribute("position");
  const c = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) color(pos.getY(i), i).toArray(c, i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(c, 3));
  if (!scaled) flat.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(pos.count * 2).fill(0.5), 2));
  return flat;
}

function fan(points: [number, number][], color: THREE.Color): THREE.BufferGeometry {
  const v: number[] = [];
  for (let i = 1; i + 1 < points.length; i++) for (const p of [points[0], points[i], points[i + 1]]) v.push(p[0], p[1], 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  return paint(g, () => color);
}

export function fishGeometry(id: SpeciesId): THREE.BufferGeometry {
  const known = cache.get(id);
  if (known) return known;
  let out: THREE.BufferGeometry;
  if (id === "boot") {
    const brown = new THREE.Color("#6b4f37");
    const dark = new THREE.Color("#2a1d13");
    out = mergeGeometries([
      paint(new THREE.CylinderGeometry(0.17, 0.15, 0.55, 12), () => brown),
      paint(new THREE.BoxGeometry(0.55, 0.22, 0.28).translate(0.14, -0.34, 0), () => brown),
      paint(new THREE.BoxGeometry(0.58, 0.06, 0.3).translate(0.14, -0.47, 0), () => dark),
    ])!;
  } else {
    const l = LOOK[id];
    const back = new THREE.Color(id === "lord" ? "#f2a516" : l.back);
    const belly = new THREE.Color(l.belly);
    const fin = new THREE.Color(l.fin);
    const N = 26;
    const M = 18;
    const row = M + 1;
    const v: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    // ring -1 closes the nose
    for (let i = -1; i <= N; i++) {
      const u = Math.max(0, i) / N;
      const h = i < 0 ? 0 : half(l, u) / LEN;
      // no scales on the head, none at all on a catfish or an eel
      const scaly = !!l.scales && u > 0.2;
      for (let k = 0; k <= M; k++) {
        const a = (k / M) * Math.PI * 2;
        v.push(i < 0 ? 0.512 : 0.5 - u, Math.cos(a) * h, Math.sin(a) * h * 0.6);
        uv.push(scaly ? (u - 0.2) * 13 + 0.5 : 0.5, scaly ? (k / M) * 8 + 0.5 : 0.5);
      }
    }
    for (let i = 0; i <= N; i++)
      for (let k = 0; k < M; k++) {
        const a = i * row + k;
        idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
      }
    const body = new THREE.BufferGeometry();
    body.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    body.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    body.setIndex(idx);
    const top = l.h / LEN;
    const mix = new THREE.Color();
    const w = l.waist / LEN;
    const parts = [paint(body, (y) => mix.copy(belly).lerp(back, THREE.MathUtils.smoothstep(y, -top * 0.75, top * 0.35)), true)];
    const [a, b, dh] = l.dorsal;
    const edge: [number, number][] = [[0.5 - a, half(l, a) / LEN - 0.01]];
    for (let i = 0; i <= 6; i++) {
      const u = a + ((b - a) * i) / 6;
      edge.push([0.5 - u - 0.02, (half(l, u) + dh * Math.sin(Math.min(1, (i / 6) * 3) * 1.57) * (1 - (i / 6) * 0.5)) / LEN]);
    }
    edge.push([0.5 - b, half(l, b) / LEN - 0.01]);
    parts.push(fan(edge, fin));
    parts.push(fan(l.tail === "fork" ? [[-0.47, 0], [-0.49, w], [-0.7, w + 0.13], [-0.62, 0]] : [[-0.47, 0], [-0.49, w], [-0.6, w + 0.06], [-0.69, 0]], fin));
    parts.push(fan(l.tail === "fork" ? [[-0.47, 0], [-0.62, 0], [-0.7, -w - 0.13], [-0.49, -w]] : [[-0.47, 0], [-0.69, 0], [-0.6, -w - 0.06], [-0.49, -w]], fin));
    for (const s of [-1, 1]) {
      const p = fan([[0, 0], [-0.17, 0.01], [-0.21, -0.05], [-0.18, -0.11], [-0.05, -0.08]], fin);
      p.rotateX(s * -0.9).rotateY(s * 0.75).translate(0.24, -top * 0.2, s * top * 0.5);
      parts.push(p);
      for (let w = 0; w < Math.min(2, l.whiskers ?? 0); w++) {
        const c = new THREE.ConeGeometry(0.007, 0.16 + w * 0.05, 5);
        c.rotateZ(1.9 + w * 0.35).rotateY(s * -0.55).translate(0.44 - w * 0.02, -top * 0.42, s * (0.075 + w * 0.02));
        parts.push(paint(c, () => fin));
      }
      const size = 0.016 + top * 0.05;
      const side = s * half(l, 0.1) * 0.0033;
      parts.push(paint(new THREE.SphereGeometry(size, 10, 8).translate(0.4, top * 0.3, side), () => new THREE.Color(id === "lord" ? "#ffe680" : "#e9dfae")));
      parts.push(paint(new THREE.SphereGeometry(size * 0.72, 8, 6).translate(0.404, top * 0.3 + size * 0.1, side + s * size * 0.45), () => new THREE.Color("#07070b")));
    }
    out = mergeGeometries(parts)!;
  }
  cache.set(id, out);
  return out;
}

/** Two staggered rows of round scales, bright in the middle; the centre texel is plain. */
function scaleMap(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 128, 128);
  const one = (x: number, y: number) => {
    const d = g.createRadialGradient(x - 12, y, 6, x, y, 62);
    d.addColorStop(0, "#ffffff");
    d.addColorStop(0.72, "#efe6d2");
    d.addColorStop(1, "#7d6a4a");
    g.fillStyle = d;
    g.beginPath();
    g.ellipse(x, y, 62, 62, 0, 0, Math.PI * 2);
    g.fill();
  };
  // tail side first, so each scale overlaps the one behind it
  for (const x of [192, 128, 64, 0]) for (const y of x % 128 ? [64] : [0, 128]) one(x, y);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Shared swimming phase; the scene moves it every frame. */
export const swim = { value: 0 };
function swimming(sh: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }) {
  sh.uniforms.uSwim = swim;
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float uSwim;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat back = max(0.0, 0.42 - position.x);\ntransformed.z += sin(uSwim + position.x * 4.5) * 0.13 * back * sqrt(back);");
}

const skins = new Map<"plain" | "gold" | "still", THREE.MeshStandardMaterial>();
let scales: THREE.CanvasTexture | null = null;
function skinOf(id: SpeciesId): THREE.MeshStandardMaterial {
  const key = id === "lord" ? "gold" : id === "boot" ? "still" : "plain";
  let m = skins.get(key);
  if (!m) {
    scales ??= scaleMap();
    const gold = key === "gold";
    m = new THREE.MeshStandardMaterial({ map: scales, vertexColors: true, roughness: gold ? 0.26 : 0.34, metalness: gold ? 0.35 : 0.15, side: THREE.DoubleSide, emissive: gold ? "#ff9d1c" : "#8fb6c9", emissiveIntensity: gold ? 0.2 : 0.1 });
    if (key !== "still") m.onBeforeCompile = swimming;
    skins.set(key, m);
  }
  return m;
}

export function makeFish(id: SpeciesId, mm: number): THREE.Mesh {
  const m = new THREE.Mesh(fishGeometry(id), skinOf(id));
  // drawn larger than life: it has to read from across the lake
  m.scale.setScalar(id === "boot" ? 1.1 : 0.7 + (mm / 1000) * (id === "lord" ? 1.8 : 1.7));
  m.name = SPECIES[id].name;
  return m;
}
