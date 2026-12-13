import type { MatchState } from "./sim";

/**
 * 한 판의 상세 기록 (룰북 §11; 합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * soloRuns = 혼자 기록 도전 판 수, maxSoloSec = 혼자 기록 도전 최고 기록(초, 공개 랭킹),
 * partyGames = 파티 판 수, rounds = 파티 라운드 수, roundWins = 라운드 1등, podiums = 3등 안,
 * hits = 공에 맞아 쓰러짐, close = 아슬아슬하게 스친 공, hurdles = 점프로 넘은 공, jumps, dashes,
 * items = 주운 아이템, stars = ⭐, blocks = 🛡️로 막은 공, rolls = 😈 볼러로 굴린 공, bowlHits = 그 공에 쓰러진 사람,
 * pushKos = 대시로 민 사람이 공에 맞음, surviveSec = 버틴 시간 합, maxSurviveSec = 한 라운드 최장, maxScore = 파티 한 판 점수,
 * maxClose = 한 판 아슬아슬 최다.
 */
export function pinPanicStatDetails(state: MatchState, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const solo = state.options.mode === "solo";
  const out: Record<string, number> = {
    hits: st.hits,
    close: st.close,
    hurdles: st.hurdles,
    jumps: st.jumps,
    dashes: st.dashes,
    items: st.items,
    blocks: st.blocks,
    surviveSec: Math.round(st.surviveMs / 1000),
    maxSurviveSec: Math.round(st.bestSurviveMs / 1000),
    maxClose: st.close,
  };
  if (solo) {
    out.soloRuns = 1;
    out.maxSoloSec = Math.floor(st.bestSurviveMs / 1000);
  } else {
    out.partyGames = 1;
    out.rounds = state.history.length;
    out.roundWins = st.roundWins;
    out.podiums = st.podiums;
    out.stars = st.stars;
    out.rolls = st.rolls;
    out.bowlHits = st.bowlHits;
    out.pushKos = st.pushKos;
    out.maxScore = p.score;
  }
  return out;
}
