import type { GameEvent, MatchState, PlayerState, Target } from "./sim";

/**
 * 방장 → 손님 스냅샷 (~10번/초)과 받는 쪽 버퍼 (룰북 §10).
 *
 * 스냅샷 = 경기 상태 전체 (표적은 많아야 스무 개 남짓이라 그대로 싣는다). 방장이 나가면 손님 하나가
 * 마지막 스냅샷으로 판을 이어받는다. 표적 위치는 시각의 식(`targetPos`)이라 받는 쪽은 "지금 시각"만
 * 알면 정확히 그린다 — `simNow()`. 다른 사람 조준점만 두 스냅샷 사이를 보간한다.
 */

export type Snap = MatchState & { seq: number };

const r1 = (v: number) => Math.round(v * 10) / 10;

export function makeSnap(s: MatchState, seq: number): Snap {
  return {
    ...s,
    seq,
    t: Math.round(s.t * 10) / 10,
    players: s.players.map((p): PlayerState => ({ ...p, ax: r1(p.ax), ay: r1(p.ay), stats: { ...p.stats } })),
    targets: s.targets.map((tg): Target => ({ ...tg, fuse: Math.round(tg.fuse), path: { ...tg.path }, hitBy: [...tg.hitBy] })),
    schedule: s.schedule.map((q) => ({ ...q })),
    boss: s.boss ? { ...s.boss, order: [...s.boss.order], fuse: Math.round(s.boss.fuse) } : null,
    events: s.events.filter((e) => e.at >= s.t - 2500),
    history: s.history.map((h) => ({ ...h })),
    options: { ...s.options },
    ranks: s.ranks ? [...s.ranks] : null,
  };
}

/** 스냅샷을 다시 방장용 상태로 (방장 승계). 깊은 복사. */
export function stateFromSnap(snap: Snap): MatchState {
  const { seq: _seq, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  return rest as MatchState;
}

/** 받은 스냅샷이 쓸 만한 모양인가 (깨진 패킷 거르기) */
export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.players) && Array.isArray(s.targets) && typeof s.t === "number" && typeof s.lives === "number";
}

const INTERP_MS = 100;

export class SnapBuffer {
  prev: { snap: Snap; at: number } | null = null;
  curr: { snap: Snap; at: number } | null = null;
  private seen = new Set<number>();

  /** 새 스냅샷 넣기 → 처음 보는 이벤트들 */
  push(snap: Snap, now: number): GameEvent[] {
    if (this.curr && snap.seed === this.curr.snap.seed && snap.seq <= this.curr.snap.seq && snap.t <= this.curr.snap.t) return [];
    if (this.curr && snap.seed !== this.curr.snap.seed) {
      this.prev = null;
      this.seen.clear();
    } else this.prev = this.curr;
    this.curr = { snap, at: now };
    const fresh = snap.events.filter((e) => !this.seen.has(e.id));
    for (const e of fresh) this.seen.add(e.id);
    if (this.seen.size > 1500) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.curr?.snap ?? null;
  }

  /** 지금 시뮬 시각 (최신 스냅샷 + 받은 뒤 흐른 시간, 최대 0.4초까지만 앞서). 끝난 판은 멈춘다. */
  simNow(now: number): number {
    if (!this.curr) return 0;
    if (this.curr.snap.phase === "gameOver") return this.curr.snap.t;
    return this.curr.snap.t + Math.min(400, now - this.curr.at);
  }

  /** 남의 조준점: 두 스냅샷 사이 보간 */
  aim(seat: number, now: number): { x: number; y: number } | null {
    const c = this.curr?.snap.players[seat];
    if (!c) return null;
    const p = this.prev?.snap.players[seat];
    if (!p || !this.curr || !this.prev) return { x: c.ax, y: c.ay };
    const span = Math.max(1, this.curr.at - this.prev.at);
    const k = Math.max(0, Math.min(1, (now - INTERP_MS - this.prev.at) / span));
    return { x: p.ax + (c.ax - p.ax) * k, y: p.ay + (c.ay - p.ay) * k };
  }
}
