import { seededRng } from "@/lib/rng";
import { applyAction, pendingSeats, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. `override` may replace any seat's move. */
export function playOut(levels: number[], seed: number, options?: Partial<GameOptions>, override?: (s: GameState, seat: number) => EngineAction | null): GameState {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed * 31 + 7);
  for (let steps = 0; s.phase !== "ended"; steps++) {
    if (steps > 500) throw new Error("game does not end");
    const seat = pendingSeats(s)[0];
    const move: EngineAction = seat === undefined ? { type: "TIMEOUT", stage: s.stage } : (override?.(s, seat) ?? chooseBotAction(s, seat, levels[seat], rng)!);
    const next = applyAction(s, move);
    if (next === s) throw new Error(`move rejected: ${JSON.stringify(move)}`);
    s = next;
  }
  return s;
}
