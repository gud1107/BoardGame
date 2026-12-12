import { seededRng } from "@/lib/rng";
import { applyAction, currentActor, startGame, type PyramidOptions, type PyramidState } from "./engine";
import { chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. */
export function playOut(levels: [number, number], seed: number, options?: Partial<PyramidOptions>): { state: PyramidState; steps: number } {
  let s = startGame(2, seed, options);
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "gameOver" && steps < 400) {
    const seat = currentActor(s)!;
    const action = chooseBotAction(s, seat, levels[seat], rng);
    if (!action) throw new Error(`bot had no move at step ${s.step}`);
    const next = applyAction(s, action);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(action)} at step ${s.step}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
