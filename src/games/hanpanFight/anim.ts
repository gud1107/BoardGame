/**
 * 한판 붙자! 상태 → 동작. 시뮬의 숫자(상태·프레임·기술)를 보고 "어느 동작의 몇 번째 표본"인지 고르고,
 * 바뀔 때는 직전 자세에서 부드럽게 섞는다. 3D(three/FighterActor)와 2D(Stage2D)가 같이 쓴다.
 */

import { SLOTS, animKeys, fighterAt, type Move } from "./data";
import { blendPose, copyPose, makePose, samplePose, twistPose, type ClipName, type FightMotion, type Pose } from "./motion";
import { PH, ST, WIN_T, moveOf, type Sim } from "./sim";

/** 지금 보여 줄 동작 */
export interface Want {
  /** 바뀌면 직전 자세에서 새로 섞기 시작한다 */
  key: string;
  clip: ClipName;
  at: number;
  /** 섞는 시간 (프레임) */
  mix: number;
  /** 동작이 담고 있는 앞으로 가는 길을 살릴까: 시작 표본과 시뮬이 이미 옮긴 거리(mm) */
  path?: { from: number; moved: number };
  /** 몸 전체를 앞뒤로 기울임 (라디안, + 앞) · 골반을 더 낮춤 (다리 길이) */
  pitch?: number;
  drop?: number;
  /** 윗몸만 더: 앞으로 숙임 · 돌림 · 기울임 */
  lean?: [number, number, number];
  head?: [number, number, number];
  /** 다리만 다른 동작에서 가져온다 (공중에서 주먹을 뻗을 때) */
  legs?: [ClipName, number];
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/**
 * 그리는 몸이 판정(시뮬의 x)에서 벗어나는 거리 (다리 길이). 동작이 스스로 나아간 만큼(own)만 살리되,
 * 시뮬이 이미 옮긴 만큼(moved)은 뺀다. 시뮬이 더 많이 옮겼으면 0 — 몸이 판정보다 뒤에 남지 않는다.
 * 어느 쪽으로도 0.3을 넘지 않는다.
 */
export const ownPath = (own: number, moved: number) => 0.3 * Math.tanh((own > 0 ? Math.max(0, own - moved) : own) / 0.3);
const ease = (k: number) => 1 - (1 - k) * (1 - k);

/** 기술이 지금까지 앞으로 옮긴 거리 (mm) */
export function movedBy(m: Move, t: number): number {
  let d = 0;
  for (const [a, z, v] of m.go ?? []) d += Math.max(0, Math.min(z, t) - a) * v;
  return d;
}

/** 기술 표에서 프레임 t의 동작과 표본 */
export function moveAnim(motion: FightMotion, m: Move, t: number): { clip: ClipName; at: number; from: number } {
  const c = motion.clips[m.clip];
  const keys = animKeys(m, c.hit, c.n);
  let i = 0;
  while (i < keys.length - 1 && t >= keys[i + 1][0]) i++;
  const [f0, clip, a0] = keys[i];
  const next = keys[i + 1];
  let from = a0;
  for (let j = i; j >= 0 && keys[j][1] === clip; j--) from = keys[j][2];
  if (!next) return { clip, at: a0, from };
  const [f1, clip1, a1] = next;
  if (clip1 !== clip) {
    // 다음 동작으로 넘어가는 구간: 다음 동작의 준비 자세로 미리 간다
    const k = clamp((t - f0) / Math.max(1, f1 - f0), 0, 1);
    return k < 0.45 ? { clip, at: a0 + k * 4, from } : { clip: clip1, at: Math.max(0, a1 - (1 - k) * 6), from: a1 };
  }
  // 때리기 직전은 느리게 모았다가 빠르게 뻗는다
  const k = clamp((t - f0) / Math.max(1, f1 - f0), 0, 1);
  const e = i === 0 && f1 >= 8 ? k * k * 0.5 + k * 0.5 : k;
  return { clip, at: a0 + (a1 - a0) * e, from };
}

/** `b`가 지금 취할 동작. t = 이어 그리기까지 더한 상태 프레임, now = 화면 시각(초) */
export function wantOf(motion: FightMotion, s: Sim, k: number, t: number, now: number): Want {
  const b = s.f[k];
  const who = fighterAt(b.ch);
  const rate = (clip: ClipName, speed = 1) => (now * 120 * speed) / motion.clips[clip].step;
  if (s.phase === PH.intro) {
    const c = motion.clips[who.intro];
    // 두 선수가 차례로 등장 동작을 한다
    const from = k ? 34 : 0;
    const u = (s.pt - from) / 74;
    if (u > 0 && u < 1 && c.loop === 0) return { key: "intro", clip: who.intro, at: u * (c.n - 1), mix: 10 };
    return { key: "idle", clip: who.idle, at: rate(who.idle, 0.9), mix: 12 };
  }
  switch (b.st) {
    case ST.idle:
      if (b.gd) return { key: "guard", clip: "guard", at: 6 + Math.sin(now * 3) * 2, mix: 4 };
      if (b.wk) return { key: b.wk > 0 ? "fwd" : "bwd", clip: "back", at: rate("back", b.wk > 0 ? -1.7 : 1.7), mix: 6 };
      return { key: "idle", clip: who.idle, at: rate(who.idle, who.idle === "idleTkd" ? 0.85 : 1), mix: 9 };
    case ST.crouch:
      return { key: b.gd ? "cguard" : "crouch", clip: "crouch", at: 3 + Math.sin(now * 2.6) * 2, mix: 5, lean: b.gd ? [-0.1, 0, 0] : [0.05, 0, 0] };
    case ST.squat:
      return { key: "squat", clip: "jump", at: 3 + t * 1.4, mix: 3 };
    case ST.air: {
      const j = who.jump;
      const u = clamp((j - b.vy) / (2 * j), 0, 1);
      return { key: "air", clip: "jump", at: 12 + u * 17, mix: 4, lean: [0.12, 0, 0] };
    }
    case ST.land:
      return { key: "land", clip: "jump", at: 31 + t * 1.2, mix: 3 };
    case ST.dash:
      return { key: "dash", clip: "run", at: 4 + t * 1.35, mix: 4, lean: [0.22, 0, 0] };
    case ST.back:
      return { key: "backdash", clip: "hopBack", at: 5 + clamp(t / 22, 0, 1) * 24, mix: 4, lean: [-0.08, 0, 0] };
    case ST.move: {
      const m = moveOf(b)!;
      const a = moveAnim(motion, m, t);
      const c = motion.clips[a.clip];
      const start = c.h[Math.round(clamp(a.from, 0, c.n - 1)) * 4 + 2];
      const kicks = m.hits.some((h) => h.fx === "kick" || h.fx === "body");
      return {
        key: `mv${b.mv}:${a.clip}`,
        clip: a.clip,
        at: a.at,
        mix: m.kind === "light" ? 3 : 4,
        path: { from: start, moved: m.air ? 0 : movedBy(m, t) },
        ...(m.air && !kicks ? { legs: ["jump", 20] as [ClipName, number] } : {}),
      };
    }
    case ST.guard: {
      const push = clamp(b.stun / 14, 0, 1);
      return { key: b.cro ? "cguard" : "guard", clip: b.cro ? "crouch" : "guard", at: 5, mix: 2, lean: [-0.22 * push, 0, 0], head: [-0.12 * push, 0, 0] };
    }
    case ST.hit: {
      // 순간 꺾였다가 굳는 시간이 끝날 무렵 돌아온다
      const back = clamp(b.stun / 9, 0, 1);
      const snap = ease(clamp(t / 4, 0, 1)) * back;
      if (b.cro) return { key: "chit", clip: "crouch", at: 1, mix: 2, lean: [-0.42 * snap, 0.25 * snap, 0], head: [-0.5 * snap, 0, 0] };
      if (b.hk === 1) return { key: "gut", clip: "fold", at: 3 + 6.5 * snap, mix: 2, lean: [0.42 * snap, 0, 0], head: [0.35 * snap, 0, 0] };
      return { key: "head", clip: "sway", at: 2 + 9 * snap, mix: 2, lean: [-0.3 * snap, -0.35 * snap, 0.1 * snap], head: [-0.55 * snap, -0.5 * snap, 0.2 * snap] };
    }
    case ST.fly: {
      // 떠서 뒤로 젖혀졌다가 등부터 떨어진다
      const u = b.vy > 0 ? 0.25 : clamp(0.25 + (-b.vy / 90) * 0.5 + (b.y < 500 ? (500 - b.y) / 1000 : 0), 0, 1);
      const low = clamp((900 - b.y) / 900, 0, 1) * (b.vy <= 0 ? 1 : 0);
      return { key: b.hk === 2 ? "trip" : "fly", clip: "slip", at: b.hk === 2 ? 7 + clamp(t / 14, 0, 1) * 18 : 9 + u * 13, mix: 4, drop: -0.72 * low, pitch: b.hk === 2 ? 0 : -0.35 + 0.35 * low };
    }
    case ST.down:
      return { key: "down", clip: "fallBack", at: 24 + clamp(t / 10, 0, 1) * 16, mix: 5 };
    case ST.rise:
      return { key: "rise", clip: "upBack", at: 34 + clamp(t / 22, 0, 1) * 34, mix: 6 };
    case ST.hold: {
      const m = fighterAt(b.ch).moves[SLOTS[Math.max(0, b.mv)]];
      const end = m.grab ? m.grab.path[m.grab.path.length - 1][0] : 30;
      const u = clamp(t / (end + 12), 0, 1);
      if (m.id === "THR") return { key: "hold", clip: "scoop", at: 6 + u * 32, mix: 4, lean: [0, b.td < 0 ? u * 1.2 : 0, 0] };
      if (m.id === "DS") return { key: "hold", clip: "raise", at: 8 + u * 12, mix: 3, lean: [u > 0.6 ? (u - 0.6) * 2.4 : 0, 0, 0] };
      // 번쩍 들었다가 내리꽂는다
      const up = clamp(t / (end * 0.62), 0, 1);
      const slam = clamp((t - end * 0.78) / (end * 0.2), 0, 1);
      return { key: "hold", clip: "lift", at: 6 + up * 24, mix: 5, lean: [slam * 0.95, 0, 0], drop: -0.12 * slam };
    }
    case ST.thrown: {
      const h = clamp(b.y / 900, 0, 1);
      return { key: "thrown", clip: "slip", at: 9 + h * 10, mix: 5, pitch: -0.5 - h * 0.9 };
    }
    case ST.tech:
      return { key: "tech", clip: "hopBack", at: 6 + t * 1.2, mix: 3 };
    case ST.burst:
      return { key: "burst", clip: "raise", at: 7 + clamp(t / 6, 0, 1) * 8, mix: 3, lean: [-0.15, 0, 0] };
    case ST.roll:
      return { key: "roll", clip: "backflip", at: 9 + clamp(t / 27, 0, 1) * 23, mix: 4 };
    case ST.parry:
      return { key: "parry", clip: "butterfly", at: 6 + clamp(t / 30, 0, 1) * 34, mix: 2 };
    case ST.win: {
      const c = motion.clips[who.win];
      if (c.loop === 1) return { key: "win", clip: who.win, at: rate(who.win, 0.9), mix: 12 };
      const u = clamp(t / (WIN_T * 0.62), 0, 1);
      return { key: "win", clip: who.win, at: (who.win === "raise" ? 1 : 0) + u * (c.n - 1), mix: 10 };
    }
    case ST.lose:
      return { key: "lose", clip: "upFace", at: 46 + Math.sin(now * 2.2) * 1.2, mix: 16 };
    default:
      return { key: "idle", clip: who.idle, at: rate(who.idle), mix: 8 };
  }
}

const LEGS = ["leftUpperLeg", "leftLowerLeg", "leftFoot", "rightUpperLeg", "rightLowerLeg", "rightFoot"] as const;

/** 한 선수의 자세를 매 프레임 이어 가는 것 (직전 자세에서 섞기) */
export class PoseMixer {
  pose: Pose;
  /** 몸 전체 기울기 (라디안) */
  pitch = 0;
  private from: Pose;
  private raw: Pose;
  private alt: Pose;
  private key = "";
  private k = 1;
  private mix = 1;
  private pitchFrom = 0;
  private legMm: number;

  constructor(
    private motion: FightMotion,
    legMm = 840,
  ) {
    const n = motion.bones.length;
    this.pose = makePose(n);
    this.from = makePose(n);
    this.raw = makePose(n);
    this.alt = makePose(n);
    this.legMm = legMm;
  }

  /** dt = 동작 시간(초) · raw = 실제 시간. 타격 정지 중에도 섞기는 끝까지 가서 다 뻗은 자세로 멈춘다 */
  update(w: Want, mirror: boolean, dt: number, raw: number): Pose {
    const key = `${w.key}${mirror ? "m" : ""}`;
    if (key !== this.key) {
      copyPose(this.pose, this.from);
      this.pitchFrom = this.pitch;
      this.k = this.key === "" ? 1 : 0;
      this.key = key;
      this.mix = Math.max(1, w.mix);
    }
    this.k = Math.min(1, this.k + (Math.max(dt, raw * 0.9) * 60) / this.mix);
    samplePose(this.motion, w.clip, w.at, mirror, this.raw);
    if (w.legs) {
      samplePose(this.motion, w.legs[0], w.legs[1], mirror, this.alt);
      for (const b of LEGS) {
        const i = this.motion.bones.indexOf(b) * 4;
        for (let j = 0; j < 4; j++) this.raw.q[i + j] = this.alt.q[i + j];
      }
      this.raw.ank = 9;
      this.raw.y = 0;
    }
    if (w.path) this.raw.z = ownPath(this.raw.z - w.path.from, w.path.moved / this.legMm);
    if (w.drop) this.raw.y += w.drop;
    if (w.lean) twistPose(this.motion, this.raw, ["spine", "chest", "upperChest", "neck", "head", "leftShoulder", "rightShoulder", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm", "leftHand", "rightHand"], w.lean[0], mirror ? -w.lean[1] : w.lean[1], mirror ? -w.lean[2] : w.lean[2]);
    if (w.head) twistPose(this.motion, this.raw, ["neck", "head"], w.head[0], mirror ? -w.head[1] : w.head[1], mirror ? -w.head[2] : w.head[2]);
    const k = this.k * this.k * (3 - 2 * this.k);
    if (k >= 1) copyPose(this.raw, this.pose);
    else blendPose(this.from, this.raw, k, this.pose);
    this.pitch = this.pitchFrom + ((w.pitch ?? 0) - this.pitchFrom) * k;
    return this.pose;
  }
}

/** 때리는 순간 가까이의 뻗는 손발 (잔상을 그릴 자리). 없으면 null */
export function strikingLimb(m: Move | null, t: number): "hand" | "foot" | "blade" | null {
  if (!m) return null;
  for (const h of m.hits) {
    if (t < h.at - 5 || t > h.at + h.len + 3) continue;
    return h.fx === "kick" ? "foot" : h.fx === "blade" ? "blade" : "hand";
  }
  return null;
}
