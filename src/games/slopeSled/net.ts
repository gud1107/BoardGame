import { newerHost, type Term } from "../shared/room/hostWatch";
import { GRAV } from "./data";
import { finishOf, running, type GameEvent, type MatchState, type PlayerState } from "./sim";
import type { Body, Other } from "./body";

export { HOST_GRACE_MS, HOST_SILENT_MS, hostGoneAt, newerHost, startTicker, type Term } from "../shared/room/hostWatch";

/**
 * 방장 → 손님 스냅샷(~10번/초)과 받는 쪽 버퍼.
 * 스냅샷은 `MatchState` 전체라 방장이 나가면 손님이 마지막 스냅샷으로 판을 이어받는다. 지형은 씨앗에서 나오므로 보내지 않는다.
 * 썰매는 빨라서(24m/s) 남의 썰매를 늦게 그리면 몇 미터 뒤에 보인다 → **마지막 소식 + 속도로 지금까지 앞으로 밀어** 그린다.
 */
export type Snap = MatchState & { seq: number; term?: Term };

const r2 = (v: number) => Math.round(v * 100) / 100;

/** 소수 둘째 자리까지만 (숫자가 아닌 값은 그대로) */
export function roundBody<T extends Body>(b: T): T {
  const out = { ...b } as Record<string, unknown>;
  for (const k in out) if (typeof out[k] === "number") out[k] = r2(out[k] as number);
  return out as T;
}

export function makeSnap(s: MatchState, seq: number): Snap {
  return {
    ...s,
    seq,
    t: Math.round(s.t * 10) / 10,
    avaS: r2(s.avaS),
    avaV: r2(s.avaV),
    players: s.players.map((p): PlayerState => ({ ...roundBody(p), stats: { ...p.stats } })),
    balls: s.balls.map((b) => ({ ...b })),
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
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.players) && Array.isArray(s.balls) && typeof s.t === "number" && typeof s.runAt === "number" && typeof s.avaS === "number";
}

export interface Pose {
  s: number;
  x: number;
  y: number;
  v: number;
  vx: number;
}

/** 남의 썰매를 최대 이만큼 앞으로 민다 */
const LEAD_MAX_MS = 450;

export class SnapBuffer {
  private cur: Snap | null = null;
  /** 도착 시각 − snap.t (가장 빨리 온 패킷 기준) */
  private offset: number | null = null;
  private seen = new Set<number>();
  private shown = 0;
  private poses = new Map<number, Pose & { at: number; key: string }>();
  private ava: { s: number; at: number; round: number } | null = null;

  /** 새 스냅샷 넣기 → 처음 보는 이벤트들 */
  push(snap: Snap, now: number): GameEvent[] {
    const cur = this.cur;
    // 옛 방장이 돌아와 보내는 스냅샷은 버린다
    if (cur && newerHost(cur.term, snap.term)) return [];
    const handed = !!cur && newerHost(snap.term, cur.term);
    if (cur && !handed && snap.seed === cur.seed && snap.seq <= cur.seq && snap.t <= cur.t) return [];
    if (cur && (handed || snap.seed !== cur.seed)) {
      if (snap.seed !== cur.seed) {
        this.seen.clear();
        this.poses.clear();
        this.ava = null;
      }
      this.offset = null;
      this.shown = 0;
    }
    const o = now - snap.t;
    if (this.offset === null || o < this.offset || o - this.offset > 900) this.offset = o;
    else this.offset += (o - this.offset) * 0.02;
    this.cur = snap;
    const fresh = snap.events.filter((e) => !this.seen.has(e.id));
    for (const e of fresh) this.seen.add(e.id);
    if (this.seen.size > 600) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.cur;
  }

  /** 방장 시계의 지금 추정. 소식이 1.2초 늦어도 내 썰매는 계속 달린다. 뒤로 가지 않는다 */
  hostNow(now: number): number {
    if (!this.cur || this.offset === null) return 0;
    this.shown = Math.max(this.shown, Math.min(this.cur.t + 1200, now - this.offset));
    return this.shown;
  }

  /** 눈사태 앞머리 (스냅샷 사이를 매끄럽게) */
  avalanche(now: number): number {
    const c = this.cur;
    if (!c) return -99;
    const t = this.hostNow(now);
    const live = c.phase === "run" || c.phase === "settle";
    const want = c.avaS + (live ? (c.avaV * Math.min(600, t - c.t)) / 1000 : 0);
    const a = this.ava;
    if (!a || a.round !== c.round || Math.abs(a.s - want) > 12) this.ava = { s: want, at: now, round: c.round };
    else {
      const dt = Math.min(0.1, (now - a.at) / 1000);
      a.s += (live ? c.avaV : 0) * dt;
      a.s += (want - a.s) * (1 - Math.exp(-dt * 6));
      a.at = now;
    }
    return this.ava!.s;
  }

  /** 남의 썰매: 마지막 소식에서 속도만큼 앞으로 밀고, 그리던 자리에서 부드럽게 따라간다 */
  pose(seat: number, now: number): Pose | null {
    const c = this.cur;
    const p = c?.players[seat];
    if (!c || !p) return null;
    const t = this.hostNow(now) - c.runAt;
    const moving = running(p) && c.phase !== "countdown" && t >= p.downUntil && t >= p.fallUntil;
    const lead = moving ? Math.max(0, Math.min(LEAD_MAX_MS, t - p.at)) / 1000 : 0;
    let y = Math.max(-7, p.y);
    if (p.air) y = Math.max(0, p.y + p.vy * lead - (GRAV * lead * lead) / 2);
    const goal = finishOf(c.options);
    const want: Pose = { s: p.s + p.v * lead, x: p.x + p.vx * lead * 0.6, y, v: p.v, vx: p.vx };
    if (goal !== null && !p.doneAt && p.s < goal) want.s = Math.min(want.s, goal + 6);
    const key = `${c.seed}:${c.round}`;
    const o = this.poses.get(seat);
    if (!o || o.key !== key || Math.abs(o.s - want.s) > 14) {
      this.poses.set(seat, { ...want, at: now, key });
      return want;
    }
    const dt = Math.min(0.1, Math.max(0, (now - o.at) / 1000));
    const k = 1 - Math.exp(-dt * 9);
    const n = {
      s: o.s + (moving ? want.v * dt : 0),
      x: o.x + (moving ? want.vx * dt * 0.6 : 0),
      y: p.air ? o.y + (want.y - o.y) * Math.min(1, dt * 18) : want.y + (o.y - want.y) * Math.exp(-dt * 20),
      v: want.v,
      vx: o.vx + (want.vx - o.vx) * Math.min(1, dt * 10),
      at: now,
      key,
    };
    n.s += (want.s - n.s) * k;
    n.x += (want.x - n.x) * k;
    this.poses.set(seat, n);
    return n;
  }

  /** 내 썰매가 부딪히거나 밀 수 있는 상대들 — 화면에 보이는 자리 그대로 */
  others(mySeat: number, now: number): Other[] {
    const c = this.cur;
    if (!c) return [];
    const t = this.hostNow(now) - c.runAt;
    const out: Other[] = [];
    for (const p of c.players) {
      if (p.seat === mySeat) continue;
      const q = this.pose(p.seat, now);
      if (q) out.push({ seat: p.seat, s: q.s, x: q.x, y: Math.max(0, q.y), v: q.v, on: running(p) && t >= p.downUntil && t >= p.fallUntil });
    }
    return out;
  }
}
