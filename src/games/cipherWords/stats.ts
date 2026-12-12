import { tallyOf } from "@/games/shared/statTally";
import { isMaster, teamOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function cipherWordsStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.winner === teamOf(seat) ? 1 : 0;
  return {
    gamesWon: won,
    masterGames: isMaster(view, seat) ? 1 : 0,
    masterWins: isMaster(view, seat) && won ? 1 : 0,
    clues: t.clues ?? 0,
    clueHits: t.clueHits ?? 0,
    maxClueHit: t.maxClueHit ?? 0,
    correct: t.correct ?? 0,
    wrong: t.wrong ?? 0,
    vaults: t.vaults ?? 0,
    bombs: t.bombs ?? 0,
    bigWins: t.bigWins ?? 0,
  };
}
