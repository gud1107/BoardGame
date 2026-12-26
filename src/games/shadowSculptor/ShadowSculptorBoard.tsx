"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { FRAME_3D_H } from "@/games/shared/three/viewPref";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  computeRankings,
  fitOf,
  HINT_COST,
  lastResult,
  NEAR_FIT,
  pendingSeats,
  PLACE_POINTS,
  QUICK_BONUS,
  quickMs,
  TIERS,
  type EngineAction,
  type GameState,
  type ResultRow,
  type Seat,
} from "./engine";
import { matchOf, qAxis, qMul, qNorm, refine, type Built, type V3 } from "./geometry";
import { normalized, silhouetteById } from "./shapes";
import { botGauge, botShakeTarget } from "./bot";
import { newSim, SHAKE_MS, type Sim } from "./sim";
import { getShadowSound, shadowIntensity, shadowSoundCuesFor } from "./shadowSound";

const SculptScene = dynamic(() => import("./three/SculptScene"), { ssr: false, loading: () => null });

export interface LiveProgress {
  stage: number;
  /** 0..1 */
  fit: number;
}

/** A solver swung one rival's lamp (a screen effect only — never part of the score). */
export interface LampShake {
  stage: number;
  from: Seat;
  to: Seat;
}

export interface ShadowSculptorBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  /** seats a bot plays (their submission arrives early with a simulated time) */
  botSeats: ReadonlySet<Seat>;
  deadlineMs: number | null;
  /** when this round opened on this device */
  roundStartMs: number | null;
  nowMs: number;
  progress: Record<Seat, LiveProgress>;
  onAction: (action: EngineAction) => void;
  onProgress: (p: LiveProgress) => void;
  shakes: readonly LampShake[];
  onShake: (stage: number, to: Seat) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB"];

const PANEL = "rounded-2xl border border-white/10 bg-[#211820]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/85";
const PLACES = `${PLACE_POINTS.join("·")}점`;
const LAMPS = 5;
/** 💡 opens this long into a round, so it stays a last resort */
const HINT_AFTER_MS = 15_000;

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}초`;
const starText = (n: number) => (n > 0 ? "⭐".repeat(n) : "—");
const lampsOf = (fit: number) => (fit >= 1 ? LAMPS : Math.min(LAMPS - 1, Math.floor(fit * LAMPS)));
const shapeName = (id: string) => `${silhouetteById(id).emoji} ${silhouetteById(id).name}`;

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] text-slate-900" style={{ background: SEAT_COLORS[seat] }}>
      {seat + 1}
    </b>
  );
}

function Lamps({ fit, big }: { fit: number; big?: boolean }) {
  const on = lampsOf(fit);
  return (
    <span className={`inline-flex ${big ? "gap-1" : "gap-0.5"}`} role="img" aria-label={`그림자 맞춤 ${LAMPS}칸 중 ${on}칸`}>
      {Array.from({ length: LAMPS }, (_, i) => (
        <span
          key={i}
          className={`${big ? "h-3.5 w-3.5" : "h-2 w-2"} rounded-full border transition-all duration-200 ${i < on ? "border-amber-200 bg-amber-300 shadow-[0_0_8px_2px_rgba(255,190,90,0.7)]" : "border-white/30 bg-black/40"}`}
        />
      ))}
    </span>
  );
}

function ShapeCard({ id, className }: { id: string; className?: string }) {
  return (
    <svg viewBox="-1.12 -1.12 2.24 2.24" className={className} role="img" aria-label="맞춰야 할 그림자">
      {normalized(silhouetteById(id)).map((p, i) => (
        <polygon key={i} points={p.poly.map(([x, y]) => `${x},${-y}`).join(" ")} fill="#3a2413" stroke="#3a2413" strokeWidth={0.02} strokeLinejoin="round" />
      ))}
    </svg>
  );
}

function webglOk(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

const calmPref = () => typeof window !== "undefined" && ("reduceMotion" in document.documentElement.dataset || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

// ───────────────────────── turning & judging, outside React ─────────────────────────

const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];

/** per-round scratch the frame loop writes to */
interface Hand {
  keys: Set<string>;
  roll: number;
  dirty: boolean;
  touched: boolean;
  judgedAt: number;
  match: number;
  lockAt: number;
  done: boolean;
  lamps: number;
  lampAt: number;
  sentAt: number;
  sentFit: number;
}
const newHand = (): Hand => ({ keys: new Set(), roll: 0, dirty: true, touched: false, judgedAt: 0, match: 0, lockAt: 0, done: false, lamps: 0, lampAt: 0, sentAt: 0, sentFit: -1 });

function turn(sim: Sim, hand: Hand, axis: V3, deg: number) {
  if (hand.done || !deg) return;
  const i = Math.min(sim.active, sim.goal.length - 1);
  sim.goal[i] = qNorm(qMul(qAxis(axis, deg), sim.goal[i]));
  sim.follow = 16;
  hand.dirty = true;
  hand.touched = true;
}

/** Near the answer every input turns half as far, so the last degrees are not a fight. */
const fine = (sim: Sim) => (sim.fit > 0.72 ? 0.5 : 1);

const KEY_TURN: Record<string, [V3, number]> = {
  ArrowLeft: [Y, -1],
  KeyA: [Y, -1],
  ArrowRight: [Y, 1],
  KeyD: [Y, 1],
  ArrowUp: [X, -1],
  KeyW: [X, -1],
  ArrowDown: [X, 1],
  KeyS: [X, 1],
  KeyQ: [Z, 1],
  KeyE: [Z, -1],
};

interface Live {
  built: Built;
  stage: number;
  canTurn: boolean;
  onFit: (fit: number) => void;
  onLock: () => void;
  onProgress: (p: LiveProgress) => void;
}

function tick(sim: Sim, hand: Hand, live: Live, now: number, dt: number) {
  if (hand.done || !live.canTurn) return;
  const rate = 95 * fine(sim) * dt;
  for (const k of hand.keys) {
    const t = KEY_TURN[k];
    if (t) turn(sim, hand, t[0], t[1] * rate);
  }
  if (hand.roll) turn(sim, hand, Z, hand.roll * rate * 0.8);
  if (hand.dirty && now - hand.judgedAt > 40) {
    hand.dirty = false;
    hand.judgedAt = now;
    hand.match = matchOf(live.built, sim.goal);
    sim.fit = fitOf(live.built, hand.match);
    live.onFit(sim.fit);
  }
  // hold it for a moment: spinning past the answer is not finding it
  if (hand.match >= live.built.lock) {
    if (!hand.lockAt) hand.lockAt = now;
    if (now - hand.lockAt > 200) {
      hand.done = true;
      sim.goal = refine(live.built, sim.goal);
      sim.follow = 9;
      sim.paintAt = now + 380;
      sim.mine = true;
      sim.fit = 1;
      live.onLock();
    }
  } else hand.lockAt = 0;
  if (hand.touched && now - hand.sentAt > 900 && Math.abs(sim.fit - hand.sentFit) > 0.08) {
    hand.sentAt = now;
    hand.sentFit = sim.fit;
    live.onProgress({ stage: live.stage, fit: Math.round(sim.fit * 100) / 100 });
  }
}

// ───────────────────────── the stage ─────────────────────────

interface StageProps {
  v: GameState;
  me: Seat;
  nameOf: (s: Seat) => string;
  botSeats: ReadonlySet<Seat>;
  roundStartMs: number | null;
  deadlineMs: number | null;
  nowMs: number;
  shakes: readonly LampShake[];
  onAction: (a: EngineAction) => void;
  onProgress: (p: LiveProgress) => void;
}

function RollButton({ label, aria, onHold }: { label: string; aria: string; onHold: (on: boolean) => void }) {
  return (
    <button
      type="button"
      aria-label={aria}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(true);
      }}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      onLostPointerCapture={() => onHold(false)}
      onContextMenu={(e) => e.preventDefault()}
      className="pointer-events-auto flex h-12 w-12 touch-none select-none items-center justify-center rounded-full border border-amber-200/40 bg-black/55 text-xl text-amber-100 backdrop-blur-sm active:bg-amber-500/40"
    >
      {label}
    </button>
  );
}

function SolveStage({ v, me, nameOf, botSeats, roundStartMs, deadlineMs, nowMs, shakes, onAction, onProgress }: StageProps) {
  const sound = getShadowSound;
  // a server view is a fresh copy each time — keep this round's sculpture object
  const [held, setHeld] = useState<{ round: number; built: Built }>(() => ({ round: v.round, built: v.built! }));
  if (held.round !== v.round && v.built) setHeld({ round: v.round, built: v.built });
  const built = held.built;

  const simRef = useRef<Sim>(newSim(built.start));
  const handRef = useRef<Hand>(newHand());
  const [fit, setFit] = useState(0);
  const [solvedMs, setSolvedMs] = useState<{ round: number; ms: number } | null>(null);
  const [active, setActive] = useState(0);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [canGl, setCanGl] = useState(true);
  const [calm, setCalm] = useState(false);
  const [mountedAt] = useState(() => Date.now());
  const high = noteActiveTier(useOpeningTier()) === "high";
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setCanGl(webglOk());
    setCalm(calmPref());
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const sub = v.subs[me];
  const solving = v.phase === "solve";
  const solvedNow = solvedMs?.round === v.round;
  const canTurn = solving && !sub && !solvedNow && (!deadlineMs || nowMs < deadlineMs - 800);
  const start = roundStartMs ?? mountedAt;
  const elapsed = nowMs - start;

  // new round → new sculpture in the hand
  const roundRef = useRef(held.round);
  useEffect(() => {
    if (roundRef.current === held.round) return;
    roundRef.current = held.round;
    simRef.current = newSim(held.built.start);
    handRef.current = newHand();
    setFit(0);
    setActive(0);
    setToast(null);
  }, [held]);

  const submit = useCallback(
    (ms: number) => {
      onAction({ type: "SUBMIT", seat: me, stage: v.stage, quats: simRef.current.goal, ms: Math.max(0, Math.round(ms)) });
    },
    [onAction, me, v.stage],
  );

  const liveRef = useRef<Live | null>(null);
  useEffect(() => {
    liveRef.current = {
      built,
      stage: v.stage,
      canTurn,
      onProgress,
      onFit: (f) => {
        const hand = handRef.current;
        const n = lampsOf(f);
        const now = performance.now();
        if (n !== hand.lamps && now - hand.lampAt > 140) {
          if (hand.touched && n > hand.lamps) sound().play("lampOn");
          else if (hand.touched && n < hand.lamps) sound().play("lampOff");
          hand.lamps = n;
          hand.lampAt = now;
        }
        setFit(Math.round(f * 25) / 25);
      },
      onLock: () => {
        const ms = Date.now() - start;
        setFit(1);
        setSolvedMs({ round: v.round, ms });
        sound().play("solved");
        navigator.vibrate?.([20, 40, 60]);
        submit(ms);
      },
    };
  });
  const onTick = useCallback((now: number, dt: number) => {
    if (liveRef.current) tick(simRef.current, handRef.current, liveRef.current, now, dt);
  }, []);

  // time's nearly up: hand in what I have (a sculpture I never touched stays idle)
  const lateRef = useRef(-1);
  useEffect(() => {
    if (!solving || sub || solvedNow || !deadlineMs || nowMs < deadlineMs - 800 || lateRef.current === v.stage || !handRef.current.touched) return;
    lateRef.current = v.stage;
    submit(nowMs - start);
  }, [solving, sub, solvedNow, deadlineMs, nowMs, v.stage, submit, start]);

  // 💡 my assistant turns it most of the way
  const hintKey = v.hintPose ? v.round : 0;
  const hintRef = useRef(0);
  useEffect(() => {
    if (!hintKey || !v.hintPose || hintRef.current === hintKey || handRef.current.done) return;
    hintRef.current = hintKey;
    simRef.current.goal = v.hintPose.map((q) => [...q] as typeof q);
    simRef.current.follow = 3.5;
    handRef.current.dirty = true;
    handRef.current.touched = true;
    sound().play("hint");
  }, [hintKey, v.hintPose, sound]);

  // round over: turn it to the answer and let the picture appear (also after a reconnect)
  const answer = v.answer;
  useEffect(() => {
    const sim = simRef.current;
    if (sim.paintAt) return;
    const pose = answer ?? (sub?.solved && sub.quats.length ? sub.quats : null);
    if (!pose) return;
    handRef.current.done = true;
    sim.goal = pose.map((q) => [...q] as typeof q);
    sim.follow = 2.6;
    sim.paintAt = performance.now() + 1500;
    sim.fit = 1;
  }, [answer, sub, held]);

  // someone swings my lamp
  const seenShakes = useRef(new Set<string>());
  const swingLamp = useCallback(
    (from: Seat) => {
      const key = `${v.stage}:${from}`;
      if (seenShakes.current.has(key)) return;
      seenShakes.current.add(key);
      const sim = simRef.current;
      // several swings queue up with a rest in between, never on top of each other
      const at = Math.max(performance.now(), sim.shakeTo ? sim.shakeTo + 4000 : 0);
      sim.shakeFrom = at;
      sim.shakeTo = at + SHAKE_MS;
      sound().play("shaken");
      setToast({ id: Date.now(), text: `🏮 ${nameOf(from)}님이 내 등불을 흔들었어요!` });
    },
    [v.stage, nameOf, sound],
  );
  useEffect(() => {
    if (!canTurn) return;
    for (const s of shakes) if (s.to === me && s.stage === v.stage) swingLamp(s.from);
  }, [shakes, canTurn, me, v.stage, swingLamp]);
  useEffect(() => {
    if (!canTurn || !v.options.shake) return;
    const shown = (seat: Seat) => {
      const x = v.subs[seat];
      return !!x && (!botSeats.has(seat) || elapsed >= x.ms);
    };
    for (const seat of botSeats) {
      const x = v.subs[seat];
      if (!x?.solved || elapsed < x.ms + 1400 || elapsed > x.ms + 6000) continue;
      const open = Array.from({ length: v.seatCount }, (_, i) => i).filter((i) => !shown(i));
      if (botShakeTarget(v, seat, open) === me) swingLamp(seat);
    }
  }, [canTurn, elapsed, v, botSeats, me, swingLamp]);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  // ── input ──
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const choose = useCallback(
    (i: number) => {
      if (simRef.current.active === i) return;
      simRef.current.active = i;
      setActive(i);
      sound().play("pick");
    },
    [sound],
  );
  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (!canTurn) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const box = boxRef.current?.getBoundingClientRect();
    if (!box || built.sculpts.length < 2 || pointers.current.size > 1) return;
    // pressing a sculpture picks it up; pressing anywhere else keeps turning the current one
    let best = -1;
    let dist = Infinity;
    simRef.current.spots.forEach((s, i) => {
      const d = Math.hypot(e.clientX - box.left - s.x * box.width, e.clientY - box.top - s.y * box.height);
      if (d < s.r * box.height * 1.15 && d < dist) {
        best = i;
        dist = d;
      }
    });
    if (best >= 0) choose(best);
  }
  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const map = pointers.current;
    const last = map.get(e.pointerId);
    if (!last || !canTurn) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    const sim = simRef.current;
    const hand = handRef.current;
    const f = fine(sim);
    if (map.size >= 2) {
      // two fingers: twist to roll
      const other = [...map.entries()].find(([id]) => id !== e.pointerId)![1];
      const a0 = Math.atan2(last.y - other.y, last.x - other.x);
      const a1 = Math.atan2(e.clientY - other.y, e.clientX - other.x);
      let d = ((a1 - a0) * 180) / Math.PI;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      turn(sim, hand, Z, -d * f);
    } else if (e.buttons & 2) {
      turn(sim, hand, Z, -dx * 0.4 * f);
    } else {
      turn(sim, hand, Y, dx * 0.42 * f);
      turn(sim, hand, X, dy * 0.42 * f);
    }
    map.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  const up = (e: ReactPointerEvent<HTMLDivElement>) => void pointers.current.delete(e.pointerId);

  useEffect(() => {
    if (!canTurn) return;
    const hand = handRef.current;
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const onDown = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Digit1" || e.code === "Digit2") {
        const i = e.code === "Digit1" ? 0 : 1;
        if (i < built.sculpts.length) choose(i);
      } else if (KEY_TURN[e.code]) {
        e.preventDefault();
        hand.keys.add(e.code);
      }
    };
    const onUp = (e: KeyboardEvent) => void hand.keys.delete(e.code);
    const clear = () => hand.keys.clear();
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", clear);
    return () => {
      clear();
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", clear);
    };
  }, [canTurn, built, choose]);

  const tier = TIERS[v.tier];
  const hinted = v.hinted[me];
  const hintIn = Math.max(0, Math.ceil((HINT_AFTER_MS - elapsed) / 1000));
  const found = solvedNow || !!sub?.solved;
  const mySub = sub?.solved ? sub.ms : solvedNow ? solvedMs!.ms : null;

  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap items-baseline gap-x-2 break-keep px-1 text-xs">
        <b className="text-sm text-amber-100">{tier.name}</b>
        <span className="text-white/65">{tier.hint}</span>
      </p>
      <div
        ref={boxRef}
        data-table-3d
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative w-full touch-none select-none overflow-hidden rounded-2xl border border-black/50 bg-[#1b1418] ${FRAME_3D_H} ${canTurn ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        {canGl ? (
          <SculptScene key="scene" round={held.round} built={built} sim={simRef} guide={v.options.guide} high={high} calm={calm} onTick={onTick} />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-white/80">이 기기는 3D(WebGL)를 지원하지 않아 플레이할 수 없어요.</div>
        )}

        {!v.options.guide && (
          <div className="pointer-events-none absolute left-2 top-2 flex gap-1">
            {built.shapes.map((id) => (
              <ShapeCard key={id} id={id} className="h-14 w-14 rounded-lg border border-amber-200/50 bg-[#f6d9a0] p-1 sm:h-24 sm:w-24" />
            ))}
          </div>
        )}

        {toast && (
          <div key={toast.id} className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3">
            <p className="rounded-full bg-rose-950/85 px-3 py-1.5 text-xs font-bold text-rose-100">{toast.text}</p>
          </div>
        )}

        {(found || !solving) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
            <p className="rounded-2xl bg-black/65 px-4 py-2 text-center text-base font-black text-amber-100 backdrop-blur-sm sm:text-xl">
              {built.shapes.map(shapeName).join(" + ")}
              {mySub !== null && <span className="ml-2 text-sm font-bold text-amber-300">{sec(mySub)}</span>}
            </p>
          </div>
        )}

        {canTurn && (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-end justify-between">
            <RollButton label="↺" aria="왼쪽으로 기울이기" onHold={(on) => void (handRef.current.roll = on ? 1 : 0)} />
            <RollButton label="↻" aria="오른쪽으로 기울이기" onHold={(on) => void (handRef.current.roll = on ? -1 : 0)} />
          </div>
        )}
      </div>

      {solving && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 rounded-full bg-black/35 px-3 py-2">
            <span className="text-[11px] font-bold text-amber-100/85">맞춤</span>
            <Lamps fit={found ? 1 : fit} big />
          </span>
          {canTurn && built.sculpts.length > 1 && (
            <span className="flex gap-1.5">
              {built.sculpts.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => choose(i)}
                  aria-pressed={active === i}
                  className={`h-9 min-w-14 rounded-lg border px-2 text-xs font-bold ${active === i ? "border-amber-300 bg-amber-400/30 text-amber-50" : "border-white/25 bg-black/30 text-white/70"}`}
                >
                  조각 {i + 1}
                </button>
              ))}
            </span>
          )}
          {canTurn && (
            <button
              type="button"
              disabled={hinted || hintIn > 0}
              onClick={() => onAction({ type: "HINT", seat: me, stage: v.stage })}
              className="rounded-full border border-amber-300/40 px-3 py-1.5 text-[11px] font-bold text-amber-100 enabled:hover:bg-amber-400/15 disabled:opacity-45"
            >
              {hinted ? "💡 힌트 씀" : hintIn > 0 ? `💡 힌트 ${hintIn}초 뒤` : v.seatCount > 1 ? `💡 거의 맞춰 주기 (−${HINT_COST}점)` : "💡 거의 맞춰 주기 (별 −1)"}
            </button>
          )}
          <span className="w-full break-keep px-1 text-[11px] text-white/60">
            {found ? "✨ 찾았다! 다른 사람들을 기다리는 중…" : sub ? "⏱ 여기까지! 결과를 기다리는 중…" : built.sculpts.length > 1 ? "조각을 눌러 고르고, 끌어서 돌려요 · 두 손가락이나 ↺ ↻로 기울이기" : "끌어서 돌려요 · 두 손가락이나 ↺ ↻로 기울이기"}
          </span>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── others / results ─────────────────────────

function RacePanel({ v, me, nameOf, botSeats, progress, elapsedMs, shakes, onShake }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; botSeats: ReadonlySet<Seat>; progress: Record<Seat, LiveProgress>; elapsedMs: number; shakes: readonly LampShake[]; onShake: (stage: number, to: Seat) => void }) {
  if (v.seatCount < 2) return null;
  const canShake = v.options.shake && !!v.subs[me]?.solved && !shakes.some((s) => s.stage === v.stage && s.from === me);
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🏮 누가 먼저 찾을까</span>
        <span className="font-normal text-white/55">빨리 찾을수록 {PLACES}</span>
      </div>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {Array.from({ length: v.seatCount }, (_, seat) => {
          const x = v.subs[seat];
          const isBot = botSeats.has(seat) && seat !== me;
          // a bot's answer arrives early — show it finishing at its own time
          const done = x && (!isBot || elapsedMs >= x.ms) ? x : null;
          const live = progress[seat];
          const fit = done ? (done.solved ? 1 : done.fit) : isBot && x ? botGauge(seat, v.stage, elapsedMs / Math.max(1, x.ms), x.solved ? 1 : x.fit) : live?.stage === v.stage ? live.fit : 0;
          return (
            <div key={seat} className={`flex min-h-8 items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11px] ${seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
              <span className="flex min-w-0 items-center gap-1 font-bold">
                <SeatDot seat={seat} />
                <span className="truncate">{nameOf(seat)}</span>
                {v.hinted[seat] && <span title="힌트를 썼어요">💡</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-white/80">
                {canShake && !x && !isBot && seat !== me && (
                  <button
                    type="button"
                    onClick={() => {
                      getShadowSound().play("shakeSent");
                      onShake(v.stage, seat);
                    }}
                    className="rounded-full border border-rose-300/50 px-2 py-1 text-[11px] font-bold text-rose-100 hover:bg-rose-400/20"
                  >
                    🏮 흔들기
                  </button>
                )}
                {seat === me && !done ? <span className="text-white/50">나</span> : <Lamps fit={fit} />}
                {done && <b className={done.solved ? "text-amber-200" : "text-white/50"}>{done.solved ? sec(done.ms) : "⏱"}</b>}
              </span>
            </div>
          );
        })}
      </div>
      {canShake && Array.from({ length: v.seatCount }, (_, i) => i).some((i) => i !== me && !botSeats.has(i) && !v.subs[i]) && <p className="mt-1 text-center text-[10px] text-white/55">먼저 찾은 상! 한 명을 골라 등불을 흔들 수 있어요 (한 판에 한 번)</p>}
    </div>
  );
}

function resultLine(r: ResultRow): string {
  if (!r.solved) return r.auto ? "손 안 댐" : r.fit >= NEAR_FIT ? "거의 찾음" : "못 찾음";
  return `${sec(r.ms)}${r.quick ? " ⚡" : ""}${r.hinted ? " 💡" : ""}`;
}

function RevealPanel({ v, me, nameOf, deadlineMs, nowMs }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; deadlineMs: number | null; nowMs: number }) {
  const res = lastResult(v);
  if (!res) return null;
  const rows = [...res.rows].sort((a, b) => (a.place || 99) - (b.place || 99) || b.fit - a.fit || a.seat - b.seat);
  const left = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>
        <span>
          📋 {res.round}판 결과 — {res.shapes.map(shapeName).join(" + ")}
        </span>
        {left !== null && <span className="shrink-0 font-normal text-white/60">다음 판 {left}초 뒤</span>}
      </div>
      <div className="flex flex-col gap-1">
        {rows.map((r) => (
          <div key={r.seat} className={`flex flex-wrap items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs ${r.seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
            <span className="flex items-center gap-1 font-bold">
              {r.place === 1 ? "🥇" : r.place === 2 ? "🥈" : r.place === 3 ? "🥉" : r.place ? `${r.place}.` : "·"} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
            </span>
            <span className="flex items-center gap-2 tabular-nums">
              <span className="text-white/75">{resultLine(r)}</span>
              <span>{starText(r.stars)}</span>
              <b className="rounded-md bg-white/10 px-1.5">+{r.points}</b>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScorePanel({ v, me, nameOf }: { v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  if (v.seatCount < 2 || v.phase === "ended") return null;
  return (
    <div className={PANEL}>
      <div className={H}>🏆 점수</div>
      <div className="flex flex-wrap gap-1.5">
        {computeRankings(v).map((r) => (
          <span key={r.seat} className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${r.seat === me ? "bg-amber-400/20" : "bg-black/25"}`}>
            <SeatDot seat={r.seat} />
            <span className="max-w-[6rem] truncate">{nameOf(r.seat)}</span>
            <b className="tabular-nums">{r.score}점</b>
            <span className="text-white/60">⭐{v.stars[r.seat]}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const maxStars = v.options.rounds * 3;
  const solo = v.seatCount === 1;
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 최종 결과 — {solo ? "혼자 연습" : "오늘 밤의 그림자 조각가"}</div>
      <div className="flex flex-col gap-1">
        {computeRankings(v).map((r) => (
          <div key={r.seat} className={`rounded-lg px-2 py-1.5 ${r.seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
            <div className="flex items-center justify-between text-sm font-bold">
              <span className="flex items-center gap-1">
                {solo ? "🏮" : r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
              </span>
              <span className="tabular-nums">
                {solo ? "" : `${r.score}점 · `}⭐ {v.stars[r.seat]}/{maxStars}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-white/70">
              {v.history.map((h) => (
                <span key={h.round} className="rounded bg-white/5 px-1">
                  {h.shapes.map((id) => silhouetteById(id).emoji).join("")} {h.rows[r.seat].solved ? sec(h.rows[r.seat].ms) : "✕"}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      {solo && <p className="mt-1.5 break-keep text-center text-[11px] text-white/60">⭐ = 찾기 · 힌트 없이 · ⚡ 시간 안에. {v.stars[me] >= maxStars - 2 ? "빛을 다룰 줄 아시네요!" : "⚡ 별을 노려 보세요."}</p>}
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-amber-300/40 bg-amber-400/10 p-2.5 text-[12px] text-amber-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🏮 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="h-8 w-8 rounded-full text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 break-keep pl-4">
        <li>
          조각을 <b>끌어서</b> 돌리면 한지의 그림자가 바뀌어요. 그림자를 <b>주황색 밑그림</b>에 맞추면 성공!
        </li>
        <li>
          아래 <b>등불 5개</b>가 켜질수록 정답에 가까워요. 다 켜지면 저절로 딱 맞춰져요.
        </li>
        <li>모두 같은 조각을 동시에 돌려요. 빨리 찾을수록 {PLACES}.</li>
      </ul>
    </div>
  );
}

// ───────────────────────── root ─────────────────────────

export default function ShadowSculptorBoard({ state: v, viewerSeat: me, names, botSeats, deadlineMs, roundStartMs, nowMs, progress, onAction, onProgress, shakes, onShake, onGameEnd, onRulebook }: ShadowSculptorBoardProps) {
  const sound = getShadowSound;
  useSoundCues(v, sound, shadowSoundCuesFor(me));
  useSuiteBgm(sound, v.phase !== "ended", shadowIntensity(v));

  const nameOf = useCallback((seat: Seat) => names[seat] ?? `${seat + 1}번`, [names]);
  const myPending = pendingSeats(v).includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const elapsedMs = roundStartMs ? nowMs - roundStartMs : 0;

  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myPending, secLeft, sound]);

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#33242c] via-[#1f161c] to-[#120c10] p-2 text-white sm:p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🏮</span>
          그림자 조각가
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
            {Math.min(v.round, v.options.rounds)}/{v.options.rounds}판
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase === "solve" && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>}
          <SuiteSoundHud suite={sound} icon="🏮" label="Lamplight Theatre" preview="lampOn" />
          <button onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {v.round === 1 && v.phase === "solve" && <CoachCard />}
      {v.phase === "ended" && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}
      {v.built && <SolveStage v={v} me={me} nameOf={nameOf} botSeats={botSeats} roundStartMs={roundStartMs} deadlineMs={v.phase === "solve" ? deadlineMs : null} nowMs={nowMs} shakes={shakes} onAction={onAction} onProgress={onProgress} />}
      {v.phase === "solve" && <RacePanel v={v} me={me} nameOf={nameOf} botSeats={botSeats} progress={progress} elapsedMs={elapsedMs} shakes={shakes} onShake={onShake} />}
      {v.phase !== "solve" && <RevealPanel v={v} me={me} nameOf={nameOf} deadlineMs={v.phase === "reveal" ? deadlineMs : null} nowMs={nowMs} />}
      <ScorePanel v={v} me={me} nameOf={nameOf} />

      {v.phase === "solve" && (
        <p className="break-keep text-center text-[10px] text-white/45">
          ⭐ 찾기 · ⭐ 힌트 없이 · ⭐ ⚡ {quickMs(v.tier) / 1000}초 안에 (+{QUICK_BONUS}점)
        </p>
      )}
    </div>
  );
}
