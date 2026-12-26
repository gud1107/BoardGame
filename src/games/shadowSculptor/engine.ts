import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { buildPuzzle, isTall, matchOf, qNorm, qRound, type Built, type Kind, type PuzzleSpec, type Quat } from "./geometry";
import { SILHOUETTES } from "./shapes";

/**
 * 그림자 조각가 (Shadow Sculptor) — original 1-8p simultaneous shadow puzzle.
 * Rules: boardGameRule/그림자조각가/그림자조각가.md.
 *
 * A jumble of pieces floats in the lamplight. From one direction only, its
 * shadow on the paper screen becomes a rabbit, a teapot, a castle… Everyone
 * turns their own copy of the SAME sculpture; the shadow counts as found when
 * it overlaps the outline well enough (`Built.lock`). Fastest score most.
 *
 * Judging is by what can be seen — the shadow — not by the angle, so a
 * symmetric shape seen from behind counts too.
 *
 * Pure + deterministic for lockstep and the secure server. The state holds
 * only a recipe (`PuzzleSpec`); `shadowView` swaps it for the built sculpture,
 * whose data does not show which way round is right.
 */

export type Seat = number;

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export const SOLVE_SECONDS = [60, 90, 120] as const;
export const ROUND_COUNTS = [3, 5] as const;
export const REVEAL_MS = 7500;

export interface GameOptions {
  rounds: (typeof ROUND_COUNTS)[number];
  seconds: (typeof SOLVE_SECONDS)[number];
  /** true: the wanted outline is drawn on the screen; false: only on a small card */
  guide: boolean;
  /** solvers may swing one rival's lamp */
  shake: boolean;
}
export const DEFAULT_OPTIONS: GameOptions = { rounds: 5, seconds: 90, guide: true, shake: true };

export interface Tier {
  name: string;
  hint: string;
  kind: Kind;
  levels: readonly number[];
  pieces: number;
  taper: boolean;
  from: number;
  to: number;
  easyAxis: boolean;
  /** ⚡ time target in seconds */
  quick: number;
}

/** Round types, easiest first (rulebook §4). */
export const TIERS: readonly Tier[] = [
  { name: "첫 조각", hint: "좌우·위아래로만 돌리면 돼요", kind: "one", levels: [1], pieces: 9, taper: false, from: 55, to: 90, easyAxis: true, quick: 15 },
  { name: "뒤틀린 조각", hint: "기울기(↺ ↻)도 틀어져 있어요", kind: "one", levels: [2], pieces: 13, taper: false, from: 95, to: 140, easyAxis: false, quick: 25 },
  { name: "두 개의 등불", hint: "조각 하나가 그림자 두 개를 동시에 만들어요", kind: "double", levels: [1, 2, 3], pieces: 0, taper: false, from: 85, to: 130, easyAxis: false, quick: 30 },
  { name: "쪼개진 조각", hint: "조각 두 개를 합쳐야 그림자 하나가 돼요", kind: "pair", levels: [1, 2], pieces: 14, taper: false, from: 60, to: 105, easyAxis: false, quick: 35 },
  { name: "장인의 시험", hint: "조각 두 개 · 까다로운 모양 · 옆면도 믿을 수 없어요", kind: "pair", levels: [3], pieces: 20, taper: true, from: 80, to: 130, easyAxis: false, quick: 45 },
];
/** Which tier each round uses. */
export const ROUND_TIERS: Record<GameOptions["rounds"], readonly number[]> = { 3: [0, 2, 3], 5: [0, 1, 2, 3, 4] };

export interface Submission {
  solved: boolean;
  /** solve time (ms since the round opened); the round length when unsolved */
  ms: number;
  /** 0..1 how close the shadow was (1 = found) */
  fit: number;
  /** the final pose — only my own in a view */
  quats: Quat[];
}

export interface ResultRow {
  seat: Seat;
  solved: boolean;
  ms: number;
  fit: number;
  /** finishing place among solvers (1-based), 0 = unsolved */
  place: number;
  points: number;
  quick: boolean;
  hinted: boolean;
  stars: number;
  auto: boolean;
}

export interface RoundResult {
  round: number;
  tier: number;
  shapes: string[];
  rows: ResultRow[];
}

export type Phase = "solve" | "reveal" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (shadowView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  round: number;
  phase: Phase;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  tier: number;
  /** null in every view — `built` replaces it */
  spec: PuzzleSpec | null;
  /** only in views: the sculpture itself */
  built: Built | null;
  /** only in views, after the round: the pose that makes the shadow */
  answer: Quat[] | null;
  /** only in views, after I asked for 💡 */
  hintPose: Quat[] | null;
  subs: (Submission | null)[];
  hinted: boolean[];
  idleStreak: number[];
  points: number[];
  stars: number[];
  /** summed solve times (unsolved rounds count the full round) — final tie-break */
  totalMs: number[];
  history: RoundResult[];
  tally: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction = { type: "SUBMIT"; seat: Seat; stage: number; quats: Quat[]; ms: number } | { type: "HINT"; seat: Seat; stage: number } | { type: "TIMEOUT"; stage: number };

/** Points by finishing place (1st, 2nd, …); later solvers get the last value. */
export const PLACE_POINTS = [5, 4, 3, 2] as const;
export const QUICK_BONUS = 1;
export const HINT_COST = 1;
export const NEAR_POINT = 1;
/** how close an unfinished shadow must be for the consolation point (0..1, see `fitOf`) */
export const NEAR_FIT = 0.7;
/** Fastest plausible solve — claims below it are clamped up. */
export const MIN_SOLVE_MS = 1200;

export const placePoints = (place: number) => (place <= 0 ? 0 : PLACE_POINTS[Math.min(place, PLACE_POINTS.length) - 1]);
export const quickMs = (tier: number) => TIERS[tier].quick * 1000;

/** A random pose already overlaps the outline by about this much. */
const FIT_FLOOR = 0.35;
/** Overlap → 0..1 gauge; 1 = the shadow is found. */
export function fitOf(b: Pick<Built, "lock">, match: number): number {
  return Math.max(0, Math.min(1, (match - FIT_FLOOR) / (b.lock - FIT_FLOOR)));
}

function nextRng(s: GameState): () => number {
  const rnd = seededRng(s.rng);
  s.rng = (s.rng + 0x5bd1e995) | 0;
  return rnd;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    subs: [...s.subs],
    hinted: [...s.hinted],
    idleStreak: [...s.idleStreak],
    points: [...s.points],
    stars: [...s.stars],
    totalMs: [...s.totalMs],
    history: [...s.history],
  };
}

export function roundTier(options: Pick<GameOptions, "rounds">, round: number): number {
  const tiers = ROUND_TIERS[options.rounds];
  return tiers[Math.min(tiers.length, Math.max(1, round)) - 1];
}

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    rounds: ROUND_COUNTS.includes(options.rounds as GameOptions["rounds"]) ? (options.rounds as GameOptions["rounds"]) : DEFAULT_OPTIONS.rounds,
    seconds: SOLVE_SECONDS.includes(options.seconds as GameOptions["seconds"]) ? (options.seconds as GameOptions["seconds"]) : DEFAULT_OPTIONS.seconds,
    guide: typeof options.guide === "boolean" ? options.guide : DEFAULT_OPTIONS.guide,
    shake: typeof options.shake === "boolean" ? options.shake : DEFAULT_OPTIONS.shake,
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    round: 0,
    phase: "solve",
    stage: 0,
    rng: (seed ^ 0x2f6e2b1) | 0,
    tier: 0,
    spec: null,
    built: null,
    answer: null,
    hintPose: null,
    subs: Array(n).fill(null),
    hinted: Array(n).fill(false),
    idleStreak: Array(n).fill(0),
    points: Array(n).fill(0),
    stars: Array(n).fill(0),
    totalMs: Array(n).fill(0),
    history: [],
    tally: {},
    outcome: null,
  };
  startRound(s);
  return s;
}

function pickShape(used: ReadonlySet<string>, levels: readonly number[], tall: boolean, rnd: () => number): string {
  const all = SILHOUETTES.filter((x) => levels.includes(x.level) && (!tall || isTall(x.id)));
  const fresh = all.filter((x) => !used.has(x.id));
  const from = fresh.length ? fresh : all;
  return from[Math.floor(rnd() * from.length)].id;
}

export function makeSpec(tierIdx: number, used: Iterable<string>, rnd: () => number): PuzzleSpec {
  const t = TIERS[tierIdx];
  const seen = new Set(used);
  const shapes: string[] = [];
  for (let i = 0; i < (t.kind === "double" ? 2 : 1); i++) {
    const id = pickShape(seen, t.levels, t.kind === "double", rnd);
    seen.add(id);
    shapes.push(id);
  }
  return { kind: t.kind, shapes, seed: Math.floor(rnd() * 1e9), pieces: t.pieces, taper: t.taper, from: t.from, to: t.to, easyAxis: t.easyAxis };
}

function startRound(s: GameState) {
  s.round++;
  s.tier = roundTier(s.options, s.round);
  s.spec = makeSpec(s.tier, s.history.flatMap((h) => h.shapes), nextRng(s));
  s.subs = Array(s.seatCount).fill(null);
  s.hinted = Array(s.seatCount).fill(false);
  s.phase = "solve";
  s.stage++;
}

export function pendingSeats(s: GameState): Seat[] {
  if (s.phase !== "solve") return [];
  return s.subs.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "solve") return s.options.seconds * 1000;
  if (s.phase === "reveal") return REVEAL_MS;
  return 0;
}

export const lastResult = (s: Pick<GameState, "history">): RoundResult | null => s.history[s.history.length - 1] ?? null;

/** A list of `n` real rotations. */
export function quatsShape(quats: unknown, n: number): quats is Quat[] {
  if (!Array.isArray(quats) || quats.length !== n) return false;
  return quats.every((q) => Array.isArray(q) && q.length === 4 && q.every((v) => typeof v === "number" && Number.isFinite(v)) && Math.abs(Math.hypot(...(q as number[])) - 1) < 0.02);
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (s.phase !== "solve" || !s.spec) return false;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount || s.subs[a.seat]) return false;
  if (a.type === "HINT") return !s.hinted[a.seat];
  return typeof a.ms === "number" && Number.isFinite(a.ms) && quatsShape(a.quats, s.spec.kind === "pair" ? 2 : 1);
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "HINT") {
    s.hinted[a.seat] = true;
    return s;
  }
  const limit = stageDurationMs(s);
  if (a.type === "TIMEOUT") {
    if (s.phase === "reveal") {
      startRound(s);
      return s;
    }
    const auto = pendingSeats(s);
    for (const seat of auto) {
      s.subs[seat] = { solved: false, ms: limit, fit: 0, quats: [] };
      s.idleStreak[seat]++;
    }
    resolveRound(s, auto);
    return s;
  }
  const b = buildPuzzle(s.spec!);
  const quats = a.quats.map((q) => qRound(qNorm(q)));
  const match = matchOf(b, quats);
  const solved = match >= b.lock;
  const ms = solved ? Math.round(Math.min(limit, Math.max(a.ms, MIN_SOLVE_MS))) : limit;
  s.subs[a.seat] = { solved, ms, fit: Math.round(fitOf(b, match) * 100) / 100, quats };
  s.idleStreak[a.seat] = 0;
  if (pendingSeats(s).length === 0) resolveRound(s, []);
  return s;
}

function resolveRound(s: GameState, auto: Seat[]) {
  const subs = s.subs as Submission[];
  const rows: ResultRow[] = subs.map((x, seat) => {
    // equal times share a place
    const place = x.solved ? 1 + subs.filter((o) => o.solved && o.ms < x.ms).length : 0;
    const hinted = s.hinted[seat];
    const quick = x.solved && x.ms <= quickMs(s.tier);
    const near = !x.solved && x.fit >= NEAR_FIT;
    const points = Math.max(0, placePoints(place) + (quick ? QUICK_BONUS : 0) + (near ? NEAR_POINT : 0) - (hinted ? HINT_COST : 0));
    const stars = x.solved ? 1 + (hinted ? 0 : 1) + (quick ? 1 : 0) : 0;
    return { seat, solved: x.solved, ms: x.ms, fit: x.fit, place, points, quick, hinted, stars, auto: auto.includes(seat) };
  });
  for (const r of rows) {
    s.points[r.seat] += r.points;
    s.stars[r.seat] += r.stars;
    s.totalMs[r.seat] += r.ms;
    const add = (key: string) => (s.tally = tallyAdd(s.tally, r.seat, key));
    if (r.solved) add("solved");
    if (r.solved && !r.hinted) add("noHint");
    if (r.quick) add("quicks");
    if (r.stars === 3) add("perfectRounds");
    if (r.place === 1 && s.seatCount > 1) add("firsts");
    if (r.solved && TIERS[s.tier].kind === "double") add("doubles");
    if (r.solved && TIERS[s.tier].kind === "pair") add("pairs");
    if (r.solved && s.tier === TIERS.length - 1) add("masters");
  }
  s.history.push({ round: s.round, tier: s.tier, shapes: s.spec!.shapes, rows });
  s.stage++;
  if (s.round < s.options.rounds) {
    s.phase = "reveal";
    return;
  }
  s.phase = "ended";
  const winners = computeRankings(s)
    .filter((r) => r.rank === 1)
    .map((r) => r.seat);
  s.outcome = { winners };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyMax(s.tally, seat, "maxPoints", s.points[seat]);
    s.tally = tallyMax(s.tally, seat, "maxStars", s.stars[seat]);
  }
}

export interface Ranking {
  seat: Seat;
  score: number;
  rank: number;
}

/** Points, then ⭐, then less total time; equal on all three = shared rank. */
export function computeRankings(s: Pick<GameState, "points" | "stars" | "totalMs">): Ranking[] {
  const rows = s.points.map((score, seat) => ({ seat, score, st: s.stars[seat], ms: s.totalMs[seat] }));
  const better = (o: (typeof rows)[number], r: (typeof rows)[number]) => o.score > r.score || (o.score === r.score && (o.st > r.st || (o.st === r.st && o.ms < r.ms)));
  const ranked = rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => better(o, r)).length }));
  return ranked.sort((a, b) => a.rank - b.rank || a.seat - b.seat);
}

export function rankOf(s: Pick<GameState, "points" | "stars" | "totalMs">, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.points.length;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

/**
 * What `seat` may see: no seed/rng (future rounds), no recipe (it would rebuild
 * the answer), no one else's pose (a solved pose IS the answer). The answer
 * itself comes only once the round is over.
 */
export function shadowView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const full = s.spec ? buildPuzzle(s.spec) : null;
  const over = s.phase !== "solve";
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    spec: null,
    built: full ? { kind: full.kind, shapes: full.shapes, sculpts: full.sculpts, start: full.start, lock: full.lock } : null,
    answer: full && over ? full.answer : null,
    hintPose: full && !over && me >= 0 && s.hinted[me] ? full.hint : null,
    subs: s.subs.map((x, i) => (x && i !== me ? { ...x, quats: [] } : x)),
  };
}
