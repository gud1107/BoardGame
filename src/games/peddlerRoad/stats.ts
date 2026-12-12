import { tallyOf } from "@/games/shared/statTally";
import { scoreOf, type PeddlerState, type SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function peddlerRoadStatDetails(state: PeddlerState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  return {
    ...t,
    sales: t.sales ?? 0,
    saleFame: t.saleFame ?? 0,
    farSales: t.farSales ?? 0,
    fairSales: t.fairSales ?? 0,
    goodsBought: t.goodsBought ?? 0,
    toolsBought: t.toolsBought ?? 0,
    deeds: t.deeds ?? 0,
    trashed: t.trashed ?? 0,
    steps: t.steps ?? 0,
    maxSale: t.maxSale ?? 0,
    maxTurnFame: t.maxTurnFame ?? 0,
    maxDeeds: t.maxDeeds ?? 0,
    maxScore: scoreOf(state, seat),
    gamesWon: rank === 1 ? 1 : 0,
  };
}
