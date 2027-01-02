"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  COUNT_GROUP_INFO,
  LOC_AWAY,
  LOC_HIGH,
  LOC_IN,
  LOC_LOW,
  PITCH_INFO,
  PITCH_TYPES,
  PLAY_INFO,
  TEAM_INFO,
  ZONE_CELLS,
  battingLine,
  battingTeam,
  countGroup,
  fatigueOf,
  fieldingTeam,
  inningsPitched,
  inZone,
  locLabel,
  membersOf,
  pendingSeats,
  stealableFrom,
  teamOf,
  type BatChoice,
  type EngineAction,
  type GameState,
  type Loc,
  type PitchChoice,
  type PitchResult,
  type PitchType,
  type Seat,
  type Team,
} from "./engine";
import { duelIntensity, duelReplayCues, duelSoundCues, getDiamondDuelSound, type CalloutTone } from "./diamondDuelSound";
import { replayBeats } from "./replayTiming";

/**
 * 야구 수싸움 board. Always renders the viewer's own `duelView` — during a
 * pitch the other team's choice is simply not in it. The ballpark panel is
 * always dark (a night game under the lights), so nothing inside it carries
 * `light:` overrides.
 */

const Ballpark3D = dynamic(() => import("./three/Ballpark3D"), { ssr: false, loading: () => <Loading3D label="구장 준비 중…" /> });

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

const BASE_LABEL = ["1루", "2루", "3루"];
const halfLabel = (inning: number, half: 0 | 1) => `${inning}회 ${half === 0 ? "초" : "말"}`;

function TeamTag({ team, small }: { team: Team; small?: boolean }) {
  const info = TEAM_INFO[team];
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-md px-1.5 font-bold ${small ? "py-0 text-[10px]" : "py-0.5 text-[11px]"}`} style={{ background: `${info.color}33`, color: info.color }}>
      {info.icon} {info.label}
    </span>
  );
}

/* ── scoreboard ───────────────────────────────────────────────────── */

function LineScore({ v, nameOf }: { v: GameState; nameOf: (s: Seat) => string }) {
  const cols = Math.max(v.options.innings, v.inning);
  const teamName = (t: Team) =>
    membersOf(v.seatCount, t)
      .map((s) => nameOf(s))
      .join("·");
  return (
    <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/40">
      <table className="w-full border-collapse text-center text-[11px] tabular-nums">
        <thead>
          <tr className="text-white/45">
            <th className="px-1.5 py-1 text-left font-semibold">팀</th>
            {Array.from({ length: cols }, (_, i) => (
              <th key={i} className={`min-w-[18px] px-0.5 py-1 font-semibold ${i + 1 > v.options.innings ? "text-amber-300/70" : ""}`}>
                {i + 1}
              </th>
            ))}
            <th className="border-l border-white/10 px-1.5 py-1 font-bold text-white/80">R</th>
            <th className="px-1.5 py-1 font-semibold">H</th>
          </tr>
        </thead>
        <tbody>
          {([0, 1] as Team[]).map((t) => (
            <tr key={t} className="border-t border-white/5">
              <td className="max-w-[110px] truncate px-1.5 py-1 text-left">
                <TeamTag team={t} small /> <span className="text-white/70">{teamName(t)}</span>
              </td>
              {Array.from({ length: cols }, (_, i) => {
                const val = v.line[t][i];
                const now = v.phase !== "ended" && i + 1 === v.inning && v.half === t;
                return (
                  <td key={i} className={`px-0.5 py-1 ${now ? "rounded bg-amber-300/25 font-bold text-amber-100" : val ? "font-bold text-white" : "text-white/55"}`}>
                    {val === undefined ? (i + 1 < v.inning || (i + 1 === v.inning && v.half > t) ? "x" : "") : val}
                  </td>
                );
              })}
              <td className="border-l border-white/10 px-1.5 py-1 text-sm font-black text-white">{v.score[t]}</td>
              <td className="px-1.5 py-1 text-white/70">{v.hits[t]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CountLights({ balls, strikes, outs }: { balls: number; strikes: number; outs: number }) {
  const row = (label: string, n: number, max: number, color: string, shape: string) => (
    <div className="flex items-center gap-1">
      <b className="w-3 text-[11px] text-white/60">{label}</b>
      {Array.from({ length: max }, (_, i) => (
        <span
          key={i}
          className={`inline-flex h-3.5 w-3.5 items-center justify-center text-[9px] ${shape} ${i < n ? "" : "border border-white/25 bg-transparent"}`}
          style={i < n ? { background: color } : undefined}
          aria-hidden
        />
      ))}
      <span className="sr-only">
        {label} {n}
      </span>
    </div>
  );
  return (
    <div className="flex flex-col gap-0.5" aria-label={`볼 ${balls} 스트라이크 ${strikes} 아웃 ${outs}`}>
      {row("B", balls, 3, "#009E73", "rounded-full")}
      {row("S", strikes, 2, "#F0E442", "rounded-sm")}
      {row("O", outs, 2, "#D55E00", "rotate-45 rounded-[2px]")}
    </div>
  );
}

/* ── the field ────────────────────────────────────────────────────── */

const BASE_XY: [number, number][] = [
  [148, 96],
  [100, 50],
  [52, 96],
];
const HOME: [number, number] = [100, 140];

function hitTarget(r: PitchResult): [number, number] | null {
  if (!r.play || r.kind === "ball" || r.kind === "called" || r.kind === "swinging" || r.play === "K" || r.play === "BB" || r.play === "IBB") return null;
  // spray angle from the pitch number: -40° (third-base line) … +40° (first-base line)
  const ang = ((((r.no * 2654435761) >>> 0) % 81) - 40) * (Math.PI / 180);
  const dist: Record<string, number> = { GO: 48, DP: 50, PO: 40, LO: 70, FO: 95, SF: 98, SAC: 22, BH: 26, FC: 30, "1B": 78, "2B": 112, "3B": 120, HR: 150 };
  const d = dist[r.play] ?? 60;
  return [HOME[0] + Math.sin(ang) * d, HOME[1] - Math.cos(ang) * d];
}

function Field({ v, nameOf, result }: { v: GameState; nameOf: (s: Seat) => string; result: PitchResult | null }) {
  const bases = result ? result.bases : v.bases;
  const target = result ? hitTarget(result) : null;
  const batTeam = result ? (result.half as Team) : battingTeam(v);
  const color = TEAM_INFO[batTeam].color;
  return (
    <svg viewBox="0 0 200 160" className="h-auto w-full max-w-[260px]" role="img" aria-label={`주자: ${bases.map((b, i) => (b !== null ? BASE_LABEL[i] : null)).filter(Boolean).join(", ") || "없음"}`}>
      <defs>
        <radialGradient id="dd-grass" cx="50%" cy="85%" r="85%">
          <stop offset="0%" stopColor="#2f7a3a" />
          <stop offset="100%" stopColor="#173f20" />
        </radialGradient>
      </defs>
      <path d="M100 150 L-10 40 A150 150 0 0 1 210 40 Z" fill="url(#dd-grass)" />
      <path d="M100 150 L-10 40 A150 150 0 0 1 210 40" fill="none" stroke="#e8e2c8" strokeOpacity="0.35" strokeWidth="2" />
      <path d={`M${HOME[0]} ${HOME[1]} L148 96 L100 50 L52 96 Z`} fill="#a87a4c" fillOpacity="0.75" stroke="#f5efe0" strokeOpacity="0.6" />
      <circle cx="100" cy="98" r="5" fill="#b88a58" />
      {/* foul lines */}
      <line x1={HOME[0]} y1={HOME[1]} x2="-10" y2="40" stroke="#fff" strokeOpacity="0.4" />
      <line x1={HOME[0]} y1={HOME[1]} x2="210" y2="40" stroke="#fff" strokeOpacity="0.4" />
      {BASE_XY.map(([x, y], i) => (
        <rect key={i} x={x - 5} y={y - 5} width="10" height="10" transform={`rotate(45 ${x} ${y})`} fill={bases[i] !== null ? color : "#f8f6ee"} stroke="#111" strokeWidth="1" />
      ))}
      <path d={`M${HOME[0] - 5} ${HOME[1] - 3} h10 v4 l-5 4 l-5 -4 Z`} fill="#f8f6ee" />
      {bases.map((b, i) =>
        b === null ? null : (
          <g key={i}>
            <circle cx={BASE_XY[i][0]} cy={BASE_XY[i][1] - 13} r="7" fill={color} stroke="#0b1020" strokeWidth="1.5" />
            <text x={BASE_XY[i][0]} y={BASE_XY[i][1] - 10} textAnchor="middle" fontSize="8" fontWeight="800" fill="#0b1020">
              {nameOf(b).slice(0, 1)}
            </text>
          </g>
        ),
      )}
      {target && (
        <g key={result!.no}>
          <path
            d={`M${HOME[0]} ${HOME[1]} Q ${(HOME[0] + target[0]) / 2} ${Math.min(HOME[1], target[1]) - (result!.play === "GO" || result!.play === "DP" ? 0 : 40)} ${target[0]} ${target[1]}`}
            fill="none"
            stroke="#fff"
            strokeWidth="2"
            strokeDasharray="200"
            strokeDashoffset="200"
            style={{ animation: "dd-trace 0.9s ease-out forwards" }}
          />
          <circle cx={target[0]} cy={target[1]} r="3.5" fill="#fff" style={{ opacity: 0, animation: "dd-pop 0.3s 0.85s forwards" }} />
        </g>
      )}
    </svg>
  );
}

/* ── the zone ─────────────────────────────────────────────────────── */

interface ZoneOverlay {
  heat?: Partial<Record<Loc, number>>;
  target?: Loc | null;
  actual?: Loc | null;
  aim?: Loc | null;
}

function ZoneGrid({
  selected,
  onSelect,
  ballsSelectable,
  overlay,
  disabled,
  accent = "#F0E442",
}: {
  selected: Loc | null;
  onSelect?: (l: Loc) => void;
  ballsSelectable: boolean;
  overlay?: ZoneOverlay;
  disabled?: boolean;
  accent?: string;
}) {
  const heatMax = Math.max(1, ...Object.values(overlay?.heat ?? {}).map((n) => n ?? 0));
  const cell = (l: Loc, cls: string, label: string) => {
    const sel = selected === l;
    const heat = (overlay?.heat?.[l] ?? 0) / heatMax;
    const selectable = !!onSelect && !disabled && (inZone(l) || ballsSelectable);
    return (
      <button
        key={l}
        type="button"
        disabled={!selectable}
        onClick={() => onSelect?.(l)}
        aria-pressed={sel}
        aria-label={label}
        className={`relative flex items-center justify-center text-[10px] font-semibold transition ${cls} ${sel ? "z-10 ring-[3px] ring-offset-1 ring-offset-black" : ""} ${selectable ? "cursor-pointer hover:brightness-125" : "cursor-default"}`}
        style={{
          background: inZone(l) ? `rgba(255,255,255,${0.06 + heat * 0.42})` : `rgba(120,140,170,${0.1 + heat * 0.4})`,
          ...(sel ? { boxShadow: `0 0 0 3px ${accent}` } : {}),
        }}
      >
        {!inZone(l) && <span className="pointer-events-none text-white/45">{label.replace(" 볼", "")}</span>}
        {overlay?.target === l && <span className="pointer-events-none absolute inset-1 rounded-full border-2 border-dashed border-sky-300" title="투수가 노린 곳" />}
        {overlay?.aim === l && <span className="pointer-events-none absolute text-lg leading-none text-amber-300">✛</span>}
        {overlay?.actual === l && <span className="pointer-events-none absolute text-xl leading-none drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]" style={{ animation: "dd-ball 0.45s ease-in" }}>⚾</span>}
      </button>
    );
  };
  return (
    <div className="mx-auto grid w-full max-w-[250px] grid-cols-[30px_repeat(3,minmax(0,1fr))_30px] grid-rows-[26px_repeat(3,48px)_26px] gap-[3px]">
      <div />
      <div className="col-span-3 flex">{cell(LOC_HIGH, "w-full rounded-t-lg", locLabel(LOC_HIGH))}</div>
      <div />
      <div className="row-span-3 flex">{cell(LOC_IN, "h-full w-full rounded-l-lg", locLabel(LOC_IN))}</div>
      {ZONE_CELLS.map((l) => (
        <div key={l} className="flex">
          {cell(l, `h-full w-full border border-white/20 ${l === 4 ? "border-white/40" : ""}`, locLabel(l))}
        </div>
      ))}
      <div className="col-start-5 row-span-3 row-start-2 flex">{cell(LOC_AWAY, "h-full w-full rounded-r-lg", locLabel(LOC_AWAY))}</div>
      <div className="col-start-2 col-span-3 row-start-5 flex">{cell(LOC_LOW, "w-full rounded-b-lg", locLabel(LOC_LOW))}</div>
    </div>
  );
}

const ZONE_HINT = "← 몸쪽 · 바깥쪽 → (포수 시점)";

/* ── tendencies (public) ──────────────────────────────────────────── */

function pitcherHeat(v: GameState, seat: Seat): Partial<Record<Loc, number>> {
  const t = v.tend[seat] ?? {};
  const out: Partial<Record<Loc, number>> = {};
  for (const k of Object.keys(t)) {
    const m = /^pl:[a-z]+:(\d+)$/.exec(k);
    if (m) out[Number(m[1])] = (out[Number(m[1])] ?? 0) + t[k];
  }
  return out;
}
function batterHeat(v: GameState, seat: Seat): Partial<Record<Loc, number>> {
  const t = v.tend[seat] ?? {};
  const out: Partial<Record<Loc, number>> = {};
  for (const l of ZONE_CELLS) out[l] = t[`aim:${l}`] ?? 0;
  return out;
}

function PitcherScout({ v, seat, nameOf }: { v: GameState; seat: Seat; nameOf: (s: Seat) => string }) {
  const t = v.tend[seat] ?? {};
  const g = countGroup(v.balls, v.strikes);
  const total = PITCH_TYPES.reduce((a, p) => a + (t[`pt:${p}`] ?? 0), 0);
  const gTotal = PITCH_TYPES.reduce((a, p) => a + (t[`pt:${g}:${p}`] ?? 0), 0);
  const zone = t[`pz:${g}:1`] ?? 0;
  const zoneAll = zone + (t[`pz:${g}:0`] ?? 0);
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-[11px]">
      <p className="mb-1 font-bold text-sky-200">🔎 {nameOf(seat)} 투구 성향 <span className="font-normal text-white/45">(지금까지 공개된 공 {t.pitches ?? 0}개)</span></p>
      {total === 0 ? (
        <p className="text-white/45">아직 데이터가 없어요 — 던지는 걸 보면서 읽어 보세요.</p>
      ) : (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap gap-x-2 gap-y-0.5">
            {PITCH_TYPES.map((p) => (
              <span key={p} className="tabular-nums">
                {PITCH_INFO[p].icon} {PITCH_INFO[p].label} <b>{Math.round(((t[`pt:${p}`] ?? 0) / total) * 100)}%</b>
              </span>
            ))}
          </div>
          {gTotal > 0 && (
            <p className="break-keep text-white/60">
              이런 카운트({COUNT_GROUP_INFO[g].label})에선:{" "}
              {PITCH_TYPES.filter((p) => t[`pt:${g}:${p}`])
                .map((p) => `${PITCH_INFO[p].label} ${t[`pt:${g}:${p}`]}`)
                .join(" · ")}
              {zoneAll > 0 && ` · 스트라이크존 ${Math.round((zone / zoneAll) * 100)}%`}
            </p>
          )}
          {(t.pitchout ?? 0) > 0 && <p className="text-white/60">🚷 피치아웃 {t.pitchout}번</p>}
        </div>
      )}
    </div>
  );
}

function BatterScout({ v, seat, nameOf }: { v: GameState; seat: Seat; nameOf: (s: Seat) => string }) {
  const t = v.tend[seat] ?? {};
  const g = countGroup(v.balls, v.strikes);
  const seen = t.seen ?? 0;
  const gSeen = (t[`b:${g}:sw`] ?? 0) + (t[`b:${g}:tk`] ?? 0) + (t[`b:${g}:bu`] ?? 0);
  const sits = [...PITCH_TYPES, "none"].filter((p) => t[`sit:${p}`]);
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-[11px]">
      <p className="mb-1 font-bold text-amber-200">🔎 {nameOf(seat)} 타격 성향 <span className="font-normal text-white/45">(공 {seen}개)</span></p>
      {seen === 0 ? (
        <p className="text-white/45">아직 데이터가 없어요.</p>
      ) : (
        <div className="flex flex-col gap-0.5 text-white/70">
          <p className="tabular-nums">
            스윙 {Math.round(((t["b:sw"] ?? 0) / seen) * 100)}% · 지켜보기 {Math.round(((t["b:tk"] ?? 0) / seen) * 100)}%{(t["b:bu"] ?? 0) > 0 && ` · 번트 ${t["b:bu"]}`}
            {gSeen > 0 && ` · 이런 카운트(${COUNT_GROUP_INFO[g].label}) 스윙 ${Math.round(((t[`b:${g}:sw`] ?? 0) / gSeen) * 100)}%`}
          </p>
          {sits.length > 0 && (
            <p className="break-keep">
              노림수:{" "}
              {sits
                .map((p) => `${p === "none" ? "안 노림" : PITCH_INFO[p as PitchType].label} ${t[`sit:${p}`]}`)
                .join(" · ")}
            </p>
          )}
          {(t.stealChance ?? 0) > 0 && (
            <p>
              🏃 도루 시도 {t.steal ?? 0} / 기회 {t.stealChance}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ── pitcher panel ────────────────────────────────────────────────── */

function PitcherPanel({ v, me, onAction, nameOf }: { v: GameState; me: Seat; onAction: (a: EngineAction) => void; nameOf: (s: Seat) => string }) {
  const [type, setType] = useState<PitchType | null>(null);
  const [loc, setLoc] = useState<Loc | null>(null);
  const f = fieldingTeam(v);
  const stamina = v.stamina[f];
  const fat = fatigueOf(stamina);
  const canPitchout = stealableFrom(v.bases) !== null;
  const send = (choice: PitchChoice) => {
    getDiamondDuelSound().play("lock");
    onAction({ type: "PITCH", seat: me, stage: v.stage, choice });
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-sky-300/30 bg-sky-500/10 p-2.5">
      <p className="text-sm font-bold text-sky-100">⚾ 나는 투수 — 구종과 코스를 몰래 고르세요</p>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {PITCH_TYPES.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setType(p)}
            aria-pressed={type === p}
            className={`flex min-h-[44px] flex-col items-start rounded-xl border px-2 py-1 text-left transition ${type === p ? "border-sky-300 bg-sky-400/25" : "border-white/15 bg-black/20 hover:border-white/35"}`}
          >
            <span className="text-sm font-bold">
              {PITCH_INFO[p].icon} {PITCH_INFO[p].label} <span className="text-[10px] font-normal text-white/50">{PITCH_INFO[p].speed}</span>
            </span>
            <span className="break-keep text-[10px] leading-tight text-white/55">{PITCH_INFO[p].desc}</span>
          </button>
        ))}
      </div>
      <ZoneGrid selected={loc} onSelect={setLoc} ballsSelectable overlay={{ heat: batterHeat(v, v.batter) }} accent="#7dd3fc" />
      <p className="text-center text-[10px] text-white/45">
        {ZONE_HINT} · 칸이 밝을수록 타자가 자주 노린 곳 · 바깥 띠 = 볼
      </p>
      <p className="break-keep text-center text-xs text-white/70">
        {type && loc !== null ? (
          <>
            {PITCH_INFO[type].icon} {PITCH_INFO[type].label} → <b>{locLabel(loc)}</b> {inZone(loc) ? "(스트라이크존)" : "(유인구 — 안 치면 볼)"}
          </>
        ) : (
          "구종과 코스를 모두 고르세요"
        )}
      </p>
      <button
        type="button"
        disabled={!type || loc === null}
        onClick={() => type && loc !== null && send({ kind: "pitch", type, loc })}
        className="min-h-[46px] rounded-xl bg-sky-500 text-sm font-black text-slate-950 transition enabled:hover:bg-sky-400 disabled:opacity-40"
      >
        ⚾ 던지기
      </button>
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {canPitchout && (
          <button type="button" onClick={() => send({ kind: "pitchout" })} className="min-h-[36px] rounded-lg border border-white/15 px-2 hover:border-white/40">
            🚷 피치아웃 (도루 저지 · 볼 1개)
          </button>
        )}
        <button type="button" onClick={() => send({ kind: "ibb" })} className="min-h-[36px] rounded-lg border border-white/15 px-2 hover:border-white/40">
          🙅 고의4구
        </button>
        {v.relievers[f] > 0 && !v.relievedThisHalf && (
          <button
            type="button"
            onClick={() => onAction({ type: "RELIEF", seat: me, stage: v.stage })}
            className={`min-h-[36px] rounded-lg border px-2 ${stamina < 45 ? "border-amber-300/70 bg-amber-400/15" : "border-white/15"} hover:border-white/40`}
          >
            🔄 불펜 교체 (남은 투수 {v.relievers[f]}명 · 체력 {Math.round(stamina)}→90)
          </button>
        )}
      </div>
      {fat > 0.15 && <p className="break-keep text-[11px] text-amber-200">🥵 투수가 지쳤어요 — 실투(코스 벗어남)가 늘고 타자가 잘 맞혀요.</p>}
      <BatterScout v={v} seat={v.batter} nameOf={nameOf} />
    </div>
  );
}

/* ── batter panel ─────────────────────────────────────────────────── */

function BatterPanel({ v, me, onAction, nameOf }: { v: GameState; me: Seat; onAction: (a: EngineAction) => void; nameOf: (s: Seat) => string }) {
  const [mode, setMode] = useState<"swing" | "take" | "bunt">("swing");
  const [aim, setAim] = useState<Loc | null>(null);
  const [sit, setSit] = useState<PitchType | null>(null);
  const [steal, setSteal] = useState(false);
  const from = stealableFrom(v.bases);
  const canSteal = from !== null;
  const send = () => {
    const s = canSteal && steal;
    let choice: BatChoice;
    if (mode === "swing") {
      if (aim === null) return;
      choice = { kind: "swing", aim, sit, steal: s };
    } else choice = { kind: mode, steal: s };
    getDiamondDuelSound().play("lock");
    onAction({ type: "BAT", seat: me, stage: v.stage, choice });
  };
  const modes: { k: typeof mode; label: string; hint: string }[] = [
    { k: "swing", label: "🏏 스윙", hint: "노린 코스에 가까울수록 · 노린 구종이 맞으면 잘 맞아요" },
    { k: "take", label: "👀 지켜보기", hint: "존에 오면 스트라이크, 밖이면 볼" },
    { k: "bunt", label: "🤏 번트", hint: "주자를 한 베이스 보내고 아웃 (투 스트라이크 파울은 삼진)" },
  ];
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-amber-300/30 bg-amber-500/10 p-2.5">
      <p className="text-sm font-bold text-amber-100">🏏 나는 타자 — 공을 읽고 몰래 정하세요</p>
      <div className="grid grid-cols-3 gap-1.5">
        {modes.map((m) => (
          <button
            key={m.k}
            type="button"
            onClick={() => setMode(m.k)}
            aria-pressed={mode === m.k}
            className={`min-h-[44px] rounded-xl border text-sm font-bold transition ${mode === m.k ? "border-amber-300 bg-amber-400/25" : "border-white/15 bg-black/20 hover:border-white/35"}`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="break-keep text-center text-[11px] text-white/55">{modes.find((m) => m.k === mode)!.hint}</p>
      {mode === "swing" && (
        <>
          <ZoneGrid selected={aim} onSelect={setAim} ballsSelectable={false} overlay={{ heat: pitcherHeat(v, v.pitcher) }} />
          <p className="text-center text-[10px] text-white/45">{ZONE_HINT} · 칸이 밝을수록 투수가 자주 던진 곳</p>
          <div className="flex flex-wrap items-center justify-center gap-1">
            <span className="text-[11px] text-white/60">노림수:</span>
            {[null, ...PITCH_TYPES].map((p) => (
              <button
                key={p ?? "none"}
                type="button"
                onClick={() => setSit(p)}
                aria-pressed={sit === p}
                className={`min-h-[34px] rounded-lg border px-2 text-[11px] font-semibold ${sit === p ? "border-amber-300 bg-amber-400/25" : "border-white/15 hover:border-white/35"}`}
              >
                {p === null ? "🎲 아무거나" : `${PITCH_INFO[p].icon} ${PITCH_INFO[p].label}`}
              </button>
            ))}
          </div>
        </>
      )}
      {canSteal && (
        <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/15 px-2 text-xs">
          <input type="checkbox" checked={steal} onChange={(e) => setSteal(e.target.checked)} className="h-4 w-4 accent-amber-400" />
          🏃 {from === 2 ? "3루" : "2루"} 도루 시도 (공을 안 맞히면 결과가 나요 · 맞히면 런앤히트)
        </label>
      )}
      <button
        type="button"
        disabled={mode === "swing" && aim === null}
        onClick={send}
        className="min-h-[46px] rounded-xl bg-amber-400 text-sm font-black text-slate-950 transition enabled:hover:bg-amber-300 disabled:opacity-40"
      >
        {mode === "swing" ? (aim === null ? "노릴 코스를 고르세요" : `🏏 ${locLabel(aim)} 노리고 스윙`) : mode === "take" ? "👀 지켜보기" : "🤏 번트 대기"}
      </button>
      <PitcherScout v={v} seat={v.pitcher} nameOf={nameOf} />
    </div>
  );
}

function choiceSummary(c: PitchChoice | BatChoice | null): string {
  if (!c) return "";
  switch (c.kind) {
    case "pitch":
      return `${PITCH_INFO[c.type].icon} ${PITCH_INFO[c.type].label} · ${locLabel(c.loc)}`;
    case "pitchout":
      return "🚷 피치아웃";
    case "ibb":
      return "🙅 고의4구";
    case "swing":
      return `🏏 ${locLabel(c.aim)} 스윙${c.sit ? ` · ${PITCH_INFO[c.sit].label} 노림` : ""}${c.steal ? " · 🏃 도루" : ""}`;
    case "take":
      return `👀 지켜보기${c.steal ? " · 🏃 도루" : ""}`;
    case "bunt":
      return `🤏 번트${c.steal ? " · 🏃 도루" : ""}`;
  }
}

/* ── result ───────────────────────────────────────────────────────── */

/* ── call-outs on the replay clock ───────────────────────────────── */

interface Callout {
  id: number;
  text: string;
  sub?: string;
  tone: CalloutTone;
}

const TONE_CLASS: Record<CalloutTone, string> = {
  strike: "border-yellow-300 text-yellow-100",
  ball: "border-sky-300 text-sky-100",
  foul: "border-slate-200 text-white",
  hit: "border-amber-300 text-amber-100",
  out: "border-rose-400 text-rose-100",
  homer: "border-fuchsia-300 text-amber-100 bg-gradient-to-br from-fuchsia-900/90 to-amber-900/90",
  info: "border-emerald-300 text-emerald-100",
};

/**
 * Plays each revealed pitch's sounds and call-outs (`duelReplayCues`) on the replay's clock:
 * the call when the ball reaches the plate, the verdict when a batted ball comes down — in step
 * with the 3D replay, or with the 2D result panel's quicker trace.
 */
function useReplayCallouts(v: GameState, three: boolean, sound: typeof getDiamondDuelSound): Callout | null {
  const [callout, setCallout] = useState<Callout | null>(null);
  const live = useRef({ v, three });
  useEffect(() => {
    live.current = { v, three };
  });
  const resultNo = v.phase === "result" ? (v.last?.no ?? null) : null;
  // the result already on screen when we mount (a reload / late join) is not replayed
  const seen = useRef(resultNo);
  const timers = useRef<number[]>([]);
  useEffect(() => {
    const r = live.current.v.last;
    if (resultNo === null || !r || r.no !== resultNo || seen.current === resultNo) return;
    seen.current = resultNo;
    timers.current.forEach((t) => window.clearTimeout(t));
    const beats = replayBeats(r, live.current.three);
    timers.current = duelReplayCues(r).map((cue, i) =>
      window.setTimeout(
        () => {
          for (const f of cue.sfx) sound().play(f);
          if (cue.text) setCallout({ id: r.no * 100 + i, text: cue.text, sub: cue.sub, tone: cue.tone ?? "info" });
        },
        ((beats[cue.beat] ?? beats.plate) + (cue.delay ?? 0)) * 1000,
      ),
    );
  }, [resultNo, sound]);
  useEffect(() => {
    const list = timers;
    return () => list.current.forEach((t) => window.clearTimeout(t));
  }, []);
  useEffect(() => {
    if (!callout) return;
    const id = window.setTimeout(() => setCallout(null), callout.tone === "homer" ? 2200 : callout.tone === "ball" ? 1000 : 1400);
    return () => window.clearTimeout(id);
  }, [callout]);
  return callout;
}

function CalloutBadge({ c, inScene }: { c: Callout; inScene: boolean }) {
  const big = c.tone === "homer" || c.tone === "hit" || c.tone === "out";
  return (
    <div className={`pointer-events-none absolute inset-x-0 z-30 flex justify-center ${inScene ? "top-[18%]" : "inset-y-0 items-center bg-black/20"}`} role="status" aria-live="polite">
      <span
        key={c.id}
        className={`flex animate-[dd-stamp_0.3s_ease-out] flex-col items-center rounded-2xl border-4 bg-black/75 px-5 py-2 text-center font-black shadow-2xl ${TONE_CLASS[c.tone]} ${big ? "text-2xl sm:text-4xl" : "text-xl sm:text-2xl"}`}
      >
        <span className="break-keep">{c.text}</span>
        {c.sub && <span className="text-xs font-bold tabular-nums opacity-80 sm:text-sm">{c.sub}</span>}
      </span>
    </div>
  );
}

function ResultPanel({ v, r, me, nameOf, onReady }: { v: GameState; r: PitchResult; me: Seat; nameOf: (s: Seat) => string; onReady: () => void }) {
  const actor = me === r.pitcher || me === r.batter;
  const ready = v.ready[me];
  const target = r.pc.kind === "pitch" ? r.pc.loc : null;
  const aim = r.bc.kind === "swing" ? r.bc.aim : null;
  const pType = r.pc.kind === "pitch" ? r.pc.type : null;
  const sit = r.bc.kind === "swing" ? r.bc.sit : null;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-white/15 bg-black/35 p-2.5">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <ZoneGrid selected={null} ballsSelectable={false} overlay={{ target, actual: r.loc, aim }} disabled />
          <p className="text-center text-[10px] text-white/50">
            <span className="text-sky-300">◌ 투수가 노린 곳</span> · ⚾ 실제 · <span className="text-amber-300">✛ 타자가 노린 곳</span>
          </p>
        </div>
        <div className="flex flex-col items-center gap-1">
          <Field v={v} nameOf={nameOf} result={r} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <div className="rounded-lg bg-sky-500/10 px-2 py-1">
          <p className="text-white/50">⚾ {nameOf(r.pitcher)}</p>
          <p className="font-bold">{choiceSummary(r.pc)}{r.autoP ? " ⏰" : ""}</p>
        </div>
        <div className="rounded-lg bg-amber-500/10 px-2 py-1">
          <p className="text-white/50">🏏 {nameOf(r.batter)}</p>
          <p className="font-bold">{choiceSummary(r.bc)}{r.autoB ? " ⏰" : ""}</p>
        </div>
      </div>
      <p className="break-keep text-center text-sm font-bold" aria-live="polite">
        {r.text}
      </p>
      {pType && sit && (
        <p className={`text-center text-[11px] ${sit === pType ? "text-emerald-300" : "text-white/50"}`}>
          {sit === pType ? "🎯 노림수 적중! (타이밍 완벽)" : `노림수 ${PITCH_INFO[sit].label} ↔ 실제 ${PITCH_INFO[pType].label}`}
        </p>
      )}
      {r.drift && <p className="text-center text-[11px] text-amber-200">😬 실투 — 노린 곳({target !== null ? locLabel(target) : ""})에서 벗어났어요</p>}
      {(r.autoP || r.autoB) && <p className="text-center text-[11px] text-rose-200">⏰ 시간 초과 — {r.autoP ? "투수는 한가운데 직구" : ""}{r.autoP && r.autoB ? ", " : ""}{r.autoB ? "타자는 지켜보기" : ""}로 처리됐어요</p>}
      {r.halfOver && !r.gameOver && (
        <p className="rounded-lg bg-white/10 py-1 text-center text-xs font-bold">
          🔁 공수 교대 — {halfLabel(v.inning, v.half)}
          {v.inning > v.options.innings && " · 승부치기(무사 2루)"}
        </p>
      )}
      {actor && !ready && (
        <button type="button" onClick={onReady} className="min-h-[44px] rounded-xl bg-white/90 text-sm font-black text-slate-900 hover:bg-white">
          {r.gameOver ? "🏁 경기 결과 보기" : "다음 공 ▶"}
        </button>
      )}
      {actor && ready && <p className="text-center text-[11px] text-white/50">상대를 기다리는 중…</p>}
    </div>
  );
}

/* ── end ──────────────────────────────────────────────────────────── */

function BoxScore({ v, nameOf }: { v: GameState; nameOf: (s: Seat) => string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[11px] tabular-nums [&_td]:px-1.5 [&_td]:py-1 [&_th]:px-1.5 [&_th]:py-1">
        <thead>
          <tr className="text-white/50">
            <th className="text-left">선수</th>
            <th>타수</th>
            <th>안타</th>
            <th>홈런</th>
            <th>타점</th>
            <th>볼넷</th>
            <th>삼진</th>
            <th className="border-l border-white/10">이닝</th>
            <th>탈삼진</th>
            <th>실점</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: v.seatCount }, (_, s) => {
            const b = battingLine(v, s);
            const t = v.tally?.[s] ?? {};
            return (
              <tr key={s} className="border-t border-white/10 text-center">
                <td className="whitespace-nowrap text-left">
                  <TeamTag team={teamOf(s)} small /> {nameOf(s)}
                </td>
                <td>{b.ab}</td>
                <td className={b.h ? "font-bold text-white" : ""}>{b.h}</td>
                <td className={b.hr ? "font-bold text-amber-200" : ""}>{b.hr}</td>
                <td>{b.rbi}</td>
                <td>{b.bb}</td>
                <td>{b.so}</td>
                <td className="border-l border-white/10">{inningsPitched(t.outsPitched ?? 0)}</td>
                <td>{t.kPitched ?? 0}</td>
                <td>{t.runsAllowed ?? 0}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EndCard({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const draw = v.outcome?.draw;
  const won = !draw && v.outcome?.winners.includes(me);
  const winTeam: Team | null = draw ? null : v.score[0] > v.score[1] ? 0 : 1;
  const mvp = useMemo(() => {
    let best: Seat | null = null;
    let bestScore = -1;
    for (let s = 0; s < v.seatCount; s++) {
      if (winTeam !== null && teamOf(s) !== winTeam) continue;
      const t = v.tally?.[s] ?? {};
      const sc = (t.hits ?? 0) * 2 + (t.hr ?? 0) * 4 + (t.rbi ?? 0) * 2 + (t.kPitched ?? 0) + (t.zeroInnings ?? 0) * 2 - (t.runsAllowed ?? 0);
      if (sc > bestScore) {
        bestScore = sc;
        best = s;
      }
    }
    return best;
  }, [v, winTeam]);
  const last = v.last;
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-white/15 bg-black/40 p-3">
      <p className="text-center text-2xl font-black">{draw ? "🤝 무승부" : won ? "🏆 승리!" : "😤 패배"}</p>
      <p className="text-center text-sm text-white/70">
        {winTeam !== null ? (
          <>
            <TeamTag team={winTeam} /> {v.score[winTeam]} : {v.score[1 - winTeam]}
            {last?.gameOver && last.half === 1 && last.runs > 0 && winTeam === 1 ? " · 끝내기!" : ""}
            {v.inning > v.options.innings ? ` · 연장 ${v.inning}회` : ""}
          </>
        ) : (
          `${v.score[0]} : ${v.score[1]} — 연장 ${v.options.innings + 3}회까지 승부를 못 냈어요`
        )}
      </p>
      <LineScore v={v} nameOf={nameOf} />
      <BoxScore v={v} nameOf={nameOf} />
      {mvp !== null && (
        <p className="text-center text-xs text-amber-100">
          ⭐ 경기 MVP: <b>{nameOf(mvp)}</b>
        </p>
      )}
      <button type="button" onClick={onGameEnd} className="mx-auto min-h-[44px] rounded-xl bg-white px-5 py-2 text-sm font-bold text-slate-900">
        결과 기록하고 나가기
      </button>
    </div>
  );
}

/* ── log ──────────────────────────────────────────────────────────── */

function PlayLog({ v, nameOf }: { v: GameState; nameOf: (s: Seat) => string }) {
  const pitches = v.recent.filter((r) => r.batter === v.batter && r.inning === v.inning && r.half === v.half && !r.play).slice(-6);
  const plays = v.plays.slice(-6).reverse();
  return (
    <div className="grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2">
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2">
        <p className="mb-0.5 font-bold text-white/60">이번 타석</p>
        {pitches.length === 0 ? (
          <p className="text-white/55">초구 대기</p>
        ) : (
          <ol className="flex flex-col gap-0.5">
            {pitches.map((r, i) => (
              <li key={r.no} className="break-keep text-white/75">
                <b className="tabular-nums text-white/45">{i + 1}구</b> {r.text}
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2">
        <p className="mb-0.5 font-bold text-white/60">최근 타석 결과</p>
        {plays.length === 0 ? (
          <p className="text-white/55">플레이 볼!</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {plays.map((p, i) => (
              <li key={i} className="flex items-center gap-1 text-white/75">
                <span className="tabular-nums text-white/55">{halfLabel(p.inning, p.half)}</span> {nameOf(p.batter)} — {PLAY_INFO[p.play].icon} {PLAY_INFO[p.play].label}
                {p.runs > 0 && <b className="text-amber-200"> +{p.runs}점</b>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ── main ─────────────────────────────────────────────────────────── */

export default function DiamondDuelBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: Props) {
  const board3d = useBoardView("diamond-duel-view");
  const lowDetail = useLowDetail();
  const sound = getDiamondDuelSound;
  useSoundCues(v, sound, duelSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", duelIntensity(v));

  const nameOf = (s: Seat) => names[s] ?? `${s + 1}번`;
  const ended = v.phase === "ended";
  const pending = pendingSeats(v);
  const myTurn = pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const myTeam = teamOf(me);
  const batting = battingTeam(v);
  const fTeam = fieldingTeam(v);

  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || v.phase !== "pitch" || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound, v.phase]);

  // the call at the plate and the verdict, in step with the replay
  const callout = useReplayCallouts(v, board3d.view === "3d", sound);
  const calloutInScene = board3d.view === "3d";

  const bl = battingLine(v, v.batter);
  const pt = v.tally?.[v.pitcher] ?? {};

  return (
    <div className="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-gradient-to-b from-[#0d1b2e] via-[#0f2a1c] to-[#0a1a10] p-2 text-white sm:p-3">
      {/* pitch only (the result screen's "다음" ack is not a turn); pitcher and batter choose at once, so say which job it is */}
      <MyTurnOverlay isMyTurn={myTurn && v.phase === "pitch"} frequent label={me === v.pitcher ? "⚾ 던질 차례!" : "🏏 칠 차례!"} />
      <style>{`@keyframes dd-stamp{0%{transform:scale(1.7) rotate(-6deg);opacity:0}100%{transform:scale(1) rotate(-2deg);opacity:1}}@keyframes dd-trace{to{stroke-dashoffset:0}}@keyframes dd-pop{to{opacity:1}}@keyframes dd-ball{0%{transform:scale(0.2);opacity:0}100%{transform:scale(1);opacity:1}}`}</style>
      {callout && !ended && !calloutInScene && <CalloutBadge c={callout} inScene={false} />}

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">⚾</span>
          <span className="break-keep">야구 수싸움</span>
          {!ended && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-100">
              {halfLabel(v.inning, v.half)}
              {v.inning > v.options.innings ? " · 연장" : ` / ${v.options.innings}회`}
            </span>
          )}
          <TeamTag team={myTeam} small />
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <ViewToggle board={board3d} />
          <SuiteSoundHud suite={sound} icon="⚾" label="Ballpark Organ" preview="crack" />
          <button data-bar-dup="rules" type="button" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {ended ? (
        <EndCard v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />
      ) : (
        <>
          <LineScore v={v} nameOf={nameOf} />

          {board3d.view === "3d" && (
            <div className="relative h-[clamp(230px,38svh,340px)] w-full overflow-hidden rounded-2xl border border-black/50 bg-[#0b1530] sm:h-[clamp(280px,48svh,460px)] [html[data-game-full]_&]:h-[400px]">
              <Ballpark3D state={v} names={names} key={lowDetail ? "low" : "high"} lowDetail={lowDetail} />
              {callout && <CalloutBadge c={callout} inScene />}
              {v.phase === "pitch" && (
                <span className="pointer-events-none absolute bottom-2 left-1/2 max-w-[92%] -translate-x-1/2 truncate rounded-full bg-black/55 px-3 py-1 text-[11px] whitespace-nowrap text-white/75">
                  포수 시점 · 왼쪽이 우타자 몸쪽 — 공개되면 투구가 재생돼요
                </span>
              )}
            </div>
          )}

          {/* situation */}
          <div className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-xl border border-white/10 bg-black/30 p-2">
            <div className="flex flex-col gap-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="text-white/50">⚾ 투수</span>
                <b>{nameOf(v.pitcher)}</b>
                <TeamTag team={fTeam} small />
                <span className="tabular-nums text-white/50">
                  {v.pitchCount[fTeam]}구 · {inningsPitched(pt.outsPitched ?? 0)}이닝 · K{pt.kPitched ?? 0}
                </span>
              </div>
              <div className="flex items-center gap-1.5" aria-label={`투수 체력 ${Math.round(v.stamina[fTeam])}`}>
                <span className="text-[10px] text-white/50">체력</span>
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-white/15">
                  <span className="block h-full rounded-full" style={{ width: `${v.stamina[fTeam]}%`, background: v.stamina[fTeam] < 40 ? "#D55E00" : v.stamina[fTeam] < 65 ? "#E69F00" : "#009E73" }} />
                </span>
                <span className="text-[10px] tabular-nums text-white/50">
                  {Math.round(v.stamina[fTeam])} · 불펜 {v.relievers[fTeam]}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="text-white/50">🏏 타자</span>
                <b>{nameOf(v.batter)}</b>
                <TeamTag team={batting} small />
                <span className="tabular-nums text-white/50">
                  오늘 {bl.ab}타수 {bl.h}안타{bl.hr ? ` ${bl.hr}홈런` : ""}{bl.rbi ? ` ${bl.rbi}타점` : ""}
                </span>
              </div>
              <CountLights balls={v.balls} strikes={v.strikes} outs={v.outs} />
            </div>
            <div className="w-[120px] sm:w-[160px]">
              <Field v={v} nameOf={nameOf} result={null} />
            </div>
          </div>

          {v.phase === "pitch" && (
            <>
              {me === v.pitcher && !v.pIn && <PitcherPanel key={`p${v.stage}`} v={v} me={me} onAction={onAction} nameOf={nameOf} />}
              {me === v.batter && !v.bIn && <BatterPanel key={`b${v.stage}`} v={v} me={me} onAction={onAction} nameOf={nameOf} />}
              {!myTurn && (
                <div className="flex flex-col items-center gap-1 rounded-2xl border border-white/10 bg-white/5 px-3 py-4 text-center">
                  <span className="animate-pulse text-3xl">{me === v.pitcher || me === v.batter ? "🤔" : "👀"}</span>
                  <p className="break-keep text-sm font-bold">
                    {me === v.pitcher || me === v.batter ? "상대가 수를 읽는 중…" : `${nameOf(v.pitcher)} vs ${nameOf(v.batter)} 승부 중`}
                  </p>
                  <p className="text-[11px] text-white/50">
                    투수 {v.pIn ? "✔ 결정" : "… 고민"} · 타자 {v.bIn ? "✔ 결정" : "… 고민"}
                  </p>
                  {me === v.pitcher && v.pChoice && <p className="text-xs text-sky-200">내 선택: {choiceSummary(v.pChoice)}</p>}
                  {me === v.batter && v.bChoice && <p className="text-xs text-amber-200">내 선택: {choiceSummary(v.bChoice)}</p>}
                  {me !== v.pitcher && me !== v.batter && teamOf(me) === fTeam && v.pChoice && <p className="text-xs text-sky-200">우리 투수: {choiceSummary(v.pChoice)}</p>}
                  {me !== v.pitcher && me !== v.batter && teamOf(me) === batting && v.bChoice && <p className="text-xs text-amber-200">우리 타자: {choiceSummary(v.bChoice)}</p>}
                </div>
              )}
            </>
          )}

          {v.phase === "result" && v.last && <ResultPanel v={v} r={v.last} me={me} nameOf={nameOf} onReady={() => onAction({ type: "READY", seat: me, stage: v.stage })} />}

          <PlayLog v={v} nameOf={nameOf} />
        </>
      )}
    </div>
  );
}
