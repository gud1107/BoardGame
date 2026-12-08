import { tallyOf } from "@/games/shared/statTally";
import type { OmokState, SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function omokStatDetails(state: OmokState, seat: SeatIndex, rank: number): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  const keys = ["stones", "fours", "openFours", "doubleThreats", "fourThrees", "blocks", "fiveWins", "shortWins", "blackWins", "whiteWins", "gamesBlack", "gamesWhite", "draws", "takebacks", "timeouts"];
  const out: Record<string, number> = {};
  for (const k of keys) out[k] = t[k] ?? 0;
  out.gamesWon = rank === 1 && state.winner !== null ? 1 : 0;
  out.maxGameLength = state.moves.length;
  return out;
}
