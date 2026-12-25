import { seededRng } from "@/lib/rng";
import { applyAction, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction, pendingBotSeat } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. */
export function playOut(levels: number[], seed: number, options?: Partial<GameOptions>, override?: (s: GameState, seat: number) => EngineAction | null): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed * 31 + 7);
  const all = new Set(levels.map((_, i) => i));
  let steps = 0;
  while (s.phase !== "ended" && steps < 6000) {
    const seat = pendingBotSeat(s, all);
    let move: EngineAction | null;
    if (seat === null) move = { type: "TIMEOUT", stage: s.stage };
    else move = override?.(s, seat) ?? chooseBotAction(s, seat, levels[seat], rng);
    if (!move) move = { type: "TIMEOUT", stage: s.stage };
    const next = applyAction(s, move);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(move)}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
