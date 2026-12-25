import { seededRng } from "@/lib/rng";
import { applyAction, pendingSeats, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. Show phases resolve at once. */
export function playOut(levels: number[], seed: number, options?: Partial<GameOptions>, override?: (s: GameState, seat: number) => EngineAction | null): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "ended" && steps < 4000) {
    let move: EngineAction;
    if (s.phase === "show") move = { type: "TIMEOUT", stage: s.stage };
    else {
      const seat = pendingSeats(s)[0];
      move = override?.(s, seat) ?? chooseBotAction(s, seat, levels[seat], rng)!;
    }
    const next = applyAction(s, move);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(move)}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
