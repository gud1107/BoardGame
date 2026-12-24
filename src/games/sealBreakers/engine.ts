import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 봉인 해제단 (Seal Breakers) — original 2-5p co-operative deduction game.
 * Rules: boardGameRule/봉인해제단/봉인해제단.md.
 *
 * Every player holds a row of hidden rune stones numbered 1..N (four copies of
 * each number), always sorted from small to large. Only the owner sees their
 * own numbers. On your turn you point at a hidden stone in a teammate's row and
 * name a number you hold yourself:
 *  - right → "공명": that stone and one of your copies are revealed together;
 *  - wrong → the seal cracks by 1 and the stone gets a public ↑/↓ mark (its
 *    number is bigger/smaller than the one you named); your named number is
 *    noted as "still holds" next to your name;
 *  - a ☠ curse stone (value k.5, sorted in place) → the seal cracks by 2.
 * If you hold every remaining copy of a number you may reveal them all at once
 * (단독 해제) instead. Reveal every numbered stone before the cracks reach the
 * limit and the team wins.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness comes
 * from `state.rng`. `sealView` hides the rng and every hidden stone the viewer
 * does not own.
 */

export type Seat = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const COPIES = 4;
export const CURSE_CRACKS = 2;
export const TURN_SECONDS = [30, 45, 60] as const;

export type Difficulty = "easy" | "normal" | "hard";
export const DIFFICULTIES: readonly Difficulty[] = ["easy", "normal", "hard"];

/**
 * Numbers tuned by self-play (rulebook §7). `cracks[n]` = seal limit for n
 * players: more players means fewer own stones to name and longer hidden rows
 * to read, so the limit grows with the table.
 */
export const LEVELS: Record<Difficulty, { label: string; emoji: string; maxValue: number; cursed: number; cracks: Record<number, number> }> = {
  easy: { label: "견습", emoji: "🌱", maxValue: 8, cursed: 0, cracks: { 2: 4, 3: 6, 4: 7, 5: 9 } },
  normal: { label: "정식", emoji: "🔮", maxValue: 10, cursed: 1, cracks: { 2: 3, 3: 5, 4: 7, 5: 8 } },
  hard: { label: "대마법사", emoji: "🌋", maxValue: 12, cursed: 2, cracks: { 2: 3, 3: 5, 4: 6, 5: 8 } },
};
export const crackLimitFor = (d: Difficulty, players: number) => LEVELS[d].cracks[players] ?? 5;

export interface GameOptions {
  difficulty: Difficulty;
  turnSeconds: (typeof TURN_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { difficulty: "normal", turnSeconds: 45 };

export interface Stone {
  /** 1..N, or k+0.5 for a curse stone. 0 = hidden from this view. */
  v: number;
  /** false in a view unless the viewer may know it */
  cursed: boolean;
  revealed: boolean;
  /** public: the owner showed it at the start (its number is open, still needs a pair) */
  known: boolean;
  /** public: the number is strictly greater than `lo` (↑ marks) */
  lo: number;
  /** public: the number is strictly smaller than `hi` (↓ marks) */
  hi: number;
}

export type MoveKind = "pair" | "miss" | "curse" | "solo" | "timeout";

export interface MoveRecord {
  kind: MoveKind;
  actor: Seat;
  target: Seat | null;
  index: number | null;
  /** the number named (pair/miss/curse/solo) */
  value: number | null;
  /** miss: the real number is bigger ("up") or smaller ("down") */
  dir: "up" | "down" | null;
  /** curse: the revealed curse value */
  curseValue: number | null;
  /** indices revealed in the actor's own row */
  actorIndices: number[];
  cracks: number;
  turn: number;
}

export type Phase = "play" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (sealView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** bumps on every move; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  rows: Stone[][];
  turn: Seat;
  /** moves made so far (including timeouts) */
  turns: number;
  cracks: number;
  crackLimit: number;
  /** numbers each seat named on a miss/curse and hasn't revealed since — public "still holds" notes */
  claims: number[][];
  last: MoveRecord | null;
  /** newest first, capped */
  log: MoveRecord[];
  idleStreak: number[];
  tally: StatTally;
  outcome: { won: boolean; reason: "cleared" | "cracked" } | null;
}

export type EngineAction =
  | { type: "GUESS"; seat: Seat; stage: number; target: Seat; index: number; value: number }
  | { type: "SOLO"; seat: Seat; stage: number; value: number }
  | { type: "TIMEOUT"; stage: number };

const LOG_CAP = 40;

// ───────────────────────── helpers ─────────────────────────

export const levelOf = (s: Pick<GameState, "options">) => LEVELS[s.options.difficulty] ?? LEVELS.normal;
export const isHiddenNumber = (st: Stone) => !st.revealed && !st.cursed;

/** Public number of a stone, or null when only its owner knows it. */
export function publicValue(st: Stone): number | null {
  return st.revealed || st.known ? st.v : null;
}

/** How many copies of `value` are already revealed on the table. */
export function revealedCount(s: Pick<GameState, "rows">, value: number): number {
  let n = 0;
  for (const row of s.rows) for (const st of row) if (st.revealed && st.v === value) n++;
  return n;
}

export const numberedTotal = (s: Pick<GameState, "options">) => levelOf(s).maxValue * COPIES;
export function revealedNumbers(s: Pick<GameState, "rows">): number {
  let n = 0;
  for (const row of s.rows) for (const st of row) if (st.revealed && !st.cursed) n++;
  return n;
}

/** Numbers `seat` still holds hidden (sorted, unique). Needs a view that shows that seat's row. */
export function heldValues(s: Pick<GameState, "rows">, seat: Seat): number[] {
  const out: number[] = [];
  for (const st of s.rows[seat] ?? []) if (isHiddenNumber(st) && st.v > 0 && !out.includes(st.v)) out.push(st.v);
  return out;
}

/** Numbers `seat` can reveal alone right now (holds every remaining copy). Public info + own row only. */
export function soloValues(s: Pick<GameState, "rows">, seat: Seat): number[] {
  return heldValues(s, seat).filter((v) => {
    const mine = s.rows[seat].filter((st) => isHiddenNumber(st) && st.v === v).length;
    return mine > 0 && mine === COPIES - revealedCount(s, v);
  });
}

export function hasHiddenNumber(s: Pick<GameState, "rows">, seat: Seat): boolean {
  return (s.rows[seat] ?? []).some(isHiddenNumber);
}

function clone(s: GameState): GameState {
  return {
    ...s,
    rows: s.rows.map((r) => r.map((st) => ({ ...st }))),
    claims: s.claims.map((c) => [...c]),
    log: [...s.log],
    idleStreak: [...s.idleStreak],
  };
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount) || MIN_PLAYERS));
  const opts: GameOptions = {
    difficulty: DIFFICULTIES.includes(options.difficulty as Difficulty) ? (options.difficulty as Difficulty) : DEFAULT_OPTIONS.difficulty,
    turnSeconds: TURN_SECONDS.includes(options.turnSeconds as (typeof TURN_SECONDS)[number]) ? (options.turnSeconds as GameOptions["turnSeconds"]) : DEFAULT_OPTIONS.turnSeconds,
  };
  const lv = LEVELS[opts.difficulty];
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    phase: "play",
    stage: 0,
    rng: seed | 0,
    rows: [],
    turn: 0,
    turns: 0,
    cracks: 0,
    crackLimit: crackLimitFor(opts.difficulty, n),
    claims: Array.from({ length: n }, () => []),
    last: null,
    log: [],
    idleStreak: Array(n).fill(0),
    tally: {},
    outcome: null,
  };

  // curse stones sit between two numbers (k.5), never two on the same gap
  const gaps = Array.from({ length: lv.maxValue - 1 }, (_, i) => i + 1);
  const curses: number[] = [];
  for (let c = 0; c < lv.cursed && gaps.length > 0; c++) curses.push(gaps.splice(Math.floor(nextRandom(s) * gaps.length), 1)[0] + 0.5);

  const pool: Stone[] = [];
  for (let v = 1; v <= lv.maxValue; v++) for (let c = 0; c < COPIES; c++) pool.push(stone(v, false, lv.maxValue));
  for (const v of curses) pool.push(stone(v, true, lv.maxValue));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const rows: Stone[][] = Array.from({ length: n }, () => []);
  pool.forEach((st, i) => rows[i % n].push(st));
  for (const row of rows) row.sort((a, b) => a.v - b.v);
  // one opening clue per player: a random numbered stone is shown to everyone
  for (const row of rows) {
    const idx = row.map((st, i) => (st.cursed ? -1 : i)).filter((i) => i >= 0);
    if (idx.length > 0) row[idx[Math.floor(nextRandom(s) * idx.length)]].known = true;
  }
  s.rows = rows;
  s.turn = Math.floor(nextRandom(s) * n);
  return s;
}

function stone(v: number, cursed: boolean, maxValue: number): Stone {
  return { v, cursed, revealed: false, known: false, lo: 0, hi: maxValue + 1 };
}

// ───────────────────────── flow ─────────────────────────

export function pendingSeats(s: GameState): Seat[] {
  return s.phase === "play" ? [s.turn] : [];
}

export function stageDurationMs(s: GameState): number {
  return s.phase === "play" ? s.options.turnSeconds * 1000 : 0;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase !== "play" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (a.seat !== s.turn) return false;
  if (!Number.isInteger(a.value)) return false;
  if (a.type === "SOLO") return soloValues(s, a.seat).includes(a.value);
  if (a.target === a.seat || a.target < 0 || a.target >= s.seatCount) return false;
  const st = s.rows[a.target]?.[a.index];
  if (!st || st.revealed) return false;
  return heldValues(s, a.seat).includes(a.value);
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    const rec = record(s, "timeout", s.turn);
    s.idleStreak[s.turn]++;
    push(s, rec);
    advanceTurn(s);
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "SOLO") {
    const rec = record(s, "solo", a.seat);
    rec.value = a.value;
    s.rows[a.seat].forEach((st, i) => {
      if (isHiddenNumber(st) && st.v === a.value) {
        st.revealed = true;
        rec.actorIndices.push(i);
      }
    });
    dropClaim(s, a.seat, a.value);
    s.tally = tallyAdd(s.tally, a.seat, "solos");
    s.tally = tallyAdd(s.tally, a.seat, "revealed", rec.actorIndices.length);
    push(s, rec);
    afterMove(s);
    return s;
  }
  const target = s.rows[a.target][a.index];
  if (target.cursed) {
    target.revealed = true;
    s.cracks += CURSE_CRACKS;
    const rec = record(s, "curse", a.seat);
    Object.assign(rec, { target: a.target, index: a.index, value: a.value, curseValue: target.v, cracks: s.cracks });
    addClaim(s, a.seat, a.value);
    s.tally = tallyAdd(s.tally, a.seat, "curses");
    push(s, rec);
    afterMove(s);
    return s;
  }
  if (target.v === a.value) {
    target.revealed = true;
    const mine = s.rows[a.seat].findIndex((st) => isHiddenNumber(st) && st.v === a.value);
    s.rows[a.seat][mine].revealed = true;
    const rec = record(s, "pair", a.seat);
    Object.assign(rec, { target: a.target, index: a.index, value: a.value, actorIndices: [mine] });
    dropClaim(s, a.seat, a.value);
    dropClaim(s, a.target, a.value);
    s.tally = tallyAdd(s.tally, a.seat, "pairs");
    s.tally = tallyAdd(s.tally, a.seat, "revealed", 2);
    const streak = streakOf(s, a.seat) + 1;
    s.tally = tallyMax(s.tally, a.seat, "maxStreak", streak);
    push(s, rec);
    afterMove(s);
    return s;
  }
  const up = target.v > a.value;
  if (up) target.lo = Math.max(target.lo, a.value);
  else target.hi = Math.min(target.hi, a.value);
  s.cracks += 1;
  const rec = record(s, "miss", a.seat);
  Object.assign(rec, { target: a.target, index: a.index, value: a.value, dir: up ? "up" : "down", cracks: s.cracks });
  addClaim(s, a.seat, a.value);
  s.tally = tallyAdd(s.tally, a.seat, "misses");
  push(s, rec);
  afterMove(s);
  return s;
}

/** The actor's current run of pairs, counted from the log (their own turns only). */
function streakOf(s: GameState, seat: Seat): number {
  let n = 0;
  for (const m of s.log) {
    if (m.actor !== seat) continue;
    if (m.kind === "pair") n++;
    else break;
  }
  return n;
}

function record(s: GameState, kind: MoveKind, actor: Seat): MoveRecord {
  return { kind, actor, target: null, index: null, value: null, dir: null, curseValue: null, actorIndices: [], cracks: s.cracks, turn: s.turns + 1 };
}

function push(s: GameState, rec: MoveRecord) {
  s.turns++;
  s.stage++;
  s.last = rec;
  s.log = [rec, ...s.log].slice(0, LOG_CAP);
}

function addClaim(s: GameState, seat: Seat, v: number) {
  if (!s.claims[seat].includes(v)) s.claims[seat] = [...s.claims[seat], v].sort((a, b) => a - b);
}
/** Drop the note once that seat reveals the number — decided on public facts only, so the note never leaks a second copy. */
function dropClaim(s: GameState, seat: Seat, v: number) {
  s.claims[seat] = s.claims[seat].filter((x) => x !== v);
}

function allCleared(s: GameState): boolean {
  return s.rows.every((row) => row.every((st) => st.revealed || st.cursed));
}

function afterMove(s: GameState) {
  if (s.cracks >= s.crackLimit) {
    finish(s, false, "cracked");
    return;
  }
  if (allCleared(s)) {
    finish(s, true, "cleared");
    return;
  }
  advanceTurn(s);
}

function advanceTurn(s: GameState) {
  for (let k = 1; k <= s.seatCount; k++) {
    const seat = (s.turn + k) % s.seatCount;
    if (hasHiddenNumber(s, seat)) {
      s.turn = seat;
      return;
    }
  }
  // nobody holds a hidden number — only possible once everything is cleared
  if (allCleared(s)) finish(s, true, "cleared");
}

function finish(s: GameState, won: boolean, reason: "cleared" | "cracked") {
  s.phase = "ended";
  s.outcome = { won, reason };
  if (won) {
    for (let seat = 0; seat < s.seatCount; seat++) {
      s.tally = tallyAdd(s.tally, seat, "cleared");
      if (s.cracks === 0) s.tally = tallyAdd(s.tally, seat, "flawless");
    }
  }
}

// ───────────────────────── results ─────────────────────────

export interface Ranking {
  seat: Seat;
  rank: number;
  score: number;
}

/** Co-op: everyone shares rank 1 on a win, rank 2 on a loss. Score = numbered stones the seat revealed. */
export function computeRankings(s: Pick<GameState, "seatCount" | "outcome" | "tally">): Ranking[] {
  const rank = s.outcome && !s.outcome.won ? 2 : 1;
  return Array.from({ length: s.seatCount }, (_, seat) => ({ seat, rank, score: s.tally[seat]?.revealed ?? 0 }));
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.won ? Array.from({ length: s.seatCount }, (_, i) => i) : [];
}

// ───────────────────────── views ─────────────────────────

/** What `seat` may see: own row in full; other rows only revealed/known numbers and public marks. Ended games show everything. */
export function sealView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  if (s.phase === "ended") return { ...s, seed: 0, rng: 0, viewer: me };
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    rows: s.rows.map((row, r) => (r === me ? row : row.map((st) => (st.revealed || st.known ? st : { ...st, v: 0, cursed: false })))),
  };
}
