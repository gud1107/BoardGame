import { tallyOf } from "@/games/shared/statTally";
import { rankOf, scoreOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function dokkaebiCaveStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.winners.includes(seat) ? 1 : 0;
  return {
    gamesWon: won,
    top2: rankOf(view, seat) <= 2 ? 1 : 0,
    maxScore: scoreOf(view, seat),
    banked: t.banked ?? 0,
    maxNight: t.maxNight ?? 0,
    maxPouchBanked: t.maxPouchBanked ?? 0,
    relics: t.relics ?? 0,
    soloExits: t.soloExits ?? 0,
    busts: t.busts ?? 0,
    saves: t.saves ?? 0,
    maxDepth: t.maxDepth ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
