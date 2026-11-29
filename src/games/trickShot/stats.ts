import { tallyOf } from "@/games/shared/statTally";
import type { Seat, ShotState } from "./engine";

/**
 * Per-match detail stats (rulebook §8; `max*` keeps the highest, others sum):
 * stages / skips = 끝낸·못 낸 스테이지, pointSum = 스테이지 점수 합(평균용),
 * hits / shots = 명중 / 발사, heads = 헤드샷·정중앙·크리티컬, saves = 구출,
 * oops = 아군 사격, clears = 클리어, perfects = 95점 이상, stageTops = 그
 * 스테이지 1등, clear_<kind> = 종류별 클리어, maxRound = 한 스테이지 최고,
 * maxScore = 최종 점수, wins = 1위(2명 이상일 때).
 */
export const STAT_KEYS = [
  "stages",
  "skips",
  "pointSum",
  "hits",
  "shots",
  "heads",
  "saves",
  "oops",
  "clears",
  "perfects",
  "stageTops",
  "maxRound",
  "wins",
  "clear_rescue",
  "clear_pipes",
  "clear_juggle",
  "clear_saloon",
  "clear_fruit",
  "clear_ufo",
];

export function trickShotStatDetails(state: ShotState, seat: Seat): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  const out: Record<string, number> = {};
  for (const k of STAT_KEYS) out[k] = t[k] ?? 0;
  out.maxScore = state.scores[seat] ?? 0;
  return out;
}
