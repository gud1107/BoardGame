/**
 * 한판 붙자! 동작 재생 (룰북 §10) — 실제 사람의 격투 동작(CMU 모션캡처)을 VRM 몸에 입힌다.
 *
 * scripts/mocap/bake-fight.mjs가 구운 public/models/motion/fight.json을 읽는다. 한 표본은 뼈마다
 * "T포즈에 대한 월드 회전" D와 골반 위치(다리 길이 단위)다. VRM 정규화 뼈의 쉬는 자세가 바로 T포즈라서
 * 뼈의 로컬 회전 = D(부모)⁻¹ · D(뼈).
 *
 * 모든 동작은 왼발이 앞인 자세 · 상대가 +z. 화면 왼쪽을 보는 선수는 좌우를 뒤집어(mirror) 재생해
 * 가슴이 언제나 카메라 쪽을 향한다. three.js 수학만 쓰는 순수 함수라 바로 테스트한다.
 */

import * as THREE from "three";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import { gaitParents } from "@/games/shared/three/vrmGait";
import { toVrm0 } from "@/games/shared/three/vrmPose";
import { fingerAngles, thumbAngles } from "@/games/shared/three/vrmHands";

export const CLIP_NAMES = [
  "idleBox", "idleTkd", "idleSsi", "idleSword", "idleMage", "idleMask", "back", "run",
  "jump", "hopBack", "guard", "crouch", "sway", "fold",
  "fallBack", "slip", "flip", "upBack", "upFace",
  "jab", "cross", "hook", "body", "lunge", "upper", "upperLead", "lowPunch",
  "frontKick", "roundKick", "sideKick", "flyKick", "snapKick", "jumpKick", "butterfly", "spinKick", "sweep", "windmill",
  "scoop", "lift", "shove",
  "chop", "slash", "rise", "thrust", "lowThrust",
  "cast", "toss", "palm",
  "bow", "raise", "flex", "chicken", "cossack", "backflip", "cartwheel",
] as const;
export type ClipName = (typeof CLIP_NAMES)[number];

export interface Clip {
  /** 표본 수 · 표본 하나가 원본(120fps) 몇 프레임인지 · 맞는 순간의 표본 */
  n: number;
  step: number;
  hit: number;
  /** 0 한 번 · 1 이어지는 반복 · 2 왕복 */
  loop: number;
  /** n × 뼈 × (x, y, z, w) */
  q: Float32Array;
  /** n × (x, y, z, 낮은 발목 높이) — 다리 길이 단위, 발목 9 = 공중 */
  h: Float32Array;
}

export interface FightMotion {
  bones: VRMHumanBoneName[];
  /** 좌우를 뒤집었을 때 짝이 되는 뼈 */
  pair: number[];
  clips: Record<ClipName, Clip>;
}

interface FightJson {
  bones: string[];
  clips: Record<string, { n: number; step: number; hit: number; loop: number; q: string; h: number[] }>;
}

const swapSide = (b: string) => (b.startsWith("left") ? `right${b.slice(4)}` : b.startsWith("right") ? `left${b.slice(5)}` : b);

function bytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function parseFight(json: FightJson): FightMotion {
  const B = json.bones.length;
  const clips = {} as Record<ClipName, Clip>;
  for (const name of CLIP_NAMES) {
    const c = json.clips[name];
    if (!c) throw new Error(`fight.json: missing clip ${name}`);
    const raw = bytes(c.q);
    const v = new DataView(raw.buffer);
    if (raw.length !== c.n * B * 6 || c.h.length !== c.n * 4) throw new Error(`fight.json: bad clip ${name}`);
    const q = new Float32Array(c.n * B * 4);
    for (let i = 0; i < c.n * B; i++) {
      const x = v.getInt16(i * 6, true) / 32767, y = v.getInt16(i * 6 + 2, true) / 32767, z = v.getInt16(i * 6 + 4, true) / 32767;
      q[i * 4] = x;
      q[i * 4 + 1] = y;
      q[i * 4 + 2] = z;
      q[i * 4 + 3] = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
    }
    clips[name] = { n: c.n, step: c.step, hit: c.hit, loop: c.loop, q, h: Float32Array.from(c.h) };
  }
  return { bones: json.bones as VRMHumanBoneName[], pair: json.bones.map((b) => json.bones.indexOf(swapSide(b))), clips };
}

let loaded: FightMotion | null = null;
let loading: Promise<FightMotion | null> | null = null;

/** 구운 동작 (받는 중이면 null — 다 받으면 채워진다) */
export function getFightMotion(): FightMotion | null {
  if (!loading && typeof fetch !== "undefined") void loadFightMotion();
  return loaded;
}

export function loadFightMotion(): Promise<FightMotion | null> {
  return (loading ??= fetch("/models/motion/fight.json")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`fight.json: ${r.status}`))))
    .then((j: FightJson) => (loaded = parseFight(j)))
    .catch((err) => {
      console.warn("fight mocap unavailable", err);
      loading = null;
      return null;
    }));
}

/* ── 자세 ───────────────────────────────────────────────────────────── */

/** 한 자세: 뼈마다 월드 회전 D + 골반 (다리 길이 단위) + 낮은 발목 높이(9 = 공중) */
export interface Pose {
  q: Float32Array;
  x: number;
  y: number;
  z: number;
  ank: number;
}

export function makePose(bones: number): Pose {
  const q = new Float32Array(bones * 4);
  for (let i = 0; i < bones; i++) q[i * 4 + 3] = 1;
  return { q, x: 0, y: 0, z: 0, ank: 0 };
}

export function copyPose(a: Pose, out: Pose) {
  out.q.set(a.q);
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  out.ank = a.ank;
}

/** 표본 위치 → 두 표본과 섞는 비율. 반복 동작은 감고 나머지는 양 끝에 머문다. */
function locate(c: Clip, f: number): [number, number, number] {
  if (c.loop === 1) {
    const u = ((f % c.n) + c.n) % c.n;
    const i = Math.floor(u) % c.n;
    return [i, (i + 1) % c.n, u - Math.floor(u)];
  }
  let u = f;
  if (c.loop === 2) {
    const span = (c.n - 1) * 2;
    u = ((f % span) + span) % span;
    if (u > c.n - 1) u = span - u;
  }
  u = Math.max(0, Math.min(c.n - 1, u));
  const i = Math.min(c.n - 2, Math.floor(u));
  return [Math.max(0, i), Math.min(c.n - 1, i + 1), u - Math.max(0, i)];
}

/** `clip`의 표본 위치 `f` 자세. mirror면 좌우를 뒤집는다. */
export function samplePose(m: FightMotion, clip: ClipName, f: number, mirror: boolean, out: Pose): Pose {
  const c = m.clips[clip];
  const B = m.bones.length;
  const [i0, i1, k] = locate(c, f);
  const Q = c.q;
  for (let b = 0; b < B; b++) {
    const s = mirror ? m.pair[b] : b;
    const a = (i0 * B + s) * 4, z = (i1 * B + s) * 4;
    let x = Q[z], y = Q[z + 1], v = Q[z + 2], w = Q[z + 3];
    if (Q[a] * x + Q[a + 1] * y + Q[a + 2] * v + Q[a + 3] * w < 0) {
      x = -x;
      y = -y;
      v = -v;
      w = -w;
    }
    x = Q[a] + (x - Q[a]) * k;
    y = Q[a + 1] + (y - Q[a + 1]) * k;
    v = Q[a + 2] + (v - Q[a + 2]) * k;
    w = Q[a + 3] + (w - Q[a + 3]) * k;
    const n = 1 / (Math.sqrt(x * x + y * y + v * v + w * w) || 1);
    const o = b * 4;
    out.q[o] = x * n;
    out.q[o + 1] = (mirror ? -y : y) * n;
    out.q[o + 2] = (mirror ? -v : v) * n;
    out.q[o + 3] = w * n;
  }
  const H = c.h;
  const at = (j: number) => H[i0 * 4 + j] + (H[i1 * 4 + j] - H[i0 * 4 + j]) * k;
  out.x = (mirror ? -1 : 1) * at(0);
  out.y = at(1);
  out.z = at(2);
  out.ank = H[i0 * 4 + 3] > 5 || H[i1 * 4 + 3] > 5 ? 9 : at(3);
  return out;
}

/** out = a와 b를 k(0~1)로 섞은 자세 (뼈마다 가까운 쪽으로) */
export function blendPose(a: Pose, b: Pose, k: number, out: Pose): Pose {
  const n = a.q.length;
  for (let i = 0; i < n; i += 4) {
    const s = a.q[i] * b.q[i] + a.q[i + 1] * b.q[i + 1] + a.q[i + 2] * b.q[i + 2] + a.q[i + 3] * b.q[i + 3] < 0 ? -1 : 1;
    const x = a.q[i] + (b.q[i] * s - a.q[i]) * k;
    const y = a.q[i + 1] + (b.q[i + 1] * s - a.q[i + 1]) * k;
    const z = a.q[i + 2] + (b.q[i + 2] * s - a.q[i + 2]) * k;
    const w = a.q[i + 3] + (b.q[i + 3] * s - a.q[i + 3]) * k;
    const l = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
    out.q[i] = x * l;
    out.q[i + 1] = y * l;
    out.q[i + 2] = z * l;
    out.q[i + 3] = w * l;
  }
  out.x = a.x + (b.x - a.x) * k;
  out.y = a.y + (b.y - a.y) * k;
  out.z = a.z + (b.z - a.z) * k;
  out.ank = a.ank > 5 || b.ank > 5 ? (k < 0.5 ? a.ank : b.ank) : a.ank + (b.ank - a.ank) * k;
  return out;
}

const tq = new THREE.Quaternion();
const te = new THREE.Euler();
/** 자세의 뼈 몇 개를 월드 축으로 더 돌린다 (맞은 순간 고개 젖히기, 허리 숙이기…). x>0 = 앞으로 숙임. */
export function twistPose(m: FightMotion, p: Pose, bones: readonly VRMHumanBoneName[], x: number, y: number, z: number) {
  tq.setFromEuler(te.set(x, y, z));
  for (const name of bones) {
    const b = m.bones.indexOf(name) * 4;
    if (b < 0) continue;
    const { x: qx, y: qy, z: qz, w: qw } = tq;
    const [bx, by, bz, bw] = [p.q[b], p.q[b + 1], p.q[b + 2], p.q[b + 3]];
    p.q[b] = qw * bx + qx * bw + qy * bz - qz * by;
    p.q[b + 1] = qw * by - qx * bz + qy * bw + qz * bx;
    p.q[b + 2] = qw * bz + qx * by - qy * bx + qz * bw;
    p.q[b + 3] = qw * bw - qx * bx - qy * by - qz * bz;
  }
}

export const UPPER_BODY = ["chest", "upperChest", "neck", "head", "leftShoulder", "rightShoulder", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm", "leftHand", "rightHand"] as const satisfies readonly VRMHumanBoneName[];

/* ── 표준 골격으로 관절 위치 계산 (2D 화면 · 판정 확인용) ────────────── */

/** 표준 체형의 T포즈 관절 위치 (다리 길이 = 1, 발목 높이 0.09 위) — 구운 자료의 배우 체형 */
const REST: Record<string, [number, number, number, string | null]> = {
  hips: [0, 1.09, 0, null],
  spine: [0, 1.12, -0.01, "hips"],
  chest: [0, 1.26, -0.02, "spine"],
  upperChest: [0, 1.4, -0.02, "chest"],
  neck: [0, 1.58, -0.03, "upperChest"],
  head: [0, 1.67, -0.01, "neck"],
  leftShoulder: [0.02, 1.56, -0.02, "upperChest"],
  leftUpperArm: [0.2, 1.54, -0.03, "leftShoulder"],
  leftLowerArm: [0.5, 1.54, -0.03, "leftUpperArm"],
  leftHand: [0.75, 1.54, -0.03, "leftLowerArm"],
  rightShoulder: [-0.02, 1.56, -0.02, "upperChest"],
  rightUpperArm: [-0.2, 1.54, -0.03, "rightShoulder"],
  rightLowerArm: [-0.5, 1.54, -0.03, "rightUpperArm"],
  rightHand: [-0.75, 1.54, -0.03, "rightLowerArm"],
  leftUpperLeg: [0.11, 1.04, 0, "hips"],
  leftLowerLeg: [0.11, 0.55, 0, "leftUpperLeg"],
  leftFoot: [0.11, 0.09, 0, "leftLowerLeg"],
  rightUpperLeg: [-0.11, 1.04, 0, "hips"],
  rightLowerLeg: [-0.11, 0.55, 0, "rightUpperLeg"],
  rightFoot: [-0.11, 0.09, 0, "rightLowerLeg"],
};
const TIPS: Record<string, [string, number, number, number]> = {
  leftFist: ["leftHand", 0.1, 0, 0],
  rightFist: ["rightHand", -0.1, 0, 0],
  leftToe: ["leftFoot", 0, -0.07, 0.17],
  rightToe: ["rightFoot", 0, -0.07, 0.17],
  crown: ["head", 0, 0.24, 0.02],
};

export type Joints = Record<string, { x: number; y: number; z: number }>;

const rv = new THREE.Vector3();
const rq = new THREE.Quaternion();
/** 자세 → 표준 체형의 관절 위치 (다리 길이 단위, 바닥 y=0, 상대는 +z) */
export function jointsOf(m: FightMotion, p: Pose, out: Joints = {}): Joints {
  const D = (name: string) => {
    const b = m.bones.indexOf(name as VRMHumanBoneName) * 4;
    return b < 0 ? rq.identity() : rq.set(p.q[b], p.q[b + 1], p.q[b + 2], p.q[b + 3]);
  };
  for (const name of Object.keys(REST)) {
    const [x, y, z, parent] = REST[name];
    const o = (out[name] ??= { x: 0, y: 0, z: 0 });
    if (!parent) {
      o.x = p.x;
      o.y = y + p.y;
      o.z = p.z;
      continue;
    }
    const pr = REST[parent];
    rv.set(x - pr[0], y - pr[1], z - pr[2]).applyQuaternion(D(parent));
    const po = out[parent];
    o.x = po.x + rv.x;
    o.y = po.y + rv.y;
    o.z = po.z + rv.z;
  }
  for (const [tip, [bone, x, y, z]] of Object.entries(TIPS)) {
    const o = (out[tip] ??= { x: 0, y: 0, z: 0 });
    rv.set(x, y, z).applyQuaternion(D(bone));
    o.x = out[bone].x + rv.x;
    o.y = out[bone].y + rv.y;
    o.z = out[bone].z + rv.z;
  }
  return out;
}

/* ── VRM에 입히기 ───────────────────────────────────────────────────── */

/** 모델마다 한 번 재 두는 것: 뼈 노드 · 부모 · 골반 높이 · 다리 길이 · 다리 뼈 간격 */
export interface FightRig {
  vrm0: boolean;
  nodes: (THREE.Object3D | null)[];
  parents: number[];
  hips: THREE.Object3D;
  restHips: THREE.Vector3;
  /** 골반 뼈의 부모까지의 높이 차 (정규화 골격의 바닥 = 0) */
  hipY: number;
  ankleY: number;
  leg: number;
  legs: { side: "left" | "right"; off: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; idx: [number, number] }[];
  fingers: [THREE.Object3D, "l" | "r", number][];
}

export function fightRig(vrm: VRM, m: FightMotion): FightRig {
  const node = (b: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(b);
  const vrm0 = vrm.meta.metaVersion === "0";
  const nodes = m.bones.map(node);
  const hips = node("hips")!;
  // 정규화 뼈의 쉬는 위치는 position으로 바로 읽힌다 (회전은 모두 단위) — 지금 자세와 상관없다
  const at = (b: VRMHumanBoneName) => {
    const v = new THREE.Vector3();
    for (let o: THREE.Object3D | null = node(b); o && o !== hips.parent; o = o.parent) v.add(o === hips ? (restOf(vrm) ?? o.position) : o.position);
    if (vrm0) v.set(-v.x, v.y, -v.z);
    return v;
  };
  const H = at("hips");
  const legs = (["left", "right"] as const).map((side) => {
    const u = at(`${side}UpperLeg`), l = at(`${side}LowerLeg`), f = at(`${side}Foot`);
    return { side, off: [u.clone().sub(H), l.clone().sub(u), f.clone().sub(l)] as [THREE.Vector3, THREE.Vector3, THREE.Vector3], idx: [m.bones.indexOf(`${side}UpperLeg`), m.bones.indexOf(`${side}LowerLeg`)] as [number, number] };
  });
  const ankleY = Math.min(at("leftFoot").y, at("rightFoot").y);
  const fingers: FightRig["fingers"] = [];
  for (const s of ["l", "r"] as const)
    [...fingerAngles(s, 1), ...thumbAngles(s, 1)].forEach(([b], i) => {
      const n = node(b);
      if (n) fingers.push([n, s, i]);
    });
  return { vrm0, nodes, parents: gaitParents(m.bones, (b) => !!node(b)), hips, restHips: (restOf(vrm) ?? hips.position).clone(), hipY: H.y, ankleY, leg: Math.max(0.2, H.y - ankleY), legs, fingers };
}

const rests = new WeakMap<VRM, THREE.Vector3>();
/** 골반의 처음 위치 (자세를 입히기 전에 한 번 기억) */
export function rememberRest(vrm: VRM) {
  const h = vrm.humanoid.getNormalizedBoneNode("hips");
  if (h && !rests.has(vrm)) rests.set(vrm, h.position.clone());
}
const restOf = (vrm: VRM) => rests.get(vrm);

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const va = new THREE.Vector3();

/**
 * 자세를 VRM 정규화 뼈에 쓴다. 발목 높이를 자세가 기억하는 높이에 맞춰 골반을 올리고 내려서,
 * 다리 비율이 다른 모델도 발이 바닥에 붙는다 (누웠거나 공중이면 하지 않는다).
 */
export function applyPose(rig: FightRig, p: Pose) {
  const D = (i: number, out: THREE.Quaternion) => out.set(p.q[i * 4], p.q[i * 4 + 1], p.q[i * 4 + 2], p.q[i * 4 + 3]);
  for (let i = 0; i < rig.nodes.length; i++) {
    const n = rig.nodes[i];
    if (!n) continue;
    const parent = rig.parents[i];
    D(i, qa);
    if (parent >= 0) qa.premultiply(D(parent, qb).invert());
    n.quaternion.copy(rig.vrm0 ? toVrm0(qa) : qa);
  }
  let y = rig.hipY + p.y * rig.leg;
  if (p.ank < 5 && p.y > -0.7) {
    let low = Infinity;
    for (const l of rig.legs) {
      va.copy(l.off[0]).applyQuaternion(D(0, qa));
      let h = y + va.y;
      va.copy(l.off[1]).applyQuaternion(D(l.idx[0], qa));
      h += va.y;
      va.copy(l.off[2]).applyQuaternion(D(l.idx[1], qa));
      h += va.y;
      low = Math.min(low, h);
    }
    const want = rig.ankleY + p.ank * rig.leg;
    const k = Math.min(1, Math.max(0, (p.y + 0.7) / 0.2));
    y += (want - low) * k;
  } else if (p.ank >= 5) {
    // 공중: 몸이 뒤집혀도 골반 높이는 시뮬이 준 그대로
    y = rig.hipY + p.y * rig.leg;
  }
  const s = rig.vrm0 ? -1 : 1;
  rig.hips.position.set(rig.restHips.x + s * p.x * rig.leg, rig.restHips.y + (Math.max(0.1, y) - rig.hipY), rig.restHips.z + s * p.z * rig.leg);
}

/** 손가락 쥐기 (0 폄 ~ 1 주먹) */
export function curlHands(rig: FightRig, left: number, right: number) {
  const tab = { l: [...fingerAngles("l", left), ...thumbAngles("l", left)], r: [...fingerAngles("r", right), ...thumbAngles("r", right)] };
  for (const [node, side, i] of rig.fingers) {
    const [, y, z] = tab[side][i];
    qa.setFromEuler(te.set(0, y, z));
    node.quaternion.copy(rig.vrm0 ? toVrm0(qa) : qa);
  }
}
