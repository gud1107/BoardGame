import { tallyOf } from "@/games/shared/statTally";
import { rankOf, scoreOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function alleyMapStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.seatCount > 1 && view.outcome?.winners.includes(seat) ? 1 : 0;
  return {
    gamesWon: won,
    top2: view.seatCount > 1 && rankOf(view, seat) <= 2 ? 1 : 0,
    maxScore: scoreOf(view, seat).total,
    maxLinked: t.maxLinked ?? 0,
    maxNetwork: t.maxNetwork ?? 0,
    roads: t.roads ?? 0,
    crosses: t.crosses ?? 0,
    orders: t.orders ?? 0,
    ordersFirst: t.ordersFirst ?? 0,
    deadEnds: t.deadEnds ?? 0,
    cleanMaps: t.cleanMaps ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
