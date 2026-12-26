import { moveBall, type Ball } from "./physics";
import type { GameEvent, MatchState, PlayerState } from "./sim";

/**
 * 방장 → 손님 스냅샷(~10번/초)과 받는 쪽 버퍼.
 *
 * 스냅샷은 `MatchState` 전체(좌표만 반올림)라서 방장이 나가면 손님 하나가 마지막 스냅샷으로 판을 이어받는다.
 * - 남의 몸: 시뮬 시각 축으로 두 스냅샷 사이를 보간(조금 늦게) — 패킷이 들쭉날쭉해도 튀지 않는다.
 * - 내 몸: 최신 스냅샷 + 속도로 조금 앞서.
 * - 공: 최신 스냅샷에서 지금까지 `moveBall`로 굴려 본 자리 — 벽에 튕기는 것까지 방장과 같다.
 */

export type Snap = MatchState & { seq: number };

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function makeSnap(s: MatchState, seq: number): Snap {
  return {
    ...s,
    seq,
    t: Math.round(s.t * 10) / 10,
    players: s.players.map(
      (p): PlayerState => ({
        ...p,
        x: r2(p.x),
        z: r2(p.z),
        y: r2(p.y),
        vx: r2(p.vx),
        vz: r2(p.vz),
        vy: r2(p.vy),
        face: r2(p.face),
        aim: r3(p.aim),
        owned: { ...p.owned },
        up: { ...p.up },
        stats: { ...p.stats },
      }),
    ),
    balls: s.balls.map((b) => ({ ...b, x: r3(b.x), z: r3(b.z), vx: r3(b.vx), vz: r3(b.vz), born: Math.round(b.born) })),
    aims: s.aims.map((a) => ({ ...a, x: r2(a.x), z: r2(a.z), vx: r3(a.vx), vz: r3(a.vz) })),
    coins: s.coins.map((c) => ({ ...c, x: r2(c.x), z: r2(c.z) })),
    events: s.events.filter((e) => e.at >= s.t - 1500),
    options: { ...s.options },
  };
}

/** 스냅샷을 다시 방장용 상태로 (방장 승계). 깊은 복사라 버퍼의 스냅샷과 섞이지 않는다. */
export function stateFromSnap(snap: Snap): MatchState {
  const { seq: _seq, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  return rest;
}

export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.players) && Array.isArray(s.balls) && Array.isArray(s.aims) && typeof s.t === "number";
}

const HIST = 16;
const DELAY_MIN = 45;
const DELAY_MAX = 220;

export interface Pose {
  x: number;
  y: number;
  z: number;
  face: number;
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

const poseOf = (p: PlayerState): Pose => ({ x: p.x, y: p.y, z: p.z, face: p.face });

export class SnapBuffer {
  private hist: Snap[] = [];
  private lastAt = 0;
  /** 도착 시각 − snap.t (가장 빨리 온 패킷 기준) */
  private offset: number | null = null;
  private gap = 100;
  private seen = new Set<number>();
  private mine: { seat: number; x: number; y: number; z: number; face: number; at: number; round: number } | null = null;
  private ballCache: { at: number; seq: number; list: Ball[] } = { at: -1, seq: -1, list: [] };

  /** 새 스냅샷 넣기 → 처음 보는 이벤트들 */
  push(snap: Snap, now: number): GameEvent[] {
    const cur = this.latest();
    if (cur && snap.seed === cur.seed && snap.seq <= cur.seq && snap.t <= cur.t) return [];
    if (cur && snap.seed !== cur.seed) {
      this.hist = [];
      this.offset = null;
      this.mine = null;
      this.seen.clear();
    }
    if (cur && snap.seed === cur.seed) {
      const d = now - this.lastAt;
      if (d > 0 && d < 1000) this.gap += (d - this.gap) * 0.1;
    }
    const o = now - snap.t;
    if (this.offset === null || o < this.offset) this.offset = o;
    else if (o - this.offset > 600) this.offset = o;
    else this.offset += (o - this.offset) * 0.03;
    this.lastAt = now;
    this.hist.push(snap);
    if (this.hist.length > HIST) this.hist.shift();
    const fresh = snap.events.filter((e) => !this.seen.has(e.id));
    for (const e of fresh) this.seen.add(e.id);
    if (this.seen.size > 900) this.seen = new Set(snap.events.map((e) => e.id));
    return fresh;
  }

  latest(): Snap | null {
    return this.hist.length ? this.hist[this.hist.length - 1] : null;
  }

  private delay(): number {
    return Math.max(DELAY_MIN, Math.min(DELAY_MAX, this.gap * 1.2 + 20));
  }

  /** 방장 시뮬 시계의 지금 추정 (최신 스냅샷보다 300ms 넘게 앞서지 않게) */
  hostNow(now: number): number {
    const cur = this.latest();
    if (!cur || this.offset === null) return 0;
    return Math.max(cur.t, Math.min(cur.t + 300, now - this.offset));
  }

  /** 지금 화면에 그릴 공들 (한 프레임에 여러 번 불려도 같은 배열) */
  balls(now: number): Ball[] {
    const cur = this.latest();
    if (!cur) return [];
    const c = this.ballCache;
    if (c.at === now && c.seq === cur.seq) return c.list;
    const moving = cur.phase === "fight" || cur.phase === "roundEnd";
    let left = moving ? (this.hostNow(now) - cur.t) / 1000 : 0;
    const list = cur.balls.map((b) => ({ ...b }));
    let t = cur.t;
    while (left > 1e-4) {
      const dt = Math.min(1 / 60, left);
      for (const b of list) moveBall(b, dt, t, cur.arena);
      left -= dt;
      t += dt * 1000;
    }
    this.ballCache = { at: now, seq: cur.seq, list };
    return list;
  }

  /** 남의 몸: 그릴 시각을 감싸는 두 스냅샷 사이 보간 */
  body(seat: number, now: number): Pose | null {
    const h = this.hist;
    const cur = this.latest();
    const c = cur?.players[seat];
    if (!cur || !c || this.offset === null) return null;
    const t = Math.min(cur.t + 400, now - this.offset - this.delay());
    let i = h.length - 1;
    while (i > 0 && h[i - 1].t > t) i--;
    if (i === 0 && t < cur.t) return poseOf(h[0].players[seat] ?? c);
    if (t >= cur.t) {
      const ex = cur.phase === "fight" ? Math.min(120, t - cur.t) / 1000 : 0;
      return { x: c.x + c.vx * ex, y: c.y, z: c.z + c.vz * ex, face: c.face };
    }
    const a = h[i - 1];
    const b = h[i];
    const pa = a.players[seat];
    const pb = b.players[seat];
    if (!pa || !pb) return poseOf(c);
    // 라운드가 바뀌었거나 순간이동하면 끊어서
    if (a.round !== b.round || Math.hypot(pb.x - pa.x, pb.z - pa.z) > 2.4) return poseOf(pb);
    const k = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
    return { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, z: pa.z + (pb.z - pa.z) * k, face: lerpAngle(pa.face, pb.face, k) };
  }

  /** 내 몸: 최신 스냅샷 + 속도로 최대 150ms 앞서. 새 스냅샷마다 튀지 않게 빠르게 따라간다 */
  ahead(seat: number, now: number): Pose | null {
    const cur = this.latest();
    const c = cur?.players[seat];
    if (!cur || !c) return null;
    if (cur.phase !== "fight" || !c.alive) {
      this.mine = null;
      return this.body(seat, now);
    }
    const dt = Math.max(0, Math.min(150, now - this.lastAt)) / 1000;
    const tx = c.x + c.vx * dt;
    const tz = c.z + c.vz * dt;
    const m = this.mine;
    if (!m || m.seat !== seat || m.round !== cur.round || Math.hypot(tx - m.x, tz - m.z) > 2.2) {
      this.mine = { seat, x: tx, y: c.y, z: tz, face: c.face, at: now, round: cur.round };
      return { x: tx, y: c.y, z: tz, face: c.face };
    }
    const step = now - m.at;
    if (step > 2) {
      const k = 1 - Math.exp(-Math.min(100, step) / 35);
      m.x += (tx - m.x) * k;
      m.y += (c.y - m.y) * k;
      m.z += (tz - m.z) * k;
      m.face = lerpAngle(m.face, c.face, Math.min(1, k * 1.5));
      m.at = now;
    }
    return { x: m.x, y: m.y, z: m.z, face: m.face };
  }

  /** 나는 앞서, 남은 부드럽게 */
  pose(seat: number, me: number, now: number): Pose | null {
    return seat === me ? this.ahead(seat, now) : this.body(seat, now);
  }
}
