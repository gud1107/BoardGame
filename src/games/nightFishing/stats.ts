import { tallyOf } from "@/games/shared/statTally";
import { biggestOf, isSolo, totalOf, type FishingState, type Seat } from "./engine";

/**
 * Per-match detail stats (rulebook §11; merge rule: `max*` keep the highest,
 * others sum). Points and lengths are kept in whole 점 and cm. The solo
 * record is per night length so a long night can't beat a short one's.
 */
const whole = (tenths: number) => Math.round(tenths / 10);
export function fishingStatDetails(s: FishingState, seat: Seat): Record<string, number> {
  const t = tallyOf(s.statTally, seat);
  const out: Record<string, number> = { maxCm: Math.floor((t.maxMm ?? 0) / 10), maxCatch: whole(biggestOf(s, seat)) };
  for (const key of ["casts", "hooks", "perfects", "early", "fish", "boots", "wolcheok", "snaps", "slips", "lordHooks", "lords", "flashes"]) out[key] = t[key] ?? 0;
  if (isSolo(s)) {
    out.soloRuns = 1;
    out[`maxSolo${s.options.minutes}`] = whole(totalOf(s, seat));
  } else {
    out.partyGames = 1;
    out.maxScore = whole(totalOf(s, seat));
  }
  return out;
}
