import { seededRng } from "@/lib/rng";
import { applyAction, pendingSeats, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. */
export function playOut(
  levels: number[],
  seed: number,
  options?: Partial<GameOptions>,
  override?: (s: GameState, seat: number) => EngineAction | null,
  maxSteps = 20000,
): { state: GameState; steps: number } {
  let s = startGame(4, seed, options);
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "ended" && steps < maxSteps) {
    if (s.phase === "roundEnd") {
      s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
      steps++;
      continue;
    }
    const seat = pendingSeats(s)[0];
    const move = override?.(s, seat) ?? chooseBotAction(s, seat, levels[seat], rng)!;
    const next = applyAction(s, move);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(move)} phase=${s.phase} turn=${s.turn}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
