"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  budgetOf,
  computeRankings,
  isVault,
  VAULT_START,
  DESIGN_MS,
  pendingSeats,
  ROUNDS,
  roundSeed,
  scenarioOf,
  senderOf,
  skipNeeded,
  targetOf,
  type EngineAction,
  type PetState,
  type SeatIndex,
} from "./engine";
import { canBuild, H, HIT_LABEL, layoutCost, PIECES, recordSim, twistedEmitters, TWISTS, W, type Frame, type Piece, type Scenario } from "./sim";
import { designFrame, drawFrame, PET_EMOJI, type DrawOpts } from "./render";
import { eventCues, getPetGuardSound, HIT_CAUSES, petSoundCues } from "./petGuardSound";
import { forecastOf } from "./forecast";
import { useFullscreenGrowWidth, useWideFullscreen } from "@/components/common/useWideFullscreen";
import { FinalBanner, ForecastPanel, MiniStamp, OutcomeBurst, PetFxStyles, RoundIntro } from "./PetFx";

interface Props {
  state: PetState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  /** Bot + bot-taken-over seats (they never vote / are auto-ready). */
  botSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (a: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const MATS = PIECES.map((p) => p.mat);
const PREVIEWS = 3;
const TPS = 15;
const TIER_LABEL = ["", "⭐ 쉬움", "⭐⭐ 보통", "⭐⭐⭐ 어려움"];

const SKY_GRAD: Record<Scenario["sky"], string> = {
  day: "from-sky-500/30 to-emerald-500/10",
  dusk: "from-orange-500/35 to-rose-500/10",
  night: "from-indigo-700/40 to-slate-800/10",
  cave: "from-stone-600/40 to-stone-800/10",
  storm: "from-slate-500/40 to-sky-800/10",
  desert: "from-amber-400/35 to-yellow-600/10",
  volcano: "from-red-700/45 to-orange-600/10",
  toxic: "from-lime-600/35 to-green-800/10",
  snow: "from-sky-200/35 to-slate-300/10",
};

export default function PetGuardBoard({ state, viewerSeat, names, connectedSeats, botSeats, isHost, onAction, onGameEnd, onRulebook }: Props) {
  const sound = getPetGuardSound;
  useSoundCues(state, sound, petSoundCues);
  const sc = scenarioOf(state);
  useSuiteBgm(sound, state.phase !== "gameOver", state.phase === "result" || sc.tier === 3 ? 1 : 0);
  const nameOf = (s: SeatIndex) => names[s] ?? `${s + 1}번`;

  return (
    <div className="flex flex-col gap-3">
      <PetFxStyles />
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-gradient-to-r ${SKY_GRAD[sc.sky]} px-3 py-2 light:border-slate-200`}>
        <div className="flex items-center gap-2.5 text-white light:text-slate-900">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-black/30 text-3xl shadow-inner light:bg-white">{sc.emoji}</span>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/70 light:text-slate-500">
              <span>
                라운드 {Math.min(state.round + 1, ROUNDS)}/{ROUNDS}
              </span>
              <span className="flex gap-0.5">
                {Array.from({ length: ROUNDS }, (_, k) => (
                  <span key={k} className={`h-1.5 w-3 rounded-full ${k < state.round ? "bg-amber-300" : k === state.round ? "bg-white light:bg-slate-700" : "bg-white/20 light:bg-slate-300"}`} />
                ))}
              </span>
            </div>
            <div className="text-base font-black">
              {sc.name} <span className="text-xs font-bold text-amber-300 light:text-amber-600">{TIER_LABEL[sc.tier]}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <SuiteSoundHud suite={sound} icon="🐶" label="Rescue Patrol" preview="survive" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 light:border-slate-300 px-3 py-1 text-xs text-white/70 light:text-slate-600">
            📖 룰북
          </button>
        </div>
      </div>
      {isVault(state) && <VaultLineup state={state} viewerSeat={viewerSeat} />}
      <ScoreStrip state={state} nameOf={nameOf} viewerSeat={viewerSeat} connectedSeats={connectedSeats} />
      {state.phase === "design" && <DesignPanel key={`d${state.seed}-${state.round}`} state={state} sc={sc} viewerSeat={viewerSeat} nameOf={nameOf} isHost={isHost} onAction={onAction} />}
      {state.phase === "result" && (
        <ReplayPanel key={`r${state.seed}-${state.round}`} state={state} viewerSeat={viewerSeat} nameOf={nameOf} isHost={isHost} onAction={onAction} connectedSeats={connectedSeats} botSeats={botSeats} />
      )}
      {state.phase === "gameOver" && <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />}
    </div>
  );
}

function ScoreStrip({ state, nameOf, viewerSeat, connectedSeats }: { state: PetState; nameOf: (s: number) => string; viewerSeat: number; connectedSeats: Set<number> }) {
  const pending = new Set(pendingSeats(state));
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {state.scores.map((score, seat) => (
        <div
          key={seat}
          className={`flex items-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs ${seat === viewerSeat ? "border-amber-400/60 bg-amber-400/10 light:bg-amber-50" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"}`}
        >
          <span className="text-lg">{PET_EMOJI[seat % PET_EMOJI.length]}</span>
          <span className="min-w-0 flex-1 truncate text-white/80 light:text-slate-700">
            {nameOf(seat)}
            {!connectedSeats.has(seat) && <span className="ml-1 text-rose-300">⚠️</span>}
          </span>
          {state.vault && (
            <span className="shrink-0 rounded bg-amber-400/15 px-1 text-[10px] font-semibold text-amber-200 light:bg-amber-100 light:text-amber-700" title="금고에 남은 코인">
              🏦{state.vault[seat]}
            </span>
          )}
          <span className="font-bold text-white light:text-slate-900">{score}</span>
          {state.phase === "design" && <span title={pending.has(seat) ? "설계 중" : "제출 완료"}>{pending.has(seat) ? "⏳" : "✅"}</span>}
          {state.phase === "result" && <span title={state.ready?.[seat] ? "다음 라운드 준비 완료" : "결과 보는 중"}>{state.ready?.[seat] ? "✅" : "👀"}</span>}
        </div>
      ))}
    </div>
  );
}

/**
 * 💰 How much I have right now, and what happens to what I don't spend — a small
 * "🪙 4/6 남음" over the board was easy to miss. Classic: this round's coins only,
 * leftovers become bonus points if the pet survives (they don't carry over).
 * Vault: one purse; whatever this round doesn't use is still there next round.
 */
function WalletPanel({ vault, budget, spent, recommended }: { vault: boolean; budget: number; spent: number; recommended: number }) {
  const left = Math.max(0, budget - spent);
  const over = spent > budget;
  const pips = !vault && budget <= 16;
  return (
    <div className={`rounded-xl border-2 px-3 py-2 ${over ? "border-rose-400/70 bg-rose-500/15 light:bg-rose-50" : "border-amber-400/60 bg-amber-400/[0.12] light:bg-amber-50"}`} aria-live="polite">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-bold text-amber-200 light:text-amber-800">{vault ? "🏦 내 금고" : "💰 이번 라운드 돈"}</span>
        <span className="tabular-nums text-white light:text-slate-900">
          <b className={`text-3xl leading-none ${left === 0 ? "text-rose-300 light:text-rose-600" : "text-amber-300 light:text-amber-600"}`}>🪙{left}</b>
          <span className="text-sm text-white/55 light:text-slate-500"> / {budget}</span>
        </span>
      </div>
      {pips ? (
        <div className="mt-1.5 flex flex-wrap gap-1" aria-hidden>
          {Array.from({ length: budget }, (_, i) => (
            <span key={i} className={`h-3 w-3 rounded-full ${i < left ? "bg-amber-400 shadow-[0_0_4px_rgba(251,191,36,0.7)]" : "bg-black/30 ring-1 ring-white/15 light:bg-slate-200 light:ring-slate-300"}`} />
          ))}
        </div>
      ) : (
        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-black/30 light:bg-slate-200" aria-hidden>
          <div className="h-full rounded-full bg-amber-400 transition-[width]" style={{ width: `${(left / Math.max(1, vault ? VAULT_START : budget)) * 100}%` }} />
        </div>
      )}
      <p className="mt-1.5 text-[11px] leading-snug text-white/80 light:text-slate-700">
        쓴 돈 <b>🪙{spent}</b>
        {vault ? (
          <>
            {" "}· 다음 라운드로 <b className="text-emerald-300 light:text-emerald-700">🪙{left} 남아요</b> · 이번 재난 권장 🪙{recommended}
          </>
        ) : (
          <>
            {" "}· 버티면 <b className="text-emerald-300 light:text-emerald-700">10점 + 남은 🪙{left} = {10 + left}점</b>
          </>
        )}
      </p>
      <p className="mt-0.5 text-[10px] text-white/50 light:text-slate-500">
        {vault ? "금고는 6라운드 내내 하나예요. 마지막에 남은 2🪙마다 1점." : "돈은 라운드마다 새로 받아요. 다음 라운드로 넘어가지 않으니 남기면 점수예요."}
      </p>
    </div>
  );
}

/** 🏦 금고 모드: the whole 6-round lineup is public, so players can plan where to spend. */
function VaultLineup({ state, viewerSeat }: { state: PetState; viewerSeat: number }) {
  const seated = viewerSeat >= 0 && viewerSeat < state.playerCount;
  const left = seated ? (state.vault?.[viewerSeat] ?? 0) : null;
  const from = state.phase === "design" ? state.round : state.round + 1;
  let upcoming = 0;
  for (let i = from; i < state.scenarios.length; i++) upcoming += scenarioOf(state, i).budget;
  return (
    <div className="rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-2.5 py-2 light:bg-amber-50">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px]">
        <span className="font-bold text-amber-200 light:text-amber-700">
          🏦 금고 모드 · 재난 순서 공개{left !== null && <> · 내 금고 🪙{left}/{VAULT_START}</>}
        </span>
        <span className="text-white/55 light:text-slate-500">남은 재난 권장 합계 🪙{upcoming} · 끝에 남은 2🪙 = 1점</span>
      </div>
      <div className="grid grid-cols-6 gap-1">
        {state.scenarios.map((_, i) => {
          const s = scenarioOf(state, i);
          const res = state.history[i]?.results[viewerSeat];
          const now = i === state.round && state.phase !== "gameOver";
          return (
            <div
              key={i}
              title={`${i + 1}라운드 · ${s.name} · 클래식 예산 🪙${s.budget}`}
              className={`flex min-w-0 flex-col items-center rounded-lg px-0.5 py-1 text-[10px] leading-tight ${now ? "bg-amber-400/25 ring-1 ring-amber-300 light:bg-amber-100" : res ? (res.survived ? "bg-emerald-500/15" : "bg-rose-500/15") : "bg-black/20 light:bg-white"}`}
            >
              <span className="text-base leading-none">{s.emoji}</span>
              <span className="w-full truncate text-center text-white/75 light:text-slate-600">{s.name}</span>
              <span className="font-semibold text-amber-300 light:text-amber-600">{res ? `-🪙${res.spent}` : `권장 ${s.budget}`}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------

function useBoardWidth(max: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(max);
  // page fullscreen: the column's cap follows the window's height (see the hook) — on a
  // side-by-side (wide) screen it may also shrink a little so a 768px-tall window doesn't scroll
  const wide = useWideFullscreen();
  const fs = useFullscreenGrowWidth(ref, max, wide ? Math.round(max * 0.75) : max);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cap = fs ? Infinity : max;
    const ro = new ResizeObserver(() => setW(Math.min(cap, el.clientWidth)));
    ro.observe(el);
    setW(Math.min(cap, el.clientWidth));
    return () => ro.disconnect();
  }, [max, fs]);
  return { ref, cell: Math.max(10, Math.floor(w / W)), fs };
}

function BoardCanvas({
  sc,
  frame,
  cell,
  opts,
  onCell,
  onHover,
}: {
  sc: Scenario;
  frame: Frame;
  cell: number;
  opts: Omit<DrawOpts, "cell" | "time">;
  onCell?: (x: number, y: number) => void;
  onHover?: (c: { x: number; y: number } | null) => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const latest = useRef({ sc, frame, cell, opts });
  useEffect(() => {
    latest.current = { sc, frame, cell, opts };
  });
  useEffect(() => {
    let raf = 0;
    // when the knock-out / CLEAR started on this canvas (drives the FX timelines)
    const since = { hitFrame: null as Frame | null, hitT: 0, safe: false, safeT: 0 };
    const loop = (t: number) => {
      const cv = ref.current;
      if (cv) {
        const { sc: s, frame: f, cell: c, opts: o } = latest.current;
        if (f.hit && since.hitFrame !== f) {
          since.hitFrame = f;
          since.hitT = t;
        } else if (!f.hit) since.hitFrame = null;
        if (o.safe && !since.safe) since.safeT = t;
        since.safe = !!o.safe;
        const fxTimes = { hitAge: f.hit ? t - since.hitT : undefined, safeAge: o.safe ? t - since.safeT : undefined };
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const wpx = W * c;
        const hpx = H * c;
        if (cv.width !== Math.round(wpx * dpr)) {
          cv.width = Math.round(wpx * dpr);
          cv.height = Math.round(hpx * dpr);
        }
        const ctx = cv.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawFrame(ctx, s, f, { ...o, ...fxTimes, cell: c, time: t });
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const cellAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * W);
    const y = Math.floor(((e.clientY - r.top) / r.height) * H);
    return x >= 0 && x < W && y >= 0 && y < H ? { x, y } : null;
  };
  return (
    <canvas
      ref={ref}
      style={{ width: W * cell, height: H * cell, touchAction: "manipulation" }}
      className="rounded-xl shadow-lg ring-1 ring-black/30"
      onPointerUp={(e) => {
        const c = cellAt(e);
        if (c && onCell) onCell(c.x, c.y);
      }}
      onPointerMove={(e) => onHover?.(e.pointerType === "mouse" ? cellAt(e) : null)}
      onPointerLeave={() => onHover?.(null)}
    />
  );
}

/** Derived FX for frame index `fi` (warnings live 10 ticks, bolts 3, booms 4). */
function fxAt(frames: Frame[], fi: number) {
  const warnCols: number[] = [];
  const bolts: { x: number; y: number; rod: boolean }[] = [];
  const booms: { x: number; y: number; age: number }[] = [];
  for (let k = Math.max(0, fi - 10); k <= fi; k++) {
    for (const e of frames[k]?.events ?? []) {
      if (e.k === "warn") warnCols.push(e.x);
      if (e.k === "bolt" && fi - k <= 2) bolts.push({ x: e.x, y: e.y, rod: e.rod });
      if (e.k === "boom" && fi - k <= 3) booms.push({ x: e.x, y: e.y, age: fi - k });
    }
  }
  // a warning ends when its bolt lands
  const struck = new Set(bolts.map((b) => b.x));
  return { warnCols: warnCols.filter((x) => !struck.has(x)), bolts, booms };
}

// ---------------------------------------------------------------------------
// Design phase
// ---------------------------------------------------------------------------

function DesignPanel({ state, sc, viewerSeat, nameOf, isHost, onAction }: { state: PetState; sc: Scenario; viewerSeat: number; nameOf: (s: number) => string; isHost: boolean; onAction: (a: EngineAction) => void }) {
  const sound = getPetGuardSound;
  const seated = viewerSeat >= 0 && viewerSeat < state.playerCount;
  const submitted = seated && !!state.subs[viewerSeat];
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [tool, setTool] = useState(0);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const hand = seated ? state.hands[viewerSeat] : [];
  const [twist, setTwist] = useState<number>(hand[0] ?? 0);
  const [previewsLeft, setPreviewsLeft] = useState(PREVIEWS);
  const [preview, setPreview] = useState<{ frames: Frame[]; at: number } | null>(null);
  const [startAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const { ref, cell, fs } = useBoardWidth(432);
  const spent = layoutCost(pieces);
  const budget = seated ? budgetOf(state, viewerSeat) : sc.budget;
  const vault = isVault(state);
  const left = budget - spent;
  const remainMs = Math.max(0, DESIGN_MS - (now - startAt));

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // keep the latest layout for the auto-submit
  const draft = useRef({ pieces, twist });
  useEffect(() => {
    draft.current = { pieces, twist };
  }, [pieces, twist]);
  const sentRef = useRef(false);
  const submit = () => {
    if (!seated || submitted || sentRef.current) return;
    sentRef.current = true;
    onAction({ type: "submit", seat: viewerSeat, round: state.round, pieces: draft.current.pieces, twist: draft.current.twist });
  };
  // time's up → my current layout goes in as is
  useEffect(() => {
    if (remainMs <= 0) submit();
    if (remainMs > 0 && remainMs <= 10_000 && Math.floor(remainMs / 1000) !== Math.floor((remainMs + 250) / 1000) && !submitted) sound().play("tick");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainMs]);
  // host fallback for seats that never answer (disconnected, closed tab)
  const forcedRef = useRef(false);
  useEffect(() => {
    if (!isHost || forcedRef.current) return;
    if (now - startAt > DESIGN_MS + 6000 && pendingSeats(state).length > 0) {
      forcedRef.current = true;
      onAction({ type: "force", round: state.round });
    }
  }, [now, startAt, isHost, state, onAction]);

  // preview playback
  useEffect(() => {
    if (!preview) return;
    if (preview.at >= preview.frames.length - 1) return;
    const id = window.setTimeout(() => {
      const next = preview.at + 2;
      for (const c of eventCues(preview.frames[Math.min(next, preview.frames.length - 1)].events)) sound().play(c);
      setPreview({ ...preview, at: Math.min(next, preview.frames.length - 1) });
    }, 1000 / TPS);
    return () => window.clearTimeout(id);
  }, [preview, sound]);

  const emitters = useMemo(() => twistedEmitters(sc, -1), [sc]);
  const forecast = useMemo(() => forecastOf(sc, emitters), [sc, emitters]);
  useEffect(() => {
    sound().play("alarm");
  }, [sound]);
  const staticFrame = useMemo(() => designFrame(sc, pieces, MATS), [sc, pieces]);

  function onCell(x: number, y: number) {
    if (submitted || !seated) return;
    if (preview) setPreview(null);
    const at = pieces.findIndex((p) => p.x === x && p.y === y);
    if (at >= 0) {
      const old = pieces[at];
      if (old.k === tool) {
        setPieces(pieces.filter((_, i) => i !== at));
        sound().play("remove");
      } else if (PIECES[tool].cost - PIECES[old.k].cost <= left) {
        setPieces(pieces.map((p, i) => (i === at ? { ...p, k: tool } : p)));
        sound().play("place");
      } else sound().play("invalid");
      return;
    }
    if (!canBuild(sc, x, y) || PIECES[tool].cost > left) {
      sound().play("invalid");
      return;
    }
    setPieces([...pieces, { x, y, k: tool }]);
    sound().play("place");
  }

  function runPreview() {
    if (previewsLeft <= 0) return;
    setPreviewsLeft(previewsLeft - 1);
    setPreview({ frames: recordSim(sc, pieces, -1, roundSeed(state)), at: 0 });
    sound().play("ui");
  }

  const pf = preview ? preview.frames[preview.at] : null;
  const pDone = preview && preview.at >= preview.frames.length - 1;
  const pending = pendingSeats(state);
  const target = seated ? targetOf(state, viewerSeat) : 0;
  const hoverOk = hover ? canBuild(sc, hover.x, hover.y) && (pieces.some((p) => p.x === hover.x && p.y === hover.y) || PIECES[tool].cost <= left) : false;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
        <ForecastPanel items={forecast} ticks={sc.ticks} />
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5 text-xs light:border-slate-200 light:bg-white">
          <p className="text-white/85 light:text-slate-700">{sc.desc}</p>
          <p className="mt-1.5 rounded-lg bg-sky-500/15 px-2 py-1 text-sky-100 light:bg-sky-50 light:text-sky-700">💡 {sc.hint}</p>
          <p className="mt-1.5 text-[11px] text-white/50 light:text-slate-500">
            ⏱ {sc.ticks}틱 버티기 · 판 위의 움직이는 선/물방울이 위험이 지나갈 길이에요 · 펫 옆 8칸(빨간 칸)·맨 윗줄엔 못 지어요
          </p>
        </div>
      </div>

      <div className={`flex flex-col items-center gap-2 lg:flex-row lg:items-start ${fs ? "lg:justify-center" : ""}`}>
        <div ref={ref} className="flex w-full max-w-[432px] flex-col items-center gap-1.5">
          <div className="flex w-full items-center justify-between text-xs">
            <span className={`text-sm font-bold ${left === 0 ? "text-rose-300 light:text-rose-600" : "text-amber-300 light:text-amber-700"}`}>
              {vault ? <>🏦 금고 {left}/{budget} 남음 <span className="font-normal text-white/50 light:text-slate-500">· 권장 🪙{sc.budget}</span></> : <>🪙 {left}/{sc.budget} 남음</>}
            </span>
            <span className={`tabular-nums ${remainMs < 10_000 ? "text-rose-300 light:text-rose-600" : "text-white/60 light:text-slate-500"}`}>⏳ {Math.ceil(remainMs / 1000)}초</span>
          </div>
          <div className="relative">
          {!submitted && seated && <RoundIntro sc={sc} round={state.round + 1} rounds={ROUNDS} items={forecast} />}
          <BoardCanvas
            sc={sc}
            frame={pf ?? staticFrame}
            cell={cell}
            opts={{
              petEmoji: PET_EMOJI[Math.max(0, viewerSeat) % PET_EMOJI.length],
              design: !pf,
              emitters,
              hover: hover && !pf ? { ...hover, ok: hoverOk } : null,
              ...(pf && preview ? fxAt(preview.frames, preview.at) : {}),
            }}
            onCell={onCell}
            onHover={setHover}
          />
          </div>
          {preview && (
            <div className="flex w-full items-center justify-between rounded-lg bg-black/30 light:bg-slate-100 px-2 py-1 text-xs text-white light:text-slate-800">
              <span>
                🔍 시험 가동 {pf?.tick ?? 0}/{preview.frames[preview.frames.length - 1].tick}틱 ·{" "}
                {pDone ? (pf?.hit ? <b className="text-rose-300 light:text-rose-600">{HIT_LABEL[pf.hit.cause]} ({pf.hit.tick}틱)</b> : <b className="text-emerald-300 light:text-emerald-600">무사히 버텼어요!</b>) : "재생 중…"}
              </span>
              <button onClick={() => setPreview(null)} className="rounded bg-white/15 light:bg-white px-2 py-0.5">
                설계로 ↩
              </button>
            </div>
          )}
        </div>

        <div className={`flex w-full max-w-[432px] flex-col gap-2 lg:max-w-xs ${fs ? "lg:shrink-0" : ""}`}>
          <WalletPanel vault={vault} budget={budget} spent={spent} recommended={sc.budget} />
          <div className="grid grid-cols-4 gap-1.5">
            {PIECES.map((p, k) => (
              <button
                key={k}
                disabled={submitted}
                onClick={() => {
                  setTool(k);
                  sound().play("ui");
                }}
                className={`flex flex-col items-center rounded-xl border px-1 py-1.5 text-[11px] transition ${tool === k ? "border-amber-400 bg-amber-400/20 light:bg-amber-100" : "border-white/10 bg-white/[0.04] light:border-slate-200 light:bg-white"} ${p.cost > left ? "opacity-50" : ""}`}
              >
                <span className="text-xl leading-none">{p.emoji}</span>
                <span className="mt-0.5 truncate text-white/80 light:text-slate-700">{p.name}</span>
                <span className="font-bold text-amber-300 light:text-amber-600">🪙{p.cost}</span>
              </button>
            ))}
          </div>
          <p className="min-h-[2.5em] text-[11px] text-white/60 light:text-slate-500">
            {PIECES[tool].emoji} {PIECES[tool].desc} 같은 기물을 다시 누르면 치워요.
          </p>
          {seated && (
            <div className="rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/10 light:bg-fuchsia-50 p-2">
              <p className="mb-1.5 text-xs font-semibold text-fuchsia-200 light:text-fuchsia-700">
                🎴 {nameOf(target)} {PET_EMOJI[target % PET_EMOJI.length]}에게 보낼 변수 (시작할 때 공개)
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {hand.map((id) => {
                  const t = TWISTS[id];
                  return (
                    <button
                      key={id}
                      disabled={submitted}
                      onClick={() => setTwist(id)}
                      className={`rounded-lg border p-1.5 text-left text-[10px] leading-tight ${twist === id ? "border-fuchsia-300 bg-fuchsia-400/25 light:bg-fuchsia-100" : "border-white/10 light:border-slate-200"}`}
                    >
                      <span className="block text-sm font-bold text-white light:text-slate-900">
                        {t.emoji} {t.name}
                      </span>
                      <span className="text-white/65 light:text-slate-600">{t.desc}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[10px] text-white/45 light:text-slate-500">나도 {nameOf(senderOf(state, viewerSeat))}에게서 변수 하나를 받아요 — 무엇일지는 모릅니다.</p>
            </div>
          )}
          <div className="flex gap-1.5">
            <button
              disabled={submitted || previewsLeft <= 0 || !seated}
              onClick={runPreview}
              className="flex-1 rounded-xl border border-sky-400/40 bg-sky-500/15 py-2.5 text-xs font-semibold text-sky-100 light:text-sky-700 disabled:opacity-40"
            >
              🔍 시험 가동 ({previewsLeft}/{PREVIEWS})
            </button>
            <button
              disabled={submitted || !seated}
              onClick={() => {
                if (preview) setPreview(null);
                submit();
              }}
              className="flex-1 rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300 disabled:opacity-50"
            >
              {submitted ? "✅ 제출 완료" : `✅ 제출 (🪙${spent})`}
            </button>
          </div>
          <p className="text-[11px] text-white/45 light:text-slate-500">시험 가동은 변수 없이 돌려요. 실제로는 받은 변수가 더해져요.</p>
          {submitted && pending.length > 0 && <p className="text-xs text-white/60 light:text-slate-500">⏳ 기다리는 중: {pending.map(nameOf).join(", ")}</p>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Replay + results
// ---------------------------------------------------------------------------

/** After the replay ends, seats auto-mark "ready" after this long (table reading time). */
const READ_MS = 6000;
/** Host safety net: someone's tab never reports ready (hidden / frozen). */
const HOST_FALLBACK_MS = 35_000;
const BURST_MS = 3200;

function ReplayPanel({
  state,
  viewerSeat,
  nameOf,
  isHost,
  onAction,
  connectedSeats,
  botSeats,
}: {
  state: PetState;
  viewerSeat: number;
  nameOf: (s: number) => string;
  isHost: boolean;
  onAction: (a: EngineAction) => void;
  connectedSeats: Set<number>;
  botSeats: Set<number>;
}) {
  const sound = getPetGuardSound;
  const rec = state.history[state.round];
  const sc = scenarioOf(state);
  const allFrames = useMemo(() => rec.subs.map((sub, seat) => recordSim(sc, sub.pieces, rec.results[seat].twistIn, rec.seed)), [rec, sc]);
  const maxLen = Math.max(...allFrames.map((f) => f.length));
  const [playFi, setFi] = useState(0);
  const [speed, setSpeed] = useState(1);
  const seated = viewerSeat >= 0 && viewerSeat < state.playerCount;
  const me = seated ? viewerSeat : 0;
  const { ref, cell, fs } = useBoardWidth(432);
  const small = Math.max(8, Math.floor(Math.min(cell * 0.55, 200 / W)));
  const [doneAt, setDoneAt] = useState<number | null>(null);
  const [myEndAt, setMyEndAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const myRes = rec.results[me];
  const myLen = allFrames[me].length;

  // skip vote: half or more of the people (not bots) → everyone jumps to the table
  const humans = Array.from({ length: state.playerCount }, (_, s) => s).filter((s) => !botSeats.has(s) && connectedSeats.has(s));
  const need = skipNeeded(humans.length);
  const skipCount = humans.filter((s) => state.skip?.[s]).length;
  const skipPassed = skipCount >= need;
  const iVoted = seated && !!state.skip?.[viewerSeat];
  const iReady = seated && !!state.ready?.[viewerSeat];

  // skip vote passed → everyone's replay jumps to the end
  const fi = skipPassed ? maxLen - 1 : playFi;
  const done = fi >= maxLen - 1;
  const myEnded = fi >= myLen - 1;

  useEffect(() => {
    if (done) return;
    const id = window.setTimeout(() => {
      const next = Math.min(maxLen - 1, fi + speed);
      const mine = allFrames[me];
      for (let k = fi + 1; k <= next; k++) {
        if (k >= mine.length) continue;
        for (const c of eventCues(mine[k].events)) if (c !== "hit") sound().play(c);
        // the real knock-out: a cause-specific death hit instead of the light preview "hit"
        for (const e of mine[k].events) if (e.k === "hit") sound().play("death", Math.max(0, HIT_CAUSES.indexOf(e.cause)));
      }
      setFi(next);
    }, 1000 / TPS);
    return () => window.clearTimeout(id);
  }, [fi, done, speed, maxLen, allFrames, me, sound]);

  // clock + "when did it end" bookkeeping (CLEAR / FAIL burst, reading timer)
  const endRef = useRef({ done, myEnded, survived: myRes.survived, doneSeen: false, mineSeen: false });
  useEffect(() => {
    endRef.current.done = done;
    endRef.current.myEnded = myEnded;
    endRef.current.survived = myRes.survived;
  }, [done, myEnded, myRes.survived]);
  useEffect(() => {
    const id = window.setInterval(() => {
      const t = Date.now();
      const e = endRef.current;
      setNow(t);
      if (e.myEnded && !e.mineSeen) {
        e.mineSeen = true;
        setMyEndAt(t);
        sound().play(e.survived ? "survive" : "fail");
      }
      if (e.done && !e.doneSeen) {
        e.doneSeen = true;
        setDoneAt(t);
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [sound]);

  const readySent = useRef(false);
  const sendReady = () => {
    if (!seated || iReady || readySent.current) return;
    readySent.current = true;
    sound().play("vote");
    onAction({ type: "ready", seat: viewerSeat, round: state.round });
  };
  // everyone's replay done + reading time → I'm ready (all ready → next round starts)
  useEffect(() => {
    if (doneAt !== null && now - doneAt >= READ_MS) sendReady();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, doneAt]);
  // host safety net for a seat that never reports
  const fallbackSent = useRef(false);
  useEffect(() => {
    if (!isHost || fallbackSent.current || doneAt === null) return;
    if (now - doneAt >= HOST_FALLBACK_MS) {
      fallbackSent.current = true;
      onAction({ type: "next", round: state.round });
    }
  }, [isHost, now, doneAt, onAction, state.round]);

  const frameOf = (seat: number) => {
    const fr = allFrames[seat];
    return fr[Math.min(fi, fr.length - 1)];
  };
  const endedOf = (seat: number) => fi >= allFrames[seat].length - 1;
  // 👀 click someone's small board to watch it big; "내 화면으로" comes back
  const [focus, setFocus] = useState<number | null>(null);
  const v = focus !== null && focus < rec.results.length ? focus : me;
  const watchingOther = v !== me;
  const vRes = rec.results[v];
  const vLen = allFrames[v].length;
  const vEnded = endedOf(v);
  const vTwist = vRes.twistIn >= 0 ? TWISTS[vRes.twistIn] : null;
  const order = [me, ...rec.results.map((r) => r.seat).filter((s) => s !== me)];
  const others = order.filter((s) => s !== v);
  // FAIL waits a beat so the on-canvas knock-out (shockwave, debris, dizzy pet) reads first
  const burstDelay = myRes.survived ? 250 : 1100;
  const showBurst = myEndAt !== null && now - myEndAt >= burstDelay && now - myEndAt < BURST_MS + burstDelay;
  const readyCount = (state.ready ?? []).filter(Boolean).length;
  const readLeft = doneAt ? Math.max(0, Math.ceil((READ_MS - (now - doneAt)) / 1000)) : null;
  const sorted = [...rec.results].sort((a, b) => b.score - a.score || a.seat - b.seat);
  const vTick = frameOf(v).tick;

  return (
    <div className="flex flex-col gap-3">
      <div className={`flex flex-col items-center gap-2 lg:flex-row lg:items-start ${fs ? "lg:justify-center" : ""}`}>
        <div ref={ref} className="flex w-full max-w-[432px] flex-col items-center gap-1.5">
          {watchingOther && (
            <div className="flex w-full items-center justify-between gap-2 rounded-lg border border-sky-400/50 bg-sky-500/15 px-2 py-1 text-xs text-sky-100 light:bg-sky-50 light:text-sky-800">
              <span className="truncate">
                👀 <b>{nameOf(v)}</b>님 화면을 크게 보는 중
              </span>
              <button
                onClick={() => {
                  setFocus(null);
                  sound().play("ui");
                }}
                className="shrink-0 rounded-md bg-amber-400 px-2.5 py-1 text-xs font-bold text-black hover:bg-amber-300"
              >
                ↩ 내 화면으로
              </button>
            </div>
          )}
          <div className="flex w-full items-center justify-between text-xs text-white light:text-slate-800">
            <span>
              {PET_EMOJI[v % PET_EMOJI.length]} <b>{nameOf(v)}</b>의 방어선 · 받은 변수{" "}
              {vTwist && (
                <b className="text-fuchsia-300 light:text-fuchsia-700">
                  {vTwist.emoji} {vTwist.name}
                </b>
              )}{" "}
              <span className="text-white/50 light:text-slate-500">(보낸 사람 {nameOf(senderOf(state, v))})</span>
            </span>
          </div>
          <div className="relative">
            <BoardCanvas
              sc={sc}
              frame={frameOf(v)}
              cell={cell}
              opts={{ petEmoji: PET_EMOJI[v % PET_EMOJI.length], safe: vEnded && vRes.survived, ...fxAt(allFrames[v], Math.min(fi, vLen - 1)) }}
            />
            {watchingOther && vEnded && <MiniStamp survived={vRes.survived} />}
            {!watchingOther && showBurst && <OutcomeBurst survived={myRes.survived} sub={myRes.survived ? "펫을 지켜냈어요!" : HIT_LABEL[myRes.cause!]} score={myRes.score} />}
            {!watchingOther && myEnded && !showBurst && myEndAt !== null && now - myEndAt >= burstDelay && <MiniStamp survived={myRes.survived} />}
          </div>
          <div className="relative h-2 w-full overflow-hidden rounded-full bg-black/35 light:bg-slate-200">
            <div
              className={`absolute inset-y-0 left-0 rounded-full ${vEnded ? (vRes.survived ? "bg-emerald-400" : "bg-rose-500") : "bg-amber-300"}`}
              style={{ width: `${(vTick / Math.max(1, vRes.ticks)) * 100}%` }}
            />
          </div>
          <div className="flex w-full items-center justify-between text-[11px] tabular-nums text-white/60 light:text-slate-500">
            <span>
              ⏱ {vTick}/{vRes.ticks}틱
            </span>
            <span>{vEnded ? (vRes.survived ? "🛡️ 끝까지 버팀" : `💥 ${vRes.hitTick}틱에 피해`) : "재생 중…"}</span>
          </div>
          <div className="flex w-full gap-1.5">
            {[1, 2, 4].map((sp) => (
              <button
                key={sp}
                onClick={() => setSpeed(sp)}
                className={`flex-1 rounded-lg border py-1 text-xs ${speed === sp ? "border-amber-400 bg-amber-400/20" : "border-white/10 light:border-slate-200"} text-white light:text-slate-800`}
              >
                ▶ {sp}배
              </button>
            ))}
            <button
              disabled={!seated || done}
              onClick={() => {
                sound().play("vote");
                onAction({ type: "skip", seat: viewerSeat, round: state.round });
              }}
              className={`flex flex-[1.6] items-center justify-center gap-1 rounded-lg border py-1 text-xs font-bold disabled:opacity-40 ${iVoted ? "border-amber-400 bg-amber-500/25 text-amber-200 light:text-amber-700" : "border-white/15 text-white light:border-slate-300 light:text-slate-800"}`}
              title="절반 이상이 누르면 모두의 재생을 건너뛰어요"
            >
              ⏩ 스킵 투표
              <span className="rounded bg-black/40 px-1 font-mono text-[10px] text-amber-300 light:bg-slate-900/10 light:text-amber-700">
                {skipCount}/{need}
              </span>
            </button>
          </div>
        </div>
        <div className={`grid w-full max-w-[432px] grid-cols-2 gap-2 lg:max-w-sm ${fs ? "lg:shrink-0" : ""}`}>
          {others.map((seat) => {
            const r = rec.results[seat];
            const mine = seat === me;
            return (
              <button
                key={seat}
                type="button"
                onClick={() => {
                  setFocus(mine ? null : seat);
                  sound().play("ui");
                }}
                title={mine ? "내 화면으로 돌아가기" : `${nameOf(seat)}님 화면 크게 보기`}
                className={`group flex flex-col items-center gap-0.5 rounded-xl p-1 text-[11px] text-white/80 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 light:text-slate-700 light:hover:bg-slate-100 ${mine ? "ring-1 ring-amber-400" : ""}`}
              >
                <span className="max-w-full truncate">
                  {PET_EMOJI[seat % PET_EMOJI.length]} {mine ? "나" : nameOf(seat)} · {TWISTS[r.twistIn]?.emoji}
                </span>
                <div className="relative">
                  <BoardCanvas
                    sc={sc}
                    frame={frameOf(seat)}
                    cell={small}
                    opts={{ petEmoji: PET_EMOJI[seat % PET_EMOJI.length], safe: endedOf(seat) && r.survived, ...fxAt(allFrames[seat], Math.min(fi, allFrames[seat].length - 1)) }}
                  />
                  {endedOf(seat) && <MiniStamp survived={r.survived} />}
                </div>
                <span className="text-[10px] font-semibold text-sky-300 opacity-70 group-hover:opacity-100 light:text-sky-700">{mine ? "↩ 내 화면" : "🔍 크게 보기"}</span>
              </button>
            );
          })}
        </div>
      </div>

      {done && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 light:border-slate-200 light:bg-white" style={{ animation: "pg-slide .35s ease-out both" }}>
          <div className="flex flex-col gap-1.5">
            {sorted.map((r, k) => (
              <div
                key={r.seat}
                className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs ${r.survived ? "bg-emerald-500/15 light:bg-emerald-50" : "bg-rose-500/15 light:bg-rose-50"} ${r.seat === me ? "ring-1 ring-amber-400" : ""}`}
                style={{ animation: `pg-slide .3s ease-out ${k * 0.08}s both` }}
              >
                <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black text-white ${r.survived ? "bg-emerald-500" : "bg-rose-600"}`}>{r.survived ? "CLEAR" : "FAIL"}</span>
                <span className="text-base">{PET_EMOJI[r.seat % PET_EMOJI.length]}</span>
                <span className="min-w-0 flex-1 truncate font-semibold text-white light:text-slate-800"><SeatName>{nameOf(r.seat)}</SeatName></span>
                <span className="hidden text-white/60 sm:inline light:text-slate-500">{TWISTS[r.twistIn] ? `${TWISTS[r.twistIn].emoji} ${TWISTS[r.twistIn].name}` : "-"}</span>
                <span className="truncate text-white/70 light:text-slate-600">{r.survived ? "🛡️ 무사!" : `${HIT_LABEL[r.cause!]} (${r.hitTick}틱)`}</span>
                <span className="w-8 shrink-0 text-right text-white/60 light:text-slate-500">🪙{r.spent}</span>
                <span className="w-9 shrink-0 text-right text-sm font-black text-amber-200 light:text-amber-600">+{r.score}</span>
                <span className="shrink-0" title={state.ready?.[r.seat] ? "준비 완료" : "보는 중"}>
                  {state.ready?.[r.seat] ? "✅" : "👀"}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-white/50 light:text-slate-500">
            {isVault(state) ? "무사하면 10점 · 쓴 🪙은 금고에서 빠져요 · 다치면 버틴 시간만큼 0~6점 · 끝에 남은 금고 2🪙당 1점" : "무사하면 10점 + 남긴 🪙 · 다치면 버틴 시간만큼 0~6점"}
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-white/70 light:text-slate-600">
              ✅ 준비 {readyCount}/{state.playerCount} · 모두 준비되면 {state.round + 1 >= ROUNDS ? "최종 결과로" : "다음 라운드가"} 자동으로 시작돼요
              {!iReady && seated && readLeft !== null && <> ({readLeft}초 뒤 자동 준비)</>}
            </span>
            {seated && (
              <button
                disabled={iReady}
                onClick={sendReady}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-black hover:bg-amber-300 disabled:bg-emerald-500 disabled:text-white"
              >
                {iReady ? "✅ 준비 완료 · 기다리는 중" : state.round + 1 >= ROUNDS ? "🏆 최종 결과 보기" : "다음 라운드 준비 ▶"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: PetState; nameOf: (s: number) => string; viewerSeat: number; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  const sound = getPetGuardSound;
  const seated = viewerSeat >= 0 && viewerSeat < state.playerCount;
  const mine = (seated && ranks.find((r) => r.seat === viewerSeat)) || ranks[0];
  useEffect(() => {
    sound().play(mine.rank === 1 ? "victory" : "fail");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 light:bg-amber-50">
      <FinalBanner rank={mine.rank} name={nameOf(mine.seat)} total={mine.total} />
      <div className="flex flex-col gap-1.5">
        {ranks.map((r, k) => {
          const survived = state.history.filter((h) => h.results[r.seat]?.survived).length;
          return (
            <div
              key={r.seat}
              className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${r.rank === 1 ? "bg-gradient-to-r from-amber-400/40 to-amber-200/10" : r.seat === viewerSeat ? "bg-amber-400/20" : "bg-black/20 light:bg-white"}`}
              style={{ animation: `pg-slide .35s ease-out ${0.4 + k * 0.1}s both` }}
            >
              <span className="w-6 text-lg font-black text-white light:text-slate-900">{r.rank === 1 ? "👑" : r.rank}</span>
              <span className="text-xl">{PET_EMOJI[r.seat % PET_EMOJI.length]}</span>
              <span className="flex-1 truncate text-white light:text-slate-800"><SeatName>{nameOf(r.seat)}</SeatName></span>
              <span className="text-xs text-white/60 light:text-slate-500">
                🛡️ {survived}/{ROUNDS}
              </span>
              {state.vaultBonus && (
                <span className="text-xs text-amber-200 light:text-amber-700" title={`금고에 남은 🪙${state.vault?.[r.seat] ?? 0} → +${state.vaultBonus[r.seat]}점`}>
                  🏦+{state.vaultBonus[r.seat]}
                </span>
              )}
              <span className="w-10 text-right font-bold text-white light:text-slate-900">{r.total}</span>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-3 gap-1 text-center text-[11px] text-white/70 sm:grid-cols-6 light:text-slate-600">
        {state.history.map((h, i) => {
          const s = scenarioOf(state, i);
          const res = h.results[viewerSeat];
          return (
            <div key={i} className={`rounded-lg p-1 ${res ? (res.survived ? "bg-emerald-500/15" : "bg-rose-500/15") : "bg-black/20 light:bg-white"}`}>
              <div className="text-base">{s?.emoji}</div>
              <div className="truncate">{s?.name}</div>
              {res && (
                <div className={`font-bold ${res.survived ? "text-emerald-300 light:text-emerald-600" : "text-rose-300 light:text-rose-600"}`}>
                  {res.survived ? "CLEAR" : "FAIL"} +{res.score}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button onClick={onGameEnd} className="rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 확인
      </button>
    </div>
  );
}
