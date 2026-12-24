import { COOKER_KINDS, CRATE_KINDS, type CookerKind, type IngKind } from "./data";

/**
 * 포장마차 대소동 가게 배치 (룰북 §2). 위에서 볼 때 x = 오른쪽, z = 아래(화면 아래쪽).
 *
 *   ┌[재료 6][조리대…][솥][철판][팬][그릴][냄비][🗑️]┐  ← 윗벽 조리대 (z 위쪽)
 *   │🧽                                       🥤│
 *   │🍽️        [도마][도마][조리대 섬]          🧯│
 *   │════[배식대]═══ 통로 ═══[배식대]═══ 통로 ═══│  ← 주방 / 거리 경계
 *   │   🪑[T1]🪑   🪑[T2]🪑   🪑[T3]🪑   🪑[T4]🪑   │  ← 손님 거리
 *   └─────────────────────────────────────────┘
 *
 * 인원수별 크기. 모든 수치는 결정적(난수 없음) — 같은 인원이면 같은 가게.
 */

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type SlotKind = "counter" | "crate" | "ice" | "board" | "cooker" | "sink" | "rack" | "trash" | "hook";

export interface Slot {
  id: number;
  kind: SlotKind;
  x: number;
  z: number;
  /** 재료 상자 / 아이스박스 */
  ing?: IngKind;
  cooker?: CookerKind;
  /** 배식대 칸 */
  pass?: boolean;
  /** 이 칸이 붙은 조리대 (그림용) */
  strip: "top" | "left" | "right" | "island" | "pass";
}

export interface TableSpot {
  x: number;
  z: number;
  /** 테이블 판 (몸이 못 지나감) */
  rect: Rect;
}

export interface Layout {
  W: number;
  H: number;
  /** 주방 아래 끝 = 배식대 윗면 z */
  passZ0: number;
  passZ1: number;
  slots: Slot[];
  tables: TableSpot[];
  /** 몸이 못 지나가는 곳 */
  solids: Rect[];
  /** 조리대 판 (그림용, solids에서 테이블 뺀 것) */
  strips: { r: Rect; kind: Slot["strip"] }[];
  /** 배식대 통로 x 가운데 */
  gaps: number[];
  gapW: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const DEPTH = 0.9;
const STEP = 1.2;

export function sizeFor(seatCount: number): { W: number; H: number; tables: number; boards: number; extra: boolean } {
  const n = Math.max(1, seatCount);
  if (n <= 2) return { W: 16, H: 12, tables: 3, boards: 1, extra: false };
  if (n <= 4) return { W: 20, H: 13, tables: 4, boards: 2, extra: false };
  return { W: 24, H: 14, tables: 5, boards: 3, extra: true };
}

export function layoutFor(seatCount: number): Layout {
  const { W, H, tables: T, boards, extra } = sizeFor(seatCount);
  const slots: Slot[] = [];
  const strips: Layout["strips"] = [];
  const add = (s: Omit<Slot, "id">) => slots.push({ ...s, id: slots.length });

  // 윗벽 조리대
  const topZ0 = -H / 2;
  const topZ1 = r2(topZ0 + DEPTH);
  const topZ = r2((topZ0 + topZ1) / 2);
  strips.push({ r: { x0: -W / 2, x1: W / 2, z0: topZ0, z1: topZ1 }, kind: "top" });
  const x0 = -W / 2 + 0.7;
  const x1 = W / 2 - 0.7;
  const count = Math.floor((x1 - x0) / STEP + 1e-6) + 1;
  const span = (x1 - x0) / (count - 1);
  const cookers: CookerKind[] = [...COOKER_KINDS];
  if (extra) {
    cookers.splice(1, 0, "pot");
    cookers.splice(5, 0, "grill");
  }
  const counters = count - CRATE_KINDS.length - cookers.length - 1;
  let i = 0;
  const topX = () => r2(x0 + span * i++);
  for (const ing of CRATE_KINDS) add({ kind: "crate", ing, x: topX(), z: topZ, strip: "top" });
  for (let k = 0; k < counters; k++) add({ kind: "counter", x: topX(), z: topZ, strip: "top" });
  for (const c of cookers) add({ kind: "cooker", cooker: c, x: topX(), z: topZ, strip: "top" });
  add({ kind: "trash", x: topX(), z: topZ, strip: "top" });

  // 배식대
  const passZ0 = 0;
  const passZ1 = DEPTH;
  const passZ = r2((passZ0 + passZ1) / 2);
  const gaps = T >= 5 ? [r2(-W * 0.3), 0, r2(W * 0.3)] : [r2(-W * 0.25), r2(W * 0.25)];
  const gapW = 1.9;
  const segs: Rect[] = [];
  let sx = -W / 2;
  for (const g of gaps) {
    segs.push({ x0: r2(sx), x1: r2(g - gapW / 2), z0: passZ0, z1: passZ1 });
    sx = g + gapW / 2;
  }
  segs.push({ x0: r2(sx), x1: W / 2, z0: passZ0, z1: passZ1 });
  for (const s of segs) {
    strips.push({ r: s, kind: "pass" });
    const n = Math.max(1, Math.floor((s.x1 - s.x0 - 0.5) / STEP));
    const sp = (s.x1 - s.x0) / n;
    for (let k = 0; k < n; k++) add({ kind: "counter", pass: true, x: r2(s.x0 + sp * (k + 0.5)), z: passZ, strip: "pass" });
  }

  // 옆벽: 개수대·접시 선반 (왼쪽) / 아이스박스·소화기 (오른쪽)
  const sideZ0 = r2(topZ1 + 1.4);
  const sideZ1 = r2(passZ0 - 1.4);
  strips.push({ r: { x0: -W / 2, x1: r2(-W / 2 + DEPTH), z0: sideZ0, z1: sideZ1 }, kind: "left" });
  strips.push({ r: { x0: r2(W / 2 - DEPTH), x1: W / 2, z0: sideZ0, z1: sideZ1 }, kind: "right" });
  const lx = r2(-W / 2 + DEPTH / 2);
  const rx = r2(W / 2 - DEPTH / 2);
  const sz0 = r2(sideZ0 + 0.6);
  const sz1 = r2(sideZ1 - 0.6);
  add({ kind: "sink", x: lx, z: sz0, strip: "left" });
  add({ kind: "rack", x: lx, z: sz1, strip: "left" });
  add({ kind: "ice", ing: "cider", x: rx, z: sz0, strip: "right" });
  add({ kind: "hook", x: rx, z: sz1, strip: "right" });

  // 가운데 섬
  const iz = r2((topZ1 + passZ0) / 2);
  const iw = W * 0.42;
  const island: Rect = { x0: r2(-iw / 2), x1: r2(iw / 2), z0: r2(iz - DEPTH / 2), z1: r2(iz + DEPTH / 2) };
  strips.push({ r: island, kind: "island" });
  const icount = Math.max(boards + 1, Math.floor((iw - 0.4) / STEP));
  const isp = iw / icount;
  for (let k = 0; k < icount; k++) add({ kind: k < boards ? "board" : "counter", x: r2(island.x0 + isp * (k + 0.5)), z: iz, strip: "island" });

  // 손님 테이블
  const streetZ0 = passZ1;
  const tz = r2(streetZ0 + (H / 2 - streetZ0) * 0.52);
  const tables: TableSpot[] = [];
  for (let k = 0; k < T; k++) {
    const tx = r2(-W / 2 + (W * (k + 0.5)) / T);
    tables.push({ x: tx, z: tz, rect: { x0: r2(tx - 0.65), x1: r2(tx + 0.65), z0: r2(tz - 0.45), z1: r2(tz + 0.45) } });
  }

  const solids = [...strips.map((s) => s.r), ...tables.map((t) => t.rect)];
  return { W, H, passZ0, passZ1, slots, tables, solids, strips, gaps, gapW };
}

export function inRect(r: Rect, x: number, z: number, pad = 0): boolean {
  return x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;
}

/** 원을 사각형 밖으로 밀어낸다. 밀었으면 법선 */
export function pushOutRect(r: Rect, p: { x: number; z: number }, rad: number): { nx: number; nz: number } | null {
  const cx = Math.max(r.x0, Math.min(r.x1, p.x));
  const cz = Math.max(r.z0, Math.min(r.z1, p.z));
  const dx = p.x - cx;
  const dz = p.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= rad * rad) return null;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    p.x = cx + (dx / d) * rad;
    p.z = cz + (dz / d) * rad;
    return { nx: dx / d, nz: dz / d };
  }
  const opts = [
    { d: p.x - r.x0, nx: -1, nz: 0 },
    { d: r.x1 - p.x, nx: 1, nz: 0 },
    { d: p.z - r.z0, nx: 0, nz: -1 },
    { d: r.z1 - p.z, nx: 0, nz: 1 },
  ].sort((a, b) => a.d - b.d)[0];
  if (opts.nx < 0) p.x = r.x0 - rad;
  else if (opts.nx > 0) p.x = r.x1 + rad;
  else if (opts.nz < 0) p.z = r.z0 - rad;
  else p.z = r.z1 + rad;
  return { nx: opts.nx, nz: opts.nz };
}

export function clampWalls(L: Layout, p: { x: number; z: number }, rad: number): { nx: number; nz: number } | null {
  let hit: { nx: number; nz: number } | null = null;
  if (p.x < -L.W / 2 + rad) {
    p.x = -L.W / 2 + rad;
    hit = { nx: 1, nz: 0 };
  } else if (p.x > L.W / 2 - rad) {
    p.x = L.W / 2 - rad;
    hit = { nx: -1, nz: 0 };
  }
  if (p.z < -L.H / 2 + rad) {
    p.z = -L.H / 2 + rad;
    hit = { nx: 0, nz: 1 };
  } else if (p.z > L.H / 2 - rad) {
    p.z = L.H / 2 - rad;
    hit = { nx: 0, nz: -1 };
  }
  return hit;
}

/** 바닥에 놓을 수 있는 자리로 */
export function clampFloor(L: Layout, x: number, z: number, rad: number): { x: number; z: number } {
  const p = { x, z };
  for (let it = 0; it < 3; it++) {
    for (const s of L.solids) pushOutRect(s, p, rad);
    clampWalls(L, p, rad);
  }
  return { x: r2(p.x), z: r2(p.z) };
}

export function segHitsRect(r: Rect, x0: number, z0: number, x1: number, z1: number, pad = 0): boolean {
  const rx0 = r.x0 - pad;
  const rx1 = r.x1 + pad;
  const rz0 = r.z0 - pad;
  const rz1 = r.z1 + pad;
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const clip = (p: number, q: number) => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, x0 - rx0) && clip(dx, rx1 - x0) && clip(-dz, z0 - rz0) && clip(dz, rz1 - z0) && t0 <= t1;
}

/**
 * 봇 길찾기: 목표까지 직선이 막혔으면 막은 사각형 모서리 하나를 거쳐 간다.
 * 배식대는 주방/거리를 가르는 긴 벽이라, 반대편으로 가야 하면 가장 가까운 통로를 먼저 거친다.
 */
export function nextWaypoint(L: Layout, x: number, z: number, tx: number, tz: number, pad = 0.7): { x: number; z: number } {
  const midPass = (L.passZ0 + L.passZ1) / 2;
  const sideA = z < midPass;
  const sideB = tz < midPass;
  if (sideA !== sideB) {
    // 통로: 지금 위치·목표 모두 고려해 가장 가까운 통로
    let best = L.gaps[0];
    let bc = Infinity;
    for (const g of L.gaps) {
      const c = Math.abs(g - x) + Math.abs(g - tx);
      if (c < bc) {
        bc = c;
        best = g;
      }
    }
    const inGap = Math.abs(x - best) < L.gapW / 2 - 0.3 && z > L.passZ0 - 1.0 && z < L.passZ1 + 1.0;
    if (!inGap) {
      const gz = sideA ? L.passZ0 - 0.75 : L.passZ1 + 0.75;
      const tgt = { x: best, z: gz };
      if (Math.hypot(tgt.x - x, tgt.z - z) > 0.35) return detour(L, x, z, tgt.x, tgt.z, pad);
    }
    return { x: best, z: sideA ? L.passZ1 + 0.8 : L.passZ0 - 0.8 };
  }
  return detour(L, x, z, tx, tz, pad);
}

function detour(L: Layout, x: number, z: number, tx: number, tz: number, pad: number): { x: number; z: number } {
  let block: Rect | null = null;
  let best = Infinity;
  for (const s of L.solids) {
    if (!segHitsRect(s, x, z, tx, tz, pad - 0.25)) continue;
    const d = Math.hypot((s.x0 + s.x1) / 2 - x, (s.z0 + s.z1) / 2 - z);
    if (d < best) {
      best = d;
      block = s;
    }
  }
  if (!block) return { x: tx, z: tz };
  const corners = [
    { x: block.x0 - pad, z: block.z0 - pad },
    { x: block.x1 + pad, z: block.z0 - pad },
    { x: block.x0 - pad, z: block.z1 + pad },
    { x: block.x1 + pad, z: block.z1 + pad },
  ].filter((c) => c.x > -L.W / 2 + 0.42 && c.x < L.W / 2 - 0.42 && c.z > -L.H / 2 + 0.42 && c.z < L.H / 2 - 0.42);
  let pick: { x: number; z: number } | null = null;
  let pc = Infinity;
  for (const c of corners) {
    if (Math.hypot(c.x - x, c.z - z) < 0.5) continue;
    const open = !segHitsRect(block, x, z, c.x, c.z, pad - 0.4);
    const onward = segHitsRect(block, c.x, c.z, tx, tz, pad - 0.4) ? 4 : 0;
    const cost = Math.hypot(c.x - x, c.z - z) + Math.hypot(tx - c.x, tz - c.z) + (open ? 0 : 50) + onward;
    if (cost < pc) {
      pc = cost;
      pick = c;
    }
  }
  return pick ?? { x: tx, z: tz };
}

/** 칸 앞에 서는 자리 (봇이 다가갈 곳): 조리대 바깥쪽 */
export function standPoint(L: Layout, s: Slot, fromX: number, fromZ: number): { x: number; z: number } {
  const off = DEPTH / 2 + 0.5;
  switch (s.strip) {
    case "top":
      return { x: s.x, z: s.z + off };
    case "left":
      return { x: s.x + off, z: s.z };
    case "right":
      return { x: s.x - off, z: s.z };
    case "island":
    case "pass":
      return { x: s.x, z: fromZ < s.z ? s.z - off : s.z + off };
  }
  void L;
  void fromX;
  return { x: s.x, z: s.z };
}
