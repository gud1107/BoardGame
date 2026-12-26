import { computeRankings, type GameState, type Seat } from "./engine";
import { profileOf } from "./profile";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태에서만 부른다(신념이 공개된 뒤라야 계산할 수 있다). `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function veilStats(view: GameState, seat: Seat): Record<string, number> {
  const row = computeRankings(view).find((r) => r.seat === seat);
  const won = row?.rank === 1 ? 1 : 0;
  const p = profileOf(view, seat);
  const lives = view.history.map((g) => g.born[seat]);
  return {
    gamesWon: won,
    maxScore: row?.total ?? 0,
    creedPoints: row?.creed ?? 0,
    creedVotes: p.creedYes,
    selfVotes: p.selfYes,
    conscience: p.selfNo,
    steadfast: p.votes > 0 && p.creedYes > 0 && p.creedNo === 0 ? 1 : 0,
    shouts: view.history.filter((g) => g.ballots[seat].loud !== -1).length,
    revolts: view.history.filter((g) => g.society.revolt).length,
    richLives: lives.filter((c) => c === 0).length,
    sickLives: lives.filter((c) => c === 4).length,
    lawsPassed: view.history.reduce((a, g) => a + g.ballots[seat].sides.filter((side, i) => side === 1 && g.passed[i]).length, 0),
    neverRichWin: won && !lives.includes(0) ? 1 : 0,
    [`wins_${view.seatCount}p`]: won,
  };
}
