import { starsFor, type MatchState } from "./sim";

/**
 * 한 판의 상세 기록 (합치기 규칙: `max*`·`best*`는 큰 값, 나머지는 더함).
 * serves/serveValue/tips = 서빙·매출·팁, chops = 🔪 손질, washes = 🧽 설거지, cooks = 조리 시작, plated = 담기,
 * extinguished = 🧯 불 끄기, goals = 🎯 던져 넣기, throws, catches, catChases = 🐈 쫓기, dashes, trashed,
 * bestStreak = 연속 서빙, teamScore/maxTeamScore = 팀 매출, stars/maxStars/threeStars = ★,
 * coopClears = ★1 이상 영업, wins = ★1 이상(협동은 모두 함께 승리), angry/fires = 그 판의 화난 손님·불.
 */
export function pochaPanicStatDetails(state: MatchState, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const stars = starsFor(state);
  return {
    score: Math.round(state.score),
    serves: st.serves,
    serveValue: st.serveValue,
    tips: st.tips,
    chops: st.chops,
    washes: st.washes,
    cooks: st.cooks,
    plated: st.plated,
    extinguished: st.extinguished,
    goals: st.goals,
    throws: st.throws,
    catches: st.catches,
    catChases: st.catChases,
    dashes: st.dashes,
    trashed: st.trashed,
    bestStreak: st.bestStreak,
    teamScore: Math.round(state.score),
    maxTeamScore: Math.round(state.score),
    stars,
    maxStars: stars,
    threeStars: stars >= 3 ? 1 : 0,
    coopClears: stars >= 1 ? 1 : 0,
    wins: stars >= 1 ? 1 : 0,
    angry: state.angry,
    fires: state.fires,
  };
}
