import { tallyOf } from "@/games/shared/statTally";
import { type SeatIndex, type TrickState } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function midnightTrickStatDetails(state: TrickState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  return {
    ...t,
    rounds: t.rounds ?? 0,
    exact: t.exact ?? 0,
    zeroExact: t.zeroExact ?? 0,
    doubleExact: t.doubleExact ?? 0,
    tricks: t.tricks ?? 0,
    trumpCuts: t.trumpCuts ?? 0,
    perfectGames: t.perfectGames ?? 0,
    maxExactBid: t.maxExactBid ?? 0,
    maxScore: state.totals[seat] ?? 0,
    gamesWon: rank === 1 ? 1 : 0,
  };
}
