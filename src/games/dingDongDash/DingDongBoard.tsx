"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import { AUG_INFO, BELL_AUTO_MS, DOOR_MAX_MS, DOOR_MIN_MS, FAKES, HIDE_INFO, LAST_LAP_K, LUNGE, PLACES, SEAT_COLORS, SEAT_SYMBOLS, hideCap, type Aug } from "./data";
import { DOOR } from "./map";
import { LocalPlayer } from "./local";
import type { Snap, SnapBuffer } from "./net";
import RulebookModal from "./RulebookModal";
import { atBell, binNear, canPick, has, isLastLap, nervePer, openFor, placeOf, roundMult, type GameEvent, type PlayerInput } from "./sim";
import Stage2D from "./Stage2D";
import { danger, newCtl, type SceneShared } from "./stage";
import { getDingSound } from "./dingSound";

const Scene = dynamic(() => import("./three/Scene"), { ssr: false, loading: () => null });

/** 벨튀 대작전 게임 화면: 무대 + 장면별 안내(장소 고르기 · 벨 · 멈춤과 증강 공개 · 추격 · 결과) + 조작 */

export interface DingDongBoardProps {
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

const VIEW_KEY = "ding-dong-dash:view";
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

function Tag({ seat, names, me, chaser }: { seat: number; names: Record<number, string>; me: number; chaser?: number }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 font-bold">
      <span aria-hidden style={{ color: SEAT_COLORS[seat] }}>
        {SEAT_SYMBOLS[seat]}
      </span>
      <span className="truncate">{seat === me ? "나" : short(names[seat], seat)}</span>
      {chaser === seat && <span aria-label="집주인">🏠</span>}
    </span>
  );
}

export default function DingDongBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, notice }: DingDongBoardProps) {
  const [view2d, setView2d] = useState(false);
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  /** 느렸던 경기 — 다음 경기부터 가볍게 (경기 중에 화질을 바꾸면 화면이 멈춘다) */
  const [slowSeed, setSlowSeed] = useState<number | null>(null);
  const [rulebook, setRulebook] = useState(false);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [pops, setPops] = useState<{ id: number; text: string; x: number; bad: boolean }[]>([]);
  const [stick, setStick] = useState<Stick | null>(null);
  /** 매 프레임 바뀌는 값 가운데 화면에 쓰는 것만 0.1초마다 옮긴다 */
  const [hud, setHud] = useState({ stam: 100, tired: false, cd: 0, danger: 99, bell: false, bin: false, vote: -1, near: 99 });
  const ids = useRef(0);
  const [local] = useState(() => new LocalPlayer());
  const shared = useRef<SceneShared>({ buf, local, mySeat, ctl: newCtl(), labels: [], signs: [], shake: 0, bursts: [] });

  const me = snap.players[mySeat];
  const chaserSeat = snap.chaser;
  const iChase = mySeat === chaserSeat;
  const place = placeOf(snap);
  const phase = snap.phase;
  const left = Math.max(0, snap.phaseEnd - snap.t);
  const sound = getDingSound;
  const mult = roundMult(snap);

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
  useSuiteBgm(sound, !ended && phase !== "gameOver" && phase !== "reveal", phase === "chase" ? 2 : phase === "ring" ? 1 : 0);

  const banner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1500) => {
    const id = ++ids.current;
    setBanners((b) => [...b.slice(-1), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);
  const pop = useCallback((text: string, bad = false) => {
    const id = ++ids.current;
    // 같은 안내를 연달아 누르면 겹쳐 쌓이지 않게 하나로
    setPops((p) => [...p.filter((x) => x.text !== text).slice(-3), { id, text, bad, x: 38 + Math.random() * 24 }]);
    window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 950);
  }, []);

  /* ── 조작 ───────────────────────────────────────────────────────────── */
  const held = useRef(new Set<string>());
  const stickRef = useRef<Stick | null>(null);
  const dash = useRef(false);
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

  const press = useCallback(
    (what: "act" | "second") => {
      const s = shared.current.buf.latest();
      const p = s?.players[mySeat];
      if (!s || !p || endedRef.current || p.away) return;
      const chaser = s.chaser === mySeat;
      if (s.phase === "reveal") {
        if (p.ready) return;
        sound().play("ready");
      } else if (s.phase === "ring") {
        if (chaser) {
          if (s.rangAt === 0 || s.t < s.rangAt + DOOR_MIN_MS || s.tellUntil > 0) return sound().play("denied");
          if (what === "second" && s.fakes <= 0) return sound().play("denied");
        } else if (what === "act" && !atBell(local.body)) {
          sound().play("denied");
          pop("🔔 문 앞으로 더 가까이!", true);
          return;
        }
      } else if (s.phase === "chase") {
        if (p.status !== "run") return;
        if (chaser) {
          if (what !== "act" || local.body.cd > 0 || local.body.lunge > 0) return;
          sound().play("lunge");
        } else if (what === "act" && binNear(s, local.body) < 0) return;
      } else return;
      local.press(what);
      send();
    },
    [local, mySeat, pop, send, sound],
  );

  const vote = useCallback(
    (id: number) => {
      const s = shared.current.buf.latest();
      if (!s || s.phase !== "pick" || s.chaser === mySeat || !canPick(s, id)) return;
      local.choose(id);
      setHud((h) => ({ ...h, vote: id }));
      sound().play("vote");
      send();
    },
    [local, mySeat, send, sound],
  );

  useEffect(() => {
    const MOVE = ["ArrowLeft", "KeyA", "ArrowRight", "KeyD", "ArrowUp", "KeyW", "ArrowDown", "KeyS", "ShiftLeft", "ShiftRight"];
    const down = (e: KeyboardEvent) => {
      if (typing(e) || endedRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Space" || e.code === "KeyE" || (e.code === "Enter" && shared.current.buf.latest()?.phase === "reveal")) {
        e.preventDefault();
        if (!e.repeat) press("act");
      }
      if ((e.code === "KeyQ" || e.code === "KeyF") && !e.repeat) press("second");
      if (/^(Digit|Numpad)[1-4]$/.test(e.code) && !e.repeat) vote(Number(e.code.slice(-1)) - 1);
      if (!MOVE.includes(e.code)) return;
      if (e.code.startsWith("Arrow")) e.preventDefault();
      held.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => void held.current.delete(e.code);
    const blur = () => {
      held.current.clear();
      dash.current = false;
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
  }, [press, vote]);

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (ended || e.pointerType !== "touch" || stickRef.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    if (x > r.width * 0.55) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const st: Stick = { id: e.pointerId, x0: Math.max(58, x), y0: Math.max(58, Math.min(r.height - 58, e.clientY - r.top)), dx: 0, dy: 0 };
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
    stickRef.current = { ...st, dx, dy };
    setStick(stickRef.current);
  };
  const onUp = (e: RPointerEvent) => {
    if (stickRef.current?.id !== e.pointerId) return;
    stickRef.current = null;
    setStick(null);
  };

  /* ── 매 프레임: 누른 것 읽기 · 소리 · 방장에게 알리기 ──────────────── */
  useEffect(() => {
    let raf = 0;
    let lastSent = 0;
    let lastHud = 0;
    let nextBeat = 0;
    let nextStep = 0;
    let wasDash = false;
    let wasTired = false;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const sh = shared.current;
      const s = sh.buf.latest();
      const p = s?.players[mySeat];
      if (!s || !p) return;
      const h = held.current;
      const on = (...k: string[]) => k.some((x) => h.has(x));
      let rx = (on("ArrowRight", "KeyD") ? 1 : 0) - (on("ArrowLeft", "KeyA") ? 1 : 0);
      let uy = (on("ArrowUp", "KeyW") ? 1 : 0) - (on("ArrowDown", "KeyS") ? 1 : 0);
      const l = stickRef.current;
      if (l) {
        const m = Math.hypot(l.dx, l.dy) / STICK_R;
        // 살짝만 밀어도 끝까지 달린다
        const k = m < 0.16 ? 0 : Math.min(1, m * 1.5) / m / STICK_R;
        rx = l.dx * k;
        uy = -l.dy * k;
      }
      sh.ctl.mx = rx;
      sh.ctl.mz = -uy;
      sh.ctl.sprint = dash.current || on("ShiftLeft", "ShiftRight");
      const b = local.body;
      const play = sound();
      const chaser = s.chaser === mySeat;
      const d = danger(sh, s, now);
      if (s.phase === "chase" && p.status === "run") {
        if (b.sprint && !wasDash) play.play("dash");
        if (b.tired && !wasTired) play.play("tired");
        // 가까울수록 빨라지는 심장 소리
        if (!chaser && d < 8 && now >= nextBeat) {
          const k = 1 - d / 8;
          nextBeat = now + 760 - k * 420;
          play.play("heart", k);
        }
      }
      wasDash = b.sprint;
      wasTired = b.tired;
      // 벨이 울리면 집 안에서 발소리가 다가온다
      if (s.phase === "ring" && s.rangAt > 0 && s.tellUntil === 0 && !chaser && now >= nextStep) {
        const k = Math.min(1, (s.t - s.rangAt) / DOOR_MAX_MS);
        nextStep = now + 900 - k * 380;
        play.play("steps", k);
      }
      if (now - lastHud > 100) {
        lastHud = now;
        const next = {
          stam: Math.round(b.stam),
          tired: b.tired,
          cd: Math.ceil(b.cd / 100) / 10,
          danger: Math.round(d * 2) / 2,
          bell: s.phase === "ring" && atBell(b),
          bin: s.phase === "chase" && !chaser && p.status === "run" && binNear(s, b) >= 0,
          vote: local.vote,
          near: Math.round(Math.hypot(b.x - DOOR.x, b.z - DOOR.z) * 10) / 10,
        };
        setHud((o) => ((Object.keys(next) as (keyof typeof next)[]).some((k) => o[k] !== next[k]) ? next : o));
      }
      const every = s.phase === "ring" || s.phase === "chase" ? SEND_MS : 220;
      if (now - lastSent >= every && s.phase !== "gameOver") {
        lastSent = now;
        send();
      }
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [local, mySeat, send, sound]);

  /* ── 이벤트 → 알림 ──────────────────────────────────────────────────── */
  const lastFresh = useRef(0);
  useEffect(() => {
    if (fresh.seq === lastFresh.current) return;
    lastFresh.current = fresh.seq;
    const s = sound();
    const sh = shared.current;
    const who = (k: number) => (k === mySeat ? "나" : short(names[k], k));
    const owner = PLACES[snap.place]?.owner ?? "집주인";
    // 새 스냅샷의 이벤트를 알림으로 옮기는 곳 — 이벤트 묶음마다 한 번만 돈다
    for (const ev of fresh.events) {
      if (ev.k === "round") s.play("round");
      else if (ev.k === "place") s.play("place");
      else if (ev.k === "bell") {
        s.play(ev.first || ev.s === mySeat ? "bell" : "bellFar");
        if (ev.s === mySeat) pop(ev.first ? "딩동! +10" : "딩동! +4");
        else if (ev.first) banner(`🔔 ${who(ev.s)} — 딩동!`, "info", undefined, 1100);
        sh.bursts.push({ x: 1, y: 1.3, z: DOOR.z + 0.3, color: "#ffd27a", n: 8, pow: 0.7 });
      } else if (ev.k === "tell") {
        s.play("tell");
        sh.shake = Math.max(sh.shake, 0.4);
      } else if (ev.k === "fake") {
        s.play("fake");
        banner("에헴… 헛기침이었다!", "info", "불만 켰다가 껐어요", 1300);
      } else if (ev.k === "burst") {
        s.play("burst");
        sh.shake = 1;
        impact("smash", { power: 0.8, dealt: true, camera: true, silent: true });
        sh.bursts.push({ x: 0, y: 0.5, z: DOOR.z + 0.6, color: "#fff1c9", n: 30, pow: 1.4 });
      } else if (ev.k === "reveal") {
        s.play("freeze");
        window.setTimeout(() => sound().play("card"), 420);
      } else if (ev.k === "go") {
        s.play("go");
        s.play("shoes");
        banner(iChase ? "잡아라!!" : "튀어!!", "go", iChase ? "신발만 신고 바로 나가요" : `${owner}이(가) 신발을 신는 중!`, 1300);
      } else if (ev.k === "bin") {
        s.play("bin");
        sh.bursts.push({ x: ev.x, y: 0.5, z: ev.z, color: "#a3e635", n: 22, pow: 1.1 });
        if (ev.s === mySeat) pop("🗑️ 와르르!");
      } else if (ev.k === "slip") {
        s.play("slip");
        sh.bursts.push({ x: ev.x, y: 0.3, z: ev.z, color: "#fff1c9", n: 18, pow: 1 });
        if (iChase) {
          sh.shake = 0.8;
          impact("thump", { power: 0.6, hurt: true, camera: true, silent: true });
          pop(ev.how === "banana" ? "🍌 꽈당!" : "🗑️ 미끌미끌!", true);
        } else banner(ev.how === "banana" ? `🍌 ${owner} 꽈당!` : `🗑️ ${owner} 미끌!`, "good", ev.by === mySeat ? "내가 해냈다!" : undefined, 1200);
      } else if (ev.k === "slipper") s.play("slipper");
      else if (ev.k === "slipperHit") {
        s.play("smack");
        if (ev.s === mySeat) {
          impact("thump", { power: 0.5, hurt: true, camera: true, silent: true });
          pop("🩴 찰싹!", true);
        }
      } else if (ev.k === "bite") {
        s.play("bite");
        if (ev.s === mySeat) {
          impact("tick", { power: 0.5, hurt: true, camera: true, silent: true });
          pop("🐕 앙!", true);
        }
      } else if (ev.k === "yell") {
        s.play("yell");
        sh.shake = Math.max(sh.shake, 0.6);
        banner("📢 거기 서!!!", "bad", ev.hit.includes(mySeat) ? "움찔했어요 — 잠깐 느려져요" : undefined, 1000);
      } else if (ev.k === "cloak") {
        s.play("cloak");
        if (ev.s === mySeat) pop("👻 스르륵…");
        else if (iChase) pop("👻 어디 갔지?!", true);
      } else if (ev.k === "lucky") {
        s.play("lucky");
        banner(`🍀 ${who(ev.s)} 구사일생!`, ev.s === mySeat ? "good" : "info", undefined, 1300);
      } else if (ev.k === "open") {
        s.play("open");
        banner(`${HIDE_INFO[ev.h].emoji} ${HIDE_INFO[ev.h].name} 열렸다!`, "info", iChase ? "그쪽으로 몰려올 거예요" : "들어가면 점수가 내 것!", 1500);
      } else if (ev.k === "caught") {
        s.play(ev.s === mySeat ? "caught" : iChase ? "gotcha" : "far");
        sh.bursts.push({ x: ev.x, y: 1, z: ev.z, color: "#ffd27a", n: 24, pow: 1.2 });
        if (ev.s === mySeat) {
          sh.shake = 1;
          impact("smash", { power: 0.8, hurt: true, camera: true, silent: true });
          banner("🙌 잡혔다! 손 들고 서 있어!", "bad", "이번 판 배짱 점수는 날아갔어요", 2200);
        } else if (iChase) {
          impact("smash", { power: 0.55, dealt: true, camera: true, silent: true });
          banner(`🖐️ ${who(ev.s)} 검거!`, "good", `+${ev.pts}점`, 1500);
        } else banner(`🙌 ${who(ev.s)} 잡혔다!`, "info", undefined, 1200);
      } else if (ev.k === "safe") {
        s.play(ev.s === mySeat ? "safe" : "safeOther");
        if (ev.s === mySeat) banner(`${HIDE_INFO[ev.h].emoji} 숨었다! +${ev.pts}점`, "good", undefined, 1900);
        else pop(`${HIDE_INFO[ev.h].emoji} ${who(ev.s)} 숨음`, iChase);
      } else if (ev.k === "sweep") banner("🧹 싹쓸이!", "good", `+${ev.pts}점`, 1800);
      else if (ev.k === "result") s.play("result");
      else if (ev.k === "over") s.play(snap.ranks?.[mySeat] === 1 ? "victory" : "defeat");
    }
  }, [fresh, snap, mySeat, names, banner, pop, sound, iChase]);

  const count = phase === "pick" && left <= 3000 ? Math.ceil(left / 1000) : phase === "chase" && left <= 5000 ? Math.ceil(left / 1000) : 0;
  const lastCount = useRef(0);
  useEffect(() => {
    if (count > 0 && count !== lastCount.current) sound().play("tick");
    lastCount.current = count;
  }, [count, sound]);

  const seed = snap.seed;
  const onFps = useCallback((f: number) => f < 30 && setSlowSeed((o) => o ?? seed), [seed]);
  const openTier = useOpeningTier();
  const quality: "high" | "low" = noteActiveTier(touch || (slowSeed !== null && slowSeed !== seed) ? "low" : openTier);
  const use3d = !view2d && canGl;
  const click = () => sound().play("ui");
  const chip = "rounded-full border border-white/15 px-2.5 py-1 light:border-slate-300";
  const chasing = phase === "chase";
  const running = chasing && me?.status === "run" && !me.away;
  const tell = phase === "ring" && snap.tellUntil > 0;
  const heat = running && hud.danger < 8 ? 1 - hud.danger / 8 : 0;
  /** 벨이 울린 뒤 오래 버틸수록 빨리 쌓인다 (sim의 ringStep과 같은 식) */
  const near = nervePer(hud.near);
  const per = near * (1 + Math.max(0, snap.t - snap.rangAt) / 8000);
  const slowed = running && snap.t < me.slowUntil;
  const stunned = running && snap.t < me.stunUntil;
  const showStick = touch && !!me && !me.away && ((phase === "ring" && !iChase) || running);
  const bigBtn = "absolute z-30 flex touch-none flex-col items-center justify-center rounded-full border-2 text-white shadow-xl active:scale-95 disabled:opacity-50";

  return (
    <div className="flex flex-col gap-2">
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700 ${touch ? "[@media(max-height:480px)]:py-1" : ""}`}>
        <span className="font-bold text-white light:text-slate-900">
          🔔 {snap.round}/{snap.rounds}판
          {isLastLap(snap) && <span className="ml-1.5 rounded-full bg-rose-500/25 px-2 py-0.5 text-[10px] text-rose-200 light:text-rose-700">막바지 ×{LAST_LAP_K}</span>}
          {practice && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
        </span>
        <span className="flex min-w-0 items-center gap-1">
          🏠 집주인 <Tag seat={chaserSeat} names={names} me={mySeat} />
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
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
          <SuiteSoundHud suite={getDingSound} icon="🎷" label="골목 대장" preview="bell" />
        </span>
      </div>

      {/* 점수판 */}
      <div className={`flex flex-wrap gap-1.5 ${touch ? "[@media(max-height:480px)]:hidden" : ""}`}>
        {snap.players.map((p) => (
          <div key={p.seat} className={`flex min-w-0 flex-1 basis-24 items-center justify-between gap-1 rounded-xl border px-2 py-1.5 text-xs text-white light:text-slate-900 ${p.seat === mySeat ? "border-white/40 bg-white/10 light:border-slate-400 light:bg-slate-100" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"} ${chasing && p.status === "caught" ? "opacity-55" : ""}`}>
            <span className="flex min-w-0 items-center gap-1">
              <span aria-hidden>{p.seat === chaserSeat ? place.ownerEmoji : chasing || phase === "result" ? (p.status === "caught" ? "🙌" : p.status === "safe" ? "🫣" : "🏃") : ""}</span>
              <Tag seat={p.seat} names={names} me={mySeat} />
              {p.away && <span className="text-[10px] opacity-70">🤖대신</span>}
            </span>
            <b className="tabular-nums">{p.score}</b>
          </div>
        ))}
      </div>

      <div
        data-table-3d={use3d ? "" : undefined}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative w-full touch-none overflow-hidden rounded-2xl border border-white/10 bg-[#3d2f4a] select-none light:border-slate-200 ${touch ? "h-[72svh] min-h-[300px] [@media(max-height:480px)]:h-[calc(100svh-4.5rem)]" : "aspect-[16/10] max-h-[78vh]"}`}
      >
        <div className="absolute inset-0 transition-[filter] duration-500" style={{ filter: phase === "reveal" ? "grayscale(0.75) brightness(0.55)" : phase === "pick" ? "blur(3px) brightness(0.5)" : "none" }}>
          {use3d ? <Scene key={quality} shared={shared} names={names} mySeat={mySeat} seatCount={snap.seatCount} place={snap.place} chaser={chaserSeat} dogs={snap.dogs.length} quality={quality} onFps={onFps} /> : <Stage2D shared={shared} />}
        </div>

        {/* 쫓길수록 붉어지는 가장자리 · 전력질주 속도선 */}
        {running && !iChase && <div aria-hidden className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-150" style={{ opacity: heat * 0.9, background: "radial-gradient(ellipse at 50% 50%, transparent 48%, rgba(225,29,72,.95) 118%)" }} />}
        {running && (heat > 0.35 || local.body.sprint) && <div aria-hidden className="dd-lines pointer-events-none absolute inset-[-12%] z-10" />}

        {use3d && (
          <div className="pointer-events-none absolute inset-0 z-10">
            {snap.players.map((p) => (
              <div
                key={p.seat}
                ref={(n) => {
                  shared.current.labels[p.seat] = n;
                }}
                className={`absolute top-0 left-0 flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white ${p.seat === chaserSeat ? "bg-rose-600/90 text-xs" : "bg-slate-900/75"}`}
                style={{ display: "none" }}
              >
                <span aria-hidden className="text-amber-300" style={{ display: "none" }}>
                  ➤
                </span>
                {p.seat === chaserSeat ? (
                  <span>
                    {place.ownerEmoji} {p.seat === mySeat ? "나" : "!!"}
                  </span>
                ) : (
                  <span>
                    <span style={{ color: SEAT_COLORS[p.seat] }}>{SEAT_SYMBOLS[p.seat]}</span> {p.seat === mySeat ? "나" : short(names[p.seat], p.seat).slice(0, 9)}
                  </span>
                )}
              </div>
            ))}
            {HIDE_INFO.map((h, i) => {
              const wait = me ? openFor(snap, me, i) - snap.t : 0;
              return (
                <div
                  key={h.name}
                  ref={(n) => {
                    shared.current.signs[i] = n;
                  }}
                  className={`absolute top-0 left-0 flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-black whitespace-nowrap ${wait <= 0 ? "border-white bg-emerald-400 text-slate-950" : "border-white/40 bg-slate-900/75 text-white"}`}
                  style={{ display: "none" }}
                >
                  <span aria-hidden style={{ display: "none" }}>
                    ➤
                  </span>
                  <span>
                    {h.emoji} {wait <= 0 ? `${h.name}${snap.seatCount > 3 ? ` ${hideCap(snap.seatCount - 1) - snap.hides[i].count}자리` : ""}` : `🔒 ${Math.ceil(wait / 1000)}`}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* 위: 상황판 */}
        {chasing && (
          <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex flex-wrap items-start justify-center gap-1.5">
            <div className={`rounded-xl px-3 py-0.5 font-mono text-xl font-black text-white tabular-nums ${left <= 10_000 ? "animate-pulse bg-rose-600" : "bg-slate-900/80"}`}>⏱ {Math.ceil(left / 1000)}</div>
            {!iChase && me && (
              <div className="rounded-xl bg-slate-900/80 px-2.5 py-1 text-sm font-black text-amber-300 tabular-nums">
                😤 {Math.round(me.nerve)}
                {mult !== 1 && <span className="ml-1 text-[11px] text-white/75">×{mult.toFixed(2).replace(/0$/, "")}</span>}
              </div>
            )}
            {running && !iChase && hud.danger < 30 && (
              <div className={`rounded-xl px-2.5 py-1 text-sm font-black text-white tabular-nums ${heat > 0.4 ? "bg-rose-600" : "bg-slate-900/80"}`}>
                {place.ownerEmoji} {hud.danger.toFixed(0)}m
              </div>
            )}
          </div>
        )}

        {me && chasing && me.aug.length > 0 && (
          <div className="pointer-events-none absolute top-14 left-2 z-20 flex flex-col gap-1">
            {me.aug.map((a) => (
              <span key={a} className={`w-fit rounded-full bg-slate-900/80 px-2 py-0.5 text-[11px] font-bold text-white ${a === "lucky" && !me.lucky ? "line-through opacity-60" : ""}`}>
                {AUG_INFO[a].emoji} {AUG_INFO[a].name}
              </span>
            ))}
          </div>
        )}

        {phase === "pick" && <PickPanel snap={snap} names={names} mySeat={mySeat} myVote={hud.vote} left={left} onVote={vote} touch={touch} />}

        {phase === "picked" && (
          <div className="pointer-events-none absolute inset-x-0 top-[16%] z-20 flex flex-col items-center px-3 text-center text-white">
            <span className="animate-[dd-pop_0.4s_ease-out] rounded-3xl bg-slate-900/85 px-6 py-3 shadow-2xl">
              <span className="block text-3xl font-black">
                {place.emoji} {place.name}
              </span>
              <span className="mt-1 block text-sm font-bold break-keep text-amber-200">
                {place.ownerEmoji} {place.owner} · 점수 ×{mult.toFixed(2).replace(/\.?0+$/, "")}
              </span>
              <span className="block text-xs break-keep text-white/80">{place.desc}</span>
            </span>
          </div>
        )}

        {phase === "ring" && iChase && (
          <>
            <div aria-hidden className="dd-scan pointer-events-none absolute inset-0 z-10" />
            <div className="pointer-events-none absolute top-2 left-3 z-20 flex items-center gap-2 text-xs font-black text-emerald-200">
              <span className="animate-pulse text-rose-400">●</span> 인터폰
            </div>
            <div className="absolute inset-x-0 bottom-3 z-30 flex flex-col items-center gap-2 px-3">
              <div className="flex flex-wrap justify-center gap-1.5">
                {snap.players
                  .filter((p) => p.seat !== chaserSeat)
                  .map((p) => (
                    <span key={p.seat} className="flex max-w-36 items-center gap-1 rounded-full bg-slate-900/80 px-2 py-0.5 text-[11px] text-white">
                      <Tag seat={p.seat} names={names} me={mySeat} />
                      <b className="text-amber-300 tabular-nums">😤{Math.round(p.nerve)}</b>
                    </span>
                  ))}
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={snap.rangAt === 0 || snap.t < snap.rangAt + DOOR_MIN_MS || tell} onClick={() => press("act")} className="min-h-14 rounded-2xl border-2 border-white bg-rose-600 px-6 text-lg font-black text-white shadow-xl active:scale-95 disabled:opacity-45">
                  🚪 문 벌컥!
                </button>
                <button type="button" disabled={snap.rangAt === 0 || snap.t < snap.rangAt + DOOR_MIN_MS || tell || snap.fakes <= 0} onClick={() => press("second")} className="min-h-14 rounded-2xl border-2 border-white/70 bg-slate-800 px-4 text-sm font-black text-white shadow-xl active:scale-95 disabled:opacity-45">
                  💡 겁주기 {snap.fakes}/{FAKES}
                </button>
              </div>
              <span className="rounded-full bg-slate-900/80 px-3 py-1 text-center text-[11px] font-bold break-keep text-white">
                {snap.rangAt === 0 ? "🔔 벨이 울리기를 기다려요…" : tell ? "문고리를 잡았다…!" : `늦게 열수록 뺏을 점수가 커져요 · ${Math.max(0, Math.ceil((snap.rangAt + DOOR_MAX_MS - snap.t) / 1000))}초 뒤엔 저절로 열려요${touch ? "" : " · Space / Q"}`}
              </span>
            </div>
          </>
        )}

        {phase === "ring" && !iChase && me && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-col items-center gap-1.5 px-3">
              <div className={`rounded-2xl px-4 py-1 text-center text-white shadow-lg ${tell ? "animate-[dd-shake_0.12s_linear_infinite] bg-rose-600" : "bg-slate-900/80"}`}>
                <span className="block text-2xl font-black text-amber-300 tabular-nums">😤 {Math.round(me.nerve)}</span>
                <span className="block text-xs font-bold break-keep">
                  {tell ? "문이 덜컹!! 진짜일까?" : snap.rangAt === 0 ? `살금살금… 문 앞에서 🔔 벨을 눌러요 (${Math.max(0, Math.ceil((snap.phaseStart + BELL_AUTO_MS - snap.t) / 1000))})` : per > 0 ? `버티는 중 +${per.toFixed(0)}/초${near < 8 ? " · 문에 가까울수록 많이" : ""}` : "너무 멀어요 — 점수가 안 쌓여요"}
                </span>
              </div>
            </div>
            {!touch && <Hint>WASD 움직이기 · Space 벨 누르기 (가까이서 또 누르면 +4)</Hint>}
          </>
        )}

        {phase === "shout" && (
          <div className="pointer-events-none absolute inset-x-0 top-[9%] z-20 flex justify-center px-4">
            <span className="max-w-[92%] animate-[dd-slam_0.45s_ease-out] rounded-3xl border-4 border-slate-900 bg-white px-5 py-2 text-center text-2xl font-black break-keep text-rose-600 shadow-2xl sm:text-4xl">{place.shout}</span>
          </div>
        )}

        {phase === "reveal" && <RevealPanel snap={snap} names={names} mySeat={mySeat} left={left} onReady={() => press("act")} />}

        <div className="pointer-events-none absolute inset-x-0 top-[40%] z-20 h-0">
          {(phase === "ring" || phase === "chase") && pops.map((p) => (
            <div key={p.id} className={`absolute -translate-x-1/2 animate-[dd-rise_0.95s_ease-out_forwards] text-xl font-black whitespace-nowrap ${p.bad ? "text-rose-600" : "text-slate-900"}`} style={{ left: `${p.x}%`, WebkitTextStroke: "5px #fff", paintOrder: "stroke fill" }}>
              {p.text}
            </div>
          ))}
        </div>

        {(phase === "ring" || phase === "shout" || phase === "chase") && (
          <div className="pointer-events-none absolute inset-x-0 top-[19%] z-20 flex flex-col items-center gap-1.5 px-3">
            {banners.map((b) => (
              <div key={b.id} className={`animate-[dd-pop_0.3s_ease-out] rounded-2xl px-4 py-1 text-center shadow-lg ${b.tone === "go" ? "bg-amber-300 text-slate-900" : b.tone === "bad" ? "bg-rose-600 text-white" : b.tone === "good" ? "bg-emerald-400 text-slate-950" : "bg-slate-900/85 text-white"}`}>
                <div className={b.tone === "go" ? "text-4xl font-black" : "text-base font-black"}>{b.text}</div>
                {b.sub && <div className="text-[11px] font-semibold break-keep opacity-90">{b.sub}</div>}
              </div>
            ))}
          </div>
        )}

        {/* 아래: 힘 · 덮치기 */}
        {running && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 mx-auto flex w-[min(38%,17rem)] min-w-32 flex-col items-center gap-1">
            {(slowed || stunned) && <span className="rounded-full bg-rose-600 px-3 py-0.5 text-[11px] font-black text-white">{stunned ? "💫 꽈당!" : "🐌 느려졌어요"}</span>}
            {hud.bin && !touch && <span className="rounded-full bg-lime-300 px-3 py-0.5 text-xs font-black text-slate-900">🗑️ Space — 쓰레기통 차기!</span>}
            {iChase ? (
              <Meter label={hud.cd > 0 ? `🤲 덮치기 ${hud.cd.toFixed(1)}` : "🤲 덮치기 준비!"} k={1 - Math.min(1, hud.cd / ((LUNGE.cd * (has(me, "tackle") ? 0.5 : 1)) / 1000))} color={hud.cd > 0 ? "#a78bfa" : "#facc15"} />
            ) : (
              <Meter label={hud.tired ? "헉헉… 잠깐 쉬어요" : "💨 전력질주"} k={hud.stam / 100} color={hud.tired ? "#f43f5e" : "#38bdf8"} />
            )}
            {!touch && left > 33_000 && <span className="rounded-full bg-slate-900/80 px-3 py-0.5 text-[11px] font-bold whitespace-nowrap text-white">{iChase ? "WASD 쫓기 · Space 덮치기" : "WASD 달리기 · Shift 전력질주 · Space 쓰레기통"}</span>}
          </div>
        )}
        {chasing && me && me.status !== "run" && <Hint>{me.status === "caught" ? "🙌 벌서는 중 — 남은 친구를 지켜봐요" : "🫣 숨었어요 — 남은 친구를 지켜봐요"}</Hint>}

        {/* 손가락 조작 */}
        {showStick && (
          <>
            <div aria-hidden className={`pointer-events-none absolute z-20 h-28 w-28 rounded-full border-2 border-white/60 bg-slate-900/25 ${stick ? "" : "opacity-60"}`} style={stick ? { left: stick.x0 - 56, top: stick.y0 - 56 } : { left: 14, bottom: 14 }}>
              <div className="absolute top-1/2 left-1/2 flex h-12 w-12 items-center justify-center rounded-full border border-white/80 bg-white/75 text-xl shadow" style={{ transform: `translate(-50%, -50%) translate(${stick?.dx ?? 0}px, ${stick?.dy ?? 0}px)` }}>
                🏃
              </div>
            </div>
            {phase === "ring" && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  press("act");
                }}
                className={`${bigBtn} right-4 bottom-5 h-24 w-24 ${hud.bell ? "animate-pulse border-white bg-rose-500" : "border-white/50 bg-slate-900/60"}`}
              >
                <span className="text-4xl leading-none">🔔</span>
                <span className="text-xs font-black">딩동!</span>
              </button>
            )}
            {running && iChase && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  press("act");
                }}
                className={`${bigBtn} right-4 bottom-5 h-24 w-24 ${hud.cd > 0 ? "border-white/50 bg-slate-900/60" : "border-white bg-rose-500"}`}
              >
                <span className="text-4xl leading-none">🤲</span>
                <span className="text-xs font-black">{hud.cd > 0 ? hud.cd.toFixed(1) : "덮치기"}</span>
              </button>
            )}
            {running && !iChase && (
              <>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    dash.current = true;
                  }}
                  onPointerUp={() => (dash.current = false)}
                  onPointerCancel={() => (dash.current = false)}
                  onLostPointerCapture={() => (dash.current = false)}
                  className={`${bigBtn} right-4 bottom-5 h-24 w-24 ${hud.tired ? "border-white/50 bg-slate-900/60" : "border-white bg-sky-500"}`}
                >
                  <span className="text-4xl leading-none">💨</span>
                  <span className="text-xs font-black">{hud.tired ? "헉헉" : "꾹! 질주"}</span>
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    press("act");
                  }}
                  className={`${bigBtn} right-[7.4rem] bottom-4 h-16 w-16 ${hud.bin ? "animate-pulse border-white bg-lime-400 text-slate-900" : "border-white/40 bg-slate-900/50 opacity-70"}`}
                >
                  <span className="text-2xl leading-none">🗑️</span>
                  <span className="text-[10px] font-black">차기</span>
                </button>
              </>
            )}
          </>
        )}

        {count > 0 && chasing && (
          <span key={count} className="pointer-events-none absolute inset-x-0 top-[28%] z-20 animate-[dd-pop_0.4s_ease-out] text-center text-6xl font-black text-rose-600" style={{ WebkitTextStroke: "8px #fff", paintOrder: "stroke fill" }}>
            {count}
          </span>
        )}

        {phase === "result" && <ResultPanel snap={snap} names={names} mySeat={mySeat} />}
        {phase === "gameOver" && <FinalPanel snap={snap} names={names} mySeat={mySeat} />}
        {notice && <div className="absolute inset-x-0 bottom-[38%] z-40 mx-auto w-fit rounded-full bg-amber-500/95 px-3 py-1 text-xs font-bold text-slate-900">{notice}</div>}
      </div>

      {(ended || phase === "gameOver") && (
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
        @keyframes dd-pop { 0% { transform: scale(0.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes dd-slam { 0% { transform: scale(2.6) rotate(-7deg); opacity: 0 } 55% { transform: scale(0.94) rotate(-3deg); opacity: 1 } 100% { transform: scale(1) rotate(-3deg) } }
        @keyframes dd-rise { 0% { transform: translateY(0) scale(0.7); opacity: 0 } 20% { transform: translateY(-8px) scale(1.1); opacity: 1 } 100% { transform: translateY(-46px) scale(1); opacity: 0 } }
        @keyframes dd-shake { 0%, 100% { transform: translateX(-3px) } 50% { transform: translateX(3px) } }
        @keyframes dd-flip { 0% { transform: rotateY(90deg) scale(0.9); opacity: 0 } 100% { transform: rotateY(0) scale(1); opacity: 1 } }
        @keyframes dd-zoom { 0% { opacity: 0.55; transform: scale(1) } 100% { opacity: 0; transform: scale(1.18) } }
        .dd-lines { background: repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,.75) 0deg .5deg, transparent .5deg 7deg); -webkit-mask: radial-gradient(ellipse at center, transparent 56%, #000 82%); mask: radial-gradient(ellipse at center, transparent 56%, #000 82%); animation: dd-zoom .34s linear infinite; }
        .dd-scan { background: repeating-linear-gradient(0deg, rgba(0,20,10,.24) 0 2px, transparent 2px 5px), radial-gradient(ellipse at center, rgba(70,255,170,.08) 45%, rgba(0,10,5,.82) 105%); }
        @media (prefers-reduced-motion: reduce) { .dd-lines { display: none } }
      `}</style>
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 mx-auto w-fit max-w-[92%] rounded-full bg-slate-900/80 px-3 py-1 text-center text-[11px] font-bold break-keep text-white">{children}</div>;
}

function Meter({ label, k, color }: { label: string; k: number; color: string }) {
  return (
    <div className="relative h-6 w-full overflow-hidden rounded-full border-2 border-white bg-slate-900/70">
      <div className="h-full" style={{ width: `${Math.max(0, Math.min(1, k)) * 100}%`, background: color }} />
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-black text-white [text-shadow:0_1px_2px_#000,0_0_3px_#000]">{label}</span>
    </div>
  );
}

/** 장소 고르기 */
function PickPanel({ snap, names, mySeat, myVote, left, onVote, touch }: { snap: Snap; names: Record<number, string>; mySeat: number; myVote: number; left: number; onVote: (id: number) => void; touch: boolean }) {
  const iChase = snap.chaser === mySeat;
  const solo = snap.seatCount === 2;
  return (
    <div className="absolute inset-0 z-30 flex touch-pan-y flex-col items-center gap-2 overflow-y-auto p-3 text-white">
      <p className="mt-auto text-center text-lg font-black break-keep sm:text-2xl">{iChase ? "🏠 이번 판 집주인은 나!" : "🔔 어느 집 벨을 누를까?"}</p>
      <p className="-mt-1 text-center text-xs font-semibold break-keep text-white/80">
        {iChase ? "벨튀단이 고른 집의 주인이 되어 쫓아가요" : `${solo ? "고른 집" : "표를 가장 많이 받은 집"} 주인이 진짜로 쫓아와요`} · {Math.ceil(left / 1000)}초
      </p>
      <div className="mb-auto grid w-full max-w-2xl grid-cols-2 gap-2 sm:grid-cols-4">
        {PLACES.map((q) => {
          const locked = !canPick(snap, q.id);
          const voters = snap.players.filter((p) => p.seat !== snap.chaser && (p.seat === mySeat ? myVote : p.vote) === q.id);
          const mine = !iChase && myVote === q.id;
          return (
            <button
              key={q.id}
              type="button"
              disabled={locked || iChase}
              aria-pressed={mine}
              onClick={() => onVote(q.id)}
              className={`flex flex-col items-center gap-0.5 rounded-2xl border-2 p-2 text-center transition active:scale-95 ${mine ? "border-amber-300 bg-amber-400/25" : "border-white/25 bg-slate-900/80"} ${locked ? "opacity-40" : iChase ? "" : "hover:border-amber-200"}`}
            >
              <span className="text-3xl leading-none">
                {q.emoji}
                {q.ownerEmoji}
              </span>
              <b className="text-sm">
                {!touch && <span className="mr-1 text-[10px] text-white/60">{q.id + 1}</span>}
                {q.name}
              </b>
              <span className="text-lg font-black text-amber-300">×{q.mult}</span>
              <span className="text-[11px] leading-tight break-keep text-white/80">{locked ? "🚨 방금 다녀와서 경계 중" : q.desc}</span>
              <span className="flex min-h-5 flex-wrap justify-center gap-1 text-sm" aria-label={`표 ${voters.length}개`}>
                {voters.map((p) => (
                  <span key={p.seat} title={short(names[p.seat], p.seat)} style={{ color: SEAT_COLORS[p.seat] }}>
                    {SEAT_SYMBOLS[p.seat]}
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AugCard({ aug, big, delay }: { aug: Aug; big?: boolean; delay: number }) {
  const i = AUG_INFO[aug];
  return (
    <div className={`flex animate-[dd-flip_0.4s_ease-out_both] items-center gap-2 rounded-xl border-2 text-left ${big ? "border-amber-300 bg-amber-400/20 px-3 py-1.5" : "border-white/20 bg-slate-900/85 px-2 py-1"}`} style={{ animationDelay: `${delay}ms` }}>
      <span className={big ? "text-3xl leading-none sm:text-4xl" : "text-2xl leading-none"}>{i.emoji}</span>
      <span className="min-w-0">
        <b className={`block ${big ? "text-base" : "text-xs"}`}>{i.name}</b>
        <span className={`block leading-tight break-keep text-white/85 ${big ? "text-xs" : "text-[10px]"}`}>{i.desc}</span>
      </span>
    </div>
  );
}

/** 멈춘 화면 위에 양쪽 증강을 펼친다. 모두 확인하면 바로 시작한다 */
function RevealPanel({ snap, names, mySeat, left, onReady }: { snap: Snap; names: Record<number, string>; mySeat: number; left: number; onReady: () => void }) {
  const c = snap.players[snap.chaser];
  const rs = snap.players.filter((p) => p.seat !== snap.chaser);
  const place = placeOf(snap);
  const me = snap.players[mySeat];
  const people = snap.players.filter((p) => !p.bot);
  const ready = people.filter((p) => p.ready).length;
  const total = snap.options.reveal * 1000;
  return (
    <div className="absolute inset-0 z-30 flex touch-pan-y flex-col items-center gap-2 overflow-y-auto p-2 text-white sm:p-4">
      <p className="mt-auto text-center text-base font-black sm:text-xl">⏸️ 잠깐! 랜덤 증강 공개</p>
      <div className="grid w-full max-w-3xl grid-cols-1 gap-2 sm:grid-cols-2">
        <section className="rounded-2xl border border-sky-300/60 bg-sky-950/70 p-2">
          <h3 className="mb-1 text-xs font-black text-sky-200">🏃 도망치는 사람</h3>
          <div className={`grid gap-1 ${rs.length > 2 ? "grid-cols-2" : "grid-cols-1"}`}>
            {rs.map((p, i) => (
              <div key={p.seat} className={`min-w-0 ${rs.length > 2 && p.seat === mySeat ? "order-first col-span-2" : ""}`}>
                <span className="flex text-[11px]">
                  <Tag seat={p.seat} names={names} me={mySeat} />
                </span>
                {p.aug.map((a) => (
                  <AugCard key={a} aug={a} big={p.seat === mySeat} delay={300 + i * 110} />
                ))}
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-2xl border border-rose-300/60 bg-rose-950/70 p-2">
          <h3 className="mb-1 flex items-center gap-1 text-xs font-black text-rose-200">
            {place.ownerEmoji} 쫓는 사람 — <Tag seat={c.seat} names={names} me={mySeat} />
          </h3>
          <div className="grid gap-1">
            {c.aug.map((a, i) => (
              <AugCard key={a} aug={a} big={c.seat === mySeat} delay={520 + i * 130} />
            ))}
            {place.dog && <AugCard aug="dog" delay={420} />}
          </div>
        </section>
      </div>
      <div className="sticky bottom-0 mb-auto flex w-full max-w-xs shrink-0 flex-col items-center gap-1.5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
          <div className="h-full bg-amber-300" style={{ width: `${(left / total) * 100}%` }} />
        </div>
        <button type="button" disabled={!me || me.ready || me.bot} onClick={onReady} className="min-h-11 w-full rounded-xl bg-amber-300 px-4 text-sm font-black text-slate-900 active:scale-95 disabled:opacity-60">
          {me?.ready ? `기다리는 중… ${ready}/${people.length}` : `👌 확인했어요 (${Math.ceil(left / 1000)})`}
        </button>
      </div>
    </div>
  );
}

function ResultPanel({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const list = [...snap.players].sort((a, b) => b.gain - a.gain || a.seat - b.seat);
  const out = snap.players.filter((p) => p.status === "caught").length;
  const all = snap.seatCount - 1;
  return (
    <div className="absolute inset-x-3 top-3 z-30 mx-auto max-w-md rounded-2xl border border-white/20 bg-slate-950/85 p-3 text-white shadow-2xl">
      <p className="text-center text-lg font-black break-keep">{out === 0 ? "🏃 모두 도망쳤다!" : out === all ? (all === 1 ? "🙌 딱 걸렸다!" : "🧹 한 명도 못 도망쳤다!") : `🙌 ${out}명 잡히고 ${all - out}명 도망!`}</p>
      <ul className="mt-1.5 flex flex-col gap-1 text-sm">
        {list.map((p) => (
          <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-0.5 ${p.seat === mySeat ? "bg-white/15" : ""}`}>
            <span className="flex min-w-0 items-center gap-1.5">
              <span aria-hidden>{p.seat === snap.chaser ? placeOf(snap).ownerEmoji : p.status === "caught" ? "🙌" : p.status === "safe" ? HIDE_INFO[p.hide]?.emoji : "⏱"}</span>
              <Tag seat={p.seat} names={names} me={mySeat} />
              <span className="truncate text-[11px] text-white/65">{p.seat === snap.chaser ? (out ? `${out}명 검거` : "허탕") : p.status === "caught" ? "잡힘" : p.status === "safe" ? "숨기 성공" : "끝까지 버팀"}</span>
            </span>
            <span className="whitespace-nowrap tabular-nums">
              <b className={p.gain > 0 ? "text-amber-300" : "text-white/50"}>+{p.gain}</b> <span className="text-xs text-white/60">({p.score})</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FinalPanel({ snap, names, mySeat }: { snap: Snap; names: Record<number, string>; mySeat: number }) {
  const list = [...snap.players].sort((a, b) => b.score - a.score || a.seat - b.seat);
  const ranks = snap.ranks ?? snap.players.map(() => 1);
  const best = (f: (p: (typeof snap.players)[number]) => number) => {
    const max = Math.max(...snap.players.map(f));
    return { max, seats: max > 0 ? snap.players.filter((p) => f(p) === max).map((p) => p.seat) : [] };
  };
  const awards = [
    { t: "😤 간 큰 상", v: "점까지 버팀", ...best((p) => p.stats.maxNerve) },
    { t: "🔔 벨 연타왕", v: "번", ...best((p) => p.stats.bells) },
    { t: "🖐️ 검거왕", v: "명", ...best((p) => p.stats.catches) },
    { t: "🫣 도망의 달인", v: "번", ...best((p) => p.stats.escapes + p.stats.survives) },
    { t: "🍌 꽈당 제조기", v: "번", ...best((p) => p.stats.trips) },
  ].filter((a) => a.seats.length > 0 && a.seats.length < Math.max(2, snap.seatCount));
  const winners = list.filter((p) => ranks[p.seat] === 1);
  return (
    <div className="absolute inset-x-3 top-[4%] z-30 mx-auto max-h-[92%] max-w-lg overflow-y-auto rounded-2xl border border-white/20 bg-slate-950/90 p-4 text-white shadow-2xl">
      <p className="text-center text-2xl font-black break-keep">{ranks[mySeat] === 1 ? (winners.length > 1 ? "🤝 공동 1등!" : "🏆 내가 골목대장!") : `🏆 골목대장은 ${short(names[winners[0]?.seat], winners[0]?.seat ?? 0)}`}</p>
      <ol className="mt-2 flex flex-col gap-1 text-sm">
        {list.map((p) => (
          <li key={p.seat} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${p.seat === mySeat ? "bg-white/15" : "bg-white/[0.04]"}`}>
            <span className="flex min-w-0 items-center gap-2">
              <b className="w-7">{["🥇", "🥈", "🥉"][ranks[p.seat] - 1] ?? `${ranks[p.seat]}위`}</b>
              <Tag seat={p.seat} names={names} me={mySeat} />
            </span>
            <span className="whitespace-nowrap text-xs text-white/70 tabular-nums">
              🏃{p.stats.escapes + p.stats.survives} · 🙌{p.stats.outs} · 🖐️{p.stats.catches} <b className="ml-1 text-base text-amber-300">{p.score}</b>
            </span>
          </li>
        ))}
      </ol>
      {awards.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
          {awards.map((a) => (
            <div key={a.t} className="min-w-0 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5">
              <b>{a.t}</b>{" "}
              <span className="text-white/65">
                {a.max}
                {a.v}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {a.seats.map((s) => (
                  <Tag key={s} seat={s} names={names} me={mySeat} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-center text-[11px] text-white/60">🏃 도망친 판 · 🙌 잡힌 판 · 🖐️ 집주인일 때 잡은 사람</p>
    </div>
  );
}
