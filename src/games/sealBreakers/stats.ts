import { tallyOf } from "@/games/shared/statTally";
import type { GameState, Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function sealBreakersStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.won ? 1 : 0;
  return {
    gamesWon: won,
    pairs: t.pairs ?? 0,
    solos: t.solos ?? 0,
    misses: t.misses ?? 0,
    curses: t.curses ?? 0,
    revealed: t.revealed ?? 0,
    maxStreak: t.maxStreak ?? 0,
    flawless: won && view.cracks === 0 ? 1 : 0,
    [`wins_${view.options.difficulty}`]: won,
    [`wins_${view.seatCount}p`]: won,
  };
}
