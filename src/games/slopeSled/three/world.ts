import * as THREE from "three";
import { applyCameraKick, reducedMotion } from "@/games/shared/impact";
import { rampAt, ballS } from "../body";
import type { Course, Chunk } from "../course";
import { BANK, CHUNK, type Ride } from "../data";
import { frameView, type FrameView, type SceneShared, type SledView } from "../stage";
import { Sled, fishGeometry, lodge, mat, mesh, puffGeometry, rampTexture, rockGeometry, snowTexture, snowmanGeometry, softTexture, treeGeometry, wedgeGeometry } from "./art";

/**
 * 비탈길 썰매 3D 무대 (룰북 §8). React 밖에서 매 프레임 직접 움직인다.
 * 땅은 카메라 둘레만 담는 긴 띠 하나를 계속 다시 쓰고, 나무·바위·눈덩이는 인스턴스로 한 번에 그린다.
 */

interface Sky {
  top: string;
  mid: string;
  low: string;
  sun: string;
  sunPow: number;
  hemi: [string, string, number];
  light: [string, number];
  snow: string;
  night: boolean;
}
/** 판마다 돌아가는 하늘: 맑은 아침 · 노을 · 달밤 */
export const SKIES: Sky[] = [
  { top: "#2f7fd6", mid: "#8cc4f2", low: "#dceefb", sun: "#fff6d8", sunPow: 260, hemi: ["#ffffff", "#9fc0e6", 1.25], light: ["#fff8ec", 2.3], snow: "#ffffff", night: false },
  { top: "#4a4f9e", mid: "#e58f86", low: "#ffd3a8", sun: "#fff0c0", sunPow: 120, hemi: ["#f3efff", "#8d96d8", 1.55], light: ["#ffe0c4", 2.2], snow: "#ffffff", night: false },
  { top: "#081130", mid: "#1f3a7a", low: "#4668ab", sun: "#e8f0ff", sunPow: 900, hemi: ["#a9c1ff", "#33488c", 1.35], light: ["#cfe0ff", 1.9], snow: "#dfe9ff", night: true },
];

/** 땅을 그리는 범위: 🤳 뒤 화면에 눈사태까지 보이게 뒤로도 넉넉히 */
const BACK = 72;
const ROWS = 150;
/** 길 가장자리에서 바깥쪽으로 */
const OUT = [0, BANK, 6, 11, 19, 32, 50];
const COLS = OUT.length * 2 + 3;
const PUFFS = 150;
const SPRAY = 520;
const v3 = new THREE.Vector3();
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 땅 높이: 길은 0, 길 밖은 눈둑과 언덕 */
function groundY(course: Course, s: number, x: number, half = course.half(s)): number {
  const e = Math.abs(x) - half;
  if (e <= 0) return 0;
  const side = x < 0 ? 5 : 0;
  const bank = Math.min(1, e / BANK);
  const hill = Math.max(0, e - BANK);
  return bank * bank * 0.7 + hill * 0.17 + Math.min(1, hill / 8) * (1.5 * Math.sin(s * 0.052 + side) + 1.1 * Math.sin(s * 0.021 + x * 0.09 + side));
}

export class SledWorld {
  root = new THREE.Group();
  private sleds: (Sled | null)[] = [];
  private terrain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private rowKey = -1;
  private chunkKey = "";
  private courseKey: Course | null = null;
  private trees: THREE.InstancedMesh;
  private rocks: THREE.InstancedMesh;
  private men: THREE.InstancedMesh;
  private fish: THREE.InstancedMesh;
  private fishList: { s: number; x: number; id: number }[] = [];
  private ramps: { root: THREE.Group; wedge: THREE.Mesh; flags: THREE.Mesh[] }[] = [];
  private puffs: THREE.InstancedMesh;
  private lodge = lodge();
  private signs: { root: THREE.Group; tex: THREE.CanvasTexture; g: CanvasRenderingContext2D; at: number }[] = [];
  private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private ridges: THREE.Mesh[] = [];
  private stars: THREE.Points;
  private balls: { m: THREE.Mesh; lane: THREE.Mesh }[] = [];
  private aim: THREE.Mesh;
  private laneGeo: THREE.PlaneGeometry;
  private pts: { geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array; vel: Float32Array; life: Float32Array; next: number };
  private flakes: THREE.Points;
  private streaks: THREE.LineSegments;
  private trails: { m: THREE.Mesh; at: { s: number; x: number; on: boolean }[] }[] = [];
  private soft = softTexture();
  private snowTex = snowTexture();
  private rampTex = rampTexture();
  /** 카메라에서 본 내 썰매 자리 (카메라 좌표). z=0이면 비치기 끔 */
  private sight = { value: new THREE.Vector3() };
  /** 카메라 코앞이라 본 화면에서 뺀 썰매들 */
  private lens: THREE.Object3D[] = [];
  private hemi = new THREE.HemisphereLight();
  private sun = new THREE.DirectionalLight();
  private lastFx = 0;
  private cam = { s: -6, x: 0, h: 3.4, back: 7.5, look: 0, focus: -1, fov: 62, side: 0 };
  private self = new THREE.PerspectiveCamera(48, 2.6, 0.2, 170);
  private skyKey = -1;
  private view: FrameView | null = null;
  private far: number;

  constructor(seats: number, private me: number, private high: boolean) {
    this.far = high ? 215 : 165;
    const cast = high;

    /* 땅 */
    const geo = new THREE.BufferGeometry();
    const n = ROWS * COLS;
    for (const [k, size] of [["position", 3], ["normal", 3], ["color", 3], ["uv", 2]] as const) {
      const a = new THREE.BufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(k, a);
    }
    const idx: number[] = [];
    for (let r = 0; r + 1 < ROWS; r++)
      for (let c = 0; c + 1 < COLS; c++) {
        const a = r * COLS + c;
        idx.push(a, a + 1, a + COLS + 1, a, a + COLS + 1, a + COLS);
      }
    geo.setIndex(idx);
    this.terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: this.snowTex, vertexColors: true, roughness: 0.92 }));
    this.terrain.frustumCulled = false;
    this.terrain.receiveShadow = high;
    this.root.add(this.terrain);

    /* 길 위의 것들 */
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, count: number, shadow = cast) => {
      const o = new THREE.InstancedMesh(g, m, count);
      o.frustumCulled = false;
      o.castShadow = shadow;
      o.count = 0;
      this.root.add(o);
      return o;
    };
    const vc = (more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true, ...more });
    this.trees = inst(treeGeometry(!high), this.seeThrough(vc()), high ? 760 : 430);
    this.rocks = inst(rockGeometry(), this.seeThrough(vc()), 60);
    this.men = inst(snowmanGeometry(), vc({ flatShading: false }), 60);
    this.fish = inst(fishGeometry(), vc({ roughness: 0.5, emissive: "#7a3d08", emissiveIntensity: 0.45 }), 40);
    this.puffs = inst(puffGeometry(!high), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, flatShading: true, emissive: "#8fb4e0", emissiveIntensity: 0.16 }), PUFFS, false);

    const wedge = wedgeGeometry();
    const rampMat = new THREE.MeshStandardMaterial({ map: this.rampTex, roughness: 0.6 });
    const flag = new THREE.PlaneGeometry(0.9, 0.55);
    flag.translate(0.45, 0, 0);
    const pole = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6);
    for (let i = 0; i < 10; i++) {
      const root = new THREE.Group();
      const w = mesh(wedge, rampMat, 0, 0, 0, cast);
      root.add(w);
      const flags = [-1, 1].map(() => {
        const p = mesh(pole, mat("#f8fafc"), 0, 1.3, 0);
        p.add(mesh(flag, new THREE.MeshBasicMaterial({ color: "#f97316", side: THREE.DoubleSide }), 0, 1, 0));
        root.add(p);
        return p;
      });
      root.visible = false;
      this.root.add(root);
      this.ramps.push({ root, wedge: w, flags });
    }

    /* 거리 표지판 */
    for (let i = 0; i < 2; i++) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 96;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const root = new THREE.Group();
      root.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 3, 6), mat("#6b4527"), 0, 1.5, -0.08), mesh(new THREE.BoxGeometry(3.4, 1.3, 0.12), mat("#8a5a34"), 0, 2.7, -0.07, cast), mesh(new THREE.PlaneGeometry(3.3, 1.2), new THREE.MeshBasicMaterial({ map: tex }), 0, 2.7, 0));
      this.root.add(root);
      this.signs.push({ root, tex, g: c.getContext("2d")!, at: -1 });
    }
    this.lodge.visible = false;
    this.root.add(this.lodge);

    /* 하늘 */
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(400, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sun: { value: new THREE.Color() }, dir: { value: new THREE.Vector3(0.45, 0.2, -0.87).normalize() }, spow: { value: 200 }, aurora: { value: 0 }, time: { value: 0 } },
        vertexShader: "varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 sun; uniform vec3 dir; uniform float spow; uniform float aurora; uniform float time; varying vec3 d;
          void main(){ vec3 n = normalize(d); float h = n.y + 0.12;
            vec3 c = mix(low, mid, smoothstep(0.0, 0.2, h)); c = mix(c, top, smoothstep(0.16, 0.62, h));
            float s = max(0.0, dot(n, dir)); c += sun * (pow(s, spow) * 1.1 + pow(s, 9.0) * 0.17 * (1.0 - aurora * 0.7));
            if (aurora > 0.0) { float w = sin(n.x * 5.0 + time * 0.25) * 0.05 + sin(n.x * 11.0 - time * 0.4) * 0.025;
              float b = smoothstep(0.17 + w, 0.24 + w, h) * (1.0 - smoothstep(0.24 + w, 0.55 + w, h)); b *= 0.55 + 0.45 * sin(n.x * 38.0 + time * 0.7);
              c += aurora * b * mix(vec3(0.12,0.85,0.55), vec3(0.5,0.25,0.9), smoothstep(0.25, 0.5, h)) * 0.6; }
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.root.add(this.sky);
    for (const k of [0, 1]) {
      const m = new THREE.Mesh(this.ridge(k), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false }));
      m.frustumCulled = false;
      m.renderOrder = -9 + k;
      this.ridges.push(m);
      this.root.add(m);
    }
    const st = new Float32Array(360);
    for (let i = 0; i < 120; i++) {
      const a = hash(i) * 6.283;
      const e = 0.18 + hash(i + 400) * 1.1;
      st.set([Math.cos(a) * Math.cos(e) * 380, Math.sin(e) * 380, Math.sin(a) * Math.cos(e) * 380], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(st, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: "#ffffff", size: 1.8, sizeAttenuation: false, fog: false, depthWrite: false, transparent: true, opacity: 0.85 }));
    this.stars.renderOrder = -8;
    this.stars.frustumCulled = false;
    this.root.add(this.stars);

    /* 빛 */
    if (high) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(1536, 1536);
      const c = this.sun.shadow.camera;
      Object.assign(c, { left: -24, right: 24, top: 34, bottom: -16, near: 5, far: 120 });
      this.sun.shadow.bias = -0.0009;
      this.sun.shadow.normalBias = 0.05;
    }
    this.root.add(this.hemi, this.sun, this.sun.target);

    /* 썰매 자리 */
    for (let s = 0; s < seats; s++) {
      this.sleds.push(null);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(44 * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(44 * 4 * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const t: number[] = [];
      for (let i = 0; i < 43; i++) for (const o of [0, 2]) t.push(i * 4 + o, i * 4 + o + 1, i * 4 + o + 5, i * 4 + o, i * 4 + o + 5, i * 4 + o + 4);
      g.setIndex(t);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.frustumCulled = false;
      m.renderOrder = 1;
      this.trails.push({ m, at: [] });
      this.root.add(m);
    }

    /* 눈덩이와 그 길 */
    this.laneGeo = new THREE.PlaneGeometry(1, 1, 1, 18);
    const laneMat = (color: string) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
    for (let i = 0; i < 5; i++) {
      const m = mesh(puffGeometry(!high), mat("#f3f8ff", { flatShading: true }), 0, 0, 0, cast);
      m.scale.setScalar(1.6);
      const lane = new THREE.Mesh(this.laneGeo.clone(), laneMat("#ef4444"));
      for (const o of [m, lane]) {
        o.visible = false;
        o.frustumCulled = false;
        this.root.add(o);
      }
      this.balls.push({ m, lane });
    }
    this.aim = new THREE.Mesh(this.laneGeo.clone(), laneMat("#a855f7"));
    this.aim.frustumCulled = false;
    this.aim.visible = false;
    this.root.add(this.aim);

    /* 알갱이 */
    const pg = new THREE.BufferGeometry();
    const pos = new Float32Array(SPRAY * 3);
    const col = new Float32Array(SPRAY * 4);
    pg.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute("color", new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
    const pm = new THREE.Points(pg, new THREE.PointsMaterial({ map: this.soft, size: 0.62, vertexColors: true, transparent: true, depthWrite: false }));
    pm.frustumCulled = false;
    this.pts = { geo: pg, pos, col, vel: new Float32Array(SPRAY * 3), life: new Float32Array(SPRAY), next: 0 };
    this.root.add(pm);
    const fl = new Float32Array((high ? 420 : 200) * 3);
    for (let i = 0; i < fl.length; i++) fl[i] = hash(i * 1.7) * 40;
    const fg = new THREE.BufferGeometry();
    fg.setAttribute("position", new THREE.BufferAttribute(fl, 3).setUsage(THREE.DynamicDrawUsage));
    this.flakes = new THREE.Points(fg, new THREE.PointsMaterial({ map: this.soft, size: 0.2, transparent: true, opacity: 0.9, depthWrite: false }));
    this.flakes.frustumCulled = false;
    this.root.add(this.flakes);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(36 * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.streaks = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
    this.streaks.frustumCulled = false;
    this.root.add(this.streaks);
  }

  /** 먼 산줄기 한 바퀴 (k = 0 먼 것, 1 가까운 것) */
  private ridge(k: number): THREE.BufferGeometry {
    const n = 84;
    const R = 392 - k * 30;
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const peak = (i: number) => {
      const a = (i % n) / n;
      return (k ? 6 : 34) + (Math.abs(Math.sin(a * 23 + k * 2)) * 26 + Math.abs(Math.sin(a * 57 + k)) * 15 + hash((i % n) + k * 90) * 14) * (k ? 0.75 : 1.25);
    };
    for (let i = 0; i < n; i++) {
      const [a, b] = [(i / n) * 6.2832, ((i + 1) / n) * 6.2832];
      const [h, j] = [peak(i), peak(i + 1)];
      const at = (t: number, y: number) => [Math.cos(t) * R, y, Math.sin(t) * R];
      const cap = (y: number) => y - 11 - hash(i + k) * 6;
      pos.push(...at(a, -150), ...at(b, cap(j)), ...at(b, -150), ...at(a, -150), ...at(a, cap(h)), ...at(b, cap(j)));
      pos.push(...at(a, cap(h)), ...at(b, j), ...at(b, cap(j)), ...at(a, cap(h)), ...at(a, h), ...at(b, j));
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    return g;
  }

  private setSky(i: number, scene: THREE.Scene) {
    if (this.skyKey === i) return;
    this.skyKey = i;
    const k = SKIES[i];
    const u = this.sky.material.uniforms;
    u.top.value.set(k.top);
    u.mid.value.set(k.mid);
    u.low.value.set(k.low);
    u.sun.value.set(k.sun);
    u.spow.value = k.sunPow;
    u.aurora.value = k.night ? 1 : 0;
    this.stars.visible = k.night;
    const low = new THREE.Color(k.low);
    scene.fog = new THREE.Fog(low, this.far * 0.34, this.far);
    scene.background = low;
    this.hemi.color.set(k.hemi[0]);
    this.hemi.groundColor.set(k.hemi[1]);
    this.hemi.intensity = k.hemi[2];
    this.sun.color.set(k.light[0]);
    this.sun.intensity = k.light[1];
    this.terrain.material.color.set(k.snow);
    // 먼 산은 하늘빛에 물든다
    this.ridges.forEach((m, j) => {
      const c = m.geometry.attributes.color as THREE.BufferAttribute;
      const rock = new THREE.Color(k.top).lerp(low, j ? 0.42 : 0.62);
      const cap = new THREE.Color(k.night ? "#8fa9dd" : "#ffffff").lerp(low, j ? 0.2 : 0.45);
      for (let q = 0; q < c.count; q++) {
        const z = q % 12 < 6 ? rock : cap;
        c.setXYZ(q, z.r, z.g, z.b);
      }
      c.needsUpdate = true;
    });
  }

  private at(course: Course, s: number, x: number, y = 0, out = v3) {
    const p = course.spot(s);
    return out.set(p.X + Math.cos(p.th) * x, p.Y + y, p.Z + Math.sin(p.th) * x);
  }

  /* ── 땅 다시 쓰기 ─────────────────────────────────────────────────── */

  private buildGround(course: Course, camS: number) {
    const key = Math.floor(camS / 4);
    if (key === this.rowKey) return;
    this.rowKey = key;
    // 뒤는 성기게, 카메라 앞은 촘촘하게. 줄은 늘 같은 s에 놓여서 땅이 꿈틀거리지 않는다
    const near = Math.floor((key * 4 - 16) / 8) * 8;
    const from = near - BACK + 16;
    const to = key * 4 + this.far;
    const gaps = course.between(Math.max(0, from), to).flatMap((c) => c.gaps);
    const rows: { s: number; deep: boolean; lip: boolean }[] = [];
    for (let s = from; s < to && rows.length < ROWS - 5; s += s < near ? 8 : s < near + 104 ? 2 : 4) {
      const g = gaps.find((q) => s >= q.s - 0.6 && s < q.s + q.len + 0.6);
      if (g) {
        rows.push({ s: g.s, deep: false, lip: true }, { s: g.s + 0.25, deep: true, lip: true }, { s: g.s + g.len - 0.25, deep: true, lip: true }, { s: g.s + g.len, deep: false, lip: true });
        // 틈을 지난 다음 격자 줄부터 다시 잇는다
        while (s + 2 < g.s + g.len + 0.6) s += 2;
        gaps.splice(gaps.indexOf(g), 1);
        continue;
      }
      rows.push({ s, deep: false, lip: false });
    }
    while (rows.length < ROWS) rows.push({ ...rows[rows.length - 1] });
    const g = this.terrain.geometry;
    const pos = g.attributes.position.array as Float32Array;
    const col = g.attributes.color.array as Float32Array;
    const uv = g.attributes.uv.array as Float32Array;
    const nor = g.attributes.normal.array as Float32Array;
    for (let r = 0; r < ROWS; r++) {
      const { s, deep, lip } = rows[r];
      const p = course.spot(s);
      const half = course.half(s);
      const c = Math.cos(p.th);
      const sn = Math.sin(p.th);
      const ice = s > 0 && course.chunk(Math.floor(s / CHUNK)).ices.some((i) => s >= i.s && s <= i.s + i.len);
      for (let j = 0; j < COLS; j++) {
        const o = OUT.length;
        const x = j < o ? -half - OUT[o - 1 - j] : j >= o + 3 ? half + OUT[j - o - 3] : (j - o - 1) * half * 0.5;
        const i = r * COLS + j;
        let y = groundY(course, s, x, half);
        const e = Math.abs(x) - half;
        if (deep) y -= e < 10 ? 13 : 5;
        // 틈의 가장자리는 삐뚤빼뚤하게
        const jag = lip && e < 40 ? Math.sin(x * 1.9 + s) * 0.35 : 0;
        const px = p.X + c * x + sn * jag;
        const pz = p.Z + sn * x - c * jag;
        pos[i * 3] = px;
        pos[i * 3 + 1] = p.Y + y;
        pos[i * 3 + 2] = pz;
        uv[i * 2] = x / 7;
        uv[i * 2 + 1] = s / 7;
        // 다져진 길은 푸르스름하게, 길 밖의 푹신한 눈은 하얗게
        let k: [number, number, number] = e < -0.2 ? [0.84, 0.91, 0.985] : e < BANK + 0.1 ? [0.93, 0.965, 1] : [0.97, 0.985, 1];
        if (ice && e < 0.1) k = [0.42, 0.76, 0.95];
        if (deep) k = [0.05, 0.22, 0.5];
        else if (lip) k = [0.5, 0.82, 1];
        col[i * 3] = k[0];
        col[i * 3 + 1] = k[1];
        col[i * 3 + 2] = k[2];
      }
    }
    for (let r = 0; r < ROWS; r++)
      for (let j = 0; j < COLS; j++) {
        const i = (r * COLS + j) * 3;
        const a = (Math.max(0, r - 1) * COLS + j) * 3;
        const b = (Math.min(ROWS - 1, r + 1) * COLS + j) * 3;
        const l = (r * COLS + Math.max(0, j - 1)) * 3;
        const q = (r * COLS + Math.min(COLS - 1, j + 1)) * 3;
        const [fx, fy, fz] = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
        const [sx, sy, sz] = [pos[q] - pos[l], pos[q + 1] - pos[l + 1], pos[q + 2] - pos[l + 2]];
        let nx = sy * fz - sz * fy;
        let ny = sz * fx - sx * fz;
        let nz = sx * fy - sy * fx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        nor[i] = nx;
        nor[i + 1] = ny;
        nor[i + 2] = nz;
      }
    for (const k of ["position", "normal", "color", "uv"]) (g.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
  }

  /* ── 나무 · 바위 · 점프대 자리 ────────────────────────────────────── */

  private placeThings(course: Course, camS: number, gone: Set<number>) {
    const key = `${Math.floor(camS / 20)}:${gone.size}`;
    if (key === this.chunkKey) return;
    this.chunkKey = key;
    const chunks = course.between(Math.max(0, camS - BACK), camS + this.far + 10);
    const count = { t: 0, r: 0, m: 0 };
    const put = (o: THREE.InstancedMesh, i: number, s: number, x: number, scale: number, turn: number, y = 0, tall = 1) => {
      const p = course.spot(s);
      P.set(p.X + Math.cos(p.th) * x, p.Y + y, p.Z + Math.sin(p.th) * x);
      Q.setFromEuler(E.set(0, turn - p.th, 0));
      o.setMatrixAt(i, M.compose(P, Q, S.set(scale, scale * tall, scale)));
    };
    const cap = this.trees.instanceMatrix.count;
    const back: { s: number; x: number; k: number }[] = [];
    this.fishList = [];
    for (const c of chunks) {
      for (const o of c.things) {
        if (o.k === "tree") put(this.trees, count.t++, o.s, o.x, o.r / 0.62, o.id * 1.3, -0.1, 1 + hash(o.id) * 0.25);
        else if (o.k === "rock" && count.r < 60) put(this.rocks, count.r++, o.s, o.x, o.r / 0.8, o.id * 0.8);
        else if (o.k === "snowman" && count.m < 60 && !gone.has(o.id)) put(this.men, count.m++, o.s, o.x, o.r / 0.75, (hash(o.id) - 0.5) * 0.7);
      }
      for (const q of c.snacks) if (!gone.has(q.id) && this.fishList.length < 40) this.fishList.push(q);
      this.scenery(course, c, back);
    }
    // 숲은 자리가 남는 만큼 (가까운 토막부터)
    for (const b of back) {
      if (count.t >= cap) break;
      put(this.trees, count.t++, b.s, b.x, 1 + b.k * 0.9, b.k * 9, groundY(course, b.s, b.x) - 0.2, 1 + b.k * 0.4);
    }
    this.trees.count = count.t;
    this.rocks.count = count.r;
    this.men.count = count.m;
    this.fish.count = this.fishList.length;
    for (const o of [this.trees, this.rocks, this.men]) o.instanceMatrix.needsUpdate = true;

    const ramps = chunks.flatMap((c) => c.ramps);
    this.ramps.forEach((g, i) => {
      const r = ramps[i];
      g.root.visible = !!r;
      if (!r) return;
      const a = course.spot(r.s);
      const b = course.spot(r.s + r.len);
      const wide = r.half > 4;
      this.at(course, r.s, r.x, 0.03, g.root.position);
      g.root.rotation.set(0, -a.th, 0);
      g.wedge.scale.set(r.half * 2, r.h, r.len);
      // 땅의 기울기만큼 함께 눕힌다
      g.wedge.rotation.x = -Math.atan2(a.Y - b.Y, r.len);
      g.flags.forEach((f, k) => {
        f.visible = !wide;
        f.position.set((k ? 1 : -1) * (r.half + 0.25), b.Y - a.Y + 1.7 + r.h * 0.4, -r.len);
      });
    });
    const goal = course.finish;
    this.lodge.visible = goal !== null && goal < camS + this.far + 60;
    if (goal !== null) {
      this.at(course, goal, 0, 0, this.lodge.position);
      this.lodge.rotation.y = -course.spot(goal).th;
    }
    // 250m마다 표지판
    for (const [k, sign] of this.signs.entries()) {
      const at = (Math.floor(Math.max(0, camS) / 250) + 1 + k) * 250;
      sign.root.visible = goal === null || at < goal;
      if (sign.at !== at) {
        sign.at = at;
        const { g } = sign;
        g.fillStyle = "#fef3c7";
        g.fillRect(0, 0, 256, 96);
        g.fillStyle = "#7c2d12";
        g.font = "900 58px sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(goal === null ? `${at}m` : `🏠 ${goal - at}m`, 128, 50);
        sign.tex.needsUpdate = true;
      }
      const x = course.half(at) + 2.6;
      this.at(course, at, x, groundY(course, at, x), sign.root.position);
      sign.root.rotation.y = -course.spot(at).th - 0.25;
    }
  }

  private scenery(course: Course, c: Chunk, out: { s: number; x: number; k: number }[]) {
    const n = this.high ? 46 : 26;
    const goal = course.finish;
    for (let i = 0; i < n; i++) {
      const h = c.i * 97 + i;
      const s = c.i * CHUNK + hash(h) * CHUNK;
      if (goal !== null && s > goal - 14 && s < goal + 75 && i % 3) continue;
      const side = i % 2 ? 1 : -1;
      const d = hash(h + 0.5);
      out.push({ s, x: side * (course.half(s) + BANK + 1.2 + d * d * 34), k: hash(h + 0.25) });
    }
  }

  /* ── 눈사태 ───────────────────────────────────────────────────────── */

  private avalanche(course: Course, v: FrameView, now: number, camS: number, camX: number) {
    const o = this.puffs;
    // 아주 멀리 있으면 그리지 않는다
    o.visible = v.ava > camS - 130;
    if (!o.visible) return;
    for (let i = 0; i < PUFFS; i++) {
      const big = i >= PUFFS * 0.62;
      const rate = big ? 0.00022 : 0.00062;
      const u = (now * rate * (0.8 + hash(i) * 0.5) + hash(i + 7)) % 1;
      const x = (hash(i + 31) - 0.5) * (big ? 74 : 44);
      const a = u * Math.PI;
      // 앞에서 솟아 뒤로 넘어가는 물결
      const front = Math.sin(x * 0.35 + now * 0.0011) * 1.2 - Math.abs(x) * 0.09;
      const s = v.ava + front + (big ? -7 - hash(i + 5) * 13 : 0.6 - (1 - Math.cos(a)) * 3.6);
      const tall = big ? 3 + hash(i + 3) * 6 + Math.sin(now * 0.002 + i) * 0.8 : 0.2 + Math.sin(a * 0.62) * 4.6;
      let r = big ? 3.4 + hash(i + 9) * 2.6 : 0.8 + Math.sin(a) * 1.3 + u * 1.2;
      // 카메라를 삼킨 덩어리는 감춰서 화면이 하얗게 막히지 않게
      if (s > camS - 4 && Math.abs(x - camX) < 5.5 + r) r = 0.001;
      this.at(course, s, x, tall + groundY(course, s, x) * 0.6, P);
      Q.setFromEuler(E.set(-now * 0.003 * (big ? 0.4 : 1.6) + i, i * 2.1, 0));
      o.setMatrixAt(i, M.compose(P, Q, S.set(r, r * 0.92, r)));
    }
    o.count = PUFFS;
    o.instanceMatrix.needsUpdate = true;
  }

  /* ── 알갱이 ───────────────────────────────────────────────────────── */

  private puff(p: THREE.Vector3, n: number, vel: [number, number, number], spread: number, color: [number, number, number] = [1, 1, 1], life = 0.7) {
    const q = this.pts;
    const m = this.high ? n : Math.ceil(n * 0.6);
    for (let i = 0; i < m; i++) {
      const k = q.next;
      q.next = (q.next + 1) % SPRAY;
      const r = () => (Math.random() - 0.5) * 2;
      q.pos.set([p.x + r() * 0.3, p.y + 0.15 + Math.random() * 0.2, p.z + r() * 0.3], k * 3);
      q.vel.set([vel[0] + r() * spread, vel[1] + Math.random() * spread, vel[2] + r() * spread], k * 3);
      q.col.set([...color, 0.95], k * 4);
      q.life[k] = life * (0.6 + Math.random() * 0.8);
    }
  }

  private particles(dt: number) {
    const q = this.pts;
    for (let k = 0; k < SPRAY; k++) {
      if (q.life[k] <= 0) {
        q.col[k * 4 + 3] = 0;
        continue;
      }
      q.life[k] -= dt;
      q.vel[k * 3 + 1] -= 9 * dt;
      for (let a = 0; a < 3; a++) q.pos[k * 3 + a] += q.vel[k * 3 + a] * dt;
      q.col[k * 4 + 3] = clamp(q.life[k] * 2.2, 0, 0.95);
    }
    q.geo.attributes.position.needsUpdate = true;
    q.geo.attributes.color.needsUpdate = true;
  }

  private weather(cam: THREE.PerspectiveCamera, v: number, fast: number, dt: number, now: number) {
    const a = this.flakes.geometry.attributes.position as THREE.BufferAttribute;
    const c = cam.position;
    const f = a.array as Float32Array;
    const wrap = (d: number) => ((((d + 20) % 40) + 40) % 40) - 20;
    for (let i = 0; i < f.length; i += 3) {
      f[i] = c.x + wrap(f[i] + Math.sin(now * 0.001 + i) * dt * 0.8 - c.x);
      f[i + 1] = c.y + wrap(f[i + 1] - dt * 2.4 - c.y);
      f[i + 2] = c.z + wrap(f[i + 2] - c.z);
    }
    a.needsUpdate = true;
    // 빠를 때만 보이는 바람 줄
    const m = this.streaks.material as THREE.LineBasicMaterial;
    m.opacity += ((reducedMotion() ? 0 : clamp((v - 27) / 9, 0, 1) * 0.5 + fast * 0.2) - m.opacity) * Math.min(1, dt * 6);
    this.streaks.visible = m.opacity > 0.02;
    if (!this.streaks.visible) return;
    const l = this.streaks.geometry.attributes.position as THREE.BufferAttribute;
    const e = cam.matrixWorld.elements;
    for (let i = 0; i < 36; i++) {
      const g = hash(i) * 6.283;
      const r = 2.6 + hash(i + 50) * 4.5;
      const z = -34 + (((now * 0.001 * (40 + v) + hash(i + 90) * 34) % 34) + 34) % 34;
      const x = Math.cos(g) * r;
      const y = Math.sin(g) * r * 0.75;
      for (const [k, zz] of [z, z + 2.8].entries()) l.setXYZ(i * 2 + k, c.x + e[0] * x + e[4] * y + e[8] * zz, c.y + e[1] * x + e[5] * y + e[9] * zz, c.z + e[2] * x + e[6] * y + e[10] * zz);
    }
    l.needsUpdate = true;
  }

  /* ── 매 프레임 ────────────────────────────────────────────────────── */

  update(sh: SceneShared, scene: THREE.Scene, camera: THREE.PerspectiveCamera, size: { width: number; height: number }, dtRaw: number, now: number) {
    const snap = sh.buf.latest();
    const v = frameView(sh, now);
    this.view = v;
    if (!snap || !v) return;
    const dt = Math.min(dtRaw, 0.05);
    const { course } = v;
    if (course !== this.courseKey) {
      this.courseKey = course;
      this.rowKey = -1;
      this.chunkKey = "";
      this.cam.focus = -1;
      this.pts.life.fill(0);
      for (const t of this.trails) t.at = [];
      this.setSky((snap.seed + snap.round) % SKIES.length, scene);
    }
    this.camera(sh, v, camera, size, dt, now);
    this.at(course, v.focus.s, v.focus.x, v.focus.y + 0.9, this.sight.value).applyMatrix4(camera.matrixWorldInverse);
    const camS = this.cam.s;
    this.buildGround(course, camS);
    this.placeThings(course, camS, sh.gone);
    this.fishList.forEach((q, i) => {
      this.at(course, q.s, q.x, 0.85 + Math.sin(now * 0.005 + q.id) * 0.12, P);
      Q.setFromEuler(E.set(0, now * 0.0026 + q.id, 0.12));
      this.fish.setMatrixAt(i, M.compose(P, Q, S.setScalar(1.05)));
    });
    this.fish.instanceMatrix.needsUpdate = true;
    this.avalanche(course, v, now, camS, this.cam.x);

    const best = snap.phase === "roundEnd" || snap.phase === "gameOver" ? snap.history[snap.history.length - 1]?.rank : null;
    this.lens.length = 0;
    for (const q of v.sleds) this.sled(snap.players[q.seat].ride, q, course, v, dt, now, best?.[q.seat] === 1);
    this.fx(sh, course, v);
    this.particles(dt);
    const f = v.focus;
    this.weather(camera, f.v, f.boost ? 1 : 0, dt, now);

    // 눈덩이
    this.balls.forEach((o, i) => {
      const b = snap.balls[i];
      const s = b ? ballS(b, v.t) : 0;
      const on = !!b && s < camS + this.far && v.t < b.t + 4200;
      o.m.visible = on && v.t >= b.t && !(s < camS + 1 && s > camS - 5);
      o.lane.visible = on;
      if (!on) return;
      this.at(course, s, b.x, 1.5, o.m.position);
      o.m.rotation.set(-now * 0.013, -course.spot(s).th, 0, "YXZ");
      this.lane(o.lane, course, b.x, Math.max(s, v.ava), s + 75, 2.6);
      (o.lane.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.2 * Math.sin(now * 0.014);
      if (o.m.visible && Math.random() < dt * 40) this.puff(o.m.position, 2, [0, 1, 0], 2.5);
    });
    this.aim.visible = sh.aim !== null;
    if (sh.aim !== null) this.lane(this.aim, course, sh.aim, v.ava, v.ava + 120, 2.2);

    // 하늘과 빛은 카메라를 따라간다
    const c = camera.position;
    this.sky.position.copy(c);
    this.stars.position.copy(c);
    for (const r of this.ridges) r.position.set(c.x, c.y - 26, c.z);
    this.sky.material.uniforms.time.value = now / 1000;
    this.at(course, f.s + 6, 0, 0, this.sun.target.position);
    this.sun.position.copy(this.sun.target.position).add(v3.set(26, 44, 12));

    this.labels(sh, v, camera, size);
  }

  /** 눈 위의 긴 줄 (눈덩이 길 · 조준) */
  private lane(m: THREE.Mesh, course: Course, x: number, s0: number, s1: number, w: number) {
    const a = m.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      const u = Math.floor(i / 2) / 18;
      const s = s0 + (s1 - s0) * u;
      const p = this.at(course, s, x + (i % 2 ? 0.5 : -0.5) * w, 0.09 + (rampAt(course, s, x) ? 1 : 0));
      a.setXYZ(i, p.x, p.y, p.z);
    }
    a.needsUpdate = true;
  }

  private sled(ride: Ride, q: SledView, course: Course, v: FrameView, dt: number, now: number, cheer: boolean) {
    let o = this.sleds[q.seat];
    if (!o || o.ride !== ride) {
      if (o) this.root.remove(o.root, o.blob);
      o = new Sled(q.seat, ride, this.high, this.soft);
      this.sleds[q.seat] = o;
      this.root.add(o.root, o.blob);
    }
    const buried = !q.alive;
    // 카메라 코앞의 남의 썰매는 본 화면에서만 뺀다 (뒤 화면에는 그대로)
    const lens = q.seat !== v.focus.seat && Math.abs(q.s - this.cam.s) < 2.6 && Math.abs(q.x - this.cam.x) < 3;
    o.root.visible = !buried && !lens;
    if (lens && !buried) this.lens.push(o.root);
    const gy = q.b.air ? 0 : groundY(course, q.s, q.x);
    const p = course.spot(q.s);
    this.at(course, q.s, q.x, q.y + gy, o.root.position);
    const grade = course.grade(q.s);
    const ramp = !q.b.air && rampAt(course, q.s, q.x);
    o.update(q, dt, now, p.th, ramp ? grade - ramp.h / ramp.len : grade, clamp(1 - (q.s - v.ava) / 26, 0, 1), cheer);
    // 바닥 그림자
    o.blob.visible = !buried && !q.fallen && (!this.high || q.y > 0.4);
    if (o.blob.visible) {
      this.at(course, q.s, q.x, 0.07 + gy, o.blob.position);
      o.blob.rotation.set(-Math.PI / 2 - Math.atan(grade), 0, -p.th);
      o.blob.scale.setScalar(clamp(1.1 - q.y * 0.12, 0.45, 1.1));
    }

    // 눈보라: 꺾을 때 · 빠를 때 · 불꽃 대신 붕어빵 부스트의 금빛
    const ground = !q.b.air && q.alive && !q.fallen;
    const near = Math.abs(q.s - this.cam.s) < 60;
    if (ground && near && q.v > 5) {
      const turn = Math.abs(q.vx);
      const rate = (turn > 3 ? turn * 5 : 6) + (Math.abs(q.x) > course.half(q.s) ? 50 : 0) + (q.tumble >= 0 ? 70 : 0) + (q.done ? q.v * 3 : 0);
      if (Math.random() < rate * dt) {
        this.at(course, q.s - 0.6, q.x - Math.sign(q.vx) * 0.4, gy, P);
        const f = q.v * 0.45;
        this.puff(P, turn > 6 ? 3 : 2, [Math.sin(p.th) * f + Math.cos(p.th) * -q.vx * 0.25, 1.2, -Math.cos(p.th) * f + Math.sin(p.th) * -q.vx * 0.25], 1.5);
      }
    }
    if (q.boost && near && Math.random() < dt * 38) {
      this.at(course, q.s - 0.8, q.x, q.y + 0.3 + gy, P);
      const f = q.v * 0.6;
      this.puff(P, 1, [Math.sin(p.th) * f, 0.8, -Math.cos(p.th) * f], 1.1, [1, 0.78, 0.25], 0.5);
    }

    // 자국 두 줄
    const t = this.trails[q.seat];
    const last = t.at[t.at.length - 1];
    if (v.t > 0 && q.alive && (!last || Math.abs(q.s - last.s) > 1.3)) {
      t.at.push({ s: q.s, x: q.x, on: ground && q.tumble < 0 });
      if (t.at.length > 44) t.at.shift();
      const pos = t.m.geometry.attributes.position as THREE.BufferAttribute;
      const col = t.m.geometry.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < 44; i++) {
        const a = t.at[Math.min(i, t.at.length - 1)];
        const y = 0.05 + groundY(course, a.s, a.x) + (rampAt(course, a.s, a.x) ? 0.2 : 0);
        for (const [k, dx] of [-0.42, -0.24, 0.24, 0.42].entries()) {
          const w = this.at(course, a.s, a.x + dx, y);
          pos.setXYZ(i * 4 + k, w.x, w.y, w.z);
          col.setXYZW(i * 4 + k, 0.36, 0.53, 0.78, a.on && i < t.at.length ? 0.55 * Math.min(1, i / 14) : 0);
        }
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
    }
  }

  private fx(sh: SceneShared, course: Course, v: FrameView) {
    for (const f of sh.fx) {
      if (f.at <= this.lastFx) continue;
      this.lastFx = f.at;
      const q = v.sleds[f.seat];
      if (!q) continue;
      const p = course.spot(q.s);
      this.at(course, q.s + 0.6, q.x, q.y + 0.4, P);
      const fwd = (k: number): [number, number, number] => [Math.sin(p.th) * q.v * k, 3, -Math.cos(p.th) * q.v * k];
      const k = f.ev.k;
      if (k === "crash" || k === "down") this.puff(P, 34, fwd(0.3), 5);
      else if (k === "smash") this.puff(P, 40, fwd(0.8), 5.5);
      else if (k === "land") this.puff(P, "hard" in f.ev && f.ev.hard ? 26 : 10, fwd(0.7), 3.6);
      else if (k === "thud" || k === "ball" || k === "ballHit") this.puff(P, 30, fwd(0.6), 5);
      else if (k === "trick") this.puff(P, 30, fwd(0.8), 5, [1, 0.8, 0.3], 0.9);
      else if (k === "snack") this.puff(P, 12, fwd(0.9), 2.6, [1, 0.72, 0.28], 0.5);
      else if (k === "shove") this.puff(P, 22, fwd(0.8), 5, [1, 0.95, 0.7], 0.5);
      else if (k === "buried") this.puff(P, 60, fwd(0.4), 8);
      else if (k === "done") for (const c of [[1, 0.3, 0.4], [0.3, 0.7, 1], [1, 0.85, 0.2], [0.4, 0.9, 0.5]] as [number, number, number][]) this.puff(P, 16, [0, 7, 0], 6, c, 1.6);
    }
  }

  /* ── 카메라 ───────────────────────────────────────────────────────── */

  /** 카메라와 내 썰매 사이를 막는 나무 · 바위는 점점이 비쳐 보이게 한다 */
  private seeThrough(m: THREE.MeshStandardMaterial) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSight = this.sight;
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uSight;")
        .replace(
          "#include <clipping_planes_fragment>",
          `#include <clipping_planes_fragment>
          if (uSight.z < -0.5) {
            vec3 q = -vViewPosition;
            float along = clamp(dot(q, uSight) / dot(uSight, uSight), 0.0, 0.88);
            float off = length(q - uSight * along);
            float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
            if (smoothstep(1.1, 2.3, off) * 0.95 + 0.05 < grain) discard;
          }`,
        );
    };
    m.customProgramCacheKey = () => "sled-sight";
    return m;
  }

  private camera(sh: SceneShared, v: FrameView, cam: THREE.PerspectiveCamera, size: { width: number; height: number }, dt: number, now: number) {
    const f = v.focus;
    const c = this.cam;
    const tall = size.width / Math.max(1, size.height) < 0.9;
    const spectate = f.seat !== this.me || !f.alive;
    const gap = f.s - v.ava;
    const jump = c.focus !== f.seat;
    const k = jump ? 1 : 1 - Math.exp(-dt * 7);
    c.focus = f.seat;
    // 눈사태가 덮치면 카메라가 썰매 쪽으로 바짝 당겨진다
    const back = f.alive ? clamp(gap - 1.2, spectate ? 6.5 : 4.2, spectate ? 11 : tall ? 9.2 : 7.6) : 9;
    c.back += (back - c.back) * (jump ? 1 : 1 - Math.exp(-dt * 3.5));
    const h = (spectate ? 6.2 : tall ? 4.1 : 3.3) + clamp((7.6 - c.back) * 0.35, 0, 1.6) + Math.max(0, f.y) * 0.55;
    c.h += (h - c.h) * (jump ? 1 : 1 - Math.exp(-dt * 6));
    c.x += (f.x * 0.86 - c.x) * k;
    c.s = f.s - c.back;
    const wide = 62 + (reducedMotion() ? 0 : clamp((f.v - 18) * 0.85, 0, 13) + (f.boost ? 4 : 0));
    c.fov += (wide - c.fov) * (1 - Math.exp(-dt * 4));
    cam.fov = c.fov + (tall ? 8 : 0);
    cam.near = 0.2;
    cam.far = 460;

    const pos = this.at(v.course, c.s, c.x, c.h, new THREE.Vector3());
    // 눈둑 속으로 파고들지 않게
    const look = this.at(v.course, f.s + 9, f.x * 0.55, 0.9 + f.y * 0.35, new THREE.Vector3());
    // 출발 전: 산 위에서 무너지는 눈사태를 먼저 보여 주고 썰매 뒤로 돌아온다
    const intro = clamp((-v.t - 1500) / 1500, 0, 1);
    if (v.t < 0 && intro > 0) {
      const e = intro * intro * (3 - 2 * intro);
      pos.lerp(this.at(v.course, 15, 5, 3.2), e);
      // 썰매 줄을 뚫고 지나가지 않게 머리 위로 넘어간다
      pos.y += 4 * e * (1 - e) * 5.5;
      look.lerp(this.at(v.course, -12, 0, 4.5), e);
    }
    const close = f.alive && !f.done ? clamp(1 - gap / 20, 0, 1) : 0;
    const j = reducedMotion() ? 0 : sh.shake * 0.22 + (v.t > 0 ? close * 0.1 : 0.03);
    sh.shake = Math.max(0, sh.shake - dt * 2.6);
    pos.x += Math.sin(now * 0.071) * j;
    pos.y += Math.cos(now * 0.093) * j;
    cam.position.copy(pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
    if (!reducedMotion() && !spectate && v.t > 0) cam.rotateZ(clamp(-f.vx * 0.0055, -0.07, 0.07));
    applyCameraKick(cam, 0.3, now);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** 🤳 뒤를 비추는 작은 화면: 겁먹은 얼굴과 그 뒤의 눈사태 */
  selfie(aspect: number): THREE.PerspectiveCamera | null {
    const v = this.view;
    const f = v?.focus;
    if (!v || !f || f.seat !== this.me || !f.alive || f.done || v.t < 0) return null;
    this.sight.value.set(0, 0, 0);
    for (const o of this.lens) o.visible = true;
    const c = this.self;
    c.aspect = aspect;
    this.at(v.course, f.s + 3.6, f.x - 0.9, 2 + Math.max(0, f.y), c.position);
    c.lookAt(this.at(v.course, f.s - 9, f.x + 1.6, 1.7 + Math.max(0, f.y) * 0.8));
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    return c;
  }

  private labels(sh: SceneShared, v: FrameView, cam: THREE.PerspectiveCamera, size: { width: number; height: number }) {
    for (let i = 0; i < sh.labels.length; i++) {
      const el = sh.labels[i];
      if (!el) continue;
      const q = v.sleds[i];
      const far = q ? q.s - this.cam.s : 0;
      if (!q || !q.alive || q.fallen || i === sh.mySeat || far < 2 || far > 85) {
        el.style.display = "none";
        continue;
      }
      this.at(v.course, q.s, q.x, Math.max(0, q.y) + 2.2).project(cam);
      el.style.display = v3.z < 1 ? "" : "none";
      el.style.opacity = String(clamp(1.5 - far / 70, 0.35, 1));
      el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
        (x as THREE.MeshBasicMaterial).map?.dispose();
        x.dispose();
      }
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    });
    this.laneGeo.dispose();
    this.soft.dispose();
    this.snowTex.dispose();
    this.rampTex.dispose();
  }
}

