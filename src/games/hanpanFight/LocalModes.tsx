"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { selfResult } from "@/games/shared/selfResult";
import type { GameCompletionResult } from "@/games/types";
import { trackGameEvent } from "@/lib/analytics/gameEvents";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { BOT_LEVELS, type BotLevel } from "@/games/shared/bot/botDifficulty";
import FighterPicker, { Choice, Faces, FighterCard, lastFighter, rememberFighter } from "./FighterPicker";
import HanpanFightBoard from "./HanpanFightBoard";
import { BoutCard, ClimbCard, ClimbEnd } from "./Results";
import TrainPanel from "./TrainPanel";
import Versus from "./Versus";
import { FIGHTERS, ROUND_SEC, STAGES, fighterAt } from "./data";
import { getHanpanSound } from "./hanpanSound";
import { climbNext, climbRules, loadBest, saveBest, startClimb, type Climb } from "./ladder";
import { Coach, dummyInput, recenter, refill, type Dummy } from "./lessons";
import { GAME_ID } from "./series";
import type { Ev, Rules, Sim } from "./sim";
import { addFight, climbSelf, duelDetails, emptyTally, type Tally } from "./stats";
import { LocalPlay } from "./view";

/**
 * 한판 붙자! 혼자(또는 한 키보드로 둘이) 하는 네 가지 (룰북 §3): 연승 도전 · 봇과 1:1 · 연습장 · 둘이서.
 * 네트워크를 쓰지 않는다. 시합 화면은 판과 판 사이에도 떼지 않아 3D를 다시 만들지 않는다.
 */

export type LocalMode = "climb" | "bot" | "train" | "pair";

const VS_MS = 1700;
const VS_MAX = 12_000;
const rnd = Math.random;
const seed = () => 1 + Math.floor(rnd() * 2_000_000_000);
const anyOther = (ch: number) => (ch + 1 + Math.floor(rnd() * (FIGHTERS.length - 1))) % FIGHTERS.length;

interface Bout {
  runner: LocalPlay;
  stage: number;
  no: number;
}

/** 시합 하나의 흐름: 대진 화면(그동안 3D를 불러온다) → 시합 → 결과 */
function useBout(vsMs = VS_MS) {
  const [bout, setBout] = useState<Bout | null>(null);
  const [phase, setPhase] = useState<"vs" | "live" | "result">("vs");
  /** 두 선수가 다 나온 시합 · 끝까지 싸운 시합 */
  const [upNo, setUpNo] = useState(0);
  const [overNo, setOverNo] = useState(0);
  const [slow, setSlow] = useState(false);
  const [heat, setHeat] = useState(1);
  const no = useRef(0);
  const born = useRef(0);

  const open = useCallback((runner: LocalPlay, stage: number) => {
    born.current = performance.now();
    no.current += 1;
    setSlow(false);
    setHeat(1);
    setPhase("vs");
    setBout({ runner, stage, no: no.current });
  }, []);
  const close = useCallback(() => setBout(null), []);
  const onReady = useCallback(() => setUpNo(no.current), []);
  const ended = useCallback(() => {
    setOverNo(no.current);
    setPhase("result");
  }, []);
  const stop = useCallback(() => setPhase("result"), []);

  useEffect(() => {
    if (!bout || phase !== "vs") return;
    const past = performance.now() - born.current;
    const go = window.setTimeout(() => setPhase("live"), Math.max(0, (upNo === bout.no ? vsMs : VS_MAX) - past));
    const late = window.setTimeout(() => setSlow(true), Math.max(0, 3600 - past));
    return () => {
      window.clearTimeout(go);
      window.clearTimeout(late);
    };
  }, [bout, phase, upNo, vsMs]);

  useSuiteBgm(getHanpanSound, true, bout && phase === "live" ? heat : 0);
  // 그만두고 결과를 보는 동안에는 시합이 멈춰 있어야 한다
  const live = phase === "live" || (phase === "result" && overNo === bout?.no);
  return { bout, phase, slow, live, open, close, onReady, ended, stop, setHeat };
}

function Screen({ title, sub, onBack, children }: { title: string; sub: string; onBack: () => void; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-center gap-3">
        <button type="button" onClick={onBack} className="min-h-10 shrink-0 rounded-xl border border-white/15 px-3 text-sm text-white/75 hover:border-white/35 light:border-slate-300 light:text-slate-600">
          ← 뒤로
        </button>
        <div className="min-w-0">
          <h2 className="text-base font-bold text-white light:text-slate-900">{title}</h2>
          <p className="text-xs break-keep text-white/60 light:text-slate-500">{sub}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

const Go = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="min-h-12 w-full rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 text-base font-black text-slate-950 shadow-lg transition hover:brightness-110">
    {children}
  </button>
);

/** 상대 고르기 (🎲 = 아무나) */
function FoeRow({ value, onPick }: { value: number; onPick: (ch: number) => void }) {
  const pick = (ch: number) => {
    getHanpanSound().play("move");
    onPick(ch);
  };
  return (
    <div className="flex flex-col gap-1.5 text-sm text-white/75 light:text-slate-600">
      상대
      <Faces
        small
        label="상대"
        value={value}
        onPick={pick}
        first={
          <button
            type="button"
            role="radio"
            aria-checked={value < 0}
            aria-label="아무나"
            onClick={() => pick(-1)}
            className={`grid place-items-center rounded-xl border-2 text-xl ${value < 0 ? "border-amber-400 bg-amber-400/20" : "border-white/15 bg-white/5 hover:border-white/35 light:border-slate-300 light:bg-slate-50"}`}
          >
            🎲
          </button>
        }
      />
    </div>
  );
}

type StageChoice = number;
const STAGE_OPTIONS = [{ value: -1, label: "🎲 아무 데나" }, ...STAGES.map((s, i) => ({ value: i, label: `${s.emoji} ${s.ko}` }))];
const stageOf = (v: StageChoice) => (v < 0 ? Math.floor(rnd() * STAGES.length) : v);

interface ModeProps {
  onComplete: (r: GameCompletionResult) => void;
  onExit: () => void;
}

/* ── 연승 도전 ─────────────────────────────────────────────────────── */

function ClimbMode({ onComplete, onExit }: ModeProps) {
  const [ch, setCh] = useState(lastFighter);
  const [climb, setClimb] = useState<Climb | null>(null);
  const [tally, setTally] = useState<Tally>(emptyTally);
  const [end, setEnd] = useState<{ wins: number; lost: string | null } | null>(null);
  /** 이번 도전을 시작할 때의 최고 기록 */
  const [best, setBest] = useState(loadBest);
  const b = useBout();

  const next = (c: Climb) => b.open(new LocalPlay(climbRules(c, rnd)), c.stage);
  const start = () => {
    getHanpanSound().play("pick");
    rememberFighter(ch);
    trackGameEvent(GAME_ID, "game_start");
    const c = startClimb(ch, rnd);
    setBest(loadBest());
    setTally(emptyTally());
    setEnd(null);
    setClimb(c);
    next(c);
  };
  const finish = (wins: number, t: Tally, lost: string | null) => {
    saveBest(wins);
    setEnd({ wins, lost });
    const self = climbSelf(t, wins);
    onComplete({
      rankings: [{ playerId: "me", rank: self.rank }, { playerId: "bot:1", rank: 3 - self.rank }].sort((x, y) => x.rank - y.rank),
      self,
      finishedAt: new Date().toISOString(),
    });
  };
  const over = (w: 0 | 1) => {
    if (!climb || !b.bout || end) return;
    const { rules, sim } = b.bout.runner;
    const won = w === 0;
    const t = addFight(tally, sim, 0, won);
    const n = climbNext(climb, won, rules, sim, rnd);
    setTally(t);
    getHanpanSound().play(won ? "roundWin" : "defeat");
    if (won) {
      saveBest(n.wins);
      setClimb(n);
    } else finish(climb.wins, t, fighterAt(climb.foe).name);
    b.ended();
  };

  if (!climb || !b.bout)
    return (
      <Screen title="🏆 연승 도전" sub={`한 명씩 더 센 상대가 올라와요. 남은 체력으로 몇 명까지 이길까요?${best ? ` 이 기기 최고 ${best}연승` : ""}`} onBack={onExit}>
        <FighterPicker value={ch} onPick={setCh} onGo={start}>
          <Go onClick={start}>도전 시작!</Go>
        </FighterPicker>
      </Screen>
    );

  const { rules } = b.bout.runner;
  const names = [fighterAt(rules.chars[0]).name, fighterAt(rules.chars[1]).name] as const;
  const notes = [climb.wins > 0 && b.phase !== "result" ? `${climb.wins}연승` : "", `Lv.${rules.ai[1]}`] as const;
  const again = { label: "다시 도전", onClick: start, main: true };
  const change = { label: "선수 바꾸기", onClick: () => { b.close(); setClimb(null); } };
  const quit = { label: "나가기", onClick: onExit };
  return (
    <HanpanFightBoard
      runner={b.bout.runner}
      stage={b.bout.stage}
      names={names}
      notes={notes}
      me={0}
      live={b.live}
      pausable
      onReady={b.onReady}
      onOver={over}
      onHeat={b.setHeat}
      exitLabel={climb.wins > 0 ? `여기서 그만하기 (${climb.wins}연승 기록)` : "선수 고르기로"}
      onExit={() => {
        if (end) return onExit();
        if (climb.wins > 0) {
          finish(climb.wins, tally, null);
          b.stop();
        } else {
          b.close();
          setClimb(null);
        }
      }}
      overlay={
        b.phase === "vs" ? (
          <Versus key={b.bout.no} chars={rules.chars} names={names} notes={notes} stage={b.bout.stage} title={`${climb.wins + 1}번째 상대`} slow={b.slow} />
        ) : b.phase !== "result" ? null : end ? (
          <ClimbEnd wins={end.wins} best={best} tally={tally} lost={end.lost} acts={[again, change, quit]} />
        ) : (
          <ClimbCard key={climb.wins} climb={climb} acts={[{ label: "다음 상대!", onClick: () => next(climb), main: true }, { label: "여기서 멈추기", onClick: () => finish(climb.wins, tally, null) }]} />
        )
      }
    />
  );
}

/* ── 봇과 1:1 ──────────────────────────────────────────────────────── */

function BotMode({ onComplete, onExit }: ModeProps) {
  const [ch, setCh] = useState(lastFighter);
  const [foe, setFoe] = useState(-1);
  const [level, setLevel] = useState<BotLevel>(3);
  const [need, setNeed] = useState(2);
  const [place, setPlace] = useState<StageChoice>(-1);
  const [winner, setWinner] = useState<0 | 1>(0);
  const b = useBout();

  const start = () => {
    getHanpanSound().play("pick");
    rememberFighter(ch);
    trackGameEvent(GAME_ID, "game_start");
    const rules: Rules = { chars: [ch, foe < 0 ? anyOther(ch) : foe], need, sec: ROUND_SEC, hp: [1000, 1000], gauge: [0, 0], ai: [0, level], seed: seed() };
    b.open(new LocalPlay(rules), stageOf(place));
  };
  const over = (w: 0 | 1) => {
    if (!b.bout) return;
    const won = w === 0;
    setWinner(w);
    getHanpanSound().play(won ? "victory" : "defeat");
    const rankings = [
      { seat: 0, rank: won ? 1 : 2 },
      { seat: 1, rank: won ? 2 : 1 },
    ];
    const t = addFight(emptyTally(), b.bout.runner.sim, 0, won);
    onComplete({
      rankings: [...rankings].sort((x, y) => x.rank - y.rank).map((r) => ({ playerId: r.seat ? "bot:1" : "me", rank: r.rank })),
      self: selfResult(0, rankings, { botSeats: [1], botLevels: [b.bout.runner.rules.ai[1]] }, () => duelDetails(t, won)),
      finishedAt: new Date().toISOString(),
    });
    b.ended();
  };

  if (!b.bout)
    return (
      <Screen title="🤖 봇과 1:1" sub="단계와 판 수를 골라 겨뤄요." onBack={onExit}>
        <FighterPicker value={ch} onPick={setCh} onGo={start}>
          <FoeRow value={foe} onPick={setFoe} />
          <Choice label="봇 단계" value={level} options={BOT_LEVELS.map((lv) => ({ value: lv, label: `Lv.${lv}` }))} onChange={setLevel} />
          <Choice label="몇 번 이겨야 하나" value={need} options={[{ value: 1, label: "단판" }, { value: 2, label: "3판 2승" }, { value: 3, label: "5판 3승" }]} onChange={setNeed} />
          <Choice label="무대" value={place} options={STAGE_OPTIONS} onChange={setPlace} />
          <Go onClick={start}>시작!</Go>
        </FighterPicker>
      </Screen>
    );

  const { rules, sim } = b.bout.runner;
  const names = [fighterAt(rules.chars[0]).name, fighterAt(rules.chars[1]).name] as const;
  const notes = ["", `Lv.${rules.ai[1]}`] as const;
  return (
    <HanpanFightBoard
      runner={b.bout.runner}
      stage={b.bout.stage}
      names={names}
      notes={notes}
      me={0}
      live={b.live}
      pausable
      onReady={b.onReady}
      onOver={over}
      onHeat={b.setHeat}
      exitLabel="선수 고르기로"
      onExit={b.close}
      overlay={
        b.phase === "vs" ? (
          <Versus key={b.bout.no} chars={rules.chars} names={names} notes={notes} stage={b.bout.stage} title={rules.need > 1 ? `${rules.need}번 먼저 이기기` : "단판 승부"} slow={b.slow} />
        ) : b.phase === "result" ? (
          <BoutCard end={sim} winner={winner} names={names} me={0} acts={[{ label: "한 판 더", onClick: start, main: true }, { label: "선수 바꾸기", onClick: b.close }, { label: "나가기", onClick: onExit }]} />
        ) : null
      }
    />
  );
}

/* ── 한 키보드로 둘이 ──────────────────────────────────────────────── */

const PAIR_KEYS = [
  { move: "W A S D", rows: "F 약 · G 강 · H 필살 · R 잡기 · T 초필살 · E 막기 · 왼쪽 Shift 대시", pick: "A · D" },
  { move: "← ↑ ↓ →", rows: "J 약 · K 강 · L 필살 · U 잡기 · I 초필살 · O 막기 · 오른쪽 Shift 대시", pick: "← · →" },
] as const;

function PairMode({ onExit }: Pick<ModeProps, "onExit">) {
  const [chars, setChars] = useState<[number, number]>(() => [lastFighter(), anyOther(lastFighter())]);
  const [need, setNeed] = useState(2);
  const [place, setPlace] = useState<StageChoice>(-1);
  const [score, setScore] = useState<[number, number]>([0, 0]);
  const [winner, setWinner] = useState<0 | 1>(0);
  const b = useBout();
  const set = (k: 0 | 1, ch: number) => {
    getHanpanSound().play("move");
    setChars((v) => (k ? [v[0], ch] : [ch, v[1]]));
  };
  const start = () => {
    getHanpanSound().play("pick");
    trackGameEvent(GAME_ID, "game_start");
    b.open(new LocalPlay({ chars: [...chars], need, sec: ROUND_SEC, hp: [1000, 1000], gauge: [0, 0], ai: [0, 0], seed: seed() }), stageOf(place));
  };
  // 두 사람이 저마다의 자리에서 고른다
  const keys = useRef({ set, start, chars });
  useEffect(() => {
    keys.current = { set, start, chars };
  });
  const picking = !b.bout;
  useEffect(() => {
    if (!picking) return;
    const on = (e: KeyboardEvent) => {
      const { set: put, start: go, chars: now } = keys.current;
      const n = FIGHTERS.length;
      const step = (k: 0 | 1, d: number) => {
        e.preventDefault();
        put(k, (now[k] + d + n) % n);
      };
      if (e.code === "KeyA") step(0, -1);
      else if (e.code === "KeyD") step(0, 1);
      else if (e.code === "ArrowLeft") step(1, -1);
      else if (e.code === "ArrowRight") step(1, 1);
      else if (e.key === "Enter" && !(e.target as HTMLElement | null)?.closest?.("button")) go();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [picking]);

  if (!b.bout)
    return (
      <Screen title="🎮 한 키보드로 둘이" sub="한 사람은 왼쪽, 한 사람은 오른쪽. 게임패드를 꽂으면 2P가 써요." onBack={onExit}>
        <div className="grid gap-3 sm:grid-cols-2">
          {([0, 1] as const).map((k) => (
            <div key={k} className="flex flex-col gap-2">
              <FighterCard ch={chars[k]} tag={`${k + 1}P · ${PAIR_KEYS[k].pick}`} />
              <Faces small label={`${k + 1}P 선수`} value={chars[k]} onPick={(ch) => set(k, ch)} />
              <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs leading-relaxed break-keep text-white/70 light:border-slate-200 light:bg-white light:text-slate-600">
                <b className="text-white/90 light:text-slate-800">{PAIR_KEYS[k].move}</b> 이동 · {PAIR_KEYS[k].rows}
              </p>
            </div>
          ))}
        </div>
        <Choice label="몇 번 이겨야 하나" value={need} options={[{ value: 1, label: "단판" }, { value: 2, label: "3판 2승" }, { value: 3, label: "5판 3승" }]} onChange={setNeed} />
        <Choice label="무대" value={place} options={STAGE_OPTIONS} onChange={setPlace} />
        <Go onClick={start}>시작! (Enter)</Go>
      </Screen>
    );

  const { rules, sim } = b.bout.runner;
  const names = ["1P", "2P"] as const;
  const notes = [score[0] ? `${score[0]}승` : "", score[1] ? `${score[1]}승` : ""] as const;
  return (
    <HanpanFightBoard
      runner={b.bout.runner}
      stage={b.bout.stage}
      names={names}
      notes={notes}
      me={0}
      two
      live={b.live}
      pausable
      onReady={b.onReady}
      onOver={(w) => {
        setWinner(w);
        setScore((v) => (w ? [v[0], v[1] + 1] : [v[0] + 1, v[1]]));
        getHanpanSound().play("victory");
        b.ended();
      }}
      onHeat={b.setHeat}
      exitLabel="선수 고르기로"
      onExit={b.close}
      overlay={
        b.phase === "vs" ? (
          <Versus key={b.bout.no} chars={rules.chars} names={names} notes={notes} stage={b.bout.stage} title={rules.need > 1 ? `${rules.need}번 먼저 이기기` : "단판 승부"} slow={b.slow} />
        ) : b.phase === "result" ? (
          <BoutCard end={sim} winner={winner} names={names} me={-1} acts={[{ label: "한 판 더", onClick: start, main: true }, { label: "선수 바꾸기", onClick: b.close }, { label: "나가기", onClick: onExit }]} />
        ) : null
      }
    />
  );
}

/* ── 연습장 ────────────────────────────────────────────────────────── */

export interface TrainSetup {
  /** 배우기 단계 (−1 = 자유 연습) · 그 단계에서 센 수 */
  step: number;
  count: number;
  dummy: Dummy | "bot";
  level: BotLevel;
  full: boolean;
}

function TrainMode({ onExit, onClimb }: Pick<ModeProps, "onExit"> & { onClimb: () => void }) {
  const [ch, setCh] = useState(lastFighter);
  const [foe, setFoe] = useState(-1);
  const [set, setSet] = useState<TrainSetup>({ step: 0, count: 0, dummy: "stand", level: 3, full: true });
  const [top, setTop] = useState({ hits: 0, dmg: 0 });
  const b = useBout(500);
  // 시합 계산(초당 60번)이 읽는 지금 설정
  const now = useRef({ set, coach: null as Coach | null, top });
  useEffect(() => {
    now.current.set = set;
  }, [set]);
  const foeRef = useRef<((s: Sim) => number) | null>(null);
  useEffect(() => {
    foeRef.current = (s) => {
      const c = now.current;
      const lesson = c.set.step >= 0 ? c.coach?.lesson : null;
      return lesson ? dummyInput(lesson.foe, s) : c.set.dummy === "bot" ? 0 : dummyInput(c.set.dummy, s);
    };
  }, []);

  /** 매 프레임: 체력을 채우고, 배운 것을 센다 */
  const after = useCallback((s: Sim, evs: readonly Ev[]) => {
    const c = now.current;
    const lesson = c.set.step >= 0 ? (c.coach?.lesson ?? null) : null;
    const f = s.f[1];
    if (f.combo > 1 && (f.combo > c.top.hits || f.cdmg > c.top.dmg)) {
      c.top = { hits: Math.max(c.top.hits, f.combo), dmg: Math.max(c.top.dmg, f.cdmg) };
      setTop(c.top);
    }
    refill(s, [lesson ? !!lesson.full : c.set.full, false]);
    if (!lesson || !c.coach) return;
    const got = c.coach.see(evs, s);
    if (got === "none") return;
    const { at, count } = c.coach;
    getHanpanSound().play(got === "one" ? "tick" : c.coach.lesson ? "ready" : "victory");
    if (got === "done") recenter(s);
    c.set = { ...c.set, step: at, count };
    setSet(c.set);
  }, []);

  const start = (step: number) => {
    getHanpanSound().play("pick");
    rememberFighter(ch);
    trackGameEvent(GAME_ID, "game_start");
    now.current.coach = step >= 0 ? new Coach() : null;
    now.current.top = { hits: 0, dmg: 0 };
    setTop(now.current.top);
    setSet((v) => ({ ...v, step, count: 0 }));
    const run = new LocalPlay({ chars: [ch, foe < 0 ? anyOther(ch) : foe], need: 1, sec: ROUND_SEC, hp: [1000, 1000], gauge: [0, 0], ai: [0, 0], seed: seed(), train: true }, after);
    recenter(run.sim);
    if (step < 0 && set.dummy === "bot") run.setBot(set.level);
    b.open(run, 0);
  };
  const change = (patch: Partial<TrainSetup>) => {
    const v = { ...set, ...patch };
    setSet(v);
    b.bout?.runner.setBot(v.step < 0 && v.dummy === "bot" ? v.level : 0);
  };

  if (!b.bout)
    return (
      <Screen title="🎯 연습장" sub="아무도 쓰러지지 않아요. 처음이라면 조작 배우기부터 (2~3분)." onBack={onExit}>
        <FighterPicker value={ch} onPick={setCh} onGo={() => start(0)}>
          <FoeRow value={foe} onPick={setFoe} />
          <Go onClick={() => start(0)}>📘 조작 배우기</Go>
          <button type="button" onClick={() => start(-1)} className="min-h-11 rounded-xl border border-white/20 text-sm font-semibold text-white/85 hover:border-white/40 light:border-slate-300 light:text-slate-700">
            자유롭게 연습하기
          </button>
        </FighterPicker>
      </Screen>
    );

  const { rules } = b.bout.runner;
  const names = [fighterAt(rules.chars[0]).name, fighterAt(rules.chars[1]).name] as const;
  return (
    <HanpanFightBoard
      runner={b.bout.runner}
      stage={b.bout.stage}
      names={names}
      me={0}
      live={b.live}
      pausable
      foe={foeRef}
      onReady={b.onReady}
      exitLabel="선수 고르기로"
      onExit={b.close}
      guide={false}
      panel={
        b.phase === "live" ? (
          <TrainPanel
            set={set}
            ch={rules.chars[0]}
            top={top}
            onChange={change}
            onReset={() => b.bout && recenter(b.bout.runner.sim)}
            onSkip={() => {
              const c = now.current.coach;
              if (!c) return;
              c.skip();
              recenter(b.bout!.runner.sim);
              change({ step: c.at, count: 0 });
            }}
            onClimb={onClimb}
          />
        ) : null
      }
      overlay={b.phase === "vs" ? <Versus key={b.bout.no} chars={rules.chars} names={names} stage={b.bout.stage} title="연습장" slow={b.slow} /> : null}
    />
  );
}

export default function LocalModes({ mode, onComplete, onExit, onMode }: ModeProps & { mode: LocalMode; onMode: (m: LocalMode) => void }) {
  if (mode === "climb") return <ClimbMode onComplete={onComplete} onExit={onExit} />;
  if (mode === "bot") return <BotMode onComplete={onComplete} onExit={onExit} />;
  if (mode === "pair") return <PairMode onExit={onExit} />;
  return <TrainMode onExit={onExit} onClimb={() => onMode("climb")} />;
}
