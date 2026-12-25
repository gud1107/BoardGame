import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 짝짝짝 십이지 (Zodiac Clap) — original 3-6p memory / push-your-luck card game.
 * Rules (source of truth): boardGameRule/짝짝짝십이지/짝짝짝십이지.md.
 *
 * 36 cards: the twelve zodiac animals 1..12, three of each. Everyone holds a
 * hand sorted small → large that only they can see; the rest lie face down in
 * the yard (마당). On your turn you flip cards one at a time from
 *  - any player's (yourself included) smallest or largest card not yet shown
 *    this turn, or
 *  - any face-down yard card.
 * Keep going while every shown card is the same animal; three of a kind is a
 * "짝짝짝!" trio you keep. The first card that doesn't match ends the turn and
 * every shown card goes back where it was. First to the target number of
 * points wins: a trio is 1 point, and this game's 올해의 띠 (a random animal
 * announced at the start) is worth 2.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness comes
 * from `state.rng`. `clapView` hides the rng, other hands and face-down yard
 * cards, and — in memory mode — the history of past reveals.
 */

export type Seat = number;

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
export const MAX_VALUE = 12;
export const COPIES = 3;
export const TURN_SECONDS = [15, 20, 30] as const;
export const TARGETS = [3, 2] as const;
/** how long the shown cards stay up after a turn ends */
export const LUCKY_POINTS = 2;
export const SHOW_TRIO_MS = 2100;
export const SHOW_FAIL_MS = 1800;

/** cards per hand and in the yard, by player count (always 36 in all) */
export const DEAL: Record<number, { hand: number; yard: number }> = {
  3: { hand: 9, yard: 9 },
  4: { hand: 7, yard: 8 },
  5: { hand: 6, yard: 6 },
  6: { hand: 5, yard: 6 },
};

export interface GameOptions {
  turnSeconds: (typeof TURN_SECONDS)[number];
  /** points needed to win (a trio = 1, the 올해의 띠 trio = 2) */
  target: (typeof TARGETS)[number];
  /** true = 📝 memo mode: past reveals stay readable in the log and memo board */
  memo: boolean;
}
export const DEFAULT_OPTIONS: GameOptions = { turnSeconds: 20, target: 3, memo: false };

export type Source = { kind: "low" | "high"; seat: Seat } | { kind: "yard"; index: number };

export interface Reveal {
  src: Source;
  value: number;
  /** hand reveals: index in the owner's sorted hand at the time; yard: yard index */
  pos: number;
}

/** One public reveal, kept for bots' memory (and memo mode). */
export interface HistoryEvent {
  id: number;
  /** turn number (1-based) it happened in */
  turn: number;
  actor: Seat;
  src: Source;
  value: number;
  /** order inside its turn (0 = first card) */
  k: number;
}

export type TurnResult = "trio" | "fail" | "timeout" | "pass";

export interface TurnRecord {
  turn: number;
  actor: Seat;
  result: TurnResult;
  /** trio: the animal claimed */
  value: number | null;
  /** cards shown this turn */
  count: number;
  /** values shown, in order — stripped from views in memory mode */
  values: number[];
  /** sources, in order — stripped from views in memory mode */
  srcs: Source[];
  lucky: boolean;
}

export type Phase = "pick" | "show" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (clapView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** bumps on every applied action; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  /** sorted hands; in a view, cards the viewer may not see are 0 */
  hands: number[][];
  /** yard cards; null = claimed; 0 in a view = face down */
  yard: (number | null)[];
  /** cards shown in the current turn, in order */
  reveals: Reveal[];
  /** show phase: how the turn ended */
  show: { kind: "trio" | "fail"; timeout: boolean } | null;
  /** 올해의 띠 — its trio is worth 2 points */
  lucky: number;
  /** trios claimed by each seat, in claim order */
  trios: number[][];
  turn: Seat;
  /** turns started so far (1-based number of the current turn) */
  turns: number;
  /** every public reveal (full state; views keep it only in memo mode) */
  history: HistoryEvent[];
  log: TurnRecord[];
  last: TurnRecord | null;
  idleStreak: number[];
  tally: StatTally;
  winner: Seat | null;
  outcome: { reason: "target" | "lucky" | "exhausted" } | null;
}

export type EngineAction =
  | { type: "REVEAL"; seat: Seat; stage: number; src: Source }
  | { type: "TIMEOUT"; stage: number };

const LOG_CAP = 60;
const HISTORY_CAP = 600;

// ───────────────────────── helpers ─────────────────────────

export const dealFor = (n: number) => DEAL[n] ?? DEAL[4];

/** How many of `seat`'s cards were shown from the low / high end this turn. */
export function peeled(s: Pick<GameState, "reveals">, seat: Seat): { low: number; high: number } {
  let low = 0;
  let high = 0;
  for (const r of s.reveals) {
    if (r.src.kind === "low" && r.src.seat === seat) low++;
    else if (r.src.kind === "high" && r.src.seat === seat) high++;
  }
  return { low, high };
}

/** Cards of `seat` not shown yet this turn. */
export function hiddenLeft(s: Pick<GameState, "reveals" | "hands">, seat: Seat): number {
  const p = peeled(s, seat);
  return (s.hands[seat]?.length ?? 0) - p.low - p.high;
}

export function yardShown(s: Pick<GameState, "reveals">, index: number): boolean {
  return s.reveals.some((r) => r.src.kind === "yard" && r.src.index === index);
}

export function sameSource(a: Source, b: Source): boolean {
  if (a.kind === "yard" || b.kind === "yard") return a.kind === b.kind && (a as { index: number }).index === (b as { index: number }).index;
  return a.kind === b.kind && a.seat === b.seat;
}

/** Every source the current player may flip next. */
export function legalSources(s: GameState): Source[] {
  if (s.phase !== "pick") return [];
  const out: Source[] = [];
  for (let seat = 0; seat < s.seatCount; seat++) {
    if (hiddenLeft(s, seat) > 0) {
      out.push({ kind: "low", seat });
      out.push({ kind: "high", seat });
    }
  }
  s.yard.forEach((v, index) => {
    if (v !== null && !yardShown(s, index)) out.push({ kind: "yard", index });
  });
  return out;
}

/** Points: one per trio, two for the 올해의 띠 trio. */
export function pointsOf(s: Pick<GameState, "trios" | "lucky">, seat: Seat): number {
  return (s.trios[seat] ?? []).reduce((a, v) => a + (v === s.lucky ? LUCKY_POINTS : 1), 0);
}

/** Values already claimed as trios by anyone. */
export function claimedValues(s: Pick<GameState, "trios">): number[] {
  return s.trios.flat();
}

/** Unclaimed cards still in play (hands + yard). */
export function cardsLeft(s: Pick<GameState, "hands" | "yard">): number {
  return s.hands.reduce((a, h) => a + h.length, 0) + s.yard.filter((v) => v !== null).length;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    hands: s.hands.map((h) => [...h]),
    yard: [...s.yard],
    reveals: [...s.reveals],
    trios: s.trios.map((t) => [...t]),
    history: [...s.history],
    log: [...s.log],
    idleStreak: [...s.idleStreak],
  };
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function sanitizeOptions(options: Partial<GameOptions> | undefined): GameOptions {
  const o = options ?? {};
  return {
    turnSeconds: TURN_SECONDS.includes(o.turnSeconds as (typeof TURN_SECONDS)[number]) ? (o.turnSeconds as GameOptions["turnSeconds"]) : DEFAULT_OPTIONS.turnSeconds,
    target: TARGETS.includes(o.target as (typeof TARGETS)[number]) ? (o.target as GameOptions["target"]) : DEFAULT_OPTIONS.target,
    memo: typeof o.memo === "boolean" ? o.memo : DEFAULT_OPTIONS.memo,
  };
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount) || MIN_PLAYERS));
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: sanitizeOptions(options),
    phase: "pick",
    stage: 0,
    rng: seed | 0,
    hands: [],
    yard: [],
    reveals: [],
    show: null,
    lucky: 1,
    trios: Array.from({ length: n }, () => []),
    turn: 0,
    turns: 1,
    history: [],
    log: [],
    last: null,
    idleStreak: Array(n).fill(0),
    tally: {},
    winner: null,
    outcome: null,
  };
  const deck: number[] = [];
  for (let v = 1; v <= MAX_VALUE; v++) for (let c = 0; c < COPIES; c++) deck.push(v);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const { hand } = dealFor(n);
  s.hands = Array.from({ length: n }, (_, seat) => deck.slice(seat * hand, seat * hand + hand).sort((a, b) => a - b));
  s.yard = deck.slice(n * hand);
  s.lucky = 1 + Math.floor(nextRandom(s) * MAX_VALUE);
  s.turn = Math.floor(nextRandom(s) * n);
  return s;
}

// ───────────────────────── flow ─────────────────────────

export function pendingSeats(s: GameState): Seat[] {
  return s.phase === "pick" ? [s.turn] : [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "pick") return s.options.turnSeconds * 1000;
  if (s.phase === "show") return s.show?.kind === "trio" ? SHOW_TRIO_MS : SHOW_FAIL_MS;
  return 0;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (s.phase !== "pick" || a.seat !== s.turn || !a.src) return false;
  const src = a.src;
  if (src.kind === "yard") {
    if (!Number.isInteger(src.index) || src.index < 0 || src.index >= s.yard.length) return false;
    return s.yard[src.index] !== null && !yardShown(s, src.index);
  }
  if (src.kind !== "low" && src.kind !== "high") return false;
  if (!Number.isInteger(src.seat) || src.seat < 0 || src.seat >= s.seatCount) return false;
  return hiddenLeft(s, src.seat) > 0;
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.stage++;
  if (a.type === "TIMEOUT") {
    if (s.phase === "show") {
      resolveShow(s);
      return s;
    }
    // pick phase timed out
    s.idleStreak[s.turn]++;
    if (s.reveals.length === 0) {
      endTurn(s, "pass", null);
      return s;
    }
    s.show = { kind: "fail", timeout: true };
    s.phase = "show";
    return s;
  }

  s.idleStreak[a.seat] = 0;
  const src: Source = a.src.kind === "yard" ? { kind: "yard", index: a.src.index } : { kind: a.src.kind, seat: a.src.seat };
  let value: number;
  let pos: number;
  if (src.kind === "yard") {
    value = s.yard[src.index] as number;
    pos = src.index;
  } else {
    const p = peeled(s, src.seat);
    const hand = s.hands[src.seat];
    pos = src.kind === "low" ? p.low : hand.length - 1 - p.high;
    value = hand[pos];
  }
  s.reveals = [...s.reveals, { src, value, pos }];
  s.history = [...s.history, { id: (s.history[s.history.length - 1]?.id ?? -1) + 1, turn: s.turns, actor: a.seat, src, value, k: s.reveals.length - 1 }].slice(-HISTORY_CAP);
  s.tally = tallyAdd(s.tally, a.seat, "reveals");

  const first = s.reveals[0].value;
  if (value !== first) {
    s.show = { kind: "fail", timeout: false };
    s.phase = "show";
  } else if (s.reveals.length >= COPIES) {
    s.show = { kind: "trio", timeout: false };
    s.phase = "show";
  }
  return s;
}

/** After the shown cards were on display: claim the trio or put everything back. */
function resolveShow(s: GameState) {
  const show = s.show;
  if (!show) return;
  if (show.kind === "trio") {
    const v = s.reveals[0].value;
    const seat = s.turn;
    // all three copies are in this turn's reveals, so the animal leaves the table entirely
    s.hands = s.hands.map((h) => h.filter((x) => x !== v));
    s.yard = s.yard.map((x) => (x === v ? null : x));
    s.trios[seat] = [...s.trios[seat], v];
    s.tally = tallyAdd(s.tally, seat, "trios");
    const kinds = s.reveals.map((r) => (r.src.kind === "yard" ? "yard" : r.src.seat === seat ? "self" : `p${r.src.seat}`));
    if (kinds.every((k) => k === "self")) s.tally = tallyAdd(s.tally, seat, "selfTrios");
    if (kinds.every((k) => k === "yard")) s.tally = tallyAdd(s.tally, seat, "yardTrios");
    if (new Set(kinds.filter((k) => k.startsWith("p"))).size >= 2) s.tally = tallyAdd(s.tally, seat, "tableTrios");
    const lucky = v === s.lucky;
    if (lucky) s.tally = tallyAdd(s.tally, seat, "luckyTrios");
    endTurn(s, "trio", v, lucky);
    if (pointsOf(s, seat) >= s.options.target) return finish(s, seat, lucky ? "lucky" : "target");
    if (cardsLeft(s) === 0) return finish(s, bestSeat(s), "exhausted");
    return;
  }
  s.tally = tallyAdd(s.tally, s.turn, "fails");
  endTurn(s, show.timeout ? "timeout" : "fail", null);
}

function endTurn(s: GameState, result: TurnResult, value: number | null, lucky = false) {
  const rec: TurnRecord = {
    turn: s.turns,
    actor: s.turn,
    result,
    value,
    count: s.reveals.length,
    values: s.reveals.map((r) => r.value),
    srcs: s.reveals.map((r) => r.src),
    lucky,
  };
  s.last = rec;
  s.log = [rec, ...s.log].slice(0, LOG_CAP);
  s.reveals = [];
  s.show = null;
  s.phase = "pick";
  s.turn = (s.turn + 1) % s.seatCount;
  s.turns++;
}

function bestSeat(s: GameState): Seat {
  let best = 0;
  for (let seat = 1; seat < s.seatCount; seat++) if (pointsOf(s, seat) > pointsOf(s, best)) best = seat;
  return best;
}

function finish(s: GameState, winner: Seat, reason: "target" | "lucky" | "exhausted") {
  s.phase = "ended";
  s.winner = winner;
  s.outcome = { reason };
  s.tally = tallyAdd(s.tally, winner, "wins");
  for (let seat = 0; seat < s.seatCount; seat++) s.tally = tallyMax(s.tally, seat, "maxTrios", s.trios[seat].length);
  if (reason === "lucky") s.tally = tallyAdd(s.tally, winner, "luckyWins");
  if ((s.tally[winner]?.fails ?? 0) === 0) s.tally = tallyAdd(s.tally, winner, "cleanWins");
}

// ───────────────────────── results ─────────────────────────

export interface Ranking {
  seat: Seat;
  rank: number;
  score: number;
}

/** Winner is 1st; everyone else is ranked by points (ties share a rank). Score = points. */
export function computeRankings(s: Pick<GameState, "seatCount" | "trios" | "winner" | "lucky">): Ranking[] {
  const key = (seat: Seat) => (seat === s.winner ? 1000 : 0) + pointsOf(s, seat);
  return Array.from({ length: s.seatCount }, (_, seat) => ({
    seat,
    rank: 1 + Array.from({ length: s.seatCount }, (_, o) => o).filter((o) => key(o) > key(seat)).length,
    score: pointsOf(s, seat),
  }));
}

export function winnerSeats(s: GameState): Seat[] {
  return s.winner === null ? [] : [s.winner];
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: own hand; other hands only as face-down cards except
 * the ones shown this turn; face-down yard cards as 0. In memory mode the
 * history and the values in past turn records are dropped too (they were seen
 * once — remembering them is the game). Ended games show every hand.
 */
export function clapView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const memo = s.options.memo;
  const strip = (r: TurnRecord | null): TurnRecord | null => (r && !memo ? { ...r, values: r.result === "trio" ? r.values : [], srcs: [] } : r);
  const base = {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    history: memo ? s.history : [],
    log: memo ? s.log : s.log.map((r) => strip(r)!),
    last: strip(s.last),
  };
  if (s.phase === "ended") return base;
  const shownHand = new Map<Seat, Set<number>>();
  const shownYard = new Set<number>();
  for (const r of s.reveals) {
    if (r.src.kind === "yard") shownYard.add(r.src.index);
    else {
      if (!shownHand.has(r.src.seat)) shownHand.set(r.src.seat, new Set());
      shownHand.get(r.src.seat)!.add(r.pos);
    }
  }
  return {
    ...base,
    hands: s.hands.map((h, r) => (r === me ? h : h.map((v, i) => (shownHand.get(r)?.has(i) ? v : 0)))),
    yard: s.yard.map((v, i) => (v === null ? null : shownYard.has(i) ? v : 0)),
  };
}
