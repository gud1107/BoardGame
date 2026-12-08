import { seededRng } from "@/lib/rng";
import { applyAction, startGame, type SantoriniOptions, type SantoriniState } from "./engine";
import { chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. */
export function playOut(levels: number[], seed: number, options?: Partial<SantoriniOptions>): { state: SantoriniState; steps: number } {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "gameOver" && steps < 3000) {
    const seat = s.turn;
    const move = chooseBotAction(s, seat, levels[seat], rng)!;
    const next = applyAction(s, move);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(move)} at stage ${s.ts.stage}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
