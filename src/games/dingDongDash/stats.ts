import type { Snap } from "./net";

/**
 * 한 경기의 상세 기록 (합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * escapes = 아지트로 숨은 판, survives = 끝까지 버틴 판, outs = 잡힌 판, catches = 집주인으로 잡은 사람.
 */
export function dingDongStatDetails(state: Pick<Snap, "players" | "history" | "ranks">, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  return {
    wins: state.ranks?.[seat] === 1 ? 1 : 0,
    score: p.score,
    maxScore: p.score,
    runs: state.history.filter((h) => h.chaser !== seat).length,
    hosts: state.history.filter((h) => h.chaser === seat).length,
    bells: st.bells,
    escapes: st.escapes,
    survives: st.survives,
    outs: st.outs,
    catches: st.catches,
    sweeps: st.sweeps,
    bins: st.bins,
    trips: st.trips,
    maxNerve: st.maxNerve,
    maxRound: st.maxRound,
    tiger: st.tiger,
  };
}
