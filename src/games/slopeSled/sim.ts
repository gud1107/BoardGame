import { seededRng } from "@/lib/rng";
import { advance, newBody, press, shoved, type Ball, type Body, type BodyEvent, type Env, type MoveInput, type Other } from "./body";
import { courseFor, type Course } from "./course";
import {
  AVA_LEASH, AVA_START, BALL_CD_MS, BALL_LIFE_MS, BALL_WARN_MS, COUNTDOWN_MS, CREDIT_MS, RACE_LEN, RANK_POINTS, RIDE_INFO, ROUND_END_MS, SETTLE_MS, SHOVE_CD_MS, SHOVE_DS, SHOVE_DX, SHOVE_IMMUNE_MS,
  SILENT_MS, STEP_MS, avalancheSpeed, isRide, isSolo, sanitizeOptions, type GameOptions, type Ride,
} from "./data";

/**
 * 방장이 돌리는 판 (룰북 §8). 시계 · 눈사태 · 봇 · 밀치기 판정 · 눈덩이 · 점수를 맡는다.
 * 사람 썰매는 각자 기기가 굴려 `Report`로 알려 오고, 소식이 끊기면 방장이 이어서 몬다(`fix`가 오른다).
 */

export type Phase = "countdown" | "run" | "settle" | "roundEnd" | "gameOver";

export interface PlayerStats {
  /** 가장 멀리 내려온 m · 산장 도착 · 가장 빨리 도착한 ms */
  dist: number;
  arrived: number;
  bestMs: number;
  crashes: number;
  falls: number;
  near: number;
  snacks: number;
  tricks: number;
  smash: number;
  top: number;
  roundWins: number;
  /** 밀친 횟수 · 그중 공중 · 밀쳐서 넘어뜨리거나 빠뜨린 수 · 눈덩이로 맞힌 수 */
  shoves: number;
  airShoves: number;
  kos: number;
  balls: number;
}

export interface PlayerState extends Body {
  seat: number;
  bot: boolean;
  level: number;
  away: boolean;
  ride: Ride;
  /** 이 시각까지 판정이 끝났다 */
  at: number;
  /** 방장이 대신 몰 때마다 1씩 오른다. 이보다 낮은 번호의 소식은 버린다 */
  fix: number;
  /** 마지막으로 나를 민 사람과 때 */
  shover: number;
  shoverAt: number;
  pushAt: number;
  ballCd: number;
  score: number;
  stats: PlayerStats;
}

/** 손님 → 방장: 내 썰매의 지금 */
export interface Report {
  round: number;
  fix: number;
  at: number;
  b: Body;
}
export interface PlayerInput {
  r?: Report;
  /** 밀치기 (n = 늘어나는 번호) */
  p?: { n: number; to: number; dir: number; air: boolean };
  /** 눈덩이 굴리기 */
  o?: { n: number; x: number };
  /** 눈덩이에 맞았다: 누구 눈덩이에 */
  h?: { n: number; by: number };
}

type Ev =
  | { k: "round"; round: number }
  | { k: "go" }
  | { k: "shove"; by: number; to: number; dir: number; air: boolean; power: number }
  | { k: "down"; s: number; by: number; fall: boolean }
  | { k: "buried"; s: number; by: number }
  | { k: "done"; s: number; place: number }
  | { k: "ball"; by: number }
  | { k: "ballHit"; s: number; by: number }
  | { k: "end" }
  | { k: "over" };
export type GameEvent = Ev & { id: number; at: number };

export interface RoundResult {
  round: number;
  /** 자리별 등수 · 점수 · 거리 · 도착 시각(0 = 못 옴) */
  rank: number[];
  pts: number[];
  dist: number[];
  ms: number[];
}

export interface MatchState {
  v: 1;
  seed: number;
  options: GameOptions;
  seatCount: number;
  t: number;
  phase: Phase;
  phaseEnd: number;
  round: number;
  rounds: number;
  runAt: number;
  /** 눈사태 앞머리의 자리 · 빠르기 */
  avaS: number;
  avaV: number;
  balls: Ball[];
  nextId: number;
  players: PlayerState[];
  events: GameEvent[];
  history: RoundResult[];
  ranks: number[] | null;
}

export interface BotMove extends MoveInput {
  press: boolean;
}
export type BotThink = (rt: HostRuntime, p: PlayerState, t: number, env: Env) => BotMove;
/** 묻힌 봇이 눈덩이를 굴릴 자리 (안 굴리면 null) */
export type BotRoll = (rt: HostRuntime, p: PlayerState, t: number) => number | null;

export interface HostRuntime {
  state: MatchState;
  think: BotThink;
  roll: BotRoll;
  rng: () => number;
  brains: Map<number, Record<string, number>>;
  lastN: Map<string, number>;
  acc: number;
}

const newStats = (): PlayerStats => ({ dist: 0, arrived: 0, bestMs: 0, crashes: 0, falls: 0, near: 0, snacks: 0, tricks: 0, smash: 0, top: 0, roundWins: 0, shoves: 0, airShoves: 0, kos: 0, balls: 0 });

export interface SeatSetup {
  bot: boolean;
  level: number;
  ride?: Ride;
}

export function createMatch(seed: number, seats: SeatSetup[], opts: Partial<GameOptions>): MatchState {
  const options = sanitizeOptions(opts);
  const n = seats.length;
  const s: MatchState = {
    v: 1, seed, options, seatCount: n, t: 0, phase: "countdown", phaseEnd: 0, round: 0, rounds: options.rounds, runAt: 0, avaS: AVA_START, avaV: 0, balls: [], nextId: 1,
    players: seats.map((p, seat) => ({
      ...newBody(seat, n), seat, bot: p.bot, level: p.level, away: false, ride: isRide(p.ride) ? p.ride : (["wood", "sack", "basin"] as const)[(seed + seat * 7) % 3],
      at: 0, fix: 0, shover: -1, shoverAt: -99999, pushAt: -99999, ballCd: 0, score: 0, stats: newStats(),
    })),
    events: [], history: [], ranks: null,
  };
  startRound(s);
  return s;
}

export function createHost(state: MatchState, think: BotThink, roll: BotRoll): HostRuntime {
  return { state, think, roll, rng: seededRng((state.seed ^ (0x5bd1 + state.round * 977 + Math.floor(state.t))) >>> 0), brains: new Map(), lastN: new Map(), acc: 0 };
}

function emit(s: MatchState, e: Ev) {
  s.events.push({ ...e, id: s.nextId++, at: s.t } as GameEvent);
  if (s.events.length > 80) s.events.splice(0, s.events.length - 80);
}

/** 이 판의 산장 거리 (끝없는 비탈이면 null) */
export const finishOf = (o: Pick<GameOptions, "mode">) => (o.mode === "race" ? RACE_LEN : null);
/** 이 판의 코스: 판마다 다르고 모든 기기에서 같다 */
export const courseOf = (s: Pick<MatchState, "seed" | "round" | "options">): Course => courseFor((s.seed % 1_000_000) * 7 + s.round, finishOf(s.options));

function startRound(s: MatchState) {
  s.round++;
  s.phase = "countdown";
  s.phaseEnd = s.t + COUNTDOWN_MS;
  s.runAt = s.phaseEnd;
  s.avaS = AVA_START;
  s.avaV = 0;
  s.balls = [];
  for (const p of s.players) {
    // 출발 자리는 판마다 옆으로 돈다
    Object.assign(p, newBody((p.seat + (s.round - 1) * Math.ceil(s.seatCount / 2)) % s.seatCount, s.seatCount));
    p.at = 0;
    p.fix = 0;
    p.shover = -1;
    p.shoverAt = -99999;
    p.pushAt = -99999;
    p.ballCd = 0;
  }
  emit(s, { k: "round", round: s.round });
}

export const runTime = (s: Pick<MatchState, "t" | "runAt">) => s.t - s.runAt;
export const running = (p: Body) => p.alive && !p.doneAt;
/** 썰매 앞머리들 가운데 가장 앞 */
export const leadS = (s: Pick<MatchState, "players">) => Math.max(0, ...s.players.filter((p) => p.alive).map((p) => p.s));

/** 지금 상태에서 본 다른 썰매들 (t까지 조금 앞으로 밀어서) */
export function othersOf(s: Pick<MatchState, "players">, seat: number, t: number): Other[] {
  return s.players
    .filter((p) => p.seat !== seat)
    .map((p) => {
      const lead = Math.max(0, Math.min(400, t - p.at)) / 1000;
      const on = running(p) && t >= p.downUntil && t >= p.fallUntil;
      return { seat: p.seat, s: p.s + (on ? p.v * lead : 0), x: p.x + (on ? p.vx * lead * 0.6 : 0), y: Math.max(0, p.y), v: p.v, on };
    });
}

export function envOf(s: MatchState, seat: number, t: number, others = othersOf(s, seat, t)): Env {
  const now = runTime(s);
  return { course: courseOf(s), finish: finishOf(s.options), ride: s.players[seat].ride, others, lead: s.seatCount > 1 ? leadS(s) : 0, ava: (at) => s.avaS + (s.avaV * (at - now)) / 1000, balls: s.balls };
}

/** 넘어지거나 빠지거나 묻혔을 때 방금 민 사람 (없으면 -1) */
const creditOf = (p: PlayerState, t: number) => (p.shover >= 0 && t - p.shoverAt < CREDIT_MS ? p.shover : -1);

function onDown(s: MatchState, p: PlayerState, t: number, fall: boolean) {
  const by = creditOf(p, t);
  if (by >= 0) {
    s.players[by].stats.kos++;
    p.shover = -1;
  }
  emit(s, { k: "down", s: p.seat, by, fall });
}
function onBuried(s: MatchState, p: PlayerState) {
  const by = creditOf(p, p.deadAt);
  if (by >= 0) s.players[by].stats.kos++;
  p.ballCd = p.deadAt + 1800;
  emit(s, { k: "buried", s: p.seat, by });
}
function onDone(s: MatchState, p: PlayerState) {
  emit(s, { k: "done", s: p.seat, place: 1 + s.players.filter((q) => q !== p && q.doneAt && q.doneAt < p.doneAt).length });
}
function onBall(s: MatchState, p: PlayerState, by: number) {
  const o = s.players[by];
  if (!o || o === p) return;
  o.stats.balls++;
  p.shover = by;
  p.shoverAt = runTime(s);
  emit(s, { k: "ballHit", s: p.seat, by });
}

/** 방장이 이 썰매를 to까지 몬다 (봇 · 자리 비움 · 소식 끊김) */
function drive(rt: HostRuntime, p: PlayerState, to: number) {
  const s = rt.state;
  while (p.at < to - 1e-6) {
    const next = Math.min(to, p.at + STEP_MS);
    const env = envOf(s, p.seat, p.at);
    const m = rt.think(rt, p, p.at, env);
    if (m.press) {
      const r = press(p, p.at, env.others);
      if (r?.k === "shove") shove(rt, p.seat, r.to, r.dir);
    }
    const out: BodyEvent[] = [];
    advance(p, p.at, next, m, env, out);
    p.at = next;
    for (const e of out) {
      if (e.k === "crash") onDown(s, p, next, false);
      else if (e.k === "fall") onDown(s, p, next, true);
      else if (e.k === "buried") onBuried(s, p);
      else if (e.k === "done") onDone(s, p);
      else if (e.k === "ball") onBall(s, p, hitBy(s, p));
    }
    if (!running(p)) {
      p.at = to;
      return;
    }
  }
}
/** 방금 지나간 눈덩이의 주인 */
function hitBy(s: MatchState, p: PlayerState): number {
  const near = [...s.balls].sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
  return near?.by ?? -1;
}

/** 밀치기: 방장이 거리와 쉬는 시간을 확인하고 모두에게 알린다. 사람은 자기 기기가 알림을 받고 밀려난다 */
export function shove(rt: HostRuntime, by: number, to: number, dir: number): boolean {
  const s = rt.state;
  const t = runTime(s);
  const a = s.players[by];
  const b = s.players[to];
  if (!a || !b || a === b || s.phase !== "run" || !running(a) || !running(b)) return false;
  // 서로 보는 위치가 조금씩 다르므로 넉넉하게
  if (Math.abs(a.s - b.s) > SHOVE_DS + 6 || Math.abs(a.x - b.x) > SHOVE_DX + 3) return false;
  if (t - a.pushAt < SHOVE_CD_MS - 350 || t - b.shoverAt < SHOVE_IMMUNE_MS || t < b.downUntil || t < b.fallUntil) return false;
  a.pushAt = t;
  a.stats.shoves++;
  const air = b.air && b.y > 0.5;
  if (air) a.stats.airShoves++;
  b.shover = by;
  b.shoverAt = t;
  const d = dir < 0 ? -1 : 1;
  const power = RIDE_INFO[a.ride].push;
  if (b.bot) shoved(b, b.at, d, power, b.ride);
  emit(s, { k: "shove", by, to, dir: d, air, power });
  return true;
}

export function rollBall(rt: HostRuntime, seat: number, x: number): boolean {
  const s = rt.state;
  const p = s.players[seat];
  const t = runTime(s);
  if (!p || p.alive || !s.options.revenge || isSolo(s.options.mode) || s.phase !== "run" || t < p.ballCd || !Number.isFinite(x)) return false;
  p.ballCd = t + BALL_CD_MS;
  const half = courseOf(s).half(Math.max(0, s.avaS + 30));
  s.balls.push({ id: s.nextId++, t: Math.round(t + BALL_WARN_MS), s: Math.round((s.avaS + (s.avaV * BALL_WARN_MS) / 1000) * 10) / 10, x: Math.round(Math.max(-half, Math.min(half, x)) * 100) / 100, by: seat });
  emit(s, { k: "ball", by: seat });
  return true;
}

const fin = (v: unknown, lo: number, hi: number, d = 0) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

function applyReport(rt: HostRuntime, p: PlayerState, r: Report) {
  const s = rt.state;
  const b = r.b;
  if (p.bot || !b || typeof b !== "object" || r.round !== s.round || r.fix < p.fix || !(r.at >= p.at) || !running(p)) return;
  if (s.phase !== "run" && s.phase !== "settle") return;
  const now = runTime(s);
  const at = Math.min(r.at, now + 400);
  // 갈 수 있는 만큼보다 멀리 갈 수는 없다 (가장 빠를 때 약 40u/s + 틈을 건너 나오는 거리)
  const max = p.s + ((at - p.at) / 1000) * 42 + 14;
  const t = 1e7;
  const next: Body = {
    s: fin(b.s, p.s - 1, max, p.s), x: fin(b.x, -14, 14, p.x), y: fin(b.y, -8, 14), v: fin(b.v, 0, 45), vx: fin(b.vx, -30, 30), vy: fin(b.vy, -40, 14), air: !!b.air, tuck: !!b.tuck,
    downUntil: fin(b.downUntil, 0, t), fallUntil: fin(b.fallUntil, 0, t), safeUntil: fin(b.safeUntil, 0, t), boostUntil: fin(b.boostUntil, 0, t), wobbleUntil: fin(b.wobbleUntil, 0, t),
    spinAt: fin(b.spinAt, -1, t, -1), spins: fin(b.spins, 0, 9), hitAir: !!b.hitAir, jumpAt: fin(b.jumpAt, 0, t), shoveCd: fin(b.shoveCd, 0, t), shoveAt: fin(b.shoveAt, -9999, t, -9999), shoveDir: b.shoveDir < 0 ? -1 : 1,
    shovedAt: fin(b.shovedAt, -9999, t, -9999), bumpAt: fin(b.bumpAt, -9999, t, -9999), alive: true, deadAt: 0, doneAt: 0,
    crashes: Math.round(fin(b.crashes, p.crashes, p.crashes + 2, p.crashes)), falls: Math.round(fin(b.falls, p.falls, p.falls + 2, p.falls)), near: Math.round(fin(b.near, p.near, p.near + 8, p.near)),
    snacks: Math.round(fin(b.snacks, p.snacks, p.snacks + 8, p.snacks)), tricks: Math.round(fin(b.tricks, p.tricks, p.tricks + 4, p.tricks)), smash: Math.round(fin(b.smash, p.smash, p.smash + 8, p.smash)), top: fin(b.top, p.top, 45, p.top),
  };
  const fell = next.falls > p.falls;
  const hurt = fell || next.crashes > p.crashes;
  Object.assign(p, next);
  p.at = at;
  if (hurt) onDown(s, p, at, fell);
  const goal = finishOf(s.options);
  if (b.doneAt && goal !== null && p.s >= goal - 1) {
    p.doneAt = fin(b.doneAt, 20_000, now + 400, at);
    onDone(s, p);
  } else if (!b.alive) {
    p.alive = false;
    p.deadAt = fin(b.deadAt, 1, now + 400, at);
    p.v = 0;
    onBuried(s, p);
  }
}

export function applyInput(rt: HostRuntime, seat: number, inp: PlayerInput | null | undefined) {
  const p = rt.state.players[seat];
  if (!p || p.bot || !inp || typeof inp !== "object") return;
  /** 같은 번호의 주문은 한 번만 */
  const fresh = (kind: string, n: unknown) => {
    const key = `${kind}${seat}`;
    if (typeof n !== "number" || !Number.isFinite(n) || n <= (rt.lastN.get(key) ?? 0)) return false;
    rt.lastN.set(key, n);
    return true;
  };
  if (inp.r) applyReport(rt, p, inp.r);
  if (inp.p && fresh("p", inp.p.n)) shove(rt, seat, Number(inp.p.to), Number(inp.p.dir));
  if (inp.o && fresh("o", inp.o.n)) rollBall(rt, seat, Number(inp.o.x));
  if (inp.h && fresh("h", inp.h.n)) onBall(rt.state, p, Number(inp.h.by));
}

export function setAway(rt: HostRuntime, seat: number, away: boolean) {
  const p = rt.state.players[seat];
  if (!p || p.away === away) return;
  if (away && p.bot) return;
  p.away = away;
  p.bot = away;
  if (away) p.level = 5;
  p.fix++;
}

function moveAvalanche(s: MatchState, dt: number) {
  const t = runTime(s) / 1000;
  const { mode } = s.options;
  let v = avalancheSpeed(mode, t);
  const runs = s.players.filter(running);
  if (runs.length) {
    const back = Math.min(...runs.map((p) => p.s));
    const gap = back - s.avaS;
    const leash = AVA_LEASH[mode];
    if (gap > leash) v = Math.max(v, 21 + (gap - leash) * 0.5);
    // 초반에 바짝 붙으면 숨 돌릴 틈을 조금 준다
    else if (gap < 14 && t < 25 && mode !== "last") v *= 0.86;
  }
  const goal = finishOf(s.options);
  // 산장 앞 눈막이에서 멈춘다
  if (goal !== null && s.avaS + v * dt > goal - 3) v = Math.max(0, (goal - 3 - s.avaS) / dt);
  s.avaV = v;
  s.avaS += v * dt;
}

export function step(rt: HostRuntime, dt = STEP_MS) {
  const s = rt.state;
  if (s.phase === "gameOver") return;
  s.t += dt;
  const now = runTime(s);
  if (s.phase === "countdown") {
    if (s.t >= s.phaseEnd) {
      s.phase = "run";
      emit(s, { k: "go" });
    }
    return;
  }
  if (s.phase === "run" || s.phase === "settle") {
    moveAvalanche(s, dt / 1000);
    if (s.balls.length && !(s.balls[0].t + BALL_LIFE_MS > now)) s.balls = s.balls.filter((b) => b.t + BALL_LIFE_MS > now);
    // 늘 앞자리부터 몰면 앞자리 봇이 먼저 밀친다 → 차례를 돌린다
    const turn = Math.round(s.t / STEP_MS) % s.seatCount;
    for (let k = 0; k < s.seatCount; k++) {
      const p = s.players[(k + turn) % s.seatCount];
      if (p.doneAt) {
        // 들어온 썰매는 산장 마당에서 선다 (보여 주기만)
        advance(p, now - dt, now, { steer: 0, tuck: false }, envOf(s, p.seat, now, []), []);
        p.at = now;
        continue;
      }
      if (!p.alive) {
        if (p.bot && s.phase === "run" && s.options.revenge && now >= p.ballCd) {
          const x = rt.roll(rt, p, now);
          if (x !== null) rollBall(rt, p.seat, x);
        }
        continue;
      }
      if (p.bot) drive(rt, p, now);
      else if (now - p.at > SILENT_MS) {
        p.fix++;
        drive(rt, p, now);
      }
    }
    const left = s.players.filter(running).length;
    const over = s.options.mode === "last" && s.seatCount > 1 ? left <= 1 : left === 0;
    if (s.phase === "run" && over) {
      s.phase = "settle";
      s.phaseEnd = s.t + SETTLE_MS;
    } else if (s.phase === "settle" && s.t >= s.phaseEnd) finishRound(rt);
    return;
  }
  if (s.t < s.phaseEnd) return;
  if (s.round >= s.rounds) {
    s.phase = "gameOver";
    s.ranks = finalRanks(s);
    emit(s, { k: "over" });
  } else {
    rt.brains.clear();
    startRound(s);
  }
}

export function hostStep(rt: HostRuntime, dt: number) {
  rt.acc = Math.min(rt.acc + dt, 1000);
  while (rt.acc >= STEP_MS) {
    rt.acc -= STEP_MS;
    step(rt);
  }
}

/** 이 판의 순서: 도착한 사람(빠른 순) → 못 온 사람(경주 = 멀리 간 순, 마지막 썰매 = 오래 버틴 순) */
export function roundRanks(s: Pick<MatchState, "players" | "options">): number[] {
  const key = (p: PlayerState): number =>
    p.doneAt ? 1e9 - p.doneAt : s.options.mode === "last" ? (p.alive ? 1e8 : p.deadAt) : Math.round(p.s * 10) / 10;
  return s.players.map((p) => 1 + s.players.filter((q) => key(q) > key(p)).length);
}

function finishRound(rt: HostRuntime) {
  const s = rt.state;
  const rank = roundRanks(s);
  const solo = isSolo(s.options.mode);
  const pts = rank.map((r) => (solo ? 0 : RANK_POINTS[r - 1] ?? 1));
  for (const p of s.players) {
    const st = p.stats;
    st.dist = Math.max(st.dist, Math.floor(Math.min(p.s, finishOf(s.options) ?? Infinity)));
    if (p.doneAt) {
      st.arrived++;
      st.bestMs = st.bestMs ? Math.min(st.bestMs, p.doneAt) : Math.round(p.doneAt);
    }
    for (const k of ["crashes", "falls", "near", "snacks", "tricks", "smash"] as const) st[k] += p[k];
    st.top = Math.max(st.top, p.top);
    p.score += pts[p.seat];
    if (rank[p.seat] === 1 && s.seatCount > 1) st.roundWins++;
  }
  s.history.push({ round: s.round, rank, pts, dist: s.players.map((p) => Math.floor(Math.min(p.s, finishOf(s.options) ?? Infinity))), ms: s.players.map((p) => Math.round(p.doneAt)) });
  s.phase = "roundEnd";
  s.phaseEnd = s.t + (solo ? 400 : ROUND_END_MS);
  emit(s, { k: "end" });
}

/** 점수 → 판 승리 → 마지막 판 순서. 다 같으면 공동 순위 */
function finalRanks(s: MatchState): number[] {
  const last = s.history[s.history.length - 1]?.rank ?? s.players.map(() => 1);
  const key = (p: PlayerState) => [p.score, p.stats.roundWins, -last[p.seat]];
  const cmp = (a: PlayerState, b: PlayerState) => key(b).reduce((r, v, i) => r || v - key(a)[i], 0);
  return s.players.map((p) => 1 + s.players.filter((q) => cmp(q, p) < 0).length);
}
