"use client";

import { useEffect, useRef, useState } from "react";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { useHeldMinHeight } from "@/lib/useHeldMinHeight";
import { VEIL, VEIL_SCHEDULE, computeRankings, creedPoints, enact, pendingSeats, presentClasses, type Ballot, type EngineAction, type GameState, type Generation, type Seat, type Side } from "./engine";
import { CLASSES, CREEDS, LAW_SLOTS, LEANS, REVOLT_GAP, creedOf, eraOf, lawOf, societyOf, type Law, type Society } from "./society";
import { profileOf } from "./profile";
import { getVeilOfIgnoranceSound, veilIntensity, veilSoundCues } from "./veilOfIgnoranceSound";

export interface VeilOfIgnoranceBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number on every chip, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB"];

const PANEL = "rounded-2xl border border-white/10 bg-[#171a33]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-indigo-100/80";

/** Life-phase timeline (ms from the first frame of the reveal), one entry per step 1‥6. */
const REVEAL_STEPS = [1100, 2000, 3100, 4100, 6100, 7700];
const STEP = { countA: 0, resultA: 1, countB: 2, resultB: 3, birth: 4, income: 5, done: 6 } as const;

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const one = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black text-slate-900" style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

// ───────────────────────── board ─────────────────────────

export default function VeilOfIgnoranceBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: VeilOfIgnoranceBoardProps) {
  const sound = getVeilOfIgnoranceSound;
  useSoundCues(v, sound, veilSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", veilIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const ended = v.phase === "ended";
  const pending = pendingSeats(v);
  const myTurn = pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  // ballot and life panel share one grow-only slot, so the fullscreen fit doesn't re-zoom each phase
  const actionSlotRef = useHeldMinHeight<HTMLDivElement>();

  const turnRef = useRef(-1);
  useEffect(() => {
    if (myTurn && turnRef.current !== v.stage) {
      turnRef.current = v.stage;
      sound().play("myTurn");
    }
  }, [myTurn, v.stage, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound]);

  const endRef = useRef(false);
  useEffect(() => {
    if (!ended || endRef.current) return;
    endRef.current = true;
    const rank = computeRankings(v).find((r) => r.seat === me)?.rank ?? 99;
    sound().play(rank === 1 ? "victory" : "defeat");
  }, [ended, v, me, sound]);

  // ── staged reveal: count A → result → count B → result → births → incomes → creed ──
  const revealKey = v.phase === "life" && v.history[0] ? v.history[0].gen : -1;
  // a reveal already on screen when this board mounted (refresh / rejoin) shows in full at once
  const [mountReveal] = useState(revealKey);
  const [shown, setShown] = useState<{ key: number; step: number }>({ key: revealKey, step: STEP.done });
  if (shown.key !== revealKey) setShown({ key: revealKey, step: revealKey >= 0 ? 0 : STEP.done });
  useEffect(() => {
    const g = v.history[0];
    if (revealKey < 0 || revealKey === mountReveal || !g) return;
    const play = (step: number) => {
      const s = sound();
      if (step === STEP.resultA) s.play(g.passed[0] ? "passed" : "rejected");
      if (step === STEP.countB) s.play("count", g.tallies[1].yes);
      if (step === STEP.resultB) s.play(g.passed[1] ? "passed" : "rejected");
      if (step === STEP.birth) {
        s.play("veil");
        ids.push(window.setTimeout(() => sound().play("birth", g.born[me] ?? 2), 900));
      }
      if (step === STEP.income) {
        if (g.society.revolt) s.play("revolt");
        s.play("coins", g.incomes[me] ?? 0);
      }
      if (step === STEP.done && v.creeds[me] >= 0 && creedOf(v.creeds[me]).met(g.society)) s.play("creedMet");
    };
    const ids: number[] = [window.setTimeout(() => sound().play("count", g.tallies[0].yes), 200)];
    REVEAL_STEPS.forEach((ms, i) =>
      ids.push(
        window.setTimeout(() => {
          setShown({ key: revealKey, step: i + 1 });
          play(i + 1);
        }, ms),
      ),
    );
    return () => ids.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timeline per revealed generation
  }, [revealKey]);
  const step = shown.key === revealKey ? shown.step : STEP.done;
  const live = v.phase === "life" ? v.history[0] : null;

  // ── my ballot while voting ──
  const [draft, setDraft] = useState<{ stage: number; ballot: Ballot }>({ stage: -1, ballot: { sides: [0, 0], loud: -1 } });
  const cur: Ballot = draft.stage === v.stage ? draft.ballot : { sides: [0, 0], loud: -1 };
  const myBallot = v.phase === "vote" ? v.ballots[me] : null;
  const canVote = v.phase === "vote" && !myBallot && me < v.seatCount;

  function setSide(bill: 0 | 1, side: Side) {
    if (!canVote) return;
    const next: Side = cur.sides[bill] === side ? 0 : side;
    const sides: [Side, Side] = [cur.sides[0], cur.sides[1]];
    sides[bill] = next;
    sound().play(next === 1 ? "yes" : next === -1 ? "no" : "ui");
    setDraft({ stage: v.stage, ballot: { sides, loud: cur.loud === bill && next === 0 ? -1 : cur.loud } });
  }
  function toggleLoud(bill: 0 | 1) {
    if (!canVote) return;
    if (cur.sides[bill] === 0 || v.voices[me] <= 0) {
      sound().play("invalid");
      return;
    }
    const loud = cur.loud === bill ? -1 : bill;
    sound().play(loud === -1 ? "loudOff" : "loudOn");
    setDraft({ stage: v.stage, ballot: { ...cur, loud } });
  }
  function castVote() {
    if (!canVote) return;
    sound().play("seal");
    onAction({ type: "VOTE", seat: me, stage: v.stage, sides: cur.sides, loud: cur.loud });
  }

  // ── what the village ladder shows ──
  const here = presentClasses(v.comp);
  const myHint = v.phase === "vote" ? (v.hints[me] ?? []) : [];
  const lawsBefore = live ? (v.history[1]?.laws ?? []) : v.laws;
  const incomeShown = !live || step >= STEP.income;
  const society = live && incomeShown ? live.society : societyOf(v.comp, lawsBefore, v.era);
  const shownBallot = myBallot ?? cur;
  const wanted = v.phase === "vote" ? v.bills.filter((_, i) => shownBallot.sides[i] === 1) : [];
  const after = wanted.length > 0 ? enact(v.laws, wanted) : null;
  const preview = after ? societyOf(v.comp, after.laws, v.era) : null;
  const lawsShown = live && step < STEP.resultB ? lawsBefore : v.laws;

  const wealthOf = (seat: Seat) => v.wealth[seat] - (live && step < STEP.income ? live.incomes[seat] : 0);
  const voicesOf = (seat: Seat) => v.voices[seat] - (live && step < STEP.income && live.heard.includes(seat) ? 1 : 0);
  const myCreed = v.creeds[me] >= 0 ? creedOf(v.creeds[me]) : null;
  // points already shown on the ladder only — a running reveal doesn't spoil its own ending
  const creedHistory = live && step < STEP.done ? v.history.slice(1) : v.history;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#262a55] via-[#14162e] to-[#0a0b18] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn && !ended} sound={false} label={v.phase === "creed" ? "🕯️ 신념을 골라요!" : `🗳️ ${v.gen + 1}세대 투표!`} />
      <style>{`
        @keyframes vi-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
        @keyframes vi-stamp{0%{transform:scale(1.9) rotate(-9deg);opacity:0}70%{transform:scale(.94) rotate(-3deg);opacity:1}100%{transform:scale(1) rotate(-3deg);opacity:1}}
        @keyframes vi-pop{0%{transform:scale(.3);opacity:0}70%{transform:scale(1.15)}100%{transform:scale(1);opacity:1}}
        @keyframes vi-veilL{0%{transform:translateX(0)}100%{transform:translateX(-102%)}}
        @keyframes vi-veilR{0%{transform:translateX(0)}100%{transform:translateX(102%)}}
        @keyframes vi-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(7px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
        @keyframes vi-mist{0%,100%{opacity:.35;transform:translateX(-3%)}50%{opacity:.6;transform:translateX(3%)}}
      `}</style>
      {/* the thinner the veil, the less mist over the village */}
      {!ended && v.phase !== "creed" && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40" style={{ opacity: v.phase === "life" && step >= STEP.birth ? 0 : 1 - v.veil / 3, transition: "opacity 1s" }} aria-hidden>
          <div className="h-full w-full animate-[vi-mist_9s_ease-in-out_infinite] bg-[radial-gradient(ellipse_at_50%_0%,rgba(199,210,254,0.35),transparent_70%)]" />
        </div>
      )}

      {/* header */}
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🎭</span>
          무지의 장막
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">{ended ? "마지막 세대가 끝났어요" : v.phase === "creed" ? "신념 고르기" : `${v.gen + 1}/${v.options.generations}세대`}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && v.phase !== "life" && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>}
          <SuiteSoundHud suite={sound} icon="🎭" label="Behind the Veil" preview="veil" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* people */}
      <div className="relative flex flex-wrap gap-1" aria-label="점수판">
        {Array.from({ length: v.seatCount }, (_, seat) => {
          const acted = v.phase === "creed" ? v.creedSet[seat] : v.phase === "vote" ? !!v.ballots[seat] : false;
          return (
            <span
              key={seat}
              className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] ${seat === me ? "border-indigo-300/70 bg-indigo-400/20" : "border-white/10 bg-black/30"}`}
              title={`${nameOf(seat)} · 지금까지 수입 ${wealthOf(seat)} · 목소리 ${voicesOf(seat)}`}
            >
              <SeatDot seat={seat} />
              <span className="max-w-20 truncate">{seat === me ? "나" : nameOf(seat)}</span>
              <b className="tabular-nums text-amber-200">🪙{wealthOf(seat)}</b>
              <span className="tabular-nums text-white/65">📣{voicesOf(seat)}</span>
              {!ended && v.phase !== "life" && <span aria-label={acted ? "정했음" : "고민 중"}>{acted ? "✅" : "💭"}</span>}
              {live && step >= STEP.birth && <span className="animate-[vi-pop_0.4s_ease-out]">{CLASSES[live.born[seat]].icon}</span>}
            </span>
          );
        })}
      </div>

      {(v.phase === "creed" || (v.phase === "vote" && v.gen === 0)) && <CoachCard />}

      {/* outside the held slot: this one-time panel is the tallest and would leave a gap under every ballot */}
      {v.phase === "creed" &&
        (v.creedSet[me] ? (
          <Waiting text="🕯️ 신념을 마음속에 새겼어요. 다른 사람들을 기다리는 중" done={v.creedSet.filter(Boolean).length} all={v.seatCount} />
        ) : (
          <CreedPanel
            v={v}
            onPick={(creed) => {
              sound().play("creedSeal");
              onAction({ type: "CREED", seat: me, stage: v.stage, creed });
            }}
          />
        ))}

      {!ended && v.phase !== "creed" && (
        // phones: village → ballot → the rest, so voting needs little scrolling; wider: village | the rest, ballot below
        <div className="relative grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Ladder v={v} society={society} preview={preview} hint={myHint} revolted={!!live && incomeShown && live.society.revolt} lived={live && step >= STEP.birth ? live.born[me] : null} />
          <div className="order-3 flex flex-col gap-2.5 sm:order-2">
            <VeilStrip v={v} lifted={!!live && step >= STEP.birth} />
            <LawBook laws={lawsShown} leaving={after?.dropped ?? []} />
            {myCreed && (
              <div className={`${PANEL} py-2 text-xs`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">
                    {myCreed.icon} 내 신념: {myCreed.name}
                  </span>
                  <span className="shrink-0 text-[11px] text-amber-200">🔒 {creedPoints({ history: creedHistory }, myCreed.id)}점</span>
                </div>
                <p className="mt-0.5 break-keep text-[11px] text-white/70">
                  {myCreed.goal}이면 이번 세대 +{myCreed.points}점 — {myCreed.met(society) ? <b className="text-emerald-300">✔ {live && incomeShown ? "이번 세대엔 이뤄졌어요" : "지금 이대로면 이뤄져요"}</b> : <b className="text-rose-200">✘ {live && incomeShown ? "이번 세대엔 못 이뤘어요" : "지금 이대로면 안 돼요"}</b>}
                  {preview && myCreed.met(preview) !== myCreed.met(society) && <span className="text-indigo-200"> → 내가 찬성한 법이 통과되면 {myCreed.met(preview) ? "✔" : "✘"}</span>}
                </p>
              </div>
            )}
          </div>
          <div ref={actionSlotRef} className="order-2 flex flex-col sm:order-3 sm:col-span-2">
          {v.phase === "vote" && (
            <div className={`${PANEL} flex flex-1 flex-col border-indigo-300/40`}>
              <div className={H}>
                <span className="break-keep">{myBallot ? "🗳️ 투표함에 넣었어요 — 모두 넣으면 장막이 걷혀요" : `${VEIL[v.veil].icon} ${veilText(v)} — 이 법에 찬성하나요?`}</span>
                <span className="shrink-0 tabular-nums text-amber-200">
                  {v.ballots.filter(Boolean).length}/{v.seatCount}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {([0, 1] as const).map((i) => (
                  <BillCard key={v.bills[i]} law={lawOf(v.bills[i])} classes={here} hint={v.veil === 0 ? [] : myHint} side={shownBallot.sides[i]} loud={shownBallot.loud === i} voices={v.voices[me] ?? 0} locked={!canVote} onSide={(s) => setSide(i, s)} onLoud={() => toggleLoud(i)} />
                ))}
              </div>
              {canVote && (
                <button type="button" onClick={castVote} className="mt-2 h-12 w-full rounded-xl bg-indigo-500 text-sm font-black text-white shadow-lg transition hover:bg-indigo-400 active:scale-[0.99]">
                  🗳️ 투표함에 넣기{cur.loud !== -1 ? " (📣 두 표)" : ""}
                  {cur.sides.includes(0) && <span className="font-semibold text-indigo-100/80"> · {cur.sides[0] === 0 && cur.sides[1] === 0 ? "둘 다 기권" : "하나는 기권"}</span>}
                </button>
              )}
            </div>
          )}
          {live && <LifePanel g={live} v={v} me={me} step={step} nameOf={nameOf} />}
          </div>
        </div>
      )}

      {ended && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      <Chronicle history={live && step < STEP.done ? v.history.slice(1) : v.history} me={me} />
    </div>
  );
}

function Waiting({ text, done, all }: { text: string; done: number; all: number }) {
  return (
    <div className={`${PANEL} flex flex-1 items-center justify-center text-center text-sm text-white/75`}>
      <p className="break-keep">
        {text}{" "}
        <b className="tabular-nums text-amber-200">
          ({done}/{all})
        </b>
      </p>
    </div>
  );
}

// ───────────────────────── village ─────────────────────────

function Ladder({ v, society, preview, hint, revolted, lived }: { v: GameState; society: Society; preview: Society | null; hint: number[]; revolted: boolean; lived: number | null }) {
  const here = presentClasses(v.comp);
  const era = eraOf(v.era);
  const gap = preview?.gap ?? society.gap;
  const danger = gap >= REVOLT_GAP;
  return (
    <div className={`${PANEL} order-1 ${revolted ? "animate-[vi-shake_0.5s_ease-in-out] border-rose-400/70" : ""}`}>
      <div className={H}>
        <span>🏘️ 마을 — 신분별 수입</span>
        <span className="font-normal text-white/65">{preview ? "지금 → 내가 찬성한 법이 통과되면" : "지금"}</span>
      </div>
      <div className="flex flex-col gap-1">
        {here.map((c) => {
          const mine = hint.includes(c) && v.veil > 0;
          const now = society.income[c];
          const next = preview?.income[c];
          const width = Math.min(100, ((next ?? now) / 18) * 100);
          return (
            <div key={c} className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs ${lived === c ? "bg-amber-400/25 ring-1 ring-amber-300/70" : mine ? "bg-indigo-400/25 ring-1 ring-indigo-300/60" : "bg-black/25"}`}>
              <span className="w-20 shrink-0 font-bold">
                {CLASSES[c].icon} {CLASSES[c].name}
                <span className="font-normal text-white/60"> ×{v.comp[c]}</span>
              </span>
              <span className="relative h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10">
                <span className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-amber-500 to-amber-300 transition-[width] duration-500" style={{ width: `${width}%` }} />
              </span>
              <span className="w-16 shrink-0 text-right font-black tabular-nums">
                {now}
                {next !== undefined && next !== now && <span className={next > now ? "text-emerald-300" : "text-rose-300"}> → {next}</span>}
              </span>
              <span className="w-9 shrink-0 text-center text-[10px] font-bold text-indigo-100">{lived === c ? "나!" : mine ? (hint.length === 1 ? "나!" : "나?") : ""}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-white/75">
        <span title={here.map((c) => `${CLASSES[c].name} ${signed(era.deltas[c])}`).join(", ")}>
          {era.icon} {era.name}
          {era.deltas.some((d) => d !== 0) && (
            <span className="text-white/65">
              {" "}
              ({here
                .filter((c) => era.deltas[c] !== 0)
                .map((c) => `${CLASSES[c].icon}${signed(era.deltas[c])}`)
                .join(" ")})
            </span>
          )}
        </span>
        <span>평균 {one(preview?.avg ?? society.avg)}</span>
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-[11px]" title={`가장 높은 수입과 가장 낮은 수입의 차이가 ${REVOLT_GAP} 이상이면 혁명`}>
        <span className={`shrink-0 font-bold ${danger ? "text-rose-300" : "text-white/75"}`}>
          격차 {gap}/{REVOLT_GAP}
        </span>
        <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/10">
          <span className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ${danger ? "bg-rose-500" : "bg-sky-400"}`} style={{ width: `${Math.min(100, (gap / REVOLT_GAP) * 100)}%` }} />
        </span>
        <span className={`shrink-0 ${danger ? "animate-pulse font-black text-rose-300" : "text-white/60"}`}>🔥 혁명{danger ? "!" : ""}</span>
      </div>
    </div>
  );
}

/** What this generation's hint says. A three-class village has no "one of three" step. */
function veilText(v: GameState): string {
  return v.veil === 1 && presentClasses(v.comp).length === 3 ? VEIL[2].text : VEIL[v.veil].text;
}

function VeilStrip({ v, lifted }: { v: GameState; lifted: boolean }) {
  const veil = VEIL[v.veil];
  const text = lifted ? "장막이 걷혔어요" : veilText(v);
  return (
    <div className={`${PANEL} py-2`}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-bold">
          {lifted ? "☀️" : veil.icon} {lifted ? "탄생" : veil.name}
        </span>
        <span className="flex gap-0.5" aria-label={`${v.options.generations}세대 중 ${v.gen + 1}세대`}>
          {VEIL_SCHEDULE[v.options.generations].map((lv, i) => (
            <span key={i} className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${i === v.gen ? "bg-indigo-400/60 ring-1 ring-white/60" : i < v.gen ? "opacity-35" : "bg-white/5"}`} title={`${i + 1}세대: ${VEIL[lv].name}`}>
              {VEIL[lv].icon}
            </span>
          ))}
        </span>
      </div>
      <p className="mt-0.5 break-keep text-[11px] text-white/75">{text}</p>
    </div>
  );
}

function LawBook({ laws, leaving }: { laws: number[]; leaving: number[] }) {
  return (
    <div className={`${PANEL} py-2`}>
      <div className="mb-1 flex items-center justify-between text-xs font-bold text-indigo-100/80">
        <span>📜 시행 중인 법</span>
        <span className="font-normal text-white/60">
          {laws.length}/{LAW_SLOTS}칸
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {laws.length === 0 && <span className="text-[11px] text-white/60">아직 아무 법도 없어요</span>}
        {laws.map((id) => {
          const law = lawOf(id);
          const out = leaving.includes(id);
          return (
            <span key={id} className={`rounded-full border px-2 py-0.5 text-[11px] ${out ? "border-rose-300/60 text-white/50 line-through" : "border-white/15 bg-white/5"}`} title={CLASSES.map((c) => `${c.name} ${signed(law.deltas[c.id])}`).join(", ")}>
              {LEANS[law.lean].icon} {law.name}
            </span>
          );
        })}
      </div>
      {leaving.length > 0 && <p className="mt-1 break-keep text-[10px] text-rose-200">법전이 가득 차서, 통과되면 가장 오래된 법이 사라져요</p>}
    </div>
  );
}

// ───────────────────────── creed + ballot ─────────────────────────

function CreedPanel({ v, onPick }: { v: GameState; onPick: (creed: number) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  return (
    <div className={`${PANEL} border-indigo-300/40`}>
      <div className={H}>
        <span className="break-keep">🕯️ 어떤 사회가 좋은 사회일까요? 끝까지 비밀로 간직할 신념을 하나 고르세요</span>
      </div>
      <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="신념">
        {CREEDS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={sel === c.id}
            onClick={() => {
              getVeilOfIgnoranceSound().play("creed");
              setSel(c.id);
            }}
            className={`flex min-h-12 items-center gap-2.5 rounded-xl border-2 px-2.5 py-1.5 text-left transition active:scale-[0.99] ${sel === c.id ? "border-indigo-300 bg-indigo-400/25" : "border-white/10 bg-white/5 hover:border-white/30"}`}
          >
            <span className="text-2xl">{c.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block break-keep text-sm font-black">
                {c.name} <span className="text-[11px] font-normal text-white/60">{c.thinker}</span>
              </span>
              <span className="block break-keep text-[11px] text-white/75">“{c.motto}”</span>
              <span className="block break-keep text-[11px] font-semibold text-amber-200">
                세대마다 {c.goal}이면 +{c.points}점
              </span>
            </span>
          </button>
        ))}
      </div>
      <p className="mt-1.5 break-keep text-[11px] text-white/65">
        우리 마을 {v.seatCount}명:{" "}
        {presentClasses(v.comp)
          .map((c) => `${CLASSES[c].icon}${CLASSES[c].name} ${v.comp[c]}명(수입 ${CLASSES[c].base})`)
          .join(" · ")}
      </p>
      <button type="button" disabled={sel === null} onClick={() => sel !== null && onPick(sel)} className="mt-2 h-12 w-full rounded-xl bg-indigo-500 text-sm font-black text-white transition hover:bg-indigo-400 active:scale-[0.99] disabled:opacity-40">
        {sel === null ? "신념을 하나 고르세요" : `${creedOf(sel).icon} ${creedOf(sel).name}(으)로 살아가기`}
      </button>
    </div>
  );
}

function BillCard({ law, classes, hint, side, loud, voices, locked, onSide, onLoud }: { law: Law; classes: number[]; hint: number[]; side: Side; loud: boolean; voices: number; locked: boolean; onSide: (s: Side) => void; onLoud: () => void }) {
  const lean = LEANS[law.lean];
  return (
    <div className={`flex flex-col rounded-xl border-2 bg-[#f4ecd8] p-2 text-slate-900 transition ${side === 1 ? "border-emerald-500" : side === -1 ? "border-rose-500" : "border-transparent"}`}>
      <div className="flex items-center justify-between gap-1">
        <span className="text-sm font-black">
          <span className="text-lg">{law.icon}</span> {law.name}
        </span>
        <span className="shrink-0 rounded-full bg-slate-900/10 px-2 py-0.5 text-[10px] font-bold">
          {lean.icon} {lean.label}
        </span>
      </div>
      <p className="mt-0.5 min-h-8 break-keep text-[11px] italic leading-4 text-slate-700">“{law.question}”</p>
      <div className="mt-1 grid gap-1" style={{ gridTemplateColumns: `repeat(${classes.length}, minmax(0, 1fr))` }}>
        {classes.map((c) => {
          const d = law.deltas[c];
          return (
            <div key={c} className={`rounded-lg py-1 text-center ${hint.includes(c) ? "bg-indigo-600/20 ring-2 ring-indigo-600" : "bg-slate-900/5"}`}>
              <div className="text-[10px] leading-3 text-slate-700">
                {CLASSES[c].icon}
                <br />
                {CLASSES[c].name}
              </div>
              <div className={`text-sm font-black tabular-nums ${d > 0 ? "text-emerald-700" : d < 0 ? "text-rose-700" : "text-slate-500"}`}>{signed(d)}</div>
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-1">
        <button type="button" disabled={locked} aria-pressed={side === 1} onClick={() => onSide(1)} className={`h-11 flex-1 rounded-lg border-2 text-sm font-black transition active:scale-95 ${side === 1 ? "border-emerald-700 bg-emerald-700 text-white" : "border-emerald-700/50 text-emerald-800 disabled:opacity-40"}`}>
          ⭕ 찬성
        </button>
        <button type="button" disabled={locked} aria-pressed={side === -1} onClick={() => onSide(-1)} className={`h-11 flex-1 rounded-lg border-2 text-sm font-black transition active:scale-95 ${side === -1 ? "border-rose-700 bg-rose-700 text-white" : "border-rose-700/50 text-rose-800 disabled:opacity-40"}`}>
          ❌ 반대
        </button>
        <button
          type="button"
          disabled={locked || (!loud && (voices <= 0 || side === 0))}
          aria-pressed={loud}
          aria-label={`목소리 높이기, 두 표로 셈 (남은 ${voices})`}
          title="목소리 높이기 — 이 투표를 두 표로 세요. 안 쓰고 남기면 1점"
          onClick={onLoud}
          className={`h-11 w-12 shrink-0 rounded-lg border-2 text-xs font-black transition active:scale-95 ${loud ? "border-amber-600 bg-amber-400 text-slate-900" : "border-slate-500/50 text-slate-700 disabled:opacity-35"}`}
        >
          📣×2
        </button>
      </div>
    </div>
  );
}

// ───────────────────────── life: count, veil, incomes ─────────────────────────

function CountRow({ g, i, step, nameOf }: { g: Generation; i: 0 | 1; step: number; nameOf: (s: Seat) => string }) {
  const law = lawOf(g.bills[i]);
  const open = step >= (i === 0 ? STEP.countA : STEP.countB);
  const result = step >= (i === 0 ? STEP.resultA : STEP.resultB);
  const side = (want: Side) => g.ballots.map((b, seat) => ({ b, seat })).filter((x) => x.b.sides[i] === want);
  const chips = (want: Side) =>
    side(want).map(({ b, seat }) => (
      <span key={seat} className="inline-flex animate-[vi-pop_0.35s_ease-out_both] items-center" style={{ animationDelay: `${seat * 60}ms` }} title={nameOf(seat)}>
        <SeatDot seat={seat} />
        {b.loud === i && <span className="text-[11px]">📣</span>}
      </span>
    ));
  return (
    <div className={`relative rounded-xl bg-black/25 px-2 py-1.5 text-xs transition-opacity ${open ? "" : "opacity-40"}`}>
      <div className="flex items-center justify-between gap-2 pr-16 font-bold">
        <span className="truncate">
          {law.icon} {law.name}
        </span>
      </div>
      <div className="mt-1 grid min-h-6 grid-cols-2 gap-1">
        <span className="flex flex-wrap items-center gap-0.5">
          <b className="mr-0.5 text-emerald-300">⭕{result ? g.tallies[i].yes : ""}</b>
          {open && chips(1)}
        </span>
        <span className="flex flex-wrap items-center gap-0.5">
          <b className="mr-0.5 text-rose-300">❌{result ? g.tallies[i].no : ""}</b>
          {open && chips(-1)}
        </span>
      </div>
      {result && (
        <span className={`absolute right-2 top-1.5 animate-[vi-stamp_0.35s_ease-out] rounded-md border-2 px-1.5 text-xs font-black ${g.passed[i] ? "-rotate-3 border-emerald-300 text-emerald-300" : "-rotate-3 border-rose-300 text-rose-300"}`}>{g.passed[i] ? "통과" : g.tallies[i].yes === g.tallies[i].no ? "동수 부결" : "부결"}</span>
      )}
    </div>
  );
}

function LifePanel({ g, v, me, step, nameOf }: { g: Generation; v: GameState; me: Seat; step: number; nameOf: (s: Seat) => string }) {
  const born = CLASSES[g.born[me]] ?? CLASSES[2];
  const creed = v.creeds[me] >= 0 ? creedOf(v.creeds[me]) : null;
  const met = creed?.met(g.society) ?? false;
  const lifted = step >= STEP.birth;
  const paid = step >= STEP.income;
  const last = g.gen + 1 >= v.options.generations;
  return (
    <div className={`${PANEL} flex flex-1 flex-col gap-2 border-amber-300/30`}>
      <div className="grid gap-1.5 sm:grid-cols-2">
        <CountRow g={g} i={0} step={step} nameOf={nameOf} />
        <CountRow g={g} i={1} step={step} nameOf={nameOf} />
      </div>
      {/* the veil: two curtains over the birth card */}
      <div className="relative flex min-h-40 flex-1 flex-col items-center justify-center overflow-hidden rounded-xl bg-gradient-to-b from-[#3b3163] to-[#1a1530] p-2 text-center">
        <div className={lifted ? "" : "invisible"} role="status" aria-live="polite">
          <div className="text-5xl">{born.icon}</div>
          <div className="mt-0.5 break-keep text-base font-black">
            나는 {born.name}
            {born.name === "부자" || born.name === "농부" || born.name === "환자" ? "로" : "으로"} 태어났어요
          </div>
          <div className={paid ? "animate-[vi-in_0.3s_ease-out]" : "invisible"}>
            <p className="text-sm">
              이번 생의 수입 <b className="text-lg text-amber-200">🪙 +{g.incomes[me]}</b>
              {g.heard.includes(me) && <span className="ml-1.5 text-xs text-indigo-100">📣 가장 낮은 곳의 목소리 +1</span>}
            </p>
            {g.society.revolt && <p className="mt-0.5 break-keep text-xs font-black text-rose-300">🔥 혁명! 격차가 {g.society.gap}까지 벌어져 가장 부유한 신분은 0, 나머지는 −1</p>}
          </div>
          {creed && (
            <p className={`mt-0.5 break-keep text-xs ${step >= STEP.done ? "animate-[vi-in_0.3s_ease-out]" : "invisible"} ${met ? "font-bold text-emerald-300" : "text-white/65"}`}>
              {creed.icon} {creed.name}의 바람({creed.goal}) {met ? `✔ +${creed.points}` : "✘ 이번엔 이루지 못했어요"}
            </p>
          )}
        </div>
        <div className={`absolute inset-y-0 left-0 w-1/2 bg-[repeating-linear-gradient(90deg,#5b54a3_0_10px,#4a4490_10px_20px)] ${lifted ? "animate-[vi-veilL_1.1s_ease-in_forwards]" : ""}`} aria-hidden />
        <div className={`absolute inset-y-0 right-0 w-1/2 bg-[repeating-linear-gradient(90deg,#4a4490_0_10px,#5b54a3_10px_20px)] ${lifted ? "animate-[vi-veilR_1.1s_ease-in_forwards]" : ""}`} aria-hidden />
        {!lifted && <span className="relative rounded-full bg-black/50 px-3 py-1 text-xs font-bold">🎭 누구로 태어날까…</span>}
      </div>
      <div className={`flex flex-wrap justify-center gap-1 ${paid ? "" : "invisible"}`}>
        {g.born.map((c, seat) => (
          <span key={seat} className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] ${seat === me ? "bg-amber-400/25" : "bg-black/25"}`}>
            <SeatDot seat={seat} />
            <span className="max-w-16 truncate">{seat === me ? "나" : nameOf(seat)}</span>
            {CLASSES[c].icon}
            <b className="tabular-nums text-amber-200">+{g.incomes[seat]}</b>
          </span>
        ))}
      </div>
      <p className="text-center text-[11px] text-white/60">{last ? "마지막 세대였어요. 곧 모두의 신념이 드러나요…" : "잠시 후 다음 세대가 시작돼요…"}</p>
    </div>
  );
}

// ───────────────────────── log, coach, ending ─────────────────────────

function Chronicle({ history, me }: { history: Generation[]; me: Seat }) {
  return (
    <div className={`${PANEL} relative`}>
      <div className={H}>📖 마을 연대기</div>
      <ul className="flex flex-col gap-0.5 text-[11px] text-white/80">
        {history.length === 0 && <li className="text-white/60">아직 아무 역사도 없어요. 첫 법을 함께 정해 보세요.</li>}
        {history.map((g) => (
          <li key={g.gen} className="break-keep">
            <b>{g.gen + 1}세대</b> {eraOf(g.era).icon} {g.bills.map((b, i) => `${lawOf(b).name} ${g.passed[i] ? "통과" : "부결"}(${g.tallies[i].yes}:${g.tallies[i].no})`).join(" · ")}
            {g.society.revolt && " · 🔥 혁명"}
            {g.born[me] !== undefined && ` · 나는 ${CLASSES[g.born[me]].icon}${CLASSES[g.born[me]].name} +${g.incomes[me]}`}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="relative rounded-2xl border border-indigo-300/40 bg-indigo-400/15 p-2.5 text-[12px] text-indigo-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🎭 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="h-8 w-8 rounded-full text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 break-keep pl-4">
        <li>
          <b>누구로 태어날지 모른 채</b> 법 두 장에 투표해요. 카드의 숫자는 그 신분의 수입이 얼마나 변하는지예요.
        </li>
        <li>
          투표가 끝나면 장막이 걷히고, 태어난 신분의 <b>수입만큼 점수</b>를 얻어요. 세대가 지날수록 힌트가 또렷해져요.
        </li>
        <li>
          내 <b>신념</b>이 이뤄진 세대마다 비밀 점수를 받아요. 격차가 {REVOLT_GAP} 이상이면 🔥 혁명!
        </li>
        <li>📣 목소리는 한 투표를 두 표로 만들어요. 남기면 하나에 1점. 말은 자유예요 — 거짓말도요.</li>
      </ul>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  const myRank = ranks.find((r) => r.seat === me)?.rank ?? 0;
  const [seat, setSeat] = useState<Seat>(me);
  const p = profileOf(v, seat);
  const creed = creedOf(v.creeds[seat]);
  const lives = [...v.history].reverse();
  return (
    <div className={`${PANEL} relative ${myRank === 1 ? "border-amber-300/60" : "border-white/20"}`}>
      <div className="text-center">
        <div className="text-4xl">{myRank === 1 ? "🏆" : "🎭"}</div>
        <div className="mt-1 text-lg font-black">{myRank === 1 ? "가장 잘 살아 낸 사람!" : `${v.options.generations}세대가 끝났어요 — ${myRank}위`}</div>
        <p className="break-keep text-xs text-white/70">총점 = 🪙 수입 + 신념 점수 + 📣 남은 목소리. 이름을 누르면 그 사람의 성향 카드가 보여요.</p>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        {ranks.map((r) => {
          const c = creedOf(v.creeds[r.seat]);
          return (
            <button
              key={r.seat}
              type="button"
              aria-pressed={seat === r.seat}
              onClick={() => {
                getVeilOfIgnoranceSound().play("ui");
                setSeat(r.seat);
              }}
              className={`flex min-h-9 items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs ${seat === r.seat ? "bg-indigo-400/30 ring-1 ring-indigo-300/70" : "bg-black/25"}`}
            >
              <span className="flex min-w-0 items-center gap-1 font-bold">
                <span className="w-5 text-center">{r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : r.rank}</span>
                <SeatDot seat={r.seat} /> <span className="truncate">{r.seat === me ? "나" : nameOf(r.seat)}</span>
                <span title={c.name}>{c.icon}</span>
              </span>
              <span className="flex shrink-0 gap-1.5 tabular-nums text-white/80">
                <span title="수입">🪙{r.wealth}</span>
                <span title={`신념 점수 (${c.name})`}>
                  {c.icon}+{r.creed}
                </span>
                <span title="남은 목소리">📣+{r.voices}</span>
                <b className="text-amber-200">{r.total}점</b>
              </span>
            </button>
          );
        })}
      </div>

      {/* the philosophy card */}
      <div key={seat} className="mt-2.5 animate-[vi-in_0.3s_ease-out] rounded-xl border-2 border-[#c9b68a] bg-[#f4ecd8] p-3 text-slate-900">
        <div className="flex items-center gap-2.5">
          <span className="text-4xl">{p.icon}</span>
          <div className="min-w-0">
            <p className="break-keep text-[11px] font-bold text-slate-600">
              {seat === me ? "나" : nameOf(seat)}의 철학 성향 카드 · 신념 {creed.icon} {creed.name}
            </p>
            <p className="break-keep text-base font-black">{p.title}</p>
          </div>
        </div>
        <p className="mt-1 break-keep text-xs text-slate-700">{p.text}</p>
        <ul className="mt-1.5 list-disc space-y-0.5 break-keep pl-4 text-xs">
          {p.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-1 text-[11px]">
          {lives.map((g) => (
            <span key={g.gen} className="rounded-full bg-slate-900/10 px-2 py-0.5">
              {g.gen + 1}세대 {CLASSES[g.born[seat]].icon}
              {CLASSES[g.born[seat]].name} <b>+{g.incomes[seat]}</b>
            </span>
          ))}
        </div>
      </div>

      <p className="mt-2 break-keep text-center text-xs text-white/75">
        💬 이야기해 봐요: 다시 1세대로 돌아간다면, “{lawOf(lives[0]?.bills[0] ?? 0).name}”에 똑같이 투표할까요?
      </p>
      <button onClick={onGameEnd} className="mt-2 h-12 w-full rounded-xl bg-amber-400 text-sm font-bold text-slate-900 hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
