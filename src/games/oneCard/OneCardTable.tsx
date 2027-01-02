"use client";

import { useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import { isActive, stageDurationMs, topCard, type GameState, type Seat } from "./engine";
import { cardLabel, isJoker, rankLabel, rankOf, SUIT_NAMES, SUIT_SYMBOLS } from "./cards";
import PlayingCard, { BACK_BG, SeatDot } from "./PlayingCard";
import { arrowBetween, MY_SLOT, seatSlot, turnOrder } from "./turnOrder";

const SUIT_INK = ["#0b1220", "#d01c1c", "#d01c1c", "#0b1220"];

/**
 * Whose turn it is, in words, plus the whole line-up: now → next → …. This is
 * the one place that answers "누구 차례예요?" without reading the table.
 */
export function TurnBar({ v, me, nameOf, secLeft, leftMs }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; secLeft: number | null; leftMs: number | null }) {
  const order = useMemo(() => turnOrder(v), [v]);
  const ended = v.phase === "ended";
  const mine = v.phase === "play" && v.turn === me && isActive(v, me);
  const wait = order.indexOf(me);
  const actor = v.phase === "call" && v.call ? v.call.seat : v.turn;
  const total = stageDurationMs(v);
  const urgent = secLeft !== null && secLeft <= 5;
  const frac = leftMs !== null && total > 0 ? Math.max(0, Math.min(1, leftMs / total)) : 0;
  let head: ReactNode;
  let tail = "";
  if (ended) head = "게임 끝!";
  else if (v.phase === "call" && v.call) {
    head = "☝️ 한 장 남았다!";
    tail = `끝나면 ${v.turn === me ? "내" : nameOf(v.turn)} 차례`;
  } else if (mine) {
    head = v.pending > 0 ? `💥 내 차례! +${v.pending}장 공격을 받았어요` : "내 차례예요!";
  } else {
    head = (
      <>
        <span className="truncate"><SeatName>{nameOf(v.turn)}</SeatName></span>
        <span className="shrink-0">차례{v.pending > 0 ? ` · 💥 +${v.pending}장` : ""}</span>
      </>
    );
    tail = wait === 1 ? "다음이 내 차례!" : wait > 1 ? `내 앞에 ${wait}명` : "";
  }
  return (
    <div className={`rounded-2xl border-2 px-2.5 py-2 transition-colors duration-300 sm:px-3 ${mine ? "border-amber-300 bg-amber-300 text-slate-950" : "border-white/20 bg-[#04150f] text-white"}`} role="status" aria-live="polite">
      <div className="flex min-h-8 items-center gap-2">
        {!ended && <SeatDot seat={actor} name={actor === me ? "나" : nameOf(actor)} className="h-7 w-7 text-base" />}
        <span className="flex min-w-0 flex-1 items-center gap-1 text-base font-black leading-tight sm:text-xl">{head}</span>
        {tail && <span className={`shrink-0 text-xs font-bold sm:text-sm ${wait === 1 ? "text-amber-300" : "text-white/85"}`}>{tail}</span>}
        {secLeft !== null && !ended && (
          <span className={`w-9 shrink-0 rounded-lg py-1 text-center text-base font-black tabular-nums ${urgent ? "bg-rose-600 text-white" : mine ? "bg-slate-950/15" : "bg-white/15"}`} aria-label={`남은 시간 ${secLeft}초`}>
            {secLeft}
          </span>
        )}
      </div>
      <div className={`mt-1.5 h-1.5 overflow-hidden rounded-full ${mine ? "bg-slate-950/20" : "bg-white/15"}`}>
        <div className={`h-full origin-left rounded-full transition-transform duration-300 ease-linear ${urgent ? "bg-rose-500" : mine ? "bg-slate-950" : "bg-emerald-300"}`} style={{ transform: `scaleX(${frac.toFixed(3)})` }} />
      </div>
      {!ended && (
        <ol className="mt-2 flex items-center gap-1 overflow-hidden text-xs font-bold sm:gap-1 sm:text-sm" aria-label="차례 순서">
          {order.map((seat, i) => {
            // long tables: the first two and "나" keep their names, the rest shrink to the seat number
            const named = i < 2 || seat === me || order.length <= 4;
            return (
              <li key={seat} className="flex min-w-0 items-center gap-1">
                {i > 0 && (
                  <span aria-hidden className={mine ? "text-slate-950/60" : "text-white/60"}>
                    ›
                  </span>
                )}
                <span
                  title={nameOf(seat)}
                  className={`flex min-w-0 items-center gap-1 rounded-full py-0.5 pl-0.5 ${named ? "pr-2" : "pr-0.5 sm:pr-2"} ${i === 0 ? "bg-slate-950 text-amber-300 " : seat === me ? (mine ? "bg-slate-950/20" : "bg-emerald-300 text-slate-950") : mine ? "bg-slate-950/10" : "bg-white/15"}`}
                >
                  {seat === me ? (
                    <span className="shrink-0 pl-2">나</span>
                  ) : (
                    <>
                      <SeatDot seat={seat} name={nameOf(seat)} />
                      <span className={`truncate ${named ? "" : "hidden sm:inline"}`}><SeatName>{nameOf(seat)}</SeatName></span>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export interface OneCardTableProps {
  v: GameState;
  me: Seat;
  nameOf: (s: Seat) => string;
  /** plain sentence about the newest event */
  caption: string;
  canDraw: boolean;
  /** nothing in hand fits: the deck is the only move */
  mustDraw: boolean;
  onDraw: () => void;
  layerRef: RefObject<HTMLDivElement | null>;
  deckRef: RefObject<HTMLButtonElement | null>;
  topRef: RefObject<HTMLDivElement | null>;
  children?: ReactNode;
}

/** The round table: everyone in seat order, arrows along the way the turn travels, the pile in the middle. */
export default function OneCardTable({ v, me, nameOf, caption, canDraw, mustDraw, onDraw, layerRef, deckRef, topRef, children }: OneCardTableProps) {
  const order = useMemo(() => turnOrder(v), [v]);
  const ended = v.phase === "ended";
  const [box, setBox] = useState({ w: 340, h: 372 });
  useEffect(() => {
    const el = layerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBox((b) => (b.w === el.offsetWidth && b.h === el.offsetHeight ? b : { w: el.offsetWidth, h: el.offsetHeight })));
    ro.observe(el);
    return () => ro.disconnect();
  }, [layerRef]);

  const top = topCard(v);
  const under = v.discard.slice(-4, -1);
  // while someone is down to one card, the light is on them; the turn itself waits
  const now = seatSlot(v.seatCount, me, v.phase === "call" && v.call ? v.call.seat : v.turn);

  return (
    <div className="relative h-[23.25rem] rounded-[2rem] border border-white/10 bg-[radial-gradient(ellipse_at_center,#1a6b3c_0%,#0f4a2b_60%,#0a3520_100%)] sm:h-[26rem]">
      <div aria-hidden className="absolute rounded-[50%] border-2 border-dashed border-white/25" style={{ left: "13%", right: "13%", top: "11%", bottom: "11%" }} />

      {/* arrows: the way the turn travels; the one leaving the current player is lit */}
      {!ended &&
        order.length > 1 &&
        order.map((seat, i) => {
          const a = arrowBetween(seatSlot(v.seatCount, me, seat), seatSlot(v.seatCount, me, order[(i + 1) % order.length]), v.dir, box.w, box.h);
          return (
            <span key={`${seat}-${v.dir}`} aria-hidden className="absolute" style={{ left: `${a.x}%`, top: `${a.y}%`, transform: `translate(-50%,-50%) rotate(${a.deg}deg)` }}>
              <svg viewBox="0 0 24 24" className={`block ${i === 0 ? "h-8 w-8 animate-[oc-go_0.8s_ease-in-out_infinite] text-amber-300" : "h-5 w-5 text-white/55"}`}>
                <path d="M4 3.5 21 12 4 20.5 8.5 12z" fill="currentColor" stroke="#04150f" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            </span>
          );
        })}

      {/* gold spotlight that slides to whoever moves now */}
      {!ended && (
        <div aria-hidden className="absolute h-[4.1rem] w-[27%] max-w-[9.6rem] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-amber-300 shadow-[0_0_26px_8px_rgba(252,211,77,0.55)] transition-[left,top] duration-[420ms] ease-[cubic-bezier(.3,.9,.3,1)]" style={{ left: `${now.x}%`, top: `${now.y}%` }} />
      )}

      {Array.from({ length: v.seatCount }, (_, k) => (me + k) % v.seatCount).map((seat) => (
        <SeatChip key={seat} v={v} seat={seat} me={me} name={nameOf(seat)} place={order.indexOf(seat)} />
      ))}

      {/* middle: deck, pile, what fits, what just happened */}
      <div className="absolute left-1/2 top-[47.5%] flex w-[50%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5">
        <div className="flex items-start justify-center gap-2.5 sm:gap-5">
          <button
            ref={deckRef}
            type="button"
            disabled={!canDraw}
            onClick={onDraw}
            className={`relative flex h-24 w-[3.6rem] flex-col items-center justify-end gap-1 rounded-xl border-2 pb-1.5 font-black shadow-[3px_3px_0_#3f0d0d,6px_6px_0_#2a0808] transition sm:h-32 sm:w-20 ${BACK_BG} ${canDraw ? "cursor-pointer border-amber-300 hover:brightness-125 active:scale-95" : "border-white/50"} ${canDraw && mustDraw ? "animate-[oc-pulse_0.9s_ease-in-out_infinite] shadow-[0_0_0_3px_#fcd34d,0_0_20px_rgba(252,211,77,0.9)]" : ""}`}
            aria-label={v.pending > 0 ? `공격 받기 — ${v.pending}장 먹기` : "카드 1장 뽑기"}
          >
            {canDraw && <span className="rounded-md bg-amber-300 px-1 py-0.5 text-[12px] leading-tight text-slate-950 sm:text-sm">{v.pending > 0 ? `+${v.pending} 받기` : "뽑기"}</span>}
            <span className="rounded-full bg-black/70 px-1.5 py-0.5 text-[11px] leading-none tabular-nums text-white">{v.deck.length}장</span>
          </button>
          <div className="relative h-24 w-16 sm:h-32 sm:w-[5.4rem]">
            {under.map((c, i) => (
              <div key={v.discard.length - under.length + i} className="absolute inset-0 brightness-75" style={{ transform: `rotate(${((c * 37) % 31) - 15}deg) translate(${((c * 13) % 9) - 4}px,${((c * 7) % 7) - 3}px)` }}>
                <PlayingCard card={c} size="pile" />
              </div>
            ))}
            <div ref={topRef} className="absolute inset-0 z-10 drop-shadow-[0_6px_10px_rgba(0,0,0,0.5)]">
              <PlayingCard card={top} size="pile" title={`맨 위: ${cardLabel(top)}`} />
            </div>
          </div>
        </div>
        <div className="flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-white px-3 text-[13px] font-black text-slate-950 shadow-lg sm:h-9 sm:text-base" title="지금 낼 수 있는 카드">
          {v.suit === null ? (
            v.pending > 0 ? "공격 카드만" : "아무 카드나 OK"
          ) : (
            <>
              <span className="text-xl leading-none sm:text-2xl" style={{ color: SUIT_INK[v.suit] }}>
                {SUIT_SYMBOLS[v.suit]}
              </span>
              <span className="sr-only">{SUIT_NAMES[v.suit]}</span>
              {!isJoker(top) && (
                <>
                  <span className="text-xs font-bold text-slate-600 sm:text-sm">또는</span>
                  <span className="text-lg leading-none sm:text-xl">{rankLabel(rankOf(top))}</span>
                </>
              )}
              {v.pending > 0 && <span className="text-xs text-rose-700 sm:text-sm">공격만</span>}
            </>
          )}
        </div>
        <p key={v.log[0]?.id ?? -1} className="line-clamp-2 flex min-h-[2.4em] animate-[oc-in_0.25s_ease-out] items-center break-keep text-center text-xs font-bold leading-[1.2] text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)] sm:text-sm">
          {caption}
        </p>
      </div>

      {/* effects layer: flying cards, hits, sparks (fx.ts fills it) */}
      <div ref={layerRef} aria-hidden className="pointer-events-none absolute inset-0 z-20" />
      {children}
    </div>
  );
}

function SeatChip({ v, seat, me, name, place }: { v: GameState; seat: Seat; me: Seat; name: string; place: number }) {
  const n = v.hands[seat]?.length ?? 0;
  const broke = v.broke.includes(seat);
  const out = v.out.indexOf(seat);
  const inGame = !broke && out < 0;
  const ended = v.phase === "ended";
  const calling = v.phase === "call" && !!v.call;
  const now = !ended && (calling ? v.call!.seat === seat : place === 0);
  const next = !ended && !now && place === (calling ? 0 : 1);
  const limit = v.options.bankrupt;
  const danger = limit > 0 && n >= limit - 4;
  const slot = seat === me ? { x: MY_SLOT[0], y: MY_SLOT[1] } : seatSlot(v.seatCount, me, seat);
  const badge = ended || !inGame ? "" : now ? (calling ? "한 장!" : "지금") : next ? "다음" : `${place + 1}번째`;
  return (
    <div
      data-oc-seat={seat}
      className={`absolute z-10 flex h-[3.4rem] w-[24.5%] max-w-[8.8rem] -translate-x-1/2 -translate-y-1/2 flex-col justify-center gap-0.5 rounded-xl border-2 px-1.5 transition-colors duration-300 ${now ? "border-slate-950 bg-[#1c1503] text-white" : next ? "border-white bg-[#0a2c1c] text-white" : "border-white/30 bg-[#0a2c1c] text-white"} ${inGame ? "" : "opacity-60"}`}
      style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
    >
      {badge && (
        <span className={`absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-black leading-tight shadow sm:text-xs ${now ? "bg-amber-300 text-slate-950 ring-2 ring-slate-950" : next ? "bg-white text-slate-950" : "bg-slate-700 text-white"}`}>
          {badge}
        </span>
      )}
      {v.first === seat && v.turns <= v.seatCount && !ended && <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-rose-600 px-1.5 text-[11px] font-black text-white">🚩 선</span>}
      <div className="mt-1 flex min-w-0 items-center gap-1 text-xs font-bold sm:text-sm">
        <SeatDot seat={seat} name={seat === me ? "나" : name} className="h-4 w-4 text-[10px]" />
        <span className="truncate">{seat === me ? "내 자리" : <SeatName>{name}</SeatName>}</span>
      </div>
      <div className="flex items-center gap-1 text-sm font-black tabular-nums leading-none sm:text-base">
        {broke ? (
          <span className="text-xs text-rose-200">💸 파산</span>
        ) : out >= 0 ? (
          <span className="text-xs text-emerald-200">🏁 {out + 1}등</span>
        ) : (
          <>
            <span aria-hidden className={`h-4 w-3 rounded-[3px] border border-white/80 ${BACK_BG}`} />
            <span className={n === 1 ? "animate-[oc-pulse_0.8s_ease-in-out_infinite] rounded-md bg-amber-300 px-1.5 py-0.5 text-slate-950" : danger ? "rounded-md bg-rose-600 px-1.5 py-0.5" : ""}>{n === 1 ? "1장!" : `${n}장`}</span>
          </>
        )}
      </div>
    </div>
  );
}
