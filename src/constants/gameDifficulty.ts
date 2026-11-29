/**
 * Editorial "체감 난이도" (1~5 star) rating for the desktop dashboard's
 * enlarged game showcase cards (see `GameShowcaseCard.tsx`).
 *
 * `GameMeta` (src/games/types.ts) has no difficulty field at all — this is
 * NOT derived from any real gameplay data or player stats, it's a one-time
 * hand-assigned judgment call per game (rules complexity / decision depth),
 * added because the 2026-09-12 desktop grid-overhaul request explicitly
 * asked for a difficulty badge and confirmed (AskUserQuestion) that
 * inventing this rating is acceptable here — unlike e.g. `LobbyProfileCard`
 * (since removed) which deliberately did NOT invent a win-rate/rating field
 * because no such data exists anywhere in the app.
 *
 * Only covers the 28 `playable: true` games; a "준비중" game has no rating
 * (nothing to judge yet) — `getGameDifficulty` returns `null` for any id
 * not listed here rather than a fabricated default.
 */
export const GAME_DIFFICULTY: Record<string, 1 | 2 | 3 | 4 | 5> = {
  "hanamikoji": 2,
  "splendor": 2,
  "splendor-duel": 3,
  "lotr-duel": 4,
  "city-chase": 2,
  "telepathy": 1,
  "prism-five": 2,
  "one-shot": 2,
  "myosu-dojo": 3,
  "play-dead": 2,
  "star-rummy": 2,
  "hide-and-seek": 2,
  "time-loop-heist": 3,
  "life-skit": 1,
  "cctv-alibi": 3,
  "cheat-exam": 2,
  "anchor-drop": 2,
  "tagger-among-us": 2,
  "fog-manor": 3,
  "lantern-keepers": 2,
  "morph-hide": 2,
  "liar-game": 1,
  qplay: 1,
  "word-tower": 1,
  "wobble-tower": 1,
  chess: 4,
  curling: 2,
  "rope-climbers": 2,
  "beat-mayhem": 2,
  "billiards-party": 2,
  "domino-chain": 3,
  "snowball-fort": 2,
  "crown-thief": 1,
  "toy-room-race": 2,
  "parcel-panic": 2,
  "finders-keepers": 2,
  "thin-ice-party": 2,
  "crumble-climb": 2,
  "noon-draw": 1,
  "trick-shot": 1,
  "color-recall": 1,
  "everyone-choice": 1,
  "pet-guard": 2,
  "three-day-resolve": 2,
  "magic-shop": 3,
  "lightning-pair": 1,
  "cloud-squadron": 2,
  "mannequin-mall": 2,
  "possession-night": 3,
  "hushed-ward": 2,
  alkkagi: 1,
  "bowling-mayhem": 2,
  "island-pioneers": 2,
  "mini-golf": 2,
  "cargo-stack": 2,
  "hush-night": 2,
  "strange-corridor": 1,
  "hundred-tales": 1,
  "bumper-arena": 2,
  "god-life-planner": 3,
  "tavern-brawl": 3,
  "bluff-roulette": 2,
  "merge-defense": 1,
  "ink-duel": 2,
  "doodle-phone": 1,
  "avalon": 3,
  "bang": 3,
  "grid-poker": 3,
  "no-thanks": 1,
  "perudo": 2,
  "century": 3,
  "spot-difference": 1,
  "five-cucumbers": 2,
  "las-vegas": 2,
  "dalmuti": 2,
  "summoners-rift": 4,
  "coyote": 2,
  "love-letter": 1,
  "for-sale": 2,
  "mal-dalli-ja": 1,
  "pieces-of-language": 2,
  "coup": 2,
  "destiny-war-39": 4,
  "show-me-the-coin": 3,
  "love-wins-all": 3,
  "worm": 2,
  "lost-cities": 3,
  "rat-a-tat-cat": 2,
  "mine-of-oblivion": 3,
  "mine-of-oblivion-2": 4,
  "hill-of-truth": 3,
};

export function getGameDifficulty(gameId: string): 1 | 2 | 3 | 4 | 5 | null {
  return GAME_DIFFICULTY[gameId] ?? null;
}
