"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { impact } from "@/games/shared/impact";
import { ARRIVE_MS, GRAZE_PER_STAR, GUST_CD_MS, ghostSeatOf, MAX_STARS, PACE, SEAT_COLORS, SEAT_SYMBOLS, powerOf, tierOf } from "./data";
import type { Snap, SnapBuffer } from "./net";
import { canBubble, canGust, canSend, targetOf, type GameEvent, type PlayerInput, type PlayerState } from "./sim";
import { getBulletParcelSound } from "./bulletParcelSound";
import Field, { type FieldReport, type LocalControls, type SelfState } from "./Field";
import RulebookModal from "./RulebookModal";

/**
 * 탄막 택배 게임 화면 (룰북 §2·§9~§11): 내 마당(크게) + 상대 마당 카드(눌러서 표적) +
 * ⭐·체력·스침 게이지 + 📦 발송·🫧 뽁뽁이 버튼 + 배너 + 결과. 방장이든 손님이든 같은 버퍼를 그린다.
 */

export interface BulletParcelBoardProps {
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

type Banner = { id: number; text: string; sub?: string; tone: "info" | "warn" | "good" | "bad" };

const KEYS = {
  up: ["KeyW", "ArrowUp"],
  down: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  focus: ["ShiftLeft", "ShiftRight"],
  send: ["Space", "KeyJ"],
  bubble: ["KeyX", "KeyK"],
  target: ["KeyE", "Tab"],
};

function Hearts({ hp, max, size = 10 }: { hp: number; max: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`체력 ${hp}/${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <svg key={i} viewBox="0 0 10 9" width={size} height={size * 0.9} aria-hidden="true">
          <path d="M5 8.5 L0.8 4.3 A2.3 2.3 0 0 1 5 1.6 A2.3 2.3 0 0 1 9.2 4.3 Z" fill={i < hp ? "#ff5d7a" : "none"} stroke={i < hp ? "#ffd0da" : "rgba(255,255,255,.35)"} strokeWidth="0.9" />
        </svg>
      ))}
    </span>
  );
}

function Stars({ n, size = "text-sm" }: { n: number; size?: string }) {
  return (
    <span className={`inline-flex ${size} leading-none`} aria-label={`별 ${n}/${MAX_STARS}`}>
      {Array.from({ length: MAX_STARS }, (_, i) => (
        <span key={i} className={i < n ? "" : "opacity-20 grayscale"}>
          ⭐
        </span>
      ))}
    </span>
  );
}

export default function BulletParcelBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, notice }: BulletParcelBoardProps) {
  const sound = getBulletParcelSound;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const selfRef = useRef<SelfState | null>(null);
  const controls = useRef<LocalControls>({ mx: 0, my: 0, focus: false, dragX: 0, dragY: 0 });
  const minis = useRef(new Map<number, HTMLCanvasElement>());
  const inputRef = useRef<PlayerInput>({ x: -1, y: -1, focus: false, hits: 0, hf: -1, grazes: 0, picks: [], send: 0, bubble: 0, gust: 0, target: -1 });
  const lastSent = useRef(0);
  const lastKey = useRef("");
  const [banners, setBanners] = useState<Banner[]>([]);
  const bannerSeq = useRef(0);
  const [rulebook, setRulebook] = useState(false);
  const [touch, setTouch] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [clock, setClock] = useState(0);
  const [watch, setWatch] = useState<number | null>(null);
  /** 이번 판 첫 ⭐를 주운 직후 발송 버튼 강조 (온보딩) */
  const [starPulse, setStarPulse] = useState(false);
  const onInputRef = useRef(onInput);
  useEffect(() => {
    onInputRef.current = onInput;
  }, [onInput]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    setReduceMotion(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  // HUD 시계 (4번/초)
  useEffect(() => {
    const id = window.setInterval(() => setClock(buf.simNow(performance.now())), 250);
    return () => window.clearInterval(id);
  }, [buf]);

  const me = snap.players[mySeat];
  const alive = snap.players.filter((p) => p.alive);
  const t = clock || snap.t;
  const bgmLevel = snap.phase === "play" && (snap.rush || (snap.seatCount > 2 && alive.length === 2)) ? 1 : 0;
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", bgmLevel);

  const send = useCallback((force = false) => {
    const inp = inputRef.current;
    const key = JSON.stringify(inp);
    const now = performance.now();
    if (!force && (key === lastKey.current || now - lastSent.current < 50)) return;
    lastKey.current = key;
    lastSent.current = now;
    onInputRef.current({ ...inp, picks: [...inp.picks] });
  }, []);

  const showBanner = useCallback((text: string, tone: Banner["tone"], sub?: string, ms = 1800) => {
    const id = ++bannerSeq.current;
    setBanners((b) => [...b.slice(-2), { id, text, tone, sub }]);
    window.setTimeout(() => setBanners((b) => b.filter((x) => x.id !== id)), ms);
  }, []);

  /* ── 이벤트 → 소리·배너 ── */
  const namesRef = useRef(names);
  useEffect(() => {
    namesRef.current = names;
  }, [names]);
  useEffect(() => {
    const s = sound();
    const nm = (seat: number) => namesRef.current[seat] ?? `${seat + 1}번`;
    for (const e of fresh.events) {
      switch (e.k) {
        case "go":
          s.play("go");
          showBanner("배송 시작!", "info", "⭐ 줍고 📦 발송 · 탄은 동그라미(기본)·네모(택배)", 1600);
          break;
        case "level":
          s.play("level");
          showBanner(`📦 물량 Lv.${e.n + 1}`, "info", "기본 탄막이 늘어나요", 1300);
          break;
        case "rush":
          s.play("rush");
          showBanner("🚨 택배 폭주!", "warn", "기본 탄막이 빨라지고 잦아져요", 2400);
          break;
        case "send":
          if (e.s === mySeat) {
            s.play(e.weight >= 7 ? "container" : "send");
            showBanner(`${tierOf(e.weight).emoji} ${tierOf(e.weight).name} 발송!`, "good", `→ ${nm(e.to)} · 공격력 ${e.weight}`, 1300);
          } else if (e.to === mySeat) {
            s.play("dingdong");
            showBanner(`🚚 ${nm(e.s)} → 나: ${tierOf(e.weight).name}`, "warn", `${(ARRIVE_MS / 1000).toFixed(1)}초 안에 ⭐ 발송하면 반송(상쇄)!`, 1700);
          }
          break;
        case "offset":
          if (e.s === mySeat) {
            s.play("offset");
            showBanner(`↩️ 반송! −${e.n}`, "good", "오던 택배를 지웠어요", 1300);
          }
          break;
        case "arrive":
          if (e.s === mySeat) s.play("arrive");
          break;
        case "hit": {
          if (e.s !== mySeat) s.play("otherHit");
          const g = ghostSeatOf(e.from);
          if (g >= 0 && e.s === mySeat) showBanner(`👻 ${nm(g)}의 돌풍에 맞았어요`, "bad", "보라 고리 = 유령 돌풍 탄", 1300);
          else if (g >= 0 && g === mySeat) showBanner(`👻 돌풍 적중! ${nm(e.s)}`, "good", undefined, 1100);
          break;
        }
        case "out":
          if (e.s === mySeat) {
            s.play("myOut");
            showBanner("💥 탈락!", "bad", `${e.rank}등 · 다른 마당을 눌러 관전할 수 있어요`, 2600);
          } else if (e.by === mySeat) {
            s.play("ko");
            showBanner(`💥 KO! ${nm(e.s)}`, "good", "내 택배로 탈락시켰어요", 1800);
          } else {
            s.play("out");
            showBanner(`${nm(e.s)} 탈락`, "info", `${e.rank}등`, 1300);
          }
          break;
        case "pick":
          if (e.s === mySeat) s.play("pick");
          break;
        case "grazeStar":
          if (e.s === mySeat) s.play("grazeStar");
          break;
        case "gust":
          s.play("gust");
          showBanner(e.s === mySeat ? "👻 유령 돌풍!" : `👻 ${nm(e.s)}의 유령 돌풍`, "info", "살아 있는 모두의 마당에 탄 비", 1200);
          break;
        case "bubble":
          if (e.s === mySeat) s.play("bubble");
          break;
        case "over":
          if (snap.seatCount === 1) s.play("defeat");
          else s.play(e.winner === mySeat ? "victory" : "defeat");
          break;
      }
    }
  }, [fresh, mySeat, sound, showBanner, snap.seatCount]);

  // 레이저 예고음 (내 마당에 새 레이저가 생기면)
  const laserSeen = useRef(new Set<number>());
  useEffect(() => {
    for (const v of snap.volleys) {
      if (v.seat !== mySeat || v.kind !== "laser" || laserSeen.current.has(v.id)) continue;
      laserSeen.current.add(v.id);
      if (me?.alive) sound().play("laserWarn");
    }
    if (laserSeen.current.size > 300) laserSeen.current = new Set(snap.volleys.map((v) => v.id));
  }, [snap.volleys, mySeat, me?.alive, sound]);

  // 카운트다운 소리
  const countRef = useRef(-1);
  useEffect(() => {
    if (snap.phase !== "intro") return;
    const n = Math.ceil((snap.phaseEnd - t) / 1000);
    if (n !== countRef.current && n > 0 && n <= 3) {
      countRef.current = n;
      sound().play("count");
    }
  }, [t, snap.phase, snap.phaseEnd, sound]);

  /* ── 첫 ⭐ 안내 (온보딩): 이번 판 처음 ⭐가 생기면 발송 버튼을 강조, 처음 3판은 설명 배너 ── */
  const firstStar = useRef<{ seed: number; done: boolean }>({ seed: -1, done: false });
  const myStars = me?.stars ?? 0;
  useEffect(() => {
    if (firstStar.current.seed !== snap.seed) firstStar.current = { seed: snap.seed, done: false };
    if (firstStar.current.done || myStars < 1 || snap.phase !== "play") return;
    firstStar.current.done = true;
    let games = 0;
    try {
      games = Number(window.localStorage.getItem("bullet-parcel:games")) || 0;
    } catch {
      /* 없음 */
    }
    if (games < 3) showBanner("⭐ 주웠어요!", "good", touch ? "노란 📦 발송 버튼 → 상대 마당에 탄막이 가요" : "Space(📦 발송) → 상대 마당에 탄막이 가요", 2800);
    setStarPulse(true);
    const id = window.setTimeout(() => setStarPulse(false), 3500);
    return () => window.clearTimeout(id);
  }, [myStars, snap.seed, snap.phase, showBanner, touch]);
  // 끝난 판 수 (첫 판 안내를 몇 판까지 보여 줄지)
  const countedSeed = useRef(-1);
  useEffect(() => {
    if (snap.phase !== "gameOver" || countedSeed.current === snap.seed) return;
    countedSeed.current = snap.seed;
    try {
      window.localStorage.setItem("bullet-parcel:games", String((Number(window.localStorage.getItem("bullet-parcel:games")) || 0) + 1));
    } catch {
      /* 저장 못 해도 됨 */
    }
  }, [snap.phase, snap.seed]);

  /* ── 보고 (Field → 방장) ── */
  const grazeSoundAt = useRef(0);
  const onReport = useCallback(
    (r: FieldReport) => {
      const inp = inputRef.current;
      inp.x = r.x;
      inp.y = r.y;
      inp.focus = controls.current.focus;
      if (r.hit) {
        inp.hits++;
        inp.hf = r.hf;
      }
      if (r.grazes) inp.grazes += r.grazes;
      inp.picks = r.picks;
      send(r.hit);
    },
    [send],
  );
  const onLocalHit = useCallback(() => {
    sound().play("hit");
    impact("thump", { hurt: true, power: 0.75, silent: true, shake: reduceMotion ? null : stageRef.current });
  }, [sound, reduceMotion]);
  const onGraze = useCallback(() => {
    const now = performance.now();
    if (now - grazeSoundAt.current > 90) {
      grazeSoundAt.current = now;
      sound().play("graze");
    }
  }, [sound]);

  /* ── 행동 ── */
  const pressSend = useCallback(() => {
    const latest = buf.latest();
    const server = latest?.players[mySeat];
    if (latest && server && !server.alive) {
      if (!canGust(server, { phase: latest.phase, t: buf.simNow(performance.now()) })) {
        sound().play("denied");
        return;
      }
      inputRef.current.gust++;
      send(true);
      return;
    }
    if (!latest || !server || !canSend(server, latest.phase)) {
      sound().play("denied");
      return;
    }
    inputRef.current.send++;
    send(true);
  }, [buf, mySeat, send, sound]);

  const pressBubble = useCallback(() => {
    const latest = buf.latest();
    const server = latest?.players[mySeat];
    if (!latest || !server || !canBubble(server, latest.phase)) {
      sound().play("denied");
      return;
    }
    const self = selfRef.current;
    if (self) {
      const now = buf.simNow(performance.now());
      self.bubbleAt = now;
      self.invulnUntil = Math.max(self.invulnUntil, now + 1200);
    }
    inputRef.current.bubble++;
    send(true);
  }, [buf, mySeat, send, sound]);

  const setTarget = useCallback(
    (seat: number) => {
      const cur = inputRef.current.target;
      inputRef.current.target = cur === seat ? -1 : seat;
      sound().play("target");
      send(true);
    },
    [send, sound],
  );

  const cycleTarget = useCallback(() => {
    const latest = buf.latest();
    if (!latest) return;
    const others = latest.players.filter((p) => p.alive && p.seat !== mySeat).map((p) => p.seat);
    if (!others.length) return;
    const cur = inputRef.current.target;
    const i = others.indexOf(cur);
    // 자동 → 첫 상대 → … → 마지막 상대 → 자동
    inputRef.current.target = i < 0 ? others[0] : i + 1 < others.length ? others[i + 1] : -1;
    sound().play("target");
    send(true);
  }, [buf, mySeat, send, sound]);

  /* ── 키보드 ── */
  useEffect(() => {
    if (ended) return;
    const held = new Set<string>();
    const update = () => {
      let mx = 0;
      let my = 0;
      if (KEYS.left.some((k) => held.has(k))) mx -= 1;
      if (KEYS.right.some((k) => held.has(k))) mx += 1;
      if (KEYS.up.some((k) => held.has(k))) my -= 1;
      if (KEYS.down.some((k) => held.has(k))) my += 1;
      const l = Math.hypot(mx, my) || 1;
      controls.current.mx = mx / l;
      controls.current.my = my / l;
      controls.current.focus = KEYS.focus.some((k) => held.has(k));
    };
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const all = Object.values(KEYS).flat();
    const down = (e: KeyboardEvent) => {
      if (isTyping(e) || !all.includes(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      held.add(e.code);
      if (KEYS.send.includes(e.code)) pressSend();
      else if (KEYS.bubble.includes(e.code)) pressBubble();
      else if (KEYS.target.includes(e.code)) cycleTarget();
      update();
    };
    const up = (e: KeyboardEvent) => {
      if (!held.delete(e.code)) return;
      update();
    };
    const blur = () => {
      held.clear();
      update();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [ended, pressSend, pressBubble, cycleTarget]);

  /* ── 터치·마우스 드래그 (마당 어디서나, 손가락이 움직인 만큼) ── */
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const pointers = useRef(new Set<number>());
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (snap.phase === "gameOver" || (e.target as HTMLElement).closest("button")) return;
    pointers.current.add(e.pointerId);
    controls.current.focus = pointers.current.size >= 2;
    if (!drag.current) {
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const k = (300 / rect.width) * (e.pointerType === "mouse" ? 1 : 1.3);
    controls.current.dragX += (e.clientX - d.x) * k;
    controls.current.dragY += (e.clientY - d.y) * k;
    d.x = e.clientX;
    d.y = e.clientY;
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    controls.current.focus = pointers.current.size >= 2;
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  /* ── 보기 ── */
  const others = snap.players.filter((p) => p.seat !== mySeat);
  const myTarget = me?.alive ? targetOf(snap, mySeat) : -1;
  const manual = !!me && me.target >= 0 && !!snap.players[me.target]?.alive;
  const watchSeat = watch !== null && snap.players[watch]?.alive ? watch : (alive.find((p) => p.seat !== mySeat)?.seat ?? mySeat);
  const viewSeat = me?.alive || snap.phase === "gameOver" ? mySeat : watchSeat;
  const sec = Math.max(0, Math.floor((t - snap.playStart) / 1000));
  const ranked = useMemo(() => [...snap.players].sort((a, b) => (snap.ranks?.[a.seat] ?? 99) - (snap.ranks?.[b.seat] ?? 99) || b.stats.starsSent - a.stats.starsSent), [snap.players, snap.ranks]);
  const myPower = me ? powerOf(me.stars) : 0;
  const sendReady = !!me && canSend(me, snap.phase);
  const bubbleReady = !!me && canBubble(me, snap.phase);
  const incomingToMe = snap.parcels.filter((q) => q.to === mySeat).reduce((a, q) => a + q.weight, 0);
  const solo = snap.seatCount === 1;
  const vp = snap.players[viewSeat];

  const renderOpp = (p: PlayerState) => {
    const isTarget = p.seat === myTarget;
    const col = SEAT_COLORS[p.seat];
    const incoming = snap.parcels.filter((q) => q.to === p.seat).length;
    return (
      <button
        key={p.seat}
        type="button"
        onClick={() => (me?.alive ? setTarget(p.seat) : setWatch(p.seat))}
        disabled={!p.alive && !!me?.alive}
        className={`relative flex min-w-0 flex-col gap-1 rounded-xl border p-1 text-left transition ${isTarget ? "bg-[#1a2540]" : "bg-[#0b1326] hover:bg-[#121c33]"} ${!p.alive ? "opacity-60" : ""}`}
        style={{ borderColor: isTarget ? col : "rgba(255,255,255,.12)", boxShadow: isTarget ? `0 0 0 2px ${col}66` : undefined }}
        aria-label={`${names[p.seat] ?? ""} 마당${isTarget ? " · 내 표적" : ""}${me?.alive ? " — 눌러서 표적으로" : " — 눌러서 관전"}`}
        aria-pressed={isTarget}
      >
        <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#0b1326]">
          <canvas
            ref={(el) => {
              if (!el) return;
              minis.current.set(p.seat, el);
              return () => {
                if (minis.current.get(p.seat) === el) minis.current.delete(p.seat);
              };
            }}
            className="block h-full w-full"
          />
          {isTarget && <span className="absolute top-0.5 right-0.5 rounded bg-black/70 px-1 text-[10px] font-black text-white">🎯{manual ? "" : "자동"}</span>}
          {incoming > 0 && <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[10px] font-bold text-amber-200">🚚×{incoming}</span>}
        </div>
        <div className="flex min-w-0 items-center gap-1 text-[11px] font-bold text-white">
          <span style={{ color: col }}>{SEAT_SYMBOLS[p.seat]}</span>
          <span className="truncate">{names[p.seat] ?? `${p.seat + 1}번`}</span>
          {p.away && <span className="rounded bg-white/15 px-1 text-[9px] text-white/70">🤖대신</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {p.alive ? (
            <>
              <span className={`rounded px-1 text-[11px] leading-4 font-black tabular-nums ${p.hp <= 1 ? "bg-rose-500 text-white" : "bg-rose-500/25 text-rose-100"}`} aria-label={`체력 ${p.hp}/${p.maxHp}`}>
                ♥{p.hp}
              </span>
              <span className="rounded bg-amber-400/25 px-1 text-[11px] leading-4 font-black text-amber-100 tabular-nums" aria-label={`별 ${p.stars}개`}>
                ★{p.stars}
              </span>
            </>
          ) : (
            <span className="text-[11px] font-bold text-white/70">{snap.ranks?.[p.seat] ?? "-"}등</span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-2" data-bullet-parcel>
      {/* 위 HUD */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700">
        <span className="font-bold text-white light:text-slate-900">
          📦 탄막 택배
          {practice && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">{solo ? "혼자 버티기" : "연습"}</span>}
          <span className="ml-1.5 rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/70 light:bg-slate-100 light:text-slate-600">{PACE[snap.options.pace].label}</span>
        </span>
        <span className="flex items-center gap-2 tabular-nums">
          <span>⏱ {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}</span>
          <span className={snap.rush ? "font-bold text-rose-300" : ""}>{snap.rush ? "🚨 폭주" : `물량 Lv.${snap.level + 1}`}</span>
          {!solo && <span>생존 {alive.length}/{snap.seatCount}</span>}
        </span>
        <button type="button" onClick={() => setRulebook(true)} className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-white/70 light:border-slate-300 light:text-slate-600">
          📖 룰북
        </button>
      </div>

      <div className="flex flex-col items-stretch gap-2 lg:flex-row lg:items-start lg:justify-center">
        {/* 상대 마당 (휴대폰은 위 한 줄, 넓은 화면은 오른쪽) */}
        {others.length > 0 && (
          <div className={`grid gap-1.5 lg:order-2 lg:w-72 lg:grid-cols-2 ${others.length <= 2 ? "grid-cols-2" : others.length === 3 ? "grid-cols-3" : others.length === 4 ? "grid-cols-4" : "grid-cols-5"}`}>
            {others.map(renderOpp)}
          </div>
        )}

        <div className="flex w-full flex-col items-center gap-2 lg:order-1 lg:max-w-[560px] lg:flex-1">
          {/* 내 상태 */}
          {me && (
            <div className="flex w-full max-w-[560px] flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-white" style={{ borderColor: `${SEAT_COLORS[mySeat]}66`, background: "#0b1326" }}>
              <span className="flex items-center gap-2">
                <span className="text-sm font-black" style={{ color: SEAT_COLORS[mySeat] }}>
                  {SEAT_SYMBOLS[mySeat]} 나
                </span>
                <Hearts hp={me.hp} max={me.maxHp} size={13} />
              </span>
              <span className="flex items-center gap-2">
                <Stars n={me.stars} />
                <span className="flex items-center gap-1 text-[10px] text-white/60" title="스침 게이지">
                  ✨
                  <span className="h-1.5 w-12 overflow-hidden rounded bg-white/10">
                    <span className="block h-full rounded bg-sky-300" style={{ width: `${(me.graze / GRAZE_PER_STAR) * 100}%` }} />
                  </span>
                </span>
              </span>
            </div>
          )}

          {/* 마당 */}
          <div
            ref={stageRef}
            className="relative touch-none select-none overflow-hidden rounded-2xl border-2"
            style={{ width: "min(100%, calc(100dvh - 330px), 560px)", minWidth: "min(100%, 260px)", aspectRatio: "1 / 1", borderColor: vp ? `${SEAT_COLORS[viewSeat]}88` : "rgba(255,255,255,.1)" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <Field
              buf={buf}
              mySeat={mySeat}
              viewSeat={viewSeat}
              selfRef={selfRef}
              controls={controls}
              minis={minis}
              fresh={fresh}
              onReport={onReport}
              onLocalHit={onLocalHit}
              onGraze={onGraze}
              low={touch}
              reduceMotion={reduceMotion}
            />

            {viewSeat !== mySeat && snap.phase !== "gameOver" && (
              <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs font-bold text-white/80 [text-shadow:0_1px_2px_#000]">👀 {names[viewSeat] ?? ""} 관전 중</div>
            )}

            {/* 카운트다운 */}
            {snap.phase === "intro" && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/30">
                <span className="text-6xl font-black text-white [text-shadow:0_3px_12px_rgba(0,0,0,.6)]">{Math.max(1, Math.ceil((snap.phaseEnd - t) / 1000))}</span>
                <span className="rounded-lg bg-black/60 px-3 py-1 text-xs text-white/85">{touch ? "마당을 끌어서 이동 · 두 손가락 = 천천히" : "WASD/방향키 이동 · Shift 천천히 · Space 발송"}</span>
              </div>
            )}

            {/* 배너 */}
            <div className="pointer-events-none absolute inset-x-2 top-[34%] flex flex-col items-center gap-1.5">
              {banners.map((b) => (
                <div
                  key={b.id}
                  className={`rounded-xl border px-4 py-1.5 text-center shadow-lg backdrop-blur-sm ${
                    b.tone === "warn" ? "border-amber-300/60 bg-amber-950/75 text-amber-50" : b.tone === "good" ? "border-emerald-300/50 bg-emerald-950/75 text-emerald-50" : b.tone === "bad" ? "border-rose-300/50 bg-rose-950/75 text-rose-50" : "border-sky-200/40 bg-slate-950/75 text-white"
                  }`}
                >
                  <div className="text-base font-black">{b.text}</div>
                  {b.sub && <div className="text-[11px] opacity-85">{b.sub}</div>}
                </div>
              ))}
            </div>

            {notice && <div className="pointer-events-none absolute inset-x-4 bottom-8 rounded-lg bg-black/70 px-3 py-2 text-center text-xs text-white">{notice}</div>}

            {/* 결과 */}
            {snap.phase === "gameOver" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-[#08122a]/90 p-4 text-white backdrop-blur-sm">
                {solo ? (
                  <>
                    <span className="font-mono text-[11px] font-bold tracking-[0.3em] text-amber-200">SOLO RUN</span>
                    <h2 className="text-3xl font-black">{Math.round((me?.stats.survivedMs ?? 0) / 1000)}초 버텼어요</h2>
                    <p className="text-xs text-white/60">
                      맞음 {me?.stats.hits ?? 0} · 스침 {me?.stats.grazes ?? 0} · 주운 ⭐ {me?.stats.picks ?? 0}
                    </p>
                  </>
                ) : (
                  <>
                    <span className="font-mono text-[11px] font-bold tracking-[0.3em] text-amber-200">{snap.winner === mySeat ? "DELIVERED" : "RETURNED"}</span>
                    <h2 className="text-3xl font-black">{snap.winner === mySeat ? "🏆 끝까지 살아남았다!" : `🏆 ${names[snap.winner] ?? ""} 우승`}</h2>
                    <div className="flex w-full max-w-xs flex-col gap-1.5">
                      {ranked.map((p) => (
                        <div key={p.seat} className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 ${p.seat === mySeat ? "border-white/40 bg-white/10" : "border-white/10 bg-black/30"}`}>
                          <span className="w-6 text-center text-sm font-black">{snap.ranks?.[p.seat] ?? "-"}</span>
                          <span style={{ color: SEAT_COLORS[p.seat] }}>{SEAT_SYMBOLS[p.seat]}</span>
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-sm font-bold">{names[p.seat] ?? ""}</span>
                            <span className="text-[10px] text-white/60">
                              보냄 {p.stats.starsSent} · 반송 {p.stats.offsetStars} · KO {p.stats.kos} · 맞음 {p.stats.hits} · {Math.round(p.stats.survivedMs / 1000)}초
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <div className="flex gap-2">
                  {isHost && onRestart && (
                    <button type="button" onClick={onRestart} className="rounded-full bg-amber-400 px-5 py-2 text-sm font-bold text-slate-900 hover:bg-amber-300">
                      🔁 한 판 더
                    </button>
                  )}
                  <button type="button" onClick={onLeave} className="rounded-full border border-white/20 px-5 py-2 text-sm text-white/80">
                    나가기
                  </button>
                </div>
                {!isHost && <p className="text-[11px] text-white/55">방장이 다시 시작하면 같이 시작해요</p>}
              </div>
            )}
          </div>

          {/* 버튼 */}
          {me?.alive && snap.phase !== "gameOver" && (
            <div className="flex w-full max-w-[560px] items-stretch gap-2" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  pressBubble();
                }}
                className={`flex min-h-14 w-24 flex-col items-center justify-center rounded-2xl border-2 text-xs font-black ${bubbleReady ? "border-sky-200 bg-sky-600 text-white" : "border-white/10 bg-[#0b1326] text-white/60"}`}
                aria-label={`뽁뽁이 ${me.bubble}개 남음`}
              >
                <span className="text-lg leading-none">🫧</span>
                뽁뽁이 ×{me.bubble}
                {!touch && <span className="text-[9px] opacity-60">X</span>}
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  pressSend();
                }}
                className={`flex min-h-14 flex-1 flex-col items-center justify-center rounded-2xl border-2 px-2 text-sm font-black ${sendReady ? (incomingToMe > 0 ? "animate-pulse border-emerald-200 bg-emerald-500/80 text-slate-900" : "border-amber-200 bg-amber-400/90 text-slate-900") : "border-white/10 bg-[#0b1326] text-white/60"} ${starPulse && sendReady ? "ring-4 ring-amber-200 ring-offset-2 ring-offset-transparent" : ""}`}
                aria-label="발송"
              >
                <span>
                  {sendReady ? `${tierOf(myPower).emoji} ${incomingToMe > 0 ? "반송" : "발송"} — ${tierOf(myPower).name}` : "📦 ⭐를 모아 발송"}
                  {!touch && <span className="ml-1 text-[10px] opacity-60">Space</span>}
                </span>
                <span className="text-[10px] font-bold opacity-80">
                  {sendReady ? `공격력 ${myPower}${myTarget >= 0 ? ` → ${names[myTarget] ?? ""}` : ""}${incomingToMe > 0 ? ` · 오는 택배 ${incomingToMe} 먼저 지움` : ""}` : "⭐ 1·2·3·4·5개 = 공격력 1·2·4·5·7"}
                </span>
              </button>
            </div>
          )}
          {me && !me.alive && snap.phase === "play" && !solo && (
            <div className="flex w-full max-w-[560px] flex-col items-stretch gap-1" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  pressSend();
                }}
                className={`flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 px-2 text-sm font-black ${t >= me.gustReadyAt ? "border-violet-200 bg-violet-600 text-white" : "border-white/10 bg-[#0b1326] text-white/60"}`}
                aria-label="유령 돌풍"
              >
                <span>
                  👻 유령 돌풍{t >= me.gustReadyAt ? "" : ` — ${Math.ceil((me.gustReadyAt - t) / 1000)}초`}
                  {!touch && <span className="ml-1 text-[10px] opacity-60">Space</span>}
                </span>
                <span className="text-[10px] font-bold opacity-80">살아 있는 모두의 마당에 똑같이 탄 비 · {GUST_CD_MS / 1000}초마다</span>
              </button>
              <p className="text-center text-[11px] text-white/55 light:text-slate-500">탈락했어도 판에 참여해요 — 누구 편도 들 수 없어서 공평해요 · 위 마당을 누르면 관전</p>
            </div>
          )}
          {touch && me?.alive && snap.phase === "play" && <p className="text-center text-[11px] text-white/55 light:text-slate-500">마당을 끌면 따라와요 · 두 손가락 = 천천히 · 위 마당을 누르면 표적</p>}
        </div>

        {/* 조작 안내 (넓은 화면) */}
        <div className="hidden w-56 flex-col gap-2 rounded-xl border border-white/10 bg-[#0b1326] p-3 text-[11px] text-white/70 lg:order-3 lg:flex">
          <b className="text-white">🎮 조작</b>
          <span>WASD / 방향키 — 이동 · 마우스로 끌어도 돼요</span>
          <span>Shift — 천천히 (판정점 크게)</span>
          <span>Space / J — 📦 발송 (⭐ 전부)</span>
          <span>X / K — 🫧 뽁뽁이 (한 판 1번)</span>
          <span>E / Tab — 🎯 표적 바꾸기 (상대 마당을 눌러도 돼요)</span>
          <span>탈락 후 Space — 👻 유령 돌풍 (10초마다, 살아 있는 모두에게 똑같이)</span>
          <b className="mt-1 text-white">💡 팁</b>
          <span>판정점은 가운데 흰 점뿐 — 몸에 겹쳐도 점에 안 닿으면 괜찮아요. 아슬아슬하게 스치면 ✨ 게이지가 차서 ⭐가 돼요.</span>
          <span>⭐는 모아 보낼수록 세지만, 맞으면 든 ⭐ 절반을 잃어요.</span>
          <span>🚚 택배가 오는 중에 발송하면 그만큼 먼저 지워요(반송).</span>
          <span>동그라미 = 기본 탄, 네모 상자 = 누가 보낸 택배 탄(보낸 사람 색), 속 빈 보라 고리 = 👻 유령 돌풍 탄(가운데 점 = 쏜 사람 색).</span>
        </div>
      </div>

      {rulebook && <RulebookModal onClose={() => setRulebook(false)} />}
    </div>
  );
}
