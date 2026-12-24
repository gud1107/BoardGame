import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { DIAL_MAX, freqView, listenRoundsLeft, pendingSeats, type EngineAction, type GameState, type Seat } from "./engine";
import { clueKnowledge, clueProblem, spectrumOf, type Spectrum } from "./spectrums";

/**
 * 마음 주파수 bots (rulebook §8) — they act from their own `freqView` only.
 *
 * DJ: score every lexicon word of the offered cards by distance from the target
 * plus level-scaled Gumbel noise, send the best one. Lv.5+ compare both cards;
 * lower levels stick to the first card.
 *
 * Listener: read the clue through the card's lexicon (exact word → its spot,
 * a word sharing text → that spot with extra wobble, unknown → near the middle
 * with a big wobble), then add level-scaled Gaussian noise. Boost when the clue
 * is known (more often at higher levels), and always once the remaining
 * listening rounds equal the boosts left.
 */

type Rng = () => number;

/** DJ word-choice noise (Gumbel scale in dial steps), index = level − 1. */
export const DJ_NOISE = [16, 12, 9, 7, 5, 3.5, 2.5, 1.6, 1, 0.5];
/** Listener reading noise (σ in dial steps), index = level − 1. */
export const LISTEN_SIGMA = [22, 18, 15, 12.5, 10.5, 9, 7.5, 6.5, 5.5, 4.5];
/** Extra σ when the clue only partly matches a lexicon word / is unknown. */
export const PARTIAL_SIGMA = 9;
export const UNKNOWN_SIGMA = 24;

const lvIdx = (level: number) => Math.max(0, Math.min(9, Math.round(level) - 1));

function gaussian(rng: Rng): number {
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function gumbel(rng: Rng): number {
  return -Math.log(-Math.log(Math.max(1e-9, Math.min(1 - 1e-9, rng()))));
}
const clamp = (x: number) => Math.max(0, Math.min(DIAL_MAX, Math.round(x)));

/** The clue a bot DJ sends: best (card, word) under level noise. */
export function chooseClue(offer: number[], target: number, level: number, rng: Rng): { card: number; clue: string } {
  const noise = DJ_NOISE[lvIdx(level)];
  const cards = level >= 5 ? offer : offer.slice(0, 1);
  let best: { card: number; clue: string; score: number } | null = null;
  for (const id of cards) {
    const card = spectrumOf(id);
    for (const [w, p] of card.words) {
      if (clueProblem(card, w)) continue;
      const score = -Math.abs(p - target) + noise * gumbel(rng);
      if (!best || score > best.score) best = { card: id, clue: w, score };
    }
  }
  const id = best?.card ?? offer[0];
  return { card: id, clue: best?.clue ?? spectrumOf(id).words[0][0] };
}

/** Where a bot believes the clue points, before its own reading noise. */
export function readClue(card: Spectrum, clue: string): { center: number; extraSigma: number; known: boolean } {
  const k = clueKnowledge(card, clue);
  if (k.kind === "exact") return { center: k.pos!, extraSigma: 0, known: true };
  if (k.kind === "partial") return { center: k.pos!, extraSigma: PARTIAL_SIGMA, known: false };
  return { center: 50, extraSigma: UNKNOWN_SIGMA, known: false };
}

export function chooseTune(view: GameState, seat: Seat, level: number, rng: Rng): { pos: number; boost: boolean } {
  const card = spectrumOf(view.card ?? 0);
  const read = readClue(card, view.clue ?? "");
  const sigma = Math.hypot(LISTEN_SIGMA[lvIdx(level)], read.extraSigma);
  const pos = clamp(read.center + sigma * gaussian(rng));
  const left = view.boostsLeft[seat] ?? 0;
  let boost = false;
  if (left > 0) {
    const roundsLeft = listenRoundsLeft(view, seat, view.round);
    if (roundsLeft <= left) boost = true;
    else if (read.known) boost = rng() < (level >= 7 ? 0.55 : level >= 4 ? 0.35 : 0.2);
    else boost = rng() < (level <= 3 ? 0.1 : 0.02);
  }
  return { pos, boost };
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const v = state.viewer === seat ? state : freqView(state, seat);
  if (v.phase === "clue") {
    const { card, clue } = chooseClue(v.offer, v.target, level, rng);
    return { type: "CLUE", seat, stage: state.stage, card, clue };
  }
  if (v.phase === "tune") {
    const { pos, boost } = chooseTune(v, seat, level, rng);
    return { type: "TUNE", seat, stage: state.stage, pos, boost };
  }
  return null;
}
