import { BASE_AREA, BLADE_H, CLOSE_GAP, GRAZE, MUK_D, MUK_W, type Cut } from "./data";

/**
 * 묵 모양과 칼질의 기하. 묵은 위에서 본 볼록 다각형([x0,z0,x1,z1,…], 무게중심이 원점)이고,
 * 칼은 직선이라 잘린 뒤에도 볼록 다각형이다 — 3D 모양·판정·남은 %가 모두 이 하나에서 나온다.
 */
export type Poly = number[];

export const FULL_POLY: Poly = [-MUK_W / 2, -MUK_D / 2, MUK_W / 2, -MUK_D / 2, MUK_W / 2, MUK_D / 2, -MUK_W / 2, MUK_D / 2];

export function area(p: Poly): number {
  let s = 0;
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    s += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return Math.abs(s) / 2;
}

export const pctOf = (p: Poly) => (area(p) / BASE_AREA) * 100;

export function centroid(p: Poly): { x: number; z: number } {
  let s = 0;
  let x = 0;
  let z = 0;
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    const c = p[i] * p[j + 1] - p[j] * p[i + 1];
    s += c;
    x += (p[i] + p[j]) * c;
    z += (p[i + 1] + p[j + 1]) * c;
  }
  return Math.abs(s) < 1e-9 ? { x: p[0] ?? 0, z: p[1] ?? 0 } : { x: x / (3 * s), z: z / (3 * s) };
}

export function extentX(p: Poly): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    lo = Math.min(lo, p[i]);
    hi = Math.max(hi, p[i]);
  }
  return [lo, hi];
}

const shift = (p: Poly, dx: number, dz: number): Poly => p.map((v, i) => v + (i % 2 ? dz : dx));

/** nx·x + nz·z ≤ c 인 쪽만 남긴다 */
function clip(p: Poly, nx: number, nz: number, c: number): Poly {
  const out: Poly = [];
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    const da = nx * p[i] + nz * p[i + 1] - c;
    const db = nx * p[j] + nz * p[j + 1] - c;
    if (da <= 0) out.push(p[i], p[i + 1]);
    if (da < 0 !== db < 0 && da !== db) {
      const k = da / (da - db);
      out.push(p[i] + (p[j] - p[i]) * k, p[i + 1] + (p[j + 1] - p[i + 1]) * k);
    }
  }
  return out;
}

export interface CutResult {
  /** 남은 쪽 (무게중심 원점) 과 그만큼 옮겨진 몸 중심 */
  poly: Poly;
  dx: number;
  /** 잘려 나간 조각 (원래 몸 중심 기준) · 밀려나는 방향 */
  piece: Poly;
  side: number;
  /** 잃은 양 (%p) */
  lost: number;
}

/** 칼선에서 본 묵: 부호 있는 거리의 범위. 선분이 묵 옆을 비켜 가면 null */
function span(p: Poly, x: number, c: Cut): { lo: number; hi: number; nx: number; nz: number; d: number } | null {
  const ux = Math.sin(c.a);
  const uz = -Math.cos(c.a);
  const nx = -uz;
  const nz = ux;
  const ox = c.x - x;
  let lo = Infinity;
  let hi = -Infinity;
  let al = Infinity;
  let ah = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    const px = p[i] - ox;
    const pz = p[i + 1] - c.z;
    const n = px * nx + pz * nz;
    const a = px * ux + pz * uz;
    lo = Math.min(lo, n);
    hi = Math.max(hi, n);
    al = Math.min(al, a);
    ah = Math.max(ah, a);
  }
  if (ah < -c.half || al > c.half) return null;
  return { lo, hi, nx, nz, d: ox * nx + c.z * nz };
}

/** 칼선까지 남은 틈 (0 이하면 베임). 선분 밖이면 Infinity */
export function gapTo(p: Poly, x: number, c: Cut): number {
  const s = span(p, x, c);
  if (!s) return Infinity;
  if (s.lo > 0) return s.lo - BLADE_H;
  if (s.hi < 0) return -s.hi - BLADE_H;
  return -Math.min(-s.lo, s.hi) - BLADE_H;
}

export const isClose = (gap: number) => gap > -GRAZE && gap < CLOSE_GAP;

/** x에 있는 묵 p를 칼 c로 벤다. 안 베이면 null. 큰 쪽이 남는다 */
export function cutPoly(p: Poly, x: number, c: Cut): CutResult | null {
  const s = span(p, x, c);
  if (!s) return null;
  // 살짝 스친 건 봐준다: 선이 가장자리에서 GRAZE보다 깊이 들어와야 벤 것
  if (-s.lo + BLADE_H <= GRAZE || s.hi + BLADE_H <= GRAZE) return null;
  const left = clip(p, s.nx, s.nz, s.d - BLADE_H);
  const right = clip(p, -s.nx, -s.nz, -(s.d + BLADE_H));
  const al = left.length >= 6 ? area(left) : 0;
  const ar = right.length >= 6 ? area(right) : 0;
  const keepLeft = al >= ar;
  const keep = keepLeft ? left : right;
  const piece = keepLeft ? right : left;
  const before = pctOf(p);
  if (keep.length < 6) return { poly: [], dx: 0, piece: p, side: 1, lost: before };
  const g = centroid(keep);
  const poly = tidy(shift(keep, -g.x, -g.z));
  return { poly, dx: g.x, piece: piece.length >= 6 ? piece : [], side: (keepLeft ? 1 : -1) * (s.nx >= 0 ? 1 : -1), lost: Math.max(0, before - pctOf(poly)) };
}

/** 거의 겹친 꼭짓점을 합친다 (칼질이 쌓여도 점이 늘어나지 않게) */
function tidy(p: Poly): Poly {
  const out: Poly = [];
  for (let i = 0; i < p.length; i += 2) {
    const n = out.length;
    if (n && Math.hypot(p[i] - out[n - 2], p[i + 1] - out[n - 1]) < 0.012) continue;
    out.push(p[i], p[i + 1]);
  }
  if (out.length > 6 && Math.hypot(out[0] - out[out.length - 2], out[1] - out[out.length - 1]) < 0.012) out.length -= 2;
  return out;
}

/** 도토리: 모양은 그대로, 넓이만 gain%p 만큼 자란다 (100%까지 · 원래 폭보다 넓어지지 않게) */
export function grow(p: Poly, gain: number): Poly {
  const now = pctOf(p);
  if (now <= 0) return p;
  const want = Math.min(100, now + gain);
  let k = Math.sqrt(want / now);
  let w = 0;
  let d = 0;
  const [lo, hi] = extentX(p);
  w = hi - lo;
  for (let i = 1; i < p.length; i += 2) d = Math.max(d, Math.abs(p[i]) * 2);
  if (w * k <= MUK_W * 1.08 && d * k <= MUK_D * 1.25) return p.map((v) => v * k);
  // 한쪽이 이미 꽉 찼으면 남은 쪽으로만 자란다
  const kx = Math.min(want / now, Math.max(1, (MUK_W * 1.08) / w));
  k = Math.min(want / now / kx, Math.max(1, (MUK_D * 1.25) / Math.max(0.01, d)));
  return p.map((v, i) => v * (i % 2 ? k : kx));
}
