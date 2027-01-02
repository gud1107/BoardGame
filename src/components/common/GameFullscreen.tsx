"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { HELD_HEIGHT_RESET_EVENT } from "@/lib/useHeldMinHeight";

/**
 * Page-level "⛶ 전체화면" for every game (the shared GamePlayPage shell).
 *
 * - Fullscreens the whole document (not the board element) so portaled
 *   modals/toasts (Overlay, bot-takeover votes, MatchRecordCard…) stay visible.
 * - iPhone Safari has no Fullscreen API → falls back to a CSS "immersive"
 *   mode that still hides the site header and widens the column.
 * - Fills the screen by resolution: pure-DOM boards are scaled with CSS
 *   `zoom` (they were laid out for a fixed column, so widening alone would
 *   just leave empty margins). Boards containing a <canvas> (three.js/R3F or
 *   2D canvas games) are only widened instead — R3F measures with
 *   getBoundingClientRect and would double-apply an ancestor zoom.
 */

/** Tailwind max-w classes used by the game page → px. */
export const MAX_W_PX: Record<string, number> = {
  "max-w-2xl": 672,
  "max-w-3xl": 768,
  "max-w-4xl": 896,
  "max-w-5xl": 1024,
  "max-w-6xl": 1152,
  "max-w-7xl": 1280,
  "max-w-[96rem]": 1536,
};

/** Design height a board column is expected to read well at. */
const BASE_VIEW_H = 780;
const MAX_ZOOM = 2;

/** Scale for a `basePx`-wide column on a `vw`×`vh` screen: never shrinks, bounded by width and height. */
export function fullscreenZoom(vw: number, vh: number, basePx: number): number {
  if (vw <= 0 || vh <= 0 || basePx <= 0) return 1;
  const z = Math.min((vw - 24) / basePx, vh / BASE_VIEW_H);
  return Math.max(1, Math.min(MAX_ZOOM, Math.floor(z * 100) / 100));
}

/** A long DOM board may be scaled down this far to fit the screen without scrolling. */
const MIN_FIT_ZOOM = 0.8;

/**
 * Phones never scale a board down: at 80% an 11px label is 8.8px and a 34px
 * button 27px. They scroll instead. (Short screen = a phone held sideways.)
 */
export function minFitZoom(vw: number, vh: number): number {
  return vw < 640 || vh < 500 ? 1 : MIN_FIT_ZOOM;
}

/**
 * Zoom that makes a DOM board `naturalH` px tall (unzoomed) fit in `availH`,
 * capped by the resolution zoom. Below 1 only when the board would otherwise
 * run off the bottom of the screen, and never below `minZoom`.
 */
export function fitZoom(baseZoom: number, naturalH: number, availH: number, minZoom = MIN_FIT_ZOOM): number {
  if (naturalH <= 0 || availH <= 0) return baseZoom;
  const z = Math.floor((availH / naturalH) * 100) / 100;
  return Math.max(minZoom, Math.min(baseZoom, z));
}

/** Horizontal padding of the immersive page wrapper (sm:px-4 on both sides). */
const PAGE_PAD_X = 32;

/** Unzoomed layout width so a `zoom`-scaled column spans the full viewport width. */
export function fullscreenColumnPx(vw: number, zoom: number): number {
  if (vw <= 0 || zoom <= 0) return 0;
  return Math.floor((vw - PAGE_PAD_X) / zoom);
}

/** The board's main three.js (R3F) canvas: the largest one, at least half the column wide. */
function mainR3fCanvas(root: HTMLElement): HTMLCanvasElement | null {
  const minW = root.getBoundingClientRect().width * 0.5;
  let best: HTMLCanvasElement | null = null;
  let bestArea = 0;
  for (const c of root.querySelectorAll("canvas")) {
    // R3F wraps its canvas in a `width:100%;height:100%` div — 2D canvases with fixed pixel sizes are left alone.
    if (c.parentElement?.style.height !== "100%") continue;
    // Measure the wrapper: right after entering fullscreen the canvas itself still has its old, narrower size.
    const r = c.parentElement.getBoundingClientRect();
    if (r.width < minW || r.height < 120) continue;
    if (r.width * r.height > bestArea) {
      bestArea = r.width * r.height;
      best = c;
    }
  }
  return best;
}

/**
 * Every wrapper between the canvas and the column. Frames are fixed-height
 * (h-[440px]…) and often hold the canvas in an absolutely positioned layer,
 * so growing only the canvas's direct box wouldn't move the frame; growing
 * the whole chain by the same amount keeps HUD overlays at their size.
 */
function ancestorChain(canvas: HTMLCanvasElement, root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let n = canvas.parentElement; n && n !== root; n = n.parentElement) out.push(n);
  return out;
}

/** The board's main fixed-aspect 2D canvas (CSS aspect-ratio, full column width), e.g. ink-duel's arena. */
function mainAspectCanvas(root: HTMLElement): HTMLCanvasElement | null {
  const minW = root.getBoundingClientRect().width * 0.5;
  for (const c of root.querySelectorAll("canvas")) {
    const r = c.getBoundingClientRect();
    if (r.width < minW || r.height < 120) continue;
    if (getComputedStyle(c).aspectRatio !== "auto") return c;
  }
  return null;
}

/** Smallest a fitted 3D frame may shrink to so the HUD below it still fits on screen. */
export function minFrameH(vh: number): number {
  return Math.max(260, Math.round(vh * 0.4));
}

/**
 * Height change for the main 3D frame: grow into free space under the column,
 * or — when the page already runs past the bottom of the screen — shrink it
 * (never below `minFrameH`) so the controls under it aren't pushed off-screen.
 * 0 = leave it alone.
 */
export function frameDelta(free: number, frameH: number, vh: number): number {
  if (free >= 24) return free;
  if (free > -8) return 0;
  const shrink = Math.min(-free, frameH - minFrameH(vh));
  return shrink >= 16 ? -shrink : 0;
}

/** Keeps the main R3F frame fitted to the space under the column (grown or shrunk); returns the cleanup. */
export function watchFrameGrowth(el: HTMLElement): () => void {
  const column = el.parentElement ?? el;
  let grown: { node: HTMLElement; prop: "height" | "maxWidth" | "marginInline"; prev: string }[] = [];
  const reset = () => {
    for (const g of grown) g.node.style[g.prop] = g.prev;
    grown = [];
  };
  const set = (node: HTMLElement, prop: "height" | "maxWidth" | "marginInline", value: string) => {
    grown.push({ node, prop, prev: node.style[prop] });
    node.style[prop] = value;
  };
  const freeSpace = () => Math.floor(window.innerHeight - (column.getBoundingClientRect().bottom + window.scrollY) - 4);
  const apply = () => {
    reset();
    const target = mainR3fCanvas(el);
    // (documentElement.scrollHeight never drops below the viewport, so measure the column itself.)
    const free = freeSpace();
    if (!target) {
      // A fixed-aspect 2D canvas can't change shape: when the page runs off the
      // bottom, narrow it (centred) so its height shrinks by the overflow.
      const flat = mainAspectCanvas(el);
      if (!flat) return;
      const r = flat.getBoundingClientRect();
      const shrink = -frameDelta(free, r.height, window.innerHeight);
      if (shrink <= 0) return;
      set(flat, "maxWidth", `${Math.floor(((r.height - shrink) * r.width) / r.height)}px`);
      set(flat, "marginInline", "auto");
      if (freeSpace() < free - 8) reset();
      return;
    }
    const delta = frameDelta(free, target.parentElement!.getBoundingClientRect().height, window.innerHeight);
    if (!delta) return;
    const chain = ancestorChain(target, el)
      .filter((node) => node.style.height !== "100%") // R3F's own wrappers follow their parent
      .map((node) => ({ node, h: node.getBoundingClientRect().height }));
    for (const { node, h } of chain) set(node, "height", `${Math.round(h + delta)}px`);
    // the layout didn't absorb it — never make scrolling worse than before;
    // and a shrink that didn't pull the page up (a taller side column sets the
    // height) only makes the 3D view smaller for nothing
    const after = freeSpace();
    if (after < Math.min(free, 0) - 8 || (delta < 0 && after - free < -delta / 2)) reset();
  };
  // Coalesce without cancelling: boards that mutate every frame must not starve the pending pass.
  let raf = 0;
  const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      apply();
    });
  };
  schedule();
  const mo = new MutationObserver(schedule);
  mo.observe(el, { childList: true, subtree: true });
  const ro = new ResizeObserver(schedule);
  ro.observe(column);
  window.addEventListener("resize", schedule);
  return () => {
    cancelAnimationFrame(raf);
    mo.disconnect();
    ro.disconnect();
    window.removeEventListener("resize", schedule);
    reset();
  };
}

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const fsElement = () => document.fullscreenElement ?? (document as FsDoc).webkitFullscreenElement ?? null;

/**
 * Games open in fullscreen by default (2026-12-14). Since 2026-12-20 every
 * entry into a game starts fullscreen again: "끄기"/Esc only keeps the normal
 * view for the rest of that visit. (It used to be remembered on the device in
 * localStorage, and one Esc — often meant for a dialog — turned the default off
 * for every game until ⛶ was found again.)
 */
const OLD_PREF_KEY = "game-fullscreen-pref";

export function useGameFullscreen(basePx: number) {
  const [full, setFull] = useState(false);
  // Boards' grow-only phase slots (useHeldMinHeight) start over at the new column width.
  useEffect(() => {
    window.dispatchEvent(new Event(HELD_HEIGHT_RESET_EVENT));
  }, [full]);
  const [vp, setVp] = useState({ w: 0, h: 0 });
  const [hasCanvas, setHasCanvas] = useState(false);
  const [fit, setFit] = useState<{ z: number; wide: boolean } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const nativeRef = useRef(false);
  // the player turned fullscreen off during this visit (a new visit = a fresh hook = fullscreen again)
  const optedOutRef = useRef(false);
  const autoAllowed = useCallback(() => !optedOutRef.current, []);
  useEffect(() => {
    try {
      localStorage.removeItem(OLD_PREF_KEY);
    } catch {
      /* private mode */
    }
  }, []);

  // Hide the site chrome (CSS in globals.css keys off this attribute).
  useEffect(() => {
    const root = document.documentElement;
    if (full) root.dataset.gameFull = "1";
    else delete root.dataset.gameFull;
    return () => {
      delete root.dataset.gameFull;
    };
  }, [full]);

  // Native fullscreen left via Esc / system gesture → leave immersive too.
  useEffect(() => {
    const on = () => {
      const el = fsElement();
      if (el) {
        if (el === document.documentElement) nativeRef.current = true;
        return; // a game's own stage fullscreen nested inside ours
      }
      if (nativeRef.current) {
        // Esc / system gesture = the player chose the normal view
        nativeRef.current = false;
        optedOutRef.current = true;
        setFull(false);
      }
    };
    document.addEventListener("fullscreenchange", on);
    document.addEventListener("webkitfullscreenchange", on);
    return () => {
      document.removeEventListener("fullscreenchange", on);
      document.removeEventListener("webkitfullscreenchange", on);
    };
  }, []);

  // Track the viewport while immersive.
  useEffect(() => {
    if (!full) return;
    const read = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    read();
    window.addEventListener("resize", read);
    window.visualViewport?.addEventListener("resize", read);
    return () => {
      window.removeEventListener("resize", read);
      window.visualViewport?.removeEventListener("resize", read);
    };
  }, [full]);

  // Canvas boards (3D/2D canvas) aren't zoomed — watch for one appearing (e.g. a 2D⇄3D toggle).
  useEffect(() => {
    const el = contentRef.current;
    if (!full || !el) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      setHasCanvas(!!el.querySelector("canvas"));
    };
    check();
    const mo = new MutationObserver(() => {
      if (!raf) raf = requestAnimationFrame(check);
    });
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [full]);

  // 3D boards sit in fixed-height frames (h-[440px] etc., per game). In
  // fullscreen, grow the main R3F canvas's frame by the empty space left
  // under the page so the 3D view fills the monitor's height too.
  useEffect(() => {
    const el = contentRef.current;
    if (!full || !hasCanvas || !el) return;
    return watchFrameGrowth(el);
  }, [full, hasCanvas]);

  // Leaving the page while fullscreen → hand the screen back.
  useEffect(
    () => () => {
      if (nativeRef.current && fsElement()) {
        nativeRef.current = false;
        void Promise.resolve(document.exitFullscreen?.()).catch(() => {});
      }
    },
    [],
  );

  // "전체화면으로 시작했어요" note shown briefly after an automatic start
  const [autoHint, setAutoHint] = useState(false);
  useEffect(() => {
    if (!autoHint) return;
    const t = setTimeout(() => setAutoHint(false), 6000);
    return () => clearTimeout(t);
  }, [autoHint]);
  const disarmRef = useRef<(() => void) | null>(null);
  const disarm = useCallback(() => {
    disarmRef.current?.();
    disarmRef.current = null;
  }, []);
  useEffect(() => disarm, [disarm]);

  const enter = useCallback(
    (auto: boolean) => {
      if (!auto) optedOutRef.current = false;
      setAutoHint(auto);
      setFull(true);
      const root = document.documentElement as FsEl;
      if (fsElement() || !(root.requestFullscreen || root.webkitRequestFullscreen)) return; // iPhone → CSS immersive only
      const request = () => {
        try {
          const p = root.requestFullscreen ? root.requestFullscreen({ navigationUI: "hide" }) : root.webkitRequestFullscreen?.();
          return Promise.resolve(p);
        } catch (e) {
          return Promise.reject(e);
        }
      };
      // An auto-entered page usually still has the lobby click's user activation;
      // if not, go native on the next tap (not one that focuses a text field).
      request().catch(() => {
        if (!auto || disarmRef.current) return;
        const onTap = (e: Event) => {
          const t = e.target as HTMLElement | null;
          if (t?.closest("input, textarea, select, [contenteditable='true']")) return;
          disarm();
          if (!fsElement()) void request().catch(() => {});
        };
        document.addEventListener("click", onTap, true);
        disarmRef.current = () => document.removeEventListener("click", onTap, true);
      });
    },
    [disarm],
  );

  /** `byUser` remembers the choice: the next game starts in the normal view. */
  const exit = useCallback(
    (byUser: boolean) => {
      if (byUser) optedOutRef.current = true;
      disarm();
      setAutoHint(false);
      setFull(false);
      if (fsElement()) {
        nativeRef.current = false;
        const d = document as FsDoc;
        void Promise.resolve(d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.()).catch(() => {});
      }
    },
    [disarm],
  );

  const toggle = useCallback(() => (full ? exit(true) : enter(false)), [full, enter, exit]);

  const baseZoom = full ? fullscreenZoom(vp.w, vp.h, basePx) : 1;
  const zoom = full && !hasCanvas && fit ? fit.z : baseZoom;
  // Layout column width: at the resolution zoom's width unless the fitted
  // zoom was also checked to still fit with the column widened to match.
  const layoutZoom = full && !hasCanvas && fit?.wide ? fit.z : baseZoom;

  // Long DOM boards (standings, logs, hands under the table) ran past the
  // bottom of the screen at the resolution zoom → scale to fit the height.
  //  1. With the column kept at the resolution zoom's width the board's
  //     height doesn't depend on the zoom, so the fitting zoom is exact.
  //  2. Then try widening the column to that zoom (no side margins). Boards
  //     get shorter OR taller when widened (aspect-square card grids grow),
  //     so keep the wide column only if it still fits; otherwise go back.
  useEffect(() => {
    const el = contentRef.current;
    if (!full || hasCanvas || !el || !vp.h) {
      setFit(null);
      return;
    }
    const column = el.parentElement ?? el;
    let phase: "fixed" | "wide" | "done" = "fixed";
    let z1 = baseZoom;
    let doneH = 0;
    let waited = false;
    let raf = 0;
    const measure = () => {
      const cur = parseFloat(el.style.zoom) || 1;
      const r = el.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(column).paddingBottom) || 0;
      return { cur, natural: r.height / cur, avail: window.innerHeight - (r.top + window.scrollY) - pad };
    };
    const apply = (next: { z: number; wide: boolean }) => {
      setFit((prev) => (prev && prev.z === next.z && prev.wide === next.wide ? prev : next));
      // re-check once React has committed the new layout
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(check);
      });
    };
    const check = () => {
      raf = 0;
      const { cur, natural, avail } = measure();
      if (phase === "fixed") {
        if (!waited && el.style.width !== `${fullscreenColumnPx(window.innerWidth, baseZoom)}px` && el.style.width !== "100%") {
          waited = true;
          apply({ z: z1, wide: false }); // wait (once) for the fixed-width column
          return;
        }
        waited = false;
        z1 = fitZoom(baseZoom, natural, avail, minFitZoom(window.innerWidth, window.innerHeight));
        doneH = natural;
        if (z1 >= baseZoom) {
          phase = "done";
          apply({ z: z1, wide: false });
        } else {
          phase = "wide";
          apply({ z: z1, wide: true });
        }
        return;
      }
      if (phase === "wide") {
        phase = "done";
        // keep the wide column if it fits — or, at the minimum zoom, isn't any longer
        if (natural * cur > Math.max(avail + 2, doneH * cur)) apply({ z: z1, wide: false });
        else doneH = natural;
        return;
      }
      // done: a new game phase changed the board's height → fit again
      if (Math.abs(natural - doneH) > doneH * 0.08) {
        phase = "fixed";
        apply({ z: z1, wide: false });
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [full, hasCanvas, vp.h, vp.w, baseZoom]);

  // Fill the whole monitor: canvas boards take the full width; DOM boards are
  // scaled up by `zoom` AND their layout column widens to the remaining width
  // (vw / zoom), so wide screens don't leave empty side margins.
  const contentStyle: CSSProperties | undefined = !full
    ? undefined
    : hasCanvas || (zoom === 1 && baseZoom === 1)
      ? { width: "100%", maxWidth: "none" }
      : { width: `${fullscreenColumnPx(vp.w, layoutZoom)}px`, maxWidth: "none", marginInline: "auto", zoom };

  return { full, toggle, enter, exit, autoAllowed, autoHint: full && autoHint, contentRef, contentStyle, zoom: hasCanvas ? 1 : zoom };
}

export function GameFullscreenButton({ full, onToggle }: { full: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={full}
      aria-label={full ? "전체화면 끄기" : "전체화면"}
      title={full ? "전체화면 끄기 (Esc) — 다음 게임부터 일반 화면으로 시작" : "화면에 꽉 차게 보기 — 다음 게임부터 전체화면으로 시작"}
      className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-white/15 px-3 text-xs font-semibold text-white/75 transition hover:border-white/35 hover:text-white light:border-slate-300 light:text-slate-600 light:hover:border-slate-400 light:hover:text-slate-900"
    >
      <span aria-hidden>{full ? "↙" : "⛶"}</span>
      {full ? (
        // 전체화면에선 폰에서도 글자로 — 어떻게 끄는지 늘 보이게
        <span>
          <span className="sm:hidden">끄기</span>
          <span className="hidden sm:inline">전체화면 끄기</span>
        </span>
      ) : (
        <span className="hidden sm:inline">전체화면</span>
      )}
    </button>
  );
}

/** 🚪 나가기 — 사이트 헤더가 숨는 전체화면에서도 로비로 돌아갈 수 있게(게임 안 확인창을 연다). */
export function GameLeaveButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="게임 나가기"
      title="게임에서 나가 로비로"
      className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-rose-300/30 px-3 text-xs font-semibold text-rose-200/90 transition hover:border-rose-300/60 hover:text-rose-100 light:border-rose-300 light:text-rose-600 light:hover:border-rose-400 light:hover:text-rose-700"
    >
      <span aria-hidden>🚪</span>
      <span>나가기</span>
    </button>
  );
}
