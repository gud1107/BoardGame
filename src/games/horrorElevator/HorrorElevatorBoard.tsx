"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { flashScreen, hurtVignette, shakeElement } from "@/games/shared/impact";
import {
  autoInDecision,
  computeRankings,
  DOOR_CLOSE_MS,
  DOOR_MS,
  DOOR_OPEN_MS,
  FAST_FRAC,
  flipDoors,
  floorText,
  isAutoIn,
  isRight,
  lastResult,
  NIGHT_SLACK_MS,
  listCheck,
  newSigns,
  noticeMs,
  OUTCOME_ICON,
  OUTCOME_TEXT,
  passengerSlotMs,
  pendingSeats,
  POINTS,
  HIDDEN_SIGN,
  SIGN_INFO,
  TOOL_FLASH,
  type Decision,
  type EngineAction,
  type GameState,
  type Night,
  type NightResult,
  type Passenger,
  type ResultRow,
  type Seat,
  type Sign,
} from "./engine";
import { ElevatorScene, MonsterFace, Portrait, type AmbientEvent } from "./ElevatorScene";
import DoorPanel, { type DoorControls, type DoorKey, type LiftDir } from "./DoorPanel";
import type { FigureMode } from "./three/PassengerFigure";
import { markHiddenSeen, monsterImg, MonsterThumb } from "./MonsterArt";
import { setVoiceOn, speakPassenger, speakScare, speakWhisper, stopVoice, subscribeVoice, voiceOn } from "./horrorVoice";

const ElevatorScene3D = dynamic(() => import("./three/ElevatorScene3D"), {
  ssr: false,
  loading: () => (
    <div className="flex w-full items-center justify-center bg-black text-xs text-white/40" style={{ aspectRatio: "6 / 5" }}>
      🛗 엘리베이터 도착 중…
    </div>
  ),
});

/**
 * WebGL here at all? (else the drawn 2D hallway) — checked without loading three.js.
 * Probed ONCE per page and the probe context released at once: this runs as a
 * useSyncExternalStore snapshot, i.e. on every render (4× a second with the clock), and a fresh
 * context each time pushed the browser past its ~16-context limit — it then killed the oldest
 * one, the game's own scene, and the hallway went blank for seconds (2026-12-20 report).
 */
let glProbe: boolean | null = null;
function webglOk(): boolean {
  if (glProbe !== null) return glProbe;
  try {
    const c = document.createElement("canvas");
    const ctx = (c.getContext("webgl2") ?? c.getContext("webgl")) as WebGLRenderingContext | null;
    glProbe = !!ctx;
    ctx?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    glProbe = false;
  }
  return glProbe;
}
let weakProbe: boolean | null = null;
/** phones and small laptops: no post effects, pixel ratio 1 */
function weakDevice(): boolean {
  if (weakProbe !== null) return weakProbe;
  const n = navigator as Navigator & { deviceMemory?: number };
  weakProbe = (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 4 || /Android|iPhone|iPad|Mobile/i.test(n.userAgent);
  return weakProbe;
}
const noSub = () => () => {};
function useGfx(): "3d" | "low" | "2d" | null {
  return useSyncExternalStore(
    noSub,
    () => (webglOk() ? (weakDevice() ? "low" : "3d") : "2d"),
    () => null,
  );
}

// pictures of each passenger as it came up to the doors (3D scene), for the log, the results and the scare
const shots = new Map<string, string>();
const shotListeners = new Set<() => void>();
function putShot(key: string, url: string) {
  shots.set(key, url);
  if (shots.size > 80) shots.delete(shots.keys().next().value!);
  for (const l of shotListeners) l();
}
function useShot(key: string): string | undefined {
  return useSyncExternalStore(
    (cb) => {
      shotListeners.add(cb);
      return () => shotListeners.delete(cb);
    },
    () => shots.get(key),
    () => undefined,
  );
}
/** stable per night and passenger (names are fresh every night) */
const shotKey = (night: number, passengers: readonly Passenger[], i: number) => `${night}:${passengers[0]?.name ?? ""}:${i}`;

function Shot({ k, p, trueForm = false, size, title }: { k: string; p: Passenger; trueForm?: boolean; size: number; title?: string }) {
  const url = useShot(k);
  if (!url) return <Portrait p={p} trueForm={trueForm} size={size} title={title} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={title ?? ""} title={title} width={size} height={size} className="shrink-0 rounded-lg bg-black object-cover" style={{ width: size, height: size }} />;
}
import { AMBIENT_CUES, elevatorIntensity, elevatorSoundCuesFor, getHorrorElevatorSound } from "./horrorElevatorSound";

export interface LiveProgress {
  stage: number;
  done: number;
}

export interface HorrorElevatorBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  /** seats a bot plays (their night arrives early) */
  botSeats: ReadonlySet<Seat>;
  deadlineMs: number | null;
  /** when this night opened on this device */
  roundStartMs: number | null;
  nowMs: number;
  progress: Record<Seat, LiveProgress>;
  onAction: (action: EngineAction) => void;
  onProgress: (p: LiveProgress) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB"];

const PANEL = "rounded-2xl border border-white/10 bg-[#15171c]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-rose-100/85";

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

/** "…였다" / "…이었다" by the last syllable */
const wasJosa = (word: string) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 !== 0 ? "이었다" : "였다";
};

/** hall scares allowed while a passenger is being judged: far down the corridor, never over the passenger */
const PERIPHERAL_CUES: readonly AmbientEvent[] = ["steps", "whisper", "creak"];

const reduced = () => typeof document !== "undefined" && (!!document.documentElement.dataset.reduceMotion || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

// ───────────────────────── tonight's rules ─────────────────────────

function nightNotes(n: Night): string[] {
  const out: string[] = [];
  if (n.rain) out.push("☔ 비 오는 밤 — 젖은 손님은 정상이에요 (💧 젖은 몸 징후 없음)");
  if (n.dark) out.push("🔌 정전 — 복도 불이 나갔어요. 🔦 손전등을 켜야 멀리서 오는 손님이 보여요");
  if (n.visitors) out.push("🪪 방문객 — 명부에 없는 사람은 목에 방문증을 걸고 있어야 사람이에요");
  if (n.twins) out.push("👥 같은 사람이 두 번 올 수 있어요 — 두 번째가 가짜 (🗒 오늘 밤 기록 확인)");
  return out;
}

function RuleSheet({ n, compact, fresh }: { n: Night; compact?: boolean; fresh?: ReadonlySet<Sign> }) {
  return (
    <ul className={`grid gap-1 ${compact ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
      {n.signs.map((s) => {
        const info = SIGN_INFO[s];
        return (
          <li key={s} className="flex items-start gap-2 rounded-lg bg-black/30 px-1.5 py-1 text-[11px] leading-snug">
            <MonsterThumb sign={s} w={compact ? 42 : 54} />
            <span>
              <span className="mr-0.5">{info.icon}</span>
              {fresh?.has(s) && <b className="mr-1 rounded bg-amber-300 px-1 text-[9px] font-black text-slate-900">NEW</b>}
              <b className="text-rose-100">{info.monster}</b> <span className="text-white/45">· {info.name}</span>
              <br />
              <span className="text-white/70">{info.how}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const HALL_NOTE = "🏚 복도에서 벌어지는 일(발소리·열리는 문·정전·핏자국)은 손님과 상관없어요 — 걸어오는 손님만 보세요.";

function NoticeCard({ v, onStart, secLeft }: { v: GameState; onStart: () => void; secLeft: number | null }) {
  const n = v.tonight;
  const fresh = new Set(newSigns(v));
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-rose-300/30 bg-gradient-to-b from-[#1d1418] to-[#0d0b0d] p-3 text-white">
      <div className="flex items-center justify-between">
        <b className="text-base">
          🌙 {v.night}번째 밤 — {n.title}
        </b>
        <span className="text-[11px] text-white/55">
          손님 {n.passengers.length}명 · 문까지 {n.seconds}초
        </span>
      </div>
      <p className="break-keep text-[12px] text-white/75">
        📢 <b>근무 수칙</b>: 문이 열리면 복도 끝에서 손님이 걸어와요. 사람은 ◀▶ 열림으로 태우고, 귀신·괴물은 ▶◀ 닫힘으로 문을 닫아요. <b>안 누르면 누구든 문에 닿는 순간 그대로 들어와요!</b> 괴물은 멀리서 머뭇거리다 막판에 <b>달려들어요</b> — 빨리 알아볼수록 ⚡ 점수. 잘못 눌렀어도 <b>다 타기 전(다 닫히기 전)에 반대 버튼</b>을 누르면 뒤집혀요. 정답은 밤이 끝나야 알 수 있어요.
        {fresh.size > 0 && fresh.size < n.signs.length && (
          <>
            {" "}
            <b className="text-amber-200">NEW</b> 표시가 오늘 처음 나오는 징후예요.
          </>
        )}
      </p>
      {v.night === 1 && <p className="break-keep text-[11.5px] text-white/60">{HALL_NOTE}</p>}
      {nightNotes(n).length > 0 && (
        <ul className="flex flex-col gap-0.5 rounded-lg bg-amber-400/10 px-2 py-1.5 text-[11.5px] text-amber-100">
          {nightNotes(n).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      <RuleSheet n={n} fresh={fresh.size < n.signs.length ? fresh : undefined} />
      <button onClick={onStart} className="mt-1 rounded-xl bg-rose-600 py-2.5 text-sm font-bold hover:bg-rose-500">
        🛗 근무 시작{secLeft !== null && secLeft > 0 && <span className="ml-1 text-xs font-semibold text-white/70 tabular-nums">· {secLeft}초 뒤 자동</span>}
      </button>
      <p className="-mt-1 text-center text-[10.5px] text-white/45">읽는 시간은 밤 시간에 포함돼 있어요 — 끝까지 읽어도 손해 없어요</p>
    </div>
  );
}

// ───────────────────────── one night on my elevator ─────────────────────────

type Step = "notice" | "arrive" | "decide" | "leave" | "done";

/** the display counts this many times between two passengers */
const RIDE_STEPS = 6;
/** the last seconds on a passenger: heartbeat, red edges, "it's coming in" */
const LAST_S = 2;
const FLOOR_LEDS = ["B1", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

function ShiftPane({ v, me, deadlineMs, nowMs, onAction, onProgress }: { v: GameState; me: Seat; deadlineMs: number | null; nowMs: number; onAction: (a: EngineAction) => void; onProgress: (p: LiveProgress) => void }) {
  const n = v.tonight;
  const total = n.passengers.length;
  const sound = getHorrorElevatorSound;
  const already = !!v.subs[me];
  const [step, setStep] = useState<Step>(already ? "done" : "notice");
  const [idx, setIdx] = useState(0);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const decisionsRef = useRef<Decision[]>([]);
  // the flashlight stays on from passenger to passenger once switched on (a blackout needs it all night)
  const [flash, setFlash] = useState(false);
  const flashRef = useRef(false);
  useEffect(() => {
    flashRef.current = flash;
  }, [flash]);
  const toolsRef = useRef(0);
  const gfx = useGfx();
  const [lastCall, setLastCall] = useState<boolean | null>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  // floors passed on the way to the next passenger (the display counts them)
  const [ride, setRide] = useState(0);
  const [showList, setShowList] = useState(false);
  const [showRules, setShowRules] = useState(v.night === 1);
  const sentRef = useRef(already);
  const sceneRef = useRef<HTMLDivElement>(null);
  const [hallEvent, setHallEvent] = useState<{ kind: AmbientEvent; key: number } | null>(null);
  // a split-second glimpse of something over the picture (only while waiting — never while judging)
  const [glimpse, setGlimpse] = useState<{ sign: Sign; key: number } | null>(null);
  const signsRef = useRef(n.signs);
  useEffect(() => {
    signsRef.current = n.signs;
  });
  const p: Passenger | null = idx < total ? n.passengers[idx] : null;
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  const firstNight = v.night === 1;
  const pastNotice = step !== "notice";

  // now and then, something happens in the hallway (cosmetic — a sound + a glimpse).
  // While a passenger is being judged only small things far down the corridor (never on night 1,
  // never covering the passenger); blackouts, breath on the glass, blood and the knock only once
  // my shift is done and I'm waiting for the others.
  useEffect(() => {
    if (!pastNotice) return;
    let next = 0;
    let clear = 0;
    const schedule = (ms: number) => {
      next = window.setTimeout(() => {
        const st = stepRef.current;
        const pool: readonly AmbientEvent[] | null = st === "done" ? AMBIENT_CUES : st === "decide" && !firstNight ? PERIPHERAL_CUES : null;
        if (pool) {
          const kind = pool[Math.floor(Math.random() * pool.length)];
          sound().play(kind);
          // now and then a voice whispers from the hall while I wait for the others
          if (st === "done" && (kind === "whisper" || Math.random() < 0.18)) speakWhisper();
          if (st === "done" && !reduced() && Math.random() < 0.16 && signsRef.current.length) {
            const sg = signsRef.current[Math.floor(Math.random() * signsRef.current.length)];
            window.setTimeout(() => setGlimpse({ sign: sg, key: Date.now() }), 700);
            window.setTimeout(() => setGlimpse(null), 880);
          }
          setHallEvent({ kind, key: Date.now() });
          if (kind === "knock" && sceneRef.current && !reduced()) shakeElement(sceneRef.current, 0.12, 200);
          window.clearTimeout(clear);
          clear = window.setTimeout(() => setHallEvent(null), 2500);
        }
        schedule(st === "done" ? 5000 + Math.random() * 4000 : 9000 + Math.random() * 7000);
      }, ms);
    };
    schedule(stepRef.current === "done" ? 3000 : 9000 + Math.random() * 7000);
    return () => {
      window.clearTimeout(next);
      window.clearTimeout(clear);
    };
    // armed once the notice is gone; the current step is read through the ref
  }, [pastNotice, firstNight, sound]);

  const submit = useCallback(
    (list: Decision[]) => {
      if (sentRef.current) return;
      sentRef.current = true;
      onAction({ type: "SUBMIT", seat: me, stage: v.stage, decisions: list });
    },
    [me, onAction, v.stage],
  );

  // the night window is closing — send what I have (the rest = never judged)
  useEffect(() => {
    if (sentRef.current || !deadlineMs) return;
    if (nowMs >= deadlineMs - 900) submit(decisionsRef.current);
  }, [nowMs, deadlineMs, submit]);

  // notice → first passenger. The night window budgets the notice from the night start, so end it
  // there (a device that loaded late still gets every passenger second); without a deadline, a local timer.
  // (depend on numbers only: the view object is new on every clock tick)
  const noticeLen = noticeMs(v);
  const noticeEnd = deadlineMs ? deadlineMs - total * passengerSlotMs(n) - NIGHT_SLACK_MS : null;
  useEffect(() => {
    if (step !== "notice") return;
    const t = window.setTimeout(() => setStep("arrive"), noticeEnd !== null ? Math.max(0, noticeEnd - Date.now()) : noticeLen);
    return () => window.clearTimeout(t);
  }, [step, noticeEnd, noticeLen]);

  // doors open on the next passenger
  useEffect(() => {
    if (step !== "arrive") return;
    sound().play("move");
    const t0 = window.setTimeout(() => sound().play("ding"), 120);
    const t1 = window.setTimeout(() => sound().play("door"), DOOR_OPEN_MS - 30);
    const t2 = window.setTimeout(() => {
      setOpenedAt(Date.now());
      setStep("decide");
    }, DOOR_OPEN_MS);
    const floors = Array.from({ length: RIDE_STEPS }, (_, i) => window.setTimeout(() => setRide(i + 1), (i + 1) * 75));
    return () => {
      for (const f of floors) window.clearTimeout(f);
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [step, idx, sound]);

  const decide = useCallback(
    (board: boolean | null) => {
      // the other button while the last call plays out: slam the doors on it / catch the closing doors
      if (step === "leave" && board !== null && openedAt !== null && !sentRef.current) {
        const prev = decisionsRef.current;
        const again = flipDoors(prev[prev.length - 1], board, Date.now() - openedAt, n.seconds);
        if (!again) return;
        const list = [...prev.slice(0, -1), again];
        decisionsRef.current = list;
        setDecisions(list);
        setLastCall(board);
        sound().play("button");
        if (board) sound().play("door");
        sound().play(board ? "board" : "shut");
        if (!board && sceneRef.current) shakeElement(sceneRef.current, 0.3, 240);
        return;
      }
      if (step !== "decide" || !p || openedAt === null) return;
      const ms = Math.round(Date.now() - openedAt);
      const tools = toolsRef.current | (flashRef.current ? TOOL_FLASH : 0);
      // no press in time (null): the passenger walks in by itself
      const auto = board === null || ms >= n.seconds * 1000;
      const d: Decision = auto ? autoInDecision({ seconds: n.seconds }, tools) : { board, ms, tools };
      const list = [...decisionsRef.current, d];
      decisionsRef.current = list;
      setDecisions(list);
      setLastCall(d.board);
      if (!auto) sound().play("button");
      sound().play(d.board ? "board" : "shut");
      if (d.board === false && sceneRef.current) shakeElement(sceneRef.current, 0.18, 220);
      onProgress({ stage: v.stage, done: list.length });
      setStep("leave");
    },
    [step, p, openedAt, n.seconds, sound, onProgress, v.stage],
  );

  // the passenger at the doors says its line (read through a ref: the view object is new every tick)
  const pRef = useRef(p);
  useEffect(() => {
    pRef.current = p;
  });
  useEffect(() => {
    if (step === "decide" && pRef.current) speakPassenger(pRef.current);
    else if (step === "arrive" || step === "done") stopVoice();
  }, [step, idx]);
  useEffect(() => stopVoice, []);
  const voice = useSyncExternalStore(subscribeVoice, voiceOn, () => true);

  // passenger timer
  const leftMs = (step === "decide" || step === "leave") && openedAt !== null ? Math.max(0, n.seconds * 1000 - (nowMs - openedAt)) : n.seconds * 1000;
  // its own timer, not the 250 ms clock: the time is up exactly as the passenger reaches the threshold
  useEffect(() => {
    if (step !== "decide" || openedAt === null) return;
    const t = window.setTimeout(() => decide(null), Math.max(0, openedAt + n.seconds * 1000 - Date.now()));
    return () => window.clearTimeout(t);
  }, [step, openedAt, n.seconds, decide]);
  const tickRef = useRef(-1);
  const secLeft = Math.ceil(leftMs / 1000);
  useEffect(() => {
    if (step !== "decide" || secLeft > LAST_S || secLeft <= 0 || tickRef.current === idx * 100 + secLeft) return;
    tickRef.current = idx * 100 + secLeft;
    sound().play("tick");
  }, [step, secLeft, idx, sound]);

  // read through a ref: a new callback from the parent must not restart the closing doors
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });
  // after a call: walk in / doors close → next passenger or done
  useEffect(() => {
    if (step !== "leave") return;
    const t = window.setTimeout(() => {
      toolsRef.current = 0;
      setLastCall(null);
      setOpenedAt(null);
      setRide(0);
      if (idx + 1 >= total) {
        setStep("done");
        submitRef.current(decisionsRef.current);
      } else {
        setIdx(idx + 1);
        setStep("arrive");
      }
    }, DOOR_CLOSE_MS);
    return () => window.clearTimeout(t);
    // lastCall: turned around → the doors / the passenger get the full time again
  }, [step, lastCall, idx, total]);

  const toggleFlash = useCallback(() => {
    if (step === "done") return;
    setFlash((f) => !f);
    if (step === "decide") toolsRef.current |= TOOL_FLASH;
    sound().play("flash");
  }, [step, sound]);

  // keyboard: 1/Z ◀▶ open (let in) · 2/X ▶◀ close · F flashlight · L list
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (step === "notice" && (k === "enter" || k === " ")) {
        e.preventDefault();
        setStep("arrive");
      } else if (k === "1" || k === "z") decide(true);
      else if (k === "2" || k === "x") decide(false);
      else if (k === "f") toggleFlash();
      else if (k === "l") setShowList((s) => !s);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, decide, toggleFlash]);

  const pressDoor = useCallback((k: DoorKey) => decide(k === "open"), [decide]);

  const onShot = useCallback((key: string, url: string) => putShot(key, url), []);

  const doorOpen = (step === "decide" || (step === "leave" && lastCall === true)) && !!p;
  const shown = step === "done" || step === "arrive" || step === "notice" ? null : p;
  // 3D: the one just judged stays while the doors close on it (stepping in, or banging on them)
  const autoIn = step === "leave" && decisions.length > 0 && isAutoIn(n, decisions[decisions.length - 1]);
  const lastBoard = decisions.length ? decisions[decisions.length - 1].board : null;
  const figIdx = step === "decide" || step === "leave" ? idx : step === "arrive" ? idx - 1 : step === "done" ? total - 1 : -1;
  const figP = figIdx >= 0 && figIdx < total && (step !== "done" || decisions.length === total) ? n.passengers[figIdx] : null;
  const figMode: FigureMode = step === "decide" ? "walk" : step === "leave" ? (lastCall === true ? "in" : "shut") : lastBoard === true ? "in" : "shut";
  // the passenger after this one loads out of sight (during the notice: the first one)
  const nextIdx = step === "notice" || step === "arrive" ? idx : idx + 1;
  const nextP = step !== "done" && nextIdx < total ? n.passengers[nextIdx] : null;
  const floorAt = (i: number) => (i * 5 + v.night * 3) % FLOOR_LEDS.length;
  const from = idx > 0 ? floorAt(idx - 1) : 0;
  const to = floorAt(idx);
  const riding = step === "arrive" && ride < RIDE_STEPS;
  const floorLed = FLOOR_LEDS[step === "arrive" ? Math.round(from + ((to - from) * ride) / RIDE_STEPS) : to];
  const floorDir: LiftDir = !riding || from === to ? null : to > from ? "up" : "down";
  // the call is still playing out and can be turned around with the other button
  const flippable = step === "leave" && lastCall !== null && !autoIn && leftMs > 0;
  const call = step === "leave" && !autoIn ? decisions[decisions.length - 1] : undefined;
  const doors: DoorControls = {
    lit: step === "leave" && lastCall !== null && !autoIn ? (lastCall ? "open" : "close") : null,
    canOpen: (step === "decide" || (flippable && lastCall === false)) && !!p,
    canClose: (step === "decide" || (flippable && lastCall === true)) && !!p,
    onPress: pressDoor,
  };
  const litFloor = step === "leave" && lastCall === true && p ? p.floor : null;
  const doorStatus =
    step === "decide"
      ? secLeft <= LAST_S
        ? "곧 들어와요! — 괴물이면 지금 닫힘"
        : "걸어오는 중 — 문에 닿으면 그대로 들어와요"
      : step === "leave"
        ? autoIn
          ? "버튼을 안 눌러 손님이 저절로 탔어요…"
          : lastCall
            ? "뛰어 들어와요 — 괴물이면 지금 닫힘!"
            : "문이 닫혀요 — 사람이면 지금 열림!"
        : step === "arrive"
          ? "다음 층으로 이동 중…"
          : step === "done"
            ? "오늘 밤 운행 종료"
            : "운행 대기 중";
  const pct = Math.max(0, Math.min(100, (leftMs / (n.seconds * 1000)) * 100));
  const fastLine = pct >= (1 - FAST_FRAC) * 100;
  const check = p ? listCheck(n, p) : "ok";

  return (
    <div className="flex flex-col gap-2">
      {step === "notice" && <NoticeCard v={v} onStart={() => setStep("arrive")} secLeft={noticeEnd ? Math.ceil((noticeEnd - nowMs) / 1000) : null} />}
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_13.5rem]">
        <div className="flex flex-col gap-1.5">
          <div ref={sceneRef} className="relative overflow-hidden rounded-2xl border border-white/10 bg-black">
            {gfx === "2d" ? (
              <ElevatorScene night={n} p={shown} doorOpen={doorOpen} flash={flash} mirror={false} stepIn={step === "leave" && lastCall === true} floorLabel={floorLed} floorDir={floorDir} doors={doors} event={hallEvent} />
            ) : gfx ? (
              <ElevatorScene3D
                night={n}
                p={figP}
                pKey={figP ? shotKey(v.night, n.passengers, figIdx) : ""}
                next={nextP}
                nextKey={nextP ? shotKey(v.night, n.passengers, nextIdx) : undefined}
                doorOpen={doorOpen}
                flash={flash}
                mode={figMode}
                floorLabel={floorLed}
                floorDir={floorDir}
                litFloor={litFloor}
                doors={doors}
                event={hallEvent}
                onSnapshot={onShot}
                lowDetail={gfx === "low"}
              />
            ) : (
              <div className="w-full bg-black" style={{ aspectRatio: "6 / 5" }} />
            )}
            {/* the dark closing in at the edges; red, pulsing, in a passenger's last LAST_S seconds (same for everyone — no hint) */}
            <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 72% 68% at 50% 46%, transparent 52%, rgba(0,0,0,.55) 82%, rgba(0,0,0,.85) 100%)" }} />
            {step === "decide" && secLeft <= LAST_S && secLeft > 0 && !reduced() && (
              <div key={secLeft} className="he-dread pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 70% 65% at 50% 46%, transparent 45%, rgba(120,0,0,.5) 100%)" }} />
            )}
            {glimpse && (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={glimpse.key} src={monsterImg(glimpse.sign)} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-40 mix-blend-screen" style={{ filter: "grayscale(.6) contrast(1.6)" }} />
            )}
            <style>{`@keyframes he-dread { 0% { opacity: .9 } 100% { opacity: .15 } } .he-dread { animation: he-dread 1s ease-out forwards; } @keyframes he-react { 0% { transform: scale(1.5); opacity: 0 } 18% { transform: scale(1); opacity: 1 } 100% { opacity: .85 } } .he-react { animation: he-react .5s ease-out forwards; }`}</style>
            {shown && step === "decide" && (
              <div className="pointer-events-none absolute inset-x-2 top-2 flex justify-center">
                <p className="max-w-[85%] break-keep rounded-2xl rounded-bl-sm bg-white/95 px-3 py-1.5 text-center text-[13px] font-semibold text-slate-900 shadow-lg">&ldquo;{shown.line}&rdquo;</p>
              </div>
            )}
            <div className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white/85">
              손님 {Math.min(idx + 1, total)}/{total}
            </div>
            {/* my reaction time — how quick, never whether it was right */}
            {call && (
              <div key={call.ms} className="he-react pointer-events-none absolute inset-x-0 top-[16%] flex justify-center">
                <b className="rounded-full bg-black/70 px-3 py-1 text-lg font-black tabular-nums" style={{ color: call.board ? "#6ee7b7" : "#fda4af" }}>
                  {call.board ? "◀▶" : "▶◀"} {(call.ms / 1000).toFixed(2)}초{call.ms <= n.seconds * 1000 * FAST_FRAC ? " ⚡" : ""}
                </b>
              </div>
            )}
            {step === "done" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/60 text-center">
                <span className="text-3xl">🛗</span>
                <b className="text-sm">오늘 밤 근무 끝!</b>
                <span className="text-[11px] text-white/65">다른 사람이 끝나면 정답이 공개돼요…</span>
              </div>
            )}
          </div>
          {/* passenger timer */}
          <div className="relative h-2.5 overflow-hidden rounded-full bg-white/10" aria-label={`남은 시간 ${secLeft}초`}>
            <div className={`h-full rounded-full ${secLeft <= LAST_S ? "bg-rose-500" : fastLine ? "bg-emerald-400" : "bg-amber-400"}`} style={{ width: `${step === "decide" ? pct : step === "arrive" ? 100 : 0}%`, transition: "width 250ms linear" }} />
            <div className="absolute inset-y-0 border-l border-white/60" style={{ left: `${(1 - FAST_FRAC) * 100}%` }} title="이 선 전에 맞히면 ⚡ +1" />
          </div>
          <div className="flex items-center justify-between text-[10.5px] text-white/55">
            <span>⚡ 초록 구간에 맞히면 +{POINTS.fast}</span>
            <span className="tabular-nums">{step === "decide" ? `🚶 문까지 ${secLeft}초` : ""}</span>
          </div>
          {/* tools */}
          <div className="grid grid-cols-3 gap-1.5">
            <button onClick={toggleFlash} disabled={step === "done"} aria-pressed={flash} className={`rounded-xl border px-2 py-2 text-xs font-bold transition disabled:opacity-40 ${flash ? "border-amber-300 bg-amber-300/20 text-amber-100" : "border-white/15 bg-white/5 hover:border-white/35"}`}>
              🔦 손전등 {flash ? "켜짐" : "꺼짐"} <span className="hidden text-white/40 sm:inline">F</span>
            </button>
            <button onClick={() => setShowList((s) => !s)} aria-pressed={showList} className={`rounded-xl border px-2 py-2 text-xs font-bold transition sm:hidden ${showList ? "border-emerald-300 bg-emerald-300/15" : "border-white/15 bg-white/5"}`}>
              📋 명부
            </button>
            <button onClick={() => setShowRules((s) => !s)} aria-pressed={showRules} className="hidden rounded-xl border border-white/15 bg-white/5 px-2 py-2 text-xs font-bold hover:border-white/35 sm:block">
              📕 괴물 도감
            </button>
            <button onClick={() => setVoiceOn(!voice)} aria-pressed={voice} title="손님 목소리·속삭임 (기기 음성 합성)" className={`rounded-xl border px-2 py-2 text-xs font-bold transition ${voice ? "border-violet-300/70 bg-violet-400/15 text-violet-100" : "border-white/15 bg-white/5 text-white/60 hover:border-white/35"}`}>
              🗣 음성 {voice ? "켜짐" : "꺼짐"}
            </button>
          </div>
          {/* the call: the car's own door buttons */}
          <DoorPanel floorLabel={floorLed} dir={floorDir} litFloor={litFloor} doors={doors} status={doorStatus} />
        </div>
        {/* side: list + log */}
        <div className={`${showList ? "flex" : "hidden"} flex-col gap-2 sm:flex`}>
          <ResidentList n={n} highlightFloor={p && step === "decide" ? p.floor : null} />
          <NightLog n={n} night={v.night} decisions={decisions} />
          {p && step === "decide" && check === "nofloor" && <p className="rounded-lg bg-rose-500/15 px-2 py-1 text-[10.5px] text-rose-100">🔢 버튼에 없는 층이에요 (지하 1층~12층)</p>}
        </div>
      </div>
      <button onClick={() => setShowRules((s) => !s)} className="rounded-xl border border-white/10 bg-white/5 py-1.5 text-[11px] text-white/65 sm:hidden">
        📕 괴물 도감 {showRules ? "접기" : "펼치기"}
      </button>
      {showRules && (
        <div className={PANEL}>
          <div className={H}>
            <span>📕 오늘 밤 나올 수 있는 괴물</span>
          </div>
          {nightNotes(n).length > 0 && (
            <ul className="mb-1.5 flex flex-col gap-0.5 text-[11px] text-amber-100/90">
              {nightNotes(n).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
          <RuleSheet n={n} compact fresh={new Set(newSigns(v))} />
          <p className="mt-1.5 break-keep text-[10.5px] text-white/45">{HALL_NOTE}</p>
        </div>
      )}
    </div>
  );
}

function ResidentList({ n, highlightFloor }: { n: Night; highlightFloor: string | null }) {
  return (
    <div className={`${PANEL} p-2`}>
      <div className={H}>
        <span>📋 입주민 명부</span>
        <span className="font-normal text-white/45">{n.roster.length}명</span>
      </div>
      <ul className="grid grid-cols-2 gap-x-1.5 gap-y-0.5 text-[11px] sm:grid-cols-1">
        {n.roster.map((r) => (
          <li key={r.name} className={`flex justify-between gap-1 rounded px-1.5 py-0.5 ${highlightFloor === r.floor ? "bg-emerald-400/15 text-emerald-50" : "bg-black/25 text-white/80"}`}>
            <span className="tabular-nums text-white/55">{floorText(r.floor)}</span>
            <b className="font-semibold">{r.name}</b>
          </li>
        ))}
      </ul>
      {n.visitors && <p className="mt-1 text-[10px] text-white/50">🪪 명부에 없으면 방문증 필수</p>}
    </div>
  );
}

function NightLog({ n, night, decisions }: { n: Night; night: number; decisions: Decision[] }) {
  if (!decisions.length) return null;
  return (
    <div className={`${PANEL} p-2`}>
      <div className={H}>
        <span>🗒 오늘 밤 기록</span>
      </div>
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
        {decisions.map((d, i) => {
          const q = n.passengers[i];
          return (
            <li key={i} className="flex items-center gap-1.5 rounded-lg bg-black/25 px-1 py-0.5 text-[11px]">
              <Shot k={shotKey(night, n.passengers, i)} p={q} size={28} title={q.name} />
              <span className="min-w-0 flex-1 truncate">
                {q.name} <span className="text-white/45">{floorText(q.floor)}</span>
              </span>
              <span title={isAutoIn(n, d) ? "저절로 탐" : d.board ? "태움" : "닫음"}>{isAutoIn(n, d) ? "⌛🚪" : d.board ? "🚪" : "⛔"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ───────────────────────── others / results ─────────────────────────

function RacePanel({ v, me, nameOf, botSeats, progress, elapsedMs }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; botSeats: ReadonlySet<Seat>; progress: Record<Seat, LiveProgress>; elapsedMs: number }) {
  if (v.seatCount < 2) return null;
  const n = v.tonight;
  const total = n.passengers.length;
  // a bot's night arrives at once — pace its counter like an average operator
  const botPace = n.seconds * 500 + DOOR_MS;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🛗 다른 엘리베이터</span>
        <span className="font-normal text-white/55">정답은 밤이 끝나면 공개</span>
      </div>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {Array.from({ length: v.seatCount }, (_, seat) => {
          const x = v.subs[seat];
          const isBot = botSeats.has(seat) && seat !== me;
          let done: number;
          if (isBot && x) done = Math.min(total, Math.max(0, Math.floor((elapsedMs - noticeMs(v)) / botPace)));
          else if (x) done = total;
          else {
            const live = progress[seat];
            done = live && live.stage === v.stage ? live.done : 0;
          }
          const finished = done >= total;
          return (
            <div key={seat} className={`rounded-lg px-2 py-1 text-[11px] ${seat === me ? "bg-rose-400/15" : "bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <SeatDot seat={seat} />
                  <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                </span>
                <span className="shrink-0 tabular-nums text-white/80">{finished ? "✔ 근무 끝" : `🛗 ${done}/${total}`}</span>
              </div>
              <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-rose-400 transition-all" style={{ width: `${(done / total) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function rowSummary(r: ResultRow, total: number): string {
  if (r.auto) return "⌛ 근무 안 함";
  return `${r.correct}/${total} 정답${r.eaten ? ` · 👹${r.eaten}` : ""}${r.perfect ? " · 🛗 완벽" : ""}`;
}

/** The scare: the first monster I let in turns around — its true face, glitching, with its name. */
function JumpScare({ p, shot, onDone }: { p: Passenger; shot?: string; onDone: () => void }) {
  const calm = reduced();
  const info = p.sign ? SIGN_INFO[p.sign] : null;
  useEffect(() => {
    const s = getHorrorElevatorSound();
    s.play("scare");
    const g = window.setTimeout(() => s.play("growl"), 380);
    const vo = window.setTimeout(() => speakScare(p.sign), 520);
    flashScreen("#7f1d1d", 0.55, 260);
    hurtVignette();
    const t = window.setTimeout(onDone, calm ? 1200 : 1800);
    return () => {
      window.clearTimeout(g);
      window.clearTimeout(t);
      window.clearTimeout(vo);
    };
  }, [onDone, calm, p.sign]);
  const size = calm ? 130 : 230;
  // the photo of it at the doors when there is one, else the drawn true face
  const face = () =>
    shot ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={shot} alt="" width={size} height={size} className="rounded-full object-cover" style={{ width: size, height: size, filter: "contrast(1.25) saturate(1.2)" }} />
    ) : (
      <MonsterFace p={p} size={size} />
    );
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/90" aria-live="assertive">
      <div className="relative" style={{ width: size, height: size }}>
        <div className={calm ? "opacity-90" : "he-scare-zoom"}>
          {face()}
        </div>
        {!calm && (
          <>
            <div className="he-glitch-a absolute inset-0" style={{ clipPath: "inset(24% 0 56% 0)" }}>
              {face()}
            </div>
            <div className="he-glitch-b absolute inset-0" style={{ clipPath: "inset(63% 0 17% 0)" }}>
              {face()}
            </div>
            <div className="he-static absolute inset-0 rounded-full" />
          </>
        )}
      </div>
      <b className="text-center text-lg text-rose-300 drop-shadow">{info ? `${info.monster}${wasJosa(info.monster)}…!` : "괴물을 태웠다…!"}</b>
      {info && <span className="max-w-[80%] break-keep text-center text-[11px] text-white/60">{info.lore}</span>}
      <style>{`
@keyframes he-scare { 0% { transform: scale(.35) } 10% { transform: scale(1.28) rotate(-3deg) } 20% { transform: scale(1.04) rotate(2deg) } 30% { transform: scale(1.14) rotate(-1deg) } 100% { transform: scale(1.1) } }
.he-scare-zoom { animation: he-scare 1.3s ease-out forwards; }
@keyframes he-gl-a { 0%, 100% { transform: translateX(0); opacity: 0 } 8% { transform: translateX(-14px); opacity: 1 } 16% { transform: translateX(9px) } 24% { transform: translateX(-4px); opacity: .8 } 40% { opacity: 0 } 62% { transform: translateX(12px); opacity: 1 } 70% { opacity: 0 } }
@keyframes he-gl-b { 0%, 100% { transform: translateX(0); opacity: 0 } 12% { transform: translateX(16px); opacity: 1 } 20% { transform: translateX(-10px) } 30% { opacity: 0 } 54% { transform: translateX(-12px); opacity: 1 } 60% { opacity: 0 } }
.he-glitch-a { animation: he-gl-a .9s steps(1, end) infinite; filter: drop-shadow(4px 0 0 rgba(255,0,60,.75)); }
.he-glitch-b { animation: he-gl-b 1.1s steps(1, end) infinite; filter: drop-shadow(-4px 0 0 rgba(0,220,255,.7)); }
@keyframes he-static { 0%, 100% { opacity: .18 } 50% { opacity: .32 } }
.he-static { background: repeating-linear-gradient(0deg, rgba(255,255,255,.14) 0 1px, transparent 1px 3px); animation: he-static .12s steps(2, end) infinite; mix-blend-mode: screen; }
`}</style>
    </div>
  );
}

function NightReveal({ res, me, nameOf, deadlineMs, nowMs }: { res: NightResult; me: Seat; nameOf: (s: Seat) => string; deadlineMs: number | null; nowMs: number }) {
  const mine = res.rows[me];
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const firstEaten = mine ? res.passengers.find((_, i) => mine.outcomes[i] === "eaten") : undefined;
  const [scare, setScare] = useState<Passenger | null>(firstEaten ?? null);
  const boxRef = useRef<HTMLDivElement>(null);
  const endScare = useCallback(() => setScare(null), []);
  const scareShot = useShot(scare ? shotKey(res.night, res.passengers, res.passengers.indexOf(scare)) : "");
  useEffect(() => {
    if (scare && boxRef.current) shakeElement(boxRef.current, 0.8, 500);
  }, [scare]);
  // once the scare is over (or there was none): the monsters I shut out bang on the door
  const bangedRef = useRef(false);
  useEffect(() => {
    if (scare || bangedRef.current) return;
    bangedRef.current = true;
    if (mine?.outcomes.includes("stopped")) getHorrorElevatorSound().play("bang");
  }, [scare, mine]);
  const others = res.rows.filter((r) => r.seat !== me);
  // met the hidden one tonight → its 📕 card unlocks on this device
  const metHidden = res.passengers.some((p) => p.sign === HIDDEN_SIGN);
  useEffect(() => {
    if (metHidden) markHiddenSeen();
  }, [metHidden]);
  return (
    <div ref={boxRef} className={`${PANEL} relative overflow-hidden border-rose-300/40`}>
      {scare && <JumpScare p={scare} shot={scareShot} onDone={endScare} />}
      <div className={H}>
        <span>
          🌅 {res.night}번째 밤 결과 — {res.title}
        </span>
        {secLeft !== null && <span className="font-normal text-white/60">다음 밤 {secLeft}초 뒤</span>}
      </div>
      {mine && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1 rounded-xl bg-black/30 px-2.5 py-1.5 text-sm">
          <b>
            {mine.auto ? "⌛ 근무를 안 했어요" : mine.eaten ? `👹 괴물 ${mine.eaten}명을 태웠어요` : mine.perfect ? "🛗 완벽한 근무!" : "🙂 괴물은 한 명도 안 탔어요"}
          </b>
          <span className="tabular-nums text-white/80">
            {mine.correct}/{res.passengers.length} 정답 · {"⭐".repeat(mine.stars) || "—"} · <b>{mine.points >= 0 ? "+" : ""}{mine.points}점</b>
          </span>
        </div>
      )}
      <ul className="flex flex-col gap-1">
        {res.passengers.map((p, i) => {
          const o = mine?.outcomes[i];
          const info = p.sign ? SIGN_INFO[p.sign] : null;
          return (
            <li key={i} className={`flex items-center gap-2 rounded-lg px-1.5 py-1 text-[11.5px] ${o === "eaten" ? "bg-rose-600/25" : o && isRight(o) ? "bg-emerald-500/10" : "bg-black/25"}`}>
              <Shot k={shotKey(res.night, res.passengers, i)} p={p} trueForm={p.monster} size={40} title={p.name} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-1.5">
                  <b>{p.name}</b>
                  <span className="text-white/50">{floorText(p.floor)}</span>
                  <span className={p.monster ? "font-bold text-rose-300" : "font-bold text-emerald-300"}>{p.monster ? "👹 괴물" : p.badge ? "🙂 사람 (방문객)" : "🙂 사람"}</span>
                  {p.sign === HIDDEN_SIGN && <b className="animate-pulse rounded bg-rose-600 px-1 text-[10px] text-white">🕳 히든 · 도감에 없던 괴물!</b>}
                </div>
                {info && (
                  <div className="text-white/70">
                    {info.icon} <b className="text-rose-200">{info.monster}</b> · {info.name} — {p.sign === "twin" ? `${p.twinOf + 1}번째 손님 ${res.passengers[p.twinOf]?.name}을 흉내 냈어요` : info.how}
                  </div>
                )}
                {info && <div className="text-[10.5px] italic text-white/40">{info.lore}</div>}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-0.5">
                {o && (
                  <span className={`rounded-md px-1.5 py-0.5 font-bold ${isRight(o) ? "bg-emerald-500/25 text-emerald-100" : o === "eaten" ? "bg-rose-600/50" : "bg-white/10 text-white/75"}`}>
                    {OUTCOME_ICON[o]} {OUTCOME_TEXT[o]}
                  </span>
                )}
                {others.length > 0 && (
                  <span className="flex gap-0.5" aria-label="다른 사람의 판단">
                    {others.map((r) => {
                      const ro = r.outcomes[i];
                      return (
                        <span key={r.seat} className="inline-flex items-center rounded-full bg-black/40 pr-1 text-[10px]" title={`${nameOf(r.seat)}: ${OUTCOME_TEXT[ro]}`}>
                          <SeatDot seat={r.seat} />
                          {isRight(ro) ? "✓" : ro === "missed" || ro === "left" ? "⌛" : "✗"}
                        </span>
                      );
                    })}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {res.rows.length > 1 && (
        <div className="mt-2 flex flex-col gap-1">
          {[...res.rows]
            .sort((a, b) => b.points - a.points || a.seat - b.seat)
            .map((r) => (
              <div key={r.seat} className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs ${r.seat === me ? "bg-rose-400/15" : "bg-black/25"}`}>
                <span className="flex items-center gap-1 font-bold">
                  <SeatDot seat={r.seat} /> {nameOf(r.seat)}
                </span>
                <span className="flex items-center gap-2 tabular-nums">
                  <span className="text-white/75">{rowSummary(r, res.passengers.length)}</span>
                  <b className="rounded-md bg-white/10 px-1.5">
                    {r.points >= 0 ? "+" : ""}
                    {r.points}
                  </b>
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

function ScorePanel({ v, me, nameOf }: { v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  if (v.seatCount < 2) return null;
  const ranks = computeRankings(v);
  return (
    <div className={PANEL}>
      <div className={H}>🏆 점수</div>
      <div className="flex flex-wrap gap-1.5">
        {ranks.map((r) => (
          <span key={r.seat} className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${r.seat === me ? "bg-rose-400/20" : "bg-black/25"}`}>
            <SeatDot seat={r.seat} />
            <span className="max-w-[6rem] truncate"><SeatName>{nameOf(r.seat)}</SeatName></span>
            <b className="tabular-nums">{r.score}점</b>
            <span className="text-white/60">⭐{v.stars[r.seat]}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  const maxStars = v.options.nights * 3;
  const allPassengers = v.history.reduce((t, h) => t + h.passengers.length, 0);
  return (
    <div className={`${PANEL} border-rose-300/40`}>
      <div className={H}>🏆 최종 결과 — {v.seatCount > 1 ? "가장 믿음직한 관리인" : "혼자 근무"}</div>
      <div className="flex flex-col gap-1">
        {ranks.map((r) => {
          const eaten = v.history.reduce((t, h) => t + h.rows[r.seat].eaten, 0);
          return (
            <div key={r.seat} className={`rounded-lg px-2 py-1.5 ${r.seat === me ? "bg-rose-400/15" : "bg-black/25"}`}>
              <div className="flex items-center justify-between text-sm font-bold">
                <span className="flex items-center gap-1">
                  {v.seatCount > 1 ? (r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`) : "🛗"} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
                </span>
                <span className="tabular-nums">
                  {r.score}점 · ⭐ {v.stars[r.seat]}/{maxStars}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-white/70">
                <span className="rounded bg-white/5 px-1">
                  정답 {v.correct[r.seat]}/{allPassengers}
                </span>
                <span className="rounded bg-white/5 px-1">👹 태운 괴물 {eaten}</span>
                {v.history.map((h) => (
                  <span key={h.night} className="rounded bg-white/5 px-1">
                    {h.night}밤 {h.rows[r.seat].correct}/{h.passengers.length}
                    {h.rows[r.seat].perfect ? "🛗" : ""}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {v.seatCount === 1 && (
        <p className="mt-1.5 text-center text-[11px] text-white/60">
          ⭐ = 60% 이상 정답 · 괴물 0명 · 완벽한 밤. {v.stars[me] >= maxStars - 2 ? "베테랑 관리인이네요!" : "징후표를 다시 보고 도전해 보세요."}
        </p>
      )}
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-rose-600 py-2.5 text-sm font-bold text-white hover:bg-rose-500">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-rose-300/40 bg-rose-500/10 p-2.5 text-[12px] text-rose-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🛗 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          문이 열리면 복도 끝에서 손님이 걸어와요. <b>사람이면 ◀▶ 열림, 괴물이면 ▶◀ 닫힘</b> 버튼을 눌러요(벽의 버튼도 눌려요). 잘못 눌렀다면 <b>{DOOR_CLOSE_MS / 1000}초 안에 반대 버튼</b> — 들어오던 괴물을 코앞에서 막거나, 닫히던 문을 다시 열어요. <b>아무것도 안 누르면 그대로 들어와요 — 괴물도요!</b>
        </li>
        <li>복도에서 벌어지는 일은 손님과 상관없어요 — 걸어오는 손님만 보세요.</li>
        <li>귀신·괴물은 생김새부터 달라요(📕 괴물 도감). 하지만 복도 끝은 멀고 어둡고, 괴물은 막판에 달려들어요 — 빨리 알아볼수록 ⚡. 불이 나간 밤엔 🔦 손전등을 켜세요.</li>
        <li>
          정답 +{POINTS.right} (⚡ 빨리 +{POINTS.fast}) · 사람 돌려보냄 {POINTS.turned} · 괴물 태움 {POINTS.eaten}. 누가 괴물이었는지는 <b>밤이 끝나야</b> 알 수 있어요.
        </li>
      </ul>
    </div>
  );
}

// ───────────────────────── root ─────────────────────────

export default function HorrorElevatorBoard({ state: v, viewerSeat: me, names, botSeats, deadlineMs, roundStartMs, nowMs, progress, onAction, onProgress, onGameEnd, onRulebook }: HorrorElevatorBoardProps) {
  const sound = getHorrorElevatorSound;
  useSoundCues(v, sound, elevatorSoundCuesFor(me));
  useSuiteBgm(sound, v.phase !== "ended", elevatorIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const myPending = pendingSeats(v).includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const elapsedMs = roundStartMs ? nowMs - roundStartMs : 0;
  const res = lastResult(v);
  const nightLen = useMemo(() => noticeMs(v) + v.tonight.passengers.length * passengerSlotMs(v.tonight), [v]);

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1e1a20] via-[#121115] to-[#09080a] p-2 text-white sm:p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🛗</span>
          공포의 엘리베이터
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-rose-100">
            {Math.min(v.night, v.options.nights)}/{v.options.nights}번째 밤
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase === "shift" && myPending && secLeft * 1000 < nightLen / 3 && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 10 ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`} title="이 밤이 끝나기까지">
              🌙 {secLeft}s
            </span>
          )}
          <SuiteSoundHud suite={sound} icon="🛗" label="Night Shift" preview="ding" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {v.night === 1 && v.phase === "shift" && <CoachCard />}

      {v.phase === "shift" && <ShiftPane key={v.stage} v={v} me={me} deadlineMs={deadlineMs} nowMs={nowMs} onAction={onAction} onProgress={onProgress} />}
      {v.phase === "shift" && <RacePanel v={v} me={me} nameOf={nameOf} botSeats={botSeats} progress={progress} elapsedMs={elapsedMs} />}
      {v.phase === "ended" && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}
      {(v.phase === "reveal" || v.phase === "ended") && res && <NightReveal key={res.night} res={res} me={me} nameOf={nameOf} deadlineMs={v.phase === "reveal" ? deadlineMs : null} nowMs={nowMs} />}

      <ScorePanel v={v} me={me} nameOf={nameOf} />
    </div>
  );
}
