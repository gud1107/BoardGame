import * as THREE from "three";
import { applyCameraKick } from "@/games/shared/impact";
import { BOARD_HALF, GRID_SPACING, MUK_H } from "../data";
import { extentX, type Poly } from "../geom";
import { frameView, mukView, seatColor, type CutView, type SceneShared } from "../stage";

/**
 * 묵사발은 싫어! 3D 무대 (룰북 §8). React 밖에서 매 프레임 직접 움직인다.
 * 묵의 모양은 판정과 같은 다각형(geom.ts)을 그대로 세운 기둥이라, 보이는 대로 잘리고 보이는 대로 맞는다.
 */

const FAR = 12;
const BOARD_LEN = 26;
const MAX_CUTS = 14;
const MAX_PIECES = 10;

const mat = (color: string, more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...more });
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, cast = false) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = cast;
  return o;
};

/* ── 그림(캔버스 텍스처) ─────────────────────────────────────────────── */

function woodTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#d8a468";
  g.fillRect(0, 0, 512, 512);
  let r = 7;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) {
    g.fillStyle = ["#dcab70", "#d19b5c", "#e0b27a", "#d5a163"][i];
    g.fillRect(i * 128, 0, 126, 512);
  }
  for (let i = 0; i < 150; i++) {
    const x = rnd() * 512;
    g.strokeStyle = `rgba(110,62,24,${0.05 + rnd() * 0.12})`;
    g.lineWidth = 1 + rnd() * 2;
    g.beginPath();
    g.moveTo(x, 0);
    // 위아래가 이어지게 (흘러가는 도마)
    g.bezierCurveTo(x + 8 * rnd(), 170, x - 8 * rnd(), 340, x, 512);
    g.stroke();
  }
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = `rgba(90,48,18,${0.15 + rnd() * 0.2})`;
    g.lineWidth = 1.5;
    const x = rnd() * 512;
    const y = 30 + rnd() * 450;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 90, y + (rnd() - 0.5) * 50);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, BOARD_LEN / 6);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 가로로 흐려지는 띠: 예고선과 김 */
function stripTexture(soft: boolean): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 4;
  const g = c.getContext("2d")!;
  const l = g.createLinearGradient(0, 0, 64, 0);
  l.addColorStop(0, "rgba(255,255,255,0)");
  l.addColorStop(soft ? 0.5 : 0.18, `rgba(255,255,255,${soft ? 0.95 : 0.75})`);
  if (!soft) l.addColorStop(0.82, "rgba(255,255,255,0.75)");
  l.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = l;
  g.fillRect(0, 0, 64, 4);
  return new THREE.CanvasTexture(c);
}

/* ── 묵 모양 ─────────────────────────────────────────────────────────── */

/** 볼록 다각형을 세운 기둥. 윗면 모서리를 살짝 안으로 접어 말랑하게 보인다 */
export function prism(p: Poly, h: number): THREE.BufferGeometry {
  const n = p.length / 2;
  const pos: number[] = [];
  const ring = (y: number, k: number) => Array.from({ length: n }, (_, i) => [p[i * 2] * k, y, p[i * 2 + 1] * k]);
  const rings = [ring(0, 0.97), ring(h * 0.07, 1), ring(h * 0.88, 0.975), ring(h, 0.9)];
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1];
  }
  const flip = s > 0;
  for (let r = 0; r + 1 < rings.length; r++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b, c, d] = [rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]];
      if (flip) {
        tri(a, c, b);
        tri(a, d, c);
      } else {
        tri(a, b, c);
        tri(a, c, d);
      }
    }
  const top = rings[3];
  for (let i = 1; i + 1 < n; i++) {
    if (flip) tri(top[0], top[i + 1], top[i]);
    else tri(top[0], top[i], top[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

class Muk {
  root = new THREE.Group();
  body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  face = new THREE.Group();
  eyes: THREE.Object3D[] = [];
  mouth: THREE.Mesh;
  ring: THREE.Mesh;
  private key = "";
  private lean = 0;
  private leanV = 0;
  private squash = 0;
  private lastV = 0;
  private lastPct = 100;
  private ouch = 0;

  constructor(seat: number, public me: boolean) {
    this.body = new THREE.Mesh(new THREE.BufferGeometry(), mat("#a9683c", { roughness: 0.2, metalness: 0, transparent: true, opacity: me ? 0.95 : 0.36, emissive: "#6b3414", emissiveIntensity: 0.5, depthWrite: me }));
    this.body.castShadow = me;
    this.body.matrixAutoUpdate = false;
    const white = mat("#fffaf0", { roughness: 0.3, transparent: !me, opacity: me ? 1 : 0.5 });
    const dark = mat("#1c1410", { roughness: 0.3, transparent: !me, opacity: me ? 1 : 0.5 });
    for (const d of [-1, 1]) {
      const e = new THREE.Group();
      e.add(mesh(new THREE.SphereGeometry(0.13, 14, 10), white), mesh(new THREE.SphereGeometry(0.068, 10, 8), dark, 0, 0.07, -0.07));
      e.position.set(d * 0.2, 0.05, -0.12);
      this.eyes.push(e);
      this.face.add(e);
    }
    this.mouth = mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 14, Math.PI), dark, 0, 0.03, 0.14);
    this.mouth.rotation.x = -Math.PI / 2;
    this.face.add(this.mouth);
    for (const d of [-1, 1]) {
      const blush = mesh(new THREE.CircleGeometry(0.07, 12), new THREE.MeshBasicMaterial({ color: "#f08a7a", transparent: true, opacity: me ? 0.6 : 0.2, depthWrite: false }), d * 0.36, 0.012, 0.05);
      blush.rotation.x = -Math.PI / 2;
      this.face.add(blush);
    }
    this.ring = mesh(new THREE.RingGeometry(0.92, 1, 40), new THREE.MeshBasicMaterial({ color: seatColor(seat), transparent: true, opacity: me ? 0.9 : 0.5, depthWrite: false }), 0, 0.012, 0);
    this.ring.rotation.x = -Math.PI / 2;
    this.root.add(this.body, this.face, this.ring);
  }

  update(m: { x: number; v: number; poly: Poly; pct: number; alive: boolean } | null, dt: number, now: number, hop: number, solid: boolean) {
    this.root.visible = !!m && m.alive && m.poly.length >= 6;
    if (!m || !this.root.visible) return;
    // 내가 주방장이면 썰 묵이 또렷하게, 같이 도망치는 중이면 남의 묵은 흐릿하게
    if (!this.me && this.body.material.depthWrite !== solid) {
      this.body.material.depthWrite = solid;
      this.body.material.opacity = solid ? 0.85 : 0.36;
    }
    const key = m.poly.map((v) => v.toFixed(3)).join();
    if (key !== this.key) {
      if (this.key && m.pct < this.lastPct - 0.3) {
        this.squash = -0.35;
        this.ouch = 1;
      } else if (this.key && m.pct > this.lastPct) this.squash = 0.3;
      this.key = key;
      this.lastPct = m.pct;
      this.body.geometry.dispose();
      this.body.geometry = prism(m.poly, MUK_H);
    }
    // 출렁: 가속의 반대쪽으로 기울었다가 용수철처럼 돌아온다
    const acc = Math.max(-60, Math.min(60, (m.v - this.lastV) / Math.max(dt, 0.004)));
    this.lastV = m.v;
    this.leanV += (-this.lean * 210 - this.leanV * 9 - acc * 0.55) * dt;
    this.lean = Math.max(-0.5, Math.min(0.5, this.lean + this.leanV * dt));
    this.squash *= Math.exp(-dt * 7);
    this.ouch = Math.max(0, this.ouch - dt * 1.6);
    const sy = 1 + this.squash * Math.cos(now * 0.03) + Math.sin(now * 0.012) * 0.018;
    const sxz = 1 / Math.sqrt(sy);
    this.body.matrix.set(sxz, this.lean, 0, 0, 0, sy, 0, 0, 0, 0, sxz, 0, 0, 0, 0, 1);
    this.root.position.set(m.x, hop, 0);
    const [lo, hi] = extentX(m.poly);
    const f = Math.max(0.3, Math.min(1, (hi - lo) / 1.15, Math.sqrt(m.pct / 100) * 1.15));
    this.face.scale.setScalar(f);
    this.face.position.set(this.lean * MUK_H, MUK_H * sy, 0);
    const blink = now % 3100 < 110 ? 0.12 : 1;
    for (const e of this.eyes) {
      e.scale.set(1 + this.ouch * 0.35, blink, 1 + this.ouch * 0.35);
      e.rotation.z = -Math.max(-0.5, Math.min(0.5, m.v * 0.09));
    }
    this.mouth.scale.setScalar(1 + this.ouch * 0.9);
    this.mouth.rotation.z = this.ouch > 0.05 || m.pct < 25 ? 0 : Math.PI;
    this.ring.scale.setScalar(0.35 + Math.sqrt(m.pct / 100) * 0.68);
  }
}

/* ── 할머니 ──────────────────────────────────────────────────────────── */

function buildGranny() {
  const root = new THREE.Group();
  const skin = mat("#f1c9a5");
  const hair = mat("#d9dbe0", { roughness: 0.9 });
  const jacket = mat("#c65a72");
  const cuff = mat("#fdf6ec");
  const head = new THREE.Group();
  head.position.y = 3.1;
  head.add(mesh(new THREE.SphereGeometry(0.95, 24, 18), skin));
  const cap = mesh(new THREE.SphereGeometry(1.01, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), hair, 0, 0.1, -0.12);
  cap.rotation.x = -0.32;
  head.add(cap, mesh(new THREE.SphereGeometry(0.42, 16, 12), hair, 0, 0.55, -0.95));
  const pin = mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.7, 8), mat("#3aa17e", { roughness: 0.3 }), 0, 0.55, -0.95);
  pin.rotation.z = Math.PI / 2;
  head.add(pin);
  const dark = mat("#2a1a14");
  const brows: THREE.Mesh[] = [];
  for (const d of [-1, 1]) {
    // 웃는 눈 — 무서운 사람이 아니라 묵 잘 써는 할머니
    const eye = mesh(new THREE.TorusGeometry(0.15, 0.035, 6, 14, Math.PI), dark, d * 0.36, 0.08, 0.88);
    head.add(eye);
    const brow = mesh(new THREE.BoxGeometry(0.34, 0.06, 0.06), hair, d * 0.36, 0.38, 0.88);
    brows.push(brow);
    head.add(brow, mesh(new THREE.SphereGeometry(0.16, 12, 8), mat("#eda18a"), d * 0.55, -0.2, 0.72), mesh(new THREE.TorusGeometry(0.25, 0.025, 6, 20), mat("#6b5842"), d * 0.36, 0.1, 0.94));
  }
  head.add(mesh(new THREE.SphereGeometry(0.12, 10, 8), skin, 0, -0.08, 0.98));
  const smile = mesh(new THREE.TorusGeometry(0.2, 0.035, 6, 16, Math.PI), dark, 0, -0.32, 0.88);
  smile.rotation.z = Math.PI;
  head.add(smile);
  const torso = mesh(new THREE.CylinderGeometry(0.75, 1.3, 2.3, 20), jacket, 0, 1.2, 0);
  const apron = mesh(new THREE.CylinderGeometry(0.8, 1.34, 1.7, 20, 1, true, -0.9, 1.8), cuff, 0, 0.95, 0.03);
  root.add(torso, apron, head);
  const arm = (d: number) => {
    const g = new THREE.Group();
    g.position.set(d * 0.95, 2.15, 0.1);
    const a = mesh(new THREE.CapsuleGeometry(0.26, 1.0, 4, 12), jacket, 0, -0.55, 0.25);
    a.rotation.x = -0.45;
    g.add(a, mesh(new THREE.SphereGeometry(0.25, 12, 10), skin, 0, -1.12, 0.55));
    root.add(g);
    return g;
  };
  const left = arm(-1);
  const right = arm(1);
  const knife = buildKnife(1.7, 0.62);
  knife.position.set(0, -1.12, 0.62);
  right.add(knife);
  return { root, head, left, right, brows };
}

/** 네모난 식칼: 날은 -z로 뻗고, 날 끝이 y = 0 */
function buildKnife(len: number, h: number) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.05, h, len), mat("#dfe6ee", { metalness: 0.75, roughness: 0.25 }), 0, h / 2, len / 2), mesh(new THREE.BoxGeometry(0.02, 0.1, len), mat("#ffffff", { metalness: 0.4, roughness: 0.2 }), 0, 0.05, len / 2), mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.8, 10), mat("#5b3a22"), 0, h * 0.7, -0.35));
  (g.children[2] as THREE.Mesh).rotation.x = Math.PI / 2;
  return g;
}

/* ── 칼선 하나 ──────────────────────────────────────────────────────── */

const RED = new THREE.Color("#ef2d2d");
const PURPLE = new THREE.Color("#8b2be2");
const GREY = new THREE.Color("#8b8f98");

class CutGfx {
  root = new THREE.Group();
  band: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  core: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  mist: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  blade: THREE.Mesh;

  constructor(strip: THREE.Texture, soft: THREE.Texture, bladeMat: THREE.Material) {
    const plane = (tex: THREE.Texture | null, color: string, y: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, depthWrite: false, toneMapped: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      m.renderOrder = 2;
      this.root.add(m);
      return m;
    };
    this.band = plane(strip, "#ef2d2d", 0.02);
    this.core = plane(null, "#7f1010", 0.026);
    this.mist = plane(soft, "#ffffff", 0.03);
    this.blade = mesh(new THREE.BoxGeometry(0.07, 2.6, 1), bladeMat, 0, 1.3, 0);
    this.root.add(this.blade);
  }

  update(v: CutView | undefined) {
    this.root.visible = !!v;
    if (!v) return;
    const { c } = v;
    this.root.position.set(c.x, 0, c.z);
    this.root.rotation.y = -c.a;
    const len = c.half * 2 + 4;
    const down = v.since >= 0;
    const a = 1 - v.fade;
    const color = v.fade > 0 ? GREY : c.by !== undefined && c.by >= 0 ? PURPLE : RED;
    this.mist.visible = v.misty;
    this.band.visible = this.core.visible = !v.misty && !down;
    if (v.misty) {
      this.mist.scale.set(1.15, len, 1);
      this.mist.material.opacity = 0.8;
      this.mist.position.x = Math.sin(performance.now() * 0.004 + c.id) * 0.06;
    }
    this.band.material.color.copy(color);
    this.band.material.opacity = (0.3 + v.k * 0.55) * a;
    this.band.scale.set(0.16 + v.k * 0.42, len, 1);
    this.core.material.opacity = (0.55 + v.k * 0.45) * a;
    this.core.scale.set(0.055, len, 1);
    // 칼은 마지막 120ms에 내려온다
    const fall = -v.since;
    const y = down ? Math.max(0, v.since - 110) * 0.05 : fall < 120 && !c.fake ? (fall / 120) * 5.5 : -99;
    this.blade.visible = y > -1;
    this.blade.position.y = 1.3 + Math.max(0, y);
    this.blade.scale.z = len;
  }
}

/* ── 무대 ────────────────────────────────────────────────────────────── */

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();
const v3 = new THREE.Vector3();

export class MukWorld {
  root = new THREE.Group();
  private wood = woodTexture();
  private strip = stripTexture(false);
  private soft = stripTexture(true);
  private granny = buildGranny();
  private muks: Muk[] = [];
  private cuts: CutGfx[] = [];
  private pieces: { m: THREE.Mesh; at: number; side: number; x: number }[] = [];
  private acorns: THREE.Group[] = [];
  private steam: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private bowl = new THREE.Group();
  private aim: THREE.Mesh[] = [];
  private drums: THREE.Group[] = [];
  private lastFx = 0;
  private chop = 0;
  private bowlAt = 0;
  private cam = { x: 0, dist: 0 };

  constructor(seats: number, me: number, high: boolean) {
    const board = mesh(new THREE.BoxGeometry(BOARD_HALF * 2 + 0.3, 0.5, BOARD_LEN), [0, 1, 2, 3, 4, 5].map((i) => (i === 2 ? mat("#ffffff", { map: this.wood, roughness: 0.62 }) : mat("#a86f3a"))) as unknown as THREE.Material, 0, -0.25, 3.5 - BOARD_LEN / 2);
    board.receiveShadow = true;
    const table = mesh(new THREE.PlaneGeometry(70, 60), mat("#3d2415", { roughness: 0.85 }), 0, -0.5, -12);
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.root.add(board, table, this.granny.root);
    // 도마 옆을 스쳐 가는 그릇과 채소 — 앞으로 나아가는 느낌
    const jar = mat("#5a3320", { roughness: 0.35 });
    const green = mat("#58a55c");
    const white = mat("#f7f7ee");
    const red = mat("#d8342b", { roughness: 0.4 });
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      const side = i % 2 ? 1 : -1;
      if (i % 5 === 0 || i % 5 === 3) {
        g.add(mesh(new THREE.SphereGeometry(0.95, 18, 14), jar, 0, 0.45, 0, high), mesh(new THREE.CylinderGeometry(0.72, 0.62, 0.22, 18), jar, 0, 1.35, 0));
      } else if (i % 5 === 1) {
        for (let k = 0; k < 4; k++) {
          const s = mesh(new THREE.CylinderGeometry(0.09, 0.1, 2.6, 8), k % 2 ? green : white, k * 0.2, -0.35 + (k % 2) * 0.1, 0);
          s.rotation.x = Math.PI / 2;
          g.add(s);
        }
      } else if (i % 5 === 2) {
        for (let k = 0; k < 3; k++) {
          const s = mesh(new THREE.ConeGeometry(0.17, 1.2, 10), red, k * 0.38 - 0.3, -0.32, k * 0.15);
          s.rotation.set(Math.PI / 2, 0, k * 0.5 - 0.5);
          g.add(s);
        }
      } else {
        g.add(mesh(new THREE.CylinderGeometry(0.85, 0.5, 0.6, 22, 1, true), mat("#e9e3d6", { side: THREE.DoubleSide, roughness: 0.3 }), 0, -0.2, 0, high), mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.04, 20), mat("#b5402a", { roughness: 0.3 }), 0, 0, 0));
      }
      g.position.set(side * (BOARD_HALF + 1.7 + (i % 3) * 0.7), 0, 0);
      g.userData.z = i * 3.1;
      this.drums.push(g);
      this.root.add(g);
    }
    const bladeMat = mat("#eef3f8", { metalness: 0.6, roughness: 0.22, transparent: true, opacity: 0.86 });
    for (let i = 0; i < MAX_CUTS; i++) {
      const c = new CutGfx(this.strip, this.soft, bladeMat);
      this.cuts.push(c);
      this.root.add(c.root);
    }
    for (let s = 0; s < seats; s++) {
      const m = new Muk(s, s === me);
      this.muks.push(m);
      this.root.add(m.root);
    }
    const nut = mat("#d08a3e", { roughness: 0.3, emissive: "#7a4210", emissiveIntensity: 0.45 });
    const cup = mat("#6b4a2a", { roughness: 0.95 });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const cap = mesh(new THREE.SphereGeometry(0.27, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), cup, 0, 0.06, 0);
      const body = mesh(new THREE.SphereGeometry(0.21, 14, 12), nut, 0, 0, 0, true);
      body.scale.y = 1.55;
      const glow = mesh(new THREE.RingGeometry(0.34, 0.42, 26), new THREE.MeshBasicMaterial({ color: "#fde047", transparent: true, opacity: 0.85, depthWrite: false }), 0, -0.27, 0);
      glow.rotation.x = -Math.PI / 2;
      const spin = new THREE.Group();
      spin.add(cap, body, mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.16, 6), cup, 0, 0.38, 0));
      g.add(spin, glow);
      this.acorns.push(g);
      this.root.add(g);
    }
    const mist = new THREE.MeshBasicMaterial({ map: this.softBlob(), transparent: true, opacity: 0.2, depthWrite: false });
    for (let i = 0; i < 7; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5), mist.clone());
      this.steam.push(p);
      this.root.add(p);
    }
    // 묵사발
    const glaze = mat("#f1ece0", { roughness: 0.25, side: THREE.DoubleSide });
    const pts = [[0.2, 0], [0.7, 0.05], [1.15, 0.45], [1.35, 1]].map(([x, y]) => new THREE.Vector2(x, y));
    this.bowl.add(mesh(new THREE.LatheGeometry(pts, 28), glaze, 0, 0, 0, true), mesh(new THREE.CylinderGeometry(1.2, 1.0, 0.06, 26), mat("#c9803d", { roughness: 0.2 }), 0, 0.62, 0));
    const cube = new THREE.BoxGeometry(0.26, 0.26, 0.62);
    const mm = mat("#7c4a2d", { roughness: 0.25 });
    for (let i = 0; i < 12; i++) {
      const c = mesh(cube, mm, Math.cos(i * 2.4) * (0.25 + (i % 3) * 0.28), 0.7 + (i % 3) * 0.1, Math.sin(i * 2.4) * (0.25 + (i % 3) * 0.26));
      c.rotation.set(0.2 * (i % 3), i, 0.15);
      this.bowl.add(c);
    }
    for (let i = 0; i < 6; i++) this.bowl.add(mesh(new THREE.BoxGeometry(0.05, 0.03, 0.4), i % 2 ? green : red, Math.cos(i) * 0.35, 1.03, Math.sin(i * 1.7) * 0.35));
    this.bowl.visible = false;
    this.root.add(this.bowl);
    for (let i = 0; i < 3; i++) {
      const a = mesh(new THREE.PlaneGeometry(0.09, 13), new THREE.MeshBasicMaterial({ color: "#c084fc", transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }), 0, 0.04, 0);
      a.rotation.order = "YXZ";
      a.rotation.x = -Math.PI / 2;
      this.aim.push(a);
      this.root.add(a);
    }
  }

  private softBlob() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,0.9)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  update(sh: SceneShared, camera: THREE.PerspectiveCamera, size: { width: number; height: number }, dtRaw: number, now: number) {
    const s = sh.buf.latest();
    if (!s) return;
    const dt = Math.min(dtRaw, 0.05);
    const v = frameView(sh, now);
    const moving = s.phase === "run" || s.phase === "countdown";
    const flow = moving ? (Math.max(0, v.runT) / 1000) * 1.6 : 0;
    this.wood.offset.y = flow / 6;
    for (const d of this.drums) d.position.z = 4 - ((((31 - d.userData.z - flow) % 31) + 31) % 31);
    v.cuts.sort((a, b) => a.c.id - b.c.id);
    for (let i = 0; i < MAX_CUTS; i++) this.cuts[i].update(v.cuts[i]);

    // 할머니: 끝없는 도마에선 멀리, 완주 판에선 점점 다가온다. 주방장 판에선 늘 앞에
    const far = s.options.mode === "endless" ? 9 : s.options.mode === "chef" ? 6.6 : 5.4 + (1 - v.progress) * (FAR - 5.4);
    const g = this.granny;
    g.root.scale.setScalar(0.84);
    g.root.position.set(Math.sin(now * 0.0007) * 0.4, -0.5, -far);
    const next = v.cuts.reduce((m, c) => (c.since < 0 && !c.c.fake ? Math.min(m, -c.since) : m), 9999);
    if (v.cuts.some((c) => c.since >= 0 && c.since < 60 && !c.c.fake)) this.chop = 1;
    this.chop = Math.max(0, this.chop - dt * 5);
    const raise = this.chop > 0 ? -0.2 * this.chop : next < 700 ? -1.2 - (1 - next / 700) * 1.3 : -0.7;
    g.right.rotation.x += (raise - g.right.rotation.x) * (this.chop > 0 ? 0.6 : 0.2);
    g.left.rotation.x = -0.5 + Math.sin(now * 0.004) * 0.06;
    g.head.rotation.z = Math.sin(now * 0.0016) * 0.05;
    g.head.position.y = 3.1 - this.chop * 0.12;
    g.brows.forEach((b, i) => (b.rotation.z = (i ? 1 : -1) * (0.1 + v.progress * 0.3)));

    for (let i = 0; i < this.muks.length; i++) this.muks[i].update(mukView(sh, i, now), dt, now + i * 137, s.phase === "roundEnd" ? Math.abs(Math.sin(now * 0.008)) * 0.35 : 0, s.chef === sh.mySeat);
    for (let i = 0; i < this.acorns.length; i++) {
      const a = v.acorns[i];
      const o = this.acorns[i];
      o.visible = !!a;
      if (!a) continue;
      o.position.set(a.a.x, 0.3, -a.k * 11);
      o.children[0].rotation.set(-1.15, now * 0.004, 0.35 + Math.sin(now * 0.008) * 0.2);
    }
    this.fx(sh, now);
    // 김: 김 서림 토막에서 짙어진다
    const misty = v.cuts.some((c) => c.c.veil);
    this.steam.forEach((p, i) => {
      const u = (now * 0.00009 + i / this.steam.length) % 1;
      p.position.set(Math.sin(i * 2.4 + now * 0.0002) * 4.5, 0.6 + u * 4, -7 - (i % 3) * 2.5);
      p.quaternion.copy(camera.quaternion);
      p.material.opacity = Math.sin(u * Math.PI) * (misty ? 0.42 : 0.14);
    });
    this.aim.forEach((a, i) => {
      const t = sh.aim;
      a.visible = !!t && (i === 1 || t.grid);
      if (!t) return;
      a.position.set(t.x + (i - 1) * GRID_SPACING, 0.04, t.z);
      a.rotation.y = -t.a;
    });
    this.camera(sh, camera, size, dt, now);
  }

  private fx(sh: SceneShared, now: number) {
    for (const f of sh.fx) {
      if (f.at <= this.lastFx) continue;
      this.lastFx = f.at;
      if (f.ev.k === "hit" && f.ev.piece.length >= 6) {
        const m = new THREE.Mesh(prism(f.ev.piece, MUK_H), mat("#a9683c", { roughness: 0.25, transparent: true, emissive: "#6b3414", emissiveIntensity: 0.5 }));
        m.castShadow = true;
        this.pieces.push({ m, at: now, side: f.ev.side, x: f.ev.x });
        this.root.add(m);
        if (this.pieces.length > MAX_PIECES) this.drop(0);
      }
      if (f.ev.k === "ko") {
        this.bowlAt = now;
        this.bowl.position.x = f.ev.x;
      }
    }
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      const u = (now - p.at) / 1000;
      if (u > 1.1) {
        this.drop(i);
        continue;
      }
      p.m.position.set(p.x + p.side * (0.12 + u * 1.9), Math.max(-1.5, u * 2.2 - u * u * 6), u * 1.7);
      p.m.rotation.z = -p.side * u * 2.2;
      (p.m.material as THREE.MeshStandardMaterial).opacity = Math.min(1, 2.2 - u * 2);
    }
    const s = sh.buf.latest();
    const mine = s?.players[sh.mySeat];
    const show = this.bowlAt > 0 && !!mine && s!.chef !== sh.mySeat && !sh.local.body.alive && s!.phase !== "countdown";
    this.bowl.visible = show;
    if (show) {
      const u = Math.min(1, (now - this.bowlAt) / 420);
      this.bowl.position.y = u < 1 ? (1 - u * u) * 5 : Math.abs(Math.sin(Math.min(Math.PI, (now - this.bowlAt - 420) * 0.012))) * 0.16;
      this.bowl.scale.setScalar(0.78);
    } else if (sh.local.body.alive) this.bowlAt = 0;
  }

  private drop(i: number) {
    const [p] = this.pieces.splice(i, 1);
    this.root.remove(p.m);
    p.m.geometry.dispose();
    (p.m.material as THREE.Material).dispose();
  }

  /** 뒤에서 비스듬히 내려다본다. 세로 화면은 도마 폭이 꽉 차게 물러난다 */
  private camera(sh: SceneShared, cam: THREE.PerspectiveCamera, size: { width: number; height: number }, dt: number, now: number) {
    const aspect = size.width / Math.max(1, size.height);
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const want = Math.max(7.4, (BOARD_HALF + 0.35) / (tan * aspect) + 0.9);
    this.cam.dist += (want - this.cam.dist) * (this.cam.dist ? 1 - Math.exp(-dt * 6) : 1);
    const d = this.cam.dist;
    const b = sh.local.body;
    this.cam.x += ((aspect > 1 && b.alive ? b.x * 0.12 : 0) - this.cam.x) * (1 - Math.exp(-dt * 5));
    const k = sh.shake;
    sh.shake = Math.max(0, k - dt * 3);
    const j = k > 0 ? Math.sin(now * 0.11) * 0.12 * k : 0;
    const tilt = aspect > 1 ? 0.47 : 0.66;
    const lookZ = aspect > 1 ? -2.3 : -2.2;
    cam.position.set(this.cam.x + j, Math.sin(tilt) * d, lookZ + Math.cos(tilt) * d);
    cam.lookAt(this.cam.x * 0.6 + j, aspect > 1 ? 0.45 : 0, lookZ);
    applyCameraKick(cam, 0.25, now);
    cam.updateMatrixWorld();
    sh.pick = (px, py) => {
      ndc.set((px / size.width) * 2 - 1, 1 - (py / size.height) * 2);
      ray.setFromCamera(ndc, cam);
      return ray.ray.intersectPlane(ground, hit) ? { x: hit.x, z: hit.z } : null;
    };
    for (let i = 0; i < sh.labels.length; i++) {
      const el = sh.labels[i];
      if (!el) continue;
      const m = i === sh.mySeat ? null : mukView(sh, i, now);
      if (!m?.alive) {
        el.style.display = "none";
        continue;
      }
      v3.set(m.x, MUK_H + 0.35, 0).project(cam);
      el.style.display = "";
      el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height - (i % 3) * 13).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) x.dispose();
    });
    this.wood.dispose();
    this.strip.dispose();
    this.soft.dispose();
  }
}
