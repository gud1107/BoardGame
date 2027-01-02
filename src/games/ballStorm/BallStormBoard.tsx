"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import Stage2D from "./Stage2D";
import ShopPanel from "./ShopPanel";
import { getBallStormSound } from "./ballStormSound";
import { ARENA_INFO, BALL_INFO, CANNON_CD_MS, SEAT_COLORS, SEAT_COLOR_NAMES, SEAT_SYMBOLS, SOLO_REWARD_COINS, STORM_MS, TOOL_INFO, UP_INFO, rollCdMs } from "./data";
import type { SnapBuffer, Snap } from "./net";
import { soloTimeMs, type GameEvent, type PlayerInput, type ShopItem } from "./sim";
import RulebookModal from "./RulebookModal";
import type { CamMode, FxItem, SceneShared } from "./stage";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import SeatName from "@/games/shared/bot/SeatName";

const StageScene = dynamic(() => import("./three/StageScene"), { ssr: false, loading: () => null });

/**
 * 공벼락 게임 화면 (룰북 §9): 3D/2D 무대 + 이름표 + HUD + 조작(키보드·터치) + 상점 +
 * 🎪 관중 대포 + 라운드/최종 결과 + 혼자 기록 도전 결과. 방장이든 손님이든 같은 스냅샷 버퍼를 그린다.
 */

export interface BallStormBoardProps {
  snap: Snap;
  buf: SnapBuffer;
  fresh: { events: GameEvent[]; seq: number };
  mySeat: number;
  names: Record<number, string>;
  onInput: (inp: PlayerInput) => void;
  ended: boolean;
  isHost: boolean;
  onRestart?: () => void;
  onLeave: () => void;
  practice?: boolean;
  /** 혼자 기록 도전 이전 최고 기록 (초, 이 기기) */
  bestBefore?: number;
  notice?: string | null;
}

type ViewMode = CamMode | "2d";
type Quality = "auto" | "high" | "low";
const VIEW_KEY = "ball-storm:view";
const VIEWS: { id: ViewMode; label: string }[] = [
  { id: "follow", label: "🎥 비스듬히" },
  { id: "top", label: "🛰️ 위에서" },
  { id: "2d", label: "🗺️ 2D" },
];

function loadView(): { mode: ViewMode; quality: Quality } {
  try {
    const v = JSON.parse(window.localStorage.getItem(VIEW_KEY) ?? "{}");
    const mode: ViewMode = VIEWS.some((x) => x.id === v.mode) ? v.mode : "follow";
    return { mode, quality: v.quality === "high" || v.quality === "low" ? v.quality : "auto" };
  } catch {
    return { mode: "follow", quality: "auto" };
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

/* ── 입력 ───────────────────────────────────────────────────────────── */

const KEYS = {
  up: ["KeyW", "ArrowUp"],
  down: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  jump: ["Space", "KeyK"],
  roll: ["ShiftLeft", "ShiftRight", "KeyL"],
  tool: ["KeyE", "KeyJ"],
};
type Act = "jump" | "roll" | "tool";

function useControls(onInput: (inp: PlayerInput) => void, enabled: boolean, onLocalPress: (what: Act) => void, onCam: () => void) {
  const held = useRef(new Set<string>());
  const stick = useRef<{ x: number; z: number } | null>(null);
  // 지금 시각에서 시작해 1씩 는다 — 새로고침해도 예전 번호보다 늘 크다 (방장은 늘어난 것만 새 누름으로 본다)
  const [start] = useState(() => Date.now());
  const counters = useRef<{ jump: number; roll: number; tool: number; buy: number; item: ShopItem | null }>({ jump: start, roll: start, tool: start, buy: start, item: null });
  const last = useRef<string>("");
  const lastSent = useRef(0);
  const cbRef = useRef(onInput);
  const pressRef = useRef(onLocalPress);
  const camRef = useRef(onCam);
  useEffect(() => {
    cbRef.current = onInput;
    pressRef.current = onLocalPress;
    camRef.current = onCam;
  }, [onInput, onLocalPress, onCam]);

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
    return { mx: Math.round(mx * 100) / 100, mz: Math.round(mz * 100) / 100, ...counters.current };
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

  const press = useCallback(
    (what: Act) => {
      counters.current[what] += 1;
      pressRef.current(what);
      flush(true);
    },
    [flush],
  );

  const order = useCallback(
    (item: ShopItem) => {
      counters.current.buy += 1;
      counters.current.item = item;
      flush(true);
    },
    [flush],
  );

  useEffect(() => {
    if (!enabled) return;
    // 첫 입력은 기준값 — 아무것도 안 누른 채로 먼저 한 번 보낸다
    flush(true);
    const isTyping = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.code === "KeyC" && !e.repeat) {
        camRef.current();
        return;
      }
      const all = Object.values(KEYS).flat();
      if (!all.includes(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      held.current.add(e.code);
      if (KEYS.jump.includes(e.code)) press("jump");
      else if (KEYS.roll.includes(e.code)) press("roll");
      else if (KEYS.tool.includes(e.code)) press("tool");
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
  }, [enabled, flush, press]);

  return {
    press,
    order,
    setStick: (v: { x: number; z: number } | null) => {
      stick.current = v;
      flush(true);
    },
  };
}

/* ── 터치 조이스틱 ─────────────────────────────────────────────────── */

function Joystick({ onMove, hint }: { onMove: (v: { x: number; z: number } | null) => void; hint: string }) {
  const base = useRef<{ x: number; y: number; id: number } | null>(null);
  const [knob, setKnob] = useState<{ bx: number; by: number; dx: number; dy: number } | null>(null);
  const R = 52;
  return (
    <div
      className="absolute bottom-0 left-0 z-20 h-[50%] w-[55%] touch-none select-none"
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
        <div className="pointer-events-none absolute bottom-6 left-6 flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-white/35 text-center text-[11px] font-semibold whitespace-pre-line text-white/70">{hint}</div>
      )}
    </div>
  );
}

function CdButton({ label, sub, frac, onDown, big, ariaLabel }: { label: ReactNode; sub?: string; frac: number; onDown: () => void; big?: boolean; ariaLabel: string }) {
  const ready = frac >= 1;
  const size = big ? 78 : 66;
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative flex touch-none select-none flex-col items-center justify-center rounded-full border-2 font-bold text-white shadow-lg ${ready ? "border-white/70 bg-black/45" : "border-white/25 bg-black/30 text-white/50"}`}
      style={{ width: size, height: size }}
    >
      {!ready && (
        <svg className="pointer-events-none absolute inset-0" viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="6" strokeDasharray={`${frac * 289} 289`} transform="rotate(-90 50 50)" />
        </svg>
      )}
      <span className={big ? "text-2xl leading-none" : "text-xl leading-none"}>{label}</span>
      {sub && <span className="mt-0.5 text-[10px] leading-none">{sub}</span>}
    </button>
  );
}

/* ── 보드 ───────────────────────────────────────────────────────────── */

interface Banner {
  id: number;
  text: string;
  sub?: string;
  tone: "go" | "warn" | "ko" | "info" | "new";
}

interface Feed {
  id: number;
  text: ReactNode;
}

interface Pop {
  id: number;
  text: string;
  x: number;
}

function SeatTag({ seat, names, me }: { seat: number; names: Record<number, string>; me: number }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold" style={{ color: SEAT_COLORS[seat % SEAT_COLORS.length] }}>
      <span aria-hidden>{SEAT_SYMBOLS[seat % SEAT_COLORS.length]}</span>
      <span className="max-w-[7rem] truncate text-white light:text-slate-900"><SeatName>{seat === me ? "나" : (names[seat] ?? `${seat + 1}번`)}</SeatName></span>
    </span>
  );
}

const fmt = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1);

export default function BallStormBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, bestBefore = 0, notice }: BallStormBoardProps) {
  const [view, setView] = useState<{ mode: ViewMode; quality: Quality }>({ mode: "follow", quality: "auto" });
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  const [lowFps, setLowFps] = useState(false);
  const [rulebook, setRulebook] = useState(false);
  const [settings, setSettings] = useState(false);
  const [fx, setFx] = useState<FxItem[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [feed, setFeed] = useState<Feed[]>([]);
  const [pops, setPops] = useState<Pop[]>([]);
  const [myOut, setMyOut] = useState<Extract<GameEvent, { k: "hit" }> | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);
  const solo = snap.options.mode === "solo";
  const shared = useRef<SceneShared>({ buf, mySeat, shake: 0, labels: [], cam: "follow" });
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

  const use3d = view.mode !== "2d" && canGl;
  useEffect(() => {
    shared.current.cam = view.mode === "2d" ? "follow" : view.mode;
  }, [view.mode]);

  const me = snap.players[mySeat];
  const fighting = snap.phase === "fight";
  const sound = getBallStormSound;
  const aliveNow = snap.players.filter((p) => p.alive).length;
  const el = fighting ? snap.t - snap.fightStart : 0;
  const bgmLevel = !fighting ? 0 : snap.storm || (snap.seatCount >= 3 && aliveNow === 2) ? 2 : 1;
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", bgmLevel);

  const showBanner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1400) => {
    const id = ++seqRef.current;
    setBanners((b) => [...b.slice(-2), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);

  const pushFeed = useCallback((text: ReactNode) => {
    const id = ++seqRef.current;
    setFeed((f) => [...f.slice(-4), { id, text }]);
    window.setTimeout(() => setFeed((f) => f.filter((x) => x.id !== id)), 5000);
  }, []);

  const pop = useCallback((text: string) => {
    const id = ++seqRef.current;
    setPops((p) => [...p.slice(-3), { id, text, x: 30 + Math.random() * 40 }]);
    window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 900);
  }, []);

  // 내가 누른 행동은 바로 소리 (방장 확인을 기다리지 않음)
  const onLocalPress = useCallback(
    (what: Act) => {
      const p = snap.players[mySeat];
      if (!p || snap.phase !== "fight") return;
      const t = snap.t + 150;
      if (!p.alive) {
        if (snap.options.cannon && !p.falling && t < p.shotCdAt) sound().play("denied");
        return;
      }
      if (what === "jump") {
        if (p.air === "none") sound().play("jump");
      } else if (what === "roll") sound().play(t >= p.rollCdAt ? "roll" : "denied");
      else sound().play(t >= p.toolCdAt ? p.tool : "denied");
    },
    [snap, mySeat, sound],
  );

  const cycleCam = useCallback(() => {
    setView((v) => {
      const order: ViewMode[] = canGl ? ["follow", "top"] : ["2d"];
      const i = order.indexOf(v.mode);
      const nv = { ...v, mode: order[(i + 1) % order.length] };
      saveView(nv);
      return nv;
    });
  }, [canGl]);

  const controls = useControls(onInput, !ended, onLocalPress, cycleCam);

  // 새 이벤트 → 연출·소리·알림
  const lastFresh = useRef(0);
  useEffect(() => {
    if (fresh.seq === lastFresh.current) return;
    lastFresh.current = fresh.seq;
    const now = performance.now();
    const s = sound();
    const add: FxItem[] = [];
    // 새 스냅샷의 이벤트를 화면 효과·알림으로 옮기는 곳 — 이벤트 묶음마다 한 번만 돈다
    /* eslint-disable react-hooks/set-state-in-effect */
    for (const ev of fresh.events) {
      switch (ev.k) {
        case "hit":
          add.push({ ev, at: now });
          s.play("strike");
          if (ev.s === mySeat) {
            s.play("myOut");
            setMyOut(ev);
            shared.current.shake = 1;
            impact("smash", { power: 1, hurt: true, camera: true });
          } else {
            shared.current.shake = Math.max(shared.current.shake, 0.3);
            impact(ev.by === mySeat ? "crit" : "thump", { power: ev.by === mySeat ? 1 : 0.6, dealt: ev.by === mySeat, camera: true, flash: ev.by === mySeat ? "#fde68a" : undefined });
          }
          if (!solo)
            pushFeed(
              <>
                {ev.by >= 0 && (
                  <>
                    <SeatTag seat={ev.by} names={names} me={mySeat} /> {ev.via === "cannon" ? "🎪" : "🏏"} →{" "}
                  </>
                )}
                <SeatTag seat={ev.s} names={names} me={mySeat} /> {BALL_INFO[ev.kind].emoji} 아웃!
                {ev.push >= 0 && (
                  <>
                    {" "}
                    · 밀침 <SeatTag seat={ev.push} names={names} me={mySeat} />
                  </>
                )}
              </>,
            );
          if (ev.by === mySeat) showBanner(ev.via === "cannon" ? "🎪 관중석에서 명중!" : "🏏 되받아치기 성공!", "ko", `${names[ev.s] ?? ""} 아웃 · ${ev.via === "cannon" ? "코인 +1" : "+1점 · 코인 +1"}`, 1300);
          break;
        case "close":
          if (ev.s === mySeat) {
            s.play("close");
            pop("💨 아슬!");
          }
          break;
        case "hurdle":
          if (ev.s === mySeat) {
            s.play("hurdle");
            pop("🦘 넘었다!");
          }
          break;
        case "aim":
          s.play("aim");
          break;
        case "fire":
          add.push({ ev, at: now });
          s.play("fire");
          break;
        case "pop":
        case "split":
          add.push({ ev, at: now });
          s.play(ev.k);
          break;
        case "boom":
          add.push({ ev, at: now });
          s.play("boom");
          shared.current.shake = Math.max(shared.current.shake, 0.5);
          break;
        case "tool":
          add.push({ ev, at: now });
          if (ev.s !== mySeat) s.play(ev.tool);
          break;
        case "return":
          add.push({ ev, at: now });
          s.play("smack");
          if (ev.s === mySeat) impact("clack", { power: 0.7, dealt: true, camera: true });
          break;
        case "roll":
          if (ev.s !== mySeat) s.play("roll");
          break;
        case "bump":
          add.push({ ev, at: now });
          s.play("bump");
          break;
        case "land":
          if (ev.s === mySeat) s.play("land");
          break;
        case "coin":
          add.push({ ev, at: now });
          if (ev.s === mySeat) {
            s.play("coin");
            pop("🪙 +1");
          }
          break;
        case "gain": {
          if (ev.s !== mySeat) break;
          const up = ev.what === "speed" || ev.what === "roll" ? UP_INFO[ev.what] : TOOL_INFO[ev.what];
          s.play(ev.what === "speed" || ev.what === "roll" ? "buy" : "crate");
          if (solo) showBanner(`🎁 ${up.emoji} ${up.name} Lv.${ev.lv}`, "new", up.desc, 2000);
          break;
        }
        case "shot":
          add.push({ ev, at: now });
          s.play("shot");
          break;
        case "unlock":
          s.play("unlock");
          showBanner(`${BALL_INFO[ev.kind].emoji} 새 공: ${BALL_INFO[ev.kind].name}`, "info", BALL_INFO[ev.kind].desc, 2200);
          break;
        case "storm":
          s.play("storm");
          showBanner("⛈️ 공벼락!", "warn", "공이 쏟아져요 — 끝까지 버텨요", 1800);
          break;
        case "shop":
          setMyOut(null);
          s.play("shop");
          break;
        case "go":
          s.play("go");
          showBanner("피해!", "go", undefined, 900);
          break;
        case "end":
          if (solo) break;
          if (ev.draw) s.play("draw");
          else if (ev.winner === mySeat) s.play("roundWin");
          else s.play("roundLose");
          break;
        case "over":
          if (solo) {
            const t = snap.players[0]?.stats.bestSurviveMs ?? 0;
            s.play(t / 1000 > bestBefore ? "record" : "defeat");
          } else s.play(snap.ranks?.[mySeat] === 1 ? "victory" : "defeat");
          break;
        case "round":
          setMyOut(null);
          s.play("roundStart");
          break;
        default:
          break;
      }
    }
    if (add.length) setFx((f) => [...f.filter((x) => now - x.at < 1500), ...add].slice(-40));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [fresh, snap, mySeat, names, pushFeed, showBanner, sound, pop, solo, bestBefore]);

  // 카운트다운 3·2·1
  const countLeft = snap.phase === "countdown" ? Math.ceil((snap.phaseEnd - snap.t) / 1000) : 0;
  const lastCount = useRef(0);
  useEffect(() => {
    if (countLeft > 0 && countLeft <= 3 && countLeft !== lastCount.current) sound().play("tick");
    lastCount.current = countLeft;
  }, [countLeft, sound]);

  // 혼자 기록 도전: 30초마다 이정표 · 최고 기록 넘는 순간 알림
  const elSec = Math.floor(el / 1000);
  const lastMile = useRef(0);
  const passedBest = useRef(false);
  useEffect(() => {
    if (!fighting) {
      lastMile.current = 0;
      passedBest.current = false;
      return;
    }
    if (elSec > 0 && elSec % 30 === 0 && elSec !== lastMile.current) {
      lastMile.current = elSec;
      sound().play("milestone");
    }
    if (solo && me?.alive && bestBefore > 0 && !passedBest.current && el / 1000 > bestBefore) {
      passedBest.current = true;
      sound().play("milestone");
      showBanner("🔥 최고 기록 돌파!", "new", "지금부터는 전부 새 기록", 1600);
    }
  }, [elSec, el, fighting, solo, me?.alive, bestBefore, sound, showBanner]);

  // 공이 벽에 튕기는 소리 — 이벤트로 보내지 않고 스냅샷의 튕긴 횟수를 비교한다 (한 번에 두 소리까지)
  const hops = useRef(new Map<number, number>());
  useEffect(() => {
    if (!fighting) {
      hops.current.clear();
      return;
    }
    let n = 0;
    const next = new Map<number, number>();
    for (const b of snap.balls) {
      const was = hops.current.get(b.id);
      if (was !== undefined && b.hops > was && n < 2) {
        n++;
        sound().play("bounce", Math.min(1, 0.25 + b.r * 0.8));
      }
      next.set(b.id, b.hops);
    }
    hops.current = next;
  }, [snap, fighting, sound]);

  // 구르기·도구를 다시 쓸 수 있게 되면 띵
  const rollReady = !!me?.alive && fighting && snap.t >= (me?.rollCdAt ?? 0);
  const toolReady = !!me?.alive && fighting && snap.t >= (me?.toolCdAt ?? 0);
  const lastReady = useRef({ roll: true, tool: true });
  useEffect(() => {
    if ((rollReady && !lastReady.current.roll) || (toolReady && !lastReady.current.tool)) sound().play("ready");
    lastReady.current = { roll: rollReady, tool: toolReady };
  }, [rollReady, toolReady, sound]);

  // 최후의 2인
  const lastAlive = useRef(snap.seatCount);
  useEffect(() => {
    if (fighting && snap.seatCount >= 3 && aliveNow === 2 && lastAlive.current > 2) {
      sound().play("finalTwo");
      showBanner("⚔️ 최후의 2인!", "warn", "한 대도 안 맞은 쪽이 1등", 1500);
    }
    lastAlive.current = fighting ? aliveNow : snap.seatCount;
  }, [aliveNow, fighting, snap.seatCount, sound, showBanner]);

  const onFps = useCallback((f: number) => {
    if (f < 28) setLowFps(true);
  }, []);
  const uiClick = useCallback(() => sound().play("ui"), [sound]);

  // 전체화면
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFull = () => {
    const el2 = stageRef.current;
    if (!el2) return;
    if (document.fullscreenElement === el2) void document.exitFullscreen().catch(() => {});
    else if (full) setFull(false);
    else if (typeof el2.requestFullscreen === "function" && document.fullscreenEnabled !== false) void el2.requestFullscreen().catch(() => setFull(true));
    else setFull(true);
  };

  const openTier = useOpeningTier();
  const quality: "high" | "low" = noteActiveTier(view.quality === "auto" ? (touch || lowFps ? "low" : openTier) : view.quality);
  const lastRound = snap.history[snap.history.length - 1];
  const cannonMode = !!me && !me.alive && !me.falling && fighting && snap.options.cannon;
  const inShop = snap.phase === "shop";
  const shopLeft = inShop ? Math.max(0, Math.ceil((snap.phaseEnd - snap.t) / 1000)) : 0;
  const rollCd = rollCdMs(me?.up.roll ?? 0);
  const toolCd = me ? TOOL_INFO[me.tool].cd[Math.max(1, me.owned[me.tool]) - 1] : 1;
  const stormIn = fighting && !snap.storm ? Math.ceil((STORM_MS - el) / 1000) : 0;
  const cdFrac = (until: number, total: number) => (snap.t >= until ? 1 : Math.max(0, 1 - (until - snap.t) / total));
  const scoreOrder = useMemo(() => [...snap.players].sort((a, b) => b.score - a.score || a.seat - b.seat), [snap.players]);
  const soloMs = solo ? soloTimeMs(snap) : 0;

  return (
    <div className="flex flex-col gap-2">
      {/* 위 HUD */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700">
        <span className="font-bold text-white light:text-slate-900">
          {solo ? "🏆 혼자 기록 도전" : `⛈️ 라운드 ${snap.round}/${snap.options.rounds}`}
          <span className="ml-1.5 font-normal text-white/60 light:text-slate-500">
            {ARENA_INFO[snap.arena.kind].emoji} {ARENA_INFO[snap.arena.kind].name}
          </span>
          {practice && !solo && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
        </span>
        <span className="tabular-nums">
          {snap.phase === "countdown" ? "준비" : solo ? <b className="text-amber-200 light:text-amber-700">⏱ {fmt(soloMs)}초</b> : fighting ? `⏱ ${fmt(el)}초` : snap.phase === "roundEnd" ? "라운드 끝" : inShop ? "상점" : "끝"}
          {solo && bestBefore > 0 && <span className="ml-2 text-white/55 light:text-slate-500">최고 {bestBefore.toFixed(1)}초</span>}
        </span>
        {snap.storm && fighting ? <span className="font-bold text-rose-300 light:text-rose-600">⛈️ 공벼락!</span> : stormIn > 0 && stormIn <= 15 && <span className="font-bold text-amber-300 tabular-nums light:text-amber-700">⛈️ {stormIn}초 뒤 공벼락</span>}
        {!solo && (
          <span>
            생존 <b className="text-white light:text-slate-900">{aliveNow}</b>/{snap.seatCount}
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <button
            data-bar-dup="rules"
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
          {VIEWS.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={m.id !== "2d" && !canGl}
              onClick={() => {
                uiClick();
                const v = { ...view, mode: m.id };
                setView(v);
                saveView(v);
              }}
              className={`rounded-full border px-2.5 py-1 ${view.mode === m.id ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 light:border-slate-300"}`}
            >
              {m.label}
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

      {/* 점수판 (파티) */}
      {!solo && (
        <div className="flex flex-wrap gap-1.5">
          {scoreOrder.map((p) => (
            <div
              key={p.seat}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${p.seat === mySeat ? "border-white/50 bg-white/10 light:border-slate-500 light:bg-slate-100" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"} ${p.alive ? "" : "opacity-60"}`}
              title={`${SEAT_COLOR_NAMES[p.seat % SEAT_COLORS.length]} ${SEAT_SYMBOLS[p.seat % SEAT_COLORS.length]}`}
            >
              <span aria-hidden className="text-sm leading-none" style={{ color: SEAT_COLORS[p.seat % SEAT_COLORS.length] }}>
                {SEAT_SYMBOLS[p.seat % SEAT_COLORS.length]}
              </span>
              <span className="max-w-[6.5rem] truncate font-semibold text-white light:text-slate-900"><SeatName>{p.seat === mySeat ? "나" : (names[p.seat] ?? `${p.seat + 1}번`)}</SeatName></span>
              {p.bot && p.away && <span className="text-[10px] text-white/55 light:text-slate-400">🤖대신</span>}
              <b className="tabular-nums text-amber-200 light:text-amber-700">{p.score}점</b>
              <span title={`${TOOL_INFO[p.tool].name} Lv.${p.owned[p.tool]}`}>
                {TOOL_INFO[p.tool].emoji}
                <span className="text-[10px]">{p.owned[p.tool]}</span>
              </span>
              {fighting && !p.alive && <span className="text-[11px]">{snap.options.cannon ? "🎪" : "💤"}</span>}
            </div>
          ))}
        </div>
      )}

      {/* 무대 */}
      <div
        ref={stageRef}
        className={`relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#1b2540] select-none light:border-slate-200 ${full ? "fixed inset-0 z-[80] h-[100dvh] w-screen rounded-none border-0" : touch ? "h-[68svh] min-h-[360px]" : "aspect-[16/10] max-h-[76vh]"}`}
        data-table-3d={use3d ? "" : undefined}
      >
        {use3d ? <StageScene shared={shared} names={names} seatCount={snap.seatCount} mySeat={mySeat} arena={snap.arena.kind} quality={quality} fx={fx} onFps={onFps} /> : <Stage2D shared={shared} />}

        {/* 이름표 (위치는 무대가 매 프레임 옮김) */}
        {use3d && (
          <div className="pointer-events-none absolute inset-0 z-10">
            {snap.players.map((p) => (
              <div
                key={p.seat}
                ref={(node) => {
                  shared.current.labels[p.seat] = node;
                }}
                className="absolute top-0 left-0 flex flex-col items-center gap-0.5 whitespace-nowrap"
                style={{ display: "none" }}
              >
                <div className="flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-bold text-white shadow">
                  <span style={{ color: SEAT_COLORS[p.seat % SEAT_COLORS.length] }} aria-hidden>
                    {SEAT_SYMBOLS[p.seat % SEAT_COLORS.length]}
                  </span>
                  <span className="max-w-[5.5rem] truncate"><SeatName>{p.seat === mySeat ? "나" : (names[p.seat] ?? `${p.seat + 1}번`)}</SeatName></span>
                </div>
                {p.seat === mySeat && p.alive && <div className="h-0 w-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-white" />}
              </div>
            ))}
          </div>
        )}

        {/* 알림판 */}
        <div className="pointer-events-none absolute top-2 right-2 z-20 flex max-w-[60%] flex-col items-end gap-1">
          {feed.map((f) => (
            <div key={f.id} className="rounded-lg bg-black/55 px-2 py-1 text-[11px] text-white shadow">
              {f.text}
            </div>
          ))}
        </div>

        {/* 큰 시계 (혼자 기록 도전) */}
        {solo && fighting && me?.alive && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-10 mx-auto w-fit rounded-xl bg-black/45 px-3 py-1 text-center">
            <div className="font-mono text-3xl font-black text-amber-300 tabular-nums drop-shadow">{fmt(soloMs)}</div>
          </div>
        )}

        {/* 아슬!·넘었다! */}
        <div className="pointer-events-none absolute inset-x-0 top-[34%] z-20 h-0">
          {pops.map((p) => (
            <div key={p.id} className="absolute animate-[bs-rise_0.9s_ease-out_forwards] text-2xl font-black text-white drop-shadow-[0_2px_0_rgba(0,0,0,0.6)]" style={{ left: `${p.x}%` }}>
              {p.text}
            </div>
          ))}
        </div>

        {/* 배너 */}
        <div className={`pointer-events-none absolute inset-x-0 z-20 flex flex-col items-center gap-2 px-3 ${snap.phase === "fight" ? "top-11" : "top-[16%]"}`}>
          {snap.phase === "countdown" && (
            <div className="flex flex-col items-center">
              <span className="text-sm font-bold text-white drop-shadow">
                {solo ? "혼자 기록 도전" : `라운드 ${snap.round}`} · {ARENA_INFO[snap.arena.kind].emoji} {ARENA_INFO[snap.arena.kind].name}
              </span>
              <span key={countLeft} className="animate-[bs-pop_0.5s_ease-out] text-7xl font-black text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.35)]">
                {countLeft}
              </span>
              {snap.round === 1 && (
                <span className="mt-1 max-w-sm rounded-full bg-black/45 px-3 py-1 text-center text-xs break-keep text-white">
                  {touch ? "왼쪽을 끌어 이동 · ⤴ 점프 · 🌀 구르기 · 🏏 도구" : "WASD/방향키 이동 · Space 점프 · Shift 구르기 · E 도구"} — 한 대만 맞아도 아웃! 빨간 점은 나에게 오는 공이에요
                </span>
              )}
            </div>
          )}
          {banners.map((b) => (
            <div
              key={b.id}
              className={`animate-[bs-pop_0.4s_ease-out] rounded-2xl px-4 py-1 text-center opacity-90 shadow-xl ${b.tone === "go" ? "bg-amber-300 text-slate-900" : b.tone === "warn" ? "bg-rose-600 text-white" : b.tone === "new" ? "bg-gradient-to-r from-amber-400 to-pink-500 text-slate-950" : b.tone === "ko" ? "bg-fuchsia-600 text-white" : "bg-slate-900/80 text-white"}`}
            >
              <div className={b.tone === "go" ? "text-4xl font-black" : "text-base font-black"}>{b.text}</div>
              {b.sub && <div className="text-[11px] font-semibold opacity-90">{b.sub}</div>}
            </div>
          ))}
        </div>

        {/* 내가 맞음 (파티) */}
        {myOut && !solo && fighting && snap.t - (me?.outAt ?? 0) < 3500 && (
          <div className="pointer-events-none absolute inset-x-0 top-[28%] z-20 flex flex-col items-center gap-1 px-3">
            <div className="animate-[bs-pop_0.4s_ease-out] text-5xl font-black text-rose-400 drop-shadow-[0_3px_0_rgba(0,0,0,0.45)]">아웃!</div>
            <div className="rounded-full bg-black/60 px-3 py-1 text-center text-xs break-keep text-white">
              {myOut.by >= 0 ? `${myOut.via === "cannon" ? "🎪" : "🏏"} ${names[myOut.by] ?? "누군가"}의 공에 맞았어요` : myOut.push >= 0 ? `${names[myOut.push] ?? "누군가"}에게 밀려 공에 맞았어요` : `${BALL_INFO[myOut.kind].emoji} ${BALL_INFO[myOut.kind].name}에 맞았어요`}
              {snap.options.cannon ? " · 🎪 이제 관중석에서 대포를 쏴요!" : " · 다음 라운드를 기다려요"}
            </div>
          </div>
        )}

        {/* 관중 대포 안내 */}
        {cannonMode && !ended && (
          <div className={`absolute bottom-2 z-30 flex w-fit items-center gap-3 rounded-2xl border border-white/20 bg-[#111a2e]/90 px-3 py-2 text-white shadow-2xl ${touch ? "right-2 max-w-[62%]" : "inset-x-2 mx-auto max-w-[94%]"}`}>
            <div className="flex flex-col gap-0.5 text-[11px] leading-snug break-keep">
              <b className="text-sm">🎪 관중 대포</b>
              <span className="text-white/70">{touch ? "왼쪽을 끌어 조준" : "←→ 조준 · Space 발사"} · 맞히면 코인 +1</span>
              <span className="text-amber-200 tabular-nums">{snap.t >= (me?.shotCdAt ?? 0) ? "쏠 수 있어요!" : `다음 공까지 ${Math.ceil(((me?.shotCdAt ?? 0) - snap.t) / 1000)}초`}</span>
            </div>
            {touch && (
              <div className="shrink-0">
                <CdButton label="🎪" sub="발사" big ariaLabel="대포 쏘기" frac={cdFrac(me?.shotCdAt ?? 0, CANNON_CD_MS)} onDown={() => controls.press("tool")} />
              </div>
            )}
          </div>
        )}

        {/* 상점 */}
        {inShop && !ended && (
          <ShopPanel
            snap={snap}
            mySeat={mySeat}
            names={names}
            left={shopLeft}
            onOrder={(item) => {
              uiClick();
              controls.order(item);
            }}
          />
        )}

        {/* 라운드 결과 (파티) */}
        {snap.phase === "roundEnd" && lastRound && !solo && (
          <div className="absolute inset-x-3 top-[12%] z-30 mx-auto max-w-sm animate-[bs-pop_0.4s_ease-out] rounded-2xl border border-white/15 bg-slate-950/85 p-4 text-center text-white shadow-2xl">
            <p className="text-xs text-white/60">
              라운드 {lastRound.round} 결과 · {Math.round(lastRound.ms / 1000)}초
            </p>
            <p className="mt-1 text-xl font-black">
              {lastRound.winner >= 0 ? (
                <>
                  🏆 <SeatTag seat={lastRound.winner} names={names} me={mySeat} /> 한 대도 안 맞았다!
                </>
              ) : (
                "🤝 무승부"
              )}
            </p>
            <ul className="mt-3 flex flex-col gap-1 text-sm">
              {scoreOrder.map((p) => (
                <li key={p.seat} className="flex items-center justify-between gap-2">
                  <SeatTag seat={p.seat} names={names} me={mySeat} />
                  <span className="tabular-nums">
                    {lastRound.pts[p.seat] > 0 && <span className="mr-2 text-emerald-300">+{lastRound.pts[p.seat]}</span>}
                    <b>{p.score}점</b>
                    {snap.options.shop && <span className="ml-2 text-xs text-amber-200">🪙 +{p.pay}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-white/50">{snap.round >= snap.options.rounds ? "최종 결과로…" : snap.options.shop ? "곧 상점이 열려요" : `곧 라운드 ${snap.round + 1}`}</p>
          </div>
        )}

        {/* 혼자 기록 도전 결과 */}
        {solo && (snap.phase === "roundEnd" || snap.phase === "gameOver") && me && <SoloPanel snap={snap} bestBefore={bestBefore} />}

        {/* 최종 결과 (파티) */}
        {snap.phase === "gameOver" && !solo && <FinalPanel snap={snap} names={names} mySeat={mySeat} />}

        {notice && <div className="absolute inset-x-0 top-12 z-30 mx-auto w-fit rounded-full bg-amber-500/90 px-3 py-1 text-xs font-bold text-slate-900">{notice}</div>}

        {/* 전체화면 · 카메라 */}
        <div className="absolute top-2 left-2 z-30 flex gap-1.5">
          <button
            type="button"
            onClick={() => {
              uiClick();
              toggleFull();
            }}
            className="rounded-full bg-black/45 px-2.5 py-1 text-xs text-white"
            aria-label={full ? "전체화면 끄기" : "전체화면"}
          >
            {full ? "↙ 작게" : "⛶ 크게"}
          </button>
          {canGl && (
            <button
              type="button"
              onClick={() => {
                uiClick();
                cycleCam();
              }}
              className="rounded-full bg-black/45 px-2.5 py-1 text-xs text-white"
              aria-label="카메라 바꾸기"
            >
              {VIEWS.find((v) => v.id === view.mode)?.label ?? "🎥"}
            </button>
          )}
        </div>

        {/* 터치 조작 */}
        {touch && !ended && snap.phase !== "gameOver" && !inShop && (me?.alive || cannonMode) && (
          <>
            <Joystick onMove={controls.setStick} hint={cannonMode ? "끌어서\n조준" : "여기를 끌어\n이동"} />
            {me?.alive && (
              <div className="absolute right-3 bottom-3 z-20 flex items-end gap-2">
                <CdButton label={TOOL_INFO[me.tool].emoji} sub={TOOL_INFO[me.tool].name} ariaLabel={TOOL_INFO[me.tool].name} frac={cdFrac(me.toolCdAt, toolCd)} onDown={() => controls.press("tool")} />
                <div className="flex flex-col items-center gap-2">
                  <CdButton label="⤴" sub="점프" ariaLabel="점프" frac={me.air === "none" ? 1 : 0.5} onDown={() => controls.press("jump")} />
                  <CdButton label="🌀" sub="구르기" big ariaLabel="구르기" frac={cdFrac(me.rollCdAt, rollCd)} onDown={() => controls.press("roll")} />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* 내 상태 + 키 안내 */}
      {me && snap.phase !== "gameOver" && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/70 light:border-slate-200 light:bg-white light:text-slate-600">
          {me.alive ? (
            <>
              <Meter label="🌀 구르기" frac={cdFrac(me.rollCdAt, rollCd)} />
              <Meter label={`${TOOL_INFO[me.tool].emoji} ${TOOL_INFO[me.tool].name} Lv.${me.owned[me.tool]}`} frac={cdFrac(me.toolCdAt, toolCd)} />
              {(solo || snap.options.shop) && (
                <span>
                  🪙 <b className="tabular-nums">{me.coins}</b>
                  {solo && `/${SOLO_REWARD_COINS} 모으면 🎁`}
                </span>
              )}
              <span>
                💨 아슬 <b className="tabular-nums">{me.stats.close}</b> · 🏏 되받아침 <b className="tabular-nums">{me.stats.returns}</b>
              </span>
            </>
          ) : cannonMode ? (
            <span>🎪 관중 대포: 벽을 따라 조준하고 쏴서 맞히면 코인 +1 (다음 상점에서 써요)</span>
          ) : (
            <span>{solo ? "기록을 정리하는 중…" : "다음 라운드를 기다리는 중…"}</span>
          )}
          {!touch && <span className="text-white/55 light:text-slate-400">WASD/방향키 이동 · Space/K 점프 · Shift/L 구르기 · E/J 도구 · C 카메라</span>}
        </div>
      )}

      {(ended || snap.phase === "gameOver") && (
        <div className="flex justify-center gap-2">
          <button type="button" onClick={onLeave} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-white/70 light:border-slate-300 light:text-slate-600">
            나가기
          </button>
          {isHost && onRestart && (
            <button type="button" onClick={onRestart} className="rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-amber-300">
              {solo ? "다시 도전" : "다시하기"}
            </button>
          )}
        </div>
      )}

      {rulebook && <RulebookModal onClose={() => setRulebook(false)} />}
      <style>{`
        @keyframes bs-pop { 0% { transform: scale(0.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes bs-rise { 0% { transform: translateY(0) scale(0.7); opacity: 0 } 20% { transform: translateY(-8px) scale(1.1); opacity: 1 } 100% { transform: translateY(-46px) scale(1); opacity: 0 } }
      `}</style>
    </div>
  );
}

function Meter({ label, frac }: { label: string; frac: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {label}
      <span className="inline-block h-1.5 w-14 overflow-hidden rounded-full bg-white/15 light:bg-slate-200">
        <span className="block h-full bg-amber-400" style={{ width: `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%` }} />
      </span>
      {frac >= 1 && <span className="text-emerald-300 light:text-emerald-600">✓</span>}
    </span>
  );
}

function SoloPanel({ snap, bestBefore }: { snap: Snap; bestBefore: number }) {
  const p = snap.players[0];
  const sec = p.stats.bestSurviveMs / 1000;
  const record = sec > bestBefore;
  return (
    <div className="absolute inset-x-3 top-[10%] z-30 mx-auto max-w-sm animate-[bs-pop_0.4s_ease-out] rounded-2xl border border-amber-300/30 bg-slate-950/90 p-5 text-center text-white shadow-2xl">
      <p className="text-xs text-white/60">🏆 혼자 기록 도전</p>
      <p className="mt-1 font-mono text-5xl font-black text-amber-300 tabular-nums">{sec.toFixed(1)}초</p>
      <p className="mt-1 text-sm font-bold">{record ? (bestBefore > 0 ? `🔥 새 최고 기록! (전 ${bestBefore.toFixed(1)}초)` : "🎉 첫 기록!") : `최고 기록 ${bestBefore.toFixed(1)}초 — ${(bestBefore - sec).toFixed(1)}초 모자랐어요`}</p>
      <div className="mt-3 grid grid-cols-3 gap-1.5 text-[11px]">
        <div className="rounded-lg bg-white/[0.06] px-2 py-1.5">
          💨 아슬
          <br />
          <b className="text-base tabular-nums">{p.stats.close}</b>
        </div>
        <div className="rounded-lg bg-white/[0.06] px-2 py-1.5">
          🏏 되받아침
          <br />
          <b className="text-base tabular-nums">{p.stats.returns}</b>
        </div>
        <div className="rounded-lg bg-white/[0.06] px-2 py-1.5">
          🪙 코인
          <br />
          <b className="text-base tabular-nums">{p.stats.coins}</b>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-white/50">기록은 내 기록(📊)과 공개 랭킹 🏆 혼자 최고 기록에 올라가요</p>
    </div>
  );
}

function FinalPanel({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const ranks = snap.ranks ?? snap.players.map(() => 1);
  const order = [...snap.players].sort((a, b) => ranks[a.seat] - ranks[b.seat] || a.seat - b.seat);
  const best = (f: (p: (typeof snap.players)[number]) => number) => {
    const max = Math.max(...snap.players.map(f));
    return { seats: max > 0 ? snap.players.filter((p) => f(p) === max).map((p) => p.seat) : [], max };
  };
  const wins = best((p) => p.stats.roundWins);
  const close = best((p) => p.stats.close);
  const ko = best((p) => p.stats.kos);
  const shot = best((p) => p.stats.shotHits);
  const surv = best((p) => p.stats.bestSurviveMs);
  const awards: { icon: string; title: string; seats: number[]; value: string }[] = [
    { icon: "🏆", title: "마지막 생존자", seats: wins.seats, value: `${wins.max}라운드` },
    { icon: "⏱", title: "오래 버티기", seats: surv.seats, value: `${Math.round(surv.max / 1000)}초` },
    { icon: "💨", title: "아슬아슬 장인", seats: close.seats, value: `${close.max}번` },
    { icon: "🏏", title: "되받아치기 왕", seats: ko.seats, value: `${ko.max}명` },
    { icon: "🎪", title: "관중석 명사수", seats: shot.seats, value: `${shot.max}명` },
  ].filter((a) => a.seats.length > 0);
  return (
    <div className="absolute inset-x-3 top-[6%] z-30 mx-auto max-h-[86%] max-w-md overflow-y-auto rounded-2xl border border-amber-300/30 bg-slate-950/90 p-4 text-white shadow-2xl">
      <p className="text-center text-xs text-white/60">최종 결과 · {snap.options.rounds}라운드</p>
      <p className="mt-1 text-center text-2xl font-black">{ranks[mySeat] === 1 ? "🏆 우승!" : `${ranks[mySeat]}등`}</p>
      <ol className="mt-3 flex flex-col gap-1.5 text-sm">
        {order.map((p) => (
          <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${p.seat === mySeat ? "bg-white/10" : ""}`}>
            <span className="flex items-center gap-2">
              <b className="w-6 text-center">{ranks[p.seat] === 1 ? "🥇" : ranks[p.seat] === 2 ? "🥈" : ranks[p.seat] === 3 ? "🥉" : ranks[p.seat]}</b>
              <SeatTag seat={p.seat} names={names} me={mySeat} />
            </span>
            <span className="text-xs text-white/70 tabular-nums">
              🏆{p.stats.roundWins} · 🏏{p.stats.kos} · 💨{p.stats.close} · <b className="text-sm text-amber-200">{p.score}점</b>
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
      <p className="mt-3 text-center text-[11px] text-white/50">동점이면 라운드 1등 → 버틴 시간 순</p>
    </div>
  );
}
