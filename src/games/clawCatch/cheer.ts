import type { MutableRefObject } from "react";
import type { Seat } from "./engine";

/**
 * 구경꾼의 한마디 (rulebook §6): one-tap reactions while somebody else's coin
 * is running. Cosmetic — never in the engine state, at most one per 0.4 s each.
 */
export const CHEERS = [
  { emoji: "🙏", label: "제발!" },
  { emoji: "👏", label: "잘한다" },
  { emoji: "😱", label: "으악" },
  { emoji: "😂", label: "하하" },
] as const;
export const CHEER_GAP_MS = 400;

export interface Cheer {
  seat: Seat;
  i: number;
}
export type CheerBus = MutableRefObject<((c: Cheer) => void) | null>;

/** Network payload → a cheer, or null when it isn't one. */
export function cleanCheer(raw: unknown): Cheer | null {
  if (!raw || typeof raw !== "object") return null;
  const { seat, i } = raw as Record<string, unknown>;
  if (!Number.isInteger(seat) || !Number.isInteger(i)) return null;
  if ((seat as number) < 0 || (seat as number) > 5 || !CHEERS[i as number]) return null;
  return { seat: seat as Seat, i: i as number };
}

export function listenCheers(bus: CheerBus, fn: (c: Cheer) => void): () => void {
  bus.current = fn;
  return () => {
    if (bus.current === fn) bus.current = null;
  };
}
