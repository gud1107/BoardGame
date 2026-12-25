import { tallyOf } from "@/games/shared/statTally";
import type { GameState, Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function zodiacClapStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.winner === seat ? 1 : 0;
  return {
    gamesWon: won,
    trios: t.trios ?? 0,
    luckyTrios: t.luckyTrios ?? 0,
    luckyWins: won && view.outcome?.reason === "lucky" ? 1 : 0,
    selfTrios: t.selfTrios ?? 0,
    yardTrios: t.yardTrios ?? 0,
    tableTrios: t.tableTrios ?? 0,
    reveals: t.reveals ?? 0,
    fails: t.fails ?? 0,
    cleanWins: t.cleanWins ?? 0,
    maxTrios: view.trios[seat]?.length ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
