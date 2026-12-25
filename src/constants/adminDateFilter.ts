import type { GameMeta } from "@/games/types";
import { GAME_ADDED } from "./gameLastUpdated.generated";
import { getGameLastUpdated } from "./gameUpdateCount";

/**
 * Admin-only lobby date filter (2026-12-25): narrow the catalog to games
 * first made (`added` — the first commit that touched the game's folder,
 * `GAME_ADDED`) or last changed (`updated` — `getGameLastUpdated`, the later
 * of its newest game-specific commit and newest patch note) inside a KST day
 * range, listed by that date. `basis: null` means the filter is off.
 */
export type AdminDateBasis = "added" | "updated";

export interface AdminDateFilter {
  basis: AdminDateBasis | null;
  /** Inclusive KST day, `YYYY-MM-DD`; empty = open-ended. */
  from: string;
  to: string;
  /** Newest first (default) or oldest first. */
  order: "desc" | "asc";
}

export const ADMIN_DATE_FILTER_OFF: AdminDateFilter = { basis: null, from: "", to: "", order: "desc" };

export const ADMIN_DATE_BASIS_LABEL: Record<AdminDateBasis, string> = {
  added: "최초 생성일",
  updated: "마지막 수정일",
};

/** The game's ISO date for `basis`, or "" when unknown (never committed). */
export function gameDateFor(gameId: string, basis: AdminDateBasis): string {
  return basis === "added" ? (GAME_ADDED[gameId as keyof typeof GAME_ADDED] ?? "") : getGameLastUpdated(gameId as GameMeta["id"]);
}

const KST_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

/** `YYYY-MM-DD` in KST for an ISO timestamp or date; "" when unparsable. */
export function kstDay(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? KST_DAY.format(ms) : "";
}

/** Today's KST day shifted by `offsetDays` (negative = past). */
export function kstDayFromNow(now: number, offsetDays = 0): string {
  return KST_DAY.format(now + offsetDays * 86_400_000);
}

/**
 * Keep only games whose `basis` date falls inside [from, to] (KST days,
 * inclusive), sorted by that date. Games with no date are dropped while a
 * range is set and listed last otherwise. Returns `games` untouched when off.
 */
export function applyAdminDateFilter<T extends GameMeta>(games: T[], filter: AdminDateFilter): T[] {
  const { basis, from, to, order } = filter;
  if (!basis) return games;
  const lo = from && to && from > to ? to : from;
  const hi = from && to && from > to ? from : to;
  const rows = games.map((g) => ({ g, at: gameDateFor(g.id, basis) })).map((r) => ({ ...r, day: kstDay(r.at) }));
  const kept = rows.filter(({ day }) => (!lo && !hi) || (day !== "" && (!lo || day >= lo) && (!hi || day <= hi)));
  const sign = order === "asc" ? 1 : -1;
  kept.sort((a, b) => {
    if (!a.at || !b.at) return a.at ? -1 : b.at ? 1 : 0;
    return sign * (Date.parse(a.at) - Date.parse(b.at)) || a.g.name.localeCompare(b.g.name, "ko");
  });
  return kept.map((r) => r.g);
}
