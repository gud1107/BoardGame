import { BASE_R, BODY_R, CELL, sideSign, sizeFor } from "./data";

/**
 * 마당(벽 배치)과 칠한 칸. 벽은 가운데를 기준으로 점대칭이라 두 팀이 똑같은 길을 쓴다.
 * 칸 주인: 0 = 아직 흰 바닥, 1 = 귤팀, 2 = 블루베리팀. 벽 밑과 양 팀 출발 자리는 셈에 넣지 않는다.
 */

export interface Box {
  x: number;
  z: number;
  /** 반너비 */
  w: number;
  d: number;
  h: number;
}

export interface Arena {
  id: number;
  name: string;
  hw: number;
  hl: number;
  cols: number;
  rows: number;
  boxes: Box[];
  /** 0 칠할 수 있음 · 1 벽 밑 · 2 귤팀 출발 자리 · 3 블루베리팀 출발 자리 */
  mask: Uint8Array;
  /** 몸이 지나갈 수 있는 칸 (봇 길찾기) */
  walk: Uint8Array;
  /** 칠할 수 있는 칸 수 */
  total: number;
}

const LOW = 0.85;
const TALL = 1.9;

/** [x비율, z비율, 반너비, 반깊이, 높이, 큰 마당에만] — z ≥ 0 쪽만 적고 반대쪽은 돌려서 만든다 */
type Half = [number, number, number, number, number, boolean?];
const LAYOUTS: { name: string; half: Half[] }[] = [
  {
    name: "분수대 마당",
    half: [
      [0, 0, 1.4, 1.4, TALL],
      [-0.62, 0.2, 1.5, 0.35, LOW],
      [0.55, 0.3, 0.4, 1.5, TALL],
      [0, 0.44, 1.7, 0.35, LOW],
      [-0.6, 0.56, 0.7, 0.7, TALL, true],
      [0.72, 0.66, 1.1, 0.35, LOW, true],
    ],
  },
  {
    name: "빨래터 골목",
    half: [
      [-0.36, 0, 0.35, 2.4, TALL],
      [0.72, 0.16, 1.2, 0.35, LOW],
      [-0.1, 0.33, 2.0, 0.35, TALL],
      [0.6, 0.45, 0.7, 0.7, LOW],
      [-0.72, 0.5, 0.35, 1.5, LOW, true],
      [0.24, 0.62, 0.6, 0.6, TALL, true],
    ],
  },
  {
    name: "놀이터",
    half: [
      [-0.3, 0.08, 1.1, 0.35, LOW],
      [0.68, 0.06, 0.8, 0.8, TALL],
      [-0.72, 0.34, 0.8, 0.8, TALL],
      [0.18, 0.36, 0.35, 1.3, LOW],
      [0.62, 0.52, 1.3, 0.35, LOW],
      [-0.3, 0.62, 0.7, 0.7, TALL, true],
    ],
  },
];
export const LAYOUT_COUNT = LAYOUTS.length;

export const baseOf = (a: Pick<Arena, "hl">, team: number) => ({ x: 0, z: sideSign(team) * (a.hl - 2.4) });

function build(id: number, big: boolean): Arena {
  const { hw, hl } = sizeFor(big ? 8 : 2);
  const L = LAYOUTS[id % LAYOUTS.length];
  const boxes: Box[] = [];
  for (const [fx, fz, w, d, h, bigOnly] of L.half) {
    if (bigOnly && !big) continue;
    const x = fx * hw;
    const z = fz * hl;
    boxes.push({ x, z, w, d, h });
    if (x !== 0 || z !== 0) boxes.push({ x: -x, z: -z, w, d, h });
  }
  const cols = Math.round((hw * 2) / CELL);
  const rows = Math.round((hl * 2) / CELL);
  const mask = new Uint8Array(cols * rows);
  const walk = new Uint8Array(cols * rows);
  let total = 0;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = (i + 0.5) * CELL - hw;
      const z = (j + 0.5) * CELL - hl;
      const k = j * cols + i;
      if (boxes.some((b) => Math.abs(x - b.x) < b.w && Math.abs(z - b.z) < b.d)) mask[k] = 1;
      else
        for (const team of [0, 1]) {
          const b = baseOf({ hl }, team);
          if (Math.hypot(x - b.x, z - b.z) < BASE_R) mask[k] = 2 + team;
        }
      if (mask[k] === 0) total++;
      const r = BODY_R + 0.05;
      const near = boxes.some((b) => Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w), Math.max(0, Math.abs(z - b.z) - b.d)) < r);
      walk[k] = near || Math.abs(x) > hw - r || Math.abs(z) > hl - r ? 0 : 1;
    }
  return { id, name: L.name, hw, hl, cols, rows, boxes, mask, walk, total };
}

const cache = new Map<string, Arena>();
export function arenaOf(id: number, seatCount: number): Arena {
  const big = seatCount >= 5;
  const key = `${id}:${big}`;
  let a = cache.get(key);
  if (!a) cache.set(key, (a = build(id, big)));
  return a;
}

/** 판마다 다른 마당 (씨앗으로 정한 순서) */
export function layoutFor(seed: number, round: number): number {
  return (Math.abs(seed) + (round - 1) * (Math.abs(seed >> 3) % 2 ? 1 : 2)) % LAYOUT_COUNT;
}

export function freshCells(a: Arena): Uint8Array {
  const c = new Uint8Array(a.cols * a.rows);
  for (let k = 0; k < c.length; k++) if (a.mask[k] >= 2) c[k] = a.mask[k] - 1;
  return c;
}

export function cellIndex(a: Arena, x: number, z: number): number {
  const i = Math.max(0, Math.min(a.cols - 1, Math.floor((x + a.hw) / CELL)));
  const j = Math.max(0, Math.min(a.rows - 1, Math.floor((z + a.hl) / CELL)));
  return j * a.cols + i;
}
export const cellX = (a: Arena, k: number) => ((k % a.cols) + 0.5) * CELL - a.hw;
export const cellZ = (a: Arena, k: number) => (Math.floor(k / a.cols) + 0.5) * CELL - a.hl;

/** 이 자리 바닥: 0 흰 바닥 · 1 우리 색 · 2 상대 색 */
export function underfoot(a: Arena, cells: Uint8Array, x: number, z: number, team: number): 0 | 1 | 2 {
  const c = cells[cellIndex(a, x, z)];
  return c === 0 ? 0 : c === team + 1 ? 1 : 2;
}

/** 둥근 얼룩 하나를 칠한다. 가장자리는 칸마다 조금씩 들쭉날쭉. 바뀐 칸 수(흰 바닥에서, 상대 색에서)를 돌려준다 */
export function splat(a: Arena, cells: Uint8Array, x: number, z: number, r: number, team: number): { fresh: number; stolen: number } {
  let fresh = 0;
  let stolen = 0;
  const i0 = Math.max(0, Math.floor((x - r + a.hw) / CELL));
  const i1 = Math.min(a.cols - 1, Math.floor((x + r + a.hw) / CELL));
  const j0 = Math.max(0, Math.floor((z - r + a.hl) / CELL));
  const j1 = Math.min(a.rows - 1, Math.floor((z + r + a.hl) / CELL));
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const k = j * a.cols + i;
      if (a.mask[k] !== 0) continue;
      const jag = 0.86 + ((Math.imul(k, 2654435761) >>> 24) / 255) * 0.2;
      if (Math.hypot((i + 0.5) * CELL - a.hw - x, (j + 0.5) * CELL - a.hl - z) > r * jag) continue;
      const c = cells[k];
      if (c === team + 1) continue;
      if (c === 0) fresh++;
      else stolen++;
      cells[k] = team + 1;
    }
  return { fresh, stolen };
}

export function countCells(a: Arena, cells: Uint8Array): [number, number] {
  const n: [number, number] = [0, 0];
  for (let k = 0; k < cells.length; k++) if (a.mask[k] === 0 && cells[k] > 0) n[cells[k] - 1]++;
  return n;
}

/** 원을 벽 · 울타리 밖으로 민다 */
export function pushOut(a: Arena, p: { x: number; z: number; vx?: number; vz?: number }, r = BODY_R) {
  for (const b of a.boxes) {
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
  p.x = Math.max(-a.hw + r, Math.min(a.hw - r, p.x));
  p.z = Math.max(-a.hl + r, Math.min(a.hl - r, p.z));
}

/** 두 점 사이를 벽이 막나 (높이 y의 직선) */
export function blocked(a: Arena, x0: number, z0: number, x1: number, z1: number, y = 1): boolean {
  for (const b of a.boxes) {
    if (b.h < y) continue;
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

/* ── 보내기: 칸 4개를 한 바이트로 ───────────────────────────────────── */

export function packCells(cells: Uint8Array): string {
  let s = "";
  for (let k = 0; k < cells.length; k += 4) s += String.fromCharCode(cells[k] | ((cells[k + 1] ?? 0) << 2) | ((cells[k + 2] ?? 0) << 4) | ((cells[k + 3] ?? 0) << 6));
  return btoa(s);
}

export function unpackCells(g: string, size: number): Uint8Array {
  const s = atob(g);
  const out = new Uint8Array(size);
  for (let k = 0; k < size; k++) out[k] = ((s.charCodeAt(k >> 2) || 0) >> ((k & 3) * 2)) & 3;
  return out;
}
