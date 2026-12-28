import { seededRng } from "@/lib/rng";
import { advance, between, newBody, type Body, type BodyEvent, type MoveInput } from "./body";
import {
  ACORN_GAIN, BASE_AREA, BOARD_HALF, CHARGE_MAX, CHARGE_MS, CHEF_RUN_MS, COUNTDOWN_MS, DEAD_PCT, FAKE_COST, GRID_CD_MS, GRID_SPACING, HAND_BIAS_WARN_MS, HAND_GRID_WARN_MS, HAND_MIN_GAP_MS, HAND_WARN_MS,
  MAX_ANGLE, REVENGE_CD_MS, REVENGE_WARN_MS, ROUND_END_MS, SETTLE_MS, SILENT_MS, STEP_MS, isSolo, sanitizeOptions, type Cut, type GameOptions,
} from "./data";
import { area } from "./geom";
import { scriptFor, type Script } from "./pattern";

/**
 * 방장이 돌리는 판 (룰북 §8). 시계 · 라운드 · 점수 · 사람이 놓은 칼 · 봇의 묵을 맡는다.
 * 사람의 묵은 각자 기기가 굴려 `Report`로 알려 오고, 소식이 끊기면 방장이 이어서 판정한다(`fix`가 오른다).
 */

export type Phase = "countdown" | "run" | "settle" | "roundEnd" | "gameOver";

export interface PlayerStats {
  hits: number;
  close: number;
  acorns: number;
  /** 가장 많이 남긴 % (완주) · 완주한 판 · 묵사발이 된 판 · 한 번도 안 베인 완주 */
  bestPct: number;
  arrived: number;
  bowls: number;
  perfect: number;
  surviveMs: number;
  bestSurviveMs: number;
  roundWins: number;
  /** 주방장·복수로 놓은 칼, 벤 횟수, 묵사발로 만든 수, 주방장일 때 최고 점수 */
  cuts: number;
  cutHits: number;
  kos: number;
  bestChef: number;
}

export interface PlayerState extends Body {
  seat: number;
  bot: boolean;
  level: number;
  away: boolean;
  /** 이 시각(판 시작부터)까지 판정이 끝났다 */
  at: number;
  /** 방장이 대신 판정할 때마다 1씩 오른다. 이보다 낮은 번호의 소식은 버린다 */
  fix: number;
  /** 복수의 칼을 다시 놓을 수 있는 때 */
  cutCdAt: number;
  score: number;
  stats: PlayerStats;
}

/** 손님 → 방장: 내 묵의 지금 */
export interface Report {
  round: number;
  fix: number;
  at: number;
  x: number;
  v: number;
  poly: number[];
  alive: boolean;
  deadAt: number;
  hits: number;
  close: number;
  acorns: number;
  /** 마지막으로 나를 벤 칼의 주인 (할머니면 -1) */
  by: number;
}

/** 칼 놓기 주문. n = 누른 번호(늘어나는 것만 새 주문) */
export interface CutOrder {
  n: number;
  kind: "slice" | "grid" | "fake";
  x: number;
  z: number;
  a: number;
}

export interface PlayerInput {
  r?: Report;
  c?: CutOrder;
}

type Ev =
  | { k: "round"; round: number }
  | { k: "go" }
  | { k: "hit"; s: number; lost: number; pct: number; by: number }
  | { k: "ko"; s: number; by: number }
  | { k: "hand"; s: number; kind: CutOrder["kind"] }
  | { k: "end" }
  | { k: "over" };
export type GameEvent = Ev & { id: number; at: number };

export interface RoundResult {
  round: number;
  chef: number;
  pts: number[];
  pct: number[];
  alive: boolean[];
  best: number[];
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
  /** 판 시작 시각 · 길이 */
  runAt: number;
  runMs: number;
  chef: number;
  /** 사람(또는 봇 주방장)이 놓은 칼 */
  hand: Cut[];
  charge: number;
  gridAt: number;
  lastCutAt: number;
  nextId: number;
  players: PlayerState[];
  events: GameEvent[];
  history: RoundResult[];
  ranks: number[] | null;
}

export type BotThink = (rt: HostRuntime, p: PlayerState, runT: number) => MoveInput;
export type BotChef = (rt: HostRuntime, p: PlayerState, runT: number) => void;

export interface HostRuntime {
  state: MatchState;
  think: BotThink;
  chefThink: BotChef;
  rng: () => number;
  brains: Map<number, Record<string, number>>;
  lastOrder: Map<number, number>;
  acc: number;
}

const newStats = (): PlayerStats => ({ hits: 0, close: 0, acorns: 0, bestPct: 0, arrived: 0, bowls: 0, perfect: 0, surviveMs: 0, bestSurviveMs: 0, roundWins: 0, cuts: 0, cutHits: 0, kos: 0, bestChef: 0 });

export function createMatch(seed: number, seats: { bot: boolean; level: number }[], opts: Partial<GameOptions>): MatchState {
  const options = sanitizeOptions(opts);
  const n = seats.length;
  const s: MatchState = {
    v: 1, seed, options, seatCount: n, t: 0, phase: "countdown", phaseEnd: 0, round: 0,
    rounds: isSolo(options.mode) ? 1 : options.mode === "chef" ? n * Math.min(2, options.rounds) : options.rounds,
    runAt: 0, runMs: 0, chef: -1, hand: [], charge: CHARGE_MAX, gridAt: 0, lastCutAt: -9999, nextId: 1,
    players: seats.map((p, seat) => ({ ...newBody(), seat, bot: p.bot, level: p.level, away: false, at: 0, fix: 0, cutCdAt: 0, score: 0, stats: newStats() })),
    events: [], history: [], ranks: null,
  };
  startRound(s);
  return s;
}

export function createHost(state: MatchState, think: BotThink, chefThink: BotChef): HostRuntime {
  return { state, think, chefThink, rng: seededRng(state.seed ^ (0x5bd1 + state.round * 977 + Math.floor(state.t))), brains: new Map(), lastOrder: new Map(), acc: 0 };
}

function emit(s: MatchState, e: Ev) {
  s.events.push({ ...e, id: s.nextId++, at: s.t } as GameEvent);
  if (s.events.length > 80) s.events.splice(0, s.events.length - 80);
}

/** 이 라운드의 정해진 칼질 (주방장 판에는 없다) */
export function roundScript(s: Pick<MatchState, "seed" | "round" | "options">): Script | null {
  return s.options.mode === "chef" ? null : scriptFor((s.seed % 1_000_000) * 7 + s.round, s.options.heat, s.options.mode === "endless");
}

function startRound(s: MatchState) {
  s.round++;
  s.chef = s.options.mode === "chef" ? (s.round - 1 + (s.seed % s.seatCount)) % s.seatCount : -1;
  s.phase = "countdown";
  s.phaseEnd = s.t + COUNTDOWN_MS;
  s.runAt = s.phaseEnd;
  s.runMs = roundScript(s)?.ms ?? CHEF_RUN_MS;
  s.hand = [];
  s.charge = CHARGE_MAX;
  s.gridAt = 0;
  s.lastCutAt = -9999;
  for (const p of s.players) {
    Object.assign(p, newBody());
    p.at = 0;
    p.fix = 0;
    p.cutCdAt = 0;
    if (p.seat === s.chef) p.alive = false;
  }
  emit(s, { k: "round", round: s.round });
}

export const runTime = (s: Pick<MatchState, "t" | "runAt">) => s.t - s.runAt;

/** 이 판에서 칼을 피하는 사람들 */
export const muks = (s: MatchState) => s.players.filter((p) => p.seat !== s.chef);

/** 누가 놓은 칼에 베였나 */
function credit(s: MatchState, p: PlayerState, lost: number, ko: boolean, by = -1) {
  const c = s.players[by];
  if (c && c !== p) {
    c.stats.cutHits++;
    if (ko) c.stats.kos++;
  }
  emit(s, { k: "hit", s: p.seat, lost: Math.round(lost * 10) / 10, pct: Math.round(p.pct * 10) / 10, by });
  if (ko) emit(s, { k: "ko", s: p.seat, by });
}

/** 방장이 이 묵을 to까지 굴린다 (봇 · 자리 비움 · 소식 끊김) */
function drive(rt: HostRuntime, p: PlayerState, to: number, inp: MoveInput) {
  const s = rt.state;
  if (to <= p.at) return;
  const sc = roundScript(s);
  const out: BodyEvent[] = [];
  const cuts = [...(sc ? between(sc.cuts, p.at, to) : []), ...between(s.hand, p.at, to)].sort((a, b) => a.t - b.t);
  advance(p, p.at, to, inp, cuts, sc?.acorns ?? [], out);
  p.at = to;
  for (const e of out) if (e.k === "hit") credit(s, p, e.lost, e.pct < DEAD_PCT, e.cut.by);
}

const fin = (v: unknown, lo: number, hi: number, d = 0) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

function applyReport(rt: HostRuntime, p: PlayerState, r: Report) {
  const s = rt.state;
  if (p.bot || p.seat === s.chef || r.round !== s.round || r.fix < p.fix || !(r.at >= p.at) || !Array.isArray(r.poly)) return;
  if (s.phase !== "run" && s.phase !== "settle") return;
  if (!p.alive) return;
  const poly = r.poly.slice(0, 48).map((v) => fin(v, -1.5, 1.5));
  const was = p.pct;
  const acorns = Math.round(fin(r.acorns, p.acorns, 99, p.acorns));
  // 도토리로 자랄 수 있는 만큼보다 커질 수는 없다
  const pct = Math.min((area(poly) / BASE_AREA) * 100, 100.5, was + (acorns - p.acorns) * (ACORN_GAIN + 0.6) + 0.6);
  p.at = Math.min(r.at, s.runMs);
  p.x = fin(r.x, -BOARD_HALF, BOARD_HALF);
  p.v = fin(r.v, -20, 20);
  p.poly = poly;
  p.pct = pct;
  p.acorns = acorns;
  p.hits = Math.round(fin(r.hits, p.hits, 999, p.hits));
  p.close = Math.round(fin(r.close, p.close, 999, p.close));
  const dead = !r.alive || pct < DEAD_PCT;
  if (dead) {
    p.alive = false;
    p.deadAt = fin(r.deadAt, 1, s.runMs, p.at);
  }
  if (was - pct > 0.4 || dead) {
    credit(s, p, Math.max(0, was - pct), dead, Math.round(fin(r.by, -1, s.seatCount - 1, -1)));
  }
}

/** 칼 놓기: 주방장(기운) 또는 묵사발이 된 사람(5초마다 한 번) */
export function placeCut(rt: HostRuntime, seat: number, o: Omit<CutOrder, "n">): boolean {
  const s = rt.state;
  const p = s.players[seat];
  const now = runTime(s);
  if (!p || s.phase !== "run" || now < 0) return false;
  const chef = seat === s.chef;
  const a = fin(o.a, -MAX_ANGLE, MAX_ANGLE);
  const x = fin(o.x, -BOARD_HALF, BOARD_HALF);
  const z = fin(o.z, -2, 2);
  let warn: number;
  if (chef) {
    if (now - s.lastCutAt < HAND_MIN_GAP_MS) return false;
    if (o.kind === "grid") {
      if (now < s.gridAt) return false;
      s.gridAt = now + GRID_CD_MS;
      warn = HAND_GRID_WARN_MS;
    } else {
      const cost = o.kind === "fake" ? FAKE_COST : 1;
      if (s.charge < cost) return false;
      s.charge -= cost;
      warn = Math.abs(a) > 0.4 ? HAND_BIAS_WARN_MS : HAND_WARN_MS;
    }
    s.lastCutAt = now;
  } else {
    if (!s.options.revenge || s.options.mode !== "race" || p.alive || now < p.cutCdAt) return false;
    p.cutCdAt = now + REVENGE_CD_MS;
    warn = REVENGE_WARN_MS;
  }
  const t = Math.round(now + warn);
  if (t > s.runMs) return false;
  const kind = chef ? o.kind : "slice";
  const put = (cx: number, ca: number) => s.hand.push({ id: 100_000 + s.nextId++, t, warn, x: cx, z, a: ca, half: 4.6, kind: "hand", by: seat, ...(kind === "fake" ? { fake: true } : {}) });
  if (kind === "grid") for (const d of [-1, 0, 1]) put(x + d * GRID_SPACING, 0);
  else put(x, a);
  s.hand.sort((m, n) => m.t - n.t);
  if (kind !== "fake") p.stats.cuts++;
  emit(s, { k: "hand", s: seat, kind });
  return true;
}

export function applyInput(rt: HostRuntime, seat: number, inp: PlayerInput | null | undefined) {
  const p = rt.state.players[seat];
  if (!p || p.bot || !inp || typeof inp !== "object") return;
  if (inp.r) applyReport(rt, p, inp.r);
  if (inp.c && Number.isFinite(inp.c.n)) {
    if (inp.c.n <= (rt.lastOrder.get(seat) ?? 0)) return;
    rt.lastOrder.set(seat, inp.c.n);
    placeCut(rt, seat, { ...inp.c, kind: inp.c.kind === "grid" || inp.c.kind === "fake" ? inp.c.kind : "slice" });
  }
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

export function step(rt: HostRuntime, dt = STEP_MS) {
  const s = rt.state;
  if (s.phase === "gameOver") return;
  s.t += dt;
  const now = runTime(s);
  if (s.phase === "countdown") {
    if (s.t >= s.phaseEnd) {
      s.phase = "run";
      s.phaseEnd = s.runAt + s.runMs;
      emit(s, { k: "go" });
    }
    return;
  }
  if (s.phase === "run" || s.phase === "settle") {
    const to = Math.min(now, s.runMs);
    if (s.phase === "run") {
      s.charge = Math.min(CHARGE_MAX, s.charge + dt / CHARGE_MS);
      const chef = s.players[s.chef];
      if (chef?.bot) rt.chefThink(rt, chef, now);
      else if (s.options.revenge) for (const p of s.players) if (p.bot && !p.alive && now > p.cutCdAt + 700 && now - p.deadAt > 1500) rt.chefThink(rt, p, now);
      if (s.hand.length && s.hand[0].t < now - 4000) s.hand = s.hand.filter((c) => c.t >= now - 4000);
    }
    for (const p of muks(s)) {
      if (!p.alive) continue;
      if (p.bot) drive(rt, p, to, rt.think(rt, p, to));
      else if (to - p.at > SILENT_MS) {
        // 소식이 끊긴 사람(화면을 내린 휴대폰): 그 자리에 멈춘 채로 판정한다
        p.fix++;
        drive(rt, p, to, { dir: 0, target: null });
      }
    }
    const left = muks(s).some((p) => p.alive);
    if (s.phase === "run" && (now >= s.runMs || !left)) {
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

/** 완주 = 남은 %, 묵사발 = 버틴 만큼 0~9점 (완주한 사람보다 늘 낮다) */
export function mukPoints(p: Pick<PlayerState, "alive" | "pct" | "deadAt">, runMs: number): number {
  return p.alive ? Math.round(p.pct) : Math.min(9, Math.floor((p.deadAt / runMs) * 10));
}

function finishRound(rt: HostRuntime) {
  const s = rt.state;
  const list = muks(s);
  const ranEnd = runTime(s) >= s.runMs;
  for (const p of list) if (p.alive && ranEnd && p.at < s.runMs - 1) drive(rt, p, s.runMs, { dir: 0, target: null });
  const pts = s.players.map(() => 0);
  for (const p of list) {
    pts[p.seat] = mukPoints(p, s.runMs);
    const live = p.alive ? s.runMs : p.deadAt;
    const st = p.stats;
    st.hits += p.hits;
    st.close += p.close;
    st.acorns += p.acorns;
    st.surviveMs += live;
    st.bestSurviveMs = Math.max(st.bestSurviveMs, live);
    if (p.alive) {
      st.arrived++;
      st.bestPct = Math.max(st.bestPct, Math.round(p.pct * 10) / 10);
      if (p.hits === 0) st.perfect++;
    } else st.bowls++;
  }
  if (s.chef >= 0) {
    // 주방장 점수 = 묵들이 평균 몇 %를 잃었나
    pts[s.chef] = Math.round(list.reduce((a, p) => a + (100 - (p.alive ? p.pct : 0)), 0) / Math.max(1, list.length));
    s.players[s.chef].stats.bestChef = Math.max(s.players[s.chef].stats.bestChef, pts[s.chef]);
  }
  const top = Math.max(...pts);
  const best = pts.flatMap((v, i) => (v === top && s.seatCount > 1 ? [i] : []));
  if (best.length === 1) s.players[best[0]].stats.roundWins++;
  s.players.forEach((p) => (p.score += pts[p.seat]));
  s.history.push({ round: s.round, chef: s.chef, pts, pct: s.players.map((p) => Math.round(p.pct * 10) / 10), alive: s.players.map((p) => p.alive), best });
  s.phase = "roundEnd";
  s.phaseEnd = s.t + (isSolo(s.options.mode) ? 1200 : ROUND_END_MS);
  emit(s, { k: "end" });
}

/** 점수 → 덜 베인 순 → 💨 아슬 많은 순. 다 같으면 공동 순위 */
function finalRanks(s: MatchState): number[] {
  const key = (p: PlayerState) => [p.score, -p.stats.hits, p.stats.close];
  const cmp = (a: PlayerState, b: PlayerState) => key(b).reduce((r, v, i) => r || v - key(a)[i], 0);
  return s.players.map((p) => 1 + s.players.filter((q) => cmp(q, p) < 0).length);
}
