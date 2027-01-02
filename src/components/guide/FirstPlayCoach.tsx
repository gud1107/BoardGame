"use client";

import { useState, useSyncExternalStore } from "react";
import Overlay from "@/components/Overlay";
import RulebookSummaryCard from "@/components/lobby/RulebookSummaryCard";
import { getRoomRulebookSummary } from "@/constants/roomRulebookSummaries";
import { coachSeenKey } from "@/constants/gameGuide";
import { AngelToggle, enableAngel } from "./FirstPlayAngel";

/**
 * In-game half of the 📚 게임 도감: every game page (`/games/[gameId]`) gets
 *
 * - `RulesButton` — a 📖 룰 button in the title bar that opens the same
 *   "30초 핵심 룰" card as the room screen and `/guide`, at any point of a
 *   match (the room screen's 룰북 tab is gone once a room starts).
 * - `FirstPlayCoachCard` — shown above the game only until this device has
 *   opened or dismissed it once for this game: the goal in one line and
 *   "첫 턴엔 이것부터" (the first `turnFlow` step), so someone who skipped
 *   the rules still knows what to press first.
 *
 * Both render nothing for a game with no curated summary. "Seen" lives in
 * localStorage per game, read through `useSyncExternalStore` with a server
 * snapshot of "seen" so the card never appears in the hydration render
 * (same pattern as `PatchNoteButton`).
 */

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readSeen(gameId: string): boolean {
  try {
    return window.localStorage.getItem(coachSeenKey(gameId)) === "1";
  } catch {
    return true; // No storage (private mode): don't nag on every visit.
  }
}

export function markCoachSeen(gameId: string) {
  try {
    window.localStorage.setItem(coachSeenKey(gameId), "1");
  } catch {
    // ignore
  }
  listeners.forEach((l) => l());
}

export function useCoachSeen(gameId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => readSeen(gameId),
    () => true,
  );
}

export function RulesButton({ gameId, onOpen }: { gameId: string; onOpen: () => void }) {
  if (!getRoomRulebookSummary(gameId)) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="30초 핵심 룰 보기"
      title="30초 핵심 룰"
      className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-white/15 px-3 text-xs font-semibold text-white/80 transition hover:border-sky-400/60 hover:text-white light:border-slate-300 light:text-slate-700"
    >
      📖 <span>룰</span>
    </button>
  );
}

/** The board's own 📖 룰북 chip — hidden in fullscreen (globals.css, `data-bar-dup`), still pressable from here. */
const boardRulebookChip = () => document.querySelector<HTMLElement>('[data-bar-dup="rules"]');

export function RulesOverlay({ gameId, gameName, onClose }: { gameId: string; gameName: string; onClose: () => void }) {
  // opened by a tap, so this only ever runs in the browser
  const [hasFullRulebook] = useState(() => typeof document !== "undefined" && !!boardRulebookChip());
  return (
    <Overlay title={`📖 ${gameName} · 30초 핵심 룰`} onClose={onClose}>
      <div className="flex flex-col gap-3 pb-5">
        <RulebookSummaryCard gameId={gameId} />
        {hasFullRulebook && (
          <button
            type="button"
            onClick={() => {
              onClose();
              boardRulebookChip()?.click();
            }}
            className="min-h-11 w-full rounded-xl border border-sky-300/40 bg-sky-400/10 text-sm font-semibold text-sky-100 transition hover:bg-sky-400/20 light:border-sky-300 light:bg-sky-50 light:text-sky-800"
          >
            📖 전체 룰북 보기
          </button>
        )}
        {/* 😇 다시 부르기/끄기 — 졸업했거나 "괜찮아요"를 눌렀어도 여기서 언제든 */}
        <div className="rounded-xl border border-white/10 light:border-slate-200">
          <AngelToggle gameId={gameId} />
          <p className="px-3 pb-2 text-[11px] leading-snug text-white/45 light:text-slate-500">
            켜면 왼쪽 아래 천사가 차례마다 할 일을 알려줘요 · 이 기기에서만 보이고, 3판 하면 졸업해요
          </p>
        </div>
        {/* New tab: navigating this tab away would unmount the game and drop the player from the room. */}
        <a
          href={`/guide#${gameId}`}
          target="_blank"
          rel="noreferrer"
          className="self-start text-xs text-sky-300 underline underline-offset-2 light:text-sky-700"
        >
          📚 다른 게임도 둘러보기(게임 도감, 새 탭)
        </a>
      </div>
    </Overlay>
  );
}

export function FirstPlayCoachCard({ gameId, onOpenRules }: { gameId: string; onOpenRules: () => void }) {
  const seen = useCoachSeen(gameId);
  const summary = getRoomRulebookSummary(gameId);
  if (seen || !summary) return null;

  return (
    <aside
      aria-label="처음 하는 분을 위한 안내"
      className="mb-4 rounded-2xl border border-sky-400/30 bg-sky-400/[0.08] p-4 light:border-sky-200 light:bg-sky-50"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-bold text-white light:text-slate-900">👋 이 게임 처음이세요?</p>
        <button
          type="button"
          onClick={() => markCoachSeen(gameId)}
          aria-label="안내 닫기"
          className="-mt-1 -mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/50 hover:text-white light:text-slate-400 light:hover:text-slate-700"
        >
          ✕
        </button>
      </div>
      <p className="mt-1 text-sm break-keep text-white/80 light:text-slate-700">
        <span className="font-semibold">🎯 목표 </span>
        {summary.objective}
      </p>
      {summary.turnFlow[0] && (
        <p className="mt-2 rounded-lg bg-black/20 px-3 py-2 text-sm break-keep text-white/85 light:bg-white light:text-slate-700">
          <span className="font-semibold text-sky-300 light:text-sky-700">👉 첫 턴엔 이것부터: </span>
          {summary.turnFlow[0]}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            markCoachSeen(gameId);
            onOpenRules();
          }}
          className="inline-flex min-h-9 items-center rounded-full bg-sky-500 px-4 text-xs font-semibold text-white transition hover:bg-sky-400"
        >
          📖 30초 룰 전부 보기
        </button>
        <button
          type="button"
          onClick={() => enableAngel(gameId, "card")}
          className="inline-flex min-h-9 items-center rounded-full border border-sky-300/50 bg-sky-400/10 px-4 text-xs font-semibold text-sky-100 transition hover:bg-sky-400/20 light:border-sky-300 light:bg-white light:text-sky-700"
        >
          😇 천사와 같이 하기
        </button>
        <button
          type="button"
          onClick={() => markCoachSeen(gameId)}
          className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-4 text-xs text-white/70 transition hover:border-white/35 light:border-slate-300 light:text-slate-600"
        >
          알겠어요
        </button>
      </div>
      <p className="mt-2 text-[11px] text-white/45 light:text-slate-500">언제든 위쪽 📖 룰 버튼으로 다시 볼 수 있어요.</p>
    </aside>
  );
}
