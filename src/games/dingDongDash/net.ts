import { newerHost, type Term } from "../shared/room/hostWatch";
import type { GameEvent, MatchState, PlayerState } from "./sim";

export { HOST_GRACE_MS, HOST_SILENT_MS, hostGoneAt, newerHost, startTicker, type Term } from "../shared/room/hostWatch";

/** 방장 → 손님 스냅샷(~10번/초)과 받는 쪽 버퍼. 판 전체가 들어 있어 새로고침·방장 승계가 그대로 된다 */
export type Snap = MatchState & { seq: number; term?: Term };

const r0 = Math.round;
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function makeSnap(s: MatchState, seq: number): Snap {
  return {
    ...s,
    seq,
    t: r1(s.t),
    phaseStart: r1(s.phaseStart),
    phaseEnd: r1(s.phaseEnd),
    rangAt: r1(s.rangAt),
    tellUntil: r1(s.tellUntil),
    nextFake: r1(s.nextFake),
    players: s.players.map(
      (p): PlayerState => ({
        ...p,
        x: r2(p.x),
        z: r2(p.z),
        vx: r2(p.vx),
        vz: r2(p.vz),
        face: r2(p.face),
        stam: r1(p.stam),
        lunge: r0(p.lunge),
        rec: r0(p.rec),
        cd: r0(p.cd),
        straight: r0(p.straight),
        nerve: r1(p.nerve),
        nextBell: r0(p.nextBell),
        slowUntil: r0(p.slowUntil),
        stunUntil: r0(p.stunUntil),
        safeUntil: r0(p.safeUntil),
        cloakUntil: r0(p.cloakUntil),
        cloakNext: r0(p.cloakNext),
        nextBanana: r0(p.nextBanana),
        nextSlipper: r0(p.nextSlipper),
        nextYell: r0(p.nextYell),
        aug: [...p.aug],
        stats: { ...p.stats },
      }),
    ),
    hides: s.hides.map((h) => ({ openAt: r0(h.openAt), count: h.count })),
    bins: s.bins.map(r0),
    traps: s.traps.map((t) => ({ ...t, x: r2(t.x), z: r2(t.z), until: r0(t.until), again: r0(t.again) })),
    shots: s.shots.map((o) => ({ ...o, x: r2(o.x), z: r2(o.z), vx: r2(o.vx), vz: r2(o.vz), t0: r0(o.t0), until: r0(o.until) })),
    dogs: s.dogs.map((d) => ({ ...d, x: r2(d.x), z: r2(d.z), vx: r2(d.vx), vz: r2(d.vz), restUntil: r0(d.restUntil) })),
    events: [...s.events],
    order: [...s.order],
    history: [...s.history],
    options: { ...s.options },
  };
}

/** 스냅샷을 다시 방장용 상태로 (방장 승계). 깊은 복사라 버퍼의 스냅샷과 섞이지 않는다 */
export function stateFromSnap(snap: Snap): MatchState {
  const { seq: _seq, term: _term, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  void _term;
  return rest;
}

export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.players) && Array.isArray(s.hides) && Array.isArray(s.traps) && Array.isArray(s.dogs) && typeof s.t === "number" && typeof s.place === "number";
}

export interface Pose {
  x: number;
  z: number;
  face: number;
}

function lerpAngle(a: number, b: number, k: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * k;
}

const HIST = 8;
const DELAY_MIN = 45;

export class SnapBuffer {
  private cur: Snap | null = null;
  private hist: Snap[] = [];
  /** 내 기기 시각 − 방장 시각 */
  private off = 0;
  private gap = 60;
  private seen = new Set<number>();

  push(snap: Snap, now: number): GameEvent[] {
    const c = this.cur;
    // 옛 방장이 돌아와 보내는 스냅샷은 버린다
    if (c && newerHost(c.term, snap.term)) return [];
    const handed = !!c && newerHost(snap.term, c.term);
    if (c && !handed && snap.seed === c.seed && snap.seq <= c.seq && snap.t <= c.t) return [];
    const reset = !c || handed || snap.seed !== c.seed || snap.t < c.t;
    if (c && snap.seed !== c.seed) this.seen.clear();
    const sample = now - snap.t;
    if (reset || Math.abs(sample - this.off) > 350) {
      this.off = sample;
      this.hist = [];
    } else {
      this.off += (sample - this.off) * (sample < this.off ? 0.25 : 0.04);
      if (c) this.gap += (Math.min(250, snap.t - c.t) - this.gap) * 0.12;
    }
    this.hist.push(snap);
    if (this.hist.length > HIST) this.hist.shift();
    this.cur = snap;
    const fresh = snap.events.filter((e) => !this.seen.has(e.id));
    for (const e of fresh) this.seen.add(e.id);
    if (this.seen.size > 900) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.cur;
  }

  /** 남의 몸을 그릴 시각 (조금 늦게) */
  simNow(now: number): number {
    return this.simLive(now) - Math.max(DELAY_MIN, Math.min(160, this.gap * 1.25));
  }

  /** 지금의 방장 시각 추정 */
  simLive(now: number): number {
    return this.cur ? Math.min(this.cur.t + 500, now - this.off) : 0;
  }

  private between(now: number): { a: Snap; b: Snap; k: number } | null {
    const t = this.simNow(now);
    const h = this.hist;
    for (let i = h.length - 1; i > 0; i--) {
      if (h[i - 1].t > t) continue;
      return { a: h[i - 1], b: h[i], k: Math.max(0, Math.min(1.25, (t - h[i - 1].t) / Math.max(1, h[i].t - h[i - 1].t))) };
    }
    return null;
  }

  body(seat: number, now: number): Pose | null {
    const c = this.cur?.players[seat];
    if (!c) return null;
    const w = this.between(now);
    const p = w?.a.players[seat];
    const q = w?.b.players[seat];
    if (!w || !p || !q) {
      const o = this.hist[0]?.players[seat] ?? c;
      return { x: o.x, z: o.z, face: o.face };
    }
    if (Math.hypot(q.x - p.x, q.z - p.z) > 3) return { x: c.x, z: c.z, face: c.face };
    return { x: p.x + (q.x - p.x) * w.k, z: p.z + (q.z - p.z) * w.k, face: lerpAngle(p.face, q.face, Math.min(1, w.k)) };
  }

  dog(i: number, now: number): (Pose & { speed: number; rest: boolean }) | null {
    const c = this.cur;
    const d = c?.dogs[i];
    if (!c || !d) return null;
    const w = this.between(now);
    const p = w?.a.dogs[i] ?? d;
    const q = w?.b.dogs[i] ?? d;
    const k = w?.k ?? 1;
    return { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k, face: Math.atan2(d.vz, d.vx), speed: Math.hypot(d.vx, d.vz), rest: c.t < d.restUntil };
  }
}
