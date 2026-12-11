import { tallyOf } from "@/games/shared/statTally";
import { type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function blindfoldBandStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const o = view.outcome;
  const won = o?.won ? 1 : 0;
  const score = o?.score ?? 0;
  return {
    gamesWon: won,
    [`wins_${view.options.mode}`]: won,
    maxScore: score,
    [`maxScore_${view.options.mode}`]: score,
    perfect: score >= 25 ? 1 : 0,
    flawless: won && view.mistakes === 0 ? 1 : 0,
    plays: t.plays ?? 0,
    surePlays: t.surePlays ?? 0,
    blindPlays: t.blindPlays ?? 0,
    fives: t.fives ?? 0,
    cues: t.cues ?? 0,
    maxTouched: t.maxTouched ?? 0,
    discards: t.discards ?? 0,
    misplays: t.misplays ?? 0,
    fullBand: won && view.seatCount === 5 ? 1 : 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
