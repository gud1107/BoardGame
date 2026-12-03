"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { Frame3D, Loading3D, preferLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import { resolveLook } from "@/lib/character/avatar";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { COL_NAMES, COL_SHORT, COLS, ROWS, SEAT_COLORS, SEAT_GLYPHS, SUBJECTS, TUNING } from "./data";
import {
  activeStudents,
  beatClock,
  colOf,
  computeRankings,
  noteTargets,
  pendingSeats,
  proctorMoveError,
  proctorOf,
  studentMoveError,
  subjectOf,
  suspicionOf,
  type BeatRecord,
  type CatchBy,
  type EngineAction,
  type GameState,
  type PeriodResult,
  type Seat,
  type StudentMove,
  type Watch,
} from "./engine";
import { examIntensity, examSoundCues, getCheatExamSound } from "./cheatExamSound";

const CheatExamClassroom3D = dynamic(() => import("./three/CheatExamClassroom3D"), { ssr: false, loading: () => <Loading3D /> });

/**
 * 제1교시 부정행위 board. Always renders the viewer's own `examView` — never
 * anyone else's secrets. The classroom panel is always dark (a night-blue exam
 * hall), so nothing inside it carries `light:` overrides.
 */

interface Props {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (a: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const CATCH_LABEL: Record<CatchBy, string> = { watch: "🔦 현행범", accuse: "🚨 적발", search: "🎒 소지품 검사", hallway: "🚶 복도에서" };

function watchLabel(w: Watch, nameOf: (s: Seat) => string): string {
  switch (w.kind) {
    case "col":
      return `🔦 ${COL_NAMES[w.col]} 집중 감시`;
    case "front":
      return "🧑‍🏫 교탁에서 훑어봄";
    case "hallway":
      return "🚶 복도 순찰";
    case "search":
      return `🎒 ${nameOf(w.target)} 소지품 검사`;
  }
}

const MOVE_EMOJI = (m: string): string => {
  const recv = m.endsWith("+recv") ? "📨" : "";
  const k = m.replace("+recv", "");
  if (k === "solve+") return `✅${recv}`;
  if (k === "solve-") return `❌${recv}`;
  if (k === "peek") return `👀${recv}`;
  if (k.startsWith("note>")) return `📝${SEAT_GLYPHS[Number(k.slice(5))] ?? ""}${recv}`;
  if (k === "eraser") return `🧴${recv}`;
  if (k === "toilet") return `🚻${recv}`;
  if (k === "out") return "🚫";
  return k;
};

function moveLabel(m: StudentMove | null, nameOf: (s: Seat) => string): string {
  if (!m) return "?";
  switch (m.kind) {
    case "solve":
      return "✏️ 풀기";
    case "peek":
      return "👀 훔쳐보기";
    case "note":
      return `📝 쪽지 → ${nameOf(m.target)}`;
    case "eraser":
      return "🧴 지우개 메모";
    case "toilet":
      return "🚻 화장실";
  }
}

function grade(score: number, best: number): string {
  if (best <= 0) return "5등급";
  const r = score / best;
  return r >= 0.95 ? "1등급" : r >= 0.85 ? "2등급" : r >= 0.72 ? "3등급" : r >= 0.6 ? "4등급" : r >= 0.45 ? "5등급" : r >= 0.3 ? "6등급" : r >= 0.15 ? "7등급" : r >= 0 ? "8등급" : "9등급";
}

function SeatBadge({ seat, size = "sm" }: { seat: Seat; size?: "sm" | "lg" }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-black text-slate-900 ${size === "lg" ? "h-7 w-7 text-sm" : "h-5 w-5 text-[11px]"}`}
      style={{ background: SEAT_COLORS[seat] }}
      aria-hidden
    >
      {SEAT_GLYPHS[seat]}
    </span>
  );
}

export default function CheatExamBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: Props) {
  const sound = getCheatExamSound;
  useSoundCues(v, sound, examSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", examIntensity(v));

  const nameOf = (s: Seat) => names[s] ?? `${s + 1}번`;
  const subj = subjectOf(v);
  const proctor = proctorOf(v);
  const iAmProctor = me === proctor;
  const pending = pendingSeats(v);
  const myTurn = pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const lastRecord: BeatRecord | undefined = v.records[v.records.length - 1];
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound]);

  // a big stamp when *I* get caught / wrongly accused
  const [flash, setFlash] = useState<string | null>(null);
  const recordKey = `${v.period}:${v.records.length}`;
  const [seenRecordKey, setSeenRecordKey] = useState(recordKey);
  if (seenRecordKey !== recordKey) {
    setSeenRecordKey(recordKey);
    const r = v.records[v.records.length - 1];
    if (r) {
      if (r.caught.some((c) => c.seat === me)) setFlash(v.out[me] ? "🟥 퇴실 조치!" : "🟨 부정행위 적발! 경고");
      else if (r.accuse?.target === me && !r.accuse.ok) setFlash(`😤 억울함 보상 +${TUNING.grievance}`);
      else if (iAmProctor && r.caught.length > 0) setFlash(`🚨 ${r.caught.map((c) => nameOf(c.seat)).join(", ")} 적발!`);
      else if (iAmProctor && r.accuse && !r.accuse.ok) setFlash("😅 헛짚었어요…");
    }
  }
  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(id);
  }, [flash]);

  const rustles = useMemo(() => {
    const c: Record<number, number> = {};
    for (const r of v.records) for (const sgl of r.signals) c[sgl.seat] = (c[sgl.seat] ?? 0) + 1;
    return c;
  }, [v.records]);

  const ranks = computeRankings(v);
  const ended = v.phase === "ended";

  // 3D classroom with uniformed VRM students (default) or the flat seating chart
  const board3d = useBoardView("cheat-exam-view");
  const [lowDetail] = useState(preferLowDetail);
  const byName = useRoomCharacters((s) => s.byName);
  const looks = useMemo(() => Array.from({ length: v.seatCount }, (_, s) => resolveLook(s, undefined, roomCharacterOf(byName, names[s]))), [v.seatCount, byName, names]);
  const hint3d =
    v.phase === "review"
      ? "🔁 이번 교시 실제 행동 다시보기"
      : v.phase === "bell"
        ? "🔔 시험지 배부 중"
        : iAmProctor
          ? "👮 고른 감시 위치로 걸어가요 (나만 보임)"
          : "✍️ 내 행동은 내 화면에서만 보여요 · 남의 행동은 교시가 끝나면 공개";

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1b2a3a] via-[#142131] to-[#0d1520] p-2 text-white sm:p-3">
      {flash && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/25">
          <span className="animate-[ce-stamp_0.35s_ease-out] rounded-2xl border-4 border-rose-500 bg-black/80 px-5 py-3 text-xl font-black text-rose-100 shadow-2xl sm:text-2xl">{flash}</span>
        </div>
      )}
      <style>{`@keyframes ce-stamp{0%{transform:scale(1.8) rotate(-8deg);opacity:0}100%{transform:scale(1) rotate(-3deg);opacity:1}}`}</style>

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">📝</span>
          <span className="break-keep">제1교시 부정행위</span>
          {!ended && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-sky-100">
              {v.period + 1}교시 {subj.emoji} {subj.name}
            </span>
          )}
          {v.phase === "beat" && (
            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-100">
              🕘 {beatClock(v, v.beat)} · {v.beat + 1}/{subj.beats}순간
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          {!ended && <ViewToggle board={board3d} />}
          <SuiteSoundHud suite={sound} icon="📝" label="Silent Exam Hall" preview="bell" />
          <button type="button" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {!ended && (
        <div className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-1.5 text-xs ${iAmProctor ? "bg-rose-500/15 text-rose-100" : "bg-sky-500/10 text-sky-100"}`}>
          <span className="font-bold">{iAmProctor ? "👮 이번 교시 나는 감독관" : "✍️ 이번 교시 나는 수험생"}</span>
          <span className="text-white/60">
            감독관: <SeatBadge seat={proctor} /> {nameOf(proctor)} · 🚨 카드 {v.cardsLeft} · 🎒 {v.searchesLeft}
          </span>
          <span className="w-full break-keep text-[11px] text-white/50">
            {subj.emoji} {subj.twist}
          </span>
        </div>
      )}

      {!ended &&
        (board3d.view === "3d" ? (
          <Frame3D tall hint={hint3d}>
            <CheatExamClassroom3D v={v} me={me} names={names} looks={looks} lowDetail={lowDetail} />
          </Frame3D>
        ) : (
          <Classroom v={v} me={me} nameOf={nameOf} rustles={rustles} lastRecord={lastRecord} />
        ))}

      {v.phase === "beat" && lastRecord && <LastBeat r={lastRecord} nameOf={nameOf} />}

      {v.phase === "bell" && <BellPanel v={v} me={me} nameOf={nameOf} onReady={() => onAction({ type: "READY", seat: me, stage: v.stage })} ready={v.ready[me]} />}

      {v.phase === "beat" && !iAmProctor && <StudentPanel v={v} me={me} nameOf={nameOf} onAction={onAction} />}
      {v.phase === "beat" && iAmProctor && <ProctorPanel v={v} me={me} nameOf={nameOf} onAction={onAction} />}

      {v.phase === "review" && v.history.length > 0 && (
        <ReviewPanel result={v.history[v.history.length - 1]} me={me} nameOf={nameOf} ready={v.ready[me]} onReady={() => onAction({ type: "READY", seat: me, stage: v.stage })} />
      )}

      {ended && <ReportCard v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* scoreboard */}
      {!ended && (
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
          {Array.from({ length: v.seatCount }, (_, s) => s)
            .sort((a, b) => v.scores[b] - v.scores[a] || a - b)
            .map((s) => (
              <div key={s} className={`flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-xs ${s === me ? "bg-white/15 ring-1 ring-white/40" : "bg-white/5"}`}>
                <SeatBadge seat={s} />
                <span className="min-w-0 flex-1 truncate">
                  {s === proctor ? "👮 " : ""}
                  {nameOf(s)}
                </span>
                <span className="text-[10px] text-white/40">{ranks.find((r) => r.seat === s)?.rank}위</span>
                <b className="tabular-nums">{v.scores[s]}</b>
                {v.phase === "beat" && (s === proctor || activeStudents(v).includes(s)) && (
                  <span className="text-[10px]" title={v.submitted[s] ? "골랐어요" : "고르는 중"}>
                    {v.submitted[s] ? "✔️" : "⏳"}
                  </span>
                )}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// ───────────────────────────────────────── classroom

function Classroom({ v, me, nameOf, rustles, lastRecord }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; rustles: Record<number, number>; lastRecord?: BeatRecord }) {
  const proctor = proctorOf(v);
  const w = lastRecord?.watch;
  const showSusp = v.phase === "beat";
  return (
    <div className="rounded-2xl border border-white/10 bg-[#0f2a22] p-2 shadow-inner">
      {/* blackboard + 교탁 */}
      <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-[#173d31] px-2 py-1 text-[11px] text-emerald-50/80">
        <span className="truncate">
          🟩 {v.period + 1}교시 {subjectOf(v).name} 영역 {v.phase === "beat" ? `· ${beatClock(v, v.beat)}` : ""}
        </span>
        <span className="flex shrink-0 items-center gap-1 rounded-md bg-black/30 px-1.5 py-0.5">
          <SeatBadge seat={proctor} />
          {w ? (w.kind === "hallway" ? "🚶 복도" : w.kind === "front" ? "🧑‍🏫 교탁" : w.kind === "col" ? `🔦 ${COL_SHORT[w.col]}` : "🎒 검사") : "🧑‍🏫 교탁"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {Array.from({ length: COLS }, (_, c) => (
          <div key={c} className={`flex flex-col gap-1.5 rounded-xl p-1 ${w?.kind === "col" && w.col === c ? "bg-amber-300/15 ring-2 ring-amber-300/70" : "bg-black/10"}`}>
            <span className="text-center text-[10px] text-emerald-50/50">
              {w?.kind === "col" && w.col === c ? "🔦 " : ""}
              {COL_SHORT[c]}
            </span>
            {Array.from({ length: ROWS }, (_, r) => {
              const seat = v.desks[c * 2 + r];
              if (seat === null || seat === undefined)
                return (
                  <div key={r} className="flex h-[74px] flex-col items-center justify-center rounded-lg bg-[#c9a36a]/15 text-[10px] text-white/35">
                    <span className="text-lg">😐</span>모범생
                  </div>
                );
              const out = v.out[seat];
              const warned = v.caughtTimes[seat] > 0;
              const susp = suspicionOf(v, seat);
              const sigNow = lastRecord?.signals.some((x) => x.seat === seat);
              const caughtNow = lastRecord?.caught.some((x) => x.seat === seat);
              const toiletNow = lastRecord?.toilet.includes(seat);
              return (
                <div
                  key={r}
                  className={`relative flex h-[74px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-center ${out ? "bg-black/40 opacity-50" : "bg-[#c9a36a]/30"} ${seat === me ? "ring-2 ring-white/70" : ""}`}
                >
                  <div className="flex items-center gap-1">
                    <SeatBadge seat={seat} />
                    {sigNow && <span title="부스럭">🫨</span>}
                    {caughtNow && <span title="적발">🚨</span>}
                    {toiletNow && <span title="화장실">🚻</span>}
                  </div>
                  <span className="w-full truncate text-[11px] font-semibold leading-tight">{seat === me ? "나" : nameOf(seat)}</span>
                  <div className="flex items-center gap-1 text-[10px] leading-none text-white/70">
                    {out ? <span>🟥 퇴실</span> : warned ? <span>🟨 경고</span> : null}
                    {(rustles[seat] ?? 0) > 0 && <span>🫨{rustles[seat]}</span>}
                    {v.toiletUsed[seat] && <span title="화장실 다녀옴">🚻✓</span>}
                  </div>
                  {showSusp && !out && (
                    <div className="mt-0.5 flex w-full items-center gap-1" title="공개 기록으로 계산한 의심도 (지금 지목하면 성공할 확률)">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/40">
                        <div className={`h-full ${susp >= 0.6 ? "bg-rose-400" : susp >= 0.45 ? "bg-amber-300" : "bg-emerald-300"}`} style={{ width: `${Math.round(susp * 100)}%` }} />
                      </div>
                      <span className="w-7 text-right text-[9px] tabular-nums text-white/60">{Math.round(susp * 100)}%</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function LastBeat({ r, nameOf }: { r: BeatRecord; nameOf: (s: Seat) => string }) {
  const parts: string[] = [watchLabel(r.watch, nameOf)];
  if (r.signals.length) parts.push(`🫨 부스럭: ${r.signals.map((s) => nameOf(s.seat)).join(", ")}`);
  if (r.toilet.length) parts.push(`🚻 화장실: ${r.toilet.map(nameOf).join(", ")}`);
  if (r.search) parts.push(r.search.ok ? `🎒 ${nameOf(r.search.target)} 지우개에서 메모 발견!` : `🎒 ${nameOf(r.search.target)} 가방은 깨끗`);
  if (r.accuse) parts.push(r.accuse.ok ? `🚨 ${nameOf(r.accuse.target)} 적발 성공` : `😅 ${nameOf(r.accuse.target)} 헛짚음 (억울함 +${TUNING.grievance})`);
  for (const c of r.caught) if (c.by !== "accuse") parts.push(`${CATCH_LABEL[c.by]} ${nameOf(c.seat)} 적발!`);
  if (r.timeouts.length) parts.push(`⏰ 시간 초과: ${r.timeouts.map(nameOf).join(", ")}`);
  if (parts.length === 1) parts.push("조용했어요…");
  return (
    <div className="rounded-xl bg-white/5 px-3 py-1.5 text-[11px] leading-relaxed text-white/70">
      <b className="text-white/80">직전 순간</b> · {parts.join(" · ")}
    </div>
  );
}

// ───────────────────────────────────────── phases

function BellPanel({ v, me, nameOf, onReady, ready }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onReady: () => void; ready: boolean }) {
  const subj = subjectOf(v);
  const proctor = proctorOf(v);
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-white/5 p-4 text-center">
      <p className="text-2xl">🔔</p>
      <p className="text-lg font-black">
        {v.period + 1}교시 {subj.emoji} {subj.name} 영역
      </p>
      <p className="break-keep text-xs text-white/60">{subj.twist}</p>
      <p className="break-keep text-sm">
        👮 감독관: <SeatBadge seat={proctor} /> <b>{me === proctor ? "나" : nameOf(proctor)}</b> · {subj.beats}순간 · 🚨 카드 {TUNING.accuseCards}장
      </p>
      <p className="break-keep text-xs text-white/50">
        {me === proctor
          ? "매 순간 어디를 볼지 고르고, 수상한 사람을 🚨 지목하세요. 현행범(이번·직전 순간)만 잡혀요!"
          : "✏️ 풀기로 정직하게, 또는 👀📝🧴🚻로 몰래 점수를 올리세요. 감독관의 시선을 피해서!"}
      </p>
      <button type="button" disabled={ready} onClick={onReady} className="mt-1 rounded-xl bg-amber-400 px-5 py-2 text-sm font-bold text-slate-900 disabled:opacity-50">
        {ready ? "다른 사람 기다리는 중…" : "✍️ 시험 시작"}
      </button>
    </div>
  );
}

function StudentPanel({ v, me, nameOf, onAction }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onAction: (a: EngineAction) => void }) {
  const subj = subjectOf(v);
  const [noteOpen, setNoteOpen] = useState(false);
  const [stageSeen, setStageSeen] = useState(v.stage);
  if (stageSeen !== v.stage) {
    setStageSeen(v.stage);
    setNoteOpen(false);
  }
  const sound = getCheatExamSound;
  const send = (move: StudentMove) => {
    if (studentMoveError(v, me, move)) {
      sound().play("invalid");
      return;
    }
    sound().play(move.kind === "note" ? "note" : "submit");
    onAction({ type: "STUDENT", seat: me, stage: v.stage, move });
  };
  const honest = v.periodPts[me] - v.cheatPts[me];
  const summary = (
    <p className="text-[11px] text-white/60">
      이번 교시 내 점수 <b className="text-white">{v.periodPts[me]}</b>/{TUNING.periodCap} (✏️ 정직 {honest} · 🕶 커닝 {v.cheatPts[me]} — 적발 시 몰수){v.caughtTimes[me] > 0 ? " · 🟨 경고 1회 (한 번 더 걸리면 퇴실)" : ""}
    </p>
  );
  if (v.out[me])
    return (
      <div className="rounded-2xl bg-black/30 p-4 text-center text-sm text-white/70">
        🟥 퇴실 조치됐어요. 이번 교시는 복도에서 구경해요… 다음 교시엔 신중하게!
      </div>
    );
  if (v.submitted[me])
    return (
      <div className="flex flex-col items-center gap-1 rounded-2xl bg-white/5 p-4 text-center">
        <p className="text-sm font-semibold">✔️ 골랐어요 — 다른 사람을 기다리는 중…</p>
        <p className="text-[11px] text-white/50">내 선택: {moveLabel(v.moves[me], nameOf)}</p>
        {summary}
      </div>
    );
  const q = v.quiz[me];
  const targets = noteTargets(v, me);
  const cheatBtn = "flex min-h-[52px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-xs font-bold transition disabled:opacity-35";
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white/5 p-2.5">
      {summary}
      {q && (
        <div className="rounded-xl bg-[#f5f0e1] p-2.5 text-slate-900">
          <p className="text-[10px] font-bold text-slate-500">
            ✏️ 풀기 — 맞히면 +{subj.solvePts} · 틀리면 0 (흔적 없음)
          </p>
          <p className="mt-0.5 break-keep text-sm font-bold">{q.text}</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            {q.choices.map((c, i) => (
              <button
                key={i}
                type="button"
                onClick={() => send({ kind: "solve", answer: i })}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-left text-xs font-semibold hover:border-slate-500 active:bg-slate-100"
              >
                {"①②③④"[i]} {c}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="text-[10px] text-white/45">또는 몰래… (흔적이 남고, 이번·다음 순간에 🚨 지목되면 걸려요)</p>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <button type="button" onClick={() => send({ kind: "peek" })} className={`${cheatBtn} border-sky-300/40 bg-sky-400/10 hover:bg-sky-400/20`}>
          👀 훔쳐보기
          <span className="text-[10px] font-normal text-white/60">+{subj.peekPts} · 부스럭 {Math.round(TUNING.signal.peek * 100)}%</span>
        </button>
        <button type="button" disabled={targets.length === 0} onClick={() => setNoteOpen((o) => !o)} className={`${cheatBtn} border-violet-300/40 bg-violet-400/10 hover:bg-violet-400/20 ${noteOpen ? "ring-2 ring-violet-300" : ""}`}>
          📝 쪽지
          <span className="text-[10px] font-normal text-white/60">
            나 +{TUNING.noteSenderPts} · 상대 +{subj.noteTargetPts}
          </span>
        </button>
        <button type="button" disabled={v.eraserUsed[me]} onClick={() => send({ kind: "eraser" })} className={`${cheatBtn} border-amber-300/40 bg-amber-400/10 hover:bg-amber-400/20`}>
          🧴 지우개 메모
          <span className="text-[10px] font-normal text-white/60">{v.eraserUsed[me] ? "이미 씀" : `+${TUNING.eraserPts} · 교시 1번 · 🎒주의`}</span>
        </button>
        <button type="button" disabled={v.toiletUsed[me]} onClick={() => send({ kind: "toilet" })} className={`${cheatBtn} border-emerald-300/40 bg-emerald-400/10 hover:bg-emerald-400/20`}>
          🚻 화장실
          <span className="text-[10px] font-normal text-white/60">{v.toiletUsed[me] ? "이미 다녀옴" : `+${TUNING.toiletPts} · 공개 · 🚶주의`}</span>
        </button>
      </div>
      {noteOpen && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-violet-400/10 p-2 text-xs">
          <span className="w-full text-[11px] text-white/60">누구에게? (같은·옆 분단 — 받는 사람에게도 흔적이 남아요)</span>
          {targets.map((t) => (
            <button key={t} type="button" onClick={() => send({ kind: "note", target: t })} className="flex min-h-[40px] items-center gap-1 rounded-lg border border-violet-300/50 px-2.5 py-1 font-semibold hover:bg-violet-400/20">
              <SeatBadge seat={t} /> {nameOf(t)} · {COL_SHORT[colOf(v, t)]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ProctorPanel({ v, me, nameOf, onAction }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onAction: (a: EngineAction) => void }) {
  const [watch, setWatch] = useState<Watch | null>(null);
  const [searchPick, setSearchPick] = useState(false);
  const [accuse, setAccuse] = useState<Seat | null>(null);
  const [stageSeen, setStageSeen] = useState(v.stage);
  if (stageSeen !== v.stage) {
    setStageSeen(v.stage);
    setWatch(null);
    setSearchPick(false);
    setAccuse(null);
  }
  const sound = getCheatExamSound;
  const active = activeStudents(v);
  if (v.submitted[me])
    return (
      <div className="flex flex-col items-center gap-1 rounded-2xl bg-white/5 p-4 text-center">
        <p className="text-sm font-semibold">✔️ 감독 계획 제출 — 수험생들을 기다리는 중…</p>
        {v.proctorMove && (
          <p className="text-[11px] text-white/55">
            {watchLabel(v.proctorMove.watch, nameOf)}
            {v.proctorMove.accuse !== null ? ` · 🚨 ${nameOf(v.proctorMove.accuse)} 지목` : ""}
          </p>
        )}
      </div>
    );
  const submit = () => {
    const move = { watch: watch ?? { kind: "front" as const }, accuse };
    if (proctorMoveError(v, me, move)) {
      sound().play("invalid");
      return;
    }
    sound().play("submit");
    onAction({ type: "PROCTOR", seat: me, stage: v.stage, move });
  };
  const same = (a: Watch | null, b: Watch) => !!a && a.kind === b.kind && (a.kind !== "col" || (b.kind === "col" && a.col === b.col));
  const opt = (w: Watch, label: string, hint: string, disabled = false) => (
    <button
      key={label}
      type="button"
      disabled={disabled}
      onClick={() => {
        sound().play("ui");
        setSearchPick(false);
        setWatch(w);
      }}
      className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl border px-1.5 py-1.5 text-xs font-bold transition disabled:opacity-35 ${same(watch, w) ? "border-amber-300 bg-amber-300/25" : "border-white/15 bg-white/5 hover:bg-white/10"}`}
    >
      {label}
      <span className="text-[10px] font-normal text-white/55">{hint}</span>
    </button>
  );
  const susp = (s: Seat) => Math.round(suspicionOf(v, s) * 100);
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white/5 p-2.5">
      <p className="text-[11px] font-semibold text-white/70">① 어디를 볼까요?</p>
      <div className="grid grid-cols-3 gap-1.5">
        {[0, 1, 2].map((c) => {
          const n = active.filter((s) => colOf(v, s) === c).length;
          return opt({ kind: "col", col: c }, `🔦 ${COL_SHORT[c]}`, `${n}명 · 현행범 ${Math.round(TUNING.witness * 100)}%`, n === 0);
        })}
        {opt({ kind: "front" }, "🧑‍🏫 교탁", "모두 부스럭 보통")}
        {opt({ kind: "hallway" }, "🚶 복도", `🚻 ${Math.round(TUNING.hallwayCatch * 100)}% 잡기`)}
        <button
          type="button"
          disabled={v.searchesLeft <= 0}
          onClick={() => {
            sound().play("ui");
            setSearchPick(true);
          }}
          className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl border px-1.5 py-1.5 text-xs font-bold transition disabled:opacity-35 ${watch?.kind === "search" || searchPick ? "border-amber-300 bg-amber-300/25" : "border-white/15 bg-white/5 hover:bg-white/10"}`}
        >
          🎒 소지품 검사
          <span className="text-[10px] font-normal text-white/55">{watch?.kind === "search" ? nameOf(watch.target) : `🧴 찾기 · ${v.searchesLeft}번 남음`}</span>
        </button>
      </div>
      {searchPick && (
        <div className="flex flex-wrap gap-1.5 rounded-xl bg-amber-300/10 p-2">
          <span className="w-full text-[11px] text-white/60">누구 가방을 열어볼까요?</span>
          {active.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setWatch({ kind: "search", target: s });
                setSearchPick(false);
              }}
              className="flex min-h-[40px] items-center gap-1 rounded-lg border border-amber-300/50 px-2.5 py-1 text-xs font-semibold hover:bg-amber-300/20"
            >
              <SeatBadge seat={s} /> {nameOf(s)}
            </button>
          ))}
        </div>
      )}
      <p className="text-[11px] font-semibold text-white/70">
        ② 🚨 적발할 사람? (카드 {v.cardsLeft}장 · 실패 시 나 −{TUNING.falsePenalty}, 상대 +{TUNING.grievance})
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setAccuse(null)}
          className={`min-h-[40px] rounded-lg border px-2.5 py-1 text-xs font-semibold ${accuse === null ? "border-white/60 bg-white/15" : "border-white/15"}`}
        >
          지목 안 함
        </button>
        {active.map((s) => (
          <button
            key={s}
            type="button"
            disabled={v.cardsLeft <= 0}
            onClick={() => setAccuse((a) => (a === s ? null : s))}
            className={`flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-35 ${accuse === s ? "border-rose-400 bg-rose-500/25" : "border-white/15 hover:bg-white/10"}`}
          >
            <SeatBadge seat={s} /> {nameOf(s)}
            <span className={`text-[10px] ${susp(s) >= 60 ? "text-rose-300" : susp(s) >= 45 ? "text-amber-200" : "text-white/50"}`}>{susp(s)}%</span>
          </button>
        ))}
      </div>
      <button type="button" onClick={submit} className="mt-1 min-h-[44px] rounded-xl bg-amber-400 px-4 py-2 text-sm font-black text-slate-900 hover:bg-amber-300">
        ✔️ {watch ? watchLabel(watch, nameOf) : "🧑‍🏫 교탁에서 훑기"}
        {accuse !== null ? ` + 🚨 ${nameOf(accuse)}` : ""}
      </button>
    </div>
  );
}

function ReviewPanel({ result, me, nameOf, ready, onReady }: { result: PeriodResult; me: Seat; nameOf: (s: Seat) => string; ready: boolean; onReady: () => void }) {
  const subj = SUBJECTS[result.subject];
  const rows = [...result.rows].sort((a, b) => (a.role === "proctor" ? -1 : b.role === "proctor" ? 1 : b.gain - a.gain));
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white/5 p-3">
      <p className="text-center text-base font-black">
        🔔 {result.period + 1}교시 {subj.emoji} {subj.name} 종료 — 답안지 공개!
      </p>
      <div className="flex flex-col gap-1">
        {rows.map((r) => (
          <div key={r.seat} className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-2 py-1.5 text-xs ${r.seat === me ? "bg-white/15" : "bg-black/20"}`}>
            <SeatBadge seat={r.seat} />
            <span className="min-w-0 max-w-[40%] truncate font-semibold">{nameOf(r.seat)}</span>
            {r.role === "proctor" ? (
              <span className="text-white/70">
                👮 감독 · 적발 {r.catches} · 헛짚기 {r.falses}
              </span>
            ) : (
              <>
                <span className="tracking-tight" aria-label="순간별 행동">
                  {r.moves.map((m, i) => (
                    <span key={i}>{MOVE_EMOJI(m)}</span>
                  ))}
                </span>
                {r.caughtTimes > 0 && <span className="rounded bg-rose-500/30 px-1 text-[10px]">{r.caughtTimes >= 2 ? "🟥 퇴실" : "🟨 경고"}</span>}
                {r.marks === 0 && r.caughtTimes === 0 && <span className="rounded bg-emerald-500/25 px-1 text-[10px]">😇 결백</span>}
                {r.grievance > 0 && <span className="text-[10px] text-sky-200">😤+{r.grievance}</span>}
              </>
            )}
            <b className={`ml-auto tabular-nums ${r.gain < 0 ? "text-rose-300" : "text-amber-200"}`}>
              {r.gain >= 0 ? "+" : ""}
              {r.gain}
            </b>
          </div>
        ))}
      </div>
      <p className="text-center text-[10px] text-white/40">✅정답 ❌오답 👀훔쳐보기 📝쪽지(→받은 사람) 📨쪽지 받음 🧴지우개 🚻화장실 🚫퇴실</p>
      <button type="button" disabled={ready} onClick={onReady} className="mx-auto min-h-[44px] rounded-xl bg-amber-400 px-5 py-2 text-sm font-bold text-slate-900 disabled:opacity-50">
        {ready ? "다른 사람 기다리는 중…" : "다음 교시로 →"}
      </button>
    </div>
  );
}

function ReportCard({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  const best = Math.max(...v.scores);
  const caughtOf = (s: Seat) => v.history.reduce((a, h) => a + (h.rows.find((r) => r.seat === s)?.caughtTimes ?? 0), 0);
  const cleanOf = (s: Seat) => v.history.every((h) => h.rows.find((r) => r.seat === s)?.marks === 0);
  const rows = [...ranks].sort((a, b) => a.rank - b.rank || a.seat - b.seat);
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-[#f5f0e1] p-3 text-slate-900">
      <p className="text-center text-lg font-black">📜 대국민 모의수능 성적통지표</p>
      <p className="text-center text-[11px] text-slate-500">
        {v.subjects.map((id) => SUBJECTS[id].name).join(" · ")} · {v.seatCount}명 응시
      </p>
      <div className="flex flex-col gap-1">
        {rows.map((r) => {
          const caught = caughtOf(r.seat);
          return (
            <div key={r.seat} className={`relative flex items-center gap-2 rounded-lg border px-2 py-2 text-sm ${r.seat === me ? "border-slate-900 bg-white" : "border-slate-300 bg-white/60"}`}>
              <span className="w-6 text-center font-black">{r.rank === 1 ? "🏆" : `${r.rank}`}</span>
              <SeatBadge seat={r.seat} />
              <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(r.seat)}</span>
              <span className="rounded bg-slate-200 px-1.5 text-[11px] font-bold">{grade(v.scores[r.seat], best)}</span>
              <b className="w-10 text-right tabular-nums">{v.scores[r.seat]}</b>
              {caught > 0 && <span className="absolute -top-1.5 right-14 rotate-[-8deg] rounded border-2 border-rose-600 px-1 text-[10px] font-black text-rose-600">부정행위 {caught}회</span>}
              {cleanOf(r.seat) && caught === 0 && <span className="absolute -top-1.5 right-14 rotate-[-6deg] rounded border-2 border-emerald-600 px-1 text-[10px] font-black text-emerald-700">정직상</span>}
            </div>
          );
        })}
      </div>
      <p className="break-keep text-center text-[11px] text-slate-500">※ 실제 수능에서 부정행위는 그 시험이 무효 처리되고 다음 해 응시가 제한될 수 있어요. 게임에서만 즐겨요!</p>
      <button type="button" onClick={onGameEnd} className="mx-auto min-h-[44px] rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white">
        결과 저장하고 마치기
      </button>
    </div>
  );
}
