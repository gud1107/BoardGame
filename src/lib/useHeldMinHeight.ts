"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Keeps a box at the tallest height it has reached, so swapping what's inside
 * (an action panel → a one-line "waiting…" → a result list) never shortens it.
 *
 * Why: in fullscreen the DOM board is zoomed to fit the window height
 * (`GameFullscreen`), so every time a phase panel grows or shrinks the whole
 * board zooms in or out. A slot that only ever grows settles after the first
 * round and the screen stops bouncing.
 *
 * Grow-only on purpose: the width also changes with the fitted zoom, and
 * resetting on width would let the fit and the slot chase each other.
 * Sets `style.minHeight` directly (no React state), so it costs no renders.
 */
export function useHeldMinHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let held = 0;
    const hold = () => {
      const h = el.offsetHeight;
      if (h > held) {
        held = h;
        el.style.minHeight = `${h}px`;
      }
    };
    hold();
    const ro = new ResizeObserver(hold);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return ref;
}
