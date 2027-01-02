"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Avatar from "@/components/common/Avatar";
import { Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import { getSoundEngine } from "@/lib/audio/soundEngine";
import CombinationBadge from "./CombinationBadge";
import {
  declarableHands,
  HAND_CATEGORY_LABEL,
  otherSeat,
  raiseRange,
  SUIT_EMOJI,
  type EngineAction,
  type HandCategory,
  type LoveWinsAllState,
  type Seat,
  type Suit,
} from "./engine";
import RevealOverlay, { ChipPot, CheckBadge, DeclareBubble, RaiseBanner, type ActionCalloutEvent } from "./LoveWinsAllEffects";
import RulebookModal from "./RulebookModal";
import { useCountdown } from "./useCountdown";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { getLoveWinsAllBgm } from "./loveWinsAllBgm";

// three.js only loads when the 3D salon is shown (🖼️ 2D otherwise / without WebGL).
const LoveWinsTable3D = dynamic(() => import("./three/LoveWinsTable3D"), { ssr: false, loading: () => <Loading3D /> });

/** Request's "판정 연출 최소 3초 유지" — same length used for both the ordinary tie's next-round countdown and the final KO reveal (see `LoveWinsAllGame.tsx`'s matching host `setTimeout`). */
export const REVEAL_SECONDS = 3;

/**
 * Controlled component (ARCHITECTURE.md §2) — reads `state` only via props,
 * translates every tap into an `EngineAction` via `onAction`. Knows nothing
 * about the network/betting layer; `LoveWinsAllGame.tsx` is the only place
 * that broadcasts actions or reports `onGameEnd` to the betting system.
 */
export interface LoveWinsAllBoardProps {
  state: LoveWinsAllState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  opponentConnected: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: (winnerSeat: Seat | null) => void;
}

function Card({ suit, size = "md", dim }: { suit: Suit; size?: "sm" | "md" | "lg"; dim?: boolean }) {
  const dims = size === "lg" ? "h-14 w-11 text-2xl" : size === "sm" ? "h-8 w-6 text-sm" : "h-11 w-9 text-lg";
  return (
    <span
      className={`flex flex-col items-center justify-center rounded-lg border ${dims} ${
        dim ? "border-white/10 light:border-slate-200 bg-white/5 light:bg-slate-900/5 opacity-40" : "border-pink-300/30 bg-black/50 light:bg-white/90 light:shadow-sm"
      }`}
    >
      {SUIT_EMOJI[suit]}
    </span>
  );
}

/** Request's "카드 탭 시 네온 핑크/바이올렛 궤적 파티클" — a small ring of dots radiating from a just-selected declare card. Keyed by a per-tap nonce (see `DeclareControls`) so it replays on every tap, even re-tapping the already-selected card. */
const CARD_SELECT_PARTICLE_COUNT = 6;
const CARD_SELECT_PARTICLES = Array.from({ length: CARD_SELECT_PARTICLE_COUNT });

function CardSelectParticles() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
      {CARD_SELECT_PARTICLES.map((_, i) => (
        <span
          key={i}
          className="absolute h-1.5 w-1.5 rounded-full"
          style={
            {
              background: i % 2 === 0 ? "#f472b6" : "#a78bfa",
              "--angle": `${(360 / CARD_SELECT_PARTICLE_COUNT) * i}deg`,
              animation: "lwa-card-select-particle 0.5s ease-out both",
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

function HiddenCard({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dims = size === "lg" ? "h-14 w-11 text-xl" : size === "sm" ? "h-8 w-6 text-xs" : "h-11 w-9 text-base";
  return <span className={`flex flex-col items-center justify-center rounded-lg border border-white/10 light:border-slate-200 bg-gradient-to-br from-pink-950 to-black ${dims}`}>🂠</span>;
}

function PlayerHeader({
  name,
  isViewer,
  chips,
  connected,
  pending,
  badge,
}: {
  name: string;
  isViewer: boolean;
  chips: number;
  connected: boolean;
  pending: boolean;
  /** Request's "상대 선언/체크... 슬롯에 대형 포커싱 연출" — a transient `CheckBadge`/`DeclareBubble` overlaid on this seat's own slot, decided by `useActionCallout` below. */
  badge?: ReactNode;
}) {
  return (
    <div
      className={`relative flex flex-1 flex-col items-center gap-1 rounded-2xl border p-2.5 transition ${
        pending ? "border-pink-400/70 bg-pink-500/10 shadow-[0_0_20px_-4px_rgba(244,114,182,0.6)]" : "border-white/10 light:border-slate-200 bg-white/[0.03]"
      }`}
    >
      {badge}
      <div className="relative">
        <Avatar size={36} className={isViewer ? "ring-2 ring-emerald-400/70" : "ring-2 ring-white/10"} />
        {!connected && (
          <span className="absolute -right-1 -bottom-1 text-xs" title="연결 끊김">
            📡
          </span>
        )}
      </div>
      <span className="max-w-[96px] truncate text-xs font-semibold text-white/90 light:text-slate-800">
        {name}
        {isViewer && <span className="text-emerald-300"> (나)</span>}
      </span>
      <span className="text-sm font-bold text-amber-200">🪙 {chips}</span>
    </div>
  );
}

/** Request's "베팅 컨트롤러 퀵 증액 버튼 (+3, +5, +10)" — nudges the raise slider, clamped to the legal range; the existing 올인 button already covers the requested MAX/ALL-IN slot. */
const QUICK_RAISE_INCREMENTS = [3, 5, 10];

function BettingControls({ state, viewerSeat, onAction }: { state: LoveWinsAllState; viewerSeat: Seat; onAction: (a: EngineAction) => void }) {
  const toCall = state.currentBet - state.betsThisStreet[viewerSeat];
  const range = raiseRange(state, viewerSeat);
  const [raiseAmount, setRaiseAmount] = useState<number>(range?.min ?? 0);
  const clampedRaise = range ? Math.min(Math.max(raiseAmount, range.min), range.max) : 0;
  function bumpRaise(delta: number) {
    if (!range) return;
    setRaiseAmount((prev) => Math.min(range.max, Math.max(range.min, prev + delta)));
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-pink-400/30 bg-black/40 light:bg-white/85 light:shadow-sm p-4">
      <p className="text-center text-xs text-white/60 light:text-slate-600">
        {toCall > 0 ? `상대 베팅 ${state.currentBet} — 콜하려면 ${toCall}칩 필요` : "베팅할 차례입니다 (체크 가능)"}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onAction({ type: "fold" })}
          className="flex-1 rounded-xl border border-rose-400/40 bg-rose-500/10 py-3 text-sm font-bold text-rose-200 transition hover:bg-rose-500/20 active:scale-95"
        >
          폴드
        </button>
        <button
          type="button"
          onClick={() => onAction({ type: "call" })}
          className="flex-1 rounded-xl border border-emerald-400/40 bg-emerald-500/10 py-3 text-sm font-bold text-emerald-200 transition hover:bg-emerald-500/20 active:scale-95"
        >
          {toCall > 0 ? `콜 (${toCall})` : "체크"}
        </button>
      </div>
      {range && (
        <div className="flex flex-col gap-2 rounded-xl border border-white/10 light:border-slate-200 bg-white/[0.03] p-3">
          <div className="flex items-center justify-between text-xs text-white/60 light:text-slate-600">
            <span>레이즈 (노리밋)</span>
            <span className="font-bold text-white/90 light:text-slate-800">{clampedRaise}</span>
          </div>
          <input
            type="range"
            min={range.min}
            max={range.max}
            value={clampedRaise}
            onChange={(e) => setRaiseAmount(Number(e.target.value))}
            className="w-full accent-pink-500"
          />
          <div className="flex flex-wrap gap-1.5">
            {QUICK_RAISE_INCREMENTS.map((inc) => (
              <button
                key={inc}
                type="button"
                onClick={() => bumpRaise(inc)}
                className="rounded-lg border border-pink-400/30 bg-pink-500/10 px-2.5 py-1 text-[11px] font-semibold text-pink-100 transition hover:bg-pink-500/20 active:scale-95"
              >
                +{inc}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onAction({ type: "raise", amount: clampedRaise })}
              className="flex-1 rounded-xl bg-gradient-to-r from-pink-500 to-rose-600 py-2.5 text-sm font-semibold text-black transition hover:brightness-110 active:scale-95"
            >
              레이즈 {clampedRaise}
            </button>
            <button
              type="button"
              onClick={() => onAction({ type: "raise", amount: range.max })}
              className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2.5 text-xs font-bold text-amber-200 transition hover:bg-amber-500/20 active:scale-95"
            >
              올인
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function DeclareControls({
  state,
  viewerSeat,
  onAction,
}: {
  state: LoveWinsAllState;
  viewerSeat: Seat;
  onAction: (a: EngineAction) => void;
}) {
  const hand = state.hands[viewerSeat];
  const [cardIndex, setCardIndex] = useState(0);
  const [declaredHand, setDeclaredHand] = useState<HandCategory | null>(null);
  const [selectNonce, setSelectNonce] = useState(0);
  const labels = useMemo(() => declarableHands(state.variant), [state.variant]);

  function selectCard(i: number) {
    const engine = getSoundEngine();
    engine.unlock();
    engine.playLwaCardSnap();
    setSelectNonce((n) => n + 1); // forces the snap/particle animations below to replay even on a re-tap of the already-selected card
    setCardIndex(i);
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-pink-400/30 bg-black/40 light:bg-white/85 light:shadow-sm p-4">
      <p className="text-center text-xs text-white/60 light:text-slate-600">공개할 카드 1장을 고르고, 자신의 족보를 선언하세요 (거짓 선언 가능)</p>
      <div className="flex justify-center gap-2">
        {hand.map((suit, i) => (
          <button
            key={i}
            type="button"
            onClick={() => selectCard(i)}
            className={`relative rounded-lg transition ${i === cardIndex ? "ring-2 ring-pink-400" : "opacity-70"}`}
          >
            <span
              key={`card-${i === cardIndex ? selectNonce : "idle"}`}
              className="block"
              style={i === cardIndex ? { animation: "lwa-card-snap 0.35s cubic-bezier(0.34,1.56,0.64,1) both" } : undefined}
            >
              <Card suit={suit} size="lg" />
            </span>
            {i === cardIndex && <CardSelectParticles key={`particles-${selectNonce}`} />}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-1.5">
        {labels.map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => setDeclaredHand(h)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
              declaredHand === h ? "border-pink-400 bg-pink-500/20 text-pink-100" : "border-white/15 light:border-slate-200 text-white/60 light:text-slate-600 hover:border-white/30"
            }`}
          >
            {HAND_CATEGORY_LABEL[h]}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={declaredHand === null}
        onClick={() => declaredHand && onAction({ type: "declare", seat: viewerSeat, cardIndex, declaredHand })}
        className="rounded-xl bg-gradient-to-r from-pink-500 to-rose-600 py-3 text-sm font-semibold text-black transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
      >
        선언 확정
      </button>
    </div>
  );
}

/**
 * Request's "상대 선언/체크/레이즈 대형 포커싱 연출" — diffs consecutive
 * `state` snapshots to figure out *which* action just landed and who took
 * it, since a networked opponent's move only ever reaches this component as
 * a new replicated `state` (never as the raw `EngineAction` itself — see
 * `LoveWinsAllGame.tsx`'s module doc on the lockstep broadcast model).
 * `LoveWinsAllEffects.tsx`'s callout components own the actual visuals/SFX;
 * this hook only ever decides *when* to mount one of them.
 */
function useActionCallout(state: LoveWinsAllState): ActionCalloutEvent | null {
  const prevRef = useRef(state);
  const nonceRef = useRef(0);
  const [callout, setCallout] = useState<ActionCalloutEvent | null>(null);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = state;
    if (prev === state || prev.round !== state.round) return;

    // §4 declare — whichever seat's `declaredHand` just went from unset to set.
    for (const seat of ["p1", "p2"] as const) {
      if (prev.declaredHand[seat] === undefined && state.declaredHand[seat] !== undefined) {
        nonceRef.current += 1;
        setCallout({ type: "declare", seat, nonce: nonceRef.current });
        return;
      }
    }

    // Betting-street actions — only meaningful transitioning out of an actual betting phase.
    if (prev.phase !== "bet1" && prev.phase !== "bet2") return;
    const actor = prev.actingSeat;
    if (!actor) return;
    const actorBetDelta = state.betsThisStreet[actor] - prev.betsThisStreet[actor];

    if (state.currentBet > prev.currentBet && actorBetDelta > 0) {
      nonceRef.current += 1;
      setCallout({ type: "raise", seat: actor, nonce: nonceRef.current });
      return;
    }
    if (actorBetDelta === 0 && state.currentBet === prev.currentBet) {
      // A check leaves both fields untouched — but so does a fold, so exclude that landing explicitly.
      const isFold = state.phase === "showdown" && state.lastRoundResult?.roundNumber === state.round && state.lastRoundResult?.outcome === "fold";
      if (!isFold) {
        nonceRef.current += 1;
        setCallout({ type: "check", seat: actor, nonce: nonceRef.current });
      }
    }
  }, [state]);

  useEffect(() => {
    if (!callout) return;
    const t = setTimeout(() => setCallout(null), 1300);
    return () => clearTimeout(t);
  }, [callout]);

  return callout;
}

export default function LoveWinsAllBoard({ state, viewerSeat, names, opponentConnected, onAction, onGameEnd }: LoveWinsAllBoardProps) {
  // Heartbreak Showdown BGM (loveWinsAllBgm.ts) — procedural; this game keeps its own SFX in the shared soundEngine.
  useSuiteBgm(getLoveWinsAllBgm, state.phase !== "gameOver", state.phase === "bet2" || state.phase === "showdown" ? 1 : 0);
  const opponentSeat = otherSeat(viewerSeat);
  const board3d = useBoardView("love-wins-all-view");
  const lowDetail = useLowDetail();
  const is3D = board3d.view === "3d";
  const { timeLeft } = useCountdown(REVEAL_SECONDS, `${state.round}:${state.lastRoundResult?.roundNumber ?? 0}`, state.phase === "showdown" || state.phase === "gameOver");
  const [rulebookOpen, setRulebookOpen] = useState(false);
  const callout = useActionCallout(state);

  const isBetting = state.phase === "bet1" || state.phase === "bet2";
  const myTurn = isBetting && state.actingSeat === viewerSeat;
  const iHaveDeclared = state.declaredHand[viewerSeat] !== undefined;
  const opponentDeclared = state.declaredHand[opponentSeat];
  const opponentRevealedIdx = state.revealedIndex[opponentSeat];

  // Pieces shared by the 2D board and the 3D frame's bottom strip.
  const myCards = (
    <div className="flex flex-col items-center gap-1.5">
      <CombinationBadge hand={state.hands[viewerSeat]} community={state.community} variant={state.variant} />
      <span className="text-[10px] tracking-wide text-white/55 light:text-slate-500 uppercase">내 카드</span>
      <div className="flex gap-2">
        {state.hands[viewerSeat].map((suit, i) => (
          <Card key={i} suit={suit} size="lg" dim={state.revealedIndex[viewerSeat] !== undefined && state.revealedIndex[viewerSeat] !== i} />
        ))}
      </div>
    </div>
  );
  const actionControls = (
    <>
      {isBetting &&
        (myTurn ? (
          <BettingControls state={state} viewerSeat={viewerSeat} onAction={onAction} />
        ) : (
          <p className="text-center text-sm text-white/50 light:text-slate-500">⏳ {names[opponentSeat]}님의 베팅을 기다리는 중...</p>
        ))}

      {state.phase === "declare" &&
        (iHaveDeclared ? (
          <p className="text-center text-sm text-white/50 light:text-slate-500">🔒 선언 완료 — 상대방을 기다리는 중...</p>
        ) : (
          <DeclareControls state={state} viewerSeat={viewerSeat} onAction={onAction} />
        ))}
    </>
  );

  return (
    <div
      className="flex flex-col gap-4 rounded-2xl border border-pink-500/20 p-4 sm:p-6"
      style={{ background: "radial-gradient(ellipse at top, #1a0510 0%, #05030a 60%, #000 100%)" }}
    >
      <MyTurnOverlay isMyTurn={myTurn} />
      <div className="flex items-center justify-between text-xs text-white/55 light:text-slate-500">
        <span>ROUND {state.round}</span>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-pink-400/30 px-2 py-0.5 text-pink-200">
            {state.variant === "base" ? "러브 윈즈 올" : "러브 윈즈 올 2"}
          </span>
          <ViewToggle board={board3d} />
          <SuiteSoundHud suite={getLoveWinsAllBgm} icon="💘" label="Heartbreak Showdown" preview="preview" showSfx={false} />
          <button
            data-bar-dup="rules"
            type="button"
            onClick={() => setRulebookOpen(true)}
            className="rounded-full border border-white/15 light:border-slate-200 px-2 py-0.5 text-white/60 light:text-slate-600 transition hover:border-white/30 hover:text-white"
          >
            📖 룰북
          </button>
        </div>
      </div>

      {callout?.type === "raise" && <RaiseBanner key={callout.nonce} name={names[callout.seat]} />}

      <div className="flex items-stretch gap-3">
        <PlayerHeader
          name={names[viewerSeat]}
          isViewer
          chips={state.chips[viewerSeat]}
          connected
          pending={myTurn}
          badge={
            callout?.seat === viewerSeat && callout.type !== "raise"
              ? callout.type === "check"
                ? <CheckBadge key={callout.nonce} />
                : <DeclareBubble key={callout.nonce} />
              : undefined
          }
        />
        <div className="flex flex-col items-center justify-center gap-2 px-1">
          <ChipPot pot={state.pot} />
          {state.community && (
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-[10px] text-white/55 light:text-slate-500">공용 카드</span>
              <Card suit={state.community} size="sm" />
            </div>
          )}
        </div>
        <PlayerHeader
          name={names[opponentSeat]}
          isViewer={false}
          chips={state.chips[opponentSeat]}
          connected={opponentConnected}
          pending={isBetting && state.actingSeat === opponentSeat}
          badge={
            callout?.seat === opponentSeat && callout.type !== "raise"
              ? callout.type === "check"
                ? <CheckBadge key={callout.nonce} />
                : <DeclareBubble key={callout.nonce} />
              : undefined
          }
        />
      </div>

      {is3D && (
        // Table on top, my cards + bet / declare controls in the bottom strip
        // of the same frame (as 5 오이) — no 2D opponent row or hand below.
        <div className="relative h-[620px] w-full overflow-hidden rounded-2xl border border-black/50 sm:h-[680px] lg:h-[720px]" style={{ background: "#0d0309" }}>
          <div className="absolute inset-x-0 top-0 bottom-[300px] sm:bottom-[320px]">
            <LoveWinsTable3D
              viewerSeat={viewerSeat === "p1" ? 0 : 1}
              seats={(["p1", "p2"] as const).map((seat, i) => {
                const res = state.phase === "showdown" || state.phase === "gameOver" ? state.lastRoundResult : null;
                const hand = res?.hands?.[seat] ?? state.hands[seat];
                const revealed = state.revealedIndex[seat];
                const declared = res?.declaredHand[seat] ?? state.declaredHand[seat];
                return {
                  seat: i,
                  name: names[seat],
                  chips: state.chips[seat],
                  cards: hand.map((suit, k) => (seat === viewerSeat || res?.hands || revealed === k ? suit : null)),
                  declared: declared ? HAND_CATEGORY_LABEL[declared] : null,
                  bet: state.betsThisStreet[seat],
                  away: seat !== viewerSeat && !opponentConnected,
                };
              })}
              phase={state.phase}
              acting={state.actingSeat === null ? null : state.actingSeat === "p1" ? 0 : 1}
              pot={state.pot}
              community={state.community}
              winner={state.lastRoundResult?.winnerSeat ? (state.lastRoundResult.winnerSeat === "p1" ? 0 : 1) : null}
              folder={state.lastRoundResult?.folderSeat ? (state.lastRoundResult.folderSeat === "p1" ? 0 : 1) : null}
              round={state.round}
              overview={state.phase === "showdown"}
              lowDetail={lowDetail}
            />
            <span className="pointer-events-none absolute top-2 left-1/2 max-w-[92%] -translate-x-1/2 truncate rounded-full bg-black/55 px-3 py-1 text-[11px] whitespace-nowrap text-white/75">
              {opponentDeclared ? `${names[opponentSeat]}: “${HAND_CATEGORY_LABEL[opponentDeclared]}” 선언` : "상대 카드는 선언한 1장만 보여요 · 드래그로 둘러보기"}
            </span>
          </div>
          <section
            className="absolute inset-x-0 bottom-0 flex h-[300px] flex-col overflow-y-auto px-3 pt-6 pb-3 sm:h-[320px]"
            style={{ background: "linear-gradient(180deg,rgba(13,3,9,0) 0%,rgba(13,3,9,0.9) 10%,rgba(13,3,9,0.98) 100%)" }}
          >
            {/* mt-auto (not justify-end) so a tall raise panel still scrolls from its top */}
            <div className="mt-auto flex flex-col gap-2">
              {!(state.phase === "declare" && !iHaveDeclared) && myCards}
              {actionControls}
            </div>
          </section>
        </div>
      )}

      {/* Opponent's hand — face-down until their §4 reveal, then that one slot flips to its true suit. Never shows the other two slots' true suits before showdown, matching the online trust model's UI-side info hiding. */}
      {!is3D && (isBetting || state.phase === "declare") ? (
        <div className="flex flex-col items-center gap-1.5">
          <span className="text-[10px] tracking-wide text-white/55 light:text-slate-500 uppercase">{names[opponentSeat]}의 카드</span>
          <div className="flex items-center gap-2">
            {state.hands[opponentSeat].map((suit, i) =>
              opponentRevealedIdx === i ? <Card key={i} suit={suit} size="sm" /> : <HiddenCard key={i} size="sm" />,
            )}
          </div>
          {opponentDeclared && <span className="text-xs text-white/60 light:text-slate-600">“{HAND_CATEGORY_LABEL[opponentDeclared]}” 라고 선언했습니다</span>}
        </div>
      ) : null}

      {!is3D && myCards}

      {!is3D && actionControls}

      {(state.phase === "showdown" || state.phase === "gameOver") && state.lastRoundResult && (
        <RevealOverlay
          result={state.lastRoundResult}
          isGameOver={state.phase === "gameOver"}
          names={names}
          viewerSeat={viewerSeat}
          timeLeft={timeLeft}
          secondsTotal={REVEAL_SECONDS}
          onSkip={() => {
            if (state.phase === "gameOver") onGameEnd(state.winner);
            else onAction({ type: "continue", seed: Math.floor(Math.random() * 1_000_000_000) });
          }}
        />
      )}

      {rulebookOpen && <RulebookModal variant={state.variant} onClose={() => setRulebookOpen(false)} />}
    </div>
  );
}
