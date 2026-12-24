import { tallyOf } from "@/games/shared/statTally";
import { teamOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function tigerPassStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome && view.outcome.winnerTeam === teamOf(seat) ? 1 : 0;
  const mine = view.scores[teamOf(seat)];
  const theirs = view.scores[1 - teamOf(seat)];
  return {
    gamesWon: won,
    rounds: t.rounds ?? 0,
    firstOut: t.firstOut ?? 0,
    smallCalls: t.smallCalls ?? 0,
    smallWins: t.smallWins ?? 0,
    grandCalls: t.grandCalls ?? 0,
    grandWins: t.grandWins ?? 0,
    doubles: t.doubles ?? 0,
    bombs: t.bombs ?? 0,
    tigerTricks: t.tigerTricks ?? 0,
    wishes: t.wishes ?? 0,
    ropes: t.ropes ?? 0,
    cardPoints: t.cardPoints ?? 0,
    maxRoundTeam: t.maxRoundTeam ?? 0,
    maxTeamScore: mine,
    maxMargin: won ? Math.max(0, mine - theirs) : 0,
    [`wins_${view.options.target}`]: won,
  };
}
