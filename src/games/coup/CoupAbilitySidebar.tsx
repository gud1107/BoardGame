"use client";

import { useState } from "react";
import { usePortrait } from "../shared/portrait/usePortrait";
import { PORTRAIT } from "./CardArt";
import { ASSASSINATE_COST, CHARACTERS, CHARACTER_EMOJI, CHARACTER_NAMES, COUP_COST, FORCED_COUP_THRESHOLD, type Character } from "./engine";

/**
 * 캐릭터 능력표 — the player aid that sits beside the table the whole game
 * (desktop: a fixed column, like Avalon's role guide; phone/tablet: an edge
 * tab that slides in a drawer). Lights up the characters I hold and the one
 * being claimed right now, and counts the face-up copies (3 of each exist),
 * which is the main thing to read before calling 의심.
 */

const ABILITY: Record<Character, { act?: { name: string; text: string }; block?: string; note?: string; tint: string }> = {
  duke: { act: { name: "👑 세금 징수", text: "3코인 획득" }, block: "💸 외화 도입을 막음", tint: "#c026d3" },
  assassin: { act: { name: `🗡️ 암살 (${ASSASSINATE_COST}코인)`, text: "대상의 영향력 1장 제거" }, tint: "#94a3b8" },
  contessa: { block: "🗡️ 암살을 막음", note: "행동 없음 — 방어 전용", tint: "#f97316" },
  captain: { act: { name: "⚓ 갈취", text: "대상의 코인 2개를 가져옴" }, block: "⚓ 갈취를 막음", tint: "#38bdf8" },
  ambassador: { act: { name: "🕊️ 교환", text: "덱 2장을 보고 원하는 카드로 바꿈" }, block: "⚓ 갈취를 막음", tint: "#f59e0b" },
};

export interface CoupAbilitySidebarProps {
  /** Characters in my hand (face-down, still alive). */
  mine: Character[];
  /** Every face-up (lost) card on the table, all seats. */
  revealed: Character[];
  /** Characters being claimed right now (this turn's chain, still unproven or proven). */
  claimed: Character[];
}

function Portrait({ c }: { c: Character }) {
  const { show, img } = usePortrait(PORTRAIT[c]);
  return (
    <span className="relative flex h-11 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/20 bg-black/40 text-lg">
      {show ? img : CHARACTER_EMOJI[c]}
    </span>
  );
}

function GuideContent({ mine, revealed, claimed }: CoupAbilitySidebarProps) {
  return (
    <div className="flex flex-col gap-2">
      {CHARACTERS.map((c) => {
        const a = ABILITY[c];
        const held = mine.filter((x) => x === c).length;
        const dead = revealed.filter((x) => x === c).length;
        const now = claimed.includes(c);
        return (
          <div
            key={c}
            className={`flex gap-2 rounded-xl border p-2 transition ${now ? "border-amber-300 bg-amber-400/15 shadow-[0_0_14px_-3px_rgba(251,191,36,0.8)]" : "border-white/10 bg-black/25"}`}
            style={{ borderLeft: `3px solid ${a.tint}` }}
          >
            <Portrait c={c} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[13px] font-bold text-amber-50">
                  {CHARACTER_EMOJI[c]} {CHARACTER_NAMES[c]}
                </span>
                {held > 0 && <span className="rounded-full bg-emerald-300 px-1.5 py-px text-[9px] font-bold text-emerald-950">내 카드{held > 1 ? ` ×${held}` : ""}</span>}
                {now && <span className="rounded-full bg-amber-300 px-1.5 py-px text-[9px] font-bold text-amber-950">지금 주장 중</span>}
                <span className={`ml-auto text-[10px] ${dead >= 3 ? "font-bold text-rose-300" : "text-white/45"}`} title="공개(사망)된 장수 / 전체 3장">
                  공개 {dead}/3
                </span>
              </div>
              {a.act && (
                <p className="flex items-start gap-1 text-[11px] leading-snug text-white/85">
                  <span className="shrink-0 rounded bg-amber-300 px-1 py-px text-[9px] leading-none font-bold text-amber-950">⚡ 행동</span>
                  <span>
                    <b className="text-amber-100">{a.act.name}</b> · {a.act.text}
                  </span>
                </p>
              )}
              {a.block && (
                <p className="flex items-start gap-1 text-[11px] leading-snug text-white/85">
                  <span className="shrink-0 rounded bg-sky-300 px-1 py-px text-[9px] leading-none font-bold text-sky-950">🛡️ 방어</span>
                  <span>{a.block}</span>
                </p>
              )}
              {a.note && <p className="text-[10px] text-white/45">{a.note}</p>}
            </div>
          </div>
        );
      })}

      <div className="rounded-xl border border-white/10 bg-black/25 p-2 text-[11px] leading-snug text-white/75">
        <p className="mb-1 text-[10px] font-semibold text-white/50">누구나 (카드 없이)</p>
        <p>💰 소득 · 1코인 (못 막음)</p>
        <p>💸 외화 도입 · 2코인 (👑공작이 막음)</p>
        <p>⚔️ 쿠데타 ({COUP_COST}코인) · 영향력 1장 제거 (못 막음)</p>
        <p className="mt-1 text-rose-300">⚠️ {FORCED_COUP_THRESHOLD}코인 이상이면 쿠데타만 가능</p>
      </div>

      <div className="rounded-xl border border-white/10 bg-black/25 p-2 text-[11px] leading-snug text-white/75">
        <p className="mb-1 text-[10px] font-semibold text-white/50">🤨 의심하면?</p>
        <p>카드가 <b className="text-emerald-300">진짜</b>면 → 의심한 사람이 1장 잃음 (주장한 사람은 카드 교체)</p>
        <p>
          <b className="text-rose-300">블러프</b>면 → 주장한 사람이 1장 잃고 행동 취소
        </p>
      </div>
    </div>
  );
}

export default function CoupAbilitySidebar(props: CoupAbilitySidebarProps) {
  const [open, setOpen] = useState(false);
  const title = (
    <h3 className="text-[11px] font-semibold tracking-wide text-amber-200/90">📜 캐릭터 능력표</h3>
  );
  return (
    <>
      {/* Desktop: always beside the table, follows the scroll. */}
      <aside
        className="hidden w-72 shrink-0 flex-col gap-2 self-start rounded-[24px] border border-amber-300/20 p-3 lg:sticky lg:top-3 lg:flex"
        style={{ background: "linear-gradient(160deg,#2a1a08 0%,#180f04 55%,#0a0602 100%)" }}
      >
        {title}
        <GuideContent {...props} />
      </aside>

      {/* Phone/tablet: an edge tab, the drawer only when asked for. */}
      <button
        onClick={() => setOpen(true)}
        aria-label="캐릭터 능력표 열기"
        className="fixed top-1/2 right-0 z-40 flex -translate-y-1/2 flex-col items-center gap-1 rounded-l-xl border border-r-0 border-amber-300/40 bg-[#1c1206] px-1.5 py-3 text-[11px] font-semibold text-amber-200 shadow-lg lg:hidden"
      >
        <span className="text-base">📜</span>
        <span className="[writing-mode:vertical-rl]">능력표</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <div className="relative flex h-full w-[86vw] max-w-sm flex-col gap-2 overflow-y-auto border-l border-amber-300/20 bg-[#1c1206] p-3 shadow-2xl">
            <div className="flex items-center justify-between">
              {title}
              <button
                onClick={() => setOpen(false)}
                aria-label="닫기"
                className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/60 hover:border-white/30 hover:text-white"
              >
                ✕
              </button>
            </div>
            <GuideContent {...props} />
          </div>
        </div>
      )}
    </>
  );
}
