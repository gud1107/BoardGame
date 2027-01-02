"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import Avatar from "@/components/common/Avatar";
import { detectAuctionEvent, FlyingToken, type AnimEvent } from "./AuctionEffects";
import RulebookModal from "./RulebookModal";
import {
  CARD_MAX,
  CARD_MIN,
  computeGroups,
  computeRankings,
  REMOVE_COUNT,
  type EngineAction,
  type NoThanksState,
  type ScoreGroup,
  type SeatIndex,
} from "./engine";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";

// three.js only loads when the 3D table is shown (🖼️ 2D otherwise / without WebGL).
const NoThanksTable3D = dynamic(() => import("./three/NoThanksTable3D"), { ssr: false, loading: () => <Loading3D /> });
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { getNoThanksSound, noThanksSoundCues } from "./noThanksSound";
import { callAs } from "@/lib/audio/seatVoice";

const REVEAL_CHIPS_STORAGE_KEY = "no-thanks-reveal-opponent-chips";

/**
 * Pure game UI + rules driver — mirrors AvalonBoard/BangBoard/GridPokerBoard's
 * contract: state is fully controlled by the caller (NoThanksGame, which owns
 * the Supabase Realtime sync); this component only ever emits intent via
 * `onAction`, never mutates state itself. Every client holds the FULL state
 * (every seat's private chip count) in memory — this component only ever
 * *renders* the viewer's own chip count as a number and every other seat's
 * as "?". Acquired cards are NOT secret in No Thanks (the rulebook requires
 * them face-up in front of their owner), so those are always shown for real.
 * See engine.ts and README for the accepted trust trade-off.
 */
export interface NoThanksBoardProps {
  state: NoThanksState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
}

// A felt-green "auction table" panel — distinct from the other games' navy /
// wood / purple boards, fitting No Thanks's casino-chip theme.
const TABLE_PANEL =
  "relative overflow-hidden rounded-3xl border border-black/50 bg-gradient-to-b from-[#123326] via-[#0d251c] to-[#071310] shadow-[0_0_60px_-20px_rgba(0,0,0,0.9)] light:border-slate-200 light:from-white light:via-emerald-50/40 light:to-white light:shadow-md";

function TableTexture() {
  return (
    <div
      className="pointer-events-none absolute inset-0 opacity-[0.05]"
      style={{
        backgroundImage:
          "repeating-linear-gradient(45deg, rgba(255,255,255,0.15) 0px, rgba(255,255,255,0.15) 1px, transparent 1px, transparent 10px)",
      }}
    />
  );
}

/** One consecutive run rendered as a single fused pill — only the smallest (leftmost) number counts, the rest are visually "cancelled". */
function CardGroupBadge({ group, size = "sm" }: { group: ScoreGroup; size?: "sm" | "lg" }) {
  const cell = size === "lg" ? "h-11 w-11 text-sm" : "h-8 w-8 text-xs";
  return (
    <div className="flex overflow-hidden rounded-lg border border-emerald-400/40 bg-black/30 shadow-sm light:bg-white light:shadow-sm">
      {group.cards.map((card, i) => (
        <div
          key={card}
          className={`flex items-center justify-center font-bold ${cell} ${
            i === 0
              ? "bg-emerald-500/30 text-emerald-100 light:text-emerald-800"
              : "bg-white/5 text-white/50 line-through decoration-white/25 light:bg-slate-100 light:text-slate-400 light:decoration-slate-300"
          } ${i > 0 ? "border-l border-dashed border-white/10 light:border-slate-200" : ""}`}
          title={i === 0 ? `${card}점 벌점` : `${card} — 연속이라 상쇄됨`}
        >
          {card}
        </div>
      ))}
    </div>
  );
}

// Largest possible `cardsRemaining` value, i.e. right after `startGame`
// (24 cards enter play once the 9 removed cards are set aside, one of which
// is immediately flipped as the first auction card) — used only to scale the
// deck-stack visual below, not part of any rules calculation.
const MAX_CARDS_IN_PLAY = CARD_MAX - CARD_MIN + 1 - REMOVE_COUNT;

/**
 * The face-down draw pile sitting next to the flipped auction card. Purely
 * decorative (the real numbers live in `NoThanksState.deck`/`currentCard`),
 * but built to visibly thin out as `count` drops — a handful of stacked
 * layers fanned by a small offset, capped low so it never grows unwieldy,
 * collapsing to an empty dashed slot once the deck is exhausted.
 */
function DeckStack({ count }: { count: number }) {
  if (count <= 0) {
    return (
      <div className="flex h-28 w-16 items-center justify-center rounded-2xl border-2 border-dashed border-white/15 text-[10px] text-white/40 sm:h-36 sm:w-20 light:border-slate-300 light:text-slate-400">
        빈 덱
      </div>
    );
  }

  const ratio = Math.min(1, count / MAX_CARDS_IN_PLAY);
  const layers = Math.max(1, Math.round(ratio * 5)); // 1-5 fanned layers

  return (
    <div className="relative h-28 w-16 sm:h-36 sm:w-20">
      {Array.from({ length: layers }, (_, i) => {
        const depth = layers - 1 - i; // 0 = frontmost layer (top of the pile)
        return (
          <div
            key={i}
            aria-hidden
            className="absolute inset-0 rounded-2xl border-2 border-white/20 bg-gradient-to-br from-slate-600 to-slate-800 light:border-slate-300"
            style={{
              transform: `translate(${-depth * 2.5}px, ${-depth * 2.5}px)`,
              zIndex: i,
              boxShadow: depth === 0 ? "0 4px 10px rgba(0,0,0,0.5)" : undefined,
            }}
          />
        );
      })}
      <div className="absolute inset-0 z-10 flex items-center justify-center">
        <div className="h-6 w-6 rotate-45 rounded-sm border-2 border-white/15 sm:h-8 sm:w-8" />
      </div>
      <div
        title="아직 뒤집히지 않은 덱 카드 수 (공개된 경매 카드는 제외)"
        className="absolute -bottom-3 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/25 bg-black/70 px-2 py-0.5 text-[11px] font-bold text-white shadow"
      >
        덱 {count}장
      </div>
    </div>
  );
}

export default function NoThanksBoard({ state, viewerSeat, names, connectedSeats, onAction, onGameEnd }: NoThanksBoardProps) {
  const [rulebookOpen, setRulebookOpen] = useState(false);
  const board3d = useBoardView("no-thanks-view");
  const lowDetail = useLowDetail();
  const is3D = board3d.view === "3d";
  // 3D folds the 2D player strip behind a toggle (the table already shows it).
  const [stripOpen, setStripOpen] = useState(false);
  // Polite Refusal Swing sound suite (noThanksSound.ts) — state-diff cues heard by every client.
  useSoundCues(state, getNoThanksSound, noThanksSoundCues);
  useSuiteBgm(getNoThanksSound, state.phase === "playing", state.deck.length <= 5 ? 1 : 0);
  const publicMode = state.chipVisibility === "public";

  // Local-only, per-viewer practice/debug toggle — only meaningful in
  // "secret" mode, where the rulebook keeps everyone else's chip count
  // hidden by default (see the component-level doc comment). Nothing about
  // the trust model in this project stops a player from *choosing* to
  // reveal it to themselves for a friendlier practice round regardless of
  // the host's chosen mode. Persisted like the other UI toggles in this
  // codebase (e.g. the sound engine's mute flag), not synced to other
  // clients — in "public" mode the host's choice already reveals every
  // chip count to everyone, so this toggle is hidden rather than shown as
  // redundant.
  const [revealOpponentChips, setRevealOpponentChips] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(REVEAL_CHIPS_STORAGE_KEY) === "1";
  });
  function toggleRevealOpponentChips() {
    setRevealOpponentChips((prev) => {
      const next = !prev;
      window.localStorage.setItem(REVEAL_CHIPS_STORAGE_KEY, next ? "1" : "0");
      return next;
    });
  }

  // -------------------------------------------------------------------------
  // Console debug helper — every client already computes and holds the FULL
  // state (deck order, the 9 removed cards, every seat's chips) in memory
  // regardless of what this component chooses to render (see the doc
  // comment above and README's documented trust trade-off); a curious
  // player can already reach all of it via React DevTools or by replaying
  // the shared seed by hand. This just gives that the same friendly,
  // supported read path as the chip-reveal toggle above, instead of leaving
  // it as something only found via devtools archaeology.
  //
  // `stateRef` is updated in its own effect (not written during render —
  // the same ref-mirroring pattern NoThanksGame.tsx uses for
  // `gameStateRef`) so the console function registered below always reads
  // the latest state no matter when it was originally installed.
  // -------------------------------------------------------------------------
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    const win = window as unknown as { 노땡스?: () => void };
    win.노땡스 = () => {
      const s = stateRef.current;
      console.log("🙈 이번 판에서 완전히 제외된 9장 (아무도 못 봄):", s.removedCards);
      console.log("📥 남은 덱 순서 (배열 맨 앞이 다음에 뒤집힐 카드):", s.deck);
      console.log("👀 지금 중앙에 공개된 카드:", s.currentCard);
    };
    return () => {
      delete win.노땡스;
    };
  }, []);

  // -------------------------------------------------------------------------
  // Auction effects (coin toss / card+chip collect) — see AuctionEffects.tsx.
  // `state` is fully controlled by the caller, so the only way to notice
  // "a pass or a take just happened" is to diff consecutive snapshots; this
  // follows the same render-time "adjust state when a prop changes" pattern
  // used elsewhere in this project's boards (e.g. AvalonBoard's role-modal
  // reset) rather than a `useEffect` with `setState` inside it.
  // -------------------------------------------------------------------------
  const [trackedState, setTrackedState] = useState(state);
  const [effects, setEffects] = useState<AnimEvent[]>([]);
  const [lastEvent3D, setLastEvent3D] = useState<{ id: number; kind: "pass" | "take"; seat: SeatIndex } | null>(null);
  if (trackedState !== state) {
    const detected = detectAuctionEvent(trackedState, state);
    setTrackedState(state);
    if (detected) {
      // The DOM coin/card flights need the 2D auction box; in 3D the table's
      // own lastEvent animation plays instead.
      if (!is3D) setEffects((prev) => [...prev, { ...detected, id: (prev.at(-1)?.id ?? 0) + 1 }]);
      setLastEvent3D((prev) => ({ id: (prev?.id ?? 0) + 1, kind: detected.kind, seat: detected.seat }));
      if (detected.kind === "pass") callAs(detected.seat, names[detected.seat], "노땡스");
    }
  }
  if (is3D && effects.length > 0) setEffects([]);
  const handleEffectDone = useCallback((id: number) => {
    setEffects((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const centerCardRef = useRef<HTMLDivElement | null>(null);
  // Separate landing spot for the "pass" coin-toss animation and the static
  // chipsOnCard badge, deliberately OUTSIDE `centerCardRef`'s box (see the
  // block below) so neither can ever visually overlap the big card number —
  // previously both the badge and the flying coin's flight target were tied
  // to the card element itself (an absolutely-positioned badge inside it,
  // and `centerCardRef` as the toss's destination), which put a coin right
  // on top of the digits at least at the end of every "pass" animation.
  const coinLandingRef = useRef<HTMLDivElement | null>(null);
  const seatRefs = useRef(new Map<SeatIndex, HTMLDivElement>());
  function setSeatRef(seat: SeatIndex) {
    return (el: HTMLDivElement | null) => {
      if (el) seatRefs.current.set(seat, el);
      else seatRefs.current.delete(seat);
    };
  }

  const rulebookButton = (
    <button
      data-bar-dup="rules"
      onClick={() => setRulebookOpen(true)}
      className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/60 transition hover:border-white/30 hover:text-white light:border-slate-300 light:text-slate-600 light:hover:border-slate-400 light:hover:text-slate-900"
    >
      📖 노땡스 룰북
    </button>
  );

  const revealChipsButton = (
    <button
      onClick={toggleRevealOpponentChips}
      title="연습/디버그용: 상대방의 칩 개수를 나에게만 숫자로 보여줍니다 (원작 규칙은 비공개, 다른 사람 화면엔 영향 없음)"
      className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
        revealOpponentChips
          ? "border-amber-300/60 bg-amber-400/10 text-amber-200 light:border-amber-400 light:bg-amber-100 light:text-amber-700"
          : "border-white/15 text-white/60 hover:border-white/30 hover:text-white light:border-slate-300 light:text-slate-600 light:hover:border-slate-400 light:hover:text-slate-900"
      }`}
    >
      {revealOpponentChips ? "👁️ 상대 칩 공개 중" : "🙈 상대 칩 비공개"}
    </button>
  );

  // -------------------------------------------------------------------------
  // Game over
  // -------------------------------------------------------------------------
  if (state.phase === "gameOver") {
    const rankings = computeRankings(state);
    return (
      <div className={`${TABLE_PANEL} flex flex-col items-center gap-5 p-4 text-center sm:p-8`}>
        <TableTexture />
        <span className="relative z-10 text-5xl">🏆</span>
        <h2 className="relative z-10 text-2xl font-bold text-amber-100 light:text-amber-700">
          {names[rankings[0].seat]}
          {rankings.filter((r) => r.rank === 1).length > 1 ? " 외 공동 1위!" : "님 승리!"}
        </h2>
        <p className="relative z-10 text-xs text-white/50 light:text-slate-500">벌점이 가장 낮은 사람이 이기는 게임입니다.</p>

        <div className="relative z-10 w-full overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-xs">
            <thead>
              <tr className="text-white/50 light:text-slate-500">
                <th className="border-b border-white/10 px-2 py-2 text-left light:border-slate-200">순위</th>
                <th className="border-b border-white/10 px-2 py-2 text-left light:border-slate-200">플레이어</th>
                <th className="border-b border-white/10 px-2 py-2 text-left light:border-slate-200">보유 카드 (그룹화)</th>
                <th className="border-b border-white/10 px-2 py-2 text-right light:border-slate-200">카드 벌점</th>
                <th className="border-b border-white/10 px-2 py-2 text-right light:border-slate-200">칩</th>
                <th className="border-b border-white/10 px-2 py-2 text-right light:border-slate-200">최종 점수</th>
              </tr>
            </thead>
            <tbody>
              {rankings.map(({ seat, rank, score }) => (
                <tr key={seat} className={rank === 1 ? "bg-amber-400/10 light:bg-amber-50" : ""}>
                  <td className="border-b border-white/5 px-2 py-2 text-left font-bold text-amber-200 light:border-slate-100 light:text-amber-700">
                    {rank === 1 ? "🏆 1" : rank}
                  </td>
                  <td className="border-b border-white/5 px-2 py-2 text-left text-white light:border-slate-100 light:text-slate-900">
                    <span className="flex items-center gap-1.5">
                      <Avatar size={20} />
                      {names[seat]}
                      {seat === viewerSeat && <span className="text-amber-200 light:text-amber-700">(나)</span>}
                    </span>
                  </td>
                  <td className="border-b border-white/5 px-2 py-2 text-left light:border-slate-100">
                    {score.groups.length === 0 ? (
                      <span className="text-white/50 light:text-slate-400">없음</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {score.groups.map((g) => (
                          <CardGroupBadge key={g.cards[0]} group={g} />
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="border-b border-white/5 px-2 py-2 text-right text-rose-300 light:border-slate-100 light:text-rose-600">−{score.cardPenalty}</td>
                  <td className="border-b border-white/5 px-2 py-2 text-right text-emerald-300 light:border-slate-100 light:text-emerald-600">+{score.chips}</td>
                  <td className="border-b border-white/5 px-2 py-2 text-right font-bold text-white light:border-slate-100 light:text-slate-900">{score.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <button
          onClick={onGameEnd}
          className="relative z-10 rounded-full bg-emerald-500 px-8 py-3 font-medium text-white transition hover:bg-emerald-400"
        >
          결과 확정하고 계속하기
        </button>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Playing
  // -------------------------------------------------------------------------
  const isMyTurn = state.activeSeat === viewerSeat;
  const me = state.players[viewerSeat];
  const cardsRemaining = state.deck.length + (state.currentCard !== null ? 1 : 0);
  const canPass = isMyTurn && me.chips > 0;

  const seatOrder = Array.from({ length: state.playerCount }, (_, i) => i);

  return (
    <div onPointerDownCapture={() => getNoThanksSound().unlock()} className={`${TABLE_PANEL} flex flex-col gap-3 p-3 sm:p-4`}>
      <MyTurnOverlay isMyTurn={isMyTurn} />
      <TableTexture />
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-1.5 text-xs text-emerald-100/60 light:text-slate-500">
        <span className="flex items-center gap-1.5">
          {state.playerCount}인 · 남은 카드 {cardsRemaining}장
          <span
            title={publicMode ? "공개 모드: 모두의 칩이 항상 공개됩니다" : "비밀 모드: 각자 자기 칩만 볼 수 있습니다"}
            className={`rounded-full border px-1.5 py-0.5 text-[10px] ${
              publicMode
                ? "border-amber-300/40 text-amber-200 light:border-amber-400 light:text-amber-700"
                : "border-white/15 text-white/55 light:border-slate-300 light:text-slate-400"
            }`}
          >
            {publicMode ? "👁️ 공개 모드" : "🔒 비밀 모드"}
          </span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <ViewToggle board={board3d} />
          <SuiteSoundHud suite={getNoThanksSound} icon="🎷" label="Polite Refusal Swing" preview="pass" />
          {!publicMode && revealChipsButton}
          {rulebookButton}
        </div>
      </div>

      {is3D && (
        // Table on top, my cards + the two auction buttons laid over the
        // bottom edge of the same frame (as 5 오이) — no 2D auction box below.
        <div className="relative z-10 h-[556px] w-full overflow-hidden rounded-2xl border border-black/50 sm:h-[616px] lg:h-[656px]" style={{ background: "#07150d" }}>
          <div className="absolute inset-x-0 top-0 bottom-[196px] sm:bottom-[204px]">
            <NoThanksTable3D
              playerCount={state.playerCount}
              viewerSeat={viewerSeat}
              seats={seatOrder.map((seat) => {
                const p = state.players[seat];
                return {
                  seat,
                  name: names[seat] ?? `${seat + 1}번`,
                  chips: seat === viewerSeat || publicMode || revealOpponentChips ? p.chips : null,
                  cards: p.cards,
                  penaltyCards: computeGroups(p.cards).map((g) => g.penaltyCard),
                  score: null,
                  away: !connectedSeats.has(seat),
                };
              })}
              activeSeat={state.activeSeat}
              currentCard={state.currentCard}
              chipsOnCard={state.chipsOnCard}
              deckCount={state.deck.length}
              lastEvent={lastEvent3D}
              overview={false}
              lowDetail={lowDetail}
            />
            <span className="pointer-events-none absolute top-2 left-1/2 max-w-[92%] -translate-x-1/2 truncate rounded-full bg-black/55 px-3 py-1 text-[11px] whitespace-nowrap text-white/75">
              {publicMode ? "드래그로 둘러보기" : "🔒 남의 칩은 주머니 속 · 드래그로 둘러보기"}
            </span>
            <span className="pointer-events-none absolute top-10 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-[11px] font-semibold whitespace-nowrap text-white/85">
              현재 카드 <b className="text-white">{state.currentCard}</b> · 🪙 쌓인 칩 {state.chipsOnCard} · 남은 {cardsRemaining}장
            </span>
          </div>
          <section
            className="absolute inset-x-0 bottom-0 flex h-[196px] flex-col justify-end gap-2 px-3 pt-6 pb-3 sm:h-[204px]"
            style={{ background: "linear-gradient(180deg,rgba(7,21,13,0) 0%,rgba(7,21,13,0.9) 16%,rgba(7,21,13,0.98) 100%)" }}
          >
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
              <span className={isMyTurn ? "text-amber-200" : "text-white/60"}>{isMyTurn ? "🫵 내 차례!" : `${names[state.activeSeat]}님 차례…`}</span>
              <span className="text-amber-200">🪙 내 칩 {me.chips}</span>
            </div>
            <div className="flex min-h-8 gap-1 overflow-x-auto">
              {me.cards.length === 0 ? (
                <span className="text-[11px] text-white/55">아직 가져온 카드 없음</span>
              ) : (
                computeGroups(me.cards).map((g) => <CardGroupBadge key={g.cards[0]} group={g} />)
              )}
            </div>
            <div className="flex gap-2">
              <button
                disabled={!canPass}
                onClick={() => onAction({ type: "pass", seat: viewerSeat })}
                className="min-h-11 flex-1 rounded-xl bg-amber-600 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/30"
              >
                🙅 노 땡스! (칩 1개)
              </button>
              <button
                disabled={!isMyTurn}
                onClick={() => onAction({ type: "take", seat: viewerSeat })}
                className="min-h-11 flex-1 rounded-xl bg-emerald-600 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/30"
              >
                ✅ 가져오기{state.chipsOnCard > 0 ? ` (+🪙${state.chipsOnCard})` : ""}
              </button>
            </div>
            {isMyTurn && me.chips === 0 && <p className="text-center text-[11px] text-amber-300/90">칩이 없어서 무조건 가져와야 해요!</p>}
          </section>
        </div>
      )}

      {/* Central auction area */}
      {!is3D && (
      <div className="relative z-10 flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-black/30 p-4 sm:p-6 light:border-slate-200 light:bg-white/70">
        <p className={`text-xs font-medium ${isMyTurn ? "text-amber-200 light:text-amber-700" : "text-white/50 light:text-slate-500"}`}>
          {isMyTurn ? "🫵 당신 차례입니다!" : `${names[state.activeSeat]}님 차례를 기다리는 중...`}
        </p>

        <div className="flex items-center gap-4 sm:gap-6">
          <DeckStack count={state.deck.length} />
          {/*
            The card box and the chip badge are now two fully separate boxes
            stacked in normal flow (not `absolute`), so there is structurally
            no way for the badge — or the coin-toss animation that lands on
            it, see `coinLandingRef`/AuctionEffects — to overlap the card
            number, regardless of chip-count digit width, font metrics, or
            animation timing. A fixed-height slot always renders (even at 0
            chips) so the card doesn't shift up/down as chips come and go.
          */}
          <div className="flex flex-col items-center gap-1.5">
            <div
              ref={centerCardRef}
              className="flex h-28 w-20 items-center justify-center rounded-2xl border-2 border-white/20 bg-gradient-to-b from-white to-neutral-200 text-4xl font-black text-neutral-900 shadow-lg sm:h-36 sm:w-24 sm:text-5xl light:border-slate-300"
            >
              {state.currentCard}
            </div>
            <div ref={coinLandingRef} className="flex h-7 items-center justify-center">
              {state.chipsOnCard > 0 && (
                <div className="flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-300/60 bg-amber-500/90 px-2.5 py-1 text-xs font-bold text-black shadow">
                  🪙 {state.chipsOnCard}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-2 flex w-full max-w-xs gap-2">
          <button
            disabled={!canPass}
            onClick={() => onAction({ type: "pass", seat: viewerSeat })}
            className="flex-1 rounded-xl bg-amber-600 py-3 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/30 light:disabled:bg-slate-200 light:disabled:text-slate-400"
          >
            🙅 노 땡스! (칩 1개)
          </button>
          <button
            disabled={!isMyTurn}
            onClick={() => onAction({ type: "take", seat: viewerSeat })}
            className="flex-1 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/30 light:disabled:bg-slate-200 light:disabled:text-slate-400"
          >
            ✅ 가져오기
          </button>
        </div>
        {isMyTurn && me.chips === 0 && (
          <p className="text-[11px] text-amber-300/80 light:text-amber-700">칩이 없어서 무조건 가져와야 해요!</p>
        )}
      </div>
      )}

      {is3D && (
        <button
          type="button"
          onClick={() => setStripOpen((o) => !o)}
          aria-expanded={stripOpen}
          className="relative z-10 flex min-h-11 items-center justify-between rounded-xl border border-white/10 bg-black/20 px-4 text-xs font-semibold text-white/75 transition hover:bg-black/30 light:border-slate-200 light:bg-white/70 light:text-slate-600"
        >
          <span>📋 플레이어별 카드·칩 {stripOpen ? "접기" : `펼치기 (${state.playerCount}명)`}</span>
          <span aria-hidden>{stripOpen ? "▴" : "▾"}</span>
        </button>
      )}

      {/* Player strip */}
      {(!is3D || stripOpen) && (
      <div className="relative z-10 flex flex-col gap-2">
        {seatOrder.map((seat) => {
          const player = state.players[seat];
          const isSelf = seat === viewerSeat;
          const isActive = state.activeSeat === seat;
          const groups = computeGroups(player.cards);
          const chipsVisible = isSelf || publicMode || revealOpponentChips;
          return (
            <div
              key={seat}
              ref={setSeatRef(seat)}
              className={`flex flex-col gap-1.5 rounded-xl border p-2.5 transition ${
                isActive
                  ? "border-amber-300/60 bg-amber-400/10 light:border-amber-400 light:bg-amber-50"
                  : "border-white/10 bg-black/20 light:border-slate-200 light:bg-white/60"
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-white/90 light:text-slate-800">
                  <Avatar size={20} />
                  <span className={`h-1.5 w-1.5 rounded-full ${connectedSeats.has(seat) ? "bg-emerald-400" : "bg-white/20 light:bg-slate-300"}`} />
                  {isActive && <span title="차례">👉</span>}
                  {names[seat]}
                  {isSelf && <span className="text-amber-200 light:text-amber-700">(나)</span>}
                </span>
                <span className={`flex items-center gap-1 font-bold ${chipsVisible ? "text-amber-200 light:text-amber-700" : "text-white/50 light:text-slate-400"}`}>
                  🪙 {chipsVisible ? player.chips : "?"}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {groups.length === 0 ? (
                  <span className="text-[11px] text-white/40 light:text-slate-400">아직 가져온 카드 없음</span>
                ) : (
                  groups.map((g) => <CardGroupBadge key={g.cards[0]} group={g} />)
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {rulebookOpen && <RulebookModal onClose={() => setRulebookOpen(false)} />}

      {effects.map((effect) => (
        <FlyingToken
          key={effect.id}
          event={effect}
          getSourceEl={() => (effect.kind === "pass" ? (seatRefs.current.get(effect.seat) ?? null) : centerCardRef.current)}
          getTargetEl={() => (effect.kind === "pass" ? coinLandingRef.current : (seatRefs.current.get(effect.seat) ?? null))}
          onDone={handleEffectDone}
        />
      ))}
    </div>
  );
}
