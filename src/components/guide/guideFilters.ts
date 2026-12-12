import type { GameGenre, GameMeta } from "@/games/types";
import { getGameDifficulty } from "@/constants/gameDifficulty";

/**
 * Pure filter model for the 📚 게임 도감 page (`GameGuide.tsx`), kept apart
 * from the component so the buckets are unit-tested (`gameGuide.test.ts`).
 */

export type PlayersFilter = "all" | "solo" | "two" | "small" | "big";
export type LevelFilter = "all" | "easy" | "mid" | "hard";
export type TimeFilter = "all" | "short" | "mid" | "long";

export interface GuideFilters {
  query: string;
  genre: GameGenre | "all";
  players: PlayersFilter;
  level: LevelFilter;
  time: TimeFilter;
}

export const DEFAULT_GUIDE_FILTERS: GuideFilters = { query: "", genre: "all", players: "all", level: "all", time: "all" };

export const PLAYERS_OPTIONS: { value: PlayersFilter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "solo", label: "혼자" },
  { value: "two", label: "2명" },
  { value: "small", label: "3~4명" },
  { value: "big", label: "5명 이상" },
];

export const LEVEL_OPTIONS: { value: LevelFilter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "easy", label: "쉬움 ★1~2" },
  { value: "mid", label: "보통 ★3" },
  { value: "hard", label: "어려움 ★4~5" },
];

export const TIME_OPTIONS: { value: TimeFilter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "short", label: "10분 안쪽" },
  { value: "mid", label: "10~20분" },
  { value: "long", label: "20분 넘게" },
];

/** Typical length of one game = midpoint of the registry's min~max. */
export function typicalMinutes(g: Pick<GameMeta, "playTime">): number {
  return (g.playTime.minMinutes + g.playTime.maxMinutes) / 2;
}

export function timeBucket(g: Pick<GameMeta, "playTime">): Exclude<TimeFilter, "all"> {
  const t = typicalMinutes(g);
  if (t <= 10) return "short";
  if (t <= 20) return "mid";
  return "long";
}

export function levelBucket(difficulty: number | null): Exclude<LevelFilter, "all"> | null {
  if (difficulty == null) return null;
  if (difficulty <= 2) return "easy";
  if (difficulty === 3) return "mid";
  return "hard";
}

export function levelLabel(difficulty: number | null): string {
  const b = levelBucket(difficulty);
  return b === "easy" ? "쉬움" : b === "mid" ? "보통" : b === "hard" ? "어려움" : "";
}

/** Does the game seat a table of this size? (`small` = 3 or 4 fits, `big` = 5+ fits.) */
export function fitsPlayers(g: Pick<GameMeta, "players">, f: PlayersFilter): boolean {
  const { min, max } = g.players;
  switch (f) {
    case "all":
      return true;
    case "solo":
      return min <= 1;
    case "two":
      return min <= 2 && max >= 2;
    case "small":
      return min <= 4 && max >= 3;
    case "big":
      return max >= 5;
  }
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, "");
}

export function matchesGuideFilters(g: GameMeta, f: GuideFilters): boolean {
  if (f.genre !== "all" && !g.genres?.includes(f.genre)) return false;
  if (!fitsPlayers(g, f.players)) return false;
  if (f.level !== "all" && levelBucket(getGameDifficulty(g.id)) !== f.level) return false;
  if (f.time !== "all" && timeBucket(g) !== f.time) return false;
  const q = normalize(f.query);
  if (q) {
    const hay = normalize([g.name, g.nameEn ?? "", ...(g.tags ?? [])].join(" "));
    if (!hay.includes(q)) return false;
  }
  return true;
}

export function formatPlayers(g: Pick<GameMeta, "players">): string {
  const { min, max } = g.players;
  if (min === max) return min === 1 ? "혼자" : `${min}명`;
  return `${min}~${max}명`;
}

export function formatTime(g: Pick<GameMeta, "playTime">): string {
  const { minMinutes, maxMinutes } = g.playTime;
  return minMinutes === maxMinutes ? `${minMinutes}분` : `${minMinutes}~${maxMinutes}분`;
}
