"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  BLACK,
  boardAtPly,
  canOfferDraw,
  canTakeback,
  cellName,
  colorOf,
  computeRankings,
  currentActor,
  forbiddenPoints,
  MAX_DRAW_OFFERS,
  MAX_TAKEBACKS,
  RULE_INFO,
  starPoints,
  stepMs,
  TIMER_INFO,
  toMove,
  whyIllegal,
  winningPoints,
  WHITE,
  type Color,
  type EngineAction,
  type ForbiddenKind,
  type OmokState,
  type SeatIndex,
} from "./engine";
import { hintMove } from "./bot";
import { getOmokSound, omokIntensity, omokSoundCues } from "./omokSound";


export interface OmokBoardProps {
  state: OmokState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#2a1a0e]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/90";
const BTN = "rounded-xl border px-2 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40";
const COACH_KEY = "omok-coach-v1";
const TAP_KEY = "omok-tap";
const NUM_KEY = "omok-numbers";
const THREAT_KEY = "omok-threats";
export const STONE_LABEL: Record<Color, string> = { 1: "흑", 2: "백" };
export const STONE_ICON: Record<Color, string> = { 1: "⚫", 2: "⚪" };
const FORBID_NAME: Record<ForbiddenKind, string> = { "33": "3-3(쌍삼)", "44": "4-4(쌍사)", overline: "장목(6목 이상)" };

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}
function writeFlag(key: string, v: boolean) {
  try {
    window.localStorage.setItem(key, v ? "1" : "0");
  } catch {
    /* private mode */
  }
}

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

export default function OmokBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: OmokBoardProps) {
  const sound = getOmokSound;
  useSoundCues(state, sound, omokSoundCues);
  useSuiteBgm(sound, state.phase !== "gameOver", omokIntensity(state));

  const N = state.size;
  const step = state.step;
  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const myColor = colorOf(state, viewerSeat);
  const actor = currentActor(state);
  const myTurn = state.phase === "play" && !state.offer && state.turn === viewerSeat;
  const iRespond = !!state.offer && actor === viewerSeat;
  const moving = toMove(state);
  const rival: Color = myColor === BLACK ? WHITE : BLACK;

  // ── settings (remembered) ──
  const [twoTap, setTwoTap] = useState(() => (typeof window === "undefined" ? false : readFlag(TAP_KEY, window.matchMedia?.("(pointer: coarse)").matches ?? false)));
  const [numbers, setNumbers] = useState(() => (typeof window === "undefined" ? false : readFlag(NUM_KEY, false)));
  const [showThreats, setShowThreats] = useState(() => (typeof window === "undefined" ? true : readFlag(THREAT_KEY, true)));

  // ── local selection, reset every step ──
  const [pending, setPending] = useState<number | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [hint, setHint] = useState<{ step: number; cell: number } | null>(null);
  const [resignArm, setResignArm] = useState(false);
  const [selStep, setSelStep] = useState(step);
  if (selStep !== step) {
    setSelStep(step);
    setPending(null);
    setInfo(null);
    setResignArm(false);
  }
  const [review, setReview] = useState<number | null>(null);
  const reviewing = state.phase === "gameOver" && review !== null;


  // ── coach card ──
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
      /* private mode */
    }
  };

  // ── clock ──
  const total = stepMs(state);
  const remaining = useStepClock(step, total);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!(myTurn || iRespond) || seconds > 3 || seconds <= 0 || tickRef.current === seconds) return;
    tickRef.current = seconds;
    sound().play("tick");
  }, [myTurn, iRespond, seconds, sound]);
  const timedOutRef = useRef(-1);
  useEffect(() => {
    if (state.phase === "gameOver" || actor === null || remaining > 0 || timedOutRef.current === step) return;
    if (actor === viewerSeat || (isHost && remaining <= -6000)) {
      timedOutRef.current = step;
      onAction({ type: "timeout", seat: actor, step });
    }
  }, [remaining, actor, viewerSeat, isHost, state.phase, step, onAction]);

  // ── my-turn chime ──
  const turnKey = `${state.moves.length}:${state.turn}`;
  const chimedRef = useRef("");
  useEffect(() => {
    if (!myTurn || chimedRef.current === turnKey) return;
    chimedRef.current = turnKey;
    sound().play("myTurn");
  }, [myTurn, turnKey, sound]);

  // ── marks ──
  const forbidden = useMemo(() => forbiddenPoints(state), [state]);
  const forbiddenCells = useMemo(() => forbidden.map((f) => f.cell), [forbidden]);
  /** the rival's five-points while it's my turn (must block) */
  const threats = useMemo(() => (myTurn && showThreats ? winningPoints(state, rival) : []), [myTurn, showThreats, state, rival]);
  const hintNow = hint && hint.step === step ? hint.cell : null;

  const send = (a: EngineAction) => onAction(a);

  function onCell(cell: number) {
    if (state.phase !== "play") return;
    if (!myTurn) {
      setInfo(state.offer ? "제안에 대한 답을 기다리는 중이에요." : "상대 차례예요.");
      return;
    }
    const why = whyIllegal(state, cell);
    if (why === "taken" || why === "range") return;
    if (why) {
      setInfo(`✖ ${cellName(N, cell)}는 ${FORBID_NAME[why]} 금수라 둘 수 없어요.`);
      setPending(null);
      sound().play("invalid");
      return;
    }
    if (twoTap && pending !== cell) {
      setPending(cell);
      setInfo(null);
      sound().play("ui");
      return;
    }
    setPending(null);
    send({ type: "place", seat: viewerSeat, step, cell });
  }

  // PC: Enter = place the pending stone, Esc = cancel
  useEffect(() => {
    if (!myTurn || pending === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        onAction({ type: "place", seat: viewerSeat, step, cell: pending });
      } else if (e.key === "Escape") setPending(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [myTurn, pending, viewerSeat, step, onAction]);

  const shownBoard = reviewing ? boardAtPly(state, review!) : state.board;
  const shownLast = reviewing ? (review! > 0 ? state.moves[review! - 1] : null) : (state.moves.at(-1) ?? null);
  const shownWin = reviewing && review! < state.moves.length ? null : state.winLine;
  const live = state.phase === "play";

  const guide = (() => {
    if (state.phase === "gameOver") return "한 판 끝! 기보를 돌려 보며 복기해 보세요.";
    if (state.offer) {
      const what = state.offer.kind === "takeback" ? "무르기" : "무승부";
      return iRespond ? `${nameOf(state.offer.from)} 님이 ${what}를 제안했어요.` : `${what} 제안 — 상대의 답을 기다리는 중…`;
    }
    if (!myTurn) return `${nameOf(state.turn)} 님(${STONE_LABEL[moving]})이 생각 중…`;
    if (threats.length) return `⚠️ 상대가 ${threats.map((c) => cellName(N, c)).join("·")}에 두면 5목! 막으세요.`;
    if (pending !== null) return `${cellName(N, pending)}에 둘까요? 한 번 더 누르면 착수.`;
    if (state.moves.length === 0) return "첫 수는 보통 한가운데(H8 / 천원)에 둬요.";
    return `내 차례 — ${STONE_LABEL[myColor]}을 둘 곳을 눌러요.`;
  })();

  const boardProps = { size: N, board: shownBoard, last: shownLast, winLine: shownWin, forbidden: live && !reviewing ? forbiddenCells : [], threats, hint: hintNow, pending, ghost: (myTurn ? myColor : 0) as 0 | 1 | 2 };
  const boardNode = <Board2D {...boardProps} moves={state.moves} numbersUpTo={numbers ? (reviewing ? review! : state.moves.length) : 0} onCell={onCell} canHover={myTurn} />;

  const takebacksLeft = MAX_TAKEBACKS - state.takebacksUsed[viewerSeat];
  const drawsLeft = MAX_DRAW_OFFERS - state.drawOffersUsed[viewerSeat];

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#3a2412] via-[#24150a] to-[#140b05] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} />
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">⚫</span>
          오목
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-amber-100">{RULE_INFO[state.options.rule].label}</span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-amber-100">
            {N}×{N}
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-amber-100">{TIMER_INFO[state.options.timer].label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {state.phase !== "gameOver" && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && (myTurn || iRespond) ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>}
          <SuiteSoundHud suite={sound} icon="⚫" label="솔바람 기원" preview="black" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* players */}
      <div className="grid grid-cols-2 gap-1.5">
        {[0, 1].map((seat) => {
          const c = colorOf(state, seat);
          const turn = state.phase === "play" && actor === seat;
          const won = state.phase === "gameOver" && state.winner === seat;
          const stones = state.board.filter((v) => v === c).length;
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${turn ? "border-amber-300 bg-amber-300/15" : won ? "border-yellow-300 bg-yellow-300/15" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <StoneDot color={c} />
                  <span className="truncate">
                    {nameOf(seat)}
                    {seat === viewerSeat ? " (나)" : ""}
                  </span>
                  {!connectedSeats.has(seat) && <span className="text-[10px] text-white/55">📡</span>}
                </span>
                {turn && <span className="shrink-0 animate-pulse">{state.offer ? "💬" : "🤔"}</span>}
                {won && <span className="shrink-0">🏆</span>}
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 text-white/65">
                <span>
                  {STONE_LABEL[c]}
                  {c === BLACK ? " · 먼저 둬요" : ""}
                </span>
                <span className="tabular-nums">돌 {stones} · ↩ {MAX_TAKEBACKS - state.takebacksUsed[seat]}</span>
              </div>
            </div>
          );
        })}
      </div>

      {coach && state.phase !== "gameOver" && (
        <div className="rounded-2xl border border-amber-300/50 bg-amber-300/10 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-amber-50">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-amber-50/90">
            <li>
              흑이 먼저, 번갈아 <b>선이 만나는 점</b>에 돌을 하나씩 둬요.
            </li>
            <li>
              가로·세로·대각선으로 <b>내 돌 5개를 한 줄로</b> 먼저 이으면 승리!
            </li>
            <li>
              <span className="text-orange-300">🟠 주황 고리</span>는 상대가 두면 바로 지는 자리 — 꼭 막으세요. <span className="text-rose-300">✖</span>는 규칙상 못 두는 자리(금수).
            </li>
            <li>헷갈리면 💡 추천 수, 실수했으면 ↩ 무르기(상대가 받아줘야 해요).</li>
          </ol>
        </div>
      )}

      {iRespond && state.offer && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300/60 bg-amber-400/20 p-2.5 text-sm font-bold">
          <span>
            💬 {nameOf(state.offer.from)} 님이 {state.offer.kind === "takeback" ? "↩ 무르기" : "🤝 무승부"}를 제안했어요 ({seconds}초)
          </span>
          <span className="flex gap-1.5">
            <button onClick={() => send({ type: "respond", seat: viewerSeat, step, accept: true })} className="rounded-xl bg-emerald-400 px-3 py-1.5 text-xs font-black text-black hover:bg-emerald-300">
              수락
            </button>
            <button onClick={() => send({ type: "respond", seat: viewerSeat, step, accept: false })} className="rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25">
              거절
            </button>
          </span>
        </div>
      )}

      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start">
        <div className="lg:min-w-0 lg:flex-1">{boardNode}</div>

        {/* controls */}
        <div className="flex flex-col gap-2.5 lg:w-72">
          {state.phase === "gameOver" ? (
            <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} review={review} setReview={setReview} onGameEnd={onGameEnd} />
          ) : (
            <div className={PANEL}>
              <div className={H}>
                <span>
                  {STONE_ICON[moving]} {myTurn ? "내 차례!" : `${nameOf(state.turn)} 차례`}
                </span>
                <span className="font-normal text-amber-200">{state.moves.length + 1}수째</span>
              </div>
              <p className={`rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${threats.length && myTurn ? "bg-orange-500/25 text-orange-50" : myTurn ? "bg-amber-300/15 text-amber-50" : "bg-white/5 text-white/70"}`}>{guide}</p>
              {info && <p className="mt-1.5 rounded-lg bg-rose-500/20 px-2 py-1 text-center text-[11px] text-rose-100">{info}</p>}

              {myTurn && pending !== null && (
                <div className="mt-2 flex gap-1.5">
                  <button onClick={() => onCell(pending)} className="flex-1 rounded-xl bg-amber-400 px-2 py-2.5 text-sm font-black text-black hover:bg-amber-300">
                    ✅ {cellName(N, pending)}에 착수
                  </button>
                  <button onClick={() => setPending(null)} className="rounded-xl bg-white/10 px-3 py-2 text-xs font-bold hover:bg-white/20">
                    취소
                  </button>
                </div>
              )}

              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <button
                  disabled={!myTurn}
                  onClick={() => {
                    const h = hintMove(state);
                    if (h !== null) {
                      setHint({ step, cell: h });
                      setInfo(null);
                      if (twoTap) setPending(h);
                    }
                  }}
                  className={`${BTN} border-sky-300/40 bg-sky-400/15 hover:bg-sky-400/25`}
                >
                  💡 추천 수{hintNow !== null ? ` · ${cellName(N, hintNow)}` : ""}
                </button>
                <button disabled={!canTakeback(state, viewerSeat)} onClick={() => send({ type: "offer", seat: viewerSeat, step, kind: "takeback" })} className={`${BTN} border-white/15 bg-white/5 hover:bg-white/10`}>
                  ↩ 무르기 요청 ({takebacksLeft})
                </button>
                <button disabled={!canOfferDraw(state, viewerSeat)} onClick={() => send({ type: "offer", seat: viewerSeat, step, kind: "draw" })} className={`${BTN} border-white/15 bg-white/5 hover:bg-white/10`} title="10수 이후, 같은 판에서 한 번씩">
                  🤝 무승부 제안 ({drawsLeft})
                </button>
                <button
                  onClick={() => {
                    if (!resignArm) {
                      setResignArm(true);
                      return;
                    }
                    send({ type: "resign", seat: viewerSeat, step });
                  }}
                  className={`${BTN} ${resignArm ? "border-rose-300 bg-rose-500/50" : "border-white/15 bg-white/5 hover:bg-white/10"}`}
                >
                  🏳️ {resignArm ? "정말 기권?" : "기권"}
                </button>
              </div>
            </div>
          )}

          {/* settings */}
          <div className={`${PANEL} flex flex-wrap gap-1.5 text-[11px]`}>
            <Toggle on={twoTap} label="👆 두 번 눌러 착수" onClick={() => (setTwoTap(!twoTap), writeFlag(TAP_KEY, !twoTap), setPending(null))} />
            <Toggle on={numbers} label="🔢 수순 번호" onClick={() => (setNumbers(!numbers), writeFlag(NUM_KEY, !numbers))} />
            <Toggle on={showThreats} label="🟠 위협 표시" onClick={() => (setShowThreats(!showThreats), writeFlag(THREAT_KEY, !showThreats))} />
          </div>

          <MoveList state={state} upTo={reviewing ? review! : state.moves.length} onPick={state.phase === "gameOver" ? (ply) => setReview(ply) : undefined} />
        </div>
      </div>
    </div>
  );
}

function Toggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-2.5 py-1 font-semibold transition ${on ? "border-amber-300 bg-amber-300/20 text-amber-50" : "border-white/15 text-white/55 hover:border-white/30"}`}>
      {label}
    </button>
  );
}

function StoneDot({ color, size = 14 }: { color: Color; size?: number }) {
  return (
    <span
      aria-label={STONE_LABEL[color]}
      className="inline-block shrink-0 rounded-full"
      style={{
        width: size,
        height: size,
        background: color === BLACK ? "radial-gradient(circle at 35% 30%, #6b7280, #0b0b0d 60%)" : "radial-gradient(circle at 35% 30%, #ffffff, #d6d3cb 70%)",
        boxShadow: "0 1px 2px rgba(0,0,0,.6)",
      }}
    />
  );
}

/* ── 기보 ── */

function MoveList({ state, upTo, onPick }: { state: OmokState; upTo: number; onPick?: (ply: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !onPick) el.scrollTop = el.scrollHeight;
  }, [state.moves.length, onPick]);
  if (state.moves.length === 0) return null;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>📜 기보</span>
        <span className="font-normal text-white/50">{state.moves.length}수</span>
      </div>
      <div ref={ref} className="flex max-h-28 flex-wrap gap-1 overflow-y-auto text-[11px] tabular-nums">
        {state.moves.map((c, i) => (
          <button
            key={i}
            type="button"
            disabled={!onPick}
            onClick={() => onPick?.(i + 1)}
            className={`flex items-center gap-0.5 rounded px-1 py-0.5 ${i < upTo ? "bg-white/10" : "bg-white/[0.03] text-white/35"} ${i === upTo - 1 ? "ring-1 ring-amber-300" : ""}`}
          >
            <span className="text-white/45">{i + 1}</span>
            <StoneDot color={i % 2 === 0 ? BLACK : WHITE} size={8} />
            {cellName(state.size, c)}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ── final ── */

function FinalPanel({ state, nameOf, viewerSeat, review, setReview, onGameEnd }: { state: OmokState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; review: number | null; setReview: (n: number | null) => void; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  const total = state.moves.length;
  const ply = review ?? total;
  const reason =
    state.endReason === "five"
      ? `${STONE_ICON[colorOf(state, state.winner!)]} 5목 완성!`
      : state.endReason === "resign"
        ? "🏳️ 기권승"
        : state.endReason === "draw-agreed"
          ? "🤝 합의 무승부"
          : "🈳 둘 곳이 없어 무승부";
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>
        <span>🏆 한 판 끝 — {reason}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {ranks.map((r) => (
          <div key={r.seat} className={`flex items-center justify-between gap-2 rounded-xl px-2 py-2 text-sm font-bold ${r.seat === viewerSeat ? "bg-amber-300/15" : "bg-black/25"}`}>
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              {state.winner === null ? "🤝" : r.rank === 1 ? "🥇" : "🥈"} <StoneDot color={r.color} /> {nameOf(r.seat)}
            </span>
            <span className="shrink-0 text-[11px] text-white/70">{STONE_LABEL[r.color]}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-white/60">
        총 {total}수 · {RULE_INFO[state.options.rule].label} · {state.size}×{state.size}
      </p>
      {total > 0 && (
        <div className="mt-2 rounded-xl bg-black/25 p-2">
          <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-amber-100">
            <span>🔁 복기</span>
            <span className="tabular-nums text-white/60">
              {ply} / {total}수{ply > 0 ? ` · ${cellName(state.size, state.moves[ply - 1])}` : ""}
            </span>
          </div>
          <input type="range" min={0} max={total} value={ply} onChange={(e) => setReview(Number(e.target.value))} className="w-full accent-amber-400" aria-label="복기 수순" />
          <div className="mt-1 flex justify-between gap-1">
            {[
              ["⏮", 0],
              ["◀", Math.max(0, ply - 1)],
              ["▶", Math.min(total, ply + 1)],
              ["⏭", total],
            ].map(([l, v]) => (
              <button key={l as string} type="button" onClick={() => setReview(v === total ? null : (v as number))} className="flex-1 rounded-lg bg-white/10 py-1 text-xs hover:bg-white/20">
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
      <button onClick={onGameEnd} className="mt-3 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

/* ── 2D board ── */

const U = 40; // svg units per line gap

interface Board2DProps {
  size: number;
  board: readonly number[];
  moves: readonly number[];
  last: number | null;
  winLine: readonly number[] | null;
  forbidden: readonly number[];
  threats: readonly number[];
  hint: number | null;
  pending: number | null;
  ghost: 0 | 1 | 2;
  numbersUpTo: number;
  canHover: boolean;
  onCell: (cell: number) => void;
}

/** Stone-drop FX for the 2D board: the stone falls in with a small bounce, its
 *  shadow tightens on impact, two ripple rings spread and a few wood-dust specks
 *  scatter. Pure CSS, plays once on mount; off under prefers-reduced-motion. */
const STONE_FX_CSS = `
.omok-fx-drop{transform-box:fill-box;transform-origin:center;animation:omok-drop .28s cubic-bezier(.3,.7,.4,1) both}
.omok-fx-shadow{transform-box:fill-box;transform-origin:center;animation:omok-shadow .28s ease-out both}
.omok-fx-ring{transform-box:fill-box;transform-origin:center;animation:omok-ring .6s cubic-bezier(.2,.7,.3,1) .16s both}
.omok-fx-ring2{animation-delay:.26s;animation-duration:.7s}
.omok-fx-dust{transform-box:fill-box;transform-origin:center;animation:omok-dust .5s cubic-bezier(.15,.8,.3,1) .17s both}
.omok-fx-flash{transform-box:fill-box;transform-origin:center;animation:omok-flash .35s ease-out .16s both}
@keyframes omok-drop{0%{transform:translate(-3px,-9px) scale(1.4);opacity:0}45%{opacity:1}58%{transform:translate(0,0) scale(.93)}78%{transform:scale(1.03)}100%{transform:scale(1)}}
@keyframes omok-shadow{0%{transform:translate(4px,7px) scale(1.25);opacity:0}58%{transform:none;opacity:1}100%{transform:none;opacity:1}}
@keyframes omok-ring{0%{transform:scale(.95);opacity:.75}100%{transform:scale(2.3);opacity:0}}
@keyframes omok-dust{0%{transform:translate(0,0) scale(1);opacity:.9}100%{transform:translate(var(--dx),var(--dy)) scale(.3);opacity:0}}
@keyframes omok-flash{0%{transform:scale(.6);opacity:.55}100%{transform:scale(1.5);opacity:0}}
@media (prefers-reduced-motion:reduce){.omok-fx-drop,.omok-fx-shadow{animation:none}.omok-fx-ring,.omok-fx-dust,.omok-fx-flash{display:none}}
`;

const DUST_DIRS = [20, 75, 130, 195, 250, 310].map((deg, i) => {
  const a = (deg * Math.PI) / 180;
  const d = U * (0.85 + (i % 3) * 0.18);
  return { x: Math.cos(a) * U * 0.5, y: Math.sin(a) * U * 0.5, dx: Math.cos(a) * d, dy: Math.sin(a) * d, r: 1.6 + (i % 2) * 0.8 };
});

function StoneImpact({ x, y, black }: { x: number; y: number; black: boolean }) {
  const ring = black ? "#2a1708" : "#fff8e8";
  return (
    <g style={{ pointerEvents: "none" }} aria-hidden>
      <circle cx={x} cy={y} r={U * 0.5} fill={black ? "rgba(255,236,200,.55)" : "rgba(255,255,255,.7)"} className="omok-fx-flash" />
      <circle cx={x} cy={y} r={U * 0.48} fill="none" stroke={ring} strokeWidth={2.2} className="omok-fx-ring" />
      <circle cx={x} cy={y} r={U * 0.48} fill="none" stroke={ring} strokeOpacity={0.6} strokeWidth={1.4} className="omok-fx-ring omok-fx-ring2" />
      {DUST_DIRS.map((d, i) => (
        <circle key={i} cx={x + d.x} cy={y + d.y} r={d.r} fill="#7a4a1c" className="omok-fx-dust" style={{ ["--dx" as string]: `${d.dx - d.x}px`, ["--dy" as string]: `${d.dy - d.y}px` }} />
      ))}
    </g>
  );
}

function Board2D({ size: N, board, moves, last, winLine, forbidden, threats, hint, pending, ghost, numbersUpTo, canHover, onCell }: Board2DProps) {
  const W = (N + 1) * U;
  const pos = (cell: number) => [U + (cell % N) * U, U + Math.floor(cell / N) * U] as const;
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  // The stone that just landed: set only when the move list grows, so review
  // scrubbing and takebacks don't replay the drop.
  const [seenLen, setSeenLen] = useState(moves.length);
  const [drop, setDrop] = useState<{ cell: number; color: number; n: number } | null>(null);
  if (moves.length !== seenLen) {
    setSeenLen(moves.length);
    const cell = moves[moves.length - 1];
    setDrop(moves.length > seenLen && cell !== undefined ? { cell, color: board[cell] ?? 0, n: moves.length } : null);
  }
  const dropCell = drop && board[drop.cell] !== 0 ? drop.cell : null;
  const cols = "ABCDEFGHJKLMNOPQRST";
  const moveNo = useMemo(() => {
    const m = new Map<number, number>();
    moves.slice(0, numbersUpTo).forEach((c, i) => m.set(c, i + 1));
    return m;
  }, [moves, numbersUpTo]);

  const toCell = (e: ReactPointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * W;
    const c = Math.round((x - U) / U);
    const row = Math.round((y - U) / U);
    if (c < 0 || row < 0 || c >= N || row >= N) return null;
    return row * N + c;
  };
  const ghostCell = pending ?? (canHover && hover !== null && board[hover] === 0 && !forbidden.includes(hover) ? hover : null);

  return (
    <div className="mx-auto w-full max-w-[min(100%,78svh)] select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${W}`}
        className="block h-auto w-full touch-manipulation rounded-xl shadow-[0_8px_30px_rgba(0,0,0,.55)]"
        onPointerUp={(e) => {
          const c = toCell(e);
          if (c !== null) onCell(c);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === "mouse") setHover(toCell(e));
        }}
        onPointerLeave={() => setHover(null)}
        role="grid"
        aria-label={`${N}×${N} 오목판`}
      >
        <style>{STONE_FX_CSS}</style>
        <defs>
          <linearGradient id="omok-wood" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e9bd74" />
            <stop offset="0.5" stopColor="#ddab5d" />
            <stop offset="1" stopColor="#e5b66a" />
          </linearGradient>
          <radialGradient id="omok-b" cx="0.35" cy="0.3" r="0.75">
            <stop offset="0" stopColor="#6b7280" />
            <stop offset="0.45" stopColor="#1c1d21" />
            <stop offset="1" stopColor="#050506" />
          </radialGradient>
          <radialGradient id="omok-w" cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.7" stopColor="#ece9e1" />
            <stop offset="1" stopColor="#bdb8ad" />
          </radialGradient>
        </defs>
        <rect x={0} y={0} width={W} height={W} rx={10} fill="url(#omok-wood)" />
        {/* grid */}
        <g stroke="#2a1708" strokeOpacity={0.85} strokeWidth={1.3}>
          {Array.from({ length: N }, (_, i) => (
            <g key={i}>
              <line x1={U} y1={U + i * U} x2={N * U} y2={U + i * U} />
              <line x1={U + i * U} y1={U} x2={U + i * U} y2={N * U} />
            </g>
          ))}
        </g>
        <rect x={U} y={U} width={(N - 1) * U} height={(N - 1) * U} fill="none" stroke="#2a1708" strokeWidth={2.6} />
        {starPoints(N).map((c) => {
          const [x, y] = pos(c);
          return <circle key={c} cx={x} cy={y} r={4.2} fill="#2a1708" />;
        })}
        {/* coordinates */}
        <g fontSize={12} fontWeight={700} fill="#5a3512" fillOpacity={0.8} textAnchor="middle" dominantBaseline="middle" style={{ pointerEvents: "none" }}>
          {Array.from({ length: N }, (_, i) => (
            <g key={i}>
              <text x={U + i * U} y={U * 0.4}>
                {cols[i]}
              </text>
              <text x={U + i * U} y={W - U * 0.4}>
                {cols[i]}
              </text>
              <text x={U * 0.4} y={U + i * U}>
                {N - i}
              </text>
              <text x={W - U * 0.4} y={U + i * U}>
                {N - i}
              </text>
            </g>
          ))}
        </g>
        {/* forbidden marks */}
        {forbidden.map((c) => {
          const [x, y] = pos(c);
          return (
            <g key={`f${c}`} stroke="#dc2626" strokeWidth={3} strokeLinecap="round" opacity={0.85}>
              <line x1={x - 7} y1={y - 7} x2={x + 7} y2={y + 7} />
              <line x1={x - 7} y1={y + 7} x2={x + 7} y2={y - 7} />
            </g>
          );
        })}
        {/* stones */}
        {board.map((v, c) => {
          if (!v) return null;
          const [x, y] = pos(c);
          const no = moveNo.get(c);
          const fresh = c === dropCell;
          return (
            <g key={c}>
              <circle cx={x + 1.2} cy={y + 2} r={U * 0.46} fill="rgba(0,0,0,.35)" className={fresh ? "omok-fx-shadow" : undefined} />
              <circle cx={x} cy={y} r={U * 0.46} fill={v === BLACK ? "url(#omok-b)" : "url(#omok-w)"} className={fresh ? "omok-fx-drop" : undefined} />
              {no !== undefined && (
                <text x={x} y={y + 0.5} fontSize={no > 99 ? 11 : 14} fontWeight={800} textAnchor="middle" dominantBaseline="middle" fill={v === BLACK ? "#f8fafc" : "#111827"} style={{ pointerEvents: "none" }}>
                  {no}
                </text>
              )}
            </g>
          );
        })}
        {/* landing FX: ripple rings + wood dust, keyed per move so each placement replays */}
        {drop && dropCell !== null && <StoneImpact key={`fx${drop.n}`} x={pos(dropCell)[0]} y={pos(dropCell)[1]} black={drop.color === BLACK} />}
        {/* last move */}
        {last !== null && board[last] !== 0 && !moveNo.has(last) && <circle cx={pos(last)[0]} cy={pos(last)[1]} r={5} fill="#ef4444" />}
        {last !== null && board[last] !== 0 && moveNo.has(last) && <circle cx={pos(last)[0]} cy={pos(last)[1]} r={U * 0.47} fill="none" stroke="#ef4444" strokeWidth={2.5} />}
        {/* threats / hint */}
        {threats.map((c) => (
          <circle key={`t${c}`} cx={pos(c)[0]} cy={pos(c)[1]} r={U * 0.42} fill="none" stroke="#f97316" strokeWidth={4} className="animate-pulse" />
        ))}
        {hint !== null && <circle cx={pos(hint)[0]} cy={pos(hint)[1]} r={U * 0.44} fill="none" stroke="#38bdf8" strokeWidth={4} strokeDasharray="6 4" className="animate-pulse" />}
        {/* ghost */}
        {ghost !== 0 && ghostCell !== null && (
          <g style={{ pointerEvents: "none" }}>
            {pending === ghostCell && (
              <g stroke="#38bdf8" strokeWidth={1.5} strokeOpacity={0.7}>
                <line x1={U} y1={pos(ghostCell)[1]} x2={N * U} y2={pos(ghostCell)[1]} />
                <line x1={pos(ghostCell)[0]} y1={U} x2={pos(ghostCell)[0]} y2={N * U} />
              </g>
            )}
            <circle cx={pos(ghostCell)[0]} cy={pos(ghostCell)[1]} r={U * 0.46} fill={ghost === BLACK ? "url(#omok-b)" : "url(#omok-w)"} opacity={pending === ghostCell ? 0.75 : 0.45} />
          </g>
        )}
        {/* win line */}
        {winLine && winLine.length > 1 && (
          <line x1={pos(winLine[0])[0]} y1={pos(winLine[0])[1]} x2={pos(winLine[winLine.length - 1])[0]} y2={pos(winLine[winLine.length - 1])[1]} stroke="#facc15" strokeWidth={7} strokeLinecap="round" opacity={0.85} className="animate-pulse" />
        )}
      </svg>
    </div>
  );
}
