import type { GameId } from "@/games/types";

/**
 * Player counts at which a game plays best — beyond "it allows N" (2026-12-25).
 *
 * Feeds 🎲 랜덤: a game whose sweet spot includes the chosen group size is
 * drawn more often and gets "👍 2인으로 하면 특히 재밌어요" on the reveal,
 * so e.g. 스플렌더 (2–4인) stands out at 2인 next to party games that merely
 * allow two.
 *
 * Only games adapted from well-known published titles are listed, using the
 * community's usual best-player-count verdicts for the originals (e.g. the
 * BoardGameGeek "best with" polls) as remembered when this was written — not
 * measured here. The hub's own data (`player_match_log.player_count`) is too
 * thin to say yet; revisit with it once monthly plays per game are in the
 * dozens. Edit freely — a wrong entry only nudges the random draw.
 */
export const GAME_SWEET_SPOT: Partial<Record<GameId, readonly number[]>> = {
  splendor: [2, 3],
  century: [2, 3],
  "love-letter": [4],
  "las-vegas": [4, 5],
  perudo: [4, 5, 6],
  "no-thanks": [5],
  coup: [5, 6],
  dalmuti: [6, 7],
  bang: [6, 7],
  avalon: [7, 8],
  mafia: [8, 9, 10],
};

export function sweetSpotHits(gameId: string, range: readonly [number, number] | undefined): boolean {
  if (!range) return false;
  const best = GAME_SWEET_SPOT[gameId as GameId];
  return !!best && best.some((n) => n >= range[0] && n <= range[1]);
}
