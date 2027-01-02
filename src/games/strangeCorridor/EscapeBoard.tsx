"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import { ANOMALY_TEXT, ESCAPE_HALL, FLOORS, KIND_LABEL, type Anomaly, type CorridorState, type EscapeMove, type FloorId, type LastMove, type Prop, type Runner, type Seat } from "./engine";
import { EXIT_SIGN, FLOOR_INFO, matchPhaseMs, matchRankings, movesFor, runnerProps, type MatchAction } from "./escape";
import Corridor2D from "./Corridor2D";
import { corridorIntensity, getStrangeCorridorSound, strangeCorridorCues } from "./strangeCorridorSound";
import RulebookModal from "./RulebookModal";
import { SEAT_COLORS, SEAT_MARKS } from "./StrangeCorridorBoard";

const CorridorScene = dynamic(() => import("./three/CorridorScene"), { ssr: false, loading: () => <Loading3D label="🚪 복도 불을 켜는 중…" /> });

const PANEL = "rounded-2xl border border-white/10 bg-white/[0.04] p-3 light:border-slate-200 light:bg-white light:shadow-sm";
const INTRO_KEY = "strange-corridor:escape-intro";

/** What each way out means — the same words on the buttons, the 3D door signs and the rulebook. */
const MOVE_INFO: Record<EscapeMove, { icon: string; label: string; meaning: string; cls: string }> = {
  back: { icon: "◀", label: "되돌아가기", meaning: "이상현상 있음", cls: "bg-amber-700 hover:bg-amber-600" },
  forward: { icon: "▶", label: "다음 복도", meaning: "이상 없음", cls: "bg-emerald-700 hover:bg-emerald-600" },
  up: { icon: "▲", label: "2층으로", meaning: "이상 없음", cls: "bg-sky-700 hover:bg-sky-600" },
  down: { icon: "▼", label: "지하로", meaning: "이상 없음", cls: "bg-rose-800 hover:bg-rose-700" },
};

const TONE: Record<FloorId, string> = {
  "2F": "border-sky-400/60 bg-sky-500/15 light:bg-sky-50",
  "1F": "border-emerald-400/60 bg-emerald-500/15 light:bg-emerald-50",
  B1: "border-rose-400/60 bg-rose-500/15 light:bg-rose-50",
};

function SeatChip({ seat, size = 18 }: { seat: Seat; size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-black text-white" style={{ width: size, height: size, background: SEAT_COLORS[seat % 8], textShadow: "0 1px 1px rgba(0,0,0,.6)" }}>
      {SEAT_MARKS[seat % 8]}
    </span>
  );
}

function propName(layout: Prop[], a: Anomaly): string {
  const p = a.extra ?? layout.find((x) => x.id === a.target);
  if (!p) return "무언가";
  return p.kind === "door" ? `${p.label}호 문` : KIND_LABEL[p.kind];
}

function upLabel(f: FloorId) {
  return f === "B1" ? "▲ 1층" : "▲ 2층 · 안전";
}
function downLabel(f: FloorId) {
  return f === "2F" ? "▼ 1층" : "▼ 지하 · 위험";
}
/** Button / door text for a stair move from this floor. */
function moveLabel(m: EscapeMove, f: FloorId): string {
  if (m === "up") return f === "B1" ? "1층으로" : "2층으로";
  if (m === "down") return f === "2F" ? "1층으로" : "지하로";
  return MOVE_INFO[m].label;
}

/** The ① ② … ⑧ track to the exit. */
function SignTrack({ sign, study, small }: { sign: number; study: boolean; small?: boolean }) {
  return (
    <div className="flex items-center gap-1" aria-label={`출구 ${sign} / ${EXIT_SIGN}`}>
      {Array.from({ length: EXIT_SIGN }, (_, i) => {
        const n = i + 1;
        const done = n <= sign;
        const next = n === sign + 1 && !study;
        return (
          <span
            key={n}
            className={`flex items-center justify-center rounded-md font-black tabular-nums transition ${small ? "h-3.5 w-3.5 text-[8px]" : "h-6 w-6 text-[11px] sm:h-7 sm:w-7 sm:text-xs"} ${
              done ? "bg-yellow-400 text-black shadow-[0_0_10px_rgba(250,204,21,.5)]" : next ? "animate-pulse border border-yellow-300/70 text-yellow-200 light:text-yellow-700" : "border border-white/15 text-white/30 light:border-slate-300 light:text-slate-400"
            }`}
          >
            {small ? "" : n === EXIT_SIGN ? "🏁" : n}
          </span>
        );
      })}
    </div>
  );
}

/** The one-line story of the last move, for the toast. */
function lastText(last: LastMove, layout: Prop[]): { title: string; detail: string; good: boolean } {
  const to = FLOOR_INFO[last.to].name;
  if (last.study) {
    return { title: "📖 기준 복도를 지났어요", detail: last.from !== last.to ? `${to}(으)로 왔어요 — 이번 복도도 기준 복도예요` : "이제부터 진짜예요. 달라진 곳이 있으면 되돌아가세요", good: true };
  }
  const what = last.anomaly ? `${propName(layout, last.anomaly)} — ${ANOMALY_TEXT[last.anomaly.kind]}` : "";
  if (last.right) {
    return { title: `⭕ 정답! 출구 ${last.signBefore} → ${last.signAfter}`, detail: last.anomaly ? `🚨 ${what} · 잘 돌아왔어요` : "✅ 이상 없는 복도였어요", good: true };
  }
  const drop = last.thrown ? "지하에서 틀려 1층으로 끌려 올라왔어요" : last.signAfter === 0 ? "출구 0으로 돌아가요" : `출구 ${last.signBefore} → ${last.signAfter}`;
  return { title: `❌ ${last.anomaly ? "이상현상을 놓쳤어요" : "이상 없는 복도였어요"}`, detail: last.anomaly ? `🚨 ${what} · ${drop}` : `되돌아갈 필요가 없었어요 · ${drop}`, good: false };
}

interface Props {
  state: CorridorState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  connectedSeats: Set<Seat>;
  botSeats: Set<Seat>;
  phaseStart: number;
  nowMs: number;
  onAction: (a: MatchAction) => void;
  onGameEnd: () => void;
}

export default function EscapeBoard({ state, viewerSeat, names, connectedSeats, botSeats, phaseStart, nowMs, onAction, onGameEnd }: Props) {
  const board = useBoardView("strange-corridor-view");
  const lowDetail = useLowDetail();
  const [rules, setRules] = useState(false);
  const e = state.escape!;
  const playing = viewerSeat >= 0 && viewerSeat < state.playerCount;
  const me = playing ? e.runners[viewerSeat] : null;
  const ended = state.phase === "ended";
  const name = useCallback((s: Seat) => (s === viewerSeat ? "나" : (names[s] ?? `${s + 1}번`)), [names, viewerSeat]);

  useSuiteBgm(getStrangeCorridorSound, !ended, corridorIntensity(state, viewerSeat));
  const classify = useMemo(() => strangeCorridorCues(viewerSeat), [viewerSeat]);
  useSoundCues(state, getStrangeCorridorSound, classify);

  // whose corridor is on screen: mine while I'm inside, otherwise someone still walking
  const [watchRaw, setWatch] = useState<Seat | null>(null);
  const stillIn = e.runners.map((r, i) => (r.escaped === null ? i : -1)).filter((i) => i >= 0);
  const watching: Seat = me && me.escaped === null ? viewerSeat : watchRaw !== null && e.runners[watchRaw]?.escaped === null ? watchRaw : (stillIn[0] ?? Math.max(0, viewerSeat));
  const spectating = watching !== viewerSeat;
  const runner: Runner = e.runners[watching];
  const floor = e.floors[runner.floor];
  const shown = useMemo(() => runnerProps(state, watching), [state, watching]);
  const canMove = !spectating && !!me && me.escaped === null && !ended;
  const open = useMemo(() => (canMove && me ? movesFor(me) : []), [canMove, me]);

  // walking through a door: a short fade, then the next corridor (a stuck walker re-arms after 2.5 s)
  const [pending, setPending] = useState<{ steps: number; move: EscapeMove } | null>(null);
  const [retry, setRetry] = useState(0);
  const go = useCallback(
    (move: EscapeMove) => {
      if (!canMove || !me || !movesFor(me).includes(move) || pending) return;
      getStrangeCorridorSound().play(move === "back" ? "turn" : "steps");
      setPending({ steps: me.steps, move });
      onAction({ type: "move", seat: viewerSeat, step: state.step, at: me.steps, move });
    },
    [canMove, me, pending, onAction, viewerSeat, state.step],
  );
  useEffect(() => {
    if (!pending) return;
    const t = window.setTimeout(() => {
      setPending(null);
      setRetry((n) => n + 1); // nothing happened (a stale move): stand back up at the entrance
    }, 2500);
    return () => window.clearTimeout(t);
  }, [pending]);
  const mySteps = me?.steps ?? -1;
  useEffect(() => {
    // the corridor changed: lift the fade a beat later so the new hall is drawn underneath
    const t = window.setTimeout(() => setPending(null), 350);
    return () => window.clearTimeout(t);
  }, [mySteps]);

  // toast: what the corridor you just left really was
  // shown for the corridor you're in now until its timer hides it
  const [toastDone, setToastDone] = useState<number | null>(null);
  useEffect(() => {
    if (mySteps <= 0) return;
    const t = window.setTimeout(() => setToastDone(mySteps), 3600);
    return () => window.clearTimeout(t);
  }, [mySteps]);
  const toastFor = me && me.steps > 0 && toastDone !== me.steps ? me.steps : null;
  const last = me?.last && toastFor !== null && me.last.n === me.steps - 1 ? me.last : null;
  const toast = last ? lastText(last, e.floors[last.from].layout) : null;

  // first game: the goal card (stays until dismissed; compact once you've seen it)
  const [introSeen] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(INTRO_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [introOpen, setIntroOpen] = useState(true);
  const showIntro = introOpen && !!me && me.steps === 0 && !ended;
  const closeIntro = () => {
    setIntroOpen(false);
    try {
      window.localStorage.setItem(INTRO_KEY, "1");
    } catch {
      /* private mode */
    }
  };

  const left = ended ? null : Math.max(0, Math.ceil((phaseStart + matchPhaseMs(state) - nowMs) / 1000));
  useEffect(() => {
    if (left !== null && left > 0 && left <= 10) getStrangeCorridorSound().play("tick");
  }, [left]);
  const clock = left === null ? "" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  const rankings = matchRankings(state);

  const hint = spectating
    ? `👀 ${name(watching)}의 복도를 보는 중`
    : runner.study
      ? "📖 기준 복도 — 이상현상이 없어요. 잘 봐 두고 앞으로!"
      : "달라진 곳이 있으면 ◀ 되돌아가기 · 없으면 ▶ 앞으로 (계단도 OK)";
  const escapeScene = useMemo(
    () => ({
      open: spectating ? movesFor(runner) : open,
      onExit: go,
      sign: runner.study ? null : runner.sign,
      upLabel: upLabel(runner.floor),
      downLabel: downLabel(runner.floor),
      dark: runner.floor === "B1",
      floorLabel: runner.floor,
    }),
    [spectating, runner, open, go],
  );

  return (
    <div className="flex flex-col gap-3">
      {/* header */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-emerald-950/70 px-2.5 py-1 text-xs font-black text-emerald-100 light:bg-emerald-100 light:text-emerald-800">🏃 이상한 복도 · 탈출</span>
        {left !== null && (
          <span className={`rounded-full px-2.5 py-1 text-xs font-black tabular-nums ${left <= 30 ? "animate-pulse bg-rose-700 text-white" : "bg-black/40 text-white/80 light:bg-slate-100 light:text-slate-700"}`} aria-label="남은 시간">
            ⏱ {clock}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <SuiteSoundHud suite={getStrangeCorridorSound} icon="💡" label="Fluorescent Hum" preview="flicker" />
          <ViewToggle board={board} />
          <button
            data-bar-dup="rules"
            onClick={() => {
              getStrangeCorridorSound().play("page");
              setRules(true);
            }}
            className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white/70 light:border-slate-300 light:text-slate-600"
          >
            📖 룰북
          </button>
        </div>
      </div>

      {/* the goal, always in view */}
      <div className={`${PANEL} flex flex-wrap items-center gap-x-3 gap-y-2`}>
        <div className="flex min-w-0 flex-col">
          <span className="text-[11px] font-bold text-yellow-300 light:text-yellow-700">🎯 목표</span>
          <span className="text-sm font-black text-white light:text-slate-900">출구 {EXIT_SIGN}에 도착하면 탈출!</span>
        </div>
        <SignTrack sign={runner.sign} study={runner.study} />
        <div className="ml-auto flex items-center gap-1.5 text-xs">
          <span className={`rounded-full border px-2 py-0.5 font-black text-white light:text-slate-800 ${TONE[runner.floor]}`}>
            {FLOOR_INFO[runner.floor].icon} {FLOOR_INFO[runner.floor].name}
          </span>
          <span className="font-bold text-white/70 light:text-slate-600">{runner.study ? "기준 복도" : `지금 출구 ${runner.sign}`}</span>
        </div>
      </div>

      {/* the corridor */}
      <div className="relative z-10 h-[380px] w-full overflow-hidden rounded-2xl border border-black/50 bg-black sm:h-[500px]">
        {board.view === "3d" ? (
          <CorridorScene
            props={shown}
            selectedId={null}
            revealId={null}
            resetKey={`e${watching}:${runner.steps}:${retry}`}
            dread={Math.min(1, runner.sign / EXIT_SIGN)}
            key={lowDetail ? "low" : "high"}
            lowDetail={lowDetail}
            onPick={null}
            seat={Math.max(0, viewerSeat)}
            theme={floor.theme}
            hall={ESCAPE_HALL}
            escape={escapeScene}
          />
        ) : (
          <Corridor2D props={shown} selectedId={null} revealId={null} onPick={null} hall={ESCAPE_HALL} />
        )}

        <span className={`pointer-events-none absolute top-2 left-1/2 max-w-[94%] -translate-x-1/2 truncate rounded-full px-3 py-1 text-xs font-bold ${runner.study ? "bg-sky-900/85 text-sky-50" : "bg-black/65 text-white/90"}`}>{hint}</span>

        {board.view === "3d" && canMove && !showIntro && (
          <span className="pointer-events-none absolute right-2 bottom-2 max-w-[60%] rounded-2xl bg-black/55 px-2.5 py-1 text-right text-[11px] leading-snug text-white/75">
            <span className="hidden sm:inline">
              WASD 걷기 · Shift 달리기 · R 뒤돌기
              <br />
            </span>
            문·계단으로 <b>걸어 들어가거나</b>, 🎯 조준점을 문에 맞추고 <b>클릭 · E</b>
          </span>
        )}

        {/* fade between corridors */}
        <div className={`pointer-events-none absolute inset-0 flex items-center justify-center bg-black transition-opacity duration-300 ${pending ? "opacity-100" : "opacity-0"}`}>
          {pending && <span className="text-sm font-bold text-white/70">{pending.move === "back" ? "◀ 되돌아가는 중…" : pending.move === "forward" ? "▶ 다음 복도로…" : pending.move === "up" ? "▲ 계단을 오르는 중…" : "▼ 계단을 내려가는 중…"}</span>}
        </div>

        {/* what the corridor you just left was */}
        {toast && !pending && (
          <div key={toastFor ?? 0} className={`pointer-events-none absolute top-11 left-1/2 w-[min(92%,26rem)] -translate-x-1/2 rounded-2xl px-4 py-2.5 text-center shadow-xl ${toast.good ? "bg-emerald-900/90 text-emerald-50" : "bg-rose-900/90 text-rose-50"}`} aria-live="polite">
            <p className="text-base font-black">{toast.title}</p>
            <p className="mt-0.5 text-xs opacity-90">{toast.detail}</p>
          </div>
        )}
        {state.options.scare && last && !last.right && <div key={`f${toastFor}`} className="pointer-events-none absolute inset-0 animate-pulse bg-rose-700/20" />}

        {/* the goal card at the very start */}
        {showIntro && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-3">
            <div className="w-full max-w-sm rounded-2xl border border-yellow-300/40 bg-zinc-950/95 p-4 text-center text-white shadow-2xl">
              <p className="text-xs font-bold text-yellow-300">🎯 목표</p>
              <p className="mt-0.5 text-xl font-black">출구 {EXIT_SIGN}까지 가면 탈출!</p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-left text-xs">
                <div className="rounded-xl bg-amber-700/30 p-2">
                  <b className="block text-sm">🚨 달라진 곳이 있다</b>◀ 뒤쪽 문으로 <b>되돌아가기</b>
                </div>
                <div className="rounded-xl bg-emerald-700/30 p-2">
                  <b className="block text-sm">✅ 아무것도 없다</b>▶ 앞으로 (또는 ▲▼ 계단)
                </div>
              </div>
              <p className="mt-2 text-xs text-white/70">맞히면 출구 번호가 올라가고, 틀리면 떨어져요. 지금은 <b className="text-sky-300">기준 복도</b> — 원래 모습을 잘 외워 두세요.</p>
              {!introSeen && (
                <ul className="mt-2 flex flex-col gap-1 text-left text-[11px] text-white/75">
                  {FLOORS.map((f) => (
                    <li key={f} className={`rounded-lg border px-2 py-1 ${TONE[f]}`}>
                      {FLOOR_INFO[f].icon} <b>{FLOOR_INFO[f].name}</b> ({FLOOR_INFO[f].tag}) — 맞히면 +{FLOOR_INFO[f].gain} · {FLOOR_INFO[f].risk}
                    </li>
                  ))}
                </ul>
              )}
              <button onClick={closeIntro} className="mt-3 w-full rounded-xl bg-yellow-400 py-2.5 text-sm font-black text-black hover:bg-yellow-300">
                알겠어요, 출발!
              </button>
            </div>
          </div>
        )}

        {me && me.escaped !== null && !ended && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-yellow-400 px-4 py-1.5 text-sm font-black text-black shadow-lg">🎉 탈출 성공! {me.escaped}등 · 다른 사람을 지켜보는 중</div>
        )}
      </div>

      {/* the choice */}
      {canMove && me && (
        <div className={`${PANEL} flex flex-col gap-2`}>
          <p className="text-center text-xs text-white/60 light:text-slate-500">{me.study ? "📖 기준 복도예요 — 원하는 쪽으로 출발하세요 (뒤로는 못 가요)" : "이 복도, 원래랑 똑같았나요?"}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(["back", "forward", "up", "down"] as EscapeMove[]).map((m) => {
              const ok = open.includes(m);
              const stair = m === "up" || m === "down";
              const dest = stair ? (m === "up" ? (me.floor === "B1" ? "1F" : "2F") : me.floor === "2F" ? "1F" : "B1") : me.floor;
              const why = !ok ? (m === "back" ? "기준 복도에선 못 가요" : m === "up" ? "가장 위층이에요" : "가장 아래층이에요") : stair ? `${FLOOR_INFO[dest].tag} · 맞히면 +${FLOOR_INFO[dest].gain}` : MOVE_INFO[m].meaning;
              return (
                <button key={m} disabled={!ok || !!pending} onClick={() => go(m)} className={`flex flex-col items-center rounded-xl px-2 py-2.5 text-white transition disabled:cursor-not-allowed disabled:opacity-35 ${MOVE_INFO[m].cls}`}>
                  <span className="text-sm font-black">
                    {MOVE_INFO[m].icon} {moveLabel(m, me.floor)}
                  </span>
                  <span className="text-[10px] font-bold opacity-85">{why}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* the building: where everyone is */}
      <div className={`${PANEL} grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]`}>
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-bold text-white/55 light:text-slate-500">🏢 층 고르기 — 계단은 &quot;이상 없음&quot;일 때만</p>
          {FLOORS.map((f) => {
            const here = e.runners.map((r, i) => (r.floor === f && r.escaped === null ? i : -1)).filter((i) => i >= 0);
            const mine = runner.floor === f;
            return (
              <div key={f} className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 ${mine ? TONE[f] : "border-white/10 light:border-slate-200"}`}>
                <span className="w-[4.6rem] shrink-0 text-xs font-black whitespace-nowrap text-white light:text-slate-900">
                  {FLOOR_INFO[f].icon} {FLOOR_INFO[f].name}
                </span>
                <span className="min-w-0 flex-1 text-[11px] leading-tight text-white/70 light:text-slate-600">
                  <b>{FLOOR_INFO[f].tag}</b> · 맞히면 +{FLOOR_INFO[f].gain}
                  <br />
                  {FLOOR_INFO[f].risk}
                </span>
                <span className="flex -space-x-1">
                  {here.map((i) => (
                    <SeatChip key={i} seat={i} />
                  ))}
                </span>
              </div>
            );
          })}
          <p className="text-[10px] text-white/45 light:text-slate-400">처음 가는 층의 첫 복도는 기준 복도예요 (점수 없음)</p>
        </div>

        <ul className="flex flex-col gap-1">
          {rankings.map((rk) => {
            const r = e.runners[rk.seat];
            const out = r.escaped !== null;
            return (
              <li key={rk.seat}>
                <button
                  type="button"
                  disabled={out || (!!me && me.escaped === null) || rk.seat === watching}
                  onClick={() => setWatch(rk.seat)}
                  className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs disabled:cursor-default ${rk.seat === viewerSeat ? "border-sky-400/50" : rk.seat === watching ? "border-yellow-300/50" : "border-white/10 light:border-slate-200"}`}
                >
                  <b className="w-5 text-center text-white/60 light:text-slate-500">{rk.rank}</b>
                  <SeatChip seat={rk.seat} />
                  <span className="min-w-0 flex-1 truncate font-bold text-white light:text-slate-900">
                    {name(rk.seat)}
                    {!connectedSeats.has(rk.seat) && !botSeats.has(rk.seat) && " 📡"}
                  </span>
                  {out ? (
                    <span className="rounded-full bg-yellow-400 px-2 py-0.5 text-[10px] font-black text-black">🏁 {r.escaped}등 탈출</span>
                  ) : (
                    <>
                      <span className="text-[10px] text-white/55 light:text-slate-500">{FLOOR_INFO[r.floor].short}</span>
                      <SignTrack sign={r.sign} study={r.study} small />
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {ended && (
        <div className={`${PANEL} flex flex-col gap-3 text-center`}>
          <h3 className="text-lg font-black text-white light:text-slate-900">{e.out > 0 ? "🏁 탈출 레이스 끝!" : "⏰ 시간이 다 됐어요"}</h3>
          <ol className="flex flex-col gap-1 text-sm">
            {rankings.map((rk) => {
              const r = e.runners[rk.seat];
              return (
                <li key={rk.seat} className="flex items-center justify-center gap-2">
                  <b className="w-8 text-right">{rk.rank === 1 ? "👑" : `${rk.rank}위`}</b>
                  <SeatChip seat={rk.seat} />
                  <span className="w-28 truncate text-left text-white light:text-slate-900">{name(rk.seat)}</span>
                  <span className="w-24 text-right text-xs text-white/60 light:text-slate-500">{r.escaped !== null ? `🏁 ${r.escaped}등 탈출` : `최고 출구 ${r.best}`}</span>
                  <span className="w-12 text-right text-xs text-white/45 light:text-slate-400">실수 {r.misses}</span>
                </li>
              );
            })}
          </ol>
          <button className="rounded-xl bg-emerald-700 px-3 py-3 text-sm font-black text-white hover:bg-emerald-600" onClick={onGameEnd}>
            🏁 결과 저장하고 마치기
          </button>
        </div>
      )}

      {rules && <RulebookModal onClose={() => setRules(false)} />}
    </div>
  );
}
