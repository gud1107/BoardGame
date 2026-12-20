"use client";

import { useEffect, useRef, useState } from "react";
import { ARENA_THEMES, resetArenaMap, setArenaMap, useArenaMap } from "./arenaTheme";

/**
 * 🗺️ 맵 고르기 — 3D 탁자 바닥 테마·덧칠 색·밝기. 이 기기에만 저장되고 바로 반영된다(게임 진행 중에도).
 * 다른 플레이어 화면에는 영향이 없다.
 */
export default function MapPicker() {
  const pref = useArenaMap();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  const cur = ARENA_THEMES.find((t) => t.id === pref.id) ?? ARENA_THEMES[0];
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`rounded-full border px-2.5 py-1 text-xs ${open ? "border-amber-400 bg-amber-400/15 text-amber-100 light:text-amber-800" : "border-white/15 text-white/70 light:border-amber-300 light:text-amber-800"}`}
        title="3D 탁자 맵 바꾸기"
      >
        🗺️ 맵
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(19rem,calc(100vw-1.5rem))] rounded-2xl border border-white/15 bg-stone-900/95 p-3 text-white shadow-2xl backdrop-blur light:border-amber-200 light:bg-amber-50/95 light:text-amber-950">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-bold">🗺️ 탁자 맵</span>
            <span className="text-[11px] text-white/50 light:text-amber-800/60">내 화면에만 적용</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {ARENA_THEMES.map((t) => {
              const on = t.id === pref.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setArenaMap({ id: t.id })}
                  aria-pressed={on}
                  className={`group overflow-hidden rounded-xl border text-left transition ${on ? "border-amber-400 ring-2 ring-amber-400/60" : "border-white/10 hover:border-white/40 light:border-amber-200"}`}
                >
                  <span className="block h-11 w-full" style={{ background: t.swatch }} />
                  <span className="flex items-center gap-1 px-2 py-1.5 text-xs font-semibold">
                    <span aria-hidden>{t.emoji}</span>
                    <span className="truncate">{t.name}</span>
                    {on && <span className="ml-auto text-amber-300 light:text-amber-600">✓</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 space-y-2 border-t border-white/10 pt-3 text-xs light:border-amber-200">
            <label className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-white/70 light:text-amber-900/70">바닥 색</span>
              <input type="color" value={pref.tint} onChange={(e) => setArenaMap({ tint: e.target.value })} className="h-7 w-10 cursor-pointer rounded border border-white/20 bg-transparent" aria-label="바닥 덧칠 색" />
              <span className="text-[11px] text-white/45 light:text-amber-800/60">흰색 = {cur.name} 원래 색</span>
            </label>
            <label className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-white/70 light:text-amber-900/70">밝기</span>
              <input type="range" min={0.6} max={1.6} step={0.05} value={pref.bright} onChange={(e) => setArenaMap({ bright: Number(e.target.value) })} className="flex-1 accent-amber-400" aria-label="맵 밝기" />
              <span className="w-9 text-right tabular-nums">{Math.round(pref.bright * 100)}%</span>
            </label>
            <button onClick={resetArenaMap} className="w-full rounded-lg border border-white/15 py-1.5 text-white/70 hover:bg-white/5 light:border-amber-300 light:text-amber-800">
              기본값으로 되돌리기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
