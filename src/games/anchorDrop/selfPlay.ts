import { seededRng } from "@/lib/rng";
import { chooseBotAction } from "./bot";
import { applyAction, pendingSeats, startGame, type EngineAction, type GameOptions, type GameState, type Seat } from "./engine";

/** Optional per-seat override (fixed strategies for balance tests); return null to fall back to the bot. */
export type Override = (state: GameState, seat: Seat, rng: () => number) => EngineAction | null;

/** Plays a whole game with bots of the given levels (deterministic for a seed). */
export function playOut(levels: number[], seed: number, overrides: Record<number, Override> = {}, options: Partial<GameOptions> = {}): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed ^ 0x9e3779b9);
  let steps = 0;
  while (s.phase !== "ended" && steps < 5000) {
    const seat = pendingSeats(s)[0];
    let next = s;
    if (seat !== undefined) {
      const a = overrides[seat]?.(s, seat, rng) ?? chooseBotAction(s, seat, levels[seat], rng);
      if (a) next = applyAction(s, a);
    }
    s = next === s ? applyAction(s, { type: "TIMEOUT", stage: s.stage }) : next;
    steps++;
  }
  return { state: s, steps };
}
