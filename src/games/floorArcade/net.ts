import { newerHost, type Term } from "../shared/room/hostWatch";
import type { GameEvent, Mark, MarkKind, MatchState, PlayerState } from "./sim";

export { HOST_GRACE_MS, HOST_SILENT_MS, hostGoneAt, newerHost, startTicker, type Term } from "../shared/room/hostWatch";

/**
 * 방장 → 손님 스냅샷(~10번/초)과 받는 쪽 버퍼.
 * 바닥 무늬는 씨앗(`segs`)만 보내면 모두가 똑같이 계산하므로 아주 작다. 칸 위의 표시는 숫자 5개씩 이어 붙인다.
 * 늦게 들어오거나 새로고침해도 그대로 이어지고, 방장이 나가면 손님이 마지막 스냅샷으로 경기를 이어받는다.
 */
export type Snap = Omit<MatchState, "marks"> & { mk: number[]; seq: number; term?: Term };

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

const packMarks = (m: Mark[]) => m.flatMap((q) => [q.id, q.i, q.k, q.s, q.until]);
export function unpackMarks(v: number[]): Mark[] {
  const out: Mark[] = [];
  for (let k = 0; k + 4 < v.length; k += 5) out.push({ id: v[k], i: v[k + 1], k: v[k + 2] as MarkKind, s: v[k + 3], until: v[k + 4] });
  return out;
}

export function makeSnap(s: MatchState, seq: number): Snap {
  const { marks, ...rest } = s;
  return {
    ...rest,
    mk: packMarks(marks),
    seq,
    t: r1(s.t),
    phaseEnd: r1(s.phaseEnd),
    nextSpawn: Math.round(s.nextSpawn),
    players: s.players.map(
      (p): PlayerState => ({
        ...p,
        x: r2(p.x),
        y: r2(p.y),
        z: r2(p.z),
        vx: r2(p.vx),
        vy: r2(p.vy),
        vz: r2(p.vz),
        face: r2(p.face),
        air: Math.round(p.air),
        jb: Math.round(p.jb),
        stun: Math.round(p.stun),
        outUntil: Math.round(p.outUntil),
        hitAt: Math.round(p.hitAt),
        shoveAt: Math.round(p.shoveAt),
        kx: r2(p.kx),
        kz: r2(p.kz),
        stats: { ...p.stats },
      }),
    ),
    balls: s.balls.map((b) => ({ ...b, x: r2(b.x), z: r2(b.z), vx: r2(b.vx), vz: r2(b.vz), t0: r1(b.t0) })),
    opens: s.opens.map((o) => ({ ...o })),
    arrived: [...s.arrived],
    events: s.events.filter((e) => e.at >= s.t - 1800),
  };
}

/** 스냅샷을 다시 방장용 상태로 (방장 승계). 깊은 복사라 버퍼의 스냅샷과 섞이지 않는다 */
export function stateFromSnap(snap: Snap): MatchState {
  const { seq: _seq, term: _term, mk, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  void _term;
  return { ...rest, marks: unpackMarks(mk) };
}

export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.mk) && Array.isArray(s.players) && Array.isArray(s.segs) && Array.isArray(s.opens) && Array.isArray(s.balls) && typeof s.t === "number";
}

export interface Pose {
  x: number;
  y: number;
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
  private marks: Mark[] = [];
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
    const reset = !c || handed || snap.seed !== c.seed || snap.round !== c.round || snap.t < c.t;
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
    this.marks = unpackMarks(snap.mk);
    const fresh = snap.events.filter((e) => !this.seen.has(e.id));
    for (const e of fresh) this.seen.add(e.id);
    if (this.seen.size > 900) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.cur;
  }
  /** 칸 위의 표시들 */
  markList(): Mark[] {
    return this.marks;
  }

  /** 남의 몸을 그릴 시각 (조금 늦게) */
  simNow(now: number): number {
    return this.simLive(now) - Math.max(DELAY_MIN, Math.min(160, this.gap * 1.25));
  }

  /** 지금의 방장 시각 추정 */
  simLive(now: number): number {
    return this.cur ? Math.min(this.cur.t + 500, now - this.off) : 0;
  }

  body(seat: number, now: number): Pose | null {
    const c = this.cur?.players[seat];
    if (!c) return null;
    const t = this.simNow(now);
    const h = this.hist;
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1];
      if (a.t > t) continue;
      const b = h[i];
      const p = a.players[seat];
      const q = b.players[seat];
      // 방장이 자리를 옮긴 사이는 잇지 않는다
      if (!p || !q || Math.hypot(q.x - p.x, q.z - p.z) > 3 || q.y - p.y > 2.5) return { x: c.x, y: c.y, z: c.z, face: c.face };
      const k = Math.max(0, Math.min(1.25, (t - a.t) / Math.max(1, b.t - a.t)));
      return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k, face: lerpAngle(p.face, q.face, Math.min(1, k)) };
    }
    const o = h[0]?.players[seat] ?? c;
    return { x: o.x, y: o.y, z: o.z, face: o.face };
  }
}
