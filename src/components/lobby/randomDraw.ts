import type { GameMeta } from "@/games/types";
import { groupFitWeight } from "@/constants/playerFilters";

/**
 * 🎲 랜덤 draw (2026-12-25). Weighted by group fit (`groupFitWeight`), and
 * the last `RECENT_AVOID` picks are skipped so a few 다시 뽑기 in a row don't
 * keep landing on the same handful of well-fitting games ("또 이거야?").
 * Small pools shrink the window so at least `MIN_CANDIDATES` games remain
 * drawable. The history lives in sessionStorage, so closing and reopening the
 * picker in the same visit still remembers it.
 */
export const RECENT_AVOID = 5;
const MIN_CANDIDATES = 3;
const KEEP = 12;
const STORAGE_KEY = "lobby-random-recent";

export function drawGame(
  pool: readonly GameMeta[],
  range: [number, number] | undefined,
  recent: readonly string[],
  rand: () => number = Math.random,
): GameMeta | undefined {
  if (pool.length === 0) return undefined;
  const window = Math.max(0, Math.min(RECENT_AVOID, pool.length - MIN_CANDIDATES));
  const avoid = new Set(window > 0 ? recent.slice(-window) : []);
  let choices = pool.filter((g) => !avoid.has(g.id));
  if (choices.length === 0) choices = [...pool];
  // Never the very last pick twice in a row while there's any alternative.
  if (choices.length > 1 && recent.length > 0) choices = choices.filter((g) => g.id !== recent[recent.length - 1]);
  const weights = choices.map((g) => groupFitWeight(g, range));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return choices[Math.floor(rand() * choices.length)];
  let r = rand() * total;
  for (let i = 0; i < choices.length; i++) {
    r -= weights[i];
    if (r < 0) return choices[i];
  }
  return choices[choices.length - 1];
}

export function pushRecent(recent: readonly string[], id: string): string[] {
  return [...recent.filter((x) => x !== id), id].slice(-KEEP);
}

export function loadRecent(): string[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(-KEEP) : [];
  } catch {
    return [];
  }
}

export function saveRecent(recent: readonly string[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(recent.slice(-KEEP)));
  } catch {
    // private mode / storage full — history just won't survive a reopen
  }
}
