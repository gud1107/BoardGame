import { tallyOf } from "@/games/shared/statTally";
import { rankOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function anchorStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.winners.includes(seat) ? 1 : 0;
  return {
    gamesWon: won,
    top2: rankOf(view, seat) <= 2 ? 1 : 0,
    maxScore: view.scores[seat] ?? 0,
    maxRound: t.maxRound ?? 0,
    estimates: t.estimates ?? 0,
    hits: t.hits ?? 0,
    narrowBets: t.narrowBets ?? 0,
    narrowHits: t.narrowHits ?? 0,
    closest: t.closest ?? 0,
    guesses: t.guesses ?? 0,
    guessOk: t.guessOk ?? 0,
    pullSum: t.pullSum ?? 0,
    pullN: t.pullN ?? 0,
    rocks: t.rocks ?? 0,
    balloons: t.balloons ?? 0,
    herdRevised: t.herdRevised ?? 0,
    anchorTurns: t.anchorTurns ?? 0,
    anchorPts: t.anchorPts ?? 0,
    anchorSucc: t.anchorSucc ?? 0,
    anchorFaced: t.anchorFaced ?? 0,
    bigLies: t.bigLies ?? 0,
    trustWins: t.trustWins ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
