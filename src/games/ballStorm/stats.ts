import type { MatchState } from "./sim";

/**
 * 한 판의 상세 기록 (룰북 §10; 합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * soloRuns = 혼자 기록 도전 판 수, maxSoloSec = 최고 기록(초, 공개 랭킹), partyGames · rounds = 파티 판·라운드 수,
 * roundWins = 라운드 1등, podiums = 3등 안, hits = 맞은 횟수, close = 아슬아슬, hurdles = 점프로 넘은 공,
 * tools = 도구 사용, returns = 튕겨 낸 공, kos = 튕겨 낸 공으로 맞힌 사람, shots · shotHits = 관중 대포,
 * coins = 주운 코인, crates = 연 상자, surviveSec = 버틴 시간 합, maxSurviveSec = 한 라운드 최장, maxScore = 파티 한 판 점수.
 */
export function ballStormStatDetails(state: MatchState, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const out: Record<string, number> = {
    hits: st.hits,
    close: st.close,
    hurdles: st.hurdles,
    jumps: st.jumps,
    rolls: st.rolls,
    tools: st.tools,
    returns: st.returns,
    coins: st.coins,
    crates: st.crates,
    surviveSec: Math.round(st.surviveMs / 1000),
    maxSurviveSec: Math.floor(st.bestSurviveMs / 1000),
  };
  if (state.options.mode === "solo") {
    out.soloRuns = 1;
    out.maxSoloSec = Math.floor(st.bestSurviveMs / 1000);
  } else {
    out.partyGames = 1;
    out.rounds = state.history.length;
    out.roundWins = st.roundWins;
    out.podiums = st.podiums;
    out.kos = st.kos;
    out.shots = st.shots;
    out.shotHits = st.shotHits;
    out.maxScore = p.score;
  }
  return out;
}
