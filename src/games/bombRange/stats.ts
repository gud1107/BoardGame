import type { MatchState } from "./sim";

/**
 * 한 판의 상세 기록 (룰북 §12; 합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * clears = 작전 성공, stagesCleared = 해체한 보스 수, defuses = 해체한 표적, clutch = 1초 안 막판 해체,
 * civHits = 풍선 친구를 쏨, twins = 쌍둥이 해체, wires = 끊은 전선, wrongWires = 순서 틀림,
 * lastCuts = 보스 마지막 전선, shots·hits = 발사·명중, items = 보너스, blastKills = 폭발탄으로 해체,
 * perfectClears = 풍선 친구를 한 번도 안 쏘고 작전 성공, maxCombo = 최고 연속 명중, maxScore = 한 판 점수.
 */
export function bombRangeStatDetails(state: MatchState, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const clear = state.result === "clear" ? 1 : 0;
  return {
    clears: clear,
    stagesCleared: state.history.length,
    defuses: st.defuses,
    clutch: st.clutch,
    civHits: st.civHits,
    twins: st.twins,
    wires: st.wires,
    wrongWires: st.wrongWires,
    lastCuts: st.lastCuts,
    shots: st.shots,
    hits: st.hits,
    items: st.items,
    blastKills: st.blastKills,
    perfectClears: clear && st.civHits === 0 ? 1 : 0,
    maxCombo: st.maxCombo,
    maxScore: p.score,
  };
}
