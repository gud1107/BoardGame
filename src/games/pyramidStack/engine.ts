import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 피라미드 쌓기 (Pyramid Stack) — 2 players, 15 wooden balls each, stacked on
 * a 4×4 base into a 4-level pyramid (16 + 9 + 4 + 1 = 30 spots). Rules +
 * tuning: boardGameRule/피라미드쌓기/피라미드쌓기.md.
 *
 * A turn is one of
 * - 🟤 place: a ball from my reserve onto any empty spot that is supported
 *   (level 0, or all 4 balls under it present), or
 * - ⬆️ raise: one of my balls that supports nothing moves to a strictly higher
 *   empty supported spot (it may not be one of the balls holding that spot) —
 *   this saves a ball from my reserve.
 * If the ball I just put down completes a 2×2 square of my colour (any
 * level; with the ⚡ lines rule also a full row/column of 4 on level 1 or of
 * 3 on level 2), I may take back 1 or 2 of my own free balls (nothing on
 * top), the one just put down included. Placing the top ball wins; a player
 * whose turn starts with an empty reserve loses.
 *
 * Interpretation notes (rulebook §5):
 * - Taking balls back is optional ("done" with 0 removed is legal) — the
 *   original says the player "may" take back one or two.
 * - Out of balls = lose at the start of your turn, even if a raise would
 *   still be possible (the original: "a player who has no balls left loses").
 *
 * Pure + deterministic for lockstep: no Date/Math.random; every action
 * carries `step`, so a stale tap or a double-delivered broadcast is a no-op.
 */

export type SeatIndex = number;
export type Color = 1 | 2;
export const EMPTY = 0;
export const LIGHT: Color = 1;
export const DARK: Color = 2;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const BALLS = 15;
export const CELLS = 30;
export const TOP = 29;

export type RuleSet = "classic" | "lines";
export type TimerMode = "blitz" | "normal" | "relaxed";
export type HostColor = "light" | "dark" | "random";

export interface PyramidOptions {
  rule: RuleSet;
  timer: TimerMode;
  /** colour of seat 0 (the host); light moves first */
  hostColor: HostColor;
}
export const DEFAULT_OPTIONS: PyramidOptions = { rule: "classic", timer: "normal", hostColor: "random" };

export function normalizeOptions(o?: Partial<PyramidOptions> | null): PyramidOptions {
  const rule: RuleSet = o?.rule === "lines" ? "lines" : "classic";
  const timer: TimerMode = o?.timer === "blitz" || o?.timer === "relaxed" ? o.timer : "normal";
  const hostColor: HostColor = o?.hostColor === "light" || o?.hostColor === "dark" ? o.hostColor : "random";
  return { rule, timer, hostColor };
}

export const RULE_INFO: Record<RuleSet, { label: string; short: string; desc: string }> = {
  classic: { label: "🟫 기본 규칙", short: "기본", desc: "같은 색 공 4개로 2×2 정사각형을 만들면 위가 빈 내 공을 1~2개 되찾아요." },
  lines: { label: "⚡ 고급 규칙", short: "고급", desc: "정사각형에 더해 1층 가로·세로 4개 한 줄, 2층 가로·세로 3개 한 줄도 같은 색이면 1~2개 되찾아요." },
};

export const TIMER_INFO: Record<TimerMode, { label: string; move: number }> = {
  blitz: { label: "⚡ 빠르게", move: 15_000 },
  normal: { label: "⏱️ 보통", move: 30_000 },
  relaxed: { label: "🍵 여유", move: 60_000 },
};
/** time to pick the balls to take back after a square */
export const REMOVE_MS = 15_000;
/** the responder gets this long to answer a takeback offer (silence = decline) */
export const OFFER_MS = 20_000;
/** a little extra for the very first move of each player */
export const FIRST_MOVE_BONUS_MS = 10_000;
export const MAX_TAKEBACKS = 3;

// ───────────────────────── geometry ─────────────────────────

export const LEVEL_OFF = [0, 16, 25, 29] as const;
export const LEVEL_SIZE = [4, 3, 2, 1] as const;
/** level (0 = base … 3 = top), column and row of every spot */
export const LV: readonly number[] = [];
export const CX: readonly number[] = [];
export const CY: readonly number[] = [];
for (let l = 0; l < 4; l++)
  for (let y = 0; y < LEVEL_SIZE[l]; y++)
    for (let x = 0; x < LEVEL_SIZE[l]; x++) {
      (LV as number[]).push(l);
      (CX as number[]).push(x);
      (CY as number[]).push(y);
    }
export const cellAt = (l: number, x: number, y: number) => LEVEL_OFF[l] + y * LEVEL_SIZE[l] + x;

/** the 4 balls under a spot (empty for level 0) */
export const BELOW: readonly (readonly number[])[] = Array.from({ length: CELLS }, (_, c) =>
  LV[c] === 0 ? [] : [cellAt(LV[c] - 1, CX[c], CY[c]), cellAt(LV[c] - 1, CX[c] + 1, CY[c]), cellAt(LV[c] - 1, CX[c], CY[c] + 1), cellAt(LV[c] - 1, CX[c] + 1, CY[c] + 1)],
);
/** the spots a ball helps hold up (1-4) */
export const ABOVE: readonly (readonly number[])[] = Array.from({ length: CELLS }, (_, c) => BELOW.map((b, i) => (b.includes(c) ? i : -1)).filter((i) => i >= 0));

/** every 2×2 square = the 4 balls under one upper spot (9 + 4 + 1) */
export const SQUARES: readonly (readonly number[])[] = BELOW.filter((b) => b.length === 4);
/** ⚡ lines rule: rows and columns of level 1 (4 long) and level 2 (3 long) */
export const LINES: readonly (readonly number[])[] = (() => {
  const out: number[][] = [];
  for (const l of [0, 1]) {
    const n = LEVEL_SIZE[l];
    for (let i = 0; i < n; i++) {
      out.push(Array.from({ length: n }, (_, k) => cellAt(l, k, i)));
      out.push(Array.from({ length: n }, (_, k) => cellAt(l, i, k)));
    }
  }
  return out;
})();
const shapesFor = (list: readonly (readonly number[])[]) => Array.from({ length: CELLS }, (_, c) => list.filter((s) => s.includes(c)));
const SQ_OF = shapesFor(SQUARES);
const SQ_LINE_OF = shapesFor([...SQUARES, ...LINES]);
/** shapes (squares, and lines under the ⚡ rule) that contain each spot */
export const shapesOf = (rule: RuleSet): readonly (readonly (readonly number[])[])[] => (rule === "lines" ? SQ_LINE_OF : SQ_OF);
export const allShapes = (rule: RuleSet): readonly (readonly number[])[] => (rule === "lines" ? [...SQUARES, ...LINES] : SQUARES);

/** "1층 B3" — columns A-D left→right, rows 1-4 front→back; the top is "꼭대기". */
export function cellName(c: number): string {
  if (c === TOP) return "꼭대기";
  return `${LV[c] + 1}층 ${"ABCD"[CX[c]]}${CY[c] + 1}`;
}

export const isSupported = (b: readonly number[], c: number) => BELOW[c].every((u) => b[u] !== EMPTY);
export const isFree = (b: readonly number[], c: number) => ABOVE[c].every((u) => b[u] === EMPTY);

/** empty spots a ball may be placed on */
export function placeSpots(b: readonly number[]): number[] {
  const out: number[] = [];
  for (let c = 0; c < CELLS; c++) if (b[c] === EMPTY && isSupported(b, c)) out.push(c);
  return out;
}

/** my balls that may be raised, each with the higher spots it may go to */
export function raiseOptions(b: readonly number[], color: Color): { from: number; to: number[] }[] {
  const out: { from: number; to: number[] }[] = [];
  const scratch = [...b];
  for (let c = 0; c < TOP; c++) {
    if (scratch[c] !== color || !isFree(scratch, c)) continue;
    scratch[c] = EMPTY;
    const to: number[] = [];
    for (let t = LEVEL_OFF[LV[c] + 1]; t < CELLS; t++) if (scratch[t] === EMPTY && isSupported(scratch, t)) to.push(t);
    scratch[c] = color;
    if (to.length) out.push({ from: c, to });
  }
  return out;
}

/** my balls with nothing on top (the ones I may take back) */
export function freeBalls(b: readonly number[], color: Color): number[] {
  const out: number[] = [];
  for (let c = 0; c < CELLS; c++) if (b[c] === color && isFree(b, c)) out.push(c);
  return out;
}

/** completed shapes of `color` through `cell` */
export function shapesAt(b: readonly number[], cell: number, color: Color, rule: RuleSet): (readonly number[])[] {
  return shapesOf(rule)[cell].filter((s) => s.every((c) => b[c] === color));
}

/** Empty supported spots where `color` would complete a shape by placing (⚠️ marks). */
export function threatSpots(b: readonly number[], color: Color, rule: RuleSet): number[] {
  const out = new Set<number>();
  for (const s of allShapes(rule)) {
    let own = 0;
    let hole = -1;
    let holes = 0;
    for (const c of s) {
      if (b[c] === color) own++;
      else if (b[c] === EMPTY) {
        holes++;
        hole = c;
      }
    }
    if (own === s.length - 1 && holes === 1 && isSupported(b, hole)) out.add(hole);
  }
  return [...out].sort((a, z) => a - z);
}

// ───────────────────────── state ─────────────────────────

export type Phase = "play" | "gameOver";
export type Stage = "move" | "remove";
export type EndReason = "top" | "exhausted" | "resign";

export interface TurnRecord {
  seat: SeatIndex;
  color: Color;
  kind: "place" | "raise";
  from: number | null;
  to: number;
  /** balls taken back after a shape */
  removed: number[];
  /** shapes the ball completed */
  shapes: number;
  /** played by the timer */
  auto?: boolean;
}
interface Snapshot {
  board: number[];
  reserve: [number, number];
  turn: SeatIndex;
}
export interface Offer {
  kind: "takeback";
  from: SeatIndex;
  /** turns.length when offered */
  ply: number;
}

export type LogKind = "place" | "raise" | "shape" | "remove" | "done" | "timeout" | "offer" | "accept" | "decline" | "takeback" | "resign" | "win";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  cell?: number;
  from?: number;
  color?: Color;
  shapes?: number;
  removed?: number;
  auto?: boolean;
}

export interface PyramidState {
  options: PyramidOptions;
  playerCount: 2;
  phase: Phase;
  /** seat that plays light (moves first) */
  light: SeatIndex;
  turn: SeatIndex;
  stage: Stage;
  /** bumps on every applied action */
  step: number;
  board: number[];
  /** balls left in each seat's reserve */
  reserve: [number, number];
  /** every turn so far; while `stage === "remove"` the last one is still open */
  turns: TurnRecord[];
  /** board before each turn (index = turn number) — takebacks restore these */
  snapshots: Snapshot[];
  offer: Offer | null;
  takebacksUsed: [number, number];
  winner: SeatIndex | null;
  endReason: EndReason | null;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "place"; seat: SeatIndex; step: number; cell: number }
  | { type: "raise"; seat: SeatIndex; step: number; from: number; to: number }
  | { type: "remove"; seat: SeatIndex; step: number; cell: number }
  | { type: "done"; seat: SeatIndex; step: number }
  | { type: "offer"; seat: SeatIndex; step: number }
  | { type: "respond"; seat: SeatIndex; step: number; accept: boolean }
  | { type: "resign"; seat: SeatIndex; step: number }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 60;

export const colorOf = (s: Pick<PyramidState, "light">, seat: SeatIndex): Color => (seat === s.light ? LIGHT : DARK);
export const seatOfColor = (s: Pick<PyramidState, "light">, c: Color): SeatIndex => (c === LIGHT ? s.light : 1 - s.light);
export const otherSeat = (seat: SeatIndex): SeatIndex => 1 - seat;
export const ballsOnBoard = (s: Pick<PyramidState, "board">, c: Color) => s.board.filter((v) => v === c).length;
/** the open turn while taking balls back */
export const openTurn = (s: PyramidState): TurnRecord | null => (s.stage === "remove" ? (s.turns.at(-1) ?? null) : null);

// ───────────────────────── timers ─────────────────────────

/** Who the clock is waiting on: the offer's responder while one is pending, else the seat on turn. */
export function currentActor(s: PyramidState): SeatIndex | null {
  if (s.phase === "gameOver") return null;
  if (s.offer) return otherSeat(s.offer.from);
  return s.turn;
}

/** Time this client gives the current step. */
export function stepMs(s: PyramidState): number {
  if (s.offer) return OFFER_MS;
  if (s.stage === "remove") return REMOVE_MS;
  return TIMER_INFO[s.options.timer].move + (s.turns.length < 2 ? FIRST_MOVE_BONUS_MS : 0);
}

export function isStateSyncStale(current: PyramidState | null, synced: PyramidState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

// ───────────────────────── internals ─────────────────────────

function log(s: PyramidState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}
function tally(s: PyramidState, seat: SeatIndex, key: string, by = 1) {
  s.statTally = tallyAdd(s.statTally, seat, key, by);
}

function clone(s: PyramidState): PyramidState {
  return {
    ...s,
    options: { ...s.options },
    board: [...s.board],
    reserve: [...s.reserve],
    turns: s.turns.map((t, i) => (i === s.turns.length - 1 ? { ...t, removed: [...t.removed] } : t)),
    snapshots: [...s.snapshots],
    offer: s.offer ? { ...s.offer } : null,
    takebacksUsed: [...s.takebacksUsed],
    log: [...s.log],
  };
}

// ───────────────────────── setup ─────────────────────────

export function startGame(_playerCount: number, seed: number, opts?: Partial<PyramidOptions> | null): PyramidState {
  const options = normalizeOptions(opts);
  const rng = seededRng(seed);
  const hostLight = options.hostColor === "light" ? true : options.hostColor === "dark" ? false : rng() < 0.5;
  const light = hostLight ? 0 : 1;
  return {
    options,
    playerCount: 2,
    phase: "play",
    light,
    turn: light,
    stage: "move",
    step: 0,
    board: new Array(CELLS).fill(EMPTY),
    reserve: [BALLS, BALLS],
    turns: [],
    snapshots: [],
    offer: null,
    takebacksUsed: [0, 0],
    winner: null,
    endReason: null,
    seq: 0,
    log: [],
    statTally: {},
  };
}

// ───────────────────────── queries ─────────────────────────

/** Why the seat on turn may not put a ball (from its reserve or `from`) on `to`, or null when it may. */
export function whyIllegalMove(s: PyramidState, to: number, from: number | null): "range" | "taken" | "unsupported" | "reserve" | "notMine" | "notFree" | "notHigher" | null {
  if (!Number.isInteger(to) || to < 0 || to >= CELLS) return "range";
  if (s.board[to] !== EMPTY) return "taken";
  const c = colorOf(s, s.turn);
  if (from === null) {
    if (s.reserve[s.turn] <= 0) return "reserve";
    return isSupported(s.board, to) ? null : "unsupported";
  }
  if (!Number.isInteger(from) || from < 0 || from >= TOP) return "range";
  if (s.board[from] !== c) return "notMine";
  if (!isFree(s.board, from)) return "notFree";
  if (LV[to] <= LV[from]) return "notHigher";
  const scratch = [...s.board];
  scratch[from] = EMPTY;
  return isSupported(scratch, to) ? null : "unsupported";
}

export const canTakeback = (s: PyramidState, seat: SeatIndex) =>
  s.phase === "play" && s.stage === "move" && !s.offer && s.takebacksUsed[seat] < MAX_TAKEBACKS && s.turns.some((t) => t.seat === seat);

export function isLegal(s: PyramidState, a: EngineAction): boolean {
  if (s.phase === "gameOver" || a.step !== s.step || (a.seat !== 0 && a.seat !== 1)) return false;
  switch (a.type) {
    case "place":
      return !s.offer && s.stage === "move" && a.seat === s.turn && whyIllegalMove(s, a.cell, null) === null;
    case "raise":
      return !s.offer && s.stage === "move" && a.seat === s.turn && whyIllegalMove(s, a.to, a.from) === null;
    case "remove": {
      if (s.offer || s.stage !== "remove" || a.seat !== s.turn) return false;
      const open = openTurn(s);
      return !!open && open.removed.length < 2 && Number.isInteger(a.cell) && s.board[a.cell] === colorOf(s, a.seat) && isFree(s.board, a.cell);
    }
    case "done":
      return !s.offer && s.stage === "remove" && a.seat === s.turn;
    case "timeout":
      return a.seat === currentActor(s);
    case "resign":
      return true;
    case "offer":
      return canTakeback(s, a.seat);
    case "respond":
      return !!s.offer && a.seat === otherSeat(s.offer.from) && typeof a.accept === "boolean";
    default:
      return false;
  }
}

/** Every legal action for the seat — mirrors `isLegal` (resign/offers aren't "moves"). */
export function getValidMoves(s: PyramidState, seat: SeatIndex): EngineAction[] {
  const actor = currentActor(s);
  if (actor === null || actor !== seat) return [];
  const step = s.step;
  if (s.offer) return [true, false].map((accept) => ({ type: "respond", seat, step, accept }));
  const c = colorOf(s, seat);
  if (s.stage === "remove") {
    const open = openTurn(s)!;
    const out: EngineAction[] = open.removed.length < 2 ? freeBalls(s.board, c).map((cell) => ({ type: "remove", seat, step, cell })) : [];
    out.push({ type: "done", seat, step });
    return out;
  }
  const out: EngineAction[] = [];
  if (s.reserve[seat] > 0) for (const cell of placeSpots(s.board)) out.push({ type: "place", seat, step, cell });
  for (const r of raiseOptions(s.board, c)) for (const to of r.to) out.push({ type: "raise", seat, step, from: r.from, to });
  return out;
}

// ───────────────────────── apply ─────────────────────────

export function applyAction(state: PyramidState, a: EngineAction): PyramidState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.step++;
  switch (a.type) {
    case "place":
      move(s, null, a.cell, false);
      return s;
    case "raise":
      move(s, a.from, a.to, false);
      return s;
    case "remove":
      takeBack(s, a.cell, false);
      return s;
    case "done":
      log(s, { kind: "done", seat: a.seat, removed: openTurn(s)?.removed.length ?? 0 });
      endTurn(s);
      return s;
    case "timeout": {
      log(s, { kind: "timeout", seat: a.seat });
      tally(s, a.seat, "timeouts");
      if (s.offer) {
        log(s, { kind: "decline", seat: a.seat });
        s.offer = null;
        return s;
      }
      if (s.stage === "remove") {
        autoTakeBack(s);
        return s;
      }
      const m = autoMove(s);
      if (!m) return s; // cannot happen: a turn never starts without a legal move
      move(s, m.from, m.to, true);
      if ((s.stage as Stage) === "remove") autoTakeBack(s);
      return s;
    }
    case "resign":
      log(s, { kind: "resign", seat: a.seat });
      s.offer = null;
      finish(s, otherSeat(a.seat), "resign");
      return s;
    case "offer":
      s.offer = { kind: "takeback", from: a.seat, ply: s.turns.length };
      s.takebacksUsed[a.seat]++;
      log(s, { kind: "offer", seat: a.seat });
      return s;
    case "respond": {
      const offer = s.offer!;
      s.offer = null;
      if (!a.accept) {
        log(s, { kind: "decline", seat: a.seat });
        return s;
      }
      log(s, { kind: "accept", seat: a.seat });
      // back to the start of the requester's last turn
      let k = s.turns.length - 1;
      while (k >= 0 && s.turns[k].seat !== offer.from) k--;
      if (k < 0) return s;
      const snap = s.snapshots[k];
      s.board = [...snap.board];
      s.reserve = [...snap.reserve];
      s.turn = snap.turn;
      const undone = s.turns.length - k;
      s.turns = s.turns.slice(0, k);
      s.snapshots = s.snapshots.slice(0, k);
      s.stage = "move";
      log(s, { kind: "takeback", seat: offer.from, removed: undone });
      tally(s, offer.from, "takebacks");
      return s;
    }
  }
  return s;
}

/** Puts a ball (reserve when `from` is null, else raised) on `to` — legality already checked. */
function move(s: PyramidState, from: number | null, to: number, auto: boolean) {
  const seat = s.turn;
  const c = colorOf(s, seat);
  s.snapshots.push({ board: [...s.board], reserve: [...s.reserve], turn: seat });
  if (from === null) s.reserve[seat]--;
  else s.board[from] = EMPTY;
  s.board[to] = c;
  const shapes = shapesAt(s.board, to, c, s.options.rule).length;
  s.turns.push({ seat, color: c, kind: from === null ? "place" : "raise", from, to, removed: [], shapes, ...(auto ? { auto: true } : {}) });
  log(s, { kind: from === null ? "place" : "raise", seat, cell: to, ...(from !== null ? { from } : {}), color: c, ...(auto ? { auto: true } : {}) });
  tally(s, seat, from === null ? "places" : "raises");
  if (LV[to] > 0) tally(s, seat, "upper");
  if (to === TOP) {
    endTurn(s);
    return;
  }
  if (shapes > 0) {
    log(s, { kind: "shape", seat, cell: to, color: c, shapes });
    tally(s, seat, "shapes");
    s.stage = "remove";
    return;
  }
  endTurn(s);
}

function takeBack(s: PyramidState, cell: number, auto: boolean) {
  const seat = s.turn;
  const open = openTurn(s)!;
  s.board[cell] = EMPTY;
  s.reserve[seat]++;
  open.removed.push(cell);
  log(s, { kind: "remove", seat, cell, color: colorOf(s, seat), ...(auto ? { auto: true } : {}) });
  tally(s, seat, "recovered");
  if (open.removed.length >= 2 || freeBalls(s.board, colorOf(s, seat)).length === 0) endTurn(s);
}

/** Timer: take back up to two free balls — highest spot first (the cheapest to give up), then end the turn. */
function autoTakeBack(s: PyramidState) {
  while (s.stage === "remove") {
    const free = freeBalls(s.board, colorOf(s, s.turn));
    if (!free.length) {
      endTurn(s);
      return;
    }
    takeBack(s, free[free.length - 1], true);
  }
}

/**
 * Timer move: a deterministic sensible ball for the seat on turn — complete a
 * shape if possible, else a raise that hands the rival nothing, else the
 * placement that leaves the rival the fewest completing spots.
 */
export function autoMove(s: PyramidState): { from: number | null; to: number } | null {
  const seat = s.turn;
  const c = colorOf(s, seat);
  const rival: Color = c === LIGHT ? DARK : LIGHT;
  const cands: { from: number | null; to: number }[] = [];
  if (s.reserve[seat] > 0) for (const to of placeSpots(s.board)) cands.push({ from: null, to });
  for (const r of raiseOptions(s.board, c)) for (const to of r.to) cands.push({ from: r.from, to });
  let best: { from: number | null; to: number } | null = null;
  let bestScore = -Infinity;
  for (const m of cands) {
    const b = [...s.board];
    if (m.from !== null) b[m.from] = EMPTY;
    b[m.to] = c;
    let score = m.to === TOP ? 1e6 : 0;
    if (shapesAt(b, m.to, c, s.options.rule).length) score += 100;
    if (m.from !== null) score += 40;
    score -= threatSpots(b, rival, s.options.rule).length * 70;
    score += LV[m.to] * 2;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

function endTurn(s: PyramidState) {
  const seat = s.turn;
  s.stage = "move";
  if (s.board[TOP] !== EMPTY) {
    finish(s, seat, "top");
    return;
  }
  const next = otherSeat(seat);
  if (s.reserve[next] <= 0) {
    finish(s, seat, "exhausted");
    return;
  }
  s.turn = next;
}

function finish(s: PyramidState, winner: SeatIndex, reason: EndReason) {
  s.phase = "gameOver";
  s.stage = "move";
  s.winner = winner;
  s.endReason = reason;
  s.offer = null;
  log(s, { kind: "win", seat: winner });
  tally(s, winner, "gamesWon");
  if (reason === "top") tally(s, winner, "topWins");
  if (reason === "exhausted") tally(s, winner, "exhaustWins");
  tally(s, winner, winner === s.light ? "lightWins" : "darkWins");
  s.statTally = tallyMax(s.statTally, winner, "maxLeft", s.reserve[winner]);
  for (const seat of [0, 1]) tally(s, seat, seat === s.light ? "gamesLight" : "gamesDark");
}

// ───────────────────────── results ─────────────────────────

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  color: Color;
}

/** Winner 1st, loser 2nd (a pyramid game always has a winner). */
export function computeRankings(s: PyramidState): RankedSeat[] {
  return [0, 1]
    .map((seat) => ({ seat, color: colorOf(s, seat), rank: s.winner === null ? 1 : s.winner === seat ? 1 : 2 }))
    .sort((a, b) => a.rank - b.rank || a.seat - b.seat);
}

/** Cells of the shapes the open (or last) turn completed — for the glow. */
export function lastShapeCells(s: PyramidState): number[] {
  const t = s.turns.at(-1);
  if (!t || !t.shapes) return [];
  const b = [...s.board];
  for (const r of t.removed) b[r] = t.color;
  const out = new Set<number>();
  for (const sh of shapesAt(b, t.to, t.color, s.options.rule)) for (const c of sh) out.add(c);
  return [...out];
}
