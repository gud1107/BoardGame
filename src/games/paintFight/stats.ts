import type { Snap } from "./net";
import { areaOf } from "./sim";

/**
 * 한 판의 상세 기록 (룰북 §11; 합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * matchWins = 이긴 시합, roundWins = 이긴 판, area = 칠한 넓이(㎡), stolen = 그중 상대 색을 덮은 넓이,
 * kos = 흠뻑 적신 사람, outs = 내가 흠뻑, mvps = 가장 많이 칠한 판.
 */
export function paintFightStatDetails(state: Pick<Snap, "players" | "history" | "winnerTeam">, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  return {
    rounds: state.history.length,
    matchWins: state.winnerTeam === p.team ? 1 : 0,
    roundWins: st.roundWins,
    area: areaOf(st.cells),
    stolen: areaOf(st.stolen),
    maxArea: areaOf(st.cells),
    kos: st.kos,
    maxKos: st.kos,
    outs: st.outs,
    bombs: st.bombs,
    bombKos: st.bombKos,
    rains: st.rains,
    rollKos: st.rollKos,
    slid: Math.round(st.slid),
    mvps: state.history.filter((h) => h.mvp === seat).length,
    maxTeamPct: Math.round(Math.max(0, ...state.history.map((h) => h.pct[p.team]))),
  };
}
