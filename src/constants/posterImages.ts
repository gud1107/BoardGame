import type { GameId } from "@/games/types";

/**
 * Games with a real in-game capture under `public/posters/<id>.webp`
 * (480×600, captured 2026-10-19 by driving each game with bots in a headless
 * browser). Listed explicitly so a game without one falls straight back to
 * the generated emoji poster instead of a broken image request. The 17 games
 * first left out (opening screen mostly text / a dark role-reveal: 마피아,
 * 아발론, 여관 난투, 텔레파시…) got a still on 2026-10-21 from a mid-game moment
 * of their hover-clip recording (`stillAt` in scripts/poster-videos/
 * highlights.json), so the still and the clip show the same scene. The 38
 * games added after the clip run (everyone-choice … cheat-exam) got a still on
 * 2026-11-29: a bot game on prod screenshotted every ~10s, the best frame
 * cropped 4:5 to the play area (these have no hover clip yet). To refresh
 * a capture, overwrite its file; to add one, drop the file and add the id here.
 */
const POSTER_IDS: ReadonlySet<GameId> = new Set<GameId>([
  "alkkagi",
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
  "cheat-exam",
  "chess",
  "cipher-words",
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
  "domino-chain",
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
  "jogakbo-workshop",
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
  "mine-of-oblivion",
  "mine-of-oblivion-2",
  "mini-golf",
  "morph-hide",
  "myosu-dojo",
  "no-thanks",
  "noon-draw",
  "one-shot",
  "parcel-panic",
  "perudo",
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
  "worm",
]);

export function getPosterImage(gameId: GameId): string | null {
  return POSTER_IDS.has(gameId) ? `/posters/${gameId}.webp` : null;
}

/**
 * Lobby poster cards show each capture dressed as game key art (2026-11-29):
 * `public/posters/art/<id>.webp`, 480×640, baked by
 * `node scripts/poster-art/build.mjs [id]` from the capture above (grade in
 * the game's colors, light burst, lens flare, sparkles, double neon frame).
 * Rebuild a game's art whenever its capture changes. `false` = plain capture.
 * The spotlight banner and the rules explainer always use the plain capture.
 */
export const LOBBY_KEY_ART = true;

export function getPosterKeyArt(gameId: GameId): string | null {
  return LOBBY_KEY_ART && POSTER_IDS.has(gameId) ? `/posters/art/${gameId}.webp` : null;
}
