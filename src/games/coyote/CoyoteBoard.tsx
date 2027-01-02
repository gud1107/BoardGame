"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import dynamic from "next/dynamic";
import Avatar from "@/components/common/Avatar";
import { FRAME_3D_H, useLowDetail, useBoardView } from "@/games/shared/three/viewPref";
import type { CoyoteSeat3D } from "./three/CoyoteTable3D";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { getSoundEngine } from "@/lib/audio/soundEngine";
import { callAs } from "@/lib/audio/seatVoice";
import RulebookModal from "./RulebookModal";
import CoyoteHistoryModal from "./CoyoteHistory";
import CoyoteSoundHud from "./CoyoteSoundHud";
import { getCoyoteSound } from "./coyoteSound";
import { coyoteSoundCues } from "./coyoteWesternScore";
import { CardFace, EliminatedFace, HeartPips } from "./CardArt";
import {
  buildFormulaTerms,
  CardFlipWrapper,
  CardShatterOverlay,
  CoyoteHowlBanner,
  DeathStampOverlay,
  detectCoyoteCallEvent,
  DEATH_SHAKE_CLASS,
  DEATH_SHAKE_MS,
  DEATH_SHATTER_MS,
  DEATH_SKULL_MS,
  FormulaBar,
  justEliminatedSeat,
  MaxZeroSlashOverlay,
  MAXZERO_SLASH_MS,
  PlusOneChanceBadge,
  PlusOneUsedBanner,
  QuestionRevealPopup,
  questionCardSeat,
  QUESTION_POPUP_MS,
  QUESTION_PULSE_CLASS,
  QUESTION_PULSE_MS,
  REVEAL_HOLD_MS,
  detectPlusOneUsedEvent,
} from "./CoyoteEffects";
import {
  computeRankings,
  getPlayerView,
  MIN_OPENING_DECLARE,
  STARTING_HEARTS,
  type Card,
  type CoyoteState,
  type EngineAction,
  type SeatIndex,
} from "./engine";

// three.js only loads when the 3D table is actually shown (🖼️ 2D otherwise / without WebGL).
const CoyoteTable3D = dynamic(() => import("./three/CoyoteTable3D"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-xs text-orange-100/50">3D 테이블 준비 중…</div>,
});

/**
 * Pure game UI + rules driver — same controlled-component contract as every
 * other `<Game>Board.tsx` in this project (state via props only, intent out
 * via `onAction`). Every client holds the FULL state (every seat's forehead
 * card) per this project's lockstep trust model; the "이마 카드" secrecy is
 * enforced only here, purely at render time, via `getPlayerView` (see
 * engine.ts's module doc).
 */
export interface CoyoteBoardProps {
  state: CoyoteState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
}

/** 게임을 끝낸 마지막 승부의 판정 화면을 최종 순위로 넘기기 전 최소한 보여 주는 시간. */
const FINAL_SHOWDOWN_HOLD_MS = 5000;

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000);
}

/**
 * Position of a seat around the round table, relative to the viewer always
 * sitting at the bottom — same technique as avalon/AvalonBoard.tsx's
 * `seatPosition`. At 7-8 players the ellipse widens slightly (45/41 vs
 * 42/38) so the extra seats' cards spread further from the center instead of
 * crowding closer together at the same radius — paired with the taller/wider
 * table container and the smaller "xs" card size below (CoyoteBoard's
 * `compact` branch) per product decision to keep a single ellipse rather than
 * an inner/outer double-ring layout.
 */
function seatPosition(relativeIndex: number, total: number): CSSProperties {
  const angleDeg = 90 + (relativeIndex / total) * 360;
  const angleRad = (angleDeg * Math.PI) / 180;
  const compact = total > 6;
  const radiusX = compact ? 45 : 42;
  const radiusY = compact ? 41 : 38;
  const x = 50 + radiusX * Math.cos(angleRad);
  const y = 50 + radiusY * Math.sin(angleRad);
  return { left: `${x}%`, top: `${y}%`, transform: "translate(-50%, -50%)" };
}

export default function CoyoteBoard({ state, viewerSeat, names, connectedSeats, onAction, onGameEnd }: CoyoteBoardProps) {
  const [rulebookOpen, setRulebookOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = state.resolutionHistory ?? [];
  const { view: boardView, setView: setBoardView, canToggle } = useBoardView("coyote-view");
  const lowDetail = useLowDetail();

  // Same "diff consecutive lockstep snapshots on render" pattern every other
  // Board in this project uses to drive purely cosmetic flourishes — see
  // CoyoteEffects.tsx's module doc.
  const [trackedState, setTrackedState] = useState(state);
  const [howl, setHowl] = useState<{ callerName: string } | null>(null);
  // 2026-09-08 house rule 추가 — 라운드당 1회뿐인 "+1 인상"이 막 소진된
  // 순간을 같은 스냅샷-diff 기법으로 잡아 중앙 경고 배너를 띄운다.
  const [plusOneFx, setPlusOneFx] = useState<{ seatName: string } | null>(null);
  if (trackedState !== state) {
    if (detectCoyoteCallEvent(trackedState, state) && state.lastResolution) {
      setHowl({ callerName: names[state.lastResolution.callerSeat] });
      callAs(state.lastResolution.callerSeat, names[state.lastResolution.callerSeat], "코요테");
    }
    const plusOneSeat = detectPlusOneUsedEvent(trackedState, state);
    if (plusOneSeat !== null) setPlusOneFx({ seatName: names[plusOneSeat] });
    setTrackedState(state);
  }

  // 뷰어 본인의 '+1 인상' 찬스가 이번 라운드에 이미 소진됐다면(house rule,
  // engine.ts 모듈 doc 가정 #7 — 2026-09-08 후속 세션에서 방 전체 1회 제한이
  // 아니라 "좌석별 라운드당 1회"로 스코프가 수정됨) 본인의 다음 선언 최솟값은
  // currentBid+2, 아니라면 currentBid+1 — 라운드 오프닝(currentBid===null)
  // 이라면 MIN_OPENING_DECLARE(1)가 바닥. 다른 좌석이 자기 +1을 썼는지는 이
  // 계산과 전혀 무관하다.
  const viewerPlusOneUsed = state.plusOneUsedSeats.includes(viewerSeat);
  function computeMinDeclare(s: CoyoteState, seat: SeatIndex): number {
    if (s.currentBid === null) return MIN_OPENING_DECLARE;
    return s.currentBid.number + (s.plusOneUsedSeats.includes(seat) ? 2 : 1);
  }

  // The declare-number stepper resets to "the smallest legal declaration"
  // every time it becomes a fresh decision point (a new active seat or a
  // new bid to beat) — adjusted directly during render (React's recommended
  // "state adjustment" pattern), same as dalmuti's selection-reset.
  const turnKey = `${state.activeSeat}-${state.currentBid?.number ?? "none"}-${state.roundNumber}-${state.phase}`;
  const [trackedTurnKey, setTrackedTurnKey] = useState(turnKey);
  const [declareValue, setDeclareValue] = useState(computeMinDeclare(state, viewerSeat));
  if (trackedTurnKey !== turnKey) {
    setTrackedTurnKey(turnKey);
    setDeclareValue(computeMinDeclare(state, viewerSeat));
  }

  // -------------------------------------------------------------------
  // Reveal/showdown sequencing — 카드 공개 → "?" 카드 중앙 대형 팝업 →
  // MAX→0 최대값 슬래시 제거 → 하단 계산식 바 등장, 판정 패널 전체의 3초
  // 최소 유지/스킵. `res` (state.lastResolution) identity가 바뀔 때만(=새
  // "코요테!" 호출마다) 재시작된다 — `howl` 위에서 쓰는 것과 동일한 "연속
  // 스냅샷 diff" 기법.
  // -------------------------------------------------------------------
  const res = state.lastResolution;
  const qSeat = res ? questionCardSeat(res) : null;
  const hasQuestionStage = res !== null && qSeat !== null;
  const hasMaxZeroStage = res !== null && res.maxZeroTarget.card !== null;
  // 탈락(하트 0) 데스 이펙트 — 정확히 한 좌석(있다면)의 하트가 이번 정산으로
  // 0이 됐는지. `state.players`는 하트 차감이 이미 반영된 정산 이후 상태라
  // `justEliminatedSeat`가 매 렌더 순수하게 재계산해도 안전(위 `qSeat`과 같은
  // 패턴) — 게임을 끝내는 마지막 탈락(phase가 곧장 "gameOver"로 전환되는
  // 경우)도 여기서 똑같이 잡힌다.
  const justEliminatedSeatValue = res ? justEliminatedSeat(res, state.players) : null;
  const hasDeathStage = justEliminatedSeatValue !== null;

  const [trackedRes, setTrackedRes] = useState(res);
  const [questionStage, setQuestionStage] = useState<"pulse" | "popup" | "done">("pulse");
  const [maxZeroStage, setMaxZeroStage] = useState<"pending" | "slashing" | "done">("pending");
  const [deathStage, setDeathStage] = useState<"pending" | "shake" | "shatter" | "skull" | "done">("pending");
  const [revealSettled, setRevealSettled] = useState(false);
  const [countingActive, setCountingActive] = useState(false);
  const [showFormula, setShowFormula] = useState(false);
  const [displayedTotal, setDisplayedTotal] = useState(0);
  // 판정 결과(누가 하트를 잃었나)를 좌석/패널에 찍는 시점 — 카운트업이 끝나고
  // 트롬본이 울리는 순간(탈락이면 데스 연출 시작, 스킵이면 즉시)에 맞춘다. 그
  // 전엔 "외친 사람 / 선언한 사람" 역할 표시만 보여서 결과를 미리 스포하지 않는다.
  const [verdictShown, setVerdictShown] = useState(false);
  // 마지막 승부(phase가 곧장 "gameOver")도 일반 판정처럼 테이블+판정 패널로
  // 먼저 보여 주고, FINAL_SHOWDOWN_HOLD_MS가 지나야 "🏆 최종 순위 보기"가 열린다.
  const [finalHoldDone, setFinalHoldDone] = useState(false);
  const [rankingOpen, setRankingOpen] = useState(false);
  const skippedRef = useRef(false);
  // Coyote Sound Suite: whether this resolution's heart-loss trombone already
  // played — the skip button plays it early, the timer must not repeat it.
  const heartStingPlayedRef = useRef(false);
  if (trackedRes !== res) {
    setTrackedRes(res);
    const noSpecialStages = !res || (!hasQuestionStage && !hasMaxZeroStage);
    setQuestionStage(hasQuestionStage ? "pulse" : "done");
    setMaxZeroStage(hasMaxZeroStage ? "pending" : "done");
    setDeathStage(hasDeathStage ? "pending" : "done");
    setRevealSettled(false);
    setVerdictShown(false);
    setFinalHoldDone(false);
    setRankingOpen(false);
    setDisplayedTotal(0);
    setCountingActive(noSpecialStages); // no special-card stage to play -> count up right away
    setShowFormula(noSpecialStages);
  }
  const boardShaking = deathStage === "shake";

  // Stage timers: "?" pulse -> popup (only if a "?" card is in play), then
  // MAX→0 slash (only if that special is in play), then the count-up +
  // formula bar reveal — plus the unified REVEAL_HOLD_MS minimum before
  // "다음 라운드" unlocks. Also owns resetting `skippedRef` for the new
  // resolution (a ref write belongs in an effect/handler, never directly in
  // the render body).
  //
  // 데스 이펙트(타격→파괴→해골)는 이 타임라인과 별도로 시작한다 — "?" 팝업이
  // 있다면(화면 중앙을 이미 차지하고 있으므로) 그게 끝난 직후(1.4초 지점)에,
  // 없다면 곧바로(0.15초) 시작해서 1.5초 안에 끝나므로 최악의 경우도 2.9초로
  // REVEAL_HOLD_MS(3초) 예산 안에 들어간다(MAX→0 슬래시는 카드 위 인라인
  // 오버레이라 전체화면 데스 스탬프와 겹쳐도 무관, 대기시킬 필요 없음).
  useEffect(() => {
    skippedRef.current = false;
    heartStingPlayedRef.current = false;
    if (!res || state.phase === "playing") return;
    const timers: number[] = [];
    let t = 0;
    // Coyote Sound Suite stings ride this same timeline; a skip mutes the
    // special-card chimes still pending (their visuals are skipped too).
    const chime = () => {
      if (!skippedRef.current) getCoyoteSound().specialCard();
    };
    if (hasQuestionStage) {
      timers.push(
        window.setTimeout(() => {
          setQuestionStage("popup");
          chime();
        }, QUESTION_PULSE_MS),
      );
      t = QUESTION_PULSE_MS + QUESTION_POPUP_MS;
      timers.push(window.setTimeout(() => setQuestionStage("done"), t));
    }
    if (hasMaxZeroStage) {
      const slashAt = t;
      timers.push(
        window.setTimeout(() => {
          setMaxZeroStage("slashing");
          chime();
        }, slashAt),
      );
      t = slashAt + MAXZERO_SLASH_MS;
      timers.push(window.setTimeout(() => setMaxZeroStage("done"), t));
    }
    if (hasQuestionStage || hasMaxZeroStage) {
      timers.push(
        window.setTimeout(() => {
          setCountingActive(true);
          setShowFormula(true);
        }, t),
      );
    }
    // x2 / 밤 have no stage of their own — they chime as the formula appears.
    if (res.doubled || res.nightCardHolderSeat !== null) timers.push(window.setTimeout(chime, t));
    // The verdict: the loser's sad trombone once the count-up lands. An
    // elimination skips it — the shake → shatter → skull chain has its own stings.
    if (!hasDeathStage) timers.push(window.setTimeout(playHeartSting, t + 600));
    timers.push(window.setTimeout(() => setVerdictShown(true), t + 600));
    if (hasDeathStage) {
      const deathStartAt = hasQuestionStage ? QUESTION_PULSE_MS + QUESTION_POPUP_MS + 100 : 150;
      timers.push(
        window.setTimeout(() => {
          setDeathStage("shake");
          getSoundEngine().playDeathCardSting();
        }, deathStartAt),
      );
      timers.push(window.setTimeout(() => setDeathStage("shatter"), deathStartAt + DEATH_SHAKE_MS));
      timers.push(window.setTimeout(() => setDeathStage("skull"), deathStartAt + DEATH_SHAKE_MS + DEATH_SHATTER_MS));
      timers.push(window.setTimeout(() => setDeathStage("done"), deathStartAt + DEATH_SHAKE_MS + DEATH_SHATTER_MS + DEATH_SKULL_MS));
    }
    timers.push(window.setTimeout(() => setRevealSettled(true), REVEAL_HOLD_MS));
    if (state.phase === "gameOver") timers.push(window.setTimeout(() => setFinalHoldDone(true), FINAL_SHOWDOWN_HOLD_MS));
    return () => timers.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on `res` identity only, restarts exactly once per new "코요테!" call
  }, [res]);

  // "실제 총합" count-up, 0 -> res.finalTotal over ~550ms once `countingActive`
  // flips true (either immediately, or synced to the "?" card's flip settling).
  useEffect(() => {
    if (!countingActive || !res) return;
    if (skippedRef.current) {
      setDisplayedTotal(res.finalTotal);
      return;
    }
    const target = res.finalTotal;
    const durationMs = 550;
    const start = performance.now();
    let raf = 0;
    function tick(now: number) {
      if (skippedRef.current) {
        setDisplayedTotal(target);
        return;
      }
      const t = Math.min(1, (now - start) / durationMs);
      setDisplayedTotal(Math.round(target * t));
      if (t < 1) raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [countingActive, res]);

  function playHeartSting() {
    if (heartStingPlayedRef.current) return;
    heartStingPlayedRef.current = true;
    getCoyoteSound().loseHeart();
  }

  /** "⏩ 스킵" — 애니메이션을 기다리지 않고 즉시 "?"/MAX 연출을 건너뛴 계산식+하이라이트 완료 화면으로 전환. */
  function handleSkipReveal() {
    if (revealSettled) return;
    skippedRef.current = true;
    if (!hasDeathStage) playHeartSting();
    setQuestionStage("done");
    setMaxZeroStage("done");
    setDeathStage("done");
    setCountingActive(true);
    setShowFormula(true);
    if (res) setDisplayedTotal(res.finalTotal);
    setVerdictShown(true);
    setRevealSettled(true);
  }

  // Coyote Sound Suite (coyoteSound.ts): every client hears every seat's
  // declaration and "코요테!" call — bots and remote players included — from
  // its own consecutive-snapshot diff.
  const soundPrevRef = useRef(state);
  useEffect(() => {
    const prev = soundPrevRef.current;
    soundPrevRef.current = state;
    const sound = getCoyoteSound();
    for (const cue of coyoteSoundCues(prev, state)) sound.playCue(cue);
  }, [state]);
  // Western BGM while a round's bidding is live (and BGM is unmuted in the
  // site settings); it rests through the showdown, whose stings take over.
  const bgmLive = state.phase === "playing";
  useEffect(() => {
    const sound = getCoyoteSound();
    sound.setBgmWanted(bgmLive);
    return () => sound.setBgmWanted(false);
  }, [bgmLive]);

  const rulebookButton = (
    <button
      data-bar-dup="rules"
      onClick={() => setRulebookOpen(true)}
      className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] whitespace-nowrap text-white/60 transition hover:border-white/30 hover:text-white"
    >
      📖 코요테 룰북
    </button>
  );
  const historyButton = history.length > 0 && (
    <button
      onClick={() => setHistoryOpen(true)}
      title="이전 판정 결과 보기"
      className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] whitespace-nowrap text-white/60 transition hover:border-white/30 hover:text-white"
    >
      📜 기록 {history.length}
    </button>
  );
  const historyModal = historyOpen && (
    <CoyoteHistoryModal history={history} names={names} viewerSeat={viewerSeat} gameOver={state.phase === "gameOver"} onClose={() => setHistoryOpen(false)} />
  );

  // ---------------------------------------------------------------------
  // Game over
  // ---------------------------------------------------------------------
  if (state.phase === "gameOver" && (rankingOpen || !res)) {
    const rankings = computeRankings(state);
    const winner = rankings.find((r) => r.rank === 1)!;
    return (
      <div
        className={`relative flex flex-col items-center gap-5 rounded-[28px] border border-black/60 p-6 text-center shadow-[0_25px_60px_-25px_rgba(0,0,0,0.95)] sm:p-8 ${boardShaking ? DEATH_SHAKE_CLASS : ""}`}
        // Hardcoded dark wood-table gradient — deliberately left as-is in light mode (thematic board felt, not UI chrome); direct-child text below is left unstyled too since this backdrop never lightens.
        style={{ background: "linear-gradient(160deg,#2e1a0d 0%,#1a0f08 55%,#0a0704 100%)" }}
      >
        <span className="text-5xl">🐺</span>
        <h2 className="text-2xl font-bold text-amber-100">{names[winner.seat]}님이 최후까지 살아남아 승리했습니다!</h2>
        <p className="text-xs text-white/50">하트를 모두 잃은 다른 플레이어들은 탈락했습니다.</p>
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[360px] border-collapse text-xs">
            <thead>
              <tr className="text-white/50">
                <th className="border-b border-white/10 px-2 py-2 text-left">순위</th>
                <th className="border-b border-white/10 px-2 py-2 text-left">플레이어</th>
                <th className="border-b border-white/10 px-2 py-2 text-left">남은 하트</th>
              </tr>
            </thead>
            <tbody>
              {rankings.map(({ seat, rank }) => {
                const player = state.players.find((p) => p.seat === seat)!;
                return (
                  <tr key={seat} className={rank === 1 ? "bg-amber-400/10" : ""}>
                    <td className="border-b border-white/5 px-2 py-2 text-left font-bold text-amber-200">{rank === 1 ? "🐺 1" : rank}</td>
                    <td className="border-b border-white/5 px-2 py-2 text-left text-white">
                      {rank !== 1 && <span className="mr-1 text-rose-400">💀</span>}
                      {names[seat]}
                      {seat === viewerSeat && <span className="ml-1 text-amber-200">(나)</span>}
                    </td>
                    <td className="border-b border-white/5 px-2 py-2 text-left">
                      <HeartPips hearts={player.hearts} max={STARTING_HEARTS} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {res && (
            <button
              onClick={() => setRankingOpen(false)}
              className="rounded-full border border-white/20 px-4 py-2 text-xs text-white/80 transition hover:border-white/40 hover:text-white"
            >
              🏁 마지막 승부 다시 보기
            </button>
          )}
          {history.length > 0 && (
            <button
              onClick={() => setHistoryOpen(true)}
              className="rounded-full border border-white/20 px-4 py-2 text-xs text-white/80 transition hover:border-white/40 hover:text-white"
            >
              📜 판정 기록 {history.length}판
            </button>
          )}
        </div>
        <button onClick={onGameEnd} className="rounded-full bg-amber-500 px-8 py-3 font-medium text-black transition hover:bg-amber-400">
          결과 확정하고 계속하기
        </button>
        {historyModal}
        {howl && <CoyoteHowlBanner callerName={howl.callerName} onDone={() => setHowl(null)} />}
        {plusOneFx && <PlusOneUsedBanner seatName={plusOneFx.seatName} onDone={() => setPlusOneFx(null)} />}
        {deathStage === "skull" && justEliminatedSeatValue !== null && <DeathStampOverlay name={names[justEliminatedSeatValue]} />}
      </div>
    );
  }

  // ---------------------------------------------------------------------
  // Playing / reveal
  // ---------------------------------------------------------------------
  const seatOrder = Array.from({ length: state.playerCount }, (_, i) => (viewerSeat + i) % state.playerCount);
  const otherSeats = seatOrder.slice(1);
  const view = getPlayerView(state, viewerSeat);
  const cardBySeat = new Map(view.map((v) => [v.seat, v.card]));
  const revealed = state.phase !== "playing";
  const isMyTurn = state.phase === "playing" && state.activeSeat === viewerSeat;
  const minDeclare = computeMinDeclare(state, viewerSeat);
  const canDeclare = isMyTurn && Number.isInteger(declareValue) && declareValue >= minDeclare;
  const canCoyote = isMyTurn && state.currentBid !== null;
  // 7-8인일 때만 카드/이름표를 한 단계 줄여 타원 위 겹침을 방지 — 레이아웃 방식(단일 타원 유지)은
  // 그대로 두고 크기/간격만 반응형으로 축소하는 쪽으로 제품 확정.
  const compact = state.playerCount > 6;
  // The "?" seat's post-resolution card — needed so a MAX→0 target that the
  // engine attributes to "no seat" (module doc assumption #4: the max only
  // existed among "?"-drawn cards, never assigned to a seat in the original
  // deal) still visually strikes the seat now displaying that same card.
  const questionResolvedCard: Card | null = res && qSeat !== null ? (res.extraDrawnCards[res.extraDrawnCards.length - 1] ?? null) : null;

  /** Same per-seat display rules as `renderSeat` below, flattened for the 3D table. */
  function seat3D(seat: SeatIndex): CoyoteSeat3D {
    const player = state.players.find((p) => p.seat === seat)!;
    const isEliminated = player.hearts <= 0;
    const isDyingSeat = isEliminated && seat === justEliminatedSeatValue;
    const settled = isDyingSeat && (deathStage === "skull" || deathStage === "done");
    const isQuestionSeat = revealed && res !== null && seat === qSeat;
    const card = isQuestionSeat && questionStage === "done" ? (res!.extraDrawnCards[res!.extraDrawnCards.length - 1] ?? cardBySeat.get(seat) ?? null) : (cardBySeat.get(seat) ?? null);
    const isMaxZeroSeat =
      revealed && res !== null && res.maxZeroTarget.card !== null && (res.maxZeroTarget.seat === seat || (seat === qSeat && res.maxZeroTarget.card === questionResolvedCard));
    const showRoles = revealed && res !== null;
    const isCaller = showRoles && seat === res!.callerSeat;
    const isBidder = showRoles && seat === res!.bid.seat;
    const isLoser = showRoles && verdictShown && seat === res!.loserSeat;
    return {
      seat,
      name: names[seat] ?? `${seat + 1}번`,
      hearts: player.hearts,
      out: isEliminated && (!isDyingSeat || settled),
      card,
      struck: isMaxZeroSeat && maxZeroStage !== "pending",
      role: isCaller ? "caller" : isBidder ? "bidder" : null,
      verdict: isLoser ? "lost" : showRoles && verdictShown && (isCaller || isBidder) ? "won" : null,
      flashing: isDyingSeat && (deathStage === "shake" || deathStage === "shatter"),
    };
  }

  function renderSeat(seat: SeatIndex, style: CSSProperties, isSelf: boolean) {
    const player = state.players.find((p) => p.seat === seat)!;
    const isActive = state.phase === "playing" && state.activeSeat === seat;

    // 탈락(하트 0) 좌석 — "❓"(자기 자신의 숨겨진 카드용 mystery-back, CardArt.tsx
    // `CardFace`)와 절대 겹치지 않는 고정 해골 표시(`EliminatedFace`)로 렌더링.
    // 이번 정산으로 막 탈락한 좌석(`isDyingSeat`)이면 deathStage가
    // "skull"/"done"에 이르기 전까지는 아래 일반 카드 분기를 그대로 타서(1단계
    // 타격 red-flash, 2단계 파편 파쇄) 이번 라운드의 실제 카드가 잠깐
    // 보였다가 부서지는 연출을 먼저 보여주고, 그 이후(또는 이전 라운드에 이미
    // 탈락한 좌석은 항상)부터 고정 해골로 전환된다.
    const isEliminated = player.hearts <= 0;
    const isDyingSeat = isEliminated && seat === justEliminatedSeatValue;
    const deathTransitionSettled = isDyingSeat && (deathStage === "skull" || deathStage === "done");
    const showPermanentSkull = isEliminated && (!isDyingSeat || deathTransitionSettled);
    const cardFlashingRed = isDyingSeat && deathStage === "shake";
    const cardShattering = isDyingSeat && deathStage === "shatter";

    // "?" 연출 대상 좌석이면 스테이지에 따라 표시 카드를 바꿔치기한다
    // (엔진 state는 그대로 — 순수 표시 레이어 오버라이드). pulse/popup
    // 단계는 원래 "?" 카드를 그대로 보여주고(popup 단계는 중앙 대형
    // 팝업(QuestionRevealPopup)에 시선이 쏠리도록 옅게 dim), done 단계부터
    // 좌석 카드 자체가 실제로 뽑힌 카드(res.extraDrawnCards의 마지막 카드)로
    // 바뀐다.
    const isQuestionSeat = revealed && res && seat === qSeat;
    const showReplacedCard = isQuestionSeat && questionStage === "done";
    const card: Card | null = showReplacedCard
      ? (res!.extraDrawnCards[res!.extraDrawnCards.length - 1] ?? cardBySeat.get(seat) ?? null)
      : (cardBySeat.get(seat) ?? null);
    const pulseActive = isQuestionSeat && questionStage === "pulse";
    const dimmedForPopup = isQuestionSeat && questionStage === "popup";
    const flipKey = showReplacedCard ? `${seat}-${state.roundNumber}-replaced` : `${seat}-${state.roundNumber}-${revealed}`;

    // MAX→0 연출 대상 좌석이면 슬래시 오버레이 + 카드 자체를 저채도 처리.
    // 대상 좌석이 없는 채로("?" 체인에서만 존재하던 카드) 무효화된 경우에도,
    // 그 카드가 지금 "?" 좌석에 치환되어 놓여 있다면 그 좌석에 슬래시를 그린다.
    const isMaxZeroSeat =
      revealed &&
      res &&
      res.maxZeroTarget.card !== null &&
      (res.maxZeroTarget.seat === seat || (seat === qSeat && res.maxZeroTarget.card === questionResolvedCard));
    const maxZeroStruck = isMaxZeroSeat && maxZeroStage !== "pending";

    // 판정 역할 표시 — 누가 "코요테!"를 외쳤고 누구의 선언이 걸렸는지, 그리고
    // (verdictShown 이후) 누가 하트를 잃었는지를 좌석 위에 바로 찍는다.
    const showRoles = revealed && res !== null;
    const isCaller = showRoles && seat === res!.callerSeat;
    const isBidder = showRoles && seat === res!.bid.seat;
    const isLoser = showRoles && verdictShown && seat === res!.loserSeat;
    const isWinner = showRoles && verdictShown && (isCaller || isBidder) && !isLoser;

    return (
      <div key={seat} className="absolute flex flex-col items-center gap-1" style={style}>
        {(isCaller || isBidder) && (
          <span
            className={`pointer-events-none absolute -top-5 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border px-1.5 py-0.5 font-black shadow-lg ${compact ? "text-[8px]" : "text-[10px]"} ${
              isCaller ? "border-rose-300/70 bg-rose-600 text-white" : "border-amber-200/70 bg-amber-400 text-black"
            }`}
            style={{ animation: "coyote-role-tag-in 0.35s ease-out both" }}
          >
            {isCaller ? "🐺 코요테!" : `📢 선언 ${res!.bid.number}`}
          </span>
        )}
        {isLoser && (
          <span
            className={`pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-white bg-rose-600 px-2 py-0.5 font-black text-white shadow-[0_0_18px_rgba(244,63,94,0.9)] ${compact ? "text-xs" : "text-sm"}`}
            style={{ animation: "coyote-heart-loss-pop 0.6s cubic-bezier(.2,1.6,.4,1) both" }}
          >
            💔 −1
          </span>
        )}
        {showPermanentSkull ? (
          <EliminatedFace size={compact ? "xs" : "sm"} />
        ) : (
          <CardFlipWrapper flipKey={flipKey} revealed={revealed}>
            <div
              className={`relative transition-opacity duration-300 ${pulseActive ? QUESTION_PULSE_CLASS : ""} ${dimmedForPopup ? "opacity-20" : ""} ${
                maxZeroStruck ? "opacity-60 grayscale transition-all duration-500" : ""
              }`}
              style={cardFlashingRed ? { animation: "coyote-death-flash 0.35s ease-in-out" } : undefined}
            >
              <CardFace card={card} highlight={isActive} size={compact ? "xs" : "sm"} />
              {maxZeroStruck && <MaxZeroSlashOverlay stage={maxZeroStage === "slashing" ? "slashing" : "done"} />}
              {cardShattering && <CardShatterOverlay />}
            </div>
          </CardFlipWrapper>
        )}
        <div
          className={`flex flex-col items-center gap-0.5 rounded-xl border text-center ${compact ? "max-w-[70px] px-1.5 py-0.5 text-[9px]" : "px-2 py-1 text-[10px]"} ${
            isLoser
              ? "border-rose-400 bg-rose-600/30 ring-2 ring-rose-500/70 light:border-rose-500 light:bg-rose-100"
              : isWinner
                ? "border-emerald-300/70 bg-emerald-500/15 light:border-emerald-500 light:bg-emerald-50"
                : isActive ? "border-amber-300/60 bg-amber-400/10 light:border-amber-400 light:bg-amber-50" : "border-white/10 bg-black/30 light:border-slate-200 light:bg-white/90 light:shadow-sm"
          } ${showPermanentSkull ? "opacity-70" : ""}`}
          style={cardFlashingRed ? { animation: "coyote-death-flash 0.35s ease-in-out" } : undefined}
        >
          <span className="flex max-w-full items-center gap-1 truncate font-semibold text-white/90 light:text-slate-900">
            <Avatar size={compact ? 14 : 16} className={`shrink-0 ${showPermanentSkull ? "opacity-50 grayscale" : ""}`} />
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${connectedSeats.has(seat) ? "bg-emerald-400" : "bg-white/20 light:bg-slate-300"}`} />
            {isActive && <span title="차례">👉</span>}
            <span className="break-keep truncate"><SeatName>{names[seat] ?? ""}</SeatName></span>
            {isSelf && <span className="shrink-0 text-amber-200 light:text-amber-700">(나)</span>}
            {showPermanentSkull && (
              <span className="shrink-0 text-rose-400 light:text-rose-600" title="탈락">
                💀
              </span>
            )}
          </span>
          {!isEliminated && <PlusOneChanceBadge used={state.plusOneUsedSeats.includes(seat)} compact={compact} />}
          <HeartPips hearts={player.hearts} max={STARTING_HEARTS} lostIndex={isLoser ? player.hearts : undefined} />
        </div>
      </div>
    );
  }

  return (
    <div
      onPointerDownCapture={() => getCoyoteSound().unlock()}
      className={`relative flex flex-col gap-3 rounded-[28px] border border-black/60 p-2.5 shadow-[0_25px_60px_-25px_rgba(0,0,0,0.95)] sm:p-4 ${boardShaking ? DEATH_SHAKE_CLASS : ""}`}
      // Hardcoded dark wood-table gradient — deliberately left as-is in light mode (thematic board felt, not UI chrome); direct-child text/header below is left unstyled too since this backdrop never lightens.
      style={{ background: "linear-gradient(160deg,#3a2410 0%,#20140a 45%,#0d0805 100%)" }}
    >
      <MyTurnOverlay isMyTurn={isMyTurn} />
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-orange-100/70">
        <span>
          {state.playerCount}인 · {state.roundNumber}라운드 · 하트 {STARTING_HEARTS}개 모두 잃으면 탈락
        </span>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {canToggle && (
            <button
              onClick={() => setBoardView(boardView === "3d" ? "2d" : "3d")}
              className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] whitespace-nowrap text-white/60 transition hover:border-white/30 hover:text-white"
            >
              {boardView === "3d" ? "🖼️ 2D로" : "🧊 3D로"}
            </button>
          )}
          {historyButton}
          <CoyoteSoundHud />
          {rulebookButton}
        </div>
      </div>

      {/* Round table: every seat's forehead card placed around an ellipse, viewer at the bottom. Widens for 7-8 players (see `compact`) so seatPosition's slightly larger radius has more physical room to spread cards apart. */}
      {boardView === "3d" ? (
        <div className={`relative z-10 w-full overflow-hidden rounded-2xl border border-black/50 ${FRAME_3D_H}`}>
          <CoyoteTable3D
            playerCount={state.playerCount}
            viewerSeat={viewerSeat}
            seats={seatOrder.map(seat3D)}
            activeSeat={state.phase === "playing" ? state.activeSeat : null}
            revealed={revealed}
            roundNumber={state.roundNumber}
            currentBid={state.currentBid ? { seat: state.currentBid.seat, number: state.currentBid.number } : null}
            maxHearts={STARTING_HEARTS}
            key={lowDetail ? "low" : "high"}
            lowDetail={lowDetail}
          />
          {state.phase === "playing" && (
            <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-[11px] whitespace-nowrap text-orange-100/80">
              내 이마 카드는 나만 못 봐요 🤫 · 드래그로 둘러보기
            </span>
          )}
        </div>
      ) : (
        <div className={`relative z-10 mx-auto w-full ${compact ? "h-[320px] max-w-lg sm:h-[380px]" : "h-[280px] max-w-md sm:h-[320px]"}`}>
          <div className="absolute inset-[10%] rounded-[50%] border-4 border-orange-900/50 bg-gradient-to-b from-orange-950/50 to-black/70 shadow-inner" />
          {renderSeat(viewerSeat, seatPosition(0, state.playerCount), true)}
          {otherSeats.map((seat, i) => renderSeat(seat, seatPosition(i + 1, state.playerCount), false))}
        </div>
      )}

      {/* Bidding phase */}
      {state.phase === "playing" && (
        <div className="relative z-10 flex flex-col items-center gap-2 rounded-xl border border-white/10 bg-black/30 p-3 text-center light:border-slate-200 light:bg-white/90 light:shadow-sm">
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-orange-100/80 light:text-slate-600">
            {state.currentBid ? (
              <span className="break-keep">
                현재 선언: <span className="text-lg font-bold text-amber-300 light:text-amber-700">{state.currentBid.number}</span> ({names[state.currentBid.seat]}
                님)
              </span>
            ) : (
              <span className="break-keep">
                아직 선언이 없습니다 — {names[state.activeSeat]}님이 {MIN_OPENING_DECLARE} 이상의 숫자로 첫 선언을 합니다.
              </span>
            )}
          </div>
          {isMyTurn ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs font-medium text-amber-200 light:text-amber-700">🫵 당신 차례입니다!</p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setDeclareValue((n) => Math.max(minDeclare, n - 1))}
                  className="h-8 w-8 rounded-full border border-white/15 text-white/80 hover:border-white/30 light:border-slate-300 light:text-slate-700 light:hover:border-slate-400"
                >
                  −
                </button>
                <input
                  type="number"
                  value={declareValue}
                  onChange={(e) => setDeclareValue(Number(e.target.value))}
                  title={viewerPlusOneUsed ? "회원님은 이번 라운드 '+1 찬스'를 이미 사용하셨습니다. +2 이상 올려야 합니다!" : undefined}
                  className={`w-20 rounded-lg border bg-white/5 px-2 py-1 text-center text-lg font-bold text-white focus:outline-none light:bg-white light:text-slate-900 ${
                    declareValue < minDeclare
                      ? "border-rose-400/70 focus:border-rose-400 light:border-rose-500 light:focus:border-rose-500"
                      : "border-white/15 focus:border-amber-400 light:border-slate-300 light:focus:border-amber-500"
                  }`}
                />
                <button
                  onClick={() => setDeclareValue((n) => n + 1)}
                  title={viewerPlusOneUsed ? "회원님은 이번 라운드 '+1 찬스'를 이미 사용하셨습니다. +2 이상 올려야 합니다!" : undefined}
                  className="h-8 w-8 rounded-full border border-white/15 text-white/80 hover:border-white/30 light:border-slate-300 light:text-slate-700 light:hover:border-slate-400"
                >
                  +
                </button>
              </div>
              {declareValue < minDeclare && (
                <p className="break-keep text-[11px] text-rose-300 light:text-rose-600">
                  {state.currentBid === null
                    ? `최초 선언은 ${MIN_OPENING_DECLARE} 이상만 가능합니다 (음수/0 불가).`
                    : viewerPlusOneUsed && declareValue === state.currentBid.number + 1
                      ? `회원님은 이번 라운드 "+1 찬스"를 이미 사용하셨습니다. +2 이상 올려야 합니다!`
                      : `현재 선언(${state.currentBid.number})보다 커야 합니다.`}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  disabled={!canDeclare}
                  onClick={() => onAction({ type: "declare", seat: viewerSeat, number: declareValue })}
                  className="rounded-full bg-amber-500 px-5 py-2 text-xs font-bold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  📢 선언하기
                </button>
                <button
                  disabled={!canCoyote}
                  onClick={() => onAction({ type: "coyote", seat: viewerSeat })}
                  className="rounded-full bg-rose-600 px-5 py-2 text-xs font-bold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  🐺 코요테!
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-white/50 light:text-slate-500">{names[state.activeSeat]}님의 차례를 기다리는 중...</p>
          )}
        </div>
      )}

      {/* Reveal / showdown — 보드게임허브 공통 규격: 카드 공개(→"?" 팝업 →MAX
          슬래시→계산식 순서로 이어지는 연출 포함)는 최소 REVEAL_HOLD_MS(3초)간
          유지되며, 그동안 "다음 라운드" 대신 "⏩ 스킵" 버튼만 노출된다(클릭 시
          handleSkipReveal이 즉시 최종 계산식+하이라이트 완료 화면으로 전환). */}
      {state.phase !== "playing" && res && (
        <div className="relative z-10 flex flex-col gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-center text-xs light:border-rose-300 light:bg-rose-50">
          {state.phase === "gameOver" && <p className="text-sm font-black tracking-wide text-amber-200 light:text-amber-700">🏁 마지막 승부</p>}
          <ShowdownMatchup
            callerName={names[res.callerSeat]}
            bidderName={names[res.bid.seat]}
            bidNumber={res.bid.number}
            verdict={verdictShown ? (res.loserWasBidder ? "bidder" : "caller") : null}
            viewerRole={res.callerSeat === viewerSeat ? "caller" : res.bid.seat === viewerSeat ? "bidder" : null}
            myCard={viewerSeat === qSeat ? (questionResolvedCard ?? res.tableCards[viewerSeat]) : (res.tableCards[viewerSeat] ?? null)}
          />
          {res.nightCardHolderSeat !== null && state.phase === "reveal" && <p className="break-keep text-white/60 light:text-slate-500">🌙 {names[res.nightCardHolderSeat]}님이 다음 라운드의 선이 됩니다</p>}
          <p className={`break-keep font-semibold text-white transition-opacity light:text-slate-900 ${verdictShown ? "opacity-100" : "opacity-0"}`}>
            {res.loserWasBidder
              ? `${names[res.bid.seat]}님이 오버 배팅으로 하트 1개를 잃었습니다.`
              : `${names[res.callerSeat]}님이 잘못된 코요테 외침으로 하트 1개를 잃었습니다.`}
          </p>
          {justEliminatedSeatValue !== null && (deathStage === "skull" || deathStage === "done") && (
            <p className="break-keep font-black tracking-wide text-rose-300 [text-shadow:0_0_10px_rgba(244,63,94,0.75)] light:text-rose-600">
              💀 {names[justEliminatedSeatValue]}님이 마지막 하트를 잃고 탈락했습니다!
            </p>
          )}
          {showFormula && (
            <FormulaBar
              terms={buildFormulaTerms(res)}
              doubled={res.doubled}
              finalTotal={res.finalTotal}
              revealedTotal={displayedTotal}
              bidNumber={res.bid.number}
              callerWon={res.loserWasBidder}
            />
          )}
          {state.phase === "gameOver" && (
            <button
              disabled={!finalHoldDone}
              onClick={() => setRankingOpen(true)}
              className="relative mx-auto mt-1 overflow-hidden rounded-full bg-amber-500 px-6 py-2 text-xs font-bold text-black transition hover:bg-amber-400 disabled:cursor-wait disabled:bg-amber-500/40 disabled:text-black/60"
            >
              {!finalHoldDone && (
                <span
                  aria-hidden
                  className="absolute inset-0 origin-left bg-amber-400/70"
                  style={{ animation: `coyote-hold-fill ${FINAL_SHOWDOWN_HOLD_MS}ms linear both` }}
                />
              )}
              <span className="relative">🏆 최종 순위 보기</span>
            </button>
          )}
          {state.phase === "gameOver" && revealSettled ? null : revealSettled ? (
            <button
              onClick={() => onAction({ type: "continue", seed: randomSeed() })}
              className="mx-auto mt-1 rounded-full bg-amber-500 px-6 py-2 text-xs font-bold text-black transition hover:bg-amber-400"
            >
              ▶️ 다음 라운드
            </button>
          ) : (
            <button
              onClick={handleSkipReveal}
              className="mx-auto mt-1 touch-manipulation rounded-full border border-white/20 bg-black/30 px-6 py-2 text-xs font-bold text-white/80 transition select-none hover:border-white/40 hover:text-white light:border-slate-300 light:bg-white light:text-slate-700 light:hover:border-slate-400 light:hover:text-slate-900"
            >
              ⏩ 스킵
            </button>
          )}
        </div>
      )}

      {rulebookOpen && <RulebookModal onClose={() => setRulebookOpen(false)} />}
      {historyModal}
      {howl && <CoyoteHowlBanner callerName={howl.callerName} onDone={() => setHowl(null)} durationMs={1300} />}
      {plusOneFx && <PlusOneUsedBanner seatName={plusOneFx.seatName} onDone={() => setPlusOneFx(null)} />}
      {questionStage === "popup" && res && qSeat !== null && (
        <QuestionRevealPopup card={res.extraDrawnCards[res.extraDrawnCards.length - 1] ?? res.tableCards[qSeat]} />
      )}
      {deathStage === "skull" && justEliminatedSeatValue !== null && <DeathStampOverlay name={names[justEliminatedSeatValue]} />}
    </div>
  );
}

/**
 * 판정 패널 상단의 "외친 사람 vs 선언한 사람" 대진표 — 문장만으로는 누가
 * 누구를 지목했고 누가 졌는지 한눈에 안 들어와서, 두 사람을 양쪽 카드로
 * 나란히 놓고 결과가 나오면 진 쪽에 💔 하트 −1, 이긴 쪽에 ✓ 를 찍는다.
 */
function ShowdownMatchup({
  callerName,
  bidderName,
  bidNumber,
  verdict,
  viewerRole,
  myCard,
}: {
  callerName: string;
  bidderName: string;
  bidNumber: number;
  /** 하트를 잃은 쪽 — null이면 아직 판정 전(카운트업 중). */
  verdict: "caller" | "bidder" | null;
  /** 내가 대진표의 어느 쪽인지 — null이면 구경하는 생존자(대진표 아래 줄로 보여 줌). */
  viewerRole: "caller" | "bidder" | null;
  /** 내 이마 카드("?"였다면 바뀐 카드) — 탈락해서 카드가 없으면 null. */
  myCard: Card | null;
}) {
  // 판정이 찍힌 뒤 "판정 승리 / 하트 −1" 아래로 내 이마 카드가 떨어져 내려온다 —
  // 라운드 내내 못 본 내 숫자를 결과와 같이 바로 확인하게.
  const showMyCard = verdict !== null && myCard !== null;
  const myCardDrop = (
    <div className="mt-1 flex flex-col items-center gap-0.5" style={{ animation: "coyote-my-card-drop 0.55s cubic-bezier(.2,1.4,.4,1) 0.25s both" }}>
      <span className="text-[10px] font-bold text-orange-100/80 light:text-slate-600">👀 내 숫자</span>
      <CardFace card={myCard} size="sm" highlight />
    </div>
  );
  function side(role: "caller" | "bidder") {
    const lost = verdict === role;
    const won = verdict !== null && !lost;
    const isCaller = role === "caller";
    return (
      <div
        className={`relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl border-2 px-2 py-2 transition-all duration-300 ${
          lost
            ? "border-rose-400 bg-rose-600/30 light:border-rose-500 light:bg-rose-100"
            : won
              ? "border-emerald-300/70 bg-emerald-500/15 light:border-emerald-500 light:bg-emerald-50"
              : isCaller
                ? "border-rose-300/40 bg-black/30 light:border-rose-200 light:bg-white"
                : "border-amber-300/40 bg-black/30 light:border-amber-200 light:bg-white"
        }`}
      >
        <span className={`text-[10px] font-bold ${isCaller ? "text-rose-200 light:text-rose-700" : "text-amber-200 light:text-amber-700"}`}>
          {isCaller ? "🐺 코요테! 외침" : "📢 선언"}
        </span>
        <span className="max-w-full truncate text-sm font-black text-white light:text-slate-900">{isCaller ? callerName : bidderName}</span>
        {!isCaller && <span className="text-lg leading-none font-black text-amber-300 light:text-amber-700">{bidNumber}</span>}
        {lost && (
          <span
            className="mt-0.5 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-black text-white shadow-[0_0_12px_rgba(244,63,94,0.8)]"
            style={{ animation: "coyote-heart-loss-pop 0.6s cubic-bezier(.2,1.6,.4,1) both" }}
          >
            💔 하트 −1
          </span>
        )}
        {won && <span className="mt-0.5 text-xs font-bold text-emerald-300 light:text-emerald-700">✓ 판정 승리</span>}
        {showMyCard && viewerRole === role && myCardDrop}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-stretch gap-2">
        {side("caller")}
        <span className="self-center text-xs font-black text-white/50 light:text-slate-400">VS</span>
        {side("bidder")}
      </div>
      {showMyCard && viewerRole === null && myCardDrop}
    </div>
  );
}
