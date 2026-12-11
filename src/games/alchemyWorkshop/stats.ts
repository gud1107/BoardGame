import { tallyOf } from "@/games/shared/statTally";
import { type AlchemyState, type SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function alchemyWorkshopStatDetails(state: AlchemyState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  return {
    ...t,
    brews: t.brews ?? 0,
    brewStars: t.brewStars ?? 0,
    resonance: t.resonance ?? 0,
    resonanceStars: t.resonanceStars ?? 0,
    bought: t.bought ?? 0,
    melted: t.melted ?? 0,
    elixirs: t.elixirs ?? 0,
    stones: t.stones ?? 0,
    maxBrew: t.maxBrew ?? 0,
    maxHand: t.maxHand ?? 0,
    maxScore: state.players[seat]?.stars ?? 0,
    gamesWon: rank === 1 ? 1 : 0,
  };
}
