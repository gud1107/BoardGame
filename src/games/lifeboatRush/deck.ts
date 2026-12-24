import { BODY_R, DANCE_IN, DANCE_OUT, RUN_MS } from "./data";

/**
 * 딱 맞춰 타! 갑판 지형 (룰북 §4) — 폭풍 치는 밤 여객선 꼭대기의 둥근 갑판.
 *
 * - 갑판: 반지름 R 원. 가장자리는 난간(벽)이고, 구명보트 자리마다 난간이 끊겨 문이 있다.
 * - 🛟 구명보트: 난간 밖에 붙은 작은 원(반지름 POD_R)이 갑판 원과 겹친 모양. 두 원이 만나는
 *   현(chord)이 보트 문이다 — 닫히면 벽, 열리면 지나갈 수 있다. 문 폭은 1.4m라 한 번에 한 명씩.
 * - 가운데 🏭 굴뚝(지나갈 수 없음)과 둘레의 🎶 댄스 원(산책 중 흥 점수).
 * 모든 배치는 원점 대칭이라 어느 자리도 보트까지 거리가 같다. 벽은 전부 선분 목록이라
 * 몸 충돌은 "가장 가까운 선분 점에서 밀어내기" 하나로 끝난다.
 */

export interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface Boat {
  i: number;
  /** 갑판 중심에서 본 방향 (단위 벡터) */
  dx: number;
  dz: number;
  /** 보트(원) 중심 */
  cx: number;
  cz: number;
  /** 문(현)까지 중심에서의 거리 — 몸 중심이 이보다 바깥이면 보트 안 */
  doorD: number;
  /** 문 양 끝 */
  door: Seg;
}

export interface DeckGeo {
  size: "small" | "mid" | "large";
  radius: number;
  boats: Boat[];
  /** 고정 벽 (난간 호 + 보트 바깥 호) */
  walls: Seg[];
  /** 굴뚝 반지름 */
  funnelR: number;
  runMs: number;
}

export const POD_R = 1.7;
/** 문 반폭 */
export const DOOR_H = 0.7;
export const FUNNEL_R = 1.0;

const cache = new Map<string, DeckGeo>();
const r3 = (v: number) => Math.round(v * 1000) / 1000;

function arc(cx: number, cz: number, r: number, a0: number, a1: number, step = 0.14): Seg[] {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / step));
  const out: Seg[] = [];
  for (let k = 0; k < n; k++) {
    const t0 = a0 + ((a1 - a0) * k) / n;
    const t1 = a0 + ((a1 - a0) * (k + 1)) / n;
    out.push({ ax: r3(cx + Math.cos(t0) * r), az: r3(cz + Math.sin(t0) * r), bx: r3(cx + Math.cos(t1) * r), bz: r3(cz + Math.sin(t1) * r) });
  }
  return out;
}

export function deckKey(players: number): "small" | "mid" | "large" {
  return players <= 6 ? "small" : players <= 9 ? "mid" : "large";
}

export function deckFor(players: number): DeckGeo {
  const size = deckKey(players);
  const hit = cache.get(size);
  if (hit) return hit;
  const R = size === "small" ? 7.5 : size === "mid" ? 9 : 10.5;
  const B = size === "small" ? 6 : size === "mid" ? 8 : 10;
  // 두 원(갑판 R, 보트 POD_R)이 반폭 DOOR_H인 현에서 만나도록 보트 중심 거리 L을 정한다
  const x = Math.sqrt(R * R - DOOR_H * DOOR_H);
  const L = x + Math.sqrt(POD_R * POD_R - DOOR_H * DOOR_H);
  const delta = Math.atan2(DOOR_H, x);
  const beta = Math.atan2(DOOR_H, L - x);
  const off = Math.PI / B;
  const boats: Boat[] = [];
  const walls: Seg[] = [];
  for (let i = 0; i < B; i++) {
    const a = off + (i / B) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const cx = dx * L;
    const cz = dz * L;
    // 문 양 끝: (x, ±DOOR_H) 를 방향 기준으로
    const p = { x: dx * x - dz * DOOR_H, z: dz * x + dx * DOOR_H };
    const q = { x: dx * x + dz * DOOR_H, z: dz * x - dx * DOOR_H };
    boats.push({ i, dx: r3(dx), dz: r3(dz), cx: r3(cx), cz: r3(cz), doorD: r3(x), door: { ax: r3(p.x), az: r3(p.z), bx: r3(q.x), bz: r3(q.z) } });
    // 보트 바깥 호: 보트 중심에서 본 각도로 (a + π − β) → (a − π + β), 바깥(a)을 지나서
    walls.push(...arc(cx, cz, POD_R, a + Math.PI - beta, a - Math.PI + beta, 0.2));
    // 난간 호: 이 보트 문 끝 → 다음 보트 문 시작
    const next = off + ((i + 1) / B) * Math.PI * 2;
    walls.push(...arc(0, 0, R, a + delta, next - delta));
  }
  const geo: DeckGeo = { size, radius: R, boats, walls, funnelR: FUNNEL_R, runMs: RUN_MS[size] };
  cache.set(size, geo);
  return geo;
}

/** 이 점(몸 중심)이 들어가 있는 보트 번호 (-1 = 갑판) */
export function podAt(geo: DeckGeo, x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r < geo.radius - DOOR_H - 0.6) return -1;
  for (const b of geo.boats) {
    const along = x * b.dx + z * b.dz;
    if (along <= b.doorD) continue;
    if (Math.hypot(x - b.cx, z - b.cz) <= POD_R + 0.05) return b.i;
  }
  return -1;
}

/** 산책 중 흥 점수 고리 안인가 */
export function inDance(x: number, z: number): boolean {
  const r = Math.hypot(x, z);
  return r >= DANCE_IN && r <= DANCE_OUT;
}

/** 보트 축 위의 점 (doorD 기준 off만큼 바깥, 음수면 갑판 쪽) */
export function boatPoint(b: Boat, off: number): { x: number; z: number } {
  return { x: b.dx * (b.doorD + off), z: b.dz * (b.doorD + off) };
}

/** 보트 깊숙한 곳 (안에서 기다리는 자리) */
export function boatInside(b: Boat): { x: number; z: number } {
  return { x: b.cx + b.dx * 0.25, z: b.cz + b.dz * 0.25 };
}

/** 선분 위 가장 가까운 점 */
export function closestOnSeg(s: Seg, x: number, z: number): { x: number; z: number } {
  const ex = s.bx - s.ax;
  const ez = s.bz - s.az;
  const L2 = ex * ex + ez * ez;
  const u = L2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / L2));
  return { x: s.ax + ex * u, z: s.az + ez * u };
}

export interface Mover {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

function pushOut(p: Mover, qx: number, qz: number, need: number, fromX: number, fromZ: number) {
  let nx = p.x - qx;
  let nz = p.z - qz;
  let d = Math.hypot(nx, nz);
  if (d >= need) return;
  if (d < 1e-6) {
    // 정확히 선 위면 원래 있던 쪽으로
    nx = fromX - qx;
    nz = fromZ - qz;
    d = Math.hypot(nx, nz) || 1;
  }
  nx /= d;
  nz /= d;
  p.x = qx + nx * need;
  p.z = qz + nz * need;
  const vn = p.vx * nx + p.vz * nz;
  if (vn < 0) {
    p.vx -= nx * vn * 1.1;
    p.vz -= nz * vn * 1.1;
  }
}

/**
 * 몸을 벽 밖으로 밀어낸다. closed[i] = 보트 i의 문이 닫혀 있나.
 * (fromX, fromZ) = 이번 스텝 이동 전 위치 — 문이 막 닫힌 순간 문턱에 선 사람을 원래 쪽으로 보낸다.
 */
export function collideWalls(geo: DeckGeo, p: Mover, closed: readonly boolean[], fromX: number, fromZ: number) {
  const need = BODY_R;
  // 굴뚝
  const fr = Math.hypot(p.x, p.z);
  const fneed = geo.funnelR + BODY_R;
  if (fr < fneed) {
    const nx = fr > 1e-6 ? p.x / fr : 1;
    const nz = fr > 1e-6 ? p.z / fr : 0;
    p.x = nx * fneed;
    p.z = nz * fneed;
    const vn = p.vx * nx + p.vz * nz;
    if (vn < 0) {
      p.vx -= nx * vn;
      p.vz -= nz * vn;
    }
  }
  if (fr < geo.radius - BODY_R - 0.3) return;
  for (let pass = 0; pass < 2; pass++) {
    for (const s of geo.walls) {
      const q = closestOnSeg(s, p.x, p.z);
      if (Math.abs(q.x - p.x) > need || Math.abs(q.z - p.z) > need) continue;
      pushOut(p, q.x, q.z, need, fromX, fromZ);
    }
    for (const b of geo.boats) {
      if (!closed[b.i]) continue;
      const q = closestOnSeg(b.door, p.x, p.z);
      if (Math.abs(q.x - p.x) > need || Math.abs(q.z - p.z) > need) continue;
      pushOut(p, q.x, q.z, need, fromX, fromZ);
    }
  }
  // 안전망: 그래도 갑판·보트 밖으로 나갔으면 가장 가까운 안쪽으로
  const r = Math.hypot(p.x, p.z);
  if (r > geo.radius - BODY_R + 0.02 && podAt(geo, p.x, p.z) < 0) {
    // 보트 문 근처(열린 문)를 지나는 중일 수 있다 — 문 폭 안이면 그대로 둔다
    const nearOpen = geo.boats.some((b) => !closed[b.i] && Math.hypot(p.x - (b.door.ax + b.door.bx) / 2, p.z - (b.door.az + b.door.bz) / 2) < DOOR_H + 0.1);
    if (!nearOpen) {
      const k = (geo.radius - BODY_R) / r;
      p.x *= k;
      p.z *= k;
    }
  }
}
