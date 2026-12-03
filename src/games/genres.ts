import type { GameGenre } from "./types";

/**
 * Display metadata for each `GameGenre` — label/emoji/accent color shown as
 * filter chips and per-card badges on the dashboard. `GENRE_ORDER` is the
 * fixed display order (dashboard filter chips + any future sectioning
 * should iterate this, not `Object.keys`, so the order stays stable
 * regardless of object key insertion order).
 */
export const GENRE_META: Record<
  GameGenre,
  {
    label: string;
    emoji: string;
    description: string;
    accent: string;
    /** Darker text shade of `accent` for light mode — the pastel accent reads at ~1.5–2:1 on light surfaces. */
    accentInk: string;
  }
> = {
  brain: {
    label: "머리싸움",
    emoji: "🧠",
    description: "카드·보드 위에서 수를 읽고 계획을 짜는 게임",
    accent: "#38bdf8",
    accentInk: "#0369a1",
  },
  mind: {
    label: "눈치싸움",
    emoji: "🎭",
    description: "블러핑·베팅·정체 숨기기로 상대의 속을 떠보는 게임",
    accent: "#f472b6",
    accentInk: "#be185d",
  },
  action: {
    label: "손맛 액션",
    emoji: "⚡",
    description: "실시간 조작·물리·반응속도로 겨루는 게임",
    accent: "#fb923c",
    accentInk: "#c2410c",
  },
  party: {
    label: "파티",
    emoji: "🎉",
    description: "퀴즈·그림·말로 다같이 왁자지껄 웃는 게임",
    accent: "#fbbf24",
    accentInk: "#854d0e",
  },
  mystery: {
    label: "추리·공포",
    emoji: "🕯️",
    description: "범인을 찾거나 어둠 속에서 살아남는 게임",
    accent: "#a78bfa",
    accentInk: "#6d28d9",
  },
  coop: {
    label: "협동",
    emoji: "🤝",
    description: "이기든 지든 다 함께, 한 팀으로 도전하는 게임",
    accent: "#34d399",
    accentInk: "#047857",
  },
};

export const GENRE_ORDER: GameGenre[] = ["brain", "mind", "action", "party", "mystery", "coop"];
