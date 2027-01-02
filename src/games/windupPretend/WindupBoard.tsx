"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import {
  BELL_RANGE, GAGS, GAG_INFO, GAUGE_MIN, JAR_RANGE, KEY_MAX, PRANK_COOL_MS, ROUTINES, ROUTINE_INFO, SCATTER_MS, SEAT_COLORS, SEAT_SYMBOLS, TWITCH_AT, timeLimitMs, timeText,
} from "./data";
import { createLocal, nextPose, reportOf, syncLocal, type LocalBody } from "./localBody";
import { EXITS, HALF_D, HALF_W, JARS, PROPS } from "./map";
import type { Snap, SnapBuffer } from "./net";
import RulebookModal from "./RulebookModal";
import { POSE_FIRST, isGagging, isTwitching, type GameEvent, type PlayerAct, type PosReport } from "./sim";
import { getWindupPretendSound } from "./windupSound";
import type { SceneShared } from "./three/ShopScene";
import SeatName from "@/games/shared/bot/SeatName";

const ShopScene = dynamic(() => import("./three/ShopScene"), { ssr: false, loading: () => null });
const bodyOf = (sh: MutableRefObject<SceneShared>): LocalBody => sh.current.local;

export interface WindupBoardProps {
  snap: Snap;
  buf: SnapBuffer;
  fresh: { events: GameEvent[]; seq: number };
  mySeat: number;
  names: Record<number, string>;
  onReport: (rep: PosReport) => void;
  onAct: (act: PlayerAct) => void;
  ended: boolean;
  isHost: boolean;
  onRestart?: () => void;
  onLeave: () => void;
  practice?: boolean;
  notice?: string | null;
}

type Quality = "auto" | "high" | "low";
interface View {
  quality: Quality;
  sens: number;
  calm: boolean;
}
const VIEW_KEY = "windup-pretend:view";
function loadView(): View {
  try {
    const v = JSON.parse(window.localStorage.getItem(VIEW_KEY) ?? "{}");
    return { quality: v.quality === "high" || v.quality === "low" ? v.quality : "auto", sens: typeof v.sens === "number" ? Math.max(0.3, Math.min(2.5, v.sens)) : 1, calm: !!v.calm };
  } catch {
    return { quality: "auto", sens: 1, calm: false };
  }
}
function webglOk(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

interface Hud {
  target: boolean;
  /** 하고 있는 인형 동작 (3~6, 없으면 0) */
  pose: number;
  mode: number;
  /** 시계공이 얼마나 가까운가 0~3 */
  near: number;
  atJar: boolean;
  twitch: boolean;
  x: number;
  z: number;
  yaw: number;
}
const HUD0: Hud = { target: false, pose: 0, mode: 0, near: 0, atJar: false, twitch: false, x: 0, z: 0, yaw: 0 };
interface Toast {
  id: number;
  text: string;
  tone: "info" | "good" | "bad";
}

function ToolBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        getWindupPretendSound().play("ui");
        onClick();
      }}
      className="min-h-8 rounded-full border border-white/15 px-2.5 py-1 text-white/70 hover:border-white/35 light:border-slate-300 light:text-slate-600"
    >
      {label}
    </button>
  );
}

/** 작은 지도: 내 자리 · 물건 · 단지 · 문. 다른 사람과 시계공의 자리는 그리지 않는다 */
function MiniMap({ x, z, yaw, jars, doors }: { x: number; z: number; yaw: number; jars: number[]; doors: boolean }) {
  return (
    <svg viewBox={`${-HALF_W} ${-HALF_D} ${HALF_W * 2} ${HALF_D * 2}`} className="w-[84px] rounded-lg border border-white/25 bg-black/60 sm:w-[132px]" role="img" aria-label="가게 지도">
      {PROPS.map((p, i) => (p.r !== undefined ? <circle key={i} cx={p.x} cy={p.z} r={p.r} fill="rgba(255,255,255,.28)" /> : <rect key={i} x={p.x - (p.hw ?? 0)} y={p.z - (p.hd ?? 0)} width={(p.hw ?? 0) * 2} height={(p.hd ?? 0) * 2} fill="rgba(255,255,255,.28)" />))}
      {EXITS.map((e, i) => (
        <rect key={i} x={e.x - 0.9} y={e.z - 1.6} width={1.8} height={3.2} fill={doors ? "#67e8f9" : "rgba(255,255,255,.35)"} />
      ))}
      {jars.map((j) => (
        <path key={j} d="M0 -1.5 L1.3 0 L0 1.5 L-1.3 0 Z" transform={`translate(${JARS[j].x} ${JARS[j].z})`} fill="#ffe14d" />
      ))}
      <path d="M0 -1.7 L1.2 1.3 L0 0.6 L-1.2 1.3 Z" transform={`translate(${x} ${z}) rotate(${(-yaw * 180) / Math.PI})`} fill="#fff" stroke="#0f172a" strokeWidth={0.35} />
    </svg>
  );
}

function Joystick({ onMove }: { onMove: (v: { x: number; z: number } | null) => void }) {
  const base = useRef<{ x: number; y: number; id: number } | null>(null);
  const [knob, setKnob] = useState<{ bx: number; by: number; dx: number; dy: number } | null>(null);
  const R = 52;
  const end = () => {
    base.current = null;
    setKnob(null);
    onMove(null);
  };
  return (
    <div
      className="absolute bottom-0 left-0 z-20 h-[55%] w-[45%] touch-none select-none"
      onPointerDown={(e) => {
        if (base.current) return;
        const r = e.currentTarget.getBoundingClientRect();
        base.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
        setKnob({ bx: e.clientX - r.left, by: e.clientY - r.top, dx: 0, dy: 0 });
      }}
      onPointerMove={(e) => {
        const b = base.current;
        if (!b || b.id !== e.pointerId) return;
        const l = Math.max(1, Math.hypot(e.clientX - b.x, e.clientY - b.y));
        const k = Math.min(1, R / l);
        const dx = (e.clientX - b.x) * k;
        const dy = (e.clientY - b.y) * k;
        setKnob((n) => (n ? { ...n, dx, dy } : n));
        onMove(l < 6 ? { x: 0, z: 0 } : { x: dx / R, z: -dy / R });
      }}
      onPointerUp={(e) => {
        if (base.current?.id === e.pointerId) end();
      }}
      onPointerCancel={end}
    >
      {knob ? (
        <div className="pointer-events-none absolute" style={{ left: knob.bx - R, top: knob.by - R, width: R * 2, height: R * 2 }}>
          <div className="absolute inset-0 rounded-full border-2 border-white/30 bg-black/30" />
          <div className="absolute h-14 w-14 rounded-full border-2 border-white/70 bg-white/30" style={{ left: R - 28 + knob.dx, top: R - 28 + knob.dy }} />
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-5 left-5 flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-white/35 text-center text-[11px] font-semibold text-white/70">끌어서 이동</div>
      )}
    </div>
  );
}

function TouchBtn({ label, sub, active, onDown, big, aria }: { label: ReactNode; sub?: string; active?: boolean; onDown: () => void; big?: boolean; aria: string }) {
  const size = big ? 78 : 62;
  return (
    <button
      type="button"
      aria-label={aria}
      onPointerDown={(e) => {
        e.preventDefault();
        onDown();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className={`flex touch-none flex-col items-center justify-center rounded-full border-2 font-bold text-white select-none ${active ? "border-amber-300 bg-amber-500/60" : "border-white/40 bg-black/50"}`}
      style={{ width: size, height: size }}
    >
      <span className={big ? "text-2xl leading-none" : "text-xl leading-none"}>{label}</span>
      {sub && <span className="mt-0.5 text-[10px] leading-none text-white/90">{sub}</span>}
    </button>
  );
}

export default function WindupBoard({ snap, buf, fresh, mySeat, names, onReport, onAct, ended, isHost, onRestart, onLeave, practice, notice }: WindupBoardProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const shared = useRef<SceneShared>(null as unknown as SceneShared);
  if (shared.current === null) shared.current = { buf, local: createLocal(), mySeat, calm: false };
  const [view, setView] = useState<View>({ quality: "auto", sens: 1, calm: false });
  const viewRef = useRef(view);
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  const [locked, setLocked] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hud, setHud] = useState<Hud>(HUD0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [banner, setBanner] = useState<{ text: string; sub?: string; tone: "good" | "bad" | "info"; id: number } | null>(null);
  const idRef = useRef(0);
  const sound = getWindupPretendSound;

  const snapRef = useRef(snap);
  const namesRef = useRef(names);
  const reportRef = useRef(onReport);
  const actRef = useRef(onAct);
  useEffect(() => {
    snapRef.current = snap;
    namesRef.current = names;
    reportRef.current = onReport;
    actRef.current = onAct;
    shared.current.buf = buf;
    shared.current.mySeat = mySeat;
    shared.current.calm = view.calm;
    viewRef.current = view;
  }, [snap, names, onReport, onAct, buf, mySeat, view]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setView(loadView());
    setCanGl(webglOk());
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const me = snap.players[mySeat];
  const playing = snap.phase === "play" && !ended;
  const keeper = snap.keeper.seat === mySeat;
  const onStage = me?.st === "play";
  const overlay = rulesOpen || settingsOpen;

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);
  const showBanner = useCallback((text: string, tone: "good" | "bad" | "info", sub?: string, ms = 2800) => {
    const id = ++idRef.current;
    setBanner({ text, sub, tone, id });
    window.setTimeout(() => setBanner((b) => (b?.id === id ? null : b)), ms);
  }, []);

  /* ── 행동 ── */
  const mimic = useCallback(() => {
    nextPose(bodyOf(shared));
  }, []);
  /** 인형: 장난 · 시계공: 태엽 감기 · 무대 뒤: 바람잡이 */
  const primary = useCallback(() => {
    const s = snapRef.current;
    const p = s.players[mySeat];
    if (!p || s.phase !== "play") return;
    const no = (why: string) => {
      sound().play("denied");
      toast(why);
    };
    if (s.keeper.seat === mySeat) {
      if (s.t < SCATTER_MS || s.t < s.keeper.dizzyUntil) return;
      const t = bodyOf(shared).target;
      if (s.keeper.keys <= 0) no("🗝️ 열쇠 힘이 떨어졌어요 — 잠깐 기다리면 차올라요");
      else if (!t) no("가까운 인형 앞에서 감아요 (노란 고리가 뜨면 닿아요)");
      else actRef.current({ k: "wind", t });
    } else if (p.st !== "play") {
      const left = p.prankAt + PRANK_COOL_MS - s.t;
      if (left > 0) no(`🎭 ${Math.ceil(left / 1000)}초 뒤에 다시 할 수 있어요`);
      else actRef.current({ k: "prank" });
    } else if (p.gauge < GAUGE_MIN) no(`아직 장난기가 모자라요 (${GAUGE_MIN}부터)`);
    else if (!isGagging(s, p)) actRef.current({ k: "gag" });
  }, [mySeat, sound, toast]);
  const bell = useCallback(() => {
    const s = snapRef.current;
    if (s.keeper.seat !== mySeat || s.phase !== "play") return;
    if (s.t < s.keeper.bellReady) {
      sound().play("denied");
      toast(`🔔 ${Math.ceil((s.keeper.bellReady - s.t) / 1000)}초 뒤에 칠 수 있어요`);
    } else actRef.current({ k: "bell" });
  }, [mySeat, sound, toast]);
  const cycle = useCallback(() => {
    const s = snapRef.current;
    const list = s.players.filter((p) => p.st === "play" && p.seat !== mySeat).map((p) => p.seat);
    const b = bodyOf(shared);
    const dolls = list.filter((x) => x !== s.keeper.seat);
    if (dolls.length) b.spectate = dolls[(dolls.indexOf(b.spectate) + 1) % dolls.length];
  }, [mySeat]);

  /* ── 키보드 · 마우스 ── */
  useEffect(() => {
    const held = new Set<string>();
    const sync = () => {
      const b = bodyOf(shared);
      const on = (...k: string[]) => (k.some((c) => held.has(c)) ? 1 : 0);
      b.mx = on("KeyD", "ArrowRight") - on("KeyA", "ArrowLeft");
      b.mz = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown");
      b.wantRun = !!on("ShiftLeft", "ShiftRight");
    };
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      held.add(e.code);
      sync();
      if (e.code === "KeyE" || e.code === "Space") mimic();
      else if (e.code === "KeyQ") primary();
      else if (e.code === "KeyF") bell();
    };
    const up = (e: KeyboardEvent) => {
      held.delete(e.code);
      sync();
    };
    const blur = () => {
      held.clear();
      sync();
    };
    const move = (e: MouseEvent) => {
      if (document.pointerLockElement !== stageRef.current) return;
      turnCam(bodyOf(shared), e.movementX, e.movementY, 0.0024 * viewRef.current.sens);
    };
    const lock = () => setLocked(document.pointerLockElement === stageRef.current);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    document.addEventListener("mousemove", move);
    document.addEventListener("pointerlockchange", lock);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      document.removeEventListener("mousemove", move);
      document.removeEventListener("pointerlockchange", lock);
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, [mimic, primary, bell]);

  const over = snap.phase === "gameOver";
  useEffect(() => {
    if ((overlay || over) && document.pointerLockElement) document.exitPointerLock();
  }, [overlay, over]);

  /* ── 0.1초마다: 보고 + HUD ── */
  useEffect(() => {
    let beatAt = 0;
    let stepAt = 0;
    let twitched = false;
    const id = window.setInterval(() => {
      const s = snapRef.current;
      const p = s.players[mySeat];
      if (!p) return;
      const b = bodyOf(shared);
      const now = performance.now();
      syncLocal(b, s, mySeat);
      if (s.phase === "play" && p.st === "play") reportRef.current(reportOf(b));
      const t = shared.current.buf.time(now);
      const twitch = s.keeper.seat !== mySeat && p.st === "play" && s.phase === "play" && !isGagging(s, p) && isTwitching(p, t);
      if (twitch && !twitched) sound().play("twitch");
      twitched = twitch;
      let near = 0;
      const k = s.keeper.seat;
      if (k !== mySeat && p.st === "play" && s.phase === "play" && s.t > SCATTER_MS) {
        const at = shared.current.buf.body(k, now) ?? s.players[k];
        const d = Math.hypot(at.x - b.x, at.z - b.z);
        near = d < 3.5 ? 3 : d < 7 ? 2 : d < 12 ? 1 : 0;
        if (near && now > beatAt) {
          beatAt = now + [0, 950, 680, 440][near];
          sound().play("heart", near / 3);
        }
      }
      if (b.mode === 1 || b.mode === 2) {
        if (now > stepAt) {
          stepAt = now + (k === mySeat ? 400 : b.mode === 2 ? 210 : 410);
          sound().play(k === mySeat ? "keeperStep" : "step");
        }
      }
      setHud({ target: b.target !== null, pose: b.pose, mode: b.mode, near, atJar: s.jars.some((j) => nearJar(j, b)), twitch, x: b.x, z: b.z, yaw: b.camYaw });
    }, 100);
    return () => window.clearInterval(id);
  }, [mySeat, sound]);

  /* ── 이벤트 → 소리 · 알림 ── */
  const lastSeq = useRef(0);
  useEffect(() => {
    if (fresh.seq === lastSeq.current) return;
    lastSeq.current = fresh.seq;
    const s = snapRef.current;
    const isKeeper = s.keeper.seat === mySeat;
    const nm = (seat?: number) => (seat === mySeat ? "나" : (namesRef.current[seat ?? -1] ?? "누군가"));
    const vol = (e: GameEvent, reach: number) => {
      const b = bodyOf(shared);
      return Math.max(0, 1 - Math.hypot((e.x ?? 0) - b.x, (e.z ?? 0) - b.z) / reach);
    };
    for (const e of fresh.events) {
      const mine = e.seat === mySeat;
      switch (e.k) {
        case "round":
          sound().play("round");
          showBanner(mine ? "🗝️ 이번 시계공은 나!" : `🗝️ 시계공: ${nm(e.seat)}`, mine ? "info" : "good", mine ? "안경을 닦는 동안 인형들이 흩어져요" : "태엽 인형 틈에 섞여 몰래 장난치고 별사탕을 모아요", 4200);
          break;
        case "gag":
        case "prank": {
          const g = GAGS[e.n ?? 0];
          const v = mine && e.k === "gag" ? 1 : vol(e, GAG_INFO[g].loud);
          if (v > 0.04) sound().play(g, v);
          if (e.k === "prank" && !isKeeper) toast(mine ? `🎭 태엽 인형을 고장 냈어요 (${GAG_INFO[g].name})` : `🎭 ${nm(e.seat)}의 바람잡이!`, "good");
          break;
        }
        case "burst":
          if (mine || vol(e, 16) > 0.05) sound().play("burst", mine ? 1 : vol(e, 16));
          if (mine) toast("💥 못 참고 터졌어요! 미리 조금씩 풀어요", "bad");
          break;
        case "candy":
          if (isKeeper) {
            sound().play("jar", Math.max(0.15, vol(e, 26)));
            toast(`🍬 어딘가에서 단지 뚜껑이 열렸다 (${e.n}/${s.need})`, "bad");
          } else {
            sound().play("candy");
            toast(mine ? `🍬 별사탕을 챙겼다! (${e.n}/${s.need})` : `🍬 ${nm(e.seat)}이(가) 별사탕을 챙겼다 (${e.n}/${s.need})`, "good");
          }
          break;
        case "doorsOpen":
          sound().play("doorsOpen");
          showBanner("🚪 고양이 문이 열렸다!", isKeeper ? "bad" : "good", isKeeper ? "양쪽 벽의 푸른 문을 지켜라" : "양쪽 벽의 푸른 문으로 빠져나가요", 3600);
          break;
        case "bell":
          sound().play("bell");
          if (isKeeper) showBanner("🔔 간질간질!", "good", "가까이서 움찔거리는 인형을 찾아라", 2400);
          else if (s.players[mySeat]?.st === "play" && vol(e, BELL_RANGE) > 0) showBanner("🔔 간질간질!", "bad", "장난기가 확 찼어요 — 얼른 멀어져서 풀어요", 2600);
          else toast("🔔 시계공이 간지럼 종을 쳤다 — 멀어서 괜찮아요");
          break;
        case "caught":
          sound().play("caught");
          if (mine) showBanner("🧺 들켰다!", "bad", "이제 무대 뒤에서 🎭 바람잡이로 친구를 도와요", 3600);
          else toast(isKeeper ? `🧺 ${nm(e.seat)}을(를) 찾아냈다!` : `🧺 ${nm(e.seat)}이(가) 들켰다`, isKeeper ? "good" : "bad");
          break;
        case "wrong":
          if (isKeeper || vol(e, 12) > 0.05) sound().play("wind");
          if (isKeeper) {
            sound().play("wrong");
            toast("🌀 진짜 태엽 인형이었다 — 어질어질", "bad");
          } else toast("😮‍💨 시계공이 엉뚱한 인형을 감았다", "good");
          break;
        case "escape":
          sound().play("escape");
          if (mine) showBanner("🚪 탈출 성공!", "good", "무대 뒤에서 🎭 바람잡이로 친구를 도울 수 있어요", 3400);
          else toast(`🚪 ${nm(e.seat)} 탈출!`, isKeeper ? "bad" : "good");
          break;
      }
    }
  }, [fresh, mySeat, sound, toast, showBanner]);

  // 사람이 나가 AI가 이어받거나, 그 사람이 돌아오면 알린다 (둘이 할 땐 상대가 바뀐 줄 모르고 계속 두게 된다)
  const awayKey = snap.players.filter((p) => p.away).map((p) => p.seat).join(",");
  const awayRef = useRef(awayKey);
  useEffect(() => {
    const before = new Set(awayRef.current.split(",").filter(Boolean).map(Number));
    const now = new Set(awayKey.split(",").filter(Boolean).map(Number));
    awayRef.current = awayKey;
    const who = (seat: number) => `${seat + 1}번${snapRef.current.keeper.seat === seat ? " 시계공" : ""}`;
    for (const s of now) if (!before.has(s) && s !== mySeat) toast(`🤖 ${who(s)} 자리를 AI가 이어서 해요`);
    for (const s of before) if (!now.has(s) && s !== mySeat) toast(`👋 ${who(s)} 자리에 사람이 돌아왔어요`, "good");
  }, [awayKey, mySeat, toast]);

  const myRank = snap.ranks?.[mySeat];
  useEffect(() => {
    if (over && myRank !== undefined) sound().play(myRank === 1 ? "victory" : "defeat");
  }, [over, myRank, sound]);

  // 음악은 분위기일 뿐 신호가 아니다: 24초마다 차례로 바뀌고, 문이 열렸거나 30초 남으면 막판 곡
  const bgmLevel = snap.doors || timeLimitMs(snap.options) - snap.t < 30_000 ? 4 : Math.floor(snap.t / 24_000) % 4;
  useSuiteBgm(sound, playing, bgmLevel);

  /* ── 전체화면 · 화질 ── */
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFull = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
    else if (full) setFull(false);
    else if (typeof el.requestFullscreen === "function" && document.fullscreenEnabled !== false) void el.requestFullscreen().catch(() => setFull(true));
    else setFull(true);
  };
  const openTier = useOpeningTier();
  const quality = noteActiveTier(view.quality === "auto" ? (touch ? "low" : openTier) : view.quality);
  const updateView = (patch: Partial<View>) => {
    const next = { ...view, ...patch };
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, JSON.stringify(next));
    } catch {
      /* 저장 안 돼도 됨 */
    }
  };

  if (!me) return null;

  const left = Math.max(0, timeLimitMs(snap.options) - snap.t);
  const scatter = Math.max(0, SCATTER_MS - snap.t);
  const dizzy = keeper && snap.t < snap.keeper.dizzyUntil;
  const gag = GAG_INFO[me.gag];
  const gagging = isGagging(snap, me);
  const canGag = me.gauge >= GAUGE_MIN && !gagging;
  const bellLeft = Math.max(0, snap.keeper.bellReady - snap.t);
  const prankLeft = Math.max(0, me.prankAt + PRANK_COOL_MS - snap.t);
  const routine = hud.pose >= POSE_FIRST ? ROUTINE_INFO[ROUTINES[hud.pose - POSE_FIRST]] : null;
  const hint = !playing
    ? null
    : keeper
      ? scatter > 0
        ? `🧐 안경을 닦는 중… ${Math.ceil(scatter / 1000)}초 뒤 시작`
        : dizzy
          ? "🌀 어질어질…"
          : hud.target
            ? "노란 고리의 인형을 감아 볼까?"
            : snap.doors
              ? "🚪 푸른 문으로 가는 인형을 막아라"
              : "장난치거나 움찔거리는 인형을 찾아라 · 소리가 나는 쪽을 봐요"
      : !onStage
        ? null
        : gagging
          ? null
          : snap.doors
            ? "🚪 양쪽 벽의 푸른 문으로 나가요"
            : hud.atJar && canGag
              ? hud.near === 0
                ? `지금이 기회! 시계공이 멀어요 — ${gag.icon} ${gag.name}`
                : "🍬 단지 곁이에요 — 시계공이 멀어지면 장난을 쳐요"
              : me.gauge >= TWITCH_AT
                ? "🫨 참느라 몸이 움찔거려요! 안 보이는 곳에서 장난으로 풀어요"
                : canGag
                  ? "🍬 노랗게 빛나는 단지 곁으로 가서 장난을 쳐요"
                  : hud.mode === 0
                    ? `${touch ? "🎵 버튼으로" : "E로"} 인형 동작을 하거나 걸어 다녀요`
                    : null;
  const primaryLabel = keeper ? "감기" : onStage ? gag.name : "바람잡이";
  const needPointer = !touch && !locked && !overlay && playing && !over;
  const order = [...snap.players].sort((a, b) => b.score - a.score);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className={`rounded-full border px-2.5 py-1 font-bold ${keeper ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-100 light:text-emerald-700" : "border-amber-400/60 bg-amber-500/15 text-amber-100 light:text-amber-700"}`}>{keeper ? "🗝️ 나는 시계공" : "🧸 나는 살아 있는 인형"}</span>
        <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 font-semibold text-white/80 light:border-slate-200 light:bg-white light:text-slate-700">
          {snap.round}/{snap.rounds}라운드 · 내 점수 {me.score + (snap.phase === "play" ? me.roundPts : 0)}
        </span>
        <div className="ml-auto flex flex-wrap gap-1.5">
          <ToolBtn label="📖 룰북" onClick={() => setRulesOpen(true)} />
          <ToolBtn label="⚙️ 설정" onClick={() => setSettingsOpen((v) => !v)} />
          <ToolBtn label={full ? "🗗 창 모드" : "⛶ 전체화면"} onClick={toggleFull} />
        </div>
      </div>

      {settingsOpen && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/70 light:border-slate-200 light:bg-white light:text-slate-600">
          <span className="flex items-center gap-1.5">
            화질
            {(["auto", "high", "low"] as Quality[]).map((q) => (
              <button key={q} type="button" onClick={() => updateView({ quality: q })} className={`min-h-8 rounded-full border px-2.5 ${view.quality === q ? "border-amber-400/70 bg-amber-400/15 text-amber-100 light:text-amber-700" : "border-white/15 light:border-slate-300"}`}>
                {q === "auto" ? "자동" : q === "high" ? "높음" : "낮음"}
              </button>
            ))}
          </span>
          <label className="flex items-center gap-1.5">
            시선 감도
            <input type="range" min={0.3} max={2.5} step={0.1} value={view.sens} onChange={(e) => updateView({ sens: Number(e.target.value) })} />
          </label>
          <label className="flex min-h-8 items-center gap-1.5">
            <input type="checkbox" checked={view.calm} onChange={(e) => updateView({ calm: e.target.checked })} />
            화면 흔들림 줄이기
          </label>
        </div>
      )}

      <div
        ref={stageRef}
        className={`relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#1b2430] select-none light:border-slate-300 ${full ? "fixed inset-0 z-[80] h-[100dvh] w-screen rounded-none border-0" : touch ? "h-[70svh] min-h-[360px]" : "aspect-[16/9] max-h-[78vh]"}`}
        onClick={() => {
          if (touch || overlay || over) return;
          if (document.pointerLockElement !== stageRef.current) void stageRef.current?.requestPointerLock?.();
          else if (onStage || keeper) primary();
          else cycle();
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="absolute inset-0" style={{ filter: keeper && scatter > 0 && playing ? "blur(9px) brightness(0.6)" : undefined }}>
          {canGl ? <ShopScene shared={shared} names={names} quality={quality} /> : <div className="flex h-full items-center justify-center p-6 text-center text-sm text-white/80">이 기기는 3D(WebGL)를 지원하지 않아 플레이할 수 없어요.</div>}
        </div>
        {hud.near > 0 && playing && <div className="pointer-events-none absolute inset-0 z-10" style={{ boxShadow: `inset 0 0 ${40 + hud.near * 35}px rgba(16,120,70,${0.15 + hud.near * 0.15})` }} />}

        {/* 위 가운데: 지금 할 일 */}
        {playing && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex flex-col items-center gap-1.5 px-2">
            {hint && !banner && <p className="max-w-[46%] rounded-2xl bg-black/65 px-3 py-1 text-center text-[11px] font-semibold break-keep text-amber-100 sm:text-xs">{hint}</p>}
            {banner && (
              <div className={`max-w-[48%] rounded-2xl px-3 py-2 text-center break-keep sm:max-w-[60%] sm:px-5 ${banner.tone === "good" ? "bg-emerald-800/95 text-emerald-50" : banner.tone === "bad" ? "bg-rose-800/95 text-white" : "bg-slate-900/95 text-amber-100"}`}>
                <p className="text-lg font-black sm:text-2xl">{banner.text}</p>
                {banner.sub && <p className="text-[11px] break-keep opacity-90 sm:text-xs">{banner.sub}</p>}
              </div>
            )}
          </div>
        )}

        {/* 왼쪽 위: 시간 · 별사탕 · 사람들 */}
        <div className="pointer-events-none absolute top-2 left-2 z-20 flex max-w-[27%] flex-col gap-1 text-[11px] text-white">
          <p className={`w-fit rounded-lg bg-black/65 px-2 py-1 text-sm font-black tabular-nums ${left < 30_000 ? "text-rose-300" : ""}`}>⏰ {timeText(left)}</p>
          <p className="w-fit rounded-lg bg-black/65 px-2 py-1 font-bold">{snap.doors ? "🚪 문 열림" : `🍬 ${snap.candies}/${snap.need}`}</p>
          {snap.players.map((p) =>
            p.seat === snap.keeper.seat ? null : (
              <p key={p.seat} className={`flex max-w-full items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 ${p.st === "caught" ? "text-white/60 line-through" : ""}`}>
                <span style={{ color: SEAT_COLORS[p.seat] }}>{SEAT_SYMBOLS[p.seat]}</span>
                <span className={`truncate ${touch && p.seat !== mySeat ? "sr-only" : ""}`}><SeatName>{p.seat === mySeat ? "나" : (names[p.seat] ?? `${p.seat + 1}번`)}</SeatName></span>
                <span>{p.st === "out" ? "🚪" : p.st === "caught" ? "🧺" : ""}</span>
              </p>
            ),
          )}
        </div>

        {/* 오른쪽 위: 지도 (시계공에게는 단지가 안 보인다) */}
        {playing && (onStage || keeper) && (
          <div className="pointer-events-none absolute top-2 right-2 z-20">
            <MiniMap x={hud.x} z={hud.z} yaw={hud.yaw} jars={keeper ? [] : snap.jars} doors={snap.doors} />
          </div>
        )}

        {/* 오른쪽 위: 알림 */}
        <div className="pointer-events-none absolute top-[27%] right-2 z-20 flex max-w-[46%] flex-col items-end gap-1">
          {notice && <p className="rounded-lg bg-sky-900/85 px-2.5 py-1 text-[11px] text-sky-100">{notice}</p>}
          {toasts.map((t) => (
            <p key={t.id} className={`rounded-lg px-2.5 py-1 text-right text-[11px] leading-snug break-keep ${t.tone === "good" ? "bg-emerald-900/85 text-emerald-100" : t.tone === "bad" ? "bg-rose-950/90 text-rose-100" : "bg-black/75 text-white/90"}`}>
              {t.text}
            </p>
          ))}
        </div>

        {/* 아래: 장난기 · 열쇠 */}
        {playing && (
          <div className={`pointer-events-none absolute z-20 flex flex-col gap-1 rounded-xl bg-black/65 p-2 text-[11px] text-white ${touch ? "top-[33%] left-2 w-36" : "bottom-2 left-2 w-60"}`}>
            {keeper ? (
              <>
                <p className="text-base tracking-wider" aria-label={`열쇠 힘 ${snap.keeper.keys}개`}>
                  {Array.from({ length: KEY_MAX }, (_, i) => (
                    <span key={i} className={i < snap.keeper.keys ? "" : "opacity-25 grayscale"}>
                      🗝️
                    </span>
                  ))}
                </p>
                <p>{bellLeft > 0 ? `🔔 간지럼 종 ${Math.ceil(bellLeft / 1000)}초` : "🔔 간지럼 종을 칠 수 있어요"}</p>
              </>
            ) : onStage ? (
              <>
                <p className="font-bold">
                  {gag.icon} {gag.name} <span className="text-white/60">(소리 {gag.loud}m)</span>
                </p>
                <div className="relative h-3 overflow-hidden rounded-full bg-white/15" role="meter" aria-label="장난기" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(me.gauge)}>
                  <div className="h-full transition-[width] duration-150" style={{ width: `${me.gauge}%`, background: me.gauge >= TWITCH_AT ? "#f43f5e" : me.gauge >= GAUGE_MIN ? "#fbbf24" : "#94a3b8" }} />
                  <div className="absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `${GAUGE_MIN}%` }} />
                  <div className="absolute inset-y-0 w-0.5 bg-rose-300" style={{ left: `${TWITCH_AT}%` }} />
                </div>
                <p className={me.gauge >= TWITCH_AT ? "font-bold text-rose-300" : "text-white/75"}>{gagging ? "장난치는 중!" : hud.twitch ? (me.gauge >= TWITCH_AT ? "🫨 움찔! 티 나요" : "🤭 킥킥… 아직 티 나요") : me.gauge > 80 ? "못 참겠다…!" : `장난기 ${Math.round(me.gauge)}`}</p>
                <p className="text-white/75">{hud.near === 0 ? "🫀 시계공이 멀다" : hud.near === 1 ? "💓 시계공이 근처에" : hud.near === 2 ? "💓💓 가깝다!" : "💓💓💓 바로 옆!"}</p>
              </>
            ) : (
              <>
                <p className="font-bold">{me.st === "out" ? "🚪 탈출했어요" : "🧺 장난감 상자 속"}</p>
                <p className="text-white/75">{prankLeft > 0 ? `🎭 바람잡이 ${Math.ceil(prankLeft / 1000)}초` : "🎭 바람잡이 준비됨"}</p>
              </>
            )}
          </div>
        )}
        {playing && !touch && (
          <p className="pointer-events-none absolute right-2 bottom-2 z-20 rounded-lg bg-black/55 px-2 py-1 text-right text-[10px] leading-relaxed text-white/75">
            {keeper ? "WASD 이동 · 클릭/Q 태엽 감기 · F 간지럼 종" : onStage ? "WASD 이동 · E 인형 동작 · 클릭/Q 장난 · Shift 달리기" : "Q 바람잡이 · 클릭 다른 인형 보기"}
          </p>
        )}

        {/* 터치 조작 */}
        {touch && playing && !overlay && (
          <>
            <div className="absolute top-0 right-0 z-[15] h-full w-[55%] touch-none" onPointerMove={(e) => turnCam(bodyOf(shared), e.movementX, e.movementY, 0.0056 * view.sens)} />
            {(onStage || keeper) && (
              <Joystick
                onMove={(v) => {
                  const b = bodyOf(shared);
                  b.mx = v?.x ?? 0;
                  b.mz = v?.z ?? 0;
                  b.wantRun = !!v && Math.hypot(v.x, v.z) > 0.97;
                }}
              />
            )}
            <div className="absolute right-2 bottom-3 z-20 flex items-end gap-2">
              {keeper ? <TouchBtn label="🔔" sub={bellLeft > 0 ? `${Math.ceil(bellLeft / 1000)}초` : "종"} active={bellLeft <= 0} onDown={bell} aria="간지럼 종 치기" /> : onStage ? <TouchBtn label={routine?.icon ?? "🎵"} sub="인형 동작" active={!!routine} onDown={mimic} aria="인형 동작 하기" /> : <TouchBtn label="👀" sub="다음" onDown={cycle} aria="다른 인형 보기" />}
              <TouchBtn big label={keeper ? "🗝️" : onStage ? gag.icon : "🎭"} sub={primaryLabel} active={keeper ? hud.target && !dizzy : onStage ? canGag : prankLeft <= 0} onDown={primary} aria={primaryLabel} />
            </div>
          </>
        )}

        {needPointer && (
          <div className="absolute inset-0 z-30 flex cursor-pointer flex-col items-center justify-center gap-2 bg-black/50 text-center">
            <p className="text-lg font-bold text-white">🖱️ 화면을 클릭하면 시작</p>
            <p className="text-xs text-white/80">마우스로 둘러보기 · Esc로 마우스 풀기</p>
          </div>
        )}

        {/* 라운드 끝 · 결과 */}
        {snap.phase !== "play" && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-black/80 p-4 text-center text-white">
            <p className="text-2xl font-black sm:text-4xl">{over ? (myRank === 1 ? "🏆 내가 1등!" : `${myRank}등으로 끝났어요`) : snap.why === "swept" ? "🧺 모두 상자 속으로!" : snap.why === "gone" ? "🚪 인형들이 빠져나갔다!" : "⏰ 해가 떴다!"}</p>
            {!over && <p className="text-sm text-white/80">잠시 뒤 {snap.round < snap.rounds ? `${snap.round + 1}라운드 — 시계공은 ${snap.order[snap.round % snap.order.length] === mySeat ? "나!" : (names[snap.order[snap.round % snap.order.length]] ?? "다음 사람")}` : "최종 결과"}</p>}
            <table className="w-full max-w-lg text-left text-xs sm:text-sm">
              <thead>
                <tr className="text-white/60">
                  <th className="py-1 font-medium">이름</th>
                  <th className="font-medium">이번 라운드</th>
                  <th className="text-right font-medium">합계</th>
                </tr>
              </thead>
              <tbody>
                {order.map((p) => (
                  <tr key={p.seat} className={p.seat === mySeat ? "font-bold text-amber-200" : ""}>
                    <td className="py-1">
                      <span style={{ color: SEAT_COLORS[p.seat] }}>{SEAT_SYMBOLS[p.seat]}</span> {p.seat === mySeat ? "나" : (names[p.seat] ?? `${p.seat + 1}번`)}
                    </td>
                    <td>
                      {p.seat === snap.keeper.seat ? "🗝️ 시계공" : p.st === "out" ? "🚪 탈출" : p.st === "caught" ? "🧺 들킴" : "⏰ 안 들킴"} +{p.roundPts}
                    </td>
                    <td className="text-right tabular-nums">{p.score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {over && (
              <div className="flex gap-2">
                {onRestart && isHost && ended && (
                  <button type="button" onClick={onRestart} className="rounded-full bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-900 hover:bg-amber-400">
                    🔁 한 판 더
                  </button>
                )}
                <button type="button" onClick={onLeave} className="rounded-full border border-white/30 px-5 py-2.5 text-sm">
                  나가기
                </button>
              </div>
            )}
            {over && !isHost && ended && <p className="text-[11px] text-white/60">방장이 다시 시작하면 바로 이어져요.</p>}
            {over && practice && <p className="text-[11px] text-white/60">혼자 연습 기록도 내 기록에 남아요.</p>}
          </div>
        )}
      </div>

      {rulesOpen && <RulebookModal onClose={() => setRulesOpen(false)} />}
    </div>
  );
}

function turnCam(b: LocalBody, dx: number, dy: number, k: number) {
  b.camYaw -= dx * k;
  b.camPitch = Math.max(-0.12, Math.min(1.15, b.camPitch + dy * k));
}

function nearJar(j: number, b: LocalBody): boolean {
  return Math.hypot(JARS[j].x - b.x, JARS[j].z - b.z) <= JAR_RANGE;
}
