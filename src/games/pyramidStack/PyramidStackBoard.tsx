"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { Frame3D, Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import {
  BALLS,
  CELLS,
  CX,
  CY,
  DARK,
  LIGHT,
  LV,
  MAX_TAKEBACKS,
  RULE_INFO,
  TIMER_INFO,
  TOP,
  ballsOnBoard,
  canTakeback,
  cellName,
  colorOf,
  computeRankings,
  currentActor,
  freeBalls,
  isSupported,
  lastShapeCells,
  openTurn,
  placeSpots,
  raiseOptions,
  stepMs,
  threatSpots,
  type Color,
  type EngineAction,
  type PyramidState,
  type SeatIndex,
  type TurnRecord,
} from "./engine";
import { hintTurn, type Turn } from "./bot";
import { getPyramidStackSound, pyramidStackIntensity, pyramidStackSoundCues } from "./pyramidStackSound";
import type { FlyEvent } from "./three/PyramidStack3D";

const PyramidStack3D = dynamic(() => import("./three/PyramidStack3D"), { ssr: false, loading: () => <Loading3D label="🪵 나무 판을 펴는 중…" /> });

export interface PyramidStackBoardProps {
  state: PyramidState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#10261f]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-emerald-50/90";
const BTN = "rounded-xl border px-2 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40";
const COACH_KEY = "pyramid-stack-coach-v1";
const THREAT_KEY = "pyramid-stack-threats";
export const BALL_LABEL: Record<Color, string> = { 1: "밝은 공", 2: "어두운 공" };
export const BALL_ICON: Record<Color, string> = { 1: "⚪", 2: "🟤" };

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

/** The newest ball movement in the log (for the 3D flight). */
function latestFly(state: PyramidState): FlyEvent | null {
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i];
    if (e.kind === "takeback") return null;
    if ((e.kind === "place" || e.kind === "raise" || e.kind === "remove") && e.cell !== undefined && e.color) return { seq: e.seq, kind: e.kind, color: e.color, cell: e.cell, from: e.from };
  }
  return null;
}

export default function PyramidStackBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: PyramidStackBoardProps) {
  const sound = getPyramidStackSound;
  useSoundCues(state, sound, pyramidStackSoundCues);
  useSuiteBgm(sound, state.phase !== "gameOver", pyramidStackIntensity(state));

  const step = state.step;
  const rule = state.options.rule;
  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const myColor = colorOf(state, viewerSeat);
  const rival: Color = myColor === LIGHT ? DARK : LIGHT;
  const actor = currentActor(state);
  const live = state.phase === "play";
  const myTurn = live && !state.offer && state.turn === viewerSeat;
  const moving = myTurn && state.stage === "move";
  const removing = myTurn && state.stage === "remove";
  const iRespond = !!state.offer && actor === viewerSeat;
  const open = openTurn(state);

  const [showThreats, setShowThreats] = useState(() => (typeof window === "undefined" ? true : readFlag(THREAT_KEY, true)));

  // ── local selection, reset every step ──
  const [sel, setSel] = useState<number | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [hint, setHint] = useState<{ step: number; turn: Turn } | null>(null);
  const [resignArm, setResignArm] = useState(false);
  const [selStep, setSelStep] = useState(step);
  if (selStep !== step) {
    setSelStep(step);
    setSel(null);
    setInfo(null);
    setResignArm(false);
  }

  const view = useBoardView("pyramid-stack-view");
  const quality: "high" | "low" = useLowDetail() ? "low" : "high";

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

  const turnKey = `${state.turns.length}:${state.turn}`;
  const chimedRef = useRef("");
  useEffect(() => {
    if (!moving || chimedRef.current === turnKey) return;
    chimedRef.current = turnKey;
    sound().play("myTurn");
  }, [moving, turnKey, sound]);

  // ── marks ──
  const raises = useMemo(() => (moving ? raiseOptions(state.board, myColor) : []), [moving, state.board, myColor]);
  const selOption = sel !== null ? raises.find((r) => r.from === sel) : undefined;
  const spots = moving ? (selOption ? selOption.to : state.reserve[viewerSeat] > 0 ? placeSpots(state.board) : []) : [];
  const raisable = moving && sel === null ? raises.map((r) => r.from) : [];
  const removable = removing && open && open.removed.length < 2 ? freeBalls(state.board, myColor) : [];
  const threats = useMemo(() => (moving && showThreats ? threatSpots(state.board, rival, rule) : []), [moving, showThreats, state.board, rival, rule]);
  const myShapeSpots = useMemo(() => (moving ? threatSpots(state.board, myColor, rule) : []), [moving, state.board, myColor, rule]);
  const shapeCells = useMemo(() => (state.stage === "remove" ? lastShapeCells(state) : []), [state]);
  const hintNow = hint && hint.step === step ? hint.turn : null;
  const fly = useMemo(() => latestFly(state), [state]);

  const send = (a: EngineAction) => onAction(a);

  function onSpot(cell: number) {
    if (!moving) {
      setInfo(myTurn ? "되찾을 공을 고르거나 '회수 끝내기'를 눌러요." : "상대 차례예요.");
      return;
    }
    if (sel !== null) {
      if (!selOption?.to.includes(cell)) return;
      send({ type: "raise", seat: viewerSeat, step, from: sel, to: cell });
      return;
    }
    if (state.reserve[viewerSeat] <= 0 || state.board[cell] !== 0 || !isSupported(state.board, cell)) return;
    send({ type: "place", seat: viewerSeat, step, cell });
  }
  function onBall(cell: number) {
    if (removing) {
      if (removable.includes(cell)) send({ type: "remove", seat: viewerSeat, step, cell });
      else {
        setInfo("위에 아무것도 없는 내 공만 되찾을 수 있어요.");
        sound().play("invalid");
      }
      return;
    }
    if (!moving) return;
    if (state.board[cell] !== myColor) {
      setSel(null);
      return;
    }
    if (raises.some((r) => r.from === cell)) {
      setSel(sel === cell ? null : cell);
      setInfo(null);
      sound().play("ui");
    } else {
      setInfo("위에 공이 있거나 더 높이 올릴 자리가 없는 공이에요.");
      sound().play("invalid");
    }
  }

  // PC: Esc cancels a raise pick
  useEffect(() => {
    if (sel === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSel(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sel]);

  const guide = (() => {
    if (state.phase === "gameOver") return "한 판 끝! 아래에서 결과를 확인하세요.";
    if (state.offer) return iRespond ? `${nameOf(state.offer.from)} 님이 무르기를 요청했어요.` : "무르기 요청 — 상대의 답을 기다리는 중…";
    if (!myTurn) return state.stage === "remove" ? `${nameOf(state.turn)} 님이 정사각형을 완성해 공을 되찾는 중…` : `${nameOf(state.turn)} 님(${BALL_LABEL[colorOf(state, state.turn)]})이 생각 중…`;
    if (removing) return `✨ ${rule === "lines" ? "모양" : "정사각형"} 완성! 반짝이는 내 공을 눌러 되찾아요 (최대 2개, ${open?.removed.length ?? 0}개 되찾음).`;
    if (sel !== null) return `⬆️ ${cellName(sel)} 공을 올릴 자리(파란 공)를 눌러요 · 다시 누르면 취소.`;
    if (threats.length) return `⚠️ 상대가 ${threats.map(cellName).join(" · ")}에 두면 정사각형! 먼저 막는 게 좋아요.`;
    if (myShapeSpots.length) return `✨ ${myShapeSpots.map(cellName).join(" · ")}에 두면 정사각형 — 공을 되찾을 수 있어요!`;
    if (state.turns.length < 2) return "초록 자리에 공을 놓아요. 공을 아끼는 쪽이 이겨요.";
    return raisable.length ? "초록 자리에 놓거나, 반짝이는 내 공을 눌러 위층으로 올려요(공 절약)." : "초록 자리를 눌러 공을 놓아요.";
  })();

  const boardProps = {
    board: state.board,
    spots,
    spotsAreRaise: sel !== null,
    raisable,
    selected: sel,
    removable,
    shapeCells,
    threats,
    hint: hintNow ? hintNow.to : null,
    ghost: (moving ? myColor : 0) as 0 | 1 | 2,
    flip: myColor === DARK,
    onSpot,
    onBall,
    onMiss: () => setSel(null),
  };
  const lightSeat = state.light;
  const reserveByColor = { 1: state.reserve[lightSeat], 2: state.reserve[1 - lightSeat] } as const;
  const boardNode =
    view.view === "3d" ? (
      <Frame3D tall hint={moving ? "초록 자리를 누르면 놓기 · 반짝이는 내 공을 누르면 올리기 · 드래그로 회전" : "드래그로 회전 · 휠/두 손가락으로 확대 · 더블클릭하면 원래 시점"}>
        <PyramidStack3D {...boardProps} reserve={reserveByColor} fly={fly} topWin={state.endReason === "top"} key={quality} quality={quality} />
      </Frame3D>
    ) : (
      <Board2D {...boardProps} />
    );

  const takebacksLeft = MAX_TAKEBACKS - state.takebacksUsed[viewerSeat];

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1d4a3e] via-[#12302a] to-[#0a1d18] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} />
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">🔺</span>
          피라미드 쌓기
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-50">{RULE_INFO[rule].label}</span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-50">{TIMER_INFO[state.options.timer].label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {live && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && (myTurn || iRespond) ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>}
          <ViewToggle board={view} />
          <SuiteSoundHud suite={sound} icon="🔺" label="나무 구슬 공방" preview="light0" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* players */}
      <div className="grid grid-cols-2 gap-1.5">
        {[0, 1].map((seat) => {
          const c = colorOf(state, seat);
          const turn = live && actor === seat;
          const won = state.phase === "gameOver" && state.winner === seat;
          const left = state.reserve[seat];
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${turn ? "border-emerald-300 bg-emerald-300/15" : won ? "border-yellow-300 bg-yellow-300/15" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <BallDot color={c} />
                  <span className="truncate">
                    {nameOf(seat)}
                    {seat === viewerSeat ? " (나)" : ""}
                  </span>
                  {!connectedSeats.has(seat) && <span className="text-[10px] text-white/55">📡</span>}
                </span>
                {turn && <span className="shrink-0 animate-pulse">{state.offer ? "💬" : state.stage === "remove" ? "✨" : "🤔"}</span>}
                {won && <span className="shrink-0">🏆</span>}
              </div>
              <div className="mt-1 flex items-center justify-between gap-1">
                <span className="flex flex-wrap gap-[2px]" aria-label={`남은 공 ${left}개`}>
                  {Array.from({ length: BALLS }, (_, k) => (
                    <span key={k} className={`h-[7px] w-[7px] rounded-full ${k < left ? (c === LIGHT ? "bg-[#f2dfb8]" : "bg-[#8a5434]") : "bg-white/10"}`} />
                  ))}
                </span>
                <span className={`shrink-0 font-black tabular-nums ${left <= 3 && live ? "text-rose-300" : ""}`}>{left}</span>
              </div>
              <div className="mt-0.5 flex justify-between text-white/60">
                <span>
                  {BALL_LABEL[c]}
                  {c === LIGHT ? " · 먼저" : ""}
                </span>
                <span className="tabular-nums">
                  판 위 {ballsOnBoard(state, c)} · ↩ {MAX_TAKEBACKS - state.takebacksUsed[seat]}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {coach && live && (
        <div className="rounded-2xl border border-emerald-300/50 bg-emerald-300/10 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-emerald-50">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-emerald-50/90">
            <li>
              차례마다 <b>초록 자리에 공 하나</b>를 놓아요. 아래 공 4개가 받치면 위층에도 놓을 수 있어요.
            </li>
            <li>
              <b>꼭대기에 마지막 공</b>을 올리면 승리! 내 차례에 남은 공이 없으면 져요 — 그래서 <b>공을 아끼는 쪽</b>이 이겨요.
            </li>
            <li>
              <span className="text-amber-200">반짝이는 내 공</span>은 위층으로 <b>올릴 수 있어요</b>(공 1개 절약). 같은 색 <b>2×2 정사각형</b>을 만들면 위가 빈 내 공을 1~2개 되찾아요.
            </li>
            <li>
              <span className="text-orange-300">🟠 주황 고리</span>는 상대가 정사각형을 만드는 자리 — 먼저 막으세요. 헷갈리면 💡 추천!
            </li>
          </ol>
        </div>
      )}

      {iRespond && state.offer && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300/60 bg-emerald-400/20 p-2.5 text-sm font-bold">
          <span>
            💬 {nameOf(state.offer.from)} 님이 ↩ 무르기를 요청했어요 ({seconds}초)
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

        <div className="flex flex-col gap-2.5 lg:w-72">
          {state.phase === "gameOver" ? (
            <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
          ) : (
            <div className={PANEL}>
              <div className={H}>
                <span>
                  {BALL_ICON[colorOf(state, state.turn)]} {myTurn ? "내 차례!" : `${nameOf(state.turn)} 차례`}
                </span>
                <span className="font-normal text-emerald-200">{state.turns.length + (state.stage === "remove" ? 0 : 1)}수째</span>
              </div>
              <p className={`rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${removing ? "bg-rose-400/25 text-rose-50" : threats.length && moving ? "bg-orange-500/25 text-orange-50" : myTurn ? "bg-emerald-300/15 text-emerald-50" : "bg-white/5 text-white/70"}`}>{guide}</p>
              {info && <p className="mt-1.5 rounded-lg bg-rose-500/20 px-2 py-1 text-center text-[11px] text-rose-100">{info}</p>}

              {removing && (
                <button onClick={() => send({ type: "done", seat: viewerSeat, step })} className="mt-2 w-full rounded-xl bg-rose-400 px-2 py-2.5 text-sm font-black text-black hover:bg-rose-300">
                  ✅ 회수 끝내기 ({open?.removed.length ?? 0}개 되찾음)
                </button>
              )}

              <div className="mt-2 grid grid-cols-3 gap-1.5">
                <button
                  disabled={!myTurn}
                  onClick={() => {
                    const h = hintTurn(state);
                    if (!h) return;
                    setHint({ step, turn: h });
                    setInfo(null);
                    if (state.stage === "move" && h.from >= 0) setSel(h.from);
                  }}
                  className={`${BTN} border-sky-300/40 bg-sky-400/15 hover:bg-sky-400/25`}
                >
                  💡 추천
                </button>
                <button disabled={!canTakeback(state, viewerSeat)} onClick={() => send({ type: "offer", seat: viewerSeat, step })} className={`${BTN} border-white/15 bg-white/5 hover:bg-white/10`}>
                  ↩ 무르기 ({takebacksLeft})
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
                  🏳️ {resignArm ? "정말?" : "기권"}
                </button>
              </div>
              {hintNow && myTurn && <p className="mt-1.5 text-center text-[11px] text-sky-200">💡 {hintText(hintNow, state.stage)}</p>}
            </div>
          )}

          <div className={`${PANEL} flex flex-wrap gap-1.5 text-[11px]`}>
            <Toggle on={showThreats} label="🟠 위협 표시" onClick={() => (setShowThreats(!showThreats), writeFlag(THREAT_KEY, !showThreats))} />
          </div>

          <MoveList turns={state.turns} />
        </div>
      </div>
    </div>
  );
}

function hintText(t: Turn, stage: PyramidState["stage"]): string {
  const back = t.rem.length ? ` → ${t.rem.map(cellName).join(" · ")} 되찾기` : "";
  if (stage === "remove") return t.rem.length ? `${t.rem.map(cellName).join(" · ")} 되찾기` : "더 되찾지 말고 끝내기";
  return t.from >= 0 ? `${cellName(t.from)} 공을 ${cellName(t.to)}로 올리기${back}` : `${cellName(t.to)}에 놓기${back}`;
}

function Toggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-2.5 py-1 font-semibold transition ${on ? "border-emerald-300 bg-emerald-300/20 text-emerald-50" : "border-white/15 text-white/55 hover:border-white/30"}`}>
      {label}
    </button>
  );
}

export function BallDot({ color, size = 14 }: { color: Color; size?: number }) {
  return (
    <span
      aria-label={BALL_LABEL[color]}
      className="inline-block shrink-0 rounded-full"
      style={{
        width: size,
        height: size,
        background: color === LIGHT ? "radial-gradient(circle at 35% 30%, #fff8e8, #ecd3a6 55%, #b98d58)" : "radial-gradient(circle at 35% 30%, #a8714a, #5b3520 55%, #2a160c)",
        boxShadow: "0 1px 2px rgba(0,0,0,.6)",
      }}
    />
  );
}

/* ── 기보 ── */

function turnLabel(t: TurnRecord): string {
  const where = t.from !== null ? `${cellName(t.from)}→${cellName(t.to)}` : cellName(t.to);
  return `${t.from !== null ? "⬆️" : ""}${where}${t.removed.length ? ` ♻️${t.removed.length}` : ""}${t.auto ? " ⏱" : ""}`;
}

function MoveList({ turns }: { turns: readonly TurnRecord[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length]);
  if (turns.length === 0) return null;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>📜 기보</span>
        <span className="font-normal text-white/50">{turns.length}수</span>
      </div>
      <div ref={ref} className="flex max-h-28 flex-wrap gap-1 overflow-y-auto text-[11px] tabular-nums">
        {turns.map((t, i) => (
          <span key={i} className="flex items-center gap-0.5 rounded bg-white/10 px-1 py-0.5">
            <span className="text-white/45">{i + 1}</span>
            <BallDot color={t.color} size={8} />
            {turnLabel(t)}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── final ── */

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: PyramidState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  const winnerColor = state.winner !== null ? colorOf(state, state.winner) : LIGHT;
  const reason =
    state.endReason === "top" ? `${BALL_ICON[winnerColor]} 꼭대기에 마지막 공!` : state.endReason === "exhausted" ? "🫙 상대의 공이 모두 떨어졌어요" : "🏳️ 기권승";
  return (
    <div className={`${PANEL} border-emerald-300/40`}>
      <div className={H}>
        <span>🏆 한 판 끝 — {reason}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {ranks.map((r) => (
          <div key={r.seat} className={`flex items-center justify-between gap-2 rounded-xl px-2 py-2 text-sm font-bold ${r.seat === viewerSeat ? "bg-emerald-300/15" : "bg-black/25"}`}>
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              {r.rank === 1 ? "🥇" : "🥈"} <BallDot color={r.color} /> {nameOf(r.seat)}
            </span>
            <span className="shrink-0 text-[11px] text-white/70">남은 공 {state.reserve[r.seat]}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-white/60">
        총 {state.turns.length}수 · {RULE_INFO[state.options.rule].label} · ⬆️ 올리기 {state.turns.filter((t) => t.from !== null).length}번 · ♻️ 되찾기 {state.turns.reduce((n, t) => n + t.removed.length, 0)}개
      </p>
      <button onClick={onGameEnd} className="mt-3 w-full rounded-xl bg-emerald-400 py-2.5 text-sm font-bold text-black hover:bg-emerald-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

/* ── 2D board (top-down, upper levels drawn over the lower ones) ── */

interface Board2DProps {
  board: readonly number[];
  spots: readonly number[];
  spotsAreRaise: boolean;
  raisable: readonly number[];
  selected: number | null;
  removable: readonly number[];
  shapeCells: readonly number[];
  threats: readonly number[];
  hint: number | null;
  ghost: 0 | 1 | 2;
  flip: boolean;
  onSpot: (cell: number) => void;
  onBall: (cell: number) => void;
}

function Board2D({ board, spots, spotsAreRaise, raisable, selected, removable, shapeCells, threats, hint, flip, onSpot, onBall }: Board2DProps) {
  const U = 100;
  const at = (c: number) => [(CX[c] - 1.5 + LV[c] * 0.5) * U, (1.5 - CY[c] - LV[c] * 0.5) * U] as const;
  const spotSet = new Set(spots);
  const order = Array.from({ length: CELLS }, (_, c) => c); // level by level already (0..29)
  const ring = (c: number, color: string, dash?: string) => {
    const [x, y] = at(c);
    return <circle key={`${color}${c}`} cx={x} cy={y} r={U * 0.5} fill="none" stroke={color} strokeWidth={6} strokeDasharray={dash} className="animate-pulse" style={{ pointerEvents: "none" }} />;
  };
  return (
    <div className="mx-auto w-full max-w-[min(100%,72svh)] select-none">
      <svg viewBox={`${-2.4 * U} ${-2.4 * U} ${4.8 * U} ${4.8 * U}`} className="block h-auto w-full touch-manipulation rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,.55)]" role="grid" aria-label="피라미드 쌓기 판 (위에서 본 모습)">
        <defs>
          <radialGradient id="pys-l" cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" stopColor="#fff8e8" />
            <stop offset="0.55" stopColor="#ecd3a6" />
            <stop offset="1" stopColor="#b98d58" />
          </radialGradient>
          <radialGradient id="pys-d" cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" stopColor="#a8714a" />
            <stop offset="0.55" stopColor="#5b3520" />
            <stop offset="1" stopColor="#2a160c" />
          </radialGradient>
          <linearGradient id="pys-wood" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e2bf8c" />
            <stop offset="1" stopColor="#cfa46d" />
          </linearGradient>
        </defs>
        <g transform={flip ? "rotate(180)" : undefined}>
          <rect x={-2.35 * U} y={-2.35 * U} width={4.7 * U} height={4.7 * U} rx={U * 0.3} fill="url(#pys-wood)" />
          {Array.from({ length: 16 }, (_, c) => {
            const [x, y] = at(c);
            return <circle key={`d${c}`} cx={x} cy={y} r={U * 0.44} fill="rgba(60,30,8,.28)" />;
          })}
          {order.map((c) => {
            const v = board[c];
            const [x, y] = at(c);
            if (!v) {
              if (!spotSet.has(c)) return null;
              return (
                <circle key={`s${c}`} cx={x} cy={y} r={U * 0.44} fill={spotsAreRaise ? "rgba(74,157,255,.4)" : "rgba(31,201,162,.42)"} stroke={spotsAreRaise ? "#4a9dff" : "#1fc9a2"} strokeWidth={4} className="cursor-pointer" onClick={() => onSpot(c)} />
              );
            }
            const glow = removable.includes(c) ? "#ff5a3a" : c === selected ? "#4a9dff" : shapeCells.includes(c) ? "#facc15" : raisable.includes(c) ? "#f2c36b" : null;
            const r = U * (0.47 + LV[c] * 0.02);
            return (
              <g key={`b${c}`} onClick={() => onBall(c)} className="cursor-pointer">
                <circle cx={x + 4} cy={y + 7} r={r} fill="rgba(0,0,0,.35)" />
                <circle cx={x} cy={y} r={r} fill={v === LIGHT ? "url(#pys-l)" : "url(#pys-d)"} stroke={glow ?? "rgba(0,0,0,.25)"} strokeWidth={glow ? 8 : 1.5} />
                {LV[c] > 0 && (
                  <text x={x} y={y + 2} fontSize={30} fontWeight={800} textAnchor="middle" dominantBaseline="middle" fill={v === LIGHT ? "#5b3520" : "#f2dfb8"} transform={flip ? `rotate(180 ${x} ${y})` : undefined} style={{ pointerEvents: "none" }}>
                    {c === TOP ? "★" : LV[c] + 1}
                  </text>
                )}
              </g>
            );
          })}
          {threats.map((c) => ring(c, "#f97316"))}
          {hint !== null && ring(hint, "#38bdf8", "14 8")}
        </g>
      </svg>
      <p className="mt-1 text-center text-[11px] text-white/50">위에서 본 모습 · 숫자 = 층 · ★ = 꼭대기</p>
    </div>
  );
}
