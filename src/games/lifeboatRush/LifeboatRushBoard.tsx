"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { impact } from "@/games/shared/impact";
import { BGM_BPM, HEART_STEPS, PHRASES, PHRASE_STEPS, getLifeboatRushSound } from "./lifeboatRushSound";
import {
  BOAT_LABELS,
  CALL_STYLE_INFO,
  HAT_INFO,
  INCIDENT_INFO,
  LIVES,
  MODE_INFO,
  PUSH_CD_MS,
  SCORE_ROUNDS,
  SEAT_COLORS,
  SEAT_COLOR_NAMES,
  SEAT_SYMBOLS,
  WANDER_BAR_MS,
  fmtSec,
} from "./data";
import { deckFor } from "./deck";
import Deck2D from "./Deck2D";
import type { SnapBuffer, Snap } from "./net";
import { aliveCount, canBet, inGame, lockFrac, type GameEvent, type PlayerInput, type PlayerState } from "./sim";
import type { SceneShared } from "./stage";
import RulebookModal from "./RulebookModal";
import type { FxItem } from "./three/Fx";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";

const DeckScene = dynamic(() => import("./three/DeckScene"), { ssr: false, loading: () => null });

/**
 * 딱 맞춰 타! 게임 화면 (룰북 §9~§11): 3D/2D 무대 + 이름표·보트 번호표 + HUD + 호출 숫자 + 조작(키보드·터치)
 * + 🐦 유령 갈매기 예측 + 최종 결과. 방장이든 손님이든 같은 스냅샷 버퍼를 그린다.
 * 보트 인원·잠금·판정은 방장이 확정한 값만 보여 준다.
 */

export interface LifeboatRushBoardProps {
  snap: Snap;
  buf: SnapBuffer;
  /** 처음 보는 이벤트 묶음 (방 컴포넌트가 버퍼에서 꺼내 준다) */
  fresh: { events: GameEvent[]; seq: number };
  mySeat: number;
  names: Record<number, string>;
  onInput: (inp: PlayerInput) => void;
  ended: boolean;
  isHost: boolean;
  onRestart?: () => void;
  onLeave: () => void;
  practice?: boolean;
  /** 연결 상태 안내 (방장 승계 중 등) */
  notice?: string | null;
}

type ViewMode = "3d" | "2d";
type Quality = "auto" | "high" | "low";
const VIEW_KEY = "lifeboat-rush:view";

function loadView(): { mode: ViewMode; quality: Quality } {
  try {
    const v = JSON.parse(window.localStorage.getItem(VIEW_KEY) ?? "{}");
    return { mode: v.mode === "2d" ? "2d" : "3d", quality: v.quality === "high" || v.quality === "low" ? v.quality : "auto" };
  } catch {
    return { mode: "3d", quality: "auto" };
  }
}

function saveView(v: { mode: ViewMode; quality: Quality }) {
  try {
    window.localStorage.setItem(VIEW_KEY, JSON.stringify(v));
  } catch {
    /* 저장 안 돼도 됨 */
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

const sym = (seat: number) => SEAT_SYMBOLS[seat % SEAT_SYMBOLS.length];
const col = (seat: number) => SEAT_COLORS[seat % SEAT_COLORS.length];

/* ── 입력 ───────────────────────────────────────────────────────────── */

const KEYS = {
  up: ["KeyW", "ArrowUp"],
  down: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  push: ["Space", "KeyK", "ShiftLeft", "ShiftRight", "KeyJ"],
};

function useControls(onInput: (inp: PlayerInput) => void, enabled: boolean, onLocalPush: () => void) {
  const held = useRef(new Set<string>());
  const stick = useRef<{ x: number; z: number } | null>(null);
  const counter = useRef(0);
  const bet = useRef(-1);
  const last = useRef<string>("");
  const lastSent = useRef(0);
  const cbRef = useRef(onInput);
  const pushRef = useRef(onLocalPush);
  useEffect(() => {
    cbRef.current = onInput;
    pushRef.current = onLocalPush;
  }, [onInput, onLocalPush]);

  const compute = useCallback((): PlayerInput => {
    const h = held.current;
    let mx = 0;
    let mz = 0;
    if (KEYS.left.some((k) => h.has(k))) mx -= 1;
    if (KEYS.right.some((k) => h.has(k))) mx += 1;
    if (KEYS.up.some((k) => h.has(k))) mz -= 1;
    if (KEYS.down.some((k) => h.has(k))) mz += 1;
    if (stick.current) {
      mx += stick.current.x;
      mz += stick.current.z;
    }
    const l = Math.hypot(mx, mz);
    if (l > 1) {
      mx /= l;
      mz /= l;
    }
    return { mx: Math.round(mx * 100) / 100, mz: Math.round(mz * 100) / 100, push: counter.current, bet: bet.current };
  }, []);

  const flush = useCallback(
    (force = false) => {
      const inp = compute();
      const key = JSON.stringify(inp);
      const now = performance.now();
      if (!force && key === last.current && now - lastSent.current < 250) return;
      last.current = key;
      lastSent.current = now;
      cbRef.current(inp);
    },
    [compute],
  );

  const push = useCallback(() => {
    counter.current += 1;
    pushRef.current();
    flush(true);
  }, [flush]);

  useEffect(() => {
    if (!enabled) return;
    const isTyping = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const all = Object.values(KEYS).flat();
      if (!all.includes(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      held.current.add(e.code);
      if (KEYS.push.includes(e.code)) push();
      else flush(true);
    };
    const up = (e: KeyboardEvent) => {
      if (!held.current.delete(e.code)) return;
      flush(true);
    };
    const blur = () => {
      held.current.clear();
      stick.current = null;
      flush(true);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    const id = window.setInterval(() => flush(false), 100);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      window.clearInterval(id);
    };
  }, [enabled, flush, push]);

  return {
    push,
    setStick: (v: { x: number; z: number } | null) => {
      stick.current = v;
      flush(true);
    },
    setBet: (b: number) => {
      bet.current = b;
      flush(true);
    },
  };
}

/* ── 터치 조이스틱 ─────────────────────────────────────────────────── */

function Joystick({ onMove }: { onMove: (v: { x: number; z: number } | null) => void }) {
  const base = useRef<{ x: number; y: number; id: number } | null>(null);
  const [knob, setKnob] = useState<{ bx: number; by: number; dx: number; dy: number } | null>(null);
  const R = 52;
  return (
    <div
      className="absolute bottom-0 left-0 z-20 h-[48%] w-[52%] touch-none select-none"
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
        let dx = e.clientX - b.x;
        let dy = e.clientY - b.y;
        const l = Math.hypot(dx, dy);
        if (l > R) {
          dx = (dx / l) * R;
          dy = (dy / l) * R;
        }
        setKnob((k) => (k ? { ...k, dx, dy } : k));
        const m = Math.min(1, l / R);
        onMove(l < 6 ? { x: 0, z: 0 } : { x: (dx / Math.max(1, Math.hypot(dx, dy))) * m, z: (dy / Math.max(1, Math.hypot(dx, dy))) * m });
      }}
      onPointerUp={(e) => {
        if (base.current?.id !== e.pointerId) return;
        base.current = null;
        setKnob(null);
        onMove(null);
      }}
      onPointerCancel={() => {
        base.current = null;
        setKnob(null);
        onMove(null);
      }}
    >
      {knob ? (
        <div className="pointer-events-none absolute" style={{ left: knob.bx - R, top: knob.by - R, width: R * 2, height: R * 2 }}>
          <div className="absolute inset-0 rounded-full border-2 border-white/40 bg-black/20" />
          <div className="absolute h-14 w-14 rounded-full border-2 border-white/80 bg-white/40" style={{ left: R - 28 + knob.dx, top: R - 28 + knob.dy }} />
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-6 left-6 flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-white/35 text-center text-[11px] font-semibold text-white/70">
          여기를 끌어
          <br />
          이동
        </div>
      )}
    </div>
  );
}

function CdButton({ label, sub, frac, onDown, ariaLabel, disabled }: { label: ReactNode; sub?: string; frac: number; onDown: () => void; ariaLabel: string; disabled?: boolean }) {
  const ready = frac >= 1 && !disabled;
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-disabled={!ready}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative flex touch-none select-none flex-col items-center justify-center rounded-full border-2 font-bold text-white shadow-lg ${ready ? "border-amber-200/80 bg-black/45" : "border-white/25 bg-black/30 text-white/45"}`}
      style={{ width: 80, height: 80 }}
    >
      {frac < 1 && !disabled && (
        <svg className="pointer-events-none absolute inset-0" viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="6" strokeDasharray={`${frac * 289} 289`} transform="rotate(-90 50 50)" />
        </svg>
      )}
      <span className="text-2xl leading-none">{label}</span>
      {sub && <span className="mt-0.5 text-[10px] leading-none">{sub}</span>}
    </button>
  );
}

/* ── 보드 ───────────────────────────────────────────────────────────── */

interface Banner {
  id: number;
  text: string;
  sub?: string;
  tone: "go" | "good" | "bad" | "info" | "warn";
}

interface Feed {
  id: number;
  text: ReactNode;
}

function SeatTag({ seat, names, me }: { seat: number; names: Record<number, string>; me: number }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold" style={{ color: col(seat) }}>
      <span aria-hidden>{sym(seat)}</span>
      <span className="max-w-[7rem] truncate text-white light:text-slate-900">{seat === me ? "나" : (names[seat] ?? `${seat + 1}번`)}</span>
    </span>
  );
}

/** 호출 숫자를 부르는 방식대로 보여 주기 */
function CallText({ snap, big }: { snap: Snap; big?: boolean }) {
  const c = snap.call;
  if (!c) return null;
  const style = snap.options.callStyle;
  const cls = big ? "text-6xl sm:text-7xl font-black" : "text-lg font-black";
  if (snap.phase === "call" && style === "horn") {
    // 📯 울린 만큼만 점이 켜진다 (아직 몇 번 울릴지는 안 보여 준다)
    return (
      <span className={`${cls} tracking-widest`} aria-label={`뱃고동 ${c.hornNext}번`}>
        {"●".repeat(Math.max(1, c.hornNext))}
      </span>
    );
  }
  if (snap.phase === "call" && style === "math") return <span className={cls}>{c.expr} 명!</span>;
  return <span className={cls}>{c.n}명!</span>;
}

export default function LifeboatRushBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, notice }: LifeboatRushBoardProps) {
  const [view, setView] = useState<{ mode: ViewMode; quality: Quality }>({ mode: "3d", quality: "auto" });
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  const [lowFps, setLowFps] = useState(false);
  const [rulebook, setRulebook] = useState(false);
  const [settings, setSettings] = useState(false);
  const [fx, setFx] = useState<FxItem[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [feed, setFeed] = useState<Feed[]>([]);
  const [flash, setFlash] = useState<{ id: number; tone: "good" | "bad" | "warn" } | null>(null);
  const [myBet, setMyBet] = useState<{ round: number; b: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const bannerSeq = useRef(0);
  const fxSeq = useRef(0);
  const shared = useRef<SceneShared>({ buf, mySeat, shake: 0, labels: [], boatLabels: [] });
  useEffect(() => {
    shared.current.buf = buf;
    shared.current.mySeat = mySeat;
  }, [buf, mySeat]);

  useEffect(() => {
    // 저장된 보기 설정·기기 종류는 마운트 뒤에 읽는다 (서버 렌더와 맞추기)
    /* eslint-disable react-hooks/set-state-in-effect */
    setView(loadView());
    setCanGl(webglOk());
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const geo = deckFor(snap.seatCount);
  const me = snap.players[mySeat];
  const meIn = !!me && inGame(snap, me);
  const mode = snap.options.mode;
  const c = snap.call;
  const sound = getLifeboatRushSound;
  const active = snap.phase === "wander" || snap.phase === "call" || snap.phase === "run";
  const runLeftMs = snap.phase === "run" ? Math.max(0, snap.phaseEnd - snap.t) : 0;
  const finalRound = mode !== "score" && aliveCount(snap) === 2 && snap.phase !== "gameOver";
  // BGM: 산책 0 · 호출·질주 1 · 마지막 3초·결승 2 · 판정 3 · 🐦 구경 중인 호출·질주 4 (심장박동 없이 차분하게)
  // 단, 🏁 결승(둘만 남음)은 구경하는 사람도 같이 조마조마하게 — 긴장 음악·맥동을 똑같이
  const spectating = !!me && !meIn && !finalRound;
  const rushing = snap.phase === "call" || snap.phase === "run";
  const bgmLevel = snap.phase === "judge" ? 3 : rushing ? (spectating ? 4 : finalRound || (snap.phase === "run" && runLeftMs <= 3000) ? 2 : 1) : 0;
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", bgmLevel);

  const showBanner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1500) => {
    const id = ++bannerSeq.current;
    setBanners((b) => [...b.slice(-2), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);

  const pushFeed = useCallback((text: ReactNode) => {
    const id = ++bannerSeq.current;
    setFeed((f) => [...f.slice(-4), { id, text }]);
    window.setTimeout(() => setFeed((f) => f.filter((x) => x.id !== id)), 5000);
  }, []);

  // 내가 누른 밀치기는 바로 소리 (방장 확인을 기다리지 않음)
  const onLocalPush = useCallback(() => {
    const p = snap.players[mySeat];
    if (!p || !inGame(snap, p)) return;
    const ok = snap.options.push && (snap.phase === "call" || snap.phase === "run") && snap.t >= p.pushCdAt - 150 && p.move === "none";
    if (!ok) sound().play("denied");
  }, [snap, mySeat, sound]);

  const controls = useControls(onInput, !ended, onLocalPush);

  const nm = useCallback((seat: number) => (seat === mySeat ? "나" : (names[seat] ?? `${seat + 1}번`)), [names, mySeat]);
  const boatCenter = useCallback((b: number) => geo.boats[b] ?? { cx: 0, cz: 0 }, [geo]);

  // 이번 호출이 난 시뮬 시각 (심장 맥동 박자의 기준 — 모든 기기가 같은 값)
  const callAtRef = useRef(0);
  // 새 이벤트 → 연출·소리·알림
  const lastFresh = useRef(0);
  useEffect(() => {
    if (fresh.seq === lastFresh.current) return;
    lastFresh.current = fresh.seq;
    const now = performance.now();
    const s = sound();
    const add: FxItem[] = [];
    const fxAt = (kind: FxItem["kind"], x: number, z: number, extra: Partial<FxItem> = {}) => add.push({ id: ++fxSeq.current, at: now, kind, x, z, ...extra });
    const mine = snap.players[mySeat];
    const near = (x: number, z: number, r: number) => !!mine && Math.hypot(mine.x - x, mine.z - z) < r;
    // 이벤트가 난 뒤 스냅샷이 여기 오기까지 흐른 시간만큼 배경음을 앞으로 (방장·손님 모두 같은 박자에)
    const SIXTEENTH_MS = 60_000 / BGM_BPM / 4;
    const lag = (at: number) => Math.max(0, snap.t - at) / SIXTEENTH_MS;
    // 새 스냅샷의 이벤트를 화면 효과·알림으로 옮기는 곳 — 이벤트 묶음마다 한 번만 돈다
    /* eslint-disable react-hooks/set-state-in-effect */
    for (const ev of fresh.events) {
      switch (ev.k) {
        case "go":
          s.play("go");
          break;
        case "wander":
          // 왈츠를 악절 첫머리부터 — 라운드마다 다음 악절, 결승은 반음이 미끄러지는 마지막 악절
          {
            const start = (ev.final ? PHRASES - 1 : (ev.round - 1) % PHRASES) * PHRASE_STEPS;
            const late = snap.t - ev.at;
            // 0.4초 넘게 늦게 받았으면(핑이 높음) 첫 음을 놓친 채 시작하지 않게, 앞 악절의 마지막 마디(긴 음·쉼표)를
            // 흘려보내고 다음 마디 첫 박에 가락을 시작한다 — 마디 박자는 그대로 방장과 맞는다
            const pos = late > 400 && late < WANDER_BAR_MS ? start - 12 + lag(ev.at) : start + lag(ev.at);
            s.seek((pos + PHRASES * PHRASE_STEPS) % (PHRASES * PHRASE_STEPS));
          }
          if (ev.final) {
            s.play("final");
            showBanner("🏁 결승!", "warn", "둘 중 먼저 보트에 타는 사람이 우승", 2400);
          } else showBanner(`🎵 ${ev.round}라운드`, "go", "댄스 원에서 흥 ⭐을 모으며 기다려요 — 언제 부를지 몰라요", 1700);
          break;
        case "call":
          // 심장박동 마디를 호출 순간부터 (소리를 끈 사람의 맥동도 같은 기준으로 뛴다)
          callAtRef.current = ev.at;
          s.seek(lag(ev.at));
          s.play("call");
          setFlash({ id: ev.id, tone: "warn" });
          shared.current.shake = Math.max(shared.current.shake, 0.25);
          if (ev.incident) {
            const info = INCIDENT_INFO[ev.incident];
            pushFeed(
              <>
                <b className="text-sky-300">
                  {info.emoji} {info.name}
                </b>{" "}
                {info.desc}
              </>,
            );
            if (ev.incident === "hats" && mine && mine.hat >= 0) {
              s.play("hat");
              showBanner(`🎩 나는 ${HAT_INFO[mine.hat].symbol} ${HAT_INFO[mine.hat].name}`, "info", "같은 모자끼리만 보트가 잠겨요", 2600);
            } else showBanner(`${info.emoji} ${info.name}`, "info", info.desc, 2600);
          }
          break;
        case "horn":
          s.play("horn", snap.options.callStyle === "horn" ? 0 : 1);
          break;
        case "doors":
          s.play("doors");
          for (const b of ev.open) {
            const g = geo.boats[b];
            if (g) fxAt("door", g.dx * (g.doorD - 0.4), g.dz * (g.doorD - 0.4));
          }
          showBanner(`🚪 ${ev.open.length}척이 열렸어요!`, "go", `${snap.call?.n ?? ""}명씩 — 딱 맞으면 문이 잠겨요`, 1300);
          break;
        case "enter":
          if (ev.s === mySeat) {
            s.play("enter");
            const bc = boatCenter(ev.b);
            fxAt("enter", bc.cx, bc.cz, { color: col(ev.s) });
          } else if (mine && mine.pod === ev.b) s.play("enter");
          break;
        case "leave":
          if (ev.s === mySeat || (mine && mine.pod === ev.b)) s.play("leave");
          break;
        case "lock": {
          const bc = boatCenter(ev.b);
          fxAt("lock", bc.cx, bc.cz);
          const mineIn = ev.seats.includes(mySeat);
          s.play("lock", mineIn ? 1 : 0);
          if (mineIn) {
            setFlash({ id: ev.id, tone: "good" });
            impact("thump", { power: 0.5, dealt: true, camera: true, flash: "#86efac", silent: true });
            showBanner("🔒 탔어요! 문이 잠겼어요", "good", ev.last === mySeat ? "🚌 막차로 딱 맞췄어요" : "이번 라운드는 안전해요", 1500);
          }
          pushFeed(
            <>
              <b className="text-emerald-300">
                🔒 {BOAT_LABELS[ev.b]} 잠김
              </b>{" "}
              {ev.seats.map((q) => (
                <span key={q} aria-hidden style={{ color: col(q) }}>
                  {sym(q)}
                </span>
              ))}
              {ev.seats.length > 1 && (
                <>
                  {" "}· 막차 <SeatTag seat={ev.last} names={names} me={mySeat} />
                </>
              )}
            </>,
          );
          break;
        }
        case "unlock": {
          const bc = boatCenter(ev.b);
          fxAt("door", bc.cx, bc.cz, { color: "#f97316" });
          if (mine && mine.pod === ev.b) s.play("unlock");
          break;
        }
        case "leak": {
          const bc = boatCenter(ev.b);
          fxAt("leak", bc.cx, bc.cz);
          s.play("leak");
          const inside = mine && mine.pod === ev.b;
          showBanner(`🕳️ ${BOAT_LABELS[ev.b]} 보트에 구멍!`, inside ? "bad" : "warn", inside ? "이 보트는 못 버텨요 — 빨리 나와요!" : "그 보트는 가라앉아요", 1800);
          if (inside) impact("splat", { power: 0.5, hurt: true, camera: true, silent: true });
          break;
        }
        case "correction":
          s.play("correction");
          setFlash({ id: ev.id, tone: "warn" });
          showBanner(`🔁 아니, ${ev.n}명!`, "warn", `${ev.from}명 → ${ev.n}명 — 잠긴 보트도 다시 열렸어요`, 2200);
          break;
        case "waveWarn":
          s.play("waveWarn");
          showBanner("🌊 큰 파도가 와요!", "warn", "화살표 쪽으로 미끄러져요 — 보트 안은 괜찮아요", 1600);
          break;
        case "wave":
          s.play("wave");
          fxAt("wave", 0, 0);
          shared.current.shake = Math.max(shared.current.shake, 0.7);
          if (mine && mine.pod < 0 && inGame(snap, mine)) impact("rumble", { power: 0.6, camera: true, silent: true });
          break;
        case "push":
          if (ev.hit < 0 && ev.s === mySeat) s.play("push");
          break;
        case "shove": {
          const mineHit = ev.a === mySeat || ev.b === mySeat;
          fxAt("shove", ev.x, ev.z, { color: col(ev.a) });
          if (mineHit || near(ev.x, ev.z, 5)) s.play("shove", mineHit ? 1 : 0);
          if (mineHit) {
            shared.current.shake = Math.max(shared.current.shake, ev.b === mySeat ? 0.45 : 0.25);
            impact("thump", { power: 0.7, hurt: ev.b === mySeat, dealt: ev.a === mySeat, camera: true, silent: true });
          }
          break;
        }
        case "kick": {
          const g = geo.boats[ev.boat];
          if (g) fxAt("kick", g.dx * g.doorD, g.dz * g.doorD);
          s.play("kick");
          if (ev.b === mySeat) showBanner("😵 보트 밖으로 밀려났어요!", "bad", `${nm(ev.a)}이(가) 밀었어요`, 1400);
          pushFeed(
            <>
              <SeatTag seat={ev.a} names={names} me={mySeat} /> <span className="text-rose-300">🤚 밀어냄</span> <SeatTag seat={ev.b} names={names} me={mySeat} /> ({BOAT_LABELS[ev.boat]})
            </>,
          );
          break;
        }
        case "bump":
          fxAt("bump", ev.x, ev.z);
          if (ev.p > 3.5 && (ev.a === mySeat || ev.b === mySeat || near(ev.x, ev.z, 4))) s.play("bump", ev.p);
          if (ev.p > 4 && (ev.a === mySeat || ev.b === mySeat)) impact("thump", { power: Math.min(1, ev.p / 9), camera: true, silent: true });
          break;
        case "judge": {
          s.play("judge");
          const mineSaved = ev.saved.includes(mySeat);
          const mineFailed = ev.failed.includes(mySeat);
          const mineOut = ev.out.includes(mySeat);
          window.setTimeout(() => {
            if (ev.void) {
              s.play("void");
              return;
            }
            // 0.65초 뒤라 위의 add 묶음은 이미 넘어갔다 — 여기서 바로 넣는다 (예전엔 금빛 폭죽이 안 보였다)
            const at = performance.now();
            const saved: FxItem[] = ev.boats.map((b) => {
              const bc = boatCenter(b);
              return { id: ++fxSeq.current, at, kind: "saved" as const, x: bc.cx, z: bc.cz };
            });
            if (saved.length) setFx((f) => [...f.filter((x) => at - x.at < 2200), ...saved].slice(-60));
            if (mineSaved) s.play("saved");
            else if (ev.boats.length) s.play("savedOther");
            if (snap.call) for (const b of snap.call.open) if (!ev.boats.includes(b)) s.play("sink");
          }, 650);
          if (ev.out.length) window.setTimeout(() => s.play("splash"), 1500);
          if (ev.void) showBanner("😮 모두 못 탔어요 — 무효!", "info", "이번 라운드는 아무도 탈락하지 않아요", 2200);
          else if (mineSaved) {
            showBanner("🛟 살았다!", "good", mode === "score" ? "+1점" : `남은 사람 ${ev.saved.length}명`, 2200);
            setFlash({ id: ev.id, tone: "good" });
          } else if (mineFailed) {
            setFlash({ id: ev.id, tone: "bad" });
            if (mineOut) {
              window.setTimeout(() => {
                s.play("out");
                s.play("gull");
              }, 900);
              showBanner("🌊 풍덩… 탈락!", "bad", "🐦 유령 갈매기가 되어 어느 보트가 살아남을지 맞혀요", 2600);
              impact("smash", { power: 0.8, hurt: true, camera: true, silent: true });
            } else if (mode === "lives") {
              s.play("lifeLost");
              showBanner(`💔 목숨 −1`, "bad", `남은 목숨 ${"❤️".repeat(Math.max(0, mine?.lives ?? 0))}`, 2200);
            } else showBanner("😢 못 탔어요", "bad", "이번 라운드는 0점", 2000);
          }
          if (!ev.void && ev.out.length)
            pushFeed(
              <>
                🌊 탈락{" "}
                {ev.out.map((q) => (
                  <SeatTag key={q} seat={q} names={names} me={mySeat} />
                ))}
              </>,
            );
          break;
        }
        case "bet":
          if (ev.s === mySeat) s.play("bet");
          break;
        case "betWin":
          if (ev.s === mySeat) {
            s.play("betWin");
            showBanner("🐦 예측 적중! +1", "good", `${BOAT_LABELS[ev.b]} 보트가 살아남았어요`, 1600);
          }
          break;
        case "over":
          s.play(snap.ranks?.[mySeat] === 1 ? "victory" : "defeat");
          break;
        default:
          break;
      }
    }
    if (add.length) setFx((f) => [...f.filter((x) => now - x.at < 2200), ...add].slice(-60));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [fresh, snap, mySeat, names, pushFeed, showBanner, sound, geo, boatCenter, nm, mode]);

  // 끝난 연출은 다음 이벤트를 기다리지 않고 치운다 (숨겨진 채 매 프레임 도는 조각이 쌓이지 않게)
  useEffect(() => {
    if (fx.length === 0) return;
    const id = window.setTimeout(() => setFx((f) => f.filter((x) => performance.now() - x.at < 2200)), 2400);
    return () => window.clearTimeout(id);
  }, [fx]);

  // 화면 가장자리 번쩍임 (소리 없이도 보이게)
  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 650);
    return () => window.clearTimeout(id);
  }, [flash]);

  // 카운트다운 3·2·1
  const countLeft = snap.phase === "countdown" ? Math.ceil((snap.phaseEnd - snap.t) / 1000) : 0;
  const lastCount = useRef(0);
  useEffect(() => {
    if (countLeft > 0 && countLeft <= 3 && countLeft !== lastCount.current) sound().play("tick");
    lastCount.current = countLeft;
  }, [countLeft, sound]);

  // 질주 마지막 3초 똑딱
  const runSec = Math.ceil(runLeftMs / 1000);
  const lastClock = useRef(0);
  useEffect(() => {
    if (snap.phase === "run" && runSec <= 3 && runSec > 0 && runSec !== lastClock.current) sound().play("clock", runSec);
    lastClock.current = runSec;
  }, [runSec, snap.phase, sound]);

  // 내 보트 잠금 게이지: 똑딱 + 끊기면 "뚝"
  const myPod = meIn && me ? me.pod : -1;
  const myGauge = myPod >= 0 && snap.phase === "run" && snap.boats[myPod]?.state === "open" ? lockFrac(snap, myPod) : 0;
  const gaugeStep = Math.floor(myGauge * 4);
  const lastGauge = useRef(0);
  const gaugeHinted = useRef(false);
  useEffect(() => {
    if (gaugeStep > 0 && gaugeStep !== lastGauge.current && gaugeStep < 4) sound().play("gauge", gaugeStep / 4);
    if (gaugeStep === 0 && lastGauge.current > 0 && myPod >= 0 && snap.boats[myPod]?.state === "open") {
      sound().play("gaugeBreak");
      // 한 판에 한 번: 왜 게이지가 0이 됐는지 글로 (처음 하는 사람은 소리만으론 모름)
      if (!gaugeHinted.current) {
        gaugeHinted.current = true;
        showBanner("🔄 잠금 게이지가 처음부터!", "info", "누가 들어오거나 나가서 인원이 바뀌었어요 — 딱 맞는 채로 1.2초", 2200);
      }
    }
    lastGauge.current = gaugeStep;
  }, [gaugeStep, myPod, snap.boats, sound, showBanner]);

  // 밀치기 다시 쓸 수 있게 되면 띵 (밀치기 단계에서만)
  const pushReady = !!me && meIn && snap.options.push && (snap.phase === "call" || snap.phase === "run") && snap.t >= me.pushCdAt;
  const lastReady = useRef(true);
  useEffect(() => {
    if (pushReady && !lastReady.current) sound().play("ready");
    lastReady.current = pushReady;
  }, [pushReady, sound]);

  // 내 발소리 + 🎶 흥 ⭐ (1초마다)
  const moving = !!me && meIn && active && Math.hypot(me.vx, me.vz) > 1.2;
  useEffect(() => {
    if (!moving) return;
    const id = window.setInterval(() => sound().play("step"), 290);
    return () => window.clearInterval(id);
  }, [moving, sound]);
  const danceSec = me ? Math.floor(me.stats.danceMs / 1000) : 0;
  const lastDance = useRef(danceSec);
  useEffect(() => {
    if (danceSec > lastDance.current && snap.phase === "wander") sound().play("dance");
    lastDance.current = danceSec;
  }, [danceSec, snap.phase, sound]);

  const uiClick = useCallback(() => sound().play("ui"), [sound]);

  // 전체화면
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
  const quality: "high" | "low" = noteActiveTier(view.quality === "auto" ? (touch || lowFps ? "low" : openTier) : view.quality);
  // 3D 무대는 memo — 매 렌더 새 함수를 넘기면 그 memo가 무너진다
  const onFps = useCallback((f: number) => {
    if (f < 28) setLowFps(true);
  }, []);
  const use3d = view.mode === "3d" && canGl;
  const cdFrac = (until: number, total: number) => (snap.t >= until ? 1 : Math.max(0, 1 - (until - snap.t) / total));
  const order = useMemo(() => {
    const key = (p: PlayerState) => (mode === "score" ? p.stats.survived * 1000 : (p.alive ? 10000 : 0) + (mode === "lives" ? p.lives * 1000 : 0) + p.outRound * 10) + p.stats.danceMs / 1e6;
    return [...snap.players].sort((a, b) => key(b) - key(a) || a.seat - b.seat);
  }, [snap.players, mode]);
  const roundLabel = mode === "score" ? `${snap.round}/${SCORE_ROUNDS}라운드` : `${snap.round}라운드`;
  const iCanBet = !!me && !meIn && canBet(snap, mySeat);
  const betNow = myBet && myBet.round === snap.round ? myBet.b : -1;

  const phaseText =
    snap.phase === "countdown"
      ? "준비"
      : snap.phase === "wander"
        ? "🎵 산책 중 — 언제 부를지 몰라요"
        : snap.phase === "call"
          ? "📢 호출!"
          : snap.phase === "run"
            ? runLeftMs > 0
              ? `🏃 남은 ${fmtSec(runLeftMs)}초`
              : "🚪 문 닫히는 중!"
            : snap.phase === "judge"
              ? "⚖️ 판정"
              : "끝";

  return (
    <div className="flex flex-col gap-2">
      {/* 위 HUD */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700">
        <span className="font-bold text-white light:text-slate-900">
          {MODE_INFO[mode].emoji} {MODE_INFO[mode].name} · {roundLabel}
          {practice && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
        </span>
        <span className="tabular-nums">{phaseText}</span>
        <span className="tabular-nums">{mode === "score" ? `👥 ${snap.seatCount}명` : `🛟 남은 ${aliveCount(snap)}명`}</span>
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              uiClick();
              setRulebook(true);
            }}
            className="rounded-full border border-white/15 px-2.5 py-1 light:border-slate-300"
          >
            📖 룰북
          </button>
          <button
            type="button"
            onClick={() => {
              uiClick();
              setSettings((v) => !v);
            }}
            className="rounded-full border border-white/15 px-2.5 py-1 light:border-slate-300"
            aria-expanded={settings}
            aria-label="보기 설정"
          >
            ⚙️
          </button>
        </span>
      </div>
      {settings && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white/70 light:border-slate-200 light:bg-white light:text-slate-600">
          보기
          {(["3d", "2d"] as ViewMode[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={m === "3d" && !canGl}
              onClick={() => {
                uiClick();
                const v = { ...view, mode: m };
                setView(v);
                saveView(v);
              }}
              className={`rounded-full border px-2.5 py-1 ${view.mode === m ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 light:border-slate-300"}`}
            >
              {m === "3d" ? "🎥 3D" : "🗺️ 2D 위에서"}
            </button>
          ))}
          <span className="ml-2">화질</span>
          {(["auto", "high", "low"] as Quality[]).map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                uiClick();
                const v = { ...view, quality: q };
                setView(v);
                saveView(v);
              }}
              className={`rounded-full border px-2.5 py-1 ${view.quality === q ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 light:border-slate-300"}`}
            >
              {q === "auto" ? "자동" : q === "high" ? "높음" : "낮음(빠름)"}
            </button>
          ))}
          {!canGl && <span className="text-amber-300">이 기기는 3D(WebGL)를 지원하지 않아 2D로 보여요</span>}
        </div>
      )}

      {/* 점수판 */}
      <div className="flex flex-wrap gap-1.5">
        {order.map((p) => {
          const live = inGame(snap, p);
          return (
            <div
              key={p.seat}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${p.seat === mySeat ? "border-white/50 bg-white/10 light:border-slate-500 light:bg-slate-100" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"} ${live ? "" : "opacity-55"}`}
              title={`${SEAT_COLOR_NAMES[p.seat % SEAT_COLOR_NAMES.length]} ${sym(p.seat)}`}
            >
              <SeatTag seat={p.seat} names={names} me={mySeat} />
              {p.bot && <span className="text-[10px] text-white/55 light:text-slate-400">{p.away ? "🤖대신" : "🤖"}</span>}
              {mode === "lives" && live && <span aria-label={`목숨 ${p.lives}`}>{"❤️".repeat(p.lives)}</span>}
              {mode === "score" && <b className="tabular-nums text-amber-200 light:text-amber-700">✓{p.stats.survived}</b>}
              {!live && <span aria-label={`${p.outRound}라운드 탈락`}>🐦 R{p.outRound}</span>}
              {p.lastResult === 1 && snap.phase === "judge" && <span aria-label="생존">🛟</span>}
              {p.lastResult === 0 && snap.phase === "judge" && <span aria-label="실패">🌊</span>}
              <span className="tabular-nums text-[10px] text-violet-200 light:text-violet-700" aria-label="흥">
                ⭐{Math.floor(p.stats.danceMs / 1000)}
              </span>
              {p.gull > 0 && <span className="text-[10px]">🐦{p.gull}</span>}
            </div>
          );
        })}
      </div>

      {/* 무대 */}
      <div
        ref={stageRef}
        className={`relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0b2a4a] select-none light:border-slate-200 ${full ? "fixed inset-0 z-[80] h-[100dvh] w-screen rounded-none border-0" : touch ? "h-[64svh] min-h-[340px]" : "aspect-[16/10] max-h-[76vh]"}`}
      >
        {use3d ? <DeckScene shared={shared} names={names} seatCount={snap.seatCount} quality={quality} fx={fx} onFps={onFps} mySeat={mySeat} /> : <Deck2D shared={shared} />}

        {/* 🎵 산책 중 마디 진행 (소리를 끈 사람도 음악이 어디쯤인지 알게) */}
        {snap.phase === "wander" && !ended && <BarMeter phaseStart={snap.phaseStart} shared={shared} />}

        {/* 💓 심장박동 맥동 (소리를 꺼도 긴장 단계가 보이게) — 살아 있는 사람의 호출·질주 중에만 */}
        {rushing && !spectating && !ended && <HeartPulse level={bgmLevel === 2 ? 2 : 1} callAt={callAtRef} shared={shared} />}

        {/* 번쩍임 (소리 없이도 보이게) */}
        {flash && (
          <div
            key={flash.id}
            className={`pointer-events-none absolute inset-0 z-10 animate-[lr-flash_0.65s_ease-out] ${flash.tone === "good" ? "shadow-[inset_0_0_80px_24px_rgba(74,222,128,0.7)]" : flash.tone === "bad" ? "shadow-[inset_0_0_80px_24px_rgba(244,63,94,0.7)]" : "shadow-[inset_0_0_80px_24px_rgba(250,204,21,0.7)]"}`}
          />
        )}

        {/* 보트 번호표 (위치는 무대가 매 프레임 옮김) */}
        <div className="pointer-events-none absolute inset-0 z-10">
          {geo.boats.map((b) => {
            const bs = snap.boats[b.i];
            const st = bs?.state ?? "closed";
            const open = !!c && c.open.includes(b.i);
            const showCount = snap.phase === "run" || snap.phase === "judge" || (open && snap.phase === "call");
            const frac = st === "open" ? lockFrac(snap, b.i) : 0;
            const tone =
              st === "locked" || st === "saved"
                ? "bg-emerald-600/90 border-emerald-200"
                : st === "leaky"
                  ? "bg-sky-700/90 border-sky-200"
                  : st === "sunk"
                    ? "bg-slate-800/80 border-slate-500"
                    : open
                      ? "bg-amber-500/90 border-amber-100 text-slate-950"
                      : "bg-black/55 border-white/20";
            const icon = st === "locked" ? "🔒" : st === "saved" ? "🛟" : st === "leaky" ? "🕳️" : st === "sunk" ? "✗" : open ? (snap.phase === "call" ? "⏳" : "🚪") : "";
            return (
              <div
                key={b.i}
                ref={(el) => {
                  shared.current.boatLabels[b.i] = el;
                }}
                className="absolute top-0 left-0"
                style={{ display: "none" }}
              >
                <div className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold text-white shadow ${tone}`}>
                  <span>{BOAT_LABELS[b.i]}</span>
                  {icon && <span aria-hidden>{icon}</span>}
                  {showCount && open && c && (
                    <span className="tabular-nums">
                      {bs?.occ ?? 0}/{snap.phase === "call" && snap.options.callStyle !== "number" ? "?" : c.n}
                    </span>
                  )}
                  {frac > 0 && <span className="tabular-nums">{Math.round(frac * 100)}%</span>}
                  {c?.hats && open && snap.phase !== "wander" && <HatMix snap={snap} b={b.i} />}
                </div>
              </div>
            );
          })}
        </div>

        {/* 이름표 */}
        <div className="pointer-events-none absolute inset-0 z-10">
          {snap.players.map((p) => {
            const lockedIn = p.pod >= 0 && (snap.boats[p.pod]?.state === "locked" || snap.boats[p.pod]?.state === "saved");
            return (
              <div
                key={p.seat}
                ref={(el) => {
                  shared.current.labels[p.seat] = el;
                }}
                className="absolute top-0 left-0 flex flex-col items-center gap-0.5 whitespace-nowrap"
                style={{ display: "none" }}
              >
                <div className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold text-white shadow ${lockedIn ? "bg-emerald-700/85" : "bg-black/55"}`}>
                  <span style={{ color: col(p.seat) }} aria-hidden>
                    {sym(p.seat)}
                  </span>
                  {p.hat >= 0 && <HatChip hat={p.hat} />}
                  <span className="max-w-[5.5rem] truncate">{p.seat === mySeat ? "나" : (names[p.seat] ?? `${p.seat + 1}번`)}</span>
                  {mode === "lives" && <span className="text-[9px]">{"❤️".repeat(p.lives)}</span>}
                  {lockedIn && <span aria-label="안전">🔒</span>}
                  {p.move === "stagger" && <span aria-label="휘청">💫</span>}
                </div>
                {p.seat === mySeat && <div className="h-0 w-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-white" />}
              </div>
            );
          })}
        </div>

        {/* 알림판 */}
        <div className="pointer-events-none absolute top-2 right-2 z-20 flex max-w-[62%] flex-col items-end gap-1">
          {feed.map((f) => (
            <div key={f.id} className="rounded-lg bg-black/60 px-2 py-1 text-[11px] text-white shadow">
              {f.text}
            </div>
          ))}
        </div>

        {/* 호출 숫자 (질주 중에도 위에 계속) */}
        {c && (snap.phase === "call" || snap.phase === "run") && (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-col items-center gap-1 px-3">
            <div className={`rounded-2xl px-5 py-1.5 text-center text-white shadow-2xl ${snap.phase === "call" ? "animate-[lr-pop_0.35s_ease-out] bg-rose-600/90" : "bg-slate-950/70"}`}>
              <CallText snap={snap} big={snap.phase === "call"} />
              {c.hats && (
                <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[12px] font-bold">
                  🎩 같은 모자끼리!
                  {me && me.hat >= 0 && meIn && (
                    <span className="inline-flex items-center gap-1">
                      · 나는 <HatChip hat={me.hat} big />
                    </span>
                  )}
                </div>
              )}
            </div>
            {finalRound && !meIn && (
              <div className="rounded-full bg-amber-400/90 px-3 py-0.5 text-[11px] font-bold text-slate-950 shadow">🏁 결승 관전 중 — 두 사람 중 누가 먼저 탈까?</div>
            )}
            {snap.phase === "run" && (
              <div className="h-1.5 w-40 overflow-hidden rounded-full bg-white/20">
                <div className={`h-full ${runLeftMs <= 3000 ? "bg-rose-500" : "bg-amber-300"}`} style={{ width: `${Math.round((runLeftMs / geo.runMs) * 100)}%` }} />
              </div>
            )}
          </div>
        )}

        {/* 배너 */}
        <div className="pointer-events-none absolute inset-x-0 top-[22%] z-20 flex flex-col items-center gap-2 px-3">
          {snap.phase === "countdown" && (
            <div className="flex flex-col items-center">
              <span className="text-sm font-bold text-white drop-shadow">
                {MODE_INFO[mode].emoji} {MODE_INFO[mode].name} · {CALL_STYLE_INFO[snap.options.callStyle].emoji} {CALL_STYLE_INFO[snap.options.callStyle].name}
              </span>
              <span key={countLeft} className="animate-[lr-pop_0.5s_ease-out] text-7xl font-black text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.35)]">
                {countLeft}
              </span>
              <span className="mt-1 max-w-sm rounded-full bg-black/50 px-3 py-1 text-center text-xs text-white">
                {touch ? "왼쪽을 끌어 이동 · 🤚 밀치기" : "WASD/방향키 이동 · Space 밀치기"} — 숫자를 부르면 딱 그 인원만 보트에!
              </span>
            </div>
          )}
          {banners.map((b) => (
            <div
              key={b.id}
              className={`animate-[lr-pop_0.4s_ease-out] rounded-2xl px-5 py-2 text-center shadow-xl ${b.tone === "go" ? "bg-amber-300 text-slate-900" : b.tone === "good" ? "bg-emerald-500 text-slate-950" : b.tone === "bad" ? "bg-rose-600 text-white" : b.tone === "warn" ? "bg-sky-500 text-slate-950" : "bg-slate-900/85 text-white"}`}
            >
              <div className="text-lg font-black">{b.text}</div>
              {b.sub && <div className="text-[11px] font-semibold opacity-90">{b.sub}</div>}
            </div>
          ))}
        </div>

        {/* 내 상태 (소리 없이도 보이게) */}
        {meIn && me && snap.phase === "run" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-[28%] z-20 mx-auto w-fit rounded-full px-3 py-1 text-xs font-bold text-white shadow">
            {myPod < 0 ? (
              <span className="rounded-full bg-slate-900/85 px-3 py-1">🚪 열린 보트(노란 표)에 {c?.n}명이 되게 타요</span>
            ) : snap.boats[myPod]?.state === "locked" ? (
              <span className="rounded-full bg-emerald-600/90 px-3 py-1">🔒 안전 — 판정을 기다려요</span>
            ) : snap.boats[myPod]?.state === "leaky" ? (
              <span className="animate-pulse rounded-full bg-sky-600/90 px-3 py-1">🕳️ 구멍 난 보트! 다른 보트로</span>
            ) : (
              <span className={`rounded-full px-3 py-1 ${(snap.boats[myPod]?.occ ?? 0) > (c?.n ?? 0) ? "animate-pulse bg-rose-600/90" : "bg-slate-900/85"}`}>
                {BOAT_LABELS[myPod]} 안 {snap.boats[myPod]?.occ ?? 0}/{c?.n} {(snap.boats[myPod]?.occ ?? 0) > (c?.n ?? 0) ? "— 넘쳤어요! 누군가 나가야 해요" : (snap.boats[myPod]?.occ ?? 0) < (c?.n ?? 0) ? "— 더 와야 해요" : `— 잠그는 중 ${Math.round(myGauge * 100)}%`}
              </span>
            )}
          </div>
        )}

        {/* 🐦 유령 갈매기 예측 */}
        {!meIn && me && (snap.phase === "call" || snap.phase === "run" || snap.phase === "judge") && c && (
          <div className="absolute inset-x-0 bottom-3 z-30 mx-auto flex w-fit max-w-[94%] flex-col items-center gap-1 rounded-2xl bg-slate-950/80 px-3 py-2 text-xs text-white shadow-xl">
            <span className="font-bold">🐦 유령 갈매기 — 어느 보트가 살아남을까? (갈매기 점수 {me.gull})</span>
            <div className="flex flex-wrap justify-center gap-1.5">
              {c.open.map((b) => (
                <button
                  key={b}
                  type="button"
                  disabled={!iCanBet}
                  onClick={() => {
                    uiClick();
                    controls.setBet(b);
                    setMyBet({ round: snap.round, b });
                  }}
                  className={`min-h-10 min-w-12 rounded-xl border px-3 py-1.5 font-bold ${betNow === b ? "border-amber-300 bg-amber-400 text-slate-950" : "border-white/25 bg-white/10"} ${iCanBet ? "" : "opacity-60"}`}
                >
                  {BOAT_LABELS[b]}
                </button>
              ))}
            </div>
            {!iCanBet && snap.phase !== "judge" && <span className="text-[10px] text-white/60">예측은 문이 열리고 3초까지만</span>}
          </div>
        )}

        {/* 최종 결과 */}
        {snap.phase === "gameOver" && <FinalPanel snap={snap} names={names} mySeat={mySeat} />}

        <Coach snap={snap} mySeat={mySeat} />

        {notice && <div className="absolute inset-x-0 top-12 z-30 mx-auto w-fit rounded-full bg-amber-500/90 px-3 py-1 text-xs font-bold text-slate-900">{notice}</div>}

        {/* 전체화면 */}
        <button
          type="button"
          onClick={() => {
            uiClick();
            toggleFull();
          }}
          className="absolute top-2 left-2 z-30 rounded-full bg-black/45 px-2.5 py-1 text-xs text-white"
          aria-label={full ? "전체화면 끄기" : "전체화면"}
        >
          {full ? "↙ 작게" : "⛶ 크게"}
        </button>

        {/* 터치 조작 */}
        {touch && !ended && active && me && meIn && (
          <>
            <Joystick onMove={controls.setStick} />
            {snap.options.push && (
              <div className="absolute right-3 bottom-3 z-20">
                <CdButton label="🤚" sub="밀치기" ariaLabel="밀치기" frac={cdFrac(me.pushCdAt, PUSH_CD_MS)} disabled={snap.phase === "wander"} onDown={() => controls.push()} />
              </div>
            )}
          </>
        )}
      </div>

      {/* 내 상태 + 키 안내 */}
      {me && snap.phase !== "gameOver" && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/70 light:border-slate-200 light:bg-white light:text-slate-600">
          {meIn ? (
            <>
              {snap.options.push && <Meter label="🤚 밀치기" frac={snap.phase === "wander" ? 0 : cdFrac(me.pushCdAt, PUSH_CD_MS)} note={snap.phase === "wander" ? "산책 중엔 못 밀어요" : undefined} />}
              <span>⭐ 흥 {Math.floor(me.stats.danceMs / 1000)}초 (동점 판정{mode === "score" ? "·점수전 보조" : ""})</span>
              {mode === "lives" && <span>❤️ 목숨 {me.lives}/{LIVES}</span>}
              {me.hat >= 0 && (
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  🎩 내 모자 <HatChip hat={me.hat} big /> {HAT_INFO[me.hat].name}
                </span>
              )}
            </>
          ) : (
            <span>🐦 탈락해서 유령 갈매기예요 — 매 라운드 살아남을 보트를 맞혀 갈매기 점수를 모아요</span>
          )}
          {!touch && <span className="text-white/55 light:text-slate-400">WASD/방향키 이동 · Space/K/Shift 밀치기</span>}
          {finalRound && <b className="text-amber-200 light:text-amber-700">🏁 결승 — 1명! 보트 1척</b>}
        </div>
      )}

      {(ended || snap.phase === "gameOver") && (
        <div className="flex justify-center gap-2">
          <button type="button" onClick={onLeave} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-white/70 light:border-slate-300 light:text-slate-600">
            나가기
          </button>
          {isHost && onRestart && (
            <button type="button" onClick={onRestart} className="rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-amber-300">
              다시하기
            </button>
          )}
        </div>
      )}

      {rulebook && <RulebookModal onClose={() => setRulebook(false)} />}
      <style>{`
        @keyframes lr-pop { 0% { transform: scale(0.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes lr-flash { 0% { opacity: 1 } 100% { opacity: 0 } }
      `}</style>
    </div>
  );
}

/**
 * 🎵 산책 중 마디 진행: 악절(4마디)의 몇째 마디인지 점 4개 + 박마다 살짝 반짝 — 소리를 켠 사람이 듣는 정보
 * (악절이 끝나 간다)를 소리를 끈 사람도 보게. 호출이 언제인지는 보여 주지 않는다(소리로도 모른다).
 * 산책 시작은 악절 첫머리(배경음 seek와 같은 기준)라 방장 시계로 경과 시간만 세면 된다. rAF에서 DOM만 바꾼다.
 */
function BarMeter({ phaseStart, shared }: { phaseStart: number; shared: { current: SceneShared } }) {
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  useEffect(() => {
    let id = 0;
    const beatMs = WANDER_BAR_MS / 3;
    const tick = () => {
      const el = Math.max(0, shared.current.buf.hostNow(performance.now()) - phaseStart);
      const bar = Math.floor(el / WANDER_BAR_MS) % 4;
      const beatK = Math.exp(-((el % beatMs) / beatMs) * 4);
      dots.current.forEach((d, i) => {
        if (!d) return;
        d.style.opacity = i < bar ? "0.75" : i === bar ? (0.55 + 0.45 * beatK).toFixed(2) : "0.2";
        d.style.transform = i === bar ? `scale(${(1 + 0.35 * beatK).toFixed(2)})` : "scale(1)";
      });
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [phaseStart, shared]);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-3 z-10 mx-auto flex w-fit items-center gap-1.5 rounded-full bg-black/30 px-2.5 py-1 text-[11px] text-white/70">
      <span>♪</span>
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          ref={(e) => {
            dots.current[i] = e;
          }}
          className="h-2 w-2 rounded-full bg-violet-200"
          style={{ opacity: 0.2 }}
        />
      ))}
    </div>
  );
}

/**
 * 💓 화면 가장자리가 배경음 심장박동에 맞춰 붉게 맥동한다 (소리 없이 하는 사람도 긴장 단계를 느끼게).
 * 배경음이 돌고 있으면 그 박자 위치(`position()`)에 맞추고, 소리를 껐으면 **호출 순간부터 방장 시계로** 센다
 * — 배경음도 호출 때 마디 첫 박으로 맞추니, 같은 방 사람들의 맥동이 소리 유무와 상관없이 같이 뛴다.
 * React 다시 그리기 없이 rAF에서 투명도만 바꾼다. 움직임 줄이기 설정이면 약하게.
 * 휴대폰(좁은 화면)은 테두리를 얇게 — 조이스틱·밀치기 버튼을 가리지 않게.
 */
function HeartPulse({ level, callAt, shared }: { level: 1 | 2; callAt: { current: number }; shared: { current: SceneShared } }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sixteenthMs = 60_000 / BGM_BPM / 4;
    const hits = HEART_STEPS[level];
    const calm = document.documentElement.hasAttribute("data-reduce-motion") || (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    const peak = (level === 2 ? 0.75 : 0.5) * (calm ? 0.5 : 1);
    let id = 0;
    const tick = () => {
      const el = ref.current;
      if (el) {
        const hostNow = shared.current.buf.hostNow(performance.now());
        const pos = getLifeboatRushSound().position() ?? (callAt.current > 0 ? (hostNow - callAt.current) / sixteenthMs : hostNow / sixteenthMs);
        const inBar = ((pos % 12) + 12) % 12;
        let v = 0;
        for (const h of hits) {
          const d = inBar - h;
          if (d >= 0) v = Math.max(v, Math.exp(-d * 1.4));
        }
        el.style.opacity = (v * peak).toFixed(3);
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [level, callAt, shared]);
  return <div ref={ref} aria-hidden className="pointer-events-none absolute inset-0 z-10 shadow-[inset_0_0_28px_6px_rgba(220,38,38,0.9)] sm:shadow-[inset_0_0_70px_18px_rgba(220,38,38,0.85)]" style={{ opacity: 0 }} />;
}

/**
 * 🎩 모자 표시: 자리 기호(색 글자)와 헷갈리지 않게 **흰 배지 + 검은 굵은 기호 + 색 테두리**.
 * 색을 못 봐도 ○/△ 모양만으로 구분되고, 동그라미는 둥근 배지·세모는 각진 배지라 윤곽으로도 갈린다.
 */
function HatChip({ hat, big }: { hat: number; big?: boolean }) {
  const h = HAT_INFO[hat];
  return (
    <span
      aria-label={h.name}
      className={`inline-flex items-center justify-center bg-white font-black leading-none text-slate-900 ${hat === 0 ? "rounded-full" : "rounded-[3px]"} ${big ? "h-6 min-w-6 px-1 text-base" : "h-4 min-w-4 px-0.5 text-[12px]"}`}
      style={{ boxShadow: `0 0 0 2px ${h.color}` }}
    >
      {h.symbol}
    </span>
  );
}

/** 모자 라운드 보트 번호표: 안에 탄 모자 구성 (섞이면 잠기지 않는다는 걸 글자로) */
function HatMix({ snap, b }: { snap: Snap; b: number }) {
  const inside = snap.players.filter((p) => inGame(snap, p) && p.pod === b && p.hat >= 0);
  if (inside.length === 0) return <span aria-label="모자 규칙">🎩</span>;
  const cnt = [0, 1].map((h) => inside.filter((p) => p.hat === h).length);
  const mixed = cnt[0] > 0 && cnt[1] > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 ${mixed ? "rounded bg-rose-700/90 px-1" : ""}`}>
      {[0, 1].map((h) =>
        cnt[h] > 0 ? (
          <span key={h} className="inline-flex items-center gap-px">
            <HatChip hat={h} />
            {cnt[h]}
          </span>
        ) : null,
      )}
      {mixed && <span>섞임</span>}
    </span>
  );
}

/** 처음 두 판: 단계마다 짧은 안내 (끄기 가능) */
const COACH_KEY = "lifeboat-rush:games";

function Coach({ snap, mySeat }: { snap: Snap; mySeat: number }) {
  const [games, setGames] = useState(99);
  const [off, setOff] = useState(false);
  useEffect(() => {
    try {
      // 끝낸 판 수는 마운트 뒤에 읽는다 (서버 렌더와 맞추기)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setGames(Number(window.localStorage.getItem(COACH_KEY) ?? 0) || 0);
    } catch {
      /* 저장소 없음 */
    }
  }, []);
  const over = snap.phase === "gameOver";
  useEffect(() => {
    if (!over) return;
    try {
      window.localStorage.setItem(COACH_KEY, String((Number(window.localStorage.getItem(COACH_KEY) ?? 0) || 0) + 1));
    } catch {
      /* 저장소 없음 */
    }
  }, [over]);
  const me = snap.players[mySeat];
  if (off || games >= 2 || !me || !inGame(snap, me) || snap.round > 2) return null;
  const n = snap.call?.n ?? 0;
  let text: ReactNode = null;
  if (snap.phase === "wander" && snap.round === 1) text = <>🎵 음악이 멈추면 인원을 불러요. 그 전엔 가운데 <b>댄스 원</b>에서 흥 ⭐을 모아요 (동점 판정용).</>;
  else if (snap.phase === "call") text = <>📢 노란 번호표 보트가 곧 열려요 — 어디로 갈지 골라요!</>;
  else if (snap.phase === "run" && me.pod >= 0 && snap.boats[me.pod]?.state === "open")
    text = (
      <>
        🔒 보트 안이 <b>딱 {n}명</b>이면 번호표 %가 차고, <b>1.2초</b> 뒤 문이 잠겨 안전해요. 그 사이 누가 들어오거나 나가면 처음부터!
      </>
    );
  else if (snap.phase === "run" && me.pod < 0) text = <>🏃 노란 번호표 🚪 보트로! 숫자는 “안에 있는 사람/{n}”. 넘친 보트는 🤚 밀치기로 정리해요.</>;
  if (!text) return null;
  return (
    <div className="pointer-events-auto absolute top-12 left-2 z-30 flex max-w-[16rem] items-start gap-1.5 rounded-xl border border-amber-300/50 bg-slate-950/85 px-2.5 py-1.5 text-[11px] leading-snug text-white shadow-lg">
      <span className="break-keep">{text}</span>
      <button type="button" onClick={() => setOff(true)} aria-label="안내 끄기" className="shrink-0 rounded px-1 text-white/60 hover:text-white">
        ✕
      </button>
    </div>
  );
}

function Meter({ label, frac, note }: { label: string; frac: number; note?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {label}
      <span className="inline-block h-1.5 w-14 overflow-hidden rounded-full bg-white/15 light:bg-slate-200">
        <span className="block h-full bg-amber-400" style={{ width: `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%` }} />
      </span>
      {frac >= 1 && <span className="text-emerald-300 light:text-emerald-600">✓</span>}
      {note && <span className="text-white/45 light:text-slate-400">{note}</span>}
    </span>
  );
}

function FinalPanel({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const ranks = snap.ranks ?? snap.players.map(() => 1);
  const mode = snap.options.mode;
  const order = [...snap.players].sort((a, b) => ranks[a.seat] - ranks[b.seat] || a.seat - b.seat);
  const best = (f: (p: PlayerState) => number) => {
    const max = Math.max(...snap.players.map(f));
    return { seats: max > 0 ? snap.players.filter((p) => f(p) === max).map((p) => p.seat) : [], max };
  };
  const surv = best((p) => p.stats.survived);
  const last = best((p) => p.stats.lastIn);
  const kick = best((p) => p.stats.kickOuts);
  const dance = best((p) => Math.floor(p.stats.danceMs / 1000));
  const clutch = best((p) => p.stats.clutch);
  const gull = best((p) => p.stats.betWins);
  const awards: { icon: string; title: string; seats: number[]; value: string }[] = [
    { icon: "🛟", title: "생존왕", seats: surv.seats, value: `${surv.max}라운드` },
    { icon: "🚌", title: "막차 장인", seats: last.seats, value: `${last.max}번` },
    { icon: "🤚", title: "밀어내기 선수", seats: kick.seats, value: `${kick.max}명` },
    { icon: "⭐", title: "흥 부자", seats: dance.seats, value: `${dance.max}초` },
    { icon: "⏱", title: "아슬아슬", seats: clutch.seats, value: `${clutch.max}번` },
    { icon: "🐦", title: "갈매기 예언가", seats: gull.seats, value: `${gull.max}번 적중` },
  ].filter((a) => a.seats.length > 0);
  const myRank = ranks[mySeat];
  const title = myRank === 1 ? "🏆 우승!" : `${myRank}등`;
  return (
    <div className="absolute inset-x-3 top-[5%] z-30 mx-auto max-h-[88%] max-w-md overflow-y-auto rounded-2xl border border-amber-300/30 bg-slate-950/90 p-4 text-white shadow-2xl">
      <p className="text-center text-xs text-white/60">
        최종 결과 · {MODE_INFO[mode].emoji} {MODE_INFO[mode].name} · {snap.round}라운드
      </p>
      <p className="mt-1 text-center text-2xl font-black">{title}</p>
      <ol className="mt-3 flex flex-col gap-1.5 text-sm">
        {order.map((p) => (
          <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${p.seat === mySeat ? "bg-white/10" : ""}`}>
            <span className="flex items-center gap-2">
              <b className="w-6 text-center">{ranks[p.seat] === 1 ? "🥇" : ranks[p.seat] === 2 ? "🥈" : ranks[p.seat] === 3 ? "🥉" : ranks[p.seat]}</b>
              <SeatTag seat={p.seat} names={names} me={mySeat} />
            </span>
            <span className="text-xs text-white/70 tabular-nums">
              {mode === "score" ? (
                <b className="text-sm text-amber-200">✓{p.stats.survived}</b>
              ) : p.alive ? (
                <b className="text-sm text-emerald-300">🛟 끝까지{mode === "lives" ? ` ❤️${p.lives}` : ""}</b>
              ) : (
                <span>🌊 {p.outRound}라운드 탈락</span>
              )}{" "}
              · ⭐{Math.floor(p.stats.danceMs / 1000)}
            </span>
          </li>
        ))}
      </ol>
      {awards.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
          {awards.map((a) => (
            <div key={a.title} className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5">
              <div className="font-bold">
                {a.icon} {a.title} <span className="text-white/50">{a.value}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {a.seats.map((s) => (
                  <SeatTag key={s} seat={s} names={names} me={mySeat} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 text-center text-[11px] text-white/50">
        {mode === "score" ? "동점이면 흥 ⭐(산책 중 댄스 원에 있던 시간)이 많은 사람" : mode === "lives" ? "순위: 끝까지 남음 → 남은 목숨 → 늦게 탈락 → 살아남은 라운드 → 흥 ⭐" : "순위: 늦게 탈락할수록 위 · 같은 라운드에 탈락하면 흥 ⭐이 많은 사람"}
      </p>
    </div>
  );
}
