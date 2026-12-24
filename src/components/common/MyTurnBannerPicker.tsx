"use client";

import { useState } from "react";
import { MY_TURN_BANNER_HELP, MY_TURN_BANNER_LABEL, MY_TURN_BANNER_PREFS, readMyTurnBannerPref, writeMyTurnBannerPref } from "./MyTurnOverlay";

/**
 * "🔔 내 차례 배너" 자동/크게/작게/끔 고르기 — 🔊 사운드 설정 창에 들어간다.
 * 그 창은 사이트 헤더의 ⚙(전체화면이 아닐 때)와 전체화면 윗줄 양쪽에서 열려서,
 * 전체화면을 끈 사람도 여기서 바꿀 수 있다(⋯ 메뉴는 전체화면에서만 보임).
 */
export default function MyTurnBannerPicker() {
  const [pref, setPref] = useState(readMyTurnBannerPref);
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/5 p-3 light:border-slate-200 light:bg-slate-50">
      <span id="my-turn-banner-label">🔔 내 차례 배너</span>
      <div role="radiogroup" aria-labelledby="my-turn-banner-label" className="grid grid-cols-4 gap-1.5">
        {MY_TURN_BANNER_PREFS.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={pref === p}
            onClick={() => {
              writeMyTurnBannerPref(p);
              setPref(p);
            }}
            className={`min-h-[40px] rounded-lg border text-sm font-bold transition ${
              pref === p
                ? "border-amber-300 bg-amber-400/25 text-amber-100 light:border-amber-500 light:bg-amber-100 light:text-amber-800"
                : "border-white/15 text-white/70 hover:border-white/35 light:border-slate-300 light:text-slate-600 light:hover:border-slate-400"
            }`}
          >
            {MY_TURN_BANNER_LABEL[p]}
          </button>
        ))}
      </div>
      <p className="text-xs text-white/55 light:text-slate-400">{MY_TURN_BANNER_HELP}</p>
    </section>
  );
}
