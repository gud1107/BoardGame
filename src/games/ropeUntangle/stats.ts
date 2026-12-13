import { tallyOf } from "@/games/shared/statTally";
import { rankOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function ropeUntangleStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.seatCount > 1 && view.outcome?.winners.includes(seat) ? 1 : 0;
  const solvedTimes = view.history.map((h) => h.rows[seat]).filter((r) => r?.solved);
  return {
    gamesWon: won,
    top2: view.seatCount > 1 && rankOf(view, seat) <= 2 ? 1 : 0,
    maxPoints: view.points[seat] ?? 0,
    maxStars: view.stars[seat] ?? 0,
    solved: t.solved ?? 0,
    cleanSolves: t.cleanSolves ?? 0,
    perfectRounds: t.perfectRounds ?? 0,
    underPar: t.underPar ?? 0,
    firsts: t.firsts ?? 0,
    movesUsed: t.movesUsed ?? 0,
    allSolved: solvedTimes.length === view.history.length && view.history.length > 0 ? 1 : 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
