import { pickByLevel } from "@/games/shared/bot/botDifficulty";
import {
  applyQuiet,
  bestPlacement,
  boardKey,
  CENTRALITY,
  enumerateTurns,
  evaluate,
  FULL_WEIGHTS,
  getValidMoves,
  GOD_IDS,
  sideOf,
  WIN_SCORE,
  type EngineAction,
  type EvalWeights,
  type GodId,
  type SantoriniState,
  type SeatIndex,
  type TurnPlan,
} from "./engine";

/**
 * 산토리니 bots. A bot plans a WHOLE turn (move → build, plus any god extras)
 * with a paranoid alpha-beta search over whole turns — the other sides are
 * assumed to play against it — and then sends the turn's micro actions one
 * at a time (the plan is cached by board fingerprint so the next micro step
 * follows the same plan).
 *
 * Levels (rulebook §12):
 * - Lv.1-3: one-turn look with a weak evaluation (no sense of its own
 *   threats), plus the shared `pickByLevel` mistake curve.
 * - Lv.4-5: one-turn look, better evaluation (still sees "the rival can win
 *   next move" — every level's evaluation does).
 * - Lv.6-8: two turns deep (my turn + every dangerous reply).
 * - Lv.9-10: three turns deep (my turn, reply, my answer) by node budget.
 * Budgets are node counts, not wall-clock, so self-play is reproducible.
 */

type Rng = () => number;

interface LevelSpec {
  depth: number;
  nodes: number;
  weights: EvalWeights;
}

const WEAK: EvalWeights = { height: [0, 30, 70, 200], mobility: 1, climb: 2, threat: 0, centre: 2 };
const MID: EvalWeights = { height: [0, 30, 85, 200], mobility: 2, climb: 6, threat: 80, centre: 5 };

export function levelSpec(level: number): LevelSpec {
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  if (lv <= 3) return { depth: 1, nodes: 4000, weights: WEAK };
  if (lv === 4) return { depth: 1, nodes: 4000, weights: MID };
  if (lv === 5) return { depth: 1, nodes: 4000, weights: FULL_WEIGHTS };
  if (lv === 6) return { depth: 2, nodes: 12_000, weights: MID };
  if (lv <= 8) return { depth: 2, nodes: lv === 7 ? 20_000 : 40_000, weights: FULL_WEIGHTS };
  return { depth: 3, nodes: lv === 9 ? 25_000 : 60_000, weights: FULL_WEIGHTS };
}

class Budget {
  used = 0;
  constructor(readonly max: number) {}
  get out() {
    return this.used >= this.max;
  }
}

/**
 * Atlas can dome any cell, but an early dome mostly shrinks its own island:
 * the search only keeps Atlas domes that shut a rival out of a climb.
 */
function prune(state: SantoriniState, plans: TurnPlan[]): TurnPlan[] {
  const side = sideOf(state, state.turn);
  const out = plans.filter((p) =>
    p.actions.every((a) => {
      if (a.type !== "build" || !a.dome || state.heights[a.cell] >= 3) return true;
      // only a dome that shuts a rival out of a climb it was about to make
      const h = state.heights[a.cell];
      return h >= 1 && p.end.workers.some((w) => w.side !== side && w.cell !== null && p.end.heights[w.cell] >= h && Math.max(Math.abs((w.cell % 5) - (a.cell % 5)), Math.abs(Math.floor(w.cell / 5) - Math.floor(a.cell / 5))) <= 1);
    }),
  );
  return out.length ? out : plans;
}

/** Paranoid alpha-beta over whole turns; value from `me`'s point of view. */
function search(s: SantoriniState, depth: number, alpha: number, beta: number, me: number, w: EvalWeights, budget: Budget): number {
  budget.used++;
  if (depth === 0 || s.phase === "gameOver" || budget.out) return evaluate(s, me, w);
  const plans = prune(s, enumerateTurns(s, 600));
  if (!plans.length) return evaluate(s, me, w);
  const maximizing = sideOf(s, s.turn) === me;
  const scored = plans.map((p) => ({ p, v: evaluate(p.end, me, w) }));
  scored.sort((a, b) => (maximizing ? b.v - a.v : a.v - b.v));
  // the reply ply only needs the most dangerous handful of answers
  const width = depth >= 2 ? 14 : 24;
  const cand = scored.slice(0, width);
  if (maximizing) {
    let best = -Infinity;
    for (const { p, v } of cand) {
      const val = v >= WIN_SCORE ? v + depth : search(p.end, depth - 1, alpha, beta, me, w, budget);
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }
    return best;
  }
  let best = Infinity;
  for (const { p, v } of cand) {
    const val = v <= -WIN_SCORE ? v - depth : search(p.end, depth - 1, alpha, beta, me, w, budget);
    if (val < best) best = val;
    if (val < beta) beta = val;
    if (alpha >= beta) break;
  }
  return best;
}

export interface ScoredPlan {
  plan: TurnPlan;
  score: number;
}

/** Scores every way to finish the current turn for the seat on turn (best first). */
export function rankTurns(state: SantoriniState, level: number): ScoredPlan[] {
  const spec = levelSpec(level);
  const me = sideOf(state, state.turn);
  const plans = prune(state, enumerateTurns(state));
  if (!plans.length) return [];
  const first = plans.map((p) => ({ plan: p, score: evaluate(p.end, me, spec.weights) })).sort((a, b) => b.score - a.score);
  if (spec.depth <= 1) return first;
  // iterative deepening on the most promising turns, keeping the last full pass
  let result = first;
  for (let d = 2; d <= spec.depth; d++) {
    const budget = new Budget(spec.nodes);
    const width = d >= 3 ? 16 : 30;
    const pass: ScoredPlan[] = [];
    let alpha = -Infinity;
    for (const { plan, score } of result.slice(0, width)) {
      const v = score >= WIN_SCORE ? score + 10 : search(plan.end, d - 1, alpha, Infinity, me, spec.weights, budget);
      pass.push({ plan, score: v });
      if (v > alpha) alpha = v;
      if (budget.out) break;
    }
    if (pass.length < Math.min(width, result.length) && d > 2) break; // ran out mid-pass: keep the shallower ranking
    const rest = result.slice(pass.length).map((x) => ({ plan: x.plan, score: Math.min(x.score, (pass.at(-1)?.score ?? x.score) - 1) }));
    result = [...pass.sort((a, b) => b.score - a.score), ...rest];
  }
  return result;
}

/** Cached remainder of a planned turn: board fingerprint (+ step) → next micro action. */
const planCache = new Map<string, EngineAction>();
const cacheKey = (s: SantoriniState) => `${s.step}#${boardKey(s)}#${s.ts.stage}`;

function remember(state: SantoriniState, actions: EngineAction[]) {
  if (planCache.size > 200) planCache.clear();
  let s = state;
  for (const a of actions) {
    planCache.set(cacheKey(s), a);
    // replay quietly to know the key of the next step
    const next = applyQuiet(s, { ...a, step: s.step } as EngineAction);
    if (next.turn !== state.turn || next.phase !== "play" || next.turnCount !== state.turnCount) break;
    s = next;
  }
}

/** God pick for the draft: a fixed preference order, a little noise for low levels. */
const GOD_PREF: GodId[] = ["apollo", "minotaur", "artemis", "prometheus", "athena", "demeter", "atlas", "pan", "hephaestus", "hermes"];

/**
 * The micro action a bot sends now. Returns null when it isn't this seat's
 * turn. Plays the whole planned turn across calls.
 */
export function chooseBotAction(state: SantoriniState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (state.phase === "gameOver" || state.turn !== seat) return null;
  const step = state.step;
  if (state.phase === "draft") {
    const offer = state.draft?.offer ?? [];
    if (!offer.length) return null;
    const ranked = [...offer].sort((a, b) => GOD_PREF.indexOf(a) - GOD_PREF.indexOf(b));
    const god = level <= 3 && rng() < 0.5 ? offer[Math.floor(rng() * offer.length)] : ranked[0];
    return { type: "pick", seat, step, god };
  }
  if (state.phase === "place") {
    const valid = getValidMoves(state, seat);
    if (level <= 2 && rng() < 0.5) return valid[Math.floor(rng() * valid.length)] ?? null;
    // central cells, a different opening each game (Lv.3+ never starts on the rim)
    const cells = valid.flatMap((a) => (a.type === "place" ? [a.cell] : []));
    const best = Math.max(...cells.map((c) => CENTRALITY[c]));
    const near = cells.filter((c) => CENTRALITY[c] >= Math.max(level >= 3 ? 1 : 0, best - 1));
    const mine = state.workers.find((w) => w.side === sideOf(state, seat) && w.cell !== null)?.cell;
    // second worker: prefer a cell two steps from the first (not stacked next to it)
    const spread = mine === undefined || mine === null ? near : near.filter((c) => Math.max(Math.abs((c % 5) - (mine % 5)), Math.abs(Math.floor(c / 5) - Math.floor(mine / 5))) === 2);
    const pool = spread.length ? spread : near.length ? near : [bestPlacement(state)];
    return { type: "place", seat, step, cell: pool[Math.floor(rng() * pool.length)] };
  }
  const cached = planCache.get(cacheKey(state));
  if (cached && cached.seat === seat) return { ...cached, step } as EngineAction;
  const ranked = rankTurns(state, level);
  if (!ranked.length) return { type: "timeout", seat, step };
  const plan = pickByLevel(
    ranked.map((r) => ({ move: r.plan, score: r.score })),
    level,
    rng,
  );
  remember(state, plan.actions);
  return { ...plan.actions[0], step } as EngineAction;
}

/** 💡 hint: the strong plan for the seat on turn (deterministic, Lv.8 strength). */
export function hintPlan(state: SantoriniState): EngineAction[] | null {
  if (state.phase !== "play") return null;
  const ranked = rankTurns(state, 8);
  return ranked[0]?.plan.actions ?? null;
}

export const ALL_GODS = GOD_IDS;
