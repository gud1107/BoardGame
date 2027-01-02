"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as RPointerEvent } from "react";
import dynamic from "next/dynamic";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { haptic, impact } from "@/games/shared/impact";
import { noteActiveTier, useDetailPref, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { clawCues, getClawSound } from "./clawSound";
import { CHEER_GAP_MS, CHEERS, type CheerBus } from "./cheer";
import CheerLayer from "./CheerLayer";
import { KIND, KINDS, type KindId } from "./data";
import { aimMs, coinsLeft, computeRankings, goldRound, isSolo, TICKETS_PER_STAR, totalOf, WISH_BONUS, type ClawState, type EngineAction, type Guess, type Seat } from "./engine";
import { AimRig, RunPlayer, type ClawView, type LiveAim, type LiveBeat, type ReplayEvent } from "./replay";
import RulebookModal from "./RulebookModal";
import { SQUEEZE_GOOD, SQUEEZE_PERFECT } from "./sim";
import Stage2D from "./Stage2D";
import { stick } from "./stage";

const Loading3D = () => <div className="flex h-full items-center justify-center bg-[#170b2c] text-xs text-pink-200/70">🧸 인형 채우는 중…</div>;
const ClawScene = dynamic(() => import("./three/ClawScene"), { ssr: false, loading: Loading3D });

const PANEL = "rounded-2xl border border-white/10 bg-white/[0.04] p-3 light:border-slate-200 light:bg-white light:shadow-sm";
const PRIMARY = "rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-pink-500 disabled:opacity-40";
const CHIP = "rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white/70 light:border-slate-300 light:text-slate-600";
const SEAT_COLORS = ["#fb7185", "#38bdf8", "#a3e635", "#fbbf24", "#c084fc", "#2dd4bf"] as const;
const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "✚"] as const;

interface Props {
  state: ClawState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  connectedSeats: Set<Seat>;
  botSeats: Set<Seat>;
  deadlineMs: number | null;
  nowMs: number;
  aim: MutableRefObject<LiveAim | null>;
  beat: MutableRefObject<LiveBeat | null>;
  onAim: (a: LiveAim) => void;
  onBeat: (b: LiveBeat) => void;
  onAction: (a: EngineAction) => void;
  onGameEnd: () => void;
  onBusy: (busy: boolean) => void;
  /** Reactions from the others arrive here; mine go out through onCheer. */
  cheers: CheerBus;
  onCheer: (i: number) => void;
}

function webglOk(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** The needle helper stays on until 꽉 잡기 has been pressed this many times on this device. */
const HELP_PRESSES = 3;
const HELP_KEY = "bg.claw.presses.v1";
function readPresses(): number {
  try {
    return Number(window.localStorage.getItem(HELP_KEY)) || 0;
  } catch {
    return HELP_PRESSES;
  }
}
function savePresses(n: number) {
  try {
    window.localStorage.setItem(HELP_KEY, String(n));
  } catch {
    /* private mode: the helper just stays off */
  }
}

function SeatTag({ seat, names, me }: { seat: Seat; names: Record<Seat, string>; me: Seat }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 font-semibold">
      <span aria-hidden style={{ color: SEAT_COLORS[seat % 6] }}>
        {SEAT_SYMBOLS[seat % 6]}
      </span>
      <span className="truncate">{seat === me ? "나" : (names[seat] ?? `${seat + 1}번`)}</span>
    </span>
  );
}

/** The stick value lives outside React; writes go through here. */
function setStick(x: number, y: number) {
  stick.x = x;
  stick.y = y;
}

/* ── controls ──────────────────────────────────────────────────────── */

function Joystick({ enabled }: { enabled: boolean }) {
  const pad = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const active = useRef<number | null>(null);
  const move = (e: RPointerEvent) => {
    const r = pad.current?.getBoundingClientRect();
    if (!r) return;
    let x = (e.clientX - r.left - r.width / 2) / (r.width * 0.36);
    let y = -(e.clientY - r.top - r.height / 2) / (r.height * 0.36);
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    if (l < 0.16) x = y = 0;
    setStick(x, y);
    if (knob.current) knob.current.style.transform = `translate(${x * 32}px, ${-y * 32}px)`;
  };
  const stop = () => {
    active.current = null;
    setStick(0, 0);
    if (knob.current) knob.current.style.transform = "";
  };
  useEffect(() => {
    if (!enabled) setStick(0, 0);
  }, [enabled]);
  return (
    <div
      ref={pad}
      role="group"
      aria-label="조이스틱 — 끌어서 집게를 움직여요"
      className={`relative h-28 w-28 touch-none rounded-full border-2 bg-black/45 select-none ${enabled ? "border-pink-300/70" : "border-white/15 opacity-40"}`}
      onPointerDown={(e) => {
        if (!enabled) return;
        active.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => {
        if (active.current === e.pointerId) move(e);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      {["▲", "▶", "▼", "◀"].map((a, i) => (
        <span key={a} aria-hidden className={`absolute text-[10px] text-white/50 ${["top-1 left-1/2 -translate-x-1/2", "top-1/2 right-1 -translate-y-1/2", "bottom-1 left-1/2 -translate-x-1/2", "top-1/2 left-1 -translate-y-1/2"][i]}`}>
          {a}
        </span>
      ))}
      <div ref={knob} className="absolute top-1/2 left-1/2 -mt-6 -ml-6 h-12 w-12 rounded-full bg-gradient-to-b from-pink-300 to-pink-600 shadow-lg" />
    </div>
  );
}

interface Toast {
  key: number;
  text: string;
  tone: "good" | "bad" | "info" | "gold";
}
type Mode = "aim" | "squeeze" | "used" | "watch";

/* ── board ─────────────────────────────────────────────────────────── */

export default function ClawBoard({ state, viewerSeat, names, connectedSeats, botSeats, deadlineMs, nowMs, aim, beat, onAim, onBeat, onAction, onGameEnd, onBusy, cheers, onCheer }: Props) {
  const [canWebgl] = useState(webglOk);
  const [player] = useState(() => new RunPlayer());
  const [rig] = useState(() => new AimRig());
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"front" | "side">("front");
  const [strong, setStrong] = useState(false);
  const [rules, setRules] = useState(false);
  const [sentTurn, setSentTurn] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("watch");
  const [now, setNow] = useState(false);
  const [presses, setPresses] = useState(readPresses);
  const cheeredAt = useRef(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastSeq = useRef(0);
  const openTier = useOpeningTier();
  const pref = useDetailPref();
  const tier = noteActiveTier(pref === "auto" ? openTier : pref);

  // scores stay as they were until the claw has finished on screen
  const [settled, setSettled] = useState(state);
  if (!busy && state.phase !== "run" && settled !== state) setSettled(state);
  const shown = settled.seed === state.seed ? settled : state;

  const solo = isSolo(state);
  const myTurn = state.phase === "aim" && state.activeSeat === viewerSeat;
  const canAim = myTurn && !busy && sentTurn !== state.turn;
  const canGuess = !solo && viewerSeat >= 0 && state.phase === "aim" && !busy && state.activeSeat !== viewerSeat;
  const myGuess = state.phase === "ended" ? undefined : state.guesses[viewerSeat];
  const hasStrong = viewerSeat >= 0 && state.strongLeft[viewerSeat] > 0;
  const finalRound = state.round >= state.rounds - (solo ? 3 : 1);

  useSuiteBgm(getClawSound, state.phase !== "ended", finalRound ? 1 : 0);
  const classify = useMemo(() => clawCues(viewerSeat), [viewerSeat]);
  useSoundCues(state, getClawSound, classify);

  const showToast = useCallback((text: string, tone: Toast["tone"]) => {
    toastSeq.current += 1;
    setToast({ key: toastSeq.current, text, tone });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast((t) => (t?.key === toast.key ? null : t)), 2400);
    return () => window.clearTimeout(id);
  }, [toast]);

  const handleBusy = useCallback(
    (b: boolean) => {
      setBusy(b);
      onBusy(b);
    },
    [onBusy],
  );

  /* ── my two buttons ── */
  const drop = useCallback(() => {
    if (!canAim) return;
    setSentTurn(state.turn);
    setStick(0, 0);
    onAction({ type: "drop", seat: viewerSeat, turn: state.turn, drop: rig.drop(strong && hasStrong) });
    setStrong(false);
  }, [canAim, state.turn, onAction, viewerSeat, rig, strong, hasStrong]);
  const squeeze = useCallback(() => {
    if (!player.squeeze()) return;
    setMode("used");
    if (presses < HELP_PRESSES) {
      savePresses(presses + 1);
      setPresses(presses + 1);
    }
  }, [player, presses]);
  useEffect(() => player.setHelp(presses < HELP_PRESSES), [player, presses]);
  const cheer = useCallback(
    (i: number) => {
      const at = performance.now();
      if (at - cheeredAt.current < CHEER_GAP_MS) return;
      cheeredAt.current = at;
      onCheer(i);
    },
    [onCheer],
  );
  const press = useCallback(() => {
    if (canAim) drop();
    else squeeze();
  }, [canAim, drop, squeeze]);

  // out of time: the claw goes down where it is
  useEffect(() => {
    if (!canAim || deadlineMs === null) return;
    const id = window.setTimeout(drop, Math.max(0, deadlineMs - Date.now()));
    return () => window.clearTimeout(id);
  }, [canAim, deadlineMs, drop]);

  const remaining = deadlineMs === null || busy ? null : Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
  useEffect(() => {
    if (canAim && remaining !== null && remaining <= 5 && remaining > 0) getClawSound().play("hurry");
  }, [canAim, remaining]);
  useEffect(() => {
    if (canAim) getClawSound().play("coin");
  }, [canAim]);

  // keyboard
  useEffect(() => {
    const held = new Set<string>();
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    };
    const apply = () => {
      const x = (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) - (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
      const y = (held.has("ArrowUp") || held.has("KeyW") ? 1 : 0) - (held.has("ArrowDown") || held.has("KeyS") ? 1 : 0);
      setStick(x, y);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^(Arrow(Up|Down|Left|Right)|Key[WASD])$/.test(e.code)) {
        if (!canAim) return;
        e.preventDefault();
        held.add(e.code);
        apply();
      } else if (e.code === "Space" || e.code === "Enter") {
        if (e.code === "Enter" && (e.target as HTMLElement | null)?.tagName === "BUTTON") return;
        if (!canAim && mode !== "squeeze") return;
        e.preventDefault();
        if (!e.repeat) press();
      } else if (e.code === "KeyC" && !e.repeat) setView((v) => (v === "front" ? "side" : "front"));
      else if (e.code === "KeyF" && !e.repeat && canAim && hasStrong) setStrong((v) => !v);
    };
    const up = (e: KeyboardEvent) => {
      if (held.delete(e.code)) apply();
    };
    const blur = () => {
      held.clear();
      apply();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      if (held.size > 0) setStick(0, 0);
    };
  }, [canAim, hasStrong, press, mode]);

  /* ── what happens in the box ── */
  const run = useRef<{ turn: number; got: KindId[]; near: boolean; grabbed: boolean }>({ turn: -1, got: [], near: false, grabbed: false });
  const handleEvent = useCallback(
    (e: ReplayEvent) => {
      const sound = getClawSound();
      const whoOf = (seat: Seat) => (seat === viewerSeat ? "" : `${names[seat] ?? "상대"}님 `);
      switch (e.kind) {
        case "start":
          run.current = { turn: e.turn, got: [], near: false, grabbed: false };
          sound.play("drop");
          if (e.strong) {
            sound.play("strong");
            showToast(`🔥 ${whoOf(e.seat)}힘 코인! 집게가 세졌어요`, "gold");
          }
          break;
        case "touch":
          sound.play("touch");
          break;
        case "grab":
          run.current.grabbed = true;
          sound.play("grab");
          if (e.mine) haptic(22);
          if (e.ids.length > 1) showToast("🧸🧸 두 마리를 한꺼번에 집었어요!", "good");
          break;
        case "empty":
          sound.play("empty");
          break;
        case "squeeze":
          sound.play(e.grade === "miss" ? "fumble" : e.grade);
          if (e.grade === "perfect") impact("thump", { power: 0.4, dealt: e.mine, camera: true, silent: true });
          showToast(e.grade === "perfect" ? "✊ 딱! 꽉 잡았어요" : e.grade === "good" ? "👍 좋아요, 조금 더 버텨요" : "💦 헛손질! 살짝 미끄러졌어요", e.grade === "perfect" ? "gold" : e.grade === "good" ? "good" : "bad");
          break;
        case "slip":
          run.current.near ||= e.near;
          sound.play("slip");
          if (e.mine) haptic([12, 30, 12]);
          break;
        case "land":
          sound.play("land", e.v);
          break;
        case "collect": {
          const kind = [state.pile, state.last?.before ?? [], state.last?.refill ?? []].flatMap((l) => l.filter((d) => d.id === e.id))[0]?.kind;
          if (!kind) break;
          run.current.got.push(kind);
          const wish = state.wishes[e.seat] === kind;
          const pts = KIND[kind].stars + (wish ? WISH_BONUS : 0);
          sound.play(kind === "goldpig" ? "gold" : "catch", pts);
          impact("thump", { power: pts >= 5 ? 0.7 : 0.45, dealt: e.mine, camera: true, silent: true });
          showToast(`🎉 ${whoOf(e.seat)}${KIND[kind].emoji} ${KIND[kind].name} 뽑았다! ⭐+${pts}${wish ? " (💗 소원 인형)" : ""}`, pts >= 5 ? "gold" : "good");
          break;
        }
        case "refill":
          sound.play(e.gold ? "goldIn" : "refill");
          showToast(e.gold ? `🐷✨ 황금 돼지 등장! ⭐${KIND.goldpig.stars}` : "🧸 새 인형이 들어왔어요", e.gold ? "gold" : "info");
          break;
        case "decided":
          onAction({ type: "finish", seat: viewerSeat, turn: e.turn, squeezeAt: e.squeezeAt });
          break;
        case "beat":
          onBeat({ turn: e.turn, tick: e.tick });
          break;
        case "done": {
          const r = run.current;
          const rec = state.last?.turn === e.turn ? state.last : null;
          const hit = !!rec && viewerSeat >= 0 && rec.right.includes(viewerSeat);
          if (hit) sound.play("ticket");
          if (r.got.length === 0) {
            if (r.near) sound.play("nearMiss");
            const what = r.near ? "😱 바로 앞에서 툭…!" : r.grabbed ? "💨 놓쳤어요" : "🫳 빈손이에요";
            showToast(`${whoOf(e.seat)}${what}${hit ? " · 🎫 예측 적중!" : ""}`, r.near ? "bad" : "info");
          } else if (hit) showToast("🎫 예측 적중! 티켓 +1", "good");
          break;
        }
      }
    },
    [names, viewerSeat, state.pile, state.last, state.wishes, onAction, onBeat, showToast],
  );

  /* gauges are written straight to the DOM every frame */
  const gauge = useRef<HTMLDivElement>(null);
  const needle = useRef<HTMLDivElement>(null);
  const gripBar = useRef<HTMLDivElement>(null);
  const hud = useRef<{ mode: Mode; stage: string; now: boolean; x: number; z: number; motor: number }>({ mode: "watch", stage: "", now: false, x: 0, z: 0, motor: 0 });
  const handleHud = useCallback((v: ClawView) => {
    const h = hud.current;
    const now = performance.now();
    const holding = v.running && v.held > 0;
    if (gauge.current) gauge.current.style.visibility = holding ? "visible" : "hidden";
    if (holding) {
      if (needle.current) needle.current.style.left = `${50 + v.swing * 40}%`;
      if (gripBar.current) {
        gripBar.current.style.width = `${Math.round(v.grip * 100)}%`;
        gripBar.current.style.backgroundColor = v.grip > 0.55 ? "#34d399" : v.grip > 0.25 ? "#fbbf24" : "#fb4d6d";
      }
    }
    if (v.stage === "lift" && h.stage !== "lift") getClawSound().play("lift");
    h.stage = v.stage;
    const moved = Math.abs(v.tx - h.x) + Math.abs(v.tz - h.z);
    if ((v.stage === "aim" || v.stage === "carry") && moved > 0.012 && now - h.motor > 95) {
      h.motor = now;
      getClawSound().play("motor");
    }
    h.x = v.tx;
    h.z = v.tz;
    const next: Mode = v.mine && v.canSqueeze ? "squeeze" : v.mine ? "used" : "watch";
    if (v.now !== h.now) {
      h.now = v.now;
      setNow(v.now);
    }
    if (next !== h.mode) {
      h.mode = next;
      setMode(next);
    }
  }, []);

  /* ── texts ── */
  const activeName = names[state.activeSeat] ?? `${state.activeSeat + 1}번`;
  // once a coin is played the engine already points at the next player; the box still shows the last one
  const onScreen = busy ? (state.run?.seat ?? state.last?.seat ?? state.activeSeat) : state.activeSeat;
  const activeIsBot = botSeats.has(state.activeSeat);
  const left = viewerSeat >= 0 ? coinsLeft(state, viewerSeat) : 0;
  const wish = viewerSeat >= 0 ? KIND[state.wishes[viewerSeat]] : null;
  const passNote = state.lastPass && state.lastPass.turn === state.turn - 1 ? `${state.lastPass.seat === viewerSeat ? "내" : `${names[state.lastPass.seat] ?? ""}님의`} 코인이 시간 초과로 지나갔어요` : null;
  const hint = busy
    ? mode === "squeeze"
      ? "✊ 바늘이 가운데(금색)에 올 때 「꽉!」을 눌러요. 한 번뿐이에요!"
      : "집게를 지켜봐요…"
    : myTurn
      ? "🕹️ 조이스틱(또는 ←↑↓→)으로 인형 머리와 몸 사이를 겨누고, 흔들림이 멎으면 「내리기」(Space)"
      : `${activeIsBot ? "🤖 " : ""}${activeName}님이 고르는 중 — 뽑을까요, 놓칠까요?`;
  const mainLabel = canAim ? "⬇️ 내리기" : mode === "squeeze" ? "✊ 꽉!" : mode === "used" ? "🙏 제발…" : "👀 구경";
  const watching = busy && !solo && viewerSeat >= 0 && onScreen !== viewerSeat;
  const mainOn = canAim || mode === "squeeze";

  const stageProps = { state, viewer: viewerSeat, player, rig, canAim, aim, beat, view, onEvent: handleEvent, onBusy: handleBusy, onAim, onHud: handleHud };

  return (
    <div className="flex flex-col gap-3">
      {/* the coin cue already says "your turn"; alone, every coin is yours */}
      <MyTurnOverlay isMyTurn={!solo && myTurn && !busy} sound={false} />
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white/80 light:bg-slate-100 light:text-slate-700">
          🪙 {solo ? `코인 ${left}개 남음` : `${state.round + 1}/${state.rounds}바퀴`}
          {finalRound && state.phase !== "ended" ? " · 🔥 막판" : ""}
        </span>
        {wish && (
          <span className="rounded-full bg-pink-500/15 px-3 py-1 text-xs font-bold text-pink-100 light:text-pink-700">
            💗 내 소원 {wish.emoji} {wish.name} ⭐+{WISH_BONUS}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          <SuiteSoundHud suite={getClawSound} icon="🕹️" label="Coin Row Arcade" preview="coin" />
          <button data-bar-dup="rules" type="button" onClick={() => setRules(true)} className={CHIP}>
            📖 룰북
          </button>
        </span>
      </div>

      <div className="relative h-[66vh] max-h-[760px] min-h-[min(400px,84svh)] overflow-hidden rounded-2xl border border-white/10 light:border-slate-300">
        {canWebgl ? <ClawScene key={tier} {...stageProps} high={tier === "high"} /> : <Stage2D {...stageProps} />}

        {state.phase !== "ended" && (
          <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1 text-xs font-bold text-white">
            <span style={{ color: SEAT_COLORS[onScreen % 6] }}>{SEAT_SYMBOLS[onScreen % 6]}</span>
            {busy ? `🎬 ${onScreen === viewerSeat ? "내" : `${names[onScreen] ?? "상대"}님`} 집게` : myTurn ? "🫵 내 차례" : `${activeIsBot ? "🤖 " : ""}${activeName}`}
            {remaining !== null && <span className={`tabular-nums ${remaining <= 5 ? "text-rose-300" : "text-white/60"}`}>{remaining}s</span>}
          </div>
        )}
        {canWebgl && (
          <button type="button" onClick={() => setView((v) => (v === "front" ? "side" : "front"))} aria-pressed={view === "side"} className="absolute top-2 right-2 z-10 h-10 rounded-full border border-white/30 bg-black/55 px-3 text-xs font-bold text-white">
            {view === "front" ? "👀 옆에서 보기" : "👀 앞에서 보기"}
          </button>
        )}

        {/* 악력 + 흔들림 */}
        <div ref={gauge} style={{ visibility: "hidden" }} className="pointer-events-none absolute inset-x-0 top-14 z-10 mx-auto flex w-[min(78%,340px)] flex-col gap-1.5 rounded-2xl bg-black/60 px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="w-9 shrink-0 text-[11px] font-bold text-white">악력</span>
            <div className="h-3 flex-1 overflow-hidden rounded-full bg-white/15">
              <div ref={gripBar} className="h-full rounded-full" style={{ width: "0%" }} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-9 shrink-0 text-[11px] font-bold text-white">흔들</span>
            <div className="relative h-4 flex-1 overflow-hidden rounded-full bg-rose-500/35">
              <div className="absolute inset-y-0 bg-emerald-400/50" style={{ left: `${50 - SQUEEZE_GOOD * 40}%`, width: `${SQUEEZE_GOOD * 80}%` }} />
              <div className="absolute inset-y-0 bg-amber-300" style={{ left: `${50 - SQUEEZE_PERFECT * 40}%`, width: `${SQUEEZE_PERFECT * 80}%` }} />
              <div ref={needle} className="absolute inset-y-0 -ml-[3px] w-1.5 rounded-full bg-white shadow-[0_0_0_2px_rgba(0,0,0,0.75)]" style={{ left: "50%" }} />
            </div>
          </div>
        </div>

        {/* 조작 */}
        {viewerSeat >= 0 && state.phase !== "ended" && !canGuess && !watching && (
          <>
            <div className="absolute bottom-3 left-3 z-10">
              <Joystick enabled={canAim} />
            </div>
            <div className="absolute right-3 bottom-3 z-10 flex flex-col items-end gap-2">
              {hasStrong && myTurn && !busy && (
                <button type="button" onClick={() => setStrong((v) => !v)} aria-pressed={strong} className={`h-11 rounded-full border-2 px-3 text-xs font-bold ${strong ? "border-amber-300 bg-orange-500 text-white" : "border-white/35 bg-black/55 text-white/85"}`}>
                  🔥 힘 코인 {strong ? "켜짐" : `×${state.strongLeft[viewerSeat]}`}
                </button>
              )}
              <button
                type="button"
                disabled={!mainOn}
                onPointerDown={(e) => {
                  // press, not click: 꽉 잡기 is about timing
                  e.preventDefault();
                  if (mainOn) press();
                }}
                onKeyDown={(e) => {
                  if (e.code === "Enter" && !e.repeat && mainOn) press();
                }}
                className={`h-24 w-24 touch-none ${now ? "origin-bottom-right scale-125 ring-4 ring-amber-200" : mode === "squeeze" ? "animate-pulse" : ""} rounded-full border-4 text-base font-black text-white shadow-xl select-none ${mode === "squeeze" ? "border-amber-200 bg-amber-500" : canAim ? "border-pink-200 bg-pink-600 active:scale-95" : "border-white/15 bg-black/50 text-white/60"}`}
              >
                {now ? "✊ 지금!" : mainLabel}
              </button>
            </div>
          </>
        )}

        {/* 구경하는 사람의 예측 */}
        {canGuess && (
          <div className="absolute inset-x-3 bottom-3 z-10 flex flex-col items-center gap-2">
            <span className="rounded-full bg-black/60 px-3 py-1 text-xs font-bold text-white">
              🎫 맞히면 티켓 1장 · {TICKETS_PER_STAR}장 = ⭐1
            </span>
            <div className="flex w-full max-w-sm gap-2">
              {(
                [
                  ["catch", "🎉 뽑는다", "bg-emerald-600 border-emerald-300"],
                  ["miss", "💨 놓친다", "bg-sky-700 border-sky-300"],
                ] as [Guess, string, string][]
              ).map(([g, label, on]) => (
                <button key={g} type="button" aria-pressed={myGuess === g} onClick={() => onAction({ type: "guess", seat: viewerSeat, turn: state.turn, guess: g })} className={`h-14 flex-1 rounded-2xl border-2 text-base font-black text-white ${myGuess === g ? on : "border-white/30 bg-black/60"}`}>
                  {label}
                  {myGuess === g ? " ✓" : ""}
                </button>
              ))}
            </div>
          </div>
        )}
        {busy && state.phase === "run" && myGuess && (
          <span className="pointer-events-none absolute bottom-[4.5rem] left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs font-bold text-white">내 예측: {myGuess === "catch" ? "🎉 뽑는다" : "💨 놓친다"}</span>
        )}

        {/* 구경하는 사람의 한마디 */}
        {!solo && <CheerLayer bus={cheers} nameOf={(s) => (s === viewerSeat ? "나" : (names[s] ?? `${s + 1}번`))} />}
        {watching && (
          <div className="absolute inset-x-3 bottom-3 z-10 mx-auto flex max-w-sm gap-2">
            {CHEERS.map((c, i) => (
              <button key={c.emoji} type="button" aria-label={c.label} onClick={() => cheer(i)} className="h-12 flex-1 rounded-2xl border-2 border-white/30 bg-black/60 text-2xl active:scale-90">
                {c.emoji}
              </button>
            ))}
          </div>
        )}

        {toast && (
          <div key={toast.key} role="status" className="pointer-events-none absolute inset-x-0 top-32 z-20 flex justify-center px-3">
            <span className={`rounded-2xl px-4 py-2 text-center text-sm font-black break-keep shadow-lg ${toast.tone === "gold" ? "bg-amber-400/95 text-slate-900" : toast.tone === "good" ? "bg-emerald-500/95 text-slate-900" : toast.tone === "bad" ? "bg-rose-600/95 text-white" : "bg-black/75 text-white"}`}>{toast.text}</span>
          </div>
        )}
      </div>

      {remaining !== null && state.phase === "aim" && (
        <div className="-mt-1 h-1.5 overflow-hidden rounded-full bg-white/10 light:bg-slate-200">
          <div className={`h-full rounded-full transition-[width] duration-300 ${remaining <= 5 ? "bg-rose-500" : "bg-pink-400"}`} style={{ width: `${Math.min(100, ((remaining * 1000) / aimMs(state.playerCount)) * 100)}%` }} />
        </div>
      )}

      {(state.phase !== "ended" || busy) && (
        <div className={`${PANEL} text-center text-sm break-keep text-white/75 light:text-slate-600`}>
          {hint}
          {passNote && <p className="mt-1 text-xs text-white/50 light:text-slate-500">{passNote}</p>}
        </div>
      )}
      {state.phase === "ended" && !busy && <FinalPanel state={state} viewerSeat={viewerSeat} names={names} onGameEnd={onGameEnd} />}

      {(state.phase !== "ended" || busy) && (
        <div className={`${PANEL} grid grid-cols-1 gap-1.5 sm:grid-cols-2`}>
          {shown.order.map((s) => (
            <div key={s} className={`flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs ${s === onScreen ? "bg-pink-500/15" : ""}`}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${connectedSeats.has(s) ? "bg-emerald-400" : "bg-white/20"}`} />
              <span className={`min-w-0 flex-1 truncate ${s === viewerSeat ? "font-black text-pink-200 light:text-pink-700" : "text-white/80 light:text-slate-700"}`}>
                {botSeats.has(s) ? "🤖 " : ""}
                <SeatTag seat={s} names={names} me={viewerSeat} />
              </span>
              <span className="max-w-24 shrink-0 truncate" title="뽑은 인형">
                {shown.caught[s].map((c) => KIND[c.kind].emoji).join("")}
              </span>
              <span className="shrink-0 text-white/55 light:text-slate-500" title="소원 인형">
                💗{KIND[shown.wishes[s]].emoji}
              </span>
              {!solo && <span className="shrink-0 text-white/55 light:text-slate-500">🎫{shown.tickets[s]}</span>}
              {shown.strongLeft[s] > 0 && <span className="shrink-0">🔥{shown.strongLeft[s] > 1 ? shown.strongLeft[s] : ""}</span>}
              <b className="shrink-0 text-sm text-amber-200 tabular-nums light:text-amber-700">⭐{totalOf(shown, s)}</b>
            </div>
          ))}
        </div>
      )}

      {state.phase !== "ended" && (
        <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-white/60 light:text-slate-500">
          {KINDS.filter((k) => k.size !== "G" || state.round >= goldRound(state)).map((k) => (
            <span key={k.id}>
              {k.emoji} {k.name} ⭐{k.stars}
            </span>
          ))}
        </div>
      )}
      {rules && <RulebookModal onClose={() => setRules(false)} />}
    </div>
  );
}

function soloWord(total: number, tries: number): string {
  const per = total / tries;
  return per >= 3.4 ? "🏆 기계 사장님이 울고 있어요" : per >= 2.4 ? "🥇 뽑기 고수!" : per >= 1.4 ? "🥈 제법인데요?" : per >= 0.6 ? "🥉 감 잡았어요" : "🪙 코인은 추억으로…";
}

function FinalPanel({ state, viewerSeat, names, onGameEnd }: { state: ClawState; viewerSeat: Seat; names: Record<Seat, string>; onGameEnd: () => void }) {
  const rankings = computeRankings(state);
  const solo = isSolo(state);
  useEffect(() => {
    getClawSound().play("victory");
  }, []);
  return (
    <div className={`${PANEL} flex flex-col gap-3`}>
      <h3 className="text-center text-lg font-black text-white light:text-slate-900">🧸 최종 결과</h3>
      {solo && (
        <p className="text-center text-sm font-bold text-pink-200 light:text-pink-700">
          코인 {state.rounds}개로 ⭐{rankings[0].total} · {soloWord(rankings[0].total, state.rounds)}
        </p>
      )}
      <ol className="flex flex-col gap-1.5">
        {rankings.map((r) => (
          <li key={r.seat} className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-3 py-1.5 text-sm ${r.seat === viewerSeat ? "bg-pink-500/15" : "bg-white/[0.03] light:bg-slate-50"}`}>
            {!solo && <span className="w-8 font-black text-pink-200 light:text-pink-700">{r.rank === 1 ? "👑" : `${r.rank}위`}</span>}
            <span className="min-w-0 flex-1 truncate text-white/85 light:text-slate-700">
              <SeatTag seat={r.seat} names={names} me={viewerSeat} />
            </span>
            <span className="text-base">{state.caught[r.seat].map((c) => KIND[c.kind].emoji).join("") || "🫳"}</span>
            {!solo && <span className="text-xs text-white/60 light:text-slate-500">🎫{state.tickets[r.seat]}</span>}
            <b className="text-amber-200 tabular-nums light:text-amber-700">⭐{r.total}</b>
          </li>
        ))}
      </ol>
      {!solo && <p className="text-center text-[11px] text-white/50 light:text-slate-500">🎫 {TICKETS_PER_STAR}장 = ⭐1 · 동점이면 인형 수 → 티켓 수</p>}
      <button type="button" onClick={onGameEnd} className={`${PRIMARY} self-center px-6`}>
        결과 확인
      </button>
    </div>
  );
}
