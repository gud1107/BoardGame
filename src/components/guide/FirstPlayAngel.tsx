"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getRoomRulebookSummary } from "@/constants/roomRulebookSummaries";
import { ANGEL_SHORT_TURN_FLOW } from "@/constants/angelShortLines";
import { MY_TURN_EVENT } from "@/components/common/MyTurnOverlay";
import { coachSeenKey } from "@/constants/gameGuide";
import { trackAngelEvent } from "@/lib/analytics/angelEvents";
import { markCoachSeen, useCoachSeen } from "./FirstPlayCoach";
import {
  ANGEL_FOLDED_MS,
  ANGEL_IDLE_MS,
  ANGEL_NUDGE_IGNORED_MAX,
  foldOpenTiming,
  missedSteps,
  type FoldKind,
  afterMatchEnd,
  angelFirstKey,
  angelKey,
  firstMatchEnd,
  firstMatchStart,
  initialFirstMark,
  pickPlacement,
  angelBubble,
  compactEvent,
  type SpotTargets,
  angelQuiet,
  bubbleMs,
  parseAngelState,
  turnLine,
  turnAngelOn,
  type AngelEvent,
  type AngelState,
} from "./angelGuide";

/**
 * 😇 천사 도우미 — one shared helper on every game page (no per-game code).
 *
 * "이 게임 처음이세요?" → 처음이에요 turns it on for this game on this device.
 * Then a small angel sits in the bottom-left corner and, from the game's
 * 30초 룰 summary only, says:
 *   on: the goal · match start: the first step · my turn (MY TURN banner
 *   signal, 57 boards): the turn flow step by step · 30s without input: one
 *   special rule · match end: a tip for next time, then 🎓 graduation after
 *   3 matches.
 * What it deliberately doesn't do is listed at the top of `angelGuide.ts`.
 */

/** Page → angel: a match just finished (online rooms stay on the page, so the stage can't tell). */
export const MATCH_END_EVENT = "game:match-end";
const ANGEL_ON_EVENT = "angel:on";
const ASK_VISIBLE_MS = 15_000;

/* ── per-game state in localStorage ─────────────────────────────────────── */

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readRaw(gameId: string): string {
  try {
    return window.localStorage.getItem(angelKey(gameId)) ?? "";
  } catch {
    return JSON.stringify({ mode: "off", plays: 0 }); // no storage: never nag
  }
}

function writeAngel(gameId: string, s: AngelState) {
  try {
    window.localStorage.setItem(angelKey(gameId), JSON.stringify(s));
  } catch {
    // ignore
  }
  listeners.forEach((l) => l());
}

export function useAngelState(gameId: string): AngelState {
  // Server snapshot "off" → nothing in the hydration render.
  const raw = useSyncExternalStore(subscribe, () => readRaw(gameId), () => '{"mode":"off","plays":0}');
  return useMemo(() => parseAngelState(raw), [raw]);
}

/* ── 효과 측정용 첫 판 표시 (angelGuide.ts의 initialFirstMark 등) ─────── */

function readFirstMark(gameId: string): string | null {
  try {
    return window.localStorage.getItem(angelFirstKey(gameId));
  } catch {
    return "skip";
  }
}

function writeFirstMark(gameId: string, mark: string) {
  try {
    window.localStorage.setItem(angelFirstKey(gameId), mark);
  } catch {
    // ignore
  }
}

/** Decide once, before anything marks the 👋 card seen, whether this device is new to the game. */
function ensureFirstMark(gameId: string) {
  const existing = readFirstMark(gameId);
  if (existing) return;
  let fresh = false;
  try {
    fresh = window.localStorage.getItem(coachSeenKey(gameId)) !== "1" && !window.localStorage.getItem(angelKey(gameId));
  } catch {
    // no storage → not measured
  }
  writeFirstMark(gameId, initialFirstMark(existing, fresh));
}

export type AngelOnSource = "ask" | "card" | "toggle";

export function enableAngel(gameId: string, source: AngelOnSource) {
  ensureFirstMark(gameId);
  writeAngel(gameId, turnAngelOn());
  markCoachSeen(gameId);
  trackAngelEvent(gameId, "angel_on", source);
  window.dispatchEvent(new CustomEvent(ANGEL_ON_EVENT, { detail: gameId }));
}

/** "ask" = 괜찮아요 on the first question (a decline), otherwise turning it off. */
export function disableAngel(gameId: string, source: "ask" | "bubble" | "toggle") {
  ensureFirstMark(gameId);
  const s = parseAngelState(readRaw(gameId));
  writeAngel(gameId, { ...s, mode: "off" });
  markCoachSeen(gameId);
  if (source === "ask") trackAngelEvent(gameId, "angel_decline", "ask");
  else trackAngelEvent(gameId, "angel_off", source);
}

/* ── where the angel would cover the board's controls ───────────────────── */

const TARGET_SEL = 'button, a[href], input, select, textarea, [role="button"], [onclick], [data-card], [draggable="true"]';

/**
 * How many of a 4×3 grid of points inside `r` land on something the player can
 * press (looking through the angel itself): DOM controls, and canvas points
 * apart (a canvas's hit areas are invisible to the DOM, and most of a 3D table is scenery).
 */
function countTargets(r: { left: number; right: number; top: number; bottom: number }): SpotTargets {
  const t: SpotTargets = { dom: 0, canvas: 0 };
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      const x = r.left + ((i + 0.5) / 4) * (r.right - r.left);
      const y = r.top + ((j + 0.5) / 3) * (r.bottom - r.top);
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
      const el = document.elementsFromPoint(x, y).find((e) => !e.closest("[data-angel]"));
      if (!el) continue;
      if (el.tagName === "CANVAS") t.canvas++;
      else if (el.closest(TARGET_SEL) || getComputedStyle(el).cursor === "pointer") t.dom++;
    }
  }
  return t;
}

/* ── html[data-match-live] (set by online rooms while a match runs) ─────── */

function subscribeLive(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-match-live"] });
  return () => mo.disconnect();
}
const readLive = () => !!document.documentElement.dataset.matchLive;

/* ── on/off row for the 📖 룰 sheet and the ••• menu ───────────────────── */

export function AngelToggle({ gameId, className = "" }: { gameId: string; className?: string }) {
  const state = useAngelState(gameId);
  if (!getRoomRulebookSummary(gameId)) return null;
  const on = state.mode === "on";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => (on ? disableAngel(gameId, "toggle") : enableAngel(gameId, "toggle"))}
      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-white/85 hover:bg-white/10 light:text-slate-700 light:hover:bg-slate-100 ${className}`}
    >
      <span aria-hidden>😇</span>
      <span className="flex-1">
        천사 도우미
        {state.mode === "graduated" && <span className="ml-1 text-[11px] text-white/45 light:text-slate-500">🎓 졸업함</span>}
      </span>
      <span
        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${on ? "bg-sky-400/25 text-sky-100 light:text-sky-700" : "bg-white/10 text-white/50 light:bg-slate-100 light:text-slate-500"}`}
      >
        {on ? "켬" : "끔"}
      </span>
    </button>
  );
}

/* ── the angel ──────────────────────────────────────────────────────────── */

/** `text` is what shows; `full` is behind "더 보기" when the line was shortened. */
type Bubble = { id: number; text: string; full: string; expanded: boolean };
type Line = { text: string; full: string };
const ASK_ID = -1;

export default function FirstPlayAngel({
  gameId,
  realtime,
  localLive,
  askAllowed,
  lifted = false,
  onOpenRules,
}: {
  gameId: string;
  realtime: boolean;
  /** Local (non-room) games: the page stage is "playing". Rooms use html[data-match-live]. */
  localLive: boolean;
  /** False while the 👋 첫 방문 card is on screen (it carries its own 😇 button). */
  askAllowed: boolean;
  /** Sit above the floating 🐛 button (shown outside fullscreen at the same corner). */
  lifted?: boolean;
  onOpenRules: () => void;
}) {
  const summary = getRoomRulebookSummary(gameId);
  const state = useAngelState(gameId);
  const coachSeen = useCoachSeen(gameId);
  const roomLive = useSyncExternalStore(subscribeLive, readLive, () => false);
  const live = localLive || roomLive;

  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [askHidden, setAskHidden] = useState(false);
  const lastLine = useRef<Line | null>(null);
  const nextId = useRef(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // started = the opening line (step 0) was said; turn = turn lines said (steps 0,1,2… in order).
  const counters = useRef({ turn: 0, tip: 0, lastTurnAt: 0, started: false });
  const shorts = ANGEL_SHORT_TURN_FLOW[gameId];
  const latest = useRef({ summary, state, realtime, live, shorts });
  // While the player reads an expanded bubble ("더 보기") nothing overwrites it: turn/idle lines
  // are skipped (said on a later turn), an end-of-match line waits until the bubble closes.
  const expanded = useRef(false);
  const pending = useRef<Line | null>(null);
  // Folded lines nobody opened (replaced or expired) this match: after a couple the angel stops
  // wiggling (the ! stays) — a player deep in thought has said "not now" twice already.
  // (Also measured: fold_seen / fold_open, to see whether the wiggle gets folded lines read.)
  const unopenedFold = useRef<{ id: number; at: number; kind: FoldKind } | null>(null);
  const [ignoredFolds, setIgnoredFolds] = useState(0);
  const ignoredRef = useRef(0);
  useEffect(() => {
    latest.current = { summary, state, realtime, live, shorts };
    ignoredRef.current = ignoredFolds;
    expanded.current = bubble?.expanded === true;
  });

  // Bottom-left by default; moves to the top-left when the bottom spot would cover more of the
  // board's buttons/cards (e.g. a hand fanned along the bottom of a 360px phone). When both spots
  // are crowded, the bubble starts folded into the angel (a dot; a tap opens it). Each bubble is
  // laid out invisibly first and only shown once its spot is chosen — no jump between corners.
  const boxRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ id: number; at: "bottom" | "top"; topPx: number; folded: boolean }>({
    id: -2,
    at: "bottom",
    topPx: 64,
    folded: false,
  });
  const bottomPx = lifted ? 88 : 12;
  const place = useCallback(
    (id: number, allowFold = true) => {
      const box = boxRef.current;
      if (!box) return;
      const r = box.getBoundingClientRect();
      const bar = document.querySelector("[data-fs-bar]")?.getBoundingClientRect();
      const topPx = Math.round((bar && bar.bottom > 0 ? bar.bottom : 56) + 8);
      const h = r.height;
      const atBottom = { left: r.left, right: r.right, top: window.innerHeight - bottomPx - h, bottom: window.innerHeight - bottomPx };
      const atTop = { left: r.left, right: r.right, top: topPx, bottom: topPx + h };
      const pick = pickPlacement(countTargets(atBottom), countTargets(atTop));
      const folded = allowFold && pick.folded;
      setLayout({ id, at: pick.at, topPx, folded });
      // A folded line covers nothing, so it waits for the player (the angel starts to wiggle after
      // 30s) instead of vanishing unread after its few seconds; a newer line still replaces it.
      if (folded && id !== ASK_ID) {
        const kind: FoldKind = ignoredRef.current < ANGEL_NUDGE_IGNORED_MAX ? "nudge" : "quiet";
        unopenedFold.current = { id, at: Date.now(), kind };
        trackAngelEvent(gameId, "fold_seen", kind);
        if (hideTimer.current) clearTimeout(hideTimer.current);
        hideTimer.current = setTimeout(() => {
          setBubble(null);
          if (unopenedFold.current?.id === id) {
            unopenedFold.current = null;
            setIgnoredFolds((n) => n + 1);
          }
        }, ANGEL_FOLDED_MS);
      }
    },
    [bottomPx, gameId],
  );
  const placeSoon = useCallback(
    (id: number, allowFold = true) => requestAnimationFrame(() => requestAnimationFrame(() => place(id, allowFold))),
    [place],
  );

  const show = useCallback(
    (line: Line, allowFold = true) => {
      lastLine.current = line;
      if (unopenedFold.current !== null) {
        unopenedFold.current = null;
        setIgnoredFolds((n) => n + 1); // a newer line replaces one that sat folded, unopened
      }
      const id = (nextId.current += 1);
      setBubble({ id, text: line.text, full: line.full, expanded: false });
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setBubble(null), bubbleMs(line.text));
      placeSoon(id, allowFold); // after the bubble has laid out
    },
    [placeSoon],
  );

  const hide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setBubble(null);
  }, []);

  /** "더 보기": the whole rule, a little longer on screen, never folded away. */
  const expand = useCallback(() => {
    setBubble((b) => (b ? { ...b, expanded: true } : b));
    const b = lastLine.current;
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setBubble(null), bubbleMs(b?.full ?? "") + 1500);
    placeSoon(nextId.current, false);
  }, [placeSoon]);

  // Touching the board anywhere else tucks a visible bubble away at once (it never waits out its
  // timer over a card the player is reaching for). Taps on the bubble itself close it instead of
  // falling through to whatever is underneath, so a covered card is never played by accident.
  // A folded bubble (just the dot) waits out its timer.
  const bubbleOpen = bubble !== null && layout.id === bubble.id && !layout.folded;
  useEffect(() => {
    if (!bubbleOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-angel]")) hide();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [bubbleOpen, hide]);

  const say = useCallback(
    (event: AngelEvent): boolean => {
      const { summary: s, state: st, realtime: rt, live: lv } = latest.current;
      if (!s) return false;
      if (event !== "graduate" && st.mode !== "on") return false;
      if (angelQuiet(event, { realtime: rt, live: lv })) return false;
      const c = counters.current;
      // Match end: a step never heard this match replaces the tip (not in realtime games, which never read steps mid-match).
      const missed = event === "match-end" && !rt ? missedSteps(s.turnFlow.length, c.turn, c.started) : undefined;
      const line = angelBubble(event, s, { turn: c.turn, tip: c.tip, plays: st.plays, missed }, latest.current.shorts);
      if (!line) return false;
      if (expanded.current) {
        // Being read: in-match lines would only interrupt (and come round again); the end-of-match
        // line is composed now (it reads this match's count) and shown once the bubble closes.
        if (compactEvent(event)) return false;
        pending.current = line;
        return true;
      }
      show(line);
      return true;
    },
    [show],
  );

  // The expanded bubble closed → the line that waited behind it.
  useEffect(() => {
    if (bubble || !pending.current) return;
    const t = setTimeout(() => {
      const line = pending.current;
      pending.current = null;
      if (line) show(line);
    }, 400);
    return () => clearTimeout(t);
  }, [bubble, show]);

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );

  // Turned on (here, in the 📖 sheet, the ••• menu or the 👋 card) → introduce itself.
  useEffect(() => {
    const onOn = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== gameId) return;
      setTimeout(() => {
        say("intro");
        if (latest.current.live)
          setTimeout(() => {
            if (say("match-start")) counters.current.started = true;
          }, bubbleMs(lastLine.current?.text ?? "") + 300);
      }, 0);
    };
    window.addEventListener(ANGEL_ON_EVENT, onOn);
    return () => window.removeEventListener(ANGEL_ON_EVENT, onOn);
  }, [gameId, say]);

  // Is this device new to the game? Decided on first sight, before anything marks the 👋 card seen.
  useEffect(() => ensureFirstMark(gameId), [gameId]);

  // Match start: fresh per-match counters, then the first step (after the board has drawn).
  const wasLive = useRef(false);
  useEffect(() => {
    if (live === wasLive.current) return;
    wasLive.current = live;
    if (!live) return;
    counters.current = { turn: 0, tip: 0, lastTurnAt: 0, started: false };
    const first = firstMatchStart(readFirstMark(gameId), parseAngelState(readRaw(gameId)).mode);
    if (first) {
      writeFirstMark(gameId, first.mark);
      trackAngelEvent(gameId, "first_start", first.cohort);
    }
    const t = setTimeout(() => {
      setIgnoredFolds(0);
      if (say("match-start")) counters.current.started = true;
    }, 1500);
    return () => clearTimeout(t);
  }, [live, say, gameId]);

  // My turn → the next step of the turn flow (two loops per match, 15s apart at least).
  useEffect(() => {
    const onTurn = () => {
      const { summary: s } = latest.current;
      const c = counters.current;
      const next = s && turnLine(c, s.turnFlow.length, Date.now(), expanded.current);
      if (next && say("my-turn")) Object.assign(c, next.said);
    };
    window.addEventListener(MY_TURN_EVENT, onTurn);
    return () => window.removeEventListener(MY_TURN_EVENT, onTurn);
  }, [say]);

  // 30s with no input during a live match → one special rule (each used once).
  const idleArmed = state.mode === "on" && live && !realtime;
  useEffect(() => {
    if (!idleArmed) return;
    let t: ReturnType<typeof setTimeout>;
    const arm = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (say("idle")) counters.current.tip += 1;
        arm();
      }, ANGEL_IDLE_MS);
    };
    arm();
    const evs = ["pointerdown", "keydown", "wheel"] as const;
    for (const e of evs) window.addEventListener(e, arm, { passive: true });
    return () => {
      clearTimeout(t);
      for (const e of evs) window.removeEventListener(e, arm);
    };
  }, [idleArmed, say]);

  // Match end → a tip for next time, or 🎓 graduation on the 3rd.
  useEffect(() => {
    const onEnd = (e: Event) => {
      // A takeover bot finished my seat (I dropped out): not a completion, not a graduation step.
      const botPlayed = (e as CustomEvent<{ botPlayed?: boolean } | null>).detail?.botPlayed === true;
      const first = firstMatchEnd(readFirstMark(gameId), botPlayed);
      if (first) {
        writeFirstMark(gameId, first.mark);
        trackAngelEvent(gameId, first.event, first.cohort);
      }
      const st = parseAngelState(readRaw(gameId));
      if (st.mode !== "on" || botPlayed) return;
      const r = afterMatchEnd(st);
      if (r.graduated) trackAngelEvent(gameId, "angel_graduate");
      setTimeout(() => say(r.graduated ? "graduate" : "match-end"), 800); // line uses the pre-match count
      setTimeout(() => writeAngel(gameId, r.state), 900);
    };
    window.addEventListener(MATCH_END_EVENT, onEnd);
    return () => window.removeEventListener(MATCH_END_EVENT, onEnd);
  }, [gameId, say]);

  // The "처음이세요?" question tucks itself away if ignored (the angel stays, tap to ask again).
  const asking = !!summary && state.mode === undefined && !coachSeen && askAllowed;
  useEffect(() => {
    if (!asking || askHidden) return;
    const t = setTimeout(() => setAskHidden(true), ASK_VISIBLE_MS);
    return () => clearTimeout(t);
  }, [asking, askHidden]);

  const showAsk = asking && !askHidden;
  useEffect(() => {
    if (!showAsk) return;
    const id = placeSoon(ASK_ID);
    return () => cancelAnimationFrame(id);
  }, [showAsk, placeSoon]);

  if (!summary) return null;
  const on = state.mode === "on";
  if (!on && !asking && !bubble) return null;

  const top = layout.at === "top";
  // Not yet placed, or folded because both spots are crowded → laid out but invisible.
  const askHere = showAsk && layout.id === ASK_ID;
  const bubbleHere = !showAsk && bubble !== null && layout.id === bubble.id;
  const folded = layout.folded && (askHere || bubbleHere);
  const askVisible = askHere && !folded;
  const bubbleVisible = bubbleHere && !folded;
  const unfold = () => {
    const f = unopenedFold.current;
    if (f && bubble && f.id === bubble.id) trackAngelEvent(gameId, "fold_open", foldOpenTiming(Date.now() - f.at, f.kind));
    unopenedFold.current = null;
    setLayout((l) => ({ ...l, folded: false }));
    // Opened by hand: from here on it lives like any shown line (not the long folded wait).
    if (bubbleHere && bubble) {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setBubble(null), bubbleMs(bubble.text) + 1500);
    }
  };
  const bubbleCls = `angel-pop pointer-events-auto max-w-[min(19rem,calc(100vw-5.5rem))] rounded-2xl ${top ? "rounded-tl-sm" : "rounded-bl-sm"} border border-sky-200/40 bg-slate-900/92 px-3.5 py-2.5 text-sm leading-snug break-keep text-white shadow-[0_8px_28px_rgba(0,0,0,0.35)] backdrop-blur light:border-sky-200 light:bg-white/95 light:text-slate-800`;
  const chip =
    "inline-flex min-h-8 items-center rounded-full px-3 text-xs font-semibold transition";

  return (
    <div
      ref={boxRef}
      data-angel=""
      data-placement={folded ? "folded" : layout.at}
      style={top ? { top: layout.topPx } : { bottom: bottomPx }}
      className={`pointer-events-none fixed left-3 z-[45] flex gap-2 sm:left-5 ${top ? "items-start" : "items-end"}`}
    >
      <button
        type="button"
        onClick={() => {
          if (folded) return unfold(); // the player asked for it: open even on a crowded screen
          if (asking) return setAskHidden((v) => !v);
          if (bubble) return hide();
          if (lastLine.current) show(lastLine.current, false);
          else say("intro");
        }}
        aria-label={
          folded ? "천사 도우미가 할 말이 있어요 — 눌러서 보기" : asking ? "천사 도우미: 이 게임 처음이세요?" : "천사 도우미 말풍선 열기/닫기"
        }
        title="😇 천사 도우미"
        className={`${folded ? "" : "angel-float"} pointer-events-auto relative grid h-11 w-11 shrink-0 place-items-center rounded-full border border-sky-200/50 bg-gradient-to-b from-sky-300/30 to-indigo-400/25 text-2xl shadow-[0_0_18px_rgba(125,211,252,0.45)] backdrop-blur light:border-sky-300 light:from-sky-100 light:to-indigo-100`}
      >
        {/* Keyed per line: each new folded line gets its own two wiggles, 30s in. */}
        <span aria-hidden key={folded ? layout.id : "still"} className={folded && ignoredFolds < ANGEL_NUDGE_IGNORED_MAX ? "angel-nudge inline-block" : undefined}>
          😇
        </span>
        {folded && (
          <span aria-hidden className="absolute -top-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-amber-400 text-[10px] font-black text-slate-900 ring-2 ring-slate-900 light:ring-white">
            !
          </span>
        )}
      </button>

      {showAsk && (
        <div key="ask" role="dialog" aria-label="천사 도우미" aria-hidden={!askVisible} className={`${bubbleCls} ${askVisible ? "" : "invisible"}`}>
          <p>
            <span className="font-bold">이 게임 처음이세요?</span> 원하면 제가 옆에서 차례마다 살짝 알려드릴게요.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => enableAngel(gameId, "ask")} className={`${chip} bg-sky-500 text-white hover:bg-sky-400`}>
              처음이에요!
            </button>
            <button
              type="button"
              onClick={() => disableAngel(gameId, "ask")}
              className={`${chip} border border-white/20 text-white/75 hover:border-white/40 light:border-slate-300 light:text-slate-600`}
            >
              괜찮아요
            </button>
          </div>
        </div>
      )}

      {!showAsk && bubble && (
        // A tap on the bubble closes it (and never reaches the card underneath).
        <div
          key={bubble.id}
          role="status"
          aria-live="polite"
          onClick={hide}
          className={`${bubbleCls} cursor-pointer ${bubbleVisible ? "" : "invisible"}`}
        >
          <p>{bubble.expanded ? bubble.full : bubble.text}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {!bubble.expanded && bubble.full !== bubble.text && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation(); // keep the bubble open
                  expand();
                }}
                className={`${chip} min-h-7 bg-sky-500/80 text-white hover:bg-sky-400 light:bg-sky-500`}
              >
                더 보기
              </button>
            )}
            <button
              type="button"
              onClick={onOpenRules}
              className={`${chip} min-h-7 bg-white/10 text-sky-100 hover:bg-white/20 light:bg-sky-50 light:text-sky-700`}
            >
              📖 룰 전체
            </button>
            {on && (
              <button
                type="button"
                onClick={() => {
                  disableAngel(gameId, "bubble");
                  hide();
                }}
                className={`${chip} min-h-7 text-white/50 hover:text-white/80 light:text-slate-500 light:hover:text-slate-700`}
              >
                천사 끄기
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
