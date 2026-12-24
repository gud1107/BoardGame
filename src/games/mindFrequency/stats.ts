import { tallyOf } from "@/games/shared/statTally";
import { computeRankings, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*`·`best*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function mindFrequencyStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const rank = computeRankings(view).find((r) => r.seat === seat)?.rank ?? view.seatCount;
  const won = rank === 1 ? 1 : 0;
  return {
    gamesWon: won,
    maxScore: view.scores[seat] ?? 0,
    perfects: t.perfects ?? 0,
    clears: t.clears ?? 0,
    tuned: t.tuned ?? 0,
    lost: t.lost ?? 0,
    listenPoints: t.listenPoints ?? 0,
    djRounds: t.djRounds ?? 0,
    djPoints: t.djPoints ?? 0,
    allTuned: t.allTuned ?? 0,
    boostHits: t.boostHits ?? 0,
    boostPerfects: t.boostPerfects ?? 0,
    maxRound: t.bestRound ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
