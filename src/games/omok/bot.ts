import { pickByLevel, type ScoredCandidate } from "@/games/shared/bot/botDifficulty";
import {
  BLACK,
  DIRS,
  EMPTY,
  WHITE,
  WINDOW_VALUE,
  candidateCells,
  forbiddenKind,
  greedyMove,
  hasForbidden,
  lineNeighbours,
  makesFive,
  other,
  pointScore,
  type Color,
  type RuleSet,
} from "./rules";
import { centerOf, currentActor, toMove, type EngineAction, type OmokState, type SeatIndex } from "./engine";

/**
 * 오목 bots (rulebook §10).
 *
 * - Lv.1-3: one-look "point score" (how many open 5-cell windows a stone
 *   joins, for me and for the rival), with a weak sense of defence and the
 *   shared `pickByLevel` mistake curve — Lv.1 can miss a block.
 * - Lv.4-5: the same look, full defence, never misses an immediate win or
 *   block of a five.
 * - Lv.6-10: negamax alpha-beta (even depths 2/4/6 only) over the best K candidate points, with
 *   tactical pruning (a rival four forces the block; two of them = lost),
 *   an incremental 5-cell-window evaluation, and from Lv.8 a VCF solver
 *   (victory by continuous fours) at the root. Budgets are NODE counts, not
 *   wall-clock time, so self-play is reproducible on any machine.
 *
 * Bots always accept a takeback (friendly), accept a draw only when the board
 * is almost full or they are clearly losing, and never offer either.
 */

type Rng = () => number;

export interface LevelSpec {
  /** 0 = no search (point-score look only) */
  depth: number;
  /** candidates kept per node */
  width: number;
  nodes: number;
  /** VCF depth in own fours (0 = off) */
  vcf: number;
  /** point-score weights for the one-look levels */
  attack: number;
  defence: number;
  /** may it skip blocking a five (Lv.1-2)? */
  sloppy: boolean;
}

export function levelSpec(level: number): LevelSpec {
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  const base = { depth: 0, width: 0, nodes: 0, vcf: 0, attack: 1, defence: 0.9, sloppy: false };
  switch (lv) {
    case 1:
      return { ...base, defence: 0.25, sloppy: true };
    case 2:
      return { ...base, defence: 0.5, sloppy: true };
    case 3:
      return { ...base, defence: 0.7 };
    case 4:
      return { ...base, defence: 0.85 };
    case 5:
      return { ...base, defence: 0.95, vcf: 4 };
    case 6:
      return { ...base, depth: 2, width: 6, nodes: 2500, vcf: 0 };
    case 7:
      return { ...base, depth: 2, width: 10, nodes: 5000, vcf: 6 };
    case 8:
      return { ...base, depth: 4, width: 8, nodes: 9000, vcf: 8 };
    case 9:
      return { ...base, depth: 4, width: 11, nodes: 16_000, vcf: 12 };
    default:
      return { ...base, depth: 6, width: 10, nodes: 24_000, vcf: 14 };
  }
}

const WIN = 10_000_000;
/** share of the side-to-move's best stone counted at a leaf */
const TEMPO = 0.6;

// ───────────────────────── evaluation ─────────────────────────

const T = WINDOW_VALUE;
const winVal = (kb: number, kw: number) => (kb && kw ? 0 : kb ? T[Math.min(5, kb)] : kw ? -T[Math.min(5, kw)] : 0);

/** Change of the black-minus-white window score if `c` is put on the empty cell p. */
function windowDelta(b: number[], N: number, p: number, c: Color): number {
  const r0 = Math.floor(p / N);
  const c0 = p % N;
  let delta = 0;
  for (const [dr, dc] of DIRS) {
    for (let s = -4; s <= 0; s++) {
      const rs = r0 + dr * s;
      const cs = c0 + dc * s;
      const re = r0 + dr * (s + 4);
      const ce = c0 + dc * (s + 4);
      if (rs < 0 || rs >= N || cs < 0 || cs >= N || re < 0 || re >= N || ce < 0 || ce >= N) continue;
      let kb = 0;
      let kw = 0;
      for (let k = 0; k < 5; k++) {
        const v = b[(rs + dr * k) * N + (cs + dc * k)];
        if (v === BLACK) kb++;
        else if (v === WHITE) kw++;
      }
      delta += c === BLACK ? winVal(kb + 1, kw) - winVal(kb, kw) : winVal(kb, kw + 1) - winVal(kb, kw);
    }
  }
  return delta;
}

/** Full black-minus-white window score (root only; search keeps it incrementally). */
export function evaluateBoard(b: number[], N: number): number {
  let total = 0;
  for (const [dr, dc] of DIRS)
    for (let r = 0; r < N; r++)
      for (let c = 0; c < N; c++) {
        const re = r + dr * 4;
        const ce = c + dc * 4;
        if (re < 0 || re >= N || ce < 0 || ce >= N) continue;
        let kb = 0;
        let kw = 0;
        for (let k = 0; k < 5; k++) {
          const v = b[(r + dr * k) * N + (c + dc * k)];
          if (v === BLACK) kb++;
          else if (v === WHITE) kw++;
        }
        total += winVal(kb, kw);
      }
  return total;
}

// ───────────────────────── search ─────────────────────────

class Abort extends Error {}

class Searcher {
  nodes = 0;
  constructor(
    readonly b: number[],
    readonly N: number,
    readonly rule: RuleSet,
    readonly budget: number,
    readonly width: number,
  ) {}

  tick() {
    if (++this.nodes > this.budget) throw new Abort();
  }

  /** Cells on the lines through `last` where colour c (its owner) now makes five — and is allowed to. */
  fivesNear(last: number, c: Color): number[] {
    const out: number[] = [];
    for (const q of lineNeighbours(this.N, last)) {
      if (this.b[q] !== EMPTY || out.includes(q)) continue;
      if (makesFive(this.b, this.N, q, c, this.rule)) out.push(q);
    }
    return out;
  }

  legal(p: number, c: Color): boolean {
    return !hasForbidden(this.rule, c) || makesFive(this.b, this.N, p, c, this.rule) || !forbiddenKind(this.b, this.N, p, c, this.rule);
  }

  /** Top `width` legal candidates for c, best first (attack + defence point score). */
  ordered(c: Color, width: number, dist: number): number[] {
    const cells = candidateCells(this.b, this.N, dist);
    const rival = other(c);
    const scored = cells.map((p) => ({ p, s: pointScore(this.b, this.N, p, c) * 1.05 + pointScore(this.b, this.N, p, rival) }));
    scored.sort((a, b) => b.s - a.s || a.p - b.p);
    const out: number[] = [];
    for (const { p } of scored) {
      if (!this.legal(p, c)) continue;
      out.push(p);
      if (out.length >= width) break;
    }
    return out;
  }

  /** negamax from c's point of view; `evalB` = black-minus-white window score; `last` = rival's last stone */
  negamax(depth: number, alpha: number, beta: number, c: Color, evalB: number, last: number, ply: number): number {
    this.tick();
    const rival = other(c);
    // the rival's fresh four(s): must block
    const threats = last >= 0 ? this.fivesNear(last, rival) : [];
    let moves: number[];
    if (threats.length) {
      // two different five-points can't both be blocked; a forbidden block point is no block (renju black)
      moves = threats.filter((q) => this.legal(q, c));
      if (threats.length >= 2 || moves.length === 0) return -WIN + ply;
    } else {
      if (depth <= 0) return this.leaf(c, evalB);
      moves = this.ordered(c, this.width, ply >= 2 ? 1 : 2);
      if (moves.length === 0) return 0;
    }
    let best = -Infinity;
    for (const p of moves) {
      if (makesFive(this.b, this.N, p, c, this.rule)) return WIN - ply;
      const d = windowDelta(this.b, this.N, p, c);
      this.b[p] = c;
      let score: number;
      try {
        score = -this.negamax(depth - 1, -beta, -alpha, rival, evalB + d, p, ply + 1);
      } finally {
        this.b[p] = EMPTY;
      }
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  /**
   * Static score for c to move: the window score plus most of c's best single
   * stone (the side to move cashes its threat first — without this term a
   * deeper search rated "my open three vs your open three" as equal).
   */
  leaf(c: Color, evalB: number): number {
    const sign = c === BLACK ? 1 : -1;
    let gain = 0;
    for (const p of candidateCells(this.b, this.N, 1)) {
      const d = windowDelta(this.b, this.N, p, c) * sign;
      if (d > gain && this.legal(p, c)) gain = d;
    }
    return evalB * sign + gain * TEMPO;
  }

  /**
   * VCF — can c win with a chain of fours (every rival reply forced)?
   * Returns the first stone of the chain or -1. Only sound when the rival has
   * no four of its own on the board (checked by the caller).
   */
  vcf(c: Color, depth: number, budget: { n: number }): number {
    if (depth <= 0 || budget.n <= 0) return -1;
    const rival = other(c);
    for (const q of candidateCells(this.b, this.N, 2)) {
      if (--budget.n <= 0) return -1;
      if (!this.legal(q, c)) continue;
      if (makesFive(this.b, this.N, q, c, this.rule)) return q;
      this.b[q] = c;
      try {
        const fives = this.fivesNear(q, c);
        if (fives.length === 0) continue;
        if (fives.length >= 2) return q;
        const def = fives[0];
        // the rival can't block on a point it may not play (renju black)
        if (hasForbidden(this.rule, rival) && forbiddenKind(this.b, this.N, def, rival, this.rule) && !makesFive(this.b, this.N, def, rival, this.rule)) return q;
        if (makesFive(this.b, this.N, def, rival, this.rule)) continue;
        this.b[def] = rival;
        try {
          // the block made a four for the rival → my chain is no longer forcing
          if (this.fivesNear(def, rival).length) continue;
          if (this.vcf(c, depth - 1, budget) >= 0) return q;
        } finally {
          this.b[def] = EMPTY;
        }
      } finally {
        this.b[q] = EMPTY;
      }
    }
    return -1;
  }
}

// ───────────────────────── entry points ─────────────────────────

/** All seat-`seat` scored stone candidates at this level (best first) — the core of `chooseBotAction`. */
export function scoredStones(state: OmokState, level: number): ScoredCandidate<number>[] {
  const N = state.size;
  const rule = state.options.rule;
  const c = toMove(state);
  const rival = other(c);
  const spec = levelSpec(level);
  const b = [...state.board];
  if (state.moves.length === 0) return [{ move: centerOf(N), score: 1 }];

  const s = new Searcher(b, N, rule, spec.nodes, spec.width);
  // 1) win now
  const cands = candidateCells(b, N, 2).filter((p) => s.legal(p, c));
  if (cands.length === 0) {
    const any = b.map((v, p) => (v === EMPTY && s.legal(p, c) ? p : -1)).filter((p) => p >= 0);
    return any.slice(0, 1).map((p) => ({ move: p, score: 0 }));
  }
  const wins = cands.filter((p) => makesFive(b, N, p, c, rule));
  if (wins.length) return wins.map((p) => ({ move: p, score: WIN }));
  // 2) block the rival's five (the sloppy levels look only near the last stone)
  const lastRival = state.moves.at(-1) ?? -1;
  const blocks = (spec.sloppy ? (lastRival >= 0 ? s.fivesNear(lastRival, rival) : []) : cands.filter((p) => makesFive(b, N, p, rival, rule))).filter((p) => s.legal(p, c));
  // (the sloppy levels skip this shortcut — the block then only wins on score, so a mistake roll can miss it)
  if (blocks.length && spec.depth === 0 && !spec.sloppy) return blocks.map((p) => ({ move: p, score: pointScore(b, N, p, c) }));
  // 3) one-look levels
  if (spec.depth === 0) {
    const out: ScoredCandidate<number>[] = [];
    for (const p of cands) out.push({ move: p, score: pointScore(b, N, p, c) * spec.attack + pointScore(b, N, p, rival) * spec.defence });
    out.sort((x, y) => y.score - x.score || x.move - y.move);
    if (spec.vcf && !blocks.length) {
      const v = s.vcf(c, spec.vcf, { n: 1500 });
      if (v >= 0) return [{ move: v, score: WIN / 2 }];
    }
    return out.slice(0, 12);
  }
  // 4) VCF before the full search (only sound when the rival has no four standing — `blocks` empty)
  if (spec.vcf && !blocks.length) {
    const v = s.vcf(c, spec.vcf, { n: spec.nodes });
    if (v >= 0) return [{ move: v, score: WIN / 2 }];
  }
  // 5) iterative-deepening negamax over the root candidates
  const roots = blocks.length ? blocks : s.ordered(c, spec.width + 2, 2);
  const evalB = evaluateBoard(b, N);
  searchInfo.depth = 0;
  searchInfo.nodes = 0;
  let result: ScoredCandidate<number>[] = roots.map((p, i) => ({ move: p, score: -i }));
  // even depths only (2, 4, 6): an aborted deeper pass falls back to the last EVEN result, never an optimistic odd one
  for (let depth = 2; depth <= spec.depth; depth += 2) {
    const scored: ScoredCandidate<number>[] = [];
    try {
      for (const p of roots) {
        const d = windowDelta(b, N, p, c);
        b[p] = c;
        try {
          scored.push({ move: p, score: -s.negamax(depth - 1, -Infinity, Infinity, rival, evalB + d, p, 1) });
        } finally {
          b[p] = EMPTY;
        }
      }
    } catch (e) {
      if (e instanceof Abort) break;
      throw e;
    }
    scored.sort((x, y) => y.score - x.score || x.move - y.move);
    result = scored;
    searchInfo.depth = depth;
    if (scored[0].score >= WIN / 2 || scored.every((x) => x.score <= -WIN / 2)) break;
    // search the best first next time
    roots.sort((x, y) => scored.findIndex((q) => q.move === x) - scored.findIndex((q) => q.move === y));
  }
  searchInfo.nodes = s.nodes;
  // a lost position: still pick the most stubborn stone (block the visible four)
  if (result.every((x) => x.score <= -WIN / 2)) {
    const g = greedyMove(b, N, c, rule);
    if (g >= 0) return [{ move: g, score: 0 }];
  }
  return result;
}

/** Last search's completed depth and node count (tuning/self-play only — read by balance sims, never by the game). */
export const searchInfo = { depth: 0, nodes: 0 };

/** Opening variety: on the first few stones, any candidate within this fraction of the best counts as "best". */
const OPENING_MARGIN = 0.12;

export function chooseBotAction(state: OmokState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  const actor = currentActor(state);
  if (actor === null || actor !== seat) return null;
  if (state.offer) {
    let accept = state.offer.kind === "takeback";
    if (state.offer.kind === "draw") {
      const full = state.moves.length / state.board.length;
      const me = toMove(state) === BLACK ? 1 : -1;
      const evalMe = evaluateBoard(state.board, state.size) * (state.turn === seat ? me : -me);
      accept = full >= 0.85 || evalMe < -400;
    }
    return { type: "respond", seat, step: state.step, accept };
  }
  const stones = scoredStones(state, level);
  if (stones.length === 0) return null;
  let cell: number;
  if (state.moves.length === 1 && level >= 4) {
    // white's first stone: any of the 8 around black's (direct or diagonal), seeded by rng — every game differs
    const ring = stones.filter((x) => isAround(state.size, state.moves[0], x.move));
    cell = ring.length ? ring[Math.floor(rng() * ring.length)].move : stones[0].move;
  } else if (state.moves.length < 5 && level >= 6 && stones[0].score < WIN / 2) {
    const best = stones[0].score;
    const margin = Math.abs(best) * OPENING_MARGIN + 6;
    const top = stones.filter((x) => x.score >= best - margin).slice(0, 4);
    cell = top[Math.floor(rng() * top.length)].move;
  } else {
    cell = pickByLevel(stones, level, rng);
  }
  return { type: "place", seat, step: state.step, cell };
}

const isAround = (N: number, a: number, b: number) => a !== b && Math.abs(Math.floor(a / N) - Math.floor(b / N)) <= 1 && Math.abs((a % N) - (b % N)) <= 1;

/** 💡 추천 수 — what a Lv.8 bot would play here (deterministic). */
export function hintMove(state: OmokState): number | null {
  if (state.phase !== "play" || state.offer) return null;
  const stones = scoredStones(state, 8);
  return stones[0]?.move ?? null;
}
