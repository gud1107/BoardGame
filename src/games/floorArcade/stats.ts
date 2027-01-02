import type { Snap } from "./net";

/**
 * 한 경기의 상세 기록 (룰북 §10; 합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * wins = 이긴 경기, firsts = 1등 한 라운드, gems = 모은 점수, clean = 한 번도 안 떨어진 라운드, drops = 밀어서 떨어뜨린 사람.
 */
export function floorArcadeStatDetails(state: Pick<Snap, "players" | "history" | "ranks">, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const last = state.history[state.history.length - 1];
  return {
    wins: state.ranks?.[seat] === 1 ? 1 : 0,
    rounds: state.history.length,
    score: p.total,
    maxScore: p.total,
    firsts: st.firsts,
    gems: st.gems,
    maxRaw: st.maxRaw,
    falls: st.falls,
    clean: st.clean,
    shoves: st.shoves,
    drops: st.drops,
    ballHits: st.ballHits,
    arrivals: st.arrivals,
    mashWins: last?.mash && last.rank[seat] === 1 && last.raw[seat] > 0 ? 1 : 0,
  };
}
