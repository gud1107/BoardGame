import { tallyOf } from "@/games/shared/statTally";
import { type HanyangState, type SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function hanyangWallsStatDetails(state: HanyangState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  return {
    ...t,
    tiles: t.tiles ?? 0,
    walls: t.walls ?? 0,
    roads: t.roads ?? 0,
    banners: t.banners ?? 0,
    bannerWins: t.bannerWins ?? 0,
    contested: t.contested ?? 0,
    closedPoints: t.closedPoints ?? 0,
    openPoints: t.openPoints ?? 0,
    maxWall: t.maxWall ?? 0,
    maxRoad: t.maxRoad ?? 0,
    maxPayout: t.maxPayout ?? 0,
    maxScore: state.scores[seat] ?? 0,
    gamesWon: rank === 1 ? 1 : 0,
  };
}
