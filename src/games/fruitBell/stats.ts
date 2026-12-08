import { held, type BellState } from "./engine";

/**
 * 기록 탭 details (src/lib/stats/details.ts 합치기 규칙: max* 큰 값, min* 작은 값, 나머지 합).
 * minRt는 맞게 친 적이 있을 때만 넣는다 (0을 넣으면 최솟값이 0으로 굳는다).
 */
export function fruitBellDetails(s: BellState, seat: number, rank: number): Record<string, number> {
  const st = s.stats[seat];
  const out: Record<string, number> = {
    wins: rank === 1 ? 1 : 0,
    [s.mode === "monkey" ? "monkeyModeWins" : "classicWins"]: rank === 1 ? 1 : 0,
    rings: st.rings,
    wrongs: st.wrongs,
    close: st.close,
    flips: st.flips,
    cardsWon: st.cardsWon,
    given: st.given,
    rtSum: st.rtSum,
    swift: st.swift,
    monkeys: st.monkeys,
    cleanWins: rank === 1 && st.wrongs === 0 ? 1 : 0,
    survived: s.outOrder.includes(seat) ? 0 : 1,
    maxBigWin: st.bigWin,
    maxHeld: st.maxHeld,
    maxRings: st.rings,
    finalCards: held(s, seat),
  };
  if (st.minRt > 0) out.minRt = st.minRt;
  return out;
}
