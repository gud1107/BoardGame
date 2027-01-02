"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  autoBid,
  autoPlay,
  computeRankings,
  estimateTricks,
  exactBonus,
  handSize,
  legalCards,
  pendingSeats,
  ROUNDS,
  sortHand,
  stepMs,
  SUITS,
  TOPPINGS,
  toppingOf,
  winningIndex,
  type Card,
  type EngineAction,
  type LogEntry,
  type SeatIndex,
  type Topping,
  type TrickState,
} from "./engine";
import { getMidnightTrickSound, trickIntensity, trickSoundCues } from "./midnightTrickSound";

export interface MidnightTrickBoardProps {
  state: TrickState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#141a33]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-indigo-100/85";
const SEAT_SHAPES = ["●", "▲", "■", "◆", "★", "✚"];
const SEAT_COLORS = ["#f472b6", "#38bdf8", "#facc15", "#4ade80", "#c084fc", "#fb923c"];
const COACH_KEY = "midnight-trick-coach-v1";

/** Ms left in this step by this client's own clock (negative once overdue). */
function useStepClock(step: number, total: number): number {
  const [left, setLeft] = useState({ step, ms: total });
  useEffect(() => {
    const at = Date.now();
    let lastSec = Math.ceil(total / 1000);
    const tick = () => {
      const ms = total - (Date.now() - at);
      const sec = Math.ceil(ms / 1000);
      if (sec !== lastSec || ms <= 0) {
        lastSec = sec;
        setLeft({ step, ms });
      }
    };
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [step, total]);
  return left.step === step ? left.ms : total;
}

const cardName = (c: Card) => `${SUITS[c.suit].name} ${c.rank}`;

function logText(e: LogEntry, nameOf: (s: SeatIndex) => string, toppingOrder: TrickState["toppingOrder"]): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "round": {
      const top = TOPPINGS[toppingOrder[(e.round ?? 1) - 1]];
      return `🌙 ${e.round}라운드 — 손패 ${handSize(e.round ?? 1)}장 · 토핑 ${top ? `${top.emoji} ${top.name}` : ""}`;
    }
    case "bids":
      return `🎯 예측 공개 — 합계 ${e.n} (이번 판 트릭 ${handSize(e.round ?? 1)}개)`;
    case "trick":
      return `🏆 ${who} ${e.n}번째 트릭 가져감 (${e.card ? `${SUITS[e.card.suit].emoji}${e.card.rank}` : ""})`;
    case "timeout":
      return `${who} ⏰ 시간 초과 — 자동으로 진행했어요`;
    case "score":
      return `${who} ${e.round}라운드 +${e.n}점`;
    case "end":
      return "🏁 야식 끝! 게임 종료";
    default:
      return null;
  }
}

export default function MidnightTrickBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: MidnightTrickBoardProps) {
  const sound = getMidnightTrickSound;
  useSoundCues(state, sound, (p, n) => trickSoundCues(p, n, viewerSeat));
  useSuiteBgm(sound, state.phase !== "gameOver", trickIntensity(state));

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(state);
  const myPending = pending.includes(viewerSeat);
  const step = state.step;
  const top = toppingOf(state);
  const hand = useMemo(() => sortHand(state.hands[viewerSeat] ?? []), [state.hands, viewerSeat]);
  const legal = useMemo(() => new Set(state.phase === "play" && myPending ? legalCards(state, viewerSeat).map((c) => c.id) : []), [state, viewerSeat, myPending]);
  const n = handSize(state.round);

  // ── local selection (reset every step) ──
  const [selId, setSelId] = useState<number | null>(null);
  const [bidSel, setBidSel] = useState<number | null>(null);
  const [hinted, setHinted] = useState(false);
  const [localStep, setLocalStep] = useState(step);
  if (localStep !== step) {
    setLocalStep(step);
    setSelId(null);
    setBidSel(null);
    setHinted(false);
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

  // ── clock: own seat times itself out; the host covers silent seats after a grace ──
  const total = stepMs(state);
  const remaining = useStepClock(step, total);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || seconds > 5 || seconds <= 0 || tickRef.current === seconds) return;
    tickRef.current = seconds;
    sound().play("tick");
  }, [myPending, seconds, sound]);
  const timedOutRef = useRef("");
  useEffect(() => {
    if (state.phase === "gameOver" || remaining > 0) return;
    const seats = myPending ? [viewerSeat] : [];
    if (isHost && remaining <= -6000) for (const s of pending) if (s !== viewerSeat) seats.push(s);
    for (const seat of seats) {
      const key = `|${step}:${seat}|`;
      if (timedOutRef.current.includes(key)) continue;
      timedOutRef.current += key;
      // a selected-but-unconfirmed choice still counts
      if (seat === viewerSeat && state.phase === "bid" && bidSel !== null) onAction({ type: "bid", seat, step, bid: bidSel });
      else if (seat === viewerSeat && state.phase === "play" && selId !== null && legal.has(selId)) onAction({ type: "play", seat, step, cardId: selId });
      else onAction({ type: "timeout", seat, step });
    }
  }, [remaining, myPending, isHost, pending, state.phase, step, viewerSeat, onAction, selId, bidSel, legal]);

  const estimate = useMemo(() => estimateTricks(state.hands[viewerSeat] ?? [], top, state.playerCount), [state.hands, viewerSeat, top, state.playerCount]);
  const bidsOpen = state.phase === "play";
  const myBid = state.bids[viewerSeat];

  function hint() {
    if (!myPending) return;
    sound().play("hint");
    if (state.phase === "bid") setBidSel(autoBid(state, viewerSeat));
    else setSelId(autoPlay(state, viewerSeat));
    setHinted(true);
  }
  function chooseBid(b: number) {
    if (!myPending || state.phase !== "bid") return;
    sound().play("select");
    setBidSel(b);
    setHinted(false);
  }
  function confirmBid() {
    if (bidSel === null || !myPending) return;
    onAction({ type: "bid", seat: viewerSeat, step, bid: bidSel });
  }
  function tapCard(c: Card) {
    if (!myPending || state.phase !== "play" || !legal.has(c.id)) return;
    if (selId === c.id) {
      onAction({ type: "play", seat: viewerSeat, step, cardId: c.id });
      return;
    }
    sound().play("select");
    setSelId(c.id);
    setHinted(false);
  }
  function confirmPlay() {
    if (selId === null || !myPending || !legal.has(selId)) return;
    onAction({ type: "play", seat: viewerSeat, step, cardId: selId });
  }

  const recentLog = useMemo(
    () =>
      state.log
        .map((e) => ({ e, text: logText(e, nameOf, state.toppingOrder) }))
        .filter((x) => x.text)
        .slice(-7)
        .reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.log, names],
  );

  if (state.phase === "gameOver") {
    return (
      <div className="flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#1e1b4b] via-[#111531] to-[#0a0c1c] p-2 text-white sm:p-3">
        <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
      </div>
    );
  }

  // what the viewer still needs this round
  const need = myBid !== null && myBid !== undefined ? myBid - state.taken[viewerSeat] : null;
  const needText =
    need === null || !bidsOpen
      ? null
      : need > 0
        ? `🎯 ${need}개 더 가져와야 해요`
        : need === 0
          ? "✅ 딱 맞췄어요 — 이제 트릭을 피하세요!"
          : `💥 ${-need}개 초과 — 이번 판 보너스는 놓쳤어요`;
  const winIdx = winningIndex(state.trick, top);
  const guide =
    state.phase === "bid"
      ? myPending
        ? bidSel === null
          ? `① 이번 판 트릭을 몇 개 가져갈지 예측해요 (0~${n})`
          : `② ${bidSel}개 — 🎯 예측 확정을 누르면 잠겨요 (다른 사람에겐 공개 전까지 비밀)`
        : `✔ 예측 완료! 다른 사람 기다리는 중… (${pending.length}명 남음)`
      : myPending
        ? selId === null
          ? state.trick.length
            ? `내 차례 — ${SUITS[state.trick[0].card.suit].emoji} ${SUITS[state.trick[0].card.suit].name}가 있으면 꼭 내야 해요`
            : "내 차례 — 아무 카드나 먼저 내요(선)"
          : "② 같은 카드를 한 번 더 누르거나 🍽 내기"
        : `${nameOf(state.turn)} 차례…`;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1e1b4b] via-[#111531] to-[#0a0c1c] p-2 text-white sm:p-3">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🌙</span>
          야식 트릭
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">
            {state.round}/{ROUNDS}라운드 · 손패 {n}장
          </span>
          {state.phase === "play" && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">
              {Math.min(state.trickNo, n)}/{n}번째 트릭
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>
          <SuiteSoundHud suite={sound} icon="🌙" label="Midnight Delivery" preview="reveal" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {coach && (
        <div className="rounded-2xl border border-indigo-300/50 bg-indigo-300/15 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-indigo-100">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-indigo-50/90">
            <li>
              손패를 보고 이번 판 <b>트릭을 몇 개 가져갈지</b> 몰래 예측해요. 모두 정하면 동시에 공개!
            </li>
            <li>
              차례대로 1장씩 내요. 먼저 나온 무늬가 있으면 <b>꼭 같은 무늬</b>를 내야 해요. 가장 높은 숫자가 트릭을 가져가요.
            </li>
            <li>
              🌙 <b>토핑 카드</b>가 매 라운드 규칙을 바꿔요 — 으뜸패(⭐)는 어떤 무늬도 이겨요.
            </li>
            <li>
              트릭 1개 = 1점, 예측을 <b>정확히</b> 맞히면 보너스 {exactBonus(0)}+2×예측. 막히면 <b>💡 추천</b>.
            </li>
          </ol>
        </div>
      )}

      {/* topping of the round */}
      <div className="flex items-center gap-2.5 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-amber-400/20 to-indigo-400/10 p-2.5">
        <span className="text-3xl leading-none">{top.emoji}</span>
        <div className="min-w-0">
          <div className="text-sm font-black text-amber-100">
            이번 판 토핑: {top.name}
            {top.trump && (
              <span className="ml-1.5 rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-black text-black">
                ⭐ 으뜸패 {SUITS[top.trump].shape} {SUITS[top.trump].name}
              </span>
            )}
          </div>
          <div className="text-[11px] text-amber-50/80">{top.rule}</div>
        </div>
      </div>

      {/* players */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {Array.from({ length: state.playerCount }, (_, seat) => {
          const bid = state.bids[seat];
          const isTurn = state.phase === "play" && state.turn === seat;
          const made = bidsOpen && bid !== null && state.taken[seat] === bid;
          const over = bidsOpen && bid !== null && state.taken[seat] > bid;
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${isTurn ? "border-amber-300 bg-amber-300/15" : seat === viewerSeat ? "border-indigo-300/40 bg-indigo-300/10" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <SeatTag seat={seat} name={seat === viewerSeat ? `${nameOf(seat)} (나)` : nameOf(seat)} />
                <span className="flex shrink-0 items-center gap-0.5">
                  {seat === state.starter && <span title="이번 라운드 선">🎬</span>}
                  {!connectedSeats.has(seat) && <span className="text-white/55">📡</span>}
                  {isTurn && <span className="animate-pulse">👉</span>}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 tabular-nums">
                <span>
                  {state.phase === "bid" ? (
                    bid === null ? (
                      "🤔 예측 중"
                    ) : seat === viewerSeat ? (
                      `🎯 ${bid} (비밀)`
                    ) : (
                      "✔ 예측 완료"
                    )
                  ) : (
                    <span className={made ? "font-bold text-emerald-300" : over ? "font-bold text-rose-300" : ""}>
                      🍽 {state.taken[seat]} / 🎯 {bid}
                      {made ? " ✓" : over ? " ✗" : ""}
                    </span>
                  )}
                </span>
                <span className="text-white/60">{state.totals[seat]}점</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* the table */}
      <div className={PANEL}>
        <div className={H}>
          <span>🍽 테이블</span>
          {state.trick.length > 0 && (
            <span className="font-normal text-white/60">
              먼저 나온 무늬 {SUITS[state.trick[0].card.suit].emoji} {SUITS[state.trick[0].card.suit].name}
            </span>
          )}
        </div>
        {state.phase === "bid" ? (
          <p className="py-3 text-center text-xs text-white/60">모두 예측을 마치면 {nameOf(state.starter)}부터 카드를 내요.</p>
        ) : state.trick.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-1.5">
            {state.trick.map((p, i) => (
              <div key={p.card.id} className="flex flex-col items-center gap-0.5">
                <CardFace card={p.card} topping={top} small highlight={i === winIdx} />
                <span className="max-w-[4.5rem] truncate text-[10px] text-white/70"><SeatName>{nameOf(p.seat)}</SeatName></span>
                {i === winIdx && <span className="text-[9px] font-bold text-amber-200">지금 1등</span>}
              </div>
            ))}
          </div>
        ) : state.lastTrick ? (
          <div className="flex flex-col items-center gap-1">
            <div className="flex flex-wrap justify-center gap-1.5 opacity-80">
              {state.lastTrick.plays.map((p) => (
                <div key={p.card.id} className="flex flex-col items-center gap-0.5">
                  <CardFace card={p.card} topping={top} small highlight={p.seat === state.lastTrick!.winner} />
                  <span className="max-w-[4.5rem] truncate text-[10px] text-white/60"><SeatName>{nameOf(p.seat)}</SeatName></span>
                </div>
              ))}
            </div>
            <p className="text-[11px] font-bold text-amber-200">🏆 {nameOf(state.lastTrick.winner)} 가져감 → 다음 선</p>
          </div>
        ) : (
          <p className="py-3 text-center text-xs text-white/60">{nameOf(state.turn)}이(가) 첫 카드를 내요.</p>
        )}
      </div>

      {/* my hand + controls */}
      <div className={PANEL}>
        <div className={H}>
          <span>🃏 내 손패</span>
          {needText ? <span className="font-normal text-white/80">{needText}</span> : state.phase === "bid" && <span className="font-normal text-white/60">💭 이 손패의 기대 트릭 ≈ {estimate.toFixed(1)}개</span>}
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {hand.map((c) => {
            const canPlay = legal.has(c.id);
            return (
              <button
                key={c.id}
                onClick={() => tapCard(c)}
                disabled={!canPlay}
                aria-pressed={selId === c.id}
                aria-label={`${cardName(c)}${top.trump === c.suit ? " (으뜸패)" : ""}${state.phase === "play" && myPending && !canPlay ? " — 지금은 낼 수 없어요" : ""}`}
                className={`transition ${selId === c.id ? "-translate-y-2" : canPlay ? "hover:-translate-y-1" : ""} ${state.phase === "play" && myPending && !canPlay ? "opacity-35" : ""}`}
              >
                <CardFace card={c} topping={top} highlight={selId === c.id} />
              </button>
            );
          })}
          {!hand.length && <p className="py-2 text-xs text-white/50">손패를 다 냈어요</p>}
        </div>
        <p className={`mt-2 rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myPending ? "bg-amber-300/15 text-amber-50" : "bg-white/5 text-white/70"}`}>{guide}</p>

        {state.phase === "bid" && myPending && (
          <div className="mt-2 flex flex-col gap-1.5">
            <div className="flex flex-wrap justify-center gap-1.5">
              {Array.from({ length: n + 1 }, (_, b) => (
                <button
                  key={b}
                  onClick={() => chooseBid(b)}
                  aria-pressed={bidSel === b}
                  className={`h-11 min-w-11 rounded-xl border-2 px-2 text-base font-black tabular-nums transition ${bidSel === b ? "border-amber-300 bg-amber-300 text-black" : "border-white/20 bg-white/5 hover:border-white/40"}`}
                >
                  {b}
                </button>
              ))}
            </div>
            <p className="text-center text-[10px] text-white/55">
              맞히면 +{bidSel === null ? `${exactBonus(0)}+2×예측` : exactBonus(bidSel) * top.bonusMul}
              {top.bonusMul > 1 ? " (곱빼기 2배!)" : ""} · 트릭 1개마다 +1
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button onClick={hint} className="rounded-xl border border-sky-300/40 bg-sky-400/15 py-2.5 text-xs font-bold text-sky-50 hover:bg-sky-400/25" title="손패로 기대되는 트릭 수를 골라줘요">
                💡 추천{hinted ? " ✓" : ""}
              </button>
              <button onClick={confirmBid} disabled={bidSel === null} className="rounded-xl bg-amber-300 py-2.5 text-xs font-black text-black hover:bg-amber-200 disabled:bg-white/15 disabled:text-white/45">
                🎯 예측 확정
              </button>
            </div>
          </div>
        )}
        {state.phase === "play" && myPending && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button onClick={hint} className="rounded-xl border border-sky-300/40 bg-sky-400/15 py-2.5 text-xs font-bold text-sky-50 hover:bg-sky-400/25" title="예측에 맞춰 낼 카드를 골라줘요">
              💡 추천{hinted ? " ✓" : ""}
            </button>
            <button onClick={confirmPlay} disabled={selId === null} className="rounded-xl bg-amber-300 py-2.5 text-xs font-black text-black hover:bg-amber-200 disabled:bg-white/15 disabled:text-white/45">
              🍽 내기
            </button>
          </div>
        )}
      </div>

      {/* score sheet */}
      {state.history.length > 0 && (
        <details className={PANEL} open={state.phase === "bid" && state.round > 1}>
          <summary className="cursor-pointer text-xs font-bold text-indigo-100/85">🧾 라운드별 점수 (누르면 접혀요)</summary>
          <ScoreSheet state={state} nameOf={nameOf} viewerSeat={viewerSeat} />
        </details>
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

/** A card: suit stripe + shape symbol + emoji + rank (never colour alone). */
function CardFace({ card, topping, small, highlight }: { card: Card; topping: Topping; small?: boolean; highlight?: boolean }) {
  const s = SUITS[card.suit];
  const trump = topping.trump === card.suit;
  return (
    <span
      className={`relative flex flex-col items-center justify-center rounded-lg border-2 bg-[#fdf8ef] text-black shadow-md ${small ? "h-[62px] w-[44px]" : "h-[84px] w-[58px]"} ${highlight ? "border-amber-400 ring-2 ring-amber-300" : "border-white/30"}`}
    >
      <span className="absolute left-0 right-0 top-0 h-1.5 rounded-t-[6px]" style={{ background: s.color }} aria-hidden />
      <span className={`absolute left-1 top-1.5 font-black leading-none ${small ? "text-[10px]" : "text-[11px]"}`} style={{ color: s.color }} aria-hidden>
        {s.shape}
      </span>
      {trump && (
        <span className="absolute right-0.5 top-1.5 text-[10px] leading-none" aria-hidden>
          ⭐
        </span>
      )}
      <span className={`${small ? "text-lg" : "text-2xl"} leading-none`}>{s.emoji}</span>
      <span className={`${small ? "text-base" : "text-xl"} font-black leading-none tabular-nums`}>{card.rank}</span>
      {!small && <span className="text-[9px] font-semibold text-black/55">{s.name}</span>}
    </span>
  );
}

function ScoreSheet({ state, nameOf, viewerSeat }: { state: TrickState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex }) {
  return (
    <div className="mt-1.5 overflow-x-auto">
      <table className="w-full border-collapse text-[11px] tabular-nums">
        <thead>
          <tr className="text-white/60">
            <th className="px-1 py-0.5 text-left font-semibold">이름</th>
            {state.history.map((h, i) => (
              <th key={i} className="px-1 py-0.5 font-semibold" title={TOPPINGS[h.topping].name}>
                {i + 1}
                {TOPPINGS[h.topping].emoji}
              </th>
            ))}
            <th className="px-1 py-0.5 font-semibold">합계</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: state.playerCount }, (_, seat) => (
            <tr key={seat} className={seat === viewerSeat ? "bg-indigo-300/10" : ""}>
              <td className="max-w-[6rem] px-1 py-0.5">
                <SeatTag seat={seat} name={nameOf(seat)} />
              </td>
              {state.history.map((h, i) => {
                const ok = h.bids[seat] === h.taken[seat];
                return (
                  <td key={i} className="px-1 py-0.5 text-center" title={`예측 ${h.bids[seat]} · 가져감 ${h.taken[seat]}`}>
                    <span className={ok ? "font-bold text-emerald-300" : "text-white/70"}>
                      {h.scores[seat]}
                      {ok ? "✓" : ""}
                    </span>
                    <span className="block text-[9px] text-white/45">
                      {h.taken[seat]}/{h.bids[seat]}
                    </span>
                  </td>
                );
              })}
              <td className="px-1 py-0.5 text-center font-black">{state.totals[seat]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[10px] text-white/50">칸 아래 숫자 = 가져감/예측 · ✓ = 정확히 맞힘</p>
    </div>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: TrickState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 야식 끝 — 최종 결과</div>
      <div className="flex flex-col gap-2">
        {ranks.map((r) => (
          <div key={r.seat} className={`flex items-center justify-between gap-2 rounded-xl px-2 py-2 text-sm font-bold ${r.seat === viewerSeat ? "bg-amber-300/15" : "bg-black/25"}`}>
            <span className="flex min-w-0 items-center gap-1">
              {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatTag seat={r.seat} name={nameOf(r.seat)} />
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="text-[11px] font-semibold text-emerald-300">
                ✓ {r.exact}/{ROUNDS}
              </span>
              <span className="tabular-nums">{r.score}점</span>
            </span>
          </div>
        ))}
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs font-bold text-indigo-100/85">🧾 라운드별 점수</summary>
        <ScoreSheet state={state} nameOf={nameOf} viewerSeat={viewerSeat} />
      </details>
      <p className="mt-2 text-center text-[10px] text-white/50">동점이면 예측을 정확히 맞힌 라운드가 많은 사람이 앞서요.</p>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
