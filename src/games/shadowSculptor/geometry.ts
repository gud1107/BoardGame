import { seededRng, shuffle } from "@/lib/rng";
import { area2, normalized, silhouetteById, type Pt } from "./shapes";

/**
 * 그림자 조각가 geometry — builds a sculpture whose shadow is a silhouette from
 * exactly the right direction, and measures how well a shadow fits.
 *
 * Light runs along the z axis (screen 1 shows x→right, y→up). A "double"
 * sculpture has a second light along x whose screen shows −z→right, y→up — the
 * back wall and the left wall of a room corner.
 *
 * Pure and dependency-free: the server judges with the same numbers the
 * player's device shows. Coordinates are integers in 1/1000 so a view sent as
 * JSON is bit-for-bit what the server measures.
 */

/** x, y, z, w — unit length */
export type Quat = [number, number, number, number];
export type V3 = [number, number, number];

// ───────────────────────── quaternions ─────────────────────────

export const IDENTITY: Quat = [0, 0, 0, 1];

export function qMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}
export const qInv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export function qNorm(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
/** rotation by `deg` about `axis` */
export function qAxis(axis: V3, deg: number): Quat {
  const l = Math.hypot(...axis) || 1;
  const h = (deg * Math.PI) / 360;
  const s = Math.sin(h) / l;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
}
/** degrees between two orientations */
export function qAngle(a: Quat, b: Quat): number {
  const d = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
  return (2 * Math.acos(d) * 180) / Math.PI;
}
/** 4 decimals — what travels over the wire */
export const qRound = (q: Quat): Quat => q.map((v) => Math.round(v * 1e4) / 1e4) as Quat;

function rotate(q: Quat, x: number, y: number, z: number): V3 {
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx];
}

export function randomAxis(rnd: () => number): V3 {
  const z = rnd() * 2 - 1;
  const t = rnd() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(t), r * Math.sin(t), z];
}

// ───────────────────────── sculptures ─────────────────────────

/** one = one sculpture; double = one sculpture, two lights; pair = two sculptures, one shadow */
export type Kind = "one" | "double" | "pair";

export interface PuzzleSpec {
  kind: Kind;
  /** silhouette id per screen */
  shapes: string[];
  seed: number;
  /** how many pieces to cut the silhouette into (one / pair) */
  pieces: number;
  /** pieces narrow away from the light, so their sides no longer give its direction away */
  taper: boolean;
  /** how far (degrees) each sculpture starts from the answer */
  from: number;
  to: number;
  /** start turned only sideways / up-down — no roll needed */
  easyAxis: boolean;
}

/**
 * A convex solid between two rings of `n` points each. `p` = first ring then
 * second ring as x,y,z in 1/1000. `m` picks the material.
 */
export interface Part {
  p: number[];
  m: number;
}
export interface Sculpt {
  parts: Part[];
  /** where its centre sits on the screen (units) */
  at: [number, number];
}
export interface Built {
  kind: Kind;
  shapes: string[];
  sculpts: Sculpt[];
  start: Quat[];
  /** fit (0..1) that counts as solved — see `lockFor` */
  lock: number;
}
export interface BuiltFull extends Built {
  answer: Quat[];
  /** 💡 a pose close to the answer, never the answer itself */
  hint: Quat[];
}

/** how far (degrees) a 💡 hint pose is from the answer */
export const HINT_OFF_DEG = 28;
const DEPTH = 0.8;

type Rnd = () => number;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function centroid(poly: readonly Pt[]): Pt {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p[0];
    y += p[1];
  }
  return [x / poly.length, y / poly.length];
}

/** Cut a convex polygon by the line through `c` with normal `n`. */
function split(poly: readonly Pt[], c: Pt, n: Pt): [Pt[], Pt[]] {
  const side = (p: Pt) => (p[0] - c[0]) * n[0] + (p[1] - c[1]) * n[1];
  const a: Pt[] = [];
  const b: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const sp = side(p);
    const sq = side(q);
    if (sp >= 0) a.push(p);
    if (sp <= 0) b.push(p);
    if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) {
      const t = sp / (sp - sq);
      const m: Pt = [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
      a.push(m);
      b.push(m);
    }
  }
  return [a, b];
}

/** Keep cutting the biggest piece until there are `count`. */
function cutUp(polys: Pt[][], count: number, rnd: Rnd): Pt[][] {
  const out = polys.map((p) => [...p]);
  for (let guard = 0; out.length < count && guard < 200; guard++) {
    let big = 0;
    for (let i = 1; i < out.length; i++) if (Math.abs(area2(out[i])) > Math.abs(area2(out[big]))) big = i;
    const t = rnd() * Math.PI;
    const [a, b] = split(out[big], centroid(out[big]), [Math.cos(t), Math.sin(t)]);
    if (a.length < 3 || b.length < 3) continue;
    out.splice(big, 1, a, b);
  }
  return out;
}

function inside(poly: readonly Pt[], x: number, y: number): boolean {
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) return false;
  }
  return true;
}

interface Raw {
  ring: V3[];
  ring2: V3[];
  m: number;
}

const ROD_R = 0.036;
const HEX = Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3) * ROD_R, Math.sin((i * Math.PI) / 3) * ROD_R] as const);

/**
 * Give every flat piece its own depth, then tie touching pieces together with
 * thin rods that run along the light — so they never show in the solved shadow.
 */
function extrude(pieces: Pt[][], taper: boolean, rnd: Rnd): Raw[] {
  const raws: Raw[] = [];
  const order = shuffle(pieces.map((_, i) => i), rnd);
  // spread the depths evenly over the order, so neighbours rarely share a layer
  const mid = pieces.map(() => 0);
  order.forEach((i, k) => {
    mid[i] = lerp(-DEPTH, DEPTH, pieces.length > 1 ? k / (pieces.length - 1) : 0.5) + (rnd() - 0.5) * 0.12;
  });
  pieces.forEach((poly, i) => {
    const half = 0.07 + rnd() * 0.13;
    const z0 = mid[i] - half;
    const z1 = mid[i] + half;
    const c = centroid(poly);
    const k = taper ? 0.45 + rnd() * 0.35 : 1;
    const flip = rnd() < 0.5;
    const wide = poly.map(([x, y]) => [x, y, flip ? z0 : z1] as V3);
    const small = poly.map(([x, y]) => [lerp(c[0], x, k), lerp(c[1], y, k), flip ? z1 : z0] as V3);
    // first ring is always the one nearer −z
    raws.push(flip ? { ring: wide, ring2: small, m: i % 5 } : { ring: small, ring2: wide, m: i % 5 });
  });
  // rods
  const group = pieces.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  const spots: Pt[] = [];
  for (let gx = -23; gx <= 23; gx++) for (let gy = -23; gy <= 23; gy++) spots.push([gx * 0.043, gy * 0.043]);
  for (const [x, y] of shuffle(spots, rnd)) {
    const touch = new Set<number>();
    let ok = true;
    for (const [hx, hy] of HEX) {
      let hit = false;
      for (let i = 0; i < pieces.length; i++) {
        if (inside(pieces[i], x + hx, y + hy)) {
          hit = true;
          touch.add(i);
        }
      }
      if (!hit) {
        ok = false;
        break;
      }
    }
    if (!ok || touch.size < 2) continue;
    const ids = [...touch];
    if (ids.every((i) => root(i) === root(ids[0]))) continue;
    for (const i of ids) group[root(i)] = root(ids[0]);
    const z0 = Math.min(...ids.map((i) => mid[i]));
    const z1 = Math.max(...ids.map((i) => mid[i]));
    raws.push({ ring: HEX.map(([hx, hy]) => [x + hx, y + hy, z0]), ring2: HEX.map(([hx, hy]) => [x + hx, y + hy, z1]), m: 5 });
  }
  return raws;
}

/** Where the union of convex pieces covers the horizontal line at `y`. */
export function rowIntervals(polys: readonly (readonly Pt[])[], y: number): [number, number][] {
  const spans: [number, number][] = [];
  for (const poly of polys) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      if ((ay <= y && by >= y) || (by <= y && ay >= y)) {
        const x = ay === by ? ax : ax + ((bx - ax) * (y - ay)) / (by - ay);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
        if (ay === by) hi = Math.max(hi, bx);
      }
    }
    if (hi > lo) spans.push([lo, hi]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1] + 0.01) last[1] = Math.max(last[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
}

const BANDS = 20;

/** Bottom and top x-range of every chunk of the silhouette inside one band. */
function bandChunks(polys: readonly (readonly Pt[])[], yb: number, yt: number): [number, number, number, number][] {
  let lo = rowIntervals(polys, yb + 0.004);
  let hi = rowIntervals(polys, yt - 0.004);
  if (lo.length !== hi.length || !lo.length) {
    const mid = rowIntervals(polys, (yb + yt) / 2);
    lo = mid;
    hi = mid;
  }
  const out: [number, number, number, number][] = [];
  lo.forEach(([a0, a1], i) => {
    const [b0, b1] = hi[i];
    const n = Math.max(1, Math.min(3, Math.round(Math.max(a1 - a0, b1 - b0) / 0.6)));
    for (let k = 0; k < n; k++) out.push([lerp(a0, a1, k / n), lerp(a0, a1, (k + 1) / n), lerp(b0, b1, k / n), lerp(b0, b1, (k + 1) / n)]);
  });
  return out;
}

/** One solid, two silhouettes: every chunk of A's row is paired with some chunk of B's row. */
function carveDouble(a: Pt[][], b: Pt[][], rnd: Rnd): Raw[] {
  const raws: Raw[] = [];
  let permA: number[] = [];
  let permB: number[] = [];
  const order = (n: number) => shuffle(Array.from({ length: n }, (_, i) => i), rnd);
  for (let r = 0; r < BANDS; r++) {
    const yb = -1 + (2 * r) / BANDS;
    const yt = -1 + (2 * (r + 1)) / BANDS;
    const ca = bandChunks(a, yb, yt);
    const cb = bandChunks(b, yb, yt);
    if (!ca.length || !cb.length) continue;
    // keep the same pairing for a few rows, so it reads as blocks and not confetti
    if (permA.length !== ca.length || r % 4 === 0) permA = order(ca.length);
    if (permB.length !== cb.length || r % 4 === 0) permB = order(cb.length);
    for (let i = 0; i < Math.max(ca.length, cb.length); i++) {
      const [x0, x1, x2, x3] = ca[permA[i % ca.length]];
      // screen 2 shows −z to the right
      const [w0, w1, w2, w3] = cb[permB[i % cb.length]];
      raws.push({
        ring: [
          [x0, yb, -w0],
          [x1, yb, -w0],
          [x1, yb, -w1],
          [x0, yb, -w1],
        ],
        ring2: [
          [x2, yt, -w2],
          [x3, yt, -w2],
          [x3, yt, -w3],
          [x2, yt, -w3],
        ],
        m: (Math.floor(r / 4) + i) % 5,
      });
    }
  }
  return raws;
}

/** Silhouettes that fill the full height — the ones a double sculpture can use. */
export function isTall(id: string): boolean {
  const polys = normalized(silhouetteById(id)).map((p) => p.poly);
  const ys = polys.flat().map((p) => p[1]);
  if (Math.max(...ys) - Math.min(...ys) < 1.99) return false;
  for (let r = 0; r < BANDS; r++) if (!rowIntervals(polys, -1 + (2 * (r + 0.5)) / BANDS).length) return false;
  return true;
}

function bake(raws: Raw[], cx: number, cy: number, base: Quat): Part[] {
  return raws.map((r) => ({
    m: r.m,
    p: [...r.ring, ...r.ring2].flatMap(([x, y, z]) => rotate(base, x - cx, y - cy, z).map((v) => Math.round(v * 1000))),
  }));
}

/** a pose this many degrees off the answer still counts */
export const LOCK_DEG = 9;

/**
 * Thin shapes lose their overlap much faster than round ones, so a fixed
 * percentage would make a crane far harder to finish than a mushroom. Measure
 * the fit about 9° off in every direction instead: every shape then forgives
 * the same slip of the hand.
 */
function lockFor(b: BuiltFull): number {
  let sum = 0;
  let n = 0;
  for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]) {
    for (const dir of [1, -1]) {
      sum += matchOf(b, b.answer.map((q) => qMul(qAxis(ax, LOCK_DEG * dir), q)));
      n++;
    }
  }
  return Math.round(Math.max(0.6, Math.min(0.82, sum / n)) * 1000) / 1000;
}

function build(spec: PuzzleSpec): BuiltFull {
  const rnd = seededRng(spec.seed);
  const polysOf = (id: string) => normalized(silhouetteById(id)).map((p) => [...p.poly]);
  const groups: { raws: Raw[]; at: Pt }[] = [];
  if (spec.kind === "double") {
    groups.push({ raws: carveDouble(polysOf(spec.shapes[0]), polysOf(spec.shapes[1]), rnd), at: [0, 0] });
  } else {
    const pieces = cutUp(polysOf(spec.shapes[0]), spec.pieces, rnd);
    if (spec.kind === "one") {
      groups.push({ raws: extrude(pieces, spec.taper, rnd), at: [0, 0] });
    } else {
      // split into two sculptures of about equal area across a slanted line
      const t = (rnd() - 0.5) * 1.1 + (rnd() < 0.5 ? 0 : Math.PI / 2);
      const key = pieces.map((p) => {
        const c = centroid(p);
        return { p, k: c[0] * Math.cos(t) + c[1] * Math.sin(t), a: Math.abs(area2(p)) };
      });
      key.sort((a, b) => a.k - b.k);
      const total = key.reduce((n, x) => n + x.a, 0);
      let sum = 0;
      const first: Pt[][] = [];
      const second: Pt[][] = [];
      for (const x of key) {
        (sum + x.a / 2 < total / 2 ? first : second).push(x.p);
        sum += x.a;
      }
      for (const g of [first, second]) {
        const all = g.flat();
        const xs = all.map((p) => p[0]);
        const ys = all.map((p) => p[1]);
        const at: Pt = [Math.round(((Math.min(...xs) + Math.max(...xs)) / 2) * 1000) / 1000, Math.round(((Math.min(...ys) + Math.max(...ys)) / 2) * 1000) / 1000];
        groups.push({ raws: extrude(g, spec.taper, rnd), at });
      }
    }
  }
  const answer: Quat[] = [];
  const start: Quat[] = [];
  const hint: Quat[] = [];
  const sculpts = groups.map(({ raws, at }) => {
    // the parts are stored already turned by a secret `base`, so the data never shows which way is right
    const base = qAxis(randomAxis(rnd), 60 + rnd() * 240);
    const ans = qRound(qInv(base));
    answer.push(ans);
    const t = rnd() * Math.PI * 2;
    const axis: V3 = spec.easyAxis ? [Math.cos(t), Math.sin(t), 0] : randomAxis(rnd);
    start.push(qRound(qNorm(qMul(qAxis(axis, lerp(spec.from, spec.to, rnd())), ans))));
    hint.push(qRound(qNorm(qMul(qAxis(randomAxis(rnd), HINT_OFF_DEG), ans))));
    return { parts: bake(raws, at[0], at[1], base), at: [at[0], at[1]] as [number, number] };
  });
  const out = { kind: spec.kind, shapes: spec.shapes, sculpts, start, answer, hint, lock: 1 };
  out.lock = lockFor(out);
  return out;
}

const cache = new Map<string, BuiltFull>();
/** Build (or reuse) the sculpture of a spec. */
export function buildPuzzle(spec: PuzzleSpec): BuiltFull {
  const key = JSON.stringify(spec);
  let b = cache.get(key);
  if (!b) {
    b = build(spec);
    if (cache.size > 24) cache.delete(cache.keys().next().value!);
    cache.set(key, b);
  }
  return b;
}

// ───────────────────────── shadows ─────────────────────────

/** half-width of the measured area, in silhouette units */
export const RANGE = 1.9;
export const GRID = 60;
const CELL = (RANGE * 2) / GRID;

/** Fill the convex hull of `n` points (xs, ys) into the mask. */
function fillHull(mask: Uint8Array, pts: { x: number; y: number }[]) {
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  const hull: { x: number; y: number }[] = [];
  const turn = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  for (const p of pts) {
    while (hull.length >= 2 && turn(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
    hull.push(p);
  }
  const lower = hull.length + 1;
  for (let i = pts.length - 2; i >= 0; i--) {
    const p = pts[i];
    while (hull.length >= lower && turn(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
    hull.push(p);
  }
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of hull) {
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  const r0 = Math.max(0, Math.ceil((y0 + RANGE) / CELL - 0.5));
  const r1 = Math.min(GRID - 1, Math.floor((y1 + RANGE) / CELL - 0.5));
  for (let r = r0; r <= r1; r++) {
    const y = (r + 0.5) * CELL - RANGE;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i + 1 < hull.length; i++) {
      const a = hull[i];
      const b = hull[i + 1];
      if ((a.y <= y && b.y >= y) || (b.y <= y && a.y >= y)) {
        const x = a.y === b.y ? a.x : a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
        if (x < lo) lo = x;
        if (x > hi) hi = x;
        if (a.y === b.y) {
          if (b.x < lo) lo = b.x;
          if (b.x > hi) hi = b.x;
        }
      }
    }
    const c0 = Math.max(0, Math.ceil((lo + RANGE) / CELL - 0.5));
    const c1 = Math.min(GRID - 1, Math.floor((hi + RANGE) / CELL - 0.5));
    for (let c = c0; c <= c1; c++) mask[r * GRID + c] = 1;
  }
}

export const screenCount = (kind: Kind) => (kind === "double" ? 2 : 1);

const targets = new Map<string, Uint8Array>();
/** The wanted shadow of a silhouette. */
export function targetMask(shape: string): Uint8Array {
  let m = targets.get(shape);
  if (!m) {
    m = new Uint8Array(GRID * GRID);
    for (const { poly } of normalized(silhouetteById(shape))) fillHull(m, poly.map(([x, y]) => ({ x, y })));
    targets.set(shape, m);
  }
  return m;
}

/** The shadow the sculptures throw on `screen` at these orientations. */
export function shadowMask(b: Pick<Built, "sculpts">, quats: readonly Quat[], screen: number): Uint8Array {
  const mask = new Uint8Array(GRID * GRID);
  b.sculpts.forEach((s, i) => {
    const q = quats[i];
    for (const part of s.parts) {
      const pts: { x: number; y: number }[] = [];
      for (let k = 0; k < part.p.length; k += 3) {
        const [x, y, z] = rotate(q, part.p[k] / 1000, part.p[k + 1] / 1000, part.p[k + 2] / 1000);
        pts.push(screen === 0 ? { x: x + s.at[0], y: y + s.at[1] } : { x: -z, y });
      }
      fillHull(mask, pts);
    }
  });
  return mask;
}

function overlap(a: Uint8Array, b: Uint8Array): number {
  let both = 0;
  let any = 0;
  for (let i = 0; i < a.length; i++) {
    both += a[i] & b[i];
    any += a[i] | b[i];
  }
  return any ? both / any : 0;
}

/** 0..1 — shared area ÷ total area of shadow and outline; with two screens, the worse one. */
export function matchOf(b: Pick<Built, "kind" | "shapes" | "sculpts">, quats: readonly Quat[]): number {
  let worst = 1;
  for (let s = 0; s < screenCount(b.kind); s++) worst = Math.min(worst, overlap(shadowMask(b, quats, s), targetMask(b.shapes[s])));
  return worst;
}

/** Nudge every sculpture to the best nearby fit (used once a shadow has locked). */
export function refine(b: Pick<Built, "kind" | "shapes" | "sculpts">, quats: readonly Quat[]): Quat[] {
  let best = quats.map((q) => [...q] as Quat);
  let score = matchOf(b, best);
  const axes: V3[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (const step of [6, 3, 1.5, 0.75]) {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < best.length; i++) {
        for (const ax of axes) {
          for (const dir of [1, -1]) {
            const next = best.map((q, k) => (k === i ? qNorm(qMul(qAxis(ax, step * dir), q)) : q));
            const m = matchOf(b, next);
            if (m > score) {
              score = m;
              best = next;
            }
          }
        }
      }
    }
  }
  return best.map(qRound);
}
