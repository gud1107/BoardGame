import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SEAT_COLORS, SEAT_SYMBOLS, type Ride } from "../data";
import type { SledView } from "../stage";

/** 비탈길 썰매의 모델들. 파일 없이 도형을 합쳐 만든다. 앞은 -Z, 오른쪽은 +X */

export const mat = (color: string, more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...more });
export const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, cast = false) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = cast;
  return o;
};

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
interface Put {
  p?: [number, number, number];
  r?: [number, number, number];
  s?: [number, number, number] | number;
}
/** 색을 칠하고 자리를 잡은 조각 (한 덩어리로 합칠 재료) */
function part(g: THREE.BufferGeometry, color: string, { p = [0, 0, 0], r = [0, 0, 0], s = 1 }: Put = {}): THREE.BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g;
  o.deleteAttribute("uv");
  const k = typeof s === "number" ? [s, s, s] : s;
  o.applyMatrix4(M.compose(new THREE.Vector3(...p), Q.setFromEuler(E.set(...r)), new THREE.Vector3(k[0], k[1], k[2])));
  const c = new THREE.Color(color);
  const n = o.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  o.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return o;
}
const merge = (list: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(list)!;
  for (const p of list) p.dispose();
  g.computeVertexNormals();
  return g;
};

/** 눈 쌓인 전나무 (키 5) */
export function treeGeometry(low: boolean): THREE.BufferGeometry {
  const n = low ? 6 : 8;
  const list = [part(new THREE.CylinderGeometry(0.2, 0.3, 1, 6), "#6b4527", { p: [0, 0.4, 0] })];
  const rows: [number, number, number][] = [[1.55, 1.9, 1.5], [1.2, 1.7, 2.6], [0.82, 1.6, 3.7]];
  for (const [i, [r, h, y]] of rows.entries()) {
    list.push(part(new THREE.ConeGeometry(r, h, n), ["#1f6b4a", "#25795a", "#2f8a66"][i], { p: [0, y, 0], r: [0, i * 0.5, 0] }));
    list.push(part(new THREE.ConeGeometry(r * 0.8, h * 0.62, n), "#f4fbff", { p: [0, y + h * 0.23, 0], r: [0, i * 0.5 + 0.3, 0] }));
  }
  return merge(list);
}

export function rockGeometry(): THREE.BufferGeometry {
  return merge([
    part(new THREE.DodecahedronGeometry(0.85, 0), "#67738a", { p: [0, 0.35, 0], s: [1.05, 0.95, 0.9], r: [0.3, 0.5, 0.1] }),
    part(new THREE.DodecahedronGeometry(0.5, 0), "#58647a", { p: [0.55, 0.15, 0.3], r: [0.2, 1, 0.4] }),
    part(new THREE.SphereGeometry(0.62, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.45), "#f6fbff", { p: [-0.05, 0.72, 0], s: [1.05, 0.7, 0.95] }),
  ]);
}

/** 당근 코 눈사람. 올라오는 쪽(+Z)을 본다 */
export function snowmanGeometry(): THREE.BufferGeometry {
  const list = [
    part(new THREE.SphereGeometry(0.68, 12, 9), "#eaf4ff", { p: [0, 0.55, 0] }),
    part(new THREE.SphereGeometry(0.46, 12, 9), "#f7fbff", { p: [0, 1.4, 0] }),
    part(new THREE.ConeGeometry(0.09, 0.42, 6), "#f97316", { p: [0, 1.4, 0.6], r: [Math.PI / 2, 0, 0] }),
    part(new THREE.CylinderGeometry(0.27, 0.36, 0.42, 9), "#dc2626", { p: [0, 1.93, 0], r: [0.08, 0, -0.12] }),
    part(new THREE.TorusGeometry(0.4, 0.1, 6, 12), "#16a34a", { p: [0, 1.06, 0], r: [Math.PI / 2, 0, 0] }),
  ];
  for (const d of [-1, 1]) {
    list.push(part(new THREE.SphereGeometry(0.06, 6, 5), "#1e293b", { p: [d * 0.16, 1.52, 0.41] }));
    list.push(part(new THREE.CylinderGeometry(0.03, 0.04, 0.8, 5), "#6b4527", { p: [d * 0.86, 1, 0], r: [0, 0, d * -1.05] }));
  }
  list.push(part(new THREE.SphereGeometry(0.055, 6, 5), "#1e293b", { p: [0, 0.75, 0.65] }), part(new THREE.SphereGeometry(0.055, 6, 5), "#1e293b", { p: [0, 0.5, 0.67] }));
  return merge(list);
}

/** 붕어빵 */
export function fishGeometry(): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(-0.6, 0);
  sh.bezierCurveTo(-0.5, 0.42, 0.15, 0.48, 0.4, 0.12);
  sh.lineTo(0.72, 0.36);
  sh.bezierCurveTo(0.64, 0.1, 0.64, -0.1, 0.72, -0.36);
  sh.lineTo(0.4, -0.12);
  sh.bezierCurveTo(0.15, -0.48, -0.5, -0.42, -0.6, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.16, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.07, bevelSegments: 2, curveSegments: 7 });
  const list = [part(g, "#d98a35", { p: [0, 0, -0.08] })];
  for (const z of [-0.17, 0.17]) {
    list.push(part(new THREE.SphereGeometry(0.06, 6, 5), "#5b2f0d", { p: [-0.36, 0.09, z] }));
    for (const [x, y] of [[-0.12, 0.1], [0.08, 0.02], [-0.08, -0.12]]) list.push(part(new THREE.TorusGeometry(0.11, 0.025, 4, 8, Math.PI), "#a65f1c", { p: [x, y, z], r: [0, 0, -Math.PI / 2] }));
  }
  return merge(list);
}

/** 1×1×1 점프대: 앞(-Z) 끝이 높다. 밑면 가운데가 원점 */
export function wedgeGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const v = {
    a: [-0.5, 0, 0], b: [0.5, 0, 0], c: [0.5, 0, -1], d: [-0.5, 0, -1], e: [0.5, 1, -1], f: [-0.5, 1, -1],
  };
  const tri = (...p: number[][]) => p.flat();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...tri(v.a, v.b, v.e), ...tri(v.a, v.e, v.f), ...tri(v.c, v.d, v.f), ...tri(v.c, v.f, v.e), ...tri(v.b, v.c, v.e), ...tri(v.a, v.f, v.d)], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, ...Array(24).fill(0.01)], 2));
  g.computeVertexNormals();
  return g;
}

/** 눈 덩어리 (눈사태) */
export function puffGeometry(low: boolean): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, low ? 1 : 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + 0.13 * Math.sin(x * 5 + y * 3) + 0.1 * Math.sin(z * 6 - y * 4);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/* ── 그림(캔버스 텍스처) ─────────────────────────────────────────────── */

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** 다져진 눈: 정설차가 낸 가는 골과 얼룩 */
export function snowTexture() {
  const t = canvas(256, 256, (g) => {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, 256, 256);
    let r = 11;
    const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let x = 0; x < 256; x += 8) {
      g.fillStyle = "rgba(148,180,216,0.34)";
      g.fillRect(x, 0, 2.5, 256);
    }
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(130,165,208,${0.04 + rnd() * 0.09})`;
      g.beginPath();
      g.ellipse(rnd() * 256, rnd() * 256, 8 + rnd() * 26, 3 + rnd() * 7, 0, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 90; i++) {
      g.fillStyle = "rgba(255,255,255,0.9)";
      g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/** 점프대 윗면: 위로 향한 주황 화살표 */
export const rampTexture = () =>
  canvas(128, 256, (g) => {
    g.fillStyle = "#cfe4fb";
    g.fillRect(0, 0, 128, 256);
    for (const [i, y] of [215, 150, 85].entries()) {
      g.strokeStyle = ["#fb923c", "#f97316", "#ea580c"][i];
      g.lineWidth = 20;
      g.beginPath();
      g.moveTo(18, y);
      g.lineTo(64, y - 38);
      g.lineTo(110, y);
      g.stroke();
    }
    g.fillStyle = "#dc2626";
    g.fillRect(0, 0, 128, 14);
  });
export const softTexture = () =>
  canvas(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.5, "rgba(255,255,255,0.55)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
const label = (text: string, w: number, h: number, font: string, color: string, bg?: string) =>
  canvas(w, h, (g) => {
    if (bg) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
    }
    g.fillStyle = color;
    g.font = font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, w / 2, h / 2 + 2);
  });

/* ── 산장 ───────────────────────────────────────────────────────────── */

export function lodge(): THREE.Group {
  const g = new THREE.Group();
  const wood = mat("#8a5a34");
  const dark = mat("#5f3b20");
  const snow = mat("#f5faff");
  const glow = new THREE.MeshBasicMaterial({ color: "#ffd27a", toneMapped: false });
  // 결승 문
  for (const d of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.35, 0.42, 7.4, 8), dark, d * 9.4, 3.4, 0, true));
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(18.4, 2.5), new THREE.MeshBasicMaterial({ map: label("🏠 산장 도착!", 1024, 140, "900 92px sans-serif", "#ffffff", "#dc2626"), side: THREE.DoubleSide }));
  banner.position.set(0, 6, 0);
  g.add(banner, mesh(new THREE.BoxGeometry(20, 0.5, 0.8), snow, 0, 7.45, 0, true));
  const checks = canvas(256, 32, (c) => {
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
      c.fillStyle = (i + j) % 2 ? "#0f172a" : "#ffffff";
      c.fillRect(i * 16, j * 16, 16, 16);
    }
  });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.2), new THREE.MeshBasicMaterial({ map: checks }));
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.06;
  g.add(line);
  // 산장
  const house = new THREE.Group();
  house.add(mesh(new THREE.BoxGeometry(15, 6, 8), wood, 0, 3, 0, true));
  for (let y = 0.7; y < 6; y += 0.8) house.add(mesh(new THREE.BoxGeometry(15.2, 0.12, 8.2), dark, 0, y, 0));
  for (const d of [-1, 1]) {
    const roof = mesh(new THREE.BoxGeometry(16.6, 0.8, 6.6), snow, 0, 7.4, d * 2.35, true);
    roof.rotation.x = d * 0.62;
    house.add(roof);
    house.add(mesh(new THREE.PlaneGeometry(2.4, 2), glow, d * 4.4, 3.4, 4.06), mesh(new THREE.BoxGeometry(2.8, 0.3, 0.3), snow, d * 4.4, 2.2, 4.15));
  }
  house.add(mesh(new THREE.BoxGeometry(2.4, 3.6, 0.3), dark, 0, 1.8, 4.05), mesh(new THREE.BoxGeometry(1.3, 3.4, 1.3), mat("#7f1d1d"), 5, 9, -1, true), mesh(new THREE.BoxGeometry(1.7, 0.4, 1.7), snow, 5, 10.8, -1));
  house.position.set(0, 0, -52);
  g.add(house);
  // 전구 줄
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    g.add(mesh(new THREE.SphereGeometry(0.14, 6, 5), new THREE.MeshBasicMaterial({ color: ["#fbbf24", "#f472b6", "#38bdf8", "#4ade80"][i % 4], toneMapped: false }), (u - 0.5) * 18.6, 7 - Math.sin(u * Math.PI) * 0.9 - 1.7, 0.2));
  }
  return g;
}

/* ── 탈것과 꼬마 ────────────────────────────────────────────────────── */

function rideModel(ride: Ride, color: string, high: boolean): THREE.Group {
  const g = new THREE.Group();
  if (ride === "wood") {
    const wood = mat("#b87a3f");
    const run = mat("#e2e8f0", { metalness: 0.5, roughness: 0.3 });
    for (const d of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(0.07, 0.07, 1.6), run, d * 0.36, 0.05, 0.1, high));
      const curl = mesh(new THREE.TorusGeometry(0.2, 0.04, 6, 10, Math.PI * 0.75), run, d * 0.36, 0.25, -0.7);
      curl.rotation.set(0, -Math.PI / 2, 0);
      curl.rotation.z = 0;
      g.add(curl);
      for (const z of [-0.45, 0.6]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.2, 0.08), wood, d * 0.36, 0.16, z));
    }
    for (let i = 0; i < 4; i++) g.add(mesh(new THREE.BoxGeometry(0.19, 0.06, 1.5), i % 2 ? wood : mat(color), -0.33 + i * 0.22, 0.29, 0.05, high));
  } else if (ride === "sack") {
    const top = new THREE.MeshStandardMaterial({ map: label("비료 21-17-17", 256, 256, "900 34px sans-serif", "#15803d", "#f8fafc"), roughness: 0.4 });
    const sack = mesh(new THREE.SphereGeometry(0.75, 16, 8), top, 0, 0.15, 0, high);
    sack.scale.set(0.86, 0.2, 1.2);
    const front = mesh(new THREE.SphereGeometry(0.3, 10, 7), mat(color), 0, 0.22, -0.84, high);
    front.scale.set(1.7, 0.6, 0.6);
    g.add(sack, front);
  } else {
    const pts = [[0, 0], [0.55, 0.02], [0.74, 0.14], [0.84, 0.42], [0.92, 0.46], [0.9, 0.5], [0.78, 0.44]].map(([x, y]) => new THREE.Vector2(x, y));
    g.add(mesh(new THREE.LatheGeometry(pts, high ? 26 : 14), mat("#c62828", { side: THREE.DoubleSide, roughness: 0.35 }), 0, 0.02, 0, high));
    const ring = mesh(new THREE.TorusGeometry(0.86, 0.05, 6, 22), mat(color), 0, 0.42, 0);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
  }
  return g;
}

/** 털모자 꼬마 + 탈것. 매 프레임 `update`로 자세를 잡는다 */
export class Sled {
  root = new THREE.Group();
  /** 기울기·회전을 먹는 안쪽 */
  private tilt = new THREE.Group();
  private kid = new THREE.Group();
  private head = new THREE.Group();
  private arms: THREE.Group[] = [];
  private tails: THREE.Mesh[] = [];
  private lids: THREE.Mesh[] = [];
  private mouth: THREE.Mesh;
  private stars = new THREE.Group();
  blob: THREE.Mesh;
  private roll = 0;
  private pitch = 0;
  private yaw = 0;
  private crouch = 0;
  private squash = 0;
  private lastY = 0;

  constructor(seat: number, public ride: Ride, high: boolean, soft: THREE.Texture) {
    const color = SEAT_COLORS[seat % SEAT_COLORS.length];
    const coat = mat(color, { roughness: 0.85 });
    const deep = mat(`#${new THREE.Color(color).multiplyScalar(0.62).getHexString()}`, { roughness: 0.9 });
    const skin = mat("#ffd9b8", { roughness: 0.6 });
    const white = mat("#ffffff", { roughness: 0.95 });
    const boot = mat("#334155");
    this.tilt.add(rideModel(ride, color, high));
    const k = this.kid;
    k.position.y = ride === "wood" ? 0.34 : ride === "sack" ? 0.28 : 0.16;
    const body = mesh(new THREE.CapsuleGeometry(0.31, 0.34, 6, 14), coat, 0, 0.42, 0.18, high);
    k.add(body);
    // 등에 붙은 자리 표시 (색을 못 가려도 구분)
    const patch = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), new THREE.MeshBasicMaterial({ map: label(SEAT_SYMBOLS[seat % SEAT_SYMBOLS.length], 64, 64, "900 46px sans-serif", "#0f172a", "#ffffff") }));
    patch.position.set(0, 0.45, 0.5);
    k.add(patch);
    for (const d of [-1, 1]) {
      const leg = mesh(new THREE.CapsuleGeometry(0.11, 0.42, 4, 8), deep, d * 0.17, 0.13, -0.24, high);
      leg.rotation.x = Math.PI / 2;
      k.add(leg, mesh(new THREE.SphereGeometry(0.14, 8, 7), boot, d * 0.17, 0.17, -0.58, high));
      const arm = new THREE.Group();
      arm.position.set(d * 0.3, 0.62, 0.12);
      const sleeve = mesh(new THREE.CapsuleGeometry(0.095, 0.32, 4, 8), coat, 0, -0.2, 0, high);
      arm.add(sleeve, mesh(new THREE.SphereGeometry(0.12, 8, 7), white, 0, -0.44, 0, high));
      this.arms.push(arm);
      k.add(arm);
    }
    // 목도리
    const scarf = mesh(new THREE.TorusGeometry(0.22, 0.085, 7, 14), white, 0, 0.8, 0.14);
    scarf.rotation.x = Math.PI / 2;
    k.add(scarf);
    for (let i = 0; i < 2; i++) {
      const t = mesh(new THREE.BoxGeometry(0.15, 0.04, 0.42), i ? deep : white, 0, 0, 0);
      this.tails.push(t);
      k.add(t);
    }
    // 머리
    const h = this.head;
    h.position.set(0, 1.1, 0.12);
    h.add(mesh(new THREE.SphereGeometry(0.33, 18, 14), skin, 0, 0, 0, high));
    const hat = mesh(new THREE.SphereGeometry(0.36, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), coat, 0, 0.05, 0.02, high);
    hat.scale.y = 1.12;
    const brim = mesh(new THREE.TorusGeometry(0.335, 0.075, 8, 20), white, 0, 0.07, 0.02);
    brim.rotation.x = Math.PI / 2;
    h.add(hat, brim, mesh(new THREE.SphereGeometry(0.14, 10, 8), white, 0, 0.52, 0.02, high));
    const ink = mat("#1e293b", { roughness: 0.4 });
    for (const d of [-1, 1]) {
      const eye = mesh(new THREE.SphereGeometry(0.052, 8, 7), ink, d * 0.13, -0.02, -0.31);
      eye.scale.y = 1.35;
      this.lids.push(eye);
      const cheek = mesh(new THREE.CircleGeometry(0.06, 10), new THREE.MeshBasicMaterial({ color: "#ff9d9d", transparent: true, opacity: 0.75 }), d * 0.21, -0.12, -0.275);
      cheek.rotation.y = Math.PI + d * 0.6;
      h.add(eye, cheek);
    }
    this.mouth = mesh(new THREE.SphereGeometry(0.07, 10, 8), mat("#b4313f"), 0, -0.16, -0.285);
    h.add(this.mouth);
    k.add(h);
    this.tilt.add(k);
    // 넘어졌을 때 도는 별
    const starMat = new THREE.MeshBasicMaterial({ color: "#fde047", toneMapped: false });
    for (let i = 0; i < 4; i++) this.stars.add(mesh(new THREE.OctahedronGeometry(0.12), starMat, Math.cos((i / 4) * 6.283) * 0.55, 0, Math.sin((i / 4) * 6.283) * 0.55));
    this.stars.position.y = 1.9;
    this.stars.visible = false;
    this.root.add(this.tilt, this.stars);
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.6), new THREE.MeshBasicMaterial({ map: soft, color: "#23406b", transparent: true, opacity: 0.4, depthWrite: false }));
    this.blob.rotation.x = -Math.PI / 2;
  }

  /** v = 이 썰매의 지금 · th = 길 방향 · grade = 경사 · scare = 눈사태가 얼마나 가까운가 */
  update(v: SledView, dt: number, now: number, th: number, grade: number, scare: number, cheer: boolean) {
    const k = 1 - Math.exp(-dt * 11);
    const air = v.y > 0.25 && v.b.air;
    this.roll += (Math.max(-0.5, Math.min(0.5, -v.vx * 0.042)) - this.roll) * k;
    this.yaw += (Math.max(-0.7, Math.min(0.7, -Math.atan2(v.vx, Math.max(9, v.v)) * 1.25)) - this.yaw) * k;
    const wantPitch = air ? Math.max(-0.35, Math.min(0.4, v.b.vy * 0.035)) : -Math.atan(grade);
    this.pitch += (wantPitch - this.pitch) * k;
    this.crouch += ((v.b.tuck ? 1 : 0) - this.crouch) * k;
    if (this.lastY > 0.3 && v.y <= 0.05) this.squash = 1;
    this.lastY = v.y;
    this.squash = Math.max(0, this.squash - dt * 4);
    const t = this.tilt;
    this.root.rotation.y = -th;
    t.rotation.order = "YXZ";
    const wob = v.wobble ? Math.sin(now * 0.034) * 0.3 : 0;
    // 대야는 신이 나면 빙글 돈다
    const twirl = this.ride === "basin" && v.boost ? Math.sin(now * 0.006) * 0.5 : 0;
    t.rotation.set(this.pitch, this.yaw + wob * 0.7 + twirl, this.roll + wob);
    t.position.y = 0;
    if (v.spin >= 0) {
      const e = v.spin * v.spin * (3 - 2 * v.spin);
      t.rotation.y += e * Math.PI * 2;
    }
    if (v.tumble >= 0) {
      const e = 1 - (1 - v.tumble) * (1 - v.tumble);
      t.rotation.x -= e * Math.PI * 2;
      t.rotation.z += Math.sin(v.tumble * Math.PI) * 0.9;
      t.position.y = Math.sin(v.tumble * Math.PI) * 1.1;
    }
    if (v.fallen) t.rotation.z += now * 0.006;
    t.scale.set(1 + this.squash * 0.16, 1 - this.squash * 0.24, 1 + this.squash * 0.1);
    this.stars.visible = v.tumble >= 0;
    if (this.stars.visible) this.stars.rotation.y = now * 0.009;

    // 꼬마의 자세
    const c = this.crouch;
    this.kid.rotation.x = -c * 0.62;
    this.kid.scale.y = 1 - c * 0.14;
    this.head.rotation.set(c * 0.5 + (scare > 0.5 ? Math.sin(now * 0.05) * 0.03 : 0), this.yaw * -0.4 + (scare > 0.35 && !air && v.tumble < 0 ? Math.max(0, Math.sin(now * 0.0021)) * 0.5 * scare : 0), Math.sin(now * 0.006 + v.seat) * 0.04);
    const bob = Math.sin(now * 0.02 + v.seat) * 0.05;
    for (let i = 0; i < 2; i++) {
      const d = i ? 1 : -1;
      const a = this.arms[i];
      let rx = 0.95 + bob;
      let rz = d * 0.25;
      if (air || cheer) {
        rx = Math.PI * 0.95 + Math.sin(now * 0.02 + i) * 0.2;
        rz = d * 0.55;
      } else if (v.b.tuck) rx = 1.25;
      if (v.shove >= 0 && v.b.shoveDir === d) {
        const p = Math.sin(Math.min(1, v.shove * 1.4) * Math.PI);
        rx = 0.2;
        rz = d * (0.3 + p * 1.55);
      }
      a.rotation.x += (rx - a.rotation.x) * Math.min(1, dt * 24);
      a.rotation.z += (rz - a.rotation.z) * Math.min(1, dt * 28);
    }
    if (v.shove >= 0) t.position.x = v.b.shoveDir * Math.sin(Math.min(1, v.shove * 1.4) * Math.PI) * 0.35;
    else t.position.x = 0;
    // 목도리 끝은 빠를수록 뒤로 뻗는다
    const fly = Math.min(1, v.v / 26);
    this.tails.forEach((o, i) => {
      const wave = Math.sin(now * 0.022 - i * 1.3 + v.seat) * 0.16 * (0.4 + fly);
      o.position.set(0.12 + wave * 0.4 * (i + 1), 0.78 - (1 - fly) * 0.25 * (i + 1) + wave * 0.5, 0.42 + i * 0.38 * (0.4 + fly * 0.6));
      o.rotation.set((1 - fly) * 0.8 + wave, wave, 0);
    });
    const shut = (now + v.seat * 700) % 3400 < 120 || v.tumble >= 0;
    for (const e of this.lids) e.scale.y = shut ? 0.2 : scare > 0.5 ? 1.8 : 1.35;
    const open = v.boost || air || cheer ? 1.25 : scare > 0.4 || v.tumble >= 0 ? 1.7 : 0.6;
    this.mouth.scale.set(open > 1.5 ? 1 : 1.2, open, 0.5);
  }
}
