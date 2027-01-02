import { CELL, MODES, SEG_BREAK_MS, sizeFor, type ModeId } from "./data";

/**
 * 바닥 — 언제 어느 칸이 사라지나.
 *
 * 구멍 · 틈 · 초록 칸 · 신호등 · 숨은 길은 모두 `Seg`의 씨앗에서 계산한다. 모든 기기가 같은 답을 얻으므로
 * 인터넷이 느려도 내 화면의 바닥이 늦게 사라지지 않는다. 밟아서 꺼진 칸(폭탄 · 틀린 길 · 공 자국)만 `Open`으로 오간다.
 */

export interface Grid {
  w: number;
  d: number;
  n: number;
  hw: number;
  hd: number;
}
const grids = new Map<number, Grid>();
export function gridOf(seatCount: number): Grid {
  const { w, d } = sizeFor(seatCount);
  const key = w * 100 + d;
  let g = grids.get(key);
  if (!g) grids.set(key, (g = { w, d, n: w * d, hw: (w * CELL) / 2, hd: (d * CELL) / 2 }));
  return g;
}
export const tileX = (g: Grid, i: number) => ((i % g.w) + 0.5) * CELL - g.hw;
export const tileZ = (g: Grid, i: number) => (Math.floor(i / g.w) + 0.5) * CELL - g.hd;
export function tileAt(g: Grid, x: number, z: number): number {
  const c = Math.floor((x + g.hw) / CELL);
  const r = Math.floor((z + g.hd) / CELL);
  return c < 0 || r < 0 || c >= g.w || r >= g.d ? -1 : r * g.w + c;
}

/** 한 모드가 도는 구간 */
export interface Seg {
  m: ModeId;
  rs: number;
  from: number;
  until: number;
  /** 총출동의 짧은 구간 */
  mash: boolean;
}

/** 밟아서 꺼진 칸: a부터 b까지 없다 */
export interface Open {
  i: number;
  a: number;
  b: number;
}

/** 씨앗에서 0..1 을 차례로 뽑는다 */
export function roller(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── 모드별 계획 ────────────────────────────────────────────────────── */

export interface Cycle {
  /** 구간 시작부터 잰 초 */
  t0: number;
  collect: number;
  warn: number;
  gone: number;
  back: number;
  pads: Set<number>;
  /** 초록 칸이 카운트다운 때에야 켜진다 */
  late: boolean;
}
export interface Blob {
  ax: number;
  az: number;
  fx: number;
  fz: number;
  px: number;
  pz: number;
  r: number;
  at: number;
}
export interface Sweep {
  axis: 0 | 1;
  dir: 1 | -1;
  t0: number;
  speed: number;
}
export interface Light {
  t0: number;
  /** 노란불 · 빨간불이 켜지는 시각과 다시 초록이 되는 시각 */
  yellow: number;
  red: number;
  end: number;
}
export interface Leg {
  t0: number;
  /** 길이 보이는 시간 */
  show: number;
  end: number;
  dir: 1 | -1;
  path: number[];
  on: Set<number>;
}
export interface Plan {
  dur: number;
  delay: number[];
  cycles: Cycle[];
  blobs: Blob[];
  sweeps: Sweep[];
  lights: Light[];
  legs: Leg[];
}

const STRIP = 2;
export const stripCol = (g: Grid, i: number, side: 1 | -1) => (side < 0 ? i % g.w < STRIP : i % g.w >= g.w - STRIP);
/** 틈의 반 너비 (칸 가운데가 이 안이면 사라진다) */
export const GAP_HALF = 0.72;
export const LEG_S = 13;
export const SHOW_S = 3.4;

function padsFor(g: Grid, rnd: () => number, count: number, small: boolean): Set<number> {
  const spots: [number, number][] = [];
  for (let tries = 0; spots.length < count && tries < 400; tries++) {
    const x = 1 + Math.floor(rnd() * (g.w - 3));
    const z = 1 + Math.floor(rnd() * (g.d - 3));
    const far = tries < 200 ? 4 : 2.6;
    if (spots.every(([a, b]) => Math.hypot(a - x, b - z) >= far)) spots.push([x, z]);
  }
  const pads = new Set<number>();
  for (const [x, z] of spots) for (const k of small ? [0, 1] : [0, 1, g.w, g.w + 1]) pads.add(z * g.w + x + k);
  return pads;
}

/** 왼쪽 띠에서 오른쪽 띠까지 이어진 한 칸 너비의 길 (대각선 없음) */
function trail(g: Grid, rnd: () => number): number[] {
  const out: number[] = [];
  let r = 1 + Math.floor(rnd() * (g.d - 2));
  for (let c = STRIP; c < g.w - STRIP; c++) {
    out.push(r * g.w + c);
    if (c === g.w - STRIP - 1 || rnd() < 0.3) continue;
    const dir = r <= 1 ? 1 : r >= g.d - 2 ? -1 : rnd() < 0.5 ? 1 : -1;
    const steps = 1 + Math.floor(rnd() * 2.4);
    for (let k = 0; k < steps; k++) {
      const q = r + dir;
      if (q < 0 || q >= g.d) break;
      r = q;
      out.push(r * g.w + c);
    }
  }
  return out;
}

function build(m: ModeId, rs: number, mash: boolean, seatCount: number): Plan {
  const g = gridOf(seatCount);
  const rnd = roller(rs);
  const p: Plan = { dur: mash ? 10 : 34, delay: [], cycles: [], blobs: [], sweeps: [], lights: [], legs: [] };
  p.delay = Array.from({ length: g.n }, (_, i) => Math.hypot(tileX(g, i), tileZ(g, i)) * 0.05 + rnd() * 0.06);
  if (m === "drop") {
    let t = 0;
    const list = mash ? [[3.6, 2.6]] : [[5.4, 3], [4.8, 2.8], [4.3, 2.6], [3.8, 2.4]];
    list.forEach(([collect, warn], k) => {
      const seats = [seatCount / 2, seatCount / 3, seatCount / 4, seatCount / 4][mash ? 1 : k];
      p.cycles.push({ t0: t, collect, warn, gone: 2.2, back: 0.9, pads: padsFor(g, rnd, Math.max(1, Math.ceil(seats)), !mash && k === 3), late: !mash && k >= 2 });
      t += collect + warn + 3.1;
    });
    p.dur = t;
  } else if (m === "holes") {
    const count = (seatCount >= 5 ? 4 : 3) + (mash ? 0 : 1);
    for (let k = 0; k < count; k++)
      p.blobs.push({
        ax: g.hw - 1.5,
        az: g.hd - 1.3,
        fx: (0.42 + rnd() * 0.22) * (rnd() < 0.5 ? 1 : -1),
        fz: 0.5 + rnd() * 0.3,
        px: rnd() * 6.283,
        pz: rnd() * 6.283,
        r: 1.5 + rnd() * 0.65,
        at: mash ? 0.4 + k * 0.5 : 0.8 + k * 6.5,
      });
  } else if (m === "gap") {
    let t = 0.7;
    while (t < p.dur - 3.2) {
      const k = mash ? 0.55 : t / p.dur;
      const axis = rnd() < 0.62 ? 0 : 1;
      p.sweeps.push({ axis, dir: rnd() < 0.5 ? 1 : -1, t0: t, speed: 3.9 + k * 2.5 });
      // 후반에는 십자로 두 줄이 겹친다
      if (k > 0.5 && rnd() < 0.5) p.sweeps.push({ axis: axis ? 0 : 1, dir: rnd() < 0.5 ? 1 : -1, t0: t + 0.45, speed: 3.9 + k * 2 });
      t += 2.9 - k * 1.1;
    }
  } else if (m === "freeze") {
    let t = 0;
    while (t < p.dur - 3.4) {
      const yellow = t + (mash ? 1.7 : 2.1) + rnd() * 2.2;
      const red = yellow + 0.6;
      const end = red + 1.6 + rnd() * 0.9;
      p.lights.push({ t0: t, yellow, red, end });
      t = end;
    }
  } else if (m === "path") {
    for (let k = 0; k < 3; k++) {
      const path = trail(g, rnd);
      const dir = k % 2 === 0 ? 1 : -1;
      if (dir < 0) path.reverse();
      p.legs.push({ t0: k * LEG_S, show: SHOW_S, end: (k + 1) * LEG_S - 0.4, dir, path, on: new Set(path) });
    }
    p.dur = 3 * LEG_S;
  }
  return p;
}

const plans = new Map<number, Plan>();
export function planOf(seg: Pick<Seg, "m" | "rs" | "mash">, seatCount: number): Plan {
  const key = ((seg.rs * 8 + MODES.indexOf(seg.m)) * 2 + (seg.mash ? 1 : 0)) * 16 + seatCount;
  let p = plans.get(key);
  if (!p) {
    if (plans.size > 60) plans.clear();
    plans.set(key, (p = build(seg.m, seg.rs, seg.mash, seatCount)));
  }
  return p;
}

/** 구간들을 이어 붙인다 (시작 시각 기준) */
export function layoutSegs(list: { m: ModeId; rs: number }[], mash: boolean, start: number, seatCount: number): Seg[] {
  let t = start;
  return list.map(({ m, rs }) => {
    const seg: Seg = { m, rs, mash, from: t, until: 0 };
    seg.until = t + planOf(seg, seatCount).dur * 1000;
    t = seg.until + SEG_BREAK_MS;
    return seg;
  });
}

/* ── 지금 바닥 ──────────────────────────────────────────────────────── */

/** 바닥을 묻는 데 필요한 것 */
export interface World {
  seatCount: number;
  segs: Seg[];
  opens: Open[];
  /** 라운드가 도는 중인가 (준비 · 결과 때는 바닥이 늘 멀쩡하다) */
  live: boolean;
}

export const segAt = (w: Pick<World, "segs" | "live">, t: number): Seg | null => (w.live ? (w.segs.find((s) => t >= s.from && t < s.until) ?? null) : null);

export const cycleAt = (p: Plan, u: number): Cycle | null => {
  for (let k = p.cycles.length - 1; k >= 0; k--) if (u >= p.cycles[k].t0) return p.cycles[k];
  return null;
};
export const lightAt = (p: Plan, u: number): { color: "green" | "yellow" | "red"; since: number; left: number } => {
  for (const l of p.lights) {
    if (u >= l.end) continue;
    if (u < l.yellow) return { color: "green", since: u - l.t0, left: l.yellow - u };
    if (u < l.red) return { color: "yellow", since: u - l.yellow, left: l.red - u };
    return { color: "red", since: u - l.red, left: l.end - u };
  }
  return { color: "green", since: 9, left: 9 };
};
export const legAt = (p: Plan, u: number): { leg: Leg; k: number } | null => {
  for (let k = p.legs.length - 1; k >= 0; k--) if (u >= p.legs[k].t0) return { leg: p.legs[k], k };
  return null;
};

export function blobAt(b: Blob, u: number): { x: number; z: number; r: number } {
  const v = u + u * u * 0.007;
  const k = Math.max(0, Math.min(1, (u - b.at) / 1.2));
  return { x: Math.cos(v * b.fx + b.px) * b.ax, z: Math.sin(v * b.fz + b.pz) * b.az, r: b.r * k };
}
export const sweepPos = (g: Grid, s: Sweep, u: number) => s.dir * (-(s.axis ? g.hd : g.hw) - 1 + s.speed * (u - s.t0));

/** 씨앗만으로 정해지는 구멍 (u = 구간 시작부터 초) */
export function planGone(m: ModeId, p: Plan, g: Grid, i: number, u: number): boolean {
  if (u < 0 || u >= p.dur) return false;
  if (m === "drop") {
    const c = cycleAt(p, u);
    if (!c || c.pads.has(i)) return false;
    const v = u - c.t0 - c.collect - c.warn;
    return v >= p.delay[i] && v < c.gone + p.delay[i] * 0.4;
  }
  if (m === "holes") {
    const x = tileX(g, i);
    const z = tileZ(g, i);
    return p.blobs.some((b) => {
      const c = blobAt(b, u);
      return c.r > 0.3 && Math.hypot(x - c.x, z - c.z) < c.r;
    });
  }
  if (m === "gap") return p.sweeps.some((s) => u >= s.t0 && Math.abs((s.axis ? tileZ(g, i) : tileX(g, i)) - sweepPos(g, s, u)) < GAP_HALF);
  return false;
}

export function goneAt(w: World, i: number, t: number): boolean {
  if (i < 0) return false;
  for (const o of w.opens) if (o.i === i && t >= o.a && t < o.b) return true;
  const seg = segAt(w, t);
  if (!seg) return false;
  return planGone(seg.m, planOf(seg, w.seatCount), gridOf(w.seatCount), i, (t - seg.from) / 1000);
}

/** 곧 사라질 칸 0..1 (붉게 · 덜컹) */
export function warnAt(w: World, i: number, t: number): number {
  for (const o of w.opens) if (o.i === i && t < o.a && o.a - t < 450) return 1;
  const seg = segAt(w, t);
  if (!seg) return 0;
  const p = planOf(seg, w.seatCount);
  const u = (t - seg.from) / 1000;
  if (seg.m === "drop") {
    const c = cycleAt(p, u);
    if (!c || c.pads.has(i)) return 0;
    const v = u - c.t0 - c.collect;
    return v >= 0 && v < c.warn + p.delay[i] ? Math.min(1, 0.25 + (v / c.warn) * 0.75) : 0;
  }
  const g = gridOf(w.seatCount);
  // 사라지는 순간까지 경고가 끊기지 않게, 앞으로 0.7초 안에 언제 닿는지를 본다
  if (seg.m === "gap") {
    let out = 0;
    for (const s of p.sweeps) {
      const along = s.dir * (s.axis ? tileZ(g, i) : tileX(g, i)) + (s.axis ? g.hd : g.hw) + 1;
      const left = s.t0 + (along - GAP_HALF) / s.speed - u;
      if (left > 0 && left <= 0.7 && u + left < p.dur) out = Math.max(out, 1 - left * 0.6);
    }
    return out;
  }
  if (seg.m === "holes") for (let d = 0.06; d < 0.72; d += 0.07) if (planGone("holes", p, g, i, u + d)) return 1 - d * 0.6;
  return 0;
}

export function isPad(w: World, i: number, t: number): boolean {
  const seg = segAt(w, t);
  if (!seg || seg.m !== "drop") return false;
  const u = (t - seg.from) / 1000;
  const c = cycleAt(planOf(seg, w.seatCount), u);
  return !!c && c.pads.has(i) && (!c.late || u - c.t0 >= c.collect);
}

/** 길 외우기: 0 아무것도 아님 · 1 출발/도착 띠 · 2 지금 보이는 길 */
export function trailAt(w: World, i: number, t: number): 0 | 1 | 2 {
  const seg = segAt(w, t);
  if (!seg || seg.m !== "path") return 0;
  const g = gridOf(w.seatCount);
  if (stripCol(g, i, 1) || stripCol(g, i, -1)) return 1;
  const u = (t - seg.from) / 1000;
  const l = legAt(planOf(seg, w.seatCount), u);
  if (!l) return 0;
  const k = l.leg.path.indexOf(i);
  if (k < 0) return 0;
  const v = u - l.leg.t0;
  // 길이 출발 쪽부터 차례로 켜졌다가 한꺼번에 꺼진다
  return v >= 0.15 + (k / l.leg.path.length) * 1.3 && v < l.leg.show ? 2 : 0;
}

/** 틀린 길인가 */
export function wrongStep(w: World, i: number, t: number): boolean {
  const seg = segAt(w, t);
  if (!seg || seg.m !== "path" || i < 0) return false;
  const g = gridOf(w.seatCount);
  if (stripCol(g, i, 1) || stripCol(g, i, -1)) return false;
  const l = legAt(planOf(seg, w.seatCount), (t - seg.from) / 1000);
  return !!l && !l.leg.on.has(i);
}

/** 지금 갈 수 있는 x 범위 (길이 보이는 동안은 출발 띠를 못 나간다) */
export function boundsAt(w: World, t: number): { lo: number; hi: number } {
  const g = gridOf(w.seatCount);
  const all = { lo: -g.hw, hi: g.hw };
  const first = w.segs[0];
  const seg = segAt(w, t) ?? (first && t < first.from ? first : null);
  if (!seg || seg.m !== "path") return all;
  const u = (t - seg.from) / 1000;
  const p = planOf(seg, w.seatCount);
  const l = legAt(p, Math.max(0, u));
  if (!l || u - l.leg.t0 >= l.leg.show) return all;
  return l.leg.dir > 0 ? { lo: -g.hw, hi: -g.hw + STRIP * CELL } : { lo: g.hw - STRIP * CELL, hi: g.hw };
}

/** 벽에 뜨는 큰 숫자 (0 = 없음) */
export function countAt(w: World, t: number): number {
  const seg = segAt(w, t);
  if (!seg) return 0;
  const u = (t - seg.from) / 1000;
  const p = planOf(seg, w.seatCount);
  if (seg.m === "drop") {
    const c = cycleAt(p, u);
    const v = c ? c.t0 + c.collect + c.warn - u : 0;
    return c && v > 0 && v <= c.warn ? Math.min(3, Math.ceil((v / c.warn) * 3)) : 0;
  }
  if (seg.m === "path") {
    const l = legAt(p, u);
    const v = l ? l.leg.t0 + l.leg.show - u : 0;
    return v > 0 ? Math.ceil(v) : 0;
  }
  return 0;
}
