import { newerHost, type Term } from "../shared/room/hostWatch";
import { arenaOf, packCells, splat, unpackCells, type Arena } from "./arena";
import type { Ball, GameEvent, MatchState, PlayerState } from "./sim";

export { HOST_GRACE_MS, HOST_SILENT_MS, hostGoneAt, newerHost, startTicker, type Term } from "../shared/room/hostWatch";

/**
 * 방장 → 손님 스냅샷(~10번/초)과 받는 쪽 버퍼.
 * 칠한 칸은 4칸을 한 바이트로 눌러 매번 통째로 보낸다(큰 마당 3,264칸 = 약 1.1KB). 그래서 늦게 들어오거나
 * 새로고침해도 바닥이 어긋나지 않고, 방장이 나가면 손님이 마지막 스냅샷으로 판을 이어받는다.
 */
export type Snap = Omit<MatchState, "cells"> & { g: string; seq: number; term?: Term };

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function makeSnap(s: MatchState, seq: number): Snap {
  const { cells, ...rest } = s;
  return {
    ...rest,
    g: packCells(cells),
    seq,
    t: r1(s.t),
    phaseEnd: r1(s.phaseEnd),
    players: s.players.map(
      (p): PlayerState => ({
        ...p,
        x: r2(p.x),
        z: r2(p.z),
        vx: r2(p.vx),
        vz: r2(p.vz),
        face: r3(p.face),
        coast: Math.round(p.coast),
        hp: r1(p.hp),
        ink: r1(p.ink),
        special: r1(p.special),
        dist: r1(p.dist),
        hurtAt: Math.round(p.hurtAt),
        lastFireAt: Math.round(p.lastFireAt),
        nextFireAt: Math.round(p.nextFireAt),
        nextBombAt: Math.round(p.nextBombAt),
        outUntil: r1(p.outUntil),
        safeUntil: r1(p.safeUntil),
        stats: { ...p.stats, slid: r1(p.stats.slid) },
      }),
    ),
    balls: s.balls.map((b): Ball => ({ ...b, x: r2(b.x), z: r2(b.z), vx: r2(b.vx), vy: r2(b.vy), vz: r2(b.vz), t0: r1(b.t0), t1: r1(b.t1), r: r2(b.r) })),
    rains: s.rains.map((r) => ({ ...r, x: r2(r.x), z: r2(r.z), vx: r2(r.vx), vz: r2(r.vz), t0: r1(r.t0), until: r1(r.until), next: r1(r.next) })),
    cover: [...s.cover],
    wins: [...s.wins],
    teamSize: [...s.teamSize],
    events: s.events.filter((e) => e.at >= s.t - 1800),
    history: s.history,
    options: { ...s.options },
  };
}

/** 스냅샷을 다시 방장용 상태로 (방장 승계). 깊은 복사라 버퍼의 스냅샷과 섞이지 않는다 */
export function stateFromSnap(snap: Snap): MatchState {
  const { seq: _seq, term: _term, g, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  void _term;
  const a = arenaOf(rest.arena, rest.seatCount);
  return { ...rest, cells: unpackCells(g, a.cols * a.rows) };
}

export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && typeof s.g === "string" && Array.isArray(s.players) && Array.isArray(s.balls) && Array.isArray(s.rains) && typeof s.t === "number" && typeof s.arena === "number";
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
/** 내가 미리 칠해 둔 얼룩은 이만큼 뒤엔 방장이 알려 준 바닥만 믿는다 */
const GUESS_MS = 650;

interface Guess {
  x: number;
  z: number;
  r: number;
  team: number;
  until: number;
}

export class SnapBuffer {
  private cur: Snap | null = null;
  private hist: Snap[] = [];
  /** 내 기기 시각 − 방장 시각 */
  private off = 0;
  private gap = 60;
  private seen = new Set<number>();
  private base: Uint8Array = new Uint8Array(0);
  private shown: Uint8Array = new Uint8Array(0);
  private guesses: Guess[] = [];
  private dirty = true;
  /** 바닥이 바뀔 때마다 오른다 (그리는 쪽이 다시 그릴지 판단) */
  version = 0;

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
    if (reset) this.guesses = [];
    this.hist.push(snap);
    if (this.hist.length > HIST) this.hist.shift();
    if (!c || c.g !== snap.g || c.arena !== snap.arena) {
      const a = arenaOf(snap.arena, snap.seatCount);
      this.base = unpackCells(snap.g, a.cols * a.rows);
      this.dirty = true;
    }
    this.cur = snap;
    const fresh = snap.events.filter((e) => !this.seen.has(e.id));
    for (const e of fresh) this.seen.add(e.id);
    if (this.seen.size > 900) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.cur;
  }

  arena(): Arena | null {
    return this.cur ? arenaOf(this.cur.arena, this.cur.seatCount) : null;
  }

  /** 내 물감이 닿은 자리를 방장 대답 전에 먼저 칠해 보여 준다 */
  guess(x: number, z: number, r: number, team: number, now: number) {
    this.guesses.push({ x, z, r, team, until: now + GUESS_MS });
    this.dirty = true;
  }

  /** 지금 화면의 바닥 */
  cells(now: number): Uint8Array {
    const n = this.guesses.length;
    if (n > 0 && this.guesses[0].until < now) {
      this.guesses = this.guesses.filter((g) => g.until >= now);
      this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = false;
      this.version++;
      if (this.guesses.length === 0) this.shown = this.base;
      else {
        this.shown = this.base.slice();
        const a = this.arena();
        if (a) for (const g of this.guesses) splat(a, this.shown, g.x, g.z, g.r, g.team);
      }
    }
    return this.shown;
  }

  /** 남의 몸·물감을 그릴 시각 (조금 늦게) */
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
      if (!p || !q || Math.hypot(q.x - p.x, q.z - p.z) > 4) return { x: c.x, z: c.z, face: c.face };
      const k = Math.max(0, Math.min(1.25, (t - a.t) / Math.max(1, b.t - a.t)));
      return { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k, face: lerpAngle(p.face, q.face, Math.min(1, k)) };
    }
    const o = h[0]?.players[seat] ?? c;
    return { x: o.x, z: o.z, face: o.face };
  }
}
