import { seededRng } from "@/lib/rng";
import { applyAction, currentActor, startGame, type DerbyState } from "./engine";
import { chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. */
export function playOut(levels: number[], seed: number): { state: DerbyState; steps: number } {
  let s = startGame(levels.length, seed);
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "gameOver" && steps < 1000) {
    const seat = currentActor(s)!;
    const move = chooseBotAction(s, seat, levels[seat], rng)!;
    const next = applyAction(s, move);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(move)}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
