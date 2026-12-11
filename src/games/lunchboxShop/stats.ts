import { tallyOf } from "@/games/shared/statTally";
import { type LunchState, type SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function lunchboxShopStatDetails(state: LunchState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  return {
    ...t,
    picks: t.picks ?? 0,
    sets: t.sets ?? 0,
    ripeKimchi: t.ripeKimchi ?? 0,
    pairs: t.pairs ?? 0,
    riceKing: t.riceKing ?? 0,
    ordersDone: t.ordersDone ?? 0,
    ordersFailed: t.ordersFailed ?? 0,
    maxRound: t.maxRound ?? 0,
    maxScore: state.totals[seat] ?? 0,
    gamesWon: rank === 1 ? 1 : 0,
  };
}
