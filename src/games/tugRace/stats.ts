import { teamOf } from "./data";
import type { TugState } from "./engine";

/**
 * 기록 탭 details (src/lib/stats/details.ts 합치기 규칙: max* 큰 값, min* 작은 값, 나머지 합).
 */
export function tugRaceDetails(s: TugState, seat: number, rank: number): Record<string, number> {
  const st = s.stats[seat];
  const team = teamOf(seat);
  const won = rank === 1 ? 1 : 0;
  const setsWon = s.sets.filter((r) => r.winner === team).length;
  return {
    wins: won,
    sets: s.sets.length,
    setsWon,
    pullOvers: s.sets.filter((r) => r.winner === team && r.pulledOver).length,
    perfect: st.perfect,
    great: st.great,
    good: st.good,
    misses: st.miss + st.idle,
    slips: st.slips,
    heavePerfects: st.heavePerfects,
    twoHands: st.twoHands ?? 0,
    syncs: st.syncs ?? 0,
    force: Math.round(st.force),
    maxCombo: st.maxCombo,
    soloWins: won && s.playerCount === 2 ? 1 : 0,
    cleanWins: won && st.slips === 0 ? 1 : 0,
    sweepWins: won && s.setsOption === 3 && s.sets.every((r) => r.winner === team) ? 1 : 0,
  };
}
