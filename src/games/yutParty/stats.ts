import { tallyOf } from "@/games/shared/statTally";
import { sideOf, sideStanding, type SeatIndex, type YutState } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function yutPartyStatDetails(state: YutState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  const st = state.pieces.length ? sideStanding(state, sideOf(state, seat)) : null;
  return {
    ...t,
    throws: t.throws ?? 0,
    yut: t.yut ?? 0,
    mo: t.mo ?? 0,
    backdo: t.backdo ?? 0,
    captures: t.captures ?? 0,
    backdoCaptures: t.backdoCaptures ?? 0,
    caught: t.caught ?? 0,
    shortcuts: t.shortcuts ?? 0,
    stacks: t.stacks ?? 0,
    tiles: t.tiles ?? 0,
    piecesHome: t.piecesHome ?? 0,
    maxStack: t.maxStack ?? 0,
    bigFinish: t.bigFinish ?? 0,
    maxHome: st?.done ?? 0,
    gamesWon: rank === 1 ? 1 : 0,
  };
}
