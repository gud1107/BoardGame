import { BALL_SPEED_MAX, BOUNCE_GAIN, FROST_SCALE, type Arena, type BallKind } from "./data";

/**
 * 공 움직임 — 순수 함수 하나(`moveBall`)를 방장 시뮬 · 화면 예측(net.ts) · 봇의 앞날 읽기(bot.ts)가 같이 쓴다.
 * 그래서 스냅샷 사이에도 공이 벽에 제대로 튕겨 보이고, "나에게 오는 길" 표시가 실제와 맞는다.
 */

export interface Ball {
  id: number;
  kind: BallKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  r: number;
  /** 지금까지 튕긴 횟수 */
  hops: number;
  /** 태어난 시뮬 시각 */
  born: number;
  /** ❄️ 이때까지 느리다 */
  frostUntil: number;
  /** 되받아쳤거나 쏜 사람 (-1 = 경기장 대포) */
  by: number;
  /** by가 어떻게 만든 공인가 */
  via: "none" | "tool" | "cannon";
  /** by가 이 공의 주인으로 치는 마지막 hops */
  ownTill: number;
  /** 아슬아슬 판정용 자리 비트: 지금 가까이 있음 / 그때 뛰어넘는 중이었음 */
  near: number;
  over: number;
}

/** 공 하나를 dt초 움직인다. 이번에 튕겼으면 true */
export function moveBall(b: Ball, dt: number, t: number, A: Arena): boolean {
  const k = t < b.frostUntil ? FROST_SCALE : 1;
  b.x += b.vx * dt * k;
  b.z += b.vz * dt * k;
  let hit = false;
  if (A.kind === "ring") {
    const lim = A.half - b.r;
    const d = Math.hypot(b.x, b.z);
    if (d > lim) {
      const nx = b.x / d;
      const nz = b.z / d;
      const vn = b.vx * nx + b.vz * nz;
      if (vn > 0) {
        b.vx -= 2 * vn * nx;
        b.vz -= 2 * vn * nz;
        hit = true;
      }
      b.x = nx * lim;
      b.z = nz * lim;
    }
  } else {
    const lim = A.half - b.r;
    if (b.x > lim || b.x < -lim) {
      const s = Math.sign(b.x);
      if (b.vx * s > 0) {
        b.vx = -b.vx;
        hit = true;
      }
      b.x = s * lim;
    }
    if (b.z > lim || b.z < -lim) {
      const s = Math.sign(b.z);
      if (b.vz * s > 0) {
        b.vz = -b.vz;
        hit = true;
      }
      b.z = s * lim;
    }
  }
  for (const p of A.pillars) {
    const dx = b.x - p.x;
    const dz = b.z - p.z;
    const rr = p.r + b.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr) continue;
    const d = Math.sqrt(d2) || 1e-6;
    const nx = dx / d;
    const nz = dz / d;
    const vn = b.vx * nx + b.vz * nz;
    if (vn < 0) {
      b.vx -= 2 * vn * nx;
      b.vz -= 2 * vn * nz;
      hit = true;
    }
    b.x = p.x + nx * rr;
    b.z = p.z + nz * rr;
  }
  if (hit) {
    b.hops += 1;
    const sp = Math.hypot(b.vx, b.vz);
    const g = sp >= BALL_SPEED_MAX ? 1 : Math.min(BOUNCE_GAIN, BALL_SPEED_MAX / (sp || 1));
    b.vx *= g;
    b.vz *= g;
  }
  return hit;
}

/** 몸(반지름 r)을 경기장 안·기둥 밖으로 밀어 넣는다. 벽에 막혔으면 true */
export function keepInside(p: { x: number; z: number; vx: number; vz: number }, r: number, A: Arena): boolean {
  let hit = false;
  if (A.kind === "ring") {
    const lim = A.half - r;
    const d = Math.hypot(p.x, p.z);
    if (d > lim) {
      const nx = p.x / d;
      const nz = p.z / d;
      p.x = nx * lim;
      p.z = nz * lim;
      const vn = p.vx * nx + p.vz * nz;
      if (vn > 0) {
        p.vx -= vn * nx;
        p.vz -= vn * nz;
      }
      hit = true;
    }
  } else {
    const lim = A.half - r;
    if (Math.abs(p.x) > lim) {
      p.x = Math.sign(p.x) * lim;
      p.vx = 0;
      hit = true;
    }
    if (Math.abs(p.z) > lim) {
      p.z = Math.sign(p.z) * lim;
      p.vz = 0;
      hit = true;
    }
  }
  for (const o of A.pillars) {
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    const rr = o.r + r;
    const d = Math.hypot(dx, dz);
    if (d >= rr) continue;
    const nx = d > 1e-6 ? dx / d : 1;
    const nz = d > 1e-6 ? dz / d : 0;
    p.x = o.x + nx * rr;
    p.z = o.z + nz * rr;
    const vn = p.vx * nx + p.vz * nz;
    if (vn < 0) {
      p.vx -= vn * nx;
      p.vz -= vn * nz;
    }
    hit = true;
  }
  return hit;
}

/** 각도 a 방향의 벽 위 한 점 (대포 자리) */
export function wallPoint(a: number, A: Arena, inset = 0): { x: number; z: number } {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const R = A.kind === "ring" ? A.half - inset : (A.half - inset) / Math.max(Math.abs(c), Math.abs(s));
  return { x: c * R, z: s * R };
}
