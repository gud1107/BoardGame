"use client";

import { useEffect, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  collapseChance,
  computeRankings,
  deadlyCount,
  HAZARD_COPIES,
  HAZARD_IDS,
  HAZARDS,
  insideSeats,
  pendingSeats,
  relicForNight,
  RELICS,
  relicValue,
  scoreOf,
  seenHazards,
  spotlightOf,
  type Card,
  type EngineAction,
  type GameState,
  type Seat,
  type Spotlight,
  type Status,
  type StepRecord,
} from "./engine";
import { caveIntensity, caveSoundCues, getDokkaebiCaveSound } from "./dokkaebiCaveSound";

export interface DokkaebiCaveBoardProps {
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

const PANEL = "rounded-2xl border border-white/10 bg-[#1a1626]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/80";
const pct = (p: number) => `${Math.round(p * 100)}%`;

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

function CardTile({ card, big, deadly, fresh }: { card: Card; big?: boolean; deadly?: boolean; fresh?: boolean }) {
  const size = big ? "h-28 w-20 text-3xl" : "h-20 w-14 text-2xl";
  const anim = fresh ? "animate-[dc-flip_0.45s_ease-out]" : "";
  if (card.kind === "gem") {
    return (
      <div className={`relative flex shrink-0 flex-col items-center justify-center rounded-xl border-2 border-amber-300/80 bg-gradient-to-b from-amber-400/35 to-amber-700/30 ${size} ${anim}`} title={`보석 ${card.v}개`}>
        <span>💎</span>
        <span className={`font-black tabular-nums text-amber-100 ${big ? "text-2xl" : "text-base"}`}>{card.v}</span>
      </div>
    );
  }
  if (card.kind === "bonk") {
    return (
      <div className={`relative flex shrink-0 flex-col items-center justify-center rounded-xl border-2 border-yellow-200/80 bg-gradient-to-b from-yellow-300/35 to-orange-600/30 ${size} ${anim}`} title="뚝딱: 길에 떨어진 보석 두 배">
        <span>🔨</span>
        <span className={`font-black text-yellow-100 ${big ? "text-sm" : "text-[10px]"}`}>뚝딱 ×2</span>
      </div>
    );
  }
  if (card.kind === "relic") {
    const r = RELICS[card.r];
    return (
      <div className={`relative flex shrink-0 flex-col items-center justify-center rounded-xl border-2 border-fuchsia-300/80 bg-gradient-to-b from-fuchsia-500/35 to-violet-800/30 ${size} ${anim}`} title={`${r.name} (${r.value}점)`}>
        <span>{r.emoji}</span>
        <span className={`font-black text-fuchsia-100 ${big ? "text-sm" : "text-[10px]"}`}>유물 {r.value}</span>
      </div>
    );
  }
  const h = HAZARDS[card.h];
  return (
    <div
      className={`relative flex shrink-0 flex-col items-center justify-center rounded-xl border-2 ${deadly ? "border-rose-400 bg-rose-600/45 shadow-[0_0_18px_rgba(244,63,94,0.7)]" : "border-rose-300/50 bg-gradient-to-b from-slate-700/60 to-rose-950/60"} ${size} ${anim}`}
      title={`${h.name} — 같은 위험이 한 번 더 나오면 동굴이 무너져요`}
    >
      <span>{h.emoji}</span>
      <span className={`font-black text-rose-100 ${big ? "text-sm" : "text-[10px]"}`}>{h.name}</span>
      <span className="absolute right-1 top-0.5 text-[10px]" style={{ color: h.color }} aria-hidden>
        {h.shape}
      </span>
    </div>
  );
}

function statusLabel(st: Status): { icon: string; text: string; cls: string } {
  switch (st) {
    case "inside":
      return { icon: "⛏️", text: "동굴 안", cls: "bg-amber-500/25 text-amber-100" };
    case "camp":
      return { icon: "🏕️", text: "캠프", cls: "bg-emerald-500/25 text-emerald-100" };
    case "saved":
      return { icon: "🧧", text: "부적 탈출", cls: "bg-sky-500/25 text-sky-100" };
    case "busted":
      return { icon: "💥", text: "무너짐", cls: "bg-rose-500/30 text-rose-100" };
  }
}

function listNames(seats: Seat[], nameOf: (s: Seat) => string): string {
  return seats.map(nameOf).join(", ");
}

/** What happened in one step, as log lines (newest event last). */
function stepLines(rec: StepRecord, nameOf: (s: Seat) => string, insideCount: number): string[] {
  const out: string[] = [];
  if (rec.leavers.length > 0) out.push(`🏃 ${listNames(rec.leavers, nameOf)} 돌아감${rec.leaveShare > 0 ? ` (길 보석 +${rec.leaveShare}씩)` : ""}`);
  if (rec.relicTaker !== null) out.push(`${rec.relicsTaken.map((r) => RELICS[r].emoji).join("")} ${nameOf(rec.relicTaker)} 혼자 돌아가 유물 독차지! (+${rec.relicsTaken.reduce((a, r) => a + relicValue(r), 0)})`);
  const c = rec.card;
  if (rec.bust) {
    const h = HAZARDS[rec.bust];
    out.push(`💥 ${h.emoji} ${h.name} 또 나옴! 동굴이 무너졌어요${rec.busted.length ? ` — ${listNames(rec.busted, nameOf)} 주머니 잃음` : ""}`);
    if (rec.saved.length) out.push(`🧧 ${listNames(rec.saved, nameOf)} 부적으로 주머니 절반 지킴`);
  } else if (c?.kind === "gem") out.push(`💎 ${c.v} → ${insideCount}명이 ${rec.cardShare}개씩${rec.pathGems > 0 ? ` · 길에 ${rec.pathGems}` : ""}`);
  else if (c?.kind === "bonk") out.push(`🔨 뚝딱! 길 보석이 ${rec.pathGems}개로`);
  else if (c?.kind === "relic") out.push(`${RELICS[c.r].emoji} 유물 발견: ${RELICS[c.r].name} (${RELICS[c.r].value}점) — 혼자 돌아가는 사람이 가져가요`);
  else if (c?.kind === "hazard") out.push(`⚠️ ${HAZARDS[c.h].emoji} ${HAZARDS[c.h].name} — 한 번 더 나오면 무너져요`);
  if (rec.exhausted) out.push("🏁 동굴 끝까지! 안에 있던 사람 모두 무사히 귀환");
  return out;
}

export default function DokkaebiCaveBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: DokkaebiCaveBoardProps) {
  const sound = getDokkaebiCaveSound;
  useSoundCues(v, sound, caveSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", caveIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(v);
  const myPending = pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;

  // decide chime when it becomes my turn to choose; tick in the last 5 s
  const decidedRef = useRef(-1);
  useEffect(() => {
    if (myPending && v.phase === "choose" && decidedRef.current !== v.stage) {
      decidedRef.current = v.stage;
      sound().play("decide");
    }
  }, [myPending, v.phase, v.stage, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || v.phase !== "choose" || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myPending, secLeft, v.phase, sound]);

  // running log of step records (each stage change carries exactly one new record)
  const [log, setLog] = useState<{ k: string; text: string }[]>([]);
  const [loggedStage, setLoggedStage] = useState(-1);
  // "walked back and picked up the path" banner — teaches who the path gems belong to
  const [spot, setSpot] = useState<{ stage: number; sp: Spotlight } | null>(null);
  if (v.stage !== loggedStage) {
    setLoggedStage(v.stage);
    if (v.last) {
      // a 💎 card never ends the night, so the players it was split among are still inside
      const lines = stepLines(v.last, nameOf, Math.max(1, insideSeats(v).length)).map((text, i) => ({ k: `${v.stage}-${i}`, text }));
      setLog((prev) => [...lines.reverse(), ...prev].slice(0, 12));
    }
    const sp = spotlightOf(v.last);
    if (sp) setSpot({ stage: v.stage, sp });
  }
  useEffect(() => {
    if (!spot) return;
    const id = window.setTimeout(() => setSpot(null), spot.sp.relics.length > 0 ? 3200 : 2400);
    return () => window.clearTimeout(id);
  }, [spot]);

  // collapse / talisman flash
  const [flash, setFlash] = useState<"bust" | "saved" | null>(null);
  const [flashStage, setFlashStage] = useState(-1);
  if (v.last?.bust && flashStage !== v.stage) {
    setFlashStage(v.stage);
    setFlash(v.last.saved.includes(me) ? "saved" : v.last.busted.includes(me) ? "bust" : null);
  }
  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 1500);
    return () => window.clearTimeout(id);
  }, [flash]);

  // keep the newest path card in view
  const pathRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = pathRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [v.path.length, v.night]);

  const seen = seenHazards(v);
  const p = collapseChance(v);
  const deadly = deadlyCount(v);
  const bustCard = v.last?.bust ? v.path.length - 1 : -1;

  return (
    <div className={`relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#2a1d3a] via-[#17121f] to-[#0b090f] p-2 text-white sm:p-3 ${flash === "bust" ? "animate-[dc-shake_0.5s_ease-in-out]" : ""}`}>
      <style>{`
        @keyframes dc-flip{0%{transform:rotateY(90deg) scale(.8);opacity:.2}100%{transform:rotateY(0) scale(1);opacity:1}}
        @keyframes dc-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(7px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
        @keyframes dc-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
        @keyframes dc-pop{0%{transform:scale(.6);opacity:0}60%{transform:scale(1.06);opacity:1}100%{transform:scale(1)}}
        @keyframes dc-float{0%{transform:translateY(0);opacity:1}100%{transform:translateY(-26px);opacity:0}}
        @keyframes dc-glow{0%,100%{box-shadow:0 0 0 0 rgba(110,231,183,.0)}50%{box-shadow:0 0 18px 3px rgba(110,231,183,.55)}}
      `}</style>
      {flash && (
        <div className={`pointer-events-none absolute inset-0 z-20 flex items-center justify-center ${flash === "bust" ? "bg-rose-700/35" : "bg-sky-500/25"}`}>
          <span className="rounded-2xl bg-black/75 px-5 py-3 text-2xl font-black">{flash === "bust" ? "💥 동굴이 무너졌다!" : "🧧 부적이 지켜 줬다!"}</span>
        </div>
      )}

      {spot && <SpotlightBanner key={spot.stage} sp={spot.sp} me={me} nameOf={nameOf} teach={v.night <= 2} />}

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">👹</span>
          도깨비 동굴
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
            🌙 {Math.min(v.night, v.options.nights)}/{v.options.nights}번째 밤
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase !== "ended" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="👹" label="Goblin Lantern" preview="relic" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {v.night === 1 && v.phase === "choose" && v.path.length <= 2 && <CoachCard />}

      {/* the cave path */}
      {v.phase !== "ended" && (
        <div className={PANEL}>
          <div className={H}>
            <span>🕳️ 동굴 속 ({v.path.length}장째)</span>
            <span className="font-normal text-white/55">남은 카드 {v.deck.length}장</span>
          </div>
          <div ref={pathRef} className="flex gap-1.5 overflow-x-auto pb-1" style={{ perspective: 600 }}>
            {v.path.map((c, i) => (
              <CardTile key={`${v.night}-${i}`} card={c} big={i === v.path.length - 1} fresh={i === v.path.length - 1} deadly={i === bustCard} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-white/55">⚠️ 이미 나온 위험</span>
            {HAZARD_IDS.filter((h) => seen.has(h)).length === 0 && <span className="text-white/50">아직 없음</span>}
            {HAZARD_IDS.filter((h) => seen.has(h)).map((h) => (
              <span key={h} className="rounded-full border border-rose-300/50 bg-rose-500/20 px-2 py-0.5 font-bold">
                {HAZARDS[h].emoji} {HAZARDS[h].name} <span style={{ color: HAZARDS[h].color }}>{HAZARDS[h].shape}</span>
              </span>
            ))}
          </div>
          {v.phase === "choose" && (
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
              <div className={`rounded-xl px-2 py-1.5 ${p >= 0.25 ? "bg-rose-600/40" : p >= 0.12 ? "bg-amber-500/25" : "bg-black/30"}`}>
                <div className="text-white/60">다음 카드에 무너질 확률</div>
                <div className="text-lg font-black tabular-nums">{pct(p)}</div>
                <div className="text-white/50">
                  위험 카드 {deadly}/{v.deck.length}장
                </div>
              </div>
              <div className="rounded-xl bg-black/30 px-2 py-1.5">
                <div className="text-white/60">🛤️ 길에 남은 것</div>
                <div className="text-lg font-black tabular-nums text-amber-200">💎 {v.pathGems}</div>
                <div className="truncate text-white/60">{v.pathRelics.length ? v.pathRelics.map((r) => `${RELICS[r].emoji}${RELICS[r].value}`).join(" ") : "유물 없음"}</div>
              </div>
            </div>
          )}
          {v.phase === "choose" && v.night === 1 && v.status.every((st) => st === "inside") && (v.pathGems > 0 || v.pathRelics.length > 0) && (
            <p className="mt-2 rounded-xl border border-emerald-300/40 bg-emerald-500/15 px-2 py-1.5 text-[11px] text-emerald-50">
              💡 나누고 남은 보석{v.pathRelics.length > 0 ? "과 유물" : ""}은 길에 쌓여요 — <b>🏃 돌아가는 사람</b>이 주워 가요. <b>혼자</b> 돌아가면 유물까지 전부!
            </p>
          )}
        </div>
      )}

      {v.phase === "choose" && <ChoosePanel v={v} me={me} myPending={myPending} onChoose={(deeper) => onAction({ type: "CHOOSE", seat: me, stage: v.stage, deeper })} />}
      {v.phase === "review" && <ReviewPanel v={v} me={me} nameOf={nameOf} ready={!myPending} onReady={() => onAction({ type: "READY", seat: me, stage: v.stage })} />}
      {v.phase === "ended" && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* players */}
      <div className={PANEL}>
        <div className={H}>
          <span>👥 탐험대</span>
          <span className="font-normal text-white/55">👝 주머니(위험) · 📦 상자(안전)</span>
        </div>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {v.status.map((st, seat) => {
            const s = statusLabel(st);
            const waiting = pending.includes(seat);
            return (
              <div key={seat} className={`flex items-center justify-between gap-1 rounded-xl border px-2 py-1 text-xs ${seat === me ? "border-amber-300/60 bg-amber-400/10" : "border-white/10 bg-black/20"}`}>
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <SeatDot seat={seat} />
                  <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                  {v.phase !== "ended" && (
                    <span className={`shrink-0 rounded-full px-1.5 text-[10px] ${s.cls}`}>
                      {s.icon} {s.text}
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                  {v.phase === "choose" && st === "inside" && <span className="text-[10px]">{waiting ? "🤔" : "✔"}</span>}
                  {v.phase === "review" && <span className="text-[10px]">{waiting ? "🤔" : "✔"}</span>}
                  {st === "inside" && v.phase === "choose" && <span className="text-amber-200">👝{v.pouch[seat]}</span>}
                  <span title="상자(안전)">📦{v.chest[seat]}</span>
                  {v.relics[seat].length > 0 && <span title="유물">{v.relics[seat].map((r) => RELICS[r].emoji).join("")}</span>}
                  <span title={v.talisman[seat] ? "부적 있음" : "부적 씀"} className={v.talisman[seat] ? "" : "opacity-25"}>
                    🧧
                  </span>
                  <b className="rounded-md bg-white/10 px-1.5">{scoreOf(v, seat)}점</b>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {log.length === 0 && <li className="text-white/50">탐험을 시작했어요.</li>}
          {log.map((l, i) => (
            <li key={l.k} className={i === 0 ? "animate-[dc-in_0.3s_ease-out] font-semibold text-white" : ""}>
              {l.text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function SpotlightBanner({ sp, me, nameOf, teach }: { sp: Spotlight; me: Seat; nameOf: (s: Seat) => string; teach: boolean }) {
  const mine = sp.seats.includes(me);
  const relicPts = sp.relics.reduce((a, r) => a + relicValue(r), 0);
  const jackpot = sp.relics.length > 0;
  const who = mine ? (sp.solo ? "내가" : `나와 ${sp.seats.filter((s) => s !== me).map(nameOf).join(", ")}`) : sp.seats.map(nameOf).join(", ");
  const title = jackpot ? `${who} 혼자 돌아가 유물 독차지!` : sp.solo ? `${who} 혼자 돌아가 길 보석 독차지!` : `${who} 함께 돌아가 길 보석을 나눴어요`;
  return (
    <div className="pointer-events-none absolute inset-x-2 top-12 z-30 flex justify-center" role="status" aria-live="polite">
      <div
        className={`relative w-full max-w-sm animate-[dc-pop_0.45s_ease-out] rounded-2xl border-2 px-3 py-2.5 text-center shadow-2xl ${jackpot ? "border-fuchsia-200 bg-gradient-to-b from-fuchsia-700/95 to-violet-950/95" : "border-emerald-200 bg-gradient-to-b from-emerald-700/95 to-emerald-950/95"}`}
      >
        <div className="flex items-center justify-center gap-1 text-3xl">
          <span>🏃</span>
          {sp.share > 0 && <span>💎</span>}
          {sp.relics.map((r) => (
            <span key={r} className="text-4xl">
              {RELICS[r].emoji}
            </span>
          ))}
        </div>
        <div className="mt-0.5 break-keep text-base font-black">{title}</div>
        <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1.5 text-sm font-black">
          {sp.share > 0 && <span className="rounded-full bg-black/30 px-2 text-amber-200">길 💎 +{sp.share}{sp.solo ? "" : "씩"}</span>}
          {sp.relics.map((r) => (
            <span key={r} className="rounded-full bg-black/30 px-2 text-fuchsia-100">
              {RELICS[r].emoji} {RELICS[r].name} +{RELICS[r].value}
            </span>
          ))}
        </div>
        {jackpot && (
          <span className="absolute right-2 top-8 animate-[dc-float_1.6s_ease-out_forwards] rounded-full bg-amber-300 px-2 text-sm font-black text-black">+{relicPts + sp.share}</span>
        )}
        {teach && (
          <p className="mt-1.5 break-keep rounded-lg bg-black/30 px-2 py-1 text-[11px] text-white/85">
            💡 길에 떨어진 보석은 <b>돌아가는 사람</b> 몫 — 여럿이면 나누고, <b>혼자</b>면 유물까지 전부!
          </p>
        )}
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
        <span>👹 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          카드마다 모두 몰래 <b>⛏️ 더 들어가기</b> 또는 <b>🏃 돌아가기</b>를 골라요.
        </li>
        <li>💎 보석은 동굴 안에 남은 사람끼리 나눠 👝 주머니에 — 나머지는 길에 떨어져요.</li>
        <li>
          같은 위험이 <b>두 번</b> 나오면 동굴이 무너져 안에 있던 사람은 주머니를 잃어요.
        </li>
        <li>돌아가면 주머니가 📦 상자로(안전) + 길 보석을 나눠요. 혼자 돌아가면 유물까지 독차지!</li>
      </ul>
    </div>
  );
}

function ChoosePanel({ v, me, myPending, onChoose }: { v: GameState; me: Seat; myPending: boolean; onChoose: (deeper: boolean) => void }) {
  const st = v.status[me];
  const inside = insideSeats(v);
  const p = collapseChance(v);
  const gemsLeft = v.deck.filter((c) => c.kind === "gem");
  const avgShare = v.deck.length ? gemsLeft.reduce((a, c) => a + (c.kind === "gem" ? c.v : 0), 0) / v.deck.length / Math.max(1, inside.length) : 0;
  const relicSum = v.pathRelics.reduce((a, r) => a + relicValue(r), 0);
  const pouch = v.pouch[me];
  // what walking back alone would add on top of the pouch
  const soloPrize = v.pathGems + relicSum;
  const bigPrize = relicSum > 0 || v.pathGems >= 5;
  if (st !== "inside") {
    const s = statusLabel(st);
    return (
      <div className={`${PANEL} text-center text-sm text-white/75`}>
        {s.icon} {st === "camp" ? "캠프에서 구경 중" : st === "saved" ? "부적 덕분에 빠져나왔어요" : "이번 밤은 끝났어요"} — 오늘 밤 챙긴 보석 <b className="text-amber-200">+{v.nightBank[me]}</b>
        <div className="mt-0.5 text-[11px] text-white/50">동굴 안: {inside.length}명</div>
      </div>
    );
  }
  if (!myPending) {
    const mine = v.choices[me];
    return (
      <div className={`${PANEL} text-center text-sm text-white/75`}>
        ✔ {mine === true ? "⛏️ 더 들어가기" : mine === false ? "🏃 돌아가기" : "선택 완료"}로 했어요 — 다른 사람을 기다리는 중…
        <div className="mt-0.5 text-[11px] text-white/50">모두 고르면 동시에 공개돼요</div>
      </div>
    );
  }
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>
          👝 내 주머니 <b className="text-base text-amber-200">{pouch}</b>
        </span>
        <span className="shrink-0 whitespace-nowrap font-normal text-white/50">동굴 안 {inside.length}명</span>
      </div>
      {v.talisman[me] && <p className="-mt-1 mb-1.5 text-[10px] text-sky-200">🧧 부적이 있어 무너져도 주머니 절반은 지켜요</p>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => onChoose(true)} className="flex min-h-24 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-amber-300/70 bg-amber-500/80 p-2 text-black transition hover:bg-amber-400 active:scale-[0.98]">
          <span className="text-2xl">⛏️</span>
          <span className="text-base font-black">더 들어가기</span>
          <span className={`rounded-full px-2 text-[11px] font-black ${p >= 0.25 ? "bg-rose-700 text-white" : p >= 0.12 ? "bg-black/25" : "bg-black/15"}`}>무너질 확률 {pct(p)}</span>
          <span className="text-[10px] font-semibold">다음 💎 평균 +{avgShare.toFixed(1)}씩</span>
        </button>
        <button
          onClick={() => onChoose(false)}
          className={`flex min-h-24 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 bg-emerald-600/40 p-2 transition hover:bg-emerald-600/55 active:scale-[0.98] ${bigPrize ? "animate-[dc-glow_1.6s_ease-in-out_infinite] border-emerald-200" : "border-emerald-300/60"}`}
        >
          <span className="text-2xl">🏃</span>
          <span className="text-base font-black">돌아가기</span>
          <span className="text-[11px] font-black text-emerald-100">👝 {pouch} → 📦 안전</span>
          {soloPrize > 0 ? (
            <span className="text-center text-[10px] text-white/80">
              <b className="text-emerald-100">🎁 혼자면 +{soloPrize} 전부</b>
              <br />
              여럿이면 길 💎{v.pathGems}을 나눠요
            </span>
          ) : (
            <span className="text-center text-[10px] text-white/60">길에 떨어진 보석이 아직 없어요</span>
          )}
        </button>
      </div>
    </div>
  );
}

function ReviewPanel({ v, me, nameOf, ready, onReady }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; ready: boolean; onReady: () => void }) {
  const h = v.history[v.history.length - 1];
  if (!h) return null;
  const nextRelic = RELICS[relicForNight(v.options, v.night + 1)];
  const hazardsLeft = HAZARD_IDS.length * HAZARD_COPIES - v.removed.length;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>📊 {h.night}번째 밤 결과</span>
        <span className="font-normal text-white/50">카드 {h.cards}장</span>
      </div>
      <p className="mb-1.5 text-[12px]">
        {h.bust ? (
          <>
            💥 {HAZARDS[h.bust].emoji} {HAZARDS[h.bust].name}이(가) 두 번 나와 동굴이 무너졌어요 — 그 카드 1장은 게임에서 빠져요.
          </>
        ) : (
          <>🏕️ 모두 무사히 돌아왔어요.</>
        )}
        {h.lostRelics.length > 0 && ` 길에 남은 유물 ${h.lostRelics.map((r) => RELICS[r].emoji).join("")}은 어둠 속으로 사라졌어요.`}
      </p>
      <div className="flex flex-col gap-1">
        {h.seats.map((x, seat) => {
          const s = statusLabel(x.status);
          return (
            <div key={seat} className={`flex flex-wrap items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs ${seat === me ? "bg-amber-400/15" : "bg-black/20"}`}>
              <span className="flex items-center gap-1 font-bold">
                <SeatDot seat={seat} />
                {nameOf(seat)}
                <span className={`rounded-full px-1.5 text-[10px] ${s.cls}`}>
                  {s.icon} {s.text}
                </span>
              </span>
              <span className="flex items-center gap-2 tabular-nums">
                {x.relics.length > 0 && <span>{x.relics.map((r) => `${RELICS[r].emoji}+${RELICS[r].value}`).join(" ")}</span>}
                <span className={`font-black ${x.banked > 0 ? "text-amber-200" : "text-white/50"}`}>+{x.banked}</span>
                <span className="text-white/50">→ {scoreOf(v, seat)}점</span>
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-1.5 text-[10px] text-white/55">
        다음 밤: 유물 {nextRelic.emoji} {nextRelic.name}({nextRelic.value}점) 추가 · 위험 카드 {hazardsLeft}장 · 🧧 부적은 게임 내내 한 번씩
      </p>
      <button onClick={onReady} disabled={ready} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-black text-black hover:bg-amber-300 disabled:bg-white/15 disabled:text-white/50">
        {ready ? "✔ 다른 사람 기다리는 중…" : "🌙 다음 밤으로"}
      </button>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 최종 결과</div>
      <div className="flex flex-col gap-1">
        {ranks.map((r) => (
          <div key={r.seat} className={`rounded-lg px-2 py-1.5 ${r.seat === me ? "bg-amber-400/15" : "bg-black/20"}`}>
            <div className="flex items-center justify-between text-sm font-bold">
              <span className="flex items-center gap-1">
                {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
              </span>
              <span className="tabular-nums">{r.score}점</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-white/70" aria-label="밤별 결과">
              {v.history.map((h) => {
                const x = h.seats[r.seat];
                return (
                  <span key={h.night} className="rounded bg-white/5 px-1" title={`${h.night}번째 밤: ${statusLabel(x.status).text} +${x.banked}`}>
                    {statusLabel(x.status).icon}
                    {x.banked}
                  </span>
                );
              })}
              <span className="ml-1">
                📦{v.chest[r.seat]}
                {v.relics[r.seat].length > 0 && ` + ${v.relics[r.seat].map((x) => `${RELICS[x].emoji}${RELICS[x].value}`).join(" ")}`}
              </span>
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
