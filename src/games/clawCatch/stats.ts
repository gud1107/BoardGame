import { tallyOf } from "@/games/shared/statTally";
import { isSolo, totalOf, type ClawState, type Seat } from "./engine";

/**
 * Per-match detail stats (rulebook §10; merge rule: `max*`/`best*` keep the
 * highest, others sum). maxSolo is per coin choice so a long game can't beat
 * a short one's record.
 */
export function clawStatDetails(s: ClawState, seat: Seat): Record<string, number> {
  const t = tallyOf(s.statTally, seat);
  const total = totalOf(s, seat);
  const out: Record<string, number> = {
    tries: t.tries ?? 0,
    wins: t.wins ?? 0,
    plushes: t.plushes ?? 0,
    doubles: t.doubles ?? 0,
    nearMiss: t.nearMiss ?? 0,
    wishes: t.wishes ?? 0,
    golds: t.golds ?? 0,
    bigs: t.bigs ?? 0,
    perfects: t.perfects ?? 0,
    guesses: t.guesses ?? 0,
    guessRight: t.guessRight ?? 0,
    maxPlushes: t.plushes ?? 0,
  };
  if (isSolo(s)) {
    out.soloRuns = 1;
    out[`maxSolo${s.rounds}`] = total;
  } else {
    out.partyGames = 1;
    out.maxScore = total;
  }
  return out;
}
