import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 윷판 대소동 (Yut Party) — 2-4p 윷놀이 with a "대소동" event-tile mode.
 * Rules + tuning: boardGameRule/윷판대소동/윷판대소동.md.
 *
 * The traditional 29-station board: 20 stations round the edge and two
 * diagonals through the centre. Four sticks are thrown (도·개·걸·윷·모, and
 * 빽도 when only the marked stick lands flat); 윷/모 and every capture earn
 * another throw, and the turn's results are then spent one by one on any
 * piece. Landing on your own piece stacks (업기), on a rival captures (잡기),
 * and stopping on a corner or the centre takes the shortcut.
 *
 * 대소동 mode adds four single-use tiles on the board (🎁 throw again,
 * 🛡️ shield, 🪤 trap, 🚀 tailwind); each one that is used respawns elsewhere.
 *
 * Pure + deterministic for lockstep: every random draw comes from `state.rng`.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
/** safety valve — a game this long ends on progress (never seen in self-play) */
export const MAX_TURNS = 400;

// ───────────────────────── throws ─────────────────────────

export type Yut = -1 | 1 | 2 | 3 | 4 | 5;
export const YUT_VALUES: readonly Yut[] = [-1, 1, 2, 3, 4, 5];
/** chance that one stick lands flat side (배) up — real sticks are a little more likely to land flat */
export const P_FLAT = 0.58;

export const YUT_INFO: Record<Yut, { name: string; steps: string; animal: string; color: string }> = {
  [-1]: { name: "빽도", steps: "1칸 뒤로", animal: "🐷↩", color: "#f87171" },
  1: { name: "도", steps: "1칸", animal: "🐷", color: "#fca5a5" },
  2: { name: "개", steps: "2칸", animal: "🐶", color: "#fdba74" },
  3: { name: "걸", steps: "3칸", animal: "🐑", color: "#fde047" },
  4: { name: "윷", steps: "4칸 · 한 번 더", animal: "🐮", color: "#86efac" },
  5: { name: "모", steps: "5칸 · 한 번 더", animal: "🐴", color: "#7dd3fc" },
} as Record<Yut, { name: string; steps: string; animal: string; color: string }>;
export const yutName = (v: Yut) => YUT_INFO[v].name;

/** Exact probability of each result for the given rules (used by the rulebook, bots and danger hints). */
export function yutOdds(backdo: boolean): Record<Yut, number> {
  const p = P_FLAT;
  const q = 1 - p;
  const one = 4 * p * q ** 3;
  return {
    [-1]: backdo ? one / 4 : 0,
    1: backdo ? (one * 3) / 4 : one,
    2: 6 * p * p * q * q,
    3: 4 * p ** 3 * q,
    4: p ** 4,
    5: q ** 4,
  } as Record<Yut, number>;
}

/** Sticks (true = flat side up; stick 0 carries the 빽도 mark) → result. */
export function readSticks(sticks: readonly boolean[], backdo: boolean): Yut {
  const flats = sticks.filter(Boolean).length;
  if (flats === 0) return 5;
  if (flats === 1) return backdo && sticks[0] ? -1 : 1;
  return flats as Yut;
}

// ───────────────────────── board graph ─────────────────────────

/** Not on the board yet. */
export const HOME = -1;
/** Made it all the way round. */
export const DONE = -2;
export const NODE_COUNT = 29;
export const START = 0;
export const CORNER_TR = 5;
export const CORNER_TL = 10;
export const CORNER_BL = 15;
export const CENTER = 22;
/** steps from the start to home again along the edge */
export const FULL_LAP = 20;

/**
 * Node ids: 0 = 참먹이 (start/finish, bottom-right), 1-19 round the edge
 * counter-clockwise (5 top-right, 10 top-left, 15 bottom-left), 20-21 →22
 * (centre) →23-24 the diagonal 5→15, 25-26 →22→ 27-28 the diagonal 10→0.
 * Coordinates are in a 0..1 square, y down.
 */
export const NODE_XY: readonly (readonly [number, number])[] = (() => {
  const xy: [number, number][] = [];
  for (let i = 0; i < 20; i++) {
    const side = Math.floor(i / 5);
    const t = (i % 5) / 5;
    if (side === 0) xy.push([1, 1 - t]);
    else if (side === 1) xy.push([1 - t, 0]);
    else if (side === 2) xy.push([0, t]);
    else xy.push([t, 1]);
  }
  const s = 1 / 6;
  xy.push([1 - s, s], [1 - 2 * s, 2 * s], [0.5, 0.5], [2 * s, 1 - 2 * s], [s, 1 - s]);
  xy.push([s, s], [2 * s, 2 * s], [1 - 2 * s, 1 - 2 * s], [1 - s, 1 - s]);
  return xy;
})();

export const BIG_NODES = new Set([START, CORNER_TR, CORNER_TL, CORNER_BL, CENTER]);
/** where a move that starts here turns onto a diagonal */
export const SHORTCUT_FROM = new Set([CORNER_TR, CORNER_TL, CENTER]);

export function nodeName(n: number): string {
  switch (n) {
    case START:
      return "참먹이";
    case CORNER_TR:
      return "모 모퉁이";
    case CORNER_TL:
      return "뒷모 모퉁이";
    case CORNER_BL:
      return "찌모 모퉁이";
    case CENTER:
      return "방(한가운데)";
    default:
      return `${n}번 칸`;
  }
}

/** The next station walking forward, given where the piece came from (only the centre cares). */
function nextNode(cur: number, prev: number): number {
  if (cur >= 0 && cur <= 18) return cur + 1;
  switch (cur) {
    case 19:
      return START;
    case 20:
      return 21;
    case 21:
      return CENTER;
    case CENTER:
      return prev === 21 ? 23 : 27;
    case 23:
      return 24;
    case 24:
      return CORNER_BL;
    case 25:
      return 26;
    case 26:
      return CENTER;
    case 27:
      return 28;
    case 28:
      return START;
  }
  return START;
}

/** First step of a move: stopping on a corner or the centre turns the piece onto the shortcut. */
function firstStep(cur: number, prev: number): number {
  if (cur === HOME) return 1;
  if (cur === CORNER_TR) return 20;
  if (cur === CORNER_TL) return 25;
  if (cur === CENTER) return 27;
  return nextNode(cur, prev);
}

export type FinishRule = "pass" | "land";

interface Walk {
  path: number[];
  end: number;
  trail: number[];
  finished: boolean;
}

/**
 * Walk `n` steps forward. `trail` is every station the piece has stood on
 * (its last entry is the current one) — 빽도 walks it back. `cont` = this is
 * the tail of a move already under way (🚀 tailwind), so no fresh shortcut.
 */
function walkForward(pos: number, trail: readonly number[], n: number, rule: FinishRule, cont = false): Walk {
  // standing on 참먹이 (came round exactly, or 빽도'd onto it): any forward throw takes it home
  if (pos === START) return { path: [START], end: DONE, trail: [], finished: true };
  const path: number[] = [];
  const t = [...trail];
  let cur = pos;
  for (let k = 0; k < n; k++) {
    const prev = t.length >= 2 ? t[t.length - 2] : -1;
    const next = k === 0 && !cont ? firstStep(cur, prev) : nextNode(cur, prev);
    path.push(next);
    if (next === START) {
      if (k < n - 1 || rule === "land") return { path, end: DONE, trail: [], finished: true };
      t.push(START);
      return { path, end: START, trail: t, finished: false };
    }
    t.push(next);
    cur = next;
  }
  return { path, end: cur, trail: t, finished: false };
}

/** One step back along the trail (빽도, 🪤 trap). null = can't go back from here. */
function walkBack(pos: number, trail: readonly number[]): Walk | null {
  if (pos < 0) return null;
  if (trail.length >= 2) {
    const t = trail.slice(0, -1);
    const end = t[t.length - 1];
    return { path: [end], end, trail: t, finished: false };
  }
  if (trail.length === 1 && trail[0] !== START) return { path: [START], end: START, trail: [START], finished: false };
  return null;
}

/** Steps a piece still needs to get home (following its own shortcut choices; 참먹이 counts as 1). */
export function remainingSteps(pos: number, trail: readonly number[]): number {
  if (pos === DONE) return 0;
  if (pos === HOME) return 1 + remainingSteps(1, [1]);
  if (pos === START) return 1;
  let cur = pos;
  let prev = trail.length >= 2 ? trail[trail.length - 2] : -1;
  for (let k = 1; k <= 40; k++) {
    const next = k === 1 ? firstStep(cur, prev) : nextNode(cur, prev);
    if (next === START) return k;
    prev = cur;
    cur = next;
  }
  return 40;
}

// ───────────────────────── 대소동 tiles ─────────────────────────

export type TileKind = "bonus" | "shield" | "trap" | "rocket";
export const TILE_INFO: Record<TileKind, { emoji: string; name: string; desc: string; color: string }> = {
  bonus: { emoji: "🎁", name: "선물", desc: "윷을 한 번 더 던져요", color: "#f472b6" },
  shield: { emoji: "🛡️", name: "방패", desc: "다음에 움직일 때까지 잡히지 않아요(상대가 그 칸에 멈출 수 없어요)", color: "#60a5fa" },
  trap: { emoji: "🪤", name: "덫", desc: "걸리면 왔던 길로 2칸 뒤로 미끄러져요", color: "#a8a29e" },
  rocket: { emoji: "🚀", name: "순풍", desc: "바람을 타고 2칸 더 앞으로", color: "#34d399" },
};
export const TILE_KINDS = Object.keys(TILE_INFO) as TileKind[];
/** Draw weights when a tile (re)spawns. */
const TILE_BAG: TileKind[] = ["bonus", "bonus", "shield", "trap", "trap", "rocket", "rocket"];
export const TILE_COUNT = 6;
/** Stations a tile may sit on: never the start, a corner or the centre, nor the first two steps. */
export const TILE_NODES: readonly number[] = [3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27, 28];
/** tiles chained by one landing (🚀 onto 🪤 …) */
const MAX_TILE_CHAIN = 3;

// ───────────────────────── state ─────────────────────────

export interface YutOptions {
  /** 대소동 event tiles on (false = 전통 윷놀이) */
  chaos: boolean;
  /** 2 vs 2 (seats 0+2 vs 1+3) — only with exactly 4 players */
  team: boolean;
  /** pieces per side (team: per team) */
  pieces: number;
  /** the marked stick makes 빽도 */
  backdo: boolean;
  /** "pass": stopping exactly on 참먹이 waits there, the next throw takes it home · "land": stopping on it is home */
  finish: FinishRule;
}

export const DEFAULT_OPTIONS: YutOptions = { chaos: true, team: false, pieces: 4, backdo: true, finish: "pass" };

/** Fills in defaults and drops what this player count can't do. */
export function normalizeOptions(playerCount: number, o?: Partial<YutOptions> | null): YutOptions {
  const team = !!o?.team && playerCount === 4;
  const defPieces = playerCount === 2 || team ? 4 : 3;
  const pieces = Math.max(2, Math.min(4, Math.round(o?.pieces ?? defPieces)));
  return {
    chaos: o?.chaos ?? DEFAULT_OPTIONS.chaos,
    team,
    pieces,
    backdo: o?.backdo ?? DEFAULT_OPTIONS.backdo,
    finish: o?.finish === "land" ? "land" : "pass",
  };
}

export interface Piece {
  id: number;
  side: number;
  /** HOME, DONE or a node id */
  pos: number;
  /** stations stood on so far (last = current) — walked back by 빽도 / 🪤 */
  trail: number[];
  shield: boolean;
}

export interface Tile {
  node: number;
  kind: TileKind;
}

export type LogKind = "turn" | "throw" | "move" | "void" | "timeout" | "tile" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  side?: number;
  value?: Yut;
  values?: Yut[];
  sticks?: boolean[];
  /** move: stations walked, in order (START at the end = went home) */
  path?: number[];
  from?: number;
  end?: number;
  count?: number;
  captured?: number;
  capturedSide?: number;
  stacked?: number;
  finished?: boolean;
  shortcut?: boolean;
  tile?: TileKind;
  node?: number;
}

export type Phase = "throw" | "move" | "gameOver";

export interface YutState {
  playerCount: number;
  options: YutOptions;
  phase: Phase;
  /** whose turn (a seat) */
  turn: SeatIndex;
  /** bumps on every applied action — actions carry it so a stale tap can't land twice */
  step: number;
  turnCount: number;
  /** throws the current seat still has to make */
  throwsOwed: number;
  /** results thrown this turn and not yet used */
  pool: Yut[];
  lastThrow: { seat: SeatIndex; sticks: boolean[]; value: Yut; seq: number } | null;
  pieces: Piece[];
  tiles: Tile[];
  winnerSide: number | null;
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "throw"; seat: SeatIndex; step: number }
  | { type: "move"; seat: SeatIndex; step: number; value: Yut; unit: number }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 90;

export const sideCount = (s: Pick<YutState, "options" | "playerCount">) => (s.options.team ? 2 : s.playerCount);
export const sideOf = (s: Pick<YutState, "options">, seat: SeatIndex) => (s.options.team ? seat % 2 : seat);
export function seatsOfSide(s: Pick<YutState, "options" | "playerCount">, side: number): SeatIndex[] {
  return Array.from({ length: s.playerCount }, (_, i) => i).filter((seat) => sideOf(s, seat) === side);
}

/** Per-action time limits; the first round of turns gets extra time to read the screen. */
export const THROW_MS = 12_000;
export const MOVE_MS = 25_000;
export const FIRST_TURN_BONUS_MS = 15_000;
export function stepMs(state: YutState): number {
  const base = state.phase === "throw" ? THROW_MS : MOVE_MS;
  return base + (state.turnCount < state.playerCount ? FIRST_TURN_BONUS_MS : 0);
}

export function isStateSyncStale(current: YutState | null, synced: YutState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: YutState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

function nextRandom(s: YutState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

export function startGame(playerCount: number, seed: number, opts?: Partial<YutOptions> | null): YutState {
  const options = normalizeOptions(playerCount, opts);
  const sides = options.team ? 2 : playerCount;
  const pieces: Piece[] = [];
  for (let side = 0; side < sides; side++) for (let k = 0; k < options.pieces; k++) pieces.push({ id: pieces.length, side, pos: HOME, trail: [], shield: false });
  const s: YutState = {
    playerCount,
    options,
    phase: "throw",
    turn: 0,
    step: 1,
    turnCount: 0,
    throwsOwed: 1,
    pool: [],
    lastThrow: null,
    pieces,
    tiles: [],
    winnerSide: null,
    rng: (seed ^ 0x51a7e1) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  if (options.chaos) {
    const nodes = shuffle([...TILE_NODES], seededRng(seed)).slice(0, TILE_COUNT);
    for (const node of nodes) s.tiles.push({ node, kind: TILE_BAG[Math.floor(nextRandom(s) * TILE_BAG.length)] });
  }
  log(s, { kind: "turn", seat: 0 });
  return s;
}

function clone(state: YutState): YutState {
  return {
    ...state,
    options: { ...state.options },
    pool: [...state.pool],
    lastThrow: state.lastThrow ? { ...state.lastThrow, sticks: [...state.lastThrow.sticks] } : null,
    pieces: state.pieces.map((p) => ({ ...p, trail: [...p.trail] })),
    tiles: state.tiles.map((t) => ({ ...t })),
    log: [...state.log],
  };
}

export function pendingSeats(state: YutState): SeatIndex[] {
  return state.phase === "gameOver" ? [] : [state.turn];
}

// ───────────────────────── moves ─────────────────────────

/** A movable unit: a stack on the board (its node) or HOME (a fresh piece). */
export function unitsOf(state: YutState, side: number): number[] {
  const out: number[] = [];
  if (state.pieces.some((p) => p.side === side && p.pos === HOME)) out.push(HOME);
  for (const p of state.pieces) if (p.side === side && p.pos >= 0 && !out.includes(p.pos)) out.push(p.pos);
  return out;
}

function piecesAt(state: YutState, node: number): Piece[] {
  return state.pieces.filter((p) => p.pos === node);
}

const tileAt = (state: YutState, node: number) => state.tiles.find((t) => t.node === node);

/** A rival shielded stack sits here — nobody else may stop on it. */
function blocked(state: YutState, side: number, node: number): boolean {
  return node >= 0 && state.pieces.some((p) => p.pos === node && p.side !== side && p.shield);
}

export interface MoveSim {
  value: Yut;
  unit: number;
  side: number;
  pieceIds: number[];
  /** every station walked, in order (forward, then any tile detour) */
  path: number[];
  end: number;
  trail: number[];
  finished: boolean;
  captureIds: number[];
  capturedSide: number | null;
  /** own pieces already waiting where it stops */
  stackIds: number[];
  /** tiles used, in order */
  tiles: { node: number; kind: TileKind }[];
  extraThrows: number;
  shield: boolean;
  shortcut: boolean;
}

/** What using `value` on `unit` would do (null = not allowed). Pure. */
export function simulateMove(state: YutState, side: number, value: Yut, unit: number): MoveSim | null {
  const ids = unit === HOME ? state.pieces.filter((p) => p.side === side && p.pos === HOME).slice(0, 1).map((p) => p.id) : state.pieces.filter((p) => p.side === side && p.pos === unit).map((p) => p.id);
  if (!ids.length) return null;
  const lead = state.pieces[ids[0]];
  const rule = state.options.finish;
  let walk: Walk | null;
  if (value === -1) {
    if (!state.options.backdo) return null;
    walk = walkBack(lead.pos, lead.trail);
  } else walk = walkForward(lead.pos, lead.trail, value, rule);
  if (!walk) return null;
  if (!walk.finished && blocked(state, side, walk.end)) return null;
  const path = [...walk.path];
  let { end, trail, finished } = walk;
  const tiles: { node: number; kind: TileKind }[] = [];
  let extra = 0;
  let shield = false;
  for (let depth = 0; depth < MAX_TILE_CHAIN && !finished; depth++) {
    const tile = tileAt(state, end);
    if (!tile || tiles.some((t) => t.node === tile.node)) break;
    tiles.push({ node: tile.node, kind: tile.kind });
    if (tile.kind === "bonus") {
      extra++;
      break;
    }
    if (tile.kind === "shield") {
      shield = true;
      break;
    }
    if (tile.kind === "rocket") {
      const r = walkForward(end, trail, 2, rule, true);
      if (!r.finished && blocked(state, side, r.end)) break; // the wind dies down
      path.push(...r.path);
      ({ end, trail, finished } = r);
      continue;
    }
    // trap: slide back two stations along the way it came
    let e = end;
    let t = trail;
    const back: number[] = [];
    for (let i = 0; i < 2; i++) {
      const b = walkBack(e, t);
      if (!b) break;
      e = b.end;
      t = b.trail;
      back.push(e);
    }
    if (!back.length || blocked(state, side, e)) break;
    path.push(...back);
    end = e;
    trail = t;
  }
  let captureIds: number[] = [];
  let capturedSide: number | null = null;
  let stackIds: number[] = [];
  if (!finished) {
    const there = piecesAt(state, end).filter((p) => !ids.includes(p.id));
    const rivals = there.filter((p) => p.side !== side);
    captureIds = rivals.map((p) => p.id);
    capturedSide = rivals.length ? rivals[0].side : null;
    stackIds = there.filter((p) => p.side === side).map((p) => p.id);
    if (stackIds.some((id) => state.pieces[id].shield)) shield = true;
  }
  if (captureIds.length) extra++;
  return {
    value,
    unit,
    side,
    pieceIds: ids,
    path,
    end: finished ? DONE : end,
    trail: finished ? [] : trail,
    finished,
    captureIds,
    capturedSide,
    stackIds,
    tiles,
    extraThrows: extra,
    shield: !finished && shield,
    shortcut: value > 0 && SHORTCUT_FROM.has(lead.pos),
  };
}

/** Every allowed (result, unit) pair for the seat on turn. */
export function legalMoves(state: YutState): MoveSim[] {
  if (state.phase === "gameOver") return [];
  const side = sideOf(state, state.turn);
  const out: MoveSim[] = [];
  for (const value of [...new Set(state.pool)]) {
    for (const unit of unitsOf(state, side)) {
      const sim = simulateMove(state, side, value, unit);
      if (sim) out.push(sim);
    }
  }
  return out;
}

export function isLegal(state: YutState, a: EngineAction): boolean {
  if (state.phase === "gameOver" || a.step !== state.step || a.seat !== state.turn) return false;
  if (a.type === "timeout") return true;
  if (a.type === "throw") return state.phase === "throw";
  return state.phase === "move" && state.pool.includes(a.value) && simulateMove(state, sideOf(state, a.seat), a.value, a.unit) !== null;
}

export function applyAction(state: YutState, action: EngineAction): YutState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  s.step++;
  if (action.type === "timeout") {
    log(s, { kind: "timeout", seat: action.seat });
    if (s.phase === "throw") doThrow(s);
    else {
      const best = autoMove(s);
      if (best) doMove(s, best);
      else settle(s);
    }
    return s;
  }
  if (action.type === "throw") doThrow(s);
  else doMove(s, simulateMove(s, sideOf(s, action.seat), action.value, action.unit)!);
  return s;
}

function doThrow(s: YutState) {
  const sticks = Array.from({ length: 4 }, () => nextRandom(s) < P_FLAT);
  const value = readSticks(sticks, s.options.backdo);
  const seat = s.turn;
  s.throwsOwed--;
  if (value >= 4) s.throwsOwed++;
  s.pool.push(value);
  s.seq++;
  s.lastThrow = { seat, sticks, value, seq: s.seq };
  log(s, { kind: "throw", seat, value, sticks });
  s.statTally = tallyAdd(s.statTally, seat, "throws");
  if (value === 4) s.statTally = tallyAdd(s.statTally, seat, "yut");
  if (value === 5) s.statTally = tallyAdd(s.statTally, seat, "mo");
  if (value === -1) s.statTally = tallyAdd(s.statTally, seat, "backdo");
  settle(s);
}

function doMove(s: YutState, sim: MoveSim) {
  const seat = s.turn;
  const from = s.pieces[sim.pieceIds[0]].pos;
  for (const id of sim.pieceIds) {
    const p = s.pieces[id];
    p.pos = sim.end;
    p.trail = [...sim.trail];
    p.shield = sim.shield;
  }
  for (const id of sim.stackIds) {
    const p = s.pieces[id];
    p.trail = [...sim.trail];
    p.shield = sim.shield;
  }
  for (const id of sim.captureIds) {
    const p = s.pieces[id];
    p.pos = HOME;
    p.trail = [];
    p.shield = false;
  }
  s.pool.splice(s.pool.indexOf(sim.value), 1);
  s.throwsOwed += sim.extraThrows;
  log(s, {
    kind: "move",
    seat,
    side: sim.side,
    value: sim.value,
    path: sim.path,
    from,
    end: sim.end,
    count: sim.pieceIds.length,
    captured: sim.captureIds.length,
    capturedSide: sim.capturedSide ?? undefined,
    stacked: sim.stackIds.length,
    finished: sim.finished,
    shortcut: sim.shortcut,
  });
  // tiles: used up, and a fresh one pops up somewhere else
  for (const t of sim.tiles) {
    log(s, { kind: "tile", seat, tile: t.kind, node: t.node });
    s.tiles = s.tiles.filter((x) => x.node !== t.node);
    s.statTally = tallyAdd(s.statTally, seat, "tiles");
  }
  for (let i = 0; i < sim.tiles.length; i++) spawnTile(s);

  // stats
  if (sim.captureIds.length) {
    s.statTally = tallyAdd(s.statTally, seat, "captures", sim.captureIds.length);
    if (sim.value === -1) s.statTally = tallyAdd(s.statTally, seat, "backdoCaptures");
    if (!s.options.team && sim.capturedSide !== null) s.statTally = tallyAdd(s.statTally, sim.capturedSide, "caught", sim.captureIds.length);
  }
  if (sim.shortcut) s.statTally = tallyAdd(s.statTally, seat, "shortcuts");
  if (sim.stackIds.length) s.statTally = tallyAdd(s.statTally, seat, "stacks");
  s.statTally = tallyMax(s.statTally, seat, "maxStack", sim.pieceIds.length + (sim.finished ? 0 : sim.stackIds.length));
  if (sim.finished) {
    s.statTally = tallyAdd(s.statTally, seat, "piecesHome", sim.pieceIds.length);
    s.statTally = tallyMax(s.statTally, seat, "bigFinish", sim.pieceIds.length);
  }

  if (s.pieces.filter((p) => p.side === sim.side).every((p) => p.pos === DONE)) {
    s.winnerSide = sim.side;
    endGame(s);
    return;
  }
  settle(s);
}

function spawnTile(s: YutState) {
  if (!s.options.chaos) return;
  const free = TILE_NODES.filter((n) => !tileAt(s, n) && !s.pieces.some((p) => p.pos === n));
  if (!free.length) return;
  const node = free[Math.floor(nextRandom(s) * free.length)];
  const kind = TILE_BAG[Math.floor(nextRandom(s) * TILE_BAG.length)];
  s.tiles.push({ node, kind });
}

/** After every action: throw again, move, or pass the turn (dropping results nothing can use). */
function settle(s: YutState) {
  if (s.phase === "gameOver") return;
  if (s.throwsOwed > 0) {
    s.phase = "throw";
    return;
  }
  if (s.pool.length && legalMoves({ ...s, phase: "move" }).length) {
    s.phase = "move";
    return;
  }
  if (s.pool.length) {
    log(s, { kind: "void", seat: s.turn, values: [...s.pool] });
    s.pool = [];
  }
  nextTurn(s);
}

function nextTurn(s: YutState) {
  s.turnCount++;
  if (s.turnCount >= MAX_TURNS) {
    endGame(s);
    return;
  }
  s.turn = (s.turn + 1) % s.playerCount;
  s.throwsOwed = 1;
  s.pool = [];
  s.phase = "throw";
  log(s, { kind: "turn", seat: s.turn });
}

function endGame(s: YutState) {
  s.phase = "gameOver";
  s.pool = [];
  s.throwsOwed = 0;
  log(s, { kind: "end", seat: -1, side: s.winnerSide ?? undefined });
  const ranks = computeRankings(s);
  for (const r of ranks) {
    if (r.rank === 1) s.statTally = tallyAdd(s.statTally, r.seat, "gamesWon");
    s.statTally = tallyMax(s.statTally, r.seat, "maxHome", r.done);
  }
}

// ───────────────────────── results ─────────────────────────

/** 0..FULL_LAP per piece: how far round it has got. */
export function pieceProgress(p: Piece): number {
  if (p.pos === DONE) return FULL_LAP;
  if (p.pos === HOME) return 0;
  return Math.max(0, FULL_LAP - remainingSteps(p.pos, p.trail));
}

export interface SideStanding {
  side: number;
  done: number;
  progress: number;
}

export function sideStanding(state: YutState, side: number): SideStanding {
  const mine = state.pieces.filter((p) => p.side === side);
  return { side, done: mine.filter((p) => p.pos === DONE).length, progress: mine.reduce((a, p) => a + pieceProgress(p), 0) };
}

export interface RankedSeat {
  seat: SeatIndex;
  side: number;
  rank: number;
  done: number;
  progress: number;
}

/** The side that got everyone home is 1st; the rest by pieces home, then distance covered. Teammates share a rank. */
export function computeRankings(state: YutState): RankedSeat[] {
  const sides = Array.from({ length: sideCount(state) }, (_, side) => sideStanding(state, side));
  sides.sort((a, b) => Number(b.side === state.winnerSide) - Number(a.side === state.winnerSide) || b.done - a.done || b.progress - a.progress || a.side - b.side);
  const rankOf = new Map<number, number>();
  sides.forEach((x, i) => {
    const prev = sides[i - 1];
    const tied = prev && x.side !== state.winnerSide && prev.side !== state.winnerSide && prev.done === x.done && prev.progress === x.progress;
    rankOf.set(x.side, tied ? rankOf.get(prev.side)! : i + 1);
  });
  const rows: RankedSeat[] = Array.from({ length: state.playerCount }, (_, seat) => {
    const side = sideOf(state, seat);
    const st = sides.find((x) => x.side === side)!;
    return { seat, side, rank: rankOf.get(side)!, done: st.done, progress: st.progress };
  });
  rows.sort((a, b) => a.rank - b.rank || a.seat - b.seat);
  return rows;
}

// ───────────────────────── move judgement (bots, 💡 hint, timeouts) ─────────────────────────

/**
 * Chance that some rival lands exactly on `node` with one throw before my next
 * turn (rough: each rival unit, one throw each). Tiles are ignored.
 */
export function danger(state: YutState, side: number, node: number): number {
  if (node < 0) return 0;
  const odds = yutOdds(state.options.backdo);
  let miss = 1;
  for (let other = 0; other < sideCount(state); other++) {
    if (other === side) continue;
    for (const unit of unitsOf(state, other)) {
      let hit = 0;
      for (const v of YUT_VALUES) {
        if (!odds[v]) continue;
        const lead = unit === HOME ? { pos: HOME, trail: [] as number[] } : state.pieces.find((p) => p.side === other && p.pos === unit)!;
        const w = v === -1 ? walkBack(lead.pos, lead.trail) : walkForward(lead.pos, lead.trail, v, state.options.finish);
        if (w && !w.finished && w.end === node) hit += odds[v];
      }
      miss *= 1 - Math.min(0.95, hit);
    }
  }
  return 1 - miss;
}

export interface Weights {
  /** how much risk of being captured matters (0 = ignore) */
  risk: number;
  /** capture appetite */
  capture: number;
  /** value of keeping pieces stacked */
  stack: number;
}
export const FULL_WEIGHTS: Weights = { risk: 1, capture: 1, stack: 1 };

/** Heuristic value of a move for its side. Deterministic. */
export function moveValue(state: YutState, sim: MoveSim, w: Weights = FULL_WEIGHTS): number {
  const movers = sim.pieceIds.map((id) => state.pieces[id]);
  const before = movers.reduce((a, p) => a + pieceProgress(p), 0);
  const afterEach = sim.finished ? FULL_LAP : Math.max(0, FULL_LAP - remainingSteps(sim.end, sim.trail));
  let v = afterEach * movers.length - before;
  if (sim.finished) v += 3 * movers.length;
  if (sim.captureIds.length) {
    const victims = sim.captureIds.reduce((a, id) => a + pieceProgress(state.pieces[id]), 0);
    v += w.capture * (6 + victims * 0.6 + 2.5 * (sim.captureIds.length - 1));
  }
  v += 3.5 * (sim.extraThrows - (sim.captureIds.length ? 1 : 0)) + (sim.captureIds.length ? 3 : 0);
  if (sim.shield) v += 1.5;
  if (sim.stackIds.length) v += w.stack * 1.2 * sim.stackIds.length;
  if (!sim.finished && SHORTCUT_FROM.has(sim.end)) v += 1.5;
  if (!sim.finished && sim.end >= 0 && !sim.shield) {
    const total = movers.length + sim.stackIds.length;
    const worth = total * (afterEach * 0.7 + 4);
    // the board after this move, for the rivals' reply
    const after: YutState = { ...state, pieces: state.pieces.map((p) => (sim.captureIds.includes(p.id) ? { ...p, pos: HOME, trail: [] } : sim.pieceIds.includes(p.id) ? { ...p, pos: sim.end, trail: sim.trail } : p)) };
    v -= w.risk * danger(after, sim.side, sim.end) * worth;
  }
  if (sim.unit >= 0) {
    const leftBehind = movers.length;
    v += w.risk * danger(state, sim.side, sim.unit) * leftBehind * (before / leftBehind * 0.7 + 4) * 0.8;
  }
  return v;
}

/** Legal moves, best first, by `moveValue`. */
export function rankMoves(state: YutState, w: Weights = FULL_WEIGHTS): { sim: MoveSim; value: number }[] {
  return legalMoves(state)
    .map((sim) => ({ sim, value: moveValue(state, sim, w) }))
    .sort((a, b) => b.value - a.value);
}

/**
 * How good a position is for `side`: distance covered (rivals' counts against
 * it), minus the risk of being captured on the next round of throws, plus
 * stacks, shortcut corners and throws still owed this turn.
 */
export function positionValue(s: YutState, side: number, w: Weights = FULL_WEIGHTS): number {
  let v = 0;
  for (const p of s.pieces) {
    const prog = pieceProgress(p) + (p.pos === DONE ? 3 : 0);
    v += p.side === side ? prog : -prog * 0.85;
  }
  for (const unit of unitsOf(s, side)) {
    if (unit < 0) continue;
    const stack = s.pieces.filter((p) => p.side === side && p.pos === unit);
    if (stack.length > 1) v += w.stack * 1.2 * (stack.length - 1);
    if (SHORTCUT_FROM.has(unit)) v += 1.5;
    if (stack.some((p) => p.shield)) continue;
    const worth = stack.reduce((a, p) => a + pieceProgress(p) * 0.7 + 4, 0);
    v -= w.risk * danger(s, side, unit) * worth;
  }
  if (s.phase !== "gameOver" && sideOf(s, s.turn) === side) v += 3.5 * s.throwsOwed * (w.capture > 0.5 ? 1 : 0.5);
  if (s.winnerSide === side) v += 1000;
  return v;
}

function bestLine(s: YutState, side: number, w: Weights, depth: number): number {
  if (depth === 0 || s.phase !== "move" || sideOf(s, s.turn) !== side) return positionValue(s, side, w);
  let best = -Infinity;
  for (const sim of legalMoves(s)) {
    const next = applyAction(s, { type: "move", seat: s.turn, step: s.step, value: sim.value, unit: sim.unit });
    best = Math.max(best, bestLine(next, side, w, depth - 1));
  }
  return best === -Infinity ? positionValue(s, side, w) : best;
}

/**
 * Whole-turn planner: tries every order of spending the results in the pool
 * (up to `depth` moves) and scores where the turn ends up. Best first.
 */
export function planMoves(state: YutState, w: Weights = FULL_WEIGHTS, depth = 3): { sim: MoveSim; value: number }[] {
  const side = sideOf(state, state.turn);
  return legalMoves(state)
    .map((sim) => {
      const next = applyAction(state, { type: "move", seat: state.turn, step: state.step, value: sim.value, unit: sim.unit });
      return { sim, value: bestLine(next, side, w, depth - 1) };
    })
    .sort((a, b) => b.value - a.value);
}

/** The move a silent seat makes on timeout, and what 💡 suggests. */
export function autoMove(state: YutState): MoveSim | null {
  return planMoves(state)[0]?.sim ?? null;
}
