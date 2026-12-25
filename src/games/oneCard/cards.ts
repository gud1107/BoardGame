/**
 * 원카드 — a standard 52-card deck plus two jokers.
 *
 * Card id 0..53: suit = floor(id / 13) (0 ♠, 1 ♥, 2 ♦, 3 ♣), rank = id % 13 + 1
 * (1 = A … 11 = J, 12 = Q, 13 = K). 52 = 흑백 조커, 53 = 컬러 조커.
 * -1 is a face-down card in a view.
 *
 * Suits are told apart by their shape (♠♥♦♣), never by color alone.
 */

export const SPADE = 0;
export const BLACK_JOKER = 52;
export const COLOR_JOKER = 53;
export const HIDDEN = -1;

export const SUIT_SYMBOLS = ["♠", "♥", "♦", "♣"] as const;
export const SUIT_NAMES = ["스페이드", "하트", "다이아", "클로버"] as const;
/** text color per suit on a white card face */
export const SUIT_COLORS = ["#0f172a", "#dc2626", "#dc2626", "#0f172a"] as const;

export const isJoker = (c: number) => c >= BLACK_JOKER;
export const suitOf = (c: number) => (c >= BLACK_JOKER || c < 0 ? -1 : Math.floor(c / 13));
export const rankOf = (c: number) => (c >= BLACK_JOKER || c < 0 ? 0 : (c % 13) + 1);
export const cardOf = (suit: number, rank: number) => suit * 13 + rank - 1;
export const isRed = (c: number) => c === COLOR_JOKER || suitOf(c) === 1 || suitOf(c) === 2;

export function rankLabel(r: number): string {
  if (r === 1) return "A";
  if (r === 11) return "J";
  if (r === 12) return "Q";
  if (r === 13) return "K";
  return String(r);
}

/** "♠A", "♥10", "흑백 조커" */
export function cardLabel(c: number): string {
  if (c === BLACK_JOKER) return "흑백 조커";
  if (c === COLOR_JOKER) return "컬러 조커";
  if (c < 0) return "엎어 둔 카드";
  return `${SUIT_SYMBOLS[suitOf(c)]}${rankLabel(rankOf(c))}`;
}

/** Attack strength: 2 → 2장, A → 3장, ♠A → 5장, 흑백 조커 → 5장, 컬러 조커 → 7장, others 0. */
export function attackPower(c: number): number {
  if (c === COLOR_JOKER) return 7;
  if (c === BLACK_JOKER) return 5;
  const r = rankOf(c);
  if (r === 1) return suitOf(c) === SPADE ? 5 : 3;
  if (r === 2) return 2;
  return 0;
}

export type CardRole = "attack" | "skip" | "reverse" | "again" | "change" | "block" | "normal";

/** What the card does when played normally (3 only blocks while a 2 attack is pending). */
export function roleOf(c: number): CardRole {
  if (attackPower(c) > 0) return "attack";
  const r = rankOf(c);
  if (r === 11) return "skip";
  if (r === 12) return "reverse";
  if (r === 13) return "again";
  if (r === 7) return "change";
  if (r === 3) return "block";
  return "normal";
}

/** Hand order: by suit (♠♥♦♣), then rank A..K; jokers last. */
export function sortHand(cards: number[]): number[] {
  return [...cards].sort((a, b) => a - b);
}

/** All card ids in a game (jokers optional). */
export function fullDeck(jokers: boolean): number[] {
  const out = Array.from({ length: 52 }, (_, i) => i);
  if (jokers) out.push(BLACK_JOKER, COLOR_JOKER);
  return out;
}
