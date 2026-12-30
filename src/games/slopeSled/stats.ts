import type { MatchState } from "./sim";

/**
 * 한 판의 상세 기록 (룰북 §11; 합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * maxEndless = 끝없는 비탈 최고 m(공개 랭킹), arrived = 산장 도착, kos = 밀쳐서 넘어뜨리거나 빠뜨린 수, ballHits = 눈덩이로 맞힌 수.
 */
export function slopeSledStatDetails(state: MatchState, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const out: Record<string, number> = {
    meters: st.dist,
    crashes: st.crashes,
    falls: st.falls,
    near: st.near,
    snacks: st.snacks,
    tricks: st.tricks,
    smash: st.smash,
    maxKmh: Math.round(st.top * 3.6),
  };
  if (state.options.mode === "endless") {
    out.endlessRuns = 1;
    out.maxEndless = st.dist;
  } else {
    out.meters = state.history.reduce((a, h) => a + (h.dist[seat] ?? 0), 0);
    out.partyGames = 1;
    out.arrived = st.arrived;
    out.roundWins = st.roundWins;
    out.shoves = st.shoves;
    out.airShoves = st.airShoves;
    out.kos = st.kos;
    out.ballHits = st.balls;
  }
  return out;
}
