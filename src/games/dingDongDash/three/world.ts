import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HL, HW, TARGET, arenaOf, type Box } from "../map";

/**
 * 해 질 녘 동네 짓기. 안 움직이는 것(집·담·차·나무·전봇대)은 색을 꼭짓점에 담아 한 덩어리로 합친다 — 그리기 호출 2번.
 * 카메라와 내 몸 사이를 가리는 부분은 점점이 뚫어서 건물 뒤로 돌아가도 내가 보인다(`seeThrough`).
 */

/** 카메라 좌표계에서 본 내 몸의 자리. z가 0이면 안 뚫는다 */
export const sight = { value: new THREE.Vector3() };

export function seeThrough<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSight = sight;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSightPos;").replace("#include <project_vertex>", "#include <project_vertex>\nvSightPos = mvPosition.xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uSight;\nvarying vec3 vSightPos;").replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
      if (uSight.z < -0.5) {
        float along = clamp(dot(vSightPos, uSight) / dot(uSight, uSight), 0.0, 0.93);
        float off = length(vSightPos - uSight * along);
        float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        if (smoothstep(1.3, 2.5, off) * 0.9 + 0.1 < grain) discard;
      }`,
    );
  };
  m.customProgramCacheKey = () => "ding-sight";
  return m;
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const p3 = new THREE.Vector3();
const s3 = new THREE.Vector3();

class Kit {
  private solid: THREE.BufferGeometry[] = [];
  private lit: THREE.BufferGeometry[] = [];
  put(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, o: { r?: [number, number, number]; s?: [number, number, number]; lit?: boolean } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    m4.compose(p3.set(x, y, z), q.setFromEuler(e.set(...(o.r ?? [0, 0, 0]))), s3.set(...(o.s ?? [1, 1, 1])));
    g.applyMatrix4(m4);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(col, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.deleteAttribute("uv");
    (o.lit ? this.lit : this.solid).push(g);
  }
  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, lit = false, ry = 0) {
    this.put(new THREE.BoxGeometry(w, h, d), color, x, y, z, { lit, r: [0, ry, 0] });
  }
  done() {
    const join = (l: THREE.BufferGeometry[]) => {
      const g = mergeGeometries(l.length ? l : [new THREE.BoxGeometry(0, 0, 0)])!;
      for (const x of l) x.dispose();
      return g;
    };
    return { solid: join(this.solid), lit: join(this.lit) };
  }
}

/** 박공지붕 (세모 기둥) */
function prism(w: number, h: number, d: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-d / 2, 0);
  s.lineTo(d / 2, 0);
  s.lineTo(0, h);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

const WALLS = ["#e8c9a4", "#d9b8a0", "#cfd3c4", "#e2cdb8", "#c7b8cf", "#d8d0b4"];
const ROOFS = ["#3b6ea5", "#a34b3f", "#4c7a5a", "#6b4a7a"];
const BRICKS = ["#b8735a", "#a9826a", "#c08a6a", "#9b6f66"];
const WARM = ["#ffd27a", "#ffe3a3", "#ffc15a"];

function windowsOn(k: Kit, b: Box, y: number, seed: number) {
  const n = Math.max(1, Math.floor((b.w * 2) / 1.9));
  for (let i = 0; i < n; i++) {
    const x = b.x - b.w + ((i + 0.5) * b.w * 2) / n;
    const on = (seed * 7 + i * 3) % 4 !== 0;
    k.box("#6b5a4d", x, y, b.z + b.d + 0.02, 0.98, 0.82, 0.05);
    k.box(on ? WARM[(seed + i) % 3] : "#4a5a7a", x, y, b.z + b.d + 0.05, 0.82, 0.66, 0.04, on);
    k.box("#6b5a4d", x, y, b.z + b.d + 0.08, 0.05, 0.66, 0.03);
  }
  for (const s of [-1, 1]) {
    k.box("#6b5a4d", b.x + s * (b.w + 0.02), y, b.z, 0.05, 0.8, 1);
    k.box(WARM[(seed + 1) % 3], b.x + s * (b.w + 0.05), y, b.z, 0.04, 0.64, 0.84, (seed + s) % 3 !== 0);
  }
}

function house(k: Kit, b: Box, style: number, i: number) {
  const flat = style === 1 || (style === 3 && i % 2 === 0);
  const wall = style === 1 ? BRICKS[i % 4] : WALLS[(i + style) % 6];
  k.box("#7d766e", b.x, 0.14, b.z, b.w * 2 + 0.1, 0.28, b.d * 2 + 0.1);
  k.box(wall, b.x, b.h / 2, b.z, b.w * 2, b.h, b.d * 2);
  windowsOn(k, b, 1.5, i + style);
  k.box(ROOFS[(i + 1) % 4], b.x + b.w * 0.45, 0.85, b.z + b.d + 0.03, 0.85, 1.5, 0.08);
  if (flat) {
    k.box("#d8d2c6", b.x, b.h + 0.12, b.z, b.w * 2 + 0.2, 0.24, b.d * 2 + 0.2);
    k.box("#8fa38c", b.x, b.h + 0.25, b.z, b.w * 2 - 0.3, 0.04, b.d * 2 - 0.3);
    // 옥상 물탱크와 빨랫줄
    k.put(new THREE.CylinderGeometry(0.55, 0.55, 0.85, 12), i % 2 ? "#f2c230" : "#3f7fc4", b.x - b.w * 0.45, b.h + 0.7, b.z - b.d * 0.3);
    for (const s of [-1, 1]) k.box("#8b8f98", b.x + b.w * 0.45, b.h + 0.75, b.z + s * b.d * 0.5, 0.06, 1, 0.06);
    ["#f8fafc", "#f9a8d4", "#93c5fd"].forEach((c, j) => k.box(c, b.x + b.w * 0.45, b.h + 0.85, b.z + (j - 1) * b.d * 0.3, 0.03, 0.5, 0.42));
  } else {
    k.put(prism(b.w * 2 + 0.5, 1.15, b.d * 2 + 0.7), ROOFS[(i + style) % 4], b.x, b.h, b.z);
    k.box("#8a5a4a", b.x + b.w * 0.5, b.h + 0.95, b.z - b.d * 0.35, 0.45, 0.9, 0.45);
  }
}

function car(k: Kit, b: Box, color: string) {
  k.box(color, b.x, 0.52, b.z, b.w * 2, 0.52, b.d * 2);
  k.box(color, b.x - 0.1, 0.98, b.z, b.w * 1.15, 0.5, b.d * 1.8);
  k.box("#2d3b52", b.x - 0.1, 0.98, b.z, b.w * 1.17, 0.34, b.d * 1.6);
  k.box("#2d3b52", b.x - 0.1, 0.98, b.z, b.w * 0.95, 0.34, b.d * 1.84);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) k.put(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 14), "#23252b", b.x + sx * b.w * 0.62, 0.3, b.z + sz * (b.d - 0.06), { r: [Math.PI / 2, 0, 0] });
    k.box(sx > 0 ? "#fff3c4" : "#ff5a4a", b.x + sx * b.w, 0.58, b.z - b.d * 0.6, 0.05, 0.16, 0.3, true);
    k.box(sx > 0 ? "#fff3c4" : "#ff5a4a", b.x + sx * b.w, 0.58, b.z + b.d * 0.6, 0.05, 0.16, 0.3, true);
  }
}

function tree(k: Kit, b: Box, i: number) {
  k.put(new THREE.CylinderGeometry(0.18, 0.28, 1.5, 8), "#6b4a34", b.x, 0.75, b.z);
  const c = ["#5d8a4a", "#6f9a4e", "#c9813c"][i % 3];
  k.put(new THREE.IcosahedronGeometry(1.05, 1), c, b.x, 2.1, b.z);
  k.put(new THREE.IcosahedronGeometry(0.75, 1), c, b.x + 0.55, 2.55, b.z + 0.25);
  k.put(new THREE.IcosahedronGeometry(0.7, 1), c, b.x - 0.5, 2.5, b.z - 0.3);
  k.put(new THREE.CylinderGeometry(0.75, 0.75, 0.16, 14), "#8d857a", b.x, 0.08, b.z);
}

function fence(k: Kit, b: Box) {
  const along = b.w > b.d;
  const len = (along ? b.w : b.d) * 2;
  const n = Math.max(3, Math.round(len / 0.42));
  for (let i = 0; i < n; i++) {
    const o = -len / 2 + ((i + 0.5) * len) / n;
    k.box("#f3ead8", b.x + (along ? o : 0), b.h / 2, b.z + (along ? 0 : o), along ? 0.2 : 0.07, b.h, along ? 0.07 : 0.2);
  }
  for (const y of [0.3, 0.7]) k.box("#dccfb6", b.x, y, b.z, along ? len : 0.05, 0.09, along ? 0.05 : len);
}

function lamp(k: Kit, x: number, z: number) {
  k.put(new THREE.CylinderGeometry(0.07, 0.1, 3.6, 8), "#4b5060", x, 1.8, z);
  k.box("#4b5060", x, 3.6, z + 0.35, 0.09, 0.09, 0.8);
  k.put(new THREE.SphereGeometry(0.2, 12, 8), "#fff0b8", x, 3.5, z + 0.7, { lit: true });
}

/** 전봇대 줄과 전깃줄 */
function poles(k: Kit, x: number) {
  for (const z of [-15.4, 0, 15.4]) {
    k.put(new THREE.CylinderGeometry(0.13, 0.17, 6.4, 8), "#8b8478", x, 3.2, z);
    k.box("#6f695f", x, 5.8, z, 1.5, 0.12, 0.12);
    k.put(new THREE.CylinderGeometry(0.22, 0.22, 0.6, 10), "#5b6470", x + 0.3, 5.1, z);
  }
  for (const off of [-0.6, 0, 0.6]) k.put(new THREE.CylinderGeometry(0.022, 0.022, 31, 4), "#2f3038", x + off, 5.9, 0, { r: [Math.PI / 2, 0, 0] });
}

function target(k: Kit, place: number) {
  const b = TARGET;
  const f = b.z + b.d;
  const wall = ["#e9d3b0", "#c98f6e", "#f3ede0", "#f6f1e6"][place];
  k.box("#7d766e", b.x, 0.15, b.z, b.w * 2 + 0.12, 0.3, b.d * 2 + 0.12);
  // 문 자리는 비워 둔다 (문은 따로 움직인다)
  k.box(wall, b.x, b.h / 2, b.z - 0.15, b.w * 2, b.h, b.d * 2 - 0.3);
  for (const s of [-1, 1]) k.box(wall, b.x + s * (b.w / 2 + 0.3), b.h / 2, f - 0.15, b.w - 0.6, b.h, 0.3);
  k.box(wall, 0, b.h - 0.35, f - 0.15, 1.3, 0.7, 0.3);
  k.box("#5a3f30", -0.68, 1.15, f + 0.02, 0.12, 2.3, 0.12);
  k.box("#5a3f30", 0.68, 1.15, f + 0.02, 0.12, 2.3, 0.12);
  k.box("#5a3f30", 0, 2.34, f + 0.02, 1.48, 0.12, 0.12);
  k.box("#a8a196", 0, 0.05, f + 0.6, 2.2, 0.1, 1.2);
  k.box(["#b4532a", "#334155", "#3f7a4a", "#b91c1c"][place], 0, 0.115, f + 0.62, 1.2, 0.03, 0.6);
  // 처마
  k.box("#5a4a40", 0, 2.62, f + 0.45, 2.4, 0.1, 1);
  if (place === 1) {
    k.box("#d8d2c6", b.x, b.h + 0.14, b.z, b.w * 2 + 0.24, 0.28, b.d * 2 + 0.24);
    k.put(new THREE.CylinderGeometry(0.7, 0.7, 1, 14), "#f2c230", -2.4, b.h + 0.8, b.z - 0.8);
    k.box("#7a8596", 2.2, b.h + 0.6, b.z, 1.6, 0.7, 1.1);
  } else if (place === 3) {
    k.put(prism(b.w * 2 + 1, 1.6, b.d * 2 + 1.2), "#2f3b4f", b.x, b.h, b.z);
    k.box("#1f2937", 0, b.h + 1.62, b.z, b.w * 2 + 1.1, 0.16, 0.3);
    for (const s of [-1, 1]) k.put(new THREE.SphereGeometry(0.34, 14, 10), "#ff6a4a", s * 1.6, 2.15, f + 0.55, { lit: true, s: [1, 1.2, 1] });
  } else {
    k.put(prism(b.w * 2 + 0.8, 1.5, b.d * 2 + 1), place === 0 ? "#3f6fa8" : "#a8503f", b.x, b.h, b.z);
    k.box("#8a5a4a", 2.6, b.h + 1.2, b.z - 1, 0.6, 1.1, 0.6);
  }
  if (place === 0) for (let i = 0; i < 5; i++) k.put(new THREE.CylinderGeometry(0.27, 0.22, 0.45, 12), "#7a4a35", -3.9 + i * 0.62, 0.52, f + 0.5);
  if (place === 0) for (let i = 0; i < 5; i++) k.put(new THREE.IcosahedronGeometry(0.26, 1), i % 2 ? "#d9534f" : "#5d8a4a", -3.9 + i * 0.62, 0.9, f + 0.5);
  if (place === 2) {
    k.box("#b5763c", 3.4, 0.45, f + 0.9, 1.1, 0.9, 1);
    k.put(prism(1.4, 0.5, 1.3), "#a8503f", 3.4, 0.9, f + 0.9);
    k.put(new THREE.CircleGeometry(0.3, 14), "#2a1a12", 3.4, 0.4, f + 1.41);
  }
}

function backdrop(k: Kit) {
  for (const s of [-1, 1]) {
    k.box("#a79a8c", 0, 0.45, s * (HL + 0.2), HW * 2 + 0.8, 0.9, 0.4);
    k.box("#a79a8c", s * (HW + 0.2), 0.45, 0, 0.4, 0.9, HL * 2);
    k.box("#c4b8a8", 0, 0.95, s * (HL + 0.2), HW * 2 + 1, 0.12, 0.55);
    k.box("#c4b8a8", s * (HW + 0.2), 0.95, 0, 0.55, 0.12, HL * 2);
  }
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2;
    const x = Math.cos(a) * (HW + 7 + ((i * 7) % 5) * 1.8);
    const z = Math.sin(a) * (HL + 7 + ((i * 5) % 6) * 1.6);
    const w = 4 + ((i * 13) % 4);
    const h = 4 + ((i * 29) % 9);
    k.box(["#8a6f7d", "#7a6a86", "#94756f", "#6d6684"][i % 4], x, h / 2, z, w, h, w * 0.8);
    for (let j = 0; j < 5; j++) if ((i * 3 + j * 5) % 3) k.box(WARM[j % 3], x + (((j * 37) % 10) / 10 - 0.45) * w * 0.8, 1.2 + ((j * 17) % 10) * 0.1 * (h - 2), z + (z < 0 ? 1 : -1) * w * 0.405, 0.5, 0.6, 0.05, true);
  }
}

export interface World {
  solid: THREE.BufferGeometry;
  lit: THREE.BufferGeometry;
  ground: THREE.CanvasTexture;
  lamps: { x: number; z: number }[];
  dispose: () => void;
}

const LAMPS = [
  { x: -6.2, z: -3.2 },
  { x: 6.2, z: -3.2 },
  { x: -20.6, z: 5 },
  { x: 20.6, z: 5 },
  { x: -11, z: 14.6 },
  { x: 11, z: 14.6 },
  { x: -11, z: -15.2 },
  { x: 11, z: -15.2 },
];

function groundTexture(place: number, boxes: Box[]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  const S = 28;
  c.width = HW * 2 * S;
  c.height = HL * 2 * S;
  const g = c.getContext("2d")!;
  const X = (x: number) => (x + HW) * S;
  const Z = (z: number) => (z + HL) * S;
  g.fillStyle = ["#8f8478", "#7f8088", "#8fa06e", "#94897c"][place];
  g.fillRect(0, 0, c.width, c.height);
  let r = place * 97 + 13;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)";
    const s = 1 + rnd() * 5;
    g.fillRect(rnd() * c.width, rnd() * c.height, s, s);
  }
  // 집 앞마당
  const path = place === 2 ? "#cbb48c" : place === 1 ? "#a3a5ad" : "#b9a88f";
  g.fillStyle = path;
  g.beginPath();
  g.ellipse(X(0), Z(-0.4), 7.4 * S, 4.6 * S, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,0.16)";
  g.lineWidth = 2;
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * 0.94;
    g.strokeRect(X(Math.cos(a) * 7 * d) - 12, Z(-0.4 + Math.sin(a) * 4.3 * d) - 8, 24, 16);
  }
  // 골목 바닥의 분필 낙서와 노란 줄
  g.strokeStyle = "rgba(255,214,90,0.55)";
  g.lineWidth = 5;
  g.setLineDash([26, 20]);
  g.strokeRect(X(-HW + 1.5), Z(-HL + 1.5), (HW * 2 - 3) * S, (HL * 2 - 3) * S);
  g.setLineDash([]);
  g.strokeStyle = "rgba(255,255,255,0.5)";
  g.lineWidth = 3;
  for (let i = 0; i < 5; i++) g.strokeRect(X(3.2), Z(2.2 + i * 0.75), 0.75 * S, 0.75 * S);
  // 건물 둘레 그늘
  for (const b of boxes) {
    g.fillStyle = "rgba(30,20,40,0.2)";
    g.fillRect(X(b.x - b.w - 0.25), Z(b.z - b.d - 0.25), (b.w * 2 + 0.5) * S, (b.d * 2 + 0.5) * S);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildWorld(place: number): World {
  const a = arenaOf(place);
  const k = new Kit();
  target(k, place);
  a.boxes.forEach((b, i) => {
    if (b.kind === "house") house(k, b, place, i);
    else if (b.kind === "wall") {
      k.box(place === 3 ? "#e8e1d2" : "#b98a72", b.x, b.h / 2, b.z, b.w * 2, b.h, b.d * 2);
      k.box(place === 3 ? "#3a4557" : "#8f6a58", b.x, b.h + 0.06, b.z, b.w * 2 + 0.24, 0.16, b.d * 2 + 0.24);
    } else if (b.kind === "fence") fence(k, b);
    else if (b.kind === "car") car(k, b, ["#d9534f", "#4f8fd9", "#e0b43a", "#5aa873"][place]);
    else if (b.kind === "tree") tree(k, b, i);
    else if (b.kind === "pond") {
      k.box("#a39a8c", b.x, 0.1, b.z, b.w * 2, 0.22, b.d * 2);
      k.box("#5fb4d9", b.x, 0.215, b.z, b.w * 2 - 0.5, 0.02, b.d * 2 - 0.5);
      for (let j = 0; j < 4; j++) k.put(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 12), "#5d9a4a", b.x - b.w * 0.6 + j * 1.3, 0.24, b.z + (j % 2 ? 0.5 : -0.5));
    }
  });
  for (const l of LAMPS) lamp(k, l.x, l.z);
  for (const x of [-21.4, 21.4]) poles(k, x);
  backdrop(k);
  const { solid, lit } = k.done();
  const ground = groundTexture(place, a.boxes);
  return {
    solid,
    lit,
    ground,
    lamps: LAMPS,
    dispose: () => {
      solid.dispose();
      lit.dispose();
      ground.dispose();
    },
  };
}

/** 간판 글씨 */
export function signTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = fg;
  g.lineWidth = 6;
  g.strokeRect(8, 8, 496, 112);
  g.fillStyle = fg;
  g.font = "900 72px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
