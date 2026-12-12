import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 골목 지도 그리기 (Alley Map) — original 1-8p simultaneous roll-and-draw route game.
 * Rules: boardGameRule/골목지도그리기/골목지도그리기.md.
 *
 * Everyone has the same 7×7 neighbourhood map with seven printed landmarks
 * (🏠🏫🏥🏪🚉🌳📮, same cells for all). Each round two shared road dice are rolled
 * and every player secretly draws BOTH roads on their own map (any empty cell,
 * any rotation); all maps update together. Roads that meet edge-to-edge (or
 * touch a landmark) form one alley network.
 *
 * Score at the end: per network, the landmarks it links (2→3, 3→6, 4→10,
 * 5→15, 6→21, 7→28) + 🛵 delivery orders
 * (link the two named landmarks: first round to do it ⭐4, later ⭐1)
 * − 1 per 🚧 dead end (a road side that leads nowhere: the map edge, an empty
 * cell or the blank side of another road).
 *
 * Pure + deterministic for lockstep and the secure server: all randomness comes
 * from `state.rng`. `mapView` hides the rng and others' unrevealed drawings.
 */

export type Seat = number;

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export const SIZE = 7;
export const CELLS = SIZE * SIZE;
export const PLACE_SECONDS = [30, 45, 60] as const;

export interface GameOptions {
  rounds: 9 | 12;
  placeSeconds: (typeof PLACE_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { rounds: 12, placeSeconds: 45 };

// ───────────────────────── roads ─────────────────────────

/** Side bits: north, east, south, west. */
export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;
export const SIDES = [N, E, S, W] as const;
const OPP: Record<number, number> = { [N]: S, [E]: W, [S]: N, [W]: E };
const DR: Record<number, number> = { [N]: -1, [E]: 0, [S]: 1, [W]: 0 };
const DC: Record<number, number> = { [N]: 0, [E]: 1, [S]: 0, [W]: -1 };

export type Shape = "straight" | "corner" | "tee" | "cross" | "gate";
export interface ShapeInfo {
  name: string;
  /** sides at rotation 0 */
  mask: number;
  /** distinct rotations (cross 1, straight 2, others 4) */
  turns: number;
  glyph: string;
}
export const SHAPES: Record<Shape, ShapeInfo> = {
  straight: { name: "직선", mask: N | S, turns: 2, glyph: "┃" },
  corner: { name: "꺾인 길", mask: N | E, turns: 4, glyph: "┗" },
  tee: { name: "세 갈래", mask: N | E | S, turns: 4, glyph: "┣" },
  cross: { name: "사거리", mask: N | E | S | W, turns: 1, glyph: "╋" },
  gate: { name: "대문", mask: N, turns: 4, glyph: "╹" },
};

/** The two shared dice (rulebook §2). */
export const DICE: readonly (readonly Shape[])[] = [
  ["straight", "straight", "corner", "corner", "tee", "gate"],
  ["corner", "tee", "tee", "cross", "straight", "gate"],
];

/** Rotate a side mask clockwise `r` quarter turns. */
export function rotateMask(mask: number, r: number): number {
  let m = mask;
  for (let i = 0; i < ((r % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}
export const maskOf = (shape: Shape, rot: number) => rotateMask(SHAPES[shape].mask, rot);

// ───────────────────────── landmarks ─────────────────────────

export interface LandmarkInfo {
  emoji: string;
  name: string;
}
export const LANDMARKS: readonly LandmarkInfo[] = [
  { emoji: "🏠", name: "우리집" },
  { emoji: "🏫", name: "학교" },
  { emoji: "🏥", name: "병원" },
  { emoji: "🏪", name: "편의점" },
  { emoji: "🚉", name: "역" },
  { emoji: "🌳", name: "공원" },
  { emoji: "📮", name: "우체국" },
];
export const LANDMARK_COUNT = LANDMARKS.length;

/** Points for one network by the number of landmarks it links. */
export const LINK_POINTS = [0, 0, 3, 6, 10, 15, 21, 28] as const;

/** Numbers tuned by self-play (rulebook §7). */
export const TUNING = {
  orderFirst: 4,
  orderLater: 1,
  /** orders open at the start: this many, then one more every `orderEvery` rounds */
  ordersAtStart: 2,
  orderEvery: 3,
  deadEnd: 1,
};

export type Cell = { t: "lm"; id: number } | { t: "road"; shape: Shape; rot: number; mask: number; round: number } | null;

export interface Move {
  /** which die (0 or 1) */
  die: number;
  cell: number;
  rot: number;
}

export interface Order {
  a: number;
  b: number;
  openedRound: number;
  /** round each seat completed it (0 = not yet) */
  claims: number[];
}

export interface RoundRecord {
  round: number;
  dice: Shape[];
  placed: Move[][];
  claims: { seat: Seat; order: number; points: number }[];
  auto: Seat[];
}

export type Phase = "place" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (mapView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  round: number;
  phase: Phase;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  /** this round's two road shapes */
  dice: Shape[];
  /** landmark id → cell index (same on every map) */
  landmarks: number[];
  boards: Cell[][];
  /** secret drawings this round (only mine in a view) */
  pending: (Move[] | null)[];
  submitted: boolean[];
  idleStreak: number[];
  orders: Order[];
  last: RoundRecord | null;
  tally: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction = { type: "PLACE"; seat: Seat; stage: number; moves: Move[] } | { type: "TIMEOUT"; stage: number };

// ───────────────────────── map maths ─────────────────────────

export const rc = (cell: number) => [Math.floor(cell / SIZE), cell % SIZE] as const;

/** Neighbour cell through `side`, or -1 off the map. */
export function neighbour(cell: number, side: number): number {
  const [r, c] = rc(cell);
  const nr = r + DR[side];
  const nc = c + DC[side];
  if (nr < 0 || nc < 0 || nr >= SIZE || nc >= SIZE) return -1;
  return nr * SIZE + nc;
}

export type EndKind = "edge" | "empty" | "blocked";
export interface DeadEnd {
  cell: number;
  side: number;
  kind: EndKind;
}

/** Every road side that leads nowhere. `empty` ones can still be fixed. */
export function deadEnds(board: Cell[]): DeadEnd[] {
  const out: DeadEnd[] = [];
  for (let cell = 0; cell < CELLS; cell++) {
    const x = board[cell];
    if (!x || x.t !== "road") continue;
    for (const side of SIDES) {
      if (!(x.mask & side)) continue;
      const nb = neighbour(cell, side);
      if (nb < 0) out.push({ cell, side, kind: "edge" });
      else {
        const y = board[nb];
        if (!y) out.push({ cell, side, kind: "empty" });
        else if (y.t === "road" && !(y.mask & OPP[side])) out.push({ cell, side, kind: "blocked" });
      }
    }
  }
  return out;
}

export interface Network {
  cells: number[];
  roads: number;
  landmarks: number[];
}

/** Alley networks: roads joined side-to-side, plus landmarks they touch. */
export function networks(board: Cell[]): Network[] {
  const parent = Array.from({ length: CELLS }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  for (let cell = 0; cell < CELLS; cell++) {
    const x = board[cell];
    if (!x) continue;
    for (const side of [E, S]) {
      const nb = neighbour(cell, side);
      if (nb < 0) continue;
      const y = board[nb];
      if (!y) continue;
      const a = x.t === "road" ? (x.mask & side) !== 0 : true;
      const b = y.t === "road" ? (y.mask & OPP[side]) !== 0 : true;
      // two landmarks side by side are not a road
      if (a && b && (x.t === "road" || y.t === "road")) union(cell, nb);
    }
  }
  const groups = new Map<number, Network>();
  for (let cell = 0; cell < CELLS; cell++) {
    const x = board[cell];
    if (!x) continue;
    const root = find(cell);
    let g = groups.get(root);
    if (!g) {
      g = { cells: [], roads: 0, landmarks: [] };
      groups.set(root, g);
    }
    g.cells.push(cell);
    if (x.t === "road") g.roads++;
    else g.landmarks.push(x.id);
  }
  // a lone landmark with no road is not a network
  return [...groups.values()].filter((g) => g.roads > 0);
}

/** Are landmarks `a` and `b` on the same alley network? */
export function linked(board: Cell[], a: number, b: number): boolean {
  return networks(board).some((n) => n.landmarks.includes(a) && n.landmarks.includes(b));
}

export interface ScoreBreakdown {
  link: number;
  /** road tiles in my biggest network (shown, not scored) */
  big: number;
  orders: number;
  dead: number;
  total: number;
  /** most landmarks in one network */
  maxLinked: number;
}

export function orderPoints(s: Pick<GameState, "orders">, seat: Seat): number {
  return s.orders.reduce((a, o) => a + (o.claims[seat] ? (o.claims[seat] === firstClaimRound(o) ? TUNING.orderFirst : TUNING.orderLater) : 0), 0);
}

export function firstClaimRound(o: Order): number {
  const r = o.claims.filter((x) => x > 0);
  return r.length ? Math.min(...r) : 0;
}

export function boardScore(board: Cell[], orders = 0): ScoreBreakdown {
  const nets = networks(board);
  const link = nets.reduce((a, n) => a + LINK_POINTS[Math.min(LANDMARK_COUNT, n.landmarks.length)], 0);
  const big = nets.reduce((a, n) => Math.max(a, n.roads), 0);
  const dead = deadEnds(board).length * TUNING.deadEnd;
  const maxLinked = nets.reduce((a, n) => Math.max(a, n.landmarks.length), 0);
  return { link, big, orders, dead, total: link + orders - dead, maxLinked };
}

export const scoreOf = (s: Pick<GameState, "boards" | "orders">, seat: Seat): ScoreBreakdown => boardScore(s.boards[seat], orderPoints(s, seat));

export const emptyCells = (board: Cell[]): number[] => board.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);

/** How many roads this round asks of `seat` (both, unless the map is nearly full). */
export const movesNeeded = (s: GameState, seat: Seat) => Math.min(s.dice.length, emptyCells(s.boards[seat]).length);

/** A copy of `board` with `moves` drawn (moves assumed legal). */
export function withMoves(board: Cell[], dice: Shape[], moves: Move[], round: number): Cell[] {
  const b = [...board];
  for (const m of moves) {
    const shape = dice[m.die];
    b[m.cell] = { t: "road", shape, rot: m.rot, mask: maskOf(shape, m.rot), round };
  }
  return b;
}

export function movesLegal(s: GameState, seat: Seat, moves: unknown): moves is Move[] {
  if (!Array.isArray(moves) || moves.length !== movesNeeded(s, seat)) return false;
  const dice = new Set<number>();
  const cells = new Set<number>();
  for (const m of moves as Move[]) {
    if (!m || typeof m !== "object") return false;
    if (!Number.isInteger(m.die) || m.die < 0 || m.die >= s.dice.length || dice.has(m.die)) return false;
    if (!Number.isInteger(m.cell) || m.cell < 0 || m.cell >= CELLS || cells.has(m.cell) || s.boards[seat][m.cell]) return false;
    if (!Number.isInteger(m.rot) || m.rot < 0 || m.rot > 3) return false;
    dice.add(m.die);
    cells.add(m.cell);
  }
  return true;
}

// ───────────────────────── rng ─────────────────────────

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    dice: [...s.dice],
    boards: s.boards.map((b) => [...b]),
    pending: s.pending.map((p) => (p ? [...p] : null)),
    submitted: [...s.submitted],
    idleStreak: [...s.idleStreak],
    orders: s.orders.map((o) => ({ ...o, claims: [...o.claims] })),
  };
}

// ───────────────────────── setup ─────────────────────────

function placeLandmarks(s: GameState): number[] {
  const corner = (c: number) => c === 0 || c === SIZE - 1 || c === CELLS - SIZE || c === CELLS - 1;
  for (let attempt = 0; attempt < 500; attempt++) {
    const picked: number[] = [];
    for (let guard = 0; guard < 200 && picked.length < LANDMARK_COUNT; guard++) {
      const c = Math.floor(nextRandom(s) * CELLS);
      if (corner(c) || picked.includes(c)) continue;
      // no two landmarks side by side (or diagonal), so every one needs real roads
      const [r, cc] = rc(c);
      if (picked.some((p) => Math.abs(rc(p)[0] - r) <= 1 && Math.abs(rc(p)[1] - cc) <= 1)) continue;
      picked.push(c);
    }
    if (picked.length === LANDMARK_COUNT) return picked;
  }
  return [8, 12, 21, 24, 27, 36, 40].slice(0, LANDMARK_COUNT);
}

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    rounds: options.rounds === 9 ? 9 : 12,
    placeSeconds: PLACE_SECONDS.includes(options.placeSeconds as GameOptions["placeSeconds"]) ? (options.placeSeconds as GameOptions["placeSeconds"]) : DEFAULT_OPTIONS.placeSeconds,
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    round: 0,
    phase: "place",
    stage: 0,
    rng: (seed ^ 0x2a11e7d3) | 0,
    dice: [],
    landmarks: [],
    boards: [],
    pending: Array(n).fill(null),
    submitted: Array(n).fill(false),
    idleStreak: Array(n).fill(0),
    orders: [],
    last: null,
    tally: {},
    outcome: null,
  };
  s.landmarks = placeLandmarks(s);
  const blank: Cell[] = Array(CELLS).fill(null);
  s.landmarks.forEach((cell, id) => (blank[cell] = { t: "lm", id }));
  s.boards = Array.from({ length: n }, () => [...blank]);
  startRound(s);
  return s;
}

function openOrder(s: GameState) {
  const used = new Set(s.orders.map((o) => `${Math.min(o.a, o.b)}-${Math.max(o.a, o.b)}`));
  const pairs: [number, number][] = [];
  for (let a = 0; a < LANDMARK_COUNT; a++) for (let b = a + 1; b < LANDMARK_COUNT; b++) if (!used.has(`${a}-${b}`)) pairs.push([a, b]);
  if (!pairs.length) return;
  const [a, b] = pairs[Math.floor(nextRandom(s) * pairs.length)];
  s.orders.push({ a, b, openedRound: s.round, claims: Array(s.seatCount).fill(0) });
}

/** Rounds at which a new 🛵 order opens (after the opening ones). */
export const opensOrderAt = (round: number) => round > 1 && (round - 1) % TUNING.orderEvery === 0;

function startRound(s: GameState) {
  s.round++;
  s.dice = DICE.map((faces) => faces[Math.floor(nextRandom(s) * faces.length)]);
  if (s.round === 1) for (let i = 0; i < TUNING.ordersAtStart; i++) openOrder(s);
  else if (opensOrderAt(s.round)) openOrder(s);
  for (let i = 0; i < s.seatCount; i++) {
    s.pending[i] = null;
    s.submitted[i] = false;
  }
  s.phase = "place";
  s.stage++;
}

// ───────────────────────── rules ─────────────────────────

export function pendingSeats(s: GameState): Seat[] {
  if (s.phase !== "place") return [];
  return s.submitted.map((done, i) => (done ? -1 : i)).filter((i) => i >= 0);
}

export function stageDurationMs(s: GameState): number {
  return s.phase === "place" ? s.options.placeSeconds * 1000 : 0;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount || s.submitted[a.seat]) return false;
  return movesLegal(s, a.seat, a.moves);
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    const auto = pendingSeats(s);
    for (const seat of auto) {
      s.pending[seat] = autoMoves(s, seat);
      s.submitted[seat] = true;
      s.idleStreak[seat]++;
    }
    resolveRound(s, auto);
    return s;
  }
  s.idleStreak[a.seat] = 0;
  s.pending[a.seat] = a.moves.map((m) => ({ die: m.die, cell: m.cell, rot: m.rot }));
  s.submitted[a.seat] = true;
  if (pendingSeats(s).length === 0) resolveRound(s, []);
  return s;
}

/**
 * The fallback drawing for a silent seat: each die in turn on the cell/rotation
 * that scores best right now, preferring fewer fixable dead ends. Deterministic.
 */
export function autoMoves(s: GameState, seat: Seat): Move[] {
  let board = s.boards[seat];
  const moves: Move[] = [];
  const need = movesNeeded(s, seat);
  for (let die = 0; die < need; die++) {
    const shape = s.dice[die];
    let best: Move | null = null;
    let bestVal = -Infinity;
    for (const cell of emptyCells(board)) {
      for (let rot = 0; rot < SHAPES[shape].turns; rot++) {
        const b = withMoves(board, s.dice, [{ die, cell, rot }], s.round);
        const v = boardScore(b).total * 10 - deadEnds(b).filter((d) => d.kind !== "empty").length;
        if (v > bestVal) {
          bestVal = v;
          best = { die, cell, rot };
        }
      }
    }
    if (!best) break;
    moves.push(best);
    board = withMoves(board, s.dice, [best], s.round);
  }
  return moves;
}

function resolveRound(s: GameState, auto: Seat[]) {
  const placed: Move[][] = [];
  for (let seat = 0; seat < s.seatCount; seat++) {
    const moves = s.pending[seat] ?? [];
    placed.push(moves);
    s.boards[seat] = withMoves(s.boards[seat], s.dice, moves, s.round);
    for (const m of moves) {
      s.tally = tallyAdd(s.tally, seat, "roads");
      if (s.dice[m.die] === "cross") s.tally = tallyAdd(s.tally, seat, "crosses");
    }
  }
  const claims: RoundRecord["claims"] = [];
  s.orders.forEach((o, idx) => {
    const before = firstClaimRound(o);
    for (let seat = 0; seat < s.seatCount; seat++) {
      if (o.claims[seat] || !linked(s.boards[seat], o.a, o.b)) continue;
      o.claims[seat] = s.round;
      const first = before === 0;
      claims.push({ seat, order: idx, points: first ? TUNING.orderFirst : TUNING.orderLater });
      s.tally = tallyAdd(s.tally, seat, "orders");
      if (first) s.tally = tallyAdd(s.tally, seat, "ordersFirst");
    }
  });
  s.last = { round: s.round, dice: [...s.dice], placed, claims, auto };
  if (s.round >= s.options.rounds) {
    finish(s);
    return;
  }
  startRound(s);
}

function finish(s: GameState) {
  s.phase = "ended";
  s.stage++;
  for (let i = 0; i < s.seatCount; i++) s.pending[i] = null;
  const ranks = computeRankings(s);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  s.outcome = { winners };
  for (let seat = 0; seat < s.seatCount; seat++) {
    const sc = scoreOf(s, seat);
    s.tally = tallyMax(s.tally, seat, "maxScore", sc.total);
    s.tally = tallyMax(s.tally, seat, "maxLinked", sc.maxLinked);
    s.tally = tallyMax(s.tally, seat, "maxNetwork", sc.big);
    const dead = deadEnds(s.boards[seat]).length;
    s.tally = tallyAdd(s.tally, seat, "deadEnds", dead);
    if (dead === 0) s.tally = tallyAdd(s.tally, seat, "cleanMaps");
    if (winners.includes(seat) && s.seatCount > 1) s.tally = tallyAdd(s.tally, seat, "gamesWon");
  }
}

export interface Ranking {
  seat: Seat;
  score: number;
  rank: number;
}

/** Score, then fewer dead ends; equal on both = shared rank. */
export function computeRankings(s: Pick<GameState, "boards" | "orders">): Ranking[] {
  const rows = s.boards.map((b, seat) => ({ seat, score: scoreOf(s, seat).total, tb: -deadEnds(b).length }));
  rows.sort((a, b) => b.score - a.score || b.tb - a.tb || a.seat - b.seat);
  return rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => o.score > r.score || (o.score === r.score && o.tb > r.tb)).length }));
}

export function rankOf(s: Pick<GameState, "boards" | "orders">, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.boards.length;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: no seed/rng (they would predict every future roll and
 * order) and only my own drawing for this round — others' maps update when
 * the round resolves.
 */
export function mapView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    pending: s.pending.map((p, i) => (i === me ? p : null)),
  };
}
