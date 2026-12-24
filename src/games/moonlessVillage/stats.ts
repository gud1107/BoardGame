import { tallyOf } from "@/games/shared/statTally";
import { ROLES } from "./roles";
import { teamOfSeat, type GameState, type Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태(보기 = 전체)에서만 부른다. 진행자 좌석은 기록하지 않는다(빈 객체).
 */
export function moonlessVillageStats(view: GameState, seat: Seat): Record<string, number> {
  if (seat === view.stSeat) return {};
  const t = tallyOf(view.tally, seat);
  const team = teamOfSeat(view, seat);
  const role = view.players[seat]?.role;
  const won = team !== null && team === view.winner ? 1 : 0;
  return {
    gamesWon: won,
    wonGood: t.wonGood ?? 0,
    wonEvil: t.wonEvil ?? 0,
    wonDemon: t.wonDemon ?? 0,
    playedGood: t.playedGood ?? 0,
    playedEvil: t.playedEvil ?? 0,
    survived: t.survived ?? 0,
    goodVotes: t.goodVotes ?? 0,
    badVotes: t.badVotes ?? 0,
    evilExecuted: t.evilExecuted ?? 0,
    nominations: t.nominations ?? 0,
    claims: t.claims ?? 0,
    kills: t.kills ?? 0,
    hunterHits: t.hunterHits ?? 0,
    chiefWin: won && view.endReason === "chief" ? 1 : 0,
    ...(role && ROLES[role].kind === "demon" ? { playedDemon: 1 } : {}),
    [`wins_${view.seatCount - (view.stSeat >= 0 ? 1 : 0)}p`]: won,
  };
}
