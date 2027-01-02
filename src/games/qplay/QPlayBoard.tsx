"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { Frame3D, Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import {
  CHOSUNG_TRIES,
  CLIMB_TOP,
  MINI_INFO,
  GHOST_KING_BONUS,
  MISSILE_FLIGHT_MS,
  MISSILE_HP,
  OX_LOCK_MS,
  allAnswered,
  computeRankings,
  correctOrder,
  currentMini,
  currentQuestion,
  eligibleSeats,
  ghostKings,
  hasFinished,
  phaseDurationMs,
  type EngineAction,
  type GameState,
  type MiniId,
  type Question,
  type Seat,
} from "./engine";
import OxArena from "./OxArena";
import RulebookModal from "./RulebookModal";
import { getQPlaySound, qplayCues } from "./qplaySound";

const QPlayTable3D = dynamic(() => import("./three/QPlayTable3D"), { ssr: false, loading: () => <Loading3D /> });
const QPlayStage3D = dynamic(() => import("./three/QPlayStage3D"), { ssr: false, loading: () => <Loading3D /> });

export const SEAT_COLORS = ["#f43f5e", "#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#14b8a6", "#ec4899", "#84cc16"];
const NUMS = ["①", "②", "③", "④"];
/** 내 보기를 고를 때 튀는 반짝이 방향(px). */
const SPARKS: [number, number][] = [
  [-70, -26],
  [70, -26],
  [-48, 30],
  [48, 30],
  [0, -38],
  [-90, 4],
  [90, 4],
];

const PANEL = "rounded-2xl border border-white/10 bg-white/[0.04] p-4 light:border-slate-200 light:bg-white light:shadow-sm";
const BTN = "rounded-xl px-4 py-2 text-sm font-bold transition disabled:opacity-40";
const PRIMARY = `${BTN} bg-sky-500 text-white hover:bg-sky-400`;

interface Props {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  connectedSeats: Set<Seat>;
  isHost: boolean;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
}

const initial = (name: string) => Array.from(name.replace(/^🤖\s*(AI\s*)?/, ""))[0] ?? "?";

function SeatDot({ seat, names }: { seat: Seat; names: Record<Seat, string> }) {
  return (
    <span
      title={names[seat]}
      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-black text-white ring-2 ring-black/20"
      style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }}
    >
      {initial(names[seat] ?? "?")}
    </span>
  );
}

/* ── 문제 카드 ─────────────────────────────────────────────── */

function QuestionCard({ q, mini, index, total }: { q: Question; mini: ReturnType<typeof currentMini>; index: number; total: number }) {
  const info = MINI_INFO[mini];
  return (
    <div className="relative overflow-hidden rounded-3xl border-2 p-5 text-center shadow-lg sm:p-7" style={{ borderColor: `${info.color}88`, background: `linear-gradient(160deg, ${info.color}26, transparent 70%)` }}>
      <span className="absolute top-2 left-3 text-[11px] font-black tracking-widest text-white/50 light:text-slate-500">
        Q{index + 1}/{total}
      </span>
      {q.label && <p className="mb-1 text-xs font-bold text-white/60 light:text-slate-500">{q.label}</p>}
      {q.kind === "chosung" ? (
        <>
          <p className="text-base font-bold text-white/80 light:text-slate-700">{q.topic?.emoji} {q.topic?.name}</p>
          <p className="mt-1 text-5xl font-black tracking-[0.25em] text-white sm:text-6xl light:text-slate-900">{q.chosung}</p>
        </>
      ) : (
        <p className={`break-keep font-black text-white light:text-slate-900 ${q.prompt.length > 30 ? "text-xl sm:text-2xl" : "text-2xl sm:text-3xl"}`}>{q.prompt}</p>
      )}
    </div>
  );
}

/* ── 보기 ─────────────────────────────────────────────────── */

function ChoiceGrid({
  state,
  names,
  picked,
  reveal,
  disabled,
  onPick,
}: {
  state: GameState;
  names: Record<Seat, string>;
  picked: number | null;
  reveal: boolean;
  disabled: boolean;
  onPick: (i: number) => void;
}) {
  const q = currentQuestion(state)!;
  const ox = q.kind === "ox";
  const pickers = (i: number) =>
    Object.entries(state.answers)
      .filter(([, a]) => a.choice === i)
      .map(([s]) => Number(s));
  return (
    <div className={`grid gap-2 ${ox ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
      {q.choices.map((c, i) => {
        const isAnswer = reveal && i === q.answer;
        const mineWrong = reveal && picked === i && i !== q.answer;
        const mine = picked === i;
        const base = ox
          ? i === 0
            ? "border-sky-400/60 bg-sky-500/15 text-sky-50 light:bg-sky-50 light:text-sky-800"
            : "border-rose-400/60 bg-rose-500/15 text-rose-50 light:bg-rose-50 light:text-rose-800"
          : "border-white/15 bg-white/[0.05] text-white light:border-slate-200 light:bg-slate-50 light:text-slate-800";
        const tone = isAnswer
          ? "border-emerald-400 bg-emerald-500/25 text-emerald-50 ring-2 ring-emerald-400 light:bg-emerald-50 light:text-emerald-800"
          : mineWrong
            ? "border-rose-500 bg-rose-600/25 text-rose-100 light:bg-rose-50 light:text-rose-700"
            : mine
              ? "border-amber-300 bg-amber-400/20 text-amber-50 ring-2 ring-amber-300 light:bg-amber-50 light:text-amber-800"
              : base;
        return (
          <button
            key={i}
            type="button"
            disabled={disabled}
            onClick={() => onPick(i)}
            className={`relative flex min-h-14 items-center gap-2 rounded-2xl border-2 px-4 py-3 text-left font-bold transition active:scale-[0.98] disabled:cursor-default ${tone} ${ox ? "min-h-28 justify-center text-6xl" : "text-base"} ${reveal && !isAnswer && !mineWrong ? "opacity-50" : ""} ${mine && !reveal ? "qplay-thump" : ""}`}
          >
            {ox ? (
              <span aria-label={c === "O" ? "맞다" : "틀리다"}>{c === "O" ? "⭕" : "❌"}</span>
            ) : (
              <>
                <span className="shrink-0 text-lg opacity-70">{NUMS[i]}</span>
                <span className="min-w-0 flex-1 break-keep">{c}</span>
              </>
            )}
            {isAnswer && <span className="absolute top-1 right-2 text-lg">✔</span>}
            {mineWrong && <span className="absolute top-1 right-2 text-lg">✘</span>}
            {reveal && pickers(i).length > 0 && (
              <span className={`flex flex-wrap gap-0.5 ${ox ? "absolute bottom-2 left-1/2 -translate-x-1/2" : ""}`}>
                {pickers(i).map((s) => (
                  <SeatDot key={s} seat={s} names={names} />
                ))}
              </span>
            )}
            {mine && !reveal && (
              // key = 보기 번호 → 다른 보기로 바꿀 때마다 새로 마운트돼 연출이 다시 돈다
              <span key={`pick-${i}`} aria-hidden className="pointer-events-none absolute inset-0">
                <span className="qplay-ripple absolute inset-0 rounded-2xl border-4 border-amber-300" />
                {SPARKS.map(([dx, dy], k) => (
                  <span key={k} className="qplay-spark absolute top-1/2 left-1/2 text-sm" style={{ "--dx": `${dx}px`, "--dy": `${dy}px` } as CSSProperties}>
                    ✦
                  </span>
                ))}
                <span className={`qplay-stamp absolute rounded-lg border-2 border-amber-300 bg-amber-400 px-2 py-0.5 font-black text-amber-950 shadow-lg ${ox ? "top-2 right-2 text-sm" : "top-1/2 right-2 -mt-3 text-xs"}`}>✔ 선택!</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ── 답하는 중 줄 ─────────────────────────────────────────── */

/** 문제 동안 사람마다 "✍️ 푸는 중 ···" → 답이 닿으면 "선택!" 도장이 쾅. 무엇을 골랐는지는 공개 전엔 숨긴다. */
function AnsweringStrip({ state, viewerSeat, names }: { state: GameState; viewerSeat: Seat; names: Record<Seat, string> }) {
  const chosung = currentQuestion(state)?.kind === "chosung";
  const seats = eligibleSeats(state);
  if (seats.length === 0) return null;
  return (
    <div className="flex flex-wrap justify-center gap-1.5" aria-label="답변 현황">
      {seats.map((s) => {
        const a = state.answers[s];
        const done = hasFinished(state, s);
        const color = SEAT_COLORS[s % SEAT_COLORS.length];
        const me = s === viewerSeat;
        const label = names[s]?.replace(/^🤖\s*(AI\s*)?/, "") ?? "?";
        // 초성: 정답 / 기회 소진, 그 밖: 선택 완료. 답을 바꾸면 order가 바뀌어 도장을 다시 찍는다.
        const stamp = !done ? null : chosung ? (a?.correct ? { text: "정답!", tone: "bg-emerald-500 text-white" } : { text: "✘ 실패", tone: "bg-slate-500 text-white" }) : { text: "선택!", tone: "bg-amber-400 text-amber-950" };
        return (
          <span
            key={s}
            className={`relative flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 text-xs font-bold transition-colors ${
              done ? "border-transparent bg-white/10 text-white light:bg-slate-100 light:text-slate-800" : "border-dashed border-white/20 text-white/70 light:border-slate-300 light:text-slate-500"
            } ${me ? "ring-1 ring-amber-300/70" : ""}`}
            style={done ? { boxShadow: `0 0 0 2px ${color}aa, 0 0 12px ${color}55` } : undefined}
          >
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black text-white" style={{ background: color }}>
              {initial(names[s] ?? "?")}
            </span>
            <span className="max-w-[4.5rem] truncate">{me ? "나" : label}</span>
            {stamp ? (
              <span key={`${state.stage}-${a?.order ?? 0}-${a?.correct ? 1 : 0}`} className={`qplay-stamp rounded-md px-1.5 py-px text-[10px] font-black ${stamp.tone}`}>
                {stamp.text}
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[10px] text-white/60 light:text-slate-500" title="문제 푸는 중">
                <span className="qplay-write inline-block">✍️</span>
                {chosung && a?.wrongs?.length ? <span className="qplay-shake text-rose-300 light:text-rose-600" key={a.wrongs.length}>✘{a.wrongs.length}</span> : null}
                <span className="flex gap-0.5" aria-hidden>
                  <i className="qplay-dot h-1 w-1 rounded-full bg-current" />
                  <i className="qplay-dot h-1 w-1 rounded-full bg-current [animation-delay:.15s]" />
                  <i className="qplay-dot h-1 w-1 rounded-full bg-current [animation-delay:.3s]" />
                </span>
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

/* ── 초성 입력 ────────────────────────────────────────────── */

function ChosungInput({ state, viewerSeat, onAction }: { state: GameState; viewerSeat: Seat; onAction: (a: EngineAction) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const mine = state.answers[viewerSeat];
  const wrongs = mine?.wrongs ?? [];
  const done = hasFinished(state, viewerSeat);
  const eligible = eligibleSeats(state).includes(viewerSeat);
  useEffect(() => {
    if (!done) inputRef.current?.focus();
  }, [done, state.qIndex]);
  function submit() {
    const el = inputRef.current;
    if (!el || !el.value.trim()) return;
    getQPlaySound().unlock();
    onAction({ type: "TYPE", seat: viewerSeat, q: state.qIndex, text: el.value });
    el.value = "";
  }
  if (!eligible) return null;
  if (mine?.correct) return <p className="rounded-xl bg-emerald-500/15 px-3 py-3 text-center text-base font-black text-emerald-200 light:text-emerald-700">✅ 정답! “{mine.text}” — 다른 사람을 기다리는 중</p>;
  if (done) return <p className="rounded-xl bg-rose-500/10 px-3 py-3 text-center text-sm font-bold text-rose-300 light:text-rose-700">❌ {CHOSUNG_TRIES}번 모두 틀렸어요 — 정답 공개를 기다려요</p>;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex gap-2">
        <input
          ref={inputRef}
          autoComplete="off"
          enterKeyHint="send"
          placeholder="정답 입력 후 엔터"
          maxLength={12}
          className="min-w-0 flex-1 rounded-xl border-2 border-pink-400/50 bg-white/5 px-4 py-3 text-lg font-bold text-white placeholder:text-white/30 focus:border-pink-300 focus:outline-none light:bg-white light:text-slate-900 light:placeholder:text-slate-400"
        />
        <button type="submit" className={`${PRIMARY} shrink-0 bg-pink-500 px-5 text-base hover:bg-pink-400`}>
          제출
        </button>
      </div>
      <p className="text-xs text-white/50 light:text-slate-500">
        남은 기회 {"🔸".repeat(CHOSUNG_TRIES - wrongs.length)}
        {"▫️".repeat(wrongs.length)} {wrongs.length > 0 && <span className="text-rose-300 light:text-rose-600">· 틀림: {wrongs.join(", ")}</span>}
      </p>
    </form>
  );
}

/* ── 올라올라 ─────────────────────────────────────────────── */

function ClimbLadder({ state, viewerSeat, names }: { state: GameState; viewerSeat: Seat; names: Record<Seat, string> }) {
  return (
    <div className={`${PANEL} flex flex-col gap-1.5`}>
      {Array.from({ length: state.seatCount }, (_, s) => s)
        .sort((a, b) => state.floor[b] - state.floor[a] || a - b)
        .map((s) => {
          const done = state.floor[s] >= CLIMB_TOP;
          const place = state.finishOrder.indexOf(s);
          return (
            <div key={s} className="flex items-center gap-2 text-xs">
              <span className={`w-20 shrink-0 truncate ${s === viewerSeat ? "font-black text-amber-200 light:text-amber-700" : "text-white/80 light:text-slate-700"}`}><SeatName>{names[s] ?? ""}</SeatName></span>
              <div className="relative flex h-5 flex-1 gap-0.5">
                {Array.from({ length: CLIMB_TOP }, (_, f) => (
                  <span key={f} className="flex-1 rounded-sm" style={{ background: f < state.floor[s] ? SEAT_COLORS[s % SEAT_COLORS.length] : "rgba(148,163,184,0.18)" }} />
                ))}
              </div>
              <span className="w-12 shrink-0 text-right font-black tabular-nums text-white light:text-slate-900">{done ? (place === 0 ? "🥇" : place === 1 ? "🥈" : place === 2 ? "🥉" : "🏁") : `${state.floor[s]}층`}</span>
            </div>
          );
        })}
    </div>
  );
}

function ClimbPanel({ state, viewerSeat, nowMs, onAction }: { state: GameState; viewerSeat: Seat; nowMs: number; onAction: (a: EngineAction) => void }) {
  const idx = state.climbIdx[viewerSeat];
  const q = state.questions[idx];
  const [lockUntil, setLockUntil] = useState(0);
  const [sentIdx, setSentIdx] = useState(-1);
  const prevIdx = useRef(idx);
  useEffect(() => {
    if (prevIdx.current !== idx && state.lastClimb[viewerSeat] === false) setLockUntil(Date.now() + 1000);
    prevIdx.current = idx;
  }, [idx, state.lastClimb, viewerSeat]);
  const top = state.floor[viewerSeat] >= CLIMB_TOP;
  if (top) return <div className={`${PANEL} text-center text-2xl font-black text-emerald-200 light:text-emerald-700`}>🏁 꼭대기 도착! {state.finishOrder.indexOf(viewerSeat) + 1}등</div>;
  if (!q) return <div className={`${PANEL} text-center text-sm text-white/60`}>문제를 다 풀었어요!</div>;
  const locked = nowMs < lockUntil || sentIdx === idx;
  return (
    <div className={`${PANEL} flex flex-col gap-3`}>
      <div className="flex items-center justify-between text-xs text-white/60 light:text-slate-500">
        <span>🧗 {state.floor[viewerSeat]}층 / {CLIMB_TOP}층</span>
        {state.lastClimb[viewerSeat] === false && nowMs < lockUntil && <span className="animate-pulse font-black text-rose-300 light:text-rose-600">❌ 미끄러졌다! 잠깐 멈춤</span>}
        {state.lastClimb[viewerSeat] === true && <span className="font-black text-emerald-300 light:text-emerald-600">⬆️ 한 층 위로!</span>}
      </div>
      <p className="text-center text-3xl font-black text-white tabular-nums light:text-slate-900">{q.prompt}</p>
      <div className="grid grid-cols-3 gap-2">
        {q.choices.map((c, i) => (
          <button
            key={`${idx}-${i}`}
            type="button"
            disabled={locked}
            onClick={() => {
              getQPlaySound().unlock();
              setSentIdx(idx);
              onAction({ type: "CLIMB", seat: viewerSeat, idx, choice: i });
            }}
            className="min-h-16 rounded-2xl border-2 border-teal-400/50 bg-teal-500/15 text-2xl font-black text-white tabular-nums transition active:scale-95 disabled:opacity-40 light:bg-teal-50 light:text-teal-900"
          >
            {c}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ── 미사일 ───────────────────────────────────────────────── */

/**
 * 미사일 — 내 하트를 크게(라이프 바). 방금 잃은 칸은 깨지는 효과, 0이면 탈락 띠.
 * 하트는 틀리거나 안 고르면 −1, 미사일에 맞으면 −1(§11).
 */
function MyLife({ state, hp, alive }: { state: GameState; hp: number; alive: boolean }) {
  const left = state.alive.filter(Boolean).length;
  if (!alive) {
    return (
      <div role="status" className="qplay-in flex items-center justify-center gap-2 rounded-2xl border-2 border-rose-500/60 bg-rose-950/60 px-4 py-2 text-center light:bg-rose-50">
        <span className="text-2xl">💀</span>
        <span className="text-sm font-black text-rose-200 light:text-rose-700">
          하트 0/{MISSILE_HP} — 탈락! 남은 {left}명의 대결 중에도 👻 유령으로 정답 예측은 계속할 수 있어요
        </span>
      </div>
    );
  }
  return (
    <div className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-2 ${hp === 1 ? "animate-pulse border-rose-500/70 bg-rose-500/10" : "border-white/15 bg-white/[0.04] light:border-slate-200 light:bg-white"}`}>
      <span className="shrink-0 text-xs font-black whitespace-nowrap text-white/70 light:text-slate-600">내 라이프</span>
      <span className="flex shrink-0 gap-1 text-3xl leading-none" aria-label={`하트 ${hp}개 남음`}>
        {Array.from({ length: MISSILE_HP }, (_, i) => (
          <span key={i === hp ? `lost-${hp}-${state.stage}` : i} className={i === hp ? "qplay-break" : ""}>
            {i < hp ? "❤️" : "🖤"}
          </span>
        ))}
      </span>
      {/* 색이 잘 구분되지 않아도 읽히게 숫자로도 */}
      <span className="shrink-0 text-lg font-black tabular-nums text-white light:text-slate-900">
        {hp}/{MISSILE_HP}
      </span>
      <span className={`ml-auto min-w-0 text-right whitespace-pre-line text-[11px] leading-tight font-bold break-keep ${hp === 1 ? "text-rose-300 light:text-rose-600" : "text-white/55 light:text-slate-500"}`}>
        {hp === 1 ? "마지막 하트!\n틀리면 탈락" : `틀리면 −1\n생존 ${left}명`}
      </span>
    </div>
  );
}

function Hearts({ hp }: { hp: number }) {
  return (
    <span className="tracking-tighter" aria-label={`하트 ${hp}개`}>
      {"❤️".repeat(hp)}
      {"🖤".repeat(Math.max(0, MISSILE_HP - hp))}
      <span className="ml-0.5 text-[10px] font-black tabular-nums opacity-80">{hp}/{MISSILE_HP}</span>
    </span>
  );
}

/** 미사일: 틀리거나 안 골라 하트를 잃은 사람 / 그걸로 탈락한 사람 / 전원 동시 탈락 방지. */
function MissedLine({ state, names }: { state: GameState; names: Record<Seat, string> }) {
  const missed = state.missed ?? [];
  if (currentMini(state) !== "missile" || missed.length === 0) return null;
  const shotKill = state.shot?.kill ? state.shot.to : null;
  const dead = state.eliminated.filter((s) => s !== shotKill);
  return (
    <div className="flex flex-col items-center gap-0.5 text-center">
      <p className="text-sm font-bold text-rose-300 light:text-rose-600">💔 틀리거나 안 골라 하트 −1: {missed.map((s) => names[s]).join(", ")}</p>
      {dead.length > 0 && <p className="text-sm font-bold text-rose-300 light:text-rose-600">💀 탈락: {dead.map((s) => names[s]).join(", ")}</p>}
      {state.revived && <p className="text-xs font-bold text-amber-200 light:text-amber-700">😇 모두 쓰러질 뻔 — 마지막 하트 하나씩 남겨 줬어요</p>}
    </div>
  );
}

function AimPanel({ state, viewerSeat, names, onAction }: { state: GameState; viewerSeat: Seat; names: Record<Seat, string>; onAction: (a: EngineAction) => void }) {
  const shooter = state.shooter!;
  const q = currentQuestion(state)!;
  if (shooter !== viewerSeat) {
    return (
      <div className={`${PANEL} flex flex-col items-center gap-2 text-center`}>
        <p className="text-sm text-white/70 light:text-slate-600">정답: <b className="text-emerald-300 light:text-emerald-700">{q.choices[q.answer]}</b></p>
        <p className="animate-pulse text-xl font-black text-orange-200 light:text-orange-700">🚀 {names[shooter]}님이 조준 중…</p>
        <MissedLine state={state} names={names} />
        <p className="text-xs text-white/50 light:text-slate-500">누구를 노릴까요? 7초 안에 안 고르면 하트가 가장 많은 사람에게 자동 발사</p>
      </div>
    );
  }
  const targets = Array.from({ length: state.seatCount }, (_, s) => s).filter((s) => s !== viewerSeat && state.alive[s]);
  return (
    <div className={`${PANEL} flex flex-col gap-3 border-orange-400/50`}>
      <p className="text-center text-xl font-black text-orange-200 light:text-orange-700">🚀 가장 먼저 맞혔어요! 누구에게 쏠까요?</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {targets.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onAction({ type: "FIRE", seat: viewerSeat, target: s })}
            className="flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 border-orange-400/50 bg-orange-500/10 px-2 py-2 font-bold text-white transition hover:bg-orange-500/25 active:scale-95 light:text-slate-900"
          >
            <span className="flex items-center gap-1.5 truncate">
              <SeatDot seat={s} names={names} /> {names[s]}
            </span>
            <span className="text-sm">
              <Hearts hp={state.hp[s]} /> {state.hp[s] === 1 && <span className="text-[11px] font-black text-rose-300">격추 가능!</span>}
            </span>
          </button>
        ))}
      </div>
      <MissedLine state={state} names={names} />
    </div>
  );
}

function ShotBanner({ state, names }: { state: GameState; names: Record<Seat, string> }) {
  const shot = state.shot;
  if (!shot) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-1/3 z-10 flex justify-center">
      <div className="qplay-shot flex items-center gap-2 rounded-full bg-slate-950/85 px-5 py-2 text-lg font-black text-white shadow-2xl">
        <span>{names[shot.from]}</span>
        <span className="qplay-rocket">🚀</span>
        <span>{names[shot.to]}</span>
        <span className="qplay-boom">💥</span>
        {shot.kill && <span className="text-rose-300">격추!</span>}
      </div>
    </div>
  );
}

/* ── 공개 ─────────────────────────────────────────────────── */

function RevealPanel({ state, viewerSeat, names }: { state: GameState; viewerSeat: Seat; names: Record<Seat, string> }) {
  const q = currentQuestion(state)!;
  const mini = currentMini(state);
  const order = correctOrder(state);
  const mine = state.answers[viewerSeat];
  return (
    <div className={`${PANEL} flex flex-col gap-2`}>
      {q.kind === "chosung" && (
        <p className="text-center text-2xl font-black text-emerald-200 light:text-emerald-700">
          정답: {q.word} <span className="text-sm font-bold text-white/60 light:text-slate-500">({q.chosung})</span>
        </p>
      )}
      {q.explain && q.kind !== "ox" && <p className="break-keep text-center text-sm text-white/75 light:text-slate-600">💡 {q.explain}</p>}
      {mini === "ox" && state.revived && <p className="text-center text-base font-black text-amber-200 light:text-amber-700">😇 전원 오답 — 모두 부활!</p>}
      {mini === "ox" && state.eliminated.length > 0 && (
        <p className="text-center text-sm font-bold text-rose-300 light:text-rose-600">💀 탈락: {state.eliminated.map((s) => names[s]).join(", ")}</p>
      )}
      {state.shot && (
        <p className="text-center text-sm font-bold text-orange-200 light:text-orange-700">
          🚀 {names[state.shot.from]} → {names[state.shot.to]} {state.shot.auto ? "(자동 조준)" : ""} · 하트 −1{state.shot.kill ? " · 💀 격추!" : ""}
        </p>
      )}
      {mini === "missile" && !state.shot && <p className="text-center text-sm text-white/60 light:text-slate-500">{order.length === 0 ? "아무도 맞히지 못해 미사일이 없어요" : "쏠 상대가 남지 않아 미사일이 없어요"}</p>}
      <MissedLine state={state} names={names} />
      {order.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {order.map((s, rank) => (
            <span key={s} className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${s === viewerSeat ? "bg-amber-400/25 text-amber-100 light:text-amber-800" : "bg-white/10 text-white/80 light:bg-slate-100 light:text-slate-700"}`}>
              {rank + 1}등 {names[s]}
              {q.kind === "chosung" && state.answers[s]?.text && <span className="opacity-70">“{state.answers[s].text}”</span>}
              {state.gained[s] > 0 && <span className="text-emerald-300 light:text-emerald-700">+{state.gained[s]}</span>}
            </span>
          ))}
        </div>
      )}
      {order.length === 0 && mini !== "missile" && <p className="text-center text-sm text-white/60 light:text-slate-500">아무도 맞히지 못했어요 😮</p>}
      {mine && !mine.correct && mine.choice !== null && <p className="text-center text-xs text-rose-300 light:text-rose-600">내 답: {q.choices[mine.choice]}</p>}
    </div>
  );
}

/* ── 미니 게임 결과 · 최종 ─────────────────────────────────── */

/** OX 끝: 탈락 뒤 유령으로 가장 많이 맞힌 사람(점수와 무관한 칭호). */
function GhostKing({ state, names, mini }: { state: GameState; names: Record<Seat, string>; mini: MiniId }) {
  const tries = state.ghostTries ?? [];
  const hits = state.ghostHits ?? [];
  if ((mini !== "ox" && mini !== "missile") || !tries.some((t) => t > 0)) return null;
  const kings = ghostKings(state);
  return (
    <p className="text-center text-xs font-bold text-violet-200 light:text-violet-700">
      👻 유령 예측왕: {kings.length === 0 ? "아무도 못 맞혔어요" : `${kings.map((s) => `${names[s]} (${hits[s]}/${tries[s]})`).join(", ")} · +${GHOST_KING_BONUS}점`}
    </p>
  );
}

function MiniEndPanel({ state, viewerSeat, names, isHost, onAction }: { state: GameState; viewerSeat: Seat; names: Record<Seat, string>; isHost: boolean; onAction: (a: EngineAction) => void }) {
  const record = state.history[state.history.length - 1];
  const info = MINI_INFO[record.mini];
  const rows = Array.from({ length: state.seatCount }, (_, s) => s).sort((a, b) => record.scores[b] - record.scores[a] || a - b);
  return (
    <div className={`${PANEL} flex flex-col gap-3`}>
      <h3 className="text-center text-lg font-black text-white light:text-slate-900">
        {info.emoji} {info.name} 결과
      </h3>
      <ol className="flex flex-col gap-1">
        {rows.map((s) => (
          <li key={s} className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm ${s === viewerSeat ? "bg-amber-400/15" : "bg-white/[0.03] light:bg-slate-50"}`}>
            <span className="w-6 text-center">{record.winners.includes(s) ? "👑" : ""}</span>
            <span className="min-w-0 flex-1 truncate font-bold text-white light:text-slate-900"><SeatName>{names[s] ?? ""}</SeatName></span>
            {state.gained[s] > 0 && <span className="text-[11px] text-white/50 light:text-slate-400">보너스 +{state.gained[s]}</span>}
            <span className="w-14 text-right font-black text-emerald-300 tabular-nums light:text-emerald-700">+{record.scores[s]}</span>
            <span className="w-16 text-right text-xs text-white/60 tabular-nums light:text-slate-500">총 {state.scores[s]}</span>
          </li>
        ))}
      </ol>
      <GhostKing state={state} names={names} mini={record.mini} />
      {state.miniIndex + 1 < state.plan.length && (
        <p className="text-center text-xs text-white/50 light:text-slate-500">
          다음: {MINI_INFO[state.plan[state.miniIndex + 1]].emoji} {MINI_INFO[state.plan[state.miniIndex + 1]].name}
        </p>
      )}
      {isHost && (
        <button onClick={() => onAction({ type: "NEXT", stage: state.stage })} className={`${PRIMARY} self-center px-6`}>
          {state.miniIndex + 1 < state.plan.length ? "다음 게임 ▶" : "최종 결과 ▶"}
        </button>
      )}
    </div>
  );
}

function FinalPanel({ state, viewerSeat, names, onGameEnd }: { state: GameState; viewerSeat: Seat; names: Record<Seat, string>; onGameEnd: () => void }) {
  const rows = computeRankings(state);
  return (
    <div className={`${PANEL} flex flex-col gap-3`}>
      <h3 className="text-center text-xl font-black text-white light:text-slate-900">🏆 큐플레이 최종 순위</h3>
      <ol className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <li key={r.seat} className={`flex items-center gap-2 rounded-xl px-3 py-2 ${r.seat === viewerSeat ? "bg-amber-400/15" : "bg-white/[0.03] light:bg-slate-50"}`}>
            <span className="w-6 text-center text-lg">{r.rank === 1 ? "👑" : r.rank}</span>
            <span className="min-w-0 flex-1 truncate font-bold text-white light:text-slate-900"><SeatName>{names[r.seat] ?? ""}</SeatName></span>
            <span className="text-xs text-amber-200 light:text-amber-700">게임 1등 {r.miniWins}</span>
            <span className="w-16 text-right font-black text-sky-200 tabular-nums light:text-sky-700">{r.score}점</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap justify-center gap-1.5 text-[11px] text-white/60 light:text-slate-500">
        {state.history.map((h, i) => (
          <span key={i} className="rounded-full bg-white/5 px-2 py-0.5 light:bg-slate-100">
            {MINI_INFO[h.mini].emoji} {h.winners.map((s) => names[s]).join("·") || "—"}
          </span>
        ))}
      </div>
      <button onClick={onGameEnd} className={`${PRIMARY} self-center px-6`}>
        결과 저장하고 끝내기
      </button>
    </div>
  );
}

/* ── 보드 ─────────────────────────────────────────────────── */

export default function QPlayBoard({ state, viewerSeat, names, connectedSeats, isHost, deadlineMs, nowMs, onAction, onGameEnd }: Props) {
  const board3d = useBoardView("qplay-view");
  const lowDetail = useLowDetail();
  const [rules, setRules] = useState(false);
  const mini = currentMini(state);
  const info = MINI_INFO[mini];
  const q = currentQuestion(state);
  const remainingMs = deadlineMs === null ? null : Math.max(0, deadlineMs - nowMs);
  const remaining = remainingMs === null ? null : Math.ceil(remainingMs / 1000);
  const hurry = (state.phase === "question" || state.phase === "climb" || state.phase === "aim") && remaining !== null && remaining <= (state.phase === "climb" ? 10 : 3);

  useSuiteBgm(getQPlaySound, state.phase !== "ended", hurry ? 1 : 0);
  const classify = useMemo(() => qplayCues(viewerSeat), [viewerSeat]);
  useSoundCues(state, getQPlaySound, classify);

  const lastTick = useRef<string | null>(null);
  useEffect(() => {
    const key = `${state.stage}:${remaining}`;
    if (!hurry || remaining === null || remaining <= 0 || remaining > 3 || lastTick.current === key) return;
    lastTick.current = key;
    getQPlaySound().play("tick");
  }, [hurry, remaining, state.stage]);

  // 내 선택은 방장 왕복 전에도 바로 보여 준다(OX는 마지막으로 옮긴 쪽).
  const [localPick, setLocalPick] = useState<{ stage: number; choice: number } | null>(null);
  const myAnswer = state.answers[viewerSeat];
  // OX에서 이미 탈락한 나 = 👻 유령(점수 없이 예측 놀이). 이번 문제에 탈락한 사람은 다음 문제부터 유령.
  // OX·미사일에서 이미 탈락한 나 = 👻 유령(점수 없이 예측 놀이). 이번 문제에 탈락한 사람은 다음 문제부터 유령.
  const ghostMe = (mini === "ox" || mini === "missile") && !state.alive[viewerSeat] && !state.eliminated.includes(viewerSeat);
  // 미사일: 라이프는 로켓이 떨어져 터지는 순간에 깎는다(3D·2D 같은 시각)
  const shotTo = state.phase === "reveal" && state.shot ? state.shot.to : null;
  const [landedStage, setLandedStage] = useState<number | null>(null);
  useEffect(() => {
    if (shotTo === null) return;
    const id = setTimeout(() => setLandedStage(state.stage), MISSILE_FLIGHT_MS);
    return () => clearTimeout(id);
  }, [shotTo, state.stage]);
  const inFlight = (s: Seat) => shotTo === s && landedStage !== state.stage;
  const shownHp = (s: Seat) => (inFlight(s) ? Math.min(MISSILE_HP, state.hp[s] + 1) : state.hp[s]);
  const myJudged = ghostMe ? (state.ghosts?.[viewerSeat] ?? null) : (myAnswer?.choice ?? null);
  const picked = localPick && localPick.stage === state.stage ? localPick.choice : myJudged;
  const eligible = eligibleSeats(state).includes(viewerSeat);

  const answeredSeats = new Set(Object.keys(state.answers).map(Number).filter((s) => hasFinished(state, s)));
  const scoreboard = Array.from({ length: state.seatCount }, (_, s) => s).sort((a, b) => state.scores[b] + state.miniScores[b] - (state.scores[a] + state.miniScores[a]) || a - b);
  const showQuestion = q && (state.phase === "question" || state.phase === "reveal" || state.phase === "aim") && mini !== "climb";
  const survival = mini === "ox" || mini === "missile";
  // OX 문제·공개 중엔 광장이 주인공 — 3D 보기면 광장 자체가 3D(캐릭터가 달려 다님), 원탁은 안 그린다
  const oxFocus = !!showQuestion && q?.kind === "ox";
  const oxScene = board3d.view === "3d" && oxFocus;
  // 올라올라·미사일은 원탁 대신 전용 무대(탑 / 받침대)
  const stage3d = (mini === "climb" || mini === "missile") && state.phase !== "ended";
  // 막판 이동이 방장에게 닿을 시간을 남기려고 내 화면에선 마감 직전에 잠근다
  const oxLocked = oxFocus && state.phase === "question" && remainingMs !== null && remainingMs <= OX_LOCK_MS;
  // 공개 때 내 화면의 마지막 쪽(방금 문제 단계의 로컬 선택)과 판정이 다르면 알려 준다
  const oxLate =
    oxFocus && state.phase === "reveal" && localPick && localPick.stage === state.stage - 1 && localPick.choice !== myJudged
      ? { shown: localPick.choice, judged: myJudged }
      : null;
  // 시간이 0이 된 뒤 방장의 판정이 닿기 전까지 — 멈춘 "0" 대신 판정 중이라고 알린다(방장 인터넷이 느릴 때)
  const judging = state.phase === "question" && remainingMs === 0;

  return (
    <div className="relative flex flex-col gap-3">
      <style>{`
        @keyframes qplay-pop { 0% { transform: scale(.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes qplay-fly { 0% { transform: translateX(-60px) rotate(45deg); opacity: 0 } 30% { opacity: 1 } 100% { transform: translateX(60px) rotate(45deg); opacity: 0 } }
        @keyframes qplay-boom { 0%, 55% { transform: scale(0); opacity: 0 } 70% { transform: scale(1.8); opacity: 1 } 100% { transform: scale(1); opacity: 1 } }
        .qplay-shot { animation: qplay-pop .35s ease-out both }
        .qplay-rocket { display: inline-block; animation: qplay-fly .6s ease-in both }
        .qplay-boom { display: inline-block; animation: qplay-boom .9s ease-out both }
        @keyframes qplay-break { 0% { transform: scale(1.6); filter: brightness(2) } 30% { transform: scale(1.2) rotate(-12deg) } 60% { transform: scale(1) rotate(10deg) } 100% { transform: none } }
        .qplay-break { display: inline-block; animation: qplay-break .7s ease-out both }
        .qplay-in { animation: qplay-pop .3s ease-out both }
        @keyframes qplay-dot { 0%, 70%, 100% { transform: translateY(0); opacity: .35 } 35% { transform: translateY(-3px); opacity: 1 } }
        @keyframes qplay-write { 0%, 100% { transform: rotate(-10deg) translateX(-1px) } 25% { transform: rotate(4deg) translate(1px, -1px) } 50% { transform: rotate(-6deg) translateX(2px) } 75% { transform: rotate(6deg) translate(0, 1px) } }
        @keyframes qplay-stamp { 0% { transform: scale(2.6) rotate(-20deg); opacity: 0 } 55% { transform: scale(.88) rotate(-6deg); opacity: 1 } 75% { transform: scale(1.08) rotate(-6deg) } 100% { transform: scale(1) rotate(-6deg); opacity: 1 } }
        @keyframes qplay-ripple { 0% { transform: scale(.96); opacity: .95 } 100% { transform: scale(1.12); opacity: 0 } }
        @keyframes qplay-spark { 0% { transform: translate(-50%, -50%) scale(.3); opacity: 1 } 100% { transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(1.1); opacity: 0 } }
        @keyframes qplay-shake { 0%, 100% { transform: none } 25% { transform: translateX(-3px) } 75% { transform: translateX(3px) } }
        @keyframes qplay-thump { 0% { transform: scale(1) } 30% { transform: scale(.94) } 65% { transform: scale(1.03) } 100% { transform: scale(1) } }
        .qplay-dot { display: inline-block; animation: qplay-dot 1s ease-in-out infinite }
        .qplay-write { animation: qplay-write .7s ease-in-out infinite; transform-origin: 20% 80% }
        .qplay-stamp { display: inline-block; animation: qplay-stamp .45s cubic-bezier(.2,.9,.3,1.2) both }
        .qplay-ripple { animation: qplay-ripple .55s ease-out both }
        .qplay-spark { color: #fcd34d; animation: qplay-spark .6s ease-out both; text-shadow: 0 0 6px #fbbf24 }
        .qplay-shake { display: inline-block; animation: qplay-shake .3s ease-in-out 2 }
        .qplay-thump { animation: qplay-thump .35s ease-out both }
        @media (prefers-reduced-motion: reduce) { .qplay-dot, .qplay-write, .qplay-stamp, .qplay-ripple, .qplay-spark, .qplay-shake, .qplay-thump { animation: none !important } .qplay-spark, .qplay-ripple { display: none } }
      `}</style>

      {/* 상단 */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white/80 light:bg-slate-100 light:text-slate-700">
          게임 {state.miniIndex + 1}/{state.plan.length}
        </span>
        <span className="text-lg font-black text-white light:text-slate-900">
          {info.emoji} {info.name}
        </span>
        {state.phase !== "intro" && state.phase !== "climb" && state.phase !== "miniEnd" && state.phase !== "ended" && (
          <span className="text-xs text-white/50 light:text-slate-500">
            문제 {state.qIndex + 1}/{state.questions.length}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          <ViewToggle board={board3d} />
          <SuiteSoundHud suite={getQPlaySound} icon="🎙️" label="Quiz Show" preview="miniWin" />
          <button data-bar-dup="rules" onClick={() => setRules(true)} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white/70 light:border-slate-300 light:text-slate-600">
            📖 룰북
          </button>
        </span>
      </div>

      {remaining !== null && state.phase !== "ended" && (
        <div className="flex items-center gap-2">
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/10 light:bg-slate-200">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${hurry ? "bg-rose-500" : "bg-sky-400"}`}
              style={{ width: `${remainingMs === null ? 0 : Math.min(100, (remainingMs / Math.max(1, phaseDurationMs(state))) * 100)}%` }}
            />
          </div>
          {judging ? (
            <span role="status" className="shrink-0 animate-pulse text-xs font-black whitespace-nowrap text-amber-300 light:text-amber-700">
              ⏳ 판정 중…
            </span>
          ) : (
            (state.phase === "question" || state.phase === "climb" || state.phase === "aim") && (
              <span className={`w-8 text-right text-lg font-black tabular-nums ${hurry ? "animate-pulse text-rose-400" : "text-white light:text-slate-900"}`}>{remaining}</span>
            )
          )}
        </div>
      )}

      {mini === "missile" && (state.phase === "question" || state.phase === "aim" || state.phase === "reveal") && <MyLife state={state} hp={shownHp(viewerSeat)} alive={state.alive[viewerSeat] || inFlight(viewerSeat)} />}

      {/* 소개 화면엔 원탁을 띄우지 않는다 — 곧 무대/광장으로 바뀌며 3D를 두 번 불러와 렉이 걸렸다 */}
      {board3d.view === "3d" && !oxScene && (stage3d || state.phase !== "intro") && (
        <Frame3D
          tall={stage3d}
          hint={
            state.phase === "aim" && state.shooter === viewerSeat
              ? "🎯 노릴 사람을 눌러도 발사돼요"
              : mini === "climb"
                ? "맞히면 한 층 위로 · 틀리면 한 층 아래로"
                : stage3d
                  ? "받침대 칸 = 남은 하트 · 문제는 아래에서"
                  : "문제·보기는 아래에서 · 드래그로 둘러보기"
          }
        >
          {stage3d ? (
            <QPlayStage3D
              state={state}
              viewerSeat={viewerSeat}
              names={names}
              colors={SEAT_COLORS}
              lowDetail={lowDetail}
              onFire={(target) => onAction({ type: "FIRE", seat: viewerSeat, target })}
            />
          ) : (
            <QPlayTable3D
              state={state}
              viewerSeat={viewerSeat}
              names={names}
              connectedSeats={connectedSeats}
              onFire={(target) => onAction({ type: "FIRE", seat: viewerSeat, target })}
              overview={state.phase === "ended"}
              lowDetail={lowDetail}
            />
          )}
        </Frame3D>
      )}

      {/* 소개 */}
      {state.phase === "intro" && (
        <div key={state.miniIndex} className="qplay-in flex flex-col items-center gap-2 rounded-3xl border-2 p-8 text-center" style={{ borderColor: `${info.color}99`, background: `radial-gradient(circle at 50% 30%, ${info.color}40, transparent 70%)` }}>
          <span className="text-xs font-black tracking-widest text-white/60 light:text-slate-500">GAME {state.miniIndex + 1}</span>
          <span className="text-7xl">{info.emoji}</span>
          <span className="text-3xl font-black text-white light:text-slate-900">{info.name}</span>
          <span className="break-keep text-sm font-semibold text-white/80 light:text-slate-600">{info.short}</span>
          <span className="text-xs text-white/50 light:text-slate-500">
            {mini === "climb" ? `${phaseDurationMs({ ...state, phase: "climb" }) / 1000}초 동안 각자 문제를 풀어요` : `${state.questions.length}문제`} · 곧 시작{remaining !== null ? ` ${remaining}` : ""}
          </span>
        </div>
      )}

      {/* 문제 */}
      {showQuestion && (
        <div className="relative flex flex-col gap-3">
          <QuestionCard key={`${state.miniIndex}-${state.qIndex}`} q={q} mini={mini} index={state.qIndex} total={state.questions.length} />
          {state.phase === "reveal" && <ShotBanner state={state} names={names} />}
          {state.phase === "question" && q.kind !== "ox" && !judging && <AnsweringStrip state={state} viewerSeat={viewerSeat} names={names} />}
          {q.kind === "ox" && (
            <OxArena
              state={state}
              viewerSeat={viewerSeat}
              names={names}
              colors={SEAT_COLORS}
              picked={picked}
              reveal={state.phase !== "question"}
              onMove={
                state.phase === "question" && (eligible || ghostMe)
                  ? (choice) => {
                      getQPlaySound().unlock();
                      getQPlaySound().play("pick");
                      setLocalPick({ stage: state.stage, choice });
                      onAction({ type: ghostMe ? "GHOST" : "ANSWER", seat: viewerSeat, q: state.qIndex, choice });
                    }
                  : null
              }
              ghostMe={ghostMe}
              locked={oxLocked}
              judging={judging}
              late={oxLate}
              scene={
                oxScene
                  ? (myPos) => (
                      <QPlayStage3D
                        state={state}
                        viewerSeat={viewerSeat}
                        names={names}
                        colors={SEAT_COLORS}
                        lowDetail={lowDetail}
                        ox={{ picked, myPos, reveal: state.phase !== "question", ghostMe }}
                      />
                    )
                  : null
              }
            />
          )}
          {q.kind === "choice" && (
            <ChoiceGrid
              state={state}
              names={names}
              picked={picked}
              reveal={state.phase !== "question"}
              disabled={state.phase !== "question" || !(eligible || ghostMe)}
              onPick={(i) => {
                if (i === picked) return;
                getQPlaySound().unlock();
                getQPlaySound().play("pick");
                setLocalPick({ stage: state.stage, choice: i });
                onAction({ type: ghostMe ? "GHOST" : "ANSWER", seat: viewerSeat, q: state.qIndex, choice: i });
              }}
            />
          )}
          {state.phase === "question" && q.kind === "chosung" && <ChosungInput state={state} viewerSeat={viewerSeat} onAction={onAction} />}
          {state.phase === "question" && q.kind === "chosung" && correctOrder(state).length > 0 && (
            <p className="text-center text-xs font-bold text-emerald-300 light:text-emerald-700">
              ✅ 정답자: {correctOrder(state).map((s, i) => `${i + 1}등 ${names[s]}`).join(" · ")}
            </p>
          )}
          {state.phase === "question" && !eligible && q.kind !== "ox" && (
            <p className="text-center text-sm font-bold text-white/60 light:text-slate-500">
              {ghostMe ? "👻 유령 예측 — 정답이라고 생각하는 보기를 골라 보세요 (점수엔 영향 없고, 끝나면 유령 예측왕 발표)" : "💀 탈락 — 남은 사람들의 대결을 구경해요"}
            </p>
          )}
          {state.phase === "reveal" && ghostMe && q.kind === "choice" && state.ghosts?.[viewerSeat] !== undefined && (
            <p role="status" className="text-center text-sm font-black text-violet-200 light:text-violet-700">
              {state.ghosts[viewerSeat] === q.answer ? "✨ 유령 예측 적중!" : "💨 유령 예측 빗나감"} · {state.ghostHits?.[viewerSeat] ?? 0}/{state.ghostTries?.[viewerSeat] ?? 0}
            </p>
          )}
          {state.phase === "question" && eligible && picked !== null && q.kind === "choice" && (
            <p className="text-center text-xs text-white/60 light:text-slate-500">
              {allAnswered(state) ? "모두 답했어요 — 곧 정답 공개!" : `답변 완료! 다른 사람을 기다리는 중 (${answeredSeats.size}/${eligibleSeats(state).length})`} · 공개 전엔 다른 보기를 눌러 바꿀 수 있어요(바꾸면 순서는 맨 뒤로)
            </p>
          )}
        </div>
      )}

      {state.phase === "aim" && <AimPanel state={state} viewerSeat={viewerSeat} names={names} onAction={onAction} />}
      {state.phase === "reveal" && <RevealPanel state={state} viewerSeat={viewerSeat} names={names} />}

      {state.phase === "climb" && (
        <>
          <ClimbPanel state={state} viewerSeat={viewerSeat} nowMs={nowMs} onAction={onAction} />
          <ClimbLadder state={state} viewerSeat={viewerSeat} names={names} />
        </>
      )}

      {state.phase === "miniEnd" && <MiniEndPanel state={state} viewerSeat={viewerSeat} names={names} isHost={isHost} onAction={onAction} />}
      {state.phase === "ended" && <FinalPanel state={state} viewerSeat={viewerSeat} names={names} onGameEnd={onGameEnd} />}

      {/* 점수판 */}
      {state.phase !== "ended" && (
        <div className={`${PANEL} grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4`}>
          {scoreboard.map((s) => {
            const out = survival && !state.alive[s] && state.phase !== "miniEnd";
            return (
              <div key={s} className={`flex min-w-0 items-center gap-1.5 text-xs ${out ? "opacity-45" : ""}`}>
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${connectedSeats.has(s) ? "" : "opacity-30"}`} style={{ background: SEAT_COLORS[s % SEAT_COLORS.length] }} />
                <span className={`min-w-0 flex-1 truncate ${s === viewerSeat ? "font-black text-amber-200 light:text-amber-700" : "text-white/80 light:text-slate-700"}`}>
                  {out && "💀"}
                  {names[s]}
                </span>
                {mini === "missile" && state.phase !== "intro" && state.phase !== "miniEnd" && <Hearts hp={shownHp(s)} />}
                {state.phase === "question" && answeredSeats.has(s) && <span title="답변 완료">✔️</span>}
                {state.phase === "reveal" && state.gained[s] > 0 && <span className="qplay-in font-black text-emerald-300 light:text-emerald-700">+{state.gained[s]}</span>}
                <span className="font-bold text-sky-200 tabular-nums light:text-sky-700">{state.scores[s] + (state.phase === "miniEnd" ? 0 : state.miniScores[s])}</span>
              </div>
            );
          })}
        </div>
      )}

      {rules && <RulebookModal onClose={() => setRules(false)} />}
    </div>
  );
}
