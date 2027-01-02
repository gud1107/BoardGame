"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import { FALL_COST, FINAL_K, GOLD, MASH, MODE_INFO, SEAT_COLORS, SEAT_SYMBOLS, SHOVE, type ModeId } from "./data";
import { countAt, gridOf, lightAt, planOf, segAt, tileX, tileZ } from "./floor";
import { LocalPlayer, type LocalEvent } from "./local";
import type { Snap, SnapBuffer } from "./net";
import RulebookModal from "./RulebookModal";
import { isOut, type GameEvent, type PlayerInput } from "./sim";
import Stage2D from "./Stage2D";
import { modeNow, type SceneShared } from "./stage";
import { getFloorSound } from "./floorSound";

const Scene = dynamic(() => import("./three/Scene"), { ssr: false, loading: () => null });

/** 바닥 오락실 게임 화면 (룰북 §8): 무대 + HUD + 조작(키보드 · 왼손 막대와 두 단추) + 라운드 결과 */

export interface FloorBoardProps {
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

const VIEW_KEY = "floor-arcade:view";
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

interface Banner {
  id: number;
  text: string;
  sub?: string;
  tone: "go" | "info" | "bad" | "good";
}
interface Stick {
  id: number;
  x0: number;
  y0: number;
  dx: number;
  dy: number;
}

export default function FloorBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, notice }: FloorBoardProps) {
  const [view2d, setView2d] = useState(false);
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  /** 느렸던 경기 — 다음 경기부터 가볍게 (경기 중에 화질을 바꾸면 화면이 멈춘다) */
  const [slowSeed, setSlowSeed] = useState<number | null>(null);
  const [rulebook, setRulebook] = useState(false);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [pops, setPops] = useState<{ id: number; text: string; x: number; bad: boolean }[]>([]);
  const [stick, setStick] = useState<Stick | null>(null);
  const ids = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const [local] = useState(() => new LocalPlayer());
  const shared = useRef<SceneShared>({ buf, local, mySeat, right: 0, up: 0, ctl: { mx: 0, mz: 0, jump: false }, labels: [], shake: 0, turned: false, top: 60, bottom: 12, bursts: [], onLocal: null });

  const me = snap.players[mySeat];
  const playing = snap.phase === "play";
  const mash = snap.deck[snap.round - 1]?.length > 1;
  const mode = modeNow(snap, snap.t);
  const info = mode ? MODE_INFO[mode.m] : null;
  const out = !!me && playing && isOut(me, snap.t);
  const sound = getFloorSound;

  useEffect(() => {
    const sh = shared.current;
    sh.buf = buf;
    sh.mySeat = mySeat;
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
  }, []);
  useEffect(() => {
    // 손가락 단추가 무대를 가리지 않게 아래를 비운다 (가로 화면은 단추가 양옆 빈 곳에 놓인다)
    const el = stageRef.current;
    if (!el) return;
    const fit = () => {
      const tall = el.clientWidth < el.clientHeight * 0.9;
      shared.current.bottom = touch && tall ? 128 : 12;
      shared.current.top = el.clientHeight < 440 ? 46 : 60;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [touch]);
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", !playing ? 0 : mash ? 2 : 1);

  const banner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1400) => {
    const id = ++ids.current;
    setBanners((b) => [...b.slice(-1), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);
  const pop = useCallback((text: string, bad = false) => {
    const id = ++ids.current;
    setPops((p) => [...p.slice(-3), { id, text, bad, x: 38 + Math.random() * 24 }]);
    window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 950);
  }, []);

  /* ── 조작 ───────────────────────────────────────────────────────────── */
  const held = useRef(new Set<string>());
  const stickRef = useRef<Stick | null>(null);
  const onInputRef = useRef(onInput);
  const endedRef = useRef(ended);
  useEffect(() => {
    onInputRef.current = onInput;
    endedRef.current = ended;
  });

  const send = useCallback(() => {
    const s = shared.current.buf.latest();
    if (!s) return;
    local.sync(s, mySeat);
    onInputRef.current(local.report(s));
  }, [local, mySeat]);

  const jump = useCallback(() => {
    if (!endedRef.current) shared.current.ctl.jump = true;
  }, []);
  const shove = useCallback(() => {
    const sh = shared.current;
    const s = sh.buf.latest();
    if (!s || endedRef.current || (s.phase !== "play" && s.phase !== "intro")) return;
    const live = sh.buf.simLive(performance.now());
    if (!local.canShove(s, mySeat, live)) return;
    local.shove(live);
    sound().play("shove");
    send();
  }, [local, mySeat, send, sound]);

  useEffect(() => {
    const MOVE = ["ArrowLeft", "KeyA", "ArrowRight", "KeyD", "ArrowUp", "KeyW", "ArrowDown", "KeyS"];
    const down = (e: KeyboardEvent) => {
      if (typing(e) || endedRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) jump();
        return;
      }
      if (["KeyJ", "KeyK", "KeyF", "ShiftLeft", "ShiftRight"].includes(e.code)) {
        if (!e.repeat) shove();
        return;
      }
      if (!MOVE.includes(e.code)) return;
      if (e.code.startsWith("Arrow")) e.preventDefault();
      held.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => void held.current.delete(e.code);
    const blur = () => {
      held.current.clear();
      stickRef.current = null;
      setStick(null);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [jump, shove]);

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (ended) return;
    if (e.pointerType !== "touch") {
      if (e.button === 0) shove();
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    // 오른쪽 아무 데나 누르면 점프
    if (x > r.width * 0.5) return jump();
    if (stickRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const st: Stick = { id: e.pointerId, x0: Math.max(58, Math.min(r.width - 58, x)), y0: Math.max(58, Math.min(r.height - 58, y)), dx: 0, dy: 0 };
    stickRef.current = st;
    setStick(st);
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const st = stickRef.current;
    if (!st || st.id !== e.pointerId) return;
    const r = e.currentTarget.getBoundingClientRect();
    let dx = e.clientX - r.left - st.x0;
    let dy = e.clientY - r.top - st.y0;
    const l = Math.hypot(dx, dy);
    if (l > STICK_R) {
      dx = (dx / l) * STICK_R;
      dy = (dy / l) * STICK_R;
    }
    const next = { ...st, dx, dy };
    stickRef.current = next;
    setStick(next);
  };
  const onUp = (e: RPointerEvent) => {
    if (stickRef.current?.id !== e.pointerId) return;
    stickRef.current = null;
    setStick(null);
  };

  /* ── 내 기기에서 바로 나는 소리 ─────────────────────────────────────── */
  useEffect(() => {
    let chain = 0;
    let chainAt = 0;
    shared.current.onLocal = (list: LocalEvent[]) => {
      const sh = shared.current;
      const s = sound();
      const snapNow = sh.buf.latest();
      const g = snapNow ? gridOf(snapNow.seatCount) : null;
      for (const ev of list) {
        if (ev.k === "jump") s.play("jump");
        else if (ev.k === "land") s.play("land");
        else if (ev.k === "pick" && g) {
          const now = performance.now();
          chain = now - chainAt < 1300 ? Math.min(8, chain + 1) : 0;
          chainAt = now;
          s.play(ev.gold ? "gold" : "pick", chain / 8);
          sh.bursts.push({ x: tileX(g, ev.i), y: 0.4, z: tileZ(g, ev.i), color: ev.gold ? "#ffd23f" : "#8ff3ff", n: ev.gold ? 16 : 7, pow: 0.8 });
          if (ev.gold) pop(`⭐ +${GOLD}`);
        } else if (ev.k === "bomb" && g) {
          s.play("bomb");
          sh.bursts.push({ x: tileX(g, ev.i), y: 0.2, z: tileZ(g, ev.i), color: "#ff4b2e", n: 22, pow: 1.3 });
        } else if (ev.k === "fall") {
          s.play("fall");
          sh.shake = 0.7;
          impact("thump", { power: 0.45, hurt: false, camera: true, silent: true });
        } else if (ev.k === "knock") {
          s.play("ouch");
          sh.shake = Math.max(sh.shake, 0.6);
          impact("thump", { power: 0.55, hurt: true, camera: true, silent: true });
        }
      }
    };
  }, [pop, sound]);

  /* ── 매 프레임: 누른 것 읽기 · 바닥 신호 소리 · 방장에게 알리기 ─────── */
  useEffect(() => {
    let raf = 0;
    let lastSent = 0;
    let lastCount = 0;
    let lastLight = "";
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const sh = shared.current;
      const s = sh.buf.latest();
      if (!s) return;
      const h = held.current;
      const on = (...k: string[]) => k.some((x) => h.has(x));
      let rx = (on("ArrowRight", "KeyD") ? 1 : 0) - (on("ArrowLeft", "KeyA") ? 1 : 0);
      let uy = (on("ArrowUp", "KeyW") ? 1 : 0) - (on("ArrowDown", "KeyS") ? 1 : 0);
      const st = stickRef.current;
      if (st) {
        const m = Math.hypot(st.dx, st.dy) / STICK_R;
        // 살짝만 밀어도 끝까지 달린다
        const k = m < 0.16 ? 0 : Math.min(1, m * 1.5) / m / STICK_R;
        rx = st.dx * k;
        uy = -st.dy * k;
      }
      sh.right = rx;
      sh.up = uy;
      // 바닥 신호는 내 화면의 시각으로 바로 들려준다
      const t = sh.buf.simLive(now);
      const w = sh.local.world(s);
      const seg = segAt(w, t);
      const count = countAt(w, t);
      if (count !== lastCount) {
        if (count > 0) sound().play(seg?.m === "drop" ? "warn" : "tick", (3 - count) / 2);
        else if (lastCount === 1 && seg?.m === "drop") {
          sound().play("quake");
          sh.shake = Math.max(sh.shake, 0.8);
        } else if (lastCount === 1 && seg?.m === "path") sound().play("go");
        lastCount = count;
      }
      const light = seg?.m === "freeze" ? lightAt(planOf(seg, s.seatCount), (t - seg.from) / 1000).color : "";
      if (light !== lastLight) {
        if (light && lastLight) sound().play(light);
        lastLight = light;
      }
      if (s.phase !== "gameOver" && now - lastSent >= SEND_MS) {
        lastSent = now;
        send();
      }
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [send, sound]);

  /* ── 이벤트 → 알림 ──────────────────────────────────────────────────── */
  const lastFresh = useRef(0);
  useEffect(() => {
    if (fresh.seq === lastFresh.current) return;
    lastFresh.current = fresh.seq;
    const s = sound();
    const sh = shared.current;
    const g = gridOf(snap.seatCount);
    const who = (k: number) => short(names[k], k);
    // 새 스냅샷의 이벤트를 알림으로 옮기는 곳 — 이벤트 묶음마다 한 번만 돈다
    for (const ev of fresh.events) {
      const mine = "s" in ev && ev.s === mySeat;
      if (ev.k === "round") s.play(snap.deck[ev.round - 1]?.length > 1 ? "reel" : "swap");
      else if (ev.k === "go") {
        s.play("go");
        banner("시작!", "go", undefined, 800);
      } else if (ev.k === "seg") s.play("swap");
      else if (ev.k === "pick" && !mine) sh.bursts.push({ x: tileX(g, ev.i), y: 0.4, z: tileZ(g, ev.i), color: SEAT_COLORS[ev.s], n: 4, pow: 0.6 });
      else if (ev.k === "bank" && mine) {
        s.play("bank");
        pop(`💎 +${ev.n} 저장!`);
      } else if (ev.k === "fall") {
        sh.bursts.push({ x: ev.x, y: 0.2, z: ev.z, color: SEAT_COLORS[ev.s], n: 14, pow: 1.1 });
        if (mine) {
          if (ev.by >= 0) banner(`👊 ${who(ev.by)}한테 밀렸어요!`, "bad", undefined, 1500);
          const m = modeNow(snap, ev.at)?.m;
          if (m === "drop") pop("💎 놓쳤다!", true);
          else if (m !== "path") pop(`−${FALL_COST}`, true);
        } else if (ev.by === mySeat) {
          s.play("gold");
          pop(`👊 ${who(ev.s)} 퐁당!`);
        } else s.play("fallOther");
      } else if (ev.k === "back" && mine) s.play("back");
      else if (ev.k === "shove") {
        if (ev.hit >= 0 && mine) {
          s.play("hit");
          impact("thump", { power: 0.4, dealt: true, camera: true, silent: true });
        }
      } else if (ev.k === "clear") {
        if (mine) s.play("clear");
        banner(mine ? "🎨 내 칸 싹쓸이! +2" : `🎨 ${who(ev.s)} 먼저 다 밟았어요`, mine ? "good" : "info", undefined, 1200);
      } else if (ev.k === "arrive") {
        if (mine) {
          s.play("arrive");
          banner(`🏁 도착! +${ev.n}`, "good", "다음 길을 기다려요", 1500);
        }
      } else if (ev.k === "caught" && mine) {
        s.play("caught");
        banner("🚨 움직였어요!", "bad", undefined, 1000);
      } else if (ev.k === "bat") s.play("bat");
      else if (ev.k === "ball") {
        if (mine) s.play("ball");
        if (ev.by === mySeat) {
          s.play("gold");
          pop(`🏓 명중! +3`);
        } else if (mine) pop("🏓 −1", true);
      } else if (ev.k === "end") {
        s.play("end");
        const last = snap.history[snap.history.length - 1];
        window.setTimeout(() => getFloorSound().play(last?.rank[mySeat] === 1 && last.raw[mySeat] > 0 ? "first" : "result"), 700);
      } else if (ev.k === "over") s.play(snap.ranks?.[mySeat] === 1 ? "victory" : "defeat");
    }
  }, [fresh, snap, mySeat, names, banner, pop, sound]);

  const introLeft = snap.phase === "intro" ? Math.ceil((snap.phaseEnd - snap.t) / 1000) : 0;
  const tail = playing && snap.phaseEnd - snap.t <= 5000 ? Math.ceil((snap.phaseEnd - snap.t) / 1000) : 0;
  const lastTick = useRef(0);
  useEffect(() => {
    const c = introLeft > 0 && introLeft <= 3 ? introLeft : tail;
    if (c > 0 && c !== lastTick.current) sound().play("tick");
    lastTick.current = c;
  }, [introLeft, tail, sound]);

  const seed = snap.seed;
  const onFps = useCallback((f: number) => f < 30 && setSlowSeed((o) => o ?? seed), [seed]);
  const openTier = useOpeningTier();
  const quality: "high" | "low" = noteActiveTier(touch || (slowSeed !== null && slowSeed !== seed) ? "low" : openTier);
  const use3d = !view2d && canGl;
  const click = () => sound().play("ui");
  const chip = "rounded-full border border-white/15 px-2.5 py-1 light:border-slate-300";
  const seg = segAt({ segs: snap.segs, live: playing }, snap.t);
  const count = playing ? countAt({ seatCount: snap.seatCount, segs: snap.segs, opens: [], live: true }, snap.t) : 0;
  const light = seg?.m === "freeze" ? lightAt(planOf(seg, snap.seatCount), (snap.t - seg.from) / 1000).color : null;
  const leftMs = mode && playing ? Math.max(0, mode.until - snap.t) : 0;
  const lead = Math.max(...snap.players.map((p) => p.total));
  const bestRaw = Math.max(1, ...snap.players.map((p) => p.raw));
  const order = [...snap.players].sort((a, b) => (playing ? b.raw + b.carry * 0.001 - a.raw - a.carry * 0.001 : 0) || b.total - a.total || a.seat - b.seat);
  /** 다섯 명부터 휴대폰에서는 이름을 접고 무늬와 점수만 */
  const crowd = snap.seatCount > 4;
  const cool = me ? Math.max(0, Math.min(1, (me.shoveAt + SHOVE.cd - snap.t) / SHOVE.cd)) : 0;

  return (
    <div className="flex flex-col gap-2">
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700 ${touch ? "[@media(max-height:480px)]:py-1" : ""}`}>
        <span className="font-bold text-white light:text-slate-900">
          🕹️ {snap.round}/{snap.deck.length}라운드
          <span className="ml-1.5 font-normal text-white/65 light:text-slate-500">{mash ? `${MASH.emoji} ${MASH.name} ×${FINAL_K}` : info ? `${info.emoji} ${info.name}` : ""}</span>
          {practice && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {canGl && (
            <button
              type="button"
              onClick={() => {
                click();
                setView2d(!view2d);
                save(VIEW_KEY, view2d ? "3d" : "2d");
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
          <SuiteSoundHud suite={getFloorSound} icon="🕹️" label="네온 점프" preview="gold" />
        </span>
      </div>

      {/* 사람마다: 이번 라운드 점수(큰 글자)와 합계 */}
      <div className={`grid gap-1 sm:grid-cols-4 ${crowd ? "grid-cols-4" : "grid-cols-2"} ${touch ? "[@media(max-height:480px)]:hidden" : ""}`}>
        {order.map((p) => {
          const o = playing && isOut(p, snap.t);
          return (
            <div key={p.seat} className={`relative flex min-w-0 items-center gap-1 overflow-hidden rounded-lg border px-2 py-1 text-xs ${p.seat === mySeat ? "border-white/60 bg-white/15 font-bold light:border-slate-500 light:bg-slate-100" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"} ${o ? "opacity-60" : ""}`}>
              {playing && <span aria-hidden className="absolute inset-y-0 left-0 opacity-25" style={{ width: `${(p.raw / bestRaw) * 100}%`, background: SEAT_COLORS[p.seat] }} />}
              <span aria-hidden className="relative rounded bg-slate-900 px-1 text-[13px] leading-5" style={{ color: SEAT_COLORS[p.seat] }}>
                {o ? "🫧" : SEAT_SYMBOLS[p.seat]}
              </span>
              <span className={`relative min-w-0 flex-1 truncate text-white light:text-slate-900 ${crowd && p.seat !== mySeat ? "max-sm:hidden" : ""}`}>
                {p.total === lead && lead > 0 ? "👑" : ""}
                {p.seat === mySeat ? "나" : short(names[p.seat], p.seat)}
              </span>
              {playing && (
                <b className={`relative text-sm text-white tabular-nums light:text-slate-900 ${crowd ? "max-sm:flex-1 max-sm:text-right" : ""}`}>
                  {p.raw}
                  {p.carry > 0 && <span className="text-[10px] font-bold text-cyan-300 light:text-cyan-700">+{p.carry}💎</span>}
                </b>
              )}
              <span className="relative text-[11px] text-white/60 tabular-nums light:text-slate-500" title="지금까지 등수 점수">
                <span className={crowd ? "max-sm:hidden" : ""}>합 </span>
                <span className={crowd ? "sm:hidden" : "hidden"}>/</span>
                {p.total}
              </span>
            </div>
          );
        })}
      </div>

      <div
        ref={stageRef}
        data-table-3d={use3d ? "" : undefined}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative w-full touch-none overflow-hidden rounded-2xl border border-white/10 bg-[#0d0b1e] select-none light:border-slate-200 ${touch ? "h-[68svh] min-h-[300px] [@media(max-height:480px)]:h-[calc(100svh-4.5rem)]" : "aspect-[16/10] max-h-[78vh]"}`}
      >
        {use3d ? <Scene key={quality} shared={shared} names={names} mySeat={mySeat} seatCount={snap.seatCount} quality={quality} onFps={onFps} /> : <Stage2D shared={shared} />}

        {/* 신호등은 화면 둘레로도 보인다 (번쩍이지 않게 테두리만) */}
        {light && <div aria-hidden className={`pointer-events-none absolute inset-0 z-10 rounded-2xl border-[7px] ${light === "red" ? "border-rose-500" : light === "yellow" ? "border-dashed border-amber-400" : "border-emerald-500/50"}`} />}

        {use3d && (
          <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
            {snap.players.map((p) => (
              <div
                key={p.seat}
                ref={(n) => {
                  shared.current.labels[p.seat] = n;
                }}
                className={`absolute top-0 left-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${p.seat === mySeat ? "bg-white text-slate-900 shadow" : "bg-slate-900/70 text-white"}`}
                style={{ display: "none" }}
              >
                <span className={p.seat === mySeat ? "rounded bg-slate-900 px-0.5" : ""} style={{ color: SEAT_COLORS[p.seat] }}>
                  {SEAT_SYMBOLS[p.seat]}
                </span>{" "}
                {p.seat === mySeat ? "나" : crowd && touch ? "" : short(names[p.seat], p.seat).slice(0, 9)}
              </div>
            ))}
          </div>
        )}

        {/* 위: 지금 모드 · 남은 시간 · 내 점수 */}
        {playing && mode && info && me && (
          <div className="pointer-events-none absolute inset-x-2 top-2 z-20 mx-auto flex max-w-xl items-center gap-2 text-white">
            <div className="relative min-w-0 flex-1 overflow-hidden rounded-xl border border-white/30 bg-slate-950/80 px-2.5 py-1.5 shadow-lg">
              <div aria-hidden className="absolute inset-y-0 left-0 bg-sky-500/35 transition-[width] duration-200" style={{ width: `${(leftMs / Math.max(1, mode.until - mode.from)) * 100}%` }} />
              <div className="relative flex items-center gap-1.5 text-xs">
                <span className="text-base leading-none">{info.emoji}</span>
                <span className="line-clamp-2 min-w-0 flex-1 text-[11px] leading-tight font-bold break-keep sm:text-xs">{mode.next ? `다음: ${info.name}` : info.rule}</span>
                <span className="font-mono font-black tabular-nums">{Math.ceil(leftMs / 1000)}</span>
              </div>
            </div>
            <div className="rounded-xl border border-white/30 bg-slate-950/80 px-2.5 py-1 text-center shadow-lg">
              <span className="text-xl leading-6 font-black tabular-nums">{me.raw}</span>
              <span className="text-[11px] font-bold">점</span>
              {seg?.m === "drop" && <span className="ml-1 text-sm font-black text-cyan-300 tabular-nums">💎{me.carry}</span>}
            </div>
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 top-[42%] z-20 h-0">
          {pops.map((p) => (
            <div key={p.id} className={`absolute -translate-x-1/2 animate-[fa-rise_0.95s_ease-out_forwards] text-xl font-black whitespace-nowrap ${p.bad ? "text-rose-600" : "text-slate-900"}`} style={{ left: `${p.x}%`, WebkitTextStroke: "5px #fff", paintOrder: "stroke fill" }}>
              {p.text}
            </div>
          ))}
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-[13%] z-20 flex flex-col items-center gap-1.5 px-3">
          {/* 길 외우기에서는 큰 숫자가 길을 가리므로 작은 알약으로만 센다 */}
          {count > 0 && seg?.m !== "path" && (
            <span key={`c${count}:${seg?.m}`} className="animate-[fa-pop_0.35s_ease-out] text-7xl leading-none font-black text-amber-300" style={{ WebkitTextStroke: "9px #0f172a", paintOrder: "stroke fill" }}>
              {count}
            </span>
          )}
          {count > 0 && <span className="rounded-full bg-slate-950/85 px-3 py-1 text-xs font-bold text-white">{seg?.m === "path" ? `👀 길을 외워요! ${count}` : "✔ 초록 칸으로!"}</span>}
          {light && light !== "green" && <span className={`rounded-2xl px-4 py-1 text-lg font-black shadow-lg ${light === "red" ? "bg-rose-600 text-white" : "bg-amber-400 text-slate-950"}`}>{light === "red" ? "🛑 얼음!" : "⚠️ 곧 빨간불"}</span>}
          {mode?.next && playing && info && (
            <div key={mode.from} className="animate-[fa-pop_0.3s_ease-out] rounded-2xl border border-white/30 bg-slate-950/90 px-5 py-2 text-center text-white shadow-xl">
              <div className="text-4xl">{info.emoji}</div>
              <div className="text-lg font-black">{info.name}</div>
              <div className="text-xs break-keep text-white/80">{info.rule}</div>
            </div>
          )}
          {banners.map((b) => (
            <div key={b.id} className={`animate-[fa-pop_0.3s_ease-out] rounded-2xl px-4 py-1 text-center shadow-lg ${b.tone === "go" ? "bg-amber-300 text-slate-900" : b.tone === "bad" ? "bg-rose-600 text-white" : b.tone === "good" ? "bg-emerald-400 text-slate-950" : "bg-slate-900/85 text-white"}`}>
              <div className={b.tone === "go" ? "text-2xl font-black" : "text-sm font-black"}>{b.text}</div>
              {b.sub && <div className="text-[11px] font-semibold break-keep opacity-90">{b.sub}</div>}
            </div>
          ))}
          {out && <span className="rounded-full bg-slate-950/85 px-3 py-1 text-xs font-bold text-white">🫧 볼풀에 퐁당! {Math.max(1, Math.ceil((me.outUntil - snap.t) / 1000))}초 뒤 돌아가요</span>}
          {tail > 0 && count === 0 && (
            <span key={`e${tail}`} className="animate-[fa-pop_0.35s_ease-out] text-5xl leading-none font-black text-rose-500" style={{ WebkitTextStroke: "7px #fff", paintOrder: "stroke fill" }}>
              {tail}
            </span>
          )}
        </div>

        {snap.phase === "intro" && mode && info && <IntroCard snap={snap} m={mode.m} mash={mash} left={introLeft} touch={touch} seat={mySeat} />}

        {/* 손가락 조작 */}
        {touch && me && (playing || snap.phase === "intro") && !me.away && (
          <>
            <div aria-hidden className={`pointer-events-none absolute z-20 h-28 w-28 rounded-full border-2 border-white/60 bg-slate-900/25 ${stick ? "" : "opacity-60"}`} style={stick ? { left: stick.x0 - 56, top: stick.y0 - 56 } : { left: 14, bottom: 12 }}>
              <div className="absolute top-1/2 left-1/2 flex h-12 w-12 items-center justify-center rounded-full border border-white/80 bg-white/75 text-xl shadow" style={{ transform: `translate(-50%, -50%) translate(${stick?.dx ?? 0}px, ${stick?.dy ?? 0}px)` }}>
                🏃
              </div>
            </div>
            <button
              type="button"
              aria-label="점프"
              onPointerDown={(e) => {
                e.stopPropagation();
                jump();
              }}
              className="absolute right-3 bottom-3 z-30 flex h-20 w-20 touch-none flex-col items-center justify-center rounded-full border-2 border-white bg-sky-500 text-white shadow-xl active:scale-95"
            >
              <span className="text-3xl leading-none">⤴</span>
              <span className="text-xs font-bold">점프</span>
            </button>
            <button
              type="button"
              aria-label="밀치기"
              onPointerDown={(e) => {
                e.stopPropagation();
                shove();
              }}
              className={`absolute right-[6.4rem] bottom-3 z-30 flex h-16 w-16 touch-none flex-col items-center justify-center overflow-hidden rounded-full border-2 border-white text-white shadow-xl active:scale-95 ${cool > 0 ? "bg-slate-600" : "bg-rose-500"}`}
            >
              <span aria-hidden className="absolute inset-x-0 bottom-0 bg-slate-900/60" style={{ height: `${cool * 100}%` }} />
              <span className="relative text-2xl leading-none">👊</span>
              <span className="relative text-[10px] font-bold">밀치기</span>
            </button>
          </>
        )}
        {!touch && playing && me && !out && (
          <div className="pointer-events-none absolute right-3 bottom-3 z-20 w-24 overflow-hidden rounded-full border border-white/40 bg-slate-950/70 text-center text-[11px] font-bold text-white">
            <span aria-hidden className="absolute inset-y-0 left-0 bg-rose-500/70" style={{ width: `${(1 - cool) * 100}%` }} />
            <span className="relative leading-6">👊 J · 클릭</span>
          </div>
        )}

        {snap.phase === "result" && <RoundResult key={snap.round} snap={snap} names={names} mySeat={mySeat} />}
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
        @keyframes fa-pop { 0% { transform: scale(0.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes fa-rise { 0% { transform: translateY(0) scale(0.7); opacity: 0 } 20% { transform: translateY(-8px) scale(1.1); opacity: 1 } 100% { transform: translateY(-46px) scale(1); opacity: 0 } }
      `}</style>
    </div>
  );
}

/** 라운드 시작 카드: 이번에는 어떤 바닥인지 한눈에 */
function IntroCard({ snap, m, mash, left, touch, seat }: { snap: Snap; m: ModeId; mash: boolean; left: number; touch: boolean; seat: number }) {
  const info = MODE_INFO[m];
  return (
    <div className="pointer-events-none absolute inset-x-3 top-[9%] z-20 flex flex-col items-center text-center text-white">
      <div className="w-full max-w-md animate-[fa-pop_0.4s_ease-out] rounded-3xl border-2 border-white/30 bg-slate-950/88 px-4 py-3 shadow-2xl">
        <p className="text-xs font-bold text-white/70">
          {snap.round === snap.deck.length ? "마지막 라운드" : `${snap.round}라운드`} · 나는{" "}
          <span className="rounded bg-slate-900 px-1" style={{ color: SEAT_COLORS[seat] }}>
            {SEAT_SYMBOLS[seat]}
          </span>
        </p>
        {mash ? (
          <>
            <p className="text-3xl font-black">
              {MASH.emoji} {MASH.name}
            </p>
            <p className="my-1 flex justify-center gap-2 text-2xl">
              {snap.deck[snap.round - 1].map((x, k) => (
                <span key={k} className="rounded-xl bg-white/10 px-2 py-0.5">
                  {MODE_INFO[x].emoji}
                </span>
              ))}
            </p>
            <p className="text-sm font-bold break-keep">{MASH.rule}</p>
            <p className="mt-0.5 text-xs break-keep text-amber-200">
              먼저 {info.emoji} {info.name} — {info.rule}
            </p>
          </>
        ) : (
          <>
            <p className="text-3xl font-black">
              {info.emoji} {info.name}
            </p>
            <p className="mt-1 text-sm font-bold break-keep">{info.rule}</p>
            <p className="mt-0.5 text-xs break-keep text-amber-200">💡 {info.tip}</p>
          </>
        )}
        {snap.round === 1 && <p className="mt-1.5 text-[11px] break-keep text-white/75">{touch ? "왼쪽 막대로 뛰고 · 오른쪽 ⤴ 점프 · 👊 밀치기 — 지금 움직여 보세요" : "WASD · 방향키 뛰기 · Space 점프 · J나 클릭 👊 밀치기 — 지금 움직여 보세요"}</p>}
      </div>
      {left > 0 && left <= 3 && (
        <span key={left} className="mt-2 animate-[fa-pop_0.4s_ease-out] text-7xl leading-none font-black text-amber-300" style={{ WebkitTextStroke: "9px #0f172a", paintOrder: "stroke fill" }}>
          {left}
        </span>
      )}
    </div>
  );
}

function Name({ seat, names, me }: { seat: number; names: Record<number, string>; me: number }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 font-semibold">
      <span aria-hidden style={{ color: SEAT_COLORS[seat] }}>
        {SEAT_SYMBOLS[seat]}
      </span>
      <span className="truncate text-white">{seat === me ? "나" : short(names[seat], seat)}</span>
    </span>
  );
}

const MEDAL = ["🥇", "🥈", "🥉"];

/** 라운드 결과: 이번 라운드 점수 → 등수 점수 → 합계 순위 */
function RoundResult({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const last = snap.history[snap.history.length - 1];
  if (!last) return null;
  const rows = snap.players.map((p) => p.seat).sort((a, b) => last.rank[a] - last.rank[b] || a - b);
  const title = last.mash ? `${MASH.emoji} ${MASH.name}` : `${MODE_INFO[last.modes[0]].emoji} ${MODE_INFO[last.modes[0]].name}`;
  const next = snap.deck[snap.round];
  const totals = snap.players.map((p) => p.total);
  return (
    <div className="absolute inset-x-3 top-1/2 z-30 mx-auto max-h-[94%] max-w-md -translate-y-1/2 overflow-y-auto rounded-2xl border border-white/20 bg-slate-950/90 p-3 text-white shadow-2xl">
      <p className="text-center text-lg font-black">
        {title} 결과{last.mash ? ` ×${FINAL_K}` : ""}
      </p>
      <ul className="mt-1.5 flex flex-col gap-1">
        {rows.map((s, k) => (
          <li key={s} className={`flex animate-[fa-pop_0.35s_ease-out_backwards] items-center gap-2 rounded-lg px-2 py-1 text-sm ${s === mySeat ? "bg-white/15" : "bg-white/[0.04]"}`} style={{ animationDelay: `${k * 90}ms` }}>
            <span className="w-7 text-center font-black">{last.raw[s] > 0 ? (MEDAL[last.rank[s] - 1] ?? last.rank[s]) : "–"}</span>
            <span className="min-w-0 flex-1">
              <Name seat={s} names={names} me={mySeat} />
            </span>
            <span className="w-12 text-right text-xs text-white/70 tabular-nums">{last.raw[s]}점</span>
            <b className="w-10 text-right text-emerald-300 tabular-nums">+{last.pts[s]}</b>
            <span className="w-16 text-right text-xs tabular-nums">
              합 <b className="text-sm">{totals[s]}</b>
            </span>
          </li>
        ))}
      </ul>
      {next && (
        <p className="mt-2 text-center text-xs font-bold text-amber-200">
          다음 — {next.length > 1 ? `${MASH.emoji} ${MASH.name}! 점수 ${FINAL_K}배, 아직 몰라요` : `${MODE_INFO[next[0]].emoji} ${MODE_INFO[next[0]].name}`}
        </p>
      )}
    </div>
  );
}

function FinalPanel({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const ranks = snap.ranks ?? snap.players.map(() => 1);
  const rows = [...snap.players].sort((a, b) => ranks[a.seat] - ranks[b.seat] || a.seat - b.seat);
  const champs = rows.filter((p) => ranks[p.seat] === 1);
  const best = (f: (p: (typeof snap.players)[number]) => number) => {
    const max = Math.max(...snap.players.map(f));
    return { max, seats: max > 0 ? snap.players.filter((p) => f(p) === max).map((p) => p.seat) : [] };
  };
  const awards = [
    { t: "💎 보석왕", v: "점", ...best((p) => p.stats.gems) },
    { t: "🧱 안 떨어진 라운드", v: "번", ...best((p) => p.stats.clean) },
    { t: "👊 밀어서 퐁당", v: "명", ...best((p) => p.stats.drops) },
    { t: "🏓 공 명중", v: "번", ...best((p) => p.stats.ballHits) },
    { t: "🧠 길 도착", v: "번", ...best((p) => p.stats.arrivals) },
    { t: "🫧 볼풀 단골", v: "번 퐁당", ...best((p) => p.stats.falls) },
  ].filter((a) => a.seats.length > 0 && a.seats.length < Math.max(2, snap.seatCount - 1));
  return (
    <div className="absolute inset-x-3 top-[3%] z-30 mx-auto max-h-[94%] max-w-lg overflow-y-auto rounded-2xl border border-white/20 bg-slate-950/92 p-4 text-white shadow-2xl">
      <p className="text-center text-2xl font-black">{champs.some((p) => p.seat === mySeat) ? "🏆 내가 우승!" : `🏆 ${champs.map((p) => short(names[p.seat], p.seat)).join(", ")} 우승`}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-xs tabular-nums">
          <thead className="text-white/60">
            <tr>
              <th className="px-1 text-left font-semibold">등수</th>
              {snap.history.map((h) => (
                <th key={h.round} className="px-1 font-semibold" title={h.mash ? MASH.name : MODE_INFO[h.modes[0]].name}>
                  {h.mash ? MASH.emoji : MODE_INFO[h.modes[0]].emoji}
                </th>
              ))}
              <th className="px-1 text-right font-semibold">합계</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.seat} className={p.seat === mySeat ? "bg-white/15" : "odd:bg-white/[0.04]"}>
                <td className="max-w-[8rem] px-1 py-1">
                  <span className="flex items-center gap-1">
                    <span className="w-5 text-center font-black">{MEDAL[ranks[p.seat] - 1] ?? ranks[p.seat]}</span>
                    <Name seat={p.seat} names={names} me={mySeat} />
                  </span>
                </td>
                {snap.history.map((h) => (
                  <td key={h.round} className={`px-1 text-center ${h.rank[p.seat] === 1 && h.raw[p.seat] > 0 ? "font-black text-amber-300" : "text-white/75"}`}>
                    {h.pts[p.seat]}
                  </td>
                ))}
                <td className="px-1 text-right text-sm font-black">{p.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
      <p className="mt-2 text-center text-[11px] text-white/60">노란 숫자는 그 라운드 1등 · 합계가 같으면 1등을 더 많이 한 사람이 이겨요</p>
    </div>
  );
}
