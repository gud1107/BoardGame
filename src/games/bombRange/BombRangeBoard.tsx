"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { DIFF, MAG, SEAT_COLORS, SEAT_SYMBOLS, STAGES, WIRE_LOOKS, comboMult } from "./data";
import type { Snap, SnapBuffer } from "./net";
import { fuseAt, type GameEvent, type PlayerInput, type PlayerState, type ShotInput } from "./sim";
import { getBombRangeSound } from "./bombRangeSound";
import RulebookModal from "./RulebookModal";
import Range from "./Range";
import dynamic from "next/dynamic";
import { Loading3D, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import type { RangeLink } from "./three/RangeScene3D";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";

const RangeScene3D = dynamic(() => import("./three/RangeScene3D"), { ssr: false, loading: () => <Loading3D label="사격장 무대 준비 중…" /> });

/**
 * 시한폭탄 사격장 게임 화면 (룰북 §2·§9~§11): 가로 사격장 캔버스 + 목숨·점수 HUD + 보스 전선 순서 +
 * 탄창 + 배너 + 결과. 방장이든 손님이든 같은 스냅샷 버퍼를 그린다.
 */

export interface BombRangeBoardProps {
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
const QUALITY_KEY = "bomb-range:quality";

function Lives({ n, max }: { n: number; max: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`목숨 ${n}/${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <svg key={i} viewBox="0 0 10 9" width="13" height="12" aria-hidden="true">
          <path d="M5 8.5 L0.8 4.3 A2.3 2.3 0 0 1 5 1.6 A2.3 2.3 0 0 1 9.2 4.3 Z" fill={i < n ? "#ff5d7a" : "none"} stroke={i < n ? "#ffd0da" : "rgba(255,255,255,.35)"} strokeWidth="0.9" />
        </svg>
      ))}
    </span>
  );
}

function AgentCard({ p, name, me }: { p: PlayerState; name: string; me: boolean }) {
  const acc = p.stats.shots ? Math.round((p.stats.hits / p.stats.shots) * 100) : 0;
  const col = SEAT_COLORS[p.seat % 4];
  return (
    <div className={`flex min-w-0 items-center gap-2 rounded-xl border px-2 py-1.5 ${me ? "border-white/40 bg-white/10" : "border-white/10 bg-slate-950/60"}`} style={{ boxShadow: me ? `inset 0 0 0 1px ${col}66` : undefined }}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-black" style={{ borderColor: col, color: col }} aria-hidden="true">
        {SEAT_SYMBOLS[p.seat % 4]}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1 text-[11px] font-bold text-white">
          <span className="truncate">{name}</span>
          {p.away && <span className="rounded bg-white/15 px-1 text-[9px] text-white/70">🤖대신</span>}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-white/60 tabular-nums">
          <span title="명중률">🎯 {acc}%</span>
          {p.combo >= 5 && <span className="font-bold text-amber-200">×{comboMult(p.combo).toFixed(1)}</span>}
          {p.blast > 0 && <span className="font-bold text-orange-300">💥{p.blast}</span>}
        </div>
      </div>
      <span className="font-mono text-[11px] tabular-nums text-white/80">{p.score.toLocaleString()}</span>
    </div>
  );
}

export default function BombRangeBoard({ snap, buf, fresh, mySeat, names, onInput, ended, isHost, onRestart, onLeave, practice, notice }: BombRangeBoardProps) {
  const sound = getBombRangeSound;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<PlayerInput>({ ax: 320, ay: 240, shots: [] });
  const lastSent = useRef(0);
  const [banners, setBanners] = useState<Banner[]>([]);
  const bannerSeq = useRef(0);
  const [rulebook, setRulebook] = useState(false);
  const [touch, setTouch] = useState(false);
  const [quality, setQuality] = useState<"auto" | "high" | "low">("auto");
  const [reduceMotion, setReduceMotion] = useState(false);
  const [clock, setClock] = useState(0);
  const [gunView, setGunView] = useState({ ammo: MAG, reloading: false });
  const [reloadSeq, setReloadSeq] = useState(0);
  const onInputRef = useRef(onInput);
  useEffect(() => {
    onInputRef.current = onInput;
  }, [onInput]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    setReduceMotion(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    try {
      const q = window.localStorage.getItem(QUALITY_KEY);
      if (q === "high" || q === "low") setQuality(q);
    } catch {
      /* 없음 */
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // 새 판이면 총도 새로
  const seedRef = useRef(snap.seed);
  useEffect(() => {
    if (seedRef.current === snap.seed) return;
    seedRef.current = snap.seed;
    inputRef.current.shots = [];
  }, [snap.seed]);

  // HUD 시계 (10번/초) + 재장전 끝 + 터지기 직전 삑
  const lastBeep = useRef(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = performance.now();
      const t = buf.simNow(now);
      setClock(t);
      const s = buf.latest();
      if (s && s.phase === "play" && now - lastBeep.current > 240 && s.targets.some((q) => q.fuseMax > 0 && fuseAt(s, q, t) <= 0)) {
        lastBeep.current = now;
        sound().play("beep");
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [buf, sound]);

  const openTier = useOpeningTier();
  const low = noteActiveTier(quality === "auto" ? (touch ? "low" : openTier) : quality) === "low";
  const board3d = useBoardView("bomb-range-view");
  const is3D = board3d.view === "3d";
  // 3D 무대와 2D 조준 층이 나눠 쓰는 것: 내가 맞혀서 미리 숨긴 표적, 화면 흔들림
  const link = useRef<RangeLink>({ gone: new Map(), shake: { until: 0, amp: 0 } });
  const bgmLevel = snap.phase === "play" && (snap.seg === "boss" || snap.seg === "warn") ? 1 : 0;
  useSuiteBgm(sound, !ended && snap.phase !== "gameOver", bgmLevel);

  const send = useCallback((force = false) => {
    const now = performance.now();
    if (!force && now - lastSent.current < 90) return;
    lastSent.current = now;
    const inp = inputRef.current;
    onInputRef.current({ ax: Math.round(inp.ax), ay: Math.round(inp.ay), shots: inp.shots.map((q) => ({ ...q })) });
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
    let ally = 0;
    let defuses = 0;
    for (const e of fresh.events) {
      switch (e.k) {
        case "shot":
          if (e.s !== mySeat && ally++ < 2) s.play("allyShot");
          break;
        case "defuse":
          if (defuses++ < 3) s.play(e.clutch ? "clutch" : "defuse");
          if (e.kind === "cluster") s.play("split");
          break;
        case "armorHit":
          s.play("armor");
          break;
        case "boom":
          s.play("boom");
          impact("boom", { power: 0.85, hurt: true, flash: "#fb923c" });
          showBanner("💥 쾅!", "bad", `목숨 ${Math.max(0, e.lives)}개 남음`, 1300);
          break;
        case "civ":
          s.play("civ");
          impact("thump", { power: 0.6, hurt: e.s === mySeat, silent: true });
          showBanner("🎈 풍선 친구를 쐈어요!", "bad", `${namesRef.current[e.s] ?? ""} · 목숨 −1`, 1600);
          break;
        case "twinPrime":
          s.play("twinPrime");
          break;
        case "twinDone":
          s.play("twinDone");
          break;
        case "twinReset":
          s.play("twinReset");
          break;
        case "item":
          s.play(e.kind);
          if (e.kind === "clock") showBanner("⏱️ 시간 멈춤!", "good", "3초 동안 모든 폭탄 시계가 멈춰요", 1400);
          else if (e.kind === "med") showBanner("✚ 목숨 +1", "good", undefined, 1200);
          else if (e.s === mySeat) showBanner("💥 폭발탄 장전!", "good", "다음 4발이 둘레 폭탄까지 해체해요", 1500);
          break;
        case "blastFx":
          s.play("blastFx");
          impact("boom", { power: 0.45, dealt: e.s === mySeat });
          break;
        case "wire":
          s.play(e.ok ? "snip" : "wrong");
          if (!e.ok) showBanner("✖ 순서가 틀렸어요", "bad", "보스 시간 −4초 · 위 순서를 확인!", 1400);
          break;
        case "bossIn":
          s.play("warn");
          showBanner("⚠ 보스 폭탄", "warn", `${e.name} — 위에 보이는 순서대로 전선을 끊어요`, 2400);
          break;
        case "bossBoom":
          s.play("bossBoom");
          impact("boom", { power: 1, hurt: true, flash: "#f97316" });
          showBanner("💥 대폭발!", "bad", `목숨 −2 · 전선이 새 순서로 다시 감겨요`, 2000);
          break;
        case "bossDefused":
          s.play("bossDefused");
          break;
        case "shuffle":
          s.play("shuffle");
          break;
        case "wave":
          s.play("wave");
          if (e.n > 1) showBanner(`WAVE ${e.n} / ${e.of}`, "info", undefined, 1200);
          break;
        case "stage":
          s.play("stage");
          break;
        case "clear":
          s.play("clear");
          showBanner("STAGE CLEAR", "good", `${STAGES[e.stage]?.name ?? ""} 해체 완료 · 남은 목숨 보너스`, 3000);
          break;
        case "over":
          s.play(e.result === "clear" ? "victory" : "defeat");
          break;
      }
    }
  }, [fresh, mySeat, sound, showBanner]);

  /* ── 사격 ── */
  const onShot = useCallback(
    (shot: ShotInput) => {
      sound().play("shot");
      const inp = inputRef.current;
      inp.ax = shot.x;
      inp.ay = shot.y;
      inp.shots = [...inp.shots, shot].slice(-4);
      send(true);
    },
    [send, sound],
  );
  const onAim = useCallback(
    (x: number, y: number) => {
      inputRef.current.ax = x;
      inputRef.current.ay = y;
      send();
    },
    [send],
  );
  const onGun = useCallback((ammo: number, reloading: boolean) => setGunView((v) => (v.ammo === ammo && v.reloading === reloading ? v : { ammo, reloading })), []);
  const onDry = useCallback(() => sound().play("dry"), [sound]);
  const onReload = useCallback(() => sound().play("reload"), [sound]);
  const reload = useCallback(() => setReloadSeq((n) => n + 1), []);

  // 키보드: R / Space 재장전
  useEffect(() => {
    if (ended) return;
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.code !== "KeyR" && e.code !== "Space") return;
      e.preventDefault();
      if (!e.repeat) reload();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [ended, reload]);

  const g = gunView;
  const reloading = gunView.reloading;

  /* ── 전체화면 ── */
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
  const cycleQuality = () => {
    const next = quality === "auto" ? "high" : quality === "high" ? "low" : "auto";
    setQuality(next);
    try {
      window.localStorage.setItem(QUALITY_KEY, next);
    } catch {
      /* 저장 안 돼도 됨 */
    }
  };

  const t = clock || snap.t;
  const totalScore = snap.players.reduce((a, p) => a + p.score, 0);
  const stage = STAGES[snap.stage];
  const mvp = useMemo(() => [...snap.players].sort((a, b) => b.score - a.score)[0], [snap.players]);
  const boss = snap.boss;
  const frozen = t < snap.freezeUntil;
  const bossFuse = boss ? boss.fuse - (frozen || t < boss.rewindUntil ? 0 : Math.max(0, t - Math.max(snap.t, snap.freezeUntil))) : 0;
  const live = snap.phase === "play" && !ended;

  return (
    <div className="flex flex-col gap-2">
      {/* 위 HUD */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white/80 light:border-slate-200 light:bg-white light:text-slate-700">
        <span className="font-bold text-white light:text-slate-900">
          💣 {stage?.name ?? ""} ({snap.stage + 1}/{snap.options.stages})
          {snap.phase === "play" && <span className="ml-1.5 text-white/60 light:text-slate-500">{snap.seg === "boss" || snap.seg === "warn" ? "· 보스" : `· 웨이브 ${snap.wave + 1}/${stage?.waves.length ?? 3}`}</span>}
          {practice && <span className="ml-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-200 light:text-emerald-700">연습</span>}
          <span className="ml-1.5 rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/70 light:bg-slate-100 light:text-slate-600">{DIFF[snap.options.difficulty].label}</span>
        </span>
        <span className="flex items-center gap-3 tabular-nums">
          <Lives n={Math.max(0, snap.lives)} max={snap.maxLives} />
          {frozen && <span className="rounded bg-sky-400/20 px-1.5 text-[10px] font-bold text-sky-100">⏱️ 멈춤</span>}
          <span>팀 점수 {totalScore.toLocaleString()}</span>
        </span>
        <span className="flex gap-1">
          <ViewToggle board={board3d} />
          <button type="button" onClick={cycleQuality} className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-white/70 light:border-slate-300 light:text-slate-600" title="화질">
            ✨ {quality === "auto" ? "자동" : quality === "high" ? "고화질" : "저화질"}
          </button>
          <button data-bar-dup="rules" type="button" onClick={() => setRulebook(true)} className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-white/70 light:border-slate-300 light:text-slate-600">
            📖 룰북
          </button>
          <button type="button" onClick={toggleFull} className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-white/70 light:border-slate-300 light:text-slate-600" aria-label="전체화면">
            ⛶
          </button>
        </span>
      </div>

      <div className="flex flex-col items-stretch gap-2 lg:flex-row lg:items-start lg:justify-center">
        {/* 요원 카드 */}
        <div className="grid grid-cols-2 gap-1.5 lg:order-1 lg:w-52 lg:grid-cols-1">
          {snap.players.map((p) => (
            <AgentCard key={p.seat} p={p} name={names[p.seat] ?? `${p.seat + 1}번`} me={p.seat === mySeat} />
          ))}
        </div>

        {/* 사격장 */}
        <div
          ref={stageRef}
          className={`relative mx-auto select-none overflow-hidden rounded-2xl border border-white/10 bg-[#1a1030] lg:order-2 ${full ? "fixed inset-0 z-[80] flex items-center justify-center rounded-none border-0 bg-black" : ""}`}
          style={full ? undefined : { width: "min(100%, calc((100dvh - 200px) * 4 / 3), 900px)", aspectRatio: "4 / 3" }}
        >
          <div className="relative" style={full ? { width: "min(100vw, calc(100dvh * 4 / 3))", aspectRatio: "4 / 3" } : { width: "100%", height: "100%" }}>
            {is3D && <RangeScene3D buf={buf} link={link} low={low} />}
            <Range buf={buf} mySeat={mySeat} names={names} fresh={fresh} reloadSeq={reloadSeq} onShot={onShot} onAim={onAim} onGun={onGun} onDry={onDry} onReload={onReload} low={low} reduceMotion={reduceMotion} touch={touch} live={live} scene3d={is3D} link={link} />

            {/* 보스 시계 + 전선 순서 */}
            {boss && snap.seg === "boss" && snap.phase === "play" && (
              <div className="pointer-events-none absolute inset-x-3 top-9 flex flex-col items-center gap-1">
                <div className="flex w-full max-w-md items-center justify-between text-[10px] font-bold tracking-wider text-rose-100 [text-shadow:0_1px_2px_#000]">
                  <span>{boss.name}</span>
                  <span className="tabular-nums">{t < boss.rewindUntil ? "다시 감는 중…" : `${(Math.max(0, bossFuse) / 1000).toFixed(1)}초`}</span>
                </div>
                <div className="h-2 w-full max-w-md overflow-hidden rounded-full border border-white/30 bg-black/50">
                  <div className="h-full bg-gradient-to-r from-rose-500 via-orange-400 to-amber-300" style={{ width: `${Math.max(0, Math.min(1, bossFuse / boss.fuseMax)) * 100}%` }} />
                </div>
                <div className="flex items-center gap-1 rounded-full bg-black/60 px-2 py-1" aria-label={`끊을 순서: ${boss.order.map((o) => WIRE_LOOKS[o].label).join(", ")}`}>
                  <span className="mr-1 text-[10px] font-bold text-white/70">순서</span>
                  {boss.order.map((o, i) => {
                    const L = WIRE_LOOKS[o];
                    const done = i < boss.cut;
                    const next = i === boss.cut;
                    return (
                      <span
                        key={i}
                        className={`flex h-6 min-w-6 items-center justify-center rounded-md border-2 px-1 text-xs font-black ${next ? "scale-110 animate-pulse" : ""}`}
                        style={{ borderColor: done ? "rgba(255,255,255,.2)" : L.color, color: done ? "rgba(255,255,255,.3)" : L.color, background: next ? "rgba(255,255,255,.12)" : "transparent" }}
                      >
                        {done ? "✓" : L.label.slice(0, 1)}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 스테이지 소개 */}
            {snap.phase === "intro" && stage && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-gradient-to-b from-transparent via-black/40 to-transparent">
                <span className="font-mono text-[11px] font-bold tracking-[0.3em] text-amber-200">{stage.sub}</span>
                <span className="text-4xl font-black tracking-tight text-white [text-shadow:0_3px_12px_rgba(0,0,0,.6)]">{stage.name}</span>
                <span className="mt-1 text-xs text-white/75">보스 · {stage.boss.name} (전선 {stage.boss.wires}개)</span>
                {snap.stage === 0 && <span className="mt-2 rounded-lg bg-black/50 px-3 py-1.5 text-[11px] text-white/85">💣 숫자가 0이 되기 전에 쏘세요 · 🎈 풍선 친구는 쏘지 마세요!</span>}
              </div>
            )}

            {/* 배너 */}
            <div className="pointer-events-none absolute inset-x-2 top-[22%] flex sm:top-[34%] flex-col items-center gap-1.5">
              {banners.map((b) => (
                <div
                  key={b.id}
                  className={`rounded-xl border px-3 py-1.5 text-center shadow-lg backdrop-blur-sm sm:px-4 sm:py-2 ${
                    b.tone === "warn" ? "border-rose-300/60 bg-rose-950/70 text-rose-50" : b.tone === "good" ? "border-emerald-300/50 bg-emerald-950/70 text-emerald-50" : b.tone === "bad" ? "border-orange-300/50 bg-orange-950/70 text-orange-50" : "border-sky-200/40 bg-slate-950/70 text-white"
                  }`}
                >
                  <div className={`font-black ${b.tone === "warn" ? "text-base tracking-[0.2em] sm:text-xl" : "text-sm sm:text-base"}`}>{b.text}</div>
                  {b.sub && <div className="text-[10px] opacity-80 sm:text-[11px]">{b.sub}</div>}
                </div>
              ))}
            </div>

            {notice && <div className="pointer-events-none absolute inset-x-4 bottom-16 rounded-lg bg-black/70 px-3 py-2 text-center text-xs text-white">{notice}</div>}

            {/* 탄창 + 재장전 */}
            {snap.phase === "play" && (
              <div className="absolute right-2 bottom-2 flex items-center gap-2" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
                <div className="pointer-events-none flex items-end gap-0.5 rounded-lg bg-black/55 px-2 py-1.5" aria-label={reloading ? "재장전 중" : `탄 ${g.ammo}/${MAG}`}>
                  {reloading ? (
                    <span className="text-[11px] font-bold text-white/80">재장전…</span>
                  ) : (
                    Array.from({ length: MAG }, (_, i) => <span key={i} className={`h-4 w-1.5 rounded-t-full ${i < g.ammo ? "bg-amber-300" : "bg-white/15"}`} />)
                  )}
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    reload();
                  }}
                  className={`flex h-12 w-12 flex-col items-center justify-center rounded-full border-2 text-lg shadow-lg ${g.ammo < MAG && !reloading ? "border-amber-200 bg-amber-500/80 text-slate-900" : "border-white/20 bg-slate-950/60 text-white/50"}`}
                  aria-label="재장전"
                >
                  🔄
                  {!touch && <span className="text-[8px] font-bold leading-none">R</span>}
                </button>
              </div>
            )}

            {/* 결과 */}
            {snap.phase === "gameOver" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-[#140a22]/88 p-4 text-white backdrop-blur-sm">
                <span className="font-mono text-[11px] font-bold tracking-[0.3em] text-amber-200">{snap.result === "clear" ? "MISSION COMPLETE" : "MISSION FAILED"}</span>
                <h2 className="text-3xl font-black">{snap.result === "clear" ? "사격장을 지켰다!" : "작전 실패"}</h2>
                <p className="text-xs text-white/60">
                  {snap.result === "clear" ? `보스 폭탄 ${snap.history.length}개 해체` : `${STAGES[snap.stage]?.name ?? ""}에서 목숨을 다 썼어요`} · 팀 점수 {totalScore.toLocaleString()}
                </p>
                <div className="flex w-full max-w-sm flex-col gap-1.5">
                  {[...snap.players]
                    .sort((a, b) => b.score - a.score)
                    .map((p) => (
                      <div key={p.seat} className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-2 py-1.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-black" style={{ borderColor: SEAT_COLORS[p.seat % 4], color: SEAT_COLORS[p.seat % 4] }} aria-hidden="true">
                          {SEAT_SYMBOLS[p.seat % 4]}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-bold">
                            {p.seat === mvp?.seat && <span className="mr-1 rounded bg-amber-400 px-1 text-[10px] font-black text-slate-900">MVP</span>}
                            {names[p.seat] ?? ""}
                          </span>
                          <span className="text-[10px] text-white/60">
                            해체 {p.stats.defuses} · 간발 {p.stats.clutch} · 명중률 {p.stats.shots ? Math.round((p.stats.hits / p.stats.shots) * 100) : 0}% · 최고 연속 {p.stats.maxCombo} · 전선 {p.stats.wires}
                            {p.stats.civHits > 0 ? ` · 🎈 ${p.stats.civHits}` : ""}
                          </span>
                        </div>
                        <span className="font-mono text-sm font-bold tabular-nums">{p.score.toLocaleString()}</span>
                      </div>
                    ))}
                </div>
                <div className="flex gap-2">
                  {isHost && onRestart && (
                    <button type="button" onClick={onRestart} className="rounded-full bg-amber-400 px-5 py-2 text-sm font-bold text-slate-900 hover:bg-amber-300">
                      🔁 다시 출동
                    </button>
                  )}
                  <button type="button" onClick={onLeave} className="rounded-full border border-white/20 px-5 py-2 text-sm text-white/80">
                    나가기
                  </button>
                </div>
                {!isHost && <p className="text-[11px] text-white/55">방장이 다시 시작하면 같이 출동해요</p>}
              </div>
            )}
          </div>
        </div>

        {/* 조작 안내 (넓은 화면 오른쪽) */}
        <div className="hidden w-52 flex-col gap-2 rounded-xl border border-white/10 bg-slate-950/60 p-3 text-[11px] text-white/70 lg:order-3 lg:flex">
          <b className="text-white">🎮 조작</b>
          <span>마우스로 조준 · 클릭 발사</span>
          <span>R / Space / 오른쪽 클릭 — 재장전 ({MAG}발)</span>
          <b className="mt-1 text-white">💡 팁</b>
          <span>숫자가 작은 폭탄부터! 0이 돼도 깜빡이는 잠깐 동안은 해체돼요.</span>
          <span>🎈 밝은 풍선 친구는 쏘면 목숨 −1.</span>
          <span>⛓ 쌍둥이는 0.9초 안에 둘 다 — 동료와 하나씩 나눠 쏘세요.</span>
          <span>✂ 보스 전선은 위 순서대로. 틀리면 −4초.</span>
        </div>
      </div>

      {touch && snap.phase === "play" && <p className="text-center text-[11px] text-white/55">쏘고 싶은 곳을 톡 · 🔄 재장전 · 다 쏘면 저절로 재장전</p>}
      {rulebook && <RulebookModal onClose={() => setRulebook(false)} />}
    </div>
  );
}
