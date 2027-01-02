"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  COPIES,
  CURSE_CRACKS,
  heldValues,
  isHiddenNumber,
  levelOf,
  numberedTotal,
  pendingSeats,
  revealedCount,
  revealedNumbers,
  soloValues,
  type EngineAction,
  type GameState,
  type MoveRecord,
  type Seat,
  type Stone,
} from "./engine";
import { getSealBreakersSound, sealIntensity, sealSoundCues } from "./sealBreakersSound";

export interface SealBreakersBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7"];

const PANEL = "rounded-2xl border border-white/10 bg-[#141a2e]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-indigo-100/80";

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

/** "5~8", "5+", "~8" from the public ↑/↓ marks, or null when unmarked. */
function markRange(st: Stone, max: number): string | null {
  const from = st.lo + 1;
  const to = st.hi - 1;
  if (st.lo <= 0 && st.hi > max) return null;
  if (st.lo > 0 && st.hi <= max) return from === to ? `=${from}?` : `${from}~${to}`;
  return st.lo > 0 ? `${from}↑` : `${to}↓`;
}

function StoneTile({
  st,
  own,
  max,
  selected,
  fresh,
  clickable,
  showAll,
  onClick,
}: {
  st: Stone;
  own: boolean;
  max: number;
  selected?: boolean;
  fresh?: boolean;
  clickable?: boolean;
  /** ended game: show hidden numbers too */
  showAll?: boolean;
  onClick?: () => void;
}) {
  const base = "relative flex h-12 w-8 shrink-0 flex-col items-center justify-center rounded-lg border-2 text-sm font-black tabular-nums transition sm:h-14 sm:w-10 sm:text-base";
  const ring = selected ? "ring-2 ring-offset-1 ring-offset-[#141a2e] ring-cyan-300 -translate-y-1" : "";
  const anim = fresh ? "animate-[sb-pop_0.5s_ease-out]" : "";
  let cls: string;
  let body: ReactNode;
  let title: string;
  if (st.revealed && st.cursed) {
    cls = "border-fuchsia-300 bg-fuchsia-700/60 text-fuchsia-50";
    body = (
      <>
        <span className="text-base leading-none">☠</span>
        <span className="text-[9px] leading-none">{st.v}</span>
      </>
    );
    title = `저주석 (${st.v})`;
  } else if (st.revealed) {
    cls = "border-emerald-300/80 bg-emerald-600/45 text-emerald-50";
    body = (
      <>
        <span>{st.v}</span>
        <span className="text-[8px] leading-none text-emerald-200">✓</span>
      </>
    );
    title = `해제됨: ${st.v}`;
  } else if (own || showAll || st.known) {
    if (st.cursed) {
      cls = "border-dashed border-rose-400 bg-rose-900/50 text-rose-100";
      body = (
        <>
          <span className="text-base leading-none">☠</span>
          <span className="text-[8px] leading-none">저주</span>
        </>
      );
      title = own ? "내 저주석 — 팀원이 여기를 고르면 균열 +2" : "저주석";
    } else {
      cls = st.known ? "border-amber-300 bg-amber-500/25 text-amber-50" : own ? "border-dashed border-indigo-200/70 bg-indigo-500/25 text-indigo-50" : "border-white/20 bg-white/10 text-white/60";
      body = (
        <>
          <span>{st.v}</span>
          <span className="text-[8px] leading-none opacity-80">{st.known ? "👁 단서" : own ? "나만" : ""}</span>
        </>
      );
      title = st.known ? `처음부터 공개된 단서: ${st.v} (아직 짝을 맞춰야 해요)` : own ? `내 룬 ${st.v} — 나만 보여요` : `${st.v}`;
    }
  } else {
    const range = markRange(st, max);
    cls = clickable ? "border-cyan-300/50 bg-slate-800 text-cyan-100 hover:border-cyan-200 hover:bg-slate-700" : "border-white/15 bg-slate-800/80 text-white/50";
    body = (
      <>
        <span>?</span>
        {range && <span className="text-[8px] leading-none text-cyan-200">{range}</span>}
      </>
    );
    title = range ? `숨겨진 룬 — 표식: ${range}` : "숨겨진 룬";
  }
  if (clickable && onClick) {
    return (
      <button type="button" onClick={onClick} className={`${base} ${cls} ${ring} ${anim} cursor-pointer active:scale-95`} title={title} aria-label={title} aria-pressed={selected}>
        {body}
      </button>
    );
  }
  return (
    <div className={`${base} ${cls} ${ring} ${anim}`} title={title} aria-label={title}>
      {body}
    </div>
  );
}

function moveLine(m: MoveRecord, nameOf: (s: Seat) => string, limit: number): string {
  const who = nameOf(m.actor);
  switch (m.kind) {
    case "pair":
      return `✨ ${who} → ${nameOf(m.target!)}의 룬 = ${m.value} 공명!`;
    case "solo":
      return `🌟 ${who} 단독 해제: ${m.value} ×${m.actorIndices.length}`;
    case "miss":
      return `💥 ${who} → ${nameOf(m.target!)}의 룬 ≠ ${m.value} (${m.dir === "up" ? `${m.value}보다 커요 ↑` : `${m.value}보다 작아요 ↓`}) · 균열 ${m.cracks}/${limit}`;
    case "curse":
      return `☠ ${who} → ${nameOf(m.target!)}의 저주석(${m.curseValue})! 균열 +${CURSE_CRACKS} → ${m.cracks}/${limit}`;
    case "timeout":
      return `⌛ ${who} 시간 초과 — 차례 넘김`;
  }
}

export default function SealBreakersBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: SealBreakersBoardProps) {
  const sound = getSealBreakersSound;
  useSoundCues(v, sound, sealSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", sealIntensity(v));

  const lv = levelOf(v);
  const max = lv.maxValue;
  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const myTurn = pendingSeats(v).includes(me);
  const ended = v.phase === "ended";
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;

  // selection (cleared whenever the table moves on)
  const [sel, setSel] = useState<{ stage: number; target: Seat | null; index: number | null; value: number | null }>({ stage: -1, target: null, index: null, value: null });
  const cur = sel.stage === v.stage ? sel : { stage: v.stage, target: null, index: null, value: null };
  const held = heldValues(v, me);
  const solos = myTurn ? soloValues(v, me) : [];

  // my-turn chime + last-5-s tick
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

  // spotlight of the last move
  const [spot, setSpot] = useState<{ stage: number; m: MoveRecord } | null>(null);
  const [spotStage, setSpotStage] = useState(v.stage);
  if (spotStage !== v.stage) {
    setSpotStage(v.stage);
    if (v.last) setSpot({ stage: v.stage, m: v.last });
  }
  useEffect(() => {
    if (!spot) return;
    const id = window.setTimeout(() => setSpot(null), 2600);
    return () => window.clearTimeout(id);
  }, [spot]);

  // tiles revealed/marked by the last move flash once
  const fresh = useMemo(() => {
    const set = new Set<string>();
    const m = v.last;
    if (!m) return set;
    if (m.target !== null && m.index !== null) set.add(`${m.target}:${m.index}`);
    for (const i of m.actorIndices) set.add(`${m.actor}:${i}`);
    return set;
  }, [v.last]);

  const order = useMemo(() => Array.from({ length: v.seatCount }, (_, k) => (me + 1 + k) % v.seatCount).filter((s) => s !== me), [v.seatCount, me]);
  const shake = v.last?.kind === "curse" || v.last?.kind === "miss";

  function pickTarget(target: Seat, index: number) {
    if (!myTurn) return;
    sound().play("select");
    setSel({ stage: v.stage, target, index, value: cur.value ?? (held.length === 1 ? held[0] : null) });
  }
  function pickValue(value: number) {
    if (!myTurn) return;
    sound().play("select");
    setSel({ ...cur, stage: v.stage, value });
  }
  function confirm() {
    if (!myTurn || cur.target === null || cur.index === null || cur.value === null) return;
    onAction({ type: "GUESS", seat: me, stage: v.stage, target: cur.target, index: cur.index, value: cur.value });
  }

  const target = cur.target !== null && cur.index !== null ? v.rows[cur.target]?.[cur.index] : null;
  const crackLeft = v.crackLimit - v.cracks;

  return (
    <div className={`relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1d2547] via-[#11162b] to-[#090c18] p-2 text-white sm:p-3`}>
      <MyTurnOverlay isMyTurn={myTurn && !ended} sound={false} />
      <style>{`
        @keyframes sb-pop{0%{transform:scale(.6) rotateY(90deg);opacity:.3}60%{transform:scale(1.12)}100%{transform:scale(1) rotateY(0);opacity:1}}
        @keyframes sb-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}
        @keyframes sb-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
        @keyframes sb-banner{0%{transform:scale(.7);opacity:0}15%{transform:scale(1.05);opacity:1}25%{transform:scale(1)}85%{opacity:1}100%{opacity:0}}
      `}</style>

      {spot && <SpotBanner key={spot.stage} m={spot.m} me={me} nameOf={nameOf} limit={v.crackLimit} />}

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🔮</span>
          봉인 해제단
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">
            {lv.emoji} {lv.label} · 1~{max}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>}
          <SuiteSoundHud suite={sound} icon="🔮" label="Rune Library" preview="solo" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* seal gauge + progress */}
      <div className={`${PANEL} ${shake && spot ? "animate-[sb-shake_0.45s_ease-in-out]" : ""}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5" aria-label={`균열 ${v.cracks}/${v.crackLimit}`}>
            <span className="text-xs font-bold text-white/70">⚡ 봉인 균열</span>
            <span className="flex gap-0.5">
              {Array.from({ length: v.crackLimit }, (_, i) => (
                <span key={i} className={`flex h-5 w-5 items-center justify-center rounded-md border text-[11px] ${i < v.cracks ? "border-rose-300 bg-rose-600/70" : "border-white/20 bg-white/5"}`} aria-hidden>
                  {i < v.cracks ? "✖" : ""}
                </span>
              ))}
            </span>
            <b className={`text-xs tabular-nums ${crackLeft <= 1 && !ended ? "text-rose-300" : "text-white/80"}`}>
              {v.cracks}/{v.crackLimit}
            </b>
          </div>
          <div className="text-xs text-white/70">
            🗝 해제 <b className="tabular-nums text-emerald-200">{revealedNumbers(v)}</b>/{numberedTotal(v)}
            {lv.cursed > 0 && <span className="ml-1.5 text-fuchsia-200">☠ 저주석 {lv.cursed}개 숨음</span>}
          </div>
        </div>
        {crackLeft === 1 && !ended && <p className="mt-1 text-[11px] font-bold text-rose-200">⚠️ 한 번만 더 틀리면 봉인이 깨져요{lv.cursed > 0 ? " (저주석은 +2)" : ""}!</p>}
        {/* public number tracker */}
        <div className="mt-2 flex flex-wrap gap-1" aria-label="숫자별 해제 현황">
          {Array.from({ length: max }, (_, i) => i + 1).map((n) => {
            const r = revealedCount(v, n);
            const mine = v.rows[me]?.filter((st) => isHiddenNumber(st) && st.v === n).length ?? 0;
            return (
              <span key={n} className={`flex min-w-8 flex-col items-center rounded-md px-1 py-0.5 text-[11px] ${r === COPIES ? "bg-emerald-600/30 text-emerald-100/70" : "bg-white/5"}`} title={`${n}: ${r}/${COPIES}개 해제 · 내가 ${mine}개 가짐`}>
                <b className="tabular-nums">{n}</b>
                <span className="text-[8px] leading-none tracking-tighter">
                  {"●".repeat(r)}
                  <span className="text-indigo-300">{"◆".repeat(mine)}</span>
                  <span className="text-white/25">{"○".repeat(Math.max(0, COPIES - r - mine))}</span>
                </span>
              </span>
            );
          })}
        </div>
        <p className="mt-1 text-[10px] text-white/45">● 해제됨 · ◆ 내가 가짐 · ○ 어딘가 숨어 있음</p>
      </div>

      {v.turns < 2 && !ended && <CoachCard />}

      {/* teammates */}
      {order.map((seat) => (
        <div key={seat} className={`${PANEL} ${v.turn === seat && !ended ? "border-cyan-300/50" : ""}`}>
          <div className={H}>
            <span className="flex min-w-0 items-center gap-1.5">
              <SeatDot seat={seat} />
              <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
              {v.turn === seat && !ended && <span className="shrink-0 rounded-full bg-cyan-500/30 px-1.5 text-[10px] text-cyan-100">🎯 차례</span>}
            </span>
            {v.claims[seat].length > 0 && (
              <span className="shrink-0 rounded-full bg-indigo-500/25 px-2 py-0.5 text-[10px] font-semibold text-indigo-100" title="빗나간 선언으로 드러난 숫자 — 이 사람이 아직 갖고 있어요">
                🗣 갖고 있음: {v.claims[seat].join(" · ")}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {v.rows[seat].map((st, i) => (
              <StoneTile
                key={i}
                st={st}
                own={false}
                max={max}
                showAll={ended}
                selected={cur.target === seat && cur.index === i}
                fresh={fresh.has(`${seat}:${i}`)}
                clickable={myTurn && !st.revealed}
                onClick={() => pickTarget(seat, i)}
              />
            ))}
          </div>
        </div>
      ))}

      {/* my row */}
      <div className={`${PANEL} border-indigo-300/40 ${v.turn === me && !ended ? "shadow-[0_0_18px_rgba(103,232,249,0.25)]" : ""}`}>
        <div className={H}>
          <span className="flex items-center gap-1.5">
            <SeatDot seat={me} />내 룬 <span className="font-normal text-white/50">(점선 = 나만 보여요)</span>
          </span>
          {v.claims[me]?.length > 0 && <span className="shrink-0 rounded-full bg-indigo-500/25 px-2 py-0.5 text-[10px] text-indigo-100">🗣 팀원이 아는 내 숫자: {v.claims[me].join(" · ")}</span>}
        </div>
        <div className="flex flex-wrap gap-1">
          {v.rows[me]?.map((st, i) => (
            <StoneTile key={i} st={st} own max={max} fresh={fresh.has(`${me}:${i}`)} selected={myTurn && isHiddenNumber(st) && cur.value === st.v} clickable={myTurn && isHiddenNumber(st)} onClick={() => pickValue(st.v)} />
          ))}
        </div>
      </div>

      {/* action bar */}
      {!ended && myTurn && (
        <div className={`${PANEL} border-cyan-300/50`}>
          <div className={H}>
            <span>🎯 내 차례 — 팀원의 숨은 룬을 고르고, 내가 가진 숫자를 외치세요</span>
          </div>
          <p className="mb-1.5 text-[11px] text-white/70">
            {target ? (
              <>
                고른 룬: <b>{nameOf(cur.target!)}</b>의 {cur.index! + 1}번째
                {markRange(target, max) && <span className="ml-1 text-cyan-200">(표식 {markRange(target, max)})</span>}
                {target.known && <span className="ml-1 text-amber-200">(단서: {target.v})</span>}
              </>
            ) : (
              "① 위에서 팀원의 ? 룬을 눌러 고르세요"
            )}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {held.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => pickValue(n)}
                aria-pressed={cur.value === n}
                className={`h-10 min-w-10 rounded-xl border-2 px-2 text-base font-black tabular-nums transition active:scale-95 ${cur.value === n ? "border-cyan-200 bg-cyan-400 text-slate-900" : "border-indigo-300/50 bg-indigo-500/25 text-indigo-50 hover:bg-indigo-500/40"}`}
              >
                {n}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={confirm}
            disabled={cur.target === null || cur.value === null}
            className="mt-2 w-full rounded-xl bg-cyan-400 py-2.5 text-sm font-black text-slate-900 transition hover:bg-cyan-300 disabled:bg-white/10 disabled:text-white/40"
          >
            {cur.target !== null && cur.value !== null ? `🗝 "${cur.value}!" 이라고 선언` : cur.target === null ? "① 팀원의 룬을 고르세요" : "② 외칠 숫자를 고르세요"}
          </button>
          {solos.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-300/40 bg-amber-400/10 p-2 text-[11px] text-amber-50">
              <span>🌟 남은 {solos.join("·")}은(는) 전부 내 손에! 위험 없이 한 번에:</span>
              {solos.map((n) => (
                <button key={n} type="button" onClick={() => onAction({ type: "SOLO", seat: me, stage: v.stage, value: n })} className="rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-black text-slate-900 hover:bg-amber-300">
                  단독 해제 {n}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {!ended && !myTurn && (
        <div className={`${PANEL} text-center text-sm text-white/70`}>
          <SeatDot seat={v.turn} /> <b>{nameOf(v.turn)}</b>의 차례 — 어떤 룬을 고를지 지켜보세요
        </div>
      )}
      {ended && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {v.log.length === 0 && <li className="text-white/50">봉인 해제를 시작했어요. 처음부터 공개된 👁 단서부터 노려 보세요.</li>}
          {v.log.slice(0, 12).map((m, i) => (
            <li key={`${m.turn}`} className={i === 0 ? "animate-[sb-in_0.3s_ease-out] font-semibold text-white" : ""}>
              {moveLine(m, nameOf, v.crackLimit)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function SpotBanner({ m, me, nameOf, limit }: { m: MoveRecord; me: Seat; nameOf: (s: Seat) => string; limit: number }) {
  const actor = m.actor === me ? "내가" : `${nameOf(m.actor)}이(가)`;
  let cls = "border-emerald-200 from-emerald-700/95 to-emerald-950/95";
  let icon = "✨";
  let title = "";
  let sub = "";
  switch (m.kind) {
    case "pair":
      title = `공명! ${m.value} 짝 해제`;
      sub = `${actor} ${nameOf(m.target!)}의 ${m.value}을(를) 맞혔어요`;
      break;
    case "solo":
      icon = "🌟";
      cls = "border-amber-200 from-amber-600/95 to-amber-950/95";
      title = `단독 해제! ${m.value} ×${m.actorIndices.length}`;
      sub = `${actor} 남은 ${m.value}을(를) 모두 풀었어요`;
      break;
    case "miss":
      icon = "💥";
      cls = "border-rose-200 from-rose-700/95 to-rose-950/95";
      title = m.dir === "up" ? `빗나감 — ${m.value}보다 커요 ↑` : `빗나감 — ${m.value}보다 작아요 ↓`;
      sub = `균열 ${m.cracks}/${limit} · ${nameOf(m.actor)}은(는) ${m.value}을(를) 갖고 있어요`;
      break;
    case "curse":
      icon = "☠";
      cls = "border-fuchsia-200 from-fuchsia-700/95 to-violet-950/95";
      title = `저주석! 균열 +${CURSE_CRACKS}`;
      sub = `${nameOf(m.target!)}의 저주석(${m.curseValue}) · 균열 ${m.cracks}/${limit}`;
      break;
    case "timeout":
      icon = "⌛";
      cls = "border-slate-200 from-slate-600/95 to-slate-900/95";
      title = "시간 초과";
      sub = `${nameOf(m.actor)}의 차례를 넘겨요`;
      break;
  }
  return (
    <div className="pointer-events-none absolute inset-x-2 top-12 z-30 flex justify-center" role="status" aria-live="polite">
      <div className={`w-full max-w-sm animate-[sb-banner_2.6s_ease-out_forwards] rounded-2xl border-2 bg-gradient-to-b px-3 py-2.5 text-center shadow-2xl ${cls}`}>
        <div className="text-3xl">{icon}</div>
        <div className="mt-0.5 break-keep text-base font-black">{title}</div>
        <div className="mt-0.5 break-keep text-xs text-white/85">{sub}</div>
      </div>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-cyan-300/40 bg-cyan-400/10 p-2.5 text-[12px] text-cyan-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🔮 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>모든 줄은 <b>작은 수 → 큰 수</b> 순서로 정렬돼 있어요. 내 숫자는 나만 보여요.</li>
        <li>
          내 차례: 팀원의 <b>? 룬</b> 하나를 고르고 <b>내가 가진 숫자</b>를 외쳐요. 맞으면 두 룬이 함께 열려요.
        </li>
        <li>틀리면 ⚡ 균열 +1, 그 룬에 ↑(더 큼)/↓(더 작음) 표식이 붙어요. ☠ 저주석은 +2!</li>
        <li>균열이 가득 차기 전에 모든 숫자 룬을 열면 팀 승리. 숫자를 직접 말하는 건 반칙이에요 🤫</li>
      </ul>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const won = !!v.outcome?.won;
  return (
    <div className={`${PANEL} ${won ? "border-emerald-300/50" : "border-rose-300/50"}`}>
      <div className="text-center">
        <div className="text-4xl">{won ? "🔓" : "💥"}</div>
        <div className="mt-1 text-lg font-black">{won ? "봉인 해제 성공!" : "봉인이 깨졌어요…"}</div>
        <p className="text-xs text-white/70">
          {won ? `균열 ${v.cracks}/${v.crackLimit} · ${v.turns}턴 만에 모든 룬을 열었어요${v.cracks === 0 ? " — 무결점!" : ""}` : `${revealedNumbers(v)}/${numberedTotal(v)}개까지 열었어요. 남은 룬은 위에 흐리게 보여요.`}
        </p>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        {Array.from({ length: v.seatCount }, (_, seat) => {
          const t = v.tally[seat] ?? {};
          return (
            <div key={seat} className={`flex items-center justify-between rounded-lg px-2 py-1 text-xs ${seat === me ? "bg-indigo-400/15" : "bg-black/20"}`}>
              <span className="flex items-center gap-1 font-bold">
                <SeatDot seat={seat} /> {nameOf(seat)}
              </span>
              <span className="flex gap-2 tabular-nums text-white/80">
                <span title="공명(맞힘)">✨{t.pairs ?? 0}</span>
                <span title="단독 해제">🌟{t.solos ?? 0}</span>
                <span title="빗나감">💥{t.misses ?? 0}</span>
                {(t.curses ?? 0) > 0 && <span title="저주석">☠{t.curses}</span>}
              </span>
            </div>
          );
        })}
      </div>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-cyan-400 py-2.5 text-sm font-bold text-slate-900 hover:bg-cyan-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
