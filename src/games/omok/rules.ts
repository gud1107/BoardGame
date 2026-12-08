/**
 * 오목 rule core — pure board functions shared by the engine (legality, wins,
 * timeout auto-move), the bots and the board UI (✖ forbidden marks, ⚠️ threat
 * marks). Rulebook: boardGameRule/오목/오목.md §4-§6.
 *
 * Board = flat array of N×N cells, 0 empty · 1 black · 2 white. Functions that
 * "try" a stone write it into the array and always restore it before they
 * return, so callers can pass a scratch copy and reuse it.
 *
 * Three rule sets (rulebook §5):
 * - free    자유룰: five or more wins for both colours, nothing is forbidden.
 * - korean  일반룰: exactly five wins for both (six+ is not a win but may be
 *           played), and a double three (3-3) is forbidden for BOTH colours.
 * - renju   렌주룰: black wins only with exactly five and may not play a
 *           double three, a double four or an overline; white has no
 *           restriction and five or more wins for white.
 * A move that makes a winning five is always legal, even if it would also be
 * a 3-3 / 4-4 (the five comes first — official renju).
 */

export type Stone = 0 | 1 | 2;
export const EMPTY = 0 as const;
export const BLACK = 1 as const;
export const WHITE = 2 as const;
export type Color = typeof BLACK | typeof WHITE;
export type RuleSet = "free" | "korean" | "renju";

export const other = (c: Color): Color => (c === BLACK ? WHITE : BLACK);

/** (dr, dc) — horizontal, vertical, ↘ diagonal, ↙ diagonal. */
export const DIRS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

/** Board stones as a plain array (the engine state keeps a number[]). */
export type Board = Stone[] | number[];

const at = (b: Board, N: number, r: number, c: number): number => (r < 0 || c < 0 || r >= N || c >= N ? -1 : b[r * N + c]);

/** Does a run of `len` stones of colour `c` count as a win under `rule`? */
export function winningLength(rule: RuleSet, c: Color, len: number): boolean {
  if (len === 5) return true;
  if (len < 5) return false;
  // overline (6+)
  if (rule === "free") return true;
  if (rule === "renju") return c === WHITE;
  return false; // korean: six or more is not a win for anyone
}

/** Is colour `c` restricted by forbidden moves under `rule`? */
export function hasForbidden(rule: RuleSet, c: Color): boolean {
  return rule === "korean" || (rule === "renju" && c === BLACK);
}

/** Length of the contiguous run of `c` through cell p in direction d (counts p itself as `c`). */
export function runThrough(b: Board, N: number, p: number, d: number, c: Color): number {
  const [dr, dc] = DIRS[d];
  const r0 = Math.floor(p / N);
  const c0 = p % N;
  let n = 1;
  for (let k = 1; at(b, N, r0 + dr * k, c0 + dc * k) === c; k++) n++;
  for (let k = 1; at(b, N, r0 - dr * k, c0 - dc * k) === c; k++) n++;
  return n;
}

/** The cells of the run through p in direction d (p included), ordered along the line. */
export function runCells(b: Board, N: number, p: number, d: number, c: Color): number[] {
  const [dr, dc] = DIRS[d];
  const r0 = Math.floor(p / N);
  const c0 = p % N;
  let lo = 0;
  while (at(b, N, r0 - dr * (lo + 1), c0 - dc * (lo + 1)) === c) lo++;
  let hi = 0;
  while (at(b, N, r0 + dr * (hi + 1), c0 + dc * (hi + 1)) === c) hi++;
  const out: number[] = [];
  for (let k = -lo; k <= hi; k++) out.push((r0 + dr * k) * N + (c0 + dc * k));
  return out;
}

/** Would `c` at the empty cell p make a winning line? (p must be empty.) */
export function makesFive(b: Board, N: number, p: number, c: Color, rule: RuleSet): boolean {
  for (let d = 0; d < 4; d++) if (winningLength(rule, c, runThrough(b, N, p, d, c))) return true;
  return false;
}

/** The winning line through p (stone already on p), or null. */
export function winLineAt(b: Board, N: number, p: number, c: Color, rule: RuleSet): number[] | null {
  for (let d = 0; d < 4; d++) {
    const len = runThrough(b, N, p, d, c);
    if (winningLength(rule, c, len)) return runCells(b, N, p, d, c);
  }
  return null;
}

function hasOverline(b: Board, N: number, p: number, c: Color): boolean {
  for (let d = 0; d < 4; d++) if (runThrough(b, N, p, d, c) > 5) return true;
  return false;
}

/**
 * Empty cells on the line through m (direction d, within 4 steps) where one
 * more `c` stone makes a winning five that includes m. Stone `c` must already
 * be on m. Returned as offsets along the line.
 */
function fivePointsInDir(b: Board, N: number, m: number, d: number, c: Color, rule: RuleSet): number[] {
  const [dr, dc] = DIRS[d];
  const r0 = Math.floor(m / N);
  const c0 = m % N;
  const out: number[] = [];
  for (let k = -4; k <= 4; k++) {
    if (!k) continue;
    const r = r0 + dr * k;
    const cc = c0 + dc * k;
    if (at(b, N, r, cc) !== EMPTY) continue;
    const q = r * N + cc;
    b[q] = c;
    const cells = runCells(b, N, q, d, c);
    b[q] = EMPTY;
    if (winningLength(rule, c, cells.length) && cells.includes(m)) out.push(k);
  }
  return out;
}

/**
 * Number of "fours" through m in direction d (0, 1 or 2): a four is a line
 * one stone short of a winning five. An open four (.XXXX.) is ONE four with
 * two completion points; X.XXX.X is TWO fours in one line (it counts towards
 * a double four).
 */
export function foursInDir(b: Board, N: number, m: number, d: number, c: Color, rule: RuleSet): number {
  const pts = fivePointsInDir(b, N, m, d, c, rule);
  if (pts.length === 0) return 0;
  if (pts.length === 1) return 1;
  // two completion points five apart = the two ends of one straight four
  if (pts.length === 2 && Math.abs(pts[0] - pts[1]) === 5) return 1;
  return 2;
}

/** A straight (open) four through m in direction d: .XXXX. where both ends make a winning five. */
export function straightFourInDir(b: Board, N: number, m: number, d: number, c: Color, rule: RuleSet): boolean {
  const pts = fivePointsInDir(b, N, m, d, c, rule);
  return pts.length === 2 && Math.abs(pts[0] - pts[1]) === 5;
}

/**
 * Is there a real "open three" through m in direction d? = some empty cell q
 * on that line makes a straight four through m, and q itself is a legal move
 * (renju: a three whose only way to open-four is a forbidden point is a fake
 * three). `depth` bounds the recursion.
 */
function openThreeInDir(b: Board, N: number, m: number, d: number, c: Color, rule: RuleSet, depth: number): boolean {
  const [dr, dc] = DIRS[d];
  const r0 = Math.floor(m / N);
  const c0 = m % N;
  for (let k = -3; k <= 3; k++) {
    if (!k) continue;
    const r = r0 + dr * k;
    const cc = c0 + dc * k;
    if (at(b, N, r, cc) !== EMPTY) continue;
    const q = r * N + cc;
    b[q] = c;
    const straight = straightFourInDir(b, N, m, d, c, rule);
    b[q] = EMPTY;
    if (!straight) continue;
    if (depth >= 2 || !isForbidden(b, N, q, c, rule, depth + 1)) return true;
  }
  return false;
}

export type ForbiddenKind = "33" | "44" | "overline";

/**
 * Why `c` may not play the empty cell p under `rule`, or null if it may.
 * (A five always may; korean only forbids 3-3; renju black forbids 3-3, 4-4
 * and overline.)
 */
export function forbiddenKind(b: Board, N: number, p: number, c: Color, rule: RuleSet, depth = 0): ForbiddenKind | null {
  if (!hasForbidden(rule, c) || b[p] !== EMPTY) return null;
  // quick reject: 3-3 / 4-4 / overline all need own stones in at least two directions (overline: one)
  b[p] = c;
  try {
    let busyDirs = 0;
    for (let d = 0; d < 4; d++) if (runThroughLoose(b, N, p, d, c) >= 3) busyDirs++;
    if (busyDirs === 0) return null;
    // exactly five wins outright
    for (let d = 0; d < 4; d++) if (runThrough(b, N, p, d, c) === 5) return null;
    if (rule === "renju" && hasOverline(b, N, p, c)) return "overline";
    if (busyDirs < 2 && rule === "korean") return null;
    let fours = 0;
    const fourDir = [false, false, false, false];
    for (let d = 0; d < 4; d++) {
      const f = foursInDir(b, N, p, d, c, rule);
      fours += f;
      fourDir[d] = f > 0;
    }
    if (rule === "renju" && fours >= 2) return "44";
    if (busyDirs < 2) return null;
    let threes = 0;
    for (let d = 0; d < 4; d++) {
      if (fourDir[d]) continue;
      if (openThreeInDir(b, N, p, d, c, rule, depth)) threes++;
      if (threes >= 2) return "33";
    }
    return null;
  } finally {
    b[p] = EMPTY;
  }
}

export function isForbidden(b: Board, N: number, p: number, c: Color, rule: RuleSet, depth = 0): boolean {
  return forbiddenKind(b, N, p, c, rule, depth) !== null;
}

/** Own stones within the 9-cell window through p in direction d, counting gaps (cheap "is anything here" test). */
function runThroughLoose(b: Board, N: number, p: number, d: number, c: Color): number {
  const [dr, dc] = DIRS[d];
  const r0 = Math.floor(p / N);
  const c0 = p % N;
  let n = 0;
  for (let k = -4; k <= 4; k++) if (at(b, N, r0 + dr * k, c0 + dc * k) === c) n++;
  return n;
}

/** Everything one stone at p would make for colour c (stone NOT yet on p; p empty). */
export interface ShapeInfo {
  five: boolean;
  fours: number;
  openFours: number;
  threes: number;
}
export function shapeAt(b: Board, N: number, p: number, c: Color, rule: RuleSet): ShapeInfo {
  b[p] = c;
  try {
    let five = false;
    let fours = 0;
    let openFours = 0;
    let threes = 0;
    for (let d = 0; d < 4; d++) {
      if (winningLength(rule, c, runThrough(b, N, p, d, c))) five = true;
      const f = foursInDir(b, N, p, d, c, rule);
      if (f > 0) {
        fours += f;
        if (straightFourInDir(b, N, p, d, c, rule)) openFours++;
      } else if (openThreeInDir(b, N, p, d, c, rule, 1)) threes++;
    }
    return { five, fours, openFours, threes };
  } finally {
    b[p] = EMPTY;
  }
}

/** Empty cells where colour c would make a winning five right now. */
export function fivePoints(b: Board, N: number, c: Color, rule: RuleSet, near?: readonly number[]): number[] {
  const out: number[] = [];
  const cells = near ?? b.map((_, i) => i);
  for (const p of cells) if (b[p] === EMPTY && makesFive(b, N, p, c, rule)) out.push(p);
  return out;
}

/** Cells on the 4 lines through m within 4 steps (m excluded) — where a stone at m can change things. */
export function lineNeighbours(N: number, m: number, reach = 4): number[] {
  const r0 = Math.floor(m / N);
  const c0 = m % N;
  const out: number[] = [];
  for (const [dr, dc] of DIRS)
    for (let k = -reach; k <= reach; k++) {
      if (!k) continue;
      const r = r0 + dr * k;
      const c = c0 + dc * k;
      if (r >= 0 && c >= 0 && r < N && c < N) out.push(r * N + c);
    }
  return out;
}

// ───────────────────────── heuristics (bots + timeout auto-move) ─────────────────────────

/** Value of a 5-cell window holding k own stones and none of the rival's. */
export const WINDOW_VALUE = [0, 1, 8, 60, 500, 100_000] as const;

/**
 * Point score: how good is `c` at the empty cell p — sum of the 5-cell
 * windows through p (in all 4 directions) that would hold only `c` stones,
 * valued by WINDOW_VALUE of the count after placing. Cheap (≤ 20 windows).
 */
export function pointScore(b: Board, N: number, p: number, c: Color): number {
  const r0 = Math.floor(p / N);
  const c0 = p % N;
  let total = 0;
  for (const [dr, dc] of DIRS) {
    for (let s = -4; s <= 0; s++) {
      let own = 0;
      let blocked = false;
      for (let k = s; k < s + 5; k++) {
        const v = at(b, N, r0 + dr * k, c0 + dc * k);
        if (v === -1 || (v !== EMPTY && v !== c)) {
          blocked = true;
          break;
        }
        if (v === c) own++;
      }
      if (!blocked) total += WINDOW_VALUE[Math.min(5, own + 1)];
    }
  }
  return total;
}

/**
 * Deterministic "good move" for colour c: win if possible, block the rival's
 * five, then the best attack + defence point score (ties → lowest index),
 * never a forbidden point. Used by the timeout auto-move (inside the pure
 * engine) and the Lv.1-5 bots. Returns -1 only when no legal cell is left.
 */
export function greedyMove(b: Board, N: number, c: Color, rule: RuleSet, attackW = 1, defenceW = 0.9): number {
  const cells = candidateCells(b, N, 2);
  if (cells.length === 0) {
    const mid = Math.floor(N / 2) * N + Math.floor(N / 2);
    if (b[mid] === EMPTY) return mid;
  }
  const legal = cells.filter((p) => !isForbidden(b, N, p, c, rule));
  if (legal.length === 0) {
    for (let p = 0; p < b.length; p++) if (b[p] === EMPTY && !isForbidden(b, N, p, c, rule)) return p;
    return -1;
  }
  for (const p of legal) if (makesFive(b, N, p, c, rule)) return p;
  const rival = other(c);
  const blocks = legal.filter((p) => makesFive(b, N, p, rival, rule));
  const pool = blocks.length ? blocks : legal;
  let best = -1;
  let bestScore = -Infinity;
  for (const p of pool) {
    const s = pointScore(b, N, p, c) * attackW + pointScore(b, N, p, rival) * defenceW;
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  }
  return best;
}

/** Empty cells within `dist` (Chebyshev) of any stone; the centre if the board is empty. */
export function candidateCells(b: Board, N: number, dist = 2): number[] {
  const mark = new Uint8Array(N * N);
  let any = false;
  for (let p = 0; p < N * N; p++) {
    if (b[p] === EMPTY) continue;
    any = true;
    const r0 = Math.floor(p / N);
    const c0 = p % N;
    for (let dr = -dist; dr <= dist; dr++)
      for (let dc = -dist; dc <= dist; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r >= 0 && c >= 0 && r < N && c < N && b[r * N + c] === EMPTY) mark[r * N + c] = 1;
      }
  }
  if (!any) return [];
  const out: number[] = [];
  for (let p = 0; p < N * N; p++) if (mark[p]) out.push(p);
  return out;
}
