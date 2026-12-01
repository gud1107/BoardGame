import { tallyOf } from "@/games/shared/statTally";
import type { GameState, Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function oneLetterStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.winners.includes(seat) ? 1 : 0;
  return {
    gamesWon: won,
    maxScore: view.scores[seat] ?? 0,
    solves: t.solves ?? 0,
    maxSolves: t.solves ?? 0,
    firstStepSolves: t.firstStepSolves ?? 0,
    noHintSolves: t.noHintSolves ?? 0,
    blindSolves: t.blindSolves ?? 0,
    wrongGuesses: t.wrongGuesses ?? 0,
    probes: t.probes ?? 0,
    probeHits: t.probeHits ?? 0,
    hints: t.hints ?? 0,
    roundsPlayed: t.roundsPlayed ?? 0,
    composed: t.composed ?? 0,
    setterPoints: t.setterPoints ?? 0,
    goldilocks: t.goldilocks ?? 0,
  };
}
