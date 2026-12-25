"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { flashScreen, haptic, hurtVignette, punchElement, shakeElement } from "@/games/shared/impact";
import { activeSeats, canPlay, CATCH_PENALTY, effectOf, isActive, topCard, type EngineAction, type GameState, type Rec, type Seat } from "./engine";
import { attackPower, cardLabel, isJoker, isRed, rankLabel, rankOf, SUIT_NAMES, SUIT_SYMBOLS, suitOf } from "./cards";
import { getOneCardSound, oneCardIntensity, oneCardSoundCues } from "./oneCardSound";

export interface OneCardBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#bbbbbb"];

const PANEL = "rounded-2xl border border-white/10 bg-[#0b2a1e]/85 p-2 text-white shadow-lg sm:p-2.5";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-emerald-50/85";

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

type CardSize = "sm" | "md" | "lg" | "xl";
const SIZE: Record<CardSize, string> = {
  sm: "h-9 w-6 rounded text-[10px]",
  md: "h-14 w-10 rounded-md text-xs",
  lg: "h-[4.5rem] w-12 rounded-lg text-sm sm:h-20 sm:w-14",
  xl: "h-24 w-16 rounded-xl text-base sm:h-28 sm:w-20",
};

/** A playing card face (or back when `card` < 0). Rank + suit symbol always shown — never color alone. */
export function PlayingCard({ card, size, playable, dim, raised, fresh, onClick, title }: { card: number; size: CardSize; playable?: boolean; dim?: boolean; raised?: boolean; fresh?: boolean; onClick?: () => void; title?: string }) {
  const base = `relative flex shrink-0 select-none flex-col items-center justify-center border-2 font-black leading-none transition ${SIZE[size]}`;
  const anim = fresh ? "animate-[oc-land_0.38s_ease-out]" : "";
  const lift = raised ? "-translate-y-2" : "";
  if (card < 0) {
    return (
      <Wrap onClick={onClick} label={title ?? "엎어 둔 카드"} className={`${base} ${anim} border-white/40 bg-[repeating-linear-gradient(45deg,#7f1d1d_0_5px,#991b1b_5px_10px)] text-rose-100/70`}>
        <span className={size === "sm" ? "text-[9px]" : "text-base"}>🂠</span>
      </Wrap>
    );
  }
  const joker = isJoker(card);
  const red = isRed(card);
  const color = joker ? (card === 53 ? "#c026d3" : "#111827") : red ? "#dc2626" : "#0f172a";
  const ring = playable ? "border-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.65)] hover:-translate-y-1.5 active:scale-95" : "border-white/80";
  const big = size === "sm" ? "text-[13px]" : size === "md" ? "text-xl" : size === "lg" ? "text-2xl sm:text-3xl" : "text-4xl sm:text-5xl";
  const corner = size === "sm" ? "text-[9px]" : size === "md" ? "text-[11px]" : size === "lg" ? "text-xs sm:text-sm" : "text-base sm:text-lg";
  const power = attackPower(card);
  return (
    <Wrap
      onClick={onClick}
      label={title ?? cardLabel(card)}
      className={`${base} ${anim} ${lift} ${ring} ${dim ? "opacity-45 saturate-50" : ""} bg-gradient-to-b from-white to-slate-100`}
      style={{ color }}
    >
      {joker ? (
        <>
          <span className={big}>{card === 53 ? "🃏" : "🂿"}</span>
          {size !== "sm" && <span className="mt-0.5 text-[8px] font-black tracking-tight">{card === 53 ? "컬러" : "흑백"}</span>}
        </>
      ) : (
        <>
          <span className={`absolute left-0.5 top-0.5 flex flex-col items-center ${corner}`}>
            <span>{rankLabel(rankOf(card))}</span>
            <span className="-mt-px">{SUIT_SYMBOLS[suitOf(card)]}</span>
          </span>
          <span className={`${big} ${size === "sm" ? "mt-2" : "mt-1"}`}>{SUIT_SYMBOLS[suitOf(card)]}</span>
        </>
      )}
      {power > 0 && size !== "sm" && <span className="absolute -right-1 -top-1 rounded-full bg-rose-600 px-1 text-[9px] font-black text-white shadow">+{power}</span>}
    </Wrap>
  );
}

function Wrap({ onClick, className, style, label, children }: { onClick?: () => void; className: string; style?: React.CSSProperties; label: string; children: React.ReactNode }) {
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={`${className} cursor-pointer`} style={style} title={label} aria-label={label}>
        {children}
      </button>
    );
  return (
    <div className={className} style={style} title={label} aria-label={label}>
      {children}
    </div>
  );
}

const EFFECT_TEXT: Record<string, string> = {
  attack: "💥 공격",
  counter: "⚔️ 받아치기",
  block: "🛡️ 막기",
  skip: "⏭️ 점프",
  reverse: "🔄 방향 전환",
  again: "🔁 한 번 더",
  change: "🎨 무늬 바꾸기",
};

/** One log line in Korean. */
export function recLine(r: Rec, nameOf: (s: Seat) => string, me: Seat): string {
  const who = r.seat === me ? "나" : nameOf(r.seat);
  switch (r.kind) {
    case "play": {
      const card = r.card ?? 0;
      const base = `${who} — ${cardLabel(card)}`;
      if (r.effect === "attack") return `💥 ${base} 공격! 다음 사람 +${r.count}장`;
      if (r.effect === "counter") return `⚔️ ${base} 받아치기! 누적 +${r.count}장`;
      if (r.effect === "block") return `🛡️ ${base}(으)로 공격을 막았어요`;
      if (r.effect === "skip") return `⏭️ ${base} 점프!`;
      if (r.effect === "reverse") return `🔄 ${base} 방향 전환`;
      if (r.effect === "again") return `🔁 ${base} 한 번 더!`;
      if (r.effect === "change") return `🎨 ${base} → ${SUIT_SYMBOLS[r.suit ?? 0]} ${SUIT_NAMES[r.suit ?? 0]}(으)로`;
      return `🃏 ${base}${r.armed ? " (원카드!)" : ""}`;
    }
    case "draw":
      if (r.reason === "attack") return `😵 ${who} — 공격을 받아 ${r.count}장 먹음${r.count !== r.wanted ? ` (덱이 모자라 ${r.wanted}장 중)` : ""}`;
      if (r.reason === "caught") return `🚨 ${who} — 원카드를 못 외쳐 ${r.count}장 먹음`;
      if (r.reason === "timeout") return `⌛ ${who} — 시간 초과, ${r.count}장 뽑음`;
      if (r.count === 0) return `🈳 ${who} — 뽑을 카드가 없어 넘김`;
      return `📥 ${who} — ${r.reason === "voluntary" ? "카드를 아끼고" : "낼 카드가 없어"} 1장 뽑음`;
    case "call":
      return `🙌 ${who} — 원카드!`;
    case "catch":
      return `🚨 ${who} — ${r.target === me ? "나" : nameOf(r.target ?? 0)}을(를) 잡았다!`;
    case "safe":
      return `😮‍💨 ${who} — 아무도 못 잡았어요`;
    case "reshuffle":
      return `🔀 덱이 떨어져 버린 카드 ${r.count}장을 섞었어요`;
    case "broke":
      return `💸 ${who} — 파산! (${r.count}장)`;
    case "out":
      return `🏁 ${who} — 손패를 다 털고 ${r.place}등!`;
    case "stall":
      return `🈳 아무도 낼 수도 뽑을 수도 없어 게임을 마쳐요`;
  }
}

export default function OneCardBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: OneCardBoardProps) {
  const sound = getOneCardSound;
  useSoundCues(v, sound, oneCardSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", oneCardIntensity(v));
  const boardRef = useRef<HTMLDivElement>(null);
  const pileRef = useRef<HTMLDivElement>(null);

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const ended = v.phase === "ended";
  const calling = v.phase === "call" && !!v.call;
  const myTurn = v.phase === "play" && v.turn === me && isActive(v, me);
  const secLeft = deadlineMs && !ended ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const hand = useMemo(() => v.hands[me] ?? [], [v.hands, me]);
  const top = topCard(v);
  const imIn = isActive(v, me);

  // one tap = one action; block a second tap until the table answers
  const [sentStage, setSentStage] = useState(-1);
  const canAct = myTurn && sentStage !== v.stage;
  const [suitPick, setSuitPick] = useState<number | null>(null);
  const [armed, setArmed] = useState(false);
  const [armedTurn, setArmedTurn] = useState(-1);
  if (armed && armedTurn !== v.turns && !myTurn) {
    setArmed(false);
  }
  function send(a: EngineAction) {
    setSentStage(v.stage);
    onAction(a);
  }
  function tapCard(card: number) {
    if (!canAct) return;
    if (!canPlay(v, card)) {
      sound().play("invalid");
      return;
    }
    sound().play("select");
    if (effectOf(v, card) === "change") {
      setSuitPick(card);
      return;
    }
    send({ type: "PLAY", seat: me, stage: v.stage, card, ...(armed && hand.length === 2 ? { call: true } : {}) });
    setArmed(false);
  }
  function pickSuit(suit: number) {
    if (suitPick === null || !canAct) return setSuitPick(null);
    send({ type: "PLAY", seat: me, stage: v.stage, card: suitPick, suit, ...(armed && hand.length === 2 ? { call: true } : {}) });
    setSuitPick(null);
    setArmed(false);
  }
  function drawCard() {
    if (!canAct) return;
    sound().play("select");
    send({ type: "DRAW", seat: me, stage: v.stage });
  }
  const [sentCall, setSentCall] = useState(-1);
  function pressCall() {
    if (!calling || sentCall === v.stage || !imIn) return;
    setSentCall(v.stage);
    onAction({ type: v.call!.seat === me ? "CALL" : "CATCH", seat: me, stage: v.stage });
  }

  // start riffle, my-turn chime, last-5-s tick
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (v.seq === 0) sound().play("deal");
  }, [v.seq, sound]);
  const turnRef = useRef(-1);
  useEffect(() => {
    if (myTurn && turnRef.current !== v.turns) {
      turnRef.current = v.turns;
      sound().play("myTurn");
    }
  }, [myTurn, v.turns, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound]);

  // hit feel: shake / flash / vignette / vibration for the newest records (no state here)
  const fxIdRef = useRef(v.log[0]?.id ?? -1);
  const newestId = v.log[0]?.id ?? -1;
  useEffect(() => {
    const fresh = v.log.filter((r) => r.id > fxIdRef.current).reverse();
    fxIdRef.current = newestId;
    if (fresh.length > 8) return; // a reconnect sync, not a live move
    for (const r of fresh) {
      if (r.kind === "play") {
        punchElement(pileRef.current, r.effect === "normal" ? 0.25 : 0.6);
        const power = r.card !== undefined ? attackPower(r.card) : 0;
        if (r.effect === "attack" || r.effect === "counter") {
          shakeElement(boardRef.current, Math.min(1, 0.25 + (r.count ?? power) / 12));
          if (r.seat === me) haptic(25);
          if (v.phase === "play" && v.turn === me && v.pending > 0) flashScreen("#f43f5e", 0.12 + Math.min(0.25, (r.count ?? 2) / 40), 220);
          else if ((r.card ?? 0) >= 52) flashScreen(r.card === 53 ? "#e879f9" : "#e2e8f0", 0.2, 220);
        }
        if (r.effect === "block") flashScreen("#38bdf8", 0.14, 200);
      } else if (r.kind === "draw" && (r.reason === "attack" || r.reason === "caught") && r.seat === me) {
        hurtVignette(undefined, Math.min(0.85, 0.35 + (r.count ?? 1) * 0.06));
        haptic((r.count ?? 1) >= 5 ? [60, 40, 60] : 40);
        shakeElement(boardRef.current, Math.min(1, 0.3 + (r.count ?? 1) / 10));
      } else if (r.kind === "catch") {
        shakeElement(boardRef.current, 0.45);
        if (r.seat === me) haptic(30);
      } else if (r.kind === "broke") {
        shakeElement(boardRef.current, 0.9);
        if (r.seat === me) hurtVignette(undefined, 0.85);
      }
    }
  }, [newestId, v.log, v.phase, v.turn, v.pending, me]);

  // banner for the newest notable event (render-time state update, no effect)
  const [banner, setBanner] = useState<{ id: number; rec: Rec } | null>(null);
  const [bannerSeen, setBannerSeen] = useState(newestId);
  if (newestId !== bannerSeen) {
    setBannerSeen(newestId);
    const notable = v.log.filter((r) => r.id > bannerSeen).find((r) => (r.kind === "play" && r.effect !== "normal") || r.kind === "catch" || r.kind === "broke" || r.kind === "out" || (r.kind === "draw" && r.reason === "attack") || r.kind === "call");
    if (notable && v.log.filter((r) => r.id > bannerSeen).length <= 8) setBanner({ id: notable.id, rec: notable });
  }
  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 1500);
    return () => window.clearTimeout(id);
  }, [banner]);

  const order = useMemo(() => Array.from({ length: v.seatCount - 1 }, (_, k) => (me + 1 + k) % v.seatCount), [v.seatCount, me]);
  const playable = useMemo(() => new Set(myTurn ? hand.filter((c) => canPlay(v, c)) : []), [myTurn, hand, v]);
  const lastPlay = v.log.find((r) => r.kind === "play");
  const prevCards = v.discard.slice(-3, -1);
  const limit = v.options.bankrupt;
  const alive = activeSeats(v);

  return (
    <div ref={boardRef} className="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_center,#14532d_0%,#0b3b24_55%,#06231a_100%)] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn && !ended} sound={false} />
      <style>{`
        @keyframes oc-land{0%{transform:translateY(-26px) rotate(-14deg) scale(1.25);opacity:.2}60%{transform:translateY(2px) rotate(2deg) scale(1.04);opacity:1}100%{transform:translateY(0) rotate(0) scale(1)}}
        @keyframes oc-banner{0%{transform:scale(.55);opacity:0}20%{transform:scale(1.1);opacity:1}32%{transform:scale(1)}85%{opacity:1}100%{opacity:0;transform:scale(.96)}}
        @keyframes oc-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
        @keyframes oc-bar{from{transform:scaleX(1)}to{transform:scaleX(0)}}
        @keyframes oc-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
      `}</style>

      {banner && <EventBanner key={banner.id} rec={banner.rec} me={me} nameOf={nameOf} />}
      {calling && <CallWindow key={v.stage} v={v} me={me} nameOf={nameOf} sent={sentCall === v.stage} onPress={pressCall} />}
      {suitPick !== null && <SuitPicker card={suitPick} hand={hand} onPick={pickSuit} onCancel={() => setSuitPick(null)} />}

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">🃏</span>
          원카드
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold" title="진행 방향">
            {v.dir === 1 ? "🔃 정방향" : "🔄 역방향"}
          </span>
          {limit > 0 && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold">💸 {limit}장 파산</span>}
          {v.options.mode === "full" && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold">🏃 끝까지</span>}
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>}
          <SuiteSoundHud suite={sound} icon="🃏" label="Card Club Swing" preview="call" />
          <button onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {v.turns <= v.seatCount + 1 && !ended && <CoachCard />}

      {/* opponents */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {order.map((seat) => (
          <SeatChip key={seat} v={v} seat={seat} name={nameOf(seat)} />
        ))}
      </div>

      {/* table */}
      <div className={`${PANEL} flex flex-col items-center gap-2`}>
        <div className="flex w-full items-center justify-center gap-4 sm:gap-8">
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              disabled={!canAct}
              onClick={drawCard}
              className={`relative flex h-24 w-16 flex-col items-center justify-center rounded-xl border-2 bg-[repeating-linear-gradient(45deg,#7f1d1d_0_6px,#991b1b_6px_12px)] font-black shadow-lg transition sm:h-28 sm:w-20 ${canAct ? "border-amber-300 hover:brightness-125 active:scale-95" : "border-white/30 opacity-80"} ${canAct && playable.size === 0 ? "animate-[oc-pulse_1s_ease-in-out_infinite]" : ""}`}
              aria-label={v.pending > 0 ? `공격 받기 — ${v.pending}장 먹기` : "카드 1장 뽑기"}
            >
              <span className="text-2xl">🂠</span>
              <span className="mt-1 rounded-full bg-black/50 px-1.5 text-[10px] tabular-nums">{v.deck.length}장</span>
            </button>
            <span className="text-[10px] text-white/60">{myTurn ? (v.pending > 0 ? `받기 +${v.pending}` : "뽑기") : "덱"}</span>
          </div>
          <div ref={pileRef} className="relative flex flex-col items-center gap-1">
            <div className="relative h-24 w-16 sm:h-28 sm:w-20">
              {prevCards.map((c, i) => (
                <div key={`${c}-${i}`} className="absolute inset-0" style={{ transform: `rotate(${(i - 1) * 9}deg) translate(${(i - 1) * 4}px, 2px)`, opacity: 0.55 }}>
                  <PlayingCard card={c} size="xl" />
                </div>
              ))}
              <div className="absolute inset-0">
                <PlayingCard key={`${top}-${v.discard.length}`} card={top} size="xl" fresh title={`맨 위: ${cardLabel(top)}`} />
              </div>
            </div>
            <span className="text-[10px] text-white/60">버린 카드 {v.discard.length}장</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold">
          {v.suit === null ? (
            <span className="rounded-full bg-fuchsia-500/30 px-2 py-0.5">🃏 조커 — 아무 카드나 OK</span>
          ) : (
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-slate-900">
              낼 무늬 <b style={{ color: v.suit === 1 || v.suit === 2 ? "#dc2626" : "#0f172a" }}>{SUIT_SYMBOLS[v.suit]} {SUIT_NAMES[v.suit]}</b>
              {!isJoker(top) && <> · 또는 숫자 <b>{rankLabel(rankOf(top))}</b></>}
              {lastPlay?.effect === "change" && " (7로 바뀜)"}
            </span>
          )}
          {v.pending > 0 && (
            <span className="animate-[oc-pulse_0.9s_ease-in-out_infinite] rounded-full bg-rose-600 px-2 py-0.5 text-white">
              💥 공격 누적 +{v.pending}장 — {nameOf(v.turn)} 차례
            </span>
          )}
        </div>
        {v.pending > 0 && myTurn && (
          <p className="break-keep text-center text-[11px] text-rose-100">
            막으려면 +{v.attackPower} 이상 공격 카드(같은 무늬·숫자, 조커는 언제나){rankOf(top) === 2 && !isJoker(top) ? ` 또는 ${SUIT_SYMBOLS[suitOf(top)]}3` : ""} — 없으면 덱을 눌러 {v.pending}장 받기
          </p>
        )}
      </div>

      {/* my hand */}
      <div className={`${PANEL} border-emerald-200/40 ${myTurn ? "shadow-[0_0_18px_rgba(252,211,77,0.35)]" : ""}`}>
        <div className={H}>
          <span className="flex items-center gap-1.5">
            <SeatDot seat={me} />내 손패 <span className="font-normal text-white/50">{hand.length}장</span>
            {myTurn && <span className="rounded-full bg-amber-400/30 px-1.5 text-[10px] text-amber-50">🎯 내 차례</span>}
            {limit > 0 && hand.length >= limit - 4 && imIn && <span className="rounded-full bg-rose-500/40 px-1.5 text-[10px]">⚠️ 파산까지 {limit - hand.length}장</span>}
          </span>
          {myTurn && hand.length === 2 && (
            <button
              type="button"
              onClick={() => {
                setArmed((a) => !a);
                setArmedTurn(v.turns);
                sound().play("ui");
              }}
              className={`min-h-9 rounded-full border px-2.5 text-[11px] font-black transition ${armed ? "border-amber-200 bg-amber-400 text-slate-900" : "border-amber-300/60 bg-amber-400/15 text-amber-100 animate-[oc-pulse_1.2s_ease-in-out_infinite]"}`}
              aria-pressed={armed}
            >
              {armed ? "✅ 원카드 외침 준비" : "🙌 원카드 외치며 내기"}
            </button>
          )}
        </div>
        {!imIn ? (
          <p className="py-3 text-center text-sm text-white/70">{v.broke.includes(me) ? "💸 파산했어요 — 남은 판을 구경해요" : `🏁 ${v.out.indexOf(me) + 1}등으로 손패를 다 털었어요!`}</p>
        ) : (
          <div className="flex flex-wrap justify-center gap-1">
            {hand.map((c, i) => (
              <PlayingCard key={`${c}-${i}`} card={c} size="lg" playable={playable.has(c) && canAct} dim={myTurn && !playable.has(c)} onClick={myTurn ? () => tapCard(c) : undefined} title={`${cardLabel(c)}${myTurn ? (playable.has(c) ? " — 낼 수 있어요" : " — 지금은 못 내요") : ""}`} />
            ))}
          </div>
        )}
        {myTurn && (
          <p className="mt-1.5 text-center text-[11px] text-amber-100/85">
            {v.pending > 0 ? (playable.size > 0 ? "⚔️ 빛나는 카드로 받아치거나, 덱을 눌러 공격을 받아요" : `😵 막을 카드가 없어요 — 덱을 눌러 ${v.pending}장 받기`) : playable.size > 0 ? "🎯 빛나는 카드를 내거나, 덱을 눌러 1장 뽑아요" : "📥 낼 카드가 없어요 — 덱을 눌러 1장 뽑기"}
          </p>
        )}
      </div>

      {!ended && !myTurn && !calling && (
        <div className={`${PANEL} text-center text-sm text-white/75`}>
          <SeatDot seat={v.turn} /> <b>{nameOf(v.turn)}</b>의 차례{v.pending > 0 ? ` — 💥 +${v.pending}장 공격을 받는 중` : ""}
        </div>
      )}

      {ended && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>
          <span>📜 기록</span>
          <span className="text-[10px] font-normal text-white/45">남은 사람 {alive.length}명</span>
        </div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {v.log.length === 0 && <li className="text-white/50">같은 무늬나 같은 숫자를 내요. 한 장 남으면 원카드!</li>}
          {v.log.slice(0, 12).map((r, i) => (
            <li key={r.id} className={i === 0 ? "animate-[oc-in_0.3s_ease-out] font-semibold text-white" : ""}>
              {recLine(r, nameOf, me)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function SeatChip({ v, seat, name }: { v: GameState; seat: Seat; name: string }) {
  const n = v.hands[seat]?.length ?? 0;
  const turn = v.turn === seat && v.phase === "play";
  const broke = v.broke.includes(seat);
  const out = v.out.indexOf(seat);
  const one = n === 1 && !broke && out < 0;
  const limit = v.options.bankrupt;
  const shout = v.log.find((r) => r.kind === "call" && r.seat === seat && r.turn >= v.turns - 1);
  return (
    <div className={`${PANEL} relative !p-1.5 ${turn ? "border-amber-300/80 shadow-[0_0_12px_rgba(252,211,77,0.35)]" : ""} ${broke ? "opacity-50" : ""}`}>
      <div className="flex min-w-0 items-center gap-1 text-[11px] font-bold">
        <SeatDot seat={seat} />
        <span className="truncate">{name}</span>
        {turn && <span className="shrink-0 rounded-full bg-amber-400/40 px-1 text-[9px]">{v.pending > 0 ? `💥+${v.pending}` : "🎯"}</span>}
      </div>
      <div className="mt-1 flex items-center justify-between gap-1">
        <div className="flex h-9 min-w-0 items-center">
          {broke ? (
            <span className="text-[11px] text-rose-200">💸 파산</span>
          ) : out >= 0 ? (
            <span className="text-[11px] text-emerald-200">🏁 {out + 1}등</span>
          ) : (
            Array.from({ length: Math.min(n, 8) }, (_, i) => (
              <span key={i} className={i === 0 ? "" : "-ml-3.5"}>
                <PlayingCard card={-1} size="sm" />
              </span>
            ))
          )}
        </div>
        {!broke && out < 0 && (
          <span className={`shrink-0 rounded-full px-1.5 text-xs font-black tabular-nums ${one ? "bg-amber-400 text-slate-900" : limit > 0 && n >= limit - 4 ? "bg-rose-500/60" : "bg-black/40"}`} title="손패 장수">
            {one ? "☝️ 1" : `${n}장`}
          </span>
        )}
      </div>
      {shout && one && <span className="absolute -top-2 right-1 rounded-full bg-amber-300 px-1.5 text-[10px] font-black text-slate-900 shadow">원카드!</span>}
    </div>
  );
}

function EventBanner({ rec, me, nameOf }: { rec: Rec; me: Seat; nameOf: (s: Seat) => string }) {
  const who = rec.seat === me ? "내가" : `${nameOf(rec.seat)}`;
  let big = "";
  let small = "";
  let tone = "from-slate-700/95 to-slate-900/95 border-white/60";
  if (rec.kind === "play") {
    big = EFFECT_TEXT[rec.effect ?? "normal"] ?? "";
    small = `${who} ${cardLabel(rec.card ?? 0)}`;
    if (rec.effect === "attack" || rec.effect === "counter") {
      big = `${big} +${rec.count}`;
      tone = "from-rose-600/95 to-rose-950/95 border-rose-200";
    } else if (rec.effect === "block") tone = "from-sky-600/95 to-sky-950/95 border-sky-200";
    else if (rec.effect === "change") {
      big = `🎨 ${SUIT_SYMBOLS[rec.suit ?? 0]} ${SUIT_NAMES[rec.suit ?? 0]}`;
      tone = "from-violet-600/95 to-violet-950/95 border-violet-200";
    } else tone = "from-amber-600/95 to-amber-950/95 border-amber-200";
  } else if (rec.kind === "draw") {
    big = `😵 +${rec.count}장`;
    small = `${rec.seat === me ? "내가" : nameOf(rec.seat)} 공격을 받았어요`;
    tone = "from-rose-700/95 to-rose-950/95 border-rose-200";
  } else if (rec.kind === "catch") {
    big = "🚨 잡았다!";
    small = `${who} → ${rec.target === me ? "나" : nameOf(rec.target ?? 0)} +${CATCH_PENALTY}장`;
    tone = "from-orange-600/95 to-orange-950/95 border-orange-200";
  } else if (rec.kind === "call") {
    big = "🙌 원카드!";
    small = `${rec.seat === me ? "내가" : nameOf(rec.seat)} 외쳤어요`;
    tone = "from-amber-500/95 to-amber-900/95 border-amber-100";
  } else if (rec.kind === "broke") {
    big = "💸 파산!";
    small = `${rec.seat === me ? "내가" : nameOf(rec.seat)} ${rec.count}장으로 탈락`;
    tone = "from-zinc-700/95 to-zinc-950/95 border-zinc-300";
  } else if (rec.kind === "out") {
    big = `🏁 ${rec.place}등!`;
    small = `${rec.seat === me ? "내가" : nameOf(rec.seat)} 손패를 다 털었어요`;
    tone = "from-emerald-600/95 to-emerald-950/95 border-emerald-200";
  }
  if (!big) return null;
  return (
    <div className="pointer-events-none absolute inset-x-2 top-[38%] z-30 flex justify-center" role="status" aria-live="polite">
      <div className={`animate-[oc-banner_1.5s_ease-out_forwards] rounded-2xl border-2 bg-gradient-to-b px-4 py-2 text-center shadow-2xl ${tone}`}>
        <div className="text-2xl font-black tracking-wide sm:text-3xl">{big}</div>
        {small && <div className="mt-0.5 break-keep text-xs font-bold text-white/90">{small}</div>}
      </div>
    </div>
  );
}

function CallWindow({ v, me, nameOf, sent, onPress }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; sent: boolean; onPress: () => void }) {
  const caller = v.call!.seat;
  const mine = caller === me;
  const canPress = isActive(v, me) && !sent;
  return (
    <div className="absolute inset-x-2 bottom-3 z-40 flex justify-center">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border-2 border-amber-200 bg-gradient-to-b from-amber-500/95 to-orange-800/95 p-2.5 text-center shadow-2xl">
        <div className="text-sm font-black">{mine ? "☝️ 한 장 남았어요! 빨리 외치세요!" : `☝️ ${nameOf(caller)}의 카드가 한 장!`}</div>
        <button
          type="button"
          disabled={!canPress}
          onClick={onPress}
          className={`mt-2 min-h-14 w-full rounded-xl text-xl font-black shadow-lg transition active:scale-95 disabled:opacity-50 ${mine ? "bg-white text-amber-700" : "bg-rose-600 text-white"} ${canPress ? "animate-[oc-pulse_0.6s_ease-in-out_infinite]" : ""}`}
        >
          {sent ? "⏳ 보냈어요…" : mine ? "🙌 원카드!" : `🚨 잡았다! (+${CATCH_PENALTY}장)`}
        </button>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/30">
          <div className="h-full origin-left bg-white" style={{ animation: "oc-bar 3s linear forwards" }} />
        </div>
        <p className="mt-1 break-keep text-[10px] text-white/85">{mine ? "다른 사람이 먼저 '잡았다'를 누르면 1장을 먹어요" : "먼저 누르면 그 사람이 1장 먹어요 — 본인이 먼저 외치면 무효"}</p>
      </div>
    </div>
  );
}

function SuitPicker({ card, hand, onPick, onCancel }: { card: number; hand: number[]; onPick: (suit: number) => void; onCancel: () => void }) {
  const counts = [0, 1, 2, 3].map((s) => hand.filter((c) => c !== card && suitOf(c) === s).length);
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-3" role="dialog" aria-label="바꿀 무늬 고르기">
      <div className="w-full max-w-xs rounded-2xl border border-violet-200/60 bg-gradient-to-b from-violet-800 to-slate-900 p-3 text-center shadow-2xl">
        <div className="text-sm font-black">🎨 {cardLabel(card)} — 어떤 무늬로 바꿀까요?</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[0, 1, 2, 3].map((s) => (
            <button key={s} type="button" onClick={() => onPick(s)} className="flex min-h-14 flex-col items-center justify-center rounded-xl bg-white font-black shadow transition hover:scale-[1.03] active:scale-95" style={{ color: s === 1 || s === 2 ? "#dc2626" : "#0f172a" }}>
              <span className="text-2xl leading-none">{SUIT_SYMBOLS[s]}</span>
              <span className="text-[11px]">
                {SUIT_NAMES[s]} <span className="text-slate-500">· 내 손 {counts[s]}장</span>
              </span>
            </button>
          ))}
        </div>
        <button type="button" onClick={onCancel} className="mt-2 text-xs text-white/70 underline">
          취소
        </button>
      </div>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-amber-300/40 bg-amber-400/10 p-2.5 text-[12px] text-amber-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🃏 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          맨 위 카드와 <b>같은 무늬</b> 또는 <b>같은 숫자</b>를 내요. 없으면 덱에서 1장.
        </li>
        <li>
          <b>2·A·조커는 공격</b>(+2·+3·♠A +5·흑백 +5·컬러 +7) — 같거나 센 공격으로 받아치면 누적! 2는 같은 무늬 3으로 막아요.
        </li>
        <li>
          <b>J</b> 점프 · <b>Q</b> 방향 전환 · <b>K</b> 한 번 더 · <b>7</b> 무늬 바꾸기.
        </li>
        <li>
          한 장 남으면 <b>🙌 원카드!</b> — 남이 먼저 <b>🚨 잡았다</b>를 누르면 1장 먹어요. 먼저 다 털면 승리!
        </li>
      </ul>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const won = v.winner === me;
  const ranks = useMemo(() => {
    const key = (seat: Seat) => (seat === v.winner ? -1 : v.out.includes(seat) ? v.out.indexOf(seat) : v.broke.includes(seat) ? 1000 + v.broke.length - v.broke.indexOf(seat) : 100 + (v.hands[seat]?.length ?? 0));
    return Array.from({ length: v.seatCount }, (_, s) => s).sort((a, b) => key(a) - key(b));
  }, [v]);
  return (
    <div className={`${PANEL} ${won ? "border-amber-300/60" : "border-white/20"}`}>
      <div className="text-center">
        <div className="text-4xl">{won ? "🏆" : "🃏"}</div>
        <div className="mt-1 text-lg font-black">{v.winner === null ? "게임 끝" : won ? "우승! 손패를 다 털었어요!" : `${nameOf(v.winner)} 우승!`}</div>
        <p className="text-xs text-white/70">
          {v.outcome?.reason === "lastStanding" ? "다른 사람이 모두 파산했어요" : v.outcome?.reason === "stall" ? "더 낼 카드가 없어 남은 장수로 순위를 정했어요" : "먼저 손패를 비웠어요"} · {v.turns - 1}수
        </p>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        {ranks.map((seat, i) => {
          const t = v.tally[seat] ?? {};
          const hand = v.hands[seat] ?? [];
          return (
            <div key={seat} className={`flex flex-col gap-1 rounded-lg px-2 py-1 text-xs ${seat === me ? "bg-emerald-400/15" : "bg-black/20"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <span className="w-5 text-center">{i === 0 ? "🏆" : `${i + 1}`}</span>
                  <SeatDot seat={seat} /> <span className="truncate">{nameOf(seat)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-white/80">
                  {v.broke.includes(seat) ? <span>💸 파산</span> : <b>{hand.length}장 남음</b>}
                  <span title="공격">💥{t.attacks ?? 0}</span>
                  <span title="먹은 카드">📥{t.drawn ?? 0}</span>
                </span>
              </div>
              {hand.length > 0 && (
                <div className="flex flex-wrap gap-0.5">
                  {hand.map((c, k) => (
                    <PlayingCard key={`${c}-${k}`} card={c} size="sm" />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-slate-900 hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
