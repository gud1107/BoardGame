"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { haptic, impact } from "@/games/shared/impact";
import { noteActiveTier, useDetailPref, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { Angler, hands, leanOf, setHands, type AnglerEvent, type LiveFight, type Mode } from "./angler";
import CatchCard from "./CatchCard";
import { BAITS, BAIT_IDS, cm, NET_SIZE, pointsOf, SEAT_COLORS, SEAT_SYMBOLS, SPECIES, WOLCHEOK_MM, ZONE_INFO, type BaitId, type Zone } from "./data";
import { canFlash, computeRankings, DAWN_AT, FLASH_DELAY_MS, isDawn, isSolo, lordOut, netOf, nightClock, schoolsAt, schoolUnder, totalOf, zoneAt, type Catch, type EngineAction, type FishingState, type LogEntry, type Seat } from "./engine";
import { SAFE_HIGH, SAFE_LOW } from "./fight";
import FishArt from "./FishArt";
import { fishingCues, getFishingSound } from "./fishingSound";
import RulebookModal from "./RulebookModal";
import Stage2D from "./Stage2D";

const Loading3D = () => <div className="flex h-full items-center justify-center bg-[#07111f] text-xs text-teal-100/70">🌙 저수지로 가는 중…</div>;
const LakeScene = dynamic(() => import("./three/LakeScene"), { ssr: false, loading: Loading3D });

const PANEL = "rounded-2xl border border-white/10 bg-white/[0.04] p-3 light:border-slate-200 light:bg-white light:shadow-sm";
const PRIMARY = "rounded-xl bg-teal-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-500 disabled:opacity-40";
const CHIP = "rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white/70 light:border-slate-300 light:text-slate-600";

interface Props {
  state: FishingState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  connectedSeats: Set<Seat>;
  botSeats: Set<Seat>;
  /** The match clock (negative during the opening countdown). */
  clock: () => number;
  live: MutableRefObject<Record<Seat, LiveFight | null>>;
  /** My own fight, ~6 times a second, for the others' screens. */
  onLive: (v: LiveFight) => void;
  onAction: (a: EngineAction) => void;
  onGameEnd: () => void;
}

function webglOk(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** 「지금!」 on the button until this device has hooked this many fish. */
const HELP_HOOKS = 4;
const HELP_KEY = "bg.fishing.hooks.v1";
function readHooks(): number {
  try {
    return Number(window.localStorage.getItem(HELP_KEY)) || 0;
  } catch {
    return HELP_HOOKS;
  }
}
function saveHooks(n: number) {
  try {
    window.localStorage.setItem(HELP_KEY, String(n));
  } catch {
    /* private mode: the helper just stays on */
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

function HoldButton({ side, lit, children }: { side: "left" | "right"; lit: boolean; children: ReactNode }) {
  const off = () => setHands({ [side]: false });
  return (
    <button
      type="button"
      aria-label={side === "left" ? "대를 왼쪽으로" : "대를 오른쪽으로"}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setHands({ [side]: true });
      }}
      onPointerUp={off}
      onPointerCancel={off}
      onContextMenu={(e) => e.preventDefault()}
      className={`h-16 w-16 touch-none rounded-2xl border-2 text-2xl font-black text-white select-none active:scale-95 ${lit ? "animate-pulse border-amber-200 bg-amber-500 ring-4 ring-amber-300/60" : "border-white/35 bg-black/55"}`}
    >
      {children}
    </button>
  );
}

interface Toast {
  key: number;
  text: string;
  tone: "good" | "bad" | "info" | "gold";
}
interface FightHud {
  cue: string;
  tone: "reel" | "loose" | "lean";
  /** Which pad to press: 1 right, −1 left. */
  want: -1 | 0 | 1;
}
const NO_FIGHT: FightHud = { cue: "", tone: "reel", want: 0 };

export default function FishingBoard({ state, viewerSeat, names, connectedSeats, botSeats, clock, live, onLive, onAction, onGameEnd }: Props) {
  const [canWebgl] = useState(webglOk);
  const [angler] = useState(() => new Angler());
  const [mode, setMode] = useState<Mode>("watch");
  const [bait, setBait] = useState<BaitId>("worm");
  const [bite, setBite] = useState(false);
  const [fight, setFight] = useState<FightHud>(NO_FIGHT);
  const [spot, setSpot] = useState<Zone | "school" | "lord" | null>(null);
  const [second, setSecond] = useState(() => Math.floor(clock() / 1000));
  const [hooks, setHooks] = useState(readHooks);
  const [rules, setRules] = useState(false);
  const [flashOpen, setFlashOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [card, setCard] = useState<{ id: number; fish: Catch; kept: boolean } | null>(null);
  const toastSeq = useRef(0);
  const openTier = useOpeningTier();
  const pref = useDetailPref();
  const tier = noteActiveTier(pref === "auto" ? openTier : pref);

  const solo = isSolo(state);
  const ended = state.phase === "ended";
  const now = second * 1000;
  const dawn = isDawn(state, now);
  const left = Math.max(0, Math.ceil((state.length - now) / 1000));
  const seated = viewerSeat >= 0;

  useSuiteBgm(getFishingSound, !ended, dawn ? 1 : 0);
  const classify = useMemo(() => fishingCues(viewerSeat), [viewerSeat]);
  useSoundCues(state, getFishingSound, classify);

  const showToast = useCallback((text: string, tone: Toast["tone"]) => {
    toastSeq.current += 1;
    setToast({ key: toastSeq.current, text, tone });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast((t) => (t?.key === toast.key ? null : t)), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    if (!card) return;
    const id = window.setTimeout(() => setCard((c) => (c?.id === card.id ? null : c)), 2900);
    return () => window.clearTimeout(id);
  }, [card]);

  /* ── what the engine wrote down ── */
  const logSeen = useRef({ seed: state.seed, next: state.nextLog });
  useEffect(() => {
    if (logSeen.current.seed !== state.seed) logSeen.current = { seed: state.seed, next: 1 };
    const from = logSeen.current.next;
    logSeen.current.next = state.nextLog;
    const who = (s: Seat) => `${names[s] ?? `${s + 1}번`}님`;
    const hidden = isDawn(state, clock()) && state.phase === "night";
    const tell = (e: LogEntry) => {
      const mine = e.seat === viewerSeat;
      const sp = e.species ? SPECIES[e.species] : null;
      switch (e.kind) {
        case "land":
          if (e.species === "lord") {
            impact("smash", { power: 0.8, dealt: mine, camera: true, silent: true });
            showToast(mine ? "🐉 저수지의 주인을 낚았다!!" : `🐉 ${who(e.seat)}이 저수지의 주인을 낚았어요!`, "gold");
          } else if (!mine) showToast(hidden ? `🌫️ ${who(e.seat)}이 뭔가 낚았어요…` : e.species === "boot" ? `🥾 ${who(e.seat)}이 장화를 낚았어요` : `${sp?.emoji} ${who(e.seat)} ${sp?.name} ${cm(e.mm ?? 0)}cm`, "info");
          if (mine && e.species !== "lord") setToast(null);
          if (mine) setCard({ id: e.id, fish: { species: e.species!, mm: e.mm ?? 0, t: e.t }, kept: !!e.kept });
          break;
        case "snap":
          if (mine) showToast(`💥 줄이 끊어졌어요… ${sp?.name} ${cm(e.mm ?? 0)}cm였는데!`, "bad");
          break;
        case "slip":
          if (mine) showToast(`🪝 바늘이 빠졌어요… ${sp?.name} ${cm(e.mm ?? 0)}cm였는데!`, "bad");
          break;
        case "early":
          if (mine) showToast("😣 너무 빨랐어요 — 크게 움직일 때까지 참아요", "bad");
          break;
        case "blank":
          if (mine) showToast("🫧 허공을 챘어요", "info");
          break;
        case "flash":
          showToast(e.target === viewerSeat ? `🔦 눈부셔! ${who(e.seat)}이 불을 비춰서 고기가 놀랐어요` : `🔦 ${mine ? "내가" : who(e.seat)} ${who(e.target ?? 0)}의 찌를 비췄어요`, e.target === viewerSeat ? "bad" : "info");
          break;
        case "lordBack":
          showToast("🐉 주인이 지친 채 달아났어요 — 곧 다른 곳에 떠올라요!", "gold");
          break;
        case "lordGone":
          showToast("🐉 주인이 깊은 곳으로 돌아갔어요", "info");
          break;
      }
    };
    state.log.filter((e) => e.id >= from).forEach(tell);
  }, [state, names, viewerSeat, clock, showToast]);

  /* ── the frame loop: my hands, the gauges, the clock ── */
  const barRef = useRef<HTMLDivElement>(null);
  const distRef = useRef<HTMLSpanElement>(null);
  const tireRef = useRef<HTMLDivElement>(null);
  const powerRef = useRef<HTMLDivElement>(null);
  const latest = useRef({ state, viewerSeat, onAction, onLive });
  useEffect(() => {
    latest.current = { state, viewerSeat, onAction, onLive };
  });
  useEffect(() => {
    angler.setBait(bait);
  }, [angler, bait]);
  useEffect(() => {
    angler.reset();
  }, [angler, state.seed, viewerSeat]);

  useEffect(() => {
    const sound = getFishingSound();
    const shown = { mode: "watch" as Mode, bite: false, pose: "calm", cue: "", spot: "", sec: NaN, t: clock(), tick: 0, live: 0 };
    let last = performance.now();
    let raf = 0;
    const emit = (e: AnglerEvent) => {
      switch (e.kind) {
        case "cast":
          sound.play("cast", e.power);
          break;
        case "splash":
          sound.play("plop");
          break;
        case "strike":
          sound.play(e.call === "hook" ? (e.perfect ? "perfect" : "hook") : e.call);
          haptic(e.call === "hook" ? 35 : 12);
          if (e.perfect) showToast("⚡ 정확한 챔질! 고기가 휘청해요", "gold");
          break;
        case "hooked":
          impact("thump", { power: 0.35, dealt: true, camera: true, silent: true });
          setHooks((n) => {
            saveHooks(n + 1);
            return n + 1;
          });
          break;
        case "mood":
          if (angler.fight?.mood === "jump") {
            sound.play("jump");
            haptic([20, 30, 20]);
          }
          break;
        case "dash":
          sound.play("dash");
          showToast("😤 뜰채를 보더니 마지막으로 달아나요!", "bad");
          break;
        case "end":
          if (e.outcome !== "land") {
            sound.play(e.outcome);
            haptic([40, 40, 40]);
          }
          break;
      }
    };
    const loop = () => {
      raf = window.requestAnimationFrame(loop);
      const at = performance.now();
      const dt = (at - last) / 1000;
      last = at;
      const { state: s, viewerSeat: seat, onAction: act, onLive: tell } = latest.current;
      const t = clock();
      angler.step(s, seat, t, dt, act, emit);
      const m = angler.mode;
      if (m !== shown.mode) {
        shown.mode = m;
        setMode(m);
      }
      const sec = Math.floor(t / 1000);
      if (sec !== shown.sec) {
        shown.sec = sec;
        setSecond(sec);
        const rest = Math.ceil((s.length - t) / 1000);
        if (s.phase === "night" && ((rest <= 5 && rest > 0) || (t < 0 && t > -3200))) sound.play("tick");
      }
      // things that happen by the clock alone
      if (s.phase === "night") {
        const passed = (x: number) => shown.t < x && t >= x && t - x < 1500;
        if (passed(0)) sound.play("start");
        if (passed(s.length * DAWN_AT)) {
          sound.play("dawn");
          showToast(s.playerCount > 1 ? "🌫️ 새벽 안개! 큰 고기가 움직이고, 남의 점수가 가려져요" : "🌫️ 새벽 입질 — 큰 고기가 움직여요", "gold");
        }
        if (!s.lord.gone && passed(s.lord.from)) {
          if (s.lord.tries === 0) sound.play("lordIn");
          showToast("🐉 저수지의 주인이 떠올랐어요! 금빛 물결로 던져요", "gold");
        }
        if (s.schools.some((o) => passed(o.from))) sound.play("school");
        if (passed(s.length)) {
          sound.play("over");
          showToast(m === "fight" ? "⏰ 날이 샜어요 — 걸린 고기는 끝까지!" : "⏰ 날이 샜어요", "gold");
        }
      }
      shown.t = t;

      // my float
      const pose = m === "wait" ? angler.pose.phase : "calm";
      if (pose !== shown.pose) {
        shown.pose = pose;
        const l = s.lines[seat];
        const cur = l?.phase === "wait" ? l.bites.find((b) => t - l.at >= b.at && t - l.at <= b.at + b.window + 200) : null;
        if (pose === "lead") sound.play("nibble");
        if (pose === "take") {
          const small = cur?.species === "minnow";
          sound.play(small ? "nibble" : "take");
          haptic(small ? 8 : 30);
        }
        const real = pose === "take" && cur?.species !== "minnow";
        if (real !== shown.bite) {
          shown.bite = real;
          setBite(real);
        }
      }

      // where the marker is
      const aiming = m === "idle" || m === "charge";
      const tg = aiming && angler.target ? angler.target : null;
      const place = !tg ? null : lordOut(s, t) && Math.hypot(tg.x - s.lord.x, tg.z - s.lord.z) <= 3 ? "lord" : schoolUnder(s, tg, t) ? "school" : zoneAt(s, tg);
      if ((place ?? "") !== shown.spot) {
        shown.spot = place ?? "";
        setSpot(place);
      }
      if (powerRef.current) powerRef.current.style.height = `${m === "charge" ? Math.round(angler.power * 100) : 0}%`;

      // the fight
      const f = m === "fight" ? angler.fight : null;
      if (f) {
        if (barRef.current) {
          barRef.current.style.left = `${Math.min(100, f.tension * 88)}%`;
          barRef.current.style.backgroundColor = f.tension >= 0.96 ? "#fb4d6d" : "#ffffff";
        }
        if (distRef.current) distRef.current.textContent = `${Math.max(0, f.dist - 1.7).toFixed(1)}m`;
        if (tireRef.current) tireRef.current.style.width = `${Math.round(f.stamina * 100)}%`;
        const running = f.mood === "run";
        const want = running && f.leanCall(leanOf()) !== 1 && f.fish.species !== "boot" ? (-f.dir as -1 | 1) : 0;
        const hud: FightHud =
          f.mood === "jump"
            ? { cue: "💦 바늘털이! 손을 떼요", tone: "loose", want: 0 }
            : f.tension > 0.92
              ? { cue: "🔥 줄이 터져요! 손을 떼요", tone: "loose", want }
              : f.loose > 0.35
                ? { cue: "🪝 너무 느슨해요! 감아요", tone: "reel", want }
                : want !== 0
                  ? { cue: want > 0 ? "◀ 왼쪽으로 달려요 — 대를 오른쪽 ▶" : "오른쪽으로 달려요 ▶ — ◀ 대를 왼쪽", tone: "lean", want }
                  : running
                    ? { cue: "👍 좋아요, 버텨요", tone: "lean", want: 0 }
                    : { cue: "🌀 지금 감아요!", tone: "reel", want: 0 };
        const key = `${hud.cue}${hud.want}`;
        if (key !== shown.cue) {
          shown.cue = key;
          setFight(hud);
        }
        if (at - shown.tick > (f.tension > 0.92 ? 120 : 95 + f.tension * 60)) {
          shown.tick = at;
          if (f.tension > 0.92) sound.play("creak");
          else if (hands.main) sound.play("reel", f.tension);
          else if (running && f.pull > 0.3) sound.play("drag");
        }
        if (at - shown.live > 160 && !f.outcome) {
          shown.live = at;
          tell({ cast: s.casts[seat], d: f.dist, side: f.side, tension: f.tension, jump: f.mood === "jump", at });
        }
      } else if (shown.cue) {
        shown.cue = "";
        setFight(NO_FIGHT);
      }
    };
    raf = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(raf);
      setHands({ left: false, right: false, main: false });
    };
  }, [angler, clock, showToast]);

  /* ── keyboard ── */
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const key = (e: KeyboardEvent, on: boolean) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") setHands({ left: on });
      else if (e.code === "ArrowRight" || e.code === "KeyD") setHands({ right: on });
      else if (e.code === "Space") setHands({ main: on });
      else return false;
      return true;
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || !seated || ended || rules) return;
      const n = ["Digit1", "Digit2", "Digit3"].indexOf(e.code);
      if (n >= 0) setBait(BAIT_IDS[n]);
      else if (e.repeat && ["Space", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      else if (!e.repeat && key(e, true)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      key(e, false);
    };
    const blur = () => setHands({ left: false, right: false, main: false });
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      blur();
    };
  }, [seated, ended, rules]);

  /* ── texts ── */
  const helping = hooks < HELP_HOOKS;
  const fishing = mode === "wait" || mode === "bare" || mode === "struck";
  const aiming = mode === "idle" || mode === "charge";
  const main =
    mode === "fight"
      ? { label: "🌀 감기", sub: "누르고 있기", cls: "border-teal-200 bg-teal-600" }
      : mode === "wait"
        ? helping && bite
          ? { label: "❗ 지금!", sub: "챔질", cls: "border-amber-200 bg-amber-500 scale-110 ring-4 ring-amber-200" }
          : { label: "❗ 챔질", sub: "거두기", cls: "border-rose-200 bg-rose-600" }
        : mode === "bare"
          ? { label: "🪝 거두기", sub: "빈 바늘", cls: "border-white/60 bg-slate-600" }
          : aiming
            ? { label: "🎣 던지기", sub: mode === "charge" ? "떼면 휙!" : "누르고 있기", cls: "border-teal-200 bg-teal-600" }
            : { label: "🌙", sub: "", cls: "border-white/15 bg-black/50" };
  const myNet = seated ? netOf(state.caught[viewerSeat]) : [];
  const targets = seated && !solo && state.flashes[viewerSeat] > 0 ? Array.from({ length: state.playerCount }, (_, i) => i).filter((i) => i !== viewerSeat) : [];
  const hint =
    now < 0
      ? "🌙 곧 시작해요 — 미끼를 고르고 ◀ ▶로 방향을 잡아 두세요"
      : aiming
        ? "🫧 거품이 고기떼예요. ◀ ▶(← →)로 방향을 잡고 🎣(Space)를 눌러 거리를 맞춘 뒤 떼요"
        : mode === "bare"
          ? "🪝 찌가 떠올랐어요 — 미끼가 떼였으니 거두고 다시 던져요"
          : fishing
            ? "🔴 작은 까딱임은 참고, 찌가 크게 솟거나 잠길 때 ❗챔질(Space)!"
            : mode === "fight"
              ? "💪 초록 칸을 지켜요. 달리는 반대쪽으로 대를 눕히고, 빨강이면 손을 떼요"
              : mode === "over"
                ? "⏰ 날이 샜어요 — 남은 사람을 기다려요"
                : "👀 구경 중";
  const order = computeRankings(state);
  const masked = dawn && !ended && !solo;
  const spotInfo = spot === "lord" ? "🐉 저수지의 주인!" : spot === "school" ? "🫧 고기떼" : spot ? `${ZONE_INFO[spot].emoji} ${ZONE_INFO[spot].name} · ${ZONE_INFO[spot].note}` : "";
  const stage = { state, viewer: viewerSeat, names, angler, clock, live };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white/80 light:bg-slate-100 light:text-slate-700">
          {dawn ? "🌫️" : "🌙"} {nightClock(state, now)}
        </span>
        <span className={`rounded-full px-3 py-1 text-xs font-bold tabular-nums ${left <= 20 && !ended ? "bg-rose-500/20 text-rose-200 light:text-rose-700" : "bg-white/10 text-white/80 light:bg-slate-100 light:text-slate-700"}`}>
          ⏳ {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
        </span>
        {!ended && schoolsAt(state, now).length > 0 && <span className="hidden rounded-full bg-teal-500/15 px-3 py-1 text-xs font-bold text-teal-100 sm:inline light:text-teal-700">🫧 고기떼 {schoolsAt(state, now).length}곳</span>}
        <span className="ml-auto flex items-center gap-1.5">
          <SuiteSoundHud suite={getFishingSound} icon="🎣" label="Lantern on the Water" preview="take" />
          <button data-bar-dup="rules" type="button" onClick={() => setRules(true)} className={CHIP}>
            📖 룰북
          </button>
        </span>
      </div>

      <div className="relative h-[66vh] max-h-[760px] min-h-[min(400px,84svh)] overflow-hidden rounded-2xl border border-white/10 select-none light:border-slate-300">
        {canWebgl ? <LakeScene key={tier} {...stage} high={tier === "high"} /> : <Stage2D {...stage} />}

        {/* 내 살림망 */}
        {seated && (
          <div className="pointer-events-none absolute top-2 left-2 z-10 rounded-2xl bg-black/60 px-2.5 py-1.5 text-white">
            <p className="text-xs font-black tabular-nums">🧺 {cm(totalOf(state, viewerSeat))}점</p>
            <div className="mt-1 flex gap-1">
              {Array.from({ length: NET_SIZE }, (_, i) => {
                const c = myNet[i];
                return (
                  <span key={i} className={`flex h-9 w-14 flex-col items-center justify-center rounded-lg border ${c ? "border-white/25 bg-white/10" : "border-dashed border-white/20"}`}>
                    {c && <FishArt species={c.species} className="h-5 w-11" />}
                    <span className="text-[10px] leading-3 font-bold tabular-nums">{c ? cm(pointsOf(c.species, c.mm)) : ""}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {now < 0 && !ended && (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 text-white">
            <span className="text-7xl font-black drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">{Math.max(1, -second)}</span>
            <span className="rounded-full bg-black/60 px-3 py-1 text-xs font-bold">좋은 {NET_SIZE}마리의 점수로 겨뤄요</span>
          </div>
        )}

        {/* 손전등 */}
        {targets.length > 0 && !ended && now >= 0 && left > 0 && (
          <div className="absolute top-2 right-2 z-20 flex flex-col items-end gap-1.5">
            <button type="button" aria-expanded={flashOpen} onClick={() => setFlashOpen((v) => !v)} className="h-11 rounded-full border border-white/35 bg-black/60 px-3 text-xs font-bold text-white">
              🔦 손전등 ×{state.flashes[viewerSeat]}
            </button>
            {flashOpen && (
              <div className="flex w-44 flex-col gap-1 rounded-2xl bg-black/80 p-2">
                <p className="text-[11px] break-keep text-white/70">누구 찌를 비출까요? 고기가 놀라 {FLASH_DELAY_MS / 1000}초 넘게 늦어져요</p>
                {targets.map((i) => {
                  const ok = canFlash(state, viewerSeat, i, now);
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={!ok}
                      onClick={() => {
                        onAction({ type: "flash", seat: viewerSeat, target: i, t: Math.round(clock()) });
                        setFlashOpen(false);
                      }}
                      className="flex h-11 items-center justify-between gap-2 rounded-xl bg-white/10 px-2.5 text-xs text-white disabled:opacity-40"
                    >
                      <SeatTag seat={i} names={names} me={viewerSeat} />
                      <span className="shrink-0">{ok ? "비추기" : state.lines[i].phase === "wait" ? "쉬는 중" : state.lines[i].phase === "fight" ? "힘겨루기" : "찌 없음"}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 힘겨루기 */}
        {mode === "fight" && (
          <div className="pointer-events-none absolute inset-x-0 top-[5.4rem] z-10 mx-auto flex w-[min(92%,400px)] flex-col items-center gap-1.5">
            <span role="status" className={`rounded-full px-4 py-1.5 text-center text-sm font-black break-keep text-white ${fight.tone === "loose" ? "bg-rose-600" : fight.tone === "lean" ? "bg-sky-700" : "bg-teal-700"}`}>
              {fight.cue || "🎣 걸었다!"}
            </span>
            <div className="w-full rounded-2xl bg-black/60 px-3 py-2">
              <div className="flex items-center gap-2 text-[11px] font-bold text-white">
                <span className="w-8 shrink-0">장력</span>
                <div className="relative h-5 flex-1 overflow-hidden rounded-full bg-sky-900/80">
                  <div className="absolute inset-y-0 bg-emerald-500/80" style={{ left: `${SAFE_LOW * 88}%`, width: `${(SAFE_HIGH - SAFE_LOW) * 88}%` }} />
                  <div className="absolute inset-y-0 bg-amber-400/80" style={{ left: `${SAFE_HIGH * 88}%`, width: `${(1 - SAFE_HIGH) * 88}%` }} />
                  <div className="absolute inset-y-0 right-0 bg-[repeating-linear-gradient(45deg,#e11d48_0_5px,#881337_5px_10px)]" style={{ left: "88%" }} />
                  <div ref={barRef} className="absolute inset-y-0 -ml-1 w-2 rounded-full bg-white shadow-[0_0_0_2px_rgba(0,0,0,0.8)]" />
                </div>
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-[11px] font-bold text-white">
                <span className="w-8 shrink-0">힘</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
                  <div ref={tireRef} className="h-full rounded-full bg-orange-400" style={{ width: "100%" }} />
                </div>
                <span className="shrink-0 tabular-nums">
                  뜰채까지 <span ref={distRef}>–</span>
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 조작 */}
        {seated && !ended && mode !== "watch" && mode !== "over" && (
          <>
            <div className={`absolute bottom-3 left-3 z-10 flex gap-2 ${fishing || mode === "fly" ? "opacity-30" : ""}`}>
              <HoldButton side="left" lit={mode === "fight" && fight.want === -1}>
                ◀
              </HoldButton>
              <HoldButton side="right" lit={mode === "fight" && fight.want === 1}>
                ▶
              </HoldButton>
            </div>
            <div className="absolute right-3 bottom-3 z-10 flex items-end gap-2">
              {mode === "charge" && (
                <div aria-hidden className="relative h-24 w-3 overflow-hidden rounded-full bg-black/60">
                  <div ref={powerRef} className="absolute inset-x-0 bottom-0 rounded-full bg-gradient-to-t from-teal-400 to-amber-300" />
                </div>
              )}
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setHands({ main: true });
                }}
                onPointerUp={() => setHands({ main: false })}
                onPointerCancel={() => setHands({ main: false })}
                onContextMenu={(e) => e.preventDefault()}
                className={`flex h-24 w-24 origin-bottom-right touch-none flex-col items-center justify-center rounded-full border-4 text-sm font-black text-white shadow-xl select-none active:scale-95 ${main.cls}`}
              >
                {main.label}
                {main.sub && <span className="text-[10px] font-bold text-white/85">{main.sub}</span>}
              </button>
            </div>
            {aiming && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[6.6rem] z-10 sm:bottom-3 flex flex-col items-center gap-1.5 px-3">
                {spotInfo && <span className={`rounded-full px-3 py-1 text-xs font-bold ${spot === "lord" ? "bg-amber-400 text-slate-900" : spot === "school" ? "bg-teal-400 text-slate-900" : "bg-black/60 text-white"}`}>{spotInfo}</span>}
                <div className="pointer-events-auto flex gap-1.5" role="radiogroup" aria-label="미끼">
                  {BAIT_IDS.map((b, i) => (
                    <button key={b} type="button" role="radio" aria-checked={bait === b} onClick={() => setBait(b)} title={`${BAITS[b].note} (${i + 1})`} className={`flex h-12 min-w-20 flex-col items-center justify-center rounded-xl border-2 px-2 text-xs font-bold text-white ${bait === b ? "border-amber-300 bg-amber-600" : "border-white/25 bg-black/60"}`}>
                      <span>
                        {BAITS[b].emoji} {BAITS[b].name}
                      </span>
                      <span className="text-[10px] font-semibold text-white/80">{BAITS[b].note.split(" · ")[0]}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {card && <CatchCard key={card.id} fish={card.fish} kept={card.kept} />}
        {toast && !(card && toast.tone === "info") && (
          <div key={toast.key} role="status" className={`pointer-events-none absolute inset-x-0 z-20 flex justify-center px-3 ${card ? "top-[17.2rem]" : mode === "fight" ? "top-[11.5rem]" : "top-[5.4rem]"}`}>
            <span className={`rounded-2xl px-4 py-2 text-center text-sm font-black break-keep shadow-lg ${toast.tone === "gold" ? "bg-amber-400/95 text-slate-900" : toast.tone === "good" ? "bg-emerald-500/95 text-slate-900" : toast.tone === "bad" ? "bg-rose-600/95 text-white" : "bg-black/75 text-white"}`}>{toast.text}</span>
          </div>
        )}
      </div>

      {!ended && <div className={`${PANEL} text-center text-sm break-keep text-white/75 light:text-slate-600`}>{hint}</div>}
      {ended && <FinalPanel state={state} viewerSeat={viewerSeat} names={names} onGameEnd={onGameEnd} />}

      {!ended && !solo && (
        <div className={`${PANEL} grid grid-cols-1 gap-1.5 sm:grid-cols-2`}>
          {(masked ? order.map((r) => r.seat).sort((a, b) => a - b) : order.map((r) => r.seat)).map((s) => {
            const mine = s === viewerSeat;
            const l = state.lines[s];
            return (
              <div key={s} className={`flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs ${mine ? "bg-teal-500/15" : ""}`}>
                <span className={`h-2 w-2 shrink-0 rounded-full ${connectedSeats.has(s) ? "bg-emerald-400" : "bg-white/20"}`} />
                <span className={`min-w-0 flex-1 truncate ${mine ? "font-black text-teal-100 light:text-teal-700" : "text-white/80 light:text-slate-700"}`}>
                  {botSeats.has(s) ? "🤖 " : ""}
                  <SeatTag seat={s} names={names} me={viewerSeat} />
                </span>
                <span className="shrink-0 text-white/60 light:text-slate-500">{l.phase === "fight" ? (l.lord ? "🐉 힘겨루기!" : "💪 힘겨루기") : l.phase === "wait" ? "🔴 기다림" : "🎣"}</span>
                <b className="w-20 shrink-0 text-right text-sm text-amber-200 tabular-nums light:text-amber-700">{masked && !mine ? "🌫️ ???" : `${cm(totalOf(state, s))}점`}</b>
              </div>
            );
          })}
        </div>
      )}
      {rules && <RulebookModal onClose={() => setRules(false)} />}
    </div>
  );
}

function soloWord(pts: number): string {
  return pts >= 2900 ? "🏆 저수지의 새 주인" : pts >= 2500 ? "🥇 대물 사냥꾼" : pts >= 2000 ? "🥈 손맛 제대로 봤네요" : pts >= 1300 ? "🥉 매운탕은 끓이겠어요" : "🌙 물 구경도 낚시예요";
}

/** 계측: last place first, one every moment. */
function FinalPanel({ state, viewerSeat, names, onGameEnd }: { state: FishingState; viewerSeat: Seat; names: Record<Seat, string>; onGameEnd: () => void }) {
  const rows = useMemo(() => computeRankings(state), [state]);
  const solo = isSolo(state);
  const [open, setOpen] = useState(solo ? 1 : 0);
  const done = open >= rows.length;
  useEffect(() => {
    if (done) {
      getFishingSound().play("victory");
      return;
    }
    const id = window.setTimeout(() => {
      setOpen((n) => n + 1);
      getFishingSound().play("reveal");
    }, 1250);
    return () => window.clearTimeout(id);
  }, [open, done]);
  const best = rows.reduce((a, r) => (r.biggest > a.biggest ? r : a), rows[0]);
  return (
    <div className={`${PANEL} flex flex-col gap-3`}>
      <h3 className="text-center text-lg font-black text-white light:text-slate-900">{done ? "🎣 최종 결과" : "📏 계측 중…"}</h3>
      {solo && (
        <p className="text-center text-sm font-bold text-teal-100 light:text-teal-700">
          {state.options.minutes}분 동안 {cm(rows[0].total)}점 · {soloWord(rows[0].total)}
        </p>
      )}
      <ol className="flex flex-col gap-1.5">
        {rows.map((r, i) => {
          const shown = rows.length - i <= open;
          const net = netOf(state.caught[r.seat]);
          return (
            <li key={r.seat} className={`rounded-lg px-3 py-2 text-sm ${r.seat === viewerSeat ? "bg-teal-500/15" : "bg-white/[0.03] light:bg-slate-50"}`}>
              <div className="flex items-center gap-2">
                {!solo && <span className="w-8 shrink-0 font-black text-teal-100 light:text-teal-700">{!shown ? "?" : r.rank === 1 ? "👑" : `${r.rank}위`}</span>}
                <span className="min-w-0 flex-1 truncate text-white/85 light:text-slate-700">{shown ? <SeatTag seat={r.seat} names={names} me={viewerSeat} /> : "🌫️ 안개 속…"}</span>
                {shown && r === best && r.biggest > 0 && <span className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-black text-slate-900">🏅 오늘의 대물</span>}
                <b className="shrink-0 text-amber-200 tabular-nums light:text-amber-700">{shown ? `${cm(r.total)}점` : "???"}</b>
              </div>
              {shown && (
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {Array.from({ length: NET_SIZE }, (_, k) => {
                    const c = net[k];
                    // 어탁: the fish in ink on hanji
                    return (
                      <div key={k} className="relative flex flex-col items-center rounded-md bg-[#f3ead2] px-1 py-1.5 text-[#22242a]">
                        {c ? (
                          <>
                            <FishArt species={c.species} ink className="h-9 w-full" />
                            <span className="text-[11px] font-black tabular-nums">
                              {SPECIES[c.species].name} {cm(c.mm)}
                            </span>
                            {(c.species === "lord" || (c.species === "crucian" && c.mm >= WOLCHEOK_MM)) && <span className="absolute top-1 right-1 rounded-sm border border-rose-700 px-0.5 text-[9px] font-black text-rose-700">{c.species === "lord" ? "主" : "월척"}</span>}
                          </>
                        ) : (
                          <span className="py-3 text-[11px] text-[#22242a]/60">빈 종이</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {done && !solo && <p className="text-center text-[11px] text-white/50 light:text-slate-500">붕어는 점수 2배 · 동점이면 가장 큰 한 마리 → 잡은 수</p>}
      {done && (
        <button type="button" onClick={onGameEnd} className={`${PRIMARY} self-center px-6`}>
          결과 확인
        </button>
      )}
    </div>
  );
}
