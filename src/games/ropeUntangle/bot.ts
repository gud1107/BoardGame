import { clampBotLevel, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { crossCount, pendingSeats, replay, solve, stageDurationMs, type Board, type EngineAction, type GameState, type Layout, type Move, type Seat } from "./engine";

/**
 * 엉킨 줄 풀기 bot — solves the board it can see (the public start layout; it
 * never reads the designer's solution) with a beam search on
 * crossings, then "plays" it at a human-ish pace for its level.
 *
 * Level shapes two things: how well it searches (beam width + noise → wasted
 * moves) and how long each move takes to think (Lv.1 ≈ 7 s, Lv.10 ≈ 1.7 s).
 * When the simulated time runs past the round, it submits only the moves it
 * would have made by then.
 */

const WIDTH = [1, 1, 2, 3, 4, 6, 9, 16, 26, 40];
const NOISE = [2.2, 1.8, 1.4, 1.0, 0.75, 0.5, 0.3, 0.15, 0.05, 0];
/** seconds per move at each level */
const PACE = [7.2, 6.4, 5.6, 4.8, 4.1, 3.5, 2.9, 2.4, 2.0, 1.7];

export function botHasWork(s: GameState, seat: Seat): boolean {
  return pendingSeats(s).includes(seat);
}

/** The bot's whole round as one SUBMIT (moves it manages in time + its simulated solve time). */
export function chooseBotAction(s: GameState, seat: Seat, level: BotLevel = 5, rng: () => number = Math.random): EngineAction | null {
  if (!botHasWork(s, seat)) return null;
  const lv = clampBotLevel(level) - 1;
  const p = s.puzzle;
  const { moves } = solve(p, p.start, { width: WIDTH[lv], noise: NOISE[lv], maxDepth: p.par * 4 + 10, rng });
  const limit = stageDurationMs(s) - 400;
  let t = (1.5 + rng() * 2.5 + (9 - lv) * 0.25) * 1000; // looking at the board first
  const done: Move[] = [];
  for (const m of moves) {
    const step = PACE[lv] * (0.7 + rng() * 0.6) * 1000;
    if (t + step > limit) break;
    t += step;
    done.push(m);
  }
  const end = replay(p, p.start, done);
  const solved = !!end && crossCount(p, end) === 0;
  return { type: "SUBMIT", seat, stage: s.stage, moves: done, ms: Math.round(solved ? t : limit) };
}

/** 💡 hint for the practice board: the first move of a strong search from `l`. */
export function hintMove(b: Board, l: Layout, par: number): Move | null {
  let seed = 12345;
  const rng = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const r = solve(b, l, { width: 24, noise: 0, maxDepth: par * 3 + 8, rng });
  return r.moves[0] ?? null;
}
