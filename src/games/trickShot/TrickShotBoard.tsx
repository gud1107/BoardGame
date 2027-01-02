"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  accuracyOf,
  computeRankings,
  maxTotal,
  MODE_INFO,
  phaseMs,
  shareText,
  stageOf,
  TIER_INFO,
  tierOf,
  titles,
  type Move,
  type RoundReport,
  type Seat,
  type ShotState,
} from "./engine";
import { KIND_INFO } from "./stages";
import StageCanvas from "./StageCanvas";
import { getTrickShotSound, trickShotCues } from "./trickShotSound";
import RulebookModal from "./RulebookModal";
import SeatName from "@/games/shared/bot/SeatName";

const PANEL = "rounded-2xl border border-white/10 bg-white/[0.04] p-3 light:border-slate-200 light:bg-white light:shadow-sm";

const CSS = `
@keyframes ts-pop { 0% { transform: scale(.5); opacity: 0 } 70% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
@keyframes ts-rise { 0% { transform: translateY(10px); opacity: 0 } 100% { transform: translateY(0); opacity: 1 } }
@keyframes ts-count { 0% { transform: scale(2.2); opacity: 0 } 30% { transform: scale(1); opacity: 1 } 100% { transform: scale(.9); opacity: .9 } }
@keyframes ts-bar { from { width: 0 } }
.ts-pop { animation: ts-pop .45s ease-out both }
.ts-rise { animation: ts-rise .35s ease-out both }
@media (prefers-reduced-motion: reduce) { .ts-pop, .ts-rise, .ts-anim { animation: none !important } }
`;

interface Props {
  state: ShotState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  connectedSeats: Set<Seat>;
  botSeats: Set<Seat>;
  phaseStart: number;
  nowMs: number;
  /** What I committed this stage (kept by the room for the reveal), if anything. */
  myCommitted: Move | null;
  onCommit: (m: Move) => void;
  /** Current stage result a few times a second, so the room can lock it in when time runs out. */
  onDraft?: (step: number, m: Move) => void;
  onGameEnd: () => void;
}

function stars(lv: number) {
  const n = 1 + Math.round(lv * 4);
  return "★".repeat(n) + "☆".repeat(5 - n);
}

export default function TrickShotBoard({ state, viewerSeat, names, connectedSeats, botSeats, phaseStart, nowMs, myCommitted, onCommit, onDraft, onGameEnd }: Props) {
  const [rules, setRules] = useState(false);
  const [copied, setCopied] = useState(false);
  const name = useCallback((s: Seat) => (s === viewerSeat ? "나" : (names[s] ?? `${s + 1}번`)), [names, viewerSeat]);

  const playing = viewerSeat >= 0 && viewerSeat < state.playerCount;
  const ended = state.phase === "ended";
  const spec = stageOf(state, Math.min(state.round, state.options.rounds));
  const info = KIND_INFO[spec.kind];
  const ms = phaseMs(state);
  const remain = ended ? 0 : Math.max(0, phaseStart + ms - nowMs);
  const left = Math.ceil(remain / 1000);
  const frac = ms ? Math.max(0, Math.min(1, remain / ms)) : 0;

  const iCommitted = playing && (state.commits[viewerSeat] !== null || !!myCommitted);
  const shooting = playing && state.phase === "make" && !iCommitted;
  useSuiteBgm(getTrickShotSound, !ended, shooting && left <= 14 ? 1 : 0);
  const classify = useMemo(() => trickShotCues(viewerSeat), [viewerSeat]);
  useSoundCues(state, getTrickShotSound, classify);

  useEffect(() => {
    if (state.phase === "ready" && left > 0 && left <= 3) getTrickShotSound().play("count");
  }, [left, state.phase]);

  const stageKey = `${state.seed}-${state.round}`;
  const onDone = useCallback(
    (m: Move) => {
      if (shooting) onCommit(m);
    },
    [shooting, onCommit],
  );
  const draft = useCallback((m: Move) => onDraft?.(state.step, m), [onDraft, state.step]);

  const rankings = computeRankings(state);
  const r = state.phase === "resolved" || ended ? state.last : null;
  const lockedCount = state.commits.filter((c) => c !== null).length;
  const title = ended ? titles(state) : null;

  let overlay: React.ReactNode = null;
  if (state.phase === "ready") {
    overlay = (
      <div key={`intro${state.round}`} className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 p-5 text-center text-white backdrop-blur-[2px]">
        <span className="ts-pop text-[11px] font-black tracking-[0.3em] text-amber-300">STAGE {state.round}</span>
        <span className="ts-pop text-6xl drop-shadow-lg" aria-hidden>
          {info.icon}
        </span>
        <b className="ts-pop text-3xl font-black drop-shadow">{info.name}</b>
        <span className="text-xs tracking-widest text-amber-200" aria-label={`난이도 ${1 + Math.round(spec.lv * 4)} / 5`}>
          {stars(spec.lv)}
        </span>
        <p className="ts-rise max-w-[17rem] break-keep text-sm font-bold">{info.goal}</p>
        <p className="ts-rise max-w-[17rem] break-keep text-xs text-white/75">⚠️ {info.warn}</p>
        <p className="text-[11px] text-white/60">{info.aim === "aim" ? "👆 쏘고 싶은 곳을 탭 / 클릭" : "👆 아무 데나 탭 · 스페이스바 = 발사"}</p>
        {left <= 3 && left > 0 && (
          <b key={left} className="ts-anim mt-1 text-7xl font-black text-white drop-shadow-[0_4px_0_rgba(0,0,0,.6)]" style={{ animation: "ts-count .9s ease-out both" }}>
            {left}
          </b>
        )}
      </div>
    );
  } else if (state.phase === "make" && !playing) {
    overlay = <div className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs font-bold text-white">👀 관전 중 — 다들 쏘는 중이에요 ({lockedCount}/{state.playerCount})</div>;
  } else if (state.phase === "make" && iCommitted) {
    overlay = (
      <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-black/70 px-3 py-2 text-center text-xs font-bold text-white">
        🔒 결과 제출! 다른 사람 기다리는 중 ({lockedCount}/{state.playerCount}) · {left}초
      </div>
    );
  } else if (state.phase === "reveal") {
    overlay = <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-black/70 px-3 py-2 text-center text-xs font-bold text-white">🥁 모두의 점수를 펼치는 중…</div>;
  }

  return (
    <div className="flex flex-col gap-3">
      <style>{CSS}</style>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 px-2.5 py-1 text-xs font-black text-black">🔫 트릭샷 쇼</span>
        <span className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] font-bold text-white/70 light:border-slate-300 light:text-slate-600">
          {MODE_INFO[state.options.mode].icon} {MODE_INFO[state.options.mode].label}
        </span>
        <span className="text-xs text-white/60 light:text-slate-500">
          스테이지 {Math.min(state.round, state.options.rounds)} / {state.options.rounds}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <SuiteSoundHud suite={getTrickShotSound} icon="🔫" label="Showtime Shootout" preview="headshot" />
          <button data-bar-dup="rules" onClick={() => setRules(true)} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white/70 light:border-slate-300 light:text-slate-600">
            📖 룰북
          </button>
        </div>
      </div>

      {!ended && (
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10 light:bg-slate-200" aria-hidden>
          <div className={`h-full rounded-full ${state.phase === "make" ? (left <= 5 ? "bg-rose-400" : "bg-amber-400") : "bg-white/30 light:bg-slate-400"}`} style={{ width: `${frac * 100}%`, transition: "width .2s linear" }} />
        </div>
      )}

      {(state.phase === "ready" || state.phase === "make" || state.phase === "reveal") && (
        <StageCanvas key={stageKey} spec={spec} running={shooting} onDone={onDone} onDraft={draft} overlay={overlay} />
      )}

      {r && <RoundResult key={r.round} r={r} state={state} name={name} viewerSeat={viewerSeat} />}

      <div className={PANEL}>
        <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {rankings.map((row) => {
            const seat = row.seat;
            const locked = state.phase === "make" && state.commits[seat] !== null;
            return (
              <li key={seat} className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs ${seat === viewerSeat ? "border-amber-400/60" : "border-white/10 light:border-slate-200"}`}>
                <b className="w-6 shrink-0 text-center text-[11px] text-white/50 light:text-slate-400">{row.rank === 1 && state.playerCount > 1 && row.score > 0 ? "👑" : `${row.rank}`}</b>
                <span className="min-w-0 flex-1 truncate font-bold text-white light:text-slate-900">
                  <SeatName>{name(seat)}</SeatName>
                  {!connectedSeats.has(seat) && !botSeats.has(seat) && " 📡"}
                </span>
                {state.phase === "make" && <span title={locked ? "끝냄" : "쏘는 중"}>{locked ? "🔒" : "🔫"}</span>}
                <b className="w-10 text-right tabular-nums text-amber-100 light:text-amber-700">{row.score}</b>
              </li>
            );
          })}
        </ul>
      </div>

      {ended && (
        <div className={`${PANEL} flex flex-col gap-3 text-center`}>
          <h3 className="text-lg font-black text-white light:text-slate-900">🏁 트릭샷 쇼 끝!</h3>
          <ol className="flex flex-col gap-1 text-sm">
            {rankings.map((row) => {
              const acc = accuracyOf(state, row.seat);
              return (
                <li key={row.seat} className="flex items-center justify-center gap-2">
                  <b className="w-8 text-right">{row.rank === 1 && state.playerCount > 1 ? "👑" : `${row.rank}위`}</b>
                  <span className="w-24 truncate text-left text-white light:text-slate-900"><SeatName>{name(row.seat)}</SeatName></span>
                  <span className="w-16 text-right text-xs text-white/50 light:text-slate-500">🎯 {acc === null ? "—" : `${Math.round(acc * 100)}%`}</span>
                  <b className="w-20 text-right tabular-nums">
                    {row.score}
                    <span className="text-[11px] font-normal text-white/50 light:text-slate-500"> / {maxTotal(state)}</span>
                  </b>
                </li>
              );
            })}
          </ol>
          {playing && (
            <div className="flex flex-wrap justify-center gap-1 text-lg" aria-label="스테이지별 결과">
              {state.history.map((h) => (
                <span key={h.round} title={`${KIND_INFO[h.stage.kind].name} ${h.points[viewerSeat]}점`} className="rounded-lg bg-black/20 px-1.5 py-0.5 light:bg-slate-100">
                  {KIND_INFO[h.stage.kind].icon}
                  <span className="text-xs">{h.moves[viewerSeat] ? TIER_INFO[tierOf(h.points[viewerSeat])].square : "⬛"}</span>
                </span>
              ))}
            </div>
          )}
          {title && (title.sharp !== null || title.heads !== null || title.saves !== null) && (
            <div className="flex flex-wrap justify-center gap-2 text-xs">
              {title.sharp !== null && <span className="rounded-full border border-sky-400/40 bg-sky-500/10 px-3 py-1 text-sky-100 light:text-sky-800">🎯 명사수 — {name(title.sharp)}</span>}
              {title.heads !== null && <span className="rounded-full border border-rose-400/40 bg-rose-500/10 px-3 py-1 text-rose-100 light:text-rose-800">💀 헤드헌터 — {name(title.heads)}</span>}
              {title.saves !== null && <span className="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3 py-1 text-emerald-100 light:text-emerald-800">🛟 구조대장 — {name(title.saves)}</span>}
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            {playing && (
              <button
                className="flex-1 rounded-xl border border-white/15 px-4 py-3 text-sm font-bold text-white/80 hover:border-white/30 light:border-slate-300 light:text-slate-700"
                onClick={() => {
                  void navigator.clipboard?.writeText(shareText(state, viewerSeat)).then(() => setCopied(true));
                }}
              >
                {copied ? "✅ 복사했어요" : "📋 결과 복사"}
              </button>
            )}
            <button className="flex-1 rounded-xl bg-amber-600 px-4 py-3 text-sm font-black text-white hover:bg-amber-500" onClick={onGameEnd}>
              🏁 결과 저장하고 마치기
            </button>
          </div>
        </div>
      )}

      {rules && <RulebookModal onClose={() => setRules(false)} />}
    </div>
  );
}

function RoundResult({ r, state, name, viewerSeat }: { r: RoundReport; state: ShotState; name: (s: Seat) => string; viewerSeat: Seat }) {
  const info = KIND_INFO[r.stage.kind];
  const rows = r.points.map((p, seat) => ({ seat, p, m: r.moves[seat], rank: r.ranks[seat] })).sort((a, b) => b.p - a.p || a.seat - b.seat);
  const mine = viewerSeat >= 0 && viewerSeat < state.playerCount ? r.moves[viewerSeat] : null;
  return (
    <div className={`${PANEL} ts-rise flex flex-col gap-2`}>
      <div className="flex items-center gap-2">
        <span className="text-2xl" aria-hidden>
          {info.icon}
        </span>
        <b className="text-sm text-white light:text-slate-900">
          스테이지 {r.round} · {info.name}
        </b>
        {mine && (
          <span className="ml-auto rounded-full bg-black/25 px-2 py-0.5 text-xs font-black text-white light:bg-slate-100 light:text-slate-800">
            {TIER_INFO[tierOf(mine.pts)].icon} {TIER_INFO[tierOf(mine.pts)].label}
          </span>
        )}
      </div>
      <ul className="flex flex-col gap-1">
        {rows.map((row, i) => (
          <li key={row.seat} className="ts-rise flex items-center gap-2 text-xs" style={{ animationDelay: `${i * 90}ms` }}>
            <b className="w-5 text-center">{row.rank === 1 && rows.length > 1 ? "🥇" : row.rank === 2 ? "🥈" : row.rank === 3 ? "🥉" : (row.rank ?? "—")}</b>
            <span className={`w-16 truncate font-bold ${row.seat === viewerSeat ? "text-amber-200 light:text-amber-700" : "text-white light:text-slate-900"}`}><SeatName>{name(row.seat)}</SeatName></span>
            <div className="h-3 flex-1 overflow-hidden rounded-full bg-white/10 light:bg-slate-200">
              <div className={`h-full rounded-full ${row.m?.clear ? "bg-emerald-400" : "bg-amber-400"}`} style={{ width: `${row.p}%`, animation: "ts-bar .8s ease-out both" }} />
            </div>
            <b className="w-8 text-right tabular-nums text-white light:text-slate-900">{row.m ? row.p : "—"}</b>
            <span className="hidden w-32 shrink-0 text-[10px] text-white/50 sm:inline light:text-slate-500">
              {row.m ? `🎯${row.m.hits}/${row.m.shots}${row.m.heads ? ` 💀${row.m.heads}` : ""}${row.m.saves ? ` 🛟${row.m.saves}` : ""}${row.m.oops ? ` ⚠️${row.m.oops}` : ""}` : "미제출"}
            </span>
          </li>
        ))}
      </ul>
      {mine && (
        <p className="text-center text-[11px] text-white/55 light:text-slate-500">
          내 기록: 🎯 {mine.hits}/{mine.shots} 명중{mine.heads ? ` · 💀 ${mine.heads}` : ""}
          {mine.saves ? ` · 🛟 구출 ${mine.saves}` : ""}
          {mine.oops ? ` · ⚠️ 아군 사격 ${mine.oops}` : ""}
          {mine.clear ? " · ✅ 클리어" : ""}
        </p>
      )}
    </div>
  );
}
