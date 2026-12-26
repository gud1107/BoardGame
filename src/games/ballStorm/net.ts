import { STEP_MS } from "./data";
import { keepInside, moveBall, type Ball } from "./physics";
import { applyInput, createHost, predictStep, type GameEvent, type MatchState, type PlayerInput, type PlayerState } from "./sim";

/**
 * 방장 → 손님 스냅샷(~10번/초)과 받는 쪽 버퍼.
 *
 * 스냅샷은 `MatchState` 전체(좌표만 반올림)라서 방장이 나가면 손님 하나가 마지막 스냅샷으로 판을 이어받는다.
 * - 남의 몸: 시뮬 시각 축으로 두 스냅샷 사이를 보간(조금 늦게) — 패킷이 들쭉날쭉해도 튀지 않는다.
 * - 내 몸과 공: **지금 누른 것이 방장에게 닿는 시각**까지 미리 굴려 그린다(`view`). 그래서 손님도 누르자마자
 *   움직이고, 화면에서 피한 공은 방장 판정에서도 피한 것이 된다. 입력마다 번호를 붙여 보내고 방장이
 *   스냅샷의 `ack`로 어디까지 받았는지 알려 주면, 그 뒤의 입력만 같은 시뮬 코드로 다시 굴린다.
 * - 아직 `ack`를 못 받았거나 방장 자신이면: 내 몸은 최신 스냅샷 + 속도, 공은 `moveBall`로 굴린 자리.
 */

/** ack[자리] = [방장이 마지막으로 받은 입력 번호, 받고 지난 ms] */
export type Snap = MatchState & { seq: number; ack?: ([number, number] | 0)[]; term?: Term };

/** 누가 판정을 돌리나: [몇 번째 승계인지, 그 사람 자리] */
export type Term = [number, number];

/** a가 b보다 나중에 이어받은 방장인가. 둘이 동시에 이어받았으면 앞자리가 이긴다 */
export function newerHost(a: Term | undefined, b: Term | undefined): boolean {
  const [an, as] = a ?? [0, 0];
  const [bn, bs] = b ?? [0, 0];
  return an !== bn ? an > bn : as < bs;
}

/** 방장이 나간 뒤 기다리는 시간 */
export const HOST_GRACE_MS = 3000;
/** 명단에는 있는데 스냅샷이 이만큼 안 오면 멈춘 방장으로 본다 (앱을 내린 휴대폰) */
export const HOST_SILENT_MS = 8000;

/**
 * 방장이 사라진 시각 (멀쩡하면 null).
 * 퇴장 알림과 스냅샷은 다른 길로 와서 마지막 스냅샷이 퇴장 알림보다 늦게 올 수 있다 —
 * 그때 퇴장 기록을 지우면 아무도 판을 이어받지 않는다. 그래서 지우지 않고 뒤로 미루기만 한다.
 */
export function hostGoneAt(leftAt: number | null, lastSnapAt: number, now: number): number | null {
  if (leftAt !== null) return Math.max(leftAt, lastSnapAt);
  return now - lastSnapAt >= HOST_SILENT_MS ? lastSnapAt + HOST_SILENT_MS - HOST_GRACE_MS : null;
}

/** 탭을 내려도 느려지지 않는 반복 타이머 (워커의 타이머는 브라우저가 1초로 늦추지 않는다) */
export function startTicker(ms: number, fn: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: "text/javascript" }));
    const w = new Worker(url);
    let backup = 0;
    w.onmessage = fn;
    w.onerror = () => {
      w.terminate();
      backup ||= window.setInterval(fn, ms);
    };
    return () => {
      w.terminate();
      URL.revokeObjectURL(url);
      window.clearInterval(backup);
    };
  } catch {
    const id = window.setInterval(fn, ms);
    return () => window.clearInterval(id);
  }
}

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
  const { seq: _seq, ack: _ack, term: _term, ...rest } = JSON.parse(JSON.stringify(snap)) as Snap;
  void _seq;
  void _ack;
  void _term;
  return rest;
}

export function isSnap(v: unknown): v is Snap {
  const s = v as Snap;
  return !!s && typeof s === "object" && s.v === 1 && Array.isArray(s.players) && Array.isArray(s.balls) && Array.isArray(s.aims) && typeof s.t === "number";
}

const HIST = 16;
const DELAY_MIN = 45;
const DELAY_MAX = 220;
/** 내 입력을 앞당겨 그리는 한도 — 이보다 먼 방장과는 늦은 만큼 늦게 보인다 */
const LEAD_MAX = 280;
/** 예측이 스냅샷과 어긋난 만큼을 이 시간에 걸쳐 녹인다 */
const FIX_MS = 70;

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
  /** 손님 예측: 내 자리 · 보낸 입력들 · 왕복 시간(ms) · 확인된 입력 번호 */
  private me = -1;
  private log: { n: number; at: number; inp: PlayerInput }[] = [];
  private rtt: number | null = null;
  private acked = 0;
  private round = 0;
  private shown: { at: number; seq: number; p: PlayerState; balls: Ball[]; t: number } | null = null;
  private off = new Map<number, { x: number; z: number }>();
  private ballCache: { at: number; seq: number; list: Ball[] } = { at: -1, seq: -1, list: [] };

  /** 새 스냅샷 넣기 → 처음 보는 이벤트들 */
  push(snap: Snap, now: number): GameEvent[] {
    let cur = this.latest();
    // 옛 방장이 돌아와 보내는 스냅샷은 버린다
    if (cur && newerHost(cur.term, snap.term)) return [];
    const handed = !!cur && newerHost(snap.term, cur.term);
    if (cur && !handed && snap.seed === cur.seed && snap.seq <= cur.seq && snap.t <= cur.t) return [];
    if (cur && (handed || snap.seed !== cur.seed)) {
      if (snap.seed !== cur.seed) this.seen.clear();
      this.hist = [];
      this.offset = null;
      this.mine = null;
      cur = null;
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
    const ack = this.me >= 0 ? snap.ack?.[this.me] : 0;
    if (ack && ack[0] !== this.acked) {
      const e = this.log.find((x) => x.n === ack[0]);
      if (e) {
        const d = Math.max(0, now - e.at - ack[1]);
        this.rtt = this.rtt === null ? d : this.rtt + (d - this.rtt) * 0.15;
        this.acked = ack[0];
      }
    }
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

  /** 손님이 방장에게 입력을 보낼 때마다 부른다. n은 늘어나는 번호 */
  sent(seat: number, n: number, inp: PlayerInput, now: number) {
    if (seat !== this.me) {
      this.me = seat;
      this.log = [];
      this.rtt = null;
      this.acked = 0;
    }
    this.log.push({ n, at: now, inp });
    // 확인된 것 하나는 기준으로 남긴다
    while (this.log.length > 1 && this.log[1].n <= this.acked && now - this.log[1].at > 500) this.log.shift();
    if (this.log.length > 400) this.log.splice(0, 200);
  }

  /** 내 몸과 공을 그리는 시각 (방장 시계). 손님은 왕복 시간만큼 앞선다 */
  viewNow(now: number): number {
    return this.hostNow(now) + (this.canPredict() ? Math.min(LEAD_MAX, this.rtt ?? 0) : 0);
  }

  private canPredict(): boolean {
    const cur = this.latest();
    return !!cur && this.rtt !== null && cur.phase === "fight" && !!cur.ack?.[this.me] && !cur.players[this.me]?.bot;
  }

  /** 최신 스냅샷에서 내 입력을 다시 굴린 화면 (한 프레임에 여러 번 불려도 한 번만 계산) */
  private view(now: number) {
    const cur = this.latest();
    if (!cur || this.offset === null || !this.canPredict()) {
      this.shown = null;
      return null;
    }
    const was = this.shown;
    if (was && was.at === now && was.seq === cur.seq) return was;
    const ackN = (cur.ack![this.me] as [number, number])[0];
    let i = this.log.length - 1;
    while (i > 0 && this.log[i].n > ackN) i--;
    const rt = createHost({
      ...cur,
      balls: cur.balls.map((b) => ({ ...b })),
      players: cur.players.map((p) => ({ ...p, owned: { ...p.owned }, stats: { ...p.stats } })),
      events: [],
    });
    const s = rt.state;
    // 확인된 입력은 이미 스냅샷에 들어 있다 → 기준값으로만
    if (this.log[i]) applyInput(rt, this.me, this.log[i].inp);
    const end = this.viewNow(now);
    const toLocal = this.offset - Math.min(LEAD_MAX, this.rtt ?? 0);
    while (s.t + STEP_MS <= end) {
      while (this.log[i + 1] && this.log[i + 1].at <= s.t + STEP_MS + toLocal) applyInput(rt, this.me, this.log[++i].inp);
      predictStep(rt, this.me);
    }
    const rest = (end - s.t) / 1000;
    const p = s.players[this.me];
    if (rest > 0) {
      for (const b of s.balls) moveBall(b, rest, s.t, s.arena);
      if (p.alive) {
        p.x += p.vx * rest;
        p.z += p.vz * rest;
        keepInside(p, 0.32, s.arena);
      }
    }
    // 새 스냅샷에서 어긋난 만큼은 튀지 않게 녹인다 (키 -1 = 내 몸)
    const dt = was ? now - was.at : 0;
    const settle = (key: number, o: { x: number; z: number }, old: { x: number; z: number; vx: number; vz: number } | undefined, max: number) => {
      let e = this.off.get(key);
      if (was && was.seq !== cur.seq) {
        e = undefined;
        if (old && this.round === cur.round) {
          const x = old.x + (old.vx * dt) / 1000 - o.x;
          const z = old.z + (old.vz * dt) / 1000 - o.z;
          if (Math.hypot(x, z) < max) e = { x, z };
        }
      }
      if (!e) return void this.off.delete(key);
      const k = Math.exp(-dt / FIX_MS);
      e = { x: e.x * k, z: e.z * k };
      if (Math.hypot(e.x, e.z) < 0.005) return void this.off.delete(key);
      this.off.set(key, e);
      o.x += e.x;
      o.z += e.z;
    };
    settle(-1, p, was?.p, 1.6);
    const olds = new Map(was?.balls.map((b) => [b.id, b]));
    for (const b of s.balls) settle(b.id, b, olds.get(b.id), 1.2);
    if (this.off.size > 200) this.off.clear();
    this.round = cur.round;
    return (this.shown = { at: now, seq: cur.seq, p, balls: s.balls, t: end });
  }

  /** 지금 화면의 나 (예측 중일 때만) — 구르기·점프 같은 동작도 누르자마자 보인다 */
  myself(now: number): PlayerState | null {
    return this.view(now)?.p ?? null;
  }

  /** 지금 화면에 그릴 공들 (한 프레임에 여러 번 불려도 같은 배열) */
  balls(now: number): Ball[] {
    const cur = this.latest();
    if (!cur) return [];
    const v = this.view(now);
    if (v) return v.balls;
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
    const v = c.alive ? this.view(now) : null;
    if (v) return poseOf(v.p);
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
