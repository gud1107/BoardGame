"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ASSIST_MAX, HEROES, MECHA, PRISM_MAX, VIEW_W, type Difficulty, type HeroId } from "./data";
import { createWorld, NO_INPUT, step, type Input, type StageSummary, type World } from "./engine";
import { drawWorld, newMemo, VIEW_H, type HudKeys, type RenderMemo, type RenderOpts } from "./render";
import { PrismAudio } from "./audio";
import KeyHelpTable from "./KeyHelpTable";
import SettingsPanel, { type PrismSettings } from "./SettingsPanel";
import { codeMap, keyLabel, type BindAction, type Binds } from "./keybinds";

/**
 * requestAnimationFrame host for one stage: owns the mutable `World`, turns
 * keyboard / touch into an engine `Input` at a fixed 60 Hz, drains
 * `world.events` into sound, and mirrors a small HUD snapshot into React
 * (~10 Hz) for the touch buttons' cooldown rings.
 */

const STEP_MS = 1000 / 60;

interface Pad {
  cds: [number, number, number];
  cdMax: [number, number, number];
  en: number;
  enCost: [number, number, number];
  prism: number;
  assist: number;
  giant: boolean;
  finish: boolean;
  score: number;
}

/** Actions that keep firing while held (무한 기본 공격 / 견제 연사). */
const HOLD_REPEAT = ["light", "poke"] as const;

/** First bound key of each action, for the canvas HUD ("—" when unbound). */
function hudKeys(b: Binds): HudKeys {
  const k = (x: BindAction) => (b[x][0] ? keyLabel(b[x][0]) : "—");
  return { s: [k("s1"), k("s2"), k("s3")], ult: k("ult"), light: k("light"), heavy: k("heavy"), poke: k("poke") };
}
const PRESS_ACTIONS = new Set<BindAction>(["light", "heavy", "jump", "dodge", "s1", "s2", "s3", "ult", "assist", "poke"]);

export default function PrismFiveCanvas({
  stage,
  hero,
  diff,
  seed,
  settings,
  onSettings,
  onEnd,
  onQuit,
}: {
  stage: number;
  hero: HeroId;
  diff: Difficulty;
  seed: number;
  settings: PrismSettings;
  onSettings: (patch: Partial<PrismSettings>) => void;
  onEnd: (s: StageSummary) => void;
  onQuit: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<World | null>(null);
  const memoRef = useRef<RenderMemo>(newMemo());
  const audioRef = useRef<PrismAudio | null>(null);
  const keys = useRef(new Set<string>());
  const pressed = useRef(new Set<string>());
  const joy = useRef<{ id: number; ox: number; oy: number; x: number; y: number } | null>(null);
  const { muted, noShake, reduceFlash } = settings;
  const pausedRef = useRef(false);
  const bindRef = useRef(codeMap(settings.binds));
  /** Touch buttons currently held down (꾹 누르기 연타). */
  const touchHeld = useRef(new Set<string>());
  const optsRef = useRef<RenderOpts>({ noShake, calm: reduceFlash, touch: false, keys: hudKeys(settings.binds) });
  const onEndRef = useRef(onEnd);
  const onToggleMute = () => onSettings({ muted: !muted });
  const muteRef = useRef(onToggleMute);
  const [paused, setPaused] = useState(false);
  const [touch, setTouch] = useState(false);
  const [pad, setPad] = useState<Pad | null>(null);
  const [joyView, setJoyView] = useState<{ ox: number; oy: number; x: number; y: number } | null>(null);
  const [full, setFull] = useState(false);
  const [help, setHelp] = useState(false);
  const [gear, setGear] = useState(false);
  const gearRef = useRef(false);
  useEffect(() => {
    bindRef.current = codeMap(settings.binds);
    optsRef.current = { ...optsRef.current, keys: hudKeys(settings.binds) };
    keys.current.clear();
  }, [settings.binds]);

  useEffect(() => {
    onEndRef.current = onEnd;
    muteRef.current = onToggleMute;
  });
  useEffect(() => {
    optsRef.current = { ...optsRef.current, noShake, calm: reduceFlash };
  }, [noShake, reduceFlash]);
  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    optsRef.current.touch = coarse;
    // Detecting a coarse pointer can only happen on the client after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTouch(coarse);
  }, []);

  const setPause = (p: boolean) => {
    pausedRef.current = p;
    setPaused(p);
  };

  useEffect(() => {
    const w = createWorld({ stage, hero, diff, seed });
    worldRef.current = w;
    const audio = new PrismAudio();
    audio.muted = muted;
    audioRef.current = audio;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let endT = -1;
    let hudT = 0;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const held = (a: BindAction) => {
      for (const c of keys.current) if (bindRef.current.get(c) === a) return true;
      return touchHeld.current.has(a);
    };
    const readInput = (): Input => {
      const p = pressed.current;
      // 누르고 있는 동안 기본 공격·견제기는 매 틱 다시 입력된다 → 체인이 끝없이 이어짐.
      for (const a of HOLD_REPEAT) if (held(a)) p.add(a);
      let mx = (held("right") ? 1 : 0) - (held("left") ? 1 : 0);
      let mz = (held("down") ? 1 : 0) - (held("up") ? 1 : 0);
      const j = joy.current;
      if (j) {
        const dx = j.x - j.ox;
        const dy = j.y - j.oy;
        if (Math.abs(dx) > 14) mx = dx > 0 ? 1 : -1;
        if (Math.abs(dy) > 14) mz = dy > 0 ? 1 : -1;
      }
      const inp: Input = {
        ...NO_INPUT,
        mx: mx as Input["mx"],
        mz: mz as Input["mz"],
        light: p.has("light"),
        heavy: p.has("heavy"),
        jump: p.has("jump"),
        dodge: p.has("dodge"),
        ult: p.has("ult"),
        assist: p.has("assist"),
        poke: p.has("poke"),
        skill: p.has("s1") ? 1 : p.has("s2") ? 2 : p.has("s3") ? 3 : 0,
      };
      p.clear();
      return inp;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, now - last);
      last = now;
      if (!pausedRef.current) {
        acc += dt;
        let n = 0;
        while (acc >= STEP_MS && n < 5) {
          step(w, readInput());
          acc -= STEP_MS;
          n++;
        }
        if (n === 5) acc = 0;
      }
      for (const e of w.events) audio.play(e);
      w.events.length = 0;
      const b = w.actors.find((a) => a.id === w.bossActor && a.state !== "gone");
      audio.setTrack(w.phase === "clear" || w.phase === "over" ? "none" : w.mode === "giant" ? "giant" : b && b.kind === "boss" ? "boss" : "stage");
      // Draw.
      const sx = canvas.width / VIEW_W;
      const sy = canvas.height / VIEW_H;
      ctx.setTransform(sx, 0, 0, sy, 0, 0);
      drawWorld(ctx, w, memoRef.current, optsRef.current);
      if ((w.phase === "clear" || w.phase === "over") && w.summary) {
        if (endT < 0) endT = now;
        else if (now - endT > 1600) {
          const s = w.summary;
          w.summary = null;
          onEndRef.current(s);
        }
      }
      if (now - hudT > 100) {
        hudT = now;
        const hd = HEROES[hero];
        const giant = w.mode === "giant";
        setPad({
          cds: [...w.cds] as [number, number, number],
          cdMax: giant ? [MECHA.rocket.cd ?? 1, 1, 1] : (hd.skills.map((s) => s.cd ?? 1) as [number, number, number]),
          en: w.en,
          enCost: giant ? [MECHA.rocket.en ?? 0, 999, 999] : (hd.skills.map((s) => s.en ?? 0) as [number, number, number]),
          prism: w.prism,
          assist: w.assistStock,
          giant,
          finish: w.finishReady,
          score: w.score,
        });
      }
    };
    raf = requestAnimationFrame(frame);

    const down = (e: KeyboardEvent) => {
      if (gearRef.current) return; // ⚙ 설정 창이 키를 직접 처리
      const action = bindRef.current.get(e.code);
      if (e.code === "Escape" || action === "pause") {
        if (e.repeat) return;
        setHelp(false);
        setPause(!pausedRef.current);
        return;
      }
      if (action === "help") {
        e.preventDefault();
        if (e.repeat) return;
        setHelp((v) => {
          setPause(!v);
          return !v;
        });
        return;
      }
      if (action === "mute") {
        if (!e.repeat) muteRef.current();
        return;
      }
      audio.unlock();
      if (action || e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
      if (!e.repeat && action && PRESS_ACTIONS.has(action)) pressed.current.add(action);
      keys.current.add(e.code);
    };
    const upKey = (e: KeyboardEvent) => keys.current.delete(e.code);
    const blur = () => {
      keys.current.clear();
      if (worldRef.current && worldRef.current.phase !== "clear" && worldRef.current.phase !== "over") setPause(true);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", upKey);
    window.addEventListener("blur", blur);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", upKey);
      window.removeEventListener("blur", blur);
      audio.dispose();
    };
    // The world is created once per mount; the parent remounts (key) for a new stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const press = (action: string) => {
    audioRef.current?.unlock();
    pressed.current.add(action);
  };
  /** Touch buttons that repeat while held (기본 공격·견제기). */
  const holdDown = (action: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    press(action);
    touchHeld.current.add(action);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const holdUp = (action: string) => touchHeld.current.delete(action);
  const openGear = () => {
    gearRef.current = true;
    keys.current.clear();
    touchHeld.current.clear();
    setHelp(false);
    setGear(true);
    setPause(true);
  };
  const closeGear = () => {
    gearRef.current = false;
    setGear(false);
    setPause(false);
  };

  const toggleFull = () => {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => setFull(false));
    else if (full) setFull(false); // 아이폰 등: 창 가득 모드 해제
    else if (typeof el.requestFullscreen === "function" && document.fullscreenEnabled !== false)
      void el
        .requestFullscreen()
        .then(() => setFull(true))
        .catch(() => setFull(true)); // 실패하면 창 가득 모드로
    else setFull(true);
  };
  // Esc·뒤로가기로 빠져나와도 버튼 상태가 맞도록
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const hd = HEROES[hero];

  return (
    <div ref={wrapRef} className={`select-none ${full ? "fixed inset-0 z-[80] flex h-[100dvh] w-screen items-center justify-center bg-black" : "relative mx-auto w-full"}`} style={{ touchAction: "none" }}>
      <canvas
        ref={canvasRef}
        className={`block rounded-xl border border-white/10 bg-black shadow-2xl ${full ? "" : "w-full"}`}
        // 전체화면: 비율 그대로 화면 안에 맞춤(21:9·가로 폰에서 위아래 잘림 방지)
        style={full ? { aspectRatio: `${VIEW_W} / ${VIEW_H}`, width: `min(100vw, calc(100dvh * ${VIEW_W} / ${VIEW_H}))` } : { aspectRatio: `${VIEW_W} / ${VIEW_H}` }}
        onPointerDown={() => audioRef.current?.unlock()}
      />
      {/* Top-center controls */}
      <div className="absolute top-1.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1">
        {/* ⚙ 설정 — 항상 보임(설정 창 위에서도), 누르면 게임이 멈추고 키 설정을 바꿀 수 있음 */}
        <button
          type="button"
          onClick={() => (gear ? closeGear() : openGear())}
          className={`flex h-8 w-8 items-center justify-center rounded-full border text-base text-white shadow-lg ${gear ? "border-yellow-300 bg-yellow-500/40" : "border-white/40 bg-black/60 hover:bg-black/80"}`}
          aria-label="설정 (일시정지 · 키 설정)"
          title="설정 (일시정지 · 키 설정)"
        >
          ⚙
        </button>
        <button type="button" onClick={() => setPause(true)} className="rounded-md bg-black/50 px-2 py-0.5 text-xs text-white/80 hover:bg-black/70" aria-label="일시정지">
          ⏸
        </button>
        <button type="button" onClick={onToggleMute} className="rounded-md bg-black/50 px-2 py-0.5 text-xs text-white/80 hover:bg-black/70" aria-label={muted ? "소리 켜기" : "소리 끄기"}>
          {muted ? "🔇" : "🔊"}
        </button>
        <button type="button" onClick={toggleFull} className="rounded-md bg-black/50 px-2 py-0.5 text-xs text-white/80 hover:bg-black/70" aria-label="전체 화면">
          ⛶
        </button>
        <button
          type="button"
          onClick={() => {
            setHelp(true);
            setPause(true);
          }}
          className="rounded-md bg-black/50 px-2 py-0.5 text-xs text-white/80 hover:bg-black/70"
          aria-label="단축키 보기"
        >
          ⌨️
        </button>
      </div>

      {touch && (
        <>
          {/* Left half: floating joystick */}
          <div
            className="absolute bottom-0 left-0 h-3/4 w-1/2"
            onPointerDown={(e) => {
              audioRef.current?.unlock();
              const r = e.currentTarget.getBoundingClientRect();
              const j = { id: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top, x: e.clientX - r.left, y: e.clientY - r.top };
              joy.current = j;
              setJoyView({ ...j });
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const j = joy.current;
              if (!j || j.id !== e.pointerId) return;
              const r = e.currentTarget.getBoundingClientRect();
              const nx = e.clientX - r.left;
              const ny = e.clientY - r.top;
              // Double-flick → run: quick re-push after release is handled by the engine's double-tap.
              j.x = nx;
              j.y = ny;
              setJoyView({ ...j });
            }}
            onPointerUp={() => {
              joy.current = null;
              setJoyView(null);
            }}
            onPointerCancel={() => {
              joy.current = null;
              setJoyView(null);
            }}
          >
            {joyView && (
              <>
                <div className="pointer-events-none absolute h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/30 bg-white/5" style={{ left: joyView.ox, top: joyView.oy }} />
                <div
                  className="pointer-events-none absolute h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/40"
                  style={{ left: joyView.ox + Math.max(-40, Math.min(40, joyView.x - joyView.ox)), top: joyView.oy + Math.max(-40, Math.min(40, joyView.y - joyView.oy)) }}
                />
              </>
            )}
            {!joyView && <div className="pointer-events-none absolute bottom-3 left-3 text-[10px] text-white/40">여기를 끌어 이동 · 같은 방향 두 번 = 달리기</div>}
          </div>
          {/* Right: action buttons */}
          <div className="absolute right-1 bottom-1 grid grid-cols-5 gap-1">
            {pad &&
              (pad.giant ? [0] : [0, 1, 2]).map((i) => {
                const ready = pad.cds[i] <= 0 && pad.en >= pad.enCost[i];
                const name = pad.giant ? MECHA.rocket.name : hd.skills[i].name;
                return (
                  <button
                    key={i}
                    type="button"
                    onPointerDown={() => press(`s${i + 1}`)}
                    className={`relative h-11 w-11 overflow-hidden rounded-full border text-[9px] leading-tight font-bold ${ready ? "border-yellow-300/80 bg-yellow-400/30 text-white" : "border-white/20 bg-black/40 text-white/40"}`}
                  >
                    {pad.cds[i] > 0 && <span className="absolute inset-x-0 bottom-0 bg-white/20" style={{ height: `${(pad.cds[i] / pad.cdMax[i]) * 100}%` }} />}
                    <span className="relative">{name.slice(0, 4)}</span>
                  </button>
                );
              })}
            {pad && !pad.giant && (
              <button
                type="button"
                onPointerDown={() => press("assist")}
                className={`h-11 w-11 rounded-full border text-[10px] font-black ${pad.assist > 0 ? "border-sky-300/80 bg-sky-500/30 text-white" : "border-white/20 bg-black/40 text-white/40"}`}
              >
                {pad.assist >= ASSIST_MAX ? "합체!" : `팀×${pad.assist}`}
              </button>
            )}
            {pad && !pad.giant && (
              <button type="button" onPointerDown={(e) => holdDown("poke", e)} onPointerUp={() => holdUp("poke")} onPointerCancel={() => holdUp("poke")} onLostPointerCapture={() => holdUp("poke")} className="h-11 w-11 rounded-full border border-emerald-300/60 bg-emerald-500/25 text-[10px] font-black text-white">
                견제
              </button>
            )}
            {pad && pad.giant && [0, 1, 2, 3].map((i) => <span key={i} />)}
            <button type="button" onPointerDown={() => press("dodge")} className="h-12 w-12 rounded-full border border-white/30 bg-white/10 text-[11px] font-black text-white">
              회피
            </button>
            <button type="button" onPointerDown={() => press("jump")} className="h-12 w-12 rounded-full border border-white/30 bg-white/10 text-[11px] font-black text-white">
              점프
            </button>
            <button type="button" onPointerDown={() => press("heavy")} className="h-12 w-12 rounded-full border border-orange-300/60 bg-orange-500/30 text-[11px] font-black text-white">
              강공
            </button>
            <button type="button" onPointerDown={(e) => holdDown("light", e)} onPointerUp={() => holdUp("light")} onPointerCancel={() => holdUp("light")} onLostPointerCapture={() => holdUp("light")} className="h-12 w-12 rounded-full border-2 border-white/60 text-[11px] font-black text-white" style={{ background: `${hd.color}66` }}>
              공격
            </button>
          </div>
          {pad && (pad.giant ? pad.finish : pad.prism >= PRISM_MAX) && (
            <button
              type="button"
              onPointerDown={() => press("ult")}
              className="absolute right-2 bottom-28 animate-pulse rounded-full border-2 border-yellow-200 bg-gradient-to-r from-red-500 via-yellow-400 to-pink-500 px-3 py-2 text-xs font-black text-white shadow-lg"
            >
              {pad.giant ? "필살 일도양단!" : "필살기!"}
            </button>
          )}
        </>
      )}

      {help && (
        <div className="absolute inset-0 z-10 flex flex-col rounded-xl bg-slate-950/95 p-3 pt-11 text-white">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-sm font-black">⌨️ 단축키 · 조작</div>
            <button
              type="button"
              onClick={() => {
                setHelp(false);
                setPause(false);
              }}
              className="rounded-md bg-white/90 px-3 py-1 text-xs font-bold text-slate-900"
            >
              ▶ 닫고 계속 (? / Esc)
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <KeyHelpTable compact={touch} binds={settings.binds} />
          </div>
        </div>
      )}

      {gear && (
        <div className="absolute inset-0 z-10 flex flex-col rounded-xl bg-slate-950/95 p-3 pt-11">
          <SettingsPanel settings={settings} onChange={onSettings} onClose={closeGear} closeLabel="▶ 닫고 계속 (Esc)" touch={touch} />
        </div>
      )}

      {paused && !help && !gear && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-black/70">
          <div className="text-lg font-black text-white">일시정지</div>
          <button type="button" onClick={() => setPause(false)} className="w-40 rounded-lg bg-white/90 px-3 py-2 text-sm font-bold text-slate-900">
            ▶ 계속하기
          </button>
          <button type="button" onClick={openGear} className="w-40 rounded-lg bg-white/15 px-3 py-2 text-sm font-bold text-white">
            ⚙ 설정 · 키 변경
          </button>
          <button type="button" onClick={onQuit} className="w-40 rounded-lg bg-white/15 px-3 py-2 text-sm font-bold text-white">
            🏠 메뉴로 (기록 없음)
          </button>
          {pad && <div className="mt-1 text-[11px] text-white/50">{hd.name} · 현재 점수 {pad.score.toLocaleString()}</div>}
        </div>
      )}
    </div>
  );
}
