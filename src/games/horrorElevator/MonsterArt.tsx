"use client";

import { useCallback, useSyncExternalStore } from "react";
import { HIDDEN_SIGN, SIGN_INFO, type Sign } from "./engine";

/**
 * 📕 Encyclopedia pictures: each monster's real 3D form (full body + its face up close),
 * rendered by `node scripts/horror-monster-cards/run.mjs` into public/images/horror-elevator/monsters.
 */
export const monsterImg = (s: Sign) => `/images/horror-elevator/monsters/${s}.webp`;

export function MonsterThumb({ sign, w = 48, className = "" }: { sign: Sign; w?: number; className?: string }) {
  const h = Math.round((w * 4) / 3);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={monsterImg(sign)} alt={SIGN_INFO[sign].monster} width={w} height={h} loading="lazy" decoding="async" className={`shrink-0 rounded-md bg-black object-cover ${className}`} style={{ width: w, height: h }} />
  );
}

/** The locked card of the hidden one: a black silhouette with a question mark. */
export function LockedThumb({ w = 48 }: { w?: number }) {
  const h = Math.round((w * 4) / 3);
  return (
    <span className="relative inline-block shrink-0 overflow-hidden rounded-md bg-black" style={{ width: w, height: h }} aria-label="아직 아무도 본 적 없는 괴물">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={monsterImg(HIDDEN_SIGN)} alt="" width={w} height={h} className="h-full w-full object-cover opacity-60" style={{ filter: "brightness(0) blur(1px)" }} />
      <b className="absolute inset-0 flex items-center justify-center text-lg font-black text-rose-300/80">?</b>
    </span>
  );
}

// has this device ever met the hidden one? (unlocks its encyclopedia card)
const SEEN_KEY = "horror-elevator-hidden-seen";
const listeners = new Set<() => void>();
function readSeen(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}
export function markHiddenSeen() {
  try {
    if (window.localStorage.getItem(SEEN_KEY) === "1") return;
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* private mode: unlocked for this page only */
  }
  for (const l of listeners) l();
}
export function useHiddenSeen(): boolean {
  const sub = useCallback((cb: () => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, []);
  return useSyncExternalStore(sub, readSeen, () => false);
}
