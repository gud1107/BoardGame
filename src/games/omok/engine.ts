import { seededRng } from "@/lib/rng";
import { tallyAdd, type StatTally } from "@/games/shared/statTally";
import {
  BLACK,
  EMPTY,
  WHITE,
  forbiddenKind,
  greedyMove,
  lineNeighbours,
  makesFive,
  shapeAt,
  winLineAt,
  type Color,
  type ForbiddenKind,
  type RuleSet,
} from "./rules";

/**
 * 오목 (Omok / Gomoku) — 2 players, black and white take turns putting one
 * stone on an empty intersection; five in a row wins. Rules + tuning:
 * boardGameRule/오목/오목.md.
 *
 * Room options: rule set (renju · korean 일반룰 · free), board 15×15 or 19×19,
 * timer per move, host colour (black · white · random). Extras: 무르기
 * (takeback, the opponent must accept — max 3 per game each), 무승부 제안
 * (draw offer, max 3), 기권 (resign). Timeout = the engine plays a
 * deterministic sensible stone for that seat (so a game never stalls), and
 * the room shell starts a bot-takeover vote after 3 timeouts in a row.
 *
 * Pure + deterministic for lockstep: no Date/Math.random; every action
 * carries `step`, so a stale tap or a double-delivered broadcast is a no-op.
 *
 * Interpretation notes (rulebook §5.4):
 * - A forbidden point is simply not playable (the UI marks it ✖). Official
 *   renju makes playing it a loss; online that only punishes mis-taps.
 * - A five beats every restriction: black's exact five that is also a 3-3 or
 *   4-4 wins.
 * - Korean 일반룰: six or more is not a win but is a legal move.
 */

export type SeatIndex = number;
export { BLACK, WHITE, EMPTY };
export type { Color, RuleSet, ForbiddenKind };

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export type BoardSize = 15 | 19;
export type TimerMode = "blitz" | "normal" | "relaxed";
export type HostColor = "black" | "white" | "random";

export interface OmokOptions {
  rule: RuleSet;
  size: BoardSize;
  timer: TimerMode;
  /** colour of seat 0 (the host) */
  hostColor: HostColor;
}
export const DEFAULT_OPTIONS: OmokOptions = { rule: "renju", size: 15, timer: "normal", hostColor: "random" };

export function normalizeOptions(o?: Partial<OmokOptions> | null): OmokOptions {
  const rule: RuleSet = o?.rule === "korean" || o?.rule === "free" ? o.rule : "renju";
  const size: BoardSize = o?.size === 19 ? 19 : 15;
  const timer: TimerMode = o?.timer === "blitz" || o?.timer === "relaxed" ? o.timer : "normal";
  const hostColor: HostColor = o?.hostColor === "black" || o?.hostColor === "white" ? o.hostColor : "random";
  return { rule, size, timer, hostColor };
}

export const RULE_INFO: Record<RuleSet, { label: string; short: string; desc: string }> = {
  renju: { label: "🎌 렌주룰", short: "렌주", desc: "흑은 정확히 5목만 승리 · 흑만 3-3·4-4·장목(6목 이상) 금지 · 백은 제한 없음(장목도 승리). 흑의 선수 이점을 줄인 공식 규칙." },
  korean: { label: "🇰🇷 일반룰", short: "일반", desc: "흑·백 모두 3-3(쌍삼) 금지 · 정확히 5목만 승리(6목 이상은 승리 아님) · 4-4와 4-3은 허용." },
  free: { label: "🆓 자유룰", short: "자유", desc: "금지 없음 · 5목 이상이면 누구나 승리. 흑(선수)이 꽤 유리해요." },
};

export const TIMER_INFO: Record<TimerMode, { label: string; move: number }> = {
  blitz: { label: "⚡ 빠르게", move: 15_000 },
  normal: { label: "⏱️ 보통", move: 30_000 },
  relaxed: { label: "🍵 여유", move: 60_000 },
};
/** the responder gets this long to answer a takeback/draw offer (silence = decline) */
export const OFFER_MS = 20_000;
/** the first two stones are easy — but give a slow starter a little extra */
export const FIRST_MOVE_BONUS_MS = 10_000;
export const MAX_TAKEBACKS = 3;
export const MAX_DRAW_OFFERS = 3;

export type OfferKind = "takeback" | "draw";
export interface Offer {
  kind: OfferKind;
  from: SeatIndex;
  /** moves.length when offered */
  ply: number;
}

export type Phase = "play" | "gameOver";
export type EndReason = "five" | "resign" | "draw-full" | "draw-agreed";

export type LogKind = "place" | "timeout" | "offer" | "accept" | "decline" | "takeback" | "resign" | "win" | "draw";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  cell?: number;
  color?: Color;
  offer?: OfferKind;
  /** stones removed by a takeback */
  removed?: number;
  /** place: what the stone made */
  four?: boolean;
  openFour?: boolean;
  openThree?: boolean;
  /** place: stopped the rival's five */
  block?: boolean;
  /** place: by the timer, not the player */
  auto?: boolean;
}

export interface OmokState {
  options: OmokOptions;
  size: BoardSize;
  playerCount: 2;
  phase: Phase;
  /** seat that plays black (moves first) */
  black: SeatIndex;
  turn: SeatIndex;
  /** bumps on every applied action */
  step: number;
  board: number[];
  /** cells in play order (black first) */
  moves: number[];
  offer: Offer | null;
  takebacksUsed: [number, number];
  drawOffersUsed: [number, number];
  /** moves.length of each seat's last draw offer — one offer per position */
  lastDrawPly: [number, number];
  winner: SeatIndex | null;
  endReason: EndReason | null;
  winLine: number[] | null;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "place"; seat: SeatIndex; step: number; cell: number }
  | { type: "offer"; seat: SeatIndex; step: number; kind: OfferKind }
  | { type: "respond"; seat: SeatIndex; step: number; accept: boolean }
  | { type: "resign"; seat: SeatIndex; step: number }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 60;

export const colorOf = (s: Pick<OmokState, "black">, seat: SeatIndex): Color => (seat === s.black ? BLACK : WHITE);
export const seatOfColor = (s: Pick<OmokState, "black">, c: Color): SeatIndex => (c === BLACK ? s.black : 1 - s.black);
export const otherSeat = (seat: SeatIndex): SeatIndex => 1 - seat;
/** colour to move = by move parity, black first */
export const toMove = (s: Pick<OmokState, "moves">): Color => (s.moves.length % 2 === 0 ? BLACK : WHITE);

export const COLS = "ABCDEFGHJKLMNOPQRST"; // no "I", like a go board
/** "H8" — columns A-T (no I) left→right, rows 1..N bottom→top from black's side. */
export function cellName(size: number, c: number): string {
  return `${COLS[c % size]}${size - Math.floor(c / size)}`;
}
export const centerOf = (size: number) => Math.floor(size / 2) * size + Math.floor(size / 2);

/** star points (화점): 15×15 → 5, 19×19 → 9 */
export function starPoints(size: number): number[] {
  const lines = size === 19 ? [3, 9, 15] : [3, 7, 11];
  const out: number[] = [];
  for (const r of lines) for (const c of lines) if (size === 19 || (r === 7) === (c === 7)) out.push(r * size + c);
  return out;
}

// ───────────────────────── timers ─────────────────────────

/** Who the clock is waiting on: the offer's responder while one is pending, else the seat on turn. */
export function currentActor(s: OmokState): SeatIndex | null {
  if (s.phase === "gameOver") return null;
  if (s.offer) return otherSeat(s.offer.from);
  return s.turn;
}

/** Time this client gives the current step. */
export function stepMs(s: OmokState): number {
  if (s.offer) return OFFER_MS;
  return TIMER_INFO[s.options.timer].move + (s.moves.length < 2 ? FIRST_MOVE_BONUS_MS : 0);
}

export function isStateSyncStale(current: OmokState | null, synced: OmokState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

// ───────────────────────── internals ─────────────────────────

function log(s: OmokState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}
function tally(s: OmokState, seat: SeatIndex, key: string, by = 1) {
  s.statTally = tallyAdd(s.statTally, seat, key, by);
}

function clone(s: OmokState): OmokState {
  return {
    ...s,
    options: { ...s.options },
    board: [...s.board],
    moves: [...s.moves],
    offer: s.offer ? { ...s.offer } : null,
    takebacksUsed: [...s.takebacksUsed],
    drawOffersUsed: [...s.drawOffersUsed],
    lastDrawPly: [...s.lastDrawPly],
    winLine: s.winLine ? [...s.winLine] : null,
    log: [...s.log],
  };
}

// ───────────────────────── setup ─────────────────────────

export function startGame(_playerCount: number, seed: number, opts?: Partial<OmokOptions> | null): OmokState {
  const options = normalizeOptions(opts);
  const rng = seededRng(seed);
  const hostBlack = options.hostColor === "black" ? true : options.hostColor === "white" ? false : rng() < 0.5;
  const black = hostBlack ? 0 : 1;
  const size = options.size;
  return {
    options,
    size,
    playerCount: 2,
    phase: "play",
    black,
    turn: black,
    step: 0,
    board: new Array(size * size).fill(EMPTY),
    moves: [],
    offer: null,
    takebacksUsed: [0, 0],
    drawOffersUsed: [0, 0],
    lastDrawPly: [-1, -1],
    winner: null,
    endReason: null,
    winLine: null,
    seq: 0,
    log: [],
    statTally: {},
  };
}

// ───────────────────────── queries ─────────────────────────

/** Why the seat on turn may not play `cell` ("taken" if occupied), or null when it may. */
export function whyIllegal(s: OmokState, cell: number): ForbiddenKind | "taken" | "range" | null {
  if (!Number.isInteger(cell) || cell < 0 || cell >= s.board.length) return "range";
  if (s.board[cell] !== EMPTY) return "taken";
  return forbiddenKind([...s.board], s.size, cell, toMove(s), s.options.rule);
}

/** Every forbidden empty point for the colour to move (for the ✖ marks). Only cells near stones can be forbidden. */
export function forbiddenPoints(s: OmokState): { cell: number; kind: ForbiddenKind }[] {
  if (s.phase !== "play") return [];
  const c = toMove(s);
  const out: { cell: number; kind: ForbiddenKind }[] = [];
  const scratch = [...s.board];
  for (let p = 0; p < scratch.length; p++) {
    if (scratch[p] !== EMPTY) continue;
    const k = forbiddenKind(scratch, s.size, p, c, s.options.rule);
    if (k) out.push({ cell: p, kind: k });
  }
  return out;
}

/** Points where `c` would win at once (⚠️ marks: the rival's must-block points, my own winning points). */
export function winningPoints(s: OmokState, c: Color): number[] {
  const scratch = [...s.board];
  const out: number[] = [];
  for (let p = 0; p < scratch.length; p++) {
    if (scratch[p] !== EMPTY) continue;
    if (!makesFive(scratch, s.size, p, c, s.options.rule)) continue;
    if (forbiddenKind(scratch, s.size, p, c, s.options.rule)) continue;
    out.push(p);
  }
  return out;
}

export const canTakeback = (s: OmokState, seat: SeatIndex) =>
  s.phase === "play" && !s.offer && s.takebacksUsed[seat] < MAX_TAKEBACKS && s.moves.some((_, i) => (i % 2 === 0 ? s.black : otherSeat(s.black)) === seat);
export const canOfferDraw = (s: OmokState, seat: SeatIndex) =>
  s.phase === "play" && !s.offer && s.drawOffersUsed[seat] < MAX_DRAW_OFFERS && s.lastDrawPly[seat] !== s.moves.length && s.moves.length >= 10;

export function isLegal(s: OmokState, a: EngineAction): boolean {
  if (s.phase === "gameOver" || a.step !== s.step || (a.seat !== 0 && a.seat !== 1)) return false;
  switch (a.type) {
    case "place":
      return !s.offer && a.seat === s.turn && whyIllegal(s, a.cell) === null;
    case "timeout":
      return a.seat === currentActor(s);
    case "resign":
      return true;
    case "offer":
      return a.kind === "takeback" ? canTakeback(s, a.seat) : canOfferDraw(s, a.seat);
    case "respond":
      return !!s.offer && a.seat === otherSeat(s.offer.from) && typeof a.accept === "boolean";
    default:
      return false;
  }
}

/** Legal stones for the seat (all empty non-forbidden cells) — plus nothing else: offers/resign aren't "moves". */
export function getValidMoves(s: OmokState, seat: SeatIndex): EngineAction[] {
  const actor = currentActor(s);
  if (actor === null || actor !== seat) return [];
  if (s.offer) return [true, false].map((accept) => ({ type: "respond", seat, step: s.step, accept }));
  const out: EngineAction[] = [];
  const c = toMove(s);
  const scratch = [...s.board];
  for (let p = 0; p < scratch.length; p++) {
    if (scratch[p] !== EMPTY) continue;
    if (forbiddenKind(scratch, s.size, p, c, s.options.rule)) continue;
    out.push({ type: "place", seat, step: s.step, cell: p });
  }
  return out;
}

// ───────────────────────── apply ─────────────────────────

export function applyAction(state: OmokState, a: EngineAction): OmokState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.step++;
  switch (a.type) {
    case "place":
      put(s, a.seat, a.cell, false);
      return s;
    case "timeout": {
      log(s, { kind: "timeout", seat: a.seat });
      tally(s, a.seat, "timeouts");
      if (s.offer) {
        // silence = decline
        log(s, { kind: "decline", seat: a.seat, offer: s.offer.kind });
        s.offer = null;
        return s;
      }
      const cell = greedyMove(s.board, s.size, toMove(s), s.options.rule);
      if (cell < 0) {
        endDraw(s, "draw-full");
        return s;
      }
      put(s, a.seat, cell, true);
      return s;
    }
    case "resign": {
      log(s, { kind: "resign", seat: a.seat });
      s.offer = null;
      finish(s, otherSeat(a.seat), "resign", null);
      return s;
    }
    case "offer": {
      s.offer = { kind: a.kind, from: a.seat, ply: s.moves.length };
      if (a.kind === "takeback") s.takebacksUsed[a.seat]++;
      else {
        s.drawOffersUsed[a.seat]++;
        s.lastDrawPly[a.seat] = s.moves.length;
      }
      log(s, { kind: "offer", seat: a.seat, offer: a.kind });
      return s;
    }
    case "respond": {
      const offer = s.offer!;
      s.offer = null;
      if (!a.accept) {
        log(s, { kind: "decline", seat: a.seat, offer: offer.kind });
        return s;
      }
      log(s, { kind: "accept", seat: a.seat, offer: offer.kind });
      if (offer.kind === "draw") {
        endDraw(s, "draw-agreed");
        return s;
      }
      // takeback: remove back to (and including) the requester's last stone
      let removed = 0;
      while (s.moves.length) {
        const ply = s.moves.length - 1;
        const owner = ply % 2 === 0 ? s.black : otherSeat(s.black);
        s.board[s.moves.pop()!] = EMPTY;
        removed++;
        if (owner === offer.from) break;
      }
      s.turn = toMove(s) === BLACK ? s.black : otherSeat(s.black);
      log(s, { kind: "takeback", seat: offer.from, removed });
      tally(s, offer.from, "takebacks");
      return s;
    }
  }
  return s;
}

/** Puts the stone of the seat on turn (legality already checked), scores the shape, checks the end. */
function put(s: OmokState, seat: SeatIndex, cell: number, auto: boolean) {
  const c = toMove(s);
  const rule = s.options.rule;
  const rival: Color = c === BLACK ? WHITE : BLACK;
  // block = the rival would have won here
  const block = makesFive(s.board, s.size, cell, rival, rule);
  const shape = shapeAt(s.board, s.size, cell, c, rule);
  s.board[cell] = c;
  s.moves.push(cell);
  const openThree = !shape.five && shape.fours === 0 && shape.threes > 0;
  log(s, { kind: "place", seat, cell, color: c, four: !shape.five && shape.fours > 0, openFour: !shape.five && shape.openFours > 0, openThree, block, auto });
  tally(s, seat, "stones");
  if (block) tally(s, seat, "blocks");
  if (!shape.five) {
    if (shape.fours > 0) tally(s, seat, "fours");
    if (shape.openFours > 0) tally(s, seat, "openFours");
    if (shape.fours + shape.threes >= 2) tally(s, seat, "doubleThreats");
    if (shape.fours > 0 && shape.threes > 0) tally(s, seat, "fourThrees");
  }
  const line = winLineAt(s.board, s.size, cell, c, rule);
  if (line) {
    finish(s, seat, "five", line);
    return;
  }
  const empties = s.board.length - s.moves.length;
  // only a nearly full board can leave the next colour with nothing legal (forbidden points need stones around)
  if (empties === 0 || (empties <= 40 && !s.board.some((v, p) => v === EMPTY && !forbiddenKind(s.board, s.size, p, rival, rule)))) {
    // board full (or the next colour has nowhere legal left)
    endDraw(s, "draw-full");
    return;
  }
  s.turn = otherSeat(seat);
}

function finish(s: OmokState, winner: SeatIndex, reason: EndReason, line: number[] | null) {
  s.phase = "gameOver";
  s.winner = winner;
  s.endReason = reason;
  s.winLine = line;
  s.offer = null;
  log(s, { kind: "win", seat: winner });
  tally(s, winner, "gamesWon");
  if (reason === "five") {
    tally(s, winner, "fiveWins");
    const myStones = s.moves.filter((_, i) => (i % 2 === 0 ? s.black : otherSeat(s.black)) === winner).length;
    if (myStones <= 15) tally(s, winner, "shortWins");
  }
  tally(s, winner, winner === s.black ? "blackWins" : "whiteWins");
  for (const seat of [0, 1]) tally(s, seat, seat === s.black ? "gamesBlack" : "gamesWhite");
}

function endDraw(s: OmokState, reason: EndReason) {
  s.phase = "gameOver";
  s.winner = null;
  s.endReason = reason;
  s.winLine = null;
  s.offer = null;
  log(s, { kind: "draw", seat: s.turn });
  for (const seat of [0, 1]) {
    tally(s, seat, "draws");
    tally(s, seat, seat === s.black ? "gamesBlack" : "gamesWhite");
  }
}

// ───────────────────────── results ─────────────────────────

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  color: Color;
}

/** Winner 1st, loser 2nd; a draw ranks both 1st. */
export function computeRankings(s: OmokState): RankedSeat[] {
  return [0, 1]
    .map((seat) => ({ seat, color: colorOf(s, seat), rank: s.winner === null ? 1 : s.winner === seat ? 1 : 2 }))
    .sort((a, b) => a.rank - b.rank || a.seat - b.seat);
}

/** Cells the last stone could have changed (threat refresh window) — exported for the board's ⚠️ marks. */
export function nearLast(s: OmokState): number[] {
  const last = s.moves.at(-1);
  return last === undefined ? [] : lineNeighbours(s.size, last);
}

/** The board after the first `ply` moves (기보 복기). */
export function boardAtPly(s: Pick<OmokState, "moves" | "size">, ply: number): number[] {
  const b = new Array(s.size * s.size).fill(EMPTY);
  for (let i = 0; i < Math.min(ply, s.moves.length); i++) b[s.moves[i]] = i % 2 === 0 ? BLACK : WHITE;
  return b;
}
