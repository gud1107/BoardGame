import type { Course, Ramp, Thing } from "./course";
import {
  ACCEL, AIR_GRIP, BALL_LIFE_MS, BALL_R, BALL_V, BANK, BOOST_V, CATCHUP_FREE, CATCHUP_RANGE, CATCHUP_V, COOL, CRASH_MS, CRASH_V, CURVE_PULL, DRAFT_DS, DRAFT_DX, DRAFT_V, FALL_MS, FALL_OUT_V,
  GRAV, GRIP, ICE_GRIP, ICE_V, LAT, NEAR_BOOST_MS, NEAR_GAP, POWDER, RIDE_INFO, SAFE_MS, SHOVE_AIR_MULT, SHOVE_CD_MS, SHOVE_DS, SHOVE_DX, SHOVE_IMMUNE_MS, SHOVE_MISS_CD_MS, SHOVE_POWER, SLED_R,
  SNACK_BOOST_MS, STEER_COST, STEP_MS, TRICK_BOOST_MS, TRICK_MS, TUCK_TURN, TUCK_V, V_BASE, V_GRADE, WOBBLE_AIR_MS, WOBBLE_MS, type Ride,
} from "./data";

/**
 * 썰매 한 대의 움직임과 부딪힘 (룰북 §4~§6). 사람 썰매는 각자 기기가, 봇은 방장이 같은 함수로 굴린다.
 * 모든 시각은 판이 시작된 뒤 지난 ms.
 */

export interface Body {
  s: number;
  x: number;
  y: number;
  v: number;
  vx: number;
  vy: number;
  air: boolean;
  tuck: boolean;
  /** 이때까지 구르는 중 · 틈에 빠져 있는 중 */
  downUntil: number;
  fallUntil: number;
  /** 이때까지 나무·바위에 안 부딪힌다 */
  safeUntil: number;
  boostUntil: number;
  wobbleUntil: number;
  /** 공중 회전을 시작한 때 (-1 = 안 돎) · 이번 점프에서 다 돈 바퀴 */
  spinAt: number;
  spins: number;
  /** 이번 점프에서 공중에 밀렸나 */
  hitAir: boolean;
  jumpAt: number;
  shoveCd: number;
  shoveAt: number;
  shoveDir: number;
  shovedAt: number;
  bumpAt: number;
  alive: boolean;
  deadAt: number;
  /** 산장에 닿은 때 (0 = 아직) */
  doneAt: number;
  crashes: number;
  falls: number;
  near: number;
  snacks: number;
  tricks: number;
  smash: number;
  top: number;
}

/** 출발선: 최대 8명이 한 줄로 */
export const startX = (seat: number, count: number) => (seat - (count - 1) / 2) * Math.min(2.1, 14 / Math.max(1, count - 1));

export function newBody(seat = 0, count = 1): Body {
  return {
    s: 0, x: startX(seat, count), y: 0, v: 7, vx: 0, vy: 0, air: false, tuck: false, downUntil: 0, fallUntil: 0, safeUntil: 0, boostUntil: 0, wobbleUntil: 0, spinAt: -1, spins: 0, hitAir: false,
    jumpAt: 0, shoveCd: 0, shoveAt: -9999, shoveDir: 1, shovedAt: -9999, bumpAt: -9999, alive: true, deadAt: 0, doneAt: 0, crashes: 0, falls: 0, near: 0, snacks: 0, tricks: 0, smash: 0, top: 0,
  };
}

export type BodyEvent =
  | { k: "crash"; what: "tree" | "rock" | "land" }
  | { k: "smash"; id: number }
  | { k: "near" }
  | { k: "snack"; id: number }
  | { k: "jump"; big: boolean }
  | { k: "land"; hard: boolean }
  | { k: "trick"; n: number }
  | { k: "thud" }
  | { k: "fall" }
  | { k: "out" }
  | { k: "bump"; v: number }
  | { k: "ball" }
  | { k: "buried" }
  | { k: "done" };

export interface MoveInput {
  /** -1(왼쪽) ~ 1(오른쪽) */
  steer: number;
  tuck: boolean;
}

/** 굴러오는 눈덩이 */
export interface Ball {
  id: number;
  /** 구르기 시작하는 때 · 그때 자리 */
  t: number;
  s: number;
  x: number;
  by: number;
}
export const ballS = (b: Ball, t: number) => b.s + (Math.max(0, t - b.t) / 1000) * BALL_V;
export const ballLive = (b: Ball, t: number) => t < b.t + BALL_LIFE_MS;

export interface Other {
  seat: number;
  s: number;
  x: number;
  y: number;
  v: number;
  /** 부딪히거나 밀 수 있나 (살아서 달리는 중) */
  on: boolean;
}

export interface Env {
  course: Course;
  finish: number | null;
  ride: Ride;
  others: Other[];
  /** 선두의 s (뒤처짐 바람) */
  lead: number;
  /** 눈사태 앞머리 */
  ava: (t: number) => number;
  balls: Ball[];
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const toward = (v: number, to: number, k: number) => v + (to - v) * (1 - Math.exp(-k));

/** 이 자리에 점프대가 있으면 그 점프대 */
export function rampAt(course: Course, s: number, x: number): Ramp | null {
  for (const c of course.between(s - 8, s)) for (const r of c.ramps) if (s >= r.s && s < r.s + r.len && Math.abs(x - r.x) <= r.half) return r;
  return null;
}
export const onIce = (course: Course, s: number) => course.chunk(Math.max(0, Math.floor(s / 40))).ices.some((i) => s >= i.s && s < i.s + i.len);

export const busy = (b: Body, t: number) => t < b.downUntil || t < b.fallUntil;

function crash(b: Body, t: number, what: "tree" | "rock" | "land", out: BodyEvent[]) {
  b.crashes++;
  b.downUntil = t + CRASH_MS;
  b.safeUntil = b.downUntil + SAFE_MS;
  b.v = Math.min(b.v, CRASH_V);
  b.vx *= 0.3;
  b.boostUntil = 0;
  b.spinAt = -1;
  out.push({ k: "crash", what });
}

/** t0 → t1. 일어난 일을 out에 담는다 */
export function advance(b: Body, t0: number, t1: number, inp: MoveInput, env: Env, out: BodyEvent[]) {
  let t = t0;
  while (t < t1 - 1e-6) {
    const ms = Math.min(STEP_MS, t1 - t);
    tick(b, t, ms, inp, env, out);
    t += ms;
  }
}

function tick(b: Body, t0: number, ms: number, inp: MoveInput, env: Env, out: BodyEvent[]) {
  if (!b.alive) return;
  const dt = ms / 1000;
  const t = t0 + ms;
  const { course } = env;
  const ride = RIDE_INFO[env.ride];

  // 산장을 지난 뒤: 천천히 선다
  if (b.doneAt) {
    b.v = toward(b.v, 0, dt * 1.1);
    b.s += b.v * dt;
    b.vx = toward(b.vx, 0, dt * 4);
    b.x += b.vx * dt;
    b.y = Math.max(0, b.y + b.vy * dt);
    b.vy -= GRAV * dt;
    if (b.y <= 0) b.air = false;
    b.tuck = false;
    b.spinAt = -1;
    return;
  }

  // 빙하 틈 속
  if (b.fallUntil) {
    if (t < b.fallUntil) {
      b.y = Math.max(-7, b.y + b.vy * dt);
      b.vy -= GRAV * dt;
      if (env.ava(t) > b.s) bury(b, t, out);
      return;
    }
    const gap = course.between(b.s - 1, b.s).flatMap((c) => c.gaps).find((g) => b.s >= g.s - 1 && b.s <= g.s + g.len + 1);
    if (gap) b.s = gap.s + gap.len + 0.6;
    b.fallUntil = 0;
    b.y = 0;
    b.vy = 0;
    b.vx = 0;
    b.v = FALL_OUT_V;
    b.safeUntil = t + SAFE_MS;
    out.push({ k: "out" });
  }

  const s0 = b.s;
  const x0 = b.x;
  const down = t < b.downUntil;
  const wobble = t < b.wobbleUntil;
  const half = course.half(b.s);
  const powder = Math.abs(b.x) > half && !b.air;
  const ice = !b.air && onIce(course, b.s);
  const steer = down ? 0 : clamp(inp.steer, -1, 1) * (wobble ? 0.35 : 1);
  b.tuck = !down && !wobble && inp.tuck && b.spinAt < 0;

  /* ── 앞으로 ── */
  let vm = V_BASE + ride.vmax + (course.grade(b.s) - 0.32) * V_GRADE;
  if (b.tuck) vm += TUCK_V;
  if (ice) vm += ICE_V;
  vm -= Math.abs(steer) * STEER_COST;
  for (const o of env.others)
    if (o.on && o.s - b.s > 1.5 && o.s - b.s < DRAFT_DS && Math.abs(o.x - b.x) < DRAFT_DX) {
      vm += DRAFT_V;
      break;
    }
  vm += CATCHUP_V * clamp((env.lead - b.s - CATCHUP_FREE) / CATCHUP_RANGE, 0, 1);
  if (powder) vm *= POWDER;
  const boost = t < b.boostUntil;
  if (boost) vm += BOOST_V;
  if (down) b.v = toward(b.v, CRASH_V, dt * 3);
  else if (b.air) b.v = toward(b.v, vm, dt * 0.25);
  else if (b.v < vm) b.v = toward(b.v, vm + 2, dt * (boost ? 3.2 : ACCEL * ride.accel));
  else b.v = toward(b.v, vm, dt * (powder ? 2.6 : COOL));
  b.top = Math.max(b.top, b.v);

  /* ── 옆으로 ── */
  const want = steer * LAT * ride.turn * (b.tuck ? TUCK_TURN : 1) * Math.min(1, b.v / 12);
  const grip = b.air ? AIR_GRIP : ice ? ICE_GRIP : wobble ? 2.2 : GRIP;
  b.vx = toward(b.vx, want, grip * dt);
  // 오른쪽으로 굽으면(+) 왼쪽(-)으로 쏠린다
  if (!b.air) b.vx -= b.v * b.v * course.curve(b.s) * CURVE_PULL * dt;
  for (const o of env.others) {
    if (!o.on || Math.abs(o.s - b.s) > 1.7 || Math.abs(o.x - b.x) > 1.25 || Math.abs(o.y - b.y) > 1.2) continue;
    const side = o.x === b.x ? 1 : Math.sign(b.x - o.x);
    b.vx += side * 26 * dt;
    if (o.s > b.s && b.v > o.v) b.v -= (b.v - o.v) * 2 * dt;
    if (t - b.bumpAt > 600) {
      b.bumpAt = t;
      out.push({ k: "bump", v: Math.abs(b.vx) });
    }
  }

  b.s += b.v * dt;
  b.x += b.vx * dt;
  const lim = half + BANK;
  if (Math.abs(b.x) > lim) {
    b.x = Math.sign(b.x) * lim;
    b.vx *= -0.3;
  }

  /* ── 위아래 ── */
  const ramp = b.air ? null : (rampAt(course, s0, x0) ?? null);
  if (b.air) {
    b.y += b.vy * dt;
    b.vy -= GRAV * dt;
    if (b.spinAt >= 0 && t - b.spinAt >= TRICK_MS) {
      b.spinAt = -1;
      b.spins++;
    }
    if (b.y <= 0) land(b, t, out);
  } else if (ramp) {
    if (b.s >= ramp.s + ramp.len && Math.abs(b.x - ramp.x) <= ramp.half + 0.3) {
      b.air = true;
      b.y = ramp.h;
      // 넘어진 채 미끄러져 올라가도 틈은 건너가게 받쳐 준다
      b.vy = ramp.up;
      if (ramp.up > 7) b.v = Math.max(b.v, 17);
      b.jumpAt = t;
      b.spins = 0;
      b.hitAir = false;
      b.spinAt = -1;
      out.push({ k: "jump", big: ramp.up > 7 });
    } else b.y = rampAt(course, b.s, b.x) ? ((b.s - ramp.s) / ramp.len) * ramp.h : 0;
  } else {
    const r = rampAt(course, b.s, b.x);
    b.y = r ? ((b.s - r.s) / r.len) * r.h : 0;
  }

  /* ── 빙하 틈 ── */
  if (!b.air) {
    const gap = course.between(b.s, b.s).flatMap((c) => c.gaps).find((g) => b.s > g.s + 0.3 && b.s < g.s + g.len - 0.7);
    if (gap) {
      b.falls++;
      b.fallUntil = t + FALL_MS;
      b.downUntil = 0;
      b.boostUntil = 0;
      b.vy = -2;
      b.y = -0.2;
      b.v = 0;
      b.s = Math.min(gap.s + gap.len - 1.4, Math.max(gap.s + 1.4, b.s));
      out.push({ k: "fall" });
      return;
    }
  }

  /* ── 나무·바위·눈사람·붕어빵: 옆을 지나는 순간에 한 번 본다 ── */
  for (const c of course.between(s0, b.s)) {
    for (const o of c.things) {
      if (o.s <= s0 || o.s > b.s) continue;
      touch(b, o, t, out);
    }
    for (const q of c.snacks) {
      if (q.s <= s0 || q.s > b.s || Math.abs(q.x - b.x) > 1.35 || b.y > 2.2) continue;
      b.snacks++;
      b.boostUntil = Math.max(b.boostUntil, t) + SNACK_BOOST_MS;
      if (b.boostUntil > t + 1800) b.boostUntil = t + 1800;
      out.push({ k: "snack", id: q.id });
    }
  }

  /* ── ⛄ 눈덩이 ── */
  for (const q of env.balls) {
    if (t0 < q.t || !ballLive(q, t)) continue;
    if (!(ballS(q, t0) <= s0 && ballS(q, t) > b.s) || Math.abs(q.x - b.x) > BALL_R + 0.4 || b.y > 2.4 || t < b.safeUntil) continue;
    b.v *= 0.5;
    b.vx += (b.x >= q.x ? 1 : -1) * 6;
    b.wobbleUntil = t + WOBBLE_AIR_MS;
    b.safeUntil = t + 900;
    b.boostUntil = 0;
    out.push({ k: "ball" });
  }

  if (env.finish !== null && b.s >= env.finish) {
    // 프레임 사이 어디서 들어왔는지까지 센다
    b.doneAt = t0 + ((env.finish - s0) / Math.max(1e-6, b.s - s0)) * ms;
    out.push({ k: "done" });
    return;
  }
  if (env.ava(t) > b.s) bury(b, t, out);
}

function bury(b: Body, t: number, out: BodyEvent[]) {
  b.alive = false;
  b.deadAt = t;
  b.v = 0;
  b.vx = 0;
  b.spinAt = -1;
  out.push({ k: "buried" });
}

function land(b: Body, t: number, out: BodyEvent[]) {
  const long = t - b.jumpAt > 600;
  b.air = false;
  b.y = 0;
  b.vy = 0;
  if (b.spinAt >= 0) {
    crash(b, t, "land", out);
    return;
  }
  if (b.hitAir) {
    b.v *= 0.7;
    b.wobbleUntil = t + WOBBLE_AIR_MS;
    out.push({ k: "thud" });
  } else if (b.spins > 0) {
    b.tricks += b.spins;
    b.boostUntil = t + TRICK_BOOST_MS * Math.min(2, 0.55 + b.spins * 0.45);
    out.push({ k: "trick", n: b.spins });
  } else out.push({ k: "land", hard: long });
  b.spins = 0;
  b.hitAir = false;
}

function touch(b: Body, o: Thing, t: number, out: BodyEvent[]) {
  const d = Math.abs(o.x - b.x) - o.r - SLED_R;
  // 바위는 뛰어넘을 수 있고 나무는 못 넘는다
  if (b.y > (o.k === "tree" ? 4.5 : 1.25)) return;
  if (o.k === "snowman") {
    if (d > 0) return;
    b.smash++;
    b.v *= 0.78;
    out.push({ k: "smash", id: o.id });
    return;
  }
  if (d <= 0) {
    if (t < b.safeUntil) return;
    b.x += Math.sign(b.x - o.x || 1) * Math.min(0.9, -d + 0.1);
    b.air = false;
    b.y = 0;
    crash(b, t, o.k, out);
  } else if (d < NEAR_GAP && b.v > 17 && t >= b.downUntil && t >= b.safeUntil) {
    b.near++;
    b.boostUntil = Math.max(b.boostUntil, t + NEAR_BOOST_MS);
    out.push({ k: "near" });
  }
}

/* ── 👊 단추 하나 ───────────────────────────────────────────────────── */

export type Press = { k: "shove"; to: number; dir: -1 | 1; air: boolean } | { k: "spin" } | { k: "miss"; dir: -1 | 1 } | null;

/** 지금 단추를 누르면 밀 수 있는 사람 (가장 가까운 한 명) */
export function shoveTarget(b: Body, others: Other[]): Other | null {
  let best: Other | null = null;
  let bd = Infinity;
  for (const o of others) {
    const ds = Math.abs(o.s - b.s);
    const dx = Math.abs(o.x - b.x);
    if (!o.on || ds > SHOVE_DS || dx > SHOVE_DX || Math.abs(o.y - b.y) > 2.4) continue;
    if (ds + dx < bd) {
      bd = ds + dx;
      best = o;
    }
  }
  return best;
}

/** 단추: 옆에 누가 있으면 👊 밀치기, 공중에 혼자면 🌀 회전 */
export function press(b: Body, t: number, others: Other[]): Press {
  if (!b.alive || b.doneAt || busy(b, t)) return null;
  const o = t >= b.shoveCd ? shoveTarget(b, others) : null;
  if (o) {
    const dir = (o.x === b.x ? (b.x > 0 ? -1 : 1) : Math.sign(o.x - b.x)) as -1 | 1;
    b.shoveCd = t + SHOVE_CD_MS;
    b.shoveAt = t;
    b.shoveDir = dir;
    // 민 쪽도 반동으로 조금 밀려난다
    b.vx -= dir * 2.2;
    return { k: "shove", to: o.seat, dir, air: o.y > 0.9 };
  }
  if (b.air) {
    if (b.spinAt >= 0) return null;
    b.spinAt = t;
    return { k: "spin" };
  }
  if (t < b.shoveCd) return null;
  b.shoveCd = t + SHOVE_MISS_CD_MS;
  b.shoveAt = t;
  b.shoveDir = b.vx < 0 ? -1 : 1;
  b.v *= 0.96;
  return { k: "miss", dir: b.shoveDir as -1 | 1 };
}

/** 밀렸다 */
export function shoved(b: Body, t: number, dir: number, power: number, ride: Ride): boolean {
  if (!b.alive || b.doneAt || busy(b, t) || t - b.shovedAt < SHOVE_IMMUNE_MS * 0.6) return false;
  b.shovedAt = t;
  const p = SHOVE_POWER * power * RIDE_INFO[ride].pushed * (b.tuck ? 0.6 : 1);
  if (b.air) {
    b.vx += dir * p * SHOVE_AIR_MULT;
    b.hitAir = true;
    b.spinAt = -1;
  } else {
    b.vx += dir * p;
    b.v *= 0.93;
    b.wobbleUntil = t + WOBBLE_MS;
  }
  return true;
}
