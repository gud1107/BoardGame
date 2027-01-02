"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import Pocha2D from "./Pocha2D";
import { getPochaPanicSound } from "./pochaPanicSound";
import {
  ANGRY_PENALTY,
  COOKER_INFO,
  CUTTABLE,
  DASH_CD_MS,
  DISH_IDS,
  DISH_INFO,
  FIRE_AFTER_MS,
  FIRE_PENALTY,
  INCIDENT_INFO,
  LEVEL_INFO,
  ROLE_INFO,
  SEAT_COLORS,
  SEAT_COLOR_NAMES,
  SEAT_SYMBOLS,
  SERVER_DASH_CD_MS,
  STAR_TITLES,
  ING_INFO,
  ingEmoji,
  ingLabel,
  type IngKind,
} from "./data";
import type { SnapBuffer, Snap } from "./net";
import { cookerAccepts, cookerView, interactTarget, itemOf, layoutOf, needOf, starsFor, tableWants, workTarget, type GameEvent, type Item, type PlayerInput, type PlayerState } from "./sim";
import RulebookModal from "./RulebookModal";
import { RecipeLine } from "./RecipeLine";
import type { FxItem } from "./three/Fx";
import type { SceneShared } from "./three/PochaScene";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import SeatName from "@/games/shared/bot/SeatName";

const PochaScene = dynamic(() => import("./three/PochaScene"), { ssr: false, loading: () => null });

/**
 * 포장마차 대소동 게임 화면: 3D/2D 가게 + 이름표 + HUD(팀 매출·★·주문표·사건·내 손 안내) + 조작(키보드·터치) + 결과.
 * 방장이든 손님이든 같은 스냅샷 버퍼를 그린다. 담기·서빙·불 연출은 방장이 확정한 이벤트로만.
 */

export interface PochaPanicBoardProps {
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
  notice?: string | null;
}

type ViewMode = "3d" | "2d";
type Quality = "auto" | "high" | "low";
const VIEW_KEY = "pocha-panic:view";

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

/* ── 입력 ───────────────────────────────────────────────────────────── */

const KEYS = {
  up: ["KeyW", "ArrowUp"],
  down: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  grab: ["Space", "KeyJ", "KeyE"],
  use: ["KeyK", "KeyF"],
  dash: ["ShiftLeft", "ShiftRight", "KeyL"],
};
type Act = "grab" | "use" | "dash";

function useControls(onInput: (inp: PlayerInput) => void, enabled: boolean, onLocalPress: (what: Act) => void) {
  const held = useRef(new Set<string>());
  const stick = useRef<{ x: number; z: number } | null>(null);
  const touchWork = useRef(false);
  const counters = useRef({ grab: 0, use: 0, dash: 0 });
  const last = useRef<string>("");
  const lastSent = useRef(0);
  const cbRef = useRef(onInput);
  const pressRef = useRef(onLocalPress);
  useEffect(() => {
    cbRef.current = onInput;
    pressRef.current = onLocalPress;
  }, [onInput, onLocalPress]);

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
    const c = counters.current;
    const work = touchWork.current || KEYS.use.some((k) => h.has(k));
    return { mx: Math.round(mx * 100) / 100, mz: Math.round(mz * 100) / 100, grab: c.grab, use: c.use, dash: c.dash, work, aim: 1 };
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

  useEffect(() => {
    if (!enabled) return;
    const isTyping = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    };
    const all = Object.values(KEYS).flat();
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (!all.includes(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      held.current.add(e.code);
      if (KEYS.grab.includes(e.code)) press("grab");
      else if (KEYS.use.includes(e.code)) press("use");
      else if (KEYS.dash.includes(e.code)) press("dash");
      else flush(true);
    };
    const up = (e: KeyboardEvent) => {
      if (!held.current.delete(e.code)) return;
      flush(true);
    };
    const blur = () => {
      held.current.clear();
      stick.current = null;
      touchWork.current = false;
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
    setStick: (v: { x: number; z: number } | null) => {
      stick.current = v;
      flush(true);
    },
    setWork: (v: boolean) => {
      touchWork.current = v;
      if (v) press("use");
      else flush(true);
    },
  };
}

function Joystick({ onMove }: { onMove: (v: { x: number; z: number } | null) => void }) {
  const base = useRef<{ x: number; y: number; id: number } | null>(null);
  const [knob, setKnob] = useState<{ bx: number; by: number; dx: number; dy: number } | null>(null);
  const R = 52;
  return (
    <div
      className="absolute bottom-0 left-0 z-20 h-[48%] w-[50%] touch-none select-none"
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
        const ll = Math.max(1, Math.hypot(dx, dy));
        onMove(l < 6 ? { x: 0, z: 0 } : { x: (dx / ll) * m, z: (dy / ll) * m });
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

function ActButton({ label, sub, frac = 1, onDown, onUp, big, ariaLabel, disabled, hot }: { label: ReactNode; sub?: string; frac?: number; onDown: () => void; onUp?: () => void; big?: boolean; ariaLabel: string; disabled?: boolean; hot?: boolean }) {
  const ready = frac >= 1 && !disabled;
  const size = big ? 80 : 64;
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
      onPointerUp={() => onUp?.()}
      onPointerCancel={() => onUp?.()}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative flex touch-none select-none flex-col items-center justify-center rounded-full border-2 font-bold text-white shadow-lg ${hot && ready ? "border-emerald-200 bg-emerald-600/70" : ready ? "border-amber-200/80 bg-black/45" : "border-white/25 bg-black/30 text-white/45"}`}
      style={{ width: size, height: size }}
    >
      {frac < 1 && !disabled && (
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
  tone: "go" | "gold" | "bad" | "info" | "alert";
}

interface Feed {
  id: number;
  text: ReactNode;
}

function SeatTag({ seat, names, me }: { seat: number; names: Record<number, string>; me: number }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold" style={{ color: SEAT_COLORS[seat % 6] }}>
      <span aria-hidden>{SEAT_SYMBOLS[seat % 6]}</span>
      <span className="max-w-[7rem] truncate text-white light:text-slate-900"><SeatName>{seat === me ? "나" : (names[seat] ?? `${seat + 1}번`)}</SeatName></span>
    </span>
  );
}

function itemName(it: Item): string {
  if (it.kind === "plate") return it.food === null ? "빈 접시" : it.food === "burnt" ? "탄 음식 접시" : `${DISH_INFO[it.food].emoji} ${DISH_INFO[it.food].name}`;
  if (it.kind === "ext") return "🧯 소화기";
  if (it.kind === "trash") return "⬛ 탄 음식";
  return `${ingEmoji(it.kind, it.cut)} ${ingLabel(it.kind, it.cut)}`;
}

const WHY_TEXT: Record<string, string> = {
  wrongTable: "❌ 이 테이블 주문이 아니에요",
  needPlate: "🍽️ 빈 접시를 들고 와야 담을 수 있어요",
  noPlate: "🍽️ 깨끗한 접시가 없어요 — 🧽 설거지!",
  wrongIng: "❌ 이 기구에 넣는 재료가 아니에요",
  soldOut: "📦 품절 — 배달 오는 중",
  busy: "자리가 차 있어요",
  fire: "🔥 불났어요 — 🧯 소화기로 꺼요",
  noThrow: "🍽️ 접시는 못 던져요",
  cooking: "⏳ 아직 익는 중이에요",
  notEmpty: "먼저 다 된 음식을 꺼내요",
  dirtyPlate: "더러운 접시예요",
};

export default function PochaPanicBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, notice }: PochaPanicBoardProps) {
  const [view, setView] = useState<{ mode: ViewMode; quality: Quality }>({ mode: "3d", quality: "auto" });
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  const [lowFps, setLowFps] = useState(false);
  const [rulebook, setRulebook] = useState(false);
  const [settings, setSettings] = useState(false);
  const [recipes, setRecipes] = useState(false);
  const [fx, setFx] = useState<FxItem[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [feed, setFeed] = useState<Feed[]>([]);
  const [flash, setFlash] = useState<{ id: number; tone: "gold" | "bad" } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const bannerSeq = useRef(0);
  const shared = useRef<SceneShared>({ buf, mySeat, shake: 0, labels: [] });
  useEffect(() => {
    shared.current.buf = buf;
    shared.current.mySeat = mySeat;
  }, [buf, mySeat]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setView(loadView());
    setCanGl(webglOk());
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const L = layoutOf(snap);
  const me = snap.players[mySeat];
  const working = snap.phase === "work";
  const sound = getPochaPanicSound;
  const left = working ? Math.max(0, snap.workEnd - snap.t) : snap.phase === "countdown" ? snap.workEnd - snap.workStart : 0;
  const leftSec = Math.ceil(left / 1000);
  const incident = snap.incident && snap.t < snap.incident.until ? snap.incident : null;
  const anyFire = snap.slots.some((st) => st.cs === "fire");
  const urgentGuests = snap.tables.filter((t) => t.state === "wait" && (t.deadline - snap.t) / t.patienceMs < 0.5).length;
  const bgmLevel = !working ? 0 : left <= 20_000 ? 2 : anyFire || incident || urgentGuests >= 3 ? 1 : 0;
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", bgmLevel);

  const showBanner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1400) => {
    const id = ++bannerSeq.current;
    setBanners((b) => [...b.slice(-2), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);

  const pushFeed = useCallback((text: ReactNode) => {
    const id = ++bannerSeq.current;
    setFeed((f) => [...f.slice(-4), { id, text }]);
    window.setTimeout(() => setFeed((f) => f.filter((x) => x.id !== id)), 5000);
  }, []);

  const myItem: Item | null = me ? (itemOf(snap, me.hold) ?? null) : null;
  const target = me && working ? interactTarget(snap, me) : null;
  const wt = me && working ? workTarget(snap, me) : null;

  const onLocalPress = useCallback(
    (what: Act) => {
      const p = snap.players[mySeat];
      if (!p || snap.phase !== "work") return;
      if (what === "dash") {
        if (p.move === "none" && snap.t >= p.dashCdAt - 150) sound().play("dash");
        else sound().play("denied");
      } else if (what === "use") {
        const it = itemOf(snap, p.hold);
        if (!it && workTarget(snap, p).act === "none") sound().play("denied");
      } else if (!interactTarget(snap, p).target) sound().play("denied");
    },
    [snap, mySeat, sound],
  );

  const controls = useControls(onInput, !ended, onLocalPress);

  // 작업 중 반복음 (칼질 탁탁 · 설거지 촵촵 · 소화기 치익) + 칼질 손맛
  const myAct = me?.act ?? "none";
  useEffect(() => {
    if (myAct === "none" || !working) return;
    const name = myAct === "chop" ? "chop" : myAct === "wash" ? "scrub" : "spray";
    const gap = myAct === "chop" ? (me?.role === "knife" ? 160 : 260) : myAct === "wash" ? 300 : 220;
    const tick = () => {
      sound().play(name);
      if (myAct === "chop") impact("slash", { power: 0.25, dealt: true, silent: true });
    };
    tick();
    const id = window.setInterval(tick, gap);
    return () => window.clearInterval(id);
  }, [myAct, working, sound, me?.role]);

  // 새 이벤트 → 연출·소리·알림·타격감
  const lastFresh = useRef(0);
  useEffect(() => {
    if (fresh.seq === lastFresh.current) return;
    lastFresh.current = fresh.seq;
    const now = performance.now();
    const s = sound();
    const add: FxItem[] = [];
    const mine = snap.players[mySeat];
    const near = (x: number, z: number, r: number) => !!mine && Math.hypot(mine.x - x, mine.z - z) < r;
    const nm = (seat: number) => (seat === mySeat ? "나" : (names[seat] ?? `${seat + 1}번`));
    /* eslint-disable react-hooks/set-state-in-effect */
    for (const ev of fresh.events) {
      switch (ev.k) {
        case "go":
          s.play("go");
          showBanner("🏮 영업 시작!", "go", "주문표를 보고 재료 → 손질 → 불 → 접시 → 테이블!", 1600);
          break;
        case "guest":
          s.play(ev.group ? "group" : "guest");
          pushFeed(
            <>
              🪑 {ev.t + 1}번 테이블 주문: {ev.dishes.map((d) => `${DISH_INFO[d].emoji} ${DISH_INFO[d].name}`).join(" + ")}
              {ev.group && " 👥"}
            </>,
          );
          break;
        case "grab":
          if (ev.s === mySeat) s.play(ev.kind === "plate" ? "grabPlate" : ev.kind === "ext" ? "grabExt" : "grab");
          else if (near(ev.x, ev.z, 3)) s.play("grab");
          break;
        case "put":
          if (ev.s === mySeat || near(ev.x, ev.z, 3)) s.play("put");
          break;
        case "drop":
          if (ev.s === mySeat) s.play("drop");
          break;
        case "insert":
          add.push({ ev, at: now });
          if (ev.s === mySeat || near(ev.x, ev.z, 4)) s.play("insert", ev.start ? 1 : 0);
          if (ev.s === mySeat && ev.start) impact("thump", { power: 0.3, dealt: true, silent: true });
          break;
        case "cookDone":
          add.push({ ev, at: now });
          s.play("ding");
          break;
        case "burnt":
          add.push({ ev, at: now });
          s.play("burnt");
          pushFeed(<>{ev.fire ? "⬛" : "💦"} {DISH_INFO[ev.dish].emoji} {DISH_INFO[ev.dish].name}이 {ev.fire ? "탔어요 — 빨리 꺼내요!" : "퉁퉁 불었어요"}</>);
          break;
        case "fire":
          add.push({ ev, at: now });
          s.play(ev.spread ? "spread" : "fire");
          setFlash({ id: ev.id, tone: "bad" });
          shared.current.shake = Math.max(shared.current.shake, 0.5);
          impact("boom", { power: 0.7, hurt: true, camera: true, silent: true });
          showBanner(ev.spread ? "🔥 불이 옆으로 번졌어요!" : `🔥 불이야! −${FIRE_PENALTY}`, "alert", "🧯 소화기를 들고 불 앞에서 K(🔪)를 누르고 있어요", 2200);
          break;
        case "out":
          add.push({ ev, at: now });
          s.play("out");
          if (ev.s === mySeat) {
            showBanner("🧯 불 껐다!", "gold", undefined, 1000);
            impact("splat", { power: 0.5, dealt: true, camera: true, silent: true });
          } else pushFeed(<><SeatTag seat={ev.s} names={names} me={mySeat} /> 🧯 불 끔</>);
          break;
        case "plate":
          add.push({ ev, at: now });
          if (ev.s === mySeat || near(ev.x, ev.z, 4)) s.play("plate");
          if (ev.s === mySeat && ev.dish !== "burnt") showBanner(`🍽️ ${DISH_INFO[ev.dish].emoji} ${DISH_INFO[ev.dish].name} 담기`, "info", "주문한 테이블로 가져가요", 900);
          break;
        case "serve":
          add.push({ ev, at: now });
          s.play("serve", ev.s === mySeat ? ev.streak : 1);
          if (ev.done && ev.tip >= DISH_INFO[ev.dish].price * 0.4) s.play("happy");
          if (ev.s === mySeat) {
            impact("clack", { power: 0.45, dealt: true, silent: true });
            const extra = [ev.tip > 0 ? `💰 팁 +${ev.tip}` : "", ev.streak >= 3 ? `🔥 ${ev.streak}연속` : ""].filter(Boolean).join(" · ");
            showBanner(`${DISH_INFO[ev.dish].emoji} +${ev.v}`, "gold", extra || undefined, 1000);
          } else pushFeed(<><SeatTag seat={ev.s} names={names} me={mySeat} /> {DISH_INFO[ev.dish].emoji} {ev.t + 1}번 테이블 +{ev.v}</>);
          break;
        case "angry":
          add.push({ ev, at: now });
          s.play("angry");
          setFlash({ id: ev.id, tone: "bad" });
          shared.current.shake = Math.max(shared.current.shake, 0.25);
          impact("thump", { power: 0.5, hurt: true, camera: true, silent: true });
          showBanner(`😠 ${ev.t + 1}번 테이블 손님이 화나서 갔어요 −${ANGRY_PENALTY}`, "bad", undefined, 1500);
          break;
        case "leave":
          if (near(ev.x, ev.z, 6)) s.play("leave");
          break;
        case "chopped":
          add.push({ ev, at: now });
          if (ev.s === mySeat || near(ev.x, ev.z, 3)) s.play("chopped");
          if (ev.s === mySeat) {
            impact("slash", { power: 0.55, dealt: true, camera: true, silent: true });
            showBanner(`🔪 ${ingLabel(ev.ing, true)}`, "info", undefined, 700);
          }
          break;
        case "washed":
          add.push({ ev, at: now });
          if (ev.s === mySeat || near(ev.x, ev.z, 3)) s.play("washed");
          break;
        case "dirty":
          s.play("dirty");
          break;
        case "trash":
          if (ev.s === mySeat || near(ev.x, ev.z, 3)) s.play("trash");
          break;
        case "throw":
          add.push({ ev, at: now });
          if (ev.s === mySeat || near(ev.x, ev.z, 5)) s.play("throw");
          break;
        case "catch":
          add.push({ ev, at: now });
          if (ev.s === mySeat || ev.from === mySeat) {
            s.play("catch");
            if (ev.s === mySeat) {
              impact("clack", { power: 0.35, dealt: true, silent: true });
              showBanner("🙌 받았다!", "info", ev.from !== mySeat ? `${nm(ev.from)}이 던진 재료` : undefined, 800);
            }
          }
          break;
        case "land":
          if (near(ev.x, ev.z, 4)) s.play("land");
          break;
        case "goal":
          add.push({ ev, at: now });
          s.play("goal");
          if (ev.s === mySeat) {
            impact("clack", { power: 0.6, dealt: true, camera: true, silent: true, flash: "#fde68a" });
            showBanner("🎯 골인!", "gold", "던져서 바로 넣었어요", 900);
          }
          break;
        case "eggBreak":
          add.push({ ev, at: now });
          s.play("eggBreak");
          if (near(ev.x, ev.z, 5)) impact("splat", { power: 0.5, camera: true, silent: true });
          pushFeed(<>🥚 계란이 바닥에 떨어져 깨졌어요</>);
          break;
        case "blocked":
          if (ev.s === mySeat) {
            s.play("blocked");
            showBanner(WHY_TEXT[ev.why] ?? "안 돼요", "info", undefined, 1000);
          }
          break;
        case "dash":
          if (ev.s !== mySeat) {
            const o = snap.players[ev.s];
            if (o && near(o.x, o.z, 5)) s.play("dash");
          }
          break;
        case "bump":
          if (ev.p > 3.5 && (ev.a === mySeat || ev.b === mySeat)) {
            s.play("bump", ev.p);
            impact("thump", { power: Math.min(1, ev.p / 10), hurt: ev.b === mySeat, dealt: ev.a === mySeat, camera: true, silent: true });
          }
          break;
        case "incident": {
          const info = INCIDENT_INFO[ev.e];
          s.play(ev.e === "rain" ? "rain" : ev.e === "gas" ? "gas" : ev.e === "group" ? "group" : ev.e === "cat" ? "cat" : ev.e === "soldout" ? "soldout" : ev.e === "tv" ? "tv" : "incident");
          let sub: string = info.desc;
          if (ev.e === "soldout" && ev.a >= 0) {
            const ing = L.slots[ev.a]?.ing;
            if (ing) sub = `${ING_INFO[ing].emoji} ${ING_INFO[ing].name} 상자가 비었어요 — 배달 오는 중 (${INCIDENT_INFO.soldout.ms / 1000}초)`;
          }
          if (ev.e === "cat") sub = `${ev.a === 0 ? "왼쪽" : "오른쪽"}에서 들어와요 — 닿으면 떨어뜨려요`;
          showBanner(`🚨 ${info.emoji} ${info.name}!`, "alert", sub, 2200);
          break;
        }
        case "incidentEnd":
          if (ev.e === "gas") showBanner("🔥 화력 돌아왔어요", "info", undefined, 900);
          if (ev.e === "soldout") showBanner("📦 재료 도착!", "info", undefined, 900);
          break;
        case "catSteal":
          s.play("catSteal");
          pushFeed(<>🐈 고양이가 {ev.kind !== "plate" && ev.kind !== "ext" && ev.kind !== "trash" ? ING_INFO[ev.kind].emoji : ""} 물고 달아나요!</>);
          break;
        case "catDrop":
          add.push({ ev, at: now });
          s.play("catDrop");
          if (ev.s === mySeat) showBanner("🐈 쫓아냈다!", "gold", "떨어뜨린 재료를 주워요", 900);
          break;
        case "catGone":
          if (ev.stolen) pushFeed(<>🐈 고양이가 재료를 물고 갔어요…</>);
          break;
        case "star":
          s.play("star");
          setFlash({ id: ev.id, tone: "gold" });
          showBanner(`${"★".repeat(ev.n)} ${STAR_TITLES[ev.n]}`, "gold", ev.n < 3 ? `다음 ★까지 ${snap.targets[ev.n] - snap.score}점` : "최고 등급!", 1800);
          break;
        case "over":
          s.play(starsFor(snap) >= 1 ? "victory" : "defeat");
          break;
        default:
          break;
      }
    }
    if (add.length) setFx((f) => [...f.filter((x) => now - x.at < 1700), ...add].slice(-60));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [fresh, snap, mySeat, names, pushFeed, showBanner, sound, L]);

  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 650);
    return () => window.clearTimeout(id);
  }, [flash]);

  const countLeft = snap.phase === "countdown" ? Math.ceil((snap.phaseEnd - snap.t) / 1000) : 0;
  const lastCount = useRef(0);
  useEffect(() => {
    if (countLeft > 0 && countLeft <= 3 && countLeft !== lastCount.current) sound().play("tick");
    lastCount.current = countLeft;
  }, [countLeft, sound]);

  const lastClock = useRef(0);
  useEffect(() => {
    if (working && leftSec <= 10 && leftSec > 0 && leftSec !== lastClock.current) sound().play("clock", leftSec);
    lastClock.current = leftSec;
  }, [leftSec, working, sound]);

  const dashReady = !!me && working && snap.t >= me.dashCdAt;
  const lastReady = useRef(true);
  useEffect(() => {
    if (dashReady && !lastReady.current) sound().play("ready");
    lastReady.current = dashReady;
  }, [dashReady, sound]);

  // 🚨 기구 경보: 카메라에 안 잡힌 기구도 알 수 있게 무대 위에 칩으로 (곧 탐 · 탔음 · 불)
  const cookerAlerts = working
    ? L.slots
        .filter((sl) => sl.kind === "cooker" && sl.cooker)
        .map((sl) => ({ sl, v: cookerView(snap, sl.id) }))
        .filter(({ v }) => v.cs === "fire" || v.cs === "burnt" || (v.cs === "done" && v.frac > 0.6))
        .map(({ sl, v }) => ({ id: sl.id, cooker: sl.cooker!, level: v.cs === "fire" ? ("fire" as const) : v.cs === "burnt" ? ("burnt" as const) : ("soon" as const), left: v.cs === "burnt" && COOKER_INFO[sl.cooker!].fire ? Math.ceil(((1 - v.frac) * FIRE_AFTER_MS) / 1000) : 0 }))
        .sort((a, b) => (a.level === "fire" ? 0 : a.level === "burnt" ? 1 : 2) - (b.level === "fire" ? 0 : b.level === "burnt" ? 1 : 2))
    : [];
  const soonKey = cookerAlerts
    .filter((a) => a.level === "soon")
    .map((a) => a.id)
    .join(",");
  const lastSoon = useRef("");
  useEffect(() => {
    const prev = new Set(lastSoon.current.split(",").filter(Boolean));
    if (soonKey.split(",").some((id) => id && !prev.has(id))) sound().play("warn");
    lastSoon.current = soonKey;
  }, [soonKey, sound]);

  const uiClick = useCallback(() => sound().play("ui"), [sound]);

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
  const use3d = view.mode === "3d" && canGl;
  const cdFrac = (until: number, total: number) => (snap.t >= until ? 1 : Math.max(0, 1 - (until - snap.t) / total));
  const stars = starsFor(snap);
  const nextTarget = stars < 3 ? snap.targets[stars] : snap.targets[2];
  const topTarget = snap.targets[2] * 1.12;
  const rackSlot = L.slots.find((x) => x.kind === "rack");
  const sinkSlot = L.slots.find((x) => x.kind === "sink");
  const cleanPlates = rackSlot ? snap.slots[rackSlot.id].clean : 0;
  const dirtyPlates = sinkSlot ? snap.slots[sinkSlot.id].dirty : 0;

  // 주문표 (급한 순)
  const tickets = useMemo(
    () =>
      snap.tables
        .map((t, k) => ({ t, k }))
        .filter(({ t }) => t.state === "wait")
        .sort((a, b) => a.t.deadline - b.t.deadline),
    [snap.tables],
  );

  // 내 손 안내
  let hint: ReactNode = null;
  if (me && working) {
    if (myItem) {
      let where = "";
      if (myItem.kind === "plate") {
        if (myItem.food === null) where = "다 익은 기구(✓) 앞에서 🤲 — 담겨요";
        else if (myItem.food === "burnt") where = "🗑️ 쓰레기통에 버려요";
        else {
          const k = snap.tables.findIndex((t) => tableWants(t, myItem) >= 0);
          where = k >= 0 ? `🪑 ${k + 1}번 테이블로 가져가요 (원 안에 들어가면 내려놔요)` : "지금 이 메뉴를 기다리는 테이블이 없어요 — 배식대에 올려 둬요";
        }
      } else if (myItem.kind === "cider") {
        const k = snap.tables.findIndex((t) => tableWants(t, myItem) >= 0);
        where = k >= 0 ? `🪑 ${k + 1}번 테이블로 (접시 없이 그대로)` : "사이다 주문이 없어요";
      } else if (myItem.kind === "ext") where = "🔥 불 앞에서 K(🔪)를 누르고 있어요 · 다 끄면 🧯 걸이에";
      else if (myItem.kind === "trash") where = "🗑️ 쓰레기통에 버려요";
      else {
        const n = needOf(myItem);
        const cookers = n ? L.slots.filter((sl) => sl.kind === "cooker" && sl.cooker && DISH_INFO[COOKER_INFO[sl.cooker].dish].needs.some((x) => x.ing === n.ing && x.cut === n.cut)) : [];
        const kinds = [...new Set(cookers.map((sl) => sl.cooker!))];
        const ready = cookers.some((sl) => cookerAccepts(sl, snap.slots[sl.id], n!));
        if (kinds.length) where = `→ ${kinds.map((k) => `${COOKER_INFO[k].emoji} ${COOKER_INFO[k].name}(${DISH_INFO[COOKER_INFO[k].dish].name})`).join(" · ")}${ready ? "" : " — 지금은 다 차 있어요"}`;
        if (CUTTABLE.includes(myItem.kind as IngKind) && !myItem.cut) where += `${where ? " · " : ""}🔪 도마에 놓고 썰면 ${ingLabel(myItem.kind as IngKind, true)}`;
        if (myItem.kind === "egg") where += " · 던지면 깨질 수 있어요";
      }
      hint = (
        <span className="flex flex-wrap items-center gap-1.5">
          <b>{itemName(myItem)}</b>
          <span className="text-white/70 light:text-slate-600">{where}</span>
        </span>
      );
    } else if (wt && wt.act !== "none" && wt.slot >= 0) {
      hint = <span>🔪 {touch ? "🔪 버튼" : "K"}를 누르고 있으면 {wt.act === "chop" ? "썰어요" : wt.act === "wash" ? `설거지 (더러운 접시 ${dirtyPlates}장)` : "불을 꺼요"}</span>;
    } else if (target?.target) {
      const tg = target.target;
      if (tg.type === "slot") {
        const sl = L.slots[tg.slot];
        const st = snap.slots[tg.slot];
        const what =
          sl.kind === "crate" || sl.kind === "ice"
            ? `${ING_INFO[sl.ing!].emoji} ${ING_INFO[sl.ing!].name} 꺼내기`
            : sl.kind === "rack"
              ? `🍽️ 접시 꺼내기 (${st.clean}장)`
              : sl.kind === "cooker"
                ? "⬛ 탄 음식 꺼내기"
                : (() => {
                    const it = itemOf(snap, st.item);
                    return it ? `${itemName(it)} 집기` : "집기";
                  })();
        hint = (
          <span>
            🤲 {touch ? "잡기 버튼" : "Space"}로 {what}
          </span>
        );
      } else if (tg.type === "floor") hint = <span>🤲 바닥에 떨어진 것 줍기</span>;
    } else if (target?.why) hint = <span className="text-amber-200 light:text-amber-700">{WHY_TEXT[target.why]}</span>;
  }

  return (
    <div className="flex flex-col gap-2">
      {/* 위 HUD */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700">
        <span className="font-bold text-white light:text-slate-900">
          🏮 포장마차 · {LEVEL_INFO[snap.options.level].emoji} 손님 {LEVEL_INFO[snap.options.level].name}
          {practice && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
        </span>
        <span className="tabular-nums">{snap.phase === "countdown" ? "개점 준비" : snap.phase === "gameOver" ? "마감!" : leftSec <= 20 ? <b className="text-orange-300 light:text-orange-600">⏱ 마감 {leftSec}초</b> : <>⏱ 남은 {Math.floor(leftSec / 60)}:{String(leftSec % 60).padStart(2, "0")}</>}</span>
        {working && incident && (
          <span className="rounded-full bg-rose-500/25 px-2 py-0.5 font-semibold text-rose-100 light:text-rose-700">
            🚨 {INCIDENT_INFO[incident.k].emoji} {INCIDENT_INFO[incident.k].name} · {Math.ceil((incident.until - snap.t) / 1000)}초
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              uiClick();
              setRecipes((v) => !v);
            }}
            className="rounded-full border border-white/15 px-2.5 py-1 light:border-slate-300"
            aria-expanded={recipes}
          >
            📋 레시피
          </button>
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
      {recipes && (
        <div className="grid grid-cols-1 gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white/80 sm:grid-cols-2 light:border-slate-200 light:bg-white light:text-slate-700">
          {DISH_IDS.map((d) => (
            <div key={d} className="flex flex-wrap items-center gap-1.5">
              <b className="w-24 shrink-0">
                {DISH_INFO[d].emoji} {DISH_INFO[d].name}
              </b>
              <RecipeLine dish={d} />
              <span className="text-white/50 light:text-slate-400">{DISH_INFO[d].price}원</span>
            </div>
          ))}
        </div>
      )}

      {/* 팀 매출 + ★ */}
      <div className="flex flex-col gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs light:border-slate-200 light:bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-white light:text-slate-900">
            💰 매출 <b className="text-base tabular-nums text-amber-200 light:text-amber-700">{snap.score}</b>
            <span className="ml-2 text-amber-300" aria-label={`별 ${stars}개`}>
              {"★".repeat(stars)}
              <span className="text-white/40 light:text-slate-300">{"★".repeat(3 - stars)}</span>
            </span>
            {stars < 3 && <span className="ml-1.5 font-normal text-white/55 light:text-slate-500">다음 ★ {nextTarget}</span>}
          </span>
          <span className="text-white/60 tabular-nums light:text-slate-500">
            🍽️ {snap.served}그릇 · 😠 {snap.angry} · 🔥 {snap.fires} · 접시 <b className={cleanPlates === 0 ? "text-rose-300 light:text-rose-600" : ""}>{cleanPlates}</b>장{dirtyPlates > 0 && <span className="text-sky-200 light:text-sky-700"> · 🧽 {dirtyPlates}장</span>}
          </span>
        </div>
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/10 light:bg-slate-200" role="progressbar" aria-valuenow={snap.score} aria-valuemax={snap.targets[2]} aria-label="별 진행도">
          <div className="h-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-[width]" style={{ width: `${Math.max(0, Math.min(100, (snap.score / topTarget) * 100))}%` }} />
          {snap.targets.map((t, i) => (
            <span key={i} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[9px] leading-none text-white drop-shadow" style={{ left: `${(t / topTarget) * 100}%` }} aria-hidden>
              ★
            </span>
          ))}
        </div>
      </div>

      {/* 주문표 */}
      <div className="flex min-h-[3.25rem] gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
        {tickets.length === 0 && <div className="flex items-center rounded-lg border border-dashed border-white/15 px-3 text-white/45 light:border-slate-300 light:text-slate-400">{working ? "주문 기다리는 중…" : "주문표"}</div>}
        {tickets.map(({ t, k }) => {
          const frac = Math.max(0, Math.min(1, (t.deadline - snap.t) / t.patienceMs));
          const sec = Math.max(0, Math.ceil((t.deadline - snap.t) / 1000));
          const face = frac > 0.5 ? "😊" : frac > 0.25 ? "😐" : "😠";
          const bar = frac > 0.5 ? "bg-emerald-400" : frac > 0.25 ? "bg-amber-400" : "bg-rose-500";
          const mineWanted = !!myItem && tableWants(t, myItem) >= 0;
          return (
            <div key={k} className={`flex min-w-[8.5rem] shrink-0 flex-col gap-0.5 rounded-lg border px-2 py-1 ${mineWanted ? "border-white ring-2 ring-white/60" : "border-white/10 light:border-slate-200"} ${frac <= 0.25 ? "animate-pulse" : ""} bg-slate-900/70 light:bg-white`}>
              <span className="flex items-center justify-between gap-1 font-bold text-white light:text-slate-900">
                <span>
                  🪑{k + 1}
                  {t.group && " 👥"}
                </span>
                <span className="tabular-nums">
                  {face} {sec}초
                </span>
              </span>
              {t.dishes.map((d, i) => (
                <span key={i} className={`flex flex-wrap items-center gap-1 ${t.served[i] ? "text-white/35 line-through light:text-slate-300" : "text-white light:text-slate-800"}`}>
                  <b>
                    {DISH_INFO[d].emoji} {DISH_INFO[d].name}
                  </b>
                  {t.served[i] ? "✓" : <RecipeLine dish={d} compact />}
                </span>
              ))}
              <span className="h-1.5 w-full overflow-hidden rounded-full bg-white/10 light:bg-slate-200">
                <span className={`block h-full ${bar}`} style={{ width: `${frac * 100}%` }} />
              </span>
            </div>
          );
        })}
      </div>

      {/* 무대 */}
      <div
        ref={stageRef}
        className={`relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#15121c] select-none light:border-slate-200 ${full ? "fixed inset-0 z-[80] h-[100dvh] w-screen rounded-none border-0" : touch ? "h-[58svh] min-h-[340px]" : "aspect-[16/10] max-h-[72vh]"}`}
      >
        {use3d ? <PochaScene shared={shared} names={names} seatCount={snap.seatCount} quality={quality} fx={fx} onFps={(f) => f < 28 && !lowFps && setLowFps(true)} /> : <Pocha2D shared={shared} />}

        {flash && <div key={flash.id} className={`pointer-events-none absolute inset-0 z-10 animate-[pc-flash_0.65s_ease-out] ${flash.tone === "gold" ? "shadow-[inset_0_0_80px_24px_rgba(251,191,36,0.7)]" : "shadow-[inset_0_0_80px_24px_rgba(244,63,94,0.7)]"}`} />}
        {working && incident?.k === "rain" && <div className="pointer-events-none absolute inset-0 z-[5] bg-[repeating-linear-gradient(105deg,rgba(186,230,253,0.0)_0px,rgba(186,230,253,0.0)_14px,rgba(186,230,253,0.22)_15px,rgba(186,230,253,0.0)_16px)]" />}

        {/* 이름표 (위치는 무대가 매 프레임 옮김) */}
        <div className="pointer-events-none absolute inset-0 z-10">
          {snap.players.map((p) => {
            const hb = itemOf(snap, p.hold);
            return (
              <div
                key={p.seat}
                ref={(el) => {
                  shared.current.labels[p.seat] = el;
                }}
                className="absolute top-0 left-0 flex flex-col items-center gap-0.5 whitespace-nowrap"
                style={{ display: "none" }}
              >
                <div className="flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-bold text-white shadow">
                  <span style={{ color: SEAT_COLORS[p.seat % 6] }} aria-hidden>
                    {SEAT_SYMBOLS[p.seat % 6]}
                  </span>
                  {p.role !== "none" && <span aria-label={ROLE_INFO[p.role].name}>{ROLE_INFO[p.role].emoji}</span>}
                  <span className="max-w-[5.5rem] truncate"><SeatName>{p.seat === mySeat ? "나" : (names[p.seat] ?? `${p.seat + 1}번`)}</SeatName></span>
                  {hb && <span aria-label={itemName(hb)}>{hb.kind === "plate" ? (hb.food && hb.food !== "burnt" ? DISH_INFO[hb.food].emoji : hb.food === "burnt" ? "⬛" : "🍽️") : hb.kind === "ext" ? "🧯" : hb.kind === "trash" ? "⬛" : ingEmoji(hb.kind, hb.cut)}</span>}
                  {p.act === "chop" && <span aria-label="써는 중">🔪</span>}
                  {p.act === "wash" && <span aria-label="설거지 중">🧽</span>}
                </div>
                {p.seat === mySeat && <div className="h-0 w-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-white" />}
              </div>
            );
          })}
        </div>

        {cookerAlerts.length > 0 && (
          <div className="pointer-events-none absolute top-11 left-2 z-20 flex max-w-[46%] flex-col items-start gap-1" role="status" aria-live="polite">
            {cookerAlerts.slice(0, 4).map((a) => (
              <div
                key={a.id}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-black shadow-lg ${a.level === "fire" ? "animate-pulse bg-orange-500 text-white" : a.level === "burnt" ? "bg-rose-700 text-white" : "animate-pulse bg-amber-300 text-slate-950"}`}
              >
                <span aria-hidden>{a.level === "fire" ? "🔥" : a.level === "burnt" ? "⬛" : "⚠️"}</span>
                <span>
                  {COOKER_INFO[a.cooker].emoji} {COOKER_INFO[a.cooker].name}
                </span>
                <span className="font-bold">{a.level === "fire" ? "불! 🧯" : a.level === "burnt" ? (a.left > 0 ? `탔어요 · ${a.left}초 뒤 불` : "탔어요 — 꺼내요") : "곧 타요 — 담아요!"}</span>
              </div>
            ))}
          </div>
        )}

        <div className="pointer-events-none absolute top-2 right-2 z-20 flex max-w-[60%] flex-col items-end gap-1">
          {feed.map((f) => (
            <div key={f.id} className="rounded-lg bg-black/55 px-2 py-1 text-[11px] text-white shadow">
              {f.text}
            </div>
          ))}
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-[14%] z-20 flex flex-col items-center gap-2 px-3">
          {snap.phase === "countdown" && (
            <div className="flex flex-col items-center">
              <span className="text-sm font-bold text-white drop-shadow">🏮 {snap.options.seconds / 60}분 영업</span>
              <span key={countLeft} className="animate-[pc-pop_0.5s_ease-out] text-7xl font-black text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.35)]">
                {countLeft}
              </span>
              <span className="mt-1 max-w-sm rounded-full bg-black/45 px-3 py-1 text-center text-xs text-white">
                {touch ? "왼쪽을 끌어 이동 · 🤲 잡기/놓기/담기 · 🔪 누르고 있기(손질·설거지) / 톡(던지기) · 💨 돌진" : "WASD 이동 · Space 잡기/놓기/담기 · K 누르고 있기(손질·설거지·소화) / 톡(던지기) · Shift 돌진"}
              </span>
              {me && me.role !== "none" && (
                <span className="mt-1 rounded-full px-3 py-1 text-xs font-bold text-slate-950" style={{ background: SEAT_COLORS[mySeat % 6] }}>
                  내 역할: {ROLE_INFO[me.role].emoji} {ROLE_INFO[me.role].name} — {ROLE_INFO[me.role].desc}
                </span>
              )}
              <span className="mt-1 rounded-full bg-black/45 px-3 py-1 text-[11px] text-white">★ {snap.targets.join(" · ")}점</span>
            </div>
          )}
          {banners.map((b) => (
            <div
              key={b.id}
              className={`animate-[pc-pop_0.4s_ease-out] rounded-2xl px-5 py-2 text-center shadow-xl ${b.tone === "go" ? "bg-amber-300 text-slate-900" : b.tone === "gold" ? "bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950" : b.tone === "bad" ? "bg-rose-600 text-white" : b.tone === "alert" ? "bg-gradient-to-b from-rose-500 to-orange-500 text-white" : "bg-slate-900/80 text-white"}`}
            >
              <div className={b.tone === "go" ? "text-3xl font-black" : "text-lg font-black"}>{b.text}</div>
              {b.sub && <div className="text-[11px] font-semibold opacity-90">{b.sub}</div>}
            </div>
          ))}
        </div>

        {snap.phase === "gameOver" && <FinalPanel snap={snap} names={names} mySeat={mySeat} />}

        {notice && <div className="absolute inset-x-0 top-12 z-30 mx-auto w-fit rounded-full bg-amber-500/90 px-3 py-1 text-xs font-bold text-slate-900">{notice}</div>}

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

        {touch && !ended && snap.phase !== "gameOver" && me && (
          <>
            <Joystick onMove={controls.setStick} />
            <div className="absolute right-3 bottom-3 z-20 flex items-end gap-2">
              <ActButton label="💨" sub="돌진" ariaLabel="돌진" frac={cdFrac(me.dashCdAt, me.role === "server" ? SERVER_DASH_CD_MS : DASH_CD_MS)} onDown={() => controls.press("dash")} />
              <ActButton
                label={myItem && myItem.kind !== "plate" && myItem.kind !== "ext" ? "🎯" : myItem?.kind === "ext" ? "🧯" : "🔪"}
                sub={myItem && myItem.kind !== "plate" && myItem.kind !== "ext" ? "던지기" : myItem?.kind === "ext" ? "뿌리기" : "작업"}
                ariaLabel="작업 또는 던지기"
                hot={!!wt && wt.act !== "none" && wt.slot >= 0}
                onDown={() => controls.setWork(true)}
                onUp={() => controls.setWork(false)}
              />
              <ActButton label={myItem ? "⬇️" : "🤲"} sub={myItem ? "놓기" : "잡기"} big hot={!!target?.target && target.target.type !== "drop"} ariaLabel={myItem ? "놓기 또는 담기" : "잡기"} onDown={() => controls.press("grab")} />
            </div>
          </>
        )}
      </div>

      {/* 내 상태 + 키 안내 */}
      {me && snap.phase !== "gameOver" && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/75 light:border-slate-200 light:bg-white light:text-slate-600">
          {me.role !== "none" && (
            <span className="font-bold text-white light:text-slate-900" title={ROLE_INFO[me.role].desc}>
              {ROLE_INFO[me.role].emoji} {ROLE_INFO[me.role].name}
            </span>
          )}
          {hint ?? <span className="text-white/50 light:text-slate-400">주문표를 보고 재료 상자로 — {touch ? "🤲" : "Space"}로 꺼내요</span>}
          <Meter label="💨 돌진" frac={cdFrac(me.dashCdAt, me.role === "server" ? SERVER_DASH_CD_MS : DASH_CD_MS)} />
          {!touch && <span className="text-white/55 light:text-slate-400">WASD 이동 · Space/J/E 잡기·놓기·담기 · K/F 누르고 있기 = 손질·설거지·소화, 톡 = 던지기 · Shift/L 돌진 · 테이블 원에 들어가면 자동 서빙</span>}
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
        @keyframes pc-pop { 0% { transform: scale(0.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes pc-flash { 0% { opacity: 1 } 100% { opacity: 0 } }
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

function FinalPanel({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const stars = starsFor(snap);
  const order = [...snap.players].sort((a, b) => b.stats.serveValue - a.stats.serveValue || a.seat - b.seat);
  const best = (f: (p: PlayerState) => number) => {
    const max = Math.max(...snap.players.map(f));
    return { seats: max > 0 ? snap.players.filter((p) => f(p) === max).map((p) => p.seat) : [], max };
  };
  const serves = best((p) => p.stats.serves);
  const chops = best((p) => p.stats.chops);
  const washes = best((p) => p.stats.washes);
  const cooks = best((p) => p.stats.cooks);
  const fires = best((p) => p.stats.extinguished);
  const goals = best((p) => p.stats.goals);
  const catches = best((p) => p.stats.catches);
  const awards: { icon: string; title: string; seats: number[]; value: string }[] = [
    { icon: "🍽️", title: "최다 서빙", seats: serves.seats, value: `${serves.max}그릇` },
    { icon: "🔪", title: "칼질왕", seats: chops.seats, value: `${chops.max}번` },
    { icon: "🧽", title: "설거지왕", seats: washes.seats, value: `${washes.max}장` },
    { icon: "🍳", title: "불맛 장인", seats: cooks.seats, value: `조리 ${cooks.max}번` },
    { icon: "🧯", title: "소방관", seats: fires.seats, value: `${fires.max}번` },
    { icon: "🎯", title: "골인왕", seats: goals.seats, value: `${goals.max}번` },
    { icon: "🙌", title: "캐치왕", seats: catches.seats, value: `${catches.max}번` },
  ].filter((a) => a.seats.length > 0);
  return (
    <div className="absolute inset-x-3 top-[5%] z-30 mx-auto max-h-[88%] max-w-md overflow-y-auto rounded-2xl border border-amber-300/30 bg-slate-950/90 p-4 text-white shadow-2xl">
      <p className="text-center text-xs text-white/60">
        마감! · {snap.options.seconds / 60}분 영업 · {LEVEL_INFO[snap.options.level].emoji} 손님 {LEVEL_INFO[snap.options.level].name}
      </p>
      <p className="mt-1 text-center text-4xl text-amber-300" aria-label={`별 ${stars}개`}>
        {"★".repeat(stars)}
        <span className="text-white/20">{"★".repeat(3 - stars)}</span>
      </p>
      <p className="mt-1 text-center text-2xl font-black">{STAR_TITLES[stars]}</p>
      <p className="mt-1 text-center text-sm">
        매출 <b className="text-lg text-amber-200 tabular-nums">{snap.score}</b> <span className="text-white/50">/ ★ {snap.targets.join(" · ")}</span>
      </p>
      <p className="mt-1 text-center text-[11px] text-white/60 tabular-nums">
        🍽️ {snap.served}그릇 · 🪑 손님 {snap.guests} · 😠 화남 {snap.angry} (−{ANGRY_PENALTY}) · 🔥 불 {snap.fires} (−{FIRE_PENALTY}) · ⬛ 탐 {snap.burnt}
      </p>
      <ol className="mt-3 flex flex-col gap-1.5 text-sm">
        {order.map((p) => (
          <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${p.seat === mySeat ? "bg-white/10" : ""}`} title={`${SEAT_COLOR_NAMES[p.seat % 6]} ${SEAT_SYMBOLS[p.seat % 6]}`}>
            <span className="flex items-center gap-2">
              <SeatTag seat={p.seat} names={names} me={mySeat} />
              {p.role !== "none" && <span title={ROLE_INFO[p.role].name}>{ROLE_INFO[p.role].emoji}</span>}
            </span>
            <span className="text-right text-[11px] text-white/70 tabular-nums">
              🍽️{p.stats.serves} · 🔪{p.stats.chops} · 🧽{p.stats.washes} · 🍳{p.stats.cooks} · <b className="text-sm text-amber-200">{p.stats.serveValue}원</b>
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
      <p className="mt-3 text-center text-[11px] text-white/50">★1 이상이면 모두 승리로 기록돼요 · 개인 금액은 내가 서빙한 매출</p>
    </div>
  );
}
