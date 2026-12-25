import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { dsView, pendingSeats, picksPerPlayer, type EngineAction, type GameState, type Seat } from "./engine";
import { cardWords, clueFit, clueProblem, wordKey, WORD_FREQUENCY } from "./cards";

/**
 * 꿈결 화첩 bots (rulebook §8) — they act from their own `dsView` only.
 *
 * Teller: for every (hand card, dictionary word) pair, score
 *   weight-of-the-word-on-the-card × closeness of the word's deck frequency to
 *   the level's target frequency, plus Gumbel noise. A word only one card has
 *   is too easy (everyone finds it); a word half the deck has is too hard. Strong
 *   bots aim for words ~8-11 cards share; weak bots say the obvious thing.
 * Decoy: add the hand card(s) that fit the story best, with level noise.
 * Voter: vote for the table card (not mine) that fits the story best, with noise.
 * Swap: a decoy bot (Lv.4+) with nothing that fits, or a teller bot (Lv.6+)
 *   with no good word, trades its worst card while tokens last.
 */

type Rng = () => number;

/** Target deck frequency of the teller's word, index = level − 1. */
export const TELL_TARGET_DF = [1, 1.5, 2.5, 4, 5.5, 7, 8.5, 10, 11, 12];
/** Teller word-choice noise (Gumbel scale), index = level − 1. */
export const TELL_NOISE = [1.1, 0.9, 0.7, 0.55, 0.42, 0.33, 0.26, 0.2, 0.15, 0.1];
/** Decoy card-choice noise (σ), index = level − 1. */
export const PICK_NOISE = [0.9, 0.75, 0.6, 0.48, 0.38, 0.3, 0.24, 0.18, 0.13, 0.09];
/** Vote reading noise (σ), index = level − 1. */
export const VOTE_NOISE = [0.9, 0.75, 0.62, 0.52, 0.44, 0.38, 0.33, 0.28, 0.24, 0.2];
/** Spread of the frequency preference (in natural-log units). */
const DF_SPREAD = 0.55;

const lvIdx = (level: number) => Math.max(0, Math.min(9, Math.round(level) - 1));

function gaussian(rng: Rng): number {
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function gumbel(rng: Rng): number {
  return -Math.log(-Math.log(Math.max(1e-9, Math.min(1 - 1e-9, rng()))));
}

/**
 * Fewer voters → a story must be harder to split them; more voters → easier (√(4 / voters)).
 * 3 players (two voters) get a steeper 2.7: a 2026-12-25 sweep took Lv.10 "all found" from 49% to 39%;
 * going higher stopped helping.
 */
export function headcountFactor(seatCount: number): number {
  if (seatCount === 3) return 2.7;
  return Math.sqrt(4 / Math.max(2, seatCount - 1));
}

/** How close a word's deck frequency is to the level's target (0..1). */
export function frequencyFit(word: string, level: number, seatCount = 5): number {
  const df = WORD_FREQUENCY.get(wordKey(word)) ?? 1;
  const d = Math.log(df) - Math.log(TELL_TARGET_DF[lvIdx(level)] * headcountFactor(seatCount));
  return Math.exp(-(d * d) / (2 * DF_SPREAD * DF_SPREAD));
}

/** The teller's best (card, story) under level noise, plus the raw quality of the best pair (for swapping). */
export function chooseStory(hand: number[], level: number, rng: Rng, seatCount = 5): { card: number; clue: string; quality: number; worst: number } {
  const noise = TELL_NOISE[lvIdx(level)];
  let best: { card: number; clue: string; score: number; quality: number } | null = null;
  const perCard = new Map<number, number>();
  for (const card of hand) {
    for (const { word, weight } of cardWords(card)) {
      if (clueProblem(word)) continue;
      const quality = weight * frequencyFit(word, level, seatCount);
      perCard.set(card, Math.max(perCard.get(card) ?? 0, quality));
      const score = quality + noise * gumbel(rng);
      if (!best || score > best.score) best = { card, clue: word, score, quality };
    }
  }
  const worst = [...perCard.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] ?? hand[0];
  const fallback = hand[0];
  return { card: best?.card ?? fallback, clue: best?.clue ?? cardWords(fallback)[0].word, quality: best ? best.quality : 0, worst };
}

/** The decoy card(s) a bot adds for a story. */
export function chooseDecoys(hand: number[], clue: string, count: number, level: number, rng: Rng): { cards: number[]; bestFit: number; worst: number } {
  const noise = PICK_NOISE[lvIdx(level)];
  const scored = hand.map((card) => {
    const fit = clueFit(card, clue);
    return { card, fit, score: fit + noise * gaussian(rng) };
  });
  const bestFit = Math.max(0, ...scored.map((x) => x.fit));
  const worst = [...scored].sort((a, b) => a.fit - b.fit || a.card - b.card)[0]?.card ?? hand[0];
  const cards = [...scored].sort((a, b) => b.score - a.score).slice(0, count).map((x) => x.card);
  return { cards, bestFit, worst };
}

/** The table card a bot votes for (never one of its own). */
export function chooseVote(table: number[], mine: number[], clue: string, level: number, rng: Rng): number {
  const noise = VOTE_NOISE[lvIdx(level)];
  let best: { card: number; score: number } | null = null;
  for (const card of table) {
    if (mine.includes(card)) continue;
    const score = clueFit(card, clue) + noise * gaussian(rng);
    if (!best || score > best.score) best = { card, score };
  }
  return best?.card ?? table.find((c) => !mine.includes(c)) ?? table[0];
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const v = state.viewer === seat ? state : dsView(state, seat);
  const hand = v.hands[seat] ?? [];
  const swaps = v.swapsLeft[seat] ?? 0;
  if (v.phase === "story") {
    if (hand.length === 0) return null;
    const story = chooseStory(hand, level, rng, v.seatCount);
    if (level >= 6 && swaps > 0 && story.quality < 0.22 && rng() < 0.6) return { type: "SWAP", seat, step: v.step, card: story.worst };
    return { type: "TELL", seat, step: v.step, card: story.card, clue: story.clue };
  }
  if (v.phase === "pick") {
    const k = picksPerPlayer(v.seatCount);
    if (hand.length < k) return null;
    const d = chooseDecoys(hand, v.clue ?? "", k, level, rng);
    if (level >= 4 && swaps > 0 && d.bestFit === 0 && rng() < 0.45) return { type: "SWAP", seat, step: v.step, card: d.worst };
    return { type: "PICK", seat, step: v.step, cards: d.cards };
  }
  if (v.phase === "vote") {
    const mine = v.submissions[seat] ?? [];
    return { type: "VOTE", seat, step: v.step, card: chooseVote(v.table, mine, v.clue ?? "", level, rng) };
  }
  return null;
}
