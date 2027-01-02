import { ACCEL, AIR_ACCEL, BODY_R, CELL, COYOTE_MS, FALL_Y, GRAVITY, JUMP_BUFFER_MS, JUMP_V, SPEED } from "./data";
import { boundsAt, goneAt, gridOf, tileAt, type World } from "./floor";

/** 몸 움직이기 — 내 기기(내 몸)와 방장(봇)이 같은 함수를 쓴다 */
export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  face: number;
  /** 발이 바닥에 닿았나 */
  gr: boolean;
  /** 구멍으로 떨어지는 중 */
  fall: boolean;
  /** 땅을 떠난 지 · 미리 누른 점프가 남은 시간 · 비틀거리는 시간 (ms) */
  air: number;
  jb: number;
  stun: number;
}
export interface MoveInput {
  mx: number;
  mz: number;
  /** 이번에 점프를 눌렀나 */
  jump: boolean;
}

export const newBody = (): Body => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, face: 0, gr: true, fall: false, air: 0, jb: 0, stun: 0 });

const FOOT = 0.17;
const PROBES: readonly [number, number][] = [[0, 0], [FOOT, 0], [-FOOT, 0], [0, FOOT], [0, -FOOT]];

/** 발밑에 남은 칸이 하나라도 있나 */
export function supported(w: World, x: number, z: number, t: number): boolean {
  const g = gridOf(w.seatCount);
  return PROBES.some(([a, b]) => {
    const i = tileAt(g, x + a, z + b);
    return i >= 0 && !goneAt(w, i, t);
  });
}
/** 발이 닿은 칸들 */
export function footTiles(seatCount: number, x: number, z: number): number[] {
  const g = gridOf(seatCount);
  return [...new Set(PROBES.map(([a, b]) => tileAt(g, x + a, z + b)))].filter((i) => i >= 0);
}

export function moveBody(b: Body, inp: MoveInput, dtMs: number, w: World, t: number): { jumped: boolean; landed: boolean } {
  const out = { jumped: false, landed: false };
  const dt = dtMs / 1000;
  const g = gridOf(w.seatCount);
  if (inp.jump) b.jb = JUMP_BUFFER_MS;
  else b.jb = Math.max(0, b.jb - dtMs);
  b.stun = Math.max(0, b.stun - dtMs);
  if (b.fall) {
    b.vx *= Math.exp(-dt * 3);
    b.vz *= Math.exp(-dt * 3);
  } else if (b.stun <= 0) {
    const l = Math.hypot(inp.mx, inp.mz);
    const k = l > 1 ? 1 / l : 1;
    const dx = inp.mx * k * SPEED - b.vx;
    const dz = inp.mz * k * SPEED - b.vz;
    const d = Math.hypot(dx, dz);
    const acc = (b.gr ? ACCEL : AIR_ACCEL) * dt;
    const q = d <= acc ? 1 : acc / d;
    b.vx += dx * q;
    b.vz += dz * q;
    if (l > 0.15) b.face = Math.atan2(inp.mz, inp.mx);
  }
  if (!b.fall && b.jb > 0 && (b.gr || b.air < 90) && b.stun <= 0) {
    b.vy = JUMP_V;
    b.gr = false;
    b.air = 999;
    b.jb = 0;
    out.jumped = true;
  }
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  const lim = boundsAt(w, t);
  b.x = Math.max(lim.lo + BODY_R, Math.min(lim.hi - BODY_R, b.x));
  b.z = Math.max(-g.hd + BODY_R, Math.min(g.hd - BODY_R, b.z));
  b.vy -= GRAVITY * dt;
  b.y += b.vy * dt;
  const was = b.gr;
  b.gr = false;
  if (!b.fall && b.y <= 0 && b.vy <= 0 && supported(w, b.x, b.z, t - COYOTE_MS)) {
    b.y = 0;
    b.vy = 0;
    b.gr = true;
    b.air = 0;
    out.landed = !was;
  } else if (!b.fall) {
    b.air += dtMs;
    if (b.y < FALL_Y) b.fall = true;
  }
  return out;
}

/** 다른 사람 몸과 겹치면 비켜난다 (서로 자기 몸만 민다) */
export function pushApart(b: Body, ox: number, oy: number, oz: number, k: number) {
  if (Math.abs(b.y - oy) > 1) return;
  const dx = b.x - ox;
  const dz = b.z - oz;
  const d = Math.hypot(dx, dz);
  const min = BODY_R * 2;
  if (d >= min || d < 1e-5) return;
  b.x += (dx / d) * (min - d) * k;
  b.z += (dz / d) * (min - d) * k;
}

/** 밀린 몸 */
export function knock(b: Body, kx: number, kz: number, up: number, stun: number) {
  b.vx = kx;
  b.vz = kz;
  b.vy = Math.max(b.vy, up);
  b.gr = false;
  b.air = 999;
  b.stun = stun;
}
export const TILE = CELL;
