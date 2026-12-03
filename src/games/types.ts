/**
 * Core contracts for the game catalog. Every board game in this project —
 * whether fully implemented or just listed as "coming soon" — is described
 * by a `GameMeta` entry in the registry. This is what lets the dashboard
 * scale from 1 game to 100 without touching UI code.
 */

export type GameId = string;

export type GameCategory =
  | "card"
  | "party"
  | "strategy"
  | "worker-placement"
  | "deduction"
  | "family";

/**
 * "Feel" genres shown on the dashboard for browsing — a separate axis from
 * `GameCategory` above (which is closer to "game format"/structure and isn't
 * actually surfaced in the UI). The FIRST entry decides which lobby section a
 * game sits in; an optional second one only widens the genre filter. See
 * `src/games/genres.ts` for the label/emoji/accent shown for each value.
 *
 * 2026-12-03: replaced strategy/bluffing/luck/party/family with "mood"
 * genres — "party" had swallowed 46 of 100 games, and luck/family said
 * nothing about how a game feels to play.
 */
export type GameGenre = "brain" | "mind" | "action" | "party" | "mystery" | "coop";

/**
 * Groups a handful of games into a named, cross-catalog collection shown as
 * its own featured row on the dashboard (e.g. games that all appeared in
 * Netflix's <데스게임> show) — independent of both `category` and `genres`.
 * See `src/games/collections.ts` for the label/description per id.
 */
export type GameCollectionId = "netflix-death-game";

export interface PlayerRange {
  min: number;
  max: number;
}

export interface PlayTime {
  minMinutes: number;
  maxMinutes: number;
}

/**
 * The ranking a finished game produced for one participant, used to feed
 * the betting ledger. `rank` is 1-based (1 = winner).
 */
export interface GameRankingEntry {
  playerId: string;
  rank: number;
}

/**
 * How the player on *this* device finished — feeds the personal stats
 * (`src/lib/stats/`). Absent when the game can't tell which seat is "me"
 * (hot-seat/local modes), in which case nothing is recorded.
 */
export interface GameSelfResult {
  rank: number;
  playerCount: number;
  /** A takeover bot played this seat at the end — not counted as the owner's result. */
  botPlayed: boolean;
  /** Another seat was a lobby bot or a takeover bot — the public ranking can filter these games out. */
  withBots: boolean;
  /** Highest lobby-bot level (1..10) at the table; null when there was none. */
  botLevel: number | null;
  /** Game-specific numbers; `max*` keys keep the best, others are summed (src/lib/stats/details.ts). */
  details?: Record<string, number>;
}

export interface GameCompletionResult {
  rankings: GameRankingEntry[];
  finishedAt: string;
  self?: GameSelfResult;
}

/**
 * Static metadata shown on the dashboard card + detail page.
 */
export interface GameMeta {
  id: GameId;
  name: string;
  nameEn?: string;
  description: string;
  players: PlayerRange;
  playTime: PlayTime;
  category: GameCategory;
  /**
   * Thumbnail shown on the dashboard card + detail page header. `emoji` +
   * `gradient` are always present and drive a generated (no external asset)
   * card visual for every "준비중" placeholder title — this is what lets the
   * catalog scale to dozens of not-yet-built games without needing box art
   * for each one. `image` is an optional real box-cover photo (see
   * `public/games/`) that, when present, takes over the card visual instead
   * (see `GameThumbnail.tsx`); `emoji`/`gradient` still stay filled in as
   * the fallback for any spot that can't render an `<img>` (or if the photo
   * fails to load).
   */
  thumbnail: {
    emoji: string;
    gradient: [string, string];
    /** Path under `public/`, e.g. `/games/coup.webp` or `/assets/games/perudo/board.jpg`. */
    image?: string;
  };
  tags?: string[];
  /**
   * "Feel" genres for dashboard browsing (see `GameGenre` above). Optional —
   * the older placeholder entries predate this field and just don't show up
   * in any genre section, which is fine (they still show in the flat "전체"
   * grid via search/player-count filters).
   */
  genres?: GameGenre[];
  /**
   * Named cross-catalog collection this game belongs to (see
   * `GameCollectionId` above), e.g. the Netflix <데스게임> series. Optional.
   */
  collectionId?: GameCollectionId;
  /**
   * Whether this game has a real, playable implementation registered in
   * `playableGames` below. Everything else renders as "준비중" (coming soon)
   * on the dashboard — this is how we demonstrate the catalog scaling to
   * dozens of titles without needing dozens of finished engines.
   */
  playable: boolean;
  /**
   * Left out of the 보드게임허브 lobby grid (and its counts) while the entry
   * stays in the registry — e.g. a 준비중 placeholder whose game already
   * shipped under another entry. The admin game list still shows it.
   */
  hiddenFromLobby?: boolean;
  /**
   * Whether the game engine can automatically compute a final ranking
   * (e.g. a clear winner/loser) to feed the betting system. If false, the
   * player must enter final standings manually after playing.
   */
  supportsAutoRanking: boolean;
  /**
   * True for games that run as an online room (each participant on their
   * own device, synced via Supabase Realtime) instead of local pass-and-play.
   * When true, `/games/[gameId]` skips its own participant-selection step —
   * the game component runs its own room create/join lobby and determines
   * participant identity itself.
   */
  onlineMultiplayer?: boolean;
  /**
   * True for games that show the floating in-game chat drawer + system
   * action log (see `src/components/chat/ChatDrawer.tsx`). Piloted on just
   * Perudo and Dalmuti — a game's room chat piggybacks on its existing
   * Supabase Realtime room channel rather than opening a second one, so this
   * flag only makes sense alongside `onlineMultiplayer: true`.
   */
  chatEnabled?: boolean;
  /**
   * True for games that offer the cross-device room-linked betting ledger
   * (see `src/games/shared/betting/roomBetting.ts`) — every seat in the room
   * auto-participates, deltas settle over the room's existing Realtime
   * channel on each game's end, and the host can merge/unmerge seats that
   * reconnected under a different nickname. Piloted on the same six games as
   * `botTakeover.ts` (dalmuti/lasVegas/grid-poker/malDalliJa/no-thanks/
   * destinyWar39) — see HANDOFF.md for the session that added this.
   */
  bettingRoomLinked?: boolean;
}

/**
 * Contract every playable game's React entry component must satisfy.
 * `participantIds`/`participantNames` are the subset of the active betting
 * roster (or ad-hoc local players) assigned to this play session.
 */
export interface PlayableGameProps {
  participants: { id: string; name: string }[];
  onComplete: (result: GameCompletionResult) => void;
}
