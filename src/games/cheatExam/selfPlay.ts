import { seededRng } from "@/lib/rng";
import { chooseBotAction } from "./bot";
import { applyAction, pendingSeats, startGame, type EngineAction, type GameState, type Seat } from "./engine";

/** Optional per-seat override (fixed strategies for balance tests); return null to fall back to the bot. */
export type Override = (state: GameState, seat: Seat, rng: () => number) => EngineAction | null;

/** Plays a whole game with bots of the given levels (deterministic for a seed). */
export function playOut(levels: number[], seed: number, overrides: Record<number, Override> = {}): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed);
  const rng = seededRng(seed ^ 0x9e3779b9);
  let steps = 0;
  while (s.phase !== "ended" && steps < 5000) {
    const seat = pendingSeats(s)[0];
    if (seat === undefined) break;
    const a = overrides[seat]?.(s, seat, rng) ?? chooseBotAction(s, seat, levels[seat], rng) ?? { type: "TIMEOUT", stage: s.stage };
    const next = applyAction(s, a);
    s = next === s ? applyAction(s, { type: "TIMEOUT", stage: s.stage }) : next;
    steps++;
  }
  return { state: s, steps };
}
