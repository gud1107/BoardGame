"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  autoPick,
  computeRankings,
  countFoods,
  DISHES,
  FOOD_IDS,
  handSizeFor,
  immediateGain,
  orderMet,
  ORDERS,
  orderText,
  passDir,
  passTarget,
  pendingSeats,
  pickMs,
  ROUNDS,
  scoreAll,
  TUNING,
  type Card,
  type EngineAction,
  type Food,
  type LogEntry,
  type LunchState,
  type SeatIndex,
  type TrayScore,
} from "./engine";
import { getLunchboxShopSound, lunchIntensity, lunchSoundCues } from "./lunchboxShopSound";

export interface LunchboxShopBoardProps {
  state: LunchState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#2a1d14]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-orange-100/85";
const SEAT_SHAPES = ["●", "▲", "■", "◆", "★", "✚", "⬟"];
const SEAT_COLORS = ["#f472b6", "#38bdf8", "#facc15", "#4ade80", "#c084fc", "#fb923c", "#2dd4bf"];
const COACH_KEY = "lunchbox-shop-coach-v1";
const ROUND_NAMES = ["아침 장사", "점심 장사", "저녁 장사"];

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

function logText(e: LogEntry, nameOf: (s: SeatIndex) => string): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "round":
      return `🍱 ${e.round}라운드 ${ROUND_NAMES[(e.round ?? 1) - 1] ?? ""} — 새 반찬 카드를 나눠 받았어요`;
    case "timeout":
      return `${who} ⏰ 시간 초과 — 자동으로 담았어요`;
    case "score":
      return `${who} ${e.round}라운드 도시락 ${e.n}점`;
    case "end":
      return "🏁 영업 끝! 게임 종료";
    default:
      return null;
  }
}

function cardLabel(c: Card): string {
  const d = DISHES[c.dish];
  return c.dish === "order" ? `${d.name} (${orderText(c.order!)})` : `${d.name} (${d.colorName})`;
}

export default function LunchboxShopBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: LunchboxShopBoardProps) {
  const sound = getLunchboxShopSound;
  useSoundCues(state, sound, (p, n) => lunchSoundCues(p, n, viewerSeat));
  useSuiteBgm(sound, state.phase !== "gameOver", lunchIntensity(state));

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(state);
  const myPending = pending.includes(viewerSeat);
  const step = state.step;
  const hand = useMemo(() => state.hands[viewerSeat] ?? [], [state.hands, viewerSeat]);
  const chosenId = state.chosen[viewerSeat];

  // ── local selection (reset every pick) ──
  const [selId, setSelId] = useState<number | null>(null);
  const [hinted, setHinted] = useState(false);
  const [pickStep, setPickStep] = useState(step);
  if (pickStep !== step) {
    setPickStep(step);
    setSelId(null);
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
  const total = pickMs(state.round, state.pick);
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
      // a selected-but-unconfirmed card still counts
      if (seat === viewerSeat && selId !== null && hand.some((c) => c.id === selId)) onAction({ type: "pick", seat, step, cardId: selId });
      else onAction({ type: "timeout", seat, step });
    }
  }, [remaining, myPending, isHost, pending, state.phase, step, viewerSeat, onAction, selId, hand]);

  const scores = useMemo(() => scoreAll(state.trays), [state.trays]);
  const myTray = state.trays[viewerSeat] ?? [];
  const myScore = scores[viewerSeat];
  const gains = useMemo(() => new Map(hand.map((c) => [c.id, immediateGain(state, viewerSeat, c)])), [hand, state, viewerSeat]);
  const nextSeat = passTarget(state, viewerSeat);
  const fromSeat = (viewerSeat - passDir(state.round) + state.playerCount) % state.playerCount;

  function select(c: Card) {
    if (!myPending) return;
    sound().play("select");
    setSelId(c.id);
    setHinted(false);
  }
  function hint() {
    if (!myPending) return;
    sound().play("hint");
    setSelId(autoPick(state, viewerSeat));
    setHinted(true);
  }
  function confirm() {
    if (selId === null || !myPending) return;
    sound().play("keep");
    onAction({ type: "pick", seat: viewerSeat, step, cardId: selId });
  }

  const recentLog = useMemo(
    () =>
      state.log
        .map((e) => ({ e, text: logText(e, nameOf) }))
        .filter((x) => x.text)
        .slice(-6)
        .reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.log, names],
  );

  if (state.phase === "gameOver") {
    return (
      <div className="flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#3b2616] via-[#25180f] to-[#150e09] p-2 text-white sm:p-3">
        <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
      </div>
    );
  }

  const selCard = hand.find((c) => c.id === selId) ?? null;
  const keptThisPick = chosenId !== null ? hand.find((c) => c.id === chosenId) : null;
  const guide = !myPending
    ? `✔ ${keptThisPick ? `${DISHES[keptThisPick.dish].emoji} ${DISHES[keptThisPick.dish].name}` : "카드"}를 담았어요! 다른 사장님 기다리는 중… (${pending.length}명 남음)`
    : selCard
      ? `② ${DISHES[selCard.dish].emoji} ${DISHES[selCard.dish].name} — 🍱 담기를 누르면 확정돼요`
      : `① 손패에서 도시락에 담을 카드 1장을 골라요 (남은 ${hand.length}장)`;
  const lastRound = state.history[state.history.length - 1];

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#3b2616] via-[#25180f] to-[#150e09] p-2 text-white sm:p-3">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🍱</span>
          도시락 가게
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-orange-100">
            {state.round}/{ROUNDS} {ROUND_NAMES[state.round - 1]}
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-orange-100">
            {state.pick}/{handSizeFor(state.playerCount) - 1}번째 고르기
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>
          <SuiteSoundHud suite={sound} icon="🍱" label="Lunch Rush" preview="set" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {coach && (
        <div className="rounded-2xl border border-orange-300/50 bg-orange-300/15 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-orange-100">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-orange-50/90">
            <li>
              손패에서 <b>1장</b>을 골라 내 도시락에 담아요. 모두 동시에 골라요.
            </li>
            <li>
              다 고르면 <b>남은 손패를 옆 사람에게 넘기고</b>, 옆 사람 손패를 받아요. 손패가 바닥날 때까지 반복!
            </li>
            <li>반찬마다 점수 내는 법이 달라요(아래 📋 점수표). 카드 위 <b>+숫자</b>는 지금 담으면 바로 늘어나는 점수예요.</li>
            <li>
              라운드가 끝나면 도시락을 채점하고 비워요. {ROUNDS}라운드 합계가 가장 높은 사장님이 우승! 막히면 <b>💡 추천</b>.
            </li>
          </ol>
        </div>
      )}

      {/* last round summary (open at the start of a new round) */}
      {lastRound && (
        <details className={PANEL} open={state.pick <= 2}>
          <summary className="cursor-pointer text-xs font-bold text-orange-100/85">🧾 {state.history.length}라운드 정산 (누르면 접혀요)</summary>
          <div className="mt-1.5 flex flex-col gap-1">
            {lastRound.scores
              .map((sc, seat) => ({ sc, seat }))
              .sort((a, b) => b.sc.total - a.sc.total)
              .map(({ sc, seat }) => (
                <div key={seat} className={`flex flex-wrap items-center gap-1 rounded-lg px-2 py-1 text-[11px] ${seat === viewerSeat ? "bg-orange-300/15" : "bg-black/25"}`}>
                  <SeatTag seat={seat} name={nameOf(seat)} />
                  <span className="ml-auto font-black tabular-nums">+{sc.total}</span>
                  <ScoreChips sc={sc} />
                </div>
              ))}
          </div>
        </details>
      )}

      {/* hand */}
      <div className={PANEL}>
        <div className={H}>
          <span>🃏 내 손패 — 1장을 담아요</span>
          <span className="font-normal text-white/60">
            다 고르면 {passDir(state.round) > 0 ? "➡️" : "⬅️"} {nameOf(nextSeat)}에게 넘겨요
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 min-[400px]:grid-cols-4 sm:grid-cols-5">
          {hand.map((c) => {
            const d = DISHES[c.dish];
            const sel = myPending ? selId === c.id : chosenId === c.id;
            const g = gains.get(c.id) ?? 0;
            const met = c.dish === "order" ? orderMet(c.order!, countFoods(myTray)) : false;
            return (
              <button
                key={c.id}
                onClick={() => select(c)}
                disabled={!myPending}
                aria-pressed={sel}
                aria-label={`${cardLabel(c)} — ${d.short}${c.dish !== "order" ? `, 지금 담으면 ${g >= 0 ? "+" : ""}${g}점` : ""}`}
                className={`relative flex min-h-[104px] flex-col items-center gap-0.5 rounded-xl border-2 px-1 pb-1.5 pt-2 text-center shadow-md transition ${
                  sel ? "-translate-y-1 border-orange-300 bg-orange-100 text-black" : "border-white/20 bg-[#fdf6ec] text-black hover:-translate-y-0.5"
                } ${!myPending && !sel ? "opacity-50" : ""}`}
              >
                <span className="absolute left-0 right-0 top-0 h-1.5 rounded-t-[10px]" style={{ background: d.color }} aria-hidden />
                <span className="text-3xl leading-none">{d.emoji}</span>
                <span className="text-[12px] font-black leading-tight">{d.name}</span>
                {c.dish === "order" ? (
                  <span className="text-[11px] font-bold leading-tight">{orderText(c.order!)}</span>
                ) : (
                  <span className="text-[9px] font-semibold leading-tight text-black/55">{d.colorName}</span>
                )}
                <span className="text-[9px] leading-tight text-black/60">{d.short}</span>
                {c.dish === "rice" ? (
                  <span className="absolute right-1 top-2 rounded bg-black/15 px-1 text-[9px] font-black text-black/70" title={`지금 순위 기준 ${g >= 0 ? "+" : ""}${g}점 — 라운드 끝에 다시 비교해요`}>
                    <span className="sm:hidden">1등?</span>
                    <span className="hidden sm:inline">1등 다툼</span>
                  </span>
                ) : c.dish !== "order" ? (
                  <span className={`absolute right-1 top-2 rounded px-1 text-[10px] font-black ${g > 0 ? "bg-emerald-600 text-white" : g < 0 ? "bg-rose-600 text-white" : "bg-black/15 text-black/60"}`}>{g > 0 ? `+${g}` : g}</span>
                ) : (
                  <span className={`absolute right-1 top-2 rounded px-1 text-[9px] font-black ${met ? "bg-emerald-600 text-white" : "bg-black/15 text-black/60"}`}>{met ? "✔ 충족" : "도전"}</span>
                )}
              </button>
            );
          })}
        </div>
        <p className={`mt-2 rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myPending ? "bg-orange-300/15 text-orange-50" : "bg-emerald-400/15 text-emerald-50"}`}>{guide}</p>
        {myPending && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button onClick={hint} className="rounded-xl border border-sky-300/40 bg-sky-400/15 py-2.5 text-xs font-bold text-sky-50 hover:bg-sky-400/25" title="지금 손패에서 가장 좋아 보이는 카드를 골라줘요">
              💡 추천{hinted ? " ✓" : ""}
            </button>
            <button onClick={confirm} disabled={selId === null} className="rounded-xl bg-orange-300 py-2.5 text-xs font-black text-black hover:bg-orange-200 disabled:bg-white/15 disabled:text-white/45">
              🍱 담기
            </button>
          </div>
        )}
        <p className="mt-1.5 text-center text-[10px] text-white/50">
          {passDir(state.round) > 0 ? "⬅️" : "➡️"} 다음 손패는 {nameOf(fromSeat)}에게서 와요 · 라운드마다 넘기는 방향이 바뀌어요
        </p>
      </div>

      {/* my lunchbox */}
      <div className={PANEL}>
        <div className={H}>
          <span>🍱 내 도시락 (이번 라운드)</span>
          <span className="flex items-center gap-1.5 font-normal">
            <span className="text-white/60">누적 {state.totals[viewerSeat]}</span>
            <span className="rounded-md bg-orange-300 px-1.5 font-black text-black">+ 지금 {myScore.total}점</span>
          </span>
        </div>
        <TrayView tray={myTray} sc={myScore} />
        <p className="mt-1 text-[10px] text-white/50">🍙 주먹밥 점수는 지금 순위 기준이에요 — 라운드 끝에 다시 비교해요.</p>
      </div>

      {/* table: everyone's lunchbox */}
      <div className={PANEL}>
        <div className={H}>
          <span>👥 다른 사장님들의 도시락</span>
          <span className="font-normal text-white/50">담은 카드는 모두 공개</span>
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {state.trays.map((t, seat) => {
            if (seat === viewerSeat) return null;
            const c = countFoods(t);
            const orders = t.filter((x) => x.dish === "order");
            return (
              <div key={seat} className="rounded-xl border border-white/10 bg-black/25 p-1.5">
                <div className="mb-1 flex items-center justify-between gap-1 text-[11px]">
                  <span className="flex min-w-0 items-center gap-1 font-bold">
                    <SeatTag seat={seat} name={nameOf(seat)} />
                    {!connectedSeats.has(seat) && <span className="text-[10px] text-white/55">📡</span>}
                    {seat === nextSeat && <span className="rounded bg-white/10 px-1 text-[9px] text-white/60">다음에 받음</span>}
                  </span>
                  <span className="shrink-0">
                    {pending.includes(seat) ? "🤔" : "✔"} <span className="tabular-nums text-white/70">누적 {state.totals[seat]} · 지금 +{scores[seat].total}</span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1 text-[11px]">
                  {FOOD_IDS.map((f) => (
                    <span key={f} className={`rounded-full px-1.5 py-0.5 ${c[f] ? "bg-white/15" : "bg-white/5 text-white/35"}`}>
                      {DISHES[f].emoji}
                      {c[f]}
                    </span>
                  ))}
                  {orders.map((o) => (
                    <span key={o.id} className="rounded-full bg-violet-400/20 px-1.5 py-0.5" title={`주문서 ${orderText(o.order!)}`}>
                      📝{orderMet(o.order!, c) ? "✔" : "…"}
                    </span>
                  ))}
                  {state.lastKept[seat] && (
                    <span className="ml-auto text-[10px] text-white/55">
                      방금 {DISHES[state.lastKept[seat]!.dish].emoji}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* score sheet */}
      <details className={PANEL} open={state.round === 1 && state.pick <= 3}>
        <summary className="cursor-pointer text-xs font-bold text-orange-100/85">📋 반찬 점수표 (누르면 접혀요)</summary>
        <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {(["kimchi", "egg", "namul", "bulgogi", "rice", "order"] as const).map((d) => (
            <div key={d} className="flex items-start gap-1.5 rounded-lg bg-black/25 px-2 py-1 text-[11px]">
              <span className="text-lg leading-none">{DISHES[d].emoji}</span>
              <span>
                <b>{DISHES[d].name}</b>
                {d !== "order" && <span className="text-white/50"> ({DISHES[d].colorName})</span>} <span className="text-white/75">{DISHES[d].short}</span>
              </span>
            </div>
          ))}
        </div>
        <p className="mt-1 text-[10px] text-white/55">
          🌈 오방색 세트: 빨강·노랑·초록·검정·흰색 반찬을 하나씩 모을 때마다 +{TUNING.setBonus} · 📝 주문서: {Object.values(ORDERS).length}종
        </p>
      </details>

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

/** Compact score breakdown chips. */
function ScoreChips({ sc }: { sc: TrayScore }) {
  const chips: [string, number][] = [
    ["🌶️", sc.kimchi],
    ["🍳", sc.egg],
    ["🥬", sc.namul],
    ["🍖", sc.bulgogi],
    ["🤝 짝", sc.pairPoints],
    ["🍙", sc.rice],
    ["🌈 세트", sc.setPoints],
    ["📝", sc.orderPoints],
  ];
  return (
    <span className="flex w-full flex-wrap gap-1 text-[10px] text-white/70">
      {chips
        .filter(([, v]) => v !== 0)
        .map(([k, v]) => (
          <span key={k} className={`rounded-full px-1.5 ${v < 0 ? "bg-rose-500/25" : "bg-white/10"}`}>
            {k} {v > 0 ? `+${v}` : v}
          </span>
        ))}
    </span>
  );
}

/** One lunchbox: a compartment per food (with its points), then orders. */
function TrayView({ tray, sc }: { tray: Card[]; sc: TrayScore }) {
  const c = countFoods(tray);
  const pts: Record<Food, number> = { kimchi: sc.kimchi, egg: sc.egg, namul: sc.namul, bulgogi: sc.bulgogi, rice: sc.rice };
  const kimchiHint = c.kimchi > 0 && c.kimchi < TUNING.kimchiRipeAt ? `${TUNING.kimchiRipeAt - c.kimchi}장 더 모으면 잘 익어요` : c.kimchi >= TUNING.kimchiRipeAt ? "잘 익었어요!" : "";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-5 gap-1">
        {FOOD_IDS.map((f) => (
          <div key={f} className="flex flex-col items-center rounded-lg border border-white/10 px-0.5 py-1" style={{ background: `${DISHES[f].color}22` }}>
            <span className="text-xl leading-none">{DISHES[f].emoji}</span>
            <span className="text-[10px] font-bold whitespace-nowrap">{DISHES[f].name}</span>
            <span className="text-[10px] whitespace-nowrap tabular-nums">
              ×{c[f]} <b className="font-black text-orange-200">{pts[f]}점</b>
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1 text-[10px] text-white/75">
        <span className="rounded-full bg-white/10 px-1.5 py-0.5">
          🤝 고기+채소 짝 {sc.pairs} (+{sc.pairPoints})
        </span>
        <span className="rounded-full bg-white/10 px-1.5 py-0.5">
          🌈 오방색 세트 {sc.sets} (+{sc.setPoints})
        </span>
        {kimchiHint && <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5">🌶️ {kimchiHint}</span>}
        {tray
          .filter((x) => x.dish === "order")
          .map((o) => {
            const met = orderMet(o.order!, c);
            return (
              <span key={o.id} className={`rounded-full px-1.5 py-0.5 ${met ? "bg-emerald-500/25" : "bg-violet-500/25"}`}>
                📝 {orderText(o.order!)} {met ? `✔ +${TUNING.orderDone}` : `… 아직 (${TUNING.orderFail})`}
              </span>
            );
          })}
      </div>
    </div>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: LunchState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  return (
    <div className={`${PANEL} border-orange-300/40`}>
      <div className={H}>🏆 영업 끝 — 최종 결과</div>
      <div className="flex flex-col gap-2">
        {ranks.map((r) => (
          <div key={r.seat} className={`flex flex-col gap-1 rounded-xl px-2 py-2 ${r.seat === viewerSeat ? "bg-orange-300/15" : "bg-black/25"}`}>
            <div className="flex items-center justify-between text-sm font-bold">
              <span className="flex min-w-0 items-center gap-1">
                {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatTag seat={r.seat} name={nameOf(r.seat)} />
              </span>
              <span className="tabular-nums">{r.score}점</span>
            </div>
            <div className="flex flex-wrap gap-1 text-[10px] text-white/75">
              {state.history.map((h, i) => (
                <span key={i} className="rounded-full bg-white/10 px-1.5">
                  {ROUND_NAMES[i]} {h.scores[r.seat].total}
                </span>
              ))}
              <span className="rounded-full bg-orange-300/20 px-1.5">🌈 세트 {r.sets}</span>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-center text-[10px] text-white/50">동점이면 🌈 오방색 세트를 더 많이 만든 사람이 앞서요.</p>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-orange-400 py-2.5 text-sm font-bold text-black hover:bg-orange-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
