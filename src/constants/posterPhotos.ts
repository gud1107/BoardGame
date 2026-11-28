import type { GameId } from "@/games/types";

/**
 * Lobby poster-card art source (2026-11-29).
 *
 * - `"photo"`: a free stock photo that fits each game's theme
 *   (`public/posters/photos/<id>.webp`, 480×640). All are CC0 or public
 *   domain, from Wikimedia Commons (`scripts/poster-photos/`); sources are
 *   listed in CREDITS.md. A game without a photo falls back to its capture.
 *   Each photo is baked with a game-poster treatment (`style.mjs`: graded in
 *   the game's thumbnail colors, light burst, sparkles, neon frame with
 *   corner brackets). The frame sits 24px in, so the card's hover zoom must
 *   stay at most ~1.06 or it crops the frame.
 * - `"capture"`: the real in-game captures (`posterImages.ts`) used before.
 *   Switching back is this one word.
 *
 * Only the lobby poster card reads this. The hover highlight clip, the
 * spotlight banner and the rules explainer keep the real in-game capture.
 */
export type LobbyPosterArt = "photo" | "capture";

export const LOBBY_POSTER_ART: LobbyPosterArt = "photo";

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
  return LOBBY_POSTER_ART === "photo" && PHOTO_IDS.has(gameId) ? `/posters/photos/${gameId}.webp` : null;
}
