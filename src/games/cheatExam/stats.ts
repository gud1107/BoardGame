import { tallyOf } from "@/games/shared/statTally";
import { rankOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function examStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.winners.includes(seat) ? 1 : 0;
  return {
    gamesWon: won,
    top2: rankOf(view, seat) <= 2 ? 1 : 0,
    maxScore: view.scores[seat] ?? 0,
    cheats: t.cheats ?? 0,
    caught: t.caught ?? 0,
    expelled: t.expelled ?? 0,
    catches: t.catches ?? 0,
    falseAccuse: t.falseAccuse ?? 0,
    cleanProctor: t.cleanProctor ?? 0,
    maxCatches: t.maxCatches ?? 0,
    honestPeriods: t.honestPeriods ?? 0,
    escapes: t.escapes ?? 0,
    perfect: t.perfect ?? 0,
    toiletWins: t.toiletWins ?? 0,
    eraserWins: t.eraserWins ?? 0,
    notesSent: t.notesSent ?? 0,
    wrongedTimes: t.wrongedTimes ?? 0,
    maxPeriod: t.maxPeriod ?? 0,
    spotlessGames: t.spotlessGames ?? 0,
    phantomGames: t.phantomGames ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
