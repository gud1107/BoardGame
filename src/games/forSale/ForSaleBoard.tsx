"use client";

import dynamic from "next/dynamic";
import { Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import { useCallback, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { forSaleSoundCues, getForSaleSound } from "./forSaleSound";
import RulebookModal from "./RulebookModal";
import { CheckCard, CoinChip, coinBreakdown, formatDollars, PropertyCard } from "./CardArt";
import {
  AuctionWinToast,
  CardFlipWrapper,
  detectAuctionWinEvent,
  detectBidEvent,
  detectPassEvent,
  detectSaleRevealEvent,
  FlyingBidCoin,
  FlyingPassCard,
  type BidFlyEvent,
  type PassFlyEvent,
} from "./ForSaleEffects";
import { BID_INCREMENT, computeRankings, getPlayerView, type EngineAction, type ForSaleState, type SeatIndex } from "./engine";

// three.js only loads when the 3D table is shown (🖼️ 2D otherwise / without WebGL).
const ForSaleTable3D = dynamic(() => import("./three/ForSaleTable3D"), { ssr: false, loading: () => <Loading3D /> });

/**
 * Pure game UI + rules driver — same controlled-component contract as every
 * other `<Game>Board.tsx` in this project (state via props only, intent out
 * via `onAction`). Every client holds the FULL state per this project's
 * lockstep trust model, but two things are meant to stay secret from
 * *opponents* by the physical rules and are enforced only here (UI layer):
 * (1) cash on hand (rulebook §3 "자신의 동전은... 비공개") — only the
 * viewer's own cash total is ever rendered; every other seat shows a locked
 * badge. (2) unplayed property cards (rulebook §4-1 "뒷면(비공개)") — only
 * the viewer's own hand is shown face-up; other seats show a card-back stack
 * with just a count. Phase-2's blind submissions have their own dedicated
 * `getPlayerView` helper in engine.ts (mirrors Coyote's forehead-card
 * redaction) since that secrecy resolves automatically once everyone submits.
 */
export interface ForSaleBoardProps {
  state: ForSaleState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
}

export default function ForSaleBoard({ state, viewerSeat, names, connectedSeats, onAction, onGameEnd }: ForSaleBoardProps) {
  const board3d = useBoardView("for-sale-view");
  const lowDetail = useLowDetail();
  const is3D = board3d.view === "3d";
  // 3D folds the 2D bid list behind a toggle (the table already shows it).
  const [bidsOpen, setBidsOpen] = useState(false);
  const [rulebookOpen, setRulebookOpen] = useState(false);

  // Same "diff consecutive lockstep snapshots on render" pattern every other
  // Board in this project uses to drive purely cosmetic flourishes — see
  // ForSaleEffects.tsx's module doc.
  const [trackedState, setTrackedState] = useState(state);
  const [passEvents, setPassEvents] = useState<PassFlyEvent[]>([]);
  const [bidEvents, setBidEvents] = useState<BidFlyEvent[]>([]);
  const [winToast, setWinToast] = useState<{ winnerName: string; card: number; paid: number } | null>(null);
  const [flipRound, setFlipRound] = useState(0);
  // Open House Bossa sound suite (forSaleSound.ts) — reuses the detectors above, heard by every client.
  useSoundCues(state, getForSaleSound, forSaleSoundCues);
  useSuiteBgm(getForSaleSound, state.phase !== "gameOver", state.phase === "selling" ? 1 : 0);
  if (trackedState !== state) {
    const newPass = detectPassEvent(trackedState, state);
    const newBid = detectBidEvent(trackedState, state);
    const newWin = detectAuctionWinEvent(trackedState, state);
    const newReveal = detectSaleRevealEvent(trackedState, state);
    setTrackedState(state);
    // The DOM card/coin flights need the 2D auction rows; in 3D the table animates instead.
    if (newPass && !is3D) {
      setPassEvents((prev) => [...prev, { ...newPass, id: (prev.at(-1)?.id ?? 0) + 1 }]);
    }
    if (newBid && !is3D) {
      setBidEvents((prev) => [...prev, { ...newBid, id: (prev.at(-1)?.id ?? 0) + 1 }]);
    }
    if (newWin && state.lastAuctionResult) {
      setWinToast({ winnerName: names[state.lastAuctionResult.winnerSeat], card: state.lastAuctionResult.winnerCard, paid: state.lastAuctionResult.winnerPaid });
    }
    if (newReveal) setFlipRound((n) => n + 1);
  }
  if (is3D && (passEvents.length > 0 || bidEvents.length > 0)) {
    setPassEvents([]);
    setBidEvents([]);
  }
  const handlePassDone = useCallback((id: number) => {
    setPassEvents((prev) => prev.filter((e) => e.id !== id));
  }, []);
  const handleBidDone = useCallback((id: number) => {
    setBidEvents((prev) => prev.filter((e) => e.id !== id));
  }, []);

  // The bid stepper resets to "one increment above the current bid" every
  // time it becomes a fresh decision point — adjusted directly during
  // render (React's recommended "state adjustment" pattern), same as
  // coyote/dalmuti's selection-reset.
  const bidKey = `${state.auction?.activeSeat ?? "-"}-${state.auction?.currentBid ?? 0}`;
  const [trackedBidKey, setTrackedBidKey] = useState(bidKey);
  const [bidAmount, setBidAmount] = useState((state.auction?.currentBid ?? 0) + BID_INCREMENT);
  if (trackedBidKey !== bidKey) {
    setTrackedBidKey(bidKey);
    setBidAmount((state.auction?.currentBid ?? 0) + BID_INCREMENT);
  }

  const seatRowRefs = useRef(new Map<SeatIndex, HTMLElement>());
  function setSeatRowRef(seat: SeatIndex) {
    return (el: HTMLElement | null) => {
      if (el) seatRowRefs.current.set(seat, el);
      else seatRowRefs.current.delete(seat);
    };
  }
  const auctionRowRef = useRef<HTMLElement | null>(null);
  const potRef = useRef<HTMLDivElement | null>(null);

  const rulebookButton = (
    <button
      data-bar-dup="rules"
      onClick={() => setRulebookOpen(true)}
      className="rounded-full border border-white/15 light:border-slate-300 px-2.5 py-1 text-[11px] text-white/60 light:text-slate-600 transition hover:border-white/30 hover:text-white light:hover:border-slate-400 light:hover:text-slate-900"
    >
      📖 포세일 룰북
    </button>
  );

  // ---------------------------------------------------------------------
  // Game over
  // ---------------------------------------------------------------------
  if (state.phase === "gameOver") {
    const rankings = computeRankings(state);
    const winner = rankings.filter((r) => r.rank === 1);
    return (
      <div
        // dark in both themes (inline gradient): no light: overrides — they put slate-900 names on the dark panel
        className="relative flex flex-col items-center gap-5 rounded-[28px] border border-black/60 light:shadow-md p-6 text-center shadow-[0_25px_60px_-25px_rgba(0,0,0,0.95)] sm:p-8"
        // Hardcoded dark inline gradient — intentionally left as-is per theme-system guidance.
        style={{ background: "linear-gradient(160deg,#0c2b3a 0%,#081c26 55%,#040d12 100%)" }}
      >
        <span className="text-5xl">🏆</span>
        <h2 className="text-2xl font-bold text-sky-100">
          {winner.map((w) => names[w.seat]).join(", ")}
          {winner.length > 1 ? "님이 공동 승리했습니다!" : "님이 최고 부동산 중개인이 되었습니다!"}
        </h2>
        <p className="text-xs text-white/50">수표 총액 + 남은 동전 합산이 가장 높은 사람이 승리합니다.</p>
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-xs">
            <thead>
              <tr className="text-white/50">
                <th className="border-b border-white/10 px-2 py-2 text-left">순위</th>
                <th className="border-b border-white/10 px-2 py-2 text-left">플레이어</th>
                <th className="border-b border-white/10 px-2 py-2 text-right">수표 합계</th>
                <th className="border-b border-white/10 px-2 py-2 text-right">남은 동전</th>
                <th className="border-b border-white/10 px-2 py-2 text-right">총점</th>
              </tr>
            </thead>
            <tbody>
              {rankings.map(({ seat, rank, total }) => {
                const p = state.players.find((pl) => pl.seat === seat)!;
                const checksSum = p.checks.reduce((s, c) => s + c, 0);
                return (
                  <tr key={seat} className={rank === 1 ? "bg-sky-400/10" : ""}>
                    <td className="border-b border-white/5 px-2 py-2 text-left font-bold text-sky-200">{rank === 1 ? "🏆 1" : rank}</td>
                    <td className="border-b border-white/5 px-2 py-2 text-left text-white">
                      {names[seat]}
                      {seat === viewerSeat && <span className="ml-1 text-sky-200">(나)</span>}
                    </td>
                    <td className="border-b border-white/5 px-2 py-2 text-right text-emerald-300">{formatDollars(checksSum)}</td>
                    <td className="border-b border-white/5 px-2 py-2 text-right text-amber-300">{formatDollars(p.cash)}</td>
                    <td className="border-b border-white/5 px-2 py-2 text-right font-bold text-white">{formatDollars(total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button onClick={onGameEnd} className="rounded-full bg-sky-500 px-8 py-3 font-medium text-black transition hover:bg-sky-400">
          결과 확정하고 계속하기
        </button>
        {rulebookOpen && <RulebookModal onClose={() => setRulebookOpen(false)} />}
      </div>
    );
  }

  // ---------------------------------------------------------------------
  // Buying / selling
  // ---------------------------------------------------------------------
  const me = state.players.find((p) => p.seat === viewerSeat)!;
  const isMyBidTurn = state.phase === "buying" && state.auction?.activeSeat === viewerSeat;
  const maxBid = me.cash;
  const minBid = (state.auction?.currentBid ?? 0) + BID_INCREMENT;
  const canBid = isMyBidTurn && bidAmount >= minBid && bidAmount <= maxBid && bidAmount % BID_INCREMENT === 0;
  const canPass = isMyBidTurn;

  const saleView = state.phase === "selling" ? getPlayerView(state, viewerSeat) : [];
  const mySubmission = state.sale?.submissions[viewerSeat];
  const canSubmit = state.phase === "selling" && !state.sale?.revealed && mySubmission === undefined;

  // Pieces shared by the 2D board and the 3D frame's hand strip.
  // The 3D hand strip is always dark, so it skips the light-theme overrides.
  const stepperLight = is3D ? "" : "light:border-slate-300 light:text-slate-700 light:hover:border-slate-400";
  const bidControls = (
    <div className="flex flex-col items-center gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setBidAmount((n) => Math.max(minBid, n - BID_INCREMENT))}
                        className={`h-8 w-8 rounded-full border border-white/15 text-white/80 hover:border-white/30 ${stepperLight}`}
                      >
                        −
                      </button>
                      <span className={`w-24 shrink-0 text-center text-lg font-bold whitespace-nowrap text-white ${is3D ? "" : "light:text-slate-900"}`}>{formatDollars(bidAmount)}</span>
                      <button
                        onClick={() => setBidAmount((n) => Math.min(maxBid, n + BID_INCREMENT))}
                        className={`h-8 w-8 rounded-full border border-white/15 text-white/80 hover:border-white/30 ${stepperLight}`}
                      >
                        +
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <button
                        disabled={!canBid}
                        onClick={() => onAction({ type: "bid", seat: viewerSeat, amount: bidAmount })}
                        className="rounded-full bg-sky-500 px-5 py-2 text-xs font-bold text-black transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        💰 입찰하기
                      </button>
                      <button
                        disabled={!canPass}
                        onClick={() => onAction({ type: "pass", seat: viewerSeat })}
                        className="rounded-full bg-rose-600 px-5 py-2 text-xs font-bold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        🙅 포기 (환불 {formatDollars(Math.floor((state.auction?.bidsBySeat[viewerSeat] ?? 0) / 2000) * 1000)})
                      </button>
                    </div>
                  </div>
  );
  const saleResult = state.sale?.revealed && state.lastSaleResult && (
    <div className="mt-1 flex flex-col items-center gap-1.5 text-xs text-white/70 light:text-slate-600">
                    <p className="font-semibold text-emerald-200 light:text-emerald-700">정산 결과</p>
                    {[...state.lastSaleResult!.assignments]
                      .sort((a, b) => b.property - a.property)
                      .map((a) => {
                        const isMine = a.seat === viewerSeat;
                        return isMine ? (
                          <p
                            key={a.seat}
                            style={{ animation: "forsale-check-earn-pop 0.5s ease-out" }}
                            className="flex items-center gap-1.5 rounded-full border border-emerald-300/50 bg-emerald-400/15 px-3 py-1 text-sm font-bold text-emerald-200 light:border-emerald-400 light:bg-emerald-50 light:text-emerald-700"
                          >
                            🎉 {a.property}번 부동산 판매 → <span className="text-base text-emerald-300 light:text-emerald-600">+{formatDollars(a.check)}</span>
                          </p>
                        ) : (
                          <p key={a.seat} className="text-white/60 light:text-slate-500">
                            {names[a.seat]}: {a.property}번 부동산 → {formatDollars(a.check)}
                          </p>
                        );
                      })}
                    <button
                      onClick={() => onAction({ type: "continueSale" })}
                      className="mt-1 rounded-full bg-emerald-500 px-6 py-2 text-xs font-bold text-black transition hover:bg-emerald-400"
                    >
                      ▶️ 다음 라운드
                    </button>
                  </div>
  );
  const submitCards = (
    <div className="flex flex-wrap gap-2">
      {[...me.properties]
        .sort((a, b) => a - b)
        .map((c) => (
          <button
            key={c}
            disabled={!canSubmit}
            onClick={() => onAction({ type: "submitCard", seat: viewerSeat, property: c })}
            className={`transition ${canSubmit ? "cursor-pointer hover:-translate-y-1" : "cursor-not-allowed opacity-40"}`}
          >
            <PropertyCard value={c} />
          </button>
        ))}
    </div>
  );

  return (
    <div
      onPointerDownCapture={() => getForSaleSound().unlock()}
      className="relative flex flex-col gap-3 rounded-[28px] border border-black/60 light:border-slate-200 light:shadow-md p-2.5 shadow-[0_25px_60px_-25px_rgba(0,0,0,0.95)] sm:p-4"
      // Hardcoded dark inline gradient — intentionally left as-is per theme-system guidance.
      style={{ background: "linear-gradient(160deg,#0f2532 0%,#0a1922 45%,#050d12 100%)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-sky-100/70 light:text-sky-700">
        <span className="flex flex-wrap items-center gap-x-1.5">
          <span className="whitespace-nowrap">
            {state.playerCount}인 · {state.phase === "buying" ? "1단계: 부동산 경매" : "2단계: 수표 판매"} · 남은 현금
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-semibold whitespace-nowrap text-amber-200 light:text-amber-700">
            {coinBreakdown(me.cash).map(({ value, count }) => (
              <span key={value} className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap">
                <CoinChip value={value} size="sm" />×{count}
              </span>
            ))}
            {formatDollars(me.cash)}
          </span>
          <span className="whitespace-nowrap">· 수표 누적</span>
          <span className="shrink-0 font-semibold whitespace-nowrap text-emerald-300 light:text-emerald-600">{formatDollars(me.checks.reduce((s, c) => s + c, 0))}</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <ViewToggle board={board3d} />
          <SuiteSoundHud suite={getForSaleSound} icon="🏡" label="Open House Bossa" preview="sold" />
          {rulebookButton}
        </div>
      </div>

      {is3D && (state.phase === "buying" || state.phase === "selling") && (
        // Table on top, my cards + bid / submit controls laid over the bottom
        // edge of the same frame (as 5 오이) — no 2D auction rows below.
        <div className="relative z-10 h-[576px] w-full overflow-hidden rounded-2xl border border-black/50 sm:h-[636px] lg:h-[676px]" style={{ background: "#06131a" }}>
          <div className="absolute inset-x-0 top-0 bottom-[236px] sm:bottom-[244px]">
            <ForSaleTable3D
              playerCount={state.playerCount}
              viewerSeat={viewerSeat}
              names={names}
              seats={state.players.map((p) => {
                const passed = state.auction?.passesThisRound.find((x) => x.seat === p.seat);
                const won = state.sale?.revealed ? state.lastSaleResult?.assignments.find((a) => a.seat === p.seat) : undefined;
                return {
                  seat: p.seat,
                  name: names[p.seat] ?? `${p.seat + 1}번`,
                  cash: p.seat === viewerSeat ? p.cash : null,
                  propertyCount: p.properties.length,
                  checkCount: p.checks.length,
                  claimed: passed ? passed.card : null,
                  stillBidding: state.auction?.activeSeats.includes(p.seat) ?? false,
                  submitted: state.sale?.submissions[p.seat] !== undefined,
                  submittedValue: saleView.find((v) => v.seat === p.seat)?.property ?? null,
                  wonCheck: won ? won.check : null,
                  away: !connectedSeats.has(p.seat),
                };
              })}
              phase={state.phase}
              activeSeat={state.auction?.activeSeat ?? null}
              openCards={state.auction?.openCards ?? []}
              currentBid={state.auction?.currentBid ?? 0}
              highBidder={state.auction?.highBidderSeat ?? null}
              openChecks={state.sale?.openChecks ?? []}
              revealed={state.sale?.revealed ?? false}
              deckCount={state.phase === "buying" ? state.propertyDeck.length : state.checkDeck.length}
              lowDetail={lowDetail}
            />
            <span className="pointer-events-none absolute top-2 left-1/2 max-w-[92%] -translate-x-1/2 truncate rounded-full bg-black/55 px-3 py-1 text-[11px] whitespace-nowrap text-white/75">
              남의 현금·부동산 값은 비공개 🔒 · 드래그로 둘러보기
            </span>
            {state.phase === "buying" && state.auction && (
              <span className="pointer-events-none absolute top-10 left-1/2 max-w-[94%] -translate-x-1/2 truncate rounded-full bg-black/65 px-3 py-1 text-[11px] font-semibold whitespace-nowrap text-white/85">
                현재 입찰가 <b className="text-sky-300">{formatDollars(state.auction.currentBid)}</b>
                {state.auction.highBidderSeat !== null && ` · 👑 ${names[state.auction.highBidderSeat]}`}
              </span>
            )}
            {state.phase === "selling" && state.sale && (
              <span className="pointer-events-none absolute top-10 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-[11px] font-semibold whitespace-nowrap text-white/85">
                제출 {Object.keys(state.sale.submissions).length} / {state.playerCount}명
              </span>
            )}
            {state.phase === "selling" && saleResult && (
              <div className="absolute inset-x-2 bottom-2 max-h-[70%] overflow-y-auto rounded-2xl border border-emerald-300/40 bg-slate-950/85 p-2 backdrop-blur-sm">{saleResult}</div>
            )}
          </div>
          <section
            className="absolute inset-x-0 bottom-0 flex h-[236px] flex-col justify-end gap-2 px-3 pt-6 pb-3 sm:h-[244px]"
            style={{ background: "linear-gradient(180deg,rgba(6,19,26,0) 0%,rgba(6,19,26,0.9) 14%,rgba(6,19,26,0.98) 100%)" }}
          >
            {state.phase === "buying" && state.auction && (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                  <span className={isMyBidTurn ? "text-amber-200" : "text-white/60"}>{isMyBidTurn ? "🫵 내 차례!" : `${names[state.auction.activeSeat]}님 차례…`}</span>
                  <span className="text-amber-200">💵 내 현금 {formatDollars(me.cash)}</span>
                </div>
                <div className="flex min-h-16 items-center gap-1.5 overflow-x-auto">
                  {me.properties.length === 0 ? (
                    <span className="text-[11px] text-white/55">🏠 아직 낙찰받은 부동산이 없어요</span>
                  ) : (
                    [...me.properties].sort((a, b) => a - b).map((c) => <PropertyCard key={c} value={c} size="sm" />)
                  )}
                </div>
                {isMyBidTurn ? bidControls : <p className="py-3 text-center text-xs text-white/45">다른 사람이 입찰하는 중…</p>}
              </>
            )}
            {state.phase === "selling" && state.sale && (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                  <span className="text-emerald-200">🏠 1장을 뒷면으로 제출하세요</span>
                  <span className="text-emerald-300">🧾 누적 {formatDollars(me.checks.reduce((sum, c) => sum + c, 0))}</span>
                </div>
                <div className="flex justify-center overflow-x-auto pb-1 [&>div]:flex-nowrap">{submitCards}</div>
                {mySubmission !== undefined && !state.sale.revealed && <p className="text-center text-xs text-emerald-300">✅ 제출 완료 — 다른 플레이어를 기다리는 중...</p>}
              </>
            )}
          </section>
        </div>
      )}

      {/* Phase 1 — auction */}
      {state.phase === "buying" && state.auction && (
        <>
          {!is3D && (
          <section ref={auctionRowRef} className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-black/25 light:border-slate-200 light:bg-white/80 p-3">
            <h3 className="text-[11px] font-semibold tracking-wide text-sky-200/80 light:text-sky-700 uppercase">🏘️ 이번 라운드 매물</h3>
            <div className="flex flex-wrap justify-center gap-2">
              {state.auction.openCards.map((c) => (
                <PropertyCard key={c} value={c} size="lg" />
              ))}
            </div>
            <div ref={potRef} className="flex flex-col items-center gap-1 rounded-xl border border-amber-300/25 bg-amber-400/5 light:border-amber-300 light:bg-amber-50 px-4 py-2">
              <span className="text-[10px] tracking-wide text-amber-200/70 light:text-amber-700 uppercase">💰 입찰 팟</span>
              <div className="flex min-h-[2.25rem] flex-wrap items-center justify-center gap-1">
                {state.auction.currentBid > 0 ? (
                  coinBreakdown(state.auction.currentBid).flatMap(({ value, count }) =>
                    Array.from({ length: Math.min(count, 8) }, (_, i) => <CoinChip key={`${value}-${i}`} value={value} size="md" />),
                  )
                ) : (
                  <span className="text-[10px] text-white/50 light:text-slate-400">아직 입찰 없음</span>
                )}
              </div>
              <p className="text-xs text-white/70 light:text-slate-600">
                현재 입찰가:{" "}
                <span className="font-bold text-sky-300 light:text-sky-700">{formatDollars(state.auction.currentBid)}</span>
                {state.auction.highBidderSeat !== null && <> ({names[state.auction.highBidderSeat]}님)</>}
              </p>
            </div>
            <p className="text-xs text-white/50 light:text-slate-500">
              {isMyBidTurn ? "🫵 당신 차례입니다!" : `${names[state.auction.activeSeat]}님의 차례를 기다리는 중...`}
            </p>
            {isMyBidTurn && bidControls}
          </section>
          )}

          {is3D && (
            <button
              type="button"
              onClick={() => setBidsOpen((o) => !o)}
              aria-expanded={bidsOpen}
              className="flex min-h-11 items-center justify-between rounded-xl border border-white/10 bg-black/20 px-4 text-xs font-semibold text-white/75 transition hover:bg-black/30"
            >
              <span>📋 입찰 현황 {bidsOpen ? "접기" : `펼치기 (${state.playerCount}명)`}</span>
              <span aria-hidden>{bidsOpen ? "▴" : "▾"}</span>
            </button>
          )}

          {(!is3D || bidsOpen) && (
          <section className="flex flex-col gap-1.5">
            {Array.from({ length: state.playerCount }, (_, s) => s).map((seat) => {
              const p = state.players.find((pl) => pl.seat === seat)!;
              const isActive = state.auction!.activeSeats.includes(seat) && state.auction!.activeSeat === seat;
              const isOut = !state.auction!.activeSeats.includes(seat);
              const isSelf = seat === viewerSeat;
              const seatBid = state.auction!.bidsBySeat[seat] ?? 0;
              const isHighBidder = state.auction!.highBidderSeat === seat;
              return (
                <div
                  key={seat}
                  ref={setSeatRowRef(seat)}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2 text-xs transition ${
                    isActive
                      ? "border-sky-300/60 bg-sky-400/10 light:border-sky-400 light:bg-sky-50"
                      : isOut
                        ? "border-white/5 bg-black/10 opacity-60 light:border-slate-200 light:bg-slate-100"
                        : "border-white/10 bg-black/20 light:border-slate-200 light:bg-white/70"
                  }`}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-white/90 light:text-slate-900">
                    <span className={`h-1.5 w-1.5 rounded-full ${connectedSeats.has(seat) ? "bg-emerald-400" : "bg-white/20 light:bg-slate-300"}`} />
                    {isActive && <span title="차례">👉</span>}
                    {names[seat]}
                    {isSelf && <span className="text-sky-200 light:text-sky-700">(나)</span>}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-white/70 light:text-slate-600">
                    {seatBid > 0 && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                          isHighBidder
                            ? "border-amber-300/70 bg-amber-400/20 text-amber-200 light:border-amber-400 light:bg-amber-50 light:text-amber-700"
                            : "border-white/15 bg-white/5 text-white/50 light:border-slate-300 light:bg-white light:text-slate-500"
                        }`}
                      >
                        {isHighBidder ? "👑" : "🎫"} {formatDollars(seatBid)}
                      </span>
                    )}
                    <span title="현금" className="shrink-0 whitespace-nowrap">
                      {isSelf ? formatDollars(p.cash) : "🔒 비공개"}
                    </span>
                    <span title="보유 부동산 카드" className="shrink-0 whitespace-nowrap">
                      🏠 {p.properties.length}장
                    </span>
                  </span>
                </div>
              );
            })}
          </section>
          )}

          {!is3D && (
          <section
            className="rounded-2xl border border-sky-300/20 light:border-sky-300 light:shadow-sm p-2.5 sm:p-3"
            // Hardcoded dark inline gradient — intentionally left as-is per theme-system guidance.
            style={{ background: "linear-gradient(160deg,#0c2b3a 0%,#081c26 55%,#040d12 100%)" }}
          >
            <h3 className="mb-2 text-[11px] font-semibold tracking-wide text-sky-200/90 light:text-sky-700 uppercase">🏠 내 부동산 ({me.properties.length}장)</h3>
            {me.properties.length === 0 ? (
              <p className="text-xs text-white/50 light:text-slate-400">아직 낙찰받은 부동산이 없습니다.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {[...me.properties]
                  .sort((a, b) => a - b)
                  .map((c) => (
                    <PropertyCard key={c} value={c} />
                  ))}
              </div>
            )}
          </section>
          )}
        </>
      )}

      {/* Phase 2 — selling */}
      {state.phase === "selling" && state.sale && (
        <>
          {!is3D && (
          <section className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-black/25 light:border-slate-200 light:bg-white/80 p-3">
            <h3 className="text-[11px] font-semibold tracking-wide text-emerald-200/80 light:text-emerald-700 uppercase">🧾 이번 라운드 수표</h3>
            <div className="flex flex-wrap justify-center gap-2">
              {state.sale.openChecks.map((c, i) => (
                <CheckCard key={i} value={c} size="lg" />
              ))}
            </div>

            <div className="mt-2 flex flex-wrap justify-center gap-3">
              {saleView.map(({ seat, property }) => {
                const submitted = state.sale!.submissions[seat] !== undefined;
                return (
                  <div key={seat} className="flex flex-col items-center gap-1">
                    <CardFlipWrapper flipKey={`${seat}-${flipRound}`} revealed={state.sale!.revealed}>
                      <PropertyCard value={property} highlight={seat === viewerSeat} />
                    </CardFlipWrapper>
                    <span className="text-[10px] text-white/60 light:text-slate-500">
                      {names[seat]}
                      {seat === viewerSeat && " (나)"} {submitted ? (state.sale!.revealed ? "" : "✅") : "⏳"}
                    </span>
                  </div>
                );
              })}
            </div>

            {saleResult}
          </section>
          )}

          <section
            className="rounded-2xl border border-emerald-300/20 light:border-emerald-300 light:shadow-sm p-2.5 sm:p-3"
            // Hardcoded dark inline gradient — intentionally left as-is per theme-system guidance.
            style={{ background: "linear-gradient(160deg,#0c2b3a 0%,#081c26 55%,#040d12 100%)" }}
          >
            <h3 className="mb-2 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold tracking-wide text-emerald-200/90 light:text-emerald-700 uppercase">
              <span className="whitespace-nowrap">🧾 내 수표 ({me.checks.length}장)</span>
              <span className="shrink-0 whitespace-nowrap text-emerald-300 light:text-emerald-600">누적 합계 {formatDollars(me.checks.reduce((s, c) => s + c, 0))}</span>
            </h3>
            {me.checks.length === 0 ? (
              <p className="text-xs text-white/50 light:text-slate-400">아직 판매한 수표가 없습니다.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {[...me.checks]
                  .sort((a, b) => b - a)
                  .map((c, i) => (
                    <CheckCard key={i} value={c} size="sm" />
                  ))}
              </div>
            )}
          </section>

          {!is3D && (
          <section
            className="rounded-2xl border border-emerald-300/20 light:border-emerald-300 light:shadow-sm p-2.5 sm:p-3"
            // Hardcoded dark inline gradient — intentionally left as-is per theme-system guidance.
            style={{ background: "linear-gradient(160deg,#0c2b3a 0%,#081c26 55%,#040d12 100%)" }}
          >
            <h3 className="mb-2 text-[11px] font-semibold tracking-wide text-emerald-200/90 light:text-emerald-700 uppercase">
              🏠 내 부동산 ({me.properties.length}장) — 1장을 뒷면으로 제출하세요
            </h3>
            {me.properties.length === 0 ? (
              <p className="text-xs text-white/50 light:text-slate-400">제출할 부동산이 없습니다.</p>
            ) : (
              submitCards
            )}
            {mySubmission !== undefined && !state.sale.revealed && <p className="mt-2 text-center text-xs text-emerald-300 light:text-emerald-600">✅ 제출 완료 — 다른 플레이어를 기다리는 중...</p>}
          </section>
          )}
        </>
      )}

      {rulebookOpen && <RulebookModal onClose={() => setRulebookOpen(false)} />}

      {/* Phase 1 FX */}
      {passEvents.map((event) => (
        <FlyingPassCard
          key={event.id}
          event={event}
          getAuctionEl={() => auctionRowRef.current}
          getSeatEl={(seat) => seatRowRefs.current.get(seat) ?? null}
          onDone={handlePassDone}
        />
      ))}
      {bidEvents.map((event) => (
        <FlyingBidCoin key={event.id} event={event} getSeatEl={(seat) => seatRowRefs.current.get(seat) ?? null} getPotEl={() => potRef.current} onDone={handleBidDone} />
      ))}
      {winToast && <AuctionWinToast winnerName={winToast.winnerName} card={winToast.card} paid={winToast.paid} onDone={() => setWinToast(null)} />}
    </div>
  );
}
