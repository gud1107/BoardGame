import { tallyOf } from "@/games/shared/statTally";
import type { SantoriniState, SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function santoriniStatDetails(state: SantoriniState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  const keys = ["moves", "climbs", "builds", "domes", "towers", "blocks", "swaps", "pushes", "doubleMoves", "doubleBuilds", "hermesMoves", "prebuilds", "atlasDomes", "panWins", "godWins", "turns", "timeouts"];
  const out: Record<string, number> = {};
  for (const k of keys) out[k] = t[k] ?? 0;
  out.maxHeight = t.maxHeight ?? 0;
  out.gamesWon = rank === 1 ? 1 : 0;
  out.climbWins = rank === 1 && state.winReason === "climb" ? 1 : 0;
  return out;
}
