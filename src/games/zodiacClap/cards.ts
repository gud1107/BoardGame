/**
 * 짝짝짝 십이지 — the twelve zodiac animals that stand for the numbers 1..12.
 * The number is always printed big on the card; the animal and its color are
 * extras, so nothing depends on telling colors apart.
 */
export interface Zodiac {
  n: number;
  emoji: string;
  name: string;
  /** card face color (dark theme friendly) */
  color: string;
}

export const ZODIAC: readonly Zodiac[] = [
  { n: 1, emoji: "🐭", name: "쥐", color: "#94a3b8" },
  { n: 2, emoji: "🐮", name: "소", color: "#a16207" },
  { n: 3, emoji: "🐯", name: "호랑이", color: "#ea580c" },
  { n: 4, emoji: "🐰", name: "토끼", color: "#f472b6" },
  { n: 5, emoji: "🐲", name: "용", color: "#16a34a" },
  { n: 6, emoji: "🐍", name: "뱀", color: "#65a30d" },
  { n: 7, emoji: "🐴", name: "말", color: "#b45309" },
  { n: 8, emoji: "🐑", name: "양", color: "#e2e8f0" },
  { n: 9, emoji: "🐵", name: "원숭이", color: "#d97706" },
  { n: 10, emoji: "🐔", name: "닭", color: "#dc2626" },
  { n: 11, emoji: "🐶", name: "개", color: "#ca8a04" },
  { n: 12, emoji: "🐷", name: "돼지", color: "#fb7185" },
];

export const zodiacOf = (n: number): Zodiac => ZODIAC[Math.max(1, Math.min(12, Math.round(n))) - 1];

/** "🐯 3 호랑이" */
export const zodiacLabel = (n: number) => {
  const z = zodiacOf(n);
  return `${z.emoji} ${z.n} ${z.name}`;
};
