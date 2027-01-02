"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import SoundToggleButton from "@/components/audio/SoundToggleButton";
import { startTicker } from "@/games/shared/room/hostWatch";
import { impact } from "@/games/shared/impact";
import { noteActiveTier, useOpeningTier } from "@/games/shared/three/qualityVerdict";
import HudFrame from "./HudFrame";
import RulebookModal from "./RulebookModal";
import TouchPad from "./TouchPad";
import { InputHub } from "./controls";
import { FPS, GAUGE_MAX, STAGES, fighterAt } from "./data";
import { cueOf, getHanpanSound } from "./hanpanSound";
import { Hud } from "./hud";
import { PH, maxHp, type Ev, type Rules, type Sim } from "./sim";
import { FightView, type Runner } from "./view";
import { DEFAULT_PREF, calmScreen, loadPref, savePref, webglOk, type Quality, type ViewPref } from "./viewPref";

const FightScene = dynamic(() => import("./three/FightScene"), { ssr: false, loading: () => null });
const Stage2D = dynamic(() => import("./Stage2D"), { ssr: false, loading: () => null });

/**
 * 한판 붙자! 시합 화면 (룰북 §8·§10): 3D/2D 무대 + 체력바 + 조작 + 소리.
 *
 * 시합의 규칙도 통신도 모른다. 받은 `runner`를 화면 시간만큼 돌리고, 생긴 사건을 그림·소리·글자로 옮길 뿐이다.
 * 혼자 하기(LocalPlay)와 온라인(Netplay)이 같은 화면을 쓴다. 시합 사이에도 떼지 않아 3D를 다시 만들지 않는다.
 */

export interface BoardProps {
  runner: Runner;
  /** STAGES 번호 */
  stage: number;
  names: readonly [string, string];
  /** 이 기기가 조종하는 쪽 (−1 구경) */
  me: 0 | 1 | -1;
  /** 한 키보드로 둘이 */
  two?: boolean;
  /** 시합을 진행해도 되나 */
  live: boolean;
  /** 혼자 하는 시합이면 메뉴를 열 때 멈춘다 */
  pausable?: boolean;
  notes?: readonly [string, string];
  /** 2P 자리를 대신 누르는 것 (연습 상대) */
  foe?: MutableRefObject<((s: Sim) => number) | null>;
  /** 두 선수가 모두 화면에 나왔다 (시합이 바뀔 때마다) */
  onReady?: () => void;
  /** 화면을 한 번 그릴 때마다 (온라인: 입력 보내기) */
  onFrame?: (v: FightView) => void;
  onOver?: (winner: 0 | 1) => void;
  /** 배경음 세기 1 보통 · 2 마지막 라운드나 위기 */
  onHeat?: (level: number) => void;
  /** 무대 위에 덮는 화면 (대진 · 결과) */
  overlay?: ReactNode;
  /** 무대 위 작은 화면 (응원 · 연습 설정) — 조작을 막지 않는다 */
  panel?: ReactNode;
  /** 바닥의 키보드 안내 줄 (작은 화면이 바닥을 쓰면 끈다) */
  guide?: boolean;
  notice?: string | null;
  /** 메뉴 맨 아래 단추 */
  exitLabel?: string;
  onExit: () => void;
}

/** 받침 있는 이름 뒤에는 "이", 없으면 "가" */
const josa = (name: string) => {
  const c = name.charCodeAt(name.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 ? "이" : "가";
};

interface Said {
  names: readonly [string, string];
  me: number;
  two: boolean;
  need: number;
  place: string;
  chars: readonly [number, number];
}

/** 사건 하나를 글자로 */
function say(hud: Hud, e: Ev, s: Sim, r: Rules, o: Said) {
  const side = (e.s === 1 ? 1 : 0) as 0 | 1;
  switch (e.k) {
    case "round":
      if (e.b) hud.banner("연장전!", "체력 30% · 20초 승부", "warn", 960);
      else if (o.need === 1) hud.banner("단판 승부", o.place, "round", 960);
      else if (s.w0 === o.need - 1 && s.w1 === o.need - 1) hud.banner("마지막 라운드", o.place, "warn", 960);
      else hud.banner(`${e.a}라운드`, o.place, "round", 960);
      return;
    case "fight":
      return hud.banner("싸워라!", "", "go", 720);
    case "ko":
      return hud.banner("한판!", e.s < 0 ? "둘 다 쓰러졌다" : "", "ko", 1950);
    case "time":
      return hud.banner("시간 끝!", "남은 체력으로 가린다", "warn", 1150);
    case "roundEnd": {
      if (e.s < 0) return hud.banner("무승부", "둘 다 1승", "warn", 1900);
      // 시합 계산과 같은 기준: 이어받은 체력으로 시작했으면 그 체력이 가득이다
      const perfect = !s.sudden && s.f[side].hp >= Math.floor((maxHp(r, side) * (r.need === 1 ? r.hp[side] : 1000)) / 1000);
      const name = o.names[side];
      if (perfect) return hud.banner("완승!", `${name}${josa(name)} 한 대도 안 맞았다`, "win", 2000);
      return hud.banner(o.me < 0 || o.two ? `${name} 승!` : side === o.me ? "이겼다!" : "졌다…", "", "win", 1900);
    }
    case "hit":
      if (e.b % 10 === 1) hud.call(side, "카운터!", "hit");
      else if (e.b % 10 === 2) hud.call(side, "빈틈 공격!", "hit");
      return;
    case "just":
      return hud.call(side, "정확히 막기!", "good");
    case "parry":
      return hud.call(side, "되치기!", "good");
    case "burst":
      return hud.call(side, "탈출!", "warn");
    case "armor":
      return hud.call(side, "버텼다!", "warn");
    case "roll":
      return hud.call(side, "낙법!", "info");
    case "tech":
      hud.call(0, "잡기 풀기!", "good");
      return hud.call(1, "잡기 풀기!", "good");
    case "wall":
      return hud.call(side ? 0 : 1, "벽 쿵!", "warn");
    case "deny":
      if (o.two || o.me === e.s) hud.call(side, "기력이 모자라요", "info");
      return;
    case "super":
      return hud.cut(side, fighterAt(o.chars[side]).moves.SUP.ko);
  }
}

/** 사건 하나를 흔들림·진동으로 (소리는 cueOf) */
function feel(e: Ev, v: FightView, me: number) {
  const mine = me >= 0 && e.s === me, hurt = me >= 0 && e.s !== me;
  const shake = (p: number) => {
    v.shake = Math.max(v.shake, p);
  };
  switch (e.k) {
    case "hit":
      shake(0.3 + e.a / 260);
      return impact("thump", { power: Math.min(1, 0.22 + e.a / 150), hurt, dealt: mine, camera: true, silent: true });
    case "slam":
      shake(1);
      return impact("smash", { power: 1, hurt, dealt: mine, camera: true, silent: true });
    case "ko":
      shake(1);
      return impact("crit", { power: 1, dealt: mine, camera: true, silent: true, flash: "#ffffff" });
    case "wall":
      return shake(0.7);
    case "bolt":
      return shake(0.5);
    case "ground":
      return shake(e.a ? 0.45 : 0.25);
    case "guard":
      return shake(0.14);
    case "just":
    case "parry":
      return impact("clack", { power: 0.6, dealt: mine, camera: true, silent: true, flash: mine ? "#a7f3d0" : undefined });
    case "burst":
      shake(0.6);
      return impact("boom", { power: 0.6, dealt: mine, camera: true, silent: true });
  }
}

export default memo(function HanpanFightBoard({ runner, stage, names, me, two = false, live, pausable = false, notes, foe, onReady, onFrame, onOver, onHeat, overlay, panel, guide = true, notice, exitLabel = "나가기", onExit }: BoardProps) {
  const [hub] = useState(() => new InputHub(two));
  const [hud] = useState(() => new Hud());
  const root = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FightView | null>(null);
  if (viewRef.current === null) viewRef.current = new FightView(runner);
  const fxRef = useRef<((e: Ev) => void) | null>(null);
  const tags = useRef<(HTMLElement | null)[]>([null, null]);
  const tickRef = useRef<(ms: number) => void>(() => {});

  const [cfg, setCfg] = useState<ViewPref>(DEFAULT_PREF);
  const [canGl, setCanGl] = useState(true);
  const [touch, setTouch] = useState(false);
  const [wide, setWide] = useState(true);
  const [lowFps, setLowFps] = useState(false);
  const [menu, setMenu] = useState(false);
  const [rules, setRules] = useState(false);
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    // 저장된 보기 설정·기기 종류는 마운트 뒤에 읽는다 (서버 렌더와 맞추기)
    setCfg(loadPref());
    setCanGl(webglOk());
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    setCalm(calmScreen());
  }, []);
  const change = (v: ViewPref) => {
    setCfg(v);
    savePref(v);
  };

  const [c0, c1] = runner.rules.chars;
  const need = runner.rules.need;
  const paused = pausable && (menu || rules);
  /** 무대가 덮여 있나 (그동안 터치 단추를 치운다) */
  const covered = !!overlay;
  const sound = getHanpanSound;

  // 시합이 바뀌면 새 화면, 같은 시합을 다시 이어받은 것이면 이어서
  useLayoutEffect(() => {
    const v = viewRef.current!;
    if (v.runner === runner) return;
    if (runner.sim.frame === 0) {
      viewRef.current = new FightView(runner);
      hud.reset();
    } else v.swap(runner);
  }, [runner, hud]);
  useLayoutEffect(() => {
    hud.attach(root.current);
  }, [hud, c0, c1, need, touch, wide, me, covered]);

  // 매 화면 프레임: 시합 진행 → 사건을 그림·소리·글자로 → 체력바
  const memory = useRef({ sec: 0, full: [false, false], heat: 1 });
  useLayoutEffect(() => {
    const said: Said = { names, me, two, need, place: `${STAGES[stage].emoji} ${STAGES[stage].ko}`, chars: [c0, c1] };
    const m = memory.current;
    tickRef.current = (ms) => {
      const v = viewRef.current!;
      v.aside = covered && v.sim.phase >= PH.win;
      if (!live || paused) {
        v.hold();
        hud.paint(v.sim, v.runner.rules, 0);
        return;
      }
      const evs = v.advance(ms, () => {
        const i = hub.read();
        const f = foe?.current;
        if (f) i[1] |= f(v.runner.sim);
        return i;
      });
      const s = v.sim, snd = sound();
      for (const e of evs) {
        for (const [name, arg] of cueOf(e, said.chars)) snd.play(name, arg);
        fxRef.current?.(e);
        say(hud, e, s, v.runner.rules, said);
        feel(e, v, two ? -1 : me);
        if (e.k === "roundEnd" && e.s >= 0) snd.play(me < 0 || two || e.s === me ? "roundWin" : "roundLose");
        if (e.k === "round") m.sec = 0;
        if (e.k === "over") onOver?.(e.s === 1 ? 1 : 0);
      }
      hud.paint(s, v.runner.rules, ms);
      if (touch && me >= 0) hud.pad(s, me as 0 | 1);
      // 마지막 5초
      const sec = Math.ceil(s.clock / FPS);
      if (s.phase === PH.fight && !v.runner.rules.train && sec <= 5 && sec !== m.sec) snd.play("tick");
      m.sec = sec;
      // 기력이 가득 찬 순간
      for (const k of [0, 1] as const) {
        const full = s.f[k].gauge >= GAUGE_MAX;
        if (full && !m.full[k] && s.phase === PH.fight && (two || me === k)) {
          snd.play("ready");
          hud.call(k, "초필살 준비!", "warn");
        }
        m.full[k] = full;
      }
      const low = s.f.some((b, k) => b.hp < maxHp(v.runner.rules, k) * 0.25);
      const heat = s.phase === PH.fight && (low || s.sudden || (need > 1 && s.w0 === need - 1 && s.w1 === need - 1)) ? 2 : 1;
      if (heat !== m.heat) {
        m.heat = heat;
        onHeat?.(heat);
      }
      onFrame?.(v);
    };
  });

  // 조작
  useEffect(() => hub.listen(), [hub]);
  useEffect(() => {
    if (!live) return;
    hub.clear();
    // 방금 누른 단추에 초점이 남아 있으면 스페이스가 그 단추를 다시 누른다
    (document.activeElement as HTMLElement | null)?.blur?.();
  }, [live, hub]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.repeat || t?.closest?.("input, textarea, [contenteditable='true']")) return;
      if (e.code === "KeyP" || (e.code === "Escape" && !rules)) setMenu((v) => !v);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [rules]);

  // 화면을 내리면: 혼자면 멈추고, 온라인이면 안 보이는 동안에도 계속 진행해 상대를 기다리게 하지 않는다
  useEffect(() => {
    if (pausable) {
      const on = () => {
        if (document.hidden) setMenu(true);
      };
      document.addEventListener("visibilitychange", on);
      return () => document.removeEventListener("visibilitychange", on);
    }
    let last = performance.now();
    return startTicker(50, () => {
      const now = performance.now();
      if (document.hidden) tickRef.current(Math.min(250, now - last));
      last = now;
    });
  }, [pausable]);

  // 이 시합의 두 선수가 모두 화면에 나왔나. 선수 번호까지 봐야 상대만 바뀐 순간의 앞 선수를 세지 않는다
  const up = useRef<[number, number]>([-1, -1]);
  const [upKey, setUpKey] = useState("");
  const onLive = useCallback((k: 0 | 1, ch: number, on: boolean) => {
    if (on) up.current[k] = ch;
    else if (up.current[k] === ch) up.current[k] = -1;
    setUpKey(up.current.join());
  }, []);
  useEffect(() => {
    if (upKey === `${c0},${c1}`) onReady?.();
  }, [upKey, c0, c1, runner, onReady]);

  const onFps = useCallback((f: number) => {
    if (f < 28) setLowFps(true);
  }, []);
  const openTier = useOpeningTier();
  const quality = noteActiveTier(cfg.quality === "auto" ? (touch || lowFps ? "low" : openTier) : cfg.quality);
  const use3d = cfg.mode === "3d" && canGl;
  const chars = runner.rules.chars;
  const scene = { view: viewRef as MutableRefObject<FightView>, tick: tickRef, fx: fxRef, stage: STAGES[stage].id, chars, calm, tags, onReady: onLive };
  const marks: [string, string] = two ? ["1P", "2P"] : me >= 0 ? [me === 0 ? "나" : names[0], me === 1 ? "나" : names[1]] : [names[0], names[1]];
  const ui = () => sound().play("ui");
  const big = touch && wide;
  const chip = (on: boolean) => `min-h-9 flex-1 rounded-lg border px-2 text-xs font-semibold ${on ? "border-amber-300 bg-amber-400/25 text-amber-100" : "border-white/20 text-white/70"}`;

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={root}
        data-hanpan
        data-table-3d={use3d ? "" : undefined}
        className={`touch-none overflow-hidden bg-[#0b1020] text-white select-none ${
          big
            ? "fixed inset-0 z-[42] flex h-dvh! w-screen flex-col"
            : touch
              ? "relative flex h-[78svh] min-h-[420px] w-full flex-col rounded-2xl landscape:h-[86svh] landscape:min-h-[280px]"
              : "relative aspect-video max-h-[78vh] w-full rounded-2xl border border-white/10 light:border-slate-300 [html[data-game-full]_&]:aspect-auto [html[data-game-full]_&]:h-[calc(100dvh-64px)] [html[data-game-full]_&]:max-h-none"
        }`}
      >
        <div className={`@container overflow-hidden ${touch ? "relative min-h-0 flex-1 landscape:absolute landscape:inset-0 landscape:h-auto!" : "absolute inset-0"}`}>
          {use3d ? <FightScene {...scene} quality={quality} onFps={onFps} /> : <Stage2D {...scene} />}
          <HudFrame chars={chars} names={names} need={need} notes={notes} marks={marks} tags={tags}>
            <button
              type="button"
              onClick={() => {
                ui();
                setMenu(true);
              }}
              aria-label={pausable ? "멈추고 메뉴 열기" : "메뉴 열기"}
              className="pointer-events-auto mt-1 grid h-8 min-w-11 place-items-center rounded-full border border-white/35 bg-black/55 px-2 text-xs font-bold text-white/85 hover:bg-black/75"
            >
              {pausable ? "❚❚" : "☰"}
            </button>
          </HudFrame>
          {notice && (
            <div role="status" className="pointer-events-none absolute inset-x-0 top-[21%] z-20 mx-auto w-fit max-w-[90%] rounded-full bg-amber-400/95 px-4 py-1.5 text-center text-xs font-bold break-keep text-slate-900 shadow-lg">
              {notice}
            </div>
          )}
          {!touch && live && me >= 0 && !covered && guide && (
            <p className="pointer-events-none absolute inset-x-0 bottom-1.5 z-10 text-center text-[clamp(10px,1.05cqw,15px)] text-white/75 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
              ← → 이동 · ↑ 점프 · ↓ 앉기 · <b>J</b> 약 · <b>K</b> 강 · <b>L</b> 필살 · <b>U</b> 잡기 · <b>I</b> 초필살 · <b>O</b> 막기 · <b>Shift</b> 대시 · <b>P</b> 메뉴
            </p>
          )}
          {panel && <div className="pointer-events-none absolute inset-0 z-20">{panel}</div>}
          {overlay && <div className="absolute inset-0 z-30">{overlay}</div>}
        </div>
        {touch && !covered && me >= 0 && <TouchPad hub={hub} />}

        {menu && (
          <div className="absolute inset-0 z-40 grid touch-auto place-items-center overflow-y-auto bg-black/65 p-3" onClick={() => setMenu(false)}>
            <div className="flex w-full max-w-xs flex-col gap-2.5 rounded-2xl border border-white/15 bg-[#151022] p-4 shadow-2xl" role="dialog" aria-label="메뉴" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <b>{pausable ? "잠깐 멈춤" : "메뉴 (시합은 계속돼요)"}</b>
                <SoundToggleButton />
              </div>
              <button type="button" onClick={() => setMenu(false)} className="min-h-11 rounded-xl bg-amber-400 text-sm font-bold text-slate-900 hover:bg-amber-300">
                계속하기
              </button>
              <button
                data-bar-dup="rules"
                type="button"
                onClick={() => {
                  ui();
                  setMenu(false);
                  setRules(true);
                }}
                className="min-h-11 rounded-xl border border-white/20 text-sm font-semibold"
              >
                📖 기술표 · 룰북
              </button>
              <div className="flex gap-1.5" role="group" aria-label="보기">
                <button type="button" disabled={!canGl} onClick={() => change({ ...cfg, mode: "3d" })} className={chip(use3d)}>
                  3D
                </button>
                <button type="button" onClick={() => change({ ...cfg, mode: "2d" })} className={chip(!use3d)}>
                  2D
                </button>
                {touch && (
                  <button type="button" onClick={() => setWide((v) => !v)} className={chip(wide)}>
                    화면 꽉 채우기
                  </button>
                )}
              </div>
              {use3d && (
                <div className="flex gap-1.5" role="group" aria-label="화질">
                  {(["auto", "high", "low"] as Quality[]).map((q) => (
                    <button key={q} type="button" onClick={() => change({ ...cfg, quality: q })} className={chip(cfg.quality === q)}>
                      {q === "auto" ? "화질 자동" : q === "high" ? "높음" : "낮음(빠름)"}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" onClick={onExit} className="min-h-11 rounded-xl border border-rose-300/40 text-sm font-semibold text-rose-200">
                {exitLabel}
              </button>
            </div>
          </div>
        )}
      </div>
      {rules && <RulebookModal onClose={() => setRules(false)} first={me >= 0 ? chars[me as 0 | 1] : c0} tab="moves" />}
    </div>
  );
});
