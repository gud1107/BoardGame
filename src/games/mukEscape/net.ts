import { newerHost, type Term } from "../shared/room/hostWatch";
import type { GameEvent, MatchState, PlayerState } from "./sim";

export { HOST_GRACE_MS, HOST_SILENT_MS, hostGoneAt, newerHost, startTicker, type Term } from "../shared/room/hostWatch";

/**
 * 방장 → 손님 스냅샷(~10번/초)과 받는 쪽 버퍼.
 * 스냅샷은 `MatchState` 전체라 방장이 나가면 손님이 마지막 스냅샷으로 판을 이어받는다.
 * 할머니의 칼질은 씨앗에서 나오므로 보내지 않고, 사람이 놓은 칼(`hand`)만 담긴다.
 */
export type Snap = MatchState & { seq: number; term?: Term };

const r2 = (v: number) => Math.round(v * 100) / 100;

export function makeSnap(s: MatchState, seq: number): Snap {
  return {
    ...s,
    seq,
    t: Math.round(s.t * 10) / 10,
    charge: r2(s.charge),
    players: s.players.map((p): PlayerState => ({ ...p, x: r2(p.x), v: r2(p.v), pct: r2(p.pct), at: Math.round(p.at), poly: p.poly.map((v) => Math.round(v * 1000) / 1000), stats: { ...p.stats } })),
    hand: s.hand.map((c) => ({ ...c, x: r2(c.x), z: r2(c.z), a: r2(c.a) })),
    events: s.events.filter((e) => e.at >= s.t - 1500),
    history: s.history.map((h) => ({ ...h })),
    options: { ...s.options },
  };
}

/** 스냅샷을 다시 방장용 상태로 (방장 승계). 깊은 복사라 버퍼의 스냅샷과 섞이지 않는다. */
export function stateFromSnap(snap: Snap): MatchState {
  const { seq: _seq, term: _term, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  void _term;
  return rest;
}

export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.players) && Array.isArray(s.hand) && typeof s.t === "number" && typeof s.runAt === "number";
}

const HIST = 8;

export class SnapBuffer {
  private hist: Snap[] = [];
  /** 도착 시각 − snap.t (가장 빨리 온 패킷 기준) */
  private offset: number | null = null;
  private seen = new Set<number>();
  private shown = 0;

  /** 새 스냅샷 넣기 → 처음 보는 이벤트들 */
  push(snap: Snap, now: number): GameEvent[] {
    const cur = this.latest();
    // 옛 방장이 돌아와 보내는 스냅샷은 버린다
    if (cur && newerHost(cur.term, snap.term)) return [];
    const handed = !!cur && newerHost(snap.term, cur.term);
    if (cur && !handed && snap.seed === cur.seed && snap.seq <= cur.seq && snap.t <= cur.t) return [];
    if (cur && (handed || snap.seed !== cur.seed)) {
      if (snap.seed !== cur.seed) this.seen.clear();
      this.hist = [];
      this.offset = null;
      this.shown = 0;
    }
    const o = now - snap.t;
    if (this.offset === null || o < this.offset || o - this.offset > 900) this.offset = o;
    else this.offset += (o - this.offset) * 0.02;
    this.hist.push(snap);
    if (this.hist.length > HIST) this.hist.shift();
    const fresh = snap.events.filter((e) => !this.seen.has(e.id));
    for (const e of fresh) this.seen.add(e.id);
    if (this.seen.size > 600) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.hist.length ? this.hist[this.hist.length - 1] : null;
  }

  /** 방장 시계의 지금 추정. 칼질은 미리 다 알고 있으므로 소식이 1.5초 늦어도 화면은 계속 흐른다. 뒤로 가지 않는다 */
  hostNow(now: number): number {
    const cur = this.latest();
    if (!cur || this.offset === null) return 0;
    this.shown = Math.max(this.shown, Math.min(cur.t + 1500, now - this.offset));
    return this.shown;
  }

  /** 남의 묵: 스냅샷 사이를 120ms 늦게 이어 그린다 */
  x(seat: number, now: number): number {
    const h = this.hist;
    const cur = this.latest();
    if (!cur || this.offset === null) return 0;
    const t = now - this.offset - 120;
    let i = h.length - 1;
    while (i > 0 && h[i - 1].t > t) i--;
    const b = h[i].players[seat];
    const a = i > 0 ? h[i - 1].players[seat] : b;
    if (!a || !b) return 0;
    if (i === 0 || h[i].round !== h[i - 1].round) return b.x;
    return a.x + (b.x - a.x) * Math.max(0, Math.min(1, (t - h[i - 1].t) / Math.max(1, h[i].t - h[i - 1].t)));
  }
}
