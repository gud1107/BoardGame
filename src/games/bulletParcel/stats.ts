import type { MatchState } from "./sim";

/**
 * 한 판의 상세 기록 (룰북 §11; 합치기 규칙: `max*`는 큰 값, 나머지는 더함).
 * wins = 1등, soloRuns = 혼자 버티기 판, maxSurviveSec = 한 판 최장 생존,
 * sent = 발송, starsSent = 보낸 ⭐, containers = 🚛 컨테이너, offsets/offsetStars = 반송(상쇄),
 * kos = 내 택배로 탈락시킴, hits = 맞음, grazes = 스침, picks = 주운 ⭐, bubbles = 🫧 뽁뽁이, gusts = 👻 유령 돌풍, gustHits = 내 돌풍이 맞힘,
 * received = 받은 택배, noHitWins = 한 번도 안 맞고 1등.
 */
export function bulletParcelStatDetails(state: MatchState, seat: number): Record<string, number> {
  const p = state.players[seat];
  if (!p) return {};
  const st = p.stats;
  const solo = state.seatCount === 1;
  const win = !solo && state.ranks?.[seat] === 1 ? 1 : 0;
  const sec = Math.round(st.survivedMs / 1000);
  return {
    wins: win,
    soloRuns: solo ? 1 : 0,
    maxSurviveSec: sec,
    maxSoloSec: solo ? sec : 0,
    sent: st.sent,
    starsSent: st.starsSent,
    containers: st.containers,
    offsets: st.offsets,
    offsetStars: st.offsetStars,
    kos: st.kos,
    hits: st.hits,
    grazes: st.grazes,
    picks: st.picks,
    bubbles: st.bubbles,
    gusts: st.gusts,
    gustHits: st.gustHits,
    received: st.received,
    noHitWins: win && st.hits === 0 ? 1 : 0,
  };
}
