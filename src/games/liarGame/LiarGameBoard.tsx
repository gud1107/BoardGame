"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import dynamic from "next/dynamic";
import { FRAME_3D_H, useLowDetail, useBoardView } from "@/games/shared/three/viewPref";
import type { PersonMood } from "@/games/shared/three/SeatedPerson";
import type { LiarSeat3D } from "./three/LiarTable3D";
import { getSoundEngine } from "@/lib/audio/soundEngine";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { getLiarGameBgm } from "./liarGameBgm";
import {
  MAX_CHAT_LEN,
  MAX_DESCRIPTION_LEN,
  MAX_GUESS_LEN,
  MODE_INFO,
  computeRankings,
  currentLap,
  currentPlan,
  describePending,
  knownWordFor,
  pendingSeats,
  rejectReason,
  visibleDescriptions,
  type ChatMessage,
  type EngineAction,
  type GameState,
  type RoundOutcome,
  type Seat,
} from "./engine";
import { getCategory } from "./words";
import RulebookModal from "./RulebookModal";

// three.js only loads when the 3D room is actually shown (🖼️ 2D otherwise / without WebGL).
const LiarTable3D = dynamic(() => import("./three/LiarTable3D"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-xs text-white/55">3D 방 준비 중…</div>,
});

interface Props {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  connectedSeats: ReadonlySet<Seat>;
  /** 지금 단계가 끝나는 시각(이 기기 기준). 알 수 없으면 null. */
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
}

const PHASE_LABEL: Record<GameState["phase"], string> = {
  describe: "🗣️ 설명",
  discuss: "💬 토론",
  vote: "🗳️ 투표",
  guess: "🔍 정답 맞히기",
  roundEnd: "🎭 공개",
  ended: "🏁 게임 종료",
};

const REASON_TEXT: Record<RoundOutcome["reason"], string> = {
  wrongAccuse: "엉뚱한 사람이 지목됐어요",
  tie: "끝까지 동점 — 아무도 지목되지 않았어요",
  guessed: "라이어가 제시어를 맞혔어요",
  missed: "라이어가 제시어를 못 맞혔어요",
};

const CARD = "rounded-2xl border border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white light:shadow-sm";
const INPUT =
  "min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-fuchsia-400 focus:outline-none light:border-slate-300 light:bg-white light:text-slate-900 light:placeholder:text-slate-400";
const PRIMARY = "rounded-xl bg-fuchsia-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-fuchsia-500 disabled:opacity-40";

function onEnter(fn: () => void) {
  return (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      fn();
    }
  };
}

function chatText(m: ChatMessage, names: Record<Seat, string>): string {
  return m.mention !== undefined ? m.text.replace("{m}", names[m.mention] ?? "누군가") : m.text;
}

/** "🤖 [Lv.5] AI 봇 1" → ["🤖 [Lv.5] AI 봇 1", "AI 봇 1", "봇 1"] — 사람이 채팅에 줄여 쓴 이름도 알아듣게. */
function nameVariants(name: string): string[] {
  const out = [name.trim()];
  const noBadge = name.replace(/^🤖\s*/, "").replace(/^\[Lv\.\d+\]\s*/, "").trim();
  if (noBadge) out.push(noBadge);
  const bot = noBadge.match(/봇\s*\d+$/);
  if (bot) out.push(bot[0]);
  return out.filter((v) => v.length >= 2);
}

/** 사람 채팅 속 이름 → 지목 좌석(봇이 사람의 지목을 의심도에 반영할 수 있게). 가장 긴 이름을 우선. */
function detectMention(text: string, names: Record<Seat, string>, self: Seat): Seat | undefined {
  let best: { seat: Seat; len: number } | null = null;
  for (const [k, name] of Object.entries(names)) {
    const seat = Number(k);
    if (seat === self || !name) continue;
    for (const v of nameVariants(name)) {
      if (text.includes(v) && (!best || v.length > best.len)) best = { seat, len: v.length };
    }
  }
  return best?.seat;
}

export default function LiarGameBoard({ state, viewerSeat, names, connectedSeats, deadlineMs, nowMs, onAction, onGameEnd }: Props) {
  const plan = currentPlan(state);
  const category = getCategory(plan.categoryId);
  const mode = MODE_INFO[state.options.mode];
  const known = knownWordFor(state, viewerSeat);
  const isLiarView = known === null; // "아는 라이어" 버전의 라이어만 자기가 라이어인 걸 안다
  const pending = pendingSeats(state);
  const writing = describePending(state);
  const lap = currentLap(state);
  const revealed = state.phase === "roundEnd" || state.phase === "ended";
  const outcome = state.outcome;
  const visible = visibleDescriptions(state, viewerSeat);

  const [rulebookOpen, setRulebookOpen] = useState(false);
  const { view: boardView, setView: setBoardView, canToggle } = useBoardView("liar-game-view");
  const lowDetail = useLowDetail();
  const [hideCard, setHideCard] = useState(false);
  const [text, setText] = useState("");
  const [chat, setChat] = useState("");
  const [guess, setGuess] = useState("");
  const [error, setError] = useState<string | null>(null);
  const chatBoxRef = useRef<HTMLDivElement | null>(null);

  // 배경음악 — 투표에서 긴장 1단계, 라이어 정답 맞히기에서 2단계(liarGameBgm.ts).
  useSuiteBgm(getLiarGameBgm, state.phase !== "ended", state.phase === "guess" ? 2 : state.phase === "vote" ? 1 : 0);

  // 단계 전환 효과음 — 상태 변경 없이 소리만 낸다.
  const lastStageRef = useRef(state.stage);
  useEffect(() => {
    if (lastStageRef.current === state.stage) return;
    lastStageRef.current = state.stage;
    const sound = getSoundEngine();
    if (state.phase === "roundEnd" && state.outcome) {
      if (state.outcome.points[viewerSeat] > 0) sound.playCorrectDing();
      else sound.playWrongBuzz();
    } else if (state.phase === "ended") {
      sound.playFinishFanfare();
    } else if (state.phase === "describe") {
      sound.playUiClickTick();
    } else {
      sound.playCardFlick();
    }
  }, [state, viewerSeat]);

  const chatCount = state.chat.length;
  useEffect(() => {
    const box = chatBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [chatCount]);

  const secondsLeft = deadlineMs === null ? null : Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));

  function submitDescription() {
    const reason = rejectReason(state, viewerSeat, text, "describe");
    if (reason) {
      setError(reason);
      return;
    }
    onAction({ type: "DESCRIBE", seat: viewerSeat, text: text.trim() });
    setText("");
    setError(null);
  }

  function submitChat() {
    const reason = rejectReason(state, viewerSeat, chat, "chat");
    if (reason) {
      setError(reason);
      return;
    }
    const mention = detectMention(chat, names, viewerSeat);
    onAction({ type: "CHAT", seat: viewerSeat, text: chat.trim(), ...(mention !== undefined ? { mention } : {}) });
    setChat("");
    setError(null);
  }

  function submitGuess(value: string) {
    if (!value.trim()) return;
    onAction({ type: "GUESS", seat: viewerSeat, text: value.trim() });
    setGuess("");
  }

  const seats = Array.from({ length: state.seatCount }, (_, i) => i);
  const roundChat = state.chat.filter((m) => m.round === state.roundIndex + 1);
  const showChat = state.phase !== "describe";
  const votedCount = state.voters.filter((s) => s in state.votes).length;

  /** 3D 방의 한 자리: 말풍선(볼 수 있는 정보만) · 동작 · 시선 · 표시. */
  function liarSeat3D(seat: Seat): LiarSeat3D {
    const descs = visible.filter((d) => d.seat === seat);
    const lastDesc = descs[descs.length - 1];
    let lastChatIdx = -1;
    roundChat.forEach((m, i) => {
      if (m.seat === seat) lastChatIdx = i;
    });
    const recentChat = state.phase !== "describe" && lastChatIdx >= 0 && lastChatIdx >= roundChat.length - 2 ? roundChat[lastChatIdx] : null;
    const liar = revealed && outcome ? outcome.liarSeat : state.phase === "guess" ? plan.liarSeat : null;
    let bubble: LiarSeat3D["bubble"] = null;
    let mood: PersonMood = "rest";
    let lookSeat: Seat | null = null;
    let tag: string | null = null;
    if (state.phase === "describe") {
      if (writing.includes(seat)) {
        bubble = { text: "✍️ …", kind: "status", key: `w${state.stage}` };
        mood = "write";
      } else {
        const now = seat === viewerSeat ? descs.filter((d) => d.lap === lap).pop() : undefined;
        bubble = now ? { text: now.text, kind: "mine", key: `m${state.stage}` } : { text: "✅ 제출", kind: "status", key: `s${state.roundIndex}-${lap}` };
      }
    } else {
      if (recentChat) {
        bubble = { text: chatText(recentChat, names), kind: "chat", key: `c${lastChatIdx}` };
        mood = "talk";
        lookSeat = recentChat.mention ?? null;
      } else if (lastDesc) {
        bubble = { text: lastDesc.auto ? "(패스)" : lastDesc.text, kind: seat === viewerSeat ? "mine" : "desc", key: `d${state.roundIndex}-${lastDesc.lap}` };
      }
      if (state.phase === "discuss" && !recentChat) {
        mood = state.readySeats.includes(seat) ? "raise" : "think";
        if (state.readySeats.includes(seat)) tag = "✅ 준비";
      }
      if (state.phase === "vote") {
        if (seat in state.votes) {
          mood = "smug";
          tag = "🗳 투표 완료";
        } else if (!recentChat) mood = "think";
        if (state.voteRound === 2 && state.candidates.includes(seat)) tag = "⚖️ 동점";
      }
      if (liar !== null) {
        lookSeat = seat === liar ? null : liar;
        if (state.phase === "guess") mood = seat === liar ? "nervous" : "rest";
        if (revealed && outcome) {
          mood = seat === liar ? (outcome.winner === "liar" ? "laugh" : "sad") : outcome.winner === "citizens" ? "cheer" : "shock";
          if (seat !== liar && outcome.accused === seat) tag = "👉 지목됨";
        }
        if (seat === liar) tag = "🎭 라이어";
      }
    }
    return { seat, name: names[seat] ?? `${seat + 1}번`, score: state.scores[seat], bubble, mood, lookSeat, tag };
  }

  return (
    <div className="flex flex-col gap-3">
      {/* 상단 바 */}
      <div className={`${CARD} flex flex-wrap items-center gap-2 px-4 py-3`}>
        <span className="text-xs font-semibold text-white/50 light:text-slate-500">
          라운드 {state.roundIndex + 1}/{state.plan.length}
        </span>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white/70 light:bg-slate-100 light:text-slate-600" title={mode.desc}>
          {mode.emoji} {mode.name}
        </span>
        <span className="rounded-full bg-fuchsia-500/15 px-2.5 py-1 text-xs font-bold text-fuchsia-200 light:bg-fuchsia-100 light:text-fuchsia-800">
          {category?.emoji} {plan.category}
        </span>
        <span className="text-sm font-bold text-white light:text-slate-900">{PHASE_LABEL[state.phase]}</span>
        {state.phase === "describe" && state.options.laps > 1 && (
          <span className="text-xs text-white/50 light:text-slate-500">
            {lap}/{state.options.laps}바퀴
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          {secondsLeft !== null && state.phase !== "ended" && (
            <span
              className={`rounded-full px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                secondsLeft <= 5 ? "bg-rose-500/20 text-rose-200 light:bg-rose-100 light:text-rose-700" : "bg-white/10 text-white/70 light:bg-slate-100 light:text-slate-600"
              }`}
            >
              ⏱ {secondsLeft}초
            </span>
          )}
          {canToggle && (
            <button
              onClick={() => setBoardView(boardView === "3d" ? "2d" : "3d")}
              className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600"
            >
              {boardView === "3d" ? "🖼️ 2D로" : "🧊 3D로"}
            </button>
          )}
          <SuiteSoundHud suite={getLiarGameBgm} icon="🕵️" label="Who's Lying" preview="preview" showSfx={false} />
          <button
            data-bar-dup="rules"
            onClick={() => setRulebookOpen(true)}
            className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600"
          >
            📖 룰북
          </button>
        </span>
      </div>

      {/* 내 카드 — 제시어를 크게 */}
      {!revealed && (
        <button
          type="button"
          onClick={() => setHideCard((v) => !v)}
          className={`relative overflow-hidden rounded-3xl border-2 px-4 py-6 text-center transition sm:py-8 ${
            isLiarView
              ? "border-rose-400/50 bg-gradient-to-br from-rose-500/25 via-slate-900/40 to-slate-900/60 light:border-rose-300 light:from-rose-50 light:via-white light:to-white"
              : "border-emerald-400/40 bg-gradient-to-br from-emerald-500/20 via-slate-900/40 to-slate-900/60 light:border-emerald-300 light:from-emerald-50 light:via-white light:to-white"
          }`}
        >
          <p className="text-[11px] font-semibold tracking-wide text-white/50 uppercase light:text-slate-500">내 카드 · 눌러서 {hideCard ? "보기" : "가리기"}</p>
          {hideCard ? (
            <p className="mt-3 text-2xl font-bold text-white/55 light:text-slate-400">🂠 가려짐</p>
          ) : isLiarView ? (
            <div className="mt-2 flex flex-col items-center gap-2">
              <p className="text-4xl font-black text-rose-100 drop-shadow sm:text-5xl light:text-rose-700">🎭 당신은 라이어!</p>
              <p className="text-base text-white/70 light:text-slate-600">
                카테고리 <b className="text-2xl font-black text-white light:text-slate-900">{category?.emoji} {plan.category}</b>
              </p>
              <p className="max-w-md break-keep text-xs text-white/55 light:text-slate-500">제시어를 모릅니다. 들키지 말고, 남의 설명으로 제시어를 추리하세요.</p>
            </div>
          ) : (
            <div className="mt-1 flex flex-col items-center gap-1">
              <p className="text-sm font-semibold text-white/60 light:text-slate-600">
                {category?.emoji} {plan.category} · 내 제시어
              </p>
              <p className="break-keep text-5xl leading-tight font-black tracking-tight text-emerald-50 drop-shadow-[0_2px_12px_rgba(16,185,129,0.45)] sm:text-7xl light:text-emerald-800 light:drop-shadow-none">
                {known}
              </p>
              <p className="mt-1 max-w-md break-keep text-xs text-white/55 light:text-slate-500">
                제시어를 직접 말하지 말고, 라이어에게 들키지 않게 설명하세요.
                {state.options.mode === "fool" && " (모르는 라이어 버전 — 누군가는 비슷한 다른 제시어를 받았어요!)"}
              </p>
            </div>
          )}
        </button>
      )}

      {/* 3D 방 — 말풍선·동작으로 같은 정보를 보여 주고, 아래 좌석 카드는 기록으로 남는다 */}
      {boardView === "3d" && (
        <div className={`relative w-full overflow-hidden rounded-2xl border border-white/10 light:border-slate-200 ${FRAME_3D_H}`}>
          <LiarTable3D
            seatCount={state.seatCount}
            viewerSeat={viewerSeat}
            seats={seats.map(liarSeat3D)}
            liarSeat={revealed && outcome ? outcome.liarSeat : state.phase === "guess" ? plan.liarSeat : null}
            votes={revealed && outcome ? outcome.firstVotes : null}
            overview={revealed}
            key={lowDetail ? "low" : "high"}
            lowDetail={lowDetail}
          />
          <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-[11px] whitespace-nowrap text-white/70">
            드래그로 둘러보기
          </span>
        </div>
      )}

      {/* 좌석 */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {seats.map((seat) => {
          const mine = visible.filter((d) => d.seat === seat);
          const isMe = seat === viewerSeat;
          const isLiar = revealed && outcome?.liarSeat === seat;
          const accused = revealed && outcome?.accused === seat;
          const votesFor = revealed && outcome ? (outcome.tally[seat] ?? 0) : null;
          const stillWriting = state.phase === "describe" && writing.includes(seat);
          const submittedHidden = state.phase === "describe" && !writing.includes(seat) && !isMe;
          return (
            <div
              key={seat}
              className={`flex flex-col gap-1.5 rounded-xl border p-2.5 transition ${
                isLiar
                  ? "border-rose-400/60 bg-rose-500/10 light:bg-rose-50"
                  : isMe
                    ? "border-fuchsia-400/50 bg-fuchsia-500/[0.06] light:bg-fuchsia-50/60"
                    : "border-white/10 bg-white/[0.02] light:border-slate-200 light:bg-white"
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${connectedSeats.has(seat) ? "bg-emerald-400" : "bg-white/20 light:bg-slate-300"}`} />
                <span className="truncate text-sm font-semibold text-white light:text-slate-900">
                  {names[seat] ?? `${seat + 1}번`}
                  {isMe && <span className="ml-1 text-[10px] text-fuchsia-300 light:text-fuchsia-600">(나)</span>}
                </span>
                <span className="ml-auto shrink-0 rounded-md bg-white/10 px-1.5 text-xs font-bold tabular-nums text-amber-200 light:bg-amber-50 light:text-amber-700">
                  {state.scores[seat]}점
                </span>
              </div>
              <div className="flex flex-wrap gap-1 text-[10px]">
                {stillWriting && <span className="rounded bg-white/10 px-1 text-white/60 light:bg-slate-100 light:text-slate-500">✍️ 작성 중</span>}
                {submittedHidden && <span className="rounded bg-emerald-500/20 px-1 text-emerald-200 light:text-emerald-700">✅ 제출 · 🔒 모두 쓰면 공개</span>}
                {state.phase === "discuss" && state.readySeats.includes(seat) && <span className="rounded bg-emerald-500/20 px-1 text-emerald-200 light:text-emerald-700">✅ 준비</span>}
                {state.phase === "vote" && seat in state.votes && <span className="rounded bg-sky-500/20 px-1 text-sky-200 light:text-sky-700">🗳 투표 완료</span>}
                {state.phase === "vote" && state.voteRound === 2 && state.candidates.includes(seat) && (
                  <span className="rounded bg-amber-500/20 px-1 text-amber-200 light:text-amber-700">⚖️ 동점</span>
                )}
                {isLiar && <span className="rounded bg-rose-500/30 px-1 font-bold text-rose-100 light:text-rose-700">🎭 라이어</span>}
                {accused && <span className="rounded bg-amber-500/25 px-1 text-amber-100 light:text-amber-700">👉 지목됨</span>}
                {votesFor !== null && votesFor > 0 && <span className="rounded bg-white/10 px-1 text-white/70 light:bg-slate-100 light:text-slate-600">{votesFor}표</span>}
              </div>
              {mine.length > 0 ? (
                <ul className="flex flex-col gap-1">
                  {mine.map((d, i) => (
                    <li
                      key={i}
                      className={`break-keep rounded-lg px-2 py-1 text-sm leading-snug ${
                        d.auto ? "bg-white/5 text-white/50 italic light:bg-slate-50 light:text-slate-400" : "bg-white/10 text-white/90 light:bg-slate-100 light:text-slate-800"
                      }`}
                    >
                      {state.options.laps > 1 && <span className="mr-1 text-[9px] text-white/55 light:text-slate-400">{d.lap}</span>}
                      {d.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-white/40 light:text-slate-400">{state.phase === "describe" ? "🔒 아직 비공개" : "설명 없음"}</p>
              )}
            </div>
          );
        })}
      </div>

      {/* 단계별 행동 */}
      <div className={`${CARD} flex flex-col gap-3 p-4`}>
        {state.phase === "describe" &&
          (writing.includes(viewerSeat) ? (
            <>
              <p className="break-keep text-sm font-semibold text-fuchsia-200 light:text-fuchsia-700">
                {isLiarView ? "아는 척 그럴듯하게 한 마디!" : "제시어를 한 마디로 설명하세요."}{" "}
                <span className="font-normal text-white/50 light:text-slate-500">모두 동시에 몰래 쓰고, 전원이 내면 한꺼번에 공개돼요.</span>
              </p>
              <div className="flex gap-2">
                <input
                  autoFocus
                  value={text}
                  maxLength={MAX_DESCRIPTION_LEN}
                  onChange={(e) => {
                    setText(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={onEnter(submitDescription)}
                  placeholder="예: 겨울에 생각나요"
                  className={INPUT}
                />
                <button onClick={submitDescription} disabled={!text.trim()} className={PRIMARY}>
                  제출
                </button>
              </div>
            </>
          ) : (
            <p className="break-keep text-sm text-white/60 light:text-slate-600">
              ✅ 제출했어요! 다른 사람들이 쓰는 중… ({state.seatCount - writing.length}/{state.seatCount}) 모두 내면 한꺼번에 공개돼요.
            </p>
          ))}

        {state.phase === "discuss" && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="break-keep text-sm text-white/70 light:text-slate-600">
              자유 토론! 수상한 사람 이름을 넣어 채팅으로 추궁해 보세요. 준비 {state.readySeats.length}/{state.seatCount}
            </p>
            <button onClick={() => onAction({ type: "READY", seat: viewerSeat })} disabled={state.readySeats.includes(viewerSeat)} className={`${PRIMARY} ml-auto`}>
              {state.readySeats.includes(viewerSeat) ? "✅ 준비 완료" : "🗳️ 투표하러 가기"}
            </button>
          </div>
        )}

        {state.phase === "vote" && (
          <>
            <p className="break-keep text-sm text-white/70 light:text-slate-600">
              {state.voteRound === 2 ? "⚖️ 동점! 동점자 중 한 명을 다시 골라주세요." : "라이어라고 생각하는 사람을 지목하세요."}{" "}
              <span className="text-white/55 light:text-slate-400">
                ({votedCount}/{state.voters.length} 투표)
              </span>
            </p>
            {state.voters.includes(viewerSeat) ? (
              viewerSeat in state.votes ? (
                <p className="text-sm text-sky-200 light:text-sky-700">🗳 {names[state.votes[viewerSeat] ?? -1] ?? "-"}님에게 투표했어요. 다른 사람을 기다리는 중…</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {state.candidates
                    .filter((c) => c !== viewerSeat)
                    .map((c) => (
                      <button
                        key={c}
                        onClick={() => onAction({ type: "VOTE", seat: viewerSeat, target: c })}
                        className="truncate rounded-xl border border-white/15 px-3 py-2.5 text-sm font-semibold text-white transition hover:border-fuchsia-400 hover:bg-fuchsia-500/10 light:border-slate-300 light:text-slate-800"
                      >
                        👉 {names[c]}
                      </button>
                    ))}
                </div>
              )
            ) : (
              <p className="text-sm text-amber-200 light:text-amber-700">동점자는 재투표에 참여하지 않아요. 결과를 기다려 주세요.</p>
            )}
          </>
        )}

        {state.phase === "guess" &&
          (pending.includes(viewerSeat) ? (
            <>
              <p className="break-keep text-sm font-semibold text-rose-200 light:text-rose-700">
                {state.options.mode === "fool" ? "🤪 사실 당신이 라이어였어요! " : "들켰어요! "}마지막 기회 — 진짜 제시어를 맞히면 역전승이에요. (기회 1번)
              </p>
              {state.options.guessMode === "choice" ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {plan.options.map((o) => (
                    <button
                      key={o}
                      onClick={() => submitGuess(o)}
                      className="rounded-xl border border-white/15 px-3 py-3 text-base font-bold text-white transition hover:border-rose-400 hover:bg-rose-500/10 light:border-slate-300 light:text-slate-800"
                    >
                      {o}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex gap-2">
                  <input autoFocus value={guess} maxLength={MAX_GUESS_LEN} onChange={(e) => setGuess(e.target.value)} onKeyDown={onEnter(() => submitGuess(guess))} placeholder="제시어는…?" className={INPUT} />
                  <button onClick={() => submitGuess(guess)} disabled={!guess.trim()} className={PRIMARY}>
                    맞히기
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="break-keep text-sm text-white/70 light:text-slate-600">
              🎭 <b className="text-rose-200 light:text-rose-700">{names[plan.liarSeat]}</b>님이 라이어였어요! 제시어를 맞히는 중…
            </p>
          ))}

        {state.phase === "roundEnd" && outcome && (
          <div className="flex flex-col gap-3">
            <div className={`rounded-xl p-3 text-center ${outcome.winner === "liar" ? "bg-rose-500/15 light:bg-rose-50" : "bg-emerald-500/15 light:bg-emerald-50"}`}>
              <p className="text-2xl font-black text-white light:text-slate-900">{outcome.winner === "liar" ? "🎭 라이어 승리!" : "🕵️ 시민 승리!"}</p>
              <p className="mt-1 text-xs text-white/60 light:text-slate-600">{REASON_TEXT[outcome.reason]}</p>
            </div>
            <WordReveal outcome={outcome} names={names} mode={state.options.mode} />
            <p className="text-center text-xs text-white/50 light:text-slate-500">
              이번 라운드 점수:{" "}
              {seats
                .filter((s) => outcome.points[s] > 0)
                .map((s) => `${names[s]} +${outcome.points[s]}`)
                .join(" · ") || "없음"}
            </p>
            <button onClick={() => onAction({ type: "NEXT", stage: state.stage })} className={`${PRIMARY} self-center`}>
              {state.roundIndex + 1 >= state.plan.length ? "🏁 최종 결과 보기" : "▶ 다음 라운드"}
            </button>
          </div>
        )}

        {state.phase === "ended" && (
          <div className="flex flex-col gap-4">
            <p className="text-center text-2xl font-black text-white light:text-slate-900">🏆 최종 결과</p>
            <ol className="flex flex-col gap-1.5">
              {computeRankings(state).map((r) => (
                <li key={r.seat} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 light:bg-slate-50">
                  <span className="w-8 text-center text-lg">{r.rank === 1 ? "👑" : `${r.rank}위`}</span>
                  <span className="flex-1 truncate font-semibold text-white light:text-slate-900"><SeatName>{names[r.seat] ?? ""}</SeatName></span>
                  <span className="font-bold tabular-nums text-amber-200 light:text-amber-700">{r.score}점</span>
                </li>
              ))}
            </ol>
            <p className="text-sm font-bold text-white/80 light:text-slate-700">📜 라운드별 제시어</p>
            <RoundRecap history={state.history} names={names} mode={state.options.mode} />
            <button onClick={onGameEnd} className={`${PRIMARY} self-center`}>
              결과 확정하고 계속하기
            </button>
          </div>
        )}

        {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300 light:bg-rose-50 light:text-rose-700">⚠️ {error}</p>}
      </div>

      {/* 채팅 */}
      {showChat && (
        <div className={`${CARD} flex flex-col gap-2 p-3`}>
          <p className="text-xs font-semibold text-white/50 light:text-slate-500">💬 채팅</p>
          <div ref={chatBoxRef} className="flex max-h-48 min-h-16 flex-col gap-1 overflow-y-auto">
            {roundChat.length === 0 ? (
              <p className="text-xs text-white/50 light:text-slate-400">아직 아무도 말하지 않았어요.</p>
            ) : (
              roundChat.map((m, i) => (
                <p key={i} className="break-keep text-sm text-white/85 light:text-slate-700">
                  <b className={m.seat === viewerSeat ? "text-fuchsia-300 light:text-fuchsia-700" : "text-white light:text-slate-900"}>{names[m.seat]}</b> {chatText(m, names)}
                </p>
              ))
            )}
          </div>
          {state.phase !== "ended" && (
            <div className="flex gap-2">
              <input
                value={chat}
                maxLength={MAX_CHAT_LEN}
                onChange={(e) => {
                  setChat(e.target.value);
                  setError(null);
                }}
                onKeyDown={onEnter(submitChat)}
                placeholder="의심 가는 사람 이름을 넣어 추궁해 보세요"
                className={INPUT}
              />
              <button
                onClick={submitChat}
                disabled={!chat.trim()}
                className="rounded-xl border border-white/15 px-3 py-2 text-sm text-white/80 hover:border-white/30 disabled:opacity-40 light:border-slate-300 light:text-slate-700"
              >
                보내기
              </button>
            </div>
          )}
        </div>
      )}

      {state.history.length > 0 && state.phase !== "ended" && (
        <details className={`${CARD} px-4 py-3`}>
          <summary className="cursor-pointer text-xs font-semibold text-white/60 light:text-slate-500">📜 지난 라운드 제시어 ({state.history.length})</summary>
          <div className="mt-2">
            <RoundRecap history={state.history} names={names} mode={state.options.mode} />
          </div>
        </details>
      )}

      {rulebookOpen && <RulebookModal onClose={() => setRulebookOpen(false)} />}
    </div>
  );
}

/** 라운드 공개 — 시민 제시어와 라이어 쪽(받은 가짜 제시어 또는 "모름")을 나란히 크게. */
function WordReveal({ outcome, names, mode }: { outcome: RoundOutcome; names: Record<Seat, string>; mode: GameState["options"]["mode"] }) {
  const guessed = outcome.reason === "guessed" || outcome.reason === "missed";
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="flex flex-col items-center gap-1 rounded-2xl border-2 border-emerald-400/40 bg-emerald-500/10 px-2 py-4 text-center light:border-emerald-300 light:bg-emerald-50">
        <p className="text-xs font-semibold text-emerald-200/80 light:text-emerald-700">🕵️ 시민들의 제시어</p>
        <p className="break-keep text-3xl leading-tight font-black text-emerald-50 sm:text-4xl light:text-emerald-800">{outcome.word}</p>
      </div>
      <div className="flex flex-col items-center gap-1 rounded-2xl border-2 border-rose-400/40 bg-rose-500/10 px-2 py-4 text-center light:border-rose-300 light:bg-rose-50">
        <p className="text-xs font-semibold text-rose-200/80 light:text-rose-700">
          🎭 라이어 <b className="text-rose-50 light:text-rose-800">{names[outcome.liarSeat]}</b>
          {mode === "fool" ? "의 가짜 제시어" : ""}
        </p>
        {outcome.fakeWord ? (
          <p className="break-keep text-3xl leading-tight font-black text-amber-100 sm:text-4xl light:text-amber-700">{outcome.fakeWord}</p>
        ) : (
          <p className="break-keep text-lg leading-tight font-bold text-white/60 sm:text-xl light:text-slate-500">제시어 없음<br /><span className="text-xs font-normal">(카테고리만 알았어요)</span></p>
        )}
      </div>
      {guessed && (
        <div className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-white/5 px-3 py-2 light:bg-slate-50">
          <span className="text-xs text-white/50 light:text-slate-500">라이어의 마지막 답</span>
          <span className={`text-xl font-black ${outcome.reason === "guessed" ? "text-emerald-200 light:text-emerald-700" : "text-rose-200 light:text-rose-700"}`}>
            {outcome.guess ?? "(시간 초과)"} {outcome.reason === "guessed" ? "⭕" : "❌"}
          </span>
        </div>
      )}
    </div>
  );
}

/** 게임 종료/지난 라운드 — 라운드마다 시민 제시어 vs 라이어 제시어 카드. */
function RoundRecap({ history, names, mode }: { history: readonly RoundOutcome[]; names: Record<Seat, string>; mode: GameState["options"]["mode"] }) {
  return (
    <ul className="flex flex-col gap-2">
      {history.map((h) => (
        <li key={h.round} className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 light:border-slate-200 light:bg-white">
          <div className="mb-1.5 flex items-center gap-2 text-xs">
            <span className="rounded-md bg-white/10 px-1.5 font-bold text-white/80 light:bg-slate-100 light:text-slate-600">R{h.round}</span>
            <span className="text-white/60 light:text-slate-500">{h.category}</span>
            <span className={`ml-auto font-bold ${h.winner === "liar" ? "text-rose-200 light:text-rose-700" : "text-emerald-200 light:text-emerald-700"}`}>
              {h.winner === "liar" ? "🎭 라이어 승" : "🕵️ 시민 승"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-emerald-500/10 px-2 py-1.5 text-center light:bg-emerald-50">
              <p className="text-[10px] text-emerald-200/80 light:text-emerald-700">시민 제시어</p>
              <p className="break-keep text-lg font-black text-emerald-50 light:text-emerald-800">{h.word}</p>
            </div>
            <div className="rounded-lg bg-rose-500/10 px-2 py-1.5 text-center light:bg-rose-50">
              <p className="truncate text-[10px] text-rose-200/80 light:text-rose-700">
                라이어 {names[h.liarSeat]}
                {mode === "fool" ? " · 가짜" : ""}
              </p>
              <p className="break-keep text-lg font-black text-amber-100 light:text-amber-700">{h.fakeWord ?? <span className="text-sm font-semibold text-white/50 light:text-slate-400">모름</span>}</p>
            </div>
          </div>
          {h.guess !== null && (
            <p className="mt-1 text-center text-[11px] text-white/50 light:text-slate-500">
              라이어의 답: <b className="text-white/80 light:text-slate-700">{h.guess}</b> {h.reason === "guessed" ? "⭕" : "❌"}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
