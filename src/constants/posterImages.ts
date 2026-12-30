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
  "alchemy-workshop",
  "alkkagi",
  "alley-map",
  "anchor-drop",
  "avalon",
  "bang",
  "beat-mayhem",
  "billiards-party",
  "blindfold-band",
  "bluff-roulette",
  "bomb-range",
  "bowling-mayhem",
  "bullet-parcel",
  "bumper-arena",
  "camel-derby",
  "cargo-stack",
  "cctv-alibi",
  "century",
  "cheat-exam",
  "chess",
  "cipher-words",
  "city-chase",
  "cloud-squadron",
  "color-recall",
  "coup",
  "coyote",
  "crab-survival",
  "crown-thief",
  "crumble-climb",
  "curling",
  "dalmuti",
  "destiny-war-39",
  "diamond-duel",
  "dice-city",
  "dokkaebi-cave",
  "domino-chain",
  "doodle-phone",
  "dream-sketchbook",
  "era-march",
  "everyone-choice",
  "finders-keepers",
  "firefly-garden",
  "five-cucumbers",
  "fog-manor",
  "for-sale",
  "fruit-bell",
  "god-life-planner",
  "great-legacy",
  "grid-poker",
  "hanamikoji",
  "hanyang-walls",
  "herbal-brew",
  "hide-and-seek",
  "hill-of-truth",
  "horror-elevator",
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
  "lifeboat-rush",
  "lightning-pair",
  "lost-cities",
  "lotr-duel",
  "love-letter",
  "love-wins-all",
  "lunchbox-shop",
  "mafia",
  "magic-shop",
  "mal-dalli-ja",
  "mannequin-mall",
  "memory-feast",
  "merge-defense",
  "midnight-trick",
  "mind-frequency",
  "mine-of-oblivion",
  "mine-of-oblivion-2",
  "mini-golf",
  "moonless-village",
  "morph-hide",
  "myosu-dojo",
  "no-thanks",
  "noon-draw",
  "omok",
  "one-card",
  "one-letter-off",
  "one-shot",
  "parcel-panic",
  "peddler-road",
  "perudo",
  "pet-guard",
  "pieces-of-language",
  "ball-storm",
  "hanpan-fight",
  "claw-catch",
  "muk-escape",
  "pin-panic",
  "play-dead",
  "pocha-panic",
  "possession-night",
  "prism-five",
  "pyramid-stack",
  "qplay",
  "rat-a-tat-cat",
  "robo-vacuum",
  "rope-climbers",
  "rope-untangle",
  "santorini",
  "seal-breakers",
  "shadow-sculptor",
  "show-me-the-coin",
  "snowball-fort",
  "splendor",
  "splendor-duel",
  "split-clue-escape",
  "spot-difference",
  "star-rummy",
  "strange-corridor",
  "summoners-rift",
  "tagger-among-us",
  "tavern-brawl",
  "telepathy",
  "thin-ice-party",
  "three-day-resolve",
  "tiger-pass",
  "time-loop-heist",
  "torch-expedition",
  "toy-room-race",
  "trick-shot",
  "tug-race",
  "veil-of-ignorance",
  "windup-pretend",
  "wobble-tower",
  "word-tower",
  "worm",
  "yut-party",
  "zodiac-clap",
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
