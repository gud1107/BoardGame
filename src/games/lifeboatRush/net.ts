import { HP_MAX } from "./data";
import type { GameEvent, MatchState, PlayerState } from "./sim";

/**
 * 방장 → 손님 스냅샷 (~10번/초)과 받는 쪽 보간 버퍼.
 *
 * 스냅샷은 `MatchState` 전체(좌표만 반올림)라서 방장이 나가면 손님 하나가 마지막 스냅샷으로
 * 판을 이어받을 수 있다(`LifeboatRushGame`의 방장 승계). 남의 몸은 두 스냅샷 사이를 110ms 늦게
 * 그리고, 내 몸은 최신 스냅샷 + 속도로 조금 앞서 그려 입력 지연을 덜 느끼게 한다.
 * 보트 인원·잠금·판정은 방장이 확정한 값만 보여 준다 — 손님 화면이 먼저 "탔다"고 하지 않는다.
 */

export type Snap = MatchState & { seq: number };

const r2 = (v: number) => Math.round(v * 100) / 100;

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
        vx: r2(p.vx),
        vz: r2(p.vz),
        face: r2(p.face),
        stats: { ...p.stats },
      }),
    ),
    boats: s.boats.map((b) => ({ ...b })),
    call: s.call ? { ...s.call, open: [...s.call.open] } : null,
    events: s.events.filter((e) => e.at >= s.t - 2500),
    options: { ...s.options },
    ranks: s.ranks ? [...s.ranks] : null,
  };
}

/** 스냅샷을 다시 방장용 상태로 (방장 승계). 깊은 복사라 버퍼의 스냅샷과 섞이지 않는다. */
export function stateFromSnap(snap: Snap): MatchState {
  const { seq: _seq, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  // 👊 공격이 없던 예전 화면의 방장에게서 이어받아도 체력이 비지 않게
  for (const p of rest.players) {
    p.hp ??= HP_MAX;
    p.hurt ??= false;
    p.guardUntil ??= 0;
    p.healAt ??= -1;
    p.punchCdAt ??= 0;
    for (const k of ["punches", "punchHits", "downs", "knocked", "heals"] as const) p.stats[k] ??= 0;
  }
  rest.options.fight ??= false;
  return rest;
}

/** 받은 스냅샷이 쓸 만한 모양인가 (깨진 패킷 거르기) */
export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.players) && Array.isArray(s.boats) && typeof s.t === "number" && typeof s.round === "number";
}

/** 남의 몸을 그리는 지연 = 스냅샷 간격 × 1.2 + 여유 (방장 33ms 틱 → ~60ms, 손님 100ms → ~140ms) */
const DELAY_MIN = 45;
const DELAY_MAX = 220;
const HIST = 16;

export interface Pose {
  x: number;
  z: number;
  face: number;
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/**
 * 받은 스냅샷 기록(최근 16개)과 보간.
 *
 * 예전엔 직전·최신 두 개만 두고 "도착 시각 − 110ms"로 보간했는데, 방장은 33ms마다 넣으니 보간 비율이
 * 늘 0이라 남의 몸이 30Hz로 뚝뚝 끊겼고(연습 모드 = 전부 방장), 손님은 패킷 도착이 들쭉날쭉하면 튀었다.
 * 이제는 **시뮬 시각(snap.t) 축**으로 보간한다: 도착 시각 − snap.t의 최솟값(= 가장 빠른 전달)을
 * 시계 차이로 잡고, 거기서 "스냅샷 간격 × 1.2 + 여유"만큼 늦은 시각을 감싸는 두 스냅샷 사이를 그린다.
 * 늦게 온 패킷은 그냥 기록 사이에 끼워질 뿐이라 화면이 튀지 않는다.
 */
export class SnapBuffer {
  private hist: Snap[] = [];
  /** 최신 스냅샷이 도착한 시각 (performance.now) */
  private lastAt = 0;
  /** 도착 시각 − snap.t (가장 빨리 온 패킷 기준, 천천히 따라 올라간다) */
  private offset: number | null = null;
  /** 스냅샷 도착 간격 평균 (ms) */
  private gap = 100;
  private seen = new Set<number>();
  /** 내 몸 화면 위치 (부드럽게 따라가기) */
  private mine: { seat: number; x: number; z: number; face: number; at: number; round: number } | null = null;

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
    // 방장이 멈췄다 돌아오는 등 계속 늦게 오면(탭 백그라운드) 따라 올라간다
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

  /** 남의 몸을 그리는 지연 (ms) */
  delay(): number {
    return Math.max(DELAY_MIN, Math.min(DELAY_MAX, this.gap * 1.2 + 20));
  }

  /** 방장 시뮬 시계의 지금 추정 (그리기 지연 없이) — 기기마다 같은 순간에 같은 값이 되도록 (심장 맥동 박자 맞추기) */
  hostNow(now: number): number {
    return this.offset === null ? 0 : now - this.offset;
  }

  /** 화면에 그릴 시뮬 시각 (남의 몸 기준: delay()만큼 늦게, 최신 스냅샷보다 400ms 넘게 앞서진 않게) */
  simNow(now: number): number {
    const cur = this.latest();
    if (!cur || this.offset === null) return 0;
    return Math.min(cur.t + 400, now - this.offset - this.delay());
  }

  /** 남의 몸: 그릴 시각을 감싸는 두 스냅샷 사이 보간 (라운드가 바뀌어 자리를 옮긴 순간·순간이동은 끊어서) */
  body(seat: number, now: number): Pose | null {
    const h = this.hist;
    const cur = this.latest();
    const c = cur?.players[seat];
    if (!cur || !c) return null;
    const t = this.simNow(now);
    let i = h.length - 1;
    while (i > 0 && h[i - 1].t > t) i--;
    // h[i-1].t <= t < h[i].t (또는 맨 끝·맨 앞)
    if (i === 0 || t >= cur.t) {
      // 기록보다 앞(최신을 넘어섬): 최신에서 속도로 최대 120ms 앞으로
      const s = i === 0 && t < cur.t ? h[0] : cur;
      const q = s.players[seat] ?? c;
      const ex = s === cur ? Math.max(0, Math.min(120, t - cur.t)) / 1000 : 0;
      const ph = s.phase;
      const moving = ph === "wander" || ph === "call" || ph === "run";
      return moving ? { x: q.x + q.vx * ex, z: q.z + q.vz * ex, face: q.face } : { x: q.x, z: q.z, face: q.face };
    }
    const a = h[i - 1];
    const b = h[i];
    const pa = a.players[seat];
    const pb = b.players[seat];
    if (!pa || !pb) return { x: c.x, z: c.z, face: c.face };
    if (a.round !== b.round || Math.hypot(pb.x - pa.x, pb.z - pa.z) > 4) return { x: pb.x, z: pb.z, face: pb.face };
    const k = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
    return { x: pa.x + (pb.x - pa.x) * k, z: pa.z + (pb.z - pa.z) * k, face: lerpAngle(pa.face, pb.face, k) };
  }

  /**
   * 내 몸: 최신 스냅샷 + 속도로 최대 150ms 앞서 (입력 지연을 덜 느끼게).
   * 새 스냅샷이 올 때마다 예측이 바뀌어 튀지 않도록 화면 위치는 목표를 빠르게(≈40ms) 따라간다.
   * 한 프레임에 여러 번(캐릭터·카메라·이름표) 불려도 같은 값을 돌려준다.
   */
  ahead(seat: number, now: number): Pose | null {
    const cur = this.latest();
    const c = cur?.players[seat];
    if (!cur || !c) return null;
    const ph = cur.phase;
    if (ph !== "wander" && ph !== "call" && ph !== "run") {
      this.mine = null;
      return this.body(seat, now);
    }
    const dt = Math.max(0, Math.min(150, now - this.lastAt)) / 1000;
    const tx = c.x + c.vx * dt;
    const tz = c.z + c.vz * dt;
    const m = this.mine;
    if (!m || m.seat !== seat || m.round !== cur.round || Math.hypot(tx - m.x, tz - m.z) > 3) {
      this.mine = { seat, x: tx, z: tz, face: c.face, at: now, round: cur.round };
      return { x: tx, z: tz, face: c.face };
    }
    const step = now - m.at;
    if (step > 2) {
      const k = 1 - Math.exp(-Math.min(100, step) / 40);
      m.x += (tx - m.x) * k;
      m.z += (tz - m.z) * k;
      m.face = lerpAngle(m.face, c.face, Math.min(1, k * 1.5));
      m.at = now;
    }
    return { x: m.x, z: m.z, face: m.face };
  }
}
