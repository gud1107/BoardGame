import { seededRng } from "@/lib/rng";
import { chooseBotAction } from "./bot";
import { applyAction, pendingSeats, startGame, type GameOptions, type GameState } from "./engine";

/** Plays a whole game with bots of the given levels (deterministic for a seed). */
export function playOut(levels: number[], seed: number, options: Partial<GameOptions> = {}): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed ^ 0x9e3779b9);
  let steps = 0;
  while (s.phase !== "ended" && steps < 5000) {
    let next = s;
    for (const seat of pendingSeats(s)) {
      const a = chooseBotAction(next, seat, levels[seat], rng);
      if (a) next = applyAction(next, a);
    }
    s = next === s ? applyAction(s, { type: "TIMEOUT", stage: s.stage }) : next;
    steps++;
  }
  return { state: s, steps };
}
