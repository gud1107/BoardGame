import { tallyOf } from "@/games/shared/statTally";
import { finalScore, type CityState, type SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function diceCityStatDetails(state: CityState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  const f = state.players[seat] ? finalScore(state, seat) : null;
  return {
    ...t,
    buildings: t.buildings ?? 0,
    goals: t.goals ?? 0,
    goalsFirst: t.goalsFirst ?? 0,
    permitsUsed: t.permitsUsed ?? 0,
    maxPark: t.maxPark ?? 0,
    maxPlaza: t.maxPlaza ?? 0,
    maxCity: t.maxCity ?? 0,
    maxScore: f?.total ?? 0,
    gamesWon: rank === 1 && state.playerCount > 1 ? 1 : 0,
  };
}
