import type { MatchState } from "./sim";

/**
 * 한 판의 상세 기록 (룰북 §10; 합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * maxPct* = 맛별 혼자 완주 최고 %(소수 한 자리, 공개 랭킹은 불맛·매운맛), maxEndlessSec = 끝없는 도마 최고 초,
 * arrived = 완주, bowls = 묵사발, perfect = 한 번도 안 베인 완주, cutHits = 내 칼에 베인 횟수, bowled = 내 칼로 만든 묵사발.
 */
export function mukEscapeStatDetails(state: MatchState, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const { mode, heat } = state.options;
  const out: Record<string, number> = {
    hits: st.hits,
    close: st.close,
    acorns: st.acorns,
    arrived: mode === "endless" ? 0 : st.arrived,
    bowls: st.bowls,
    perfect: st.perfect,
    surviveSec: Math.round(st.surviveMs / 1000),
  };
  if (mode === "solo") {
    out.soloRuns = 1;
    if (st.arrived) out[heat === "fire" ? "maxPctFire" : heat === "spicy" ? "maxPctSpicy" : "maxPctMild"] = st.bestPct;
  } else if (mode === "endless") {
    out.endlessRuns = 1;
    out.maxEndlessSec = Math.floor(st.bestSurviveMs / 1000);
  } else {
    out.partyGames = 1;
    out.roundWins = st.roundWins;
    out.cuts = st.cuts;
    out.cutHits = st.cutHits;
    out.bowled = st.kos;
    out.maxChef = st.bestChef;
  }
  return out;
}
