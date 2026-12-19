import { tallyOf } from "@/games/shared/statTally";
import { rankOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function horrorElevatorStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.seatCount > 1 && view.outcome?.winners.includes(seat) ? 1 : 0;
  return {
    gamesWon: won,
    top2: view.seatCount > 1 && rankOf(view, seat) <= 2 ? 1 : 0,
    maxPoints: view.points[seat] ?? 0,
    maxStars: view.stars[seat] ?? 0,
    saved: t.saved ?? 0,
    stopped: t.stopped ?? 0,
    eaten: t.eaten ?? 0,
    turned: t.turned ?? 0,
    fastRight: t.fastRight ?? 0,
    hardStops: t.hardStops ?? 0,
    twinStops: t.twinStops ?? 0,
    perfectNights: t.perfectNights ?? 0,
    safeNights: t.safeNights ?? 0,
    cleanGames: t.cleanGames ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
