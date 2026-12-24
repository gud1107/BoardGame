import { tallyOf } from "@/games/shared/statTally";
import { famCount, gardenSize, rankOf, tuckedCount, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function fireflyGardenStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.winners.includes(seat) ? 1 : 0;
  const sc = view.outcome?.scores[seat];
  const g = view.gardens[seat];
  return {
    gamesWon: won,
    top2: rankOf(view, seat) <= 2 ? 1 : 0,
    maxScore: sc?.total ?? 0,
    maxGarden: gardenSize(g),
    maxCompost: tuckedCount(g),
    maxTokens: view.tokens[seat] ?? 0,
    maxNight: t.maxNight ?? 0,
    maxBugs: famCount(g, "bug"),
    planted: t.planted ?? 0,
    strolls: t.strolls ?? 0,
    composted: t.composted ?? 0,
    watchHits: t.watchHits ?? 0,
    wishes: sc && sc.wish > 0 ? 1 : 0,
    bigWishes: sc && sc.wish >= 9 ? 1 : 0,
    commissions: sc && sc.commissions > 0 ? 1 : 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
