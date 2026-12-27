import type { GameEvent, MatchState, PlayerState } from "./sim";

/**
 * 방장 → 손님 스냅샷 (~10번/초)과 받는 쪽 버퍼 (룰북 §10).
 *
 * 탄은 싣지 않는다 — 탄막 목록(`volleys`)만 보내면 받는 쪽이 `patterns.ts`로 같은 탄을 계산한다.
 * 스냅샷 = 경기 상태 전체라서 방장이 나가면 손님 하나가 마지막 스냅샷으로 판을 이어받는다.
 */

export type Snap = MatchState & { seq: number };

const r1 = (v: number) => Math.round(v * 10) / 10;

export function makeSnap(s: MatchState, seq: number): Snap {
  return {
    ...s,
    seq,
    t: Math.round(s.t),
    players: s.players.map((p): PlayerState => ({ ...p, x: r1(p.x), y: r1(p.y), invulnUntil: Math.round(p.invulnUntil), bubbleAt: Math.round(p.bubbleAt), dwell: Math.round(p.dwell), carry: p.carry.map((b) => ({ ...b })), stats: { ...p.stats, walked: Math.round(p.stats.walked) } })),
    volleys: s.volleys.map((v) => ({ ...v })),
    boxes: s.boxes.map((b) => ({ ...b })),
    parcels: s.parcels.map((q) => ({ ...q, arriveAt: Math.round(q.arriveAt), sentAt: Math.round(q.sentAt) })),
    events: s.events.filter((e) => e.at >= s.t - 2500),
    options: { ...s.options },
    ranks: s.ranks ? [...s.ranks] : null,
    nextAmbientAt: Math.round(s.nextAmbientAt),
    nextBoxAt: Math.round(s.nextBoxAt),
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
  return !!s && typeof s === "object" && s.v === 2 && Array.isArray(s.players) && Array.isArray(s.volleys) && Array.isArray(s.boxes) && Array.isArray(s.parcels) && typeof s.t === "number";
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
    if (this.seen.size > 900) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.curr?.snap ?? null;
  }

  /** 지금 시뮬 시각 (최신 스냅샷 + 받은 뒤 흐른 시간, 최대 0.4초까지만 앞서) */
  simNow(now: number): number {
    if (!this.curr) return 0;
    if (this.curr.snap.phase === "gameOver") return this.curr.snap.t;
    return this.curr.snap.t + Math.min(400, now - this.curr.at);
  }

  private k(now: number): number {
    if (!this.curr || !this.prev) return 1;
    const span = Math.max(1, this.curr.at - this.prev.at);
    return Math.max(0, Math.min(1.2, (now - INTERP_MS - this.prev.at) / span));
  }

  /** 남의 캐릭터: 두 스냅샷 사이 보간 */
  player(seat: number, now: number): { x: number; y: number } | null {
    const c = this.curr?.snap.players[seat];
    if (!c) return null;
    const p = this.prev?.snap.players[seat];
    if (!p || Math.hypot(c.x - p.x, c.y - p.y) > 120) return { x: c.x, y: c.y };
    const k = this.k(now);
    return { x: p.x + (c.x - p.x) * k, y: p.y + (c.y - p.y) * k };
  }
}
