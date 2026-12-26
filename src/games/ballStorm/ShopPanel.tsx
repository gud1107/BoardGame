"use client";

import { CRATE_COST, SEAT_COLORS, SEAT_SYMBOLS, TOOL_INFO, TOOL_KINDS, TOOL_MAX, UP_INFO, UP_MAX, type UpKind } from "./data";
import type { Snap } from "./net";
import { cratePool, upCost, type ShopItem } from "./sim";

/** 라운드 사이 상점 (룰북 §7): 몸놀림 두 가지 · 도구 상자 · 들 도구 고르기 · 준비 완료 */

function Pips({ n, max }: { n: number; max: number }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${n}/${max}단계`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`h-1.5 w-3.5 rounded-full ${i < n ? "bg-amber-400" : "bg-white/20"}`} />
      ))}
    </span>
  );
}

function Buy({ emoji, name, desc, pips, max, cost, coins, onClick }: { emoji: string; name: string; desc: string; pips: number | null; max: number; cost: number | null; coins: number; onClick: () => void }) {
  const can = cost !== null && coins >= cost;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!can}
      className={`flex min-h-20 flex-col items-start gap-1 rounded-xl border px-3 py-2 text-left transition ${can ? "border-amber-300/60 bg-amber-400/15 hover:bg-amber-400/25" : "border-white/10 bg-white/[0.04] opacity-60"}`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <b className="text-sm">
          {emoji} {name}
        </b>
        <b className="shrink-0 rounded-full bg-black/40 px-2 py-0.5 text-xs text-amber-200 tabular-nums">{cost === null ? "다 키움" : `🪙 ${cost}`}</b>
      </span>
      <span className="text-[11px] leading-snug break-keep text-white/70">{desc}</span>
      {pips !== null && <Pips n={pips} max={max} />}
    </button>
  );
}

export default function ShopPanel({ snap, mySeat, names, left, onOrder }: { snap: Snap; mySeat: number; names: Record<number, string>; left: number; onOrder: (item: ShopItem) => void }) {
  const me = snap.players[mySeat];
  if (!me) return null;
  const up = (k: UpKind) => <Buy emoji={UP_INFO[k].emoji} name={UP_INFO[k].name} desc={UP_INFO[k].desc} pips={me.up[k]} max={UP_MAX} cost={upCost(me, k)} coins={me.coins} onClick={() => onOrder(k)} />;
  const pool = cratePool(me).length;
  const owned = TOOL_KINDS.filter((k) => me.owned[k] > 0);
  return (
    <div className="absolute inset-0 z-40 flex items-start justify-center overflow-y-auto bg-[#0b1020]/75 p-3 sm:items-center">
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#111a2e] p-4 text-white shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <p className="text-lg font-black">🏪 상점</p>
          <p className="text-sm font-bold text-amber-200 tabular-nums">🪙 {me.coins}</p>
          <p className={`text-sm font-bold tabular-nums ${left <= 5 ? "text-rose-300" : "text-white/70"}`}>⏱ {left}초</p>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {up("speed")}
          {up("roll")}
          <Buy emoji="🎁" name="도구 상자" desc="도구 하나가 나와요. 이미 있으면 한 단계 강해져요" pips={null} max={0} cost={pool ? CRATE_COST : null} coins={me.coins} onClick={() => onOrder("crate")} />
        </div>
        {me.lastCrate && (
          <p key={`${me.lastCrate}-${me.stats.crates}`} className="mt-2 animate-[bs-pop_0.4s_ease-out] rounded-xl bg-gradient-to-r from-amber-400 to-pink-500 px-3 py-1.5 text-center text-sm font-black text-slate-950">
            🎁 {TOOL_INFO[me.lastCrate].emoji} {TOOL_INFO[me.lastCrate].name} Lv.{me.owned[me.lastCrate]}!
          </p>
        )}
        <p className="mt-3 text-xs font-bold text-white/70">들고 나갈 도구</p>
        <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
          {owned.map((k) => (
            <button key={k} type="button" aria-pressed={me.tool === k} onClick={() => onOrder(`use:${k}`)} className={`flex min-h-12 items-center gap-2 rounded-xl border px-3 py-1.5 text-left ${me.tool === k ? "border-emerald-300 bg-emerald-400/20" : "border-white/15 bg-white/[0.04] hover:border-white/40"}`}>
              <span className="text-2xl leading-none">{TOOL_INFO[k].emoji}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-bold">
                  {TOOL_INFO[k].name} <Pips n={me.owned[k]} max={TOOL_MAX} />
                </span>
                <span className="block text-[11px] leading-snug break-keep text-white/65">{TOOL_INFO[k].desc}</span>
              </span>
              {me.tool === k && <span aria-hidden>✓</span>}
            </button>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 text-sm" aria-label="준비한 사람">
            {snap.players.map((p) => (
              <span key={p.seat} title={names[p.seat]} className={`inline-flex items-center gap-0.5 ${p.ready ? "" : "opacity-40"}`}>
                <span style={{ color: SEAT_COLORS[p.seat % SEAT_COLORS.length] }}>{SEAT_SYMBOLS[p.seat % SEAT_SYMBOLS.length]}</span>
                {TOOL_INFO[p.tool].emoji}
                {p.ready ? "✓" : ""}
              </span>
            ))}
          </div>
          <button type="button" onClick={() => onOrder("ready")} aria-pressed={me.ready} className={`min-h-11 shrink-0 rounded-xl px-5 text-sm font-bold ${me.ready ? "bg-emerald-400 text-slate-900" : "bg-white text-slate-900 hover:bg-white/90"}`}>
            {me.ready ? "✓ 준비 완료" : "준비"}
          </button>
        </div>
      </div>
    </div>
  );
}
