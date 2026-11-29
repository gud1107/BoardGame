import { tallyOf } from "@/games/shared/statTally";
import type { ColorState, Seat } from "./engine";

/**
 * Per-match detail stats (rulebook §8; `max*` keeps the highest, others sum):
 * answers / skips = 낸·못 낸 라운드, pointSum = 라운드 점수 합(평균용),
 * perfects = 💎 97점 이상, greats = 🎯 90점 이상, roundTops = 그 라운드 1등,
 * maxRound = 한 라운드 최고, maxScore = 최종 점수, wins = 1위(2명 이상일 때),
 * mode_memory / mode_match / mode_name = 모드별로 낸 라운드, tool_paint = 🎨 물감으로 낸 라운드.
 */
export function colorRecallStatDetails(state: ColorState, seat: Seat): Record<string, number> {
  const t = tallyOf(state.statTally, seat);
  const keys = ["answers", "skips", "pointSum", "perfects", "greats", "roundTops", "maxRound", "wins", "mode_memory", "mode_match", "mode_name", "tool_paint"];
  const out: Record<string, number> = {};
  for (const k of keys) out[k] = t[k] ?? 0;
  out.maxScore = Math.round(state.scores[seat] ?? 0);
  return out;
}
