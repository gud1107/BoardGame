import { seededRng } from "@/lib/rng";
import { applyAction, pendingSeats, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. */
export function playOut(
  levels: number[],
  seed: number,
  options?: Partial<GameOptions>,
  onMove?: (s: GameState, move: EngineAction) => void,
): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "ended" && steps < 3000) {
    const seat = pendingSeats(s)[0];
    const move = chooseBotAction(s, seat, levels[seat], rng)!;
    onMove?.(s, move);
    const next = applyAction(s, move);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(move)}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
