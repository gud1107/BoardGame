import type { GameEvent, MatchState, PlayerState } from "./sim";

/**
 * 방장 → 손님 스냅샷(10번/초)과 보간 버퍼. 태엽 인형의 위치는 싣지 않는다 — 모든 기기가 라운드 시드와
 * 라운드 시각으로 똑같이 계산한다(plan.ts). 스냅샷은 판 전체라 방장이 나가면 손님이 이어받을 수 있다.
 *
 * 어느 인형이 사람인지도 스냅샷에 들어 있다. 화면에는 시계공에게 드러나지 않지만 네트워크를 뜯어보면 알 수 있다
 * — 친구끼리 하는 게임의 한계로 룰북에 적어 둔다.
 */

export type Snap = MatchState & { seq: number };
const r2 = (v: number) => Math.round(v * 100) / 100;

export function makeSnap(s: MatchState, seq: number): Snap {
  return {
    ...s,
    seq,
    players: s.players.map((p): PlayerState => ({ ...p, x: r2(p.x), z: r2(p.z), yaw: r2(p.yaw), gauge: Math.round(p.gauge * 10) / 10, stats: { ...p.stats } })),
    keeper: { ...s.keeper },
    bells: [...s.bells],
    jars: [...s.jars],
    opened: s.opened.slice(-6),
    extras: s.extras.map((e) => ({ ...e, at: Math.round(e.at) })),
    nuts: s.nuts.map((n) => ({ ...n, x: r2(n.x), z: r2(n.z) })),
    events: s.events.filter((e) => e.at >= s.clock - 3000),
    options: { ...s.options },
    ranks: s.ranks ? [...s.ranks] : null,
  };
}

export function stateFromSnap(snap: Snap): MatchState {
  const { seq: _seq, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  return rest;
}

export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.players) && Array.isArray(s.jars) && Array.isArray(s.extras) && !!s.keeper && typeof s.t === "number" && typeof s.seq === "number";
}

const INTERP_MS = 110;

export function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

export class SnapBuffer {
  prev: { snap: Snap; at: number } | null = null;
  curr: { snap: Snap; at: number } | null = null;
  private seen = new Set<number>();
  /** 화면이 쓰는 라운드 시각 (뒤로 가지 않게 부드럽게 따라간다) */
  private view = { rs: -1, t: 0, at: 0 };

  push(snap: Snap, now: number): GameEvent[] {
    const c = this.curr;
    if (c && snap.seed === c.snap.seed && snap.seq <= c.snap.seq) return [];
    if (c && snap.seed !== c.snap.seed) {
      this.prev = null;
      this.seen.clear();
    } else this.prev = c && c.snap.rs === snap.rs ? c : null;
    this.curr = { snap, at: now };
    const fresh = snap.events.filter((e) => !this.seen.has(e.id));
    for (const e of fresh) this.seen.add(e.id);
    if (this.seen.size > 900) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.curr?.snap ?? null;
  }

  /** 지금 화면에 그릴 라운드 시각: 스냅샷보다 110ms 뒤에서 매끄럽게 흐른다 */
  time(now: number): number {
    const c = this.curr;
    if (!c) return 0;
    const target = c.snap.phase === "play" ? Math.max(0, c.snap.t + Math.min(400, now - c.at) - INTERP_MS) : c.snap.t;
    const v = this.view;
    if (v.rs !== c.snap.rs || Math.abs(target - v.t) > 700) {
      this.view = { rs: c.snap.rs, t: target, at: now };
      return target;
    }
    const dt = Math.max(0, now - v.at);
    const flow = v.t + (c.snap.phase === "play" ? dt : 0);
    v.t = Math.max(v.t, flow + (target - flow) * Math.min(1, dt / 250));
    v.at = now;
    return v.t;
  }

  body(seat: number, now: number): { x: number; z: number; yaw: number } | null {
    const c = this.curr?.snap.players[seat];
    if (!c || !this.curr) return null;
    const p = this.prev?.snap.players[seat];
    if (!p || !this.prev || Math.hypot(c.x - p.x, c.z - p.z) > 4) return { x: c.x, z: c.z, yaw: c.yaw };
    const k = Math.max(0, Math.min(1.25, (now - INTERP_MS - this.prev.at) / Math.max(1, this.curr.at - this.prev.at)));
    return { x: p.x + (c.x - p.x) * k, z: p.z + (c.z - p.z) * k, yaw: lerpAngle(p.yaw, c.yaw, Math.min(1, k)) };
  }
}
