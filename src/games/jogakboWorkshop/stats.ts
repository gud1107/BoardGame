import { tallyOf } from "@/games/shared/statTally";
import { completeRows, filledCells, type JogakboState, type SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function jogakboWorkshopStatDetails(state: JogakboState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  const quilt = state.players[seat]?.quilt;
  return {
    ...t,
    sews: t.sews ?? 0,
    rowsDone: t.rowsDone ?? 0,
    colsDone: t.colsDone ?? 0,
    colorsDone: t.colorsDone ?? 0,
    commissions: t.commissions ?? 0,
    threads: t.threads ?? 0,
    dropped: t.dropped ?? 0,
    floorPenalty: t.floorPenalty ?? 0,
    cleanRounds: t.cleanRounds ?? 0,
    maxSew: t.maxSew ?? 0,
    maxTake: t.maxTake ?? 0,
    maxCells: quilt ? filledCells(quilt) : 0,
    maxRows: quilt ? completeRows(quilt) : 0,
    maxScore: state.players[seat]?.score ?? 0,
    gamesWon: rank === 1 ? 1 : 0,
  };
}
