import { seededRng } from "@/lib/rng";
import { applyAction, currentActor, startGame, type OmokOptions, type OmokState } from "./engine";
import { chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. */
export function playOut(levels: [number, number], seed: number, options?: Partial<OmokOptions>): { state: OmokState; steps: number } {
  let s = startGame(2, seed, options);
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "gameOver" && steps < 800) {
    const seat = currentActor(s)!;
    const action = chooseBotAction(s, seat, levels[seat], rng);
    if (!action) throw new Error(`bot had no move at ply ${s.moves.length}`);
    const next = applyAction(s, action);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(action)} at ply ${s.moves.length}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
