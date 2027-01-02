"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { useHeldMinHeight } from "@/lib/useHeldMinHeight";
import { clampHsb, hintsFor, hsbToHex, inkOn, TIER_INFO, tierOf, type Hsb, type Tier } from "./color";
import {
  computeRankings,
  maxTotal,
  MODE_INFO,
  namedOf,
  phaseMs,
  shareText,
  startColor,
  targetOf,
  targetVisible,
  titles,
  TOOL_INFO,
  type ColorState,
  type Move,
  type RoundReport,
  type Seat,
} from "./engine";
import { colorRecallCues, getColorRecallSound } from "./colorRecallSound";
import RulebookModal from "./RulebookModal";
import { MAX_DROPS, mixLabel, mixToHsb, PAINTS, type Mix } from "./paint";
import PaintStudio, { dishMix, EMPTY_DISH, type Dish } from "./PaintStudio";

const PANEL = "rounded-2xl border border-white/10 bg-white/[0.04] p-3 light:border-slate-200 light:bg-white light:shadow-sm";
const TIER_TEXT: Record<Tier, string> = {
  perfect: "text-fuchsia-200 light:text-fuchsia-700",
  great: "text-emerald-300 light:text-emerald-700",
  good: "text-yellow-200 light:text-yellow-700",
  close: "text-orange-300 light:text-orange-700",
  miss: "text-rose-300 light:text-rose-700",
};

const CSS = `
@keyframes cr-pop { 0% { transform: scale(.5); opacity: 0 } 70% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
@keyframes cr-rise { 0% { transform: translateY(10px); opacity: 0 } 100% { transform: translateY(0); opacity: 1 } }
@keyframes cr-wipe { from { clip-path: inset(0 100% 0 0) } to { clip-path: inset(0 0 0 0) } }
@keyframes cr-shine { 0% { transform: translateX(-120%) rotate(20deg) } 100% { transform: translateX(220%) rotate(20deg) } }
@keyframes cr-drip { 0% { transform: scale(.2); opacity: .9 } 100% { transform: scale(2.6); opacity: 0 } }
@keyframes cr-pulse { 0%,100% { transform: scale(1) } 50% { transform: scale(1.06) } }
@keyframes cr-alarm { 0%,100% { box-shadow: 0 0 0 1px rgba(244,63,94,.35) } 50% { box-shadow: 0 0 0 3px rgba(244,63,94,.85), 0 0 24px rgba(244,63,94,.35) } }
@keyframes cr-beat { 0%,100% { transform: scale(1) } 15% { transform: scale(1.18) } 30% { transform: scale(1) } }
@media (prefers-reduced-motion: reduce) { .cr-anim { animation: none !important } }
.cr-range { -webkit-appearance: none; appearance: none; width: 100%; height: 44px; border-radius: 14px; outline: none; cursor: pointer; touch-action: pan-y; border: 1px solid rgba(255,255,255,.18); }
.cr-range:focus-visible { box-shadow: 0 0 0 3px rgba(56,189,248,.7) }
.cr-range:disabled { cursor: default; opacity: .55 }
.cr-range::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 26px; height: 52px; border-radius: 10px; background: var(--cr-thumb, #fff); border: 3px solid #fff; box-shadow: 0 0 0 2px rgba(0,0,0,.55), 0 4px 10px rgba(0,0,0,.4); }
.cr-range::-moz-range-thumb { width: 22px; height: 46px; border-radius: 10px; background: var(--cr-thumb, #fff); border: 3px solid #fff; box-shadow: 0 0 0 2px rgba(0,0,0,.55), 0 4px 10px rgba(0,0,0,.4); }
.cr-range::-moz-range-track { background: transparent; }
`;

/** Gradient across a slider, sampled from real colours so the track shows exactly what you'll get. */
function track(stops: Hsb[]): string {
  return `linear-gradient(to right, ${stops.map((c, i) => `${hsbToHex(c)} ${Math.round((i / (stops.length - 1)) * 100)}%`).join(", ")})`;
}

function CountUp({ value, ms = 900 }: { value: number; ms?: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setShown(value * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{shown.toFixed(1)}</>;
}

function Swatch({ color, className = "", label, children }: { color: Hsb; className?: string; label?: string; children?: React.ReactNode }) {
  const ink = inkOn(color);
  return (
    <div className={`relative overflow-hidden rounded-2xl ${className}`} style={{ background: hsbToHex(color), color: ink }} role="img" aria-label={label}>
      {children}
    </div>
  );
}

interface Props {
  state: ColorState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  connectedSeats: Set<Seat>;
  botSeats: Set<Seat>;
  phaseStart: number;
  nowMs: number;
  /** What I committed this round (kept by the room for the reveal), if anything. */
  myCommitted: Move | null;
  onCommit: (m: Move) => void;
  /** Slider / cup draft on every change, so the room can lock it in when time runs out (null = emptied the cup). */
  onDraft?: (step: number, m: Move | null) => void;
  onGameEnd: () => void;
}

export default function ColorRecallBoard({ state, viewerSeat, names, connectedSeats, botSeats, phaseStart, nowMs, myCommitted, onCommit, onDraft, onGameEnd }: Props) {
  const [rules, setRules] = useState(false);
  const [showNums, setShowNums] = useState(false);
  const [copied, setCopied] = useState(false);
  const [draftRaw, setDraft] = useState<{ round: number; c: Hsb } | null>(null);
  const [studio, setStudio] = useState<{ round: number; dish: Dish; undo: Dish[]; merged?: number[] } | null>(null);
  const [brush, setBrush] = useState<number | null>(null);
  const [slUndo, setSlUndo] = useState<{ round: number; stack: Hsb[] } | null>(null);
  const blobId = useRef(1);
  const lastPush = useRef(0);
  const name = useCallback((s: Seat) => (s === viewerSeat ? "나" : (names[s] ?? `${s + 1}번`)), [names, viewerSeat]);

  const playing = viewerSeat >= 0 && viewerSeat < state.playerCount;
  const mode = state.options.mode;
  const target = targetOf(state);
  const named = namedOf(target);
  const ended = state.phase === "ended";
  const paint = state.options.tool === "paint";
  const liveDish = studio && studio.round === state.round ? studio.dish : null;
  const committedMix = myCommitted?.mix;
  const dish: Dish = useMemo(() => liveDish ?? (committedMix ? { mixed: committedMix, pending: [] } : EMPTY_DISH), [liveDish, committedMix]);
  const dishUndo = useMemo(() => (studio && studio.round === state.round ? studio.undo : []), [studio, state.round]);
  const sliderUndo = useMemo(() => (slUndo && slUndo.round === state.round ? slUndo.stack : []), [slUndo, state.round]);
  const mix: Mix = useMemo(() => committedMix ?? dishMix(dish), [committedMix, dish]);
  const mixColor = mixToHsb(mix);
  const touched = paint ? !!mixColor : !!draftRaw && draftRaw.round === state.round;
  const draft: Hsb = useMemo(() => (!paint && touched ? draftRaw!.c : playing && !paint ? startColor(state, viewerSeat) : { h: 0, s: 0, b: 50 }), [paint, touched, draftRaw, playing, state, viewerSeat]);
  const cupEmpty = paint && !myCommitted && !mixColor;
  const shown: Hsb = myCommitted ?? (paint ? (mixColor ?? { h: 30, s: 6, b: 24 }) : draft);
  const ms = phaseMs(state);
  const remain = ended ? 0 : Math.max(0, phaseStart + ms - nowMs);
  const left = Math.ceil(remain / 1000);
  const frac = ms ? Math.max(0, Math.min(1, remain / ms)) : 0;

  const hurry = state.phase === "make" && left <= 5;
  useSuiteBgm(getColorRecallSound, !ended, state.phase === "memorize" || hurry ? 1 : 0);
  const classify = useMemo(() => colorRecallCues(viewerSeat), [viewerSeat]);
  useSoundCues(state, getColorRecallSound, classify);

  const canMake = playing && state.phase === "make" && state.commits[viewerSeat] === null && !myCommitted;
  // ready / memorize / make / result take one stage slot held at its tallest, each stretched
  // to fill it: swapping them re-zoomed the fullscreen board 4× a round (0.80↔0.97 on phones),
  // once right before the 3-second memorize swatch.
  const stageSlotRef = useHeldMinHeight<HTMLDivElement>();
  const lastSlide = useRef(0);
  const setChannel = useCallback(
    (k: keyof Hsb, v: number) => {
      if (!canMake) return;
      const c = clampHsb({ ...draft, [k]: v });
      const now0 = performance.now();
      // one undo step per gesture: a pause of 0.6 s starts a new one
      if (now0 - lastPush.current > 600) setSlUndo({ round: state.round, stack: [...sliderUndo, draft].slice(-60) });
      lastPush.current = now0;
      setDraft({ round: state.round, c });
      onDraft?.(state.step, c);
      const now = performance.now();
      if (now - lastSlide.current > 90) {
        lastSlide.current = now;
        getColorRecallSound().play("slide");
      }
    },
    [canMake, draft, sliderUndo, state.round, state.step, onDraft],
  );
  const undoSlider = useCallback(() => {
    if (!canMake || !sliderUndo.length) return;
    const prev = sliderUndo[sliderUndo.length - 1];
    setSlUndo({ round: state.round, stack: sliderUndo.slice(0, -1) });
    setDraft({ round: state.round, c: prev });
    onDraft?.(state.step, prev);
    lastPush.current = 0;
    getColorRecallSound().play("undo");
  }, [canMake, sliderUndo, state.round, state.step, onDraft]);
  const resetSlider = useCallback(() => {
    if (!canMake) return;
    const start = startColor(state, viewerSeat);
    setSlUndo({ round: state.round, stack: [...sliderUndo, draft].slice(-60) });
    setDraft({ round: state.round, c: start });
    onDraft?.(state.step, start);
    lastPush.current = 0;
    getColorRecallSound().play("wipe");
  }, [canMake, state, viewerSeat, sliderUndo, draft, onDraft]);

  /* 🎨 palette: every change that alters the recipe is one undo step and a fresh draft. */
  const applyDish = useCallback(
    (next: Dish) => {
      if (!canMake) return;
      setStudio((s) => ({ round: state.round, dish: next, undo: [...dishUndo, dish].slice(-60), merged: s && s.round === state.round ? s.merged : [] }));
      const m = dishMix(next);
      const c = mixToHsb(m);
      onDraft?.(state.step, c ? { ...c, mix: m } : null);
    },
    [canMake, state.round, state.step, dishUndo, dish, onDraft],
  );
  const pickBrush = useCallback(
    (i: number) => {
      if (!canMake) return;
      setBrush(i);
      getColorRecallSound().play("dip");
    },
    [canMake],
  );
  const dab = useCallback(
    (x: number, y: number, p: number | null = brush) => {
      if (!canMake || p === null) return;
      if (mix[p] >= MAX_DROPS) {
        getColorRecallSound().play("nope");
        return;
      }
      applyDish({ mixed: dish.mixed, pending: [...dish.pending, { id: blobId.current++, p, x, y }] });
      getColorRecallSound().play("dab");
    },
    [canMake, brush, mix, dish, applyDish],
  );
  const mergeBlobs = useCallback(
    (ids: number[]) => {
      setStudio((s) => {
        if (!s || s.round !== state.round) return s;
        const mixed = [...s.dish.mixed];
        const pending = s.dish.pending.filter((b) => {
          if (!ids.includes(b.id)) return true;
          mixed[b.p] += 1;
          return false;
        });
        return { ...s, dish: { mixed, pending }, merged: [...(s.merged ?? []), ...ids] };
      });
    },
    [state.round],
  );
  const removeOne = useCallback(
    (i: number) => {
      if (!canMake || mix[i] <= 0) return;
      const at = dish.pending.findLastIndex((b) => b.p === i);
      if (at >= 0) applyDish({ mixed: dish.mixed, pending: dish.pending.filter((_, k) => k !== at) });
      else applyDish({ mixed: dish.mixed.map((v, j) => (j === i ? v - 1 : v)), pending: dish.pending });
      getColorRecallSound().play("wipe");
    },
    [canMake, mix, dish, applyDish],
  );
  const undoDish = useCallback(() => {
    if (!canMake || !dishUndo.length) return;
    // blobs that have since been stirred in stay stirred — undo takes back the action, not the stirring
    const merged = new Set(studio && studio.round === state.round ? (studio.merged ?? []) : []);
    const back = dishUndo[dishUndo.length - 1];
    const prev: Dish = { mixed: [...back.mixed], pending: back.pending.filter((b) => !merged.has(b.id)) };
    for (const b of back.pending) if (merged.has(b.id)) prev.mixed[b.p] += 1;
    setStudio({ round: state.round, dish: prev, undo: dishUndo.slice(0, -1), merged: [...merged] });
    const m = dishMix(prev);
    const c = mixToHsb(m);
    onDraft?.(state.step, c ? { ...c, mix: m } : null);
    getColorRecallSound().play("undo");
  }, [canMake, dishUndo, studio, state.round, state.step, onDraft]);
  const clearDish = useCallback(() => {
    if (!canMake || dishMix(dish).every((v) => v === 0)) return;
    applyDish(EMPTY_DISH);
    getColorRecallSound().play("wipe");
  }, [canMake, dish, applyDish]);
  const commit = useCallback(() => {
    if (!canMake) return;
    if (paint) {
      if (!mixColor) return;
      getColorRecallSound().play("commit");
      onCommit({ ...mixColor, mix });
      return;
    }
    getColorRecallSound().play("commit");
    onCommit(draft);
  }, [canMake, paint, mixColor, mix, draft, onCommit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type !== "range")) return;
      if (e.key === "Enter" && canMake) {
        e.preventDefault();
        commit();
      }
      if (!canMake) return;
      // Ctrl/Cmd+Z undo, Delete clears (paint) / resets (sliders)
      if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z") && !e.shiftKey) {
        e.preventDefault();
        if (paint) undoDish();
        else undoSlider();
        return;
      }
      if (e.key === "Delete" && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        if (paint) clearDish();
        else resetSlider();
        return;
      }
      // 🎨 paint: 1–5 dips the brush and dabs a drop, Shift + 1–5 scoops one out
      const n = /^Digit([1-5])$/.exec(e.code);
      if (paint && n && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const i = Number(n[1]) - 1;
        if (e.shiftKey) removeOne(i);
        else {
          setBrush(i);
          const a = Math.random() * Math.PI * 2;
          const r = 0.15 + Math.random() * 0.45;
          dab(Math.cos(a) * r, Math.sin(a) * r, i);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canMake, commit, paint, undoDish, undoSlider, clearDish, resetSlider, removeOne, dab]);

  useEffect(() => {
    if (hurry && left > 0 && canMake) getColorRecallSound().play(left <= 3 ? "tock" : "tick");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  const rankings = computeRankings(state);
  const myRow = rankings.find((row) => row.seat === viewerSeat);
  const r = state.phase === "resolved" || ended ? state.last : null;
  const lockedCount = state.commits.filter((c) => c !== null).length;
  const info = MODE_INFO[mode];
  const title = ended ? titles(state) : null;
  const iLocked = playing && (state.commits[viewerSeat] !== null || !!myCommitted) && state.phase === "make";

  return (
    <div className="flex flex-col gap-3">
      <style>{CSS}</style>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-sky-500 px-2.5 py-1 text-xs font-black text-black">🎨 그 색 그대로</span>
        <span className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] font-bold text-white/70 light:border-slate-300 light:text-slate-600">
          {info.icon} {info.label}
          {mode === "memory" && ` · ${state.options.memoSec}초`}
          {paint && ` · ${TOOL_INFO.paint.icon} ${TOOL_INFO.paint.label}`}
        </span>
        <span className="text-xs text-white/60 light:text-slate-500">
          {Math.min(state.round, state.options.rounds)} / {state.options.rounds}번째 색
        </span>
        {/* 폰에선 순위표가 슬라이더 아래로 내려가므로 내 순위만 위에도 */}
        {myRow && state.playerCount > 1 && (
          <span className="ml-auto rounded-full bg-sky-400/15 px-2 py-0.5 text-[11px] font-bold tabular-nums text-sky-100 sm:hidden light:bg-sky-100 light:text-sky-800">
            🏆 {myRow.rank}위 · {myRow.score.toFixed(1)}점
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <SuiteSoundHud suite={getColorRecallSound} icon="🎨" label="Paint Water" preview="perfect" />
          <button data-bar-dup="rules" onClick={() => setRules(true)} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white/70 light:border-slate-300 light:text-slate-600">
            📖 룰북
          </button>
        </div>
      </div>

      <div className={`${PANEL} flex flex-col gap-3`} style={hurry && canMake ? { animation: "cr-alarm 1s ease-in-out infinite" } : undefined}>
        {!ended && <Countdown phase={state.phase} left={left} frac={frac} hurry={hurry} locked={iLocked} />}

        <div ref={stageSlotRef} className="flex flex-col gap-3 [&>*]:flex-1">
        {state.phase === "ready" && (
          <div key={`ready${state.round}`} className="cr-anim flex h-64 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 text-center light:border-slate-300" style={{ animation: "cr-pop .45s ease-out" }}>
            <span className="text-5xl" aria-hidden>
              {info.icon}
            </span>
            <b className="text-2xl font-black text-white light:text-slate-900">{state.round}번째 색</b>
            <span className="break-keep text-sm text-white/60 light:text-slate-500">
              {mode === "memory" ? `곧 ${state.options.memoSec}초 동안 색이 나와요 — 눈 크게 뜨세요!` : mode === "match" ? "목표 색을 보면서 똑같이 맞춰요" : "색 이름만 나와요 — 머릿속의 그 색을 만들어요"}
            </span>
          </div>
        )}

        {state.phase === "memorize" && (
          <Swatch key={`memo${state.round}`} color={target.color} className="cr-anim flex h-64 flex-col items-center justify-center sm:h-80" label="기억할 목표 색">
            <span className="text-7xl font-black tabular-nums opacity-80 drop-shadow" aria-live="polite">
              {left}
            </span>
            <span className="mt-1 text-sm font-bold opacity-80">이 색을 기억하세요!</span>
          </Swatch>
        )}

        {(state.phase === "make" || state.phase === "reveal") && (
          <div className="flex flex-col gap-3">
            {mode === "name" && named && (
              <div className="flex flex-col items-center gap-0.5 rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-center light:border-slate-200 light:bg-slate-50">
                <span className="text-[11px] text-white/50 light:text-slate-500">이 이름의 색을 만들어요</span>
                <b className="cr-anim text-3xl font-black text-white light:text-slate-900" style={{ animation: "cr-pop .45s ease-out" }}>
                  {named.name}
                </b>
                <span className="text-xs text-white/60 light:text-slate-500">{named.hint}</span>
              </div>
            )}
            {paint && playing && state.phase === "make" ? (
              mode === "match" && targetVisible(state) ? (
                <Swatch color={target.color} className="flex h-20 items-center justify-center p-2 sm:h-24" label="목표 색">
                  <b className="rounded-full bg-black/30 px-3 py-1 text-xs text-white">🎯 목표 색 — 팔레트에서 똑같이 섞어요</b>
                </Swatch>
              ) : mode === "memory" ? (
                <p className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-center text-xs font-bold text-white/70 light:border-slate-200 light:bg-slate-50 light:text-slate-600">🙈 목표 색은 숨겨졌어요 — 기억을 믿고 섞어요</p>
              ) : null
            ) : mode === "match" && targetVisible(state) ? (
              <div className="grid grid-cols-2 gap-2">
                <Swatch color={target.color} className="flex h-40 items-end p-2 sm:h-52" label="목표 색">
                  <b className="rounded-full bg-black/25 px-2 py-0.5 text-[11px] text-white">🎯 목표</b>
                </Swatch>
                <Swatch color={shown} className="flex h-40 items-end p-2 sm:h-52" label="내가 만든 색">
                  <b className="rounded-full bg-black/25 px-2 py-0.5 text-[11px] text-white">{cupEmpty ? "🫙 빈 컵" : paint ? "🎨 내 컵" : "🖌️ 내 색"}</b>
                </Swatch>
              </div>
            ) : (
              <Swatch color={shown} className="flex h-44 items-end justify-between p-2 sm:h-56" label="내가 만든 색">
                <b className="rounded-full bg-black/25 px-2 py-0.5 text-[11px] text-white">{cupEmpty ? "🫙 빈 컵 — 물감을 넣어요" : paint ? "🎨 내 컵" : "🖌️ 내 색"}</b>
                {mode === "memory" && <span className="rounded-full bg-black/25 px-2 py-0.5 text-[11px] text-white">🙈 목표 색은 숨겨졌어요</span>}
              </Swatch>
            )}

            {playing && state.phase === "make" && (
              <>
                {paint ? (
                  <>
                    <PaintStudio
                      dish={dish}
                      brush={brush}
                      disabled={!canMake}
                      onPickBrush={pickBrush}
                      onDab={dab}
                      onMerged={mergeBlobs}
                      onRemoveOne={removeOne}
                      onUndo={undoDish}
                      onClear={clearDish}
                      canUndo={dishUndo.length > 0}
                    />
                    {!touched && <p className="break-keep text-center text-[11px] text-white/50 light:text-slate-500">⚠️ 물감을 하나도 안 넣으면 이번 색은 0점</p>}
                  </>
                ) : (
                  <>
                    <Sliders color={shown} disabled={!canMake} showNums={showNums} onChange={setChannel} />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/50 light:text-slate-500">
                      <span className="break-keep">{touched || myCommitted ? "슬라이더를 끌거나 ←→ 키로 미세 조정" : "⚠️ 슬라이더를 안 움직이면 이번 색은 0점"}</span>
                      <span className="flex shrink-0 gap-1">
                        <button type="button" disabled={!canMake || !sliderUndo.length} onClick={undoSlider} title="되돌리기 (Ctrl+Z)" className="rounded-full border border-white/15 px-2 py-0.5 font-bold disabled:opacity-30 light:border-slate-300">
                          ↩️ 되돌리기
                        </button>
                        <button type="button" disabled={!canMake || !touched} onClick={resetSlider} title="처음 색으로 (Delete)" className="rounded-full border border-rose-400/40 px-2 py-0.5 font-bold text-rose-200 disabled:opacity-30 light:text-rose-700">
                          🗑️ 처음으로
                        </button>
                      </span>
                      <button type="button" onClick={() => setShowNums((v) => !v)} aria-pressed={showNums} className={`shrink-0 rounded-full border px-2 py-0.5 font-bold ${showNums ? "border-sky-400 text-sky-200 light:text-sky-700" : "border-white/15 light:border-slate-300"}`}>
                        🔢 숫자 {showNums ? "켬" : "끔"}
                      </button>
                    </div>
                  </>
                )}
                <button className="rounded-xl bg-sky-700 px-4 py-3 text-sm font-black text-white transition hover:bg-sky-600 disabled:opacity-50" disabled={!canMake || cupEmpty} onClick={commit}>
                  {iLocked ? `🔒 제출했어요 — 다른 사람 기다리는 중 (${lockedCount}/${state.playerCount})` : "🔒 이 색으로! (Enter)"}
                </button>
                {!iLocked && touched && <p className="text-center text-[11px] text-white/45 light:text-slate-400">시간이 끝나면 지금 색이 자동으로 제출돼요</p>}
              </>
            )}
            {state.phase === "reveal" && <p className="text-center text-xs font-bold text-white/70 light:text-slate-600">🎨 모두의 색을 펼치는 중…</p>}
          </div>
        )}

        {r && <ResultView key={r.round} r={r} state={state} name={name} viewerSeat={viewerSeat} final={ended} />}
        </div>
      </div>

      <div className={PANEL}>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <b className="text-sm font-black text-white light:text-slate-900">🏆 지금 순위</b>
          <span className="text-[11px] text-white/50 light:text-slate-500">
            총점 · 만점 {maxTotal(state)}점 (색 하나당 100점 × {state.options.rounds})
          </span>
        </div>
        <ol className="flex flex-col gap-1.5">
          {rankings.map((row) => {
            const seat = row.seat;
            const locked = state.phase === "make" && state.commits[seat] !== null;
            const leader = rankings[0].score;
            const gap = leader - row.score;
            const gain = state.phase === "resolved" && state.last ? state.last.points[seat] : null;
            const lead = row.rank === 1 && state.playerCount > 1 && row.score > 0;
            const medal = lead ? "👑" : row.rank === 2 ? "🥈" : row.rank === 3 ? "🥉" : null;
            const pct = Math.min(100, (row.score / maxTotal(state)) * 100);
            return (
              <li
                key={seat}
                className={`relative flex items-center gap-2 overflow-hidden rounded-xl border px-2.5 py-2 text-sm ${seat === viewerSeat ? "border-sky-400 ring-1 ring-sky-400/50" : lead ? "border-yellow-300/60" : "border-white/10 light:border-slate-200"}`}
              >
                <span
                  className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-700 ${lead ? "bg-yellow-400/20 light:bg-yellow-300/40" : "bg-sky-400/10 light:bg-sky-200/50"}`}
                  style={{ width: `${pct}%` }}
                  aria-hidden
                />
                <b className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${lead ? "bg-yellow-400 text-black" : "bg-white/10 text-white/80 light:bg-slate-100 light:text-slate-600"}`}>
                  {medal ?? row.rank}
                </b>
                <span className="relative min-w-0 flex-1">
                  <b className="block truncate text-white light:text-slate-900">
                    {name(seat)}
                    {!connectedSeats.has(seat) && !botSeats.has(seat) && " 📡"}
                  </b>
                  <span className="block text-[10px] text-white/50 light:text-slate-500">
                    {row.rank === 1 ? (state.playerCount > 1 ? (rankings[1] ? `2위와 ${(row.score - rankings[1].score).toFixed(1)}점 차` : "선두") : "혼자 도전 중") : `1위와 ${gap.toFixed(1)}점 차`}
                  </span>
                </span>
                {state.phase === "make" && (
                  <span className="relative" title={locked ? "제출함" : "만드는 중"}>
                    {locked ? "🔒" : "🖌️"}
                  </span>
                )}
                {gain !== null && (
                  <span className="cr-anim relative rounded-full bg-emerald-500/20 px-1.5 text-[11px] font-black tabular-nums text-emerald-200 light:text-emerald-700" style={{ animation: "cr-pop .45s ease-out" }}>
                    +{gain.toFixed(1)}
                  </span>
                )}
                <span className="relative shrink-0 text-right tabular-nums">
                  <b className="text-base font-black text-yellow-100 light:text-yellow-700">{row.score.toFixed(1)}</b>
                  <span className="text-[11px] text-white/50 light:text-slate-500"> / {maxTotal(state)}점</span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {ended && (
        <div className={`${PANEL} flex flex-col gap-3 text-center`}>
          <h3 className="text-lg font-black text-white light:text-slate-900">🏁 그 색 그대로가 끝났어요</h3>
          <ol className="flex flex-col gap-1 text-sm">
            {rankings.map((row) => (
              <li key={row.seat} className="flex items-center justify-center gap-2">
                <b className="w-8 text-right">{row.rank === 1 && state.playerCount > 1 ? "👑" : `${row.rank}위`}</b>
                <span className="w-28 truncate text-left text-white light:text-slate-900">{name(row.seat)}</span>
                <span className="w-16 text-right text-xs text-white/50 light:text-slate-500">최고 {state.best[row.seat].toFixed(1)}</span>
                <b className="w-24 text-right tabular-nums">
                  {row.score.toFixed(1)}
                  <span className="text-[11px] font-normal text-white/50 light:text-slate-500"> / {maxTotal(state)}</span>
                </b>
              </li>
            ))}
          </ol>
          {state.playerCount > 1 ? (
            <div className="flex flex-col gap-2">
              {rankings.map((row) => (
                <Palette key={row.seat} state={state} seat={row.seat} label={`${row.rank === 1 ? "👑" : `${row.rank}위`} ${name(row.seat)}의 팔레트 — ${row.score.toFixed(1)} / ${maxTotal(state)}점`} mine={row.seat === viewerSeat} />
              ))}
            </div>
          ) : (
            playing && <Palette state={state} seat={viewerSeat} />
          )}
          {title && (title.sharpest !== null || title.steady !== null) && (
            <div className="flex flex-wrap justify-center gap-2 text-xs">
              {title.sharpest !== null && <span className="rounded-full border border-fuchsia-400/40 bg-fuchsia-500/10 px-3 py-1 text-fuchsia-100 light:text-fuchsia-800">💎 매의 눈 — {name(title.sharpest)}</span>}
              {title.steady !== null && <span className="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3 py-1 text-emerald-100 light:text-emerald-800">🎨 흔들림 없는 손 — {name(title.steady)}</span>}
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            {playing && (
              <button
                className="flex-1 rounded-xl border border-white/15 px-4 py-3 text-sm font-bold text-white/80 hover:border-white/30 light:border-slate-300 light:text-slate-700"
                onClick={() => {
                  void navigator.clipboard?.writeText(shareText(state, viewerSeat)).then(() => setCopied(true));
                }}
              >
                {copied ? "✅ 복사했어요" : "📋 결과 복사"}
              </button>
            )}
            <button className="flex-1 rounded-xl bg-sky-700 px-4 py-3 text-sm font-black text-white hover:bg-sky-600" onClick={onGameEnd}>
              🏁 결과 저장하고 마치기
            </button>
          </div>
        </div>
      )}

      {rules && <RulebookModal onClose={() => setRules(false)} />}
    </div>
  );
}

function Sliders({ color, disabled, showNums, onChange }: { color: Hsb; disabled: boolean; showNums: boolean; onChange: (k: keyof Hsb, v: number) => void }) {
  const vis = { s: Math.max(color.s, 30), b: Math.max(color.b, 40) };
  const rows: { k: keyof Hsb; label: string; max: number; unit: string; bg: string; thumb: string }[] = [
    { k: "h", label: "🌈 색상", max: 359, unit: "°", bg: track(Array.from({ length: 13 }, (_, i) => ({ h: (i * 30) % 360, s: vis.s, b: vis.b }))), thumb: hsbToHex({ h: color.h, s: vis.s, b: vis.b }) },
    { k: "s", label: "💧 채도", max: 100, unit: "", bg: track([0, 25, 50, 75, 100].map((s) => ({ h: color.h, s, b: color.b }))), thumb: hsbToHex(color) },
    { k: "b", label: "☀️ 밝기", max: 100, unit: "", bg: track([0, 25, 50, 75, 100].map((b) => ({ h: color.h, s: color.s, b }))), thumb: hsbToHex(color) },
  ];
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map((row) => (
        <div key={row.k} className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-white/70 light:text-slate-600">
            <span>{row.label}</span>
            {showNums && (
              <span className="tabular-nums">
                {color[row.k]}
                {row.unit}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              aria-label={`${row.label} 1 내리기`}
              onClick={() => onChange(row.k, row.k === "h" ? (color.h + 359) % 360 : color[row.k] - 1)}
              className="h-11 w-9 shrink-0 rounded-xl border border-white/15 text-lg font-black text-white/80 disabled:opacity-40 light:border-slate-300 light:text-slate-700"
            >
              −
            </button>
            <input
              type="range"
              min={0}
              max={row.max}
              step={1}
              value={color[row.k]}
              disabled={disabled}
              aria-label={row.label}
              onChange={(e) => onChange(row.k, Number(e.target.value))}
              className="cr-range"
              style={{ background: row.bg, ["--cr-thumb" as string]: row.thumb }}
            />
            <button
              type="button"
              disabled={disabled}
              aria-label={`${row.label} 1 올리기`}
              onClick={() => onChange(row.k, row.k === "h" ? (color.h + 1) % 360 : color[row.k] + 1)}
              className="h-11 w-9 shrink-0 rounded-xl border border-white/15 text-lg font-black text-white/80 disabled:opacity-40 light:border-slate-300 light:text-slate-700"
            >
              +
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function ResultView({ r, state, name, viewerSeat, final }: { r: RoundReport; state: ColorState; name: (s: Seat) => string; viewerSeat: Seat; final: boolean }) {
  const t = r.target.color;
  const named = namedOf(r.target);
  const mine = viewerSeat >= 0 && viewerSeat < state.playerCount ? r.moves[viewerSeat] : null;
  const myPts = mine ? r.points[viewerSeat] : null;
  const tier = myPts !== null ? tierOf(myPts) : null;
  const paint = state.options.tool === "paint";
  const hints = mine && !paint ? hintsFor(t, mine).slice(0, 2) : [];
  const order = r.moves
    .map((m, seat) => ({ seat, m, p: r.points[seat], rank: r.ranks[seat] }))
    .sort((a, b) => (a.m ? 0 : 1) - (b.m ? 0 : 1) || b.p - a.p || a.seat - b.seat);
  if (final) return null;
  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      <div className="relative grid h-44 grid-cols-2 overflow-hidden rounded-2xl sm:h-56">
        <Swatch color={t} className="flex flex-col justify-end rounded-none p-2" label="목표 색">
          <b className="text-[11px] opacity-80">🎯 목표{named ? ` · ${named.name}` : ""}</b>
          <span className="font-mono text-[11px] opacity-70">
            {hsbToHex(t)} · {t.h}° {t.s} {t.b}
          </span>
        </Swatch>
        {mine ? (
          <Swatch color={mine} className="cr-anim flex flex-col items-end justify-end rounded-none p-2 text-right" label="내가 만든 색">
            <b className="text-[11px] opacity-80">🖌️ 내 색</b>
            <span className="font-mono text-[11px] opacity-70">
              {hsbToHex(mine)} · {mine.h}° {mine.s} {mine.b}
            </span>
          </Swatch>
        ) : (
          <div className="flex items-center justify-center bg-black/40 text-sm text-white/60 light:bg-slate-100 light:text-slate-500">{viewerSeat >= 0 ? "🤐 제출 안 함" : "👀 관전 중"}</div>
        )}
        {myPts !== null && tier && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <div className="cr-anim rounded-2xl bg-black/55 px-4 py-2 text-center text-white backdrop-blur-sm" style={{ animation: "cr-pop .5s ease-out .2s both" }}>
              <b className="block text-4xl font-black tabular-nums">
                <CountUp value={myPts} />
                <span className="text-base font-bold opacity-70"> / 100점</span>
              </b>
              <span className="text-xs font-bold">
                {TIER_INFO[tier].icon} {TIER_INFO[tier].label}
              </span>
            </div>
            {tier === "perfect" && <span className="cr-anim absolute inset-y-0 w-1/3 bg-white/40 blur-md" style={{ animation: "cr-shine 1.2s ease-out .4s both" }} aria-hidden />}
          </div>
        )}
      </div>
      {paint && r.target.mix && (
        <div className="flex flex-col items-center gap-1 text-[11px]">
          <RecipeRow label="🎯 정답 레시피" mix={r.target.mix} />
          {mine?.mix && <RecipeRow label="🎨 내 레시피" mix={mine.mix} />}
          {mine?.mix && tier !== "perfect" && <span className="text-white/45 light:text-slate-400">비율이 같으면 같은 색이에요 (빨2·파2 = 빨1·파1)</span>}
        </div>
      )}
      {hints.length > 0 && tier !== "perfect" && (
        <ul className="flex flex-wrap justify-center gap-1.5 text-[11px]">
          {hints.map((h) => (
            <li key={h} className="rounded-full border border-white/15 px-2 py-0.5 text-white/75 light:border-slate-300 light:text-slate-600">
              💡 {h}
            </li>
          ))}
        </ul>
      )}
      {state.playerCount > 1 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-center text-[11px] font-bold text-white/60 light:text-slate-500">🎨 모두의 색 공개 — 위: 목표 · 아래: 그 사람이 만든 색</span>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {order.map(({ seat, m, p, rank }, k) => (
              <li
                key={seat}
                className={`cr-anim flex flex-col overflow-hidden rounded-xl border text-xs ${seat === viewerSeat ? "border-sky-400 ring-1 ring-sky-400/60" : "border-white/10 light:border-slate-200"}`}
                style={{ animation: `cr-rise .35s ease-out ${0.15 + k * 0.08}s both` }}
              >
                <span className="h-7" style={{ background: hsbToHex(t) }} aria-hidden />
                {m ? (
                  <span className="flex h-16 items-end justify-end p-1" style={{ background: hsbToHex(m), color: inkOn(m) }} role="img" aria-label={`${name(seat)}의 색 ${hsbToHex(m)}`}>
                    <span className="font-mono text-[9px] opacity-70">{hsbToHex(m)}</span>
                  </span>
                ) : (
                  <span className="flex h-16 items-center justify-center bg-black/30 text-[11px] text-white/60 light:bg-slate-100 light:text-slate-500">🤐 제출 안 함</span>
                )}
                <span className="flex items-center gap-1 px-2 pt-1">
                  <b className="min-w-0 flex-1 truncate text-white light:text-slate-900">
                    {rank === 1 ? "🥇 " : rank === 2 ? "🥈 " : rank === 3 ? "🥉 " : rank ? `${rank}위 ` : ""}
                    {name(seat)}
                  </b>
                </span>
                <span className="flex items-baseline justify-between gap-1 px-2 pb-1.5">
                  {m ? (
                    <>
                      <span className="text-[10px] text-white/50 light:text-slate-500">
                        {TIER_INFO[tierOf(p)].icon} ΔE {r.dE[seat]?.toFixed(1)}
                      </span>
                      <span className="tabular-nums">
                        <b className={`text-sm ${TIER_TEXT[tierOf(p)]}`}>{p.toFixed(1)}</b>
                        <span className="text-[10px] text-white/45 light:text-slate-400"> / 100점</span>
                      </span>
                    </>
                  ) : (
                    <span className="text-[10px] text-white/50 light:text-slate-500">0 / 100점</span>
                  )}
                </span>
                {paint && m?.mix && <span className="truncate px-2 pb-1.5 text-[10px] text-white/55 light:text-slate-500" title={mixLabel(m.mix)}>{mixLabel(m.mix)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** End-of-game strip: each round's target (top) over my colour (bottom) with points. */
function Palette({ state, seat, label, mine }: { state: ColorState; seat: Seat; label?: string; mine?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 ${mine ? "rounded-xl p-1 ring-1 ring-sky-400/60" : ""}`}>
      <span className={`text-left text-[11px] ${label ? "font-bold text-white/80 light:text-slate-700" : "text-white/50 light:text-slate-500"}`}>{label ?? "내 팔레트 — 위: 목표 · 아래: 내 색"}</span>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${state.history.length}, minmax(0, 1fr))` }}>
        {state.history.map((r) => {
          const m = r.moves[seat];
          const p = r.points[seat];
          return (
            <div key={r.round} className="flex flex-col overflow-hidden rounded-lg border border-white/10 light:border-slate-200">
              <span className="h-8" style={{ background: hsbToHex(r.target.color) }} title={namedOf(r.target)?.name ?? hsbToHex(r.target.color)} />
              <span className="flex h-8 items-center justify-center text-[10px]" style={m ? { background: hsbToHex(m) } : undefined}>
                {!m && "🤐"}
              </span>
              <b className={`py-0.5 text-[10px] tabular-nums ${m ? TIER_TEXT[tierOf(p)] : "text-white/55 light:text-slate-400"}`}>{`${m ? p.toFixed(0) : "0"}${state.history.length <= 5 ? "/100" : ""}`}</b>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RecipeRow({ label, mix }: { label: string; mix: Mix }) {
  return (
    <span className="flex flex-wrap items-center justify-center gap-1 text-white/75 light:text-slate-600" aria-label={`${label}: ${mixLabel(mix)}`}>
      <b>{label}</b>
      {mix.map((v, i) =>
        v > 0 ? (
          <span key={i} className="flex items-center gap-0.5 rounded-full border border-white/15 px-1.5 py-0.5 light:border-slate-300">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-black/20" style={{ background: PAINTS[i].hex }} aria-hidden />
            {PAINTS[i].name} {v}
          </span>
        ) : null,
      )}
    </span>
  );
}

/**
 * The round clock, big enough to read at a glance: a ring with the seconds
 * plus a thick bar. It sticks to the top while you scroll down to the
 * paints, and turns red and beats in the last 5 seconds.
 */
function Countdown({ phase, left, frac, hurry, locked }: { phase: ColorState["phase"]; left: number; frac: number; hurry: boolean; locked: boolean }) {
  const big = phase === "make" || phase === "memorize";
  if (!big)
    return (
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10 light:bg-slate-200" aria-hidden>
        <div className="h-full rounded-full bg-white/30 light:bg-slate-400" style={{ width: `${frac * 100}%`, transition: "width .2s linear" }} />
      </div>
    );
  const memo = phase === "memorize";
  const color = memo ? "#fcd34d" : locked ? "#94a3b8" : hurry ? "#fb7185" : frac < 0.5 ? "#fbbf24" : "#38bdf8";
  const C = 2 * Math.PI * 22;
  return (
    <div
      className={`sticky top-1 z-20 -mx-1 flex items-center gap-3 rounded-2xl border px-2.5 py-2 backdrop-blur ${hurry && !locked ? "border-rose-400/60 bg-rose-950/70 light:bg-rose-50/95" : "border-white/10 bg-slate-950/70 light:border-slate-200 light:bg-white/95"}`}
      role="timer"
      aria-label={`${memo ? "외우는" : "남은"} 시간 ${left}초`}
    >
      <div key={hurry && !locked ? left : "calm"} className="cr-anim relative h-14 w-14 shrink-0" style={hurry && !locked ? { animation: "cr-beat .9s ease-out" } : undefined}>
        <svg viewBox="0 0 50 50" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="25" cy="25" r="22" fill="none" stroke="currentColor" strokeWidth="5" className="text-white/10 light:text-slate-200" />
          <circle cx="25" cy="25" r="22" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} style={{ transition: "stroke-dashoffset .25s linear, stroke .3s" }} />
        </svg>
        <b className="absolute inset-0 flex items-center justify-center text-2xl font-black tabular-nums" style={{ color }}>
          {left}
        </b>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <b className="text-sm font-black text-white light:text-slate-900">{memo ? "👀 외우는 시간" : locked ? "🔒 제출 완료" : hurry ? "⏰ 서둘러요!" : "⏱ 남은 시간"}</b>
          <span className="text-xs font-bold tabular-nums" style={{ color }}>
            {left}초
          </span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-white/10 light:bg-slate-200">
          <div className="h-full rounded-full" style={{ width: `${frac * 100}%`, background: color, transition: "width .25s linear, background .3s" }} />
        </div>
      </div>
    </div>
  );
}
