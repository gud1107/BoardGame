import { tallyOf } from "@/games/shared/statTally";
import type { GameState, Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function oneCardStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.winner === seat ? 1 : 0;
  return {
    gamesWon: won,
    plays: t.plays ?? 0,
    attacks: t.attacks ?? 0,
    counters: t.counters ?? 0,
    blocks: t.blocks ?? 0,
    sevens: t.sevens ?? 0,
    jokers: t.jokers ?? 0,
    skips: (t.skips ?? 0) + (t.reverses ?? 0) + (t.agains ?? 0),
    drawn: t.drawn ?? 0,
    penaltyTaken: t.penaltyTaken ?? 0,
    maxPenalty: t.maxPenalty ?? 0,
    maxStack: t.maxStack ?? 0,
    calls: t.calls ?? 0,
    caught: t.caught ?? 0,
    catches: t.catches ?? 0,
    bankrupt: t.bankrupt ?? 0,
    cleanWins: t.cleanWins ?? 0,
    jokerFinish: won ? (t.jokerFinish ?? 0) : 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
