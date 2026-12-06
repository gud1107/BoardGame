"use client";

import type { ReactNode } from "react";
import { ACTION_NAMES, CHARACTER_EMOJI, CHARACTER_NAMES, claimedCharacterFor, type ActionKind, type LastEvent, type SeatIndex } from "./engine";
import { SEAT_COLORS, type TurnChain } from "./chain";

/**
 * 이번 턴 수순 — the whole turn as a short ladder (선언 → 의심/방어 → 결과),
 * so nobody has to catch the one bubble that was up a second ago. Floats over
 * the top of the 3D table, or sits as a plain block in 2D.
 */

export const ACTION_EMOJI: Record<ActionKind, string> = {
  income: "💰",
  foreignAid: "💸",
  coup: "⚔️",
  tax: "👑",
  assassinate: "🗡️",
  steal: "⚓",
  exchange: "🕊️",
};

function Who({ seat, names }: { seat: SeatIndex; names: Record<SeatIndex, string> }) {
  const color = SEAT_COLORS[seat % SEAT_COLORS.length];
  return (
    <b className="inline-flex items-center gap-1" style={{ color }}>
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
      {names[seat] ?? "상대"}
    </b>
  );
}

function Tag({ tone, children }: { tone: "claim" | "ok" | "bad" | "block" | "info"; children: ReactNode }) {
  const cls = {
    claim: "bg-amber-300 text-amber-950",
    ok: "bg-emerald-300 text-emerald-950",
    bad: "bg-rose-400 text-rose-950",
    block: "bg-sky-300 text-sky-950",
    info: "bg-white/80 text-black",
  }[tone];
  return <span className={`rounded-md px-1.5 py-px text-[11px] font-extrabold whitespace-nowrap ${cls}`}>{children}</span>;
}

function Step({ e, names }: { e: LastEvent; names: Record<SeatIndex, string> }) {
  switch (e.type) {
    case "declare": {
      const claim = claimedCharacterFor(e.action);
      return (
        <>
          <span className="text-base leading-none">{ACTION_EMOJI[e.action]}</span>
          <Who seat={e.seat} names={names} />
          <span className="font-bold text-white">{ACTION_NAMES[e.action]}</span>
          {e.targetSeat !== null && (
            <>
              <span className="text-white/60">→</span>
              <Who seat={e.targetSeat} names={names} />
            </>
          )}
          {claim && <Tag tone="claim">{CHARACTER_EMOJI[claim]} {CHARACTER_NAMES[claim]} 주장</Tag>}
        </>
      );
    }
    case "challengeAction":
    case "challengeBlock": {
      const real = e.type === "challengeAction" ? e.actorHadCard : e.blockerHadCard;
      return (
        <>
          <span className="text-base leading-none">🤨</span>
          <Who seat={e.challengerSeat} names={names} />
          <span className="font-bold text-orange-200">의심!</span>
          <span className="text-white/60">→</span>
          {real ? <Tag tone="ok">✅ 진짜 {CHARACTER_NAMES[e.character]}였다</Tag> : <Tag tone="bad">❌ 블러프 들킴</Tag>}
        </>
      );
    }
    case "block":
      return (
        <>
          <span className="text-base leading-none">🛡️</span>
          <Who seat={e.blockerSeat} names={names} />
          <span className="font-bold text-sky-200">방어</span>
          <Tag tone="block">
            {CHARACTER_EMOJI[e.character]} {CHARACTER_NAMES[e.character]} 주장
          </Tag>
        </>
      );
    case "influenceLost":
      return (
        <>
          <span className="text-base leading-none">💀</span>
          <Who seat={e.seat} names={names} />
          <span className="text-white/85">
            <b className="text-rose-200">{CHARACTER_NAMES[e.character]}</b> 카드를 잃음
          </span>
        </>
      );
    case "cardReplaced":
      return (
        <>
          <span className="text-base leading-none">🔄</span>
          <Who seat={e.seat} names={names} />
          <span className="text-white/75">증명한 카드를 덱에 넣고 새로 뽑음</span>
        </>
      );
    case "exchangeStarted":
      return (
        <>
          <span className="text-base leading-none">🕊️</span>
          <Who seat={e.seat} names={names} />
          <span className="text-white/75">덱 2장을 보는 중…</span>
        </>
      );
    case "exchangeResolved":
      return (
        <>
          <span className="text-base leading-none">🕊️</span>
          <Who seat={e.seat} names={names} />
          <span className="text-white/75">교환 완료</span>
        </>
      );
    case "actionResolved": {
      if (e.blocked) return <Tag tone="bad">⛔ {ACTION_NAMES[e.action]} 막힘 — 무효</Tag>;
      const gain = e.action === "income" ? 1 : e.action === "foreignAid" ? 2 : e.action === "tax" ? 3 : e.action === "steal" ? (e.amount ?? 0) : 0;
      return (
        <>
          <Tag tone="ok">✔ {ACTION_NAMES[e.action]} 성공</Tag>
          {gain > 0 && <span className="font-bold text-amber-200">+{gain} 🪙</span>}
        </>
      );
    }
  }
}

export default function CoupChainHud({
  chain,
  names,
  waiting,
  prompt,
  settled,
  floating,
}: {
  chain: TurnChain | null;
  names: Record<SeatIndex, string>;
  /** Seats still deciding in the open response window. */
  waiting: SeatIndex[];
  /** What the open window asks ("의심할 사람?"). */
  prompt: string | null;
  /** The turn is over — the chain stays up dimmed as "지난 턴" until the next declaration. */
  settled: boolean;
  floating: boolean;
}) {
  if (!chain || chain.steps.length === 0) return null;
  // keep the declaration + the latest few so a long turn (block → challenge → loss → result) fits
  const steps = chain.steps.length > 5 ? [chain.steps[0], ...chain.steps.slice(-4)] : chain.steps;
  return (
    <div
      className={`${floating ? "pointer-events-none absolute top-2 left-2 z-10 max-w-[calc(100%-1rem)] sm:max-w-[26rem]" : "w-full"} flex flex-col gap-1 rounded-xl border border-amber-300/25 bg-black/70 px-2.5 py-2 text-[12px] leading-tight text-white shadow-lg backdrop-blur-sm transition-opacity sm:text-[13px] ${settled ? "opacity-60" : ""}`}
      aria-live="polite"
    >
      <span className="text-[10px] font-semibold tracking-wide text-amber-200/80">{settled ? "지난 턴 수순" : "이번 턴 수순"}</span>
      {steps.map((e, i) => (
        <div key={`${chain.id}-${i}`} className="flex flex-wrap items-center gap-1.5" style={{ animation: i === steps.length - 1 && !settled ? "coup-fx-pop 0.5s ease-out both" : undefined }}>
          <span className="w-3 shrink-0 text-[10px] text-white/55">{i + 1}</span>
          <Step e={e} names={names} />
        </div>
      ))}
      {!settled && prompt && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1 border-t border-white/10 pt-1 text-[11px] text-amber-100/90">
          <span className="font-bold">{prompt}</span>
          {waiting.length > 0 && (
            <>
              <span className="text-white/50">· 고민 중</span>
              {waiting.map((s) => (
                <Who key={s} seat={s} names={names} />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
