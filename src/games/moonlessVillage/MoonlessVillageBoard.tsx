"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import Overlay from "@/components/Overlay";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { filterProfanity } from "@/lib/chat/profanity";
import { flashScreen, haptic, hurtVignette, impactSound, primeImpactAudio, shakeElement } from "@/games/shared/impact";
import { COMPOSITION, KIND_EMOJI, KIND_LABEL, MINIONS, DEMONS, ROLES, TROUBLED, VILLAGERS, teamOf, type RoleId, type RoleKind } from "./roles";
import {
  MAX_WHISPERS_PER_DAY,
  aliveCount,
  canVote,
  morticianChoices,
  nomLimit,
  nominableTargets,
  pendingSeats,
  playerSeats,
  voteNeed,
  type EngineAction,
  type FeedItem,
  type GameState,
  type Seat,
  type Statement,
} from "./engine";
import { stmtKey } from "./deduce";
import { VERDICT_LABEL, nightLabel, phaseLabel, roleLabel, seatNo, stmtText } from "./text";
import { getMoonlessVillageSound, villageIntensity, villageSoundCues } from "./moonlessVillageSound";
import VillageCircle, { SEAT_COLORS } from "./VillageCircle";
import ClaimBuilder from "./ClaimBuilder";
import StorytellerPanel from "./StorytellerPanel";

export interface MoonlessVillageBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#151a33]/95 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-indigo-100/80";
const BTN = "rounded-xl px-3 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40";

type PickKind = "night" | "nominate" | "hunt" | "drum" | "magpie";

function Dot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-0.5 text-[10px] text-slate-900" style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

export default function MoonlessVillageBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: MoonlessVillageBoardProps) {
  const sound = getMoonlessVillageSound;
  useSoundCues(v, sound, villageSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", villageIntensity(v));
  const boardRef = useRef<HTMLDivElement>(null);
  useEffect(() => primeImpactAudio(), []);

  const isSt = me === v.stSeat && me >= 0;
  const meP = v.players[me];
  const myRole: RoleId | null = !isSt ? (meP?.role ?? null) : null;
  const evilMe = !!myRole && teamOf(myRole) === "evil";
  const alive = !!meP?.alive && !isSt;
  const ended = v.phase === "ended";
  const nameOf = (s: Seat) => names[s] ?? seatNo(s);
  const pend = pendingSeats(v);
  const iAmPending = !isSt && pend.includes(me);
  const secLeft = deadlineMs === null ? null : Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));

  // ── selection ──
  const [mode, setMode] = useState<PickKind | null>(null);
  const [picked, setPicked] = useState<Seat[]>([]);
  const [focus, setFocus] = useState<Seat | null>(null);
  const [marks, setMarks] = useState<Record<number, string>>({});
  const [builder, setBuilder] = useState<{ role: RoleId | null } | null>(null);
  const [showScript, setShowScript] = useState(false);
  const [coach, setCoach] = useState(true);
  const autoMode: PickKind | null = (() => {
    if (isSt || ended) return null;
    if (v.magpieOwed === me && (v.phase === "day" || v.phase === "nominate")) return "magpie";
    if (v.phase === "night" && v.needs[me] > 0 && !v.choices[me]) return "night";
    if (v.phase === "nominate" && alive && v.nomsUsed[me] < nomLimit(v, me) && nominableTargets(v).length > 0 && !v.passed[me]) return "nominate";
    return null;
  })();
  const activeMode = mode ?? autoMode;
  const need = activeMode === "night" ? v.needs[me] : activeMode === "drum" ? 3 : activeMode ? 1 : 0;
  // reset picks whenever the phase moves on
  const stepRef = useRef(v.step);
  useEffect(() => {
    if (stepRef.current === v.step) return;
    stepRef.current = v.step;
    setPicked([]);
    setMode(null);
  }, [v.step]);

  const pickable = (seat: Seat): boolean => {
    if (!activeMode) return true; // focus card
    const p = v.players[seat];
    switch (activeMode) {
      case "night": {
        const role = myRole && myRole === "sleepwalker" ? meP.believed : myRole;
        const def = role ? ROLES[role].night : null;
        if (!def) return false;
        if (def.dead) return morticianChoices(v, me).includes(seat);
        return p.alive && (def.allowSelf || seat !== me);
      }
      case "nominate":
        return nominableTargets(v).includes(seat);
      case "hunt":
        return p.alive && seat !== me;
      case "drum":
        return true;
      case "magpie":
        return seat !== me;
    }
  };
  const onPick = (seat: Seat) => {
    if (!activeMode) {
      setFocus((f) => (f === seat ? null : seat));
      return;
    }
    sound().play("select");
    setPicked((cur) => (cur.includes(seat) ? cur.filter((x) => x !== seat) : [...cur, seat].slice(-Math.max(1, need))));
  };

  // ── hit feel: deaths, executions, arrows ──
  const deathsRef = useRef(v.deaths.length);
  const abilRef = useRef(v.abilities.length);
  const nomRef = useRef(v.nominations.length);
  const [flash, setFlash] = useState<Seat[]>([]);
  useEffect(() => {
    const fresh = v.deaths.slice(deathsRef.current);
    deathsRef.current = v.deaths.length;
    const arrows = v.abilities.slice(abilRef.current);
    abilRef.current = v.abilities.length;
    const noms = v.nominations.slice(nomRef.current);
    nomRef.current = v.nominations.length;
    if (fresh.length === 0 && arrows.length === 0 && noms.length === 0) return;
    const el = boardRef.current;
    for (const d of fresh) {
      if (d.cause === "execute") {
        impactSound("crit", 0.9);
        shakeElement(el, 0.85, 520);
        flashScreen("#7f1d1d", 0.38, 320);
        haptic([60, 40, 120]);
      } else if (d.cause === "night") {
        impactSound("thump", 0.55);
        shakeElement(el, 0.45, 380);
        haptic(50);
      }
      if (d.seat === me) hurtVignette();
    }
    for (const a of arrows) {
      if (a.kind === "hunt" && a.outcome !== "none") {
        impactSound("shot", 0.8);
        shakeElement(el, 0.7, 420);
        flashScreen("#fef3c7", 0.3, 180);
        haptic([30, 30, 80]);
      } else if (a.kind === "drum" && a.outcome === "count") {
        impactSound("thump", 0.7);
        shakeElement(el, 0.35, 300);
      }
    }
    for (const n of noms) if (n.result === "block") impactSound("smash", 0.5);
    const hit = [...fresh.map((d) => d.seat), ...arrows.flatMap((a) => a.targets), ...noms.map((n) => n.target)];
    setFlash(hit);
    const t = window.setTimeout(() => setFlash([]), 950);
    return () => window.clearTimeout(t);
  }, [v.deaths, v.abilities, v.nominations, me]);

  // my-turn chime + last-5-s tick
  const myTurn = iAmPending && (v.phase === "night" || v.phase === "vote" || v.phase === "defense" || (v.phase === "day" && v.magpieOwed === me));
  const turnRef = useRef(false);
  useEffect(() => {
    if (myTurn && !turnRef.current) sound().play("myTurn");
    turnRef.current = myTurn;
  }, [myTurn, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound]);

  const act = (a: EngineAction, cue?: "nightAction" | "voteYes" | "voteNo" | "ui") => {
    if (cue) sound().play(cue);
    onAction(a);
  };

  const myNotes = v.notes.filter((n) => n.seat === me);
  const claimedKeys = useMemo(() => {
    const out = new Set<string>();
    for (const c of v.claims) if (c.seat === me) for (const st of c.stmts) out.add(stmtKey(me, st));
    return out;
  }, [v.claims, me]);
  const unclaimed = myNotes.filter((n) => n.stmt.kind !== "role" || n.src !== "spy").filter((n) => !claimedKeys.has(stmtKey(me, n.stmt)));
  const claimedRoleBefore = v.claims.some((c) => c.seat === me && c.role === myRole);

  const phase = phaseLabel(v);
  const nightBg = v.phase === "night" || v.phase === "stNight" || v.phase === "dawn";
  const playersN = playerSeats(v).length;
  const comp = COMPOSITION[playersN];

  // ── center of the circle ──
  const center: ReactNode = (() => {
    if (ended)
      return (
        <div className="flex flex-col items-center gap-1">
          <span className="text-4xl">{v.winner === "good" ? "🌅" : "🌑"}</span>
          <b className={`text-sm ${v.winner === "good" ? "text-amber-200" : "text-rose-300"}`}>{v.winner === "good" ? "마을(선) 승리" : "악의 승리"}</b>
        </div>
      );
    if (v.current && (v.phase === "defense" || v.phase === "vote"))
      return (
        <div className="flex flex-col items-center gap-1 text-xs">
          <span className="text-2xl">{v.phase === "vote" ? "🗳️" : "🗣️"}</span>
          <span className="flex items-center gap-1">
            <Dot seat={v.current.by} /> → <Dot seat={v.current.target} />
          </span>
          <span className="text-white/70">찬성 {voteNeed(v)}표 이상{v.topVotes > 0 ? ` · 처형대 ${v.topVotes}표 초과` : ""}</span>
        </div>
      );
    if (v.phase === "execution")
      return (
        <div className="flex flex-col items-center gap-1 text-xs">
          <span className="text-3xl">{v.lastExecution && v.lastExecution.day === v.day ? "🪓" : "🌫️"}</span>
          <b>{v.lastExecution && v.lastExecution.day === v.day ? `${seatNo(v.lastExecution.seat)} 처형` : "처형 없음"}</b>
        </div>
      );
    return (
      <div className="flex flex-col items-center gap-0.5 text-xs text-white/80">
        <span className="text-4xl drop-shadow">{nightBg ? "🌑" : "☀️"}</span>
        <b className="text-sm">{phase.text}</b>
        <span className="text-white/60">
          생존 {aliveCount(v)}/{playersN}
          {v.block >= 0 && ` · 🪓${seatNo(v.block)} ${v.topVotes}표`}
        </span>
      </div>
    );
  })();

  return (
    <div ref={boardRef} className={`relative flex flex-col gap-2 rounded-3xl p-1.5 text-white transition-colors duration-700 sm:p-2 ${nightBg ? "bg-[#070a1a]" : "bg-[#1a1830]"}`} data-testid="moonless-board">
      <style>{`@keyframes mv-flash{0%{filter:brightness(2.2) drop-shadow(0 0 10px #fca5a5)}100%{filter:none}}`}</style>
      <MyTurnOverlay isMyTurn={myTurn && !ended} sound={false} label={v.phase === "vote" ? "투표하세요" : v.phase === "night" ? "밤 행동" : undefined} />

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span className="text-xl">{phase.icon}</span>
          <div className="leading-tight">
            <b className="text-sm">{phase.text}</b>
            <p className="text-[11px] text-white/60">
              생존 {aliveCount(v)}명 · 처형대 찬성 {voteNeed(v)}표{v.stSeat >= 0 ? ` · 📜 진행자 ${nameOf(v.stSeat)}` : " · 🤖 자동 진행자"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "bg-rose-500 text-white" : "bg-white/10"}`} aria-live="polite">
              ⏱ {secLeft}초
            </span>
          )}
          <SuiteSoundHud suite={sound} icon="🌑" label="Moonless Night" preview="execute" />
          <button type="button" onClick={() => setShowScript(true)} className="rounded-full border border-white/15 px-2 py-1 text-[11px] hover:border-white/35">
            📜 역할표
          </button>
          <button type="button" onClick={onRulebook} className="rounded-full border border-white/15 px-2 py-1 text-[11px] hover:border-white/35">
            📖
          </button>
        </div>
      </div>

      {coach && !ended && v.day <= 1 && !isSt && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-indigo-300/20 bg-indigo-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-indigo-50">
          <span>
            🌑 <b>처음이세요?</b> 밤엔 능력을 쓰고, 낮엔 <b>증언</b>으로 내가 아는 걸 밝히고(거짓말도 가능!), <b>지명·투표</b>로 한 명을 처형해요. 선은 악령을 처형하면 승리, 악은 살아 있는 사람이 2명이 되면 승리. 죽어도 대화할 수 있고 👻 유령표가 한 장 남아요.
          </span>
          <button type="button" onClick={() => setCoach(false)} className="text-white/50 hover:text-white" aria-label="닫기">
            ✕
          </button>
        </div>
      )}

      {/* my role */}
      {!isSt && myRole && <RoleCard v={v} me={me} role={myRole} nameOf={nameOf} />}
      {isSt && <StorytellerPanel v={v} me={me} names={names} onAction={onAction} />}

      {/* the village */}
      <div className={`${PANEL} !bg-transparent !p-1`}>
        <VillageCircle
          v={v}
          me={me}
          names={names}
          selected={activeMode ? picked : focus !== null ? [focus] : []}
          pickable={(s) => (activeMode ? pickable(s) : true)}
          onPick={onPick}
          marks={marks}
          center={center}
          flash={flash}
        />
      </div>

      {focus !== null && !activeMode && (
        <SeatCard
          v={v}
          seat={focus}
          me={me}
          name={nameOf(focus)}
          mark={marks[focus]}
          onMark={(m) => setMarks((cur) => ({ ...cur, [focus]: cur[focus] === m ? "" : m }))}
          onClose={() => setFocus(null)}
        />
      )}

      {/* actions */}
      {!ended && (
        <ActionPanel
          v={v}
          me={me}
          isSt={isSt}
          myRole={myRole}
          evilMe={evilMe}
          alive={alive}
          mode={activeMode}
          setMode={(m) => {
            setMode(m);
            setPicked([]);
          }}
          picked={picked}
          need={need}
          nameOf={nameOf}
          unclaimed={unclaimed.map((n) => n.stmt)}
          claimedRoleBefore={claimedRoleBefore}
          openBuilder={(role) => setBuilder({ role })}
          act={act}
          clearPicks={() => setPicked([])}
        />
      )}

      {builder && !ended && (
        <ClaimBuilder
          v={v}
          me={me}
          presetRole={builder.role}
          onClose={() => setBuilder(null)}
          onSubmit={(role, stmts) => {
            act({ type: "CLAIM", seat: me, role, stmts });
            setBuilder(null);
          }}
        />
      )}

      {ended && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      <div className="grid gap-2 lg:grid-cols-2">
        <Feed v={v} me={me} isSt={isSt} nameOf={nameOf} onAction={act} />
        <div className="flex flex-col gap-2">
          {!isSt && <Notebook v={v} me={me} />}
          <Testimony v={v} me={me} nameOf={nameOf} marks={marks} />
          <NominationLog v={v} />
        </div>
      </div>

      {showScript && (
        <Overlay title="📜 이번 판 역할표" onClose={() => setShowScript(false)} wide>
          <ScriptSheet players={playersN} comp={comp} />
        </Overlay>
      )}
    </div>
  );
}

// ───────────────────────── role card ─────────────────────────

function RoleCard({ v, me, role, nameOf }: { v: GameState; me: Seat; role: RoleId; nameOf: (s: Seat) => string }) {
  const [open, setOpen] = useState(true);
  const def = ROLES[role];
  const evil = teamOf(role) === "evil";
  const p = v.players[me];
  const team = evil ? playerSeats(v).filter((i) => i !== me && v.players[i].role && teamOf(v.players[i].role!) === "evil") : [];
  return (
    <div className={`rounded-2xl border p-2.5 ${evil ? "border-rose-400/40 bg-rose-950/60" : "border-amber-300/30 bg-amber-950/40"}`} data-testid="role-card">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 text-left">
        <span className="flex items-center gap-2">
          <span className="text-2xl">{def.emoji}</span>
          <span className="leading-tight">
            <b className="text-sm">
              나는 {def.name} {!p.alive && <span className="text-xs text-white/60">· 👻 {p.ghost ? "유령표 1장" : "유령표 사용함"}</span>}
            </b>
            <span className={`block text-[11px] ${evil ? "text-rose-200" : "text-amber-100/80"}`}>
              {KIND_EMOJI[def.kind]} {KIND_LABEL[def.kind]} · {evil ? "악" : "선"}
            </span>
          </span>
        </span>
        <span className="text-xs text-white/50">{open ? "접기" : "펼치기"}</span>
      </button>
      {open && (
        <div className="mt-1.5 space-y-1 text-xs text-white/85">
          <p>{def.text}</p>
          {evil && (
            <>
              <p className="text-rose-200">
                🗡️ 악 팀:{" "}
                {team.length === 0
                  ? "나 혼자"
                  : team.map((i) => (
                      <span key={i} className="mr-1.5 inline-flex items-center gap-0.5">
                        <Dot seat={i} /> {nameOf(i)} {roleLabel(v.players[i].role)}
                      </span>
                    ))}
              </p>
              <p className="text-rose-200">🎭 거짓 역할 후보 (이번 판에 없는 선한 역할): {v.bluffs.map(roleLabel).join(" · ")}</p>
              {def.kind === "demon" && v.phase === "night" && v.killCount > 1 && <p className="font-bold text-rose-300">오늘 밤은 {v.killCount}명을 죽일 수 있어요!</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── action panel ─────────────────────────

function ActionPanel({
  v,
  me,
  isSt,
  myRole,
  evilMe,
  alive,
  mode,
  setMode,
  picked,
  need,
  nameOf,
  unclaimed,
  claimedRoleBefore,
  openBuilder,
  act,
}: {
  v: GameState;
  me: Seat;
  isSt: boolean;
  myRole: RoleId | null;
  evilMe: boolean;
  alive: boolean;
  mode: PickKind | null;
  setMode: (m: PickKind | null) => void;
  picked: Seat[];
  need: number;
  nameOf: (s: Seat) => string;
  unclaimed: Statement[];
  claimedRoleBefore: boolean;
  openBuilder: (role: RoleId | null) => void;
  act: (a: EngineAction, cue?: "nightAction" | "voteYes" | "voteNo" | "ui") => void;
  clearPicks: () => void;
}) {
  const meP = v.players[me];
  const box = `${PANEL} flex flex-col gap-2`;
  const chips = picked.length > 0 && (
    <span className="flex flex-wrap items-center gap-1 text-xs">
      {picked.map((s) => (
        <span key={s} className="inline-flex items-center gap-0.5 rounded-full bg-white/10 px-1.5 py-0.5">
          <Dot seat={s} /> {nameOf(s)}
        </span>
      ))}
    </span>
  );
  if (isSt) return null;

  if (v.phase === "night") {
    const actingRole = myRole === "sleepwalker" ? meP.believed : myRole;
    if (mode === "night" && actingRole) {
      const def = ROLES[actingRole];
      const isDemon = def.kind === "demon";
      return (
        <div className={box} data-testid="night-action">
          <p className="text-sm">
            🌙 <b>{def.emoji} {def.name}</b> — {isDemon ? `죽일 사람 ${need}명` : def.night?.dead ? "역할을 볼 죽은 사람 1명" : `${need}명`}을 골라 주세요 <span className="text-white/50">(마을 그림에서 탭)</span>
          </p>
          {chips}
          <button type="button" disabled={picked.length !== need} onClick={() => act({ type: "NIGHT", seat: me, step: v.step, targets: picked }, "nightAction")} className={`${BTN} bg-indigo-500 text-white hover:bg-indigo-400`}>
            확인 ({picked.length}/{need})
          </button>
        </div>
      );
    }
    const chose = v.choices[me];
    return (
      <div className={box}>
        <p className="text-sm text-white/80">
          {!alive ? "👻 죽은 사람은 밤에 할 일이 없어요. 아침을 기다려요…" : chose ? `✅ ${chose.map(seatNo).join("·")} 선택 완료 — 새벽을 기다리는 중…` : evilMe && v.night === 1 ? "🗡️ 첫날 밤 — 악 팀과 거짓 역할 후보를 확인하고 낮 작전을 세워요." : "😴 오늘 밤엔 할 일이 없어요. 눈을 감고 새벽을 기다려요…"}
        </p>
      </div>
    );
  }
  if (v.phase === "stNight") return <div className={box}><p className="text-sm text-white/80">📜 진행자가 밤에 일어난 일을 정리하고 있어요…</p></div>;
  if (v.phase === "dawn") {
    const deaths = v.deaths.filter((d) => d.day === v.day && d.cause === "night");
    const fresh = v.notes.filter((n) => n.seat === me && n.stmt.night === v.night && n.when === "night");
    return (
      <div className={box}>
        <p className="text-sm">{deaths.length === 0 ? "🌅 지난밤엔 아무도 죽지 않았어요." : `🌅 지난밤 ${deaths.map((d) => `${seatNo(d.seat)} ${nameOf(d.seat)}`).join(", ")}이(가) 숨졌어요.`}</p>
        {fresh.length > 0 && (
          <div className="rounded-xl bg-cyan-500/10 p-2 text-xs text-cyan-50">
            📒 <b>새 정보</b>
            {fresh.map((n, i) => (
              <p key={i}>
                {roleLabel(n.src)}: {stmtText(n.stmt)}
              </p>
            ))}
          </div>
        )}
      </div>
    );
  }

  const daySkills = (v.phase === "day" || v.phase === "nominate") && alive && (
    <div className="flex flex-wrap gap-1.5">
      {!meP.usedHunt && (
        <button type="button" onClick={() => setMode(mode === "hunt" ? null : "hunt")} className={`rounded-lg border px-2 py-1 text-xs ${mode === "hunt" ? "border-amber-300 bg-amber-400/20" : "border-white/15"}`} title="사냥꾼만 효과가 있어요. 아니면 아무 일도 일어나지 않아요(누구나 시도 가능 — 한 판에 한 번).">
          🏹 화살 쏘기{myRole === "hunter" ? "" : " (주장)"}
        </button>
      )}
      {!meP.usedDrum && (
        <button type="button" onClick={() => setMode(mode === "drum" ? null : "drum")} className={`rounded-lg border px-2 py-1 text-xs ${mode === "drum" ? "border-amber-300 bg-amber-400/20" : "border-white/15"}`} title="고수만 북이 울려요. 아니면 북이 울리지 않아요(누구나 시도 가능 — 한 판에 한 번).">
          🥁 북 치기{myRole === "drummer" ? "" : " (주장)"}
        </button>
      )}
    </div>
  );
  const skillConfirm = (mode === "hunt" || mode === "drum") && (
    <div className="flex flex-col gap-1.5 rounded-xl border border-amber-300/30 bg-amber-500/10 p-2">
      <p className="text-xs">{mode === "hunt" ? "🏹 쏠 사람 1명을 고르세요 — 악이면 쓰러지고, 선이면 내가 쓰러져요. 모두가 결과를 봐요." : "🥁 세 명을 고르세요 — 진행자가 그중 악한 사람 수를 모두에게 알려요."}</p>
      {chips}
      <div className="flex gap-1.5">
        <button type="button" onClick={() => setMode(null)} className={`${BTN} flex-1 border border-white/15 text-white/70`}>
          취소
        </button>
        <button
          type="button"
          disabled={picked.length !== need}
          onClick={() => {
            if (mode === "hunt") act({ type: "HUNT", seat: me, target: picked[0] });
            else act({ type: "DRUM", seat: me, targets: picked });
            setMode(null);
          }}
          className={`${BTN} flex-1 bg-amber-500 text-slate-900`}
        >
          {mode === "hunt" ? "쏘기" : "북 치기"}
        </button>
      </div>
    </div>
  );
  const magpie = mode === "magpie" && (
    <div className="flex flex-col gap-1.5 rounded-xl border border-sky-300/40 bg-sky-500/10 p-2" data-testid="magpie-action">
      <p className="text-xs">🐦 당신은 밤에 죽은 까치예요. 한 명을 골라 그 사람이 악인지 알아보세요 (나만 봐요).</p>
      {chips}
      <button type="button" disabled={picked.length !== 1} onClick={() => act({ type: "MAGPIE", seat: me, target: picked[0] }, "ui")} className={`${BTN} bg-sky-500 text-slate-900`}>
        확인
      </button>
    </div>
  );
  const claimButtons = (
    <div className="flex flex-wrap gap-1.5">
      {!evilMe && myRole && (unclaimed.length > 0 || !claimedRoleBefore) && (
        <button type="button" onClick={() => act({ type: "CLAIM", seat: me, role: myRole === "sleepwalker" ? meP.believed : myRole, stmts: unclaimed }, "ui")} className={`${BTN} bg-amber-500 text-slate-900 hover:bg-amber-400`} data-testid="claim-truth">
          📢 내 정보 그대로 증언
        </button>
      )}
      <button type="button" onClick={() => openBuilder(evilMe ? (v.bluffs[0] ?? null) : myRole)} className={`${BTN} border border-amber-300/40 text-amber-100 hover:bg-amber-400/10`}>
        ✏️ 증언 직접 쓰기
      </button>
      {evilMe &&
        v.bluffs.map((r) => (
          <button key={r} type="button" onClick={() => openBuilder(r)} className="rounded-lg border border-rose-300/40 px-2 py-1 text-xs text-rose-100 hover:bg-rose-400/10" title="이 역할인 척 증언 쓰기">
            🎭 {ROLES[r].emoji} {ROLES[r].name}인 척
          </button>
        ))}
    </div>
  );

  if (v.phase === "day") {
    const aliveN = aliveCount(v);
    const readyN = playerSeats(v).filter((i) => v.players[i].alive && v.ready[i]).length;
    return (
      <div className={box} data-testid="day-action">
        {magpie}
        <p className="text-xs text-white/70">☀️ 자유롭게 이야기하고 증언을 남기세요. 모두 &apos;토론 마치기&apos;를 누르면 지명 시간이에요.</p>
        {claimButtons}
        {daySkills}
        {skillConfirm}
        {alive && (
          <button type="button" disabled={v.ready[me]} onClick={() => act({ type: "READY", seat: me, step: v.step }, "ui")} className={`${BTN} bg-indigo-500 text-white hover:bg-indigo-400`}>
            {v.ready[me] ? `✔️ 토론 마침 (${readyN}/${aliveN})` : `🗣 토론 마치기 (${readyN}/${aliveN})`}
          </button>
        )}
      </div>
    );
  }
  if (v.phase === "nominate") {
    const left = nomLimit(v, me) - v.nomsUsed[me];
    return (
      <div className={box} data-testid="nominate-action">
        {magpie}
        <p className="text-xs text-white/80">
          ⚖️ 처형할 사람을 지명하세요. 찬성 <b>{voteNeed(v)}표</b> 이상이면서 지금 처형대({v.block >= 0 ? `${seatNo(v.block)} ${v.topVotes}표` : "비어 있음"})보다 많으면 처형대에 올라요. 낮이 끝날 때 처형대 위 사람이 처형돼요.
        </p>
        {mode === "nominate" && (
          <>
            <p className="text-xs">
              🎯 지명할 사람을 탭하세요 · 남은 지명 {left}번 {chips}
            </p>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => act({ type: "PASS", seat: me, step: v.step }, "ui")} className={`${BTN} flex-1 border border-white/15 text-white/70`}>
                ⏭ 지명 안 함
              </button>
              <button type="button" disabled={picked.length !== 1} onClick={() => act({ type: "NOMINATE", seat: me, step: v.step, target: picked[0] })} className={`${BTN} flex-1 bg-rose-500 text-white hover:bg-rose-400`}>
                📣 지명
              </button>
            </div>
          </>
        )}
        {mode !== "nominate" && mode !== "hunt" && mode !== "drum" && mode !== "magpie" && (
          <p className="text-xs text-white/60">{!alive ? "👻 죽은 사람은 지명할 수 없지만 유령표로 투표할 수 있어요." : v.passed[me] ? "⏭ 지명을 넘겼어요. 다른 사람의 지명을 기다려요." : "오늘은 더 지명할 수 없어요."}</p>
        )}
        {claimButtons}
        {daySkills}
        {skillConfirm}
      </div>
    );
  }
  if (v.phase === "defense" && v.current) {
    return <DefensePanel v={v} me={me} nameOf={nameOf} act={act} />;
  }
  if (v.phase === "vote" && v.current) {
    const cur = v.current;
    const mine = cur.votes[me];
    const can = canVote(v, me);
    const ghost = !meP.alive;
    return (
      <div className={`${box} border-amber-300/40`} data-testid="vote-action">
        <p className="text-sm">
          🗳️ <Dot seat={cur.by} /> {nameOf(cur.by)}이(가) 지명한 <Dot seat={cur.target} /> <b>{nameOf(cur.target)}</b> 처형에 찬성하나요?
        </p>
        <p className="text-[11px] text-white/60">
          찬성 {voteNeed(v)}표 이상{v.topVotes > 0 ? `, 그리고 ${v.topVotes}표보다 많아야` : ""} 처형대에 올라요 · 모두 동시에 투표하고 끝나면 공개돼요
        </p>
        {mine !== undefined ? (
          <p className="text-sm font-bold">{mine ? "✋ 찬성했어요" : "✊ 반대했어요"} — 다른 사람을 기다리는 중…</p>
        ) : can ? (
          <>
            {ghost && <p className="text-[11px] text-amber-200">👻 유령표는 한 판에 한 번! 찬성하면 다시는 투표할 수 없어요.</p>}
            {meP.role === "servant" && <p className="text-[11px] text-amber-200">🧹 머슴: 주인({meP.master >= 0 ? seatNo(meP.master) : "?"})도 찬성해야 내 찬성표가 세요.</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => act({ type: "VOTE", seat: me, step: v.step, yes: false }, "voteNo")} className={`${BTN} flex-1 border border-white/20 bg-white/5 text-white`}>
                ✊ 반대
              </button>
              <button type="button" onClick={() => act({ type: "VOTE", seat: me, step: v.step, yes: true }, "voteYes")} className={`${BTN} flex-1 bg-rose-500 text-white hover:bg-rose-400`}>
                ✋ 찬성{ghost ? " (유령표)" : ""}
              </button>
            </div>
          </>
        ) : (
          <p className="text-xs text-white/60">👻 유령표를 이미 써서 투표할 수 없어요.</p>
        )}
      </div>
    );
  }
  if (v.phase === "execution") {
    const ex = v.lastExecution && v.lastExecution.day === v.day ? v.lastExecution : null;
    const team = ex ? v.deaths.find((d) => d.seat === ex.seat && d.cause === "execute")?.team : undefined;
    return (
      <div className={`${box} items-center text-center`} data-testid="execution">
        <p className="text-3xl">{ex ? "🪓" : "🌫️"}</p>
        <p className="text-sm font-bold">{ex ? `${seatNo(ex.seat)} ${nameOf(ex.seat)} — 찬성 ${ex.count}표로 처형되었습니다.` : "오늘은 아무도 처형되지 않았습니다."}</p>
        {team && <p className="text-xs">정체: {team === "good" ? "😇 선한 사람이었어요" : "😈 악한 자였어요"}</p>}
        <p className="text-[11px] text-white/50">게임이 계속된다는 건… 악령은 아직 살아 있다는 뜻이에요. 곧 밤이 옵니다.</p>
      </div>
    );
  }
  return null;
}

function DefensePanel({ v, me, nameOf, act }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; act: (a: EngineAction) => void }) {
  const [text, setText] = useState("");
  const cur = v.current!;
  if (cur.target !== me)
    return (
      <div className={`${PANEL} text-sm`}>
        🗣️ <Dot seat={cur.target} /> {nameOf(cur.target)}의 변론 시간이에요. 곧 투표가 시작돼요.
      </div>
    );
  return (
    <form
      className={`${PANEL} flex flex-col gap-2 border-amber-300/40`}
      onSubmit={(e) => {
        e.preventDefault();
        act({ type: "DEFEND", seat: me, step: v.step, text: filterProfanity(text.trim()).clean.slice(0, 100) });
      }}
      data-testid="defense-action"
    >
      <p className="text-sm">🗣️ 내가 지명됐어요! 한마디로 변론하세요.</p>
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={100} placeholder="예: 저는 정말 등불지기예요!" className="rounded-lg border border-white/15 bg-black/30 px-2 py-2 text-sm text-white placeholder:text-white/35" />
      <button type="submit" className={`${BTN} bg-amber-500 text-slate-900`}>
        변론 마치기
      </button>
    </form>
  );
}

// ───────────────────────── seat card ─────────────────────────

function SeatCard({ v, seat, me, name, mark, onMark, onClose }: { v: GameState; seat: Seat; me: Seat; name: string; mark?: string; onMark: (m: string) => void; onClose: () => void }) {
  const claims = v.claims.filter((c) => c.seat === seat);
  const p = v.players[seat];
  const role = claims.filter((c) => c.role).at(-1)?.role;
  return (
    <div className={`${PANEL} text-xs`}>
      <div className="mb-1 flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          <Dot seat={seat} /> <b>{seat === me ? `${name} (나)` : name}</b> {!p.alive && <span className="text-white/50">💀 {p.ghost ? "유령표 남음" : "유령표 사용"}</span>}
        </span>
        <button type="button" onClick={onClose} className="text-white/50 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <p className="text-white/70">주장한 역할: {role ? roleLabel(role) : "아직 없음"}</p>
      {claims.flatMap((c) => c.stmts.map((st, i) => <p key={`${c.id}-${i}`}>· {nightLabel(st.night, st.kind === "evil" ? "day" : "night")}: {stmtText(st)}</p>))}
      {seat !== me && (
        <div className="mt-1.5 flex gap-1">
          내 메모:
          {["✅", "❌", "🤔"].map((m) => (
            <button key={m} type="button" onClick={() => onMark(m)} className={`rounded-md border px-1.5 ${mark === m ? "border-amber-300 bg-amber-400/20" : "border-white/15"}`} aria-pressed={mark === m}>
              {m}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── feed ─────────────────────────

function Feed({ v, me, isSt, nameOf, onAction }: { v: GameState; me: Seat; isSt: boolean; nameOf: (s: Seat) => string; onAction: (a: EngineAction, cue?: "ui") => void }) {
  const [tab, setTab] = useState<"all" | "claim" | "whisper">("all");
  const [text, setText] = useState("");
  const [to, setTo] = useState<number>(-1);
  const listRef = useRef<HTMLDivElement>(null);
  const items = v.feed.filter((f) => (tab === "all" ? true : tab === "claim" ? f.kind === "claim" : f.kind === "whisper"));
  const lastId = items[items.length - 1]?.id ?? 0;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId]);
  const quiet = v.phase === "night" || v.phase === "stNight";
  const daytime = v.phase === "day" || v.phase === "nominate" || v.phase === "defense" || v.phase === "vote";
  const canWhisper = !isSt && daytime && v.whispers[me] < MAX_WHISPERS_PER_DAY;
  const send = () => {
    const raw = text.trim();
    if (!raw) return;
    const clean = filterProfanity(raw).clean.slice(0, 100);
    if (isSt) onAction({ type: "ST_SAY", seat: me, text: clean });
    else if (to >= 0 && canWhisper) onAction({ type: "WHISPER", seat: me, to, text: clean });
    else onAction({ type: "CHAT", seat: me, text: clean });
    setText("");
  };
  return (
    <div className={`${PANEL} flex flex-col`} data-testid="village-feed">
      <div className={H}>
        <span>🏘 마을 광장</span>
        <span className="flex gap-1">
          {(["all", "claim", "whisper"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} className={`rounded-full px-2 py-0.5 text-[10px] ${tab === t ? "bg-white/20" : "bg-white/5 text-white/60"}`}>
              {t === "all" ? "전체" : t === "claim" ? "증언" : "귓속말"}
            </button>
          ))}
        </span>
      </div>
      <div ref={listRef} className="flex h-64 flex-col gap-1 overflow-y-auto pr-1 text-xs sm:h-80" aria-live="polite">
        {items.length === 0 && <p className="text-white/40">아직 조용해요.</p>}
        {items.map((f) => (
          <FeedLine key={f.id} f={f} v={v} me={me} nameOf={nameOf} />
        ))}
      </div>
      <form
        className="mt-1.5 flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {!isSt && (
          <select value={to} onChange={(e) => setTo(Number(e.target.value))} className="w-[5.5rem] shrink-0 rounded-lg border border-white/15 bg-slate-900 px-1 text-[11px] text-white" aria-label="받는 사람">
            <option value={-1}>📢 모두</option>
            {playerSeats(v)
              .filter((i) => i !== me)
              .map((i) => (
                <option key={i} value={i} disabled={!canWhisper}>
                  🤫 {i + 1}번
                </option>
              ))}
          </select>
        )}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={100}
          disabled={quiet && !isSt}
          placeholder={quiet && !isSt ? "밤에는 모두 조용히…" : isSt ? "📜 진행자 공지" : to >= 0 ? `🤫 ${to + 1}번에게만 (모두에겐 귓속말 사실만 보여요)` : "모두에게 말하기"}
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-xs text-white placeholder:text-white/35 disabled:opacity-50"
        />
        <button type="submit" disabled={(quiet && !isSt) || !text.trim()} className="rounded-lg bg-indigo-500 px-3 text-xs font-bold text-white disabled:opacity-40">
          보내기
        </button>
      </form>
      {!isSt && daytime && <p className="mt-0.5 text-[10px] text-white/40">🤫 오늘 귓속말 {MAX_WHISPERS_PER_DAY - v.whispers[me]}번 남음 · 누가 누구에게 귓속말했는지는 모두가 봐요</p>}
    </div>
  );
}

function FeedLine({ f, v, me, nameOf }: { f: FeedItem; v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  const who = (s: Seat) => (
    <span className="inline-flex items-center gap-0.5 font-bold">
      <Dot seat={s} />
      {s === me ? "나" : nameOf(s)}
    </span>
  );
  switch (f.kind) {
    case "system":
      return <p className="rounded-md bg-white/5 px-1.5 py-1 text-center text-[11px] text-indigo-100/90">{f.text}</p>;
    case "death":
      return <p className="rounded-md bg-rose-500/15 px-1.5 py-1 text-center text-[11px] font-semibold text-rose-100">{f.text}</p>;
    case "st":
      return (
        <p className="rounded-md border border-amber-300/30 bg-amber-500/10 px-1.5 py-1 text-amber-100">
          📜 <b>진행자</b>: {f.text}
        </p>
      );
    case "chat":
      return (
        <p className={v.players[f.seat]?.alive === false ? "text-white/55" : ""}>
          {who(f.seat)} {v.players[f.seat]?.alive === false && "👻"} {f.text}
        </p>
      );
    case "whisper":
      return f.text ? (
        <p className="rounded-md bg-fuchsia-500/15 px-1.5 py-0.5 text-fuchsia-100">
          🤫 {who(f.seat)} → {who(f.to)}: {f.text}
        </p>
      ) : (
        <p className="text-[11px] text-fuchsia-200/70">
          🤫 {seatNo(f.seat)}이(가) {seatNo(f.to)}에게 귓속말을 했어요
        </p>
      );
    case "defense":
      return (
        <p className="text-amber-100">
          🗣️ {who(f.seat)} 변론: {f.text}
        </p>
      );
    case "accuse":
      return (
        <p className="text-rose-100">
          📣 {who(f.seat)} → {who(f.to)} 지명{f.text ? `: ${f.text}` : ""}
        </p>
      );
    case "claim": {
      const c = v.claims.find((x) => x.id === f.claimId);
      return (
        <div className="rounded-md border border-amber-300/20 bg-amber-500/5 px-1.5 py-1">
          <p>
            📢 {who(f.seat)} 증언{c?.role ? ` — ${roleLabel(c.role)}` : ""}
            {f.text ? <span className="text-white/80"> “{f.text}”</span> : null}
          </p>
          {c?.stmts.map((st, i) => (
            <p key={i} className="pl-5 text-[11px] text-amber-50/90">
              · {nightLabel(st.night, st.kind === "evil" ? "day" : "night")}: {stmtText(st)}
            </p>
          ))}
        </div>
      );
    }
  }
}

// ───────────────────────── notebook / testimony / nominations ─────────────────────────

function Notebook({ v, me }: { v: GameState; me: Seat }) {
  const notes = v.notes.filter((n) => n.seat === me);
  return (
    <div className={PANEL} data-testid="notebook">
      <div className={H}>
        <span>📒 내 수첩 (나만 봐요)</span>
      </div>
      {notes.length === 0 ? (
        <p className="text-xs text-white/45">아직 받은 정보가 없어요.</p>
      ) : (
        <ul className="space-y-0.5 text-xs">
          {notes.map((n, i) => (
            <li key={i}>
              <b className="text-white/50">{nightLabel(n.stmt.night, n.when)}</b> {ROLES[n.src].emoji} {stmtText(n.stmt)}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[10px] text-white/40">중독되었거나 몽유병자라면 이 정보가 틀릴 수 있어요. 진행자는 알려 주지 않아요.</p>
    </div>
  );
}

function Testimony({ v, me, nameOf, marks }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; marks: Record<number, string> }) {
  const [open, setOpen] = useState(true);
  return (
    <div className={PANEL} data-testid="testimony-board">
      <button type="button" className={`${H} w-full`} onClick={() => setOpen((o) => !o)}>
        <span>📋 증언판</span>
        <span className="text-[10px] text-white/50">{open ? "접기" : "펼치기"}</span>
      </button>
      {open && (
        <ul className="space-y-1 text-xs">
          {playerSeats(v).map((seat) => {
            const cs = v.claims.filter((c) => c.seat === seat);
            const roles = [...new Set(cs.map((c) => c.role).filter((r): r is RoleId => !!r))];
            const p = v.players[seat];
            return (
              <li key={seat} className={`rounded-lg px-1.5 py-1 ${p.alive ? "bg-white/5" : "bg-white/[0.02] text-white/55"}`}>
                <span className="flex flex-wrap items-center gap-1">
                  <Dot seat={seat} /> <b>{seat === me ? "나" : nameOf(seat)}</b>
                  {!p.alive && "💀"}
                  {marks[seat] && <span>{marks[seat]}</span>}
                  <span className="text-amber-200">{roles.length === 0 ? <span className="text-white/35">증언 없음</span> : roles.map(roleLabel).join(" → ")}</span>
                  {roles.length > 1 && <span className="rounded bg-rose-500/30 px-1 text-[10px]">주장 바꿈</span>}
                </span>
                {cs.flatMap((c) => c.stmts).map((st, i) => (
                  <p key={i} className="pl-6 text-[11px] text-white/80">
                    · {nightLabel(st.night, st.kind === "evil" ? "day" : "night")}: {stmtText(st)}
                  </p>
                ))}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function NominationLog({ v }: { v: GameState }) {
  const days = [...new Set(v.nominations.map((n) => n.day))].sort((a, b) => b - a);
  const deaths = v.deaths;
  if (days.length === 0 && deaths.length === 0) return null;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>⚖️ 지명·사망 기록</span>
      </div>
      <ul className="space-y-0.5 text-[11px] text-white/80">
        {deaths.map((d, i) => (
          <li key={`d${i}`}>
            {d.cause === "night" ? "🌙" : d.cause === "execute" ? "🪓" : "🏹"} {d.day}일째 {seatNo(d.seat)} {d.cause === "night" ? "밤에 사망" : d.cause === "execute" ? "처형" : d.cause === "hunter" ? "화살에 쓰러짐" : "화살이 되돌아와 쓰러짐"}
            {d.team && ` (${d.team === "good" ? "선" : "악"})`}
          </li>
        ))}
        {days.flatMap((day) =>
          v.nominations
            .filter((n) => n.day === day)
            .map((n, i) => (
              <li key={`${day}-${i}`}>
                {day}일째 {seatNo(n.by)}→{seatNo(n.target)} 찬성 {n.count}/{n.need} {n.result === "block" ? "🪓 처형대" : n.result === "tie" ? "⚖️ 동점" : "부결"}
                {n.yes.length > 0 && <span className="text-white/50"> ({n.yes.map((s) => s + 1).join(",")})</span>}
              </li>
            )),
        )}
      </ul>
    </div>
  );
}

// ───────────────────────── script sheet ─────────────────────────

export function ScriptSheet({ players, comp }: { players: number; comp?: { villager: number; troubled: number; minion: number; demon: number } }) {
  const groups: [RoleKind, RoleId[]][] = [
    ["villager", VILLAGERS],
    ["troubled", TROUBLED],
    ["minion", MINIONS],
    ["demon", DEMONS],
  ];
  return (
    <div className="flex flex-col gap-3 text-sm text-white/85 light:text-slate-700">
      {comp && (
        <p className="rounded-lg bg-white/5 px-2 py-1.5 text-xs light:bg-slate-100">
          {players}명 구성: 🏠 마을 사람 {comp.villager} · 🌀 곤란한 사람 {comp.troubled} · 🗡️ 앞잡이 {comp.minion} · 🌑 악령 {comp.demon} (역할은 아래 목록에서 무작위로 뽑혀요)
        </p>
      )}
      {groups.map(([kind, roles]) => (
        <section key={kind}>
          <h3 className={`mb-1 text-xs font-bold ${kind === "minion" || kind === "demon" ? "text-rose-300 light:text-rose-700" : "text-amber-200 light:text-amber-700"}`}>
            {KIND_EMOJI[kind]} {KIND_LABEL[kind]} {kind === "minion" || kind === "demon" ? "(악)" : "(선)"}
          </h3>
          <ul className="grid gap-1 sm:grid-cols-2">
            {roles.map((r) => (
              <li key={r} className="rounded-lg bg-white/5 px-2 py-1 text-xs light:bg-slate-50">
                <b>
                  {ROLES[r].emoji} {ROLES[r].name}
                </b>{" "}
                — {ROLES[r].text}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ───────────────────────── final ─────────────────────────

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const myTeam = me >= 0 && v.players[me]?.role ? teamOf(v.players[me].role!) : null;
  const won = myTeam !== null && myTeam === v.winner;
  const reason = v.endReason === "demonDead" ? "악령이 쓰러졌어요" : v.endReason === "chief" ? "3명 남은 날 처형 없이 낮이 끝났어요 (촌장)" : "살아 있는 사람이 2명이 되었어요";
  return (
    <div className={`${PANEL} flex flex-col gap-2`} data-testid="final-panel">
      <div className="text-center">
        <p className="text-4xl">{v.winner === "good" ? "🌅" : "🌑"}</p>
        <p className="text-lg font-black">{v.winner === "good" ? "마을(선)의 승리!" : "악의 승리!"}</p>
        <p className="text-xs text-white/70">{reason}</p>
        {me !== v.stSeat && myTeam && <p className={`mt-1 text-sm font-bold ${won ? "text-amber-200" : "text-white/70"}`}>{won ? "🎉 내 편이 이겼어요!" : "😢 내 편이 졌어요"}</p>}
        {v.succession && <p className="mt-1 text-xs text-rose-200">🦊 {seatNo(v.succession.seat)} 둔갑여우가 {v.succession.day}일째에 새 악령이 되었었어요.</p>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] text-left text-xs">
          <thead className="text-white/50">
            <tr>
              <th className="py-1">자리</th>
              <th>역할</th>
              <th>상태</th>
              <th>밤 정보 (진위)</th>
            </tr>
          </thead>
          <tbody>
            {playerSeats(v).map((seat) => {
              const p = v.players[seat];
              const evil = p.role ? teamOf(p.role) === "evil" : false;
              const notes = v.notes.filter((n) => n.seat === seat && n.src !== "spy");
              return (
                <tr key={seat} className="border-t border-white/10 align-top">
                  <td className="py-1">
                    <span className="flex items-center gap-1">
                      <Dot seat={seat} /> {seat === me ? "나" : nameOf(seat)}
                    </span>
                  </td>
                  <td className={evil ? "text-rose-300" : "text-amber-100"}>
                    {roleLabel(p.role)}
                    {p.believed && p.believed !== p.role && <span className="block text-[10px] text-white/50">(자신은 {roleLabel(p.believed)}인 줄 앎)</span>}
                  </td>
                  <td>{p.alive ? "생존" : "💀"}</td>
                  <td className="text-[11px]">
                    {notes.length === 0
                      ? "-"
                      : notes.map((n, i) => (
                          <p key={i}>
                            {nightLabel(n.stmt.night, n.when)} {stmtText(n.stmt)} <span className="opacity-80">{n.verdict ? VERDICT_LABEL[n.verdict] : ""}</span>
                          </p>
                        ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button onClick={onGameEnd} className="w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-slate-900 hover:bg-amber-300">
        결과 확인
      </button>
    </div>
  );
}
