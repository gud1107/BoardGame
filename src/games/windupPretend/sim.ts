import {
  BELL_COOL_MS, BELL_GAUGE, BELL_RANGE, BURST_MS, DIZZY_MS, EXIT_RANGE, GAGS, GAG_INFO, GAUGE_MIN, GAUGE_PER_SEC, GAUGE_RELIEF, GAUGE_RUN_MUL, GIGGLE_MS, JARS_LIT, JAR_RANGE,
  KEY_COOL_MS, KEY_MAX, KEY_RANGE, KEY_REGEN_MS, NUT_MS, PRANK_COOL_MS, PT_CANDY, PT_ESCAPE, PT_LAST, PT_SWEEP, ROUND_END_MS, SCATTER_MS, SPEED_KEEPER, SPEED_RUN, TWITCH_AT,
  candyNeed, catchPoints, rng, roundsFor, sanitizeOptions, timeLimitMs, type GameOptions, type Gag,
} from "./data";
import { EXITS, HALF_D, HALF_W, JARS, KEEPER_START, NODES, LINKS, collide } from "./map";
import { dollAt, planFor, type Act, type Extra } from "./plan";

/**
 * 방장 기기가 돌리는 판정. 사람은 자기 몸을 직접 움직여 위치를 알리고(applyReport),
 * 장난·태엽 감기·간지럼 종·바람잡이는 행동(applyAct)으로 보내 여기서 판정한다.
 */

export const TICK_MS = 33;
/** 사람 몸의 동작 번호 → 몸짓: 서 있기 · 걷기 · 달리기 · 인형 동작 넷 */
export const MODE_ACT = ["idle", "march", "run", "waltz", "bow", "sit", "cheer"] as const satisfies readonly Act[];
export type BodyMode = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** 인형 동작의 첫 번호와 마지막 번호 */
export const POSE_FIRST = 3;
export const POSE_LAST = 6;

export interface Stats {
  candies: number;
  catches: number;
  wrong: number;
  escapes: number;
  survived: number;
  caught: number;
  gags: number;
  bursts: number;
  pranks: number;
  sweeps: number;
  keeperRounds: number;
}
export interface PlayerState {
  seat: number;
  bot: boolean;
  away: boolean;
  level: number;
  /** 이번 라운드: play 무대 위 · caught 상자 속 · out 탈출 */
  st: "play" | "caught" | "out";
  x: number;
  z: number;
  yaw: number;
  mode: BodyMode;
  modeAt: number;
  gag: Gag;
  gauge: number;
  /** 장난 중이면 시작 시각, 아니면 -1 */
  gagAt: number;
  burst: boolean;
  /** 이때까지 킥킥대며 들썩인다 */
  giggleTo: number;
  prankAt: number;
  roundPts: number;
  score: number;
  stats: Stats;
}
export interface KeeperState {
  seat: number;
  keys: number;
  regenAt: number;
  coolUntil: number;
  dizzyUntil: number;
  bellReady: number;
}
export type EventKind = "round" | "gag" | "burst" | "candy" | "doorsOpen" | "bell" | "caught" | "wrong" | "miss" | "escape" | "prank" | "roundEnd";
export interface GameEvent {
  id: number;
  at: number;
  k: EventKind;
  seat?: number;
  n?: number;
  x?: number;
  z?: number;
}
export interface Nut {
  id: number;
  x: number;
  z: number;
  at: number;
}
export interface MatchState {
  v: 2;
  seed: number;
  /** 이번 라운드 시드 (인형 계획) */
  rs: number;
  round: number;
  rounds: number;
  phase: "play" | "roundEnd" | "gameOver";
  /** 라운드 시각 */
  t: number;
  /** 판 전체 시각 (이벤트용, 되감기지 않는다) */
  clock: number;
  endAt: number;
  seatCount: number;
  options: GameOptions;
  players: PlayerState[];
  order: number[];
  keeper: KeeperState;
  jars: number[];
  /** 방금 비운 단지 (뚜껑이 잠깐 열려 있다) */
  opened: { j: number; at: number }[];
  candies: number;
  need: number;
  doors: boolean;
  extras: Extra[];
  nuts: Nut[];
  events: GameEvent[];
  eid: number;
  why: "swept" | "gone" | "time" | null;
  ranks: number[] | null;
}

export type PlayerAct = { k: "gag" } | { k: "wind"; t: string; x?: number; z?: number } | { k: "bell" } | { k: "prank" };
export interface PosReport {
  x: number;
  z: number;
  yaw: number;
  m: BodyMode;
}
export type BotThink = (rt: HostRuntime, seat: number, dt: number) => void;
export interface HostRuntime {
  state: MatchState;
  rand: () => number;
  think: BotThink;
  /** 봇의 생각 (스냅샷에는 안 실린다) */
  minds: Record<number, unknown>;
  /** 마지막 보고 시각 — 순간이동 막기 */
  seen: Record<number, number>;
  acc: number;
}

const newStats = (): Stats => ({ candies: 0, catches: 0, wrong: 0, escapes: 0, survived: 0, caught: 0, gags: 0, bursts: 0, pranks: 0, sweeps: 0, keeperRounds: 0 });

export function emit(s: MatchState, k: EventKind, extra: Partial<GameEvent> = {}) {
  s.events.push({ id: ++s.eid, at: s.clock, k, ...extra });
}

export function createMatch(seed: number, seats: { bot: boolean; level: number }[], options?: Partial<GameOptions>, firstKeeper?: number): MatchState {
  const opts = sanitizeOptions(options);
  const r = rng(seed);
  const n = seats.length;
  const first = firstKeeper ?? Math.floor(r() * n);
  const s: MatchState = {
    v: 2, seed, rs: seed, round: 0, rounds: roundsFor(opts, n), phase: "play", t: 0, clock: 0, endAt: 0, seatCount: n, options: opts,
    players: seats.map((p, seat) => ({ seat, bot: p.bot, away: false, level: p.level, st: "play", x: 0, z: 0, yaw: 0, mode: 0, modeAt: 0, gag: GAGS[seat % GAGS.length], gauge: 0, gagAt: -1, burst: false, giggleTo: 0, prankAt: -PRANK_COOL_MS, roundPts: 0, score: 0, stats: newStats() })),
    order: Array.from({ length: n }, (_, i) => (first + i) % n),
    keeper: { seat: first, keys: KEY_MAX, regenAt: 0, coolUntil: 0, dizzyUntil: 0, bellReady: 0 },
    jars: [], opened: [], candies: 0, need: 0, doors: false, extras: [], nuts: [], events: [], eid: 0, why: null, ranks: null,
  };
  startRound(s, 1);
  return s;
}

export function startRound(s: MatchState, round: number) {
  s.round = round;
  s.rs = (s.seed + round * 7919) >>> 0;
  const r = rng(s.rs ^ 0x2b71);
  s.phase = "play";
  s.t = 0;
  s.why = null;
  s.opened = [];
  s.extras = [];
  s.nuts = [];
  s.candies = 0;
  s.doors = false;
  const keeper = s.order[(round - 1) % s.order.length];
  s.keeper = { seat: keeper, keys: KEY_MAX, regenAt: 0, coolUntil: 0, dizzyUntil: 0, bellReady: SCATTER_MS + 6000 };
  s.need = candyNeed(s.seatCount - 1);
  const jars = JARS.map((_, i) => i).sort(() => r() - 0.5);
  s.jars = jars.slice(0, JARS_LIT);
  const gags = [...GAGS].sort(() => r() - 0.5);
  const spots = NODES.map((_, i) => i).filter((i) => LINKS[i].length && Math.hypot(NODES[i].x, NODES[i].z) > 7).sort(() => r() - 0.5);
  s.players.forEach((p, i) => {
    const at = p.seat === keeper ? KEEPER_START : NODES[spots[i]];
    Object.assign(p, { st: "play", x: at.x, z: at.z, yaw: r() * Math.PI * 2, mode: 0, modeAt: 0, gag: gags[i % gags.length], gauge: 8 + r() * 14, gagAt: -1, burst: false, giggleTo: 0, prankAt: -PRANK_COOL_MS, roundPts: 0 } satisfies Partial<PlayerState>);
    if (p.seat === keeper) p.stats.keeperRounds++;
  });
  emit(s, "round", { n: round, seat: keeper });
}

export function createHost(state: MatchState, think: BotThink): HostRuntime {
  return { state, rand: rng((state.rs ^ (state.clock | 0) ^ 0x77) >>> 0), think, minds: {}, seen: {}, acc: 0 };
}

export const isLive = (s: MatchState, p: PlayerState) => p.seat !== s.keeper.seat;
export const liveOnes = (s: MatchState) => s.players.filter((p) => isLive(s, p) && p.st === "play");
export const gagMs = (p: PlayerState) => (p.burst ? BURST_MS : GAG_INFO[p.gag].ms);
export const isGagging = (s: MatchState, p: PlayerState) => p.gagAt >= 0 && s.t < p.gagAt + gagMs(p);

/**
 * 참느라 움찔거리거나 장난 뒤에 킥킥대는 중인가. 장난기가 찰수록 자주 움찔한다.
 * 화면과 봇의 눈이 같은 함수를 쓴다.
 */
export function isTwitching(p: PlayerState, t: number): boolean {
  if (p.gagAt >= 0) return false;
  if (t < p.giggleTo) return true;
  if (p.gauge < TWITCH_AT) return false;
  return (t + p.seat * 700) % (p.gauge >= 85 ? 1500 : 2600) < 650;
}

/** 플레이어 인형이 지금 보이는 몸짓 */
export function playerAct(s: MatchState, p: PlayerState): Act {
  return isGagging(s, p) ? (p.burst ? "burst" : p.gag) : MODE_ACT[p.mode];
}

/* ── 입력 ── */

export function applyReport(rt: HostRuntime, seat: number, rep: PosReport) {
  const s = rt.state;
  const p = s.players[seat];
  if (!p || p.bot || p.away || p.st !== "play" || s.phase !== "play" || !rep) return;
  if (![rep.x, rep.z, rep.yaw].every(Number.isFinite)) return;
  const dt = Math.min(1500, s.clock - (rt.seen[seat] ?? s.clock - 200));
  rt.seen[seat] = s.clock;
  const max = ((p.seat === s.keeper.seat ? SPEED_KEEPER : SPEED_RUN) * 1.35 * (dt + 120)) / 1000 + 0.3;
  const to = { x: rep.x, z: rep.z };
  const d = Math.hypot(to.x - p.x, to.z - p.z);
  // 너무 멀리 뛰었으면 갈 수 있는 만큼만 따라간다
  if (d > max) {
    to.x = p.x + ((to.x - p.x) * max) / d;
    to.z = p.z + ((to.z - p.z) * max) / d;
  }
  movePlayer(s, p, to.x, to.z, rep.yaw, Number.isInteger(rep.m) && MODE_ACT[rep.m] ? rep.m : 0);
}

export function movePlayer(s: MatchState, p: PlayerState, x: number, z: number, yaw: number, mode: BodyMode) {
  // 장난 중에는 제자리 (닭걸음만 걸을 수 있다)
  const held = isGagging(s, p) && (p.burst || p.gag !== "chicken");
  const stunned = p.seat === s.keeper.seat && (s.t < s.keeper.dizzyUntil || s.t < SCATTER_MS);
  if (!held && !stunned) {
    const to = { x, z };
    collide(to);
    p.x = to.x;
    p.z = to.z;
  }
  p.yaw = yaw;
  const m = held || stunned ? 0 : mode;
  if (m !== p.mode) {
    p.mode = m;
    p.modeAt = s.t;
  }
}

/** 태엽 열쇠가 닿는 인형 하나: "n12" 태엽 인형 · "p3" 플레이어 */
export function applyAct(rt: HostRuntime, seat: number, act: PlayerAct) {
  const s = rt.state;
  const p = s.players[seat];
  if (!p || !act || s.phase !== "play") return;
  const k = s.keeper;
  if (act.k === "gag") {
    if (!isLive(s, p) || p.st !== "play" || isGagging(s, p) || p.gauge < GAUGE_MIN) return;
    p.gagAt = s.t;
    p.burst = false;
    p.stats.gags++;
    emit(s, "gag", { seat, x: p.x, z: p.z, n: GAGS.indexOf(p.gag) });
  } else if (act.k === "prank") {
    if (!isLive(s, p) || p.st === "play" || s.t < p.prankAt + PRANK_COOL_MS) return;
    // 바람잡이: 시계공에게서 5~18m 떨어진 태엽 인형 하나를 고장 낸다
    const plan = planFor(s.rs, s.options.crowd);
    const kp = s.players[k.seat];
    const list = plan.dolls.map((_, i) => ({ i, at: dollAt(plan, i, s.t, s.extras) })).filter((d) => {
      const m = Math.hypot(d.at.x - kp.x, d.at.z - kp.z);
      return m > 5 && m < 18 && !s.extras.some((e) => e.i === d.i && s.t < e.at + e.ms + GIGGLE_MS);
    });
    if (!list.length) return;
    const pick = list[Math.floor(rt.rand() * list.length)];
    const g = GAGS[Math.floor(rt.rand() * GAGS.length)];
    p.prankAt = s.t;
    p.stats.pranks++;
    addExtra(s, { i: pick.i, at: s.t, ms: GAG_INFO[g].ms, g });
    emit(s, "prank", { seat, x: pick.at.x, z: pick.at.z, n: GAGS.indexOf(g) });
  } else if (act.k === "bell") {
    if (seat !== k.seat || s.t < SCATTER_MS || s.t < k.bellReady || s.t < k.dizzyUntil) return;
    k.bellReady = s.t + BELL_COOL_MS;
    // 간지럼 종: 가까운 살아 있는 인형은 장난기가 확 찬다 (넘치면 바로 움찔거리거나 터진다)
    for (const q of liveOnes(s)) if (q.gagAt < 0 && Math.hypot(q.x - p.x, q.z - p.z) <= BELL_RANGE) q.gauge = Math.min(100, q.gauge + BELL_GAUGE);
    emit(s, "bell", { seat, x: p.x, z: p.z });
  } else if (act.k === "wind") {
    if (seat !== k.seat || s.t < SCATTER_MS || s.t < k.coolUntil || s.t < k.dizzyUntil || k.keys <= 0) return;
    const kind = String(act.t ?? "")[0];
    const i = Number(String(act.t ?? "").slice(1));
    if (!Number.isInteger(i) || i < 0) return;
    k.coolUntil = s.t + KEY_COOL_MS;
    const near = (x: number, z: number, slack: number) => Math.hypot(x - p.x, z - p.z) <= KEY_RANGE + slack;
    if (kind === "p") {
      const q = s.players[i];
      if (!q || !isLive(s, q) || q.st !== "play" || !near(q.x, q.z, 0.9)) return;
      q.st = "caught";
      q.gagAt = -1;
      q.stats.caught++;
      p.stats.catches++;
      p.roundPts += catchPoints(s.seatCount - 1);
      emit(s, "caught", { seat: i, x: q.x, z: q.z });
    } else if (kind === "n") {
      const plan = planFor(s.rs, s.options.crowd);
      if (i >= plan.dolls.length) return;
      const at = dollAt(plan, i, s.t, s.extras);
      if (!near(at.x, at.z, 0.9)) return;
      if (k.keys === KEY_MAX) k.regenAt = s.t + KEY_REGEN_MS;
      k.keys--;
      k.dizzyUntil = s.t + DIZZY_MS;
      p.stats.wrong++;
      addExtra(s, { i, at: s.t, ms: 1600, g: "wound" });
      emit(s, "wrong", { x: at.x, z: at.z, n: i });
    }
  }
}

function addExtra(s: MatchState, e: Extra) {
  s.extras.push(e);
}

export function setAway(rt: HostRuntime, seat: number, away: boolean) {
  const p = rt.state.players[seat];
  if (!p || p.away === away) return;
  p.away = away;
  p.bot = away;
  if (away) p.level = 5;
  delete rt.minds[seat];
}

/* ── 한 틱 ── */

export function hostStep(rt: HostRuntime, dtRaw: number) {
  // 탭이 잠깐 멈췄다 돌아와도 한 번에 건너뛰지 않는다
  rt.acc = Math.min(rt.acc + dtRaw, 500);
  while (rt.acc >= TICK_MS) {
    rt.acc -= TICK_MS;
    tick(rt, TICK_MS);
  }
}

function endRound(s: MatchState, why: NonNullable<MatchState["why"]>) {
  s.why = why;
  s.phase = "roundEnd";
  s.endAt = s.clock + ROUND_END_MS;
  const keeper = s.players[s.keeper.seat];
  for (const p of s.players) {
    if (!isLive(s, p)) continue;
    if (p.st === "play") {
      p.roundPts += PT_LAST;
      p.stats.survived++;
    }
  }
  if (s.players.every((p) => !isLive(s, p) || p.st === "caught")) {
    keeper.roundPts += PT_SWEEP;
    keeper.stats.sweeps++;
  }
  for (const p of s.players) p.score += p.roundPts;
  emit(s, "roundEnd", { n: s.round });
}

/** 다음 장난은 방금 것과 다르게 */
function nextGag(rt: HostRuntime, now: Gag): Gag {
  const rest = GAGS.filter((g) => g !== now);
  return rest[Math.floor(rt.rand() * rest.length)];
}

function relief(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  if (p.gag === "nut") s.nuts.push({ id: s.eid, x: p.x + Math.sin(p.yaw) * 0.35, z: p.z + Math.cos(p.yaw) * 0.35, at: s.t });
  p.gagAt = -1;
  if (p.burst) {
    p.burst = false;
    p.gauge = 0;
    p.giggleTo = s.t + GIGGLE_MS;
    p.gag = nextGag(rt, p.gag);
    return;
  }
  p.gauge = Math.max(0, p.gauge - GAUGE_RELIEF);
  p.giggleTo = s.t + GIGGLE_MS;
  p.gag = nextGag(rt, p.gag);
  const j = s.jars.find((q) => Math.hypot(JARS[q].x - p.x, JARS[q].z - p.z) <= JAR_RANGE);
  if (j === undefined || s.doors) return;
  s.candies++;
  p.stats.candies++;
  p.roundPts += PT_CANDY;
  s.opened.push({ j, at: s.t });
  const recent = new Set(s.opened.slice(-3).map((o) => o.j));
  const free = JARS.map((_, i) => i).filter((i) => !s.jars.includes(i) && !recent.has(i));
  s.jars = s.jars.map((q) => (q === j ? free[Math.floor(rt.rand() * free.length)] : q));
  emit(s, "candy", { seat: p.seat, n: s.candies, x: JARS[j].x, z: JARS[j].z });
  if (s.candies >= s.need) {
    s.doors = true;
    s.jars = [];
    emit(s, "doorsOpen");
  }
}

function tick(rt: HostRuntime, dt: number) {
  const s = rt.state;
  if (s.phase === "gameOver") return;
  s.clock += dt;
  s.events = s.events.filter((e) => e.at >= s.clock - 4000);
  if (s.phase === "roundEnd") {
    if (s.clock < s.endAt) return;
    if (s.round >= s.rounds) finish(s);
    else {
      startRound(s, s.round + 1);
      rt.minds = {};
    }
    return;
  }
  const before = s.t;
  s.t += dt;
  const k = s.keeper;
  if (k.keys < KEY_MAX && s.t >= k.regenAt) {
    k.keys++;
    k.regenAt = s.t + KEY_REGEN_MS;
  }
  // 바람잡이에 걸린 태엽 인형도 나사를 떨군다
  for (const e of s.extras) if (e.g === "nut" && before < e.at + e.ms && s.t >= e.at + e.ms) dropNut(s, e.i);
  if (s.nuts.length && s.t - s.nuts[0].at > NUT_MS) s.nuts = s.nuts.filter((n) => s.t - n.at <= NUT_MS);

  for (const p of s.players) if (p.bot) rt.think(rt, p.seat, dt);
  for (const p of s.players) {
    if (!isLive(s, p) || p.st !== "play") continue;
    if (p.gagAt >= 0) {
      if (s.t >= p.gagAt + gagMs(p)) relief(rt, p);
    } else {
      p.gauge = Math.min(100, p.gauge + (GAUGE_PER_SEC * (p.mode === 2 ? GAUGE_RUN_MUL : 1) * dt) / 1000);
      if (p.gauge >= 100) {
        p.gagAt = s.t;
        p.burst = true;
        p.stats.bursts++;
        emit(s, "burst", { seat: p.seat, x: p.x, z: p.z, n: GAGS.indexOf(p.gag) });
      }
    }
    if (s.doors && EXITS.some((e) => Math.hypot(e.x - p.x, e.z - p.z) <= EXIT_RANGE)) {
      p.st = "out";
      p.gagAt = -1;
      p.stats.escapes++;
      p.roundPts += PT_ESCAPE;
      emit(s, "escape", { seat: p.seat, x: p.x, z: p.z });
    }
  }
  const left = liveOnes(s).length;
  if (left === 0) endRound(s, s.players.some((p) => isLive(s, p) && p.st === "out") ? "gone" : "swept");
  else if (s.t >= timeLimitMs(s.options)) endRound(s, "time");
}

function dropNut(s: MatchState, i: number) {
  const at = dollAt(planFor(s.rs, s.options.crowd), i, s.t, s.extras);
  s.nuts.push({ id: 100_000 + i * 1000 + (s.nuts.length % 1000), x: Math.max(-HALF_W, Math.min(HALF_W, at.x + Math.sin(at.yaw) * 0.35)), z: Math.max(-HALF_D, Math.min(HALF_D, at.z + Math.cos(at.yaw) * 0.35)), at: s.t });
}

function finish(s: MatchState) {
  s.phase = "gameOver";
  s.ranks = s.players.map((p) => 1 + s.players.filter((q) => q.score > p.score).length);
}
