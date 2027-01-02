"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Avatar from "@/components/common/Avatar";
import { Frame3D, Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import { getSoundEngine } from "@/lib/audio/soundEngine";
import {
  ANSWER_COOLDOWN_MS,
  MAX_HIDDEN_QUESTIONS,
  canAskQuestion,
  canSubmitAnswer,
  cooldownRemainingMs,
  visibleQuestionText,
  type EngineAction,
  type GameState,
  type QuestionMode,
  type Seat,
} from "./engine";
import { getScenario } from "./scenarios";
import InvestigationPanel from "./InvestigationPanel";
import GameReviewModal, { type AnswerReviewItem, type YellowReviewItem } from "./GameReviewModal";
import RulebookModal from "./RulebookModal";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { getHillOfTruthBgm } from "./hillOfTruthBgm";

// three.js only loads when the 3D interrogation room is shown (🖼️ 2D otherwise / without WebGL).
const HillTable3D = dynamic(() => import("./three/HillTable3D"), { ssr: false, loading: () => <Loading3D /> });

const VERDICT_META = {
  green: { label: "초록불", ring: "shadow-[0_0_28px_8px_rgba(52,211,153,0.55)]", dot: "bg-emerald-400" },
  yellow: { label: "노란불", ring: "shadow-[0_0_28px_8px_rgba(250,204,21,0.55)]", dot: "bg-amber-400" },
  red: { label: "빨간불", ring: "shadow-[0_0_28px_8px_rgba(244,63,94,0.55)]", dot: "bg-rose-500" },
} as const;

function SignalLight({ verdict, flashKey }: { verdict: "green" | "yellow" | "red" | null; flashKey: number }) {
  const lights: ("red" | "yellow" | "green")[] = ["red", "yellow", "green"];
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-3 rounded-3xl border border-white/10 bg-slate-900/80 px-5 py-4 light:border-slate-200 light:bg-white/90 light:shadow-sm">
        {lights.map((color) => {
          const isLit = verdict === color;
          return (
            <span
              key={`${color}-${flashKey}`}
              className={`h-9 w-9 rounded-full border-2 border-white/10 transition-all light:border-slate-200 ${
                isLit ? `${VERDICT_META[color].dot} ${VERDICT_META[color].ring} hill-of-truth-light-flash` : "bg-white/5 light:bg-slate-100"
              }`}
            />
          );
        })}
      </div>
      <p className="break-keep text-xs font-semibold text-white/50 light:text-slate-500">{verdict ? `딜러 판정: ${VERDICT_META[verdict].label}` : "딜러 대기 중"}</p>
    </div>
  );
}

export interface HillOfTruthBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  avatars?: Record<Seat, string | null | undefined>;
  connectedSeats: Set<Seat>;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
}

export default function HillOfTruthBoard({
  state,
  viewerSeat,
  names,
  avatars,
  connectedSeats,
  nowMs,
  onAction,
  onGameEnd,
}: HillOfTruthBoardProps) {
  // Truth Seeker BGM (hillOfTruthBgm.ts) — procedural noir lounge while the questioning runs.
  useSuiteBgm(getHillOfTruthBgm, state.phase === "playing");
  const scenario = getScenario(state.scenarioId);
  const board3d = useBoardView("hill-of-truth-view");
  const lowDetail = useLowDetail();
  const [askText, setAskText] = useState("");
  const [askMode, setAskMode] = useState<QuestionMode>("public");
  const [answerText, setAnswerText] = useState("");
  const [rulebookOpen, setRulebookOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewAutoShownRef = useRef(false);
  // 2026-09-10 세션 신설 — 오답 정답 선언 연출(§3): 화면 전체 흔들림 + 2단계 배너.
  // `declarationAlert`는 전원의 화면에서 answerLog 성장을 감지해 동일하게 뜬다(질문
  // 판정 사운드와 동일한 "상태 변화 자체를 감지" 컨벤션 — 선언한 본인의 dispatch에만
  // 의존하지 않아, 다른 참가자 화면에도 그대로 공개 동기화된다).
  const [isWrongAnswerShaking, setIsWrongAnswerShaking] = useState(false);
  const [declarationAlert, setDeclarationAlert] = useState<{ playerName: string; stage: 1 | 2 } | null>(null);

  // `names`는 부모(HillOfTruthGame)의 `gameState` 의존 useMemo라 매 액션마다 새
  // 레퍼런스로 바뀐다 — 아래 오답 선언 이펙트의 의존성 배열에 그대로 넣으면, 무관한
  // 다음 액션(예: 봇의 질문 하나)이 들어올 때마다 이펙트가 재실행→클린업되어 이미
  // 예약해둔 흔들림/2단계 배너 타이머가 도중에 취소돼버린다(라이브 브라우저 검증에서
  // 실제로 재현: 오답 직후 2번째 단계 "틀렸습니다!"가 끝내 안 뜸). ref로 최신값만
  // 들고 있고, 이펙트 자체는 `names`를 구독하지 않는다.
  const namesRef = useRef(names);
  useEffect(() => {
    namesRef.current = names;
  }, [names]);

  const isMyTurn = state.phase === "playing" && state.turnOrder[state.turnIndex] === viewerSeat;
  const myPlayer = state.players.find((p) => p.seat === viewerSeat)!;
  const hiddenRemaining = MAX_HIDDEN_QUESTIONS - myPlayer.hiddenQuestionsUsed;
  const cooldownMs = cooldownRemainingMs(state, viewerSeat, nowMs);
  const cooldownSeconds = Math.ceil(cooldownMs / 1000);
  const canSubmit = canSubmitAnswer(state, viewerSeat, nowMs);
  const canAskPublic = canAskQuestion(state, viewerSeat, "public");
  const canAskHidden = canAskQuestion(state, viewerSeat, "hidden");

  const latestEntry = state.questionLog[state.questionLog.length - 1] ?? null;

  // 판정 색상이 새로 나올 때마다(로그 길이 변화) 전원의 화면에서 동일하게 사운드 재생 —
  // dalmuti의 "상태 변화 자체를 감지해 재생" 컨벤션과 동일(본인 dispatch에만 의존하지 않음).
  const lastPlayedLenRef = useRef(state.questionLog.length);
  useEffect(() => {
    if (state.questionLog.length <= lastPlayedLenRef.current) {
      lastPlayedLenRef.current = state.questionLog.length;
      return;
    }
    lastPlayedLenRef.current = state.questionLog.length;
    const verdict = latestEntry?.verdict;
    const engine = getSoundEngine();
    if (verdict === "green") engine.playCorrectDing();
    else if (verdict === "red") engine.playWrongBuzz();
    else if (verdict === "yellow") engine.playTieSpark();
  }, [state.questionLog.length, latestEntry]);

  // 게임이 끝나면 노란불 복기 리포트를 자동으로 1회만 연다.
  useEffect(() => {
    if (state.phase === "ended" && !reviewAutoShownRef.current) {
      reviewAutoShownRef.current = true;
      setReviewOpen(true);
    }
  }, [state.phase]);

  // 오답 정답 선언 연출(§3, 2026-09-10 세션) — answerLog 성장을 감지해, 방금
  // 추가된 시도가 오답이면 화면 흔들림 + 둔탁한 경고음 + 2단계 배너("정답 선언을
  // 했습니다" → 1초 뒤 "틀렸습니다!")를 전원의 화면에서 동일하게 재생한다. 정답
  // 시도(게임 종료)는 이미 별도의 승리 연출이 있으므로 여기서는 건드리지 않는다.
  const lastAnswerLenRef = useRef(state.answerLog.length);
  useEffect(() => {
    if (state.answerLog.length <= lastAnswerLenRef.current) {
      lastAnswerLenRef.current = state.answerLog.length;
      return;
    }
    lastAnswerLenRef.current = state.answerLog.length;
    const latestAttempt = state.answerLog[state.answerLog.length - 1];
    if (!latestAttempt || latestAttempt.correct) return;

    const playerName = namesRef.current[latestAttempt.seat] ?? `${latestAttempt.seat + 1}번`;
    // setState를 이펙트 본문에서 동기 호출하지 않고 타이머 콜백 안으로 미룬다 —
    // `react-hooks/set-state-in-effect`(cascading-render) 관례, ResponseModal.tsx의
    // `ResponseGauge`와 동일한 해법(0ms 타이머도 "다음 틱" 콜백이라 문제 없음).
    const startTimer = setTimeout(() => {
      getSoundEngine().playDeclarationFailBuzzer();
      setIsWrongAnswerShaking(true);
      setDeclarationAlert({ playerName, stage: 1 });
    }, 0);
    const shakeTimer = setTimeout(() => setIsWrongAnswerShaking(false), 500);
    const stage2Timer = setTimeout(() => setDeclarationAlert({ playerName, stage: 2 }), 1000);
    const clearTimer = setTimeout(() => setDeclarationAlert(null), 3200);
    return () => {
      clearTimeout(startTimer);
      clearTimeout(shakeTimer);
      clearTimeout(stage2Timer);
      clearTimeout(clearTimer);
    };
  }, [state.answerLog]);

  function submitAsk() {
    const text = askText.trim();
    if (!text) return;
    onAction({ type: "ASK_QUESTION", seat: viewerSeat, mode: askMode, text, atMs: 0 });
    setAskText("");
  }

  function submitAnswer() {
    const text = answerText.trim();
    if (!text) return;
    onAction({ type: "SUBMIT_ANSWER", seat: viewerSeat, text, atMs: 0 });
    setAnswerText("");
  }

  function pass() {
    onAction({ type: "PASS_TURN", seat: viewerSeat, atMs: 0 });
  }

  const reviewItems: YellowReviewItem[] = state.questionLog
    .filter((e) => e.verdict === "yellow")
    .map((entry) => ({ entry, askerName: names[entry.seat] ?? `${entry.seat + 1}번` }));

  // 🎯 정답 선언 히스토리 — 종합 복기 모달의 두 번째 탭(GameReviewModal.tsx)에 그대로 전달.
  const answerReviewItems: AnswerReviewItem[] = state.answerLog.map((entry) => ({
    entry,
    name: names[entry.seat] ?? `${entry.seat + 1}번`,
    avatar: avatars?.[entry.seat],
  }));

  return (
    <div className={`flex flex-col gap-4 pb-28 ${isWrongAnswerShaking ? "hill-of-truth-screen-shake" : ""}`}>
      <MyTurnOverlay isMyTurn={isMyTurn} />
      {declarationAlert && (
        <div className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-rose-500/80 bg-slate-900 px-6 py-5 text-center shadow-2xl light:bg-white light:shadow-lg">
            <p className="break-keep text-sm font-bold text-amber-400 light:text-amber-700">
              ⚠️ {declarationAlert.playerName}님이 정답 선언을 했습니다.
            </p>
            {declarationAlert.stage === 2 && (
              <p className="hill-of-truth-fail-glow break-keep text-2xl font-black tracking-wider text-rose-500">
                ❌ 틀렸습니다! (오답 페널티 적용)
              </p>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white/60 light:bg-slate-200 light:text-slate-600">
            {scenario.type === "A" ? "🎬 유형 A · 원작 헌정" : "📚 유형 B · 검증 시나리오"}
          </span>
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
              state.difficulty === "LV3"
                ? "bg-fuchsia-500/15 text-fuchsia-200 light:bg-fuchsia-100 light:text-fuchsia-700"
                : state.difficulty === "LV2"
                  ? "bg-cyan-500/15 text-cyan-200 light:bg-cyan-100 light:text-cyan-700"
                  : "bg-white/10 text-white/60 light:bg-slate-200 light:text-slate-600"
            }`}
          >
            {state.difficulty === "LV3" ? "🔴 Lv.3 하드코어" : state.difficulty === "LV2" ? "🟡 Lv.2 심화" : "🟢 Lv.1 기본"}
          </span>
        </div>
        <span className="flex items-center gap-1.5 text-white/70 light:text-slate-600">
        <ViewToggle board={board3d} />
        <SuiteSoundHud suite={getHillOfTruthBgm} icon="🕵️" label="Truth Seeker" preview="preview" showSfx={false} />
        <button
          data-bar-dup="rules"
          onClick={() => setRulebookOpen(true)}
          className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600 light:hover:border-slate-400"
        >
          📖 룰북
        </button>
        </span>
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 light:border-slate-200 light:bg-white light:shadow-sm">
        <h2 className="break-keep text-lg font-black text-white light:text-slate-900">{scenario.title}</h2>
        <p className="mt-1.5 break-keep text-sm leading-relaxed text-white/60 light:text-slate-600">{scenario.synopsis}</p>
      </div>

      {board3d.view === "3d" && (
        <Frame3D hint="히든 질문은 판정 색만 공개 🔒 · 드래그로 둘러보기">
          <HillTable3D
            order={[...state.turnOrder]}
            viewerSeat={viewerSeat}
            seats={state.turnOrder.map((seat) => {
              const player = state.players.find((p) => p.seat === seat)!;
              const recent = state.questionLog.slice(-Math.max(2, Math.min(4, state.seatCount)));
              const q = [...recent].reverse().find((e) => e.seat === seat);
              const lastAnswer = state.answerLog[state.answerLog.length - 1];
              return {
                seat,
                name: names[seat] ?? `${seat + 1}번`,
                question: q ? { text: visibleQuestionText(q, viewerSeat, state.phase) ?? "", hidden: q.mode === "hidden" && !visibleQuestionText(q, viewerSeat, state.phase), verdict: q.verdict, key: q.id } : null,
                coolingDown: player.cooldownUntilMs !== null && player.cooldownUntilMs > nowMs,
                wrongRecently: !!lastAnswer && lastAnswer.seat === seat && !lastAnswer.correct && lastAnswer.turnNumber >= state.turnNumber - 1,
                away: !connectedSeats.has(seat),
              };
            })}
            activeSeat={state.phase === "playing" ? state.turnOrder[state.turnIndex] : null}
            verdict={latestEntry?.verdict ?? null}
            verdictKey={state.questionLog.length}
            winnerSeat={state.winnerSeat}
            title={scenario.title}
            overview={state.phase === "ended"}
            lowDetail={lowDetail}
          />
        </Frame3D>
      )}

      {board3d.view === "2d" && (
      <div className="flex flex-wrap gap-2">
        {state.turnOrder.map((seat) => {
          const player = state.players.find((p) => p.seat === seat)!;
          const active = state.phase === "playing" && state.turnOrder[state.turnIndex] === seat;
          const connected = connectedSeats.has(seat);
          return (
            <div
              key={seat}
              className={`flex items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs ${
                active ? "border-cyan-400/60 bg-cyan-400/10" : "border-white/10 bg-white/[0.02] light:border-slate-200 light:bg-white"
              }`}
            >
              <div className="relative">
                <Avatar src={avatars?.[seat]} size={26} />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-slate-950 light:border-white ${connected ? "bg-emerald-400" : "bg-white/20 light:bg-slate-300"}`}
                />
              </div>
              <span className={`break-keep font-semibold ${active ? "text-cyan-200 light:text-cyan-700" : "text-white/70 light:text-slate-600"}`}>
                {seat === viewerSeat ? `나 (${names[seat]})` : names[seat]}
              </span>
              {seat === viewerSeat && (
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/50 light:bg-slate-200 light:text-slate-500">🔒{player.hiddenQuestionsUsed}/{MAX_HIDDEN_QUESTIONS}</span>
              )}
            </div>
          );
        })}
      </div>

      )}

      {board3d.view === "2d" && <SignalLight verdict={latestEntry?.verdict ?? null} flashKey={state.questionLog.length} />}

      <div className="flex max-h-64 flex-col-reverse gap-2 overflow-y-auto rounded-2xl border border-white/10 bg-black/20 p-3 light:border-slate-200 light:bg-slate-50">
        {state.questionLog.length === 0 && <p className="break-keep text-center text-xs text-white/50 light:text-slate-400">아직 나온 질문이 없습니다.</p>}
        {[...state.questionLog].reverse().map((entry) => {
          const text = visibleQuestionText(entry, viewerSeat, state.phase);
          const masked = entry.mode === "hidden" && !text;
          const meta = VERDICT_META[entry.verdict];
          return (
            <div key={entry.id} className="flex items-start gap-2 rounded-xl bg-white/[0.02] px-3 py-2 light:border light:border-slate-200 light:bg-white light:shadow-sm">
              <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${meta.dot}`} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/55 light:text-slate-400">
                  <span className="break-keep font-semibold text-white/60 light:text-slate-600">{names[entry.seat] ?? `${entry.seat + 1}번`}</span>
                  {entry.mode === "hidden" && <span className="rounded bg-white/10 px-1.5 py-0.5 light:bg-slate-200 light:text-slate-700">🔒 히든</span>}
                  <span>{meta.label}</span>
                </p>
                <p className="break-keep text-sm text-white/85 light:text-slate-800">{masked ? "🔒 비공개 질문입니다 (판정 색상만 공개)" : text}</p>
                {state.phase === "ended" && entry.verdict === "yellow" && entry.yellowDetail && (
                  <p className="mt-1 break-keep rounded bg-amber-400/10 px-2 py-1 text-[11px] text-amber-200/80 light:bg-amber-50 light:text-amber-800">🟡 {entry.yellowDetail}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {state.phase === "playing" && (
        <div className={`flex flex-col gap-3 rounded-2xl border p-4 ${isMyTurn ? "border-cyan-400/40 bg-cyan-400/[0.04]" : "border-white/10 bg-white/[0.02] light:border-slate-200 light:bg-white"}`}>
          <p className="break-keep text-sm font-bold text-white light:text-slate-900">
            {isMyTurn ? "🎯 당신의 차례입니다" : `⏳ ${names[state.turnOrder[state.turnIndex]] ?? "상대"}님의 차례를 기다리는 중...`}
          </p>

          {isMyTurn && (
            <>
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex overflow-hidden rounded-full border border-white/15 text-xs light:border-slate-300">
                    <button
                      onClick={() => setAskMode("public")}
                      className={`px-3 py-1.5 font-semibold ${askMode === "public" ? "bg-cyan-500 text-slate-950" : "text-white/60 light:text-slate-500"}`}
                    >
                      🌐 공개
                    </button>
                    <button
                      onClick={() => setAskMode("hidden")}
                      disabled={!canAskHidden}
                      className={`px-3 py-1.5 font-semibold disabled:opacity-30 ${askMode === "hidden" ? "bg-fuchsia-500 text-slate-950" : "text-white/60 light:text-slate-500"}`}
                    >
                      🔒 히든
                    </button>
                  </div>
                  <span className="break-keep text-[11px] text-white/50 light:text-slate-500">히든 질문 {hiddenRemaining}/{MAX_HIDDEN_QUESTIONS}회 남음</span>
                </div>
                <div className="flex gap-2">
                  <input
                    value={askText}
                    onChange={(e) => setAskText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) submitAsk();
                    }}
                    placeholder="예: 범인은 OO입니까?"
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/25 focus:border-cyan-400 focus:outline-none light:border-slate-300 light:bg-white light:text-slate-900 light:placeholder:text-slate-400"
                  />
                  <button
                    onClick={submitAsk}
                    disabled={(askMode === "public" ? !canAskPublic : !canAskHidden) || !askText.trim()}
                    className="shrink-0 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-30"
                  >
                    질문하기
                  </button>
                </div>
              </div>

              <div className="flex gap-2 border-t border-white/10 pt-3">
                <input
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) submitAnswer();
                  }}
                  placeholder="사건의 진상을 문장으로 제출하세요"
                  className="min-w-0 flex-1 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] px-3 py-2 text-sm text-white placeholder:text-white/25 focus:border-amber-400 focus:outline-none light:border-amber-400/40 light:bg-amber-50 light:text-slate-900 light:placeholder:text-slate-400"
                />
                <button
                  onClick={submitAnswer}
                  disabled={!canSubmit || !answerText.trim()}
                  className="shrink-0 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40"
                >
                  {canSubmit ? "🙋 정답 선언" : (
                    <span className="hill-of-truth-cooldown-pulse">⏳ {cooldownSeconds}초</span>
                  )}
                </button>
              </div>
              {!canSubmit && cooldownSeconds > 0 && (
                <p className="break-keep text-[11px] text-amber-300/70 light:text-amber-700">
                  직전 오답으로 {ANSWER_COOLDOWN_MS / 1000}초 쿨타임이 적용 중입니다 — 질문은 계속 할 수 있어요.
                </p>
              )}

              <button onClick={pass} className="self-start rounded-full border border-white/15 px-4 py-1.5 text-xs text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400">
                ⏭️ 이번 턴 패스
              </button>
            </>
          )}
        </div>
      )}

      {state.phase === "ended" && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-400/[0.06] p-5 text-center light:shadow-sm">
          <span className="text-3xl">🏆</span>
          <p className="break-keep text-base font-bold text-white light:text-slate-900">
            {state.winnerSeat !== null ? `${names[state.winnerSeat]}님이 진실을 밝혀냈습니다!` : "게임 종료"}
          </p>
          <div className="w-full rounded-xl bg-black/20 p-3 text-left light:bg-slate-100">
            <p className="mb-1 text-[11px] font-semibold tracking-wide text-white/55 uppercase light:text-slate-500">사건의 진실</p>
            <p className="break-keep text-sm leading-relaxed text-white/80 light:text-slate-700">{scenario.truth}</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setReviewOpen(true)}
              className="rounded-xl border border-amber-400/40 px-4 py-2 text-sm text-amber-200 hover:border-amber-300/60 light:text-amber-700"
            >
              🔍 복기 리포트 다시보기
            </button>
            <button onClick={onGameEnd} className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400">
              결과 확정하고 계속하기
            </button>
          </div>
        </div>
      )}

      <InvestigationPanel scenario={scenario} difficulty={state.difficulty} questionLog={state.questionLog} />
      {rulebookOpen && <RulebookModal onClose={() => setRulebookOpen(false)} />}
      {reviewOpen && (
        <GameReviewModal
          yellowItems={reviewItems}
          answerItems={answerReviewItems}
          scenarioTruth={scenario.truth}
          onDone={() => setReviewOpen(false)}
          onExitToLobby={() => {
            setReviewOpen(false);
            onGameEnd();
          }}
        />
      )}
    </div>
  );
}
