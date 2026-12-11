import { tallyOf } from "@/games/shared/statTally";
import { rankOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function herbalBrewStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.winners.includes(seat) ? 1 : 0;
  return {
    gamesWon: won,
    top2: rankOf(view, seat) <= 2 ? 1 : 0,
    maxScore: view.fame[seat] ?? 0,
    maxPotency: t.maxPotency ?? 0,
    maxHerbs: t.maxHerbs ?? 0,
    maxDayFame: t.maxDayFame ?? 0,
    maxBag: t.maxBag ?? 0,
    overs: t.overs ?? 0,
    edges: t.edges ?? 0,
    recipes: t.recipes ?? 0,
    bests: t.bests ?? 0,
    bought: t.bought ?? 0,
    ginsengs: t.ginsengs ?? 0,
    aconites: t.aconites ?? 0,
    riskyDraws: t.riskyDraws ?? 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
