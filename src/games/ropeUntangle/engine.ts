import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 엉킨 줄 풀기 (Rope Untangle) — original 1-8p simultaneous rope-untangling race.
 * Rules: boardGameRule/엉킨줄풀기/엉킨줄풀기.md.
 *
 * A pegboard of holes; every rope has both ends on pegs and a fixed length
 * class (short / middle / long — an end can only sit on a hole that keeps
 * that span). Ropes lie on top of each other in an order. A rope can only be
 * picked up when no rope ABOVE it crosses it; moving one of its ends to an
 * empty hole lays it back on top of the pile. The board is untangled when no
 * two ropes cross (a rope lying over a peg that holds another rope's end also
 * counts as a crossing).
 *
 * Every round everyone gets the SAME tangle and races to untangle it on their
 * own board; the fastest solvers score most, and matching the designer's move
 * count (par) is a bonus. Puzzles are built backwards from an untangled board
 * (see `scramble`), so every one is solvable in `par` moves.
 *
 * Pure + deterministic for lockstep and the secure server: randomness comes
 * from `state.rng`. `ropeView` hides the rng, the par solution and the other
 * seats' move lists (a finished list IS a solution).
 */

export type Seat = number;

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export const SOLVE_SECONDS = [60, 90, 120] as const;
export const ROUND_COUNTS = [3, 5] as const;
export const REVEAL_MS = 6500;
export const MAX_MOVES = 160;

export interface GameOptions {
  rounds: (typeof ROUND_COUNTS)[number];
  seconds: (typeof SOLVE_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { rounds: 5, seconds: 90 };

// ───────────────────────── ropes & board ─────────────────────────

export type RopeLen = 1 | 2 | 3;
/** Allowed squared spans (in hole steps) per length class. */
export const LEN_SPANS: Record<RopeLen, readonly number[]> = {
  1: [1, 2], // next hole, or diagonal
  2: [4, 5], // two straight, or a knight's jump
  3: [8, 9, 10], // two diagonal, three straight, three-and-one
};
export const LEN_NAMES: Record<RopeLen, string> = { 1: "짧은 줄", 2: "중간 줄", 3: "긴 줄" };

export interface Tier {
  cols: number;
  rows: number;
  ropes: number;
  /** scramble steps (upper bound on par) */
  steps: number;
  /** keep generating until the best known solution needs at least this many moves */
  minPar: number;
  /** length classes to draw from (repeat to weight) */
  lens: readonly RopeLen[];
}

/** Puzzle sizes, easiest first (rulebook §3). */
export const TIERS: readonly Tier[] = [
  { cols: 4, rows: 4, ropes: 5, steps: 6, minPar: 3, lens: [2, 3, 2, 1, 3] },
  { cols: 4, rows: 5, ropes: 6, steps: 8, minPar: 4, lens: [2, 3, 2, 3, 1, 2] },
  { cols: 5, rows: 5, ropes: 8, steps: 10, minPar: 5, lens: [2, 3, 2, 3, 1, 3, 2, 2] },
  { cols: 5, rows: 5, ropes: 9, steps: 12, minPar: 6, lens: [3, 2, 3, 2, 3, 1, 2, 3, 2] },
  { cols: 5, rows: 6, ropes: 10, steps: 14, minPar: 7, lens: [3, 2, 3, 2, 3, 1, 2, 3, 2, 3] },
];
/** Which tier each round uses. */
export const ROUND_TIERS: Record<GameOptions["rounds"], readonly number[]> = { 3: [0, 2, 4], 5: [0, 1, 2, 3, 4] };

/** Ends of every rope (hole indices) + the pile order, bottom → top. */
export interface Layout {
  ends: [number, number][];
  order: number[];
}

export interface Move {
  rope: number;
  /** which end (0 or 1) */
  end: number;
  /** destination hole */
  to: number;
}

export interface Board {
  cols: number;
  rows: number;
  lens: RopeLen[];
}

export interface Puzzle extends Board {
  tier: number;
  start: Layout;
  /** moves of the designer's solution (upper bound) */
  par: number;
  /** crossings at the start */
  cross0: number;
  /** designer's solution — empty in every view */
  solution: Move[];
}

export const holeXY = (b: Pick<Board, "cols">, hole: number) => [hole % b.cols, Math.floor(hole / b.cols)] as const;
export const holeCount = (b: Pick<Board, "cols" | "rows">) => b.cols * b.rows;

export function span2(b: Pick<Board, "cols">, a: number, c: number): number {
  const [ax, ay] = holeXY(b, a);
  const [cx, cy] = holeXY(b, c);
  return (ax - cx) ** 2 + (ay - cy) ** 2;
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}
function within(ax: number, ay: number, bx: number, by: number, px: number, py: number): boolean {
  return Math.min(ax, bx) <= px && px <= Math.max(ax, bx) && Math.min(ay, by) <= py && py <= Math.max(ay, by);
}

/**
 * Do two ropes (hole pairs, all four holes distinct) cross? A proper crossing,
 * or one rope lying straight over a peg that holds the other's end.
 */
export function segCross(b: Pick<Board, "cols">, p: readonly [number, number], q: readonly [number, number]): boolean {
  const [p1x, p1y] = holeXY(b, p[0]);
  const [p2x, p2y] = holeXY(b, p[1]);
  const [q1x, q1y] = holeXY(b, q[0]);
  const [q2x, q2y] = holeXY(b, q[1]);
  const o1 = orient(p1x, p1y, p2x, p2y, q1x, q1y);
  const o2 = orient(p1x, p1y, p2x, p2y, q2x, q2y);
  const o3 = orient(q1x, q1y, q2x, q2y, p1x, p1y);
  const o4 = orient(q1x, q1y, q2x, q2y, p2x, p2y);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  if (o1 === 0 && within(p1x, p1y, p2x, p2y, q1x, q1y)) return true;
  if (o2 === 0 && within(p1x, p1y, p2x, p2y, q2x, q2y)) return true;
  if (o3 === 0 && within(q1x, q1y, q2x, q2y, p1x, p1y)) return true;
  if (o4 === 0 && within(q1x, q1y, q2x, q2y, p2x, p2y)) return true;
  return false;
}

/** Every crossing pair [lower rope, upper rope] by pile order. */
export function crossings(b: Pick<Board, "cols">, l: Layout): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < l.order.length; i++) {
    for (let j = i + 1; j < l.order.length; j++) {
      const lo = l.order[i];
      const hi = l.order[j];
      if (segCross(b, l.ends[lo], l.ends[hi])) out.push([lo, hi]);
    }
  }
  return out;
}

export function crossCount(b: Pick<Board, "cols">, l: Layout): number {
  let n = 0;
  for (let i = 0; i < l.ends.length; i++) for (let j = i + 1; j < l.ends.length; j++) if (segCross(b, l.ends[i], l.ends[j])) n++;
  return n;
}

/** Ropes another rope lies on top of — they cannot be picked up. */
export function pinnedRopes(b: Pick<Board, "cols">, l: Layout): Set<number> {
  return new Set(crossings(b, l).map(([lo]) => lo));
}

/** Ropes that cross nothing at all (drawn as "풀림"). */
export function freeRopes(b: Pick<Board, "cols">, l: Layout): Set<number> {
  const tangled = new Set<number>();
  for (const [lo, hi] of crossings(b, l)) {
    tangled.add(lo);
    tangled.add(hi);
  }
  return new Set(l.ends.map((_, i) => i).filter((i) => !tangled.has(i)));
}

export function occupied(l: Layout): Set<number> {
  const s = new Set<number>();
  for (const [a, c] of l.ends) {
    s.add(a);
    s.add(c);
  }
  return s;
}

/** Holes the given end could move to (empty, keeps the rope's span). */
export function targetsFor(b: Board, l: Layout, rope: number, end: number): number[] {
  const other = l.ends[rope][end === 0 ? 1 : 0];
  const spans = LEN_SPANS[b.lens[rope]];
  const occ = occupied(l);
  const out: number[] = [];
  for (let h = 0; h < holeCount(b); h++) if (!occ.has(h) && spans.includes(span2(b, other, h))) out.push(h);
  return out;
}

export function moveLegal(b: Board, l: Layout, m: Move): boolean {
  if (!m || !Number.isInteger(m.rope) || !Number.isInteger(m.end) || !Number.isInteger(m.to)) return false;
  if (m.rope < 0 || m.rope >= l.ends.length || (m.end !== 0 && m.end !== 1) || m.to < 0 || m.to >= holeCount(b)) return false;
  if (pinnedRopes(b, l).has(m.rope)) return false;
  return targetsFor(b, l, m.rope, m.end).includes(m.to);
}

/** Apply a (legal) move: the end goes to `to`, the rope goes on top. */
export function applyMove(l: Layout, m: Move): Layout {
  const ends = l.ends.map((e) => [e[0], e[1]] as [number, number]);
  ends[m.rope][m.end] = m.to;
  return { ends, order: [...l.order.filter((r) => r !== m.rope), m.rope] };
}

/** Replay moves from `start`; null when any is illegal. */
export function replay(b: Board, start: Layout, moves: readonly Move[]): Layout | null {
  let l = start;
  for (const m of moves) {
    if (!moveLegal(b, l, m)) return null;
    l = applyMove(l, m);
  }
  return l;
}

export const layoutKey = (l: Layout) => `${l.ends.map((e) => (e[0] < e[1] ? `${e[0]}.${e[1]}` : `${e[1]}.${e[0]}`)).join(",")}|${l.order.join(",")}`;

// ───────────────────────── solver ─────────────────────────

export interface SolveOptions {
  width: number;
  /** random jitter added to the heuristic, in crossings */
  noise: number;
  maxDepth: number;
  rng: () => number;
}

/** Heuristic: crossings first, then fewer pinned ropes (more choices next). */
function heuristic(b: Board, l: Layout): number {
  return crossCount(b, l) * 10 + pinnedRopes(b, l).size;
}

export function legalMoves(b: Board, l: Layout): Move[] {
  const pinned = pinnedRopes(b, l);
  const out: Move[] = [];
  for (let rope = 0; rope < l.ends.length; rope++) {
    if (pinned.has(rope)) continue;
    for (const end of [0, 1]) for (const to of targetsFor(b, l, rope, end)) out.push({ rope, end, to });
  }
  return out;
}

/**
 * Beam search from `start`. Returns the moves to an untangled board, or the
 * path to the least tangled board found (`solved: false`).
 */
export function solve(b: Board, start: Layout, o: SolveOptions): { moves: Move[]; solved: boolean } {
  if (crossCount(b, start) === 0) return { moves: [], solved: true };
  type Node = { l: Layout; path: Move[]; h: number };
  let beam: Node[] = [{ l: start, path: [], h: heuristic(b, start) }];
  let best = beam[0];
  const seen = new Set<string>([layoutKey(start)]);
  for (let depth = 0; depth < o.maxDepth; depth++) {
    const next: (Node & { k: number })[] = [];
    for (const node of beam) {
      for (const m of legalMoves(b, node.l)) {
        const l = applyMove(node.l, m);
        const key = layoutKey(l);
        if (seen.has(key)) continue;
        seen.add(key);
        const h = heuristic(b, l);
        const child = { l, path: [...node.path, m], h };
        if (h < 10) return { moves: child.path, solved: true };
        next.push({ ...child, k: h + o.noise * 10 * o.rng() });
      }
    }
    if (!next.length) break;
    next.sort((x, y) => x.k - y.k);
    beam = next.slice(0, o.width);
    if (beam[0].h < best.h) best = beam[0];
  }
  return { moves: best.path, solved: false };
}

// ───────────────────────── puzzle generation ─────────────────────────

function pick<T>(arr: readonly T[], rnd: () => number): T {
  return arr[Math.floor(rnd() * arr.length)];
}

/** A random untangled layout for the tier (pile order random). */
function untangled(t: Tier, rnd: () => number): Layout | null {
  const b: Board = { cols: t.cols, rows: t.rows, lens: [] };
  const n = holeCount(t);
  for (let attempt = 0; attempt < 80; attempt++) {
    const ends: [number, number][] = [];
    const lens: RopeLen[] = [];
    const occ = new Set<number>();
    let ok = true;
    for (let r = 0; r < t.ropes && ok; r++) {
      const len = t.lens[r % t.lens.length];
      let placed = false;
      for (let guard = 0; guard < 60 && !placed; guard++) {
        const a = Math.floor(rnd() * n);
        if (occ.has(a)) continue;
        const opts: number[] = [];
        for (let h = 0; h < n; h++) if (!occ.has(h) && h !== a && LEN_SPANS[len].includes(span2(b, a, h))) opts.push(h);
        if (!opts.length) continue;
        const c = pick(opts, rnd);
        const seg: [number, number] = [a, c];
        if (ends.some((e) => segCross(b, e, seg))) continue;
        ends.push(seg);
        lens.push(len);
        occ.add(a);
        occ.add(c);
        placed = true;
      }
      if (!placed) ok = false;
    }
    if (!ok) continue;
    const order = ends.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return { ends, order };
  }
  return null;
}

/**
 * Build a puzzle backwards from an untangled layout: `steps` times, take the
 * TOP rope, move one end somewhere that tangles it, and tuck it as low in the
 * pile as it can go while still lying on top of everything it crosses. Played
 * forwards, each step is a legal move (the rope is free, its old hole is empty
 * and it lands back on top) — so the reversed list is a solution.
 */
const PAR_WIDTH = 24;

export function makePuzzle(tierIdx: number, rnd: () => number): Puzzle {
  const t = TIERS[tierIdx];
  let best: Puzzle | null = null;
  for (let attempt = 0; attempt < 14; attempt++) {
    const solved = untangled(t, rnd);
    if (!solved) continue;
    const lens: RopeLen[] = Array.from({ length: t.ropes }, (_, r) => t.lens[r % t.lens.length]);
    const b: Board = { cols: t.cols, rows: t.rows, lens };
    let l = solved;
    const forward: Move[] = [];
    let lastRope = -1;
    let lastFrom = -1;
    for (let step = 0; step < t.steps; step++) {
      const r = l.order[l.order.length - 1];
      const cands: { end: number; to: number; score: number }[] = [];
      for (const end of [0, 1]) {
        for (const to of targetsFor(b, l, r, end)) {
          if (r === lastRope && to === lastFrom) continue;
          const moved = applyMove(l, { rope: r, end, to });
          let hits = 0;
          for (let q = 0; q < moved.ends.length; q++) if (q !== r && segCross(b, moved.ends[r], moved.ends[q])) hits++;
          cands.push({ end, to, score: hits * 2 + rnd() * 1.6 });
        }
      }
      if (!cands.length) break;
      cands.sort((x, y) => y.score - x.score || x.to - y.to || x.end - y.end);
      const c = cands[0];
      const from = l.ends[r][c.end];
      const ends = l.ends.map((e) => [e[0], e[1]] as [number, number]);
      ends[r][c.end] = c.to;
      const rest = l.order.filter((q) => q !== r);
      let at = -1;
      rest.forEach((q, i) => {
        if (segCross(b, ends[r], ends[q])) at = i;
      });
      const pos = at >= 0 ? at + 1 : Math.floor(rnd() * (rest.length + 1));
      l = { ends, order: [...rest.slice(0, pos), r, ...rest.slice(pos)] };
      // forwards: move that end back from c.to to `from`
      forward.unshift({ rope: r, end: c.end, to: from });
      lastRope = r;
      lastFrom = from;
    }
    const cross0 = crossCount(b, l);
    if (cross0 === 0) continue;
    // par = the shorter of the designer's moves and a strong search
    const found = solve(b, l, { width: PAR_WIDTH, noise: 0, maxDepth: forward.length, rng: () => 0 });
    const solution = found.solved && found.moves.length < forward.length ? found.moves : forward;
    const puzzle: Puzzle = { ...b, tier: tierIdx, start: l, par: solution.length, cross0, solution };
    if (!best || puzzle.par > best.par || (puzzle.par === best.par && cross0 > best.cross0)) best = puzzle;
    if (puzzle.par >= t.minPar) return puzzle;
  }
  return best!;
}

// ───────────────────────── game state ─────────────────────────

export interface Submission {
  solved: boolean;
  /** solve time (ms since the round opened); the round length when unsolved */
  ms: number;
  /** moves used */
  count: number;
  /** crossings left */
  left: number;
  /** move list — only my own in a view */
  moves: Move[];
}

export interface ResultRow {
  seat: Seat;
  solved: boolean;
  ms: number;
  count: number;
  left: number;
  /** finishing place among solvers (1-based), 0 = unsolved */
  place: number;
  points: number;
  clean: boolean;
  stars: number;
  auto: boolean;
}

export interface RoundResult {
  round: number;
  tier: number;
  par: number;
  cross0: number;
  rows: ResultRow[];
}

export type Phase = "solve" | "reveal" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (ropeView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  round: number;
  phase: Phase;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  puzzle: Puzzle;
  subs: (Submission | null)[];
  idleStreak: number[];
  points: number[];
  stars: number[];
  /** summed solve times (unsolved rounds count the full round) — final tie-break */
  totalMs: number[];
  history: RoundResult[];
  tally: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction = { type: "SUBMIT"; seat: Seat; stage: number; moves: Move[]; ms: number } | { type: "TIMEOUT"; stage: number };

/** Points by finishing place (1st, 2nd, …); later solvers get the last value. */
export const PLACE_POINTS = [5, 4, 3, 2] as const;
export const CLEAN_BONUS = 2;
export const HALF_POINT = 1;
/** Fastest plausible move — submissions claiming quicker solves are clamped up. */
export const MIN_MS_PER_MOVE = 150;

export const placePoints = (place: number) => (place <= 0 ? 0 : PLACE_POINTS[Math.min(place, PLACE_POINTS.length) - 1]);
/** ⭐⭐⭐ time target for a puzzle. */
export const starTimeMs = (par: number) => (4 + par * 3) * 1000;

function nextRng(s: GameState): () => number {
  const rnd = seededRng(s.rng);
  s.rng = (s.rng + 0x5bd1e995) | 0;
  return rnd;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    subs: s.subs.map((x) => (x ? { ...x, moves: [...x.moves] } : null)),
    idleStreak: [...s.idleStreak],
    points: [...s.points],
    stars: [...s.stars],
    totalMs: [...s.totalMs],
    history: [...s.history],
  };
}

export function roundTier(s: Pick<GameState, "options">, round: number): number {
  const tiers = ROUND_TIERS[s.options.rounds];
  return tiers[Math.min(tiers.length, Math.max(1, round)) - 1];
}

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    rounds: ROUND_COUNTS.includes(options.rounds as GameOptions["rounds"]) ? (options.rounds as GameOptions["rounds"]) : DEFAULT_OPTIONS.rounds,
    seconds: SOLVE_SECONDS.includes(options.seconds as GameOptions["seconds"]) ? (options.seconds as GameOptions["seconds"]) : DEFAULT_OPTIONS.seconds,
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    round: 0,
    phase: "solve",
    stage: 0,
    rng: (seed ^ 0x3c6ef372) | 0,
    puzzle: { cols: 0, rows: 0, lens: [], tier: 0, start: { ends: [], order: [] }, par: 0, cross0: 0, solution: [] },
    subs: Array(n).fill(null),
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

function startRound(s: GameState) {
  s.round++;
  s.puzzle = makePuzzle(roundTier(s, s.round), nextRng(s));
  s.subs = Array(s.seatCount).fill(null);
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

function movesShape(moves: unknown): moves is Move[] {
  if (!Array.isArray(moves) || moves.length > MAX_MOVES) return false;
  return moves.every((m) => m && typeof m === "object" && Number.isInteger((m as Move).rope) && Number.isInteger((m as Move).end) && Number.isInteger((m as Move).to));
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (s.phase !== "solve") return false;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount || s.subs[a.seat]) return false;
  if (typeof a.ms !== "number" || !Number.isFinite(a.ms)) return false;
  return movesShape(a.moves) && replay(s.puzzle, s.puzzle.start, a.moves) !== null;
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    if (s.phase === "reveal") {
      startRound(s);
      return s;
    }
    const auto = pendingSeats(s);
    for (const seat of auto) {
      s.subs[seat] = { solved: false, ms: stageDurationMs(s), count: 0, left: s.puzzle.cross0, moves: [] };
      s.idleStreak[seat]++;
    }
    resolveRound(s, auto);
    return s;
  }
  const moves = a.moves.map((m) => ({ rope: m.rope, end: m.end, to: m.to }));
  const end = replay(s.puzzle, s.puzzle.start, moves)!;
  const left = crossCount(s.puzzle, end);
  const limit = stageDurationMs(s);
  const solved = left === 0;
  const ms = solved ? Math.round(Math.min(limit, Math.max(a.ms, moves.length * MIN_MS_PER_MOVE))) : limit;
  s.subs[a.seat] = { solved, ms, count: moves.length, left, moves };
  s.idleStreak[a.seat] = 0;
  if (pendingSeats(s).length === 0) resolveRound(s, []);
  return s;
}

function resolveRound(s: GameState, auto: Seat[]) {
  const p = s.puzzle;
  const subs = s.subs as Submission[];
  const solvers = subs
    .map((x, seat) => ({ seat, x }))
    .filter((r) => r.x.solved)
    .sort((a, b) => a.x.ms - b.x.ms || a.x.count - b.x.count || a.seat - b.seat);
  const rows: ResultRow[] = subs.map((x, seat) => {
    // equal time and moves share a place
    const place = x.solved ? 1 + solvers.filter((o) => o.x.ms < x.ms || (o.x.ms === x.ms && o.x.count < x.count)).length : 0;
    const clean = x.solved && x.count <= p.par;
    const half = !x.solved && x.left * 2 <= p.cross0 && x.count > 0;
    const points = placePoints(place) + (clean ? CLEAN_BONUS : 0) + (half ? HALF_POINT : 0);
    const stars = x.solved ? 1 + (clean ? 1 : 0) + (x.ms <= starTimeMs(p.par) ? 1 : 0) : 0;
    return { seat, solved: x.solved, ms: x.ms, count: x.count, left: x.left, place, points, clean, stars, auto: auto.includes(seat) };
  });
  for (const r of rows) {
    s.points[r.seat] += r.points;
    s.stars[r.seat] += r.stars;
    s.totalMs[r.seat] += r.ms;
    if (r.solved) s.tally = tallyAdd(s.tally, r.seat, "solved");
    if (r.clean) s.tally = tallyAdd(s.tally, r.seat, "cleanSolves");
    if (r.stars === 3) s.tally = tallyAdd(s.tally, r.seat, "perfectRounds");
    if (r.place === 1 && s.seatCount > 1) s.tally = tallyAdd(s.tally, r.seat, "firsts");
    s.tally = tallyAdd(s.tally, r.seat, "movesUsed", r.count);
    if (r.solved && r.count < p.par) s.tally = tallyAdd(s.tally, r.seat, "underPar");
  }
  s.history.push({ round: s.round, tier: p.tier, par: p.par, cross0: p.cross0, rows });
  if (s.round >= s.options.rounds) {
    finish(s);
    return;
  }
  s.phase = "reveal";
  s.stage++;
}

function finish(s: GameState) {
  s.phase = "ended";
  s.stage++;
  const ranks = computeRankings(s);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  s.outcome = { winners };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyMax(s.tally, seat, "maxPoints", s.points[seat]);
    s.tally = tallyMax(s.tally, seat, "maxStars", s.stars[seat]);
    if (winners.includes(seat) && s.seatCount > 1) s.tally = tallyAdd(s.tally, seat, "gamesWon");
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

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: no seed/rng (future puzzles), no designer solution and
 * no one else's move list (a solved list is a solution) — only their result.
 */
export function ropeView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    puzzle: { ...s.puzzle, solution: [] },
    subs: s.subs.map((x, i) => (x && i !== me ? { ...x, moves: [] } : x)),
  };
}
