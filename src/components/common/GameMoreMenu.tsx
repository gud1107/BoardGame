"use client";

import { useEffect, useRef, useState } from "react";
import BugReportModal from "@/components/bugReport/BugReportModal";
import { useBettingStore } from "@/store/bettingStore";
import ThemeToggle from "@/components/theme/ThemeToggle";
import { AngelToggle } from "@/components/guide/FirstPlayAngel";
import { applyReduceMotionPref, readReduceMotionPref } from "./GameImmersive";
import { MY_TURN_BANNER_HELP, MY_TURN_BANNER_LABEL, readMyTurnBannerPref, writeMyTurnBannerPref, type MyTurnBannerPref } from "./MyTurnOverlay";
import { useDetailPref, writeDetailPref, type DetailPref } from "@/games/shared/three/qualityVerdict";

const NEXT_BANNER: Record<MyTurnBannerPref, MyTurnBannerPref> = { auto: "big", big: "small", small: "off", off: "auto" };
const NEXT_DETAIL: Record<DetailPref, DetailPref> = { auto: "high", high: "low", low: "auto" };
const DETAIL_LABEL: Record<DetailPref, string> = { auto: "자동", high: "고화질", low: "가볍게" };

/**
 * "•••" (더보기) in the fullscreen top bar. Fullscreen hides the floating 🐛 / 🎲
 * buttons (they sat on top of the board), so this is where they live then,
 * plus the "움직임 줄이기" switch.
 */
export function GameMoreMenu({ gameId, gameName }: { gameId: string; gameName: string }) {
  const [open, setOpen] = useState(false);
  const [bugOpen, setBugOpen] = useState(false);
  const [calm, setCalm] = useState(readReduceMotionPref);
  const [banner, setBanner] = useState(readMyTurnBannerPref);
  const detail = useDetailPref();
  // only offered while a three.js canvas is on the page (it tags its canvas with data-engine)
  const [has3d, setHas3d] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const setSidebarOpen = useBettingStore((s) => s.setSidebarOpen);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item =
    "flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-white/85 hover:bg-white/10 light:text-slate-700 light:hover:bg-slate-100";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setHas3d(!!document.querySelector('canvas[data-engine^="three"]'));
          setOpen((v) => !v);
        }}
        aria-label="더보기"
        aria-expanded={open}
        title="더보기 — 버그 제보 · 내기 관리 · 움직임 줄이기 · 내 차례 배너 · 3D 화질"
        className="grid h-9 w-9 place-items-center rounded-full border border-white/15 text-base text-white/75 transition hover:border-white/35 hover:text-white light:border-slate-300 light:text-slate-600 light:hover:border-slate-400"
      >
        <svg aria-hidden viewBox="0 0 20 6" className="h-1.5 w-5 fill-current">
          <circle cx="3" cy="3" r="2.2" />
          <circle cx="10" cy="3" r="2.2" />
          <circle cx="17" cy="3" r="2.2" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="fixed inset-x-2 top-14 z-50 rounded-xl sm:absolute sm:inset-x-auto sm:top-11 sm:right-0 sm:w-60 border border-white/15 bg-[#151022]/95 p-1.5 shadow-2xl backdrop-blur light:border-slate-200 light:bg-white/95"
        >
          <button
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false);
              setBugOpen(true);
            }}
          >
            <span aria-hidden>🐛</span> 버그 제보
          </button>
          <button
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false);
              setSidebarOpen(true);
            }}
          >
            <span aria-hidden>🎲</span> 내기 관리
          </button>
          <button
            role="menuitemcheckbox"
            aria-checked={calm}
            className={item}
            onClick={() => {
              applyReduceMotionPref(!calm);
              setCalm(!calm);
            }}
          >
            <span aria-hidden>🌀</span>
            <span className="flex-1">움직임 줄이기</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${calm ? "bg-emerald-500/25 text-emerald-200 light:text-emerald-700" : "bg-white/10 text-white/50 light:bg-slate-100 light:text-slate-500"}`}>
              {calm ? "켬" : "끔"}
            </span>
          </button>
          <p className="px-3 pt-1 pb-1.5 text-[11px] leading-snug text-white/45 light:text-slate-500">
            흔들림·번쩍임·통통 튀는 효과를 줄여요(멀미가 나면 켜 보세요)
          </p>
          <button
            role="menuitem"
            className={item}
            onClick={() => {
              const next = NEXT_BANNER[banner];
              writeMyTurnBannerPref(next);
              setBanner(next);
            }}
          >
            <span aria-hidden>🔔</span>
            <span className="flex-1">내 차례 배너</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${banner === "off" ? "bg-white/10 text-white/50 light:bg-slate-100 light:text-slate-500" : "bg-amber-400/25 text-amber-200 light:text-amber-700"}`}>
              {MY_TURN_BANNER_LABEL[banner]}
            </span>
          </button>
          <p className="px-3 pt-1 pb-1.5 text-[11px] leading-snug text-white/45 light:text-slate-500">
            누를 때마다 자동 → 크게 → 작게(위쪽 작은 표시) → 끔 · {MY_TURN_BANNER_HELP}
          </p>
          {has3d && (
            <>
              <button role="menuitem" className={item} onClick={() => writeDetailPref(NEXT_DETAIL[detail])}>
                <span aria-hidden>✨</span>
                <span className="flex-1">3D 화질</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${detail === "auto" ? "bg-white/10 text-white/60 light:bg-slate-100 light:text-slate-600" : "bg-sky-400/25 text-sky-200 light:text-sky-700"}`}>
                  {DETAIL_LABEL[detail]}
                </span>
              </button>
              <p className="px-3 pt-1 pb-1.5 text-[11px] leading-snug text-white/45 light:text-slate-500">
                누를 때마다 자동 → 고화질 → 가볍게 · 자동은 가볍게 열고, 여유 있는 기기는 다음 판부터 고화질 · 바꾸면 3D 화면을 잠깐 다시 불러와요
              </p>
            </>
          )}
          <AngelToggle gameId={gameId} />
          {/* 폰 전체화면에선 윗줄의 테마 버튼이 빠지므로 여기서 */}
          <div className="flex items-center justify-between px-3 py-2 text-sm text-white/85 sm:hidden light:text-slate-700">
            <span>🎨 테마</span>
            <ThemeToggle />
          </div>
        </div>
      )}
      {bugOpen && <BugReportModal gameId={gameId} gameName={gameName} onClose={() => setBugOpen(false)} />}
    </div>
  );
}
