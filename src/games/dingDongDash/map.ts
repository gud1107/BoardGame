import { BODY_R } from "./data";

/**
 * 벨튀 대작전 동네 네 곳. 벨을 누를 집(TARGET)은 늘 같은 자리, 둘레의 집·담·울타리만 다르다.
 * 벽은 모두 축에 나란한 상자. `fence`는 「담치기」 증강이 넘을 수 있다.
 */
export const HW = 22;
export const HL = 16;
export const CELL = 0.5;
export const COLS = (HW * 2) / CELL;
export const ROWS = (HL * 2) / CELL;

export type BoxKind = "target" | "house" | "wall" | "fence" | "car" | "tree" | "pond";
/** 가운데 (x, z), 반너비 w · 반깊이 d, 높이 h */
export interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  kind: BoxKind;
}
export interface Spot {
  x: number;
  z: number;
}

/** 문 앞 · 벨 */
export const TARGET: Box = { x: 0, z: -7, w: 4.5, d: 3, h: 3, kind: "target" };
export const DOOR: Spot = { x: 0, z: TARGET.z + TARGET.d };
export const DOORSTEP: Spot = { x: 0, z: DOOR.z + 0.65 };

type Row = [kind: Exclude<BoxKind, "target">, x: number, z: number, w: number, d: number];
const H: Record<BoxKind, number> = { target: 3, house: 2.7, wall: 1.9, fence: 0.95, car: 1.3, tree: 2.6, pond: 0.25 };

interface Layout {
  rows: Row[];
  hides: [Spot, Spot, Spot];
  bins: Spot[];
}
const at = (x: number, z: number): Spot => ({ x, z });
const both = (k: Row[0], x: number, z: number, w: number, d: number): Row[] => [
  [k, x, z, w, d],
  [k, -x, z, w, d],
];

const LAYOUTS: Layout[] = [
  // 할머니네 골목: 고리가 많은 옛 동네
  {
    rows: [
      ...both("house", 14, -9, 3.4, 2.8),
      ...both("house", 14.5, 1, 3, 3),
      ...both("house", 8, 10.6, 3.4, 2.2),
      ...both("fence", 7.5, -8, 2.95, 0.14),
      ...both("tree", 19.2, 7.5, 0.6, 0.6),
      ["car", -6.4, 4.2, 1.9, 0.85],
      ["tree", 6.6, 3.6, 0.6, 0.6],
      ["wall", 0, 8, 2, 0.25],
    ],
    hides: [at(-19.8, -13.8), at(19.8, -13.8), at(0, 14)],
    bins: [at(-9.9, 1.5), at(9.9, 1.5), at(-3.6, 9.2), at(3.6, 9.2), at(-18.4, -4), at(18.4, -4), at(0, -11.4)],
  },
  // 원룸촌: 작은 건물이 촘촘하다
  {
    rows: [
      ...both("house", 12.8, -9.5, 2.6, 2.4),
      ...both("house", 17.2, -1.8, 1.9, 2.4),
      ...both("house", 10.6, 2.8, 2.2, 2.2),
      ...both("house", 14.6, 9.6, 2.6, 1.9),
      ...both("house", 5.8, 9.8, 2.2, 2),
      ...both("wall", 7.6, -12.6, 0.25, 1.6),
      ["car", 0, 5.6, 1.9, 0.85],
      ...both("fence", 10.2, 7.2, 2.1, 0.14),
    ],
    hides: [at(-19.8, 13.8), at(19.8, 13.8), at(0, -13.8)],
    bins: [at(-7.4, 1.4), at(7.4, 1.4), at(-14, 5.4), at(14, 5.4), at(-8.8, -7.4), at(8.8, -7.4), at(0, 8.4)],
  },
  // 전원주택: 울타리와 나무, 연못
  {
    rows: [
      ...both("house", 14.8, -10, 3.2, 2.4),
      ...both("house", 15.4, 8.6, 3, 2.8),
      ...both("fence", 11.2, -2.6, 3.6, 0.14),
      ...both("fence", 8.4, 5.4, 0.14, 3.6),
      ["pond", 0, 9, 3.4, 1.7],
      ...both("tree", 5.4, 4.6, 0.6, 0.6),
      ...both("tree", 11.6, 2.2, 0.6, 0.6),
      ...both("tree", 18.6, 1.6, 0.6, 0.6),
      ...both("wall", 8.6, -11, 0.25, 2),
    ],
    hides: [at(-20, -1.6), at(20, -1.6), at(0, 13.8)],
    bins: [at(-6.4, -1.4), at(6.4, -1.4), at(-10.8, 9.4), at(10.8, 9.4), at(-15, 4.4), at(15, 4.4), at(0, -11.4)],
  },
  // 태권도장: 긴 담이 길을 가른다
  {
    rows: [
      ...both("house", 12.4, -10, 2.8, 2.6),
      ...both("wall", 11.8, -3.2, 3.6, 0.25),
      ...both("wall", 18.8, -7, 0.25, 2.4),
      ...both("house", 15, 5, 3, 2.4),
      ...both("wall", 7.4, 5.2, 0.25, 3),
      ...both("house", 7, 12, 3, 1.5),
      ["wall", 0, 7.6, 3, 0.25],
      ...both("fence", 11, 9, 1.6, 0.14),
      ["car", 0, 11.2, 1.9, 0.85],
    ],
    hides: [at(-20, -13.8), at(20, -13.8), at(0, 14)],
    bins: [at(-6.2, -1.6), at(6.2, -1.6), at(-9.6, 1.4), at(9.6, 1.4), at(-4.4, 8.6), at(4.4, 8.6), at(0, -11.4)],
  },
];

export interface Arena {
  id: number;
  boxes: Box[];
  hides: [Spot, Spot, Spot];
  bins: Spot[];
  /** 몸이 설 수 있는 칸 · 담치기로 설 수 있는 칸 */
  walk: Uint8Array;
  hop: Uint8Array;
}

export const cellOf = (x: number, z: number) => {
  const i = Math.max(0, Math.min(COLS - 1, Math.floor((x + HW) / CELL)));
  const j = Math.max(0, Math.min(ROWS - 1, Math.floor((z + HL) / CELL)));
  return j * COLS + i;
};
export const cellX = (k: number) => ((k % COLS) + 0.5) * CELL - HW;
export const cellZ = (k: number) => (Math.floor(k / COLS) + 0.5) * CELL - HL;

function mask(boxes: Box[]): Uint8Array {
  const out = new Uint8Array(COLS * ROWS);
  const r = BODY_R + 0.04;
  for (let k = 0; k < out.length; k++) {
    const x = cellX(k);
    const z = cellZ(k);
    if (Math.abs(x) > HW - r || Math.abs(z) > HL - r) continue;
    if (boxes.some((b) => Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w), Math.max(0, Math.abs(z - b.z) - b.d)) < r)) continue;
    out[k] = 1;
  }
  return out;
}

const cache: (Arena | undefined)[] = [];
export function arenaOf(id: number): Arena {
  const n = ((Math.floor(id) % LAYOUTS.length) + LAYOUTS.length) % LAYOUTS.length;
  const hit = cache[n];
  if (hit) return hit;
  const L = LAYOUTS[n];
  const boxes: Box[] = [TARGET, ...L.rows.map(([kind, x, z, w, d]): Box => ({ kind, x, z, w, d, h: H[kind] }))];
  return (cache[n] = { id: n, boxes, hides: L.hides, bins: L.bins, walk: mask(boxes), hop: mask(boxes.filter((b) => b.kind !== "fence")) });
}

/** 원을 벽 밖으로 민다. `hop`이면 울타리는 넘어간다 */
export function pushOut(a: Arena, p: Spot, hop = false, r = BODY_R) {
  for (const b of a.boxes) {
    if (hop && b.kind === "fence") continue;
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    const ox = b.w + r - Math.abs(dx);
    const oz = b.d + r - Math.abs(dz);
    if (ox <= 0 || oz <= 0) continue;
    const cx = Math.max(-b.w, Math.min(b.w, dx));
    const cz = Math.max(-b.d, Math.min(b.d, dz));
    const ex = dx - cx;
    const ez = dz - cz;
    const d = Math.hypot(ex, ez);
    if (d > r) continue;
    if (d > 1e-6) {
      p.x = b.x + cx + (ex / d) * r;
      p.z = b.z + cz + (ez / d) * r;
    } else if (ox < oz) p.x = b.x + Math.sign(dx || 1) * (b.w + r);
    else p.z = b.z + Math.sign(dz || 1) * (b.d + r);
  }
  p.x = Math.max(-HW + r, Math.min(HW - r, p.x));
  p.z = Math.max(-HL + r, Math.min(HL - r, p.z));
}

/** 울타리 위인가 (훌쩍 뛰는 모습) */
export const onFence = (a: Arena, x: number, z: number) => a.boxes.some((b) => b.kind === "fence" && Math.abs(x - b.x) < b.w + 0.5 && Math.abs(z - b.z) < b.d + 0.6);

/** 두 점 사이가 벽에 막혀 안 보이나 (울타리·연못 너머는 보인다) */
export function blocked(a: Arena, x0: number, z0: number, x1: number, z1: number): boolean {
  for (const b of a.boxes) {
    if (b.h < 1.2) continue;
    let t0 = 0;
    let t1 = 1;
    let out = false;
    for (const [o, d, c, h] of [
      [x0, x1 - x0, b.x, b.w],
      [z0, z1 - z0, b.z, b.d],
    ]) {
      if (Math.abs(d) < 1e-9) {
        if (Math.abs(o - c) > h) out = true;
        continue;
      }
      const u = (c - h - o) / d;
      const v = (c + h - o) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (!out && t0 <= t1) return true;
  }
  return false;
}

/* ── 길 찾기 (봇·멍멍이) ─────────────────────────────────────────────── */

export const FAR = 30_000;
const STEPS: [number, number, number][] = [
  [1, 0, 10],
  [-1, 0, 10],
  [0, 1, 10],
  [0, -1, 10],
  [1, 1, 14],
  [1, -1, 14],
  [-1, 1, 14],
  [-1, -1, 14],
];

/** 가장 가까운 설 수 있는 칸 */
export function openCell(walk: Uint8Array, x: number, z: number): number {
  const k = cellOf(x, z);
  if (walk[k]) return k;
  let best = k;
  let bd = Infinity;
  const i0 = k % COLS;
  const j0 = Math.floor(k / COLS);
  for (let r = 1; r < 6 && bd === Infinity; r++)
    for (let j = Math.max(0, j0 - r); j <= Math.min(ROWS - 1, j0 + r); j++)
      for (let i = Math.max(0, i0 - r); i <= Math.min(COLS - 1, i0 + r); i++) {
        const c = j * COLS + i;
        if (!walk[c]) continue;
        const d = Math.hypot(cellX(c) - x, cellZ(c) - z);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
  return best;
}

/** (x, z)에서 모든 칸까지의 길이 (칸 하나 = 10). 벽 모서리는 대각선으로 못 지나간다 */
export function distField(walk: Uint8Array, x: number, z: number): Int16Array {
  const D = new Int16Array(COLS * ROWS).fill(FAR);
  const start = openCell(walk, x, z);
  const buckets: number[][] = Array.from({ length: 15 }, () => []);
  D[start] = 0;
  buckets[0].push(start);
  let left = 1;
  for (let d = 0; left > 0; d++) {
    const b = buckets[d % 15];
    while (b.length) {
      const k = b.pop()!;
      left--;
      if (D[k] !== d) continue;
      const i = k % COLS;
      const j = Math.floor(k / COLS);
      for (const [di, dj, c] of STEPS) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= COLS || nj >= ROWS) continue;
        const n = nj * COLS + ni;
        if (!walk[n] || (c === 14 && (!walk[j * COLS + ni] || !walk[nj * COLS + i]))) continue;
        const e = d + c;
        if (e < D[n]) {
          D[n] = e;
          buckets[e % 15].push(n);
          left++;
        }
      }
    }
  }
  return D;
}

/** 출발점의 `field`를 거꾸로 따라간 길 (출발 → 도착, 칸 번호) */
export function pathTo(field: Int16Array, goal: number): number[] {
  if (field[goal] >= FAR) return [];
  const out = [goal];
  let k = goal;
  for (let n = 0; n < 400 && field[k] > 0; n++) {
    const i = k % COLS;
    const j = Math.floor(k / COLS);
    let best = k;
    for (const [di, dj, c] of STEPS) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= COLS || nj >= ROWS) continue;
      const m = nj * COLS + ni;
      if (field[m] < field[best] && field[m] + c === field[k]) best = m;
    }
    if (best === k) break;
    out.push((k = best));
  }
  return out.reverse();
}

/** 칸 a에서 b까지 곧게 걸을 수 있나 */
export function clearWalk(walk: Uint8Array, x0: number, z0: number, x1: number, z1: number): boolean {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.25);
  for (let i = 1; i <= n; i++) if (!walk[cellOf(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n)]) return false;
  return true;
}

/** 봇이 돌아다닐 만한 자리들 */
export const waypoints = (a: Arena): number[] => {
  let w = WAY.get(a.id);
  if (!w) {
    w = [];
    for (let z = -13.5; z <= 13.5; z += 4.5) for (let x = -19.5; x <= 19.5; x += 4.9) {
      const k = openCell(a.walk, x, z);
      if (a.walk[k] && !w.includes(k)) w.push(k);
    }
    WAY.set(a.id, w);
  }
  return w;
};
const WAY = new Map<number, number[]>();
