import { BODY_R } from "./data";

/**
 * 장난감 가게 "똑딱상회" 바닥 — 44×30m 넓은 방. 인형 눈높이라 물건이 모두 커다랗고,
 * 키 큰 진열장·로켓·선물 상자가 시선을 끊어 숨을 구석을 만든다.
 * 좌표는 방 가운데가 (0,0). 장애물은 네모/동그라미 두 가지뿐이라 충돌 계산이 가볍다.
 */

export const HALF_W = 22;
export const HALF_D = 15;

export type PropKind = "musicbox" | "blocks" | "drum" | "train" | "house" | "ball" | "books" | "yarn" | "shelf" | "gift" | "rocket";
export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  /** 네모면 반폭, 동그라미면 r */
  hw?: number;
  hd?: number;
  r?: number;
  h: number;
  color: string;
}

export const PROPS: Prop[] = [
  { kind: "musicbox", x: 0, z: 0, r: 1.9, h: 1.5, color: "#8b5a2b" },
  { kind: "blocks", x: -12, z: -7.5, hw: 1.5, hd: 1.1, h: 2.4, color: "#e2574c" },
  { kind: "blocks", x: 13, z: 7.5, hw: 1.3, hd: 1.3, h: 2, color: "#3f8fd6" },
  { kind: "drum", x: -11.5, z: 6.8, r: 1.35, h: 1.3, color: "#c9443a" },
  { kind: "house", x: 12, z: -7.6, hw: 2, hd: 1.4, h: 3, color: "#e9b8c9" },
  { kind: "train", x: 0, z: -9.8, hw: 2.9, hd: 0.75, h: 1.4, color: "#2f7d5b" },
  { kind: "books", x: 0.6, z: 9.4, hw: 2.1, hd: 0.8, h: 1.2, color: "#6d4bb3" },
  { kind: "ball", x: -6, z: 2, r: 0.9, h: 1.8, color: "#f2b134" },
  { kind: "yarn", x: 6.6, z: -2, r: 0.85, h: 1.7, color: "#d86f9a" },
  // 시선을 끊는 키 큰 물건들
  { kind: "shelf", x: -6.5, z: -5.8, hw: 0.45, hd: 2, h: 2.6, color: "#8a5a34" },
  { kind: "shelf", x: 6.8, z: 5.8, hw: 0.45, hd: 2, h: 2.6, color: "#8a5a34" },
  { kind: "shelf", x: -16.4, z: 0.6, hw: 2, hd: 0.45, h: 2.6, color: "#8a5a34" },
  { kind: "shelf", x: 16.4, z: -0.6, hw: 2, hd: 0.45, h: 2.6, color: "#8a5a34" },
  { kind: "gift", x: -16.6, z: 7.8, hw: 1, hd: 1, h: 1.8, color: "#4f9d8f" },
  { kind: "gift", x: 17.2, z: -6.8, hw: 1, hd: 1, h: 1.8, color: "#c2567a" },
  { kind: "rocket", x: 6.6, z: -11.4, r: 0.95, h: 3.2, color: "#d9584a" },
  { kind: "rocket", x: -6.2, z: 11.2, r: 0.95, h: 3.2, color: "#3d8fb8" },
];

export interface Pt {
  x: number;
  z: number;
}

/** 별사탕 단지 자리 (늘 놓여 있고, 그중 몇 개만 차 있다) */
export const JARS: Pt[] = [
  { x: -19.6, z: -12.4 },
  { x: -10, z: -12.6 },
  { x: 1.5, z: -13 },
  { x: 12, z: -12.8 },
  { x: 19.6, z: -11.8 },
  { x: 19.8, z: 1.6 },
  { x: 19.2, z: 12.4 },
  { x: 10.5, z: 12.6 },
  { x: 0.5, z: 12.8 },
  { x: -11.5, z: 12.4 },
  { x: -19.2, z: 11.9 },
  { x: -19.8, z: 3.6 },
  { x: -9.6, z: -2.4 },
  { x: 9.8, z: 2.4 },
  { x: -3.4, z: 5.6 },
  { x: 3.4, z: -5.8 },
];

/** 나가는 곳: 왼쪽 벽 고양이 문 · 오른쪽 벽 고양이 문 */
export const EXITS: Pt[] = [
  { x: -HALF_W + 0.5, z: -5.7 },
  { x: HALF_W - 0.5, z: 5.7 },
];

export const KEEPER_START: Pt = { x: 0, z: 3.4 };

/** 벽과 물건에서 밀어낸다 */
export function collide(p: Pt, r = BODY_R): void {
  for (let pass = 0; pass < 2; pass++) {
    for (const o of PROPS) {
      if (o.r !== undefined) {
        const dx = p.x - o.x;
        const dz = p.z - o.z;
        const d = Math.hypot(dx, dz);
        const min = o.r + r;
        if (d < min) {
          const k = d < 1e-4 ? 0 : min / d;
          p.x = d < 1e-4 ? o.x + min : o.x + dx * k;
          p.z = d < 1e-4 ? o.z : o.z + dz * k;
        }
      } else {
        const hw = (o.hw ?? 0) + r;
        const hd = (o.hd ?? 0) + r;
        const dx = p.x - o.x;
        const dz = p.z - o.z;
        if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
          if (hw - Math.abs(dx) < hd - Math.abs(dz)) p.x = o.x + Math.sign(dx || 1) * hw;
          else p.z = o.z + Math.sign(dz || 1) * hd;
        }
      }
    }
    p.x = Math.max(-HALF_W + r, Math.min(HALF_W - r, p.x));
    p.z = Math.max(-HALF_D + r, Math.min(HALF_D - r, p.z));
  }
}

export function isFree(x: number, z: number, r = BODY_R): boolean {
  const p = { x, z };
  collide(p, r);
  return Math.hypot(p.x - x, p.z - z) < 1e-6;
}

/** 두 점 사이를 몸이 부딪히지 않고 곧장 걸을 수 있나 */
export function clearWalk(a: Pt, b: Pt, r = BODY_R + 0.12): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(d / 0.25));
  for (let i = 0; i <= n; i++) if (!isFree(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, r)) return false;
  return true;
}

/** 키 큰 물건이 시선을 가리나 (봇 시계공의 눈) */
export function clearSight(a: Pt, b: Pt): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(d / 0.3));
  for (let i = 1; i < n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const z = a.z + ((b.z - a.z) * i) / n;
    for (const o of PROPS) {
      if (o.h < 1.6) continue;
      if (o.r !== undefined ? Math.hypot(x - o.x, z - o.z) < o.r : Math.abs(x - o.x) < (o.hw ?? 0) && Math.abs(z - o.z) < (o.hd ?? 0)) return false;
    }
  }
  return true;
}

/* ── 길 그물: 태엽 인형과 봇이 걷는 점들 ── */

export const NODES: Pt[] = (() => {
  const out: Pt[] = [];
  for (let gx = -20; gx <= 20.1; gx += 3.33)
    for (let gz = -13; gz <= 13.1; gz += 3.25) {
      // 격자처럼 안 보이게 살짝 흐트러뜨린다 (난수가 아니라 자리로 정해지는 값)
      const x = gx + Math.sin(gx * 1.7 + gz * 2.3) * 0.7;
      const z = gz + Math.cos(gx * 2.1 - gz * 1.3) * 0.6;
      if (isFree(x, z, BODY_R + 0.25)) out.push({ x, z });
    }
  for (const p of [...JARS, ...EXITS]) out.push({ x: p.x * 0.96, z: p.z * 0.95 });
  return out;
})();

/** 단지·출구 옆 점이 NODES의 몇 번째인가 */
export const JAR_NODE = JARS.map((_, i) => NODES.length - JARS.length - EXITS.length + i);
export const EXIT_NODE = EXITS.map((_, i) => NODES.length - EXITS.length + i);

export const LINKS: number[][] = (() => {
  const links: number[][] = NODES.map(() => []);
  for (let i = 0; i < NODES.length; i++)
    for (let j = i + 1; j < NODES.length; j++) {
      const d = Math.hypot(NODES[i].x - NODES[j].x, NODES[i].z - NODES[j].z);
      if (d > 5.4 || d < 0.2 || !clearWalk(NODES[i], NODES[j])) continue;
      links[i].push(j);
      links[j].push(i);
    }
  return links;
})();

export function nearestNode(p: Pt): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < NODES.length; i++) {
    const d = Math.hypot(NODES[i].x - p.x, NODES[i].z - p.z);
    if (d < bd && LINKS[i].length) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** 다음에 밟을 점 (다익스트라). 이미 도착이면 `to` */
export function nextNode(from: number, to: number): number {
  if (from === to) return to;
  const dist = NODES.map(() => Infinity);
  const next = NODES.map(() => -1);
  const done = NODES.map(() => false);
  dist[to] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < NODES.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === from) break;
    done[u] = true;
    for (const v of LINKS[u]) {
      const d = dist[u] + Math.hypot(NODES[u].x - NODES[v].x, NODES[u].z - NODES[v].z);
      if (d < dist[v]) {
        dist[v] = d;
        next[v] = u;
      }
    }
  }
  return next[from] < 0 ? from : next[from];
}
