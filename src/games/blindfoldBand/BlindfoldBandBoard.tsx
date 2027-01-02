"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SeatName from "@/games/shared/bot/SeatName";
import { useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  canDiscard,
  clueLabel,
  clueTouches,
  goalOf,
  legalClues,
  MAX_CUES,
  MAX_SCORE,
  maxMistakes,
  maxPossible,
  MODES,
  NUMS,
  PART_IDS,
  PARTS,
  ratingOf,
  reachable,
  scoreOf,
  slotOdds,
  totalCopies,
  type Card,
  type Clue,
  type EngineAction,
  type GameState,
  type Move,
  type Seat,
  type Slot,
} from "./engine";
import { bandIntensity, bandSoundCues, getBlindfoldBandSound } from "./blindfoldBandSound";

export interface BlindfoldBandBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Seat colors + a number, so seats never rely on color alone. */
export const SEAT_COLORS = ["#fbbf24", "#38bdf8", "#34d399", "#f472b6", "#a78bfa"];

const PANEL = "rounded-2xl border border-white/10 bg-[#161a2b]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-indigo-100/80";

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

/** A face-up card: emoji + number + shape (never color alone). */
function FaceCard({ card, glow, size = "md" }: { card: Card; glow?: boolean; size?: "sm" | "md" }) {
  if (!card.part || !card.num) return null;
  const p = PARTS[card.part];
  const dims = size === "sm" ? "h-12 w-9 text-sm" : "h-16 w-12 text-lg";
  return (
    <div
      className={`relative flex shrink-0 flex-col items-center justify-center rounded-lg border-2 bg-slate-950/70 font-black leading-none ${dims} ${glow ? "ring-2 ring-white ring-offset-1 ring-offset-slate-900 animate-[bb-pulse_1.2s_ease-in-out_infinite]" : ""}`}
      style={{ borderColor: p.color, boxShadow: `inset 0 -14px 18px -10px ${p.color}66` }}
      title={`${p.name} ${card.num}`}
      aria-label={`${p.name} ${card.num}`}
    >
      <span className={size === "sm" ? "text-xs" : "text-base"}>{p.emoji}</span>
      <span className={`tabular-nums ${size === "sm" ? "text-base" : "text-xl"}`} style={{ color: p.color }}>
        {card.num}
      </span>
      <span className="absolute right-0.5 top-0 text-[9px]" style={{ color: p.color }} aria-hidden>
        {p.shape}
      </span>
    </div>
  );
}

/** What the holder has been told about a slot (public marks). */
function Marks({ slot, compact }: { slot: Slot; compact?: boolean }) {
  const part = slot.parts.length === 1 ? slot.parts[0] : null;
  const num = slot.nums.length === 1 ? slot.nums[0] : null;
  if (!slot.cued && slot.parts.length === 5 && slot.nums.length === 5) return <span className="text-[9px] text-white/30">{compact ? "·" : "단서 없음"}</span>;
  return (
    <span className="flex items-center gap-0.5 text-[10px] font-bold">
      <span className={part ? "" : "text-white/40"}>{part ? PARTS[part].emoji : "?"}</span>
      <span className={num ? "text-white" : "text-white/40"}>{num ?? "?"}</span>
    </span>
  );
}

function moveLine(m: Move, nameOf: (s: Seat) => string): string {
  const t = m.timeout ? " (시간 초과)" : "";
  if (m.kind === "play") {
    const c = `${PARTS[m.card.part!].emoji}${m.card.num}`;
    if (!m.ok) return `💥 ${nameOf(m.seat)} ${c} 삑사리!${t}`;
    return m.finished ? `🎉 ${nameOf(m.seat)} ${c} — ${PARTS[m.card.part!].name} 파트 완성! 🎫+1${t}` : `🎵 ${nameOf(m.seat)} ${c} 연주 성공${t}`;
  }
  if (m.kind === "discard") return `🗑 ${nameOf(m.seat)} ${PARTS[m.card.part!].emoji}${m.card.num} 넘김 · 🎫+1${t}`;
  return `🎫 ${nameOf(m.seat)} → ${nameOf(m.target)}: "${clueLabel(m.clue)}" ${m.touched.length}장${t}`;
}

export default function BlindfoldBandBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: BlindfoldBandBoardProps) {
  const sound = getBlindfoldBandSound;
  useSoundCues(v, sound, bandSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", bandIntensity(v));

  const nameOf = (seat: Seat) => (seat === me ? "나" : (names[seat] ?? `${seat + 1}번`));
  const myTurn = v.phase === "play" && v.current === me;
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const score = scoreOf(v);
  const goal = goalOf(v);
  const maxM = maxMistakes(v);

  const turnRef = useRef(-1);
  useEffect(() => {
    if (myTurn && turnRef.current !== v.stage) {
      turnRef.current = v.stage;
      sound().play("myTurn");
    }
  }, [myTurn, v.stage, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound]);

  // selections reset whenever the turn moves on
  const [sel, setSel] = useState<{ stage: number; mine: number | null; target: Seat | null; clue: Clue | null }>({ stage: -1, mine: null, target: null, clue: null });
  const cur = sel.stage === v.stage ? sel : { stage: v.stage, mine: null, target: null, clue: null };
  const pick = (patch: Partial<typeof cur>) => setSel({ ...cur, ...patch, stage: v.stage });

  // flash banner for the newest move
  const [flash, setFlash] = useState<{ turn: number; m: Move } | null>(null);
  const [flashTurn, setFlashTurn] = useState(-1);
  if (v.last && v.last.turn !== flashTurn) {
    setFlashTurn(v.last.turn);
    setFlash({ turn: v.last.turn, m: v.last });
  }
  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 2200);
    return () => window.clearTimeout(id);
  }, [flash]);

  const justCued = v.last?.kind === "cue" ? new Set(v.last.touched) : new Set<number>();
  const order = useMemo(() => Array.from({ length: v.seatCount - 1 }, (_, i) => (me + 1 + i) % v.seatCount), [me, v.seatCount]);

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1e1b4b] via-[#12142a] to-[#090a14] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} />
      <style>{`
        @keyframes bb-pulse{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
        @keyframes bb-pop{0%{transform:scale(.7);opacity:0}60%{transform:scale(1.05);opacity:1}100%{transform:scale(1)}}
        @keyframes bb-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
        @keyframes bb-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}50%{transform:translateX(6px)}75%{transform:translateX(-3px)}}
      `}</style>

      {flash && <MoveBanner key={flash.turn} m={flash.m} nameOf={nameOf} />}

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold">
          <span className="text-xl">🎼</span>눈 가린 악단
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">{MODES[v.options.mode].label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase === "play" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="🎼" label="Assembling Orchestra" preview="finish" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* status */}
      <div className="grid grid-cols-4 gap-1.5 text-center">
        <div className="rounded-xl bg-black/30 px-1 py-1.5">
          <div className="text-[10px] text-white/55">🎼 점수</div>
          <div className="text-lg font-black tabular-nums">
            {score}
            <span className="text-xs text-white/50">/{MAX_SCORE}</span>
          </div>
          <div className="text-[9px] text-white/50">목표 {goal}</div>
        </div>
        <div className="rounded-xl bg-black/30 px-1 py-1.5">
          <div className="text-[10px] text-white/55">🎫 단서</div>
          <div className="text-lg font-black tabular-nums text-sky-200">{v.cues}</div>
          <div className="flex justify-center gap-px" aria-hidden>
            {Array.from({ length: MAX_CUES }, (_, i) => (
              <span key={i} className={`h-1.5 w-1.5 rounded-full ${i < v.cues ? "bg-sky-300" : "bg-white/15"}`} />
            ))}
          </div>
        </div>
        <div className={`rounded-xl px-1 py-1.5 ${v.mistakes >= maxM - 1 ? "bg-rose-600/35" : "bg-black/30"}`}>
          <div className="text-[10px] text-white/55">💥 삑사리</div>
          <div className="text-lg font-black tabular-nums text-rose-200">
            {v.mistakes}
            <span className="text-xs text-white/50">/{maxM}</span>
          </div>
          <div className="text-[9px] text-white/50">{maxM}번이면 공연 중단</div>
        </div>
        <div className={`rounded-xl px-1 py-1.5 ${v.finalTurns !== null ? "bg-amber-500/30" : "bg-black/30"}`}>
          <div className="text-[10px] text-white/55">{v.finalTurns !== null ? "🔔 마지막 소절" : "🃏 남은 악보"}</div>
          <div className="text-lg font-black tabular-nums">{v.finalTurns !== null ? v.finalTurns : v.deckLeft}</div>
          <div className="text-[9px] text-white/50">{v.finalTurns !== null ? "턴 남음" : `최대 ${maxPossible(v)}점 가능`}</div>
        </div>
      </div>

      {v.phase === "play" && (
        <div className={`rounded-xl px-3 py-2 text-center text-sm font-black ${myTurn ? "animate-[bb-in_0.3s_ease-out] bg-indigo-500/50 ring-2 ring-indigo-200/60" : "bg-white/5 text-white/75"}`}>
          {myTurn ? "🎵 내 차례! 연주하기 · 넘기기 · 단서 주기 중 하나" : `${nameOf(v.current)}의 차례…`}
        </div>
      )}

      {v.turn < v.seatCount && v.phase === "play" && <CoachCard />}

      {/* stage */}
      <div className={PANEL}>
        <div className={H}>
          <span>🎪 무대 (파트마다 1→5 순서로)</span>
          <span className="font-normal text-white/55">다음에 필요한 번호</span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {PART_IDS.map((part) => {
            const p = PARTS[part];
            const top = v.played[part];
            const cap = reachable(v, part);
            return (
              <div key={part} className="flex flex-col items-center gap-0.5 rounded-xl border bg-black/30 px-0.5 py-1.5" style={{ borderColor: `${p.color}88` }}>
                <span className="text-lg leading-none">{p.emoji}</span>
                <span className="text-[10px] font-bold" style={{ color: p.color }}>
                  {p.shape} {p.name}
                </span>
                <span className="text-2xl font-black tabular-nums leading-none">{top}</span>
                <div className="flex gap-px" aria-label={`${p.name} ${top}까지 연주`}>
                  {NUMS.map((n) => (
                    <span key={n} className={`h-1.5 w-2 rounded-sm ${n <= top ? "" : n > cap ? "bg-rose-500/50" : "bg-white/15"}`} style={n <= top ? { background: p.color } : undefined} />
                  ))}
                </div>
                <span className="text-[9px] text-white/60">{top >= 5 ? "✔ 완성" : cap < 5 ? `최대 ${cap} ✂` : `다음 ${top + 1}`}</span>
              </div>
            );
          })}
        </div>
      </div>

      {v.phase === "ended" && <FinalPanel v={v} onGameEnd={onGameEnd} />}

      {/* teammates */}
      {v.phase === "play" && (
        <div className={PANEL}>
          <div className={H}>
            <span>👀 동료 악보 (나만 볼 수 있어요)</span>
            <span className="font-normal text-white/55">카드 아래 = 본인이 아는 것</span>
          </div>
          <div className="flex flex-col gap-1.5">
            {order.map((seat) => {
              const hand = v.hands[seat];
              const open = myTurn && cur.target === seat;
              const clues = legalClues(v, seat);
              return (
                <div key={seat} className={`rounded-xl border px-2 py-1.5 ${v.current === seat ? "border-indigo-300/60 bg-indigo-500/10" : "border-white/10 bg-black/20"}`}>
                  <div className="mb-1 flex items-center justify-between gap-1 text-xs font-bold">
                    <span className="flex min-w-0 items-center gap-1">
                      <SeatDot seat={seat} />
                      <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                      {v.current === seat && <span className="shrink-0 rounded-full bg-indigo-400/30 px-1.5 text-[10px]">🎵 차례</span>}
                    </span>
                    {myTurn && v.cues > 0 && (
                      <button
                        onClick={() => pick({ target: open ? null : seat, clue: null, mine: null })}
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-black ${open ? "bg-sky-300 text-black" : "bg-sky-500/30 text-sky-100 hover:bg-sky-500/50"}`}
                      >
                        🎫 단서 주기
                      </button>
                    )}
                  </div>
                  <div className="flex gap-1">
                    {hand.map((slot) => (
                      <div key={slot.card.id} className="flex flex-col items-center gap-0.5">
                        <FaceCard card={slot.card} glow={(open && cur.clue !== null && clueTouches(cur.clue, slot.card)) || justCued.has(slot.card.id)} />
                        <Marks slot={slot} compact />
                      </div>
                    ))}
                  </div>
                  {open && (
                    <div className="mt-1.5 rounded-lg bg-black/30 p-1.5">
                      <div className="mb-1 text-[10px] text-white/60">무엇을 알려 줄까요? (해당하는 카드가 전부 표시돼요)</div>
                      <div className="flex flex-wrap gap-1">
                        {clues.map((c) => {
                          const on = cur.clue !== null && JSON.stringify(cur.clue) === JSON.stringify(c);
                          return (
                            <button
                              key={JSON.stringify(c)}
                              onClick={() => pick({ clue: c })}
                              className={`min-h-9 min-w-9 rounded-lg border px-2 text-xs font-black ${on ? "border-white bg-white text-black" : "border-white/20 bg-white/5 hover:border-white/50"}`}
                              style={!on && c.kind === "part" ? { color: PARTS[c.part].color } : undefined}
                            >
                              {c.kind === "part" ? `${PARTS[c.part].emoji} ${PARTS[c.part].shape}` : c.num}
                            </button>
                          );
                        })}
                      </div>
                      {cur.clue && (
                        <button
                          onClick={() => onAction({ type: "CUE", seat: me, stage: v.stage, target: seat, clue: cur.clue! })}
                          className="mt-1.5 w-full rounded-lg bg-sky-400 py-2 text-sm font-black text-black hover:bg-sky-300"
                        >
                          ✔ {nameOf(seat)}에게 &quot;{clueLabel(cur.clue)}&quot; 알려주기 ({hand.filter((x) => clueTouches(cur.clue!, x.card)).length}장) · 🎫−1
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* my hand */}
      {v.phase === "play" && (
        <MyHand
          v={v}
          me={me}
          myTurn={myTurn}
          selected={cur.mine}
          justCued={justCued}
          onSelect={(i) => pick({ mine: cur.mine === i ? null : i, target: null, clue: null })}
          onPlay={(i) => onAction({ type: "PLAY", seat: me, stage: v.stage, index: i })}
          onDiscard={(i) => onAction({ type: "DISCARD", seat: me, stage: v.stage, index: i })}
        />
      )}

      <Discards v={v} />

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {v.log.length === 0 && <li className="text-white/50">조율을 마쳤어요. 공연 시작!</li>}
          {[...v.log]
            .reverse()
            .slice(0, 10)
            .map((m, i) => (
              <li key={m.turn} className={i === 0 ? "animate-[bb-in_0.3s_ease-out] font-semibold text-white" : ""}>
                {moveLine(m, nameOf)}
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}

function MoveBanner({ m, nameOf }: { m: Move; nameOf: (s: Seat) => string }) {
  const bad = m.kind === "play" && !m.ok;
  const big = m.kind === "play" && m.ok && m.finished;
  const cls = bad ? "border-rose-200 bg-rose-800/95 animate-[bb-shake_0.45s_ease-in-out]" : big ? "border-amber-200 bg-amber-700/95" : m.kind === "play" ? "border-emerald-200 bg-emerald-800/95" : m.kind === "cue" ? "border-sky-200 bg-sky-900/95" : "border-white/40 bg-slate-800/95";
  return (
    <div className="pointer-events-none absolute inset-x-2 top-12 z-30 flex justify-center" role="status" aria-live="polite">
      <div className={`flex max-w-sm animate-[bb-pop_0.35s_ease-out] items-center gap-2 rounded-2xl border-2 px-3 py-2 shadow-2xl ${cls}`}>
        {(m.kind === "play" || m.kind === "discard") && <FaceCard card={m.card} size="sm" />}
        <span className="break-keep text-sm font-black">{moveLine(m, nameOf)}</span>
      </div>
    </div>
  );
}

function MyHand({
  v,
  me,
  myTurn,
  selected,
  justCued,
  onSelect,
  onPlay,
  onDiscard,
}: {
  v: GameState;
  me: Seat;
  myTurn: boolean;
  selected: number | null;
  justCued: Set<number>;
  onSelect: (i: number) => void;
  onPlay: (i: number) => void;
  onDiscard: (i: number) => void;
}) {
  const hand = v.hands[me];
  const odds = hand.map((_, i) => slotOdds(v, me, i));
  const discardOk = canDiscard(v);
  return (
    <div className={`${PANEL} ${myTurn ? "border-indigo-300/50" : ""}`}>
      <div className={H}>
        <span>🙈 내 악보 (나는 앞면을 못 봐요)</span>
        <span className="font-normal text-white/55">왼쪽이 가장 오래된 카드</span>
      </div>
      <div className="flex gap-1.5">
        {hand.map((slot, i) => {
          const o = odds[i];
          const part = slot.parts.length === 1 ? slot.parts[0] : null;
          const num = slot.nums.length === 1 ? slot.nums[0] : null;
          const sure = o.play >= 0.999;
          const useless = o.dead >= 0.999;
          const on = selected === i;
          return (
            <button
              key={slot.card.id}
              onClick={() => myTurn && onSelect(i)}
              disabled={!myTurn}
              className={`relative flex min-h-24 flex-1 flex-col items-center justify-between rounded-xl border-2 px-0.5 py-1 transition ${on ? "border-white bg-indigo-500/40" : sure ? "border-emerald-300 bg-emerald-600/25" : "border-white/20 bg-[repeating-linear-gradient(45deg,rgba(255,255,255,.05)_0_6px,transparent_6px_12px)]"} ${justCued.has(slot.card.id) ? "animate-[bb-pulse_1.2s_ease-in-out_infinite] ring-2 ring-sky-300" : ""}`}
              aria-label={`내 카드 ${i + 1}번`}
            >
              <span className="text-xl leading-none" style={part ? { color: PARTS[part].color } : undefined}>
                {part ? PARTS[part].emoji : "🎴"}
              </span>
              <span className="text-lg font-black leading-none">{num ?? "?"}</span>
              {!part && slot.parts.length < 5 && <span className="text-[9px] leading-tight text-white/60">{slot.parts.map((p) => PARTS[p].emoji).join("")}</span>}
              {!num && slot.nums.length < 5 && <span className="text-[9px] leading-tight text-white/60">{slot.nums.join("·")}</span>}
              {sure ? (
                <span className="rounded bg-emerald-400 px-1 text-[9px] font-black text-black">🎯 연주 확정</span>
              ) : useless ? (
                <span className="rounded bg-white/20 px-1 text-[9px] font-bold">🗑 필요 없음</span>
              ) : slot.cued ? (
                <span className="text-[9px] text-white/70">가능 {Math.round(o.play * 100)}%</span>
              ) : (
                <span className="text-[9px] text-white/35">{i === hand.length - 1 ? "NEW" : ""}</span>
              )}
            </button>
          );
        })}
      </div>
      {myTurn && selected !== null && selected < hand.length && (
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button onClick={() => onPlay(selected)} className="rounded-xl bg-emerald-400 py-2.5 text-sm font-black text-black hover:bg-emerald-300">
            🎵 연주하기
            <span className="block text-[10px] font-semibold">틀리면 💥 삑사리</span>
          </button>
          <button onClick={() => onDiscard(selected)} disabled={!discardOk} className="rounded-xl bg-white/15 py-2.5 text-sm font-black hover:bg-white/25 disabled:opacity-40">
            🗑 넘기기
            <span className="block text-[10px] font-semibold">{discardOk ? "🎫 단서 +1" : "단서가 가득 차 못 넘겨요"}</span>
          </button>
        </div>
      )}
      {myTurn && selected === null && <p className="mt-1.5 text-center text-[11px] text-white/60">내 카드를 눌러 연주/넘기기, 또는 동료 줄의 🎫 단서 주기</p>}
    </div>
  );
}

function Discards({ v }: { v: GameState }) {
  if (v.discards.length === 0) return null;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🗑 버려진 악보 {v.discards.length}장</span>
        <span className="font-normal text-white/55">⚠️ = 이제 다시 없는 카드</span>
      </div>
      <div className="flex flex-col gap-0.5 text-[11px]">
        {PART_IDS.map((part) => {
          const cards = v.discards.filter((c) => c.part === part).sort((a, b) => (a.num ?? 0) - (b.num ?? 0));
          if (cards.length === 0) return null;
          return (
            <div key={part} className="flex flex-wrap items-center gap-1">
              <span className="w-12 font-bold" style={{ color: PARTS[part].color }}>
                {PARTS[part].emoji} {PARTS[part].shape}
              </span>
              {cards.map((c, i) => {
                const gone = cards.filter((x) => x.num === c.num).length >= totalCopies(c.num!) && c.num! > v.played[part];
                return (
                  <span key={`${c.id}-${i}`} className={`rounded px-1 font-black tabular-nums ${gone ? "bg-rose-500/40 text-rose-100" : "bg-white/10"}`}>
                    {c.num}
                    {gone ? "⚠️" : ""}
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-indigo-300/40 bg-indigo-400/10 p-2.5 text-[12px] text-indigo-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🎼 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          <b>동료 카드는 다 보이고, 내 카드만 안 보여요.</b> 모두 한 팀이에요.
        </li>
        <li>무대에는 파트마다 1→2→3→4→5 순서로만 올라가요. 틀린 카드를 내면 💥 삑사리.</li>
        <li>
          차례마다 하나: <b>🎵 연주</b> · <b>🗑 넘기기</b>(🎫+1) · <b>🎫 단서</b> — 동료 한 명에게 &quot;이 파트&quot; 또는 &quot;이 번호&quot;인 카드를 전부 알려 줘요.
        </li>
        <li>내 카드에 🎯 연주 확정이 뜨면 안심하고 내도 돼요!</li>
      </ul>
    </div>
  );
}

function FinalPanel({ v, onGameEnd }: { v: GameState; onGameEnd: () => void }) {
  const o = v.outcome;
  const score = o?.score ?? scoreOf(v);
  const r = ratingOf(score);
  const goal = goalOf(v);
  // distinct cards the band still needed when every copy of them was thrown away
  const lostCritical = new Set(v.discards.filter((c) => c.part && c.num && c.num > v.played[c.part] && v.discards.filter((x) => x.part === c.part && x.num === c.num).length >= totalCopies(c.num)).map((c) => `${c.part}${c.num}`)).size;
  return (
    <div className={`${PANEL} border-amber-300/40 text-center`}>
      <div className="text-4xl">{r.emoji}</div>
      <div className="mt-1 text-3xl font-black tabular-nums">
        {score}
        <span className="text-base text-white/50"> / {MAX_SCORE}점</span>
      </div>
      <div className="mt-0.5 break-keep text-sm font-bold text-amber-100">{r.text}</div>
      <div className={`mx-auto mt-2 w-fit rounded-full px-3 py-1 text-sm font-black ${o?.won ? "bg-emerald-400 text-black" : "bg-white/15"}`}>
        {o?.won ? `🎉 공연 성공! (목표 ${goal}점)` : `목표 ${goal}점까지 ${Math.max(0, goal - score)}점 모자랐어요`}
      </div>
      <p className="mt-1.5 text-[11px] text-white/60">
        {o?.reason === "perfect" ? "🌟 다섯 파트 모두 완성!" : o?.reason === "mistakes" ? `💥 삑사리 ${maxMistakes(v)}번으로 공연이 중단됐어요` : "🔔 악보가 바닥나 마지막 소절까지 연주했어요"} · 삑사리 {v.mistakes}번 · 버린 카드 {v.discards.length}장
        {lostCritical > 0 ? ` · 다시 없는 카드를 ${lostCritical}장 잃음` : ""}
      </p>
      <button onClick={onGameEnd} className="mt-3 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
