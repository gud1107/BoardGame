import { H, LASER_ON_MS, LASER_WARN_MS, TELEGRAPH_MS, W } from "./data";

/**
 * 결정적 탄막 (룰북 §6).
 *
 * 탄막 하나(`Volley`)는 "언제·어디서·어떤 모양으로" 쏘는지만 담는다. 탄 하나하나의 위치는
 * `expand()`가 그 정보만으로 계산하는 **직선 등속 운동**이라, 방장·손님·봇이 모두 같은 시각에
 * 같은 자리를 본다. 그래서 스냅샷에는 탄을 하나도 싣지 않고 탄막 목록만 보낸다(마당 6개 ×
 * 탄 수백 개여도 네트워크가 가볍다). 레이저(🩹 박스 테이프)도 같은 방식이다.
 */

export type VolleyKind = "rain" | "fan" | "ring" | "spiral" | "wall" | "laser";

export interface Volley {
  id: number;
  /** 어느 마당 (자리 번호) */
  seat: number;
  /** 보낸 사람 (−1 = 기본 탄막) */
  from: number;
  kind: VolleyKind;
  /** 발사 시각 (이 전에는 예고만) */
  t0: number;
  x: number;
  y: number;
  /** 기준 각도 (라디안) */
  a: number;
  /** 탄 수 (한 겹) */
  n: number;
  /** 속도 (단위/초) */
  sp: number;
  /** 겹 수 · 팔 수 · 틈 너비 등 모양마다 다른 값 */
  w: number;
  seed: number;
}

export interface Bullet {
  /** 발사 시각 */
  ts: number;
  /** 마당을 벗어나는 시각 */
  te: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

export interface Laser {
  ts: number;
  te: number;
  x: number;
  y: number;
  a: number;
  /** 반폭 */
  hw: number;
}

export interface Expanded {
  bullets: Bullet[];
  lasers: Laser[];
  /** 마지막 탄이 사라지는 시각 */
  end: number;
}

const M = 14;

function exitAfter(x: number, y: number, vx: number, vy: number): number {
  let t = Infinity;
  if (vx > 0.01) t = Math.min(t, (W + M - x) / vx);
  else if (vx < -0.01) t = Math.min(t, (x + M) / -vx);
  if (vy > 0.01) t = Math.min(t, (H + M - y) / vy);
  else if (vy < -0.01) t = Math.min(t, (y + M) / -vy);
  return Number.isFinite(t) ? Math.max(0, t) * 1000 : 8000;
}

function mk(ts: number, x: number, y: number, a: number, sp: number, r: number): Bullet {
  const vx = Math.cos(a) * sp;
  const vy = Math.sin(a) * sp;
  return { ts, te: ts + exitAfter(x, y, vx, vy), x, y, vx, vy, r };
}

function prng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** 예고 시간 (이 시간만큼 먼저 발사 지점·레이저 줄이 보인다) */
export const warnOf = (v: Pick<Volley, "kind">) => (v.kind === "laser" ? LASER_WARN_MS : TELEGRAPH_MS);

function build(v: Volley): Expanded {
  const out: Bullet[] = [];
  const lasers: Laser[] = [];
  const r = prng(v.seed);
  switch (v.kind) {
    case "rain": {
      const span = 1600;
      for (let i = 0; i < v.n; i++) {
        const ts = v.t0 + (i * span) / Math.max(1, v.n);
        const x = 10 + r() * (W - 20);
        const vx = (r() - 0.5) * 30;
        const vy = v.sp * (0.85 + r() * 0.3);
        out.push({ ts, te: ts + exitAfter(x, -10, vx, vy), x, y: -10, vx, vy, r: 4 });
      }
      break;
    }
    case "fan": {
      const waves = Math.max(1, v.w);
      const spread = v.n > 1 ? 0.95 : 0;
      for (let k = 0; k < waves; k++) {
        const ts = v.t0 + k * 220;
        const sp = v.sp * (1 + k * 0.12);
        for (let i = 0; i < v.n; i++) {
          const a = v.a + (v.n > 1 ? -spread / 2 + (spread * i) / (v.n - 1) : 0);
          out.push(mk(ts, v.x, v.y, a, sp, 4.5));
        }
      }
      break;
    }
    case "ring": {
      const waves = Math.max(1, v.w);
      for (let k = 0; k < waves; k++) {
        const ts = v.t0 + k * 300;
        const rot = v.a + (k * Math.PI) / v.n;
        for (let i = 0; i < v.n; i++) out.push(mk(ts, v.x, v.y, rot + (i * Math.PI * 2) / v.n, v.sp, 5));
      }
      break;
    }
    case "spiral": {
      const arms = Math.max(1, v.w);
      for (let i = 0; i < v.n; i++) {
        const ts = v.t0 + Math.floor(i / arms) * 55;
        const a = v.a + Math.floor(i / arms) * 0.38 + ((i % arms) * Math.PI * 2) / arms;
        out.push(mk(ts, v.x, v.y, a, v.sp, 4));
      }
      break;
    }
    case "wall": {
      // a: 진행 방향 (0 → 오른쪽, π/2 → 아래, π → 왼쪽, −π/2 → 위). 한 줄에 틈 w칸.
      const slots = 13;
      const gap = Math.max(2, v.w);
      const g = Math.floor(r() * (slots - gap + 1));
      const ca = Math.cos(v.a);
      const sa = Math.sin(v.a);
      const horizontal = Math.abs(ca) > Math.abs(sa);
      for (let i = 0; i < slots; i++) {
        if (i >= g && i < g + gap) continue;
        const along = 12 + (i * (W - 24)) / (slots - 1);
        const x = horizontal ? (ca > 0 ? -10 : W + 10) : along;
        const y = horizontal ? along : sa > 0 ? -10 : H + 10;
        out.push(mk(v.t0, x, y, v.a, v.sp, 5));
      }
      break;
    }
    case "laser": {
      lasers.push({ ts: v.t0, te: v.t0 + LASER_ON_MS, x: v.x, y: v.y, a: v.a, hw: v.n });
      break;
    }
  }
  let end = v.t0;
  for (const b of out) end = Math.max(end, b.te);
  for (const l of lasers) end = Math.max(end, l.te);
  return { bullets: out, lasers, end };
}

const cache = new Map<string, Expanded>();

/** 탄막 → 탄 목록 (같은 탄막은 한 번만 계산) */
export function expand(v: Volley): Expanded {
  const key = `${v.seat}:${v.id}:${v.seed}:${v.t0}`;
  let e = cache.get(key);
  if (!e) {
    if (cache.size > 1500) cache.clear();
    e = build(v);
    cache.set(key, e);
  }
  return e;
}

/** 탄의 t 시각 위치 (아직 안 나왔거나 이미 나갔으면 null) */
export function bulletAt(b: Bullet, t: number, out: { x: number; y: number }): boolean {
  if (t < b.ts || t >= b.te) return false;
  const k = (t - b.ts) / 1000;
  out.x = b.x + b.vx * k;
  out.y = b.y + b.vy * k;
  return true;
}

/** 점과 레이저 줄 사이 거리 */
export function laserDist(l: Laser, x: number, y: number): number {
  const dx = x - l.x;
  const dy = y - l.y;
  return Math.abs(dx * Math.sin(l.a) - dy * Math.cos(l.a));
}

/** 뽁뽁이(탄 지우기)에 지워진 탄인가: 지운 순간 이미 나와 있던 탄은 그 뒤로 안 보인다 */
export const wiped = (ts: number, t: number, bubbleAt: number) => bubbleAt > 0 && ts < bubbleAt && t >= bubbleAt;

export interface LiveBullet {
  key: number;
  x: number;
  y: number;
  r: number;
  from: number;
  vid: number;
}

/**
 * 한 마당의 t 시각 탄 전부 (out 배열을 다시 써서 할당을 줄인다).
 * key = 탄막 id × 256 + 탄 번호 — 맞은 탄 숨기기·스침 중복 막기에 쓴다.
 */
export function liveBullets(volleys: Volley[], seat: number, t: number, bubbleAt: number, out: LiveBullet[]): LiveBullet[] {
  let n = 0;
  const p = { x: 0, y: 0 };
  for (const v of volleys) {
    if (v.seat !== seat || t < v.t0) continue;
    const e = expand(v);
    if (t >= e.end) continue;
    for (let i = 0; i < e.bullets.length; i++) {
      const b = e.bullets[i];
      if (!bulletAt(b, t, p) || wiped(b.ts, t, bubbleAt)) continue;
      const slot = out[n] ?? (out[n] = { key: 0, x: 0, y: 0, r: 0, from: -1, vid: 0 });
      slot.key = v.id * 256 + i;
      slot.x = p.x;
      slot.y = p.y;
      slot.r = b.r;
      slot.from = v.from;
      slot.vid = v.id;
      n++;
    }
  }
  out.length = n;
  return out;
}

/** 한 마당의 지금 켜진 레이저 */
export function liveLasers(volleys: Volley[], seat: number, t: number, bubbleAt: number): (Laser & { from: number })[] {
  const out: (Laser & { from: number })[] = [];
  for (const v of volleys) {
    if (v.seat !== seat || v.kind !== "laser") continue;
    for (const l of expand(v).lasers) if (t >= l.ts && t < l.te && !wiped(l.ts, t, bubbleAt)) out.push({ ...l, from: v.from });
  }
  return out;
}
