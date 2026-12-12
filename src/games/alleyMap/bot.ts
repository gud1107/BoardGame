import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import {
  deadEnds,
  emptyCells,
  firstClaimRound,
  LANDMARK_COUNT,
  LINK_POINTS,
  mapView,
  movesNeeded,
  neighbour,
  networks,
  pendingSeats,
  SHAPES,
  TUNING,
  withMoves,
  type Cell,
  type DeadEnd,
  type EngineAction,
  type GameState,
  type Move,
  type Seat,
} from "./engine";

/**
 * 골목 지도 그리기 bots — they decide from their own `mapView` only (the dice
 * and orders are public anyway; the rng is never seen).
 *
 * Each drawing is scored by `evaluate`: the map's score as if the game ended
 * now (links − dead ends), but a dead end that still faces an empty cell only
 * costs `soft` (it may be fixed later). Lv.4+ count 🛵 orders the drawing
 * would complete this round; Lv.5+ grow `soft` as the rounds run out, value
 * orders whose two landmarks both already have a road, and penalise
 * empty cells that only a 세 갈래/사거리 could close.
 *
 * Lv.1–2 draw a near-random legal spot; Lv.3–5 place die by die greedily with
 * noise; Lv.6+ search both dice together (top first placements × every second)
 * in both orders.
 */

type Rng = () => number;

/** Knobs from self-play sweeps (rulebook §7). */
export const BOT_TUNE = { softEarly: 0.25, softLate: 0.9, orderReach: 1, trapped: 0.6, beam: 8 };

/** Dead ends facing one empty cell from 3+ sides — only a 세 갈래/사거리 can close them all. */
function trappedCells(ends: DeadEnd[]): number {
  const facing = new Map<number, number>();
  for (const d of ends) {
    if (d.kind !== "empty") continue;
    const nb = neighbour(d.cell, d.side);
    facing.set(nb, (facing.get(nb) ?? 0) + 1);
  }
  let n = 0;
  for (const v of facing.values()) if (v >= 3) n += v - 2;
  return n;
}

export function evaluate(v: GameState, seat: Seat, board: Cell[], level: number): number {
  const nets = networks(board);
  const ends = deadEnds(board);
  const left = Math.max(0, v.options.rounds - v.round);
  const progress = 1 - left / v.options.rounds;
  const soft = level >= 5 ? BOT_TUNE.softEarly + (BOT_TUNE.softLate - BOT_TUNE.softEarly) * progress : 0.5;
  let hard = 0;
  for (const d of ends) if (d.kind !== "empty") hard++;
  const link = nets.reduce((a, n) => a + LINK_POINTS[Math.min(LANDMARK_COUNT, n.landmarks.length)], 0);
  let val = link - hard * TUNING.deadEnd - (ends.length - hard) * soft;
  const together = (x: number, y: number) => nets.some((n) => n.landmarks.includes(x) && n.landmarks.includes(y));

  if (level >= 4) {
    // 🛵 orders this drawing would complete this round
    for (const o of v.orders) {
      if (o.claims[seat] || !together(o.a, o.b)) continue;
      val += firstClaimRound(o) === 0 ? TUNING.orderFirst : TUNING.orderLater;
    }
  }
  if (level >= 5 && left > 0) {
    const touched = new Set(nets.flatMap((n) => n.landmarks));
    // unclaimed orders whose landmarks both already have roads are within reach
    for (const o of v.orders) if (!o.claims[seat] && touched.has(o.a) && touched.has(o.b)) val += BOT_TUNE.orderReach;
    val -= trappedCells(ends) * BOT_TUNE.trapped;
  }
  return val;
}

function allPlacements(v: GameState, board: Cell[], die: number): Move[] {
  const out: Move[] = [];
  const shape = v.dice[die];
  for (const cell of emptyCells(board)) for (let rot = 0; rot < SHAPES[shape].turns; rot++) out.push({ die, cell, rot });
  return out;
}

export function decideMoves(state: GameState, seat: Seat, level: number, rng: Rng = Math.random): Move[] {
  const v = state.viewer === seat ? state : mapView(state, seat);
  const need = movesNeeded(v, seat);
  if (need === 0) return [];
  const base = v.boards[seat];
  const draw = (b: Cell[], m: Move) => withMoves(b, v.dice, [m], v.round);
  const noise = () => (rng() - 0.5) * (10 - level) * 0.6;

  // Lv.1–2: mostly random, nudged away from the map edge
  if (level <= 2) {
    const moves: Move[] = [];
    let b = base;
    for (let die = 0; die < need; die++) {
      const opts = allPlacements(v, b, die);
      const scored = opts.map((m) => ({ m, val: evaluate(v, seat, draw(b, m), 3) + (rng() - 0.5) * (level === 1 ? 14 : 8) }));
      scored.sort((x, y) => y.val - x.val);
      const pick = scored[0].m;
      moves.push(pick);
      b = draw(b, pick);
    }
    return moves;
  }

  // Lv.3–5: die by die, greedy
  if (level <= 5 || need === 1) {
    const moves: Move[] = [];
    let b = base;
    for (let die = 0; die < need; die++) {
      let best: Move | null = null;
      let bestVal = -Infinity;
      for (const m of allPlacements(v, b, die)) {
        const val = evaluate(v, seat, draw(b, m), level) + noise();
        if (val > bestVal) {
          bestVal = val;
          best = m;
        }
      }
      moves.push(best!);
      b = draw(b, best!);
    }
    return moves;
  }

  // Lv.6+: both dice together — beam over the first placement, both dice orders
  let best: Move[] = [];
  let bestVal = -Infinity;
  for (const first of [0, 1]) {
    const second = 1 - first;
    const firsts = allPlacements(v, base, first)
      .map((m) => ({ m, val: evaluate(v, seat, draw(base, m), level) }))
      .sort((x, y) => y.val - x.val)
      .slice(0, BOT_TUNE.beam + (level >= 9 ? 4 : 0));
    for (const f of firsts) {
      const b1 = draw(base, f.m);
      for (const m2 of allPlacements(v, b1, second)) {
        const val = evaluate(v, seat, draw(b1, m2), level) + noise() * 0.5;
        if (val > bestVal) {
          bestVal = val;
          best = [f.m, m2];
        }
      }
    }
  }
  return best;
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  return { type: "PLACE", seat, stage: state.stage, moves: decideMoves(state, seat, level, rng) };
}
