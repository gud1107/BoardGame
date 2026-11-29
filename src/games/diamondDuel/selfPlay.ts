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
  while (s.phase !== "ended" && steps < 20000) {
    const seats = pendingSeats(s);
    let next = s;
    for (const seat of seats) {
      const a = overrides[seat]?.(next, seat, rng) ?? chooseBotAction(next, seat, levels[seat], rng);
      if (a) next = applyAction(next, a);
      if (a?.type === "RELIEF") next = applyAction(next, chooseBotAction(next, seat, levels[seat], rng)!);
    }
    s = next === s ? applyAction(s, { type: "TIMEOUT", stage: s.stage }) : next;
    steps++;
  }
  return { state: s, steps };
}
