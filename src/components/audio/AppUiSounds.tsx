"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useAudioSettingsStore } from "@/lib/audio/audioSettings";
import { playUiSound, UI_SOUND_FIRST_PLAY_EVENT, type UiSoundKind } from "@/lib/audio/uiSound";

/**
 * Site-wide "feels like an app" layer (2026-12-02), mounted once in the root
 * layout:
 *
 *  1. One delegated click listener gives every button/link/toggle a menu
 *     sound (see `classify`) — no per-component wiring. Opt out a subtree
 *     with `data-ui-sound="none"`, or force a kind with
 *     `data-ui-sound="select"` etc.
 *  2. Mouse hover and arrow-key focus moving across game cards plays a soft
 *     tick, and on the lobby the arrow keys walk focus spatially between
 *     cards (console-menu style) with a highlighted focus ring.
 *  3. The first time a menu sound is actually heard, a small toast asks
 *     whether to keep it — one tap turns it off (`uiMuted`), and it never
 *     asks again (`uiPromptSeen`).
 *
 * Inside a game page (`/games/<id>`) the page body is left alone: games
 * have their own SFX and a tick on every in-game button would fight them.
 * The header and modals still sound there.
 */

const INTERACTIVE =
  'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"], summary, input[type="checkbox"], input[type="radio"], select, [data-ui-sound]';
/** Elements that count as "menu items" for hover ticks and arrow-key navigation. */
const NAV_ITEM = '[data-ui-nav], main a[href^="/games/"]';
const BACK_LABEL = /닫기|취소|뒤로|나가기|close|cancel|back/i;
const BACK_GLYPHS = new Set(["×", "✕", "✖", "←", "‹", "<"]);
const UI_KINDS = new Set<UiSoundKind>(["move", "tap", "select", "back", "toggleOn", "toggleOff", "open", "close"]);

function isGameRoute(pathname: string | null): boolean {
  return pathname !== null && pathname.startsWith("/games/");
}

function isLobbyRoute(pathname: string | null): boolean {
  return pathname === "/" || pathname === "/lobby";
}

function classify(target: Element, pathname: string | null): UiSoundKind | null {
  const el = target.closest(INTERACTIVE);
  if (!el) return null;
  const explicit = el.getAttribute("data-ui-sound");
  if (explicit !== null) return explicit === "none" ? null : UI_KINDS.has(explicit as UiSoundKind) ? (explicit as UiSoundKind) : "tap";
  if (el.closest('[data-ui-sound="none"]')) return null;
  if (isGameRoute(pathname) && el.closest("main")) return null;
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return null;

  if (el instanceof HTMLInputElement) {
    // `checked` has already flipped by the time the click event dispatches.
    return el.checked ? "toggleOn" : "toggleOff";
  }
  const pressed = el.getAttribute("aria-pressed") ?? (el.getAttribute("role") === "switch" ? el.getAttribute("aria-checked") : null);
  if (pressed !== null) return pressed === "true" ? "toggleOff" : "toggleOn"; // attribute still holds the pre-click value

  const label = el.getAttribute("aria-label") ?? "";
  const text = (el.textContent ?? "").trim();
  if (BACK_LABEL.test(label) || BACK_GLYPHS.has(text)) return "back";

  if (el instanceof HTMLAnchorElement) {
    const href = el.getAttribute("href") ?? "";
    return href.startsWith("/") && !el.target ? "select" : "tap";
  }
  // `.type` defaults to "submit" even for a bare <button>, so only count a real form submit.
  if (el instanceof HTMLButtonElement && el.form !== null && el.type === "submit") return "select";
  return "tap";
}

function visibleNavItems(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(NAV_ITEM)).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

type Dir = "left" | "right" | "up" | "down";
const ARROWS: Record<string, Dir> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

/** Nearest item in `dir` from `from`: distance along the direction plus a 2× penalty for drifting sideways. */
function nearestInDirection(from: HTMLElement, items: HTMLElement[], dir: Dir): HTMLElement | null {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === from || el.contains(from) || from.contains(el)) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2;
    const by = b.top + b.height / 2;
    const dx = bx - ax;
    const dy = by - ay;
    let along: number;
    let perp: number;
    if (dir === "right") [along, perp] = [dx, Math.abs(dy)];
    else if (dir === "left") [along, perp] = [-dx, Math.abs(dy)];
    else if (dir === "down") [along, perp] = [dy, Math.abs(dx)];
    else [along, perp] = [-dy, Math.abs(dx)];
    if (along <= 4) continue;
    const score = along + perp * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

/** First card at least partly on screen, reading order — where arrow-key navigation starts. */
function firstOnScreen(items: HTMLElement[]): HTMLElement | null {
  const onScreen = items.filter((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 64 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
  });
  onScreen.sort((p, q) => {
    const a = p.getBoundingClientRect();
    const b = q.getBoundingClientRect();
    return Math.abs(a.top - b.top) > 8 ? a.top - b.top : a.left - b.left;
  });
  return onScreen[0] ?? items[0] ?? null;
}

function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLInputElement) return !["checkbox", "radio", "button", "submit", "range"].includes(el.type);
  return el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable;
}

export default function AppUiSounds() {
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let hovered: Element | null = null;

    function onClick(e: MouseEvent) {
      if (!(e.target instanceof Element)) return;
      const kind = classify(e.target, pathRef.current);
      if (kind) playUiSound(kind);
    }

    function onPointerOver(e: PointerEvent) {
      if (e.pointerType !== "mouse" || !(e.target instanceof Element)) return;
      if (isGameRoute(pathRef.current)) return;
      const item = e.target.closest(NAV_ITEM);
      if (item === hovered) return;
      hovered = item;
      if (item) playUiSound("move", { fromGesture: false });
    }

    function onKeyDown(e: KeyboardEvent) {
      const dir = ARROWS[e.key];
      if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!isLobbyRoute(pathRef.current)) return;
      const active = document.activeElement as HTMLElement | null;
      if (isTypingTarget(active)) return;
      if (document.querySelector('[aria-modal="true"], .fixed.inset-0.z-50')) return; // a modal is open
      const items = visibleNavItems();
      if (items.length === 0) return;
      const current = active ? (active.closest(NAV_ITEM) as HTMLElement | null) : null;
      const startingFresh = !current && (active === null || active === document.body);
      if (!current && !startingFresh) return; // some other widget has focus — leave its arrow keys alone
      const next = current ? nearestInDirection(current, items, dir) : firstOnScreen(items);
      if (!next) return;
      e.preventDefault();
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      playUiSound("move");
    }

    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerover", onPointerOver, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerover", onPointerOver);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return <FirstSoundPrompt />;
}

const PROMPT_AUTO_DISMISS_MS = 9000;

/** One-time toast shown right after the first menu sound: keep it, or turn it off with one tap. */
function FirstSoundPrompt() {
  const uiPromptSeen = useAudioSettingsStore((s) => s.uiPromptSeen);
  const setUiMuted = useAudioSettingsStore((s) => s.setUiMuted);
  const markUiPromptSeen = useAudioSettingsStore((s) => s.markUiPromptSeen);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (uiPromptSeen) return;
    const show = () => setOpen(true);
    window.addEventListener(UI_SOUND_FIRST_PLAY_EVENT, show);
    return () => window.removeEventListener(UI_SOUND_FIRST_PLAY_EVENT, show);
  }, [uiPromptSeen]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      markUiPromptSeen();
      setOpen(false);
    }, PROMPT_AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [open, markUiPromptSeen]);

  if (!open || uiPromptSeen) return null;

  return (
    <div
      role="status"
      data-ui-sound="none"
      className="app-sound-prompt fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-[70] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-white/15 bg-[#1b1430]/95 px-4 py-3 text-sm text-white shadow-2xl backdrop-blur light:border-slate-200 light:bg-white/95 light:text-slate-800"
    >
      <span className="text-xl" aria-hidden>
        🔈
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">메뉴 효과음이 켜져 있어요</p>
        <p className="text-xs text-white/55 light:text-slate-500">헤더의 스피커 버튼으로 언제든 바꿀 수 있어요.</p>
      </div>
      <button
        type="button"
        onClick={() => {
          setUiMuted(true);
          markUiPromptSeen();
          setOpen(false);
        }}
        className="shrink-0 rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 light:border-slate-300 light:text-slate-600 light:hover:bg-slate-100"
      >
        소리 끄기
      </button>
      <button
        type="button"
        onClick={() => {
          markUiPromptSeen();
          setOpen(false);
          playUiSound("select");
        }}
        className="shrink-0 rounded-full bg-amber-400 px-3 py-1.5 text-xs font-bold text-black hover:bg-amber-300"
      >
        좋아요
      </button>
    </div>
  );
}
