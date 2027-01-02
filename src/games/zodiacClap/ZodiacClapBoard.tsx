"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { claimedValues, hiddenLeft, LUCKY_POINTS, peeled, pendingSeats, pointsOf, yardShown, type EngineAction, type GameState, type Seat, type Source, type TurnRecord } from "./engine";
import { zodiacOf } from "./cards";
import { clapIntensity, clapSoundCues, getZodiacClapSound } from "./zodiacClapSound";
import { confirmTap, emptyTally, markGameDone, noteFail, noteFlip, noteTurnEnd, readConfirmPref, srcKey, writeConfirmPref, type Armed } from "./touch";
import { sendTouchSignals } from "@/lib/analytics/touchSignals";

export interface ZodiacClapBoardProps {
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
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00"];

const PANEL = "rounded-2xl border border-white/10 bg-[#2a1220]/85 p-2 text-white shadow-lg sm:p-2.5";
/** No new flip within this long of the last one (accidental double tap). */
export const FLIP_COOLDOWN_MS = 450;
/** Wall clock, read only from event handlers and effects. */
const clockMs = () => Date.now();
const localStore = () => (typeof window === "undefined" ? null : window.localStorage);
/** A short buzz where the device can (Android); iOS Safari has no vibration API. */
function buzz() {
  try {
    navigator.vibrate?.(15);
  } catch {
    // ignore
  }
}
type Mark = "armed" | "pending" | undefined;
const MARK_RING: Record<"armed" | "pending", string> = {
  armed: "ring-4 ring-white ring-offset-1 ring-offset-[#2a1220]",
  pending: "animate-pulse ring-2 ring-amber-200 ring-offset-1 ring-offset-[#2a1220]",
};

const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-rose-50/85";

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

/** "yard" fills a grid cell (6 columns on phones, 9 from sm; each column at most 4.5rem) — big, spaced thumb targets. */
type CardSize = "sm" | "md" | "lg" | "yard";
const SIZE: Record<CardSize, string> = {
  sm: "h-10 w-7 rounded-md text-[11px]",
  md: "h-14 w-10 rounded-lg text-sm",
  lg: "h-16 w-11 rounded-lg text-base sm:h-[4.5rem] sm:w-12",
  yard: "aspect-[3/4] w-full rounded-lg text-sm",
};

/** A zodiac card. `v` 0 = face down. Number first (big), animal second — never color only. */
function ZCard({ v, size, raised, fresh, glow, dim, mark, onClick, title }: { v: number; size: CardSize; raised?: boolean; fresh?: boolean; glow?: boolean; dim?: boolean; mark?: Mark; onClick?: () => void; title?: string }) {
  const base = `relative flex shrink-0 flex-col items-center justify-center border-2 font-black tabular-nums transition ${SIZE[size]}`;
  const anim = fresh ? "animate-[zc-flip_0.42s_ease-out]" : "";
  const lift = mark === "armed" ? "-translate-y-2" : raised ? "-translate-y-1.5" : "";
  const ring = mark ? MARK_RING[mark] : glow ? "ring-2 ring-amber-300 ring-offset-1 ring-offset-[#2a1220]" : "";
  let body;
  let cls;
  let label = title;
  if (v > 0) {
    const z = zodiacOf(v);
    cls = `border-white/70 text-slate-900 ${dim ? "opacity-60" : ""}`;
    body = (
      <>
        <span className={`absolute left-0.5 top-0 leading-none ${size === "sm" ? "text-[10px]" : "text-xs"}`}>{v}</span>
        <span className={size === "sm" ? "text-sm leading-none" : size === "md" ? "text-xl leading-none" : size === "yard" ? "text-2xl leading-none" : "text-2xl leading-none"}>{z.emoji}</span>
        {size !== "sm" && <span className="text-[8px] font-bold leading-none opacity-80">{z.name}</span>}
        {size === "sm" && <span className="text-[9px] leading-none">{v}</span>}
      </>
    );
    label ??= `${v} ${z.name}`;
    return (
      <Wrap onClick={onClick} className={`${base} ${cls} ${anim} ${lift} ${ring}`} style={{ background: `linear-gradient(160deg, #fff7ed 0%, ${z.color} 160%)` }} label={label}>
        {body}
      </Wrap>
    );
  }
  cls = onClick
    ? "border-amber-300/70 bg-[repeating-linear-gradient(45deg,#7f1d1d_0_6px,#991b1b_6px_12px)] text-amber-100 hover:border-amber-200 hover:brightness-125 active:scale-95"
    : "border-rose-200/25 bg-[repeating-linear-gradient(45deg,#4c0519_0_6px,#5f0f24_6px_12px)] text-rose-100/50";
  body =
    mark === "armed" ? (
      <span className="flex flex-col items-center text-[10px] font-bold leading-tight">
        <span className="text-base">👆</span>한번 더
      </span>
    ) : (
      <span className={size === "sm" ? "text-[10px]" : "text-sm"}>?</span>
    );
  return (
    <Wrap onClick={onClick} className={`${base} ${cls} ${anim} ${lift} ${ring}`} label={label ?? "엎어 둔 카드"}>
      {body}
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

function srcLabel(src: Source, nameOf: (s: Seat) => string, me: Seat): string {
  if (src.kind === "yard") return `마당 ${src.index + 1}번`;
  const who = src.seat === me ? "내" : `${nameOf(src.seat)}의`;
  return `${who} ${src.kind === "low" ? "제일 작은 수" : "제일 큰 수"}`;
}

function recLine(m: TurnRecord, nameOf: (s: Seat) => string, me: Seat, memo: boolean): string {
  const who = m.actor === me ? "나" : nameOf(m.actor);
  const trail = memo && m.values.length > 0 ? ` (${m.values.map((v, i) => `${m.srcs[i] ? srcLabel(m.srcs[i], nameOf, me) : ""} ${zodiacOf(v).emoji}${v}`).join(" → ")})` : "";
  switch (m.result) {
    case "trio":
      return `👏 ${who} — ${zodiacOf(m.value!).emoji} ${zodiacOf(m.value!).name} 짝짝짝!${m.lucky ? ` 🎊 올해의 띠 +${LUCKY_POINTS}점` : " +1점"}`;
    case "fail":
      return `💨 ${who} — ${m.count}장째에서 꽝${trail}`;
    case "timeout":
      return `⌛ ${who} — 시간 초과${m.count > 0 ? `, ${m.count}장 되돌림` : ""}${trail}`;
    case "pass":
      return `⌛ ${who} — 시간 초과로 차례 넘김`;
  }
}

export default function ZodiacClapBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: ZodiacClapBoardProps) {
  const sound = getZodiacClapSound;
  useSoundCues(v, sound, clapSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", clapIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const myTurn = pendingSeats(v).includes(me);
  const ended = v.phase === "ended";
  const showing = v.phase === "show";
  const secLeft = deadlineMs && v.phase === "pick" ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const lucky = zodiacOf(v.lucky);
  const memo = v.options.memo;

  // one tap = one flip; block a second tap until the table answers, and for
  // FLIP_COOLDOWN_MS in any case — a thumb bounce onto the neighbouring card
  // would otherwise flip it as soon as a fast (lockstep) table has answered.
  const [sentStage, setSentStage] = useState(-1);
  const lastFlipAtRef = useRef(0);
  const canAct = myTurn && sentStage !== v.stage;
  // 두 번 눌러 뒤집기 (on for this device's first game) + the lifted card and the one on its way
  const [confirmOn, setConfirmOn] = useState(() => readConfirmPref(localStore()));
  const [armed, setArmed] = useState<Armed | null>(null);
  const [pending, setPending] = useState<{ stage: number; key: string } | null>(null);
  const markOf = (src: Source): Mark => {
    const k = srcKey(src);
    if (pending && pending.stage === v.stage && pending.key === k) return "pending";
    if (confirmOn && armed && armed.stage === v.stage && armed.key === k) return "armed";
    return undefined;
  };
  // mis-tap proxy: how soon each flip came after the previous card appeared, and which were 꽝
  const tallyRef = useRef(emptyTally());
  const seenAtRef = useRef(0);
  const flipQuickRef = useRef<{ stage: number; quick: boolean } | null>(null);
  useEffect(() => {
    seenAtRef.current = clockMs();
    const f = flipQuickRef.current;
    if (!f || v.stage === f.stage) return;
    flipQuickRef.current = null;
    if (v.turn === me && v.phase === "show" && v.show?.kind === "fail" && !v.show.timeout) noteFail(tallyRef.current, f.quick);
  }, [v.stage, v.turn, v.phase, v.show, me]);
  function tap(src: Source) {
    if (!canAct) return;
    const now = clockMs();
    if (now - lastFlipAtRef.current < FLIP_COOLDOWN_MS) {
      buzz();
      return;
    }
    const key = srcKey(src);
    if (confirmOn) {
      const d = confirmTap(armed, v.stage, key, now);
      if (d === "ignore") return;
      if (d === "arm") {
        setArmed({ stage: v.stage, key, at: now });
        armedTurnRef.current = v.turns;
        sound().play("ui");
        return;
      }
    }
    lastFlipAtRef.current = now;
    setArmed(null);
    armedTurnRef.current = null;
    setPending({ stage: v.stage, key });
    flipQuickRef.current = { stage: v.stage, quick: noteFlip(tallyRef.current, v.reveals.length, now - seenAtRef.current) };
    sound().play("select");
    setSentStage(v.stage);
    onAction({ type: "REVEAL", seat: me, stage: v.stage, src });
  }
  function toggleConfirm() {
    const on = !confirmOn;
    setConfirmOn(on);
    setArmed(null);
    armedTurnRef.current = null;
    writeConfirmPref(localStore(), on);
  }
  // how my turns ended: ran out of time, and whether a card was still lifted then
  const armedTurnRef = useRef<number | null>(null);
  const lastRecTurnRef = useRef(v.last?.turn ?? -1);
  useEffect(() => {
    const rec = v.last;
    if (!rec || rec.turn === lastRecTurnRef.current) return;
    lastRecTurnRef.current = rec.turn;
    noteTurnEnd(tallyRef.current, rec, me, armedTurnRef.current);
    if (rec.actor === me) armedTurnRef.current = null;
  }, [v.last, me]);

  // Tap signals go out as snapshots keyed by this board's random id: when the
  // page is hidden or closed, when the board unmounts (left the room), and a
  // final one at the end — so players who quit mid-game (maybe right after a
  // mis-tap) are counted too. The server keeps the latest snapshot per id.
  const [signalId] = useState(() => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : ""));
  const confirmRef = useRef(confirmOn);
  useEffect(() => {
    confirmRef.current = confirmOn;
  }, [confirmOn]);
  const finishedRef = useRef(false);
  const lastSnapRef = useRef("");
  useEffect(() => {
    const snapshot = () => {
      const t = tallyRef.current;
      if (finishedRef.current || !signalId || (t.turns === 0 && t.flips === 0)) return;
      const key = JSON.stringify(t) + confirmRef.current;
      if (key === lastSnapRef.current) return;
      lastSnapRef.current = key;
      sendTouchSignals("zodiac-clap", { ...t, confirm: confirmRef.current, sid: signalId, finished: false });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") snapshot();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", snapshot);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", snapshot);
      snapshot();
    };
  }, [signalId]);
  // once per match: count this device's finished game (ends the default confirm mode) and send the final snapshot
  useEffect(() => {
    if (!ended || finishedRef.current) return;
    finishedRef.current = true;
    markGameDone(localStore());
    const t = tallyRef.current;
    if (signalId && (t.turns > 0 || t.flips > 0)) sendTouchSignals("zodiac-clap", { ...t, confirm: confirmOn, sid: signalId, finished: true });
  }, [ended, confirmOn, signalId]);

  // start gong, my-turn chime, last-5-s tick
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (v.turns === 1 && v.stage === 0) sound().play("start");
  }, [v.turns, v.stage, sound]);
  const turnRef = useRef(-1);
  useEffect(() => {
    if (myTurn && v.reveals.length === 0 && turnRef.current !== v.turns) {
      turnRef.current = v.turns;
      tallyRef.current.turns++;
      sound().play("myTurn");
    }
  }, [myTurn, v.turns, v.reveals.length, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound]);

  // the newest reveal flips in once
  const freshKey = useMemo(() => {
    const r = v.reveals[v.reveals.length - 1];
    if (!r) return "";
    return r.src.kind === "yard" ? `y:${r.src.index}` : `h:${r.src.seat}:${r.pos}`;
  }, [v.reveals]);

  // a short toast for how the last turn ended (pass / timeout / someone's trio)
  const [toast, setToast] = useState<{ turn: number; m: TurnRecord } | null>(null);
  const [toastTurn, setToastTurn] = useState(v.last?.turn ?? 0);
  if (v.last && v.last.turn !== toastTurn) {
    setToastTurn(v.last.turn);
    if (v.last.result === "pass" || v.last.result === "timeout") setToast({ turn: v.last.turn, m: v.last });
  }
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 1800);
    return () => window.clearTimeout(id);
  }, [toast]);

  const order = useMemo(() => Array.from({ length: v.seatCount }, (_, k) => (me + 1 + k) % v.seatCount).filter((s) => s !== me), [v.seatCount, me]);
  const target = v.reveals[0]?.value;
  const failed = showing && v.show?.kind === "fail";
  const matchPoint = Array.from({ length: v.seatCount }, (_, s) => s).filter((s) => pointsOf(v, s) >= v.options.target - 1);
  const claimed = new Set(claimedValues(v));

  /** Seat panel hand: face-down cards, shown ones at their place, low/high buttons below. */
  function handRow(seat: Seat) {
    const hand = v.hands[seat] ?? [];
    const own = seat === me;
    const p = peeled(v, seat);
    const left = hiddenLeft(v, seat);
    const shownIdx = new Set<number>();
    for (const r of v.reveals) if (r.src.kind !== "yard" && r.src.seat === seat) shownIdx.add(r.pos);
    const size: CardSize = own ? "lg" : "sm";
    const mLow = markOf({ kind: "low", seat });
    const mHigh = markOf({ kind: "high", seat });
    return (
      <>
        <div className={`flex flex-wrap ${own ? "gap-1" : "gap-0.5"}`}>
          {hand.length === 0 && <span className="text-[11px] text-white/45">손에 카드가 없어요</span>}
          {hand.map((val, i) => {
            return (
              <ZCard
                key={i}
                v={val}
                size={size}
                raised={shownIdx.has(i)}
                glow={shownIdx.has(i) && target === val && !failed}
                fresh={freshKey === `h:${seat}:${i}`}
                title={own ? `${val} ${zodiacOf(val).name}${shownIdx.has(i) ? " (모두에게 공개됨)" : " — 나만 보여요"}` : shownIdx.has(i) ? undefined : "엎어 둔 카드"}
              />
            );
          })}
        </div>
        {!ended && (
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!canAct || left <= 0}
              onClick={() => tap({ kind: "low", seat })}
              className={`min-h-12 flex-1 rounded-xl ${mLow ? MARK_RING[mLow] : ""} border border-sky-300/50 bg-sky-500/20 px-2 text-xs font-bold text-sky-50 sm:min-h-10 transition hover:bg-sky-500/35 active:scale-95 disabled:border-white/10 disabled:bg-white/5 disabled:text-white/30`}
              aria-label={`${own ? "내" : nameOf(seat) + "의"} 제일 작은 수 공개`}
            >
              {mLow === "armed" ? "👆 한 번 더 = 뒤집기" : <>🔽 {own ? "내 " : ""}제일 작은 수{p.low > 0 ? ` (${p.low + 1}번째)` : ""}</>}
            </button>
            <span className="shrink-0 text-[10px] text-white/45">{left}장</span>
            <button
              type="button"
              disabled={!canAct || left <= 0}
              onClick={() => tap({ kind: "high", seat })}
              className={`min-h-12 flex-1 rounded-xl ${mHigh ? MARK_RING[mHigh] : ""} border border-orange-300/50 bg-orange-500/20 px-2 text-xs font-bold text-orange-50 sm:min-h-10 transition hover:bg-orange-500/35 active:scale-95 disabled:border-white/10 disabled:bg-white/5 disabled:text-white/30`}
              aria-label={`${own ? "내" : nameOf(seat) + "의"} 제일 큰 수 공개`}
            >
              {mHigh === "armed" ? "👆 한 번 더 = 뒤집기" : <>🔼 {own ? "내 " : ""}제일 큰 수{p.high > 0 ? ` (${p.high + 1}번째)` : ""}</>}
            </button>
          </div>
        )}
      </>
    );
  }

  function trioChips(seat: Seat) {
    const list = v.trios[seat] ?? [];
    return (
      <span className="flex shrink-0 items-center gap-0.5">
        {list.map((val, i) => (
          <span
            key={val}
            className={`inline-flex items-center rounded-full px-1 text-[11px] leading-5 ${val === v.lucky ? "bg-amber-300 text-slate-900" : "bg-white/15"} ${i === list.length - 1 && v.last?.result === "trio" && v.last.actor === seat ? "animate-[zc-pop_0.6s_ease-out]" : ""}`}
            title={`${zodiacOf(val).name} 셋${val === v.lucky ? " (올해의 띠 · 2점)" : ""}`}
          >
            {zodiacOf(val).emoji}
            <b className="ml-0.5 tabular-nums">{val}</b>
          </span>
        ))}
        <b className="ml-1 rounded-full bg-rose-500/30 px-1.5 text-[11px] tabular-nums text-rose-50" title="점수 (짝 하나 1점 · 올해의 띠 2점)">
          ⭐{pointsOf(v, seat)}/{v.options.target}
        </b>
      </span>
    );
  }

  return (
    <div className={`relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-gradient-to-b from-[#4a1430] via-[#2b0f22] to-[#160a14] p-2 text-white sm:p-3 ${failed ? "animate-[zc-shake_0.4s_ease-in-out]" : ""}`}>
      <MyTurnOverlay isMyTurn={myTurn && !ended && v.reveals.length === 0} sound={false} />
      <style>{`
        @keyframes zc-flip{0%{transform:rotateY(90deg) scale(.8);opacity:.4}55%{transform:rotateY(0) scale(1.14)}100%{transform:rotateY(0) scale(1);opacity:1}}
        @keyframes zc-pop{0%{transform:scale(.3)}60%{transform:scale(1.3)}100%{transform:scale(1)}}
        @keyframes zc-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-5px)}40%{transform:translateX(5px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}
        @keyframes zc-clap{0%{transform:scale(.2) rotate(-20deg);opacity:0}50%{transform:scale(1.35) rotate(8deg);opacity:1}100%{transform:scale(1) rotate(0);opacity:1}}
        @keyframes zc-banner{0%{transform:scale(.6);opacity:0}18%{transform:scale(1.08);opacity:1}30%{transform:scale(1)}100%{transform:scale(1);opacity:1}}
        @keyframes zc-stamp{0%{transform:scale(2.4) rotate(-18deg);opacity:0}60%{transform:scale(.92) rotate(-10deg);opacity:1}100%{transform:scale(1) rotate(-10deg);opacity:1}}
        @keyframes zc-confetti{0%{transform:translateY(-10px) rotate(0);opacity:1}100%{transform:translateY(220px) rotate(540deg);opacity:0}}
        @keyframes zc-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
      `}</style>

      {/* show-phase spotlight: 짝짝짝! or 꽝! */}
      {showing && <ShowBanner key={v.stage} v={v} me={me} nameOf={nameOf} />}
      {toast && (
        <div className="pointer-events-none absolute inset-x-2 top-14 z-30 flex justify-center" role="status" aria-live="polite">
          <div className="animate-[zc-in_0.25s_ease-out] rounded-full border border-white/20 bg-slate-900/90 px-3 py-1.5 text-xs font-bold">{recLine(toast.m, nameOf, me, false)}</div>
        </div>
      )}

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">👏</span>
          짝짝짝 십이지
          <span className="rounded-full border border-amber-300/60 bg-amber-300/15 px-2 py-0.5 text-[11px] font-bold text-amber-100" title="올해의 띠 — 이 띠 셋은 2점!">
            🎊 올해의 띠 {lucky.emoji} {lucky.n} {lucky.name} = {LUCKY_POINTS}점
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-rose-50">🎯 {v.options.target}점 먼저</span>
          {!ended && (
            <button
              type="button"
              onClick={toggleConfirm}
              aria-pressed={confirmOn}
              title="켜면 한 번 눌러 카드를 들어 올리고, 한 번 더 눌러야 뒤집혀요 — 잘못 누르기 방지"
              className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${confirmOn ? "border-white/70 bg-white/15 text-white" : "border-white/15 text-white/55"}`}
            >
              👆 두 번 눌러 뒤집기 {confirmOn ? "켬" : "끔"}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>}
          <SuiteSoundHud suite={sound} icon="👏" label="Zodiac Festival" preview="trio" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>
      {matchPoint.length > 0 && !ended && (
        <p className="rounded-xl bg-rose-500/20 px-2 py-1 text-[11px] font-bold text-rose-100">
          🔥 승리 직전: {matchPoint.map((s) => (s === me ? "나" : nameOf(s))).join(", ")} — 짝 하나면 끝나요
        </p>
      )}

      {v.turns <= v.seatCount && !ended && <CoachCard />}

      {/* other players */}
      {order.map((seat) => (
        <div key={seat} className={`${PANEL} ${v.turn === seat && !ended ? "border-amber-300/60" : ""}`}>
          <div className={H}>
            <span className="flex min-w-0 items-center gap-1.5">
              <SeatDot seat={seat} />
              <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
              {v.turn === seat && !ended && <span className="shrink-0 rounded-full bg-amber-400/30 px-1.5 text-[10px] text-amber-50">🎯 차례</span>}
            </span>
            {trioChips(seat)}
          </div>
          {handRow(seat)}
        </div>
      ))}

      {/* yard + this turn's tray */}
      <div className={PANEL}>
        <div className={H}>
          <span>🏮 마당 — 엎어 둔 카드 {v.yard.filter((x) => x !== null).length}장</span>
          {claimed.size > 0 && <span className="text-[10px] font-normal text-white/50">모인 띠 {claimed.size}/12</span>}
        </div>
        <div className="grid grid-cols-[repeat(6,minmax(0,4.5rem))] gap-2 pt-1.5 sm:grid-cols-[repeat(9,minmax(0,4.5rem))]">
          {v.yard.map((val, i) =>
            val === null ? (
              <div key={i} className="aspect-[3/4] w-full shrink-0 rounded-lg border-2 border-dashed border-white/10" aria-label="빈자리" />
            ) : (
              <ZCard
                key={i}
                v={val}
                size="yard"
                raised={yardShown(v, i)}
                glow={yardShown(v, i) && val === target && !failed}
                fresh={freshKey === `y:${i}`}
                mark={markOf({ kind: "yard", index: i })}
                onClick={canAct && !yardShown(v, i) ? () => tap({ kind: "yard", index: i }) : undefined}
                title={yardShown(v, i) ? undefined : `마당 ${i + 1}번 — 엎어 둔 카드`}
              />
            ),
          )}
        </div>
        <Tray v={v} me={me} nameOf={nameOf} />
      </div>

      {/* my hand */}
      <div className={`${PANEL} border-rose-200/40 ${v.turn === me && !ended ? "shadow-[0_0_18px_rgba(252,211,77,0.3)]" : ""}`}>
        <div className={H}>
          <span className="flex items-center gap-1.5">
            <SeatDot seat={me} />내 손패 <span className="font-normal text-white/50">(나만 보여요)</span>
            {v.turn === me && !ended && <span className="rounded-full bg-amber-400/30 px-1.5 text-[10px] text-amber-50">🎯 내 차례</span>}
          </span>
          {trioChips(me)}
        </div>
        {handRow(me)}
      </div>

      {!ended && !myTurn && !showing && (
        <div className={`${PANEL} text-center text-sm text-white/75`}>
          <SeatDot seat={v.turn} /> <b>{nameOf(v.turn)}</b>의 차례 — 무엇이 뒤집히는지 잘 기억해 두세요 🧠
        </div>
      )}
      {!ended && myTurn && (
        <p className="text-center text-[11px] text-amber-100/80">
          {v.reveals.length === 0 ? "🎯 내 차례 — 누구의 제일 작은/큰 수, 또는 마당 카드를 뒤집으세요" : `같은 띠를 계속 찾으세요 — ${zodiacOf(target!).emoji} ${zodiacOf(target!).name} ${v.reveals.length}/3`}
          {confirmOn && " · 👆 한 번 눌러 고르고, 한 번 더 눌러 뒤집어요"}
        </p>
      )}

      {memo && !ended && <MemoBoard v={v} me={me} nameOf={nameOf} />}
      {ended && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>
          <span>📜 기록</span>
          <span className="text-[10px] font-normal text-white/45">{memo ? "📝 메모 모드" : "🧠 기억력 모드 — 지난 공개는 기억으로!"}</span>
        </div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {v.log.length === 0 && <li className="text-white/50">축제 시작! 같은 띠 셋을 찾아 짝짝짝!</li>}
          {v.log.slice(0, 12).map((m, i) => (
            <li key={m.turn} className={i === 0 ? "animate-[zc-in_0.3s_ease-out] font-semibold text-white" : ""}>
              {recLine(m, nameOf, me, memo)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Tray({ v, me, nameOf }: { v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  if (v.reveals.length === 0) return null;
  const first = v.reveals[0].value;
  return (
    <div className="mt-2 rounded-xl border border-amber-300/40 bg-black/25 p-2">
      <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-amber-100">
        <span>
          {v.turn === me ? "내가" : `${nameOf(v.turn)}이(가)`} 뒤집은 카드
        </span>
        <span className="flex gap-0.5" aria-label={`같은 띠 ${v.reveals.filter((r) => r.value === first).length}/3`}>
          {[0, 1, 2].map((i) => {
            const r = v.reveals[i];
            const ok = r && r.value === first;
            return (
              <span key={i} className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] ${r ? (ok ? "bg-emerald-400 text-slate-900" : "bg-rose-500") : "bg-white/15"}`}>
                {r ? (ok ? "✓" : "✕") : ""}
              </span>
            );
          })}
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-1.5">
        {v.reveals.map((r, i) => (
          <div key={i} className="flex flex-col items-center gap-0.5">
            <ZCard v={r.value} size="lg" fresh={i === v.reveals.length - 1} glow={r.value === first && v.show?.kind !== "fail"} />
            <span className="line-clamp-2 max-w-16 text-center text-[9px] leading-tight break-keep text-white/60">
              <SeatName>{srcLabel(r.src, nameOf, me)}</SeatName>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ShowBanner({ v, me, nameOf }: { v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  const trio = v.show?.kind === "trio";
  const val = v.reveals[0]?.value ?? 1;
  const z = zodiacOf(val);
  const lucky = trio && val === v.lucky;
  const actor = v.turn === me ? "내가" : `${nameOf(v.turn)}이(가)`;
  if (trio) {
    return (
      <div className="pointer-events-none absolute inset-x-2 top-12 z-30 flex justify-center" role="status" aria-live="polite">
        {lucky && (
          <div className="absolute inset-0 overflow-hidden" aria-hidden>
            {Array.from({ length: 18 }, (_, i) => (
              <span key={i} className="absolute top-0 text-lg" style={{ left: `${(i * 53) % 100}%`, animation: `zc-confetti ${1.4 + (i % 5) * 0.15}s ease-in ${(i % 6) * 0.08}s forwards` }}>
                {["🎊", "✨", "🏮", "🎉"][i % 4]}
              </span>
            ))}
          </div>
        )}
        <div className={`relative w-full max-w-sm animate-[zc-banner_0.5s_ease-out] rounded-2xl border-2 bg-gradient-to-b px-3 py-2.5 text-center shadow-2xl ${lucky ? "border-amber-200 from-amber-500/95 to-rose-800/95" : "border-emerald-200 from-emerald-600/95 to-emerald-950/95"}`}>
          <div className="flex justify-center gap-1 text-3xl">
            {[0, 1, 2].map((i) => (
              <span key={i} style={{ animation: `zc-clap 0.35s ease-out ${0.12 + i * 0.18}s both` }}>
                👏
              </span>
            ))}
          </div>
          <div className="mt-0.5 text-xl font-black tracking-wide">짝짝짝!</div>
          <div className="mt-0.5 break-keep text-sm font-bold">
            {actor} {z.emoji} {z.name} 셋을 모았어요 {lucky ? `— 🎊 올해의 띠 +${LUCKY_POINTS}점!` : "+1점"}
          </div>
        </div>
      </div>
    );
  }
  const timeout = v.show?.timeout;
  return (
    <div className="pointer-events-none absolute inset-x-2 top-12 z-30 flex justify-center" role="status" aria-live="polite">
      <div className="w-full max-w-xs rounded-2xl border-2 border-rose-200 bg-gradient-to-b from-rose-700/95 to-rose-950/95 px-3 py-2 text-center shadow-2xl">
        <div className="inline-block animate-[zc-stamp_0.35s_ease-out_forwards] text-3xl font-black text-rose-50">{timeout ? "⌛ 시간 초과" : "꽝!"}</div>
        <div className="mt-0.5 break-keep text-xs text-white/85">{timeout ? "카드를 모두 되돌려요" : `띠가 달라요 — 뒤집은 카드는 제자리로, 잘 기억해 두세요 🧠`}</div>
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
        <span>👏 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          손패는 <b>작은 수 → 큰 수</b>로 정렬돼 있고, 나만 보여요.
        </li>
        <li>
          내 차례: <b>누구든(나 포함) 제일 작은/큰 수</b>, 또는 <b>마당 카드</b>를 한 장씩 뒤집어요.
        </li>
        <li>
          같은 띠가 이어지면 계속! <b>셋이면 짝짝짝</b> — 내 것이 돼요. 다른 띠가 나오면 꽝, 전부 제자리로.
        </li>
        <li>
          짝 하나 1점, 🎊 <b>올해의 띠는 2점</b>. 먼저 목표 점수에 닿으면 우승!
        </li>
      </ul>
    </div>
  );
}

/** 📝 memo mode: what has been seen and is still in play. */
function MemoBoard({ v, me, nameOf }: { v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  const claimed = new Set(claimedValues(v));
  const seats = new Map<Seat, Set<number>>();
  const yard = new Map<number, number>();
  for (const e of v.history) {
    if (claimed.has(e.value)) continue;
    if (e.src.kind === "yard") {
      if (v.yard[e.src.index] !== null) yard.set(e.src.index, e.value);
    } else if (e.src.seat !== me) {
      if (!seats.has(e.src.seat)) seats.set(e.src.seat, new Set());
      seats.get(e.src.seat)!.add(e.value);
    }
  }
  if (seats.size === 0 && yard.size === 0) return null;
  return (
    <div className={PANEL}>
      <div className={H}>📝 기억 노트 (아직 남은 공개 카드)</div>
      <ul className="flex flex-col gap-0.5 text-[11px] text-white/80">
        {[...seats.entries()].map(([seat, vals]) => (
          <li key={seat}>
            <SeatDot seat={seat} /> {nameOf(seat)}: {[...vals].sort((a, b) => a - b).map((x) => `${zodiacOf(x).emoji}${x}`).join(" · ")}
          </li>
        ))}
        {yard.size > 0 && (
          <li>
            🏮 마당:{" "}
            {[...yard.entries()]
              .sort((a, b) => a[0] - b[0])
              .map(([i, x]) => `${i + 1}번 ${zodiacOf(x).emoji}${x}`)
              .join(" · ")}
          </li>
        )}
      </ul>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const won = v.winner === me;
  const seats = Array.from({ length: v.seatCount }, (_, s) => s).sort((a, b) => (a === v.winner ? -1 : b === v.winner ? 1 : pointsOf(v, b) - pointsOf(v, a)));
  return (
    <div className={`${PANEL} ${won ? "border-amber-300/60" : "border-white/20"}`}>
      <div className="text-center">
        <div className="text-4xl">{won ? "🏆" : "🏮"}</div>
        <div className="mt-1 text-lg font-black">{v.winner === null ? "축제가 끝났어요" : won ? "우승! 짝짝짝!" : `${nameOf(v.winner)} 우승!`}</div>
        <p className="text-xs text-white/70">
          {v.outcome?.reason === "lucky" ? `🎊 올해의 띠 ${zodiacOf(v.lucky).emoji} ${zodiacOf(v.lucky).name}로 마무리!` : v.outcome?.reason === "target" ? `${v.options.target}점 먼저 달성` : "카드를 모두 모았어요"} · {v.turns - 1}턴
        </p>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        {seats.map((seat) => {
          const t = v.tally[seat] ?? {};
          return (
            <div key={seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs ${seat === me ? "bg-rose-400/15" : "bg-black/20"}`}>
              <span className="flex min-w-0 items-center gap-1 font-bold">
                {seat === v.winner ? "🏆" : ""}
                <SeatDot seat={seat} /> <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-white/80">
                <span>{(v.trios[seat] ?? []).map((x) => zodiacOf(x).emoji).join("") || "—"}</span>
                <b>⭐{pointsOf(v, seat)}</b>
                <span title="꽝">💨{t.fails ?? 0}</span>
              </span>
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
