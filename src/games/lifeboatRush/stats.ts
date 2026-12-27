import type { MatchState } from "./sim";

/**
 * 한 판의 상세 기록 (룰북 §12; 합치기 규칙: `max*`·`best*`는 큰 값, 나머지는 더함).
 * survived = 살아남은 라운드, fails = 못 탄 라운드, rounds = 참가 라운드, wins = 1등,
 * survivalWins/livesWins/scoreWins = 모드별 1등, finals = 결승(둘만 남음) 진출, locks = 내 보트가 잠김,
 * lastIn = 마지막으로 타서 잠금("막차"), clutch = 판정 1.5초 전 안에 타서 생존, pushes/pushHits = 밀치기/맞힘,
 * kickOuts = 밀어서 보트 밖으로 내보냄, shoved = 밀쳐짐,
 * punches/punchHits = 👊 공격/맞힘, downs = 눕힘, knocked = 내가 넘어짐, heals = 🩹 붕대, danceSec = 흥 ⭐(초), leaks = 구멍 난 보트에 탔다 들킴,
 * bets/betWins = 🐦 유령 갈매기 예측/적중, maxSurvived = 한 판 최다 생존 라운드, perfect = 한 번도 안 놓치고 끝까지.
 */
export function lifeboatRushStatDetails(state: MatchState, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const win = state.ranks?.[seat] === 1 ? 1 : 0;
  const mode = state.options.mode;
  return {
    survived: st.survived,
    maxSurvived: st.survived,
    fails: st.fails,
    rounds: st.rounds,
    wins: win,
    survivalWins: mode === "survival" ? win : 0,
    livesWins: mode === "lives" ? win : 0,
    scoreWins: mode === "score" ? win : 0,
    finals: st.finals,
    locks: st.locks,
    lastIn: st.lastIn,
    clutch: st.clutch,
    pushes: st.pushes,
    pushHits: st.pushHits,
    kickOuts: st.kickOuts,
    shoved: st.shoved,
    punches: st.punches,
    punchHits: st.punchHits,
    downs: st.downs,
    knocked: st.knocked,
    heals: st.heals,
    danceSec: Math.round(st.danceMs / 1000),
    leaks: st.leaks,
    bets: st.bets,
    betWins: st.betWins,
    perfect: st.fails === 0 && st.rounds >= 3 ? 1 : 0,
  };
}
