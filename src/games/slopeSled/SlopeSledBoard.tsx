"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import { ballS, shoveTarget, type BodyEvent } from "./body";
import { BALL_CD_MS, MODE_INFO, RACE_LEN, RIDE_INFO, SEAT_COLORS, SEAT_SYMBOLS, isSolo } from "./data";
import { LocalSled } from "./local";
import type { Snap, SnapBuffer } from "./net";
import RulebookModal from "./RulebookModal";
import { courseOf, roundRanks, running, type GameEvent, type PlayerInput } from "./sim";
import Stage2D from "./Stage2D";
import { mirrorBox, type SceneShared } from "./stage";
import { getSlopeSledSound } from "./slopeSledSound";
import SeatName from "@/games/shared/bot/SeatName";

const BoardScene = dynamic(() => import("./three/BoardScene"), { ssr: false, loading: () => null });

/** 비탈길 썰매 게임 화면 (룰북 §8): 무대 + HUD + 조작(끌기·키보드·단추) + 결과 */

export interface SlopeSledBoardProps {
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
  /** 이 기기의 끝없는 비탈 최고 기록 (m) */
  bestBefore?: number;
  notice?: string | null;
}

const VIEW_KEY = "slope-sled:view";
const webglOk = () => {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
};

interface Banner {
  id: number;
  text: string;
  sub?: string;
  tone: "go" | "info" | "bad" | "good";
}

function Tag({ seat, names, me }: { seat: number; names: Record<number, string>; me: number }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold" style={{ color: SEAT_COLORS[seat % SEAT_COLORS.length] }}>
      <span aria-hidden>{SEAT_SYMBOLS[seat % SEAT_COLORS.length]}</span>
      <span className="max-w-[7rem] truncate text-white"><SeatName>{seat === me ? "나" : (names[seat] ?? `${seat + 1}번`)}</SeatName></span>
    </span>
  );
}

/** 좁은 이름표용: 봇 이름의 레벨 머리말을 뗀다 */
const short = (n: string | undefined, seat: number) => (n ?? `${seat + 1}번`).replace(/^🤖 \[Lv\.\d+\] /, "🤖 ");
const clock = (ms: number) => `${(ms / 1000).toFixed(2)}초`;

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
};

interface Hud {
  kmh: number;
  dist: number;
  /** 눈사태까지 m */
  gap: number;
  place: number;
  /** 단추가 지금 하는 일 */
  act: "shove" | "spin" | "wait";
  air: boolean;
  alive: boolean;
  done: boolean;
  /** 달리는 썰매들의 자리 0(눈사태) ~ 1 */
  dots: { seat: number; k: number }[];
  /** 내 뒤로 오는 눈덩이가 내 길에 있나 */
  ball: boolean;
  ready: number;
}
const HUD0: Hud = { kmh: 0, dist: 0, gap: 99, place: 1, act: "wait", air: false, alive: true, done: false, dots: [], ball: false, ready: 0 };

export default function SlopeSledBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, bestBefore = 0, notice }: SlopeSledBoardProps) {
  const [view2d, setView2d] = useState(false);
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  const [fpsDrop, setFpsDrop] = useState(0);
  const [rulebook, setRulebook] = useState(false);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [pops, setPops] = useState<{ id: number; text: string; x: number; bad: boolean }[]>([]);
  const [hud, setHud] = useState<Hud>(HUD0);
  const [tuckOn, setTuckOn] = useState(false);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const ids = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const [local] = useState(() => new LocalSled());
  const shared = useRef<SceneShared>({ buf, local, mySeat, shake: 0, labels: [], fx: [], gone: new Set(), aim: null });
  const [orderStart] = useState(() => Date.now());
  const orderNo = useRef(orderStart);

  const mode = snap.options.mode;
  const solo = isSolo(mode);
  const me = snap.players[mySeat];
  const runT = snap.t - snap.runAt;
  const live = snap.phase === "run" || snap.phase === "settle";
  const rolling = snap.phase === "run" && !solo && snap.options.revenge && !!me && !me.bot && !me.alive && !hud.alive;
  const sound = getSlopeSledSound;

  useEffect(() => {
    shared.current.buf = buf;
    shared.current.mySeat = mySeat;
  }, [buf, mySeat]);
  useEffect(() => {
    // 저장된 보기 설정·기기 종류는 마운트 뒤에 읽는다 (서버 렌더와 맞추기)
    /* eslint-disable react-hooks/set-state-in-effect */
    try {
      setView2d(window.localStorage.getItem(VIEW_KEY) === "2d");
    } catch {
      /* 기본값 */
    }
    setCanGl(webglOk());
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    /* eslint-enable react-hooks/set-state-in-effect */
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const nearHome = mode === "race" && hud.dist > RACE_LEN - 260;
  const tense = live && hud.alive && !hud.done && (hud.gap < 18 || nearHome);
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", !live ? 0 : tense ? 2 : 1);

  const banner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1500) => {
    const id = ++ids.current;
    setBanners((b) => [...b.slice(-2), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);
  const pop = useCallback((text: string, bad = false) => {
    const id = ++ids.current;
    setPops((p) => [...p.slice(-3), { id, text, bad, x: 34 + Math.random() * 32 }]);
    window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 900);
  }, []);
  const addFx = useCallback((ev: BodyEvent | GameEvent, seat: number) => {
    const sh = shared.current;
    const now = performance.now();
    // 같은 순간이면 하나씩 뒤로 밀어 무대가 빠뜨리지 않게
    sh.fx = [...sh.fx.filter((f) => now - f.at < 1200), { ev, seat, at: Math.max(now, (sh.fx[sh.fx.length - 1]?.at ?? 0) + 0.01) }];
  }, []);

  /* ── 조작 ───────────────────────────────────────────────────────────── */
  const held = useRef(new Set<string>());
  const drag = useRef<{ id: number; px: number; steer: number } | null>(null);
  const tuckRef = useRef(false);
  const aimX = useRef(0);
  const ctx = useRef({ snap, rolling, ended });
  const onInputRef = useRef(onInput);
  useEffect(() => {
    ctx.current = { snap, rolling, ended };
    onInputRef.current = onInput;
  });

  /** 단추 하나: 밀치기 · 공중 회전 · (묻힌 뒤) 눈덩이 */
  const act = useCallback(() => {
    const c = ctx.current;
    if (c.ended) return;
    const s = sound();
    const sh = shared.current;
    const now = performance.now();
    if (c.rolling) {
      const t = sh.buf.hostNow(now) - c.snap.runAt;
      if (t < c.snap.players[mySeat].ballCd - 80) {
        s.play("denied");
        return;
      }
      s.play("roll");
      onInputRef.current({ o: { n: ++orderNo.current, x: aimX.current } });
      return;
    }
    const latest = sh.buf.latest();
    if (!latest || latest.players[mySeat]?.bot) return;
    const r = local.press(latest, mySeat, sh.buf, now);
    if (!r) return;
    if (r.k === "shove") {
      s.play("shove");
      impact("thump", { power: 0.45, dealt: true, camera: true });
      onInputRef.current({ r: local.report(latest), p: { n: ++orderNo.current, to: r.to, dir: r.dir, air: r.air } });
    } else s.play(r.k === "spin" ? "spin" : "miss");
  }, [local, mySeat, sound]);

  useEffect(() => {
    const MOVE = ["ArrowLeft", "KeyA", "ArrowRight", "KeyD", "ArrowUp", "KeyW", "ArrowDown", "KeyS", "ShiftLeft", "ShiftRight"];
    const down = (e: KeyboardEvent) => {
      if (typing(e) || ctx.current.ended) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) act();
        return;
      }
      if (!MOVE.includes(e.code)) return;
      if (e.code.startsWith("Arrow")) e.preventDefault();
      held.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => void held.current.delete(e.code);
    const blur = () => {
      held.current.clear();
      drag.current = null;
      tuckRef.current = false;
      setTuckOn(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [act]);

  const onDown = (e: RPointerEvent) => {
    if (drag.current || ended) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, px: e.clientX, steer: 0 };
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const reach = touch ? 58 : 90;
    const k = (e.clientX - d.px) / reach;
    d.steer = Math.max(-1, Math.min(1, k));
    // 끝까지 간 뒤 되돌릴 때 바로 듣게 기준점을 끌고 간다
    if (Math.abs(k) > 1) d.px = e.clientX - Math.sign(k) * reach;
  };
  const onUp = (e: RPointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  /* ── 매 프레임: 내 썰매 굴리기 · 소리 · 방장에게 알리기 ────────────── */
  const onBody = useCallback(
    (evs: BodyEvent[], s: Snap) => {
      const sh = shared.current;
      const play = sound();
      for (const ev of evs) {
        addFx(ev, mySeat);
        if (ev.k === "crash") {
          play.play("crash");
          sh.shake = 1;
          impact("smash", { power: 0.7, hurt: true, camera: true });
          pop(ev.what === "tree" ? "🌲 쿵!" : ev.what === "rock" ? "🪨 쿵!" : "🙃 덜 돌았다!", true);
        } else if (ev.k === "smash") {
          sh.gone.add(ev.id);
          play.play("smash");
          pop("⛄ 와장창");
          impact("splat", { power: 0.35, dealt: true, camera: true });
        } else if (ev.k === "snack") {
          sh.gone.add(ev.id);
          play.play("snack");
        } else if (ev.k === "near") {
          play.play("near");
          pop("💨 아슬!");
        } else if (ev.k === "jump") play.play("jump");
        else if (ev.k === "land") {
          play.play("land");
          if (ev.hard) sh.shake = Math.max(sh.shake, 0.4);
        } else if (ev.k === "trick") {
          play.play("trick", ev.n);
          pop(ev.n > 1 ? `🌀 ${ev.n}바퀴!` : "🌀 한 바퀴!");
        } else if (ev.k === "thud") {
          play.play("land");
          play.play("bump");
          pop("😵 휘청", true);
        } else if (ev.k === "fall") {
          play.play("fall");
          pop("🧊 으아아—", true);
        } else if (ev.k === "out") play.play("out");
        else if (ev.k === "bump") play.play("bump");
        else if (ev.k === "ball") {
          play.play("ballHit");
          sh.shake = 0.9;
          impact("splat", { power: 0.8, hurt: true, camera: true });
          onInputRef.current({ h: { n: ++orderNo.current, by: local.ballOwner(s) } });
        } else if (ev.k === "buried") {
          play.play("buried");
          sh.shake = 1;
          impact("rumble", { power: 1, hurt: true, camera: true });
          if (!solo) banner("🌨️ 묻혔다!", "bad", `${Math.floor(local.body.s)}m까지 달아났어요`, 2000);
        } else if (ev.k === "done") {
          play.play("done");
          impact("crit", { power: 0.5, dealt: true, silent: true });
        }
      }
    },
    [addFx, banner, local, mySeat, pop, solo, sound],
  );

  useEffect(() => {
    let raf = 0;
    let lastSent = 0;
    let lastHud = 0;
    let lastRumble = 0;
    let lastRound = "";
    let warned = 0;
    let last = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const sh = shared.current;
      const s = sh.buf.latest();
      if (!s) return;
      const mine = s.players[mySeat];
      if (!mine) return;
      const round = `${s.seed}:${s.round}`;
      if (round !== lastRound) {
        lastRound = round;
        sh.gone = new Set();
        sh.aim = null;
      }
      const c = ctx.current;
      const h = held.current;
      const key = (h.has("ArrowRight") || h.has("KeyD") ? 1 : 0) - (h.has("ArrowLeft") || h.has("KeyA") ? 1 : 0);
      const steer = key || (drag.current?.steer ?? 0);
      const tuck = tuckRef.current || h.has("ArrowUp") || h.has("KeyW") || h.has("ShiftLeft") || h.has("ShiftRight");
      const t = sh.buf.hostNow(now) - s.runAt;
      local.sync(s, mySeat);
      if (!mine.bot) {
        const evs = local.update(s, mySeat, sh.buf, now, { steer: c.rolling ? 0 : steer, tuck });
        if (evs.length) onBody(evs, s);
        const news = evs.some((e) => e.k !== "near" && e.k !== "snack" && e.k !== "bump");
        // 방장이 이 썰매를 아직 달리는 중으로 알면 소식을 보낸다
        if ((s.phase === "run" || s.phase === "settle") && t > 0 && running(mine) && (news || now - lastSent >= 90)) {
          lastSent = now;
          onInputRef.current({ r: local.report(s) });
        }
      }
      const b = mine.bot ? mine : local.body;
      if (c.rolling) {
        const half = courseOf(s).half(Math.max(0, s.avaS + 40));
        aimX.current = Math.max(-half, Math.min(half, aimX.current + steer * dt * 11));
        sh.aim = aimX.current;
      } else sh.aim = null;

      const ava = sh.buf.avalanche(now);
      const alive = b.alive;
      const free = alive && !b.doneAt;
      const gap = Math.max(0, b.s - ava);
      const run = s.phase === "run" || s.phase === "settle";
      if (run && free && gap < 34 && now - lastRumble > 520) {
        lastRumble = now;
        sound().play("rumble", Math.max(0, 1 - gap / 34));
      }
      if (now - lastHud < 90) return;
      lastHud = now;
      const others = sh.buf.others(mySeat, now);
      const all = [{ seat: mySeat, s: b.s, on: free }, ...others.map((o) => ({ seat: o.seat, s: o.s, on: running(s.players[o.seat]) }))];
      const front = Math.max(ava + 90, ...all.filter((o) => o.on).map((o) => o.s + 8));
      const ball = free && s.balls.some((q) => ballS(q, t) < b.s && t > q.t - 700 && ballS(q, t) > b.s - 70 && Math.abs(q.x - b.x) < 2.6);
      if (ball && now - warned > 900) {
        warned = now;
        sound().play("warn");
      }
      const next: Hud = {
        kmh: Math.round(b.v * 3.6),
        dist: Math.max(0, Math.floor(b.s)),
        gap: Math.round(gap),
        place: b.doneAt ? roundRanks(s)[mySeat] : 1 + s.players.filter((p) => p.seat !== mySeat && (p.doneAt || (p.alive && (others.find((o) => o.seat === p.seat)?.s ?? 0) > b.s))).length,
        act: free && t >= b.shoveCd && shoveTarget(b, others) ? "shove" : b.air && b.spinAt < 0 ? "spin" : "wait",
        air: b.air,
        alive,
        done: b.doneAt > 0,
        dots: all.filter((o) => o.on).map((o) => ({ seat: o.seat, k: Math.round(Math.max(0, Math.min(1, (o.s - ava) / (front - ava))) * 100) / 100 })),
        ball,
        ready: Math.max(0, Math.ceil((mine.ballCd - t) / 1000)),
      };
      setHud((o) => (JSON.stringify(o) === JSON.stringify(next) ? o : next));
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [local, mySeat, onBody, sound]);

  /* ── 이벤트 → 알림 ──────────────────────────────────────────────────── */
  const lastFresh = useRef(0);
  useEffect(() => {
    if (fresh.seq === lastFresh.current) return;
    lastFresh.current = fresh.seq;
    const s = sound();
    const who = (k: number) => (k === mySeat ? "나" : short(names[k], k));
    // 새 스냅샷의 이벤트를 알림으로 옮기는 곳 — 이벤트 묶음마다 한 번만 돈다
     
    for (const ev of fresh.events) {
      if (ev.k === "go") {
        s.play("go");
        banner("출발!", "go", undefined, 800);
      } else if (ev.k === "shove") {
        addFx(ev, ev.to);
        if (ev.to === mySeat && local.shoved(snap, mySeat, ev.dir, ev.power)) {
          s.play("shoved");
          shared.current.shake = 0.8;
          impact("thump", { power: 0.75, hurt: true, camera: true });
          pop(`👊 ${who(ev.by)}!`, true);
        } else if (ev.by === mySeat) pop(ev.air ? "👊 공중 밀치기!" : "👊 밀쳤다!");
      } else if (ev.k === "down" && ev.s !== mySeat) {
        addFx(ev, ev.s);
        s.play(ev.by === mySeat ? "ko" : "crashOther");
        if (ev.by === mySeat) banner(ev.fall ? `🧊 ${who(ev.s)}, 틈에 빠졌다!` : `💥 ${who(ev.s)}, 넘어졌다!`, "good", "내가 밀쳤어요", 1500);
      } else if (ev.k === "buried" && ev.s !== mySeat) {
        addFx(ev, ev.s);
        s.play(ev.by === mySeat ? "ko" : "buriedOther");
        banner(`🌨️ ${who(ev.s)} 묻힘`, ev.by === mySeat ? "good" : "info", ev.by === mySeat ? "내가 밀쳤어요" : undefined, 1400);
      } else if (ev.k === "done") {
        if (ev.s === mySeat) banner(`🏠 ${ev.place}등 도착!`, ev.place === 1 ? "good" : "go", undefined, 2200);
        else {
          addFx(ev, ev.s);
          s.play("doneOther");
          banner(`🏠 ${who(ev.s)} ${ev.place}등 도착`, "info", undefined, 1300);
        }
      } else if (ev.k === "ballHit") {
        addFx(ev, ev.s);
        if (ev.by === mySeat) {
          s.play("ko");
          banner(`⛄ ${who(ev.s)} 명중!`, "good", undefined, 1200);
        }
      } else if (ev.k === "over") {
        if (solo) s.play((snap.players[mySeat]?.stats.dist ?? 0) > bestBefore ? "record" : "defeat");
        else s.play(snap.ranks?.[mySeat] === 1 ? "victory" : "defeat");
      }
    }
     
  }, [fresh, snap, mySeat, names, banner, pop, addFx, local, sound, solo, bestBefore]);

  const count = snap.phase === "countdown" ? Math.ceil((snap.phaseEnd - snap.t) / 1000) : 0;
  const lastCount = useRef(0);
  useEffect(() => {
    if (count > 0 && count <= 3 && count !== lastCount.current) sound().play("tick");
    lastCount.current = count;
  }, [count, sound]);

  // 250m마다 한 번 (혼자 하는 판은 500m)
  const mark = live && hud.alive ? Math.floor(hud.dist / (solo ? 500 : 250)) : 0;
  const lastMark = useRef(0);
  useEffect(() => {
    if (mark > lastMark.current) {
      sound().play("mark");
      // 거리 표시를 넘은 순간 한 번
       
      if (solo) banner(`${mark * 500}m!`, "info", bestBefore > 0 && mark * 500 > bestBefore && (mark - 1) * 500 <= bestBefore ? "🔥 최고 기록을 넘었어요" : undefined, 1300);
      else if (mode === "race" && !hud.done) banner(`🏠 ${RACE_LEN - mark * 250}m 남음`, "info", undefined, 1100);
    }
    lastMark.current = mark;
  }, [mark, solo, mode, bestBefore, banner, sound, hud.done]);

  const readyNow = rolling && hud.ready === 0;
  const wasReady = useRef(false);
  useEffect(() => {
    if (readyNow && !wasReady.current) sound().play("ready");
    wasReady.current = readyNow;
  }, [readyNow, sound]);

  // 느려지면 뒤 화면을 먼저 끄고, 그래도 느리면 다음 판부터 가볍게
  const onFps = useCallback((f: number) => f < 30 && setFpsDrop((n) => Math.min(2, n + 1)), []);
  const openTier = useOpeningTier();
  const quality: "high" | "low" = noteActiveTier(touch ? "low" : openTier);
  const use3d = !view2d && canGl;
  const mirror = fpsDrop === 0;
  const click = () => sound().play("ui");
  const last = snap.history[snap.history.length - 1];
  const board = [...snap.players].sort((a, b) => b.score - a.score || a.seat - b.seat);
  const chip = "rounded-full border border-white/15 px-2.5 py-1 light:border-slate-300";
  const racing = live && hud.alive && !hud.done;
  const danger = racing ? Math.max(0, Math.min(1, 1 - hud.gap / 26)) : 0;
  const mb = mirrorBox(stage.w, stage.h);
  const showMirror = use3d && mirror && racing && stage.w > 0;
  const setTuck = (v: boolean) => {
    tuckRef.current = v;
    setTuckOn(v);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700">
        <span className="font-bold text-white light:text-slate-900">
          {MODE_INFO[mode].emoji} {MODE_INFO[mode].name}
          {!solo && <span className="ml-1.5 font-normal text-white/60 light:text-slate-500">{snap.round}/{snap.rounds}판</span>}
          {practice && !solo && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
        </span>
        <span className="tabular-nums">
          {me && `${RIDE_INFO[me.ride].emoji} ${RIDE_INFO[me.ride].name}`}
          {solo && bestBefore > 0 && <span className="ml-2 text-white/55 light:text-slate-500">최고 {bestBefore.toLocaleString()}m</span>}
        </span>
        <span className="flex items-center gap-1.5">
          {canGl && (
            <button
              type="button"
              onClick={() => {
                click();
                setView2d(!view2d);
                try {
                  window.localStorage.setItem(VIEW_KEY, view2d ? "3d" : "2d");
                } catch {
                  /* 저장 안 돼도 됨 */
                }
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
        </span>
      </div>

      {!solo && (
        <div className={`flex flex-wrap gap-1.5 ${touch ? "[@media(max-height:480px)]:hidden" : ""}`}>
          {board.map((p) => (
            <div key={p.seat} className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${p.seat === mySeat ? "border-white/50 bg-white/10 light:border-slate-500 light:bg-slate-100" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"}`}>
              <span aria-hidden style={{ color: SEAT_COLORS[p.seat] }}>{SEAT_SYMBOLS[p.seat]}</span>
              <span className="max-w-[6.5rem] truncate font-semibold text-white light:text-slate-900"><SeatName>{p.seat === mySeat ? "나" : short(names[p.seat], p.seat)}</SeatName></span>
              {p.away && <span className="text-[10px] text-white/55 light:text-slate-400">🤖대신</span>}
              <b className="text-amber-200 tabular-nums light:text-amber-700">{p.score}점</b>
              <span aria-hidden>{p.doneAt ? "🏠" : p.alive ? RIDE_INFO[p.ride].emoji : "🌨️"}</span>
            </div>
          ))}
        </div>
      )}

      <div
        ref={stageRef}
        data-table-3d={use3d ? "" : undefined}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative w-full touch-none overflow-hidden rounded-2xl border border-white/10 bg-[#bcd8f2] select-none light:border-slate-200 ${touch ? "h-[72svh] min-h-[300px] [@media(max-height:480px)]:h-[calc(100svh-4.5rem)]" : "aspect-[16/10] max-h-[78vh]"}`}
      >
        {use3d ? <BoardScene shared={shared} seatCount={snap.seatCount} mySeat={mySeat} quality={quality} mirror={mirror} onFps={onFps} /> : <Stage2D shared={shared} />}

        {/* 눈사태가 가까우면 화면 둘레가 하얗게 */}
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-200" style={{ opacity: hud.alive || solo ? danger * 0.95 : 0, background: "radial-gradient(ellipse at 50% 42%, rgba(255,255,255,0) 42%, rgba(255,255,255,0.95) 100%)" }} />
        {!hud.alive && live && <div aria-hidden className="pointer-events-none absolute inset-0 z-10 animate-[ss-white_1.9s_ease-out_forwards] bg-white" />}

        {use3d && !solo && (
          <div className="pointer-events-none absolute inset-0 z-10">
            {snap.players.map((p) => (
              <div
                key={p.seat}
                ref={(n) => {
                  shared.current.labels[p.seat] = n;
                }}
                className="absolute top-0 left-0 rounded-full bg-slate-900/65 px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white"
                style={{ display: "none" }}
              >
                <span style={{ color: SEAT_COLORS[p.seat] }}>{SEAT_SYMBOLS[p.seat]}</span> {short(names[p.seat], p.seat).slice(0, 9)}
              </div>
            ))}
          </div>
        )}

        {/* 🤳 뒤 화면 테두리 */}
        {showMirror && (
          <div aria-hidden className={`pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-md border-[3px] ${hud.gap < 18 ? "border-rose-500" : "border-slate-900/80"}`} style={{ top: 5, width: mb.width + 6, height: mb.height + 6 }}>
            <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 translate-y-full rounded-b-md bg-slate-900/80 px-1.5 text-[9px] font-bold text-white">🤳 뒤</span>
          </div>
        )}

        {/* 왼쪽 위: 등수·거리·속도 */}
        {live && (
          <div className="pointer-events-none absolute top-2 left-2 z-20 rounded-xl bg-slate-900/70 px-2.5 py-1.5 text-white">
            {!solo && hud.alive && (
              <div className="text-2xl leading-none font-black">
                {hud.place}
                <span className="text-sm">등</span>
              </div>
            )}
            <div className={`font-mono leading-tight font-black tabular-nums ${solo ? "text-2xl" : "mt-0.5 text-sm"}`}>{mode === "race" && !hud.done ? `🏠 ${Math.max(0, RACE_LEN - hud.dist)}m` : `${hud.dist.toLocaleString()}m`}</div>
            {hud.alive && <div className="font-mono text-[11px] text-white/75 tabular-nums">{hud.kmh}km/h</div>}
          </div>
        )}

        {/* 오른쪽: 눈사태와 썰매들의 거리 */}
        {live && (
          <div className="pointer-events-none absolute top-2 right-2 z-20 flex items-stretch gap-1.5">
            {racing && (
              <div className={`h-fit rounded-xl px-2 py-1 text-center text-white ${hud.gap < 18 ? "animate-pulse bg-rose-600" : "bg-slate-900/70"}`}>
                <div className="text-[10px] font-semibold">🌨️ 눈사태</div>
                <div className="font-mono text-xl leading-none font-black tabular-nums">{hud.gap}m</div>
              </div>
            )}
            <div className="relative h-36 w-6 rounded-full bg-slate-900/60" aria-hidden>
              <span className="absolute inset-x-0 bottom-0 h-5 rounded-b-full bg-white text-center text-[11px] leading-5">🌨️</span>
              {hud.dots.map((d) => (
                <span key={d.seat} className={`absolute left-1/2 -translate-x-1/2 translate-y-1/2 text-center leading-none font-black transition-[bottom] duration-100 ${d.seat === mySeat ? "z-10 text-[17px]" : "text-[12px]"}`} style={{ bottom: `${14 + d.k * 80}%`, color: SEAT_COLORS[d.seat], textShadow: "0 0 3px #fff, 0 0 2px #fff" }}>
                  {SEAT_SYMBOLS[d.seat]}
                </span>
              ))}
            </div>
          </div>
        )}

        {hud.ball && (
          <div className="pointer-events-none absolute inset-x-0 bottom-[27%] z-20 mx-auto w-fit animate-pulse rounded-full bg-rose-600 px-3 py-1 text-sm font-black text-white shadow-lg">⚠️ 뒤에서 눈덩이! 옆으로</div>
        )}

        <div className="pointer-events-none absolute inset-x-0 top-[46%] z-20 h-0">
          {pops.map((p) => (
            <div key={p.id} className={`absolute animate-[ss-rise_0.9s_ease-out_forwards] text-2xl font-black whitespace-nowrap ${p.bad ? "text-rose-600" : "text-slate-900"}`} style={{ left: `${p.x}%`, WebkitTextStroke: "5px #fff", paintOrder: "stroke fill" }}>
              {p.text}
            </div>
          ))}
        </div>

        <div className={`pointer-events-none absolute inset-x-0 z-20 flex flex-col items-center gap-1.5 px-3 ${snap.phase === "countdown" ? "top-[14%]" : "top-[31%]"}`}>
          {snap.phase === "countdown" && (
            <div className="flex flex-col items-center text-center text-white">
              {runT < -3000 ? (
                <span className="rounded-2xl bg-rose-600 px-4 py-1.5 text-xl font-black">🌨️ 눈사태다! 달아나!</span>
              ) : (
                <span key={count} className="animate-[ss-pop_0.5s_ease-out] text-7xl font-black drop-shadow-[0_4px_0_rgba(15,40,80,0.55)]">{Math.min(3, count)}</span>
              )}
              <span className="mt-2 max-w-sm rounded-2xl bg-slate-900/75 px-3 py-1.5 text-xs leading-relaxed break-keep">
                {touch ? "화면을 좌우로 끌어 방향 · 💨 누르고 있으면 웅크려 빨라져요 · 👊 옆 사람 밀치기, 공중에선 🌀 회전" : "←→ 방향 · ↑ 웅크려 빨라지기 · Space 옆 사람 밀치기, 공중에선 회전"}
              </span>
            </div>
          )}
          {banners.map((b) => (
            <div key={b.id} className={`animate-[ss-pop_0.3s_ease-out] rounded-2xl px-4 py-1 text-center shadow-lg ${b.tone === "go" ? "bg-amber-300 text-slate-900" : b.tone === "bad" ? "bg-rose-600 text-white" : b.tone === "good" ? "bg-emerald-500 text-slate-950" : "bg-slate-900/75 text-white"}`}>
              <div className={b.tone === "go" ? "text-2xl font-black" : "text-sm font-black"}>{b.text}</div>
              {b.sub && <div className="text-[11px] font-semibold break-keep opacity-90">{b.sub}</div>}
            </div>
          ))}
        </div>

        {/* 단추 */}
        {racing && !me?.bot && touch && (
          <>
            <button
              type="button"
              aria-label="웅크리기"
              aria-pressed={tuckOn}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                setTuck(true);
              }}
              onPointerUp={() => setTuck(false)}
              onPointerCancel={() => setTuck(false)}
              onContextMenu={(e) => e.preventDefault()}
              className={`absolute right-[7.2rem] bottom-3 z-30 flex h-[4.4rem] w-[4.4rem] touch-none flex-col items-center justify-center rounded-full border-2 text-white shadow-xl ${tuckOn ? "border-white bg-sky-500" : "border-white/60 bg-slate-900/60"}`}
            >
              <span className="text-2xl leading-none">💨</span>
              <span className="text-[10px] font-bold">웅크리기</span>
            </button>
            <button
              type="button"
              aria-label={hud.act === "spin" ? "공중 회전" : "밀치기"}
              onPointerDown={(e) => {
                e.stopPropagation();
                act();
              }}
              onContextMenu={(e) => e.preventDefault()}
              className={`absolute right-3 bottom-3 z-30 flex h-[5.6rem] w-[5.6rem] touch-none flex-col items-center justify-center rounded-full border-2 text-white shadow-xl active:scale-95 ${hud.act === "shove" ? "animate-pulse border-white bg-rose-500" : hud.act === "spin" ? "border-white bg-amber-500" : "border-white/60 bg-slate-900/60"}`}
            >
              <span className="text-3xl leading-none">{hud.act === "spin" || solo ? "🌀" : "👊"}</span>
              <span className="text-[11px] font-bold">{hud.act === "spin" || solo ? "회전" : "밀치기"}</span>
            </button>
          </>
        )}
        {racing && !touch && hud.act !== "wait" && (
          <div className={`pointer-events-none absolute inset-x-0 bottom-3 z-20 mx-auto w-fit rounded-xl px-3 py-1 text-sm font-black text-white shadow-lg ${hud.act === "shove" ? "bg-rose-600" : "bg-amber-600"}`}>
            <kbd className="mr-1.5 rounded bg-white/25 px-1.5">Space</kbd>
            {hud.act === "shove" ? "👊 밀치기" : "🌀 회전"}
          </div>
        )}

        {/* 묻힌 뒤: 눈덩이 */}
        {rolling && (
          <div className="absolute inset-x-2 bottom-3 z-30 mx-auto flex w-fit max-w-full items-center gap-3 rounded-2xl bg-purple-950/90 p-2 pl-3 text-white">
            <span className="text-xs leading-snug break-keep">
              <b className="text-sm">⛄ 눈덩이 복수</b>
              <br />
              {touch ? "좌우로 끌어 겨누고" : "←→ 로 겨누고 Space"}
            </span>
            <button
              type="button"
              disabled={!readyNow}
              onPointerDown={(e) => {
                e.stopPropagation();
                act();
              }}
              className="min-h-12 min-w-20 rounded-xl bg-purple-500 px-3 text-sm font-black tabular-nums disabled:opacity-55"
            >
              {readyNow ? "굴리기!" : `${Math.min(Math.ceil(BALL_CD_MS / 1000), hud.ready)}초`}
            </button>
          </div>
        )}
        {live && hud.done && !solo && snap.phase === "run" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 mx-auto w-fit rounded-full bg-slate-900/75 px-3 py-1 text-xs font-semibold text-white">🏠 산장에서 구경하는 중 — 남은 썰매가 들어오거나 묻히면 끝나요</div>
        )}

        {/* 판 결과 */}
        {snap.phase === "roundEnd" && last && !solo && (
          <div className="absolute inset-x-3 top-[9%] z-30 mx-auto max-w-sm animate-[ss-pop_0.4s_ease-out] rounded-2xl border border-white/15 bg-slate-950/90 p-4 text-center text-white shadow-2xl">
            <p className="text-xs text-white/60">{last.round}번째 판 결과</p>
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {[...snap.players]
                .sort((a, b) => last.rank[a.seat] - last.rank[b.seat] || a.seat - b.seat)
                .map((p) => (
                  <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-0.5 ${p.seat === mySeat ? "bg-white/10" : ""}`}>
                    <span className="flex items-center gap-2">
                      <b className="w-5 text-right tabular-nums">{last.rank[p.seat]}</b>
                      <Tag seat={p.seat} names={names} me={mySeat} />
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      <span className="text-xs text-white/65">{last.ms[p.seat] ? `🏠 ${clock(last.ms[p.seat])}` : `${mode === "last" && last.rank[p.seat] === 1 ? "👑" : "🌨️"} ${last.dist[p.seat]}m`}</span>
                      <b className="text-emerald-300">+{last.pts[p.seat]}</b>
                      <b className="w-12 text-right">{p.score}점</b>
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        )}

        {solo && (snap.phase === "gameOver" || snap.phase === "roundEnd") && me && <SoloPanel snap={snap} bestBefore={bestBefore} />}
        {!solo && snap.phase === "gameOver" && <FinalPanel snap={snap} names={names} mySeat={mySeat} />}
        {notice && <div className="absolute inset-x-0 bottom-[38%] z-30 mx-auto w-fit rounded-full bg-amber-500/90 px-3 py-1 text-xs font-bold text-slate-900">{notice}</div>}
      </div>

      {(ended || snap.phase === "gameOver") && (
        <div className="flex justify-center gap-2">
          <button type="button" onClick={onLeave} className="min-h-11 rounded-xl border border-white/15 px-4 text-sm text-white/70 light:border-slate-300 light:text-slate-600">
            나가기
          </button>
          {isHost && onRestart && (
            <button type="button" onClick={onRestart} className="min-h-11 rounded-xl bg-amber-400 px-5 text-sm font-semibold text-slate-900 hover:bg-amber-300">
              {solo ? "다시 도전" : "다시하기"}
            </button>
          )}
        </div>
      )}

      {rulebook && <RulebookModal onClose={() => setRulebook(false)} />}
      <style>{`
        @keyframes ss-pop { 0% { transform: scale(0.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes ss-rise { 0% { transform: translateY(0) scale(0.7); opacity: 0 } 20% { transform: translateY(-8px) scale(1.1); opacity: 1 } 100% { transform: translateY(-46px) scale(1); opacity: 0 } }
        @keyframes ss-white { 0% { opacity: 0 } 18% { opacity: 1 } 70% { opacity: 1 } 100% { opacity: 0 } }
      `}</style>
    </div>
  );
}

const grade = (m: number) => (m >= 5000 ? "전설의 썰매꾼! 산도 못 따라와요" : m >= 3000 ? "눈사태가 숨이 차겠어요" : m >= 1500 ? "썰매 좀 타 본 솜씨예요" : m >= 700 ? "몸이 풀렸어요, 한 번 더!" : "눈이 차갑죠? 다시 타 봐요!");

function SoloPanel({ snap, bestBefore }: { snap: Snap; bestBefore: number }) {
  const p = snap.players[0];
  const st = p.stats;
  const m = st.dist || Math.floor(p.s);
  return (
    <div className="absolute inset-x-3 top-[8%] z-30 mx-auto max-w-sm animate-[ss-pop_0.4s_ease-out] rounded-2xl border border-amber-300/30 bg-slate-950/90 p-4 text-center text-white shadow-2xl">
      <p className="text-xs text-white/60">♾️ 끝없는 비탈 · {RIDE_INFO[p.ride].emoji} {RIDE_INFO[p.ride].name}</p>
      <p className="mt-1 font-mono text-5xl font-black text-amber-300 tabular-nums">{m.toLocaleString()}m</p>
      <p className="mt-1 text-sm font-bold break-keep">{m > bestBefore ? (bestBefore > 0 ? `🔥 새 최고 기록! (전 ${bestBefore.toLocaleString()}m)` : "🎉 첫 기록!") : `최고 기록 ${bestBefore.toLocaleString()}m`}</p>
      <p className="text-xs text-white/60">{grade(m)}</p>
      <div className="mt-3 grid grid-cols-3 gap-1.5 text-[11px]">
        {(
          [
            ["🌀 회전", st.tricks],
            ["💨 아슬", st.near],
            ["🐟 붕어빵", st.snacks],
            ["⛄ 눈사람", st.smash],
            ["💥 넘어짐", st.crashes + st.falls],
            ["⚡ 최고", `${Math.round(st.top * 3.6)}km/h`],
          ] as const
        ).map(([k, n]) => (
          <div key={k} className="rounded-lg bg-white/[0.06] px-2 py-1">
            {k}
            <br />
            <b className="text-sm tabular-nums">{n}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function FinalPanel({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const ranks = snap.ranks ?? snap.players.map(() => 1);
  const order = [...snap.players].sort((a, b) => ranks[a.seat] - ranks[b.seat] || a.seat - b.seat);
  const best = (f: (p: (typeof snap.players)[number]) => number) => {
    const max = Math.max(...snap.players.map(f));
    return { max, seats: max > 0 ? snap.players.filter((p) => f(p) === max).map((p) => p.seat) : [] };
  };
  const awards = [
    { t: "👊 밀치기 대장", v: "명 보냄", ...best((p) => p.stats.kos) },
    { t: "🌀 공중 곡예사", v: "바퀴", ...best((p) => p.stats.tricks) },
    { t: "⛄ 눈덩이 명사수", v: "명중", ...best((p) => p.stats.balls) },
    { t: "🐟 붕어빵 배달부", v: "개", ...best((p) => p.stats.snacks) },
  ].filter((a) => a.seats.length && a.seats.length < snap.seatCount);
  return (
    <div className="absolute inset-x-3 top-[4%] z-30 mx-auto max-h-[92%] max-w-md overflow-y-auto rounded-2xl border border-amber-300/30 bg-slate-950/90 p-4 text-white shadow-2xl">
      <p className="text-center text-2xl font-black">{ranks[mySeat] === 1 ? "🏆 우승!" : `${ranks[mySeat]}등`}</p>
      <ol className="mt-2 flex flex-col gap-1 text-sm">
        {order.map((p) => (
          <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-0.5 ${p.seat === mySeat ? "bg-white/10" : ""}`}>
            <span className="flex items-center gap-2">
              <b className="w-6 text-center">{["", "🥇", "🥈", "🥉"][ranks[p.seat]] ?? ranks[p.seat]}</b>
              <Tag seat={p.seat} names={names} me={mySeat} />
            </span>
            <span className="text-xs text-white/70 tabular-nums">
              {RIDE_INFO[p.ride].emoji} · <b className="text-sm text-amber-200">{p.score}점</b>
            </span>
          </li>
        ))}
      </ol>
      {awards.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
          {awards.map((a) => (
            <div key={a.t} className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5">
              <b>{a.t}</b>{" "}
              <span className="text-white/55">
                {a.max}
                {a.v}
              </span>
              <div className="flex flex-wrap gap-1">
                {a.seats.map((s) => (
                  <Tag key={s} seat={s} names={names} me={mySeat} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-center text-[11px] text-white/50">동점이면 판을 더 많이 이긴 사람 → 마지막 판에서 앞선 사람</p>
    </div>
  );
}
