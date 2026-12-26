import type { MatchState } from "./sim";

/** 한 판의 기록 (`max*`는 큰 값으로, 나머지는 더해서 합친다) */
export function windupPretendStatDetails(s: MatchState, seat: number): Record<string, number> {
  const p = s.players[seat];
  if (!p) return {};
  const st = p.stats;
  return {
    candies: st.candies,
    escapes: st.escapes,
    survived: st.survived,
    caught: st.caught,
    gags: st.gags,
    bursts: st.bursts,
    pranks: st.pranks,
    keeperRounds: st.keeperRounds,
    catches: st.catches,
    wrong: st.wrong,
    sweeps: st.sweeps,
    maxScore: p.score,
    dollRounds: s.rounds - st.keeperRounds,
  };
}
