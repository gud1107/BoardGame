import { tallyOf } from "@/games/shared/statTally";
import { teamOf, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기)에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function duelStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome && !view.outcome.draw && view.outcome.winners.includes(seat) ? 1 : 0;
  const team = teamOf(seat);
  return {
    gamesWon: won,
    draws: view.outcome?.draw ? 1 : 0,
    maxRuns: view.score[team] ?? 0,
    maxHits: t.hits ?? 0,
    maxHr: t.hr ?? 0,
    maxK: t.kPitched ?? 0,
    pa: t.pa ?? 0,
    ab: t.ab ?? 0,
    hits: t.hits ?? 0,
    doubles: t.doubles ?? 0,
    triples: t.triples ?? 0,
    hr: t.hr ?? 0,
    rbi: t.rbi ?? 0,
    runs: t.runs ?? 0,
    bb: t.bb ?? 0,
    so: t.so ?? 0,
    sac: t.sac ?? 0,
    gidp: t.gidp ?? 0,
    steals: t.steals ?? 0,
    caught: t.caught ?? 0,
    sitHits: t.sitHits ?? 0,
    grandSlams: t.grandSlams ?? 0,
    walkoffs: t.walkoffs ?? 0,
    pitches: t.pitches ?? 0,
    outsPitched: t.outsPitched ?? 0,
    kPitched: t.kPitched ?? 0,
    kLooking: t.kLooking ?? 0,
    runsAllowed: t.runsAllowed ?? 0,
    zeroInnings: t.zeroInnings ?? 0,
    relief: t.relief ?? 0,
    shutouts: t.shutouts ?? 0,
    noHitters: t.noHitters ?? 0,
    [`wins_${view.options.innings}inn`]: won,
  };
}
