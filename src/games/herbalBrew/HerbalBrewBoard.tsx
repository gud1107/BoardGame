"use client";

import { useEffect, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  coinFame,
  computeRankings,
  expectedGain,
  HERBS,
  MARKET,
  MAX_BUYS,
  overChance,
  pendingSeats,
  potencySteps,
  rawPotency,
  RECIPES,
  recipeMet,
  shopCost,
  shopLegal,
  TOX_LIMIT,
  toxOf,
  TUNING,
  type EngineAction,
  type GameState,
  type Herb,
  type HerbKind,
  type Seat,
  type ShopItem,
  type Status,
  type StepRecord,
} from "./engine";
import { brewIntensity, brewSoundCuesFor, getHerbalBrewSound } from "./herbalBrewSound";

export interface HerbalBrewBoardProps {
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
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB"];

const PANEL = "rounded-2xl border border-white/10 bg-[#211a14]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/80";
const pct = (p: number) => `${Math.round(p * 100)}%`;

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

const herbLabel = (h: Herb) => (h.k === "poison" ? `${HERBS.poison.name} ${h.v}` : HERBS[h.k].name);

/** One herb token: emoji + shape mark (+ 독기 number on ☠️), never colour alone. */
function HerbToken({ h, size = "md", fresh, add }: { h: Herb; size?: "sm" | "md" | "lg"; fresh?: boolean; add?: number }) {
  const info = HERBS[h.k];
  const dims = size === "lg" ? "h-12 w-12 text-2xl" : size === "md" ? "h-9 w-9 text-lg" : "h-6 w-6 text-[13px]";
  const toxic = h.k === "poison" || h.k === "aconite";
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full border-2 ${toxic ? "border-rose-300/80 bg-rose-950/70" : "border-amber-200/60 bg-amber-950/50"} ${dims} ${fresh ? "animate-[hb-drop_0.45s_ease-out]" : ""}`}
      title={`${herbLabel(h)} — ${info.text}`}
    >
      <span aria-hidden>{info.emoji}</span>
      <span className="sr-only">{herbLabel(h)}</span>
      {size !== "sm" && (
        <span className="absolute -right-1 -top-1 rounded-full bg-black/80 px-0.5 text-[9px] leading-tight" style={{ color: info.color }} aria-hidden>
          {info.shape}
        </span>
      )}
      {h.k === "poison" && <span className="absolute -bottom-1 -right-1 rounded-full bg-violet-600 px-1 text-[9px] font-black leading-tight text-white">{h.v}</span>}
      {add !== undefined && add > 0 && size !== "sm" && <span className="absolute -bottom-1 -left-1 rounded-full bg-amber-400 px-1 text-[9px] font-black leading-tight text-black">+{add}</span>}
    </span>
  );
}

/** 독기 meter: 7 cells, the 8th is the boil-over line. */
function ToxGauge({ tox, small }: { tox: number; small?: boolean }) {
  const shown = Math.max(0, tox);
  const over = tox > TOX_LIMIT;
  return (
    <div className="flex items-center gap-1" aria-label={`독기 ${shown} / ${TOX_LIMIT}${over ? " 넘침" : ""}`}>
      <div className="flex gap-[2px]">
        {Array.from({ length: TOX_LIMIT }, (_, i) => (
          <span
            key={i}
            className={`${small ? "h-2 w-1.5" : "h-3.5 w-3"} rounded-sm ${i < shown ? (over ? "bg-rose-500" : i >= TOX_LIMIT - 2 ? "bg-orange-400" : "bg-violet-400") : "bg-white/10"}`}
          />
        ))}
        <span className={`${small ? "h-2 w-1.5" : "h-3.5 w-3"} rounded-sm border border-dashed ${over ? "border-rose-300 bg-rose-500" : "border-rose-300/60"}`} aria-hidden />
      </div>
      {!small && (
        <span className={`text-[11px] font-black tabular-nums ${over ? "text-rose-300" : "text-violet-200"}`}>
          ☠️ {shown}/{TOX_LIMIT}
          {over ? " 넘침!" : ""}
        </span>
      )}
    </div>
  );
}

function statusLabel(st: Status): { icon: string; text: string; cls: string } {
  switch (st) {
    case "brewing":
      return { icon: "🫖", text: "달이는 중", cls: "bg-amber-500/25 text-amber-100" };
    case "done":
      return { icon: "🔥", text: "불 끔", cls: "bg-emerald-500/25 text-emerald-100" };
    case "over":
      return { icon: "💥", text: "넘침", cls: "bg-rose-500/30 text-rose-100" };
  }
}

function stepLines(rec: StepRecord, v: GameState, nameOf: (s: Seat) => string, me: Seat): string[] {
  const out: string[] = [];
  for (const d of rec.draws) {
    if (d.auto && d.seat !== me) continue;
    const herbs = d.herbs.map((h) => `${HERBS[h.k].emoji}${h.k === "poison" ? h.v : ""}`).join("");
    out.push(d.auto ? `🫖 ${nameOf(d.seat)}: 안전 구간 자동 ${herbs}` : `🥄 ${nameOf(d.seat)} 한 줌 더 → ${herbs}`);
  }
  for (const seat of rec.stopped) out.push(`🔥 ${nameOf(seat)} 불 끔 — 약효 ${rawPotency(v.pots[seat], v.broth[seat])}`);
  for (const seat of rec.over) out.push(`💥 ${nameOf(seat)} 탕약이 넘쳤어요! (독기 ${toxOf(v.pots[seat])}) ⭐ 반토막`);
  return out;
}

export default function HerbalBrewBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: HerbalBrewBoardProps) {
  const sound = getHerbalBrewSound;
  useSoundCues(v, sound, brewSoundCuesFor(me));
  useSuiteBgm(sound, v.phase !== "ended", brewIntensity(v, me));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(v);
  const myPending = pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;

  // decide chime when it becomes my turn to choose; tick in the last 5 s
  const decidedRef = useRef(-1);
  useEffect(() => {
    if (myPending && v.phase === "brew" && decidedRef.current !== v.stage) {
      decidedRef.current = v.stage;
      sound().play("decide");
    }
  }, [myPending, v.phase, v.stage, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myPending, secLeft, sound]);

  // running log (each stage change carries one new step record)
  const [log, setLog] = useState<{ k: string; text: string }[]>([]);
  const [loggedStage, setLoggedStage] = useState(-1);
  const [flash, setFlash] = useState<number | null>(null);
  if (v.stage !== loggedStage) {
    setLoggedStage(v.stage);
    if (v.last && v.phase === "brew") {
      const lines = stepLines(v.last, v, nameOf, me).map((text, i) => ({ k: `${v.stage}-${i}`, text }));
      if (lines.length) setLog((prev) => [...lines.reverse(), ...prev].slice(0, 14));
      if (v.last.over.includes(me)) setFlash(v.stage);
    }
    if (v.phase !== "brew" && v.history.length) {
      const h = v.history[v.history.length - 1];
      const mine = h.seats[me];
      setLog((prev) => [{ k: `${v.stage}-day`, text: `📊 ${h.day}일째 끝 — 내 탕약 약효 ${mine?.potency ?? 0}${mine?.over ? " (넘쳐서 반토막)" : ""} → ⭐ +${mine?.fame ?? 0} · 🪙 +${mine?.coins ?? 0}` }, ...prev].slice(0, 14));
    }
  }
  useEffect(() => {
    if (flash === null) return;
    const id = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(id);
  }, [flash]);

  const recipe = v.recipes[v.day - 1];

  return (
    <div className={`relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#3a2716] via-[#1d150e] to-[#0e0a07] p-2 text-white sm:p-3 ${flash !== null ? "animate-[hb-shake_0.5s_ease-in-out]" : ""}`}>
      <style>{`
        @keyframes hb-drop{0%{transform:translateY(-18px) scale(.7);opacity:0}70%{transform:translateY(2px) scale(1.08);opacity:1}100%{transform:translateY(0) scale(1)}}
        @keyframes hb-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(7px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
        @keyframes hb-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
        @keyframes hb-steam{0%{transform:translateY(0) scale(.8);opacity:.0}30%{opacity:.55}100%{transform:translateY(-22px) scale(1.3);opacity:0}}
      `}</style>
      {flash !== null && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-rose-700/35">
          <span className="rounded-2xl bg-black/75 px-5 py-3 text-center text-2xl font-black">
            💥 탕약이 넘쳤다!
            <span className="mt-1 block text-sm font-bold text-rose-100">오늘 ⭐ 명성은 반토막 · 🪙 엽전은 그대로</span>
          </span>
        </div>
      )}

      {/* Silent players had only the buttons appearing to go by — a slim chip says it's time to choose
          (frequent: a choice comes every draw). The suite's own "decide" cue is the sound. */}
      <MyTurnOverlay isMyTurn={myPending && v.phase !== "ended"} sound={false} frequent label={v.phase === "shop" ? "🛒 장 보기!" : "🥄 한 줌 더? 🔥 불 끄기?"} />

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🫖</span>
          탕약 달이기
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
            📅 {Math.min(v.day, v.options.days)}/{v.options.days}일째
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase !== "ended" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="🫖" label="Simmering Clinic" preview="decide" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {v.day === 1 && v.phase === "brew" && <CoachCard />}

      {v.phase !== "ended" && recipe && <RecipeStrip v={v} me={me} />}

      {v.phase === "brew" && <MyPot v={v} me={me} myPending={myPending} onChoose={(draw) => onAction({ type: "CHOOSE", seat: me, stage: v.stage, draw })} />}
      {v.phase === "shop" && <ShopPanel v={v} me={me} nameOf={nameOf} myPending={myPending} onBuy={(items) => onAction({ type: "SHOP", seat: me, stage: v.stage, items })} />}
      {v.phase === "ended" && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* the table */}
      <div className={PANEL}>
        <div className={H}>
          <span>👥 한의원 견습생들</span>
          <span className="font-normal text-white/55">⭐ 명성 · 🪙 엽전</span>
        </div>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {v.status.map((st, seat) => {
            const s = statusLabel(st);
            const waiting = pending.includes(seat);
            const pot = v.pots[seat];
            return (
              <div key={seat} className={`flex flex-col gap-0.5 rounded-xl border px-2 py-1 text-xs ${seat === me ? "border-amber-300/60 bg-amber-400/10" : "border-white/10 bg-black/20"}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="flex min-w-0 items-center gap-1 font-bold">
                    <SeatDot seat={seat} />
                    <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                    {v.phase === "brew" && (
                      <span className={`shrink-0 rounded-full px-1.5 text-[10px] ${s.cls}`}>
                        {s.icon} {s.text}
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                    {v.phase !== "ended" && pending.length > 0 && (v.phase === "shop" || st === "brewing") && <span className="text-[10px]">{waiting ? "🤔" : "✔"}</span>}
                    <span title="엽전">🪙{v.coins[seat]}</span>
                    <b className="rounded-md bg-white/10 px-1.5">⭐{v.fame[seat]}</b>
                  </span>
                </div>
                {v.phase === "brew" && (
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex min-w-0 flex-wrap gap-[2px]">
                      {pot.slice(-9).map((h, i) => (
                        <HerbToken key={i} h={h} size="sm" />
                      ))}
                      {pot.length > 9 && <span className="text-[10px] text-white/50">+{pot.length - 9}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <ToxGauge tox={toxOf(pot)} small />
                      <span className="font-black tabular-nums text-amber-200">💪{rawPotency(pot, v.broth[seat])}</span>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {log.length === 0 && <li className="text-white/50">약탕기에 불을 붙였어요.</li>}
          {log.map((l, i) => (
            <li key={l.k} className={i === 0 ? "animate-[hb-in_0.3s_ease-out] font-semibold text-white" : ""}>
              {l.text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-amber-300/40 bg-amber-400/10 p-2.5 text-[12px] text-amber-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🫖 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>내 약재 주머니에서 하나씩 꺼내 약탕기에 넣어요 — 약효 💪가 쌓여요.</li>
        <li>
          ☠️ 독초·🌶️ 부자는 독기를 올리고 🌿 감초는 내려요. 독기가 <b>{TOX_LIMIT}을 넘으면 넘쳐서</b> 오늘 ⭐이 반토막!
        </li>
        <li>
          넘칠 일이 없는 동안은 <b>자동으로</b> 넣어요. 그다음부터는 모두 몰래 <b>🥄 한 줌 더</b> / <b>🔥 불 끄기</b>.
        </li>
        <li>약효 2마다 ⭐ 1과 🪙 1. 🪙으로 장터에서 좋은 약재를 사 주머니를 키워요.</li>
      </ul>
    </div>
  );
}

function RecipeStrip({ v, me }: { v: GameState; me: Seat }) {
  const id = v.recipes[v.day - 1];
  const next = v.recipes[v.day];
  const r = RECIPES[id];
  const pot = v.pots[me];
  const met = v.phase === "brew" && v.status[me] !== "over" && recipeMet(id, pot, rawPotency(pot, v.broth[me]));
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-amber-200/30 bg-[#3b2a17]/80 px-2.5 py-1.5 text-[11px]">
      <span className="font-black text-amber-100">📜 {v.phase === "shop" ? "오늘 처방전" : "오늘의 처방전"}</span>
      <span className={`rounded-full px-2 py-0.5 font-bold ${met ? "bg-emerald-500/40 text-emerald-50" : "bg-black/30"}`}>
        {r.emoji} {r.name}: {r.text} → ⭐+{r.bonus}
        {met && " ✔"}
      </span>
      {next && v.phase === "brew" && (
        <span className="text-white/55">
          다음: {RECIPES[next].emoji} {RECIPES[next].text}
        </span>
      )}
    </div>
  );
}

function MyPot({ v, me, myPending, onChoose }: { v: GameState; me: Seat; myPending: boolean; onChoose: (draw: boolean) => void }) {
  const pot = v.pots[me];
  const rem = v.remaining[me];
  const st = v.status[me];
  const tox = toxOf(pot);
  const steps = potencySteps(pot);
  const potency = rawPotency(pot, v.broth[me]);
  const p = overChance(rem, pot);
  const gain = expectedGain(rem, pot);
  const margin = TOX_LIMIT - tox;
  const freshFrom = Math.max(0, pot.length - (v.last?.draws.filter((d) => d.seat === me).reduce((a, d) => a + d.herbs.length, 0) ?? 0));
  const potRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = potRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [pot.length]);
  const counts = new Map<string, { h: Herb; n: number; deadly: boolean }>();
  for (const h of rem) {
    const key = `${h.k}${h.v ?? ""}`;
    const row = counts.get(key);
    if (row) row.n++;
    else counts.set(key, { h, n: 1, deadly: (h.k === "poison" ? (h.v ?? 1) : h.k === "aconite" ? TUNING.aconiteTox : 0) > margin });
  }
  const s = statusLabel(st);
  return (
    <div className={PANEL}>
      <div className={H}>
        <span className="flex items-center gap-1.5">
          🫖 내 약탕기
          <span className={`rounded-full px-1.5 text-[10px] ${s.cls}`}>
            {s.icon} {s.text}
          </span>
        </span>
        <span className="flex items-center gap-2">
          {v.broth[me] > 0 && (
            <span className="rounded-full bg-sky-500/25 px-1.5 text-[10px] font-semibold text-sky-100" title={`앞선 사람과 ⭐ ${TUNING.brothPer}점 차이마다 밑국물 +1 (최대 ${TUNING.brothMax})`}>
              🍵 밑국물 +{v.broth[me]}
            </span>
          )}
          <span className="text-base font-black tabular-nums text-amber-200">💪 {potency}</span>
        </span>
      </div>
      <div className="relative">
        {st === "brewing" && (
          <span className="pointer-events-none absolute -top-1 left-1/2 text-lg opacity-60 animate-[hb-steam_1.8s_ease-out_infinite]" aria-hidden>
            ♨️
          </span>
        )}
        <div ref={potRef} className="flex min-h-14 items-center gap-1.5 overflow-x-auto rounded-xl bg-black/35 px-2 py-2.5">
          {pot.length === 0 && <span className="text-[11px] text-white/45">아직 비어 있어요</span>}
          {pot.map((h, i) => (
            <HerbToken key={`${v.day}-${i}`} h={h} size={i === pot.length - 1 ? "lg" : "md"} fresh={i >= freshFrom} add={steps[i]} />
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <ToxGauge tox={tox} />
        <span className="text-[11px] text-white/60">
          남은 약재 {rem.length}개 · 여유 독기 <b className={margin <= 1 ? "text-rose-300" : "text-white"}>{Math.max(0, margin)}</b>
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1" aria-label="주머니에 남은 약재">
        {[...counts.values()].map(({ h, n, deadly }) => (
          <span key={`${h.k}${h.v ?? ""}`} className={`flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] ${deadly ? "bg-rose-600/40 ring-1 ring-rose-300/70" : "bg-white/5"}`} title={deadly ? "이걸 뽑으면 넘쳐요" : undefined}>
            <HerbToken h={h} size="sm" />×{n}
            {deadly && <span aria-hidden>⚠️</span>}
          </span>
        ))}
      </div>

      {st === "brewing" && myPending && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button onClick={() => onChoose(true)} className="flex min-h-24 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-amber-300/70 bg-amber-500/80 p-2 text-black transition hover:bg-amber-400 active:scale-[0.98]">
            <span className="text-2xl">🥄</span>
            <span className="text-base font-black">한 줌 더</span>
            <span className={`rounded-full px-2 text-[11px] font-black ${p >= 0.35 ? "bg-rose-700 text-white" : p >= 0.15 ? "bg-black/25" : "bg-black/15"}`}>넘칠 확률 {pct(p)}</span>
            <span className="text-[10px] font-semibold">안 넘치면 평균 💪+{gain.toFixed(1)}</span>
          </button>
          <button onClick={() => onChoose(false)} className="flex min-h-24 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-emerald-300/60 bg-emerald-600/40 p-2 transition hover:bg-emerald-600/55 active:scale-[0.98]">
            <span className="text-2xl">🔥</span>
            <span className="text-base font-black">불 끄기</span>
            <span className="text-[11px] font-black text-emerald-100">💪 {potency} 확정</span>
            <span className="text-[10px] text-white/75">
              ⭐ +{Math.floor(potency / TUNING.famePer)} · 🪙 +{Math.floor(potency / TUNING.coinPer)} (보너스 별도)
            </span>
          </button>
        </div>
      )}
      {/* After choosing (or once my pot is done) the line keeps the choice buttons'
          height: collapsing to one line shortened the board, the fullscreen height
          fit zoomed in, and the next step zoomed back out a second later. */}
      {st === "brewing" && !myPending && (
        <p className="mt-2 flex min-h-24 flex-col items-center justify-center rounded-xl bg-black/30 px-2 py-1.5 text-center text-[12px] text-white/75">
          <span>✔ {v.choices[me] === true ? "🥄 한 줌 더" : v.choices[me] === false ? "🔥 불 끄기" : "선택 완료"}로 했어요 — 다른 사람을 기다리는 중…</span>
          <span className="text-white/50">(모두 고르면 동시에 넣어요)</span>
        </p>
      )}
      {st !== "brewing" && (
        <p className={`mt-2 flex min-h-24 items-center justify-center rounded-xl px-2 py-1.5 text-center text-[12px] ${st === "over" ? "bg-rose-600/30 text-rose-50" : "bg-emerald-600/25 text-emerald-50"}`}>
          <span>
            {st === "over" ? `💥 넘쳤어요 — 오늘 ⭐은 약효 ${Math.floor(potency / 2)}로 계산 (🪙은 ${potency} 그대로)` : `🔥 불을 껐어요 — 오늘 약효 ${potency}`} · 다른 사람이 끝나길 기다리는 중
          </span>
        </p>
      )}
    </div>
  );
}

function ShopPanel({ v, me, nameOf, myPending, onBuy }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; myPending: boolean; onBuy: (items: ShopItem[]) => void }) {
  const h = v.history[v.history.length - 1];
  const [picked, setPicked] = useState<ShopItem[]>([]);
  const [pickedStage, setPickedStage] = useState(v.stage);
  if (pickedStage !== v.stage) {
    setPickedStage(v.stage);
    setPicked([]);
  }
  const coins = v.coins[me];
  const spend = picked.reduce((a, it) => a + shopCost(it), 0);
  const toggle = (it: ShopItem) => {
    if (picked.includes(it)) setPicked(picked.filter((x) => x !== it));
    else if (picked.length < MAX_BUYS && shopLegal(v, me, [...picked, it])) setPicked([...picked, it]);
  };
  const bag = v.bags[me];
  const owned = (k: HerbKind) => bag.filter((x) => x.k === k).length;
  const mine = v.buys[me];
  return (
    <>
      {h && (
        <div className={PANEL}>
          <div className={H}>
            <span>📊 {h.day}일째 결과</span>
            <span className="font-normal text-white/50">
              {RECIPES[h.recipe].emoji} {RECIPES[h.recipe].name} ⭐+{RECIPES[h.recipe].bonus} · 🏅 최고 탕약 ⭐+{TUNING.bestBonus}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            {h.seats.map((x, seat) => (
              <div key={seat} className={`flex flex-wrap items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs ${seat === me ? "bg-amber-400/15" : "bg-black/20"}`}>
                <span className="flex items-center gap-1 font-bold">
                  <SeatDot seat={seat} />
                  {nameOf(seat)}
                  {x.over && <span className="rounded-full bg-rose-500/30 px-1.5 text-[10px] text-rose-100">💥 넘침</span>}
                  {x.best && <span className="rounded-full bg-amber-400/30 px-1.5 text-[10px]">🏅 최고</span>}
                  {x.recipe && <span className="rounded-full bg-emerald-500/30 px-1.5 text-[10px]">📜 처방 ✔</span>}
                </span>
                <span className="flex items-center gap-2 tabular-nums">
                  <span className="text-white/60">💪{x.potency}</span>
                  <span className="font-black text-amber-200">⭐+{x.fame}</span>
                  <span>🪙+{x.coins}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className={PANEL}>
        <div className={H}>
          <span>🛒 약재 장터 — 서로 다른 약재 {MAX_BUYS}개까지</span>
          <span className="text-sm font-black text-amber-200">🪙 {coins - (mine ? 0 : spend)}</span>
        </div>
        {mine ? (
          <p className="rounded-xl bg-black/30 px-2 py-2 text-center text-[12px] text-white/80">
            ✔ {mine.length ? `${mine.map((it) => `${HERBS[it].emoji} ${HERBS[it].name}`).join(" · ")} 샀어요` : "이번엔 사지 않았어요"} — 다른 사람을 기다리는 중…
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {MARKET.map((k) => {
                const it = HERBS[k];
                const on = picked.includes(k);
                const can = on || (picked.length < MAX_BUYS && shopLegal(v, me, [...picked, k]));
                return (
                  <button
                    key={k}
                    onClick={() => toggle(k)}
                    disabled={!can || !myPending}
                    aria-pressed={on}
                    className={`flex flex-col items-start gap-0.5 rounded-xl border-2 p-1.5 text-left transition ${on ? "border-amber-300 bg-amber-500/30" : can ? "border-white/15 bg-black/25 hover:border-white/35" : "border-white/5 bg-black/20 opacity-45"}`}
                  >
                    <span className="flex w-full items-center justify-between gap-1">
                      <span className="flex items-center gap-1 text-[13px] font-black">
                        <HerbToken h={{ k }} size="sm" /> {it.name}
                      </span>
                      <span className="rounded-full bg-black/40 px-1.5 text-[11px] font-black text-amber-200">🪙{it.cost}</span>
                    </span>
                    <span className="text-[10px] leading-tight text-white/70">{it.text}</span>
                    {owned(k) > 0 && <span className="text-[10px] text-white/45">가진 것 {owned(k)}개</span>}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex gap-2">
              <button onClick={() => onBuy([])} disabled={!myPending} className="flex-1 rounded-xl border border-white/15 py-2.5 text-xs text-white/70 hover:border-white/35 disabled:opacity-40">
                그냥 넘어가기
              </button>
              <button onClick={() => onBuy(picked)} disabled={!myPending || picked.length === 0} className="flex-[2] rounded-xl bg-amber-400 py-2.5 text-sm font-black text-black hover:bg-amber-300 disabled:bg-white/15 disabled:text-white/50">
                🛒 {picked.length ? `${picked.map((k) => HERBS[k].emoji).join("")} 사기 (🪙${spend})` : "약재를 골라 주세요"}
              </button>
            </div>
            <p className="mt-1.5 text-[10px] text-white/50">
              남은 🪙은 다음 장날로 넘어가고, 게임이 끝나면 🪙 {TUNING.coinsPerFame}개마다 ⭐ 1이 돼요. 다음 처방전: {v.recipes[v.day] ? `${RECIPES[v.recipes[v.day]].emoji} ${RECIPES[v.recipes[v.day]].text}` : "—"}
            </p>
          </>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1 text-[10px] text-white/55" aria-label="내 약재 주머니">
          내 주머니 {bag.length}개:
          {[...new Map(bag.map((x) => [`${x.k}${x.v ?? ""}`, x])).values()].map((x) => (
            <span key={`${x.k}${x.v ?? ""}`} className="flex items-center gap-0.5">
              <HerbToken h={x} size="sm" />×{bag.filter((y) => y.k === x.k && y.v === x.v).length}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 최종 결과 — 명의는 누구?</div>
      <div className="flex flex-col gap-1">
        {ranks.map((r) => (
          <div key={r.seat} className={`rounded-lg px-2 py-1.5 ${r.seat === me ? "bg-amber-400/15" : "bg-black/20"}`}>
            <div className="flex items-center justify-between text-sm font-bold">
              <span className="flex items-center gap-1">
                {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
              </span>
              <span className="tabular-nums">⭐ {r.score}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-white/70" aria-label="날짜별 명성">
              {v.history.map((h) => {
                const x = h.seats[r.seat];
                return (
                  <span key={h.day} className={`rounded px-1 ${x.over ? "bg-rose-500/25" : "bg-white/5"}`} title={`${h.day}일째: 약효 ${x.potency}${x.over ? " (넘침)" : ""}`}>
                    {x.over ? "💥" : x.best ? "🏅" : "🫖"}
                    {x.fame}
                  </span>
                );
              })}
              <span className="ml-1">🪙 남은 엽전 ⭐+{coinFame(v.coins[r.seat])}</span>
            </div>
          </div>
        ))}
      </div>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
