"use client";

import { useEffect, useState } from "react";
import { cm, pointsOf, SPECIES, WOLCHEOK_MM } from "./data";
import type { Catch } from "./engine";
import FishArt from "./FishArt";

/** The catch on the measuring board: the number runs up to its length. */
export default function CatchCard({ fish, kept }: { fish: Catch; kept: boolean }) {
  const [k, setK] = useState(0);
  useEffect(() => {
    let id = 0;
    const from = performance.now();
    const loop = () => {
      const u = Math.min(1, (performance.now() - from) / 800);
      setK(1 - (1 - u) * (1 - u) * (1 - u));
      if (u < 1) id = window.requestAnimationFrame(loop);
    };
    id = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(id);
  }, []);
  const s = SPECIES[fish.species];
  const boot = fish.species === "boot";
  const big = fish.species === "crucian" && fish.mm >= WOLCHEOK_MM;
  const pts = pointsOf(fish.species, fish.mm);
  // a longer fish fills more of the board
  const wide = boot ? 70 : 42 + Math.min(1, fish.mm / 1000) * 58;
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 top-[5.4rem] z-20 flex justify-center px-3">
      <div className={`w-[min(94%,360px)] rounded-2xl border-2 bg-[#0d1b2a]/95 p-3 text-white shadow-2xl ${fish.species === "lord" ? "border-amber-300" : big ? "border-rose-300" : "border-white/25"}`}>
        <div className="flex items-center justify-between text-sm font-black">
          <span>
            {boot ? "🥾 에이, 장화잖아!" : fish.species === "lord" ? "🐉 저수지의 주인" : s.name}
            {big && <span className="ml-1.5 rounded-md bg-rose-600 px-1.5 py-0.5 text-xs">월척!</span>}
          </span>
          {!boot && <span className="text-xl text-amber-200 tabular-nums">{cm(Math.round(fish.mm * k))}cm</span>}
        </div>
        <div className="relative mt-1 flex h-24 items-center rounded-xl bg-gradient-to-b from-[#24425a] to-[#16293b] px-2">
          <div className="mx-auto" style={{ width: `${wide}%` }}>
            <FishArt species={fish.species} className="max-h-20 w-full" />
          </div>
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-2 rounded-b-xl bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.7)_0_1px,transparent_1px_9px)]" />
        </div>
        {!boot && (
          <p className="mt-1.5 text-center text-xs font-bold">
            {cm(pts)}점{fish.species === "crucian" ? " (붕어 2배)" : ""} · {kept ? "🧺 살림망에 넣었어요" : "💧 더 큰 게 있어서 놓아줬어요"}
          </p>
        )}
      </div>
    </div>
  );
}
