"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Frame3D, Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import Tooltip from "@/components/Tooltip";
import RulebookModal from "./RulebookModal";
import {
  MAX_TOLERANCE,
  configFor,
  placementAmount,
  other,
  plateTotal,
  type EngineAction,
  type MemoryFeastState,
  type Seat,
} from "./engine";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { getMemoryFeastSound, memoryFeastSoundCues } from "./memoryFeastSound";

const MemoryFeastTable3D = dynamic(() => import("./three/MemoryFeastTable3D"), { ssr: false, loading: () => <Loading3D label="연회 테이블 준비 중…" /> });

/**
 * Pure game UI + rules driver — the caller (`MemoryFeastGame`, which owns
 * the Supabase Realtime sync) fully controls `state`; this component only
 * ever emits intent via `onAction`/`onGameEnd`, same convention as every
 * other lockstep game here (see hanamikoji's `HanamikojiBoard.tsx`).
 */
export interface MemoryFeastBoardProps {
  state: MemoryFeastState;
  viewerRole: Seat;
  names: Record<Seat, string>;
  ids: Record<Seat, string>;
  opponentConnected: boolean;
  onAction: (action: EngineAction) => void;
  /** `null` = draw. */
  onGameEnd: (winnerId: string | null) => void;
}

const TABLE_PANEL =
  "relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-b from-[#1c1c1e] via-[#121214] to-[#050506] shadow-[0_0_60px_-20px_rgba(0,0,0,0.9)]";

function TableTexture() {
  return (
    <div
      className="pointer-events-none absolute inset-0 opacity-[0.05]"
      style={{ backgroundImage: "radial-gradient(#fff 1px, transparent 1px)", backgroundSize: "16px 16px" }}
    />
  );
}

function ScoreBar({ label, value, max, accent }: { label: string; value: number; max: number; accent: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="flex flex-1 flex-col gap-1">
      <div className="flex items-center justify-between text-[11px] text-white/60">
        <span>{label}</span>
        <span className="font-semibold text-white">{value}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: accent }} />
      </div>
    </div>
  );
}

/** One plate tile — its rendered face depends entirely on `viewerRole`'s own knowledge of it. */
function PlateTile({
  index,
  total,
  known,
  selfCount,
  selectable,
  selected,
  flashing,
  flashAmount,
  outOfPlay,
  onClick,
}: {
  index: number;
  total: number;
  known: boolean;
  selfCount: number;
  selectable: boolean;
  selected: boolean;
  flashing: boolean;
  flashAmount: number | null;
  /** Open phase only: a plate someone already claimed — it can't be picked. */
  outOfPlay: { ownerName: string; mine: boolean } | null;
  onClick: () => void;
}) {
  if (outOfPlay) {
    return (
      <Tooltip text={`접시 ${index + 1} · ${outOfPlay.ownerName}님이 가져감 (${total}개)`}>
        <div
          className={`relative flex aspect-square w-full flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed text-xs font-semibold ${
            outOfPlay.mine
              ? "border-emerald-400/30 bg-emerald-500/5 text-emerald-200/70"
              : "border-rose-400/30 bg-rose-500/5 text-rose-200/70"
          }`}
        >
          <span className="absolute left-1 top-1 text-[9px] text-white/20">{index + 1}</span>
          <span className="text-lg leading-none">{total}</span>
          <span className="max-w-full truncate px-1 text-[9px] font-normal">{outOfPlay.ownerName}</span>
        </div>
      </Tooltip>
    );
  }
  const tooltip = known
    ? `접시 ${index + 1} · 실제 총합 ${total}개`
    : selfCount > 0
      ? `접시 ${index + 1} · 내가 넣은 개수 ${selfCount}개 (+ 상대가 넣은 개수는 비공개)`
      : `접시 ${index + 1} · 아직 아무것도 모릅니다`;
  return (
    <Tooltip text={tooltip}>
      <button
        type="button"
        onClick={onClick}
        disabled={!selectable}
        className={`relative flex aspect-square w-full flex-col items-center justify-center gap-0.5 rounded-xl border-2 text-xs font-semibold transition ${
          selected
            ? "-translate-y-1 border-amber-300 bg-amber-400/20 text-amber-100 shadow-[0_0_0_3px_rgba(251,191,36,0.35)]"
            : known
              ? "border-emerald-400/50 bg-emerald-500/10 text-emerald-100"
              : selfCount > 0
                ? "border-sky-400/40 bg-sky-500/10 text-sky-100"
                : "border-white/10 bg-white/5 text-white/55"
        } ${selectable ? "cursor-pointer hover:border-white/40" : "cursor-default"}`}
      >
        <span className="absolute left-1 top-1 text-[9px] text-white/50">{index + 1}</span>
        {flashing ? (
          <span className="absolute inset-0 flex flex-col items-center justify-center rounded-xl bg-rose-500/90 text-white shadow-[0_0_16px_rgba(244,63,94,0.8)]">
            <span className="text-[9px]">상대가 넣음</span>
            <span className="text-lg font-bold">+{flashAmount}</span>
          </span>
        ) : known ? (
          <span className="text-lg">{total}</span>
        ) : selfCount > 0 ? (
          <span className="text-sm">
            {selfCount}
            <span className="text-white/50">+?</span>
          </span>
        ) : (
          <span className="text-lg text-white/40">?</span>
        )}
      </button>
    </Tooltip>
  );
}

export default function MemoryFeastBoard({
  state,
  viewerRole,
  names,
  ids,
  opponentConnected,
  onAction,
  onGameEnd,
}: MemoryFeastBoardProps) {
  const board3d = useBoardView("memory-feast-view");
  const lowDetail = useLowDetail();
  const [rulebookOpen, setRulebookOpen] = useState(false);
  const opponentRole = other(viewerRole);
  const cfg = configFor(state.difficulty, state.tokenMode);
  // Masquerade Banquet sound suite (memoryFeastSound.ts) — state-diff cues heard by both players.
  useSoundCues(state, getMemoryFeastSound, memoryFeastSoundCues);
  useSuiteBgm(getMemoryFeastSound, state.phase !== "match-end", state.phase === "open" ? 1 : 0);

  // --- Opponent placement flash: shown the instant a new flash targets me,
  // auto-hidden after the difficulty's flash duration. The "show" half is
  // derived during render (compare-and-setState, same pattern as the
  // selection-reset below and hanamikoji's `selectionForKey`) rather than in
  // an effect, so only the "hide after a delay" half — a genuine subscription
  // to the passage of time — needs an effect at all. ---
  const currentFlashSeq = state.lastFlash && state.lastFlash.seat !== viewerRole ? state.lastFlash.seq : null;
  const [visibleFlashSeq, setVisibleFlashSeq] = useState<number | null>(null);
  const [flashTrackedSeq, setFlashTrackedSeq] = useState<number | null>(null);
  if (currentFlashSeq !== null && currentFlashSeq !== flashTrackedSeq) {
    setFlashTrackedSeq(currentFlashSeq);
    setVisibleFlashSeq(currentFlashSeq);
  }
  useEffect(() => {
    if (visibleFlashSeq === null) return;
    const timer = window.setTimeout(() => setVisibleFlashSeq(null), cfg.flashDurationMs);
    return () => window.clearTimeout(timer);
  }, [visibleFlashSeq, cfg.flashDurationMs]);

  // --- Guess selection (open phase): reset whenever a new guess turn starts. ---
  const [selected, setSelected] = useState<number[]>([]);
  const [selectionForSeq, setSelectionForSeq] = useState(state.guessSeq);
  if (state.guessSeq !== selectionForSeq) {
    setSelectionForSeq(state.guessSeq);
    setSelected([]);
  }

  // --- Cosmetic per-turn countdown bar (open phase). Purely visual — the
  // authoritative timeout dispatch lives in MemoryFeastGame.tsx, keyed off
  // the same `guessSeq`, so both stay anchored to the same logical turn.
  // The reset-to-full-bar half is derived during render (same pattern as
  // above); the effect only ever ticks the countdown down inside its own
  // interval callback. ---
  const [remainingMs, setRemainingMs] = useState(cfg.timeLimitMs);
  const [countdownForSeq, setCountdownForSeq] = useState(state.guessSeq);
  if (state.phase === "open" && state.guessSeq !== countdownForSeq) {
    setCountdownForSeq(state.guessSeq);
    setRemainingMs(cfg.timeLimitMs);
  }
  useEffect(() => {
    if (state.phase !== "open") return;
    const start = Date.now();
    const limit = cfg.timeLimitMs;
    const interval = window.setInterval(() => {
      setRemainingMs(Math.max(0, limit - (Date.now() - start)));
    }, 250);
    return () => window.clearInterval(interval);
  }, [state.guessSeq, state.phase, cfg.timeLimitMs]);

  const tolerance = state.tolerance ?? 0;
  const myTurnToPlace = state.phase === "placement" && state.activePlacer === viewerRole;
  const myTurnToGuess = state.phase === "open" && state.activeGuesser === viewerRole;

  function togglePlateSelection(index: number) {
    if (!myTurnToGuess) return;
    setSelected((prev) => {
      if (prev.includes(index)) return prev.filter((i) => i !== index);
      if (prev.length >= 2) return prev;
      return [...prev, index];
    });
  }

  function confirmGuess() {
    if (selected.length !== 2) return;
    onAction({ type: "guess", plateA: selected[0], plateB: selected[1] });
  }

  const rulebookButton = (
    <button
      data-bar-dup="rules"
      onClick={() => setRulebookOpen(true)}
      className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/60 transition hover:border-white/30 hover:text-white"
    >
      📖 룰북
    </button>
  );

  const connectionBanner = !opponentConnected && (
    <div className="rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
      ⚠️ {names[opponentRole]}님의 연결이 끊겼습니다. 창을 닫지 말고 잠시 기다려주세요.
    </div>
  );

  const plateGridClass = useMemo(() => {
    const n = state.plates.length;
    const cols = n <= 12 ? "grid-cols-4" : n <= 16 ? "grid-cols-4 sm:grid-cols-4" : "grid-cols-5 sm:grid-cols-5";
    return `grid gap-2 ${cols}`;
  }, [state.plates.length]);

  if (state.phase === "match-end") {
    const { winner, score, penalties } = state;
    const iWon = winner === viewerRole;
    const scoreLine = `${names.p1} ${score.p1}점 : ${names.p2} ${score.p2}점`;
    const reason =
      state.endReason === "penalty" && winner
        ? `${names[other(winner)]}님의 매칭 실패 벌점이 임계치에 도달했습니다.`
        : !winner
          ? `한 끗 차이(±${MAX_TOLERANCE})까지 더 맞힐 쌍이 없고, 점수와 벌점까지 같아 무승부입니다.`
          : score.p1 === score.p2
            ? `점수가 같아 벌점이 더 적은 쪽이 이겼습니다 (벌점 ${penalties[winner]} : ${penalties[other(winner)]}).`
            : `한 끗 차이(±${MAX_TOLERANCE})까지 더 맞힐 접시 쌍이 남지 않아 점수로 결판났습니다.`;
    return (
      <div className={`${TABLE_PANEL} flex flex-col items-center gap-6 p-10 text-center`}>
        <TableTexture />
        <span className="relative z-10 text-5xl">{!winner ? "🤝" : iWon ? "🏆" : "🍽️"}</span>
        <h2 className="relative z-10 text-2xl font-bold text-white">
          {winner ? `${names[winner]}님 승리!` : "무승부!"}
        </h2>
        <p className="relative z-10 text-base font-semibold text-amber-200">{scoreLine}</p>
        <p className="relative z-10 text-sm text-white/60">{reason}</p>
        <button
          onClick={() => onGameEnd(winner ? ids[winner] : null)}
          className="relative z-10 rounded-full bg-emerald-500 px-8 py-3 font-medium text-white transition hover:bg-emerald-400"
        >
          결과 확정하고 계속하기
        </button>
      </div>
    );
  }

  const scoreMax = Math.max(state.score.p1, state.score.p2, 1);

  return (
    <div onPointerDownCapture={() => getMemoryFeastSound().unlock()} className={`${TABLE_PANEL} flex flex-col gap-4 p-3 sm:p-4`}>
      <TableTexture />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex items-center justify-between text-xs text-white/50">
          <span>
            {state.phase === "placement"
              ? `배치 ${state.round}/${cfg.totalRounds}라운드`
              : tolerance > 0
                ? `오픈 · 한 끗 차이 ±${tolerance} 단계`
                : "오픈(맞히기) 단계"}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <ViewToggle board={board3d} />
            <SuiteSoundHud suite={getMemoryFeastSound} icon="🍽️" label="Masquerade Banquet" preview="match" />
            {rulebookButton}
          </div>
        </div>

        {connectionBanner}

        {state.phase === "open" && tolerance > 0 && (
          <div
            key={tolerance}
            className="rounded-xl border border-amber-300/40 bg-amber-400/10 px-3 py-2 text-center text-xs text-amber-100"
          >
            🔔 <span className="font-bold">한 끗 차이 ±{tolerance} 단계</span> — 이제 총합이 {tolerance}까지 달라도 짝으로
            인정돼요. 단계가 바뀔 땐 점수가 뒤진 쪽부터 맞혀요.
          </div>
        )}

        <div className="flex gap-3">
          <ScoreBar label={`${names.p1} 점수`} value={state.score.p1} max={scoreMax} accent="#f43f5e" />
          <ScoreBar label={`${names.p2} 점수`} value={state.score.p2} max={scoreMax} accent="#38bdf8" />
        </div>
        <div className="flex justify-center gap-4 text-[11px] text-white/50">
          <span>{names.p1} 벌점 {state.penalties.p1}/{cfg.penaltyLossThreshold}</span>
          <span>{names.p2} 벌점 {state.penalties.p2}/{cfg.penaltyLossThreshold}</span>
        </div>

        {state.phase === "open" && (
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-amber-400 transition-[width] duration-200 ease-linear"
              style={{ width: `${(remainingMs / cfg.timeLimitMs) * 100}%` }}
            />
          </div>
        )}

        {board3d.view === "3d" ? (
          <Frame3D hint={myTurnToPlace ? "토큰을 올릴 접시를 눌러요 · 드래그로 둘러보기" : myTurnToGuess ? "접시 2개를 눌러 고르세요 · 드래그로 둘러보기" : "덮개 아래엔 내가 넣은 금화만 보여요"}>
            <MemoryFeastTable3D
              viewerSeat={viewerRole === "p1" ? 0 : 1}
              names={[names.p1, names.p2]}
              plates={state.plates.map((plate) => ({
                known: plate.revealedTo[viewerRole],
                total: plateTotal(plate),
                mine: viewerRole === "p1" ? plate.p1Count : plate.p2Count,
                claimedBy: state.phase === "open" && plate.claimedBy ? (plate.claimedBy === "p1" ? 0 : 1) : null,
              }))}
              selectable={myTurnToPlace || myTurnToGuess}
              selected={selected}
              flash={
                visibleFlashSeq !== null && state.lastFlash?.seq === visibleFlashSeq
                  ? { plate: state.lastFlash.plateIndex, amount: state.lastFlash.amount, key: visibleFlashSeq }
                  : null
              }
              activeSeat={state.phase === "placement" ? (state.activePlacer === "p1" ? 0 : state.activePlacer === "p2" ? 1 : null) : state.activeGuesser === "p1" ? 0 : state.activeGuesser === "p2" ? 1 : null}
              scores={[state.score.p1, state.score.p2]}
              penalties={[state.penalties.p1, state.penalties.p2]}
              onPlate={(i) => (myTurnToPlace ? onAction({ type: "place", plateIndex: i }) : togglePlateSelection(i))}
              lowDetail={lowDetail}
            />
          </Frame3D>
        ) : (
        <div className={plateGridClass}>
          {state.plates.map((plate, i) => {
            const known = plate.revealedTo[viewerRole];
            const selfCount = viewerRole === "p1" ? plate.p1Count : plate.p2Count;
            const flashing =
              visibleFlashSeq !== null && state.lastFlash?.seq === visibleFlashSeq && state.lastFlash?.plateIndex === i;
            // Empty plates are NOT marked: that leaked where the opponent had (not) placed.
            const outOfPlay =
              state.phase === "open" && plate.claimedBy
                ? { ownerName: names[plate.claimedBy], mine: plate.claimedBy === viewerRole }
                : null;
            return (
              <PlateTile
                key={i}
                index={i}
                total={plateTotal(plate)}
                known={known}
                selfCount={selfCount}
                selectable={myTurnToPlace || myTurnToGuess}
                selected={selected.includes(i)}
                flashing={flashing}
                flashAmount={state.lastFlash?.amount ?? null}
                outOfPlay={outOfPlay}
                onClick={() => (myTurnToPlace ? onAction({ type: "place", plateIndex: i }) : togglePlateSelection(i))}
              />
            );
          })}
        </div>
        )}

        <div className="rounded-2xl border border-white/10 bg-black/30 p-4 text-center">
          {state.phase === "placement" ? (
            myTurnToPlace ? (
              <p className="text-sm text-white/70">
                내 차례예요 — 이번 라운드 토큰 <span className="font-bold text-amber-300">{placementAmount(state.tokenMode, state.round)}개</span>를
                올릴 접시를 골라주세요.
              </p>
            ) : (
              <p className="text-sm text-white/50">{names[state.activePlacer!]}님이 배치 중입니다...</p>
            )
          ) : myTurnToGuess ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-sm text-white/70">
                접시 2개를 골라 맞혀보세요{tolerance > 0 ? ` (총합 차이 ±${tolerance}까지 인정)` : ""} ({selected.length}/2 선택됨)
              </p>
              <button
                disabled={selected.length !== 2}
                onClick={confirmGuess}
                className="w-full max-w-xs rounded-xl bg-emerald-500 py-2.5 font-medium text-white transition disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/30"
              >
                매칭 시도
              </button>
            </div>
          ) : (
            <p className="text-sm text-white/50">{names[state.activeGuesser!]}님이 맞히는 중입니다...</p>
          )}
        </div>
      </div>

      {rulebookOpen && <RulebookModal onClose={() => setRulebookOpen(false)} />}
    </div>
  );
}
