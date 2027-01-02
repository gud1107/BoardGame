"use client";

import MyTurnOverlay, { SIMULTANEOUS_LABEL } from "@/components/common/MyTurnOverlay";
import { useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  BASE_PRICE,
  bestPlan,
  buyCost,
  CARDS,
  computeRankings,
  deedCount,
  FAIR_BONUS,
  GOODS,
  GOODS_COST,
  handTotals,
  homeOf,
  isGood,
  MAX_BUYS,
  pendingSeats,
  planError,
  priceAt,
  ringDist,
  saleFame,
  scoreOf,
  stepMs,
  targetFor,
  TOWN_COUNT,
  TOWNS,
  type BuyPick,
  type CardKind,
  type EngineAction,
  type GoodKind,
  type LogEntry,
  type PeddlerState,
  type SeatIndex,
} from "./engine";
import { getPeddlerRoadSound, peddlerIntensity, peddlerSoundCues } from "./peddlerRoadSound";

export interface PeddlerRoadBoardProps {
  state: PeddlerState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#2a1f17]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/85";
const COACH_KEY = "peddler-road-coach-v1";
const SEAT_COLORS = ["#ef4444", "#3b82f6", "#eab308", "#22c55e"];
const SEAT_SHAPES = ["●", "▲", "■", "◆"];

/** Ms left in this turn by this client's own clock (negative once overdue). */
function useTurnClock(turnNo: number, total: number): number {
  const [left, setLeft] = useState({ turnNo, ms: total });
  useEffect(() => {
    const at = Date.now();
    let lastSec = Math.ceil(total / 1000);
    const tick = () => {
      const ms = total - (Date.now() - at);
      const sec = Math.ceil(ms / 1000);
      if (sec !== lastSec || ms <= 0) {
        lastSec = sec;
        setLeft({ turnNo, ms });
      }
    };
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [turnNo, total]);
  return left.turnNo === turnNo ? left.ms : total;
}

const townLabel = (t: number) => `${TOWNS[t].icon} ${TOWNS[t].name}`;
const cardLabel = (k: CardKind) => `${CARDS[k].icon} ${CARDS[k].name}`;

function logText(e: LogEntry, nameOf: (s: SeatIndex) => string): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "move":
      return `🩴 ${who} ${townLabel(e.from!)} → ${townLabel(e.town!)} (${e.n}발)`;
    case "sell":
      return `🪙 ${who} ${cardLabel(e.card!)} 판매 +${e.n}⭐`;
    case "buy":
      return `🛒 ${who} ${cardLabel(e.card!)} 구입`;
    case "trash":
      return `📒 ${who} ${cardLabel(e.card!)}을(를) 덱에서 정리`;
    case "draw":
      return `🏮 ${who} 카드 ${e.n}장 더 뽑기`;
    case "timeout":
      return `${who} ⏰ 시간 초과 — 추천대로 장사했어요`;
    case "fair":
      return `🎉 ${e.n}라운드 장날: ${townLabel(e.town!)} (판매마다 +${FAIR_BONUS})`;
    case "last":
      return `🔔 ${who} 명성 ${e.n}! 이번 라운드가 마지막이에요`;
    case "end":
      return "🏁 장이 파했어요 — 최종 정산";
    default:
      return null;
  }
}

const ERRORS: Record<string, string> = {
  far: "발걸음이 모자라요",
  coin: "냥이 모자라요",
  supply: "이 특산물이 다 떨어졌어요",
  ledger: "장부가 있어야 정리할 수 있어요",
};

type Plan = { dest: number; sell: number[]; buy: BuyPick[]; trash: number | null };

export default function PeddlerRoadBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: PeddlerRoadBoardProps) {
  const sound = getPeddlerRoadSound;
  useSoundCues(state, sound, (p, n) => peddlerSoundCues(p, n, viewerSeat));
  useSuiteBgm(sound, state.phase !== "gameOver", peddlerIntensity(state));

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const myTurn = pendingSeats(state).includes(viewerSeat);
  const step = state.step;
  const hand = useMemo(() => state.hands[viewerSeat] ?? [], [state.hands, viewerSeat]);
  const here = state.towns[viewerSeat];
  const target = targetFor(state.playerCount);

  const sellableAt = (dest: number, trash: number | null = null) => hand.map((k, i) => ({ k, i })).filter(({ k, i }) => i !== trash && isGood(k) && priceAt(state, dest, k) > 0).map(({ i }) => i);

  // ── local plan (reset every step) ──
  const [plan, setPlan] = useState<Plan>(() => ({ dest: here, sell: [], buy: [], trash: null }));
  const [trashMode, setTrashMode] = useState(false);
  const [peek, setPeek] = useState<number | null>(null);
  const [hinted, setHinted] = useState(false);
  const [localStep, setLocalStep] = useState(step);
  if (localStep !== step) {
    setLocalStep(step);
    setPlan({ dest: here, sell: sellableAt(here), buy: [], trash: null });
    setTrashMode(false);
    setHinted(false);
    setPeek(null);
  }

  // ── coach card for first-timers ──
  const [coach, setCoach] = useState(() => {
    try {
      return typeof window !== "undefined" && !window.localStorage.getItem(COACH_KEY);
    } catch {
      return false;
    }
  });
  const closeCoach = () => {
    setCoach(false);
    try {
      window.localStorage.setItem(COACH_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  // ── clock: own seat times itself out; the host covers a silent seat after a grace ──
  const total = stepMs(state);
  const remaining = useTurnClock(state.turnNo, total);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || seconds > 5 || seconds <= 0 || tickRef.current === seconds) return;
    tickRef.current = seconds;
    sound().play("tick");
  }, [myTurn, seconds, sound]);
  const timedOutRef = useRef("");
  useEffect(() => {
    if (state.phase === "gameOver" || remaining > 0) return;
    if (!myTurn && !(isHost && remaining <= -6000)) return;
    const key = `|${state.turnNo}|`;
    if (timedOutRef.current.includes(key)) return;
    timedOutRef.current += key;
    onAction({ type: "timeout", seat: state.turn, step });
  }, [remaining, myTurn, isHost, state.phase, state.turnNo, state.turn, step, onAction]);

  const totals = handTotals(hand, plan.trash);
  const spent = plan.buy.reduce((a, b) => a + buyCost(state, b), 0);
  const sales = myTurn ? saleFame(state, plan.dest, hand, plan.sell, totals.haggle) : [];
  const fameGain = sales.reduce((a, x) => a + x.price, 0);
  const err = myTurn ? planError(state, viewerSeat, plan) : null;

  function setDest(t: number) {
    if (!myTurn) {
      setPeek(t === peek ? null : t);
      return;
    }
    if (ringDist(here, t) > totals.step) {
      setPeek(t === peek ? null : t);
      return;
    }
    sound().play("select");
    setPeek(null);
    setPlan((p) => ({ ...p, dest: t, sell: sellableAt(t, p.trash), buy: p.buy.filter((b) => b !== -1) }));
    setHinted(false);
  }
  function tapCard(i: number) {
    if (!myTurn) return;
    if (trashMode) {
      sound().play("select");
      setPlan((p) => {
        const trash = p.trash === i ? null : i;
        return { ...p, trash, sell: p.sell.filter((x) => x !== trash) };
      });
      setTrashMode(false);
      return;
    }
    if (!isGood(hand[i]) || i === plan.trash || priceAt(state, plan.dest, hand[i]) <= 0) return;
    sound().play("select");
    setPlan((p) => ({ ...p, sell: p.sell.includes(i) ? p.sell.filter((x) => x !== i) : [...p.sell, i].sort((a, b) => a - b) }));
  }
  function toggleBuy(b: BuyPick) {
    if (!myTurn) return;
    const has = b === -1 ? plan.buy.lastIndexOf(-1) : plan.buy.indexOf(b);
    if (has >= 0 && b !== -1) {
      setPlan((p) => ({ ...p, buy: p.buy.filter((x) => x !== b) }));
      return;
    }
    if (plan.buy.length >= MAX_BUYS) return;
    if (buyCost(state, b) > totals.coin - spent) return;
    sound().play("select");
    setPlan((p) => ({ ...p, buy: [...p.buy, b] }));
  }
  function removeOneGoodsBuy() {
    const at = plan.buy.lastIndexOf(-1);
    if (at < 0) return;
    setPlan((p) => ({ ...p, buy: p.buy.filter((_, i) => i !== at) }));
  }
  function hint() {
    if (!myTurn) return;
    sound().play("hint");
    setPlan(bestPlan(state, viewerSeat));
    setHinted(true);
    setTrashMode(false);
  }
  function reset() {
    setPlan({ dest: here, sell: sellableAt(here), buy: [], trash: null });
    setTrashMode(false);
    setHinted(false);
  }
  function confirm() {
    if (err) return;
    onAction({ type: "turn", seat: viewerSeat, step, dest: plan.dest, sell: plan.sell, buy: plan.buy, trash: plan.trash });
  }

  const recentLog = useMemo(
    () =>
      state.log
        .map((e) => ({ e, text: logText(e, nameOf) }))
        .filter((x) => x.text)
        .slice(-9)
        .reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.log, names],
  );

  if (state.phase === "gameOver") {
    return (
      <div className="flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#3b2a1c] via-[#22180f] to-[#120c07] p-2 text-white sm:p-3">
        <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
        <RingMap state={state} viewerSeat={viewerSeat} />
      </div>
    );
  }

  const shownTown = peek ?? plan.dest;
  const goodsHere = TOWNS[plan.dest].good;
  const goodsBuys = plan.buy.filter((b) => b === -1).length;
  const guide = myTurn
    ? `① 갈 장터 고르기(🩴 ${totals.step}발) → ② 팔 물건 확인 → ③ 🪙 ${totals.coin}냥으로 최대 ${MAX_BUYS}장 사기 → 장사 마치기`
    : `${nameOf(state.turn)}의 차례… 다음 손패를 미리 보며 길을 짜 두세요`;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#3b2a1c] via-[#22180f] to-[#120c07] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} label={pendingSeats(state).length > 1 ? SIMULTANEOUS_LABEL : undefined} />
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🎒</span>
          보부상 장돌림
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">{state.round}라운드</span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">🎯 ⭐{target}</span>
          {state.lastRound && <span className="animate-pulse rounded-full bg-rose-500/70 px-2 py-0.5 text-[11px] font-bold">🔔 마지막 라운드</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>
          <SuiteSoundHud suite={sound} icon="🎒" label="Five-Day Market" preview="bigSale" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {coach && (
        <div className="rounded-2xl border border-amber-300/50 bg-amber-300/15 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-amber-100">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-amber-50/90">
            <li>
              손패 5장을 <b>한꺼번에</b> 써요. 🩴 발만큼 장터를 옮기고, 🪙 냥으로 카드를 <b>최대 2장</b> 사요.
            </li>
            <li>
              특산물은 <b>산지에서 멀수록 비싸게</b> 팔려요(1칸 1 · 2칸 3 · 3칸 5⭐). 같은 장터에 많이 팔면 값이 떨어지고, 🎉 장날 장터는 +{FAIR_BONUS}.
            </li>
            <li>
              판 물건은 덱에서 빠지고, 산 카드는 다음 섞을 때부터 손에 들어와요. 누군가 ⭐{target}에 닿으면 그 라운드로 끝!
            </li>
            <li>막히면 <b>💡 추천</b>.</li>
          </ol>
        </div>
      )}

      {/* players */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {state.fame.map((_, seat) => {
          const isTurn = state.turn === seat;
          const sc = scoreOf(state, seat);
          const goods = [...state.decks[seat], ...state.discards[seat], ...state.hands[seat]].filter(isGood).length;
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${isTurn ? "border-amber-300 bg-amber-300/15" : seat === viewerSeat ? "border-sky-300/40 bg-sky-300/10" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <SeatTag seat={seat} name={seat === viewerSeat ? `${nameOf(seat)} (나)` : nameOf(seat)} />
                <span className="flex shrink-0 items-center gap-0.5">
                  {seat === state.firstSeat && <span title="첫 차례">🎬</span>}
                  {!connectedSeats.has(seat) && <span className="text-white/55">📡</span>}
                  {isTurn && <span className="animate-pulse">👉</span>}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 tabular-nums">
                <span className="font-black text-amber-200">
                  ⭐{sc}
                  <span className="font-semibold text-white/40">/{target}</span>
                </span>
                <span className="text-white/70">{townLabel(state.towns[seat])}</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 text-white/55 tabular-nums" title="덱 · 버린 더미 · 손패 / 가진 특산물">
                <span>
                  🃏{state.decks[seat].length}·{state.discards[seat].length}·{state.hands[seat].length}
                </span>
                <span>📦{goods}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* map + prices */}
      <div className={PANEL}>
        <div className={H}>
          <span>🗺️ 장터 고리 — {myTurn ? "갈 장터를 누르세요 (밝은 곳까지 갈 수 있어요)" : "장터를 누르면 시세"}</span>
          <span className="text-amber-200/80">🎉 장날 {townLabel(state.fair)}</span>
        </div>
        <RingMap state={state} viewerSeat={viewerSeat} reach={myTurn ? totals.step : undefined} dest={myTurn ? plan.dest : undefined} peek={peek} onTown={setDest} />
        <PriceRow state={state} town={shownTown} myGoods={hand.filter(isGood) as GoodKind[]} />
      </div>

      {/* my hand */}
      <div className={`${PANEL} ${myTurn ? "border-amber-300/50" : ""}`}>
        <p className={`mb-2 rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myTurn ? "bg-amber-300/15 text-amber-50" : "bg-white/5 text-white/70"}`}>{guide}</p>
        <div className={H}>
          <span>✋ {myTurn ? "내 손패" : "다음 차례 손패"} ({hand.length}장)</span>
          <span className="tabular-nums text-white/80">
            🪙 {totals.coin - (myTurn ? spent : 0)}/{totals.coin}냥 · 🩴 {totals.step}발{totals.haggle ? ` · 🗣️+${totals.haggle}` : ""}
          </span>
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {hand.map((k, i) => {
            const selling = myTurn && plan.sell.includes(i);
            const trashed = plan.trash === i;
            const p = isGood(k) ? priceAt(state, plan.dest, k) : 0;
            return (
              <button
                key={`${i}-${k}`}
                onClick={() => tapCard(i)}
                disabled={!myTurn}
                aria-pressed={selling || trashed}
                className={`relative flex w-[3.9rem] flex-col items-center rounded-xl border-2 px-1 py-1.5 text-center transition ${
                  trashed ? "border-rose-400 bg-rose-500/20 opacity-70" : selling ? "-translate-y-1 border-amber-300 bg-amber-300/20" : trashMode ? "border-rose-300/50 bg-black/25" : "border-white/15 bg-black/25"
                }`}
              >
                <span className="text-2xl leading-none">{CARDS[k].icon}</span>
                <span className="mt-0.5 text-[11px] font-bold">{CARDS[k].name}</span>
                <span className="text-[10px] text-white/60">{isGood(k) ? (myTurn ? (p ? `여기 ${p}⭐` : "못 팖") : "특산물") : CARDS[k].text.split(" · ")[0]}</span>
                {selling && <span className="absolute -right-1 -top-1 rounded-full bg-amber-300 px-1 text-[10px] font-black text-black">팔기</span>}
                {trashed && <span className="absolute -right-1 -top-1 rounded-full bg-rose-400 px-1 text-[10px] font-black text-black">정리</span>}
              </button>
            );
          })}
        </div>
        {myTurn && hand.some((k) => CARDS[k].ledger) && (
          <div className="mt-1.5 flex justify-center">
            <button onClick={() => setTrashMode((m) => !m)} aria-pressed={trashMode} className={`rounded-full border px-3 py-1 text-[11px] ${trashMode ? "border-rose-300 bg-rose-400/25" : "border-white/20"}`}>
              📒 {trashMode ? "정리할 카드를 누르세요" : plan.trash !== null ? `정리: ${cardLabel(hand[plan.trash])} (다시 눌러 바꾸기)` : "장부로 카드 1장 정리하기 (그 카드는 이번에 못 써요)"}
            </button>
          </div>
        )}
      </div>

      {/* market */}
      <div className={PANEL}>
        <div className={H}>
          <span>🛒 장터 시장 — 최대 {MAX_BUYS}장 ({plan.buy.length}/{MAX_BUYS})</span>
          <span className="text-white/55">산 카드는 버린 더미로</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
          {state.market.map((k, i) => {
            const picked = plan.buy.includes(i);
            const afford = k !== null && buyCost(state, i) <= totals.coin - spent;
            return (
              <button
                key={i}
                onClick={() => k && toggleBuy(i)}
                disabled={!myTurn || !k || (!picked && (!afford || plan.buy.length >= MAX_BUYS))}
                aria-pressed={picked}
                className={`flex flex-col items-center rounded-xl border-2 px-1 py-1.5 text-center transition disabled:opacity-45 ${picked ? "border-emerald-300 bg-emerald-300/20" : "border-white/15 bg-black/25"}`}
              >
                {k ? (
                  <>
                    <span className="text-xl leading-none">{CARDS[k].icon}</span>
                    <span className="mt-0.5 text-[11px] font-bold">{CARDS[k].name}</span>
                    <span className="text-[10px] leading-tight text-white/65">{CARDS[k].text}</span>
                    <span className="mt-0.5 rounded-full bg-amber-300/25 px-1.5 text-[10px] font-bold text-amber-100">🪙{CARDS[k].cost}</span>
                  </>
                ) : (
                  <span className="py-4 text-[11px] text-white/40">빈 자리</span>
                )}
              </button>
            );
          })}
          <div className={`flex flex-col items-center rounded-xl border-2 border-dashed px-1 py-1.5 text-center ${goodsBuys ? "border-emerald-300 bg-emerald-300/15" : "border-amber-200/30 bg-black/20"}`}>
            <span className="text-xl leading-none">{CARDS[goodsHere].icon}</span>
            <span className="mt-0.5 text-[11px] font-bold">
              {CARDS[goodsHere].name} {goodsBuys ? `×${goodsBuys}` : ""}
            </span>
            <span className="text-[10px] leading-tight text-white/65">
              {TOWNS[plan.dest].name} 특산 · 남은 {state.goodsLeft[goodsHere]}
            </span>
            <span className="mt-0.5 flex gap-1">
              <button onClick={removeOneGoodsBuy} disabled={!myTurn || !goodsBuys} className="h-6 w-6 rounded-full border border-white/25 text-xs disabled:opacity-30" aria-label="특산물 하나 빼기">
                −
              </button>
              <button
                onClick={() => toggleBuy(-1)}
                disabled={!myTurn || plan.buy.length >= MAX_BUYS || GOODS_COST > totals.coin - spent || goodsBuys >= state.goodsLeft[goodsHere]}
                className="rounded-full bg-amber-300/25 px-1.5 text-[10px] font-bold text-amber-100 disabled:opacity-35"
              >
                🪙{GOODS_COST} 사기
              </button>
            </span>
          </div>
        </div>
      </div>

      {/* controls */}
      {myTurn && (
        <div className={`${PANEL} border-amber-300/40`}>
          <p className="mb-1.5 text-center text-[11px] text-white/80">
            {plan.dest === here ? `${townLabel(here)}에 머물기` : `${townLabel(here)} → ${townLabel(plan.dest)} (${ringDist(here, plan.dest)}발)`}
            {sales.length ? ` · 판매 ${sales.length}건 +${fameGain}⭐` : ""}
            {plan.buy.length ? ` · 구입 ${plan.buy.map((b) => (b === -1 ? CARDS[goodsHere].icon : CARDS[state.market[b]!].icon)).join("")}` : ""}
            {plan.trash !== null ? ` · 정리 ${CARDS[hand[plan.trash]].icon}` : ""}
            {err && <span className="ml-1 font-bold text-rose-300">({ERRORS[err] ?? "다시 골라 주세요"})</span>}
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            <button onClick={hint} className="rounded-xl border border-sky-300/40 bg-sky-400/15 py-2.5 text-xs font-bold text-sky-50 hover:bg-sky-400/25">
              💡 추천{hinted ? " ✓" : ""}
            </button>
            <button onClick={reset} className="rounded-xl border border-white/25 bg-white/10 py-2.5 text-xs font-bold hover:bg-white/20">
              ↺ 처음부터
            </button>
            <button onClick={confirm} disabled={!!err} className="rounded-xl bg-amber-300 py-2.5 text-xs font-black text-black hover:bg-amber-200 disabled:bg-white/15 disabled:text-white/45">
              ✅ 장사 마치기
            </button>
          </div>
        </div>
      )}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/70">
          {recentLog.map(({ e, text }) => (
            <li key={e.seq}>{text}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function SeatTag({ seat, name }: { seat: SeatIndex; name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1 font-bold">
      <span style={{ color: SEAT_COLORS[seat] }} aria-hidden>
        {SEAT_SHAPES[seat]}
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Town positions on a hexagon (viewBox 0..300 × 0..270). */
const POS: [number, number][] = Array.from({ length: TOWN_COUNT }, (_, i) => {
  const a = (-90 + i * 60) * (Math.PI / 180);
  return [150 + Math.cos(a) * 112, 131 + Math.sin(a) * 96];
});

function RingMap({ state, viewerSeat, reach, dest, peek, onTown }: { state: PeddlerState; viewerSeat: SeatIndex; reach?: number; dest?: number; peek?: number | null; onTown?: (t: number) => void }) {
  const here = state.towns[viewerSeat];
  const last = state.lastTurn;
  return (
    <svg viewBox="0 0 300 270" className="mx-auto block w-full max-w-[26rem] select-none" role="img" aria-label="장터 여섯 곳이 고리로 이어진 지도">
      {/* roads */}
      {POS.map(([x, y], i) => {
        const [x2, y2] = POS[(i + 1) % TOWN_COUNT];
        return <line key={`r${i}`} x1={x} y1={y} x2={x2} y2={y2} stroke="#c8a165" strokeWidth={7} strokeLinecap="round" strokeDasharray="2 9" opacity={0.75} />;
      })}
      {/* last move */}
      {last && last.from !== last.to && (
        <line x1={POS[last.from][0]} y1={POS[last.from][1]} x2={POS[last.to][0]} y2={POS[last.to][1]} stroke={SEAT_COLORS[last.seat]} strokeWidth={3} strokeDasharray="6 5" opacity={0.7} />
      )}
      {POS.map(([x, y], t) => {
        const reachable = reach !== undefined && ringDist(here, t) <= reach;
        const isDest = dest === t;
        const fair = state.fair === t;
        const peddlers = state.towns.map((tt, seat) => ({ tt, seat })).filter((p) => p.tt === t);
        return (
          <g key={t} onClick={() => onTown?.(t)} style={{ cursor: onTown ? "pointer" : "default" }} role="button" aria-label={`${TOWNS[t].name}${fair ? " (장날)" : ""}${reachable ? " — 갈 수 있음" : ""}`}>
            <circle cx={x} cy={y} r={30} fill="transparent" />
            {isDest && <circle cx={x} cy={y} r={29} fill="none" stroke="#fde047" strokeWidth={4} />}
            {peek === t && !isDest && <circle cx={x} cy={y} r={29} fill="none" stroke="#38bdf8" strokeWidth={3} />}
            <circle cx={x} cy={y} r={24} fill={reachable ? "#7c5a2e" : reach !== undefined ? "#3a2a1a" : "#5b4326"} stroke={reachable ? "#fcd34d" : "#a07b47"} strokeWidth={reachable ? 2.5 : 1.5} opacity={reach !== undefined && !reachable ? 0.65 : 1} />
            <text x={x} y={y - 3} textAnchor="middle" fontSize={17}>
              {TOWNS[t].icon}
            </text>
            <text x={x} y={y + 13} textAnchor="middle" fontSize={10} fontWeight={700} fill="#fef3c7">
              {TOWNS[t].name}
            </text>
            <text x={x + 21} y={y - 15} textAnchor="middle" fontSize={13}>
              {CARDS[TOWNS[t].good].icon}
            </text>
            {fair && (
              <text x={x - 22} y={y - 15} textAnchor="middle" fontSize={13}>
                🎉
              </text>
            )}
            {peddlers.map((p, k) => (
              <text key={p.seat} x={x - 12 + k * 9} y={y + 37} textAnchor="middle" fontSize={13} fontWeight={900} fill={SEAT_COLORS[p.seat]} stroke="#111" strokeWidth={0.6}>
                {SEAT_SHAPES[p.seat]}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** Sale prices of every goods at one town (산지 = home: not sold there). */
function PriceRow({ state, town, myGoods }: { state: PeddlerState; town: number; myGoods: GoodKind[] }) {
  return (
    <div className="mt-1 rounded-xl bg-black/30 p-1.5 text-[11px]">
      <div className="mb-1 font-bold text-amber-100">
        💹 {townLabel(town)} 시세{state.fair === town ? ` (🎉 장날 +${FAIR_BONUS} 포함)` : ""}
      </div>
      <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
        {GOODS.map((g) => {
          const p = priceAt(state, town, g);
          const glut = state.glut[town][homeOf(g)];
          const base = BASE_PRICE[ringDist(town, homeOf(g))];
          const mine = myGoods.includes(g);
          return (
            <span key={g} className={`flex items-center justify-between gap-1 rounded-md px-1.5 py-0.5 ${mine ? "bg-amber-300/25 font-bold" : "bg-white/5"}`} title={glut ? `최근 판매로 −${glut}` : undefined}>
              <span>{CARDS[g].icon}</span>
              <span className="tabular-nums">{p ? `${p}⭐${glut ? ` ↓${Math.min(glut, base - 1)}` : ""}` : "산지"}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: PeddlerState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 장이 파했어요 — 최종 결과</div>
      <div className="flex flex-col gap-2">
        {ranks.map((r) => {
          const t = state.statTally[r.seat] ?? {};
          return (
            <div key={r.seat} className={`flex flex-col gap-1 rounded-xl px-2 py-2 text-sm font-bold ${r.seat === viewerSeat ? "bg-amber-300/15" : "bg-black/25"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1">
                  {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatTag seat={r.seat} name={nameOf(r.seat)} />
                </span>
                <span className="shrink-0 tabular-nums">⭐{r.score}</span>
              </div>
              <div className="text-[11px] font-semibold text-white/60">
                🪙 판매 {t.sales ?? 0}건 {t.saleFame ?? 0}⭐ · 📜 증서 {deedCount(state, r.seat)}장 · 🩴 {t.steps ?? 0}발 · 최고 한 건 {t.maxSale ?? 0}⭐
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-center text-[10px] text-white/50">동점이면 판매 건수가 많은 사람이 앞서요. 뒷 순번은 시작 명성을 조금 받고 시작했어요.</p>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-300 py-2.5 text-sm font-bold text-black hover:bg-amber-200">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
