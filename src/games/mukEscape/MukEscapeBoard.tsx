"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import { between, type BodyEvent } from "./body";
import { BOARD_HALF, BOARD_SPANS, CHARGE_MAX, DEAD_PCT, FAKE_COST, FAKE_REVEAL_MS, GRID_CD_MS, HEAT_INFO, MAX_ANGLE, REVENGE_CD_MS, SEAT_COLORS, SEAT_SYMBOLS, SECTIONS, SECTION_MS, isSolo } from "./data";
import { LocalMuk } from "./local";
import type { Snap, SnapBuffer } from "./net";
import { sectionAt } from "./pattern";
import RulebookModal from "./RulebookModal";
import { roundScript, type CutOrder, type GameEvent, type PlayerInput } from "./sim";
import Stage2D from "./Stage2D";
import type { SceneShared } from "./stage";
import { getMukEscapeSound } from "./mukEscapeSound";
import SeatName from "@/games/shared/bot/SeatName";

const BoardScene = dynamic(() => import("./three/BoardScene"), { ssr: false, loading: () => null });

/** 묵사발은 싫어! 게임 화면 (룰북 §8): 무대 + HUD + 조작(끌기·키보드·주방장 칼질) + 결과 */

export interface MukEscapeBoardProps {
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
  /** 이 기기 최고 기록 (완주 = %, 끝없는 도마 = 초) */
  bestBefore?: number;
  notice?: string | null;
}

const VIEW_KEY = "muk-escape:view";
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

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
};

export default function MukEscapeBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, bestBefore = 0, notice }: MukEscapeBoardProps) {
  const [view2d, setView2d] = useState(false);
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  const [lowFps, setLowFps] = useState(false);
  const [rulebook, setRulebook] = useState(false);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [pops, setPops] = useState<{ id: number; text: string; x: number; bad: boolean }[]>([]);
  const [hud, setHud] = useState({ pct: 100, alive: true, sec: 0 });
  const [tool, setTool] = useState<CutOrder["kind"]>("slice");
  const ids = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const [local] = useState(() => new LocalMuk());
  const shared = useRef<SceneShared>({ buf, local, mySeat, shake: 0, labels: [], fx: [], aim: null, pick: null });
  const [orderStart] = useState(() => Date.now());
  const orderNo = useRef(orderStart);

  const mode = snap.options.mode;
  const solo = isSolo(mode);
  const me = snap.players[mySeat];
  const iAmChef = snap.chef === mySeat;
  const running = snap.phase === "run";
  const runT = snap.t - snap.runAt;
  const revenge = running && !iAmChef && mode === "race" && snap.options.revenge && !!me && !me.alive && !hud.alive;
  const cutting = running && (iAmChef || revenge);
  const sound = getMukEscapeSound;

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
  }, []);

  const sec = mode === "chef" || runT < 0 ? 0 : mode === "endless" ? sectionAt((snap.seed % 1_000_000) * 7 + snap.round, runT) : Math.min(5, Math.floor(runT / SECTION_MS));
  const tense = running && ((mode !== "chef" && sec >= 4) || (!iAmChef && hud.alive && hud.pct < 30));
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", !running ? 0 : tense ? 2 : 1);

  const banner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1600) => {
    const id = ++ids.current;
    setBanners((b) => [...b.slice(-1), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);
  const pop = useCallback((text: string, bad = false) => {
    const id = ++ids.current;
    setPops((p) => [...p.slice(-3), { id, text, bad, x: 36 + Math.random() * 28 }]);
    window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 900);
  }, []);

  /* ── 조작 ───────────────────────────────────────────────────────────── */
  const held = useRef(new Set<string>());
  const drag = useRef<{ id: number; px: number; py: number; x: number } | null>(null);
  const target = useRef<number | null>(null);
  const aimKeys = useRef({ x: 0, a: 0, on: false });
  const live = useRef({ snap, cutting, iAmChef, tool, ended });
  useEffect(() => {
    live.current = { snap, cutting, iAmChef, tool, ended };
  });

  const order = useCallback(
    (o: Omit<CutOrder, "n">) => {
      const l = live.current;
      const s = l.snap;
      const now = s.t - s.runAt;
      const p = s.players[mySeat];
      const ok = l.iAmChef ? (o.kind === "grid" ? now >= s.gridAt : s.charge >= (o.kind === "fake" ? FAKE_COST : 1) - 0.12) : !!p && now >= p.cutCdAt - 120;
      sound().play(ok ? "place" : "denied");
      if (!ok) return;
      onInput({ c: { ...o, n: ++orderNo.current } });
      if (o.kind === "grid") setTool("slice");
    },
    [mySeat, onInput, sound],
  );

  useEffect(() => {
    const L = ["ArrowLeft", "KeyA"];
    const R = ["ArrowRight", "KeyD"];
    const down = (e: KeyboardEvent) => {
      if (typing(e) || live.current.ended) return;
      const l = live.current;
      const isMove = [...L, ...R].includes(e.code);
      const cutKey = l.cutting && ["ArrowUp", "ArrowDown", "KeyW", "KeyS", "Space", "KeyF", "KeyG"].includes(e.code);
      if (!isMove && !cutKey) return;
      e.preventDefault();
      if (l.cutting) aimKeys.current.on = true;
      held.current.add(e.code);
      if (e.repeat || !cutKey) return;
      const k = aimKeys.current;
      if (e.code === "Space") order({ kind: l.iAmChef ? l.tool : "slice", x: k.x, z: 0, a: l.tool === "grid" ? 0 : k.a });
      if (e.code === "KeyF" && l.iAmChef) order({ kind: "fake", x: k.x, z: 0, a: k.a });
      if (e.code === "KeyG" && l.iAmChef) order({ kind: "grid", x: k.x, z: 0, a: 0 });
    };
    const up = (e: KeyboardEvent) => void held.current.delete(e.code);
    const blur = () => {
      held.current.clear();
      drag.current = null;
      target.current = null;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [order]);

  const at = (e: RPointerEvent, y?: number) => {
    const r = stageRef.current!.getBoundingClientRect();
    return shared.current.pick?.(e.clientX - r.left, (y ?? e.clientY) - r.top) ?? null;
  };
  const swipe = (d: { px: number; py: number }, e: RPointerEvent): Omit<CutOrder, "n"> | null => {
    const r = stageRef.current!.getBoundingClientRect();
    const a = shared.current.pick?.(d.px - r.left, d.py - r.top);
    const b = at(e);
    if (!a || !b) return null;
    if (tool === "grid") return { kind: "grid", x: b.x, z: 0, a: 0 };
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    if (dz > 0) [dx, dz] = [-dx, -dz];
    const ang = Math.hypot(dx, dz) < 0.45 ? 0 : Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, Math.atan2(dx, -dz)));
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    // 칼선이 묵이 있는 줄(z = 0)을 지나는 자리로 옮긴다 — 어디를 그어도 그 선 그대로다
    return { kind: iAmChef ? tool : "slice", x: Math.max(-BOARD_HALF, Math.min(BOARD_HALF, mx + mz * Math.tan(ang))), z: 0, a: ang };
  };
  const onDown = (e: RPointerEvent) => {
    if (drag.current || ended || !stageRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, px: e.clientX, py: e.clientY, x: local.body.x };
    if (!cutting) target.current = local.body.x;
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (cutting) {
      const o = swipe(d, e);
      if (o) shared.current.aim = { x: o.x, z: o.z, a: o.a, grid: o.kind === "grid" };
      return;
    }
    const r = stageRef.current!.getBoundingClientRect();
    const from = shared.current.pick?.(d.px - r.left, d.py - r.top);
    const to = at(e, d.py);
    if (!from || !to) return;
    const want = d.x + (to.x - from.x) * 1.2;
    const lim = Math.max(-BOARD_HALF, Math.min(BOARD_HALF, want));
    // 끝까지 간 뒤 되돌릴 때 바로 움직이게 기준점을 끌고 간다
    d.x += lim - want;
    target.current = lim;
  };
  const onUp = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    target.current = null;
    shared.current.aim = null;
    if (!cutting || e.type === "pointercancel") return;
    const o = swipe(d, e);
    if (o) order(o);
  };

  /* ── 매 프레임: 내 묵 굴리기 · 소리 · 방장에게 알리기 ──────────────── */
  const onInputRef = useRef(onInput);
  useEffect(() => {
    onInputRef.current = onInput;
  }, [onInput]);

  const onBody = useCallback(
    (evs: BodyEvent[], now: number) => {
      const sh = shared.current;
      const s = sound();
      for (const ev of evs) {
        // 같은 시각이면 하나씩 뒤로 밀어 무대가 빠뜨리지 않게
        sh.fx = [...sh.fx.filter((f) => now - f.at < 1200), { ev, at: Math.max(now, (sh.fx[sh.fx.length - 1]?.at ?? 0) + 0.01) }];
        if (ev.k === "hit") {
          s.play("slice", ev.lost);
          sh.shake = Math.min(1, 0.3 + ev.lost / 60);
          pop(`−${ev.lost < 1 ? ev.lost.toFixed(1) : Math.round(ev.lost)}%`, true);
          impact("slash", { power: Math.min(1, 0.35 + ev.lost / 70), hurt: ev.lost > 12, camera: true });
        } else if (ev.k === "close") {
          s.play("close");
          pop("💨 아슬!");
        } else if (ev.k === "acorn") {
          s.play("acorn");
          pop("🌰 쑥쑥!");
        } else {
          s.play("bowl");
          banner("🥣 묵사발!", "bad", ev.cut.by !== undefined && ev.cut.by >= 0 ? `${names[ev.cut.by] ?? "누군가"}의 칼에 당했어요` : `${DEAD_PCT}%도 안 남았어요`, 2200);
          impact("smash", { power: 0.9, hurt: true, camera: true });
        }
      }
    },
    [banner, names, pop, sound],
  );

  useEffect(() => {
    let raf = 0;
    let lastSent = 0;
    let heard = -1e9;
    let lastDraw = 0;
    let last = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const sh = shared.current;
      const s = sh.buf.latest();
      if (!s) return;
      const t = sh.buf.hostNow(now) - s.runAt;
      const mine = s.players[mySeat];
      const l = live.current;
      const h = held.current;
      const dir = (h.has("ArrowRight") || h.has("KeyD") ? 1 : 0) - (h.has("ArrowLeft") || h.has("KeyA") ? 1 : 0);
      // 주방장 키보드 조준
      if (l.cutting && aimKeys.current.on && !drag.current) {
        const k = aimKeys.current;
        const tilt = (h.has("ArrowUp") || h.has("KeyW") ? 1 : 0) - (h.has("ArrowDown") || h.has("KeyS") ? 1 : 0);
        k.x = Math.max(-BOARD_HALF, Math.min(BOARD_HALF, k.x + dir * dt * 5));
        k.a = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, k.a + tilt * dt * 1.8));
        sh.aim = { x: k.x, z: 0, a: l.tool === "grid" ? 0 : k.a, grid: l.tool === "grid" };
      } else if (!l.cutting) {
        sh.aim = null;
        aimKeys.current.on = false;
      }
      local.sync(s, mySeat);
      if (mine && !mine.bot && mySeat !== s.chef) {
        const evs = local.update(s, t, { dir: l.cutting ? 0 : dir, target: l.cutting ? null : target.current });
        if (evs.length) onBody(evs, now);
        const news = evs.some((e) => e.k !== "close");
        if ((s.phase === "run" || s.phase === "settle") && t > 0 && (mine.alive || local.body.alive) && (news || now - lastSent >= 100)) {
          lastSent = now;
          onInputRef.current({ r: local.report(s) });
        }
      }
      const b = mine && mine.bot ? mine : local.body;
      const pct = Math.round(b.pct * 10) / 10;
      setHud((o) => (o.pct === pct && o.alive === b.alive ? o : { ...o, pct, alive: b.alive }));
      // 칼 소리
      if (t < heard - 1000 || t > heard + 1500) heard = t;
      const sc = roundScript(s);
      if (s.phase === "run" && t > heard) {
        const near = (from: number, to: number) => [...(sc ? between(sc.cuts, from, to) : []), ...between(s.hand, from, to)];
        const n = near(heard, t).filter((c) => !c.fake).length;
        if (n) sound().play("chop", n);
        if (near(heard + FAKE_REVEAL_MS, t + FAKE_REVEAL_MS).some((c) => c.fake)) sound().play("fizzle");
        if (now - lastDraw > 180 && near(heard + 700, t + 700).length) {
          lastDraw = now;
          sound().play("draw");
        }
      }
      heard = Math.max(heard, t);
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
    // 새 스냅샷의 이벤트를 알림으로 옮기는 곳 — 이벤트 묶음마다 한 번만 돈다
    /* eslint-disable react-hooks/set-state-in-effect */
    for (const ev of fresh.events) {
      if (ev.k === "round") {
        setTool("slice");
        aimKeys.current = { x: 0, a: 0, on: false };
      } else if (ev.k === "go") {
        s.play("go");
        banner(iAmChef ? "썰어라!" : "출발!", "go", undefined, 800);
      } else if (ev.k === "hit" && ev.s !== mySeat) {
        s.play("sliceOther");
        if (ev.by === mySeat) {
          s.play("mine");
          pop(`${names[ev.s] ?? ""} −${Math.round(ev.lost)}%`);
        }
      } else if (ev.k === "ko" && ev.s !== mySeat) {
        s.play("bowlOther");
        banner(`🥣 ${names[ev.s] ?? `${ev.s + 1}번`} 묵사발!`, ev.by === mySeat ? "good" : "info", ev.by === mySeat ? "내 칼이에요!" : undefined, 1300);
      } else if (ev.k === "end") {
        if (!iAmChef && snap.players[mySeat]?.alive) s.play("arrive");
      } else if (ev.k === "over") {
        const p = snap.players[mySeat];
        if (solo) {
          const v = mode === "endless" ? (p?.stats.bestSurviveMs ?? 0) / 1000 : (p?.stats.bestPct ?? 0);
          s.play(v > bestBefore ? "record" : "defeat");
        } else s.play(snap.ranks?.[mySeat] === 1 ? "victory" : "defeat");
      }
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [fresh, snap, mySeat, names, banner, pop, sound, solo, mode, bestBefore, iAmChef]);

  const count = snap.phase === "countdown" ? Math.ceil((snap.phaseEnd - snap.t) / 1000) : 0;
  const lastCount = useRef(0);
  useEffect(() => {
    if (count > 0 && count <= 3 && count !== lastCount.current) sound().play("tick");
    lastCount.current = count;
  }, [count, sound]);

  const lastSec = useRef(-1);
  useEffect(() => {
    const key = running && mode !== "chef" ? Math.floor(runT / SECTION_MS) : -1;
    if (key === lastSec.current) return;
    lastSec.current = key;
    if (key < 0) return;
    if (key > 0) sound().play("section");
    // 토막이 바뀐 순간 한 번
    banner(`${SECTIONS[sec].emoji} ${SECTIONS[sec].name}`, "info", SECTIONS[sec].tip, 2300);
  }, [running, mode, runT, sec, banner, sound]);

  const ready = revenge && !!me && runT >= me.cutCdAt;
  const wasReady = useRef(false);
  useEffect(() => {
    if (ready && !wasReady.current) sound().play("ready");
    wasReady.current = ready;
  }, [ready, sound]);

  const onFps = useCallback((f: number) => f < 28 && setLowFps(true), []);
  const openTier = useOpeningTier();
  const quality: "high" | "low" = noteActiveTier(touch || lowFps ? "low" : openTier);
  const use3d = !view2d && canGl;
  const click = () => sound().play("ui");
  const last = snap.history[snap.history.length - 1];
  const spans = Math.max(0, Math.ceil((1 - Math.max(0, runT) / snap.runMs) * BOARD_SPANS));
  const pctColor = hud.pct >= 60 ? "text-emerald-300" : hud.pct >= 30 ? "text-amber-300" : "text-rose-400";
  const chefName = snap.chef === mySeat ? "나" : (names[snap.chef] ?? "");
  const board = [...snap.players].sort((a, b) => b.score - a.score || a.seat - b.seat);
  const chip = "rounded-full border border-white/15 px-2.5 py-1 light:border-slate-300";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700">
        <span className="font-bold text-white light:text-slate-900">
          {mode === "solo" ? "🏁 혼자 완주" : mode === "endless" ? "♾️ 끝없는 도마" : mode === "race" ? `🥣 ${snap.round}/${snap.rounds}판` : `👨‍🍳 ${snap.round}/${snap.rounds}판 · 주방장 ${chefName}`}
          {mode !== "chef" && (
            <span className="ml-1.5 font-normal text-white/60 light:text-slate-500">
              {HEAT_INFO[snap.options.heat].emoji} {HEAT_INFO[snap.options.heat].name}
            </span>
          )}
          {practice && !solo && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
        </span>
        <span className="tabular-nums">
          {mode === "endless" ? `⏱ ${(Math.max(0, Math.min(runT, hud.alive ? Infinity : local.body.deadAt)) / 1000).toFixed(1)}초` : mode === "chef" ? `⏱ ${Math.max(0, Math.ceil((snap.runMs - Math.max(0, runT)) / 1000))}초 남음` : `👵 할머니까지 ${spans}뼘`}
          {solo && bestBefore > 0 && <span className="ml-2 text-white/55 light:text-slate-500">최고 {bestBefore.toFixed(1)}{mode === "endless" ? "초" : "%"}</span>}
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
        <div className="flex flex-wrap gap-1.5">
          {board.map((p) => (
            <div key={p.seat} className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${p.seat === mySeat ? "border-white/50 bg-white/10 light:border-slate-500 light:bg-slate-100" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"}`}>
              <span aria-hidden style={{ color: SEAT_COLORS[p.seat] }}>{SEAT_SYMBOLS[p.seat]}</span>
              <span className="max-w-[6.5rem] truncate font-semibold text-white light:text-slate-900"><SeatName>{p.seat === mySeat ? "나" : short(names[p.seat], p.seat)}</SeatName></span>
              {p.away && <span className="text-[10px] text-white/55 light:text-slate-400">🤖대신</span>}
              <b className="text-amber-200 tabular-nums light:text-amber-700">{p.score}점</b>
              <span className="tabular-nums text-white/70 light:text-slate-500">{p.seat === snap.chef ? "🔪" : p.alive ? `${Math.round(p.pct)}%` : "🥣"}</span>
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
        className={`relative w-full touch-none overflow-hidden rounded-2xl border border-white/10 bg-[#24140c] select-none light:border-slate-200 ${touch ? "h-[70svh] min-h-[360px]" : "aspect-[16/10] max-h-[76vh]"} ${cutting ? "cursor-crosshair" : "cursor-grab"}`}
      >
        {use3d ? <BoardScene shared={shared} seatCount={snap.seatCount} mySeat={mySeat} quality={quality} onFps={onFps} /> : <Stage2D shared={shared} />}

        {use3d && !solo && (
          <div className="pointer-events-none absolute inset-0 z-10">
            {snap.players.map((p) => (
              <div
                key={p.seat}
                ref={(n) => {
                  shared.current.labels[p.seat] = n;
                }}
                className="absolute top-0 left-0 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white"
                style={{ display: "none" }}
              >
                <span style={{ color: SEAT_COLORS[p.seat] }}>{SEAT_SYMBOLS[p.seat]}</span> {short(names[p.seat], p.seat).slice(0, 9)}
              </div>
            ))}
          </div>
        )}

        {/* 남은 묵 */}
        {!iAmChef && snap.phase !== "gameOver" && (
          <div className="pointer-events-none absolute top-2 left-3 z-20 rounded-xl bg-black/45 px-3 py-1">
            <div className="text-[10px] font-semibold text-white/70">남은 묵</div>
            <div className={`font-mono text-3xl leading-none font-black tabular-nums drop-shadow ${pctColor}`}>{hud.alive ? `${hud.pct.toFixed(1)}%` : "🥣"}</div>
          </div>
        )}
        {mode !== "chef" && mode !== "endless" && running && (
          <div className="pointer-events-none absolute top-3 right-3 z-20 flex w-[42%] max-w-60 items-center gap-1.5" aria-hidden>
            <span className="relative h-2 flex-1 rounded-full bg-black/45">
              <span className="absolute inset-y-0 left-0 rounded-full bg-amber-400" style={{ width: `${Math.max(0, Math.min(100, (runT / snap.runMs) * 100))}%` }} />
              {[1, 2, 3, 4, 5].map((i) => (
                <span key={i} className="absolute inset-y-0 w-px bg-white/40" style={{ left: `${(i / 6) * 100}%` }} />
              ))}
            </span>
            <span className="text-lg">👵</span>
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 top-[42%] z-20 h-0">
          {pops.map((p) => (
            <div key={p.id} className={`absolute animate-[mk-rise_0.9s_ease-out_forwards] text-2xl font-black drop-shadow-[0_2px_0_rgba(0,0,0,0.6)] ${p.bad ? "text-rose-300" : "text-white"}`} style={{ left: `${p.x}%` }}>
              {p.text}
            </div>
          ))}
        </div>

        <div className={`pointer-events-none absolute inset-x-0 z-20 flex flex-col items-center gap-2 px-3 ${snap.phase === "countdown" ? "top-[16%]" : "top-[30%]"}`}>
          {snap.phase === "countdown" && (
            <div className="flex flex-col items-center text-center text-white">
              {mode === "chef" && <span className="rounded-full bg-black/55 px-3 py-1 text-sm font-bold">{iAmChef ? "👨‍🍳 이번엔 내가 주방장!" : `👨‍🍳 이번 주방장: ${chefName}`}</span>}
              <span key={count} className="animate-[mk-pop_0.5s_ease-out] text-7xl font-black drop-shadow-[0_4px_0_rgba(0,0,0,0.4)]">{count}</span>
              <span className="mt-1 max-w-sm rounded-2xl bg-black/60 px-3 py-1.5 text-xs leading-relaxed break-keep">
                {iAmChef
                  ? touch
                    ? "도마를 손가락으로 그으면 그 선으로 칼이 떨어져요. 톡 누르면 세로 칼!"
                    : "도마를 마우스로 그으면 그 선으로 칼이 떨어져요 · 키보드: ←→ 자리 · ↑↓ 기울기 · Space 썰기 · F 헛칼 · G 깍둑"
                  : `${touch ? "화면을 좌우로 끌어" : "←→ (A·D) 또는 마우스로 끌어"} 피해요 — 빨간 선에 칼이 떨어지고, 닿은 만큼 잘려 나가요`}
              </span>
            </div>
          )}
          {banners.filter((b) => b.tone !== "info").map((b) => (
            <div key={b.id} className={`animate-[mk-pop_0.35s_ease-out] rounded-2xl px-4 py-1 text-center shadow-xl ${b.tone === "go" ? "bg-amber-300 text-slate-900" : b.tone === "bad" ? "bg-rose-600 text-white" : "bg-emerald-500 text-slate-950"}`}>
              <div className={b.tone === "go" ? "text-3xl font-black" : "text-base font-black"}>{b.text}</div>
              {b.sub && <div className="text-[11px] font-semibold break-keep opacity-90">{b.sub}</div>}
            </div>
          ))}
        </div>

        {/* 토막 이름·남의 소식은 도마를 가리지 않게 왼쪽 위로 */}
        <div className="pointer-events-none absolute top-[4.6rem] left-3 z-20 flex max-w-[46%] flex-col items-start gap-1.5">
          {banners.filter((b) => b.tone === "info").map((b) => (
            <div key={b.id} className="animate-[mk-pop_0.35s_ease-out] rounded-xl bg-slate-900/80 px-3 py-1 text-white shadow-xl">
              <div className="text-sm font-black">{b.text}</div>
              {b.sub && <div className="text-[11px] font-semibold break-keep opacity-90">{b.sub}</div>}
            </div>
          ))}
        </div>

        {/* 주방장 도구 */}
        {iAmChef && running && (
          <div className="absolute inset-x-2 bottom-2 z-30 mx-auto flex w-fit max-w-full items-center gap-1.5 rounded-2xl bg-black/65 p-1.5 text-white" onPointerDown={(e) => e.stopPropagation()}>
            <span className="px-1.5 text-center text-[10px] leading-tight" aria-label={`기운 ${Math.floor(snap.charge)}`}>
              기운
              <br />
              <b className="text-sm tracking-tight text-amber-300">{Array.from({ length: CHARGE_MAX }, (_, i) => (snap.charge >= i + 1 ? "◆" : snap.charge >= i + 0.5 ? "◈" : "◇")).join("")}</b>
            </span>
            {(
              [
                ["slice", "🔪", "썰기", 1],
                ["fake", "🎭", "헛칼", 1],
                ["grid", "🧊", "깍둑", runT >= snap.gridAt ? 1 : 1 - (snap.gridAt - runT) / GRID_CD_MS],
              ] as [CutOrder["kind"], string, string, number][]
            ).map(([k, icon, label, f]) => (
              <button
                key={k}
                type="button"
                aria-pressed={tool === k}
                disabled={f < 1}
                onClick={() => {
                  click();
                  setTool(k);
                }}
                className={`relative min-h-11 min-w-14 overflow-hidden rounded-xl border px-2 text-xs font-bold ${tool === k ? "border-amber-300 bg-amber-400/25" : "border-white/20"} ${f < 1 ? "opacity-60" : ""}`}
              >
                {f < 1 && <span className="absolute inset-y-0 left-0 bg-white/15" style={{ width: `${f * 100}%` }} />}
                <span className="relative">
                  {icon} {label}
                </span>
              </button>
            ))}
          </div>
        )}
        {revenge && me && (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 z-30 mx-auto w-fit rounded-2xl bg-purple-950/85 px-3 py-2 text-center text-xs text-white">
            <b>🥄 사발의 복수</b> — 도마를 그어 칼 한 자루를 놓아요{" "}
            <b className="text-amber-200 tabular-nums">{ready ? "지금!" : `${Math.ceil(Math.min(REVENGE_CD_MS, me.cutCdAt - runT) / 1000)}초`}</b>
          </div>
        )}

        {/* 판 결과 */}
        {snap.phase === "roundEnd" && last && !solo && (
          <div className="absolute inset-x-3 top-[10%] z-30 mx-auto max-w-sm animate-[mk-pop_0.4s_ease-out] rounded-2xl border border-white/15 bg-slate-950/90 p-4 text-center text-white shadow-2xl">
            <p className="text-xs text-white/60">{last.round}번째 판 결과</p>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm">
              {[...snap.players]
                .sort((a, b) => last.pts[b.seat] - last.pts[a.seat])
                .map((p) => (
                  <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${p.seat === mySeat ? "bg-white/10" : ""}`}>
                    <Tag seat={p.seat} names={names} me={mySeat} />
                    <span className="flex items-center gap-2 tabular-nums">
                      <span className="text-xs text-white/65">{p.seat === last.chef ? `🔪 평균 ${last.pts[p.seat]}% 썰었다` : last.alive[p.seat] ? `${last.pct[p.seat].toFixed(1)}% 남음` : "🥣 묵사발"}</span>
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
        {notice && <div className="absolute inset-x-0 top-12 z-30 mx-auto w-fit rounded-full bg-amber-500/90 px-3 py-1 text-xs font-bold text-slate-900">{notice}</div>}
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
        @keyframes mk-pop { 0% { transform: scale(0.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes mk-rise { 0% { transform: translateY(0) scale(0.7); opacity: 0 } 20% { transform: translateY(-8px) scale(1.1); opacity: 1 } 100% { transform: translateY(-46px) scale(1); opacity: 0 } }
      `}</style>
    </div>
  );
}

function grade(pct: number): string {
  return pct >= 99.95 ? "통째로 완주! 전설의 묵" : pct >= 80 ? "거의 새 묵이에요" : pct >= 55 ? "한 접시로 충분해요" : pct >= 30 ? "반찬 정도는 남았어요" : "맛보기 한 점… 그래도 완주!";
}

function SoloPanel({ snap, bestBefore }: { snap: Snap; bestBefore: number }) {
  const p = snap.players[0];
  const st = p.stats;
  const endless = snap.options.mode === "endless";
  const done = endless || st.arrived > 0;
  const v = endless ? st.bestSurviveMs / 1000 : st.bestPct;
  const unit = endless ? "초" : "%";
  return (
    <div className="absolute inset-x-3 top-[8%] z-30 mx-auto max-w-sm animate-[mk-pop_0.4s_ease-out] rounded-2xl border border-amber-300/30 bg-slate-950/90 p-5 text-center text-white shadow-2xl">
      <p className="text-xs text-white/60">
        {endless ? "♾️ 끝없는 도마" : "🏁 혼자 완주"} · {HEAT_INFO[snap.options.heat].emoji} {HEAT_INFO[snap.options.heat].name}
      </p>
      {done ? (
        <>
          <p className="mt-1 font-mono text-5xl font-black text-amber-300 tabular-nums">
            {v.toFixed(1)}
            {unit}
          </p>
          <p className="mt-1 text-sm font-bold break-keep">{v > bestBefore ? (bestBefore > 0 ? `🔥 새 최고 기록! (전 ${bestBefore.toFixed(1)}${unit})` : "🎉 첫 기록!") : `최고 기록 ${bestBefore.toFixed(1)}${unit}`}</p>
          {!endless && <p className="text-xs text-white/60">{grade(v)}</p>}
        </>
      ) : (
        <>
          <p className="mt-1 text-4xl font-black">🥣 묵사발</p>
          <p className="mt-1 text-sm break-keep text-white/75">할머니까지 {Math.max(1, Math.ceil((1 - p.deadAt / snap.runMs) * BOARD_SPANS))}뼘 남기고… 완주해야 기록이 돼요</p>
        </>
      )}
      <div className="mt-3 grid grid-cols-3 gap-1.5 text-[11px]">
        {[
          ["🔪 베임", st.hits],
          ["💨 아슬", st.close],
          ["🌰 도토리", st.acorns],
        ].map(([k, n]) => (
          <div key={k} className="rounded-lg bg-white/[0.06] px-2 py-1.5">
            {k}
            <br />
            <b className="text-base tabular-nums">{n}</b>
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
    { t: "🧱 통통한 묵", v: "%", ...best((p) => p.stats.bestPct) },
    { t: "💨 아슬아슬 장인", v: "번", ...best((p) => p.stats.close) },
    { t: "🔪 칼솜씨", v: "번 벰", ...best((p) => p.stats.cutHits) },
    { t: "🥣 묵사발 제조기", v: "그릇", ...best((p) => p.stats.kos) },
  ].filter((a) => a.seats.length);
  return (
    <div className="absolute inset-x-3 top-[5%] z-30 mx-auto max-h-[88%] max-w-md overflow-y-auto rounded-2xl border border-amber-300/30 bg-slate-950/90 p-4 text-white shadow-2xl">
      <p className="text-center text-2xl font-black">{ranks[mySeat] === 1 ? "🏆 우승!" : `${ranks[mySeat]}등`}</p>
      <ol className="mt-3 flex flex-col gap-1.5 text-sm">
        {order.map((p) => (
          <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${p.seat === mySeat ? "bg-white/10" : ""}`}>
            <span className="flex items-center gap-2">
              <b className="w-6 text-center">{["", "🥇", "🥈", "🥉"][ranks[p.seat]] ?? ranks[p.seat]}</b>
              <Tag seat={p.seat} names={names} me={mySeat} />
            </span>
            <span className="text-xs text-white/70 tabular-nums">
              🏁{p.stats.arrived} · 🥣{p.stats.bowls} · <b className="text-sm text-amber-200">{p.score}점</b>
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
      <p className="mt-3 text-center text-[11px] text-white/50">동점이면 덜 베인 사람 → 💨 아슬이 많은 사람</p>
    </div>
  );
}
