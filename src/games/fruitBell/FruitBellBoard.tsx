"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { Frame3D, Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import { BellIcon, CardBack, CardFace, CardSlot, FruitIcon } from "./CardArt";
import { BELL_COUNT, FLIP_GAP_MS, FRUIT_NAMES, HURRY_MS, INTRO_MS, MODE_INFO, SEAT_COLORS, SEAT_SYMBOLS, timeLimitLabel, TURN_MS, WRONG_LOCK_MS } from "./data";
import { held, isOut, timeLeft, type BellAction, type BellState, type LastRing } from "./engine";
import { fruitBellCommonCues, getFruitBellSound } from "./fruitBellSound";
import RulebookModal from "./RulebookModal";
import type { FlipFx, SeatView, SweepFx, WrongFx } from "./three/FruitBell3D";

const FruitBell3D = dynamic(() => import("./three/FruitBell3D"), { ssr: false, loading: () => <Loading3D label="🍎 과일 카드를 펼치는 중…" /> });

/**
 * 과일 종 땡! 보드. 3D 테이블(기본) 또는 2D 테이블 + 아래 큰 🔔 종 버튼·🃏 뒤집기 버튼.
 *
 * 종 친 시각은 여기서 잰다 (룰북 §6): 지금 테이블(`seq`)이 이 기기 화면에 그려진 순간(`useLayoutEffect`)부터 종을 누른 순간
 * (`pointerdown`/키 — click보다 휴대폰 지연이 적다)까지. 맞았는지는 방장 판정을 기다린다 — 바로 전 테이블 유예(§6)가 있어서
 * 화면만 보고 "틀렸다"고 미리 말하면 어긋날 수 있다. 종소리는 누른 순간 바로 낸다.
 *
 * 키보드: Space = 종, Enter·F = 뒤집기.
 */

export interface FruitBellBoardProps {
  state: BellState;
  mySeat: number;
  names: string[];
  botSeats: Set<number>;
  onAction: (a: BellAction) => void;
  /** 방장 시계 − 내 시계 (ms) */
  clockOffset: number;
}

function Tag({ seat, name }: { seat: number; name: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 font-bold" style={{ color: SEAT_COLORS[seat] }}>
      <span aria-hidden>{SEAT_SYMBOLS[seat]}</span>
      <span className="truncate text-white light:text-slate-900">{name}</span>
    </span>
  );
}

/** "🍎 2 + 3 = 5" / "🐒 원숭이!" */
function reasonText(last: LastRing) {
  if (last.reason.kind === "monkey") return <span>🐒 원숭이 등장!</span>;
  const { fruit, parts } = last.reason;
  return (
    <span className="inline-flex items-center gap-1">
      <FruitIcon fruit={fruit} size={22} />
      {parts.map((p) => p.n).join(" + ")} = {BELL_COUNT}
    </span>
  );
}

const RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

/** 종 친 순간: 번쩍 + 충격파 2겹 + 빛살 + "땡!" — 테이블 위에 겹쳐 그린다 (클릭은 통과) */
function BellRingFx({ seat, me, name }: { seat: number; me: boolean; name: string | null }) {
  const color = SEAT_COLORS[seat];
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-2xl" aria-hidden>
      <div className="fb-ring-flash absolute inset-0" style={{ background: `radial-gradient(circle at 50% 50%, ${me ? "rgba(253,224,71,0.55)" : color + "66"} 0%, transparent 65%)` }} />
      <div className="fb-ring-wave absolute top-1/2 left-1/2 h-28 w-28 rounded-full border-solid border-amber-300" />
      <div className="fb-ring-wave absolute top-1/2 left-1/2 h-28 w-28 rounded-full border-solid" style={{ borderColor: color, animationDelay: "0.12s" }} />
      {RAY_ANGLES.map((a) => (
        <div
          key={a}
          className="fb-ring-ray absolute top-1/2 left-1/2 h-9 w-1.5 rounded-full bg-gradient-to-b from-yellow-100 to-amber-400"
          style={{ ["--fb-a" as string]: `${a + 22}deg` }}
        />
      ))}
      <div className="fb-ring-text absolute top-1/2 left-1/2 flex flex-col items-center whitespace-nowrap">
        <span
          className="text-6xl font-black tracking-tight text-yellow-300 sm:text-7xl"
          style={{ WebkitTextStroke: "3px #7c2d12", textShadow: "0 4px 0 #7c2d12, 0 0 24px rgba(253,224,71,0.8)" }}
        >
          땡!
        </span>
        {!me && name && (
          <span className="mt-1 rounded-full bg-black/70 px-2.5 py-0.5 text-sm font-bold text-white" style={{ boxShadow: `0 0 0 2px ${color}` }}>
            {SEAT_SYMBOLS[seat]} {name}
          </span>
        )}
      </div>
    </div>
  );
}

export interface RingOrderEntry {
  seat: number;
  /** "0.90초" / "+0.04초" / "…" */
  note: string;
  win?: boolean;
}

/** 여러 명이 거의 같이 쳤을 때: 친 순서대로 이름을 쌓는다 (판정 중 → 판정 끝나면 🥇 + 몇 초 차이) */
function RingOrder({ entries, judged, mySeat, nameOf }: { entries: RingOrderEntry[]; judged: boolean; mySeat: number; nameOf: (s: number) => string }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-30 flex flex-col items-center gap-1 px-2" aria-hidden>
      <span className="rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-bold text-amber-200">{judged ? "🔔 누가 먼저 쳤나" : "🔔 누가 먼저? 판정 중…"}</span>
      <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
        {entries.map((e, i) => (
          <span key={e.seat} className="inline-flex items-center gap-1">
            {i > 0 && <span className="text-xs font-black text-white/80 drop-shadow">›</span>}
            <span
              className={`fb-order-pop inline-flex max-w-[9.5rem] items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold shadow-lg ${
                e.win ? "bg-gradient-to-b from-yellow-300 to-amber-500 text-amber-950 ring-2 ring-yellow-100" : judged ? "bg-slate-800/90 text-white/75" : "bg-slate-900/90 text-white"
              }`}
              style={e.win ? undefined : { boxShadow: `0 0 0 2px ${SEAT_COLORS[e.seat]}` }}
            >
              <span className="shrink-0">{e.win ? "🥇" : `${i + 1}`}</span>
              <span className="shrink-0" style={e.win ? undefined : { color: SEAT_COLORS[e.seat] }}>
                {SEAT_SYMBOLS[e.seat]}
              </span>
              <span className="truncate">{e.seat === mySeat ? "나" : nameOf(e.seat)}</span>
              {e.note && <span className="shrink-0 tabular-nums opacity-80">{e.note}</span>}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function gapText(ms: number) {
  return ms < 10 ? "거의 동시" : `+${(ms / 1000).toFixed(2)}초`;
}

/** 판정에서 진 나: "0.04초 차이로 아깝게 늦었어요" (옛 방장 상태엔 차이가 없다) */
function lateText(gap: number | undefined) {
  if (gap === undefined) return "나도 쳤지만 아깝게 늦었어요";
  if (gap < 10) return "거의 동시였지만 아깝게 늦었어요";
  return `${(gap / 1000).toFixed(2)}초 차이로 아깝게 늦었어요`;
}

function mmss(ms: number) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function FruitBellBoard({ state, mySeat, names, botSeats, onAction, clockOffset }: FruitBellBoardProps) {
  const sound = getFruitBellSound;
  const view = useBoardView("fruit-bell-view");
  const quality: "high" | "low" = useLowDetail() ? "low" : "high";
  const [rulebook, setRulebook] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);
  /** 방장 시계로 어림한 지금 (표시용 — 판정에는 쓰지 않는다) */
  const hostNow = now + clockOffset;
  const n = state.playerCount;
  const playing = state.phase === "play";
  const nameOf = (seat: number) => names[seat] ?? `${seat + 1}번`;
  const iAmOut = isOut(state, mySeat);

  /* ── 종 친 시각 재기 ─────────────────────────────────────────────── */
  const shownAt = useRef<{ seq: number; t: number } | null>(null);
  const [sentSeq, setSentSeq] = useState(-1);
  const [bellTap, setBellTap] = useState(0);
  useLayoutEffect(() => {
    if (!playing) return;
    if (shownAt.current?.seq === state.seq) return;
    shownAt.current = { seq: state.seq, t: performance.now() };
  }, [playing, state.seq]);

  /* ── 연출: 종 친 순간 (나 / 다른 사람) ─────────────────────────────
     이전 렌더 값을 state에 두고 렌더 중에 비교한다 (effect 안 setState 대신 React 권장 패턴). */
  /** 같은 테이블(seq)에서는 첫 종만 크게 터뜨린다 — 뒤따라 친 사람은 순서 줄(RingOrder)에 쌓인다 */
  const [ringFx, setRingFx] = useState<{ key: string; seat: number; seq: number } | null>(null);
  const pendKey = state.pending.map((p) => p.seat).join(",");
  const [seenPend, setSeenPend] = useState(pendKey);
  if (pendKey !== seenPend) {
    const before = seenPend ? seenPend.split(",").map(Number) : [];
    const fresh = state.pending.find((p) => p.seat !== mySeat && !before.includes(p.seat));
    setSeenPend(pendKey);
    if (fresh && ringFx?.seq !== state.seq) setRingFx({ key: `o${state.seq}-${fresh.seat}`, seat: fresh.seat, seq: state.seq });
  }

  /* ── 연출: 가진 카드 ±N ─────────────────────────────────────────── */
  const heldKey = Array.from({ length: n }, (_, i) => held(state, i)).join(",");
  const [seenHeld, setSeenHeld] = useState(heldKey);
  const [deltaFx, setDeltaFx] = useState<Record<number, { key: string; d: number }>>({});
  if (heldKey !== seenHeld) {
    const a = seenHeld.split(",").map(Number);
    const b = heldKey.split(",").map(Number);
    setSeenHeld(heldKey);
    if (a.length === b.length) {
      const next = { ...deltaFx };
      b.forEach((v, i) => {
        if (v !== a[i]) next[i] = { key: `${state.seq}|${state.lastWrong?.at ?? 0}|${heldKey}|${i}`, d: v - a[i] };
      });
      setDeltaFx(next);
    }
  }

  const myLocked = state.lockUntil[mySeat] > hostNow;
  const myPending = state.pending.some((p) => p.seat === mySeat) || sentSeq === state.seq;
  const ring = useCallback(() => {
    if (state.phase !== "play" || iAmOut || shownAt.current?.seq !== state.seq) return;
    if (sentSeq === state.seq || state.lockUntil[mySeat] > Date.now() + clockOffset) return;
    const rt = Math.round(performance.now() - shownAt.current.t);
    onAction({ type: "ring", seat: mySeat, seq: state.seq, rt });
    setSentSeq(state.seq);
    setBellTap((k) => k + 1);
    setRingFx((f) => (f?.seq === state.seq ? f : { key: `m${state.seq}`, seat: mySeat, seq: state.seq }));
    sound().play("ding");
    navigator.vibrate?.(40);
  }, [state.phase, state.seq, state.lockUntil, iAmOut, sentSeq, mySeat, clockOffset, onAction, sound]);

  const myTurn = playing && state.turn === mySeat && !iAmOut && state.decks[mySeat].length > 0;
  const canFlip = myTurn && state.windowEnd === null && hostNow >= state.changedAt + FLIP_GAP_MS - 80;
  const flip = useCallback(() => {
    if (!canFlip) return;
    onAction({ type: "flip", seat: mySeat });
  }, [canFlip, onAction, mySeat]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) ring();
      } else if (e.key === "Enter" || e.key === "f" || e.key === "F") {
        e.preventDefault();
        if (!e.repeat) flip();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ring, flip]);

  /* ── 소리 ───────────────────────────────────────────────────────── */
  const left = timeLeft(state, hostNow);
  const fewCards = state.phase !== "intro" && Array.from({ length: n }, (_, i) => i).some((i) => !isOut(state, i) && held(state, i) <= 3);
  useSuiteBgm(sound, state.phase !== "finished", state.phase !== "intro" && (left < HURRY_MS || fewCards) ? 1 : 0);
  useSoundCues(state, sound, fruitBellCommonCues);
  const prev = useRef<BellState>(state);
  useEffect(() => {
    const p = prev.current;
    prev.current = state;
    if (p === state) return;
    const s = sound();
    // 다른 사람이 종을 침 (판정 대기에 새로 들어옴)
    for (const pe of state.pending) if (pe.seat !== mySeat && !p.pending.some((x) => x.seat === pe.seat)) s.play("dingOther");
    if (state.last && state.last !== p.last && state.phase === "reveal") {
      if (state.last.winner === mySeat) s.play("sweep");
      else if (state.last.rivals.includes(mySeat)) s.play("close");
      else s.play("sweepOther");
    }
    if (state.lastWrong && state.lastWrong !== p.lastWrong) {
      if (state.lastWrong.seat === mySeat) {
        s.play("wrong");
        navigator.vibrate?.([60, 40, 60]);
      } else if (state.lastWrong.to.includes(mySeat)) s.play("gift");
    }
  }, [state, mySeat, sound]);

  // 3·2·1
  const introLeft = state.phase === "intro" ? Math.max(1, Math.min(3, Math.ceil((INTRO_MS - (hostNow - state.phaseAt)) / 1000))) : 0;
  const lastCount = useRef(0);
  useEffect(() => {
    if (introLeft && introLeft !== lastCount.current) sound().play("count");
    lastCount.current = introLeft;
  }, [introLeft, sound]);
  // 마지막 10초 초읽기
  const secLeft = Math.ceil(left / 1000);
  const lastSec = useRef(0);
  useEffect(() => {
    if (state.phase !== "intro" && state.phase !== "finished" && secLeft <= 10 && secLeft > 0 && secLeft !== lastSec.current) sound().play("tick");
    lastSec.current = secLeft;
  }, [secLeft, state.phase, sound]);

  /* ── 연출 이벤트 ─────────────────────────────────────────────────── */
  const flipFx: FlipFx | null = state.lastFlip ? { key: `f${state.lastFlip.seq}`, seat: state.lastFlip.seat, card: state.lastFlip.card } : null;
  const reveal = state.phase === "reveal" ? state.last : null;
  // 친 순서 줄: 두 명 이상 쳤을 때만. 판정 중엔 방장이 어림한 누른 시각(pressAt) 순, 끝나면 판정 결과 그대로.
  const ringOrder: { entries: RingOrderEntry[]; judged: boolean } | null = (() => {
    if (reveal) {
      if (!reveal.rivals.length) return null;
      return {
        judged: true,
        entries: [
          { seat: reveal.winner, note: `${(reveal.rt / 1000).toFixed(2)}초`, win: true },
          ...reveal.rivals.map((seat, i) => ({ seat, note: reveal.rivalGaps ? gapText(reveal.rivalGaps[i] ?? 0) : "" })),
        ],
      };
    }
    if (!playing) return null;
    const list: RingOrderEntry[] = [...state.pending].sort((a, b) => a.pressAt - b.pressAt || a.at - b.at).map((p) => ({ seat: p.seat, note: "" }));
    if (sentSeq === state.seq && !list.some((e) => e.seat === mySeat)) list.push({ seat: mySeat, note: "…" });
    return list.length >= 2 ? { judged: false, entries: list } : null;
  })();
  const sweepFx: SweepFx | null = useMemo(() => {
    const l = state.last;
    if (!l) return null;
    const glow = l.reason.kind === "monkey" ? l.reason.seats : l.reason.parts.map((p) => p.seat);
    return { key: `s${l.seq}`, winner: l.winner, piles: l.piles, tops: l.tops, pot: l.pot, glow };
  }, [state.last]);
  const wrongFx: WrongFx | null = state.lastWrong ? { key: `w${state.lastWrong.seat}-${state.lastWrong.at}`, seat: state.lastWrong.seat, to: state.lastWrong.to } : null;
  const wrongFresh = state.lastWrong && hostNow - state.lastWrong.at < 2200 ? state.lastWrong : null;
  const bellKey = `${bellTap}:${state.last?.seq ?? -1}:${state.pending.length}`;

  const seats: SeatView[] = Array.from({ length: n }, (_, seat) => {
    const pile = state.piles[seat];
    return {
      name: nameOf(seat),
      deck: state.decks[seat].length,
      pile: pile.length,
      top: pile.length ? pile[pile.length - 1] : null,
      under: pile.length > 1 ? pile[pile.length - 2] : null,
      out: isOut(state, seat),
      turn: playing && state.turn === seat,
      locked: state.lockUntil[seat] > hostNow,
      bot: botSeats.has(seat),
    };
  });

  /* ── 알림 줄 ─────────────────────────────────────────────────────── */
  const turnLeft = playing && state.windowEnd === null ? Math.max(0, TURN_MS - (hostNow - state.turnAt)) : 0;
  const message = (() => {
    if (state.phase === "intro") return <span className="text-2xl font-black text-amber-300">{introLeft || "시작!"}</span>;
    if (reveal)
      return (
        <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5">
          {reveal.winner === mySeat ? "🎉 내가 땡!" : `🔔 ${nameOf(reveal.winner)} 땡!`} {reasonText(reveal)} · {reveal.gained}장 가져감 · {(reveal.rt / 1000).toFixed(2)}초
          {reveal.rivals.includes(mySeat) ? ` · ${lateText(reveal.rivalGaps?.[reveal.rivals.indexOf(mySeat)])}` : ""}
        </span>
      );
    if (state.phase === "reshuffle") return <span className="text-sky-200">🔀 아무도 뒤집을 카드가 없어요 — 각자 펼친 카드를 섞어 다시 엎어요</span>;
    if (wrongFresh)
      return wrongFresh.seat === mySeat ? (
        <span className="text-rose-300">🙅 5가 아니었어요! 카드 {wrongFresh.to.length}장을 나눠 줬어요{myLocked ? ` · ${WRONG_LOCK_MS / 1000}초 쉬기` : ""}</span>
      ) : (
        <span className="text-rose-200">
          🙅 {nameOf(wrongFresh.seat)} 잘못 쳤어요{wrongFresh.to.includes(mySeat) ? " — 나한테 1장!" : ""}
        </span>
      );
    if (iAmOut) return <span className="text-white/70">😵 카드가 다 떨어져 탈락 — 남은 사람들을 구경해요</span>;
    if (state.pending.length || myPending) return <span className="text-amber-200">🔔 땡! 누가 먼저였는지 보는 중…</span>;
    if (myTurn) return <span className="text-sky-200">👉 내 차례 — 카드를 뒤집어요 (Enter){turnLeft < 2000 ? ` · ${Math.ceil(turnLeft / 1000)}초 뒤 자동` : ""}</span>;
    return (
      <span className="text-white/85">
        한 과일이 딱 <b>{BELL_COUNT}개</b>{state.mode === "monkey" ? " 또는 🐒" : ""}면 <b>종!</b> (Space) · {nameOf(state.turn)} 차례
      </span>
    );
  })();

  const order = Array.from({ length: n }, (_, i) => i);

  /* ── 2D 테이블 ───────────────────────────────────────────────────── */
  const others = order.filter((s) => s !== mySeat);
  const glowSeats = reveal ? (reveal.reason.kind === "monkey" ? reveal.reason.seats : reveal.reason.parts.map((p) => p.seat)) : [];
  const seatPanel = (seat: number, big: boolean) => {
    const v = seats[seat];
    const w = big ? 92 : n > 4 ? 60 : 72;
    const showTop = reveal ? reveal.tops[seat] : v.top;
    return (
      <div
        key={seat}
        className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 ${v.turn ? "border-amber-300 bg-amber-300/15" : "border-white/10 bg-black/15"} ${v.out ? "opacity-40" : ""}`}
      >
        <div className="flex max-w-full items-center gap-1 text-[11px]">
          <Tag seat={seat} name={seat === mySeat ? "나" : v.name} />
          {v.bot && <span className="text-[10px] text-white/55">🤖</span>}
          {v.locked && <span title="쉬는 중">❄️</span>}
        </div>
        <div className="flex items-end gap-1.5">
          <button
            type="button"
            disabled={!(seat === mySeat && canFlip)}
            onClick={seat === mySeat ? flip : undefined}
            aria-label={seat === mySeat ? "내 카드 뒤집기" : `${v.name} 엎은 더미`}
            className={`relative rounded-lg ${seat === mySeat && canFlip ? "cursor-pointer ring-4 ring-sky-400/70" : "cursor-default"}`}
          >
            {v.deck > 0 ? <CardBack width={w * 0.7} /> : <CardSlot width={w * 0.7} label="없음" />}
            <span className="absolute -right-1 -bottom-1 rounded-full bg-slate-900 px-1.5 text-[10px] font-bold text-white tabular-nums">{v.deck}</span>
          </button>
          <div className="relative">
            {showTop !== null && showTop !== undefined ? <CardFace card={showTop} width={w} glow={glowSeats.includes(seat)} /> : <CardSlot width={w} />}
            {v.pile > 1 && <span className="absolute -right-1 -bottom-1 rounded-full bg-slate-900/80 px-1.5 text-[10px] text-white/80 tabular-nums">{v.pile}</span>}
          </div>
        </div>
      </div>
    );
  };

  const table2d = (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-[repeating-linear-gradient(45deg,rgba(214,69,65,0.18)_0_14px,rgba(253,246,236,0.06)_14px_28px)] p-2">
      <div className="flex flex-wrap justify-center gap-1.5">{others.map((s) => seatPanel(s, false))}</div>
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          ring();
        }}
        disabled={!playing || iAmOut}
        aria-label="종 치기"
        className="relative rounded-full transition active:scale-95 disabled:opacity-60"
      >
        <BellIcon size={84} pressed={myPending} />
        {state.pot.length > 0 && <span className="absolute -right-3 bottom-0 rounded-full bg-emerald-700 px-1.5 text-[10px] font-bold text-white">+{state.pot.length}</span>}
      </button>
      {seatPanel(mySeat, true)}
    </div>
  );

  return (
    <div className="flex flex-col gap-2">
      <MyTurnOverlay isMyTurn={myTurn} frequent />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/60 light:text-slate-500">
        <span className="font-semibold">
          {MODE_INFO[state.mode].emoji} {MODE_INFO[state.mode].label} · ⏱️ {state.phase === "intro" ? timeLimitLabel(state.timeLimit) : mmss(left)}
          {state.timeLimit === 0 ? " (끝까지)" : ""}
        </span>
        <span className="flex items-center gap-1.5">
          <SuiteSoundHud suite={sound} icon="🔔" label="과수원 장날" preview="ding" />
          <ViewToggle board={view} />
          <button data-bar-dup="rules" onClick={() => setRulebook(true)} className="rounded-full border border-white/15 px-3 py-1 text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600">
            📖 룰북
          </button>
        </span>
      </div>
      {rulebook && <RulebookModal onClose={() => setRulebook(false)} />}

      {/* 점수판: 가진 카드 */}
      <div className="flex flex-wrap justify-center gap-1">
        {order.map((seat) => {
          const out = isOut(state, seat);
          const pend = state.pending.some((p) => p.seat === seat);
          const won = reveal?.winner === seat;
          const fx = deltaFx[seat];
          const gain = fx ? fx.d > 0 : false;
          return (
            <div
              key={seat}
              className={`relative flex max-w-[48%] items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] sm:max-w-none sm:text-xs ${won ? "border-amber-400 bg-amber-400/20" : seat === mySeat ? "border-indigo-400/60 bg-indigo-500/10" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"} ${out ? "opacity-50" : ""}`}
            >
              <span className="flex min-w-0 items-center gap-1">
                {playing && state.turn === seat && <span aria-label="차례">▶</span>}
                <Tag seat={seat} name={nameOf(seat)} />
                {botSeats.has(seat) && <span className="text-[10px] text-white/55 light:text-slate-400">🤖</span>}
                {pend && <span title="종 판정 중">🔔</span>}
                {state.lockUntil[seat] > hostNow && <span title="잘못 쳐서 쉬는 중">❄️</span>}
              </span>
              <span className="shrink-0 font-black tabular-nums text-white light:text-slate-900">
                {out ? (
                  "탈락"
                ) : (
                  <span key={fx?.key} className={fx ? (gain ? "fb-count-bump text-emerald-300 light:text-emerald-600" : "fb-chip-shake inline-block text-rose-300 light:text-rose-600") : ""}>
                    {held(state, seat)}
                  </span>
                )}
                {out ? "" : "장"}
              </span>
              {fx && (
                <>
                  <span
                    key={`g${fx.key}`}
                    aria-hidden
                    className={`fb-chip-flash pointer-events-none absolute inset-0 rounded-lg ${gain ? "bg-emerald-400/30 ring-2 ring-emerald-300" : "bg-rose-500/30 ring-2 ring-rose-400"}`}
                  />
                  <span
                    key={`d${fx.key}`}
                    aria-hidden
                    className={`fb-delta-float pointer-events-none absolute top-1/2 left-1 z-10 rounded-full px-2 text-base leading-5 font-black tabular-nums text-white shadow-lg ${gain ? "bg-emerald-600 shadow-emerald-500/50" : "bg-rose-600 shadow-rose-500/50"}`}
                  >
                    {gain ? "+" : "−"}
                    {Math.abs(fx.d)}
                  </span>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* 알림 줄 — 소리 없이도 무슨 일이 났는지 보이게 */}
      <div role="status" aria-live="polite" className="flex min-h-9 items-center justify-center rounded-xl bg-slate-900/80 px-3 py-1 text-center text-sm font-bold text-white">
        {message}
      </div>

      <div className="relative">
      {ringFx && <BellRingFx key={ringFx.key} seat={ringFx.seat} me={ringFx.seat === mySeat} name={ringOrder ? null : nameOf(ringFx.seat)} />}
      {ringOrder && <RingOrder entries={ringOrder.entries} judged={ringOrder.judged} mySeat={mySeat} nameOf={nameOf} />}
      {view.view === "3d" ? (
        <Frame3D hint="가운데 종을 눌러 땡! · 내 카드 더미(파란 테두리)를 눌러 뒤집기 · 드래그로 살짝 돌려 보기">
          <FruitBell3D
            seats={seats}
            mySeat={mySeat}
            pot={state.pot.length}
            flip={flipFx}
            sweep={reveal ? sweepFx : null}
            wrong={wrongFresh ? wrongFx : null}
            bellKey={bellKey}
            canFlip={canFlip}
            key={quality}
            quality={quality}
            onRing={ring}
            onFlip={flip}
          />
        </Frame3D>
      ) : (
        table2d
      )}
      </div>

      {/* 큰 버튼 — 휴대폰 엄지로 */}
      <div className="grid grid-cols-[1fr_1.6fr] gap-2">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            flip();
          }}
          disabled={!canFlip}
          className="flex flex-col items-center justify-center rounded-2xl border border-sky-400/40 bg-sky-500/15 py-3 text-sm font-bold text-sky-100 transition active:scale-95 disabled:opacity-35 light:text-sky-800"
          style={{ touchAction: "manipulation" }}
        >
          <span className="text-2xl" aria-hidden>
            🃏
          </span>
          뒤집기 <span className="text-[10px] font-normal opacity-70">Enter</span>
        </button>
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            ring();
          }}
          disabled={!playing || iAmOut || myLocked || myPending}
          className="relative flex items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-amber-300 bg-gradient-to-b from-amber-300 to-amber-500 py-3 text-lg font-black text-amber-950 shadow-lg shadow-amber-500/30 transition active:scale-95 disabled:opacity-40"
          style={{ touchAction: "manipulation" }}
        >
          {bellTap > 0 && <span key={bellTap} aria-hidden className="fb-btn-ripple pointer-events-none absolute top-1/2 left-1/2 h-64 w-64 rounded-full bg-white/70" />}
          <BellIcon size={40} pressed={myPending} />
          {myLocked ? "❄️ 쉬는 중" : "종 치기!"} <span className="text-[10px] font-normal opacity-70">Space</span>
        </button>
      </div>
      <p className="text-center text-[11px] text-white/55 light:text-slate-400">
        {FRUIT_NAMES.map((f, i) => (
          <span key={f} className="mx-0.5 inline-flex items-center gap-0.5">
            <FruitIcon fruit={i} size={14} />
            {f}
          </span>
        ))}{" "}
        중 하나가 펼친 카드들에서 딱 {BELL_COUNT}개 → 종 · 잘못 치면 모두에게 1장씩
      </p>
    </div>
  );
}
