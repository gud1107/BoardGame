"use client";

import MyTurnOverlay, { SIMULTANEOUS_LABEL } from "@/components/common/MyTurnOverlay";
import SeatName from "@/games/shared/bot/SeatName";
import { useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  BUY_LIMIT,
  canBrew,
  canBuy,
  CARD_KINDS,
  CARDS,
  cardEffect,
  computeRankings,
  deckOf,
  ELEMENT_IDS,
  ELEMENTS,
  GOAL_STARS,
  orderSize,
  pendingSeats,
  planStep,
  resonanceStars,
  ROUND_CAP,
  STOCK_KINDS,
  stepMs,
  WILD,
  wildNeeded,
  type AlchemyState,
  type Card,
  type CardKind,
  type EngineAction,
  type LogEntry,
  type Order,
  type Plan,
  type SeatIndex,
} from "./engine";
import { alchemyIntensity, alchemySoundCues, getAlchemyWorkshopSound } from "./alchemyWorkshopSound";

export interface AlchemyWorkshopBoardProps {
  state: AlchemyState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#1f1630]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/85";
const SEAT_SHAPES = ["●", "▲", "■", "◆"];
const SEAT_COLORS = ["#f472b6", "#38bdf8", "#facc15", "#4ade80"];
const COACH_KEY = "alchemy-workshop-coach-v1";

type Sel = { t: "market"; slot: number } | { t: "stock"; slot: number } | { t: "order"; slot: number } | { t: "hand"; cardId: number } | null;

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

function logText(e: LogEntry, nameOf: (s: SeatIndex) => string): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "round":
      return `⚗️ ${e.round}라운드 시작`;
    case "resonance":
      return `🎵 ${who} ${e.element ? ELEMENTS[e.element].emoji : ""} 공명! ⭐+${e.n}`;
    case "buy":
      return `🛒 ${who} ${e.card ? `${CARDS[e.card].emoji} ${CARDS[e.card].name}` : ""} 구입`;
    case "brew":
      return `🧪 ${who} ${e.order} 완성 ⭐+${e.n}`;
    case "purge":
      return `🔥 ${who} ${e.card ? `${CARDS[e.card].emoji} ${CARDS[e.card].name}` : ""} 녹임`;
    case "timeout":
      return `${who} ⏰ 시간 초과 — 추천대로 자동 진행했어요`;
    case "end":
      return "🏁 공방 문 닫을 시간! 게임 종료";
    default:
      return null;
  }
}

export default function AlchemyWorkshopBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: AlchemyWorkshopBoardProps) {
  const sound = getAlchemyWorkshopSound;
  useSoundCues(state, sound, (p, n) => alchemySoundCues(p, n, viewerSeat));
  useSuiteBgm(sound, state.phase !== "gameOver", alchemyIntensity(state));

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(state);
  const myTurn = pending.includes(viewerSeat);
  const step = state.step;
  const pool = state.pool;
  const turnPlayer = state.players[state.turn];
  const me = state.players[viewerSeat];

  // ── local selection (reset every step) ──
  const [sel, setSel] = useState<Sel>(null);
  const [hinted, setHinted] = useState(false);
  const [localStep, setLocalStep] = useState(step);
  if (localStep !== step) {
    setLocalStep(step);
    setSel(null);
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

  function act(plan: Plan) {
    if (!myTurn) return;
    onAction({ ...plan, seat: viewerSeat, step } as EngineAction);
  }
  function hint() {
    if (!myTurn) return;
    sound().play("hint");
    const plan = planStep(state, viewerSeat);
    setHinted(true);
    if (plan.type === "brew") setSel({ t: "order", slot: plan.slot });
    else if (plan.type === "buy") setSel({ t: plan.from, slot: plan.slot });
    else if (plan.type === "purge") setSel({ t: "hand", cardId: plan.cardId });
    else setSel(null);
  }
  /** first tap selects, second tap on the same thing confirms */
  function tap(next: NonNullable<Sel>, ok: boolean) {
    if (!myTurn || !ok) return;
    const same = sel && sel.t === next.t && ("slot" in sel && "slot" in next ? sel.slot === next.slot : "cardId" in sel && "cardId" in next && sel.cardId === next.cardId);
    if (same) {
      confirm(next);
      return;
    }
    sound().play("select");
    setSel(next);
    setHinted(false);
  }
  function confirm(s: Sel) {
    if (!s) return;
    if (s.t === "order") act({ type: "brew", slot: s.slot });
    else if (s.t === "market" || s.t === "stock") act({ type: "buy", from: s.t, slot: s.slot });
    else act({ type: "purge", cardId: s.cardId });
  }

  const recentLog = useMemo(
    () =>
      state.log
        .map((e) => ({ e, text: logText(e, nameOf) }))
        .filter((x) => x.text)
        .slice(-8)
        .reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.log, names],
  );

  if (state.phase === "gameOver") {
    return (
      <div className="flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#3b1f4a] via-[#1c1427] to-[#0e0a14] p-2 text-white sm:p-3">
        <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
      </div>
    );
  }

  const selValid =
    !!sel &&
    myTurn &&
    (sel.t === "order" ? canBrew(pool, state.orders[sel.slot] ?? null) : sel.t === "hand" ? pool.purge > 0 && turnPlayer.hand.some((c) => c.id === sel.cardId) : canBuy(state, sel.t, sel.slot));
  const selLabel = !sel
    ? ""
    : sel.t === "order"
      ? `🧪 ${state.orders[sel.slot]?.name ?? ""} 완성`
      : sel.t === "hand"
        ? `🔥 ${CARDS[turnPlayer.hand.find((c) => c.id === sel.cardId)?.kind ?? "cracked"].name} 녹이기`
        : `🛒 ${CARDS[sel.t === "stock" ? STOCK_KINDS[sel.slot] : (state.market[sel.slot]?.kind ?? "silver")].name} 사기`;
  const guide = myTurn
    ? sel
      ? selValid
        ? `② ${selLabel} — 한 번 더 누르거나 아래 확정 버튼`
        : "지금은 할 수 없어요 — 자원이 모자라요"
      : "① 주문·시장 카드·손패를 눌러 골라요 · 다 했으면 턴 끝내기"
    : `${nameOf(state.turn)}의 차례… 다음 내 손패를 미리 보세요`;
  const resonating = ELEMENT_IDS.filter((e) => resonanceStars(state.icons[e]) > 0);

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#3b1f4a] via-[#1c1427] to-[#0e0a14] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} label={pending.length > 1 ? SIMULTANEOUS_LABEL : undefined} />
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">⚗️</span>
          연금술 공방
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
            {state.round}라운드 · 목표 ⭐{GOAL_STARS}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>
          <SuiteSoundHud suite={sound} icon="⚗️" label="Bubbling Cauldron" preview="brew" />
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
              내 차례엔 손패를 <b>전부 한꺼번에</b> 써요 — 💰 동전과 🔥💧🌿 원소가 작업대에 모여요.
            </li>
            <li>
              원소로 <b>🧪 주문</b>을 완성하면 ⭐. 💰로 <b>🛒 시장 카드</b>를 사면(턴마다 {BUY_LIMIT}장) 내 덱이 강해져요.
            </li>
            <li>
              같은 원소 3개 이상이 한 손에 모이면 <b>🎵 공명</b> ⭐ 보너스! 약한 카드는 <b>🔥 녹여</b> 없애요.
            </li>
            <li>
              ⭐{GOAL_STARS}에 먼저 닿으면 그 라운드 끝에 게임 종료. 막히면 <b>💡 추천</b>.
            </li>
          </ol>
        </div>
      )}

      {/* players */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {state.players.map((p, seat) => {
          const isTurn = state.turn === seat;
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${isTurn ? "border-amber-300 bg-amber-300/15" : seat === viewerSeat ? "border-fuchsia-300/40 bg-fuchsia-300/10" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <SeatTag seat={seat} name={seat === viewerSeat ? `${nameOf(seat)} (나)` : nameOf(seat)} />
                <span className="flex shrink-0 items-center gap-0.5">
                  {seat === state.firstSeat && <span title="첫 차례">🎬</span>}
                  {!connectedSeats.has(seat) && <span className="text-white/55">📡</span>}
                  {isTurn && <span className="animate-pulse">👉</span>}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 tabular-nums">
                <span className="font-black text-amber-200">⭐ {p.stars}</span>
                <span className="text-white/60">
                  🧪{p.brews} · 🂠{deckOf(state, seat).length}
                </span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
                <div className="h-full rounded-full bg-amber-300" style={{ width: `${Math.min(100, (p.stars / GOAL_STARS) * 100)}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* orders */}
      <div className={PANEL}>
        <div className={H}>
          <span>📜 물약 주문</span>
          <span className="font-normal text-white/60">남은 주문서 {state.orderDeck.length}장</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {state.orders.map((o, slot) => {
            if (!o) return <div key={`empty-${slot}`} className="rounded-xl border border-dashed border-white/10 p-2 text-center text-[11px] text-white/40">빈 자리</div>;
            const ok = myTurn && canBrew(pool, o);
            const wild = wildNeeded(pool, o);
            const picked = sel?.t === "order" && sel.slot === slot;
            return (
              <button
                key={o.id}
                onClick={() => tap({ t: "order", slot }, ok)}
                disabled={!ok}
                aria-pressed={picked}
                aria-label={`${o.name} — ${ELEMENT_IDS.filter((e) => o[e]).map((e) => `${ELEMENTS[e].name} ${o[e]}`).join(", ")} — 별 ${o.stars}${ok ? " (완성 가능)" : ""}`}
                className={`flex flex-col items-start gap-0.5 rounded-xl border-2 p-2 text-left transition ${picked ? "border-amber-300 bg-amber-300/20" : ok ? "border-emerald-300/70 bg-emerald-400/10 hover:bg-emerald-400/20" : "border-white/10 bg-black/25"}`}
              >
                <span className="flex w-full items-center justify-between gap-1">
                  <span className="truncate text-[12px] font-black">{o.name}</span>
                  <span className="shrink-0 rounded-full bg-amber-300 px-1.5 text-[11px] font-black text-black">⭐{o.stars}</span>
                </span>
                <ElementCost order={o} />
                {ok ? <span className="text-[10px] font-bold text-emerald-300">✔ 완성 가능{wild > 0 ? ` (✨${wild} 사용)` : ""}</span> : <span className="text-[10px] text-white/40">원소 {orderSize(o)}개</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* workbench: this turn's pool + hand */}
      <div className={`${PANEL} ${myTurn ? "border-amber-300/50" : ""}`}>
        <div className={H}>
          <span>🧰 {myTurn ? "내 작업대" : `${nameOf(state.turn)}의 작업대`}</span>
          {resonating.length > 0 && <span className="rounded-full bg-fuchsia-400/25 px-2 py-0.5 text-[11px] font-black text-fuchsia-100">🎵 공명 {resonating.map((e) => `${ELEMENTS[e].emoji}⭐+${resonanceStars(state.icons[e])}`).join(" ")}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-black tabular-nums">
          <Res label="동전" icon="💰" n={pool.coin} />
          {ELEMENT_IDS.map((e) => (
            <Res key={e} label={ELEMENTS[e].name} icon={ELEMENTS[e].emoji} shape={ELEMENTS[e].shape} color={ELEMENTS[e].color} n={pool[e]} />
          ))}
          <Res label={WILD.name} icon={WILD.emoji} shape={WILD.shape} color={WILD.color} n={pool.wild} />
          <span className="rounded-lg bg-white/10 px-2 py-1 text-[11px]">🛒 {pool.buys}/{BUY_LIMIT}</span>
          {pool.purge > 0 && <span className="rounded-lg bg-orange-500/25 px-2 py-1 text-[11px]">🔥 녹이기 {pool.purge}</span>}
        </div>
        <div className="mt-2 flex flex-wrap justify-center gap-1.5">
          {turnPlayer.hand.map((c) => {
            const canMelt = myTurn && pool.purge > 0;
            const picked = sel?.t === "hand" && sel.cardId === c.id;
            return (
              <button key={c.id} onClick={() => tap({ t: "hand", cardId: c.id }, canMelt)} disabled={!canMelt} aria-pressed={picked} aria-label={`${CARDS[c.kind].name} — ${cardEffect(CARDS[c.kind])}${canMelt ? " (눌러서 녹이기)" : ""}`} className={`transition ${picked ? "-translate-y-1.5" : canMelt ? "hover:-translate-y-1" : ""}`}>
                <CardTile kind={c.kind} small highlight={picked} melt={picked} />
              </button>
            );
          })}
          {turnPlayer.bought.map((c) => (
            <span key={c.id} className="opacity-60" title="이번 턴에 산 카드 (버림 더미로 가요)">
              <CardTile kind={c.kind} small tag="NEW" />
            </span>
          ))}
        </div>
        {myTurn && pool.purge > 0 && <p className="mt-1 text-center text-[10px] text-orange-200/80">🔥 손패 카드를 눌러 영영 없앨 수 있어요 (이번 턴 자원은 그대로)</p>}
      </div>

      {/* market */}
      <div className={PANEL}>
        <div className={H}>
          <span>🏪 시장</span>
          <span className="font-normal text-white/60">시장 더미 {state.marketDeck.length}장 · 🪙🧈 무제한</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-7">
          {STOCK_KINDS.map((k, slot) => {
            const ok = myTurn && canBuy(state, "stock", slot);
            const picked = sel?.t === "stock" && sel.slot === slot;
            return (
              <button key={k} onClick={() => tap({ t: "stock", slot }, ok)} disabled={!ok} aria-pressed={picked} aria-label={`${CARDS[k].name} 💰${CARDS[k].cost} — ${cardEffect(CARDS[k])}`} className={`transition ${ok ? "" : "opacity-45"}`}>
                <CardTile kind={k} cost highlight={picked} buyable={ok} tag="∞" />
              </button>
            );
          })}
          {state.market.map((c, slot) => {
            if (!c) return <div key={`m-${slot}`} className="rounded-xl border border-dashed border-white/10" />;
            const ok = myTurn && canBuy(state, "market", slot);
            const picked = sel?.t === "market" && sel.slot === slot;
            return (
              <button key={c.id} onClick={() => tap({ t: "market", slot }, ok)} disabled={!ok} aria-pressed={picked} aria-label={`${CARDS[c.kind].name} 💰${CARDS[c.kind].cost} — ${cardEffect(CARDS[c.kind])}`} className={`transition ${ok ? "" : "opacity-45"}`}>
                <CardTile kind={c.kind} cost highlight={picked} buyable={ok} />
              </button>
            );
          })}
        </div>
      </div>

      {/* controls */}
      <div className={PANEL}>
        <p className={`rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myTurn ? "bg-amber-300/15 text-amber-50" : "bg-white/5 text-white/70"}`}>{guide}</p>
        {myTurn && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <button onClick={hint} className="rounded-xl border border-sky-300/40 bg-sky-400/15 py-2.5 text-xs font-bold text-sky-50 hover:bg-sky-400/25" title="다음에 할 일을 골라줘요">
              💡 추천{hinted ? " ✓" : ""}
            </button>
            <button onClick={() => confirm(sel)} disabled={!selValid} className="rounded-xl bg-amber-300 py-2.5 text-xs font-black text-black hover:bg-amber-200 disabled:bg-white/15 disabled:text-white/45">
              {selValid ? selLabel.split(" ")[0] + " 확정" : "확정"}
            </button>
            <button onClick={() => act({ type: "end" })} className="rounded-xl border border-white/25 bg-white/10 py-2.5 text-xs font-bold hover:bg-white/20">
              ⏭ 턴 끝내기
            </button>
          </div>
        )}
        {myTurn && hinted && !sel && <p className="mt-1 text-center text-[11px] text-sky-200">💡 더 할 만한 게 없어요 — 턴을 끝내도 좋아요</p>}
      </div>

      {/* my deck / next hand */}
      <div className={PANEL}>
        <div className={H}>
          <span>🂠 내 덱 ({deckOf(state, viewerSeat).length}장)</span>
          <span className="font-normal text-white/60">
            덱 {me.deck.length} · 버림 {me.discard.length}
          </span>
        </div>
        {!myTurn && (
          <>
            <p className="mb-1 text-[11px] text-white/60">다음 내 차례 손패 (🃏+장은 그때 더 뽑아요)</p>
            <div className="mb-2 flex flex-wrap justify-center gap-1.5">
              {me.hand.map((c) => (
                <CardTile key={c.id} kind={c.kind} small />
              ))}
            </div>
          </>
        )}
        <DeckSummary cards={deckOf(state, viewerSeat)} />
      </div>

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/70">
          {recentLog.map(({ e, text }) => (
            <li key={e.seq}>{text}</li>
          ))}
        </ul>
        {state.round >= ROUND_CAP - 2 && <p className="mt-1 text-[10px] text-white/45">{ROUND_CAP}라운드가 끝나면 무조건 종료돼요.</p>}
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
      <span className="truncate">
        <SeatName>{name}</SeatName>
      </span>
    </span>
  );
}

function Res({ label, icon, n, shape, color }: { label: string; icon: string; n: number; shape?: string; color?: string }) {
  return (
    <span className={`flex items-center gap-0.5 rounded-lg px-2 py-1 ${n > 0 ? "bg-white/15" : "bg-white/5 text-white/40"}`} title={label}>
      {shape && (
        <span className="text-[9px]" style={{ color }} aria-hidden>
          {shape}
        </span>
      )}
      <span aria-hidden>{icon}</span>
      <span className="sr-only">{label}</span>
      {n}
    </span>
  );
}

function ElementCost({ order }: { order: Order }) {
  return (
    <span className="flex flex-wrap gap-0.5 text-[13px] leading-none" aria-hidden>
      {ELEMENT_IDS.filter((e) => order[e] > 0).map((e) => (
        <span key={e} className="flex items-center rounded bg-black/30 px-1 py-0.5">
          <span className="mr-0.5 text-[8px]" style={{ color: ELEMENTS[e].color }}>
            {ELEMENTS[e].shape}
          </span>
          {ELEMENTS[e].emoji}×{order[e]}
        </span>
      ))}
    </span>
  );
}

/** A card: emoji + name + effect line (+ cost on the market). */
function CardTile({ kind, small, cost: showCost, highlight, buyable, melt, tag }: { kind: CardKind; small?: boolean; cost?: boolean; highlight?: boolean; buyable?: boolean; melt?: boolean; tag?: string }) {
  const d = CARDS[kind];
  const stripe = d.wild ? WILD.color : d.fire ? ELEMENTS.fire.color : d.water ? ELEMENTS.water.color : d.herb ? ELEMENTS.herb.color : d.draw ? "#a78bfa" : d.coin ? "#fbbf24" : "#64748b";
  return (
    <span
      className={`relative flex flex-col items-center justify-start gap-0.5 rounded-lg border-2 bg-[#fbf5e9] px-1 pt-2 text-black shadow-md ${small ? "h-[78px] w-[54px]" : "h-[96px] w-full min-w-[62px]"} ${highlight ? (melt ? "border-orange-500 ring-2 ring-orange-400" : "border-amber-400 ring-2 ring-amber-300") : buyable ? "border-emerald-400" : "border-white/30"}`}
    >
      <span className="absolute left-0 right-0 top-0 h-1.5 rounded-t-[6px]" style={{ background: stripe }} aria-hidden />
      {showCost && <span className="absolute -right-1 -top-1.5 rounded-full bg-amber-400 px-1 text-[10px] font-black leading-4 text-black shadow">💰{d.cost}</span>}
      {tag && <span className="absolute -left-1 -top-1.5 rounded-full bg-black/70 px-1 text-[9px] font-black leading-4 text-white">{tag}</span>}
      {melt && <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-orange-500/30 text-2xl">🔥</span>}
      <span className={`${small ? "text-lg" : "text-2xl"} leading-none`}>{d.emoji}</span>
      <span className={`line-clamp-2 w-full break-keep text-center font-black leading-tight ${small ? "text-[9px]" : "text-[10px]"}`}>{d.name}</span>
      <span className={`text-center font-semibold leading-tight text-black/75 ${small ? "text-[8px]" : "text-[9px]"}`}>{cardEffect(d)}</span>
    </span>
  );
}

function DeckSummary({ cards }: { cards: Card[] }) {
  const counts = CARD_KINDS.map((k) => ({ k, n: cards.filter((c) => c.kind === k).length })).filter((x) => x.n > 0);
  return (
    <ul className="flex flex-wrap gap-1 text-[10px] text-white/75">
      {counts.map(({ k, n }) => (
        <li key={k} className="rounded-md bg-white/10 px-1.5 py-0.5" title={cardEffect(CARDS[k])}>
          {CARDS[k].emoji} {CARDS[k].name}×{n}
        </li>
      ))}
    </ul>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: AlchemyState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 공방 문 닫을 시간 — 최종 결과</div>
      <div className="flex flex-col gap-2">
        {ranks.map((r) => {
          const t = state.statTally[r.seat] ?? {};
          return (
            <div key={r.seat} className={`flex flex-col gap-1 rounded-xl px-2 py-2 text-sm font-bold ${r.seat === viewerSeat ? "bg-amber-300/15" : "bg-black/25"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1">
                  {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatTag seat={r.seat} name={nameOf(r.seat)} />
                </span>
                <span className="shrink-0 tabular-nums">⭐ {r.score}</span>
              </div>
              <div className="text-[11px] font-semibold text-white/60">
                🧪 주문 {r.brews}개(⭐{t.brewStars ?? 0}) · 🎵 공명 ⭐{t.resonanceStars ?? 0} · 🂠 덱 {deckOf(state, r.seat).length}장 · 🔥 녹임 {t.melted ?? 0}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-center text-[10px] text-white/50">동점이면 주문을 더 많이 완성한 사람이 앞서요. 늦게 시작한 사람의 출발 ⭐ 포함.</p>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
