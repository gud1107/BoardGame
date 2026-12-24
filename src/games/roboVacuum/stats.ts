import { tallyOf } from "@/games/shared/statTally";
import { rankOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function roboVacuumStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const multi = view.seatCount > 1;
  const won = multi && view.outcome?.winners.includes(seat) ? 1 : 0;
  return {
    gamesWon: won,
    top2: multi && rankOf(view, seat) <= 2 ? 1 : 0,
    maxScore: view.board.robots[seat]?.banked ?? 0,
    bankedDust: t.bankedDust ?? 0,
    maxBank: t.maxBank ?? 0,
    collected: t.collected ?? 0,
    pushes: t.pushes ?? 0,
    knocked: t.knocked ?? 0,
    pushedOff: t.pushedOff ?? 0,
    falls: t.falls ?? 0,
    socks: t.socks ?? 0,
    sucks: t.sucks ?? 0,
    spins: t.spins ?? 0,
    slides: t.slides ?? 0,
    rides: t.rides ?? 0,
    cleanRuns: t.cleanRuns ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
