"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { useHeldMinHeight } from "@/lib/useHeldMinHeight";
import {
  ALL_TUNED_BONUS,
  BOOST_MISS_PENALTY,
  DIAL_MAX,
  MISS_ZONE,
  ZONES,
  computeRankings,
  listenersOf,
  pendingSeats,
  toMHz,
  zoneOf,
  type EngineAction,
  type GameState,
  type NeedleResult,
  type RoundResult,
  type Seat,
} from "./engine";
import { CLUE_MAX, clueKnowledge, clueProblem, normalizeClue, spectrumOf, wordsNear, type Spectrum } from "./spectrums";
import { freqIntensity, freqSoundCues, getMindFrequencySound } from "./mindFrequencySound";

export interface MindFrequencyBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  /** seats a bot plays (to tell the DJ whether bot listeners know the clue) */
  botSeats: ReadonlySet<Seat>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number on every chip, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB"];

const PANEL = "rounded-2xl border border-white/10 bg-[#1b1410]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/80";
/** zone fill per points (4 → 1); the points number is always printed inside the band too */
const ZONE_FILL: Record<number, string> = { 4: "#f43f5e", 3: "#f59e0b", 2: "#38bdf8", 1: "#64748b" };
const NEEDLE_GAP_MS = 520;
const SWEEP_MS = 950;

function SeatDot({ seat, size = 5 }: { seat: Seat; size?: 5 | 6 }) {
  return (
    <b
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-black text-slate-900 ${size === 6 ? "h-6 w-6 text-xs" : "h-5 w-5 text-[11px]"}`}
      style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }}
      aria-hidden
    >
      {seat + 1}
    </b>
  );
}

// ───────────────────────── dial ─────────────────────────

interface DialNeedle {
  seat: Seat;
  pos: number;
  /** points label to pop (reveal) */
  points?: number;
  boost?: boolean;
  /** draw as my editable needle */
  mine?: boolean;
}

function Dial({
  card,
  target,
  showZones,
  sweeping,
  needles,
  editPos,
  onEdit,
  flash,
}: {
  card: Spectrum | null;
  target: number;
  showZones: boolean;
  sweeping?: boolean;
  needles: DialNeedle[];
  /** my needle while tuning (null = not editing) */
  editPos: number | null;
  onEdit?: (pos: number, final: boolean) => void;
  flash?: "perfect" | "miss" | null;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const posFromEvent = (e: ReactPointerEvent) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return null;
    return Math.max(0, Math.min(DIAL_MAX, Math.round(((e.clientX - r.left) / r.width) * DIAL_MAX)));
  };
  const editable = editPos !== null && !!onEdit;
  const pct = (p: number) => `${(p / DIAL_MAX) * 100}%`;

  return (
    <div className={`relative select-none ${flash === "miss" ? "animate-[mf-shake_0.4s_ease-in-out]" : ""}`}>
      {/* the glass dial */}
      <div
        ref={trackRef}
        className={`relative h-28 touch-none overflow-hidden rounded-xl border-2 border-amber-900/60 bg-gradient-to-b from-[#2b1d12] via-[#3a2716] to-[#1f150d] shadow-[inset_0_2px_12px_rgba(0,0,0,0.7)] sm:h-32 ${editable ? "cursor-ew-resize" : ""} ${flash === "perfect" ? "ring-4 ring-rose-300/70" : ""}`}
        onPointerDown={(e) => {
          if (!editable) return;
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = posFromEvent(e);
          if (p !== null) onEdit!(p, false);
        }}
        onPointerMove={(e) => {
          if (!editable || !dragging.current) return;
          const p = posFromEvent(e);
          if (p !== null) onEdit!(p, false);
        }}
        onPointerUp={(e) => {
          if (!editable) return;
          dragging.current = false;
          const p = posFromEvent(e);
          if (p !== null) onEdit!(p, true);
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        role="presentation"
      >
        {/* backlight glow */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(251,191,36,0.18),transparent_70%)]" />
        {/* zones */}
        {showZones && target >= 0 && (
          <div className="pointer-events-none absolute inset-y-0 left-0 right-0 animate-[mf-zone_0.45s_ease-out]">
            {[...ZONES].reverse().map((z) => {
              const from = Math.max(0, target - z.maxDist - 0.5);
              const to = Math.min(DIAL_MAX, target + z.maxDist + 0.5);
              return (
                <div key={z.points} className="absolute inset-y-3 flex items-start justify-center rounded-sm" style={{ left: pct(from), width: pct(to - from), background: ZONE_FILL[z.points], opacity: 0.55 + z.points * 0.08 }}>
                  {z.points !== 4 && (
                    <>
                      <span className="absolute left-0.5 top-0.5 text-[10px] font-black text-white drop-shadow">{z.points}</span>
                      <span className="absolute right-0.5 top-0.5 text-[10px] font-black text-white drop-shadow">{z.points}</span>
                    </>
                  )}
                  {z.points === 4 && <span className="mt-0.5 text-[10px] font-black text-white drop-shadow">4</span>}
                </div>
              );
            })}
            <div className="absolute inset-y-1 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_white]" style={{ left: pct(target) }} />
          </div>
        )}
        {/* static shimmer while the reveal sweeps */}
        {sweeping && <div className="pointer-events-none absolute inset-0 animate-[mf-static_0.12s_steps(2)_infinite] bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.08)_0_2px,transparent_2px_5px)]" />}
        {sweeping && <div className="pointer-events-none absolute inset-y-0 w-10 animate-[mf-sweep_0.95s_ease-in-out] bg-gradient-to-r from-transparent via-amber-200/60 to-transparent" />}
        {/* scale */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-9">
          {Array.from({ length: 21 }, (_, i) => i * 5).map((p) => (
            <div key={p} className="absolute bottom-0 -translate-x-1/2" style={{ left: pct(p) }}>
              <div className={`mx-auto w-px bg-amber-100/60 ${p % 25 === 0 ? "h-4" : "h-2"}`} />
            </div>
          ))}
          {[0, 25, 50, 75, 100].map((p) => (
            <span key={p} className={`absolute bottom-4 text-[9px] font-semibold tabular-nums text-amber-100/70 ${p === 0 ? "" : p === 100 ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: pct(p) }}>
              {toMHz(p)}
            </span>
          ))}
        </div>
        {/* needles */}
        {needles.map((n) => (
          <div key={`${n.seat}${n.mine ? "m" : ""}`} className={`pointer-events-none absolute inset-y-0 -translate-x-1/2 ${n.mine ? "" : "animate-[mf-drop_0.45s_cubic-bezier(.3,1.6,.5,1)]"}`} style={{ left: pct(n.pos), transition: n.mine ? "left 60ms linear" : undefined }}>
            <div className={`mx-auto h-full ${n.mine ? "w-1 bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.9)]" : "w-0.5 bg-white/85"}`} />
            <div className="absolute left-1/2 top-1 -translate-x-1/2">
              <span className={`flex items-center justify-center rounded-full border-2 border-black/50 font-black text-slate-900 ${n.mine ? "h-7 w-7 text-xs" : "h-5 w-5 text-[10px]"}`} style={{ background: SEAT_COLORS[n.seat % SEAT_COLORS.length] }}>
                {n.seat + 1}
              </span>
            </div>
            {n.points !== undefined && (
              <span className={`absolute left-1/2 top-8 -translate-x-1/2 animate-[mf-pop_0.5s_ease-out] whitespace-nowrap rounded-full px-1.5 text-[11px] font-black ${n.points > 0 ? "bg-black/70 text-amber-200" : "bg-black/70 text-white/60"}`}>
                {n.points > 0 ? `+${n.points}` : n.points}
                {n.boost && "🎯"}
              </span>
            )}
          </div>
        ))}
      </div>
      {/* poles */}
      {card ? (
        <div className="mt-1 flex items-start justify-between gap-2 text-sm font-black">
          <span className="flex items-center gap-1 text-sky-200">
            <span className="text-lg">{card.le}</span>
            {card.left}
          </span>
          <span className="pt-1 text-[10px] font-semibold text-white/40">◀ 0 · · · 100 ▶</span>
          <span className="flex items-center gap-1 text-right text-orange-200">
            {card.right}
            <span className="text-lg">{card.re}</span>
          </span>
        </div>
      ) : (
        <div className="mt-1 text-center text-xs text-white/40">채널을 고르는 중…</div>
      )}
    </div>
  );
}

// ───────────────────────── board ─────────────────────────

export default function MindFrequencyBoard({ state: v, viewerSeat: me, names, botSeats, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: MindFrequencyBoardProps) {
  const sound = getMindFrequencySound;
  useSoundCues(v, sound, freqSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", freqIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const ended = v.phase === "ended";
  const isDj = v.dj === me;
  const pending = pendingSeats(v);
  const myTurn = pending.includes(me) && (v.phase === "clue" || v.phase === "tune");
  // DJ panel / tuning panel / "waiting…" line / result list all take this one slot,
  // held at its tallest so the fullscreen height fit stops re-zooming every round.
  // Each panel stretches to fill it (flex-1), so the held height reads as panel, not a gap.
  const actionSlotRef = useHeldMinHeight<HTMLDivElement>();
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const card = v.card !== null ? spectrumOf(v.card) : null;

  // my-turn chime + last-5-s tick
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

  // victory / sign-off for this viewer
  const endRef = useRef(false);
  useEffect(() => {
    if (!ended || endRef.current) return;
    endRef.current = true;
    const rank = computeRankings(v).find((r) => r.seat === me)?.rank ?? 99;
    sound().play(rank === 1 ? "victory" : "defeat");
  }, [ended, v, me, sound]);

  // ── reveal timeline: sweep → zones → needles one by one (farthest first) ──
  const revealKey = v.phase === "reveal" && v.last ? v.last.round : -1;
  // a reveal already on screen when this board mounted (refresh / rejoin) shows in full at once
  const [mountReveal] = useState(revealKey);
  const [shown, setShown] = useState<{ key: number; step: number }>({ key: revealKey, step: 99 });
  if (shown.key !== revealKey) setShown({ key: revealKey, step: revealKey >= 0 ? 0 : 99 });
  useEffect(() => {
    if (revealKey < 0 || revealKey === mountReveal || !v.last) return;
    const order = revealOrder(v.last);
    const ids: number[] = [];
    ids.push(window.setTimeout(() => setShown({ key: revealKey, step: 1 }), SWEEP_MS));
    order.forEach((n, i) => {
      ids.push(
        window.setTimeout(() => {
          setShown({ key: revealKey, step: 2 + i });
          if (n.pos === null) return;
          sound().play("needle", n.base);
          if (n.boost) window.setTimeout(() => sound().play(n.base > 0 ? "boostHit" : "boostMiss"), 160);
        }, SWEEP_MS + 250 + i * NEEDLE_GAP_MS),
      );
    });
    const allTuned = v.last.allTuned;
    ids.push(
      window.setTimeout(() => {
        setShown({ key: revealKey, step: 99 });
        if (allTuned) sound().play("allTuned");
      }, SWEEP_MS + 250 + order.length * NEEDLE_GAP_MS + 150),
    );
    return () => ids.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timeline per revealed round
  }, [revealKey]);
  const step = shown.key === revealKey ? shown.step : 99;

  // ── my needle while tuning ──
  const [draft, setDraft] = useState<{ stage: number; pos: number; boost: boolean }>({ stage: -1, pos: 50, boost: false });
  const roundKey = v.round * 10 + (v.phase === "tune" ? 1 : 0);
  const cur = draft.stage === roundKey ? draft : { stage: roundKey, pos: 50, boost: false };
  const myTune = v.tunes[me] ?? null;
  const canTune = v.phase === "tune" && !isDj && !myTune;
  const lastDialSound = useRef({ at: 0, pos: -1 });
  function setPos(pos: number, final: boolean) {
    if (!canTune) return;
    const p = Math.max(0, Math.min(DIAL_MAX, pos));
    setDraft({ ...cur, pos: p });
    const now = performance.now();
    if (final || (Math.abs(p - lastDialSound.current.pos) >= 2 && now - lastDialSound.current.at > 55)) {
      lastDialSound.current = { at: now, pos: p };
      sound().play("dial", p);
    }
  }
  function nudge(d: number) {
    if (!canTune) return;
    setDraft({ ...cur, pos: Math.max(0, Math.min(DIAL_MAX, cur.pos + d)) });
    sound().play("nudge");
  }
  function lock() {
    if (!canTune) return;
    sound().play("lock");
    onAction({ type: "TUNE", seat: me, stage: v.stage, pos: cur.pos, boost: cur.boost });
  }

  // ── dial contents per phase ──
  const reveal = v.phase === "reveal" && v.last ? v.last : null;
  const revealOrderList = useMemo(() => (reveal ? revealOrder(reveal) : []), [reveal]);
  const needles: DialNeedle[] = [];
  let showZones = false;
  let target = -1;
  if (reveal) {
    target = reveal.target;
    showZones = step >= 1;
    revealOrderList.forEach((n, i) => {
      if (n.pos !== null && step >= 2 + i) needles.push({ seat: n.seat, pos: n.pos, points: n.points, boost: n.boost });
    });
  } else if (v.phase === "clue" || v.phase === "tune") {
    if (isDj && v.target >= 0) {
      target = v.target;
      showZones = true;
    }
    if (myTune && myTune.pos >= 0) needles.push({ seat: me, pos: myTune.pos, boost: myTune.boost });
    if (canTune) needles.push({ seat: me, pos: cur.pos, mine: true });
  }
  const best = reveal ? Math.max(...reveal.needles.map((n) => n.base)) : 0;
  const flash = reveal && step === 99 ? (best === 4 ? "perfect" : best === 0 ? "miss" : null) : null;

  // DJ's preview of the card being chosen
  const [djCard, setDjCard] = useState<{ round: number; idx: number }>({ round: -1, idx: 0 });
  const djIdx = djCard.round === v.round ? djCard.idx : 0;
  const djSpectrum = isDj && v.phase === "clue" && v.offer.length > 0 ? spectrumOf(v.offer[Math.min(djIdx, v.offer.length - 1)]) : null;
  const dialCard = card ?? djSpectrum ?? (reveal ? spectrumOf(reveal.card) : null);

  const listeners = listenersOf(v);
  const lockedCount = listeners.filter((s) => v.tunes[s]).length;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#2a1a10] via-[#17100b] to-[#0b0806] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn && !ended} sound={false} label={v.phase === "clue" ? "🎙 DJ 차례!" : "🎧 주파수를 맞춰요!"} />
      <style>{`
        @keyframes mf-drop{0%{transform:translate(-50%,-30px);opacity:0}100%{transform:translate(-50%,0);opacity:1}}
        @keyframes mf-pop{0%{transform:translate(-50%,6px) scale(.4);opacity:0}60%{transform:translate(-50%,-2px) scale(1.25)}100%{transform:translate(-50%,0) scale(1);opacity:1}}
        @keyframes mf-zone{0%{transform:scaleX(.2);opacity:0}100%{transform:scaleX(1);opacity:1}}
        @keyframes mf-sweep{0%{left:-10%}100%{left:105%}}
        @keyframes mf-static{0%{transform:translateX(0)}100%{transform:translateX(3px)}}
        @keyframes mf-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}
        @keyframes mf-onair{0%,100%{opacity:1;box-shadow:0 0 12px rgba(239,68,68,.9)}50%{opacity:.45;box-shadow:0 0 2px rgba(239,68,68,.4)}}
        @keyframes mf-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
        @keyframes mf-banner{0%{transform:scale(.7);opacity:0}15%{transform:scale(1.05);opacity:1}25%{transform:scale(1)}85%{opacity:1}100%{opacity:0}}
      `}</style>

      {reveal && step === 99 && <ResultBanner key={reveal.round} r={reveal} me={me} nameOf={nameOf} />}

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">📻</span>
          마음 주파수
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
            {ended ? "방송 종료" : `라운드 ${v.round + 1}/${v.totalRounds}`}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && v.phase !== "reveal" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="📻" label="Late Night Radio" preview="onAir" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* scoreboard */}
      <div className="flex flex-wrap gap-1" aria-label="점수판">
        {Array.from({ length: v.seatCount }, (_, seat) => {
          const role = seat === v.dj && !ended ? "🎙" : v.phase === "tune" ? (v.tunes[seat] ? "🔒" : "🎧") : "";
          return (
            <span key={seat} className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] ${seat === me ? "border-amber-300/60 bg-amber-400/15" : "border-white/10 bg-black/30"}`} title={`${nameOf(seat)} · ${v.scores[seat]}점${seat === v.dj ? " · 이번 DJ" : ""}`}>
              <SeatDot seat={seat} />
              <span className="max-w-20 truncate">{seat === me ? "나" : nameOf(seat)}</span>
              <b className="tabular-nums text-amber-200">{v.scores[seat]}</b>
              {role && <span aria-hidden>{role}</span>}
              {(v.boostsLeft[seat] ?? 0) > 0 && !ended && <span className="text-[9px] text-white/50">🎯{v.boostsLeft[seat]}</span>}
            </span>
          );
        })}
      </div>

      {v.round === 0 && v.phase !== "reveal" && !ended && <CoachCard />}

      {/* on-air strip: DJ + clue */}
      {!ended && (
        <div className={`${PANEL} flex flex-wrap items-center gap-2`}>
          <span className="flex items-center gap-1.5 rounded-md bg-black/50 px-2 py-1 text-[10px] font-black tracking-widest text-red-400">
            <span className="h-2 w-2 rounded-full bg-red-500 animate-[mf-onair_1.4s_ease-in-out_infinite]" />
            ON AIR
          </span>
          <span className="flex items-center gap-1 text-xs text-white/70">
            <SeatDot seat={v.dj} /> DJ <b className="text-white">{v.dj === me ? "나" : nameOf(v.dj)}</b>
          </span>
          {v.clue !== null && v.phase !== "clue" ? (
            <span className="ml-auto flex min-w-0 items-center gap-1.5 rounded-xl border border-amber-300/50 bg-amber-400/15 px-3 py-1 text-base font-black text-amber-50 animate-[mf-in_0.35s_ease-out]">
              🎙 “{v.clue}”{v.autoClue && <span className="text-[10px] font-semibold text-white/50">(자동 송출)</span>}
            </span>
          ) : reveal ? null : (
            <span className="ml-auto text-xs text-white/50">{isDj ? "채널을 고르고 사연을 보내세요" : "사연을 고르는 중…"}</span>
          )}
        </div>
      )}

      {/* the dial */}
      {!ended && (
        <div className={PANEL}>
          <Dial card={dialCard} target={target} showZones={showZones} sweeping={!!reveal && step === 0} needles={needles} editPos={canTune ? cur.pos : null} onEdit={setPos} flash={flash} />
          {isDj && (v.phase === "clue" || v.phase === "tune") && (
            <p className="mt-1 text-center text-[11px] text-amber-100/80">
              🤫 비밀 주파수 <b className="tabular-nums">{toMHz(v.target)} MHz</b> — 나만 보여요. 띠 안 숫자 = 청취자 점수
            </p>
          )}
        </div>
      )}

      {/* action areas */}
      {!ended && (
      <div ref={actionSlotRef} className="flex flex-col">
      {!ended && v.phase === "clue" && isDj && (
        <DjPanel v={v} botSeats={botSeats} idx={djIdx} onIdx={(i) => {
          sound().play("select");
          setDjCard({ round: v.round, idx: i });
        }} onSend={(cardId, clue) => onAction({ type: "CLUE", seat: me, stage: v.stage, card: cardId, clue })} />
      )}
      {!ended && v.phase === "clue" && !isDj && (
        <div className={`${PANEL} flex flex-1 items-center justify-center text-center text-sm text-white/70`}>
          <p>
            <SeatDot seat={v.dj} /> <b>{nameOf(v.dj)}</b>이(가) 채널을 고르고 사연을 쓰는 중… 📝
          </p>
        </div>
      )}
      {!ended && v.phase === "tune" && canTune && (
        <div className={`${PANEL} flex flex-1 flex-col justify-center border-red-400/40`}>
          <div className={H}>
            <span>🎧 다이얼을 끌거나 눌러 바늘을 맞추고 확정하세요</span>
            <span className="tabular-nums text-amber-200">{toMHz(cur.pos)} MHz</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => nudge(-1)} className="h-11 w-11 shrink-0 rounded-xl border border-white/20 bg-white/5 text-lg font-black active:scale-95" aria-label="왼쪽으로 조금">
              ◀
            </button>
            <input
              type="range"
              min={0}
              max={DIAL_MAX}
              value={cur.pos}
              onChange={(e) => setPos(Number(e.target.value), false)}
              onKeyUp={() => setPos(cur.pos, true)}
              aria-label={`내 바늘 위치 (${card?.left ?? "왼쪽"} 0 ~ ${card?.right ?? "오른쪽"} 100)`}
              className="h-11 min-w-0 flex-1 accent-red-500"
            />
            <button type="button" onClick={() => nudge(1)} className="h-11 w-11 shrink-0 rounded-xl border border-white/20 bg-white/5 text-lg font-black active:scale-95" aria-label="오른쪽으로 조금">
              ▶
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={(v.boostsLeft[me] ?? 0) <= 0}
              onClick={() => {
                if (!cur.boost) sound().play("boost");
                else sound().play("ui");
                setDraft({ ...cur, boost: !cur.boost });
              }}
              aria-pressed={cur.boost}
              className={`h-11 rounded-xl border-2 px-3 text-xs font-black transition active:scale-95 disabled:opacity-35 ${cur.boost ? "border-rose-200 bg-rose-500 text-white shadow-[0_0_14px_rgba(244,63,94,0.6)]" : "border-rose-300/40 bg-rose-500/10 text-rose-100"}`}
              title={`점수 ×2, 0점이면 −${BOOST_MISS_PENALTY}`}
            >
              🎯 확신 {cur.boost ? "ON" : "OFF"} <span className="font-normal opacity-80">(남은 {v.boostsLeft[me] ?? 0})</span>
            </button>
            <button type="button" onClick={lock} className="h-11 flex-1 rounded-xl bg-red-500 text-sm font-black text-white shadow-lg transition hover:bg-red-400 active:scale-[0.98]">
              🔒 {toMHz(cur.pos)} MHz로 확정{cur.boost ? " (×2)" : ""}
            </button>
          </div>
        </div>
      )}
      {!ended && v.phase === "tune" && !canTune && (
        <div className={`${PANEL} flex flex-1 items-center justify-center text-center text-sm text-white/70`}>
          <p>
          {isDj ? "🎙 청취자들이 주파수를 맞추는 중… 내 사연이 잘 닿기를!" : `🔒 확정했어요${myTune?.boost ? " (🎯 확신)" : ""} — 다른 청취자를 기다리는 중`} <b className="tabular-nums text-amber-200">({lockedCount}/{listeners.length})</b>
          </p>
        </div>
      )}
      {/* The result panel's space is held (invisible) from the first reveal frame:
          popping it in when the needles finish grew the board mid-animation, and the
          fullscreen height fit then shrank the whole dial at the climax. */}
      {!ended && reveal && (step === 99 ? <RevealPanel r={reveal} me={me} nameOf={nameOf} /> : <div className="invisible" aria-hidden><RevealPanel r={reveal} me={me} nameOf={nameOf} /></div>)}

      </div>
      )}

      {ended && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 방송 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {v.history.length === 0 && <li className="text-white/50">첫 방송을 준비하고 있어요. DJ의 사연을 기다려 주세요.</li>}
          {v.history.slice(0, 12).map((r, i) => (
            <li key={r.round} className={i === 0 ? "animate-[mf-in_0.3s_ease-out] font-semibold text-white" : ""}>
              {roundLine(r, nameOf)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Reveal suspense: farthest needle first, the closest last; missing needles first of all. */
function revealOrder(r: RoundResult): NeedleResult[] {
  return [...r.needles].sort((a, b) => (b.dist ?? 999) - (a.dist ?? 999) || a.seat - b.seat);
}

function roundLine(r: RoundResult, nameOf: (s: Seat) => string): string {
  const sp = spectrumOf(r.card);
  const best = [...r.needles].filter((n) => n.pos !== null).sort((a, b) => (a.dist ?? 999) - (b.dist ?? 999))[0];
  return `R${r.round + 1} 🎙${nameOf(r.dj)} “${r.clue}” (${sp.left}↔${sp.right}) → ${toMHz(r.target)}MHz · DJ +${r.djPoints}${r.allTuned ? " 📶" : ""}${best ? ` · 최근접 ${nameOf(best.seat)} +${best.points}` : ""}`;
}

// ───────────────────────── DJ panel ─────────────────────────

function DjPanel({ v, botSeats, idx, onIdx, onSend }: { v: GameState; botSeats: ReadonlySet<Seat>; idx: number; onIdx: (i: number) => void; onSend: (card: number, clue: string) => void }) {
  const [text, setText] = useState("");
  const [hint, setHint] = useState(false);
  const sound = getMindFrequencySound;
  const cardId = v.offer[Math.min(idx, v.offer.length - 1)];
  const sp = spectrumOf(cardId);
  const problem = text ? clueProblem(sp, text) : null;
  const botListeners = listenersOf(v).filter((s) => botSeats.has(s)).length;
  const knowledge = text && !problem ? clueKnowledge(sp, text).kind : null;
  const near = useMemo(() => wordsNear(sp, v.target).slice(0, 3), [sp, v.target]);
  const send = () => {
    if (!text || problem) {
      sound().play("invalid");
      return;
    }
    onSend(cardId, normalizeClue(text));
  };
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>
        <span>🎙 내가 DJ — ① 채널 고르기 ② 사연 보내기</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="채널 카드">
        {v.offer.map((id, i) => {
          const c = spectrumOf(id);
          const on = i === idx;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onIdx(i)}
              className={`min-h-11 rounded-xl border-2 px-2 py-1.5 text-left text-xs font-bold transition active:scale-[0.98] ${on ? "border-amber-300 bg-amber-400/20 text-white" : "border-white/15 bg-white/5 text-white/60 hover:border-white/30"}`}
            >
              <span className="block truncate">
                {c.le} {c.left}
              </span>
              <span className="block truncate text-right">
                {c.right} {c.re}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value.slice(0, CLUE_MAX + 4));
            sound().play("key");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="사연 한마디 (예: 사우나)"
          aria-label="사연"
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-base font-bold text-white placeholder:text-white/35 focus:border-amber-300 focus:outline-none"
        />
        <button type="button" onClick={send} disabled={!text || !!problem} className="h-11 shrink-0 rounded-xl bg-amber-400 px-4 text-sm font-black text-slate-950 disabled:opacity-40">
          📡 송출
        </button>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px]">
        <span className="text-white/45">
          {normalizeClue(text).length}/{CLUE_MAX}자 · 숫자·양 끝 말·위치 말 금지
        </span>
        {problem && <span className="text-rose-300">⚠️ {problem}</span>}
      </div>
      {knowledge && botListeners > 0 && (
        <p className={`mt-1 text-[11px] ${knowledge === "unknown" ? "text-amber-200" : "text-emerald-300"}`}>
          {knowledge === "exact" ? "🤖 봇 청취자가 아는 단어예요" : knowledge === "partial" ? "🤖 봇 청취자는 비슷한 단어로 짐작해요" : "🤖 봇 청취자는 이 단어를 몰라서 감으로 찍어요 (사람은 상관없어요)"}
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {!hint ? (
          <button type="button" onClick={() => setHint(true)} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/60 hover:border-white/30">
            💡 막히면 힌트 보기
          </button>
        ) : (
          <>
            <span className="text-[11px] text-white/55">💡 근처 단어</span>
            {near.map(([w, p]) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  setText(w);
                  sound().play("select");
                }}
                className="rounded-full border border-amber-300/40 bg-amber-400/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100"
                title={`${toMHz(p)} MHz 쯤`}
              >
                {w}
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── reveal + results ─────────────────────────

function RevealPanel({ r, me, nameOf }: { r: RoundResult; me: Seat; nameOf: (s: Seat) => string }) {
  const rows = [...r.needles].sort((a, b) => b.points - a.points || (a.dist ?? 999) - (b.dist ?? 999));
  // 6-8 players: two compact columns (name · zone icon · points). A 7-row list was the
  // tallest thing in the shared action slot, which then held that height every round.
  const two = rows.length > 4;
  return (
    <div className={`${PANEL} flex flex-1 flex-col border-amber-300/40 animate-[mf-in_0.3s_ease-out]`}>
      <div className={H}>
        <span>📡 정답 {toMHz(r.target)} MHz</span>
        <span className="font-normal text-white/60">
          🎙 {r.dj === me ? "나" : nameOf(r.dj)} +{r.djPoints}
          {r.allTuned && ` (📶 전원 수신 +${ALL_TUNED_BONUS})`}
          {r.autoClue && " (자동 송출 0점)"}
        </span>
      </div>
      <div className={two ? "grid grid-cols-2 gap-0.5" : "flex flex-col gap-0.5"}>
        {rows.map((n) => {
          const z = n.dist === null ? null : zoneOf(n.dist);
          return (
            <div key={n.seat} className={`flex min-w-0 items-center justify-between rounded-lg ${two ? "gap-1 px-1.5" : "px-2"} py-1 text-xs ${n.seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
              <span className="flex min-w-0 items-center gap-1 font-bold">
                <SeatDot seat={n.seat} /> <span className="truncate">{n.seat === me ? "나" : nameOf(n.seat)}</span>
              </span>
              <span className={`flex shrink-0 items-center tabular-nums ${two ? "gap-1" : "gap-2"}`}>
                {n.pos === null ? (
                  <span className="text-white/45">{two ? "⌛" : "⌛ 시간 초과"}</span>
                ) : two ? (
                  <span title={`${toMHz(n.pos)} MHz · ${z!.label}`}>{z!.icon}</span>
                ) : (
                  <>
                    <span className="text-white/60">{toMHz(n.pos)}</span>
                    <span>
                      {z!.icon} {z!.label}
                    </span>
                  </>
                )}
                <b className={n.points > 0 ? "text-amber-200" : "text-white/50"}>
                  {n.points > 0 ? `+${n.points}` : n.points}
                  {n.boost && "🎯"}
                </b>
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-auto pt-1 text-center text-[10px] text-white/45">잠시 후 다음 라운드…</p>
    </div>
  );
}

function ResultBanner({ r, me, nameOf }: { r: RoundResult; me: Seat; nameOf: (s: Seat) => string }) {
  const mine = r.needles.find((n) => n.seat === me);
  const best = Math.max(...r.needles.map((n) => n.base));
  let icon = "📻";
  let title = "";
  let sub = "";
  let cls = "border-sky-200 from-sky-700/95 to-slate-950/95";
  if (r.dj === me) {
    icon = r.allTuned ? "📶" : "🎙";
    title = r.allTuned ? "전원 수신! 사연이 모두에게 닿았어요" : `DJ 점수 +${r.djPoints}`;
    sub = r.autoClue ? "시간 초과로 자동 송출됐어요 (DJ 0점)" : `청취자 평균 기준 +${r.djPoints}`;
    cls = r.allTuned ? "border-amber-200 from-amber-600/95 to-amber-950/95" : cls;
  } else if (mine) {
    const z = mine.dist === null ? null : zoneOf(mine.dist);
    if (mine.pos === null) {
      icon = "⌛";
      title = "시간 초과 — 0점";
      cls = "border-slate-200 from-slate-600/95 to-slate-900/95";
    } else {
      icon = z!.icon;
      title = `${z!.label}! ${mine.points > 0 ? `+${mine.points}` : mine.points}${mine.boost ? " 🎯" : ""}`;
      sub = mine.dist === 0 ? "정확히 그 주파수!" : `정답과 ${mine.dist}칸 차이`;
      cls = mine.base === 4 ? "border-rose-200 from-rose-600/95 to-rose-950/95" : mine.base === 0 ? "border-slate-200 from-slate-600/95 to-slate-900/95" : cls;
    }
  } else {
    title = best === 4 ? "📡 완벽 수신이 나왔어요!" : "공개!";
    sub = `🎙 ${nameOf(r.dj)} +${r.djPoints}`;
  }
  return (
    <div className="pointer-events-none absolute inset-x-2 top-12 z-30 flex justify-center" role="status" aria-live="polite">
      <div className={`w-full max-w-sm animate-[mf-banner_2.6s_ease-out_forwards] rounded-2xl border-2 bg-gradient-to-b px-3 py-2.5 text-center shadow-2xl ${cls}`}>
        <div className="text-3xl">{icon}</div>
        <div className="mt-0.5 break-keep text-base font-black">{title}</div>
        {sub && <div className="mt-0.5 break-keep text-xs text-white/85">{sub}</div>}
      </div>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-amber-300/40 bg-amber-400/10 p-2.5 text-[12px] text-amber-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>📻 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="h-8 w-8 rounded-full text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          🎙 <b>DJ</b>만 비밀 주파수를 봐요. 채널(예: 차가운 ↔ 뜨거운)에서 그 위치쯤의 <b>단어 하나</b>를 보내요.
        </li>
        <li>
          🎧 나머지는 <b>각자 몰래</b> 바늘을 맞추고 확정 — 가까울수록 4·3·2·1점.
        </li>
        <li>🎯 확신 칩은 점수 ×2, 대신 0점이면 −1. DJ는 청취자 평균만큼 + 모두 2점 이상이면 +1.</li>
        <li>모두 DJ를 같은 횟수만큼 하면 끝, 총점 1등 승리!</li>
      </ul>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  const myRank = ranks.find((r) => r.seat === me)?.rank ?? 0;
  return (
    <div className={`${PANEL} ${myRank === 1 ? "border-amber-300/60" : "border-white/20"}`}>
      <div className="text-center">
        <div className="text-4xl">{myRank === 1 ? "🏆" : "📻"}</div>
        <div className="mt-1 text-lg font-black">{myRank === 1 ? "오늘의 베스트 청취자!" : `방송 종료 — ${myRank}위`}</div>
        <p className="text-xs text-white/70">{v.totalRounds}라운드 방송을 마쳤어요. 동점이면 📡 완벽 수신 → DJ 점수 → 오차 합 순.</p>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        {ranks.map((r) => {
          const t = v.tally[r.seat] ?? {};
          return (
            <div key={r.seat} className={`flex items-center justify-between rounded-lg px-2 py-1 text-xs ${r.seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
              <span className="flex min-w-0 items-center gap-1 font-bold">
                <span className="w-5 text-center">{r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : r.rank}</span>
                <SeatDot seat={r.seat} /> <span className="truncate"><SeatName>{nameOf(r.seat)}</SeatName></span>
              </span>
              <span className="flex shrink-0 gap-2 tabular-nums text-white/80">
                <span title="완벽 수신">📡{t.perfects ?? 0}</span>
                <span title="DJ 점수">🎙{t.djPoints ?? 0}</span>
                <b className="text-amber-200">{r.score}점</b>
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-1.5 text-center text-[10px] text-white/45">
        구역 점수: {ZONES.map((z) => `${z.icon}${z.points}`).join(" · ")} · {MISS_ZONE.icon}0
      </p>
      <button onClick={onGameEnd} className="mt-2 h-11 w-full rounded-xl bg-amber-400 text-sm font-bold text-slate-900 hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
