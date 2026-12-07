import { tallyOf } from "@/games/shared/statTally";
import type { DerbyState, SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*`/`best*` keep the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function camelDerbyStatDetails(state: DerbyState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  return {
    ...t,
    rolls: t.rolls ?? 0,
    legBets: t.legBets ?? 0,
    legHits: t.legHits ?? 0,
    tiles: t.tiles ?? 0,
    tileCoins: t.tileCoins ?? 0,
    finalBets: t.finalBets ?? 0,
    finalHits: t.finalHits ?? 0,
    finalFirst: t.finalFirst ?? 0,
    maxLegGain: t.maxLegGain ?? 0,
    maxCoins: state.players[seat]?.coins ?? 0,
    gamesWon: rank === 1 && state.playerCount > 1 ? 1 : 0,
  };
}
