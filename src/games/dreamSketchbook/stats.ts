import { tallyOf } from "@/games/shared/statTally";
import { computeRankings, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*`·`best*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function dreamSketchbookStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const rank = computeRankings(view).find((r) => r.seat === seat)?.rank ?? view.seatCount;
  const won = rank === 1 ? 1 : 0;
  return {
    gamesWon: won,
    maxScore: view.scores[seat] ?? 0,
    finds: t.finds ?? 0,
    voted: t.voted ?? 0,
    decoyVotes: t.decoyVotes ?? 0,
    maxDecoy: t.bestDecoy ?? 0,
    tellRounds: t.tellRounds ?? 0,
    tellerHits: t.tellerHits ?? 0,
    tellerPoints: t.tellerPoints ?? 0,
    tooEasy: t.tooEasy ?? 0,
    tooHard: t.tooHard ?? 0,
    swaps: t.swaps ?? 0,
    maxRound: t.bestRound ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
