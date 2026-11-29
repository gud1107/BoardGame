import type { GameId } from "@/games/types";

/**
 * Lobby poster-card art priority.
 *
 * - `"capture"` (default since the evening of 2026-11-29): the real in-game
 *   capture (`posterImages.ts`) wins. Players found the stock photos did not
 *   look like the games, so every game got a capture; a themed photo is only
 *   the fallback for a game with no capture yet, then the emoji poster.
 * - `"photo"`: the themed stock photo wins, the capture is the fallback (the
 *   look of the afternoon of 2026-11-29). Switching back is this one word.
 *
 * The photos (`public/posters/photos/<id>.webp`, 480×640) are CC0 or public
 * domain, from Wikimedia Commons (`scripts/poster-photos/`); sources are
 * listed in CREDITS.md. Each is baked with a game-poster treatment
 * (`style.mjs`: graded in the game's thumbnail colors, light burst,
 * sparkles, neon frame with corner brackets). The frame sits 24px in, so the
 * card's hover zoom for a photo must stay at most ~1.06 or it crops the frame.
 *
 * Only the lobby poster card reads this. The hover highlight clip, the
 * spotlight banner and the rules explainer always use the capture.
 */
export type LobbyPosterArt = "photo" | "capture";

export const LOBBY_POSTER_ART: LobbyPosterArt = "capture";

const PHOTO_IDS: ReadonlySet<GameId> = new Set<GameId>([
  "avalon",
  "bang",
  "beat-mayhem",
  "billiards-party",
  "bluff-roulette",
  "bowling-mayhem",
  "bumper-arena",
  "cargo-stack",
  "cctv-alibi",
  "century",
  "chess",
  "city-chase",
  "cloud-squadron",
  "coup",
  "coyote",
  "crab-survival",
  "crown-thief",
  "crumble-climb",
  "curling",
  "dalmuti",
  "destiny-war-39",
  "doodle-phone",
  "era-march",
  "everyone-choice",
  "finders-keepers",
  "five-cucumbers",
  "for-sale",
  "god-life-planner",
  "great-legacy",
  "grid-poker",
  "hanamikoji",
  "hide-and-seek",
  "hill-of-truth",
  "hundred-tales",
  "hungry-shark",
  "hush-night",
  "hushed-ward",
  "ink-duel",
  "island-pioneers",
  "lantern-keepers",
  "las-vegas",
  "liar-game",
  "life-skit",
  "lightning-pair",
  "lost-cities",
  "lotr-duel",
  "love-letter",
  "love-wins-all",
  "mafia",
  "magic-shop",
  "mal-dalli-ja",
  "mannequin-mall",
  "memory-feast",
  "merge-defense",
  "mine-of-oblivion-2",
  "mini-golf",
  "morph-hide",
  "myosu-dojo",
  "no-thanks",
  "noon-draw",
  "parcel-panic",
  "pet-guard",
  "pieces-of-language",
  "play-dead",
  "possession-night",
  "prism-five",
  "qplay",
  "rat-a-tat-cat",
  "rope-climbers",
  "show-me-the-coin",
  "snowball-fort",
  "splendor",
  "splendor-duel",
  "spot-difference",
  "star-rummy",
  "strange-corridor",
  "summoners-rift",
  "tagger-among-us",
  "tavern-brawl",
  "telepathy",
  "thin-ice-party",
  "three-day-resolve",
  "time-loop-heist",
  "toy-room-race",
  "wobble-tower",
  "word-tower",
]);

export function getPosterPhoto(gameId: GameId): string | null {
  return PHOTO_IDS.has(gameId) ? `/posters/photos/${gameId}.webp` : null;
}

/** The card's art: capture and photo in `LOBBY_POSTER_ART` order, or null (emoji poster). */
export function pickPosterArt(capture: string | null, photo: string | null): string | null {
  return LOBBY_POSTER_ART === "photo" ? (photo ?? capture) : (capture ?? photo);
}
