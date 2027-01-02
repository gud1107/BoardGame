"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import { arenaOf, underfoot } from "./arena";
import { BOMB, BUCKET, GUN, HIDE_MS, KO_SPLASH_R, ROLLER, SPECIAL_FULL, TEAM_COLORS, TEAM_EMOJI, TEAM_NAMES, TEAM_SYMBOLS, TEAM_TEXT, WEAPON_INFO, rangeOf, teamOf } from "./data";
import { LocalPlayer } from "./local";
import type { Snap, SnapBuffer } from "./net";
import RulebookModal from "./RulebookModal";
import { areaOf, isFinal, isOut, pctOf, type Cause, type GameEvent, type PlayerInput } from "./sim";
import Stage2D from "./Stage2D";
import { assistAim, flipOf, newCtl, screenToField, type SceneShared } from "./stage";
import { getPaintSound } from "./paintSound";
import SeatName from "@/games/shared/bot/SeatName";

const FieldScene = dynamic(() => import("./three/FieldScene"), { ssr: false, loading: () => null });

/** 물감 총싸움 게임 화면 (룰북 §8): 무대 + HUD + 조작(키보드·마우스 / 두 엄지) + 두구두구 결과 */

export interface PaintBoardProps {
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

const VIEW_KEY = "paint-fight:view";
const PATTERN_KEY = "paint-fight:pattern";
const SEND_MS = 80;
const STICK_R = 46;

const webglOk = () => {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
};
const save = (k: string, v: string) => {
  try {
    window.localStorage.setItem(k, v);
  } catch {
    /* 저장 안 돼도 됨 */
  }
};
const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
};
/** 좁은 이름표용: 봇 이름의 레벨 머리말을 뗀다 */
const short = (n: string | undefined, seat: number) => (n ?? `${seat + 1}번`).replace(/^🤖 \[Lv\.\d+\] /, "🤖 ");
/** 막대 무늬: 색을 못 갈라도 점과 빗금으로 */
const barStyle = (team: number) => ({
  backgroundColor: TEAM_COLORS[team],
  backgroundImage: team === 0 ? "radial-gradient(rgba(255,255,255,.38) 1.6px, transparent 2px)" : "repeating-linear-gradient(45deg, rgba(255,255,255,.26) 0 3px, transparent 3px 8px)",
  backgroundSize: team === 0 ? "9px 9px" : undefined,
});
const HOW: Record<Cause, string> = { shot: "💦", roll: "🖌️", bomb: "💣", rain: "🌧️" };

interface Banner {
  id: number;
  text: string;
  sub?: string;
  tone: "go" | "info" | "bad" | "good";
}
interface Feed {
  id: number;
  by: number;
  s: number;
  how: Cause;
}
interface Stick {
  id: number;
  x0: number;
  y0: number;
  dx: number;
  dy: number;
}

/** 판 기준 좌표를 화면에 보일 막대기 */
function StickView({ stick, side, icon }: { stick: Stick | null; side: "left" | "right"; icon: string }) {
  const base = stick ? { left: stick.x0 - 56, top: stick.y0 - 56 } : side === "left" ? { left: 14, bottom: 14 } : { right: 14, bottom: 14 };
  return (
    <div aria-hidden className={`pointer-events-none absolute z-20 h-28 w-28 rounded-full border-2 border-white/60 bg-slate-900/25 ${stick ? "" : "opacity-60"}`} style={base}>
      <div className="absolute top-1/2 left-1/2 flex h-12 w-12 items-center justify-center rounded-full border border-white/80 bg-white/75 text-xl shadow" style={{ transform: `translate(-50%, -50%) translate(${stick?.dx ?? 0}px, ${stick?.dy ?? 0}px)` }}>
        {icon}
      </div>
    </div>
  );
}

export default function PaintBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, notice }: PaintBoardProps) {
  const [view2d, setView2d] = useState(false);
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  const [pattern, setPattern] = useState(false);
  /** 느렸던 경기 — 다음 경기부터 가볍게 (경기 중에 화질을 바꾸면 화면이 멈춘다) */
  const [slowSeed, setSlowSeed] = useState<number | null>(null);
  const [rulebook, setRulebook] = useState(false);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [feed, setFeed] = useState<Feed[]>([]);
  const [pops, setPops] = useState<{ id: number; text: string; x: number; bad: boolean }[]>([]);
  const [left, setLeft] = useState<Stick | null>(null);
  const [right, setRight] = useState<Stick | null>(null);
  const ids = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const [local] = useState(() => new LocalPlayer());
  const shared = useRef<SceneShared>({ buf, local, mySeat, predict: !isHost, ctl: { ...newCtl(), aim: (-flipOf(mySeat) * Math.PI) / 2 }, pointer: null, aimWorld: null, labels: [], shake: 0, turned: false, bursts: [] });

  const me = snap.players[mySeat];
  const team = teamOf(mySeat);
  const arena = arenaOf(snap.arena, snap.seatCount);
  const fighting = snap.phase === "fight";
  const out = !!me && fighting && isOut(me, snap.t);
  const left_ms = fighting ? Math.max(0, snap.phaseEnd - snap.t) : 0;
  const final = isFinal(snap, snap.t);
  const hidden = fighting && left_ms <= HIDE_MS;
  const ready = snap.options.specials && !!me && me.special >= SPECIAL_FULL;
  const sound = getPaintSound;

  useEffect(() => {
    const sh = shared.current;
    sh.buf = buf;
    sh.mySeat = mySeat;
    sh.predict = !isHost;
  }, [buf, mySeat, isHost]);
  useEffect(() => {
    // 저장된 보기 설정·기기 종류는 마운트 뒤에 읽는다 (서버 렌더와 맞추기)
    /* eslint-disable react-hooks/set-state-in-effect */
    try {
      setView2d(window.localStorage.getItem(VIEW_KEY) === "2d");
      setPattern(window.localStorage.getItem(PATTERN_KEY) === "1");
    } catch {
      /* 기본값 */
    }
    setCanGl(webglOk());
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", !fighting ? 0 : final ? 2 : 1);

  const banner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1500) => {
    const id = ++ids.current;
    setBanners((b) => [...b.slice(-1), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);
  const pop = useCallback((text: string, bad = false) => {
    const id = ++ids.current;
    setPops((p) => [...p.slice(-3), { id, text, bad, x: 38 + Math.random() * 24 }]);
    window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 900);
  }, []);

  const addFeed = useCallback((x: Feed) => {
    setFeed((f) => [...f.filter((y) => y.id !== x.id).slice(-3), x]);
    window.setTimeout(() => setFeed((f) => f.filter((y) => y.id !== x.id)), 4200);
  }, []);

  /* ── 조작 ───────────────────────────────────────────────────────────── */
  const held = useRef(new Set<string>());
  const mouse = useRef(false);
  const sticks = useRef<{ left: Stick | null; right: Stick | null }>({ left: null, right: null });
  const onInputRef = useRef(onInput);
  const endedRef = useRef(ended);
  useEffect(() => {
    onInputRef.current = onInput;
    endedRef.current = ended;
  });

  const send = useCallback(() => {
    const sh = shared.current;
    const s = sh.buf.latest();
    if (!s) return;
    local.sync(s, mySeat);
    onInputRef.current(local.report(s, sh.ctl));
  }, [local, mySeat]);

  const fireItem = useCallback(
    (what: "bomb" | "rain") => {
      const sh = shared.current;
      const s = sh.buf.latest();
      const p = s?.players[mySeat];
      if (!s || !p || endedRef.current || s.phase !== "fight" || isOut(p, s.t) || p.away) return;
      if (what === "bomb") {
        if (p.ink < BOMB.cost) {
          sound().play("denied");
          pop("💧 물감이 모자라요", true);
          return;
        }
        if (sh.buf.simLive(performance.now()) < p.nextBombAt) return;
        local.press("bomb");
        sound().play("toss");
      } else {
        if (!s.options.specials) return;
        if (p.special < SPECIAL_FULL) {
          sound().play("denied");
          pop("🌧️ 더 칠해야 모여요", true);
          return;
        }
        local.press("rain");
      }
      send();
    },
    [local, mySeat, pop, send, sound],
  );

  useEffect(() => {
    const MOVE = ["ArrowLeft", "KeyA", "ArrowRight", "KeyD", "ArrowUp", "KeyW", "ArrowDown", "KeyS", "ShiftLeft", "ShiftRight", "Space"];
    const down = (e: KeyboardEvent) => {
      if (typing(e) || endedRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "KeyE" && !e.repeat) fireItem("bomb");
      if ((e.code === "KeyQ" || e.code === "KeyF") && !e.repeat) fireItem("rain");
      if (!MOVE.includes(e.code)) return;
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
      held.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => void held.current.delete(e.code);
    const blur = () => {
      held.current.clear();
      mouse.current = false;
      sticks.current = { left: null, right: null };
      setLeft(null);
      setRight(null);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [fireItem]);

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (ended) return;
    if (e.pointerType !== "touch") {
      if (e.button === 2) fireItem("bomb");
      else if (e.button === 0) {
        mouse.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const side = x < r.width * 0.45 ? "left" : "right";
    if (sticks.current[side]) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const st: Stick = { id: e.pointerId, x0: Math.max(58, Math.min(r.width - 58, x)), y0: Math.max(58, Math.min(r.height - 58, y)), dx: 0, dy: 0 };
    shared.current.pointer = null;
    sticks.current[side] = st;
    (side === "left" ? setLeft : setRight)(st);
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    const side = sticks.current.left?.id === e.pointerId ? "left" : sticks.current.right?.id === e.pointerId ? "right" : null;
    if (!side) return;
    const st = sticks.current[side]!;
    const r = e.currentTarget.getBoundingClientRect();
    let dx = e.clientX - r.left - st.x0;
    let dy = e.clientY - r.top - st.y0;
    const l = Math.hypot(dx, dy);
    if (l > STICK_R) {
      dx = (dx / l) * STICK_R;
      dy = (dy / l) * STICK_R;
    }
    const next = { ...st, dx, dy };
    sticks.current[side] = next;
    (side === "left" ? setLeft : setRight)(next);
  };
  const onUp = (e: RPointerEvent) => {
    if (e.pointerType !== "touch") {
      if (e.button === 0 || e.type === "pointercancel") mouse.current = false;
      return;
    }
    if (sticks.current.left?.id === e.pointerId) {
      sticks.current.left = null;
      setLeft(null);
    }
    if (sticks.current.right?.id === e.pointerId) {
      sticks.current.right = null;
      setRight(null);
    }
  };

  /* ── 매 프레임: 누른 것 읽기 · 쏘는 소리 · 방장에게 알리기 ─────────── */
  useEffect(() => {
    let raf = 0;
    let lastSent = 0;
    let nextShot = 0;
    let nextFar = 0;
    let shots = 0;
    let wasEmpty = false;
    let wasSlide = false;
    let wasFull = true;
    let wasReady = false;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const sh = shared.current;
      const s = sh.buf.latest();
      const a = sh.buf.arena();
      const p = s?.players[mySeat];
      if (!s || !a || !p) return;
      const c = sh.ctl;
      const h = held.current;
      const { left: l, right: r } = sticks.current;
      const on = (...k: string[]) => k.some((x) => h.has(x));
      let rx = (on("ArrowRight", "KeyD") ? 1 : 0) - (on("ArrowLeft", "KeyA") ? 1 : 0);
      let uy = (on("ArrowUp", "KeyW") ? 1 : 0) - (on("ArrowDown", "KeyS") ? 1 : 0);
      if (l) {
        const m = Math.hypot(l.dx, l.dy) / STICK_R;
        // 살짝만 밀어도 끝까지 달린다
        const k = m < 0.16 ? 0 : Math.min(1, m * 1.5) / m / STICK_R;
        rx = l.dx * k;
        uy = -l.dy * k;
      }
      const mv = screenToField(sh, rx, uy);
      c.mx = mv.x;
      c.mz = mv.z;
      const moving = Math.hypot(rx, uy) > 0.2;
      const usingTouch = !!l || !!r || !sh.pointer;
      const canPlay = s.phase === "fight" && !isOut(p, s.t) && !p.away;
      if (r) {
        const m = Math.hypot(r.dx, r.dy);
        if (m > STICK_R * 0.28) {
          const d = screenToField(sh, r.dx, -r.dy);
          c.aim = Math.atan2(d.z, d.x);
        }
        const near = assistAim(sh, c.aim, now);
        c.dist = near ? near.dist : rangeOf(p.weapon) * (m > STICK_R * 0.28 ? 0.45 + (0.55 * m) / STICK_R : 0.8);
        if (near) c.aim = near.aim;
      } else if (usingTouch) {
        if (moving) c.aim = Math.atan2(c.mz, c.mx);
        c.dist = rangeOf(p.weapon) * 0.85;
      }
      c.fire = canPlay && (!!r || mouse.current);
      // 휴대폰은 쏘지 않고 우리 색 위를 달리면 저절로 미끄러진다
      c.slide = usingTouch && !on("ShiftLeft", "ShiftRight", "Space") ? touch && moving && !c.fire : on("ShiftLeft", "ShiftRight", "Space");

      const b = local.body;
      const play = sound();
      if (canPlay) {
        const W = p.weapon === "gun" ? GUN : p.weapon === "bucket" ? BUCKET : null;
        const need = W ? W.cost : 1;
        const empty = c.fire && p.ink < need + 0.5;
        if (empty && !wasEmpty) {
          play.play("empty");
          pop("💧 물감이 없어요!", true);
        }
        wasEmpty = empty || (wasEmpty && p.ink < 15);
        if (c.fire && !empty && now >= nextShot) {
          if (W) {
            nextShot = now + W.every;
            play.play(p.weapon === "gun" ? "shot" : "bucket", (shots++ * 0.37) % 1);
          } else if (Math.hypot(b.vx, b.vz) > ROLLER.minSpeed) {
            nextShot = now + 175;
            play.play("roll");
          }
        }
        if (b.slide && !wasSlide) play.play("slide");
        wasSlide = b.slide;
        const full = p.ink > 97;
        if (full && !wasFull) play.play("full");
        wasFull = full || (wasFull && p.ink > 60);
        const rdy = s.options.specials && p.special >= SPECIAL_FULL;
        if (rdy && !wasReady) {
          play.play("ready");
          banner("🌧️ 먹구름 준비 완료!", "good", touch ? "🌧️ 단추를 눌러요" : "Q 또는 F", 1600);
        }
        wasReady = rdy;
        // 가까이서 남이 쏘는 소리
        if (now >= nextFar && s.players.some((o) => o.seat !== mySeat && o.fire && !isOut(o, s.t) && Math.hypot(o.x - b.x, o.z - b.z) < 8)) {
          nextFar = now + 170;
          play.play("splat", 0.15);
        }
        if (now - lastSent >= SEND_MS) {
          lastSent = now;
          send();
        }
      } else if (s.phase === "countdown" && now - lastSent >= 250) {
        lastSent = now;
        send();
      }
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [banner, local, mySeat, pop, send, sound, touch]);

  /* ── 이벤트 → 알림 ──────────────────────────────────────────────────── */
  const lastFresh = useRef(0);
  useEffect(() => {
    if (fresh.seq === lastFresh.current) return;
    lastFresh.current = fresh.seq;
    const s = sound();
    const sh = shared.current;
    const who = (k: number) => (k === mySeat ? "나" : short(names[k], k));
    const near = (x: number, z: number) => Math.max(0, 1 - Math.hypot(x - local.body.x, z - local.body.z) / 13);
    // 새 스냅샷의 이벤트를 알림으로 옮기는 곳 — 이벤트 묶음마다 한 번만 돈다
    for (const ev of fresh.events) {
      if (ev.k === "go") {
        s.play("go");
        banner("칠해라!", "go", undefined, 900);
      } else if (ev.k === "hit") {
        sh.bursts.push({ x: ev.x, y: 1, z: ev.z, team: teamOf(ev.by), n: 5, pow: 0.8 });
        if (ev.s === mySeat) {
          s.play("ouch");
          sh.shake = Math.max(sh.shake, 0.35);
          impact("splat", { power: Math.min(0.6, ev.dmg / 90), hurt: true, camera: true, silent: true });
        } else if (ev.by === mySeat) s.play("hit");
      } else if (ev.k === "out") {
        sh.bursts.push({ x: ev.x, y: 0.9, z: ev.z, team: teamOf(ev.by), n: 34, pow: 1.35, ring: KO_SPLASH_R });
        // 새 이벤트 묶음마다 한 번만 넣는다
        // eslint-disable-next-line react-hooks/set-state-in-effect
        addFeed({ id: ev.id, by: ev.by, s: ev.s, how: ev.how });
        if (ev.s === mySeat) {
          s.play("out");
          sh.shake = 1;
          impact("splat", { power: 0.9, hurt: true, camera: true });
        } else if (ev.by === mySeat) {
          s.play("ko");
          impact("splat", { power: 0.6, dealt: true, camera: true, silent: true });
          pop(`💦 ${who(ev.s)} 흠뻑!`);
        } else s.play("koOther");
      } else if (ev.k === "back" && ev.s === mySeat) s.play("back");
      else if (ev.k === "boom") {
        const k = near(ev.x, ev.z);
        sh.bursts.push({ x: ev.x, y: 0.3, z: ev.z, team: teamOf(ev.s), n: 36, pow: 1.6, ring: BOMB.r });
        s.play("boom");
        if (k > 0.35) impact("splat", { power: 0.5 * k, dealt: ev.s === mySeat, camera: true, silent: true });
      } else if (ev.k === "flick" && ev.s === mySeat) s.play("flick");
      else if (ev.k === "rain") {
        s.play("rain");
        banner(`🌧️ ${who(ev.s)}의 물감 먹구름!`, teamOf(ev.s) === team ? "good" : "bad", undefined, 1500);
      } else if (ev.k === "round") banner(`${ev.round}번째 판 — ${arenaOf(snap.arena, snap.seatCount).name}`, "info", undefined, 2200);
      else if (ev.k === "final") {
        s.play("final");
        banner("⏰ 막판 30초!", "go", "물감도 먹구름도 1.5배 빨리 차요", 2000);
      } else if (ev.k === "hide") {
        s.play("hide");
        banner("🙈 점수를 가렸어요", "info", "끝날 때까지 아무도 몰라요", 1800);
      } else if (ev.k === "end") {
        s.play("end");
        banner("그만!", "go", undefined, 1100);
      } else if (ev.k === "over") s.play(snap.ranks?.[mySeat] === 1 ? "victory" : "defeat");
    }
  }, [fresh, snap, mySeat, names, addFeed, banner, pop, local, sound, team]);

  const count = snap.phase === "countdown" ? Math.ceil((snap.phaseEnd - snap.t) / 1000) : fighting && left_ms <= 5000 ? Math.ceil(left_ms / 1000) : 0;
  const lastCount = useRef(0);
  useEffect(() => {
    if (count > 0 && count <= 5 && count !== lastCount.current && (fighting || count <= 3)) sound().play("tick");
    lastCount.current = count;
  }, [count, fighting, sound]);

  const seed = snap.seed;
  const onFps = useCallback((f: number) => f < 30 && setSlowSeed((o) => o ?? seed), [seed]);
  const openTier = useOpeningTier();
  const quality: "high" | "low" = noteActiveTier(touch || (slowSeed !== null && slowSeed !== seed) ? "low" : openTier);
  const use3d = !view2d && canGl;
  const click = () => sound().play("ui");
  const chip = "rounded-full border border-white/15 px-2.5 py-1 light:border-slate-300";
  const pct: [number, number] = [pctOf(arena, snap.cover[0]), pctOf(arena, snap.cover[1])];
  const weapons = snap.players.map((p) => p.weapon).join(",");
  const outSec = me && out ? Math.max(1, Math.ceil((me.outUntil - snap.t) / 1000)) : 0;
  const under = me && fighting && !out ? underfoot(arena, buf.cells(0), me.x, me.z, team) : 0;
  const mm = `${Math.floor(Math.ceil(left_ms / 1000) / 60)}:${String(Math.ceil(left_ms / 1000) % 60).padStart(2, "0")}`;
  const tip = !fighting || out || !me ? null : me.ink < 14 ? (touch ? "💧 물감 부족! 손을 떼고 우리 색 위를 달려요" : "💧 물감 부족! 우리 색 위에서 Shift로 미끄러져요") : under === 2 && !me.fire ? "🐌 상대 색 위에선 느려요 — 칠하면서 가요" : null;

  return (
    <div className="flex flex-col gap-2">
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700 ${touch ? "[@media(max-height:480px)]:py-1" : ""}`}>
        <span className="font-bold text-white light:text-slate-900">
          🎨 {snap.round}/{snap.options.rounds}판
          <span className="ml-1.5 font-normal text-white/65 light:text-slate-500">{arena.name}</span>
          {practice && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
        </span>
        <span className="font-bold tabular-nums" aria-label={`이긴 판 ${TEAM_NAMES[0]} ${snap.wins[0]}, ${TEAM_NAMES[1]} ${snap.wins[1]}`}>
          {TEAM_EMOJI[0]} {snap.wins[0]} : {snap.wins[1]} {TEAM_EMOJI[1]}
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={pattern}
            onClick={() => {
              click();
              setPattern(!pattern);
              save(PATTERN_KEY, pattern ? "0" : "1");
            }}
            className={`${chip} ${pattern ? "bg-amber-400/20 font-bold" : ""}`}
          >
            ◍ 무늬 진하게
          </button>
          {canGl && (
            <button
              type="button"
              onClick={() => {
                click();
                setView2d(!view2d);
                save(VIEW_KEY, view2d ? "3d" : "2d");
                shared.current.turned = false;
              }}
              className={chip}
            >
              {view2d ? "🎥 3D로" : "🗺️ 2D로"}
            </button>
          )}
          <button
            data-bar-dup="rules"
            type="button"
            onClick={() => {
              click();
              setRulebook(true);
            }}
            className={chip}
          >
            📖 룰북
          </button>
          <SuiteSoundHud suite={getPaintSound} icon="🎨" label="물감 펑크" preview="splat" />
        </span>
      </div>

      {/* 두 팀 사람들 */}
      <div className={`grid grid-cols-2 gap-2 ${touch ? "[@media(max-height:480px)]:hidden" : ""}`}>
        {[0, 1].map((t) => (
          <div key={t} className={`flex flex-wrap items-center gap-1 rounded-xl border px-2 py-1.5 text-xs ${t === 1 ? "justify-end" : ""} ${t === team ? "border-white/40 bg-white/10 light:border-slate-400 light:bg-slate-100" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"}`}>
            {snap.players
              .filter((p) => p.team === t)
              .map((p) => {
                const o = fighting && isOut(p, snap.t);
                return (
                  <span key={p.seat} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-white light:text-slate-900 ${p.seat === mySeat ? "bg-white/15 font-bold light:bg-white" : ""} ${o ? "opacity-55" : ""}`}>
                    <span aria-hidden style={{ color: TEAM_COLORS[t] }}>
                      {TEAM_SYMBOLS[t]}
                    </span>
                    <span aria-hidden>{o ? "💦" : WEAPON_INFO[p.weapon].emoji}</span>
                    <span className="max-w-[5.5rem] truncate"><SeatName>{p.seat === mySeat ? "나" : short(names[p.seat], p.seat)}</SeatName></span>
                    {p.away && <span className="text-[10px] opacity-70">🤖대신</span>}
                  </span>
                );
              })}
          </div>
        ))}
      </div>

      <div
        ref={stageRef}
        data-table-3d={use3d ? "" : undefined}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative w-full touch-none overflow-hidden rounded-2xl border border-white/10 bg-[#bfe3f7] select-none light:border-slate-200 ${fighting ? "cursor-crosshair" : ""} ${touch ? "h-[72svh] min-h-[300px] [@media(max-height:480px)]:h-[calc(100svh-4.5rem)]" : "aspect-[16/10] max-h-[78vh]"}`}
      >
        {use3d ? <FieldScene key={quality} shared={shared} names={names} weapons={weapons} mySeat={mySeat} seatCount={snap.seatCount} arenaId={snap.arena} range={rangeOf(me?.weapon ?? "gun")} quality={quality} pattern={pattern} onFps={onFps} /> : <Stage2D shared={shared} />}

        {/* 젖은 만큼 화면 둘레에 상대 물감 */}
        {me && fighting && !out && me.hp < 100 && <div aria-hidden className="pointer-events-none absolute inset-0 z-10" style={{ opacity: (1 - me.hp / 100) * 0.85, background: `radial-gradient(ellipse at 50% 50%, transparent 52%, ${TEAM_COLORS[1 - team]} 118%)` }} />}

        {use3d && (
          <div className="pointer-events-none absolute inset-0 z-10">
            {snap.players.map((p) => (
              <div
                key={p.seat}
                ref={(n) => {
                  shared.current.labels[p.seat] = n;
                }}
                className="absolute top-0 left-0 rounded-full bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white"
                style={{ display: "none" }}
              >
                <span style={{ color: TEAM_TEXT[p.team] }}>{TEAM_SYMBOLS[p.team]}</span> {p.seat === mySeat ? "나" : short(names[p.seat], p.seat).slice(0, 9)}
              </div>
            ))}
          </div>
        )}

        {/* 위: 넓이 막대 + 시간 */}
        {(fighting || snap.phase === "countdown") && (
          <div className="pointer-events-none absolute inset-x-2 top-2 z-20 mx-auto flex max-w-xl items-center gap-2">
            <div className="relative h-7 flex-1 overflow-hidden rounded-full border-2 border-white bg-white shadow-lg" role="img" aria-label={hidden ? "점수 가림" : `${TEAM_NAMES[0]} ${pct[0]}퍼센트, ${TEAM_NAMES[1]} ${pct[1]}퍼센트`}>
              {hidden ? (
                <div className="flex h-full items-center justify-center bg-[repeating-linear-gradient(45deg,#334155_0_10px,#1e293b_10px_20px)] text-xs font-black text-white">🙈 결과는 끝나고!</div>
              ) : (
                <>
                  <div className="absolute inset-y-0 left-0 transition-[width] duration-200" style={{ ...barStyle(0), width: `${pct[0]}%` }} />
                  <div className="absolute inset-y-0 right-0 transition-[width] duration-200" style={{ ...barStyle(1), width: `${pct[1]}%` }} />
                  <span className="absolute inset-y-0 left-2 flex items-center text-xs font-black text-slate-950 tabular-nums [text-shadow:0_0_3px_#fff,0_0_3px_#fff]">
                    {TEAM_SYMBOLS[0]} {pct[0].toFixed(1)}%
                  </span>
                  <span className="absolute inset-y-0 right-2 flex items-center text-xs font-black text-slate-950 tabular-nums [text-shadow:0_0_3px_#fff,0_0_3px_#fff]">
                    {pct[1].toFixed(1)}% {TEAM_SYMBOLS[1]}
                  </span>
                </>
              )}
            </div>
            <div className={`rounded-xl px-2.5 py-0.5 font-mono text-xl font-black text-white tabular-nums ${final ? "bg-rose-600" : "bg-slate-900/80"} ${fighting && left_ms <= 10_000 ? "animate-pulse" : ""}`}>{fighting ? mm : `${snap.options.secs}초`}</div>
          </div>
        )}

        {/* 누가 누구를 적셨나 */}
        <div className="pointer-events-none absolute top-12 right-2 z-20 flex flex-col items-end gap-1">
          {feed.map((f) => (
            <div key={f.id} className={`flex items-center gap-1 rounded-full bg-slate-900/75 px-2 py-0.5 text-[11px] font-bold ${f.by === mySeat || f.s === mySeat ? "ring-2 ring-white" : ""}`}>
              <span style={{ color: TEAM_TEXT[teamOf(f.by)] }}>
                {TEAM_SYMBOLS[teamOf(f.by)]} {f.by === mySeat ? "나" : short(names[f.by], f.by).slice(0, 9)}
              </span>
              <span>{HOW[f.how]}</span>
              <span style={{ color: TEAM_TEXT[teamOf(f.s)] }}>
                {TEAM_SYMBOLS[teamOf(f.s)]} {f.s === mySeat ? "나" : short(names[f.s], f.s).slice(0, 9)}
              </span>
            </div>
          ))}
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-[42%] z-20 h-0">
          {pops.map((p) => (
            <div key={p.id} className={`absolute -translate-x-1/2 animate-[pf-rise_0.9s_ease-out_forwards] text-xl font-black whitespace-nowrap ${p.bad ? "text-rose-600" : "text-slate-900"}`} style={{ left: `${p.x}%`, WebkitTextStroke: "5px #fff", paintOrder: "stroke fill" }}>
              {p.text}
            </div>
          ))}
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-[17%] z-20 flex flex-col items-center gap-1.5 px-3">
          {snap.phase === "countdown" && (
            <div className="flex flex-col items-center text-center text-white">
              <span className="rounded-2xl px-4 py-1 text-lg font-black shadow-lg" style={{ background: TEAM_COLORS[team] }}>
                {TEAM_EMOJI[team]} 나는 {TEAM_NAMES[team]} {TEAM_SYMBOLS[team]}
              </span>
              {count <= 3 && count > 0 && (
                <span key={count} className="animate-[pf-pop_0.5s_ease-out] text-7xl font-black drop-shadow-[0_4px_0_rgba(15,40,80,0.55)]">
                  {count}
                </span>
              )}
              <span className="mt-2 max-w-md rounded-2xl bg-slate-900/80 px-3 py-1.5 text-xs leading-relaxed break-keep">
                {touch ? "왼손으로 달리고 오른손으로 겨눠 쏴요 · 안 쏘고 우리 색 위를 달리면 🌊 미끄러지며 물감이 차요" : "WASD 달리기 · 마우스로 겨누고 왼쪽 단추로 칠하기 · Shift 🌊 미끄러지기(물감 충전) · 오른쪽 단추 💣 풍선"}
              </span>
            </div>
          )}
          {banners.map((b) => (
            <div key={b.id} className={`animate-[pf-pop_0.3s_ease-out] rounded-2xl px-4 py-1 text-center shadow-lg ${b.tone === "go" ? "bg-amber-300 text-slate-900" : b.tone === "bad" ? "bg-rose-600 text-white" : b.tone === "good" ? "bg-emerald-400 text-slate-950" : "bg-slate-900/80 text-white"}`}>
              <div className={b.tone === "go" ? "text-2xl font-black" : "text-sm font-black"}>{b.text}</div>
              {b.sub && <div className="text-[11px] font-semibold break-keep opacity-90">{b.sub}</div>}
            </div>
          ))}
          {fighting && count > 0 && (
            <span key={`e${count}`} className="animate-[pf-pop_0.4s_ease-out] text-6xl font-black text-rose-600" style={{ WebkitTextStroke: "8px #fff", paintOrder: "stroke fill" }}>
              {count}
            </span>
          )}
        </div>

        {out && (
          <div className="pointer-events-none absolute inset-x-0 top-[34%] z-20 flex flex-col items-center text-white">
            <span className="rounded-2xl bg-slate-900/80 px-5 py-2 text-center">
              <span className="block text-lg font-black">💦 흠뻑 젖었다!</span>
              <span className="block text-4xl font-black tabular-nums">{outSec}</span>
              <span className="block text-xs text-white/80">말리고 나서 출발 자리로 돌아가요</span>
            </span>
          </div>
        )}

        {/* 아래 가운데: 물감통 · 먹구름 */}
        {me && (fighting || snap.phase === "countdown") && !out && (
          <div className={`pointer-events-none absolute inset-x-0 z-20 mx-auto flex w-[min(38%,17rem)] min-w-32 flex-col gap-1 ${touch ? "bottom-2" : "bottom-3"}`}>
            {tip && <div className="mx-auto w-max max-w-[88vw] self-center rounded-full bg-slate-900/85 px-3 py-1 text-center text-[11px] font-bold break-keep whitespace-nowrap text-white">{tip}</div>}
            {me.hp < 100 && (
              <div className="h-2 overflow-hidden rounded-full border border-white bg-slate-900/70">
                <div className={`h-full ${me.hp < 40 ? "bg-rose-500" : "bg-emerald-400"}`} style={{ width: `${me.hp}%` }} />
              </div>
            )}
            <div className={`relative h-5 overflow-hidden rounded-full border-2 bg-slate-900/70 ${me.ink < 14 ? "animate-pulse border-rose-500" : "border-white"}`} role="meter" aria-label="물감" aria-valuenow={Math.round(me.ink)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full" style={{ ...barStyle(team), width: `${me.ink}%` }} />
              <span aria-hidden className="absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `${BOMB.cost}%` }} />
              <span className="absolute inset-0 flex items-center justify-between px-2 text-[10px] font-black text-white [text-shadow:0_1px_2px_#000,0_0_3px_#000]">
                <span>
                  {WEAPON_INFO[me.weapon].emoji} {WEAPON_INFO[me.weapon].name}
                </span>
                <span>{me.slide ? "🌊 충전" : me.ink >= BOMB.cost ? "💣 OK" : ""}</span>
              </span>
            </div>
            {snap.options.specials && !touch && (
              <div className={`relative h-3.5 overflow-hidden rounded-full border bg-slate-900/70 ${ready ? "animate-pulse border-yellow-300" : "border-white/60"}`}>
                <div className={`h-full ${ready ? "bg-yellow-400" : "bg-violet-500"}`} style={{ width: `${Math.min(100, me.special)}%` }} />
                <span className={`absolute inset-0 text-center text-[9px] leading-3 font-black ${ready ? "text-slate-950" : "text-white"}`}>{ready ? "🌧️ Q · F 로 먹구름!" : "🌧️ 먹구름"}</span>
              </div>
            )}
          </div>
        )}

        {/* 손가락 조작 */}
        {touch && me && (fighting || snap.phase === "countdown") && !me.away && (
          <>
            <StickView stick={left} side="left" icon="🏃" />
            <StickView stick={right} side="right" icon={WEAPON_INFO[me.weapon].emoji} />
            <button
              type="button"
              aria-label="물감 풍선 던지기"
              onPointerDown={(e) => {
                e.stopPropagation();
                fireItem("bomb");
              }}
              className={`absolute right-3 bottom-[9.2rem] z-30 flex h-16 w-16 touch-none flex-col items-center justify-center rounded-full border-2 text-white shadow-xl active:scale-95 ${me.ink >= BOMB.cost ? "border-white bg-rose-500" : "border-white/50 bg-slate-900/60"}`}
            >
              <span className="text-2xl leading-none">💣</span>
              <span className="text-[10px] font-bold">풍선</span>
            </button>
            {snap.options.specials && (
              <button
                type="button"
                aria-label="물감 먹구름 부르기"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  fireItem("rain");
                }}
                className={`absolute right-[5.4rem] bottom-[9.2rem] z-30 flex h-16 w-16 touch-none flex-col items-center justify-center overflow-hidden rounded-full border-2 shadow-xl active:scale-95 ${ready ? "animate-pulse border-white bg-yellow-400 text-slate-950" : "border-white/50 bg-slate-900/60 text-white"}`}
              >
                {!ready && <span aria-hidden className="absolute inset-x-0 bottom-0 bg-violet-500/80" style={{ height: `${Math.min(100, me.special)}%` }} />}
                <span className="relative text-2xl leading-none">🌧️</span>
                <span className="relative text-[10px] font-bold">{ready ? "먹구름!" : `${Math.floor(me.special)}%`}</span>
              </button>
            )}
          </>
        )}

        {snap.phase === "roundEnd" && <RoundResult key={snap.round} snap={snap} names={names} mySeat={mySeat} />}
        {snap.phase === "gameOver" && <FinalPanel snap={snap} names={names} mySeat={mySeat} />}
        {notice && <div className="absolute inset-x-0 bottom-[38%] z-30 mx-auto w-fit rounded-full bg-amber-500/95 px-3 py-1 text-xs font-bold text-slate-900">{notice}</div>}
      </div>

      {(ended || snap.phase === "gameOver") && (
        <div className="flex justify-center gap-2">
          <button type="button" onClick={onLeave} className="min-h-11 rounded-xl border border-white/15 px-4 text-sm text-white/70 light:border-slate-300 light:text-slate-600">
            나가기
          </button>
          {isHost && onRestart && (
            <button type="button" onClick={onRestart} className="min-h-11 rounded-xl bg-amber-400 px-5 text-sm font-semibold text-slate-900 hover:bg-amber-300">
              다시하기
            </button>
          )}
        </div>
      )}

      {rulebook && <RulebookModal onClose={() => setRulebook(false)} />}
      <style>{`
        @keyframes pf-pop { 0% { transform: scale(0.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes pf-rise { 0% { transform: translateY(0) scale(0.7); opacity: 0 } 20% { transform: translateY(-8px) scale(1.1); opacity: 1 } 100% { transform: translateY(-46px) scale(1); opacity: 0 } }
      `}</style>
    </div>
  );
}

function Name({ seat, names, me }: { seat: number; names: Record<number, string>; me: number }) {
  const t = teamOf(seat);
  return (
    <span className="inline-flex items-center gap-1 font-semibold">
      <span aria-hidden style={{ color: TEAM_TEXT[t] }}>
        {TEAM_SYMBOLS[t]}
      </span>
      <span className="max-w-[7rem] truncate text-white"><SeatName>{seat === me ? "나" : short(names[seat], seat)}</SeatName></span>
    </span>
  );
}

const DRUM_FROM = 1100;
const DRUM_MS = 2000;

/** 판 결과: 카메라가 마당을 위에서 비추는 동안 두 막대가 두구두구 차오른다 */
function RoundResult({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const last = snap.history[snap.history.length - 1];
  const [k, setK] = useState(0);
  const winner = last?.winner ?? -1;
  const mine = teamOf(mySeat);
  useEffect(() => {
    let raf = 0;
    let stage = 0;
    const t0 = performance.now() + DRUM_FROM;
    const loop = () => {
      const u = Math.max(0, Math.min(1, (performance.now() - t0) / DRUM_MS));
      if (stage === 0 && u > 0) {
        stage = 1;
        getPaintSound().play("drum");
      }
      setK(u);
      if (u < 1) raf = requestAnimationFrame(loop);
      else if (stage === 1) {
        stage = 2;
        getPaintSound().play(winner === mine || winner < 0 ? "roundWin" : "roundLose");
        impact("splat", { power: 0.5, dealt: true, silent: true });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [winner, mine]);
  if (!last) return null;
  // 끝에서 잠깐 뜸 들이고 마저 찬다
  const e = k < 0.72 ? (k / 0.72) ** 0.8 * 0.8 : 0.8 + ((k - 0.72) / 0.28) ** 2.4 * 0.2;
  const done = k >= 1;
  return (
    <div className="absolute inset-x-3 bottom-3 z-30 mx-auto max-w-xl rounded-2xl border border-white/20 bg-slate-950/88 p-3 text-center text-white shadow-2xl">
      <div className="flex flex-col gap-1.5">
        {[0, 1].map((t) => (
          <div key={t} className="flex items-center gap-2">
            <span className="w-[6.6rem] text-left text-xs font-bold whitespace-nowrap">
              <span style={{ color: TEAM_TEXT[t] }}>{TEAM_SYMBOLS[t]}</span> {TEAM_EMOJI[t]} {TEAM_NAMES[t]}
            </span>
            <span className="h-6 flex-1 overflow-hidden rounded-full bg-white/10">
              <span className={`block h-full rounded-full ${done && winner === t ? "animate-pulse" : ""}`} style={{ ...barStyle(t), width: `${last.pct[t] * e}%` }} />
            </span>
            <b className="w-14 text-right text-lg tabular-nums">{(last.pct[t] * e).toFixed(1)}%</b>
          </div>
        ))}
      </div>
      <p className={`mt-1.5 text-lg font-black ${done ? "animate-[pf-pop_0.4s_ease-out]" : "opacity-60"}`}>
        {!done ? "두구두구두구…" : winner < 0 ? "🤝 똑같이 칠했어요! 이번 판은 무승부" : `${TEAM_EMOJI[winner]} ${TEAM_NAMES[winner]} 승리! ${Math.abs(last.pct[0] - last.pct[1]).toFixed(1)}%p 차이`}
      </p>
      {done && (
        <p className="flex items-center justify-center gap-1.5 text-xs text-white/75">
          🎨 가장 많이 칠한 사람 <Name seat={last.mvp} names={names} me={mySeat} />
        </p>
      )}
    </div>
  );
}

function FinalPanel({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const w = snap.winnerTeam ?? -1;
  const best = (f: (p: (typeof snap.players)[number]) => number) => {
    const max = Math.max(...snap.players.map(f));
    return { max, seats: max > 0 ? snap.players.filter((p) => f(p) === max).map((p) => p.seat) : [] };
  };
  const awards = [
    { t: "🎨 칠하기 왕", v: "㎡", ...best((p) => areaOf(p.stats.cells)) },
    { t: "💦 물벼락", v: "번 적심", ...best((p) => p.stats.kos) },
    { t: "💣 풍선 명사수", v: "명", ...best((p) => p.stats.bombKos) },
    { t: "🖌️ 롤러 불도저", v: "명", ...best((p) => p.stats.rollKos) },
    { t: "🔁 색 뒤집기", v: "㎡", ...best((p) => areaOf(p.stats.stolen)) },
    { t: "🌊 미끄럼 선수", v: "m", ...best((p) => Math.round(p.stats.slid)) },
  ].filter((a) => a.seats.length > 0 && a.seats.length < Math.max(2, snap.seatCount - 1));
  return (
    <div className="absolute inset-x-3 top-[4%] z-30 mx-auto max-h-[92%] max-w-lg overflow-y-auto rounded-2xl border border-white/20 bg-slate-950/90 p-4 text-white shadow-2xl">
      <p className="text-center text-2xl font-black">{w < 0 ? "🤝 무승부!" : w === teamOf(mySeat) ? "🏆 우리 팀 승리!" : `${TEAM_EMOJI[w]} ${TEAM_NAMES[w]} 승리`}</p>
      <p className="text-center text-sm font-bold tabular-nums">
        {TEAM_EMOJI[0]} {snap.wins[0]} : {snap.wins[1]} {TEAM_EMOJI[1]}
      </p>
      <div className="mt-1 flex flex-wrap justify-center gap-1.5 text-[11px] text-white/75 tabular-nums">
        {snap.history.map((h) => (
          <span key={h.round} className="rounded-full bg-white/[0.07] px-2 py-0.5">
            {h.round}판 {h.pct[0].toFixed(1)} : {h.pct[1].toFixed(1)}
          </span>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {[0, 1].map((t) => (
          <ul key={t} className="rounded-xl border bg-white/[0.04] p-2 text-xs" style={{ borderColor: `${TEAM_COLORS[t]}99` }}>
            {snap.players
              .filter((p) => p.team === t)
              .sort((a, b) => b.stats.cells - a.stats.cells)
              .map((p) => (
                <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-1.5 py-0.5 ${p.seat === mySeat ? "bg-white/10" : ""}`}>
                  <span className="flex items-center gap-1">
                    <span aria-hidden>{WEAPON_INFO[p.weapon].emoji}</span>
                    <Name seat={p.seat} names={names} me={mySeat} />
                  </span>
                  <span className="whitespace-nowrap text-white/80 tabular-nums">
                    <b className="text-white">{areaOf(p.stats.cells)}㎡</b> · 💦{p.stats.kos}/{p.stats.outs}
                  </span>
                </li>
              ))}
          </ul>
        ))}
      </div>
      {awards.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
          {awards.map((a) => (
            <div key={a.t} className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5">
              <b>{a.t}</b>{" "}
              <span className="text-white/65">
                {a.max}
                {a.v}
              </span>
              <div className="flex flex-wrap gap-1">
                {a.seats.map((s) => (
                  <Name key={s} seat={s} names={names} me={mySeat} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-center text-[11px] text-white/60">💦 적신 횟수/젖은 횟수 · 이긴 판이 같으면 모든 판에서 칠한 넓이를 더해 가려요</p>
    </div>
  );
}
