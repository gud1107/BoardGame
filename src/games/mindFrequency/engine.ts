import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { autoClue, clueProblem, normalizeClue, SPECTRUM_COUNT, spectrumOf } from "./spectrums";

/**
 * 마음 주파수 (Mind Frequency) — original 2-8p party game of reading a hidden
 * spot on a dial from a one-word clue. Rules: boardGameRule/마음주파수/마음주파수.md.
 *
 * Each round one player is the 🎙 DJ: they alone see a secret frequency
 * (dial 3..97) and two channel cards (left pole = 0, right pole = 100). They
 * pick a card and send one short clue. Every other player (listener) secretly
 * sets their own needle and locks it, optionally with a 🎯 boost (×2, −1 on a
 * miss). Points by distance; the DJ scores the rounded average of the
 * listeners' base points (+1 when everyone scored 2+). Everyone DJs `laps`
 * times; highest total wins.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness comes
 * from `state.rng`. `freqView` hides the rng, the deck, the DJ's offer and the
 * target from non-DJs, and other listeners' needles until the reveal.
 */

export type Seat = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const DIAL_MAX = 100;
export const TARGET_MIN = 3;
export const TARGET_MAX = 97;
export const OFFER_SIZE = 2;
export const REVEAL_MS = 7000;
export const LAPS = [1, 2, 3] as const;
export const CLUE_SECONDS = [45, 60, 90] as const;
export const TUNE_SECONDS = [20, 30, 45] as const;
export const IDLE_STREAK_FOR_VOTE = 2;

/** Scoring bands by distance (rulebook §5-1). */
export const ZONES = [
  { maxDist: 3, points: 4, label: "완벽 수신", icon: "📡" },
  { maxDist: 8, points: 3, label: "선명", icon: "🎵" },
  { maxDist: 14, points: 2, label: "잡음 섞임", icon: "📻" },
  { maxDist: 20, points: 1, label: "지직", icon: "〰️" },
] as const;
export const MISS_ZONE = { points: 0, label: "불통", icon: "🔇" } as const;
export const BOOST_MISS_PENALTY = 1;
export const ALL_TUNED_BONUS = 1;

export interface GameOptions {
  laps: (typeof LAPS)[number];
  clueSeconds: (typeof CLUE_SECONDS)[number];
  tuneSeconds: (typeof TUNE_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { laps: 2, clueSeconds: 60, tuneSeconds: 30 };

export type Phase = "clue" | "tune" | "reveal" | "ended";

export interface Tune {
  /** 0..100, or -1 when this view may not see it yet */
  pos: number;
  boost: boolean;
}

export interface NeedleResult {
  seat: Seat;
  /** null = didn't lock in time */
  pos: number | null;
  boost: boolean;
  dist: number | null;
  /** zone points before the boost */
  base: number;
  /** what the seat actually got (after boost/penalty, before the 0 floor) */
  points: number;
}

export interface RoundResult {
  round: number;
  dj: Seat;
  card: number;
  clue: string;
  autoClue: boolean;
  target: number;
  needles: NeedleResult[];
  djPoints: number;
  allTuned: boolean;
}

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (freqView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** bumps on every accepted action; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  /** 0-based */
  round: number;
  totalRounds: number;
  /** DJ of round 0; DJ of round r = (firstDj + r) % seatCount */
  firstDj: Seat;
  dj: Seat;
  /** remaining card ids ([] in every view) */
  deck: number[];
  /** the two cards the DJ chooses from ([] for non-DJ views) */
  offer: number[];
  /** chosen card (null until the clue is sent) */
  card: number | null;
  clue: string | null;
  autoClue: boolean;
  /** -1 when this view may not see it */
  target: number;
  /** per seat: the locked needle this round, or null (the DJ is always null) */
  tunes: (Tune | null)[];
  boostsLeft: number[];
  scores: number[];
  last: RoundResult | null;
  /** newest first */
  history: RoundResult[];
  idleStreak: number[];
  tally: StatTally;
}

export type EngineAction =
  | { type: "CLUE"; seat: Seat; stage: number; card: number; clue: string }
  | { type: "TUNE"; seat: Seat; stage: number; pos: number; boost: boolean }
  | { type: "TIMEOUT"; stage: number };

// ───────────────────────── helpers ─────────────────────────

export const djOf = (s: Pick<GameState, "firstDj" | "seatCount">, round: number): Seat => (s.firstDj + round) % s.seatCount;
export const listenersOf = (s: Pick<GameState, "seatCount" | "dj">): Seat[] => Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => i !== s.dj);
export const toMHz = (pos: number) => (88 + pos * 0.2).toFixed(1);

/** Zone for a needle distance. */
export function zoneOf(dist: number): { points: number; label: string; icon: string } {
  for (const z of ZONES) if (dist <= z.maxDist) return z;
  return MISS_ZONE;
}

/** Rounds from `round` (inclusive) to the end in which `seat` listens. */
export function listenRoundsLeft(s: Pick<GameState, "firstDj" | "seatCount" | "totalRounds">, seat: Seat, round: number): number {
  let n = 0;
  for (let r = round; r < s.totalRounds; r++) if (djOf(s, r) !== seat) n++;
  return n;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    deck: [...s.deck],
    offer: [...s.offer],
    tunes: s.tunes.map((t) => (t ? { ...t } : null)),
    boostsLeft: [...s.boostsLeft],
    scores: [...s.scores],
    history: [...s.history],
    idleStreak: [...s.idleStreak],
  };
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function shuffled(s: GameState, ids: number[]): number[] {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ───────────────────────── setup ─────────────────────────

function pick<T>(list: readonly T[], v: unknown, fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount) || MIN_PLAYERS));
  const opts: GameOptions = {
    laps: pick(LAPS, options.laps, DEFAULT_OPTIONS.laps),
    clueSeconds: pick(CLUE_SECONDS, options.clueSeconds, DEFAULT_OPTIONS.clueSeconds),
    tuneSeconds: pick(TUNE_SECONDS, options.tuneSeconds, DEFAULT_OPTIONS.tuneSeconds),
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    phase: "clue",
    stage: 0,
    rng: seed | 0,
    round: 0,
    totalRounds: n * opts.laps,
    firstDj: 0,
    dj: 0,
    deck: [],
    offer: [],
    card: null,
    clue: null,
    autoClue: false,
    target: 50,
    tunes: Array(n).fill(null),
    boostsLeft: Array(n).fill(opts.laps),
    scores: Array(n).fill(0),
    last: null,
    history: [],
    idleStreak: Array(n).fill(0),
    tally: {},
  };
  s.deck = shuffled(s, Array.from({ length: SPECTRUM_COUNT }, (_, i) => i));
  s.firstDj = Math.floor(nextRandom(s) * n);
  beginRound(s, 0);
  return s;
}

function draw(s: GameState): number {
  if (s.deck.length === 0) {
    // every card was used: reshuffle all but the ones on the table / just played
    const recent = new Set([...s.offer, ...s.history.slice(0, 6).map((h) => h.card)]);
    s.deck = shuffled(s, Array.from({ length: SPECTRUM_COUNT }, (_, i) => i).filter((i) => !recent.has(i)));
  }
  return s.deck.shift()!;
}

function beginRound(s: GameState, round: number) {
  s.round = round;
  s.dj = djOf(s, round);
  s.phase = "clue";
  s.offer = [];
  for (let k = 0; k < OFFER_SIZE; k++) s.offer.push(draw(s));
  s.card = null;
  s.clue = null;
  s.autoClue = false;
  s.target = TARGET_MIN + Math.floor(nextRandom(s) * (TARGET_MAX - TARGET_MIN + 1));
  s.tunes = Array(s.seatCount).fill(null);
}

// ───────────────────────── flow ─────────────────────────

export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "clue") return [s.dj];
  if (s.phase === "tune") return listenersOf(s).filter((seat) => !s.tunes[seat]);
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "clue") return s.options.clueSeconds * 1000;
  if (s.phase === "tune") return s.options.tuneSeconds * 1000;
  if (s.phase === "reveal") return REVEAL_MS;
  return 0;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (a.type === "CLUE") {
    if (s.phase !== "clue" || a.seat !== s.dj || !s.offer.includes(a.card)) return false;
    return typeof a.clue === "string" && clueProblem(spectrumOf(a.card), a.clue) === null;
  }
  if (a.type === "TUNE") {
    if (s.phase !== "tune" || a.seat === s.dj || a.seat < 0 || a.seat >= s.seatCount || s.tunes[a.seat]) return false;
    if (!Number.isInteger(a.pos) || a.pos < 0 || a.pos > DIAL_MAX) return false;
    return !a.boost || s.boostsLeft[a.seat] > 0;
  }
  return false;
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.stage++;
  if (a.type === "TIMEOUT") {
    if (s.phase === "clue") {
      s.idleStreak[s.dj]++;
      sendClue(s, s.offer[0], autoClue(spectrumOf(s.offer[0]), s.target), true);
    } else if (s.phase === "tune") {
      for (const seat of pendingSeats(s)) s.idleStreak[seat]++;
      reveal(s);
    } else if (s.phase === "reveal") {
      if (s.round + 1 >= s.totalRounds) s.phase = "ended";
      else beginRound(s, s.round + 1);
    }
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "CLUE") {
    sendClue(s, a.card, normalizeClue(a.clue), false);
    return s;
  }
  s.tunes[a.seat] = { pos: a.pos, boost: a.boost };
  if (a.boost) s.boostsLeft[a.seat]--;
  if (pendingSeats(s).length === 0) reveal(s);
  return s;
}

function sendClue(s: GameState, card: number, clue: string, auto: boolean) {
  // the card not chosen goes back under the deck
  for (const id of s.offer) if (id !== card) s.deck.push(id);
  s.card = card;
  s.clue = clue;
  s.autoClue = auto;
  s.offer = [];
  s.phase = "tune";
}

/** Score one needle (rulebook §5-1). */
export function scoreNeedle(target: number, pos: number | null, boost: boolean): { dist: number | null; base: number; points: number } {
  if (pos === null) return { dist: null, base: 0, points: 0 };
  const dist = Math.abs(pos - target);
  const base = zoneOf(dist).points;
  const points = boost ? (base > 0 ? base * 2 : -BOOST_MISS_PENALTY) : base;
  return { dist, base, points };
}

/** DJ points (rulebook §5-2). */
export function scoreDj(needles: Pick<NeedleResult, "pos" | "base">[], auto: boolean): { points: number; allTuned: boolean } {
  const locked = needles.filter((n) => n.pos !== null);
  if (auto || locked.length === 0) return { points: 0, allTuned: false };
  const avg = locked.reduce((a, n) => a + n.base, 0) / locked.length;
  const allTuned = needles.every((n) => n.base >= 2);
  return { points: Math.round(avg) + (allTuned ? ALL_TUNED_BONUS : 0), allTuned };
}

function reveal(s: GameState) {
  const needles: NeedleResult[] = listenersOf(s).map((seat) => {
    const t = s.tunes[seat];
    const r = scoreNeedle(s.target, t ? t.pos : null, !!t?.boost);
    return { seat, pos: t ? t.pos : null, boost: !!t?.boost, ...r };
  });
  const dj = scoreDj(needles, s.autoClue);
  for (const n of needles) {
    s.scores[n.seat] = Math.max(0, s.scores[n.seat] + n.points);
    // total miss distance (tiebreak #3): a missing needle counts as half the dial
    s.tally = tallyAdd(s.tally, n.seat, "distSum", n.dist ?? DIAL_MAX / 2);
    if (n.pos === null) continue;
    s.tally = tallyAdd(s.tally, n.seat, "tuned");
    s.tally = tallyAdd(s.tally, n.seat, "listenPoints", Math.max(0, n.points));
    s.tally = tallyMax(s.tally, n.seat, "bestRound", n.points);
    if (n.base === 4) s.tally = tallyAdd(s.tally, n.seat, "perfects");
    if (n.base >= 3) s.tally = tallyAdd(s.tally, n.seat, "clears");
    if (n.base === 0) s.tally = tallyAdd(s.tally, n.seat, "lost");
    if (n.boost && n.base >= 3) s.tally = tallyAdd(s.tally, n.seat, "boostHits");
    if (n.boost && n.base === 4) s.tally = tallyAdd(s.tally, n.seat, "boostPerfects");
  }
  s.scores[s.dj] += dj.points;
  s.tally = tallyAdd(s.tally, s.dj, "djRounds");
  s.tally = tallyAdd(s.tally, s.dj, "djPoints", dj.points);
  if (dj.allTuned) s.tally = tallyAdd(s.tally, s.dj, "allTuned");
  const rec: RoundResult = { round: s.round, dj: s.dj, card: s.card!, clue: s.clue ?? "", autoClue: s.autoClue, target: s.target, needles, djPoints: dj.points, allTuned: dj.allTuned };
  s.last = rec;
  s.history = [rec, ...s.history];
  s.phase = "reveal";
}

// ───────────────────────── results ─────────────────────────

export interface Ranking {
  seat: Seat;
  rank: number;
  score: number;
}

/** Highest score first; ties → more perfects → more DJ points → smaller total miss distance → shared rank (rulebook §6). */
export function computeRankings(s: Pick<GameState, "seatCount" | "scores" | "tally">): Ranking[] {
  const key = (seat: Seat) => [s.scores[seat] ?? 0, s.tally[seat]?.perfects ?? 0, s.tally[seat]?.djPoints ?? 0, -(s.tally[seat]?.distSum ?? 0)];
  const seats = Array.from({ length: s.seatCount }, (_, i) => i);
  const cmp = (a: Seat, b: Seat) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  const sorted = [...seats].sort((a, b) => cmp(a, b) || a - b);
  const out: Ranking[] = [];
  sorted.forEach((seat, i) => {
    const prev = out[i - 1];
    const rank = prev && cmp(prev.seat, seat) === 0 ? prev.rank : i + 1;
    out.push({ seat, rank, score: s.scores[seat] ?? 0 });
  });
  return out;
}

export function winnerSeats(s: GameState): Seat[] {
  if (s.phase !== "ended") return [];
  return computeRankings(s)
    .filter((r) => r.rank === 1)
    .map((r) => r.seat);
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: the DJ sees the offer and the target while choosing and
 * tuning; listeners see only their own needle until the reveal. Reveal/ended
 * show the round in full. The deck and rng never leave the server.
 */
export function freqView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const isDj = me === s.dj;
  const open = s.phase === "reveal" || s.phase === "ended";
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    deck: [],
    offer: isDj ? s.offer : [],
    target: open || isDj ? s.target : -1,
    tunes: open ? s.tunes : s.tunes.map((t, i) => (!t ? null : i === me ? t : { pos: -1, boost: false })),
  };
}
