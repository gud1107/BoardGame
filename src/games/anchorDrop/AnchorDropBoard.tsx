"use client";

import MyTurnOverlay, { SIMULTANEOUS_LABEL } from "@/components/common/MyTurnOverlay";
import SeatName from "@/games/shared/bot/SeatName";
import { useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { CATEGORY_INFO, PHRASES, PSYCH_NOTES, QUESTIONS, SEAT_COLORS, SEAT_GLYPHS, TIER_INFO, type Question } from "./data";
import {
  ANCHOR_MS,
  CLOSEST_PTS,
  GUESS_PTS,
  KIND_INFO,
  MISSIONS,
  MISSION_INFO,
  SPIN_MS,
  WIDTHS,
  anchorError,
  anchorPts,
  anchorSeatAt,
  bandAbs,
  bandRel,
  clampValue,
  computeRankings,
  coverRange,
  crowdWisdom,
  estimateError,
  estimatorsOf,
  fromX,
  kindAt,
  pendingSeats,
  profiles,
  questionAt,
  targetBand,
  titles,
  toX,
  totalRounds,
  TITLE_INFO,
  type EngineAction,
  type GameState,
  type Mission,
  type RoundRecord,
  type Seat,
  type TitleKey,
  type Width,
} from "./engine";
import { anchorIntensity, anchorSoundCues, getAnchorDropSound } from "./anchorDropSound";

/**
 * 닻 내리기 board. Always renders the viewer's own `anchorView` — never the
 * hidden missions or anyone else's estimate. The harbour panel is always dark
 * (a foggy night sea), so nothing inside it carries `light:` overrides.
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

/* ── formatting ───────────────────────────────────────────────────── */

export function fmt(v: number, dec: number): string {
  return v.toLocaleString("ko-KR", { maximumFractionDigits: dec });
}
export function fmtQ(q: Question, v: number): string {
  const tight = q.unit === "%" || q.unit === "℃";
  return `${fmt(v, q.dec)}${tight ? "" : " "}${q.unit}`;
}
/** How the anchor sat against the truth: "정답 그대로", "×1.6", "+30년". */
export function anchorGap(q: Question, anchor: number, truth: number): string {
  if (q.scale === "log") {
    const r = anchor / truth;
    if (Math.abs(Math.log(r)) < 0.02) return "정답 그대로";
    return r >= 1 ? `정답 ×${r >= 10 ? r.toFixed(0) : r.toFixed(2).replace(/\.?0+$/, "")}` : `정답 ÷${(1 / r) >= 10 ? (1 / r).toFixed(0) : (1 / r).toFixed(2).replace(/\.?0+$/, "")}`;
  }
  const d = anchor - truth;
  if (Math.abs(d) < 1e-9) return "정답 그대로";
  return `정답 ${d > 0 ? "+" : "−"}${fmt(Math.abs(d), q.dec)}${q.unit}`;
}
function errLabel(q: Question, err: number): string {
  return q.scale === "log" ? `${Math.round((Math.exp(err) - 1) * 100)}%` : `${fmt(err * (q.tol ?? 1), 1)}${q.unit}`;
}
function sig3(v: number): number {
  if (v <= 0) return v;
  const p = 10 ** (Math.floor(Math.log10(v)) - 2);
  return Math.round(v / p) * p;
}

/** 🟢 쉬움 ±6% · 🟡 보통 ±10% · 🔴 어려움 ±14% — the question's difficulty and its 🎯 band. */
function TierBadge({ q }: { q: Question }) {
  const t = TIER_INFO[q.tier];
  const band = q.scale === "log" ? `🎯 ±${Math.round(bandRel(q, 0) * 100)}%` : `🎯 ±${fmt(bandAbs(q, 0), 1)}${q.unit}`;
  return (
    <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-white/75" title="쉬운 문제일수록 확신 폭이 좁아요">
      {t.icon} {t.label} · {band}
    </span>
  );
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

/* ── main ─────────────────────────────────────────────────────────── */

export default function AnchorDropBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: Props) {
  const sound = getAnchorDropSound;
  useSoundCues(v, sound, anchorSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", anchorIntensity(v));

  const nameOf = (s: Seat) => names[s] ?? `${s + 1}번`;
  const q = questionAt(v);
  const kind = kindAt(v);
  const anchorSeat = anchorSeatAt(v);
  const iAnchor = anchorSeat === me;
  const pending = pendingSeats(v);
  const myTurn = pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const ended = v.phase === "ended";
  const last: RoundRecord | undefined = v.history[v.history.length - 1];

  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || v.phase === "reveal" || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound, v.phase]);

  // my own result flash on the reveal
  const [flash, setFlash] = useState<string | null>(null);
  const [seenRound, setSeenRound] = useState(v.history.length);
  if (seenRound !== v.history.length) {
    setSeenRound(v.history.length);
    const r = v.history[v.history.length - 1];
    if (r && v.phase === "reveal") {
      const mine = r.rows[me];
      if (r.anchorSeat === me) setFlash(`⚓ ${r.successes}/${r.answered}명 성공 +${r.anchorDelta}`);
      else if (mine?.hit && mine.width === 0) setFlash("🎯 명중! 좁게 적중");
      else if (mine?.hit) setFlash(`✔️ 적중 +${mine.delta}`);
      else if (mine && mine.est !== null) setFlash("🌊 빗나갔어요");
    }
  }
  useEffect(() => {
    if (!flash) return;
    const r = v.history[v.history.length - 1];
    const mine = r?.rows[me];
    sound().play(r?.anchorSeat === me ? (r.anchorDelta > 0 ? "hit" : "miss") : mine?.hit ? "hit" : "miss");
    const id = window.setTimeout(() => setFlash(null), 1500);
    return () => window.clearTimeout(id);
  }, [flash, me, sound, v.history]);

  const ranks = computeRankings(v);
  const total = totalRounds(v);

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#10263a] via-[#0c1d2e] to-[#07111c] p-2 text-white sm:p-3">
      {/* reveal is a "다음" ack, not a choice */}
      <MyTurnOverlay isMyTurn={myTurn && v.phase !== "reveal"} label={pending.length > 1 ? SIMULTANEOUS_LABEL : undefined} />
      {flash && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/25">
          <span className="animate-[ad-stamp_0.35s_ease-out] rounded-2xl border-4 border-amber-300 bg-black/80 px-5 py-3 text-xl font-black text-amber-100 shadow-2xl sm:text-2xl">{flash}</span>
        </div>
      )}
      <style>{`@keyframes ad-stamp{0%{transform:scale(1.8) rotate(-8deg);opacity:0}100%{transform:scale(1) rotate(-2deg);opacity:1}}@keyframes ad-drop{0%{transform:translateY(-40px);opacity:0}70%{transform:translateY(4px);opacity:1}100%{transform:translateY(0)}}@keyframes ad-roll{0%{transform:translateY(-6px);opacity:.4}100%{transform:translateY(0);opacity:1}}`}</style>

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">⚓</span>
          <span className="break-keep">닻 내리기</span>
          {!ended && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sky-100">
              {v.round + 1}/{total}라운드
            </span>
          )}
          {!ended && (
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${kind === "normal" ? "bg-white/10 text-white/80" : "bg-amber-400/20 text-amber-100"}`}>
              {KIND_INFO[kind].icon} {KIND_INFO[kind].label}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="⚓" label="Harbor Fog" preview="anchor" />
          <button data-bar-dup="rules" type="button" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {!ended && (
        <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl px-3 py-1.5 text-xs ${iAnchor ? "bg-amber-500/15 text-amber-100" : "bg-sky-500/10 text-sky-100"}`}>
          <span className="font-bold">{kind === "roulette" ? "🎡 이번 라운드엔 앵커가 없어요 — 모두 추정" : iAnchor ? "⚓ 이번 라운드 나는 앵커" : "🧭 이번 라운드 나는 추정가"}</span>
          {anchorSeat !== null && !iAnchor && (
            <span className="text-white/60">
              앵커: <SeatBadge seat={anchorSeat} /> {nameOf(anchorSeat)}
            </span>
          )}
          <span className="w-full break-keep text-[11px] text-white/50">{KIND_INFO[kind].rule}</span>
        </div>
      )}

      {v.phase === "anchor" && iAnchor && q && <AnchorPanel v={v} q={q} me={me} onAction={onAction} />}
      {v.phase === "anchor" && !iAnchor && anchorSeat !== null && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col items-center gap-1 rounded-2xl border border-white/10 bg-white/5 px-3 py-5 text-center">
            <span className="animate-bounce text-3xl">⚓</span>
            <p className="break-keep text-sm font-bold">{nameOf(anchorSeat)} 님이 정답을 보며 닻을 고르는 중…</p>
            <p className="break-keep text-[11px] text-white/50">문제는 닻이 내려진 뒤에 공개돼요 — 숫자를 먼저 보게 되는 게 이 게임의 함정!</p>
          </div>
          <TrustPanel v={v} nameOf={nameOf} highlight={anchorSeat} />
        </div>
      )}

      {v.phase === "spin" && <SpinPanel v={v} deadlineMs={deadlineMs} nowMs={nowMs} />}

      {(v.phase === "estimate" || v.phase === "herd") && q && v.anchor && (
        <>
          <QuestionCard v={v} q={q} nameOf={nameOf} showTruth={iAnchor} />
          {iAnchor ? (
            <AnchorWaiting v={v} q={q} nameOf={nameOf} />
          ) : v.phase === "estimate" ? (
            v.submitted[me] ? (
              <Submitted v={v} q={q} me={me} nameOf={nameOf} />
            ) : (
              <EstimatePanel key={`${v.stage}`} v={v} q={q} me={me} onAction={onAction} />
            )
          ) : v.submitted[me] ? (
            <Submitted v={v} q={q} me={me} nameOf={nameOf} />
          ) : v.estimates[me] ? (
            <HerdPanel key={`${v.stage}`} v={v} q={q} me={me} onAction={onAction} />
          ) : (
            <EstimatePanel key={`${v.stage}`} v={v} q={q} me={me} onAction={onAction} />
          )}
          {!iAnchor && kind !== "roulette" && anchorSeat !== null && <TrustPanel v={v} nameOf={nameOf} highlight={anchorSeat} compact />}
        </>
      )}

      {v.phase === "reveal" && last && <RevealPanel v={v} r={last} me={me} nameOf={nameOf} ready={v.ready[me]} onReady={() => onAction({ type: "READY", seat: me, stage: v.stage })} />}

      {ended && <ReportCard v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* scoreboard */}
      {!ended && (
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
          {Array.from({ length: v.seatCount }, (_, s) => s)
            .sort((a, b) => v.scores[b] - v.scores[a] || a - b)
            .map((s) => {
              const waitingOn = pending.includes(s) && v.phase !== "spin";
              const relevant = v.phase === "anchor" ? s === anchorSeat : v.phase === "estimate" || v.phase === "herd" ? estimatorsOf(v).includes(s) : v.phase === "reveal";
              return (
                <div key={s} className={`flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-xs ${s === me ? "bg-white/15 ring-1 ring-white/40" : "bg-white/5"}`}>
                  <SeatBadge seat={s} />
                  <span className="min-w-0 flex-1 truncate">
                    {s === anchorSeat ? "⚓ " : ""}
                    <SeatName>{nameOf(s)}</SeatName>
                  </span>
                  <span className="text-[10px] text-white/55">{ranks.find((r) => r.seat === s)?.rank}위</span>
                  <b className="tabular-nums">{v.scores[s]}</b>
                  {relevant && (
                    <span className="text-[10px]" title={waitingOn ? "고르는 중" : "골랐어요"}>
                      {waitingOn ? "⏳" : "✔️"}
                    </span>
                  )}
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}

/* ── value picker ─────────────────────────────────────────────────── */

function ValuePicker({
  q,
  value,
  onChange,
  presets,
  accent,
}: {
  q: Question;
  value: number | null;
  onChange: (v: number) => void;
  presets?: { label: string; value: number }[];
  accent: "amber" | "sky";
}) {
  const lo = toX(q, q.min);
  const hi = toX(q, q.max);
  const pos = value === null ? 500 : Math.round(((toX(q, value) - lo) / (hi - lo)) * 1000);
  const [draft, setDraft] = useState<string | null>(null);
  const set = (raw: number) => {
    const c = clampValue(q, raw);
    if (c !== null) onChange(c);
  };
  const fromPos = (p: number) => {
    const raw = fromX(q, lo + (p / 1000) * (hi - lo));
    return q.scale === "log" ? Math.max(q.min, sig3(raw)) : raw;
  };
  const steps =
    q.scale === "log"
      ? [
          { label: "÷2", f: (x: number) => x / 2 },
          { label: "−10%", f: (x: number) => x * 0.9 },
          { label: "+10%", f: (x: number) => x * 1.1 },
          { label: "×2", f: (x: number) => x * 2 },
        ]
      : [
          { label: `−${fmt(5 * (q.tol ?? 1), q.dec)}`, f: (x: number) => x - 5 * (q.tol ?? 1) },
          { label: `−${fmt(q.tol ?? 1, q.dec)}`, f: (x: number) => x - (q.tol ?? 1) },
          { label: `+${fmt(q.tol ?? 1, q.dec)}`, f: (x: number) => x + (q.tol ?? 1) },
          { label: `+${fmt(5 * (q.tol ?? 1), q.dec)}`, f: (x: number) => x + 5 * (q.tol ?? 1) },
        ];
  const ring = accent === "amber" ? "focus:border-amber-300 accent-amber-400" : "focus:border-sky-300 accent-sky-400";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <input
          type="text"
          inputMode="decimal"
          aria-label="숫자 입력"
          value={draft ?? (value === null ? "" : fmt(value, q.dec))}
          placeholder="숫자를 적거나 아래 막대를 움직이세요"
          onFocus={() => setDraft(value === null ? "" : String(value))}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value.replace(/[,\s]/g, ""));
            if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= q.min && n <= q.max) onChange(clampValue(q, n)!);
          }}
          onBlur={() => {
            const n = Number((draft ?? "").replace(/[,\s]/g, ""));
            if ((draft ?? "").trim() !== "" && Number.isFinite(n)) set(n);
            setDraft(null);
          }}
          className={`min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-right text-xl font-black tabular-nums text-white placeholder:text-left placeholder:text-xs placeholder:font-normal placeholder:text-white/30 focus:outline-none ${ring}`}
        />
        <span className="shrink-0 text-sm font-bold text-white/70">{q.unit}</span>
      </div>
      <input
        type="range"
        min={0}
        max={1000}
        step={1}
        value={pos}
        aria-label="숫자 막대"
        onChange={(e) => onChange(clampValue(q, fromPos(Number(e.target.value)))!)}
        className={`h-8 w-full cursor-pointer ${ring} ${value === null ? "opacity-50" : ""}`}
      />
      <div className="flex justify-between text-[10px] text-white/50 tabular-nums">
        <span>{fmtQ(q, q.min)}</span>
        {q.scale === "log" && <span>(눈금은 배수 간격)</span>}
        <span>{fmtQ(q, q.max)}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {presets?.map((p) => (
          <button key={p.label} type="button" onClick={() => set(p.value)} className="min-h-[36px] rounded-lg border border-amber-300/40 bg-amber-400/10 px-2 text-[11px] font-semibold text-amber-100">
            {p.label}
          </button>
        ))}
        {value !== null &&
          steps.map((st) => (
            <button key={st.label} type="button" onClick={() => set(st.f(value))} className="min-h-[36px] flex-1 rounded-lg border border-white/15 bg-white/5 px-2 text-[11px] font-semibold text-white/80">
              {st.label}
            </button>
          ))}
      </div>
    </div>
  );
}

/* ── panels ───────────────────────────────────────────────────────── */

function AnchorPanel({ v, q, me, onAction }: { v: GameState; q: Question; me: Seat; onAction: (a: EngineAction) => void }) {
  const mission = v.missions[v.round] as Mission | null;
  const [value, setValue] = useState<number | null>(null);
  const [phrase, setPhrase] = useState(-1);
  const t = q.answer;
  const presets =
    q.scale === "log"
      ? [
          { label: "÷3", value: t / 3 },
          { label: "÷1.5", value: t / 1.5 },
          { label: "정답", value: t },
          { label: "×1.5", value: t * 1.5 },
          { label: "×3", value: t * 3 },
        ]
      : [
          { label: `−${fmt(10 * (q.tol ?? 1), 0)}`, value: t - 10 * (q.tol ?? 1) },
          { label: `−${fmt(4 * (q.tol ?? 1), 0)}`, value: t - 4 * (q.tol ?? 1) },
          { label: "정답", value: t },
          { label: `+${fmt(4 * (q.tol ?? 1), 0)}`, value: t + 4 * (q.tol ?? 1) },
          { label: `+${fmt(10 * (q.tol ?? 1), 0)}`, value: t + 10 * (q.tol ?? 1) },
        ];
  const move = value === null ? null : { value, phrase };
  const err = move ? anchorError(v, me, move) : "숫자를 골라 주세요";
  const sideOk = value === null || !mission || mission === "honest" ? true : mission === "up" ? value > t : value < t;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-amber-300/30 bg-amber-400/5 p-3">
      <p className="flex flex-wrap items-center gap-1.5 break-keep text-[11px] text-white/50">
        {CATEGORY_INFO[q.cat].icon} {CATEGORY_INFO[q.cat].label} <TierBadge q={q} />
      </p>
      <p className="break-keep text-base font-bold">{q.text}</p>
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-black/30 px-3 py-2 text-sm">
        <span>🤫 정답</span>
        <b className="text-lg tabular-nums text-emerald-300">{fmtQ(q, t)}</b>
        <span className="text-[11px] text-white/55">나만 보여요</span>
      </div>
      {mission && (
        <div className="flex items-start gap-2 rounded-xl border-2 border-dashed border-amber-300/60 bg-amber-300/10 px-3 py-2">
          <span className="text-2xl">{MISSION_INFO[mission].icon}</span>
          <div className="min-w-0">
            <p className="text-sm font-black text-amber-100">비밀 미션: {MISSION_INFO[mission].label}</p>
            <p className="break-keep text-[11px] text-amber-100/80">{MISSION_INFO[mission].goal}</p>
            <p className="break-keep text-[10px] text-white/45">성공한 사람 비율로 점수: 전원 +{anchorPts(1)} · ¾ +{anchorPts(0.75)} · ½ +{anchorPts(0.5)} · ¼ +{anchorPts(0.25)} · 1명 이상 +{anchorPts(0.01)}</p>
          </div>
        </div>
      )}
      <ValuePicker q={q} value={value} onChange={setValue} presets={presets} accent="amber" />
      {value !== null && (
        <p className="break-keep text-[11px] text-white/55">
          내 닻은 <b className="text-white">{anchorGap(q, value, t)}</b>
          {!sideOk && <span className="text-rose-300"> · 미션과 반대쪽이에요!</span>}
          {q.scale === "log" && Math.abs(value - sig3(value)) < 1e-9 && value >= 100 && value % 100 === 0 && <span className="text-white/55"> · 💡 딱 떨어지는 숫자는 덜 믿음직해 보일 수 있어요</span>}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-[11px] text-white/50">📢 한마디 (모두에게 보여요)</p>
        <div className="flex flex-wrap gap-1">
          {PHRASES.map((p, i) => (
            <button
              key={p}
              type="button"
              aria-pressed={phrase === i}
              onClick={() => setPhrase(phrase === i ? -1 : i)}
              className={`min-h-[34px] rounded-full border px-2.5 text-[11px] ${phrase === i ? "border-amber-300 bg-amber-300/20 text-amber-50" : "border-white/15 text-white/70"}`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        disabled={!!err}
        onClick={() => move && onAction({ type: "ANCHOR", seat: me, stage: v.stage, move })}
        className="min-h-[48px] rounded-xl bg-amber-500 text-base font-black text-slate-900 disabled:opacity-40"
      >
        ⚓ 닻 내리기
      </button>
      <p className="break-keep text-center text-[10px] text-white/55">{ANCHOR_MS / 1000}초 안에 안 내리면 자동으로 닻이 내려져요 (정직 → 정답, 그 밖엔 1.5배 쪽)</p>
    </div>
  );
}

function SpinPanel({ v, deadlineMs, nowMs }: { v: GameState; deadlineMs: number | null; nowMs: number }) {
  const q = questionAt(v);
  const elapsed = deadlineMs ? SPIN_MS - (deadlineMs - nowMs) : SPIN_MS;
  const stopped = elapsed > 2600;
  const final = v.anchor?.value ?? 0;
  const rolling = q ? fromX(q, toX(q, q.min) + (((nowMs / 90) % 97) / 97) * (toX(q, q.max) - toX(q, q.min))) : 0;
  const shown = stopped || !q ? final : clampValue(q, sig3(rolling)) ?? final;
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-5 text-center">
      <span className={`text-4xl ${stopped ? "" : "animate-spin"}`}>🎡</span>
      <p className="text-[11px] text-white/50">룰렛이 숫자를 고르는 중 — 무작위예요</p>
      <p key={stopped ? "s" : String(Math.floor(nowMs / 90))} className="animate-[ad-roll_0.09s_ease-out] text-3xl font-black tabular-nums text-amber-200">
        {q ? fmtQ(q, shown) : "…"}
      </p>
      {stopped && q && <p className="break-keep text-sm font-bold">{q.text}</p>}
    </div>
  );
}

function QuestionCard({ v, q, nameOf, showTruth }: { v: GameState; q: Question; nameOf: (s: Seat) => string; showTruth: boolean }) {
  const kind = kindAt(v);
  const a = v.anchor!;
  const anchorSeat = anchorSeatAt(v);
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/5 p-3">
      <p className="flex flex-wrap items-center gap-1.5 break-keep text-[11px] text-white/50">
        {CATEGORY_INFO[q.cat].icon} {CATEGORY_INFO[q.cat].label} <TierBadge q={q} />
      </p>
      <p className="break-keep text-base font-bold">{q.text}</p>
      <div className="flex animate-[ad-drop_0.5s_ease-out] flex-wrap items-center gap-2 rounded-xl border border-amber-300/40 bg-amber-300/10 px-3 py-2">
        <span className="text-2xl">{kind === "roulette" ? "🎡" : "⚓"}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] text-amber-100/70">{kind === "roulette" ? "룰렛 숫자 (무작위 — 정답과 무관)" : `${anchorSeat !== null ? nameOf(anchorSeat) : "앵커"} 님이 정답을 보고 내린 닻`}</p>
          <p className="text-2xl font-black tabular-nums text-amber-100">{fmtQ(q, a.value)}</p>
        </div>
        {a.phrase >= 0 && <span className="rounded-2xl rounded-bl-none bg-white px-2.5 py-1 text-xs font-semibold text-slate-900">{PHRASES[a.phrase]}</span>}
      </div>
      {v.autoAnchor && <p className="text-[10px] text-white/45">⌛ 앵커가 시간 안에 못 골라 자동으로 내려진 닻이에요</p>}
      {showTruth && (
        <p className="text-[11px] text-emerald-200">
          🤫 정답 {fmtQ(q, q.answer)} · 미션 {v.missions[v.round] ? `${MISSION_INFO[v.missions[v.round]!].icon} ${MISSION_INFO[v.missions[v.round]!].label}` : ""}
        </p>
      )}
      {v.phase === "herd" && v.herdMedian !== null && (
        <div className="flex items-center gap-2 rounded-xl bg-violet-500/15 px-3 py-2">
          <span className="text-2xl">🐑</span>
          <div>
            <p className="text-[10px] text-violet-100/70">1차 추정 {v.first.filter(Boolean).length || "여러"}개의 중앙값</p>
            <p className="text-xl font-black tabular-nums text-violet-100">{fmtQ(q, v.herdMedian)}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function WidthPicker({ q, value, width, onWidth }: { q: Question; value: number | null; width: Width | null; onWidth: (w: Width) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[11px] text-white/50">📏 얼마나 확신해요? (정답이 범위 안이면 점수)</p>
      <div className="grid grid-cols-3 gap-1">
        {WIDTHS.map((W, i) => {
          const range = value === null ? null : coverRange(q, value, i as Width);
          return (
            <button
              key={W.label}
              type="button"
              aria-pressed={width === i}
              onClick={() => onWidth(i as Width)}
              className={`flex min-h-[64px] flex-col items-center justify-center rounded-xl border px-1 py-1 text-center ${width === i ? "border-sky-300 bg-sky-400/20" : "border-white/15 bg-white/5"}`}
            >
              <span className="text-sm font-bold">
                {W.icon} {W.label}
              </span>
              <span className="text-[11px] font-black text-amber-200">+{W.pts}</span>
              <span className="text-[9px] leading-tight text-white/50 tabular-nums">
                {range ? `${fmt(Math.max(q.min, range[0]), q.dec)}~${fmt(Math.min(q.max, range[1]), q.dec)}` : q.scale === "log" ? `±${Math.round(bandRel(q, i as Width) * 100)}%` : `±${fmt(bandAbs(q, i as Width), 1)}${q.unit}`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function GuessPicker({ guess, onGuess }: { guess: Mission | null; onGuess: (m: Mission) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[11px] text-white/50">🕵️ 앵커의 비밀 미션은? (맞히면 +{GUESS_PTS})</p>
      <div className="grid grid-cols-3 gap-1">
        {MISSIONS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={guess === m}
            onClick={() => onGuess(m)}
            className={`min-h-[44px] rounded-xl border px-1 text-xs font-bold ${guess === m ? "border-amber-300 bg-amber-300/20" : "border-white/15 bg-white/5"}`}
          >
            {MISSION_INFO[m].icon} {MISSION_INFO[m].label}
          </button>
        ))}
      </div>
    </div>
  );
}

function EstimatePanel({ v, q, me, onAction }: { v: GameState; q: Question; me: Seat; onAction: (a: EngineAction) => void }) {
  const roulette = kindAt(v) === "roulette";
  const [value, setValue] = useState<number | null>(null);
  const [width, setWidth] = useState<Width | null>(null);
  const [guess, setGuess] = useState<Mission | null>(null);
  const est = value === null || width === null ? null : { value, width, guess: roulette ? null : guess };
  const err = !est ? (value === null ? "숫자를 정해 주세요" : "확신 폭을 골라 주세요") : estimateError(v, me, est);
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-sky-300/25 bg-sky-400/5 p-3">
      <p className="text-sm font-bold">🧭 내 추정</p>
      <ValuePicker q={q} value={value} onChange={setValue} accent="sky" />
      <WidthPicker q={q} value={value} width={width} onWidth={setWidth} />
      {!roulette && <GuessPicker guess={guess} onGuess={setGuess} />}
      <button
        type="button"
        disabled={!!err}
        onClick={() => est && onAction({ type: "ESTIMATE", seat: me, stage: v.stage, est })}
        className="min-h-[48px] rounded-xl bg-sky-500 text-base font-black text-slate-900 disabled:opacity-40"
      >
        {err ? `✋ ${err}` : "📮 제출"}
      </button>
      <p className="break-keep text-center text-[10px] text-white/55">
        가장 가까운 추정 +{CLOSEST_PTS}
        {kindAt(v) === "double" ? " · ✨ 이번 라운드 점수 ×2" : ""} · 시간이 지나면 이번 라운드는 0점
      </p>
    </div>
  );
}

function HerdPanel({ v, q, me, onAction }: { v: GameState; q: Question; me: Seat; onAction: (a: EngineAction) => void }) {
  const mine = v.estimates[me]!;
  const [value, setValue] = useState<number | null>(mine.value);
  const [width, setWidth] = useState<Width | null>(mine.width);
  const changed = value !== mine.value || width !== mine.width;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-violet-300/30 bg-violet-400/5 p-3">
      <p className="break-keep text-sm font-bold">
        🐑 내 1차 추정: <span className="tabular-nums">{fmtQ(q, mine.value)}</span> {WIDTHS[mine.width].icon}
      </p>
      <p className="break-keep text-[11px] text-white/50">모두의 중앙값을 봤어요. 따라갈까요, 버틸까요? (미션 추리는 그대로)</p>
      <ValuePicker q={q} value={value} onChange={setValue} accent="sky" />
      <WidthPicker q={q} value={value} width={width} onWidth={setWidth} />
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" onClick={() => onAction({ type: "KEEP", seat: me, stage: v.stage })} className="min-h-[48px] rounded-xl border border-white/20 bg-white/5 text-sm font-bold">
          🪨 그대로 갈래요
        </button>
        <button
          type="button"
          disabled={!changed || value === null || width === null}
          onClick={() => value !== null && width !== null && onAction({ type: "ESTIMATE", seat: me, stage: v.stage, est: { value, width, guess: mine.guess } })}
          className="min-h-[48px] rounded-xl bg-violet-400 text-sm font-black text-slate-900 disabled:opacity-40"
        >
          ✏️ 고쳐서 내기
        </button>
      </div>
    </div>
  );
}

function Submitted({ v, q, me, nameOf }: { v: GameState; q: Question; me: Seat; nameOf: (s: Seat) => string }) {
  const mine = v.estimates[me];
  const waiting = pendingSeats(v);
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-white/10 bg-white/5 p-3 text-sm">
      {mine ? (
        <p className="break-keep">
          ✔️ 냈어요: <b className="tabular-nums">{fmtQ(q, mine.value)}</b> · {WIDTHS[mine.width].icon} {WIDTHS[mine.width].label}
          {mine.guess ? ` · ${MISSION_INFO[mine.guess].icon} ${MISSION_INFO[mine.guess].label}` : ""}
        </p>
      ) : (
        <p>✔️ 그대로 가기로 했어요</p>
      )}
      <p className="break-keep text-[11px] text-white/50">{waiting.length > 0 ? `기다리는 중: ${waiting.map(nameOf).join(", ")}` : "곧 공개돼요!"}</p>
    </div>
  );
}

function AnchorWaiting({ v, q, nameOf }: { v: GameState; q: Question; nameOf: (s: Seat) => string }) {
  const est = estimatorsOf(v);
  const done = est.filter((s) => v.submitted[s]).length;
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-amber-300/25 bg-amber-400/5 p-3 text-sm">
      <p className="break-keep font-bold">
        ⚓ 내 닻: <span className="tabular-nums">{fmtQ(q, v.anchor!.value)}</span> <span className="text-[11px] font-normal text-white/50">({anchorGap(q, v.anchor!.value, q.answer)})</span>
      </p>
      <p className="text-[11px] text-white/60">
        {v.phase === "herd" ? "🐑 모두 중앙값을 보고 고치는 중" : "모두 추정하는 중"} · ✔️ {done}/{est.length}
        {est.length - done > 0 && ` (기다리는 중: ${est.filter((s) => !v.submitted[s]).map(nameOf).join(", ")})`}
      </p>
      <p className="break-keep text-[10px] text-white/55">💬 채팅으로 바람을 잡아도 돼요 — 단, 정답을 그대로 말하면 재미가 없겠죠?</p>
    </div>
  );
}

/** Each player's anchor record so far — the table's only evidence of who shades how. */
function TrustPanel({ v, nameOf, highlight, compact }: { v: GameState; nameOf: (s: Seat) => string; highlight: Seat; compact?: boolean }) {
  const bySeat = useMemo(() => {
    const m = new Map<Seat, RoundRecord[]>();
    for (const h of v.history) if (h.anchorSeat !== null) m.set(h.anchorSeat, [...(m.get(h.anchorSeat) ?? []), h]);
    return m;
  }, [v.history]);
  const seats = compact ? [highlight] : Array.from({ length: v.seatCount }, (_, s) => s);
  const rows = seats.filter((s) => (bySeat.get(s)?.length ?? 0) > 0);
  if (rows.length === 0) return compact ? <p className="text-[10px] text-white/55">🗂 {nameOf(highlight)} 님은 아직 앵커 기록이 없어요</p> : null;
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-black/20 p-2">
      <p className="text-[11px] font-bold text-white/60">🗂 앵커 기록 (지난 라운드)</p>
      {rows.map((s) => (
        <div key={s} className={`flex flex-wrap items-center gap-1 text-[11px] ${s === highlight ? "text-amber-100" : "text-white/70"}`}>
          <SeatBadge seat={s} />
          <span className="max-w-[7rem] truncate font-semibold">
            <SeatName>{nameOf(s)}</SeatName>
          </span>
          {bySeat.get(s)!.map((h) => {
            const qq = QUESTIONS[h.q];
            return (
              <span key={h.round} className="rounded-full bg-white/10 px-1.5 py-0.5 tabular-nums">
                {h.mission ? MISSION_INFO[h.mission].icon : ""} {anchorGap(qq, h.anchor, h.truth).replace("정답 ", "")} · {h.successes}/{h.answered}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/* ── reveal ───────────────────────────────────────────────────────── */

function NumberLine({ r, q, nameOf }: { r: RoundRecord; q: Question; nameOf: (s: Seat) => string }) {
  const pts: { x: number; kind: "truth" | "anchor" | "median" | "est" | "first"; seat?: Seat; hit?: boolean }[] = [];
  pts.push({ x: toX(q, r.truth), kind: "truth" }, { x: toX(q, r.anchor), kind: "anchor" });
  if (r.crowdMedian !== null) pts.push({ x: toX(q, r.crowdMedian), kind: "median" });
  r.rows.forEach((row, seat) => {
    if (row.est === null) return;
    pts.push({ x: toX(q, row.est), kind: "est", seat, hit: row.hit });
    if (row.first !== null && row.first !== row.est) pts.push({ x: toX(q, row.first), kind: "first", seat });
  });
  let lo = Math.min(...pts.map((p) => p.x));
  let hi = Math.max(...pts.map((p) => p.x));
  const minSpan = q.scale === "log" ? Math.log(1.6) : 4;
  if (hi - lo < minSpan) {
    const c = (hi + lo) / 2;
    lo = c - minSpan / 2;
    hi = c + minSpan / 2;
  }
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;
  const at = (x: number) => `${((x - lo) / (hi - lo)) * 100}%`;
  // stack estimate dots so they don't overlap
  const ests = pts.filter((p) => p.kind === "est").sort((a, b) => a.x - b.x);
  const level = new Map<Seat, number>();
  const lastAt: number[] = [];
  for (const p of ests) {
    const pos = (p.x - lo) / (hi - lo);
    let l = 0;
    while (lastAt[l] !== undefined && pos - lastAt[l] < 0.07) l++;
    lastAt[l] = pos;
    level.set(p.seat!, l);
  }
  const rowsH = Math.max(1, ...[...level.values()].map((l) => l + 1));
  const [tLo, tHi] = targetBand(q, r.truth);
  const bandLo = toX(q, Math.max(tLo, q.min));
  const bandHi = toX(q, tHi);
  return (
    <div className="relative mt-6 w-full" style={{ height: 34 + rowsH * 22 }} aria-label="수직선: 정답, 닻, 추정">
      <div className="absolute left-0 right-0 top-[22px] h-0.5 bg-white/25" />
      <div className="absolute top-[16px] h-3 rounded bg-emerald-400/25" style={{ left: at(Math.max(lo, bandLo)), width: `calc(${at(Math.min(hi, bandHi))} - ${at(Math.max(lo, bandLo))})` }} title="정답의 🎯 범위" />
      {pts
        .filter((p) => p.kind === "first")
        .map((p) => {
          const est = pts.find((e) => e.kind === "est" && e.seat === p.seat)!;
          const a = Math.min(p.x, est.x);
          const b = Math.max(p.x, est.x);
          const y = 34 + (level.get(p.seat!) ?? 0) * 22 + 8;
          return <div key={`f${p.seat}`} className="absolute h-0.5 bg-violet-300/60" style={{ left: at(a), width: `calc(${at(b)} - ${at(a)})`, top: y }} title="🐑 1차 → 최종" />;
        })}
      <Marker left={at(toX(q, r.truth))} top={-6} label={`⭐ 정답 ${fmtQ(q, r.truth)}`} tone="emerald" />
      <Marker left={at(toX(q, r.anchor))} top={26} label="⚓" tone="amber" small />
      {r.crowdMedian !== null && <Marker left={at(toX(q, r.crowdMedian))} top={26} label="🧠" tone="violet" small />}
      {ests.map((p) => (
        <span
          key={`e${p.seat}`}
          className={`absolute flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full text-[10px] font-black text-slate-900 ${p.hit ? "ring-2 ring-emerald-300" : ""}`}
          style={{ left: at(p.x), top: 34 + (level.get(p.seat!) ?? 0) * 22, background: SEAT_COLORS[p.seat!] }}
          title={`${nameOf(p.seat!)}: ${fmtQ(q, fromX(q, p.x))}${p.hit ? " (적중)" : ""}`}
        >
          {SEAT_GLYPHS[p.seat!]}
        </span>
      ))}
    </div>
  );
}

function Marker({ left, top, label, tone, small }: { left: string; top: number; label: string; tone: "emerald" | "amber" | "violet"; small?: boolean }) {
  const c = tone === "emerald" ? "bg-emerald-400 text-slate-900" : tone === "amber" ? "bg-amber-300 text-slate-900" : "bg-violet-300 text-slate-900";
  return (
    <span className={`absolute -translate-x-1/2 whitespace-nowrap rounded-full px-1.5 font-black ${c} ${small ? "text-[10px]" : "text-[11px]"}`} style={{ left, top }}>
      {label}
    </span>
  );
}

function noteFor(r: RoundRecord, v: GameState): string {
  const pick = (arr: string[]) => arr[r.round % arr.length];
  if (r.kind === "roulette") return pick(PSYCH_NOTES.roulette);
  if (r.kind === "herd") return pick(PSYCH_NOTES.herd);
  if (r.kind === "flash") return pick(PSYCH_NOTES.flash);
  const pool = [...PSYCH_NOTES.anchor, ...PSYCH_NOTES.precise, ...PSYCH_NOTES.crowd, ...PSYCH_NOTES.confidence, ...PSYCH_NOTES.expert];
  return pool[(r.round + v.seatCount) % pool.length];
}

function RevealPanel({ v, r, me, nameOf, ready, onReady }: { v: GameState; r: RoundRecord; me: Seat; nameOf: (s: Seat) => string; ready: boolean; onReady: () => void }) {
  const q = QUESTIONS[r.q];
  const order = r.rows
    .map((row, seat) => ({ row, seat }))
    .filter((x) => x.seat !== r.anchorSeat)
    .sort((a, b) => (a.row.est === null ? 1 : 0) - (b.row.est === null ? 1 : 0) || Math.abs(toX(q, a.row.est ?? 0) - toX(q, r.truth)) - Math.abs(toX(q, b.row.est ?? 0) - toX(q, r.truth)));
  const mine = r.rows[me];
  const pulls = r.rows.filter((x) => x.pull !== null).map((x) => Math.max(0, Math.min(1, x.pull!)));
  const avgPull = pulls.length ? Math.round((pulls.reduce((a, b) => a + b, 0) / pulls.length) * 100) : null;
  const mult = r.kind === "double" ? 2 : 1;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/5 p-3">
      <p className="break-keep text-sm font-bold">{q.text}</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-white/50">정답</span>
        <b className="text-2xl tabular-nums text-emerald-300">{fmtQ(q, r.truth)}</b>
        {q.note && <span className="break-keep text-[11px] text-white/50">— {q.note}</span>}
      </div>
      {r.mission && r.anchorSeat !== null && (
        <div className="flex animate-[ad-stamp_0.35s_ease-out] flex-wrap items-center gap-2 rounded-xl border-2 border-amber-300/70 bg-amber-300/10 px-3 py-2 text-sm">
          <span className="text-2xl">{MISSION_INFO[r.mission].icon}</span>
          <span className="break-keep">
            <SeatBadge seat={r.anchorSeat} /> <b>{nameOf(r.anchorSeat)}</b>의 미션은 <b className="text-amber-200">{MISSION_INFO[r.mission].label}</b>! 닻 {fmtQ(q, r.anchor)} ({anchorGap(q, r.anchor, r.truth)})
            {r.phrase >= 0 ? ` · “${PHRASES[r.phrase]}”` : ""}
          </span>
          <span className="ml-auto font-black tabular-nums text-amber-100">
            {r.successes}/{r.answered}명 → +{r.anchorDelta}
          </span>
        </div>
      )}
      {r.kind === "roulette" && <p className="break-keep text-xs text-amber-100">🎡 룰렛 숫자 {fmtQ(q, r.anchor)} ({anchorGap(q, r.anchor, r.truth)}) — 무작위였어요</p>}

      <NumberLine r={r} q={q} nameOf={nameOf} />

      <div className="flex flex-col gap-0.5">
        {order.map(({ row, seat }) => (
          <div key={seat} className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs ${seat === me ? "bg-white/15" : "bg-black/20"}`}>
            <SeatBadge seat={seat} />
            <span className="min-w-0 flex-1 truncate"><SeatName>{nameOf(seat)}</SeatName></span>
            {row.est === null ? (
              <span className="text-white/55">⌛ 시간 초과</span>
            ) : (
              <>
                {row.first !== null && row.first !== row.est && <span className="text-[10px] text-violet-200 tabular-nums">{fmt(row.first, q.dec)}→</span>}
                <span className="tabular-nums">{fmt(row.est, q.dec)}</span>
                <span title={WIDTHS[row.width!].label}>{WIDTHS[row.width!].icon}</span>
                <span className={row.hit ? "text-emerald-300" : "text-white/50"}>{row.hit ? "✔" : "✘"}</span>
                {row.guess && <span className={row.guessOk ? "" : "opacity-35"}>{MISSION_INFO[row.guess].icon}</span>}
                {row.closest && <span title="가장 가까움">🏅</span>}
                <b className={`w-8 text-right tabular-nums ${row.delta > 0 ? "text-amber-200" : "text-white/55"}`}>+{row.delta}</b>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1 rounded-xl bg-black/25 p-2 text-[11px] text-white/75">
        <p className="font-bold text-white/85">🧪 이번 라운드 심리 리포트</p>
        {avgPull !== null && (
          <p className="break-keep">
            ⚓ 평균 <b className="text-amber-200">{avgPull}%</b> 닻 쪽으로 끌려갔어요 (0% = 정답에 정확히, 100% = 닻 그대로)
            {mine?.pull !== null && mine?.pull !== undefined && <> · 나는 <b>{Math.round(Math.max(0, Math.min(1, mine.pull)) * 100)}%</b></>}
          </p>
        )}
        {r.crowdMedian !== null && r.crowdErr !== null && r.meanErr !== null && r.answered >= 3 && (
          <p className="break-keep">
            🧠 모두의 중앙값 {fmtQ(q, r.crowdMedian)} — 오차 {errLabel(q, r.crowdErr)} (한 사람 평균 오차 {errLabel(q, r.meanErr)})
            {r.crowdErr < r.meanErr ? " · 군중이 더 정확했어요" : " · 이번엔 군중도 함께 끌려갔어요"}
          </p>
        )}
        {r.kind === "herd" && <p className="break-keep">🐑 {r.rows.filter((x) => x.first !== null && x.first !== x.est).length}명이 중앙값을 보고 추정을 고쳤어요</p>}
        {mult > 1 && <p>✨ 마지막 두 배 라운드였어요</p>}
        <p className="break-keep text-white/55">{noteFor(r, v)}</p>
      </div>

      <button type="button" disabled={ready} onClick={onReady} className="min-h-[44px] rounded-xl bg-white/90 text-sm font-black text-slate-900 disabled:opacity-50">
        {ready ? `✔️ 다음 라운드를 기다리는 중 (${v.ready.filter(Boolean).length}/${v.seatCount})` : v.round + 1 >= totalRounds(v) ? "🏁 최종 결과 보기" : "▶ 다음 라운드"}
      </button>
    </div>
  );
}

/* ── end ──────────────────────────────────────────────────────────── */

function ReportCard({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  const ps = profiles(v);
  const ts = titles(v);
  const wisdom = crowdWisdom(v);
  const titleOf = (s: Seat) => (Object.entries(ts) as [TitleKey, Seat][]).filter(([, seat]) => seat === s).map(([k]) => k);
  const mine = ps[me];
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-[#f3efe3] p-3 text-slate-900">
      <p className="text-center text-lg font-black">⚓ 항해 일지 — 최종 결과</p>
      <div className="flex flex-col gap-1">
        {[...ranks]
          .sort((a, b) => a.rank - b.rank || a.seat - b.seat)
          .map((r) => (
            <div key={r.seat} className={`flex flex-wrap items-center gap-2 rounded-lg border px-2 py-2 text-sm ${r.seat === me ? "border-slate-900 bg-white" : "border-slate-300 bg-white/60"}`}>
              <span className="w-6 text-center font-black">{r.rank === 1 ? "🏆" : `${r.rank}`}</span>
              <SeatBadge seat={r.seat} />
              <span className="min-w-0 flex-1 truncate font-semibold"><SeatName>{nameOf(r.seat)}</SeatName></span>
              {titleOf(r.seat).map((k) => (
                <span key={k} className="rounded bg-slate-200 px-1.5 text-[10px] font-bold" title={TITLE_INFO[k].why}>
                  {TITLE_INFO[k].icon} {TITLE_INFO[k].label}
                </span>
              ))}
              <b className="w-10 text-right tabular-nums">{v.scores[r.seat]}</b>
            </div>
          ))}
      </div>

      <div className="flex flex-col gap-1 rounded-xl bg-white p-2 text-xs">
        <p className="font-black">🧪 나의 심리 프로필</p>
        <p className="break-keep">
          ⚓ 닻 끌림 지수: <b>{mine.pull === null ? "측정 안 됨" : `${mine.pull}%`}</b>
          {mine.pull !== null && <span className="text-slate-500"> {mine.pull <= 20 ? "— 바위처럼 단단해요" : mine.pull <= 45 ? "— 보통 사람 수준이에요" : "— 닻을 꽤 믿는 편이에요"}</span>}
        </p>
        <p className="break-keep">
          🎯 좁게 적중률: <b>{mine.narrowBets ? `${mine.narrowHits}/${mine.narrowBets} (${Math.round((mine.narrowHits / mine.narrowBets) * 100)}%)` : "좁게를 안 걸었어요"}</b>
          {mine.narrowBets >= 3 && mine.narrowHits / mine.narrowBets < 0.4 && <span className="text-slate-500"> — 과신 주의! 생각보다 범위를 넓게 잡는 게 이득일 수 있어요</span>}
        </p>
        <p>
          🔮 미션 추리: <b>{mine.guesses ? `${mine.guessOk}/${mine.guesses} (${Math.round((mine.guessOk / mine.guesses) * 100)}%)` : "—"}</b> <span className="text-slate-500">(아무렇게나 찍으면 약 33%)</span>
        </p>
        <p>
          ⚓ 앵커일 때: <b>{mine.anchorTurns}번 · {mine.anchorFaced ? `${mine.anchorSucc}/${mine.anchorFaced}명을 원하는 쪽으로` : "—"}</b>
        </p>
      </div>

      {wisdom && (
        <p className="break-keep rounded-xl bg-white p-2 text-xs">
          🧠 <b>군중의 지혜</b> — {wisdom.rounds}라운드 중 {wisdom.beat}라운드에서 모두의 중앙값이 한 사람 평균보다 정확했어요. (골턴의 황소 실험처럼, 혼자보다 여럿의 중앙값이 대개 더 정확해요 — 서로 따라가지 않는다면요)
        </p>
      )}
      <details className="rounded-xl bg-white p-2 text-[11px] text-slate-700">
        <summary className="cursor-pointer font-bold">📚 이 게임에 숨은 심리학 (펼치기)</summary>
        <ul className="mt-1 flex list-disc flex-col gap-1 pl-4">
          {[...PSYCH_NOTES.roulette.slice(0, 1), ...PSYCH_NOTES.anchor.slice(0, 1), ...PSYCH_NOTES.precise, ...PSYCH_NOTES.crowd, ...PSYCH_NOTES.herd.slice(0, 1), ...PSYCH_NOTES.confidence, ...PSYCH_NOTES.expert.slice(0, 1)].map((n) => (
            <li key={n} className="break-keep">
              {n}
            </li>
          ))}
        </ul>
      </details>
      <button type="button" onClick={onGameEnd} className="mx-auto min-h-[44px] rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white">
        결과 저장하고 마치기
      </button>
    </div>
  );
}
