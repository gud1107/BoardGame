"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * What a modal owes keyboard and screen-reader players, for the shared
 * `Overlay` (164 files use it): Esc closes the topmost one, Tab stays inside
 * it, focus moves in when it opens and back to where it was when it closes.
 *
 * Every game runs in native fullscreen, where the browser takes Esc for itself
 * and leaves fullscreen before the page hears about it. Chrome/Edge let a
 * fullscreen page ask for that key (Keyboard Lock), so while a dialog is open
 * Esc closes the dialog and only the next one leaves fullscreen. Browsers
 * without it behave as before.
 */

type KeyboardLock = { lock?: (codes: string[]) => Promise<void>; unlock?: () => void };
const keyboard = () => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

/** Open dialogs, oldest first — only the last one listens. */
const stack: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Where Tab should go instead of leaving `items`; null = let the browser move on. */
export function wrapFocusIndex(current: number, count: number, backwards: boolean): number | null {
  if (count <= 0) return null;
  if (current < 0) return backwards ? count - 1 : 0;
  if (backwards) return current === 0 ? count - 1 : null;
  return current === count - 1 ? 0 : null;
}

const isTyping = (el: Element | null) => !!el?.closest("input, textarea, select, [contenteditable='true']");

export function useDialogBehavior(onClose: () => void): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const id = Symbol("dialog");
    stack.push(id);
    const panel = ref.current;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A dialog can open on its own (a vote, a result) while the player is typing
    // in the chat — don't take the keyboard away from them.
    if (panel && !panel.contains(before) && !isTyping(before)) panel.focus({ preventScroll: true });
    if (stack.length === 1) void keyboard()?.lock?.(["Escape"])?.catch(() => {});

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id || e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // the board behind also uses Esc (pause, drop a card)
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      const next = wrapFocusIndex(items.indexOf(document.activeElement as HTMLElement), items.length, e.shiftKey);
      if (next === null) return;
      e.preventDefault();
      items[next].focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      const at = stack.indexOf(id);
      if (at >= 0) stack.splice(at, 1);
      if (stack.length === 0) keyboard()?.unlock?.();
      // focus is still ours (or nowhere) → back to what opened the dialog
      const now = document.activeElement;
      if (before?.isConnected && (now === null || now === document.body || panel?.contains(now))) before.focus({ preventScroll: true });
    };
  }, []);

  return ref;
}
