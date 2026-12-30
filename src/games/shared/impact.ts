/**
 * 공용 "타격감" 키트 (2026-12-13).
 *
 * 액션성 게임마다 흔들림은 있었지만 약했고, 맞는 순간을 몸으로 느끼게 해 주는
 * 나머지 재료 — 묵직한 레이어드 타격음, 휴대폰 진동, 화면 번쩍임/가장자리
 * 붉은빛, 카메라 펀치(줌·반동), 짧은 히트스톱 — 이 게임마다 없거나 제각각이었다.
 * 여기 모아 두고 각 게임은 "이미 소리를 내던 그 자리"에서 한 줄씩 부른다.
 *
 * - 소리: 사이트 공용 AudioContext·SFX 볼륨/음소거를 그대로 따르는 절차 합성
 *   (proceduralSuite 위). 파일 없음.
 * - 진동: `navigator.vibrate` 가 있는 기기(안드로이드)에서만. iOS 는 조용히 무시.
 * - 화면 효과: `prefers-reduced-motion` 이면 흔들림·번쩍임을 크게 줄인다.
 * - 3D 카메라: 게임이 매 프레임 카메라를 다 놓은 *뒤에* `applyCameraKick(camera)`
 *   한 줄. 게임이 카메라를 매 프레임 다시 놓지 않아도 쌓이지 않게 지난 오프셋을 되돌린다.
 */

import type * as THREE from "three";
import { defineSuite, type Layer, type SfxPart } from "@/lib/audio/proceduralSuite";

/* ── 소리 ──────────────────────────────────────────────────────────────── */

export type ImpactKind =
  /** 몸통끼리 쿵 (범퍼·태클·몸싸움) */
  | "thump"
  /** 크게 부서지거나 날아감 (KO·추락·대형 충돌) */
  | "smash"
  /** 단단한 알·공끼리 딱 (당구·알까기·컬링·볼링핀) */
  | "clack"
  /** 눈뭉치·잉크·물풍선 철퍽 */
  | "splat"
  /** 칼날 베기 */
  | "slash"
  /** 얼음·나무가 쩍 갈라짐 */
  | "crack"
  /** 폭발 */
  | "boom"
  /** 총성 */
  | "shot"
  /** 결정타 (KO·처치·스트라이크) — smash + 높은 울림 */
  | "crit"
  /** 연타용 가벼운 타격 (탄이 꽂힘) */
  | "tick"
  /** 블록·기둥이 무너지며 우르르 */
  | "rumble";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function thump(p: number): SfxPart[] {
  const g = 0.55 + 0.45 * p;
  return [
    { wave: "sine", freq: 105 - 25 * p, to: 36, glide: 0.2, dur: 0.34, peak: 0.6 * g, attack: 0.002 },
    { wave: "triangle", freq: 240, to: 90, glide: 0.09, dur: 0.13, peak: 0.26 * g, attack: 0.001 },
    { wave: "noise", dur: 0.11, peak: 0.24 * g, attack: 0.001, filter: { type: "lowpass", freq: 2800, to: 260 } },
    { wave: "sine", freq: 2300, to: 1100, glide: 0.02, dur: 0.025, peak: 0.07 * g, attack: 0.001 },
  ];
}

function smash(p: number): SfxPart[] {
  const g = 0.6 + 0.4 * p;
  return [
    { wave: "sine", freq: 78, to: 28, glide: 0.4, dur: 0.6, peak: 0.66 * g, attack: 0.002 },
    ...thump(p),
    { wave: "noise", dur: 0.32, peak: 0.26 * g, attack: 0.002, filter: { type: "bandpass", freq: 950, to: 420, q: 0.8 } },
    { wave: "noise", at: 0.03, dur: 0.75, peak: 0.12 * g, attack: 0.01, filter: { type: "lowpass", freq: 1800, to: 160 } },
    { wave: "sawtooth", freq: 118, to: 52, glide: 0.25, dur: 0.26, peak: 0.1 * g, attack: 0.002, filter: { type: "lowpass", freq: 650 } },
  ];
}

function clack(p: number): Layer[] {
  const g = 0.45 + 0.55 * p;
  const f = 1900 + 500 * p;
  return [
    { wave: "sine", freq: f, dur: 0.07, peak: 0.2 * g, attack: 0.001 },
    { wave: "sine", freq: f * 1.52, dur: 0.045, peak: 0.1 * g, attack: 0.001 },
    { wave: "noise", dur: 0.028, peak: 0.2 * g, attack: 0.001, filter: { type: "highpass", freq: 3200 } },
    { wave: "sine", freq: 320, to: 120, glide: 0.06, dur: 0.09, peak: 0.24 * g, attack: 0.001 },
  ];
}

function splat(p: number): SfxPart[] {
  const g = 0.55 + 0.45 * p;
  return [
    { wave: "noise", dur: 0.2, peak: 0.32 * g, attack: 0.002, filter: { type: "bandpass", freq: 760, to: 240, q: 0.9 } },
    { wave: "sine", freq: 170, to: 55, glide: 0.12, dur: 0.18, peak: 0.42 * g, attack: 0.002 },
    { wave: "noise", dur: 0.05, peak: 0.07 * g, attack: 0.001, filter: { type: "highpass", freq: 5200 } },
  ];
}

function slash(p: number): SfxPart[] {
  const g = 0.6 + 0.4 * p;
  return [
    { wave: "noise", dur: 0.15, peak: 0.24 * g, attack: 0.03, filter: { type: "bandpass", freq: 1500, to: 6500, q: 1.3 } },
    { wave: "sine", freq: 3900, dur: 0.45, peak: 0.06 * g, attack: 0.001, at: 0.06 },
    { wave: "sine", freq: 5350, dur: 0.28, peak: 0.04 * g, attack: 0.001, at: 0.06 },
    { wave: "sine", freq: 120, to: 40, glide: 0.18, dur: 0.26, peak: 0.5 * g, attack: 0.002, at: 0.06 },
    { wave: "noise", at: 0.06, dur: 0.08, peak: 0.2 * g, attack: 0.001, filter: { type: "lowpass", freq: 2400, to: 300 } },
  ];
}

function crack(p: number): SfxPart[] {
  const g = 0.55 + 0.45 * p;
  return [
    { wave: "noise", dur: 0.05, peak: 0.32 * g, attack: 0.001, filter: { type: "highpass", freq: 1700 } },
    { wave: "noise", at: 0.045, dur: 0.06, peak: 0.22 * g, attack: 0.001, filter: { type: "bandpass", freq: 1250, q: 1.4 } },
    { wave: "noise", at: 0.095, dur: 0.05, peak: 0.16 * g, attack: 0.001, filter: { type: "bandpass", freq: 2600, q: 1.4 } },
    { wave: "sine", freq: 210, to: 60, glide: 0.2, dur: 0.28, peak: 0.36 * g, attack: 0.002 },
  ];
}

function boom(p: number): SfxPart[] {
  const g = 0.6 + 0.4 * p;
  return [
    { wave: "sine", freq: 62, to: 24, glide: 0.6, dur: 0.95, peak: 0.7 * g, attack: 0.003 },
    { wave: "noise", dur: 1.05, peak: 0.36 * g, attack: 0.003, filter: { type: "lowpass", freq: 3200, to: 110 } },
    { wave: "noise", dur: 0.3, peak: 0.2 * g, attack: 0.002, filter: { type: "bandpass", freq: 420, q: 0.7 } },
    { wave: "sine", freq: 2000, to: 900, glide: 0.02, dur: 0.03, peak: 0.08 * g, attack: 0.001 },
  ];
}

function shot(p: number): SfxPart[] {
  const g = 0.6 + 0.4 * p;
  return [
    { wave: "noise", dur: 0.035, peak: 0.42 * g, attack: 0.001, filter: { type: "highpass", freq: 1200 } },
    { wave: "noise", dur: 0.42, peak: 0.34 * g, attack: 0.002, filter: { type: "lowpass", freq: 5200, to: 280 } },
    { wave: "triangle", freq: 250, to: 48, glide: 0.28, dur: 0.34, peak: 0.42 * g, attack: 0.001 },
    { wave: "noise", at: 0.08, dur: 0.5, peak: 0.05 * g, attack: 0.05, filter: { type: "bandpass", freq: 900, q: 0.6 } },
  ];
}

function crit(p: number): SfxPart[] {
  const g = 0.65 + 0.35 * p;
  return [
    ...smash(p),
    { wave: "sine", freq: 1568, dur: 0.6, peak: 0.07 * g, attack: 0.002, at: 0.03 },
    { wave: "sine", freq: 2093, dur: 0.45, peak: 0.05 * g, attack: 0.002, at: 0.05 },
    { wave: "square", freq: 330, to: 82, glide: 0.35, dur: 0.38, peak: 0.05 * g, attack: 0.002, filter: { type: "lowpass", freq: 1400 } },
  ];
}

function tick(p: number): SfxPart[] {
  const g = 0.5 + 0.5 * p;
  return [
    { wave: "noise", dur: 0.04, peak: 0.12 * g, attack: 0.001, filter: { type: "bandpass", freq: 3000, q: 1.4 } },
    { wave: "sine", freq: 180, to: 80, glide: 0.04, dur: 0.06, peak: 0.2 * g, attack: 0.001 },
  ];
}

function rumble(p: number): SfxPart[] {
  const g = 0.6 + 0.4 * p;
  const out: SfxPart[] = [
    { wave: "sine", freq: 70, to: 32, glide: 0.8, dur: 1.0, peak: 0.5 * g, attack: 0.01 },
    { wave: "noise", dur: 1.1, peak: 0.18 * g, attack: 0.05, filter: { type: "lowpass", freq: 900, to: 140 } },
  ];
  for (let i = 0; i < 5; i++) out.push(...clack(0.3 + 0.1 * i).map((l) => ({ ...l, at: 0.05 + i * 0.09 + Math.random() * 0.04, peak: l.peak * 0.6 })));
  return out;
}

const RECIPES: Record<ImpactKind, (p: number) => SfxPart[]> = { thump, smash, clack, splat, slash, crack, boom, shot, crit, tick, rumble };

const impactSuite = defineSuite({
  bpm: 120,
  tracks: [],
  sfx: Object.fromEntries(Object.entries(RECIPES).map(([k, fn]) => [k, (arg: number) => fn(clamp01(arg))])),
  // 타격음은 게임 SFX 보다 한 단계 앞에 나와야 "때렸다"가 느껴진다
  sfxLevel: 0.46 / 0.7,
});

const lastPlayed: Partial<Record<ImpactKind, number>> = {};

/**
 * 타격음 한 발. `power` 0..1 이 크기·무게를 정한다. 같은 종류가 `minGapMs`
 * 안에 또 오면 건너뛴다 (연쇄 충돌이 한 프레임에 몰려도 귀가 안 아프게).
 */
export function impactSound(kind: ImpactKind, power = 0.6, minGapMs = 45) {
  if (typeof window === "undefined") return;
  const now = performance.now();
  if (now - (lastPlayed[kind] ?? -1e9) < minGapMs) return;
  lastPlayed[kind] = now;
  impactSuite().play(kind, power);
}

/** 보드 마운트 때 한 번 — 첫 타격이 소리 버스가 열리는 동안 묻히지 않게 미리 연다. */
export function primeImpactAudio() {
  if (typeof window === "undefined") return;
  impactSuite().clock("sfx");
}

/* ── 진동 ──────────────────────────────────────────────────────────────── */

let lastBuzz = 0;

/** 휴대폰 진동 (지원 기기만). 너무 잦으면 건너뛴다. */
export function haptic(pattern: number | number[]) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  const now = performance.now();
  if (now - lastBuzz < 70) return;
  lastBuzz = now;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* 일부 브라우저는 사용자 제스처 전 진동을 막는다 */
  }
}

/* ── 화면 효과 (DOM) ───────────────────────────────────────────────────── */

let reducedCache: boolean | null = null;
export function reducedMotion(): boolean {
  if (reducedCache === null && typeof window !== "undefined") {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    reducedCache = !!mq?.matches;
    mq?.addEventListener?.("change", (e) => (reducedCache = e.matches));
  }
  // 🌀 움직임 줄이기 (GameMoreMenu) on top of the OS setting
  return !!reducedCache || (typeof document !== "undefined" && !!document.documentElement.dataset.reduceMotion);
}

/**
 * 요소 하나를 덜컹 흔든다 (2D 보드·캔버스 래퍼용). `power` 0..1 → 최대 약 14px.
 * 기존 transform 위에 더해지도록 composite "add" 를 쓴다.
 */
export function shakeElement(el: HTMLElement | null | undefined, power = 0.5, ms = 320) {
  if (!el || typeof el.animate !== "function") return;
  const amp = (reducedMotion() ? 3 : 14) * clamp01(power);
  if (amp < 0.5) return;
  const frames: Keyframe[] = [];
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const k = 1 - i / n;
    const a = amp * k * k;
    const x = i === n ? 0 : (i % 2 ? -1 : 1) * a * (0.6 + Math.random() * 0.4);
    const y = i === n ? 0 : (Math.random() - 0.5) * a * 0.8;
    const r = i === n ? 0 : (Math.random() - 0.5) * a * 0.08;
    frames.push({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${r.toFixed(2)}deg)` });
  }
  try {
    el.animate(frames, { duration: ms, easing: "linear", composite: "add" });
  } catch {
    el.animate(frames, { duration: ms, easing: "linear" });
  }
}

/** 요소를 한 번 "꿍" 눌렀다 튕긴다 (맞은 카드·말·버튼용 squash). */
export function punchElement(el: HTMLElement | null | undefined, power = 0.5, ms = 260) {
  if (!el || typeof el.animate !== "function") return;
  const s = 0.14 * clamp01(power) * (reducedMotion() ? 0.3 : 1);
  const frames: Keyframe[] = [
    { transform: "scale(1)" },
    { transform: `scale(${(1 + s).toFixed(3)}, ${(1 - s * 0.7).toFixed(3)})`, offset: 0.18 },
    { transform: `scale(${(1 - s * 0.4).toFixed(3)}, ${(1 + s * 0.3).toFixed(3)})`, offset: 0.5 },
    { transform: "scale(1)" },
  ];
  try {
    el.animate(frames, { duration: ms, easing: "cubic-bezier(.2,.8,.3,1)", composite: "add" });
  } catch {
    el.animate(frames, { duration: ms });
  }
}

function overlay(background: string, peak: number, ms: number) {
  if (typeof document === "undefined") return;
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:2147483000;background:${background};opacity:0;`;
  document.body.appendChild(el);
  const a = el.animate(
    [
      { opacity: 0 },
      { opacity: peak, offset: 0.12 },
      { opacity: 0 },
    ],
    { duration: ms, easing: "ease-out" },
  );
  a.onfinish = () => el.remove();
  a.oncancel = () => el.remove();
}

/** 화면 전체가 순간 번쩍 (내가 크게 때렸을 때, 폭발). */
export function flashScreen(color = "#ffffff", alpha = 0.32, ms = 200) {
  overlay(color, (reducedMotion() ? 0.35 : 1) * alpha, ms);
}

/** 화면 가장자리가 붉게 물든다 (내가 맞았을 때). */
export function hurtVignette(color = "rgba(239,68,68,0.9)", alpha = 0.75, ms = 480) {
  overlay(`radial-gradient(ellipse at center, transparent 48%, ${color} 100%)`, (reducedMotion() ? 0.5 : 1) * alpha, ms);
}

/* ── 히트스톱 ──────────────────────────────────────────────────────────── */

let stopUntil = 0;
let stopScale = 0.06;

/** 맞는 순간 시간을 아주 잠깐 거의 멈춘다. 자기 루프를 도는 게임이 `hitStopScale()` 로 dt 를 곱한다. */
export function hitStop(ms = 70, scale = 0.06) {
  const now = performance.now();
  if (now + ms > stopUntil) {
    stopUntil = now + ms;
    stopScale = scale;
  }
}

/** 지금 프레임에 곱할 시간 배율 (평소 1, 히트스톱 중 거의 0). */
export function hitStopScale(now = performance.now()): number {
  return now < stopUntil ? stopScale : 1;
}

/* ── 3D 카메라 펀치 ───────────────────────────────────────────────────── */

let kickPower = 0;
let kickAt = -1e9;
let kickDur = 300;
const lastDelta = { x: 0, y: 0, z: 0, roll: 0, zoom: 0 };
const lastResult = { x: NaN, y: NaN, z: NaN };

/** 카메라를 한 번 친다: 짧은 줌 인 + 반동 흔들림 + 살짝 기울기. `power` 0..1. */
export function kickCamera(power = 0.6, ms = 320) {
  const now = performance.now();
  const remaining = kickPower * Math.max(0, 1 - (now - kickAt) / kickDur);
  if (power < remaining) return;
  kickPower = clamp01(power) * (reducedMotion() ? 0.3 : 1);
  kickAt = now;
  kickDur = ms;
}

/**
 * 게임이 이번 프레임의 카메라 위치·시선을 다 정한 뒤 호출. 화면 기준
 * 좌우·상하로 튀고, 줌이 1→1+α→1 로 쳤다 돌아오며, 롤이 살짝 흔들린다.
 * `scale` 은 장면 크기에 맞춘 흔들림 폭 (월드 단위, 기본 0.35).
 */
export function applyCameraKick(camera: THREE.Camera, scale = 0.35, now = performance.now()) {
  const cam = camera as THREE.PerspectiveCamera;
  // 게임이 이번 프레임 카메라를 다시 놓지 않았다면 지난번 오프셋부터 되돌린다
  if (cam.position.x === lastResult.x && cam.position.y === lastResult.y && cam.position.z === lastResult.z) {
    cam.position.x -= lastDelta.x;
    cam.position.y -= lastDelta.y;
    cam.position.z -= lastDelta.z;
    if (lastDelta.roll) cam.rotateZ(-lastDelta.roll);
  }
  const t = (now - kickAt) / kickDur;
  if (t >= 1 || kickPower <= 0) {
    if (lastDelta.zoom && "zoom" in cam) {
      cam.zoom = Math.max(0.01, cam.zoom - lastDelta.zoom);
      cam.updateProjectionMatrix?.();
    }
    lastDelta.x = lastDelta.y = lastDelta.z = lastDelta.roll = lastDelta.zoom = 0;
    lastResult.x = lastResult.y = lastResult.z = NaN;
    return;
  }
  const env = (1 - t) * (1 - t);
  const p = kickPower * env;
  const w = now * 0.001;
  // 화면 기준 축 (카메라 행렬의 오른쪽·위)
  cam.updateMatrixWorld();
  const e = cam.matrixWorld.elements;
  const ox = (Math.sin(w * 61) + Math.sin(w * 37) * 0.6) * scale * p;
  const oy = (Math.cos(w * 53) + Math.sin(w * 29) * 0.5) * scale * p * 0.8;
  const dx = e[0] * ox + e[4] * oy;
  const dy = e[1] * ox + e[5] * oy;
  const dz = e[2] * ox + e[6] * oy;
  cam.position.x += dx;
  cam.position.y += dy;
  cam.position.z += dz;
  const roll = Math.sin(w * 47) * 0.035 * p;
  cam.rotateZ(roll);
  // 줌: 맞는 첫 순간 가장 크게 당겼다가 풀린다
  const zoomTarget = 0.09 * kickPower * Math.max(0, 1 - t * 1.6);
  if ("zoom" in cam) {
    const base = cam.zoom - lastDelta.zoom;
    cam.zoom = base + zoomTarget;
    cam.updateProjectionMatrix?.();
  }
  lastDelta.x = dx;
  lastDelta.y = dy;
  lastDelta.z = dz;
  lastDelta.roll = roll;
  lastDelta.zoom = zoomTarget;
  lastResult.x = cam.position.x;
  lastResult.y = cam.position.y;
  lastResult.z = cam.position.z;
}

/* ── 한 번에 ──────────────────────────────────────────────────────────── */

export interface ImpactOptions {
  /** 0..1 세기 */
  power?: number;
  /** 내가 맞았나 (진동·붉은 가장자리) */
  hurt?: boolean;
  /** 내가 때렸나 (진동·짧은 번쩍) */
  dealt?: boolean;
  /** 흔들 DOM 요소 (2D 보드) */
  shake?: HTMLElement | null;
  /** 3D 카메라 펀치 */
  camera?: boolean;
  /** 히트스톱 ms (0 = 없음) */
  stopMs?: number;
  /** 소리 생략 (게임이 자체 타격음을 이미 냄) */
  silent?: boolean;
  /** 화면 번쩍 색 (지정할 때만) */
  flash?: string;
}

/**
 * 타격 한 방을 한 줄로: 소리 + (내 일이면) 진동 + 화면 효과.
 * 남들끼리의 충돌은 소리만 작게 내는 게 보통이라 `hurt`/`dealt` 를 꼭 넘긴다.
 */
export function impact(kind: ImpactKind, opts: ImpactOptions = {}) {
  const power = clamp01(opts.power ?? 0.6);
  if (!opts.silent) impactSound(kind, opts.hurt || opts.dealt ? power : power * 0.6);
  const mine = opts.hurt || opts.dealt;
  if (mine) {
    const ms = Math.round(18 + 55 * power);
    haptic(power > 0.75 ? [ms, 40, Math.round(ms * 0.6)] : ms);
  }
  if (opts.hurt) hurtVignette(undefined, 0.35 + 0.45 * power);
  if (opts.flash) flashScreen(opts.flash, 0.12 + 0.25 * power, 160 + 120 * power);
  if (opts.shake) shakeElement(opts.shake, mine ? power : power * 0.5);
  if (opts.camera) kickCamera(mine ? power : power * 0.45);
  if (opts.stopMs) hitStop(opts.stopMs);
}

// 게임 화면의 첫 탭에 소리 버스를 미리 열어 둔다 (첫 타격음이 페이드인에 묻히지 않게)
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => primeImpactAudio(), { once: true, capture: true });
  window.addEventListener("keydown", () => primeImpactAudio(), { once: true, capture: true });
}

/**
 * 게임 자체 SFX 레시피에 섞어 쓰는 타격 레이어 (`at` 초 뒤에 시작).
 * 예: `hit: [...기존, ...impactLayers("thump", 0.8, SHOW.impact)]`
 */
export function impactLayers(kind: ImpactKind, power = 0.6, at = 0, gain = 1): SfxPart[] {
  return RECIPES[kind](clamp01(power)).map((l) =>
    "inst" in l ? { ...l, at: (l.at ?? 0) + at, gain: (l.gain ?? 1) * gain } : { ...l, at: (l.at ?? 0) + at, peak: l.peak * gain },
  );
}
