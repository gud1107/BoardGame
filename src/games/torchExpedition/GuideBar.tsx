"use client";

import { useCallback, useState } from "react";
import { FIRST_TIPS, type Guide } from "./guide";
import type { GameState } from "./engine";

/** 처음 하는 사람용 안내: 늘 보이는 "지금 할 일" 한 줄 + 단계마다 처음 한 번 나오는 설명 카드. */

const KEY_ON = "torch-expedition-guide";
const KEY_SEEN = "torch-expedition-tips";

function readSeen(): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(KEY_SEEN) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function save(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장이 막힌 브라우저 — 이번 판 동안만 기억한다
  }
}

export function useGuidePrefs() {
  const [on, setOnState] = useState(() => {
    try {
      return window.localStorage.getItem(KEY_ON) !== "off";
    } catch {
      return true;
    }
  });
  const [seen, setSeen] = useState<string[]>(() => (typeof window === "undefined" ? [] : readSeen()));
  const setOn = useCallback((next: boolean) => {
    setOnState(next);
    save(KEY_ON, next ? "on" : "off");
  }, []);
  const mark = useCallback((phase: string, isSeen: boolean) => {
    setSeen((s) => {
      const next = isSeen ? [...new Set([...s, phase])] : s.filter((x) => x !== phase);
      save(KEY_SEEN, JSON.stringify(next));
      return next;
    });
  }, []);
  return { on, setOn, seen, mark };
}

const TONE: Record<Guide["tone"], string> = {
  act: "border-amber-300/60 bg-amber-300/15",
  warn: "border-rose-400/70 bg-rose-500/20",
  wait: "border-white/15 bg-white/5",
};

function Steps({ v, me }: { v: GameState; me: number }) {
  const h = v.combat?.heroes[me];
  if (!h || h.down) return null;
  const now = h.ended ? 2 : 0;
  return (
    <ol className="flex shrink-0 items-center gap-1 text-[10px] font-bold" aria-label="전투 순서">
      {["카드 내기", "턴 종료", "적 차례"].map((s, i) => (
        <li key={s} aria-current={i === now ? "step" : undefined} className={`rounded-full px-2 py-0.5 ${i === now ? "bg-amber-400 text-black" : i < now ? "bg-white/10 text-white/45" : "bg-white/10 text-white/70"}`}>
          {i < now ? "✓" : i + 1} {s}
        </li>
      ))}
    </ol>
  );
}

export default function GuideBar({ v, me, guide, prefs }: { v: GameState; me: number; guide: Guide | null; prefs: ReturnType<typeof useGuidePrefs> }) {
  const tip = FIRST_TIPS[v.phase];
  if (v.phase === "ended") return null;
  if (!prefs.on)
    return (
      <button type="button" onClick={() => prefs.setOn(true)} className="self-end rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/60 hover:border-white/40">
        💡 도움말 켜기
      </button>
    );
  const showTip = !!tip && !prefs.seen.includes(v.phase);
  return (
    <div className="flex flex-col gap-1.5">
      {guide && (
        <div className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 ${TONE[guide.tone]}`} role="status" aria-live="polite">
          <span className="text-2xl leading-none" aria-hidden>
            {guide.icon}
          </span>
          <div className="min-w-0 flex-1">
            <b className="block break-keep text-[13px] leading-snug text-white">{guide.title}</b>
            <span className="block break-keep text-[11px] leading-snug text-white/80">{guide.body}</span>
          </div>
          <div className="hidden sm:block">
            <Steps v={v} me={me} />
          </div>
          <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
            {tip && !showTip && (
              <button type="button" onClick={() => prefs.mark(v.phase, false)} className="flex h-7 w-7 items-center justify-center rounded-full border border-white/25 text-xs text-white/80 hover:border-white/60" aria-label="이 단계 설명 다시 보기" title="이 단계 설명 다시 보기">
                ?
              </button>
            )}
            <button type="button" onClick={() => prefs.setOn(false)} className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 text-[11px] text-white/55 hover:border-white/50" aria-label="도움말 끄기" title="도움말 끄기 (언제든 다시 켤 수 있어요)">
              ✕
            </button>
          </div>
        </div>
      )}
      {showTip && tip && (
        <div className="rounded-xl border border-sky-300/40 bg-sky-950/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <b className="text-[13px] text-sky-100">📘 {tip.title}</b>
            <button type="button" onClick={() => prefs.mark(v.phase, true)} className="shrink-0 rounded-full bg-sky-400 px-3 py-1.5 text-xs font-bold text-black hover:bg-sky-300">
              알겠어요
            </button>
          </div>
          <ul className={`grid gap-1.5 ${tip.lines.length > 1 ? "sm:grid-cols-3" : ""}`}>
            {tip.lines.map(([icon, text]) => (
              <li key={text} className="flex items-start gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-[11.5px] leading-snug text-white/90">
                <span className="text-lg leading-none" aria-hidden>
                  {icon}
                </span>
                <span className="break-keep">{text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
