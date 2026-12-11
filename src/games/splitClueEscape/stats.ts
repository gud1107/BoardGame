import { tallyOf } from "@/games/shared/statTally";
import { stars, type EscapeState, type SeatIndex } from "./engine";

/**
 * Per-match detail stats (merge rule: `max*` keeps the highest, others sum).
 * Counters come from the engine's statTally; see src/lib/stats/details.ts.
 */
export function splitClueEscapeStatDetails(state: EscapeState, seat: SeatIndex): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  const escaped = state.outcome === "escaped";
  const hintsUsed = state.hintsUsed.reduce((a, b) => a + b, 0);
  const leftSec = escaped ? Math.max(0, Math.floor((state.timeLimitMs - state.penaltyMs - (state.finishedAt ?? 0)) / 1000)) : 0;
  return {
    escapes: escaped ? 1 : 0,
    hardEscapes: escaped && state.options.difficulty === "hard" ? 1 : 0,
    noHintEscapes: escaped && hintsUsed === 0 ? 1 : 0,
    perfectEscapes: escaped && state.wrong.every((w) => w === 0) ? 1 : 0,
    solves: t.solves ?? 0,
    cleanSolves: t.cleanSolves ?? 0,
    wrongs: t.wrongs ?? 0,
    hints: t.hints ?? 0,
    devices: state.solvedAt.length,
    maxStars: stars(state),
    maxTimeLeftSec: leftSec,
  };
}
