"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  clueProblem,
  COLS,
  computeRankings,
  goodFor,
  guessersOf,
  isMaster,
  MAX_NUMBER,
  remaining,
  seatsOf,
  TEAM_ICON,
  TEAM_KIND,
  TEAM_NAME,
  teamOf,
  votesNeeded,
  type Card,
  type ClueRecord,
  type EngineAction,
  type GameState,
  type Kind,
  type Seat,
  type Team,
} from "./engine";
import { suggestClues } from "./bot";
import { clueKnowledge, normalizeClue } from "./words";
import { cipherIntensity, cipherSoundCuesFor, getCipherWordsSound } from "./cipherWordsSound";

export interface CipherWordsBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  /** seats a bot plays (lobby bots + taken-over seats) */
  botSeats: ReadonlySet<Seat>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors (+2) with a number, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB", "#9AD0F5", "#F4A3A8"];

const TEAM_STYLE: Record<Team, { text: string; chip: string; ring: string }> = {
  0: { text: "text-amber-300", chip: "bg-amber-400/20 text-amber-100 border-amber-300/50", ring: "ring-amber-300" },
  1: { text: "text-indigo-300", chip: "bg-indigo-400/20 text-indigo-100 border-indigo-300/50", ring: "ring-indigo-300" },
};

/** Card faces: color + icon, never color alone. */
const KIND_FACE: Record<Exclude<Kind, "hidden">, { icon: string; label: string; open: string; hint: string }> = {
  sun: { icon: "☀️", label: "해 팀 요원", open: "bg-amber-400 text-amber-950 border-amber-200", hint: "border-amber-400/80 bg-amber-400/15" },
  moon: { icon: "🌙", label: "달 팀 요원", open: "bg-indigo-500 text-white border-indigo-200", hint: "border-indigo-400/80 bg-indigo-400/15" },
  vault: { icon: "🗝️", label: "열쇠", open: "bg-emerald-500 text-emerald-950 border-emerald-200", hint: "border-emerald-400/80 bg-emerald-400/15" },
  bomb: { icon: "💣", label: "폭탄", open: "bg-rose-950 text-rose-100 border-rose-400", hint: "border-rose-500 bg-rose-500/20" },
  civ: { icon: "👤", label: "시민", open: "bg-stone-300 text-stone-800 border-stone-100", hint: "border-white/15 bg-white/[0.04]" },
};

const PANEL = "rounded-2xl border border-white/10 bg-[#171a2b]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-indigo-100/85";

function SeatDot({ seat, small }: { seat: Seat; small?: boolean }) {
  return (
    <b
      className={`inline-flex shrink-0 items-center justify-center rounded-full text-slate-900 ${small ? "h-4 w-4 text-[9px]" : "h-5 w-5 text-[11px]"}`}
      style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }}
      aria-hidden
    >
      {seat + 1}
    </b>
  );
}

function TeamTag({ team }: { team: Team }) {
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-px text-[11px] font-bold ${TEAM_STYLE[team].chip}`}>
      {TEAM_ICON[team]} {TEAM_NAME[team]}
    </span>
  );
}

const wordSize = (w: string) => (w.length >= 6 ? "text-[10px] sm:text-xs" : w.length >= 5 ? "text-[11px] sm:text-sm" : w.length >= 4 ? "text-xs sm:text-sm" : "text-sm sm:text-base");

export default function CipherWordsBoard({ state: v, viewerSeat: me, names, botSeats, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: CipherWordsBoardProps) {
  const sound = getCipherWordsSound;
  useSoundCues(v, sound, cipherSoundCuesFor(me));
  useSuiteBgm(sound, v.phase !== "ended", cipherIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const myTeam = teamOf(me);
  const iAmMaster = isMaster(v, me);
  const active = v.phase !== "ended" && v.team === myTeam;
  const myTurnToClue = v.phase === "clue" && v.masters[v.team] === me;
  const myTurnToGuess = v.phase === "guess" && active && !iAmMaster;
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;

  const tickRef = useRef(-1);
  useEffect(() => {
    if (!(myTurnToClue || myTurnToGuess) || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurnToClue, myTurnToGuess, secLeft, sound]);

  const [preview, setPreview] = useState<{ stage: number; targets: number[] } | null>(null);
  const previewTargets = preview && preview.stage === v.stage ? preview.targets : [];

  const vote = (target: number | null) => {
    if (!myTurnToGuess) return;
    onAction({ type: "VOTE", seat: me, stage: v.stage, target: v.votes[me] === target ? null : target });
  };

  const flashCards = useMemo(() => {
    const ev = v.last;
    if (!ev || ev.type !== "reveal") return new Set<number>();
    return new Set([ev.card, ...ev.gifted]);
  }, [v.last]);

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#232a4a] via-[#14172a] to-[#0b0c16] p-2 text-white sm:p-3">
      <style>{`@keyframes cw-flip{0%{transform:rotateY(90deg) scale(.9);opacity:.3}100%{transform:rotateY(0) scale(1);opacity:1}}@keyframes cw-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}`}</style>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🕵️</span>
          암호 단어 작전
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">{v.turn}턴</span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase !== "ended" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && (myTurnToClue || myTurnToGuess) ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="🕵️" label="Cipher Room" preview="own" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      <ScoreBar v={v} />

      {v.phase !== "ended" && <StatusBanner v={v} me={me} nameOf={nameOf} myTurnToClue={myTurnToClue} myTurnToGuess={myTurnToGuess} />}

      {myTurnToClue && <ClueForm key={v.stage} v={v} me={me} botSeats={botSeats} onPreview={(targets) => setPreview({ stage: v.stage, targets })} onSend={(word, number) => onAction({ type: "CLUE", seat: me, stage: v.stage, word, number })} />}

      {v.phase === "ended" && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      <div className="grid gap-1 sm:gap-1.5" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }} role="grid" aria-label="단어판">
        {v.cards.map((c, i) => (
          <WordCard
            key={i}
            card={c}
            idx={i}
            v={v}
            showKey={iAmMaster || v.phase === "ended"}
            voters={v.phase === "guess" ? guessersOf(v, v.team).filter((g) => v.votes[g] === i) : []}
            mine={v.votes[me] === i}
            canVote={myTurnToGuess && !c.revealed}
            flash={flashCards.has(i) ? (v.last?.seq ?? 0) : 0}
            previewed={previewTargets.includes(i)}
            onVote={() => vote(i)}
          />
        ))}
      </div>

      {v.phase === "guess" && <GuessBar v={v} me={me} myTurnToGuess={myTurnToGuess} nameOf={nameOf} onStop={() => vote(-1)} />}

      {v.turn === 1 && v.phase !== "ended" && <CoachCard iAmMaster={iAmMaster} />}

      <TeamsPanel v={v} me={me} nameOf={nameOf} botSeats={botSeats} />
      <ClueLog v={v} nameOf={nameOf} />
    </div>
  );
}

function ScoreBar({ v }: { v: GameState }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {([0, 1] as Team[]).map((t) => {
        const left = remaining(v, t);
        const total = v.agents[t];
        const on = v.phase !== "ended" && v.team === t;
        return (
          <div key={t} className={`rounded-xl border px-2 py-1.5 ${on ? `${TEAM_STYLE[t].chip} ring-2 ${TEAM_STYLE[t].ring}` : "border-white/10 bg-black/20"}`}>
            <div className="flex items-center justify-between text-xs font-bold">
              <span>
                {TEAM_ICON[t]} {TEAM_NAME[t]}
                {v.starter === t && <span className="ml-1 text-[10px] font-normal text-white/60">선공</span>}
              </span>
              <span className="tabular-nums">남은 요원 {left}</span>
            </div>
            <div className="mt-1 flex gap-0.5" aria-label={`${TEAM_NAME[t]} ${total - left}/${total} 찾음`}>
              {Array.from({ length: total }, (_, i) => (
                <span key={i} className={`h-1.5 flex-1 rounded-full ${i < total - left ? (t === 0 ? "bg-amber-300" : "bg-indigo-300") : "bg-white/15"}`} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function StatusBanner({ v, me, nameOf, myTurnToClue, myTurnToGuess }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; myTurnToClue: boolean; myTurnToGuess: boolean }) {
  const master = v.masters[v.team];
  if (v.phase === "clue") {
    return (
      <div className={`${PANEL} text-center text-sm`} style={{ animation: "cw-in .25s ease-out" }}>
        <TeamTag team={v.team} />{" "}
        {myTurnToClue ? <b>내가 암호관 — 우리 요원을 가리킬 힌트를 보내세요</b> : <span className="text-white/80">🕵️ 암호관 {nameOf(master)}{master === me ? "(나)" : ""}이(가) 힌트를 고르는 중…</span>}
      </div>
    );
  }
  const clue = v.clue!;
  const need = votesNeeded(v, v.team);
  return (
    <div className={`${PANEL} flex flex-col items-center gap-1 text-center`} style={{ animation: "cw-in .25s ease-out" }}>
      <div className="flex items-center gap-1.5 text-[11px] text-white/70">
        <TeamTag team={v.team} /> 🕵️ {nameOf(clue.seat)}의 힌트{clue.auto && " (시간 초과 자동)"}
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-black tracking-wide">“{clue.word}”</span>
        <span className="rounded-lg bg-white/15 px-2 py-0.5 text-xl font-black tabular-nums">{clue.number}</span>
      </div>
      <div className="text-xs text-white/75">
        {myTurnToGuess ? (
          <>
            단어를 눌러 투표 — 같은 단어에 <b>{need}표</b>면 열려요 · 남은 기회 <b>{v.guessesLeft}</b>
          </>
        ) : (
          <>
            {TEAM_NAME[v.team]} 요원들이 고르는 중 · 남은 기회 {v.guessesLeft}
          </>
        )}
      </div>
    </div>
  );
}

function WordCard({
  card,
  idx,
  v,
  showKey,
  voters,
  mine,
  canVote,
  flash,
  previewed,
  onVote,
}: {
  card: Card;
  idx: number;
  v: GameState;
  showKey: boolean;
  voters: Seat[];
  mine: boolean;
  canVote: boolean;
  flash: number;
  previewed: boolean;
  onVote: () => void;
}) {
  const known = card.kind !== "hidden" ? KIND_FACE[card.kind] : null;
  let cls = "border-white/15 bg-[#f3ead7] text-slate-900";
  if (card.revealed && known) cls = known.open;
  else if (showKey && known) cls = `${known.hint} text-white`;
  const label = `${card.word}${card.revealed && known ? ` — ${known.label}` : showKey && known ? ` (정체: ${known.label})` : ""}${voters.length ? ` · ${voters.length}표` : ""}`;
  return (
    <button
      type="button"
      key={flash ? `f${flash}` : "n"}
      onClick={canVote ? onVote : undefined}
      disabled={!canVote}
      aria-label={label}
      aria-pressed={mine}
      className={`relative flex min-h-[3.1rem] flex-col items-center justify-center rounded-lg border-2 px-0.5 py-1 font-bold leading-tight break-keep transition sm:min-h-[3.8rem] ${cls} ${
        canVote ? "cursor-pointer hover:-translate-y-0.5 hover:shadow-lg" : "cursor-default"
      } ${mine ? "ring-2 ring-white ring-offset-1 ring-offset-black" : ""} ${previewed ? "outline outline-2 outline-offset-1 outline-yellow-300" : ""} ${card.revealed ? "opacity-95" : ""}`}
      style={flash ? { animation: "cw-flip .45s ease-out" } : undefined}
      data-idx={idx}
    >
      {(card.revealed || showKey) && known && <span className={`absolute left-0.5 top-0 text-[10px] sm:text-xs ${card.revealed ? "" : "opacity-90"}`}>{known.icon}</span>}
      {card.revealed && card.by === -1 && <span className="absolute right-0.5 top-0 text-[9px]" title="💣 선물">🎁</span>}
      <span className={`${wordSize(card.word)} ${card.revealed ? "" : ""}`}>{card.word}</span>
      {card.revealed && card.by >= 0 && v.phase !== "ended" && <span className="text-[9px] font-normal opacity-70">{TEAM_ICON[card.by as Team]} 열음</span>}
      {voters.length > 0 && (
        <span className="absolute -bottom-1.5 left-1/2 flex -translate-x-1/2 gap-px">
          {voters.map((s) => (
            <SeatDot key={s} seat={s} small />
          ))}
        </span>
      )}
    </button>
  );
}

function ClueForm({ v, me, botSeats, onPreview, onSend }: { v: GameState; me: Seat; botSeats: ReadonlySet<Seat>; onPreview: (targets: number[]) => void; onSend: (word: string, n: number) => void }) {
  const [word, setWord] = useState("");
  const [num, setNum] = useState(2);
  const problem = word ? clueProblem(v, word) : null;
  const team = teamOf(me);
  const botMates = guessersOf(v, team).filter((g) => botSeats.has(g)).length;
  const knowledge = word && !problem ? clueKnowledge(word) : null;
  const sug = useMemo(() => suggestClues(v), [v]);
  const ownLeft = remaining(v, team);
  const send = () => {
    if (!word || problem) return;
    onSend(normalizeClue(word), num);
  };
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>
        <span>🕵️ 힌트 보내기 — 우리 남은 요원 {ownLeft}</span>
        <span className="text-[10px] font-normal text-white/55">테두리 색 = 정답 지도 (나만 보여요)</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          value={word}
          onChange={(e) => setWord(e.target.value.slice(0, 12))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="한 단어 (예: 바다)"
          aria-label="힌트 단어"
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-base font-bold text-white placeholder:text-white/35 focus:border-amber-300 focus:outline-none"
        />
        <div className="flex items-center gap-1" role="group" aria-label="숫자">
          <button type="button" onClick={() => setNum((n) => Math.max(1, n - 1))} className="h-9 w-9 rounded-full border border-white/20 text-lg font-bold" aria-label="숫자 줄이기">
            −
          </button>
          <span className="w-7 text-center text-xl font-black tabular-nums">{num}</span>
          <button type="button" onClick={() => setNum((n) => Math.min(MAX_NUMBER, n + 1))} className="h-9 w-9 rounded-full border border-white/20 text-lg font-bold" aria-label="숫자 늘리기">
            +
          </button>
        </div>
        <button type="button" onClick={send} disabled={!word || !!problem} className="rounded-xl bg-amber-400 px-4 py-2 text-sm font-black text-slate-950 disabled:opacity-40">
          보내기
        </button>
      </div>
      {problem && <p className="mt-1 text-xs text-rose-300">⚠️ {problem}</p>}
      {knowledge && botMates > 0 && (
        <p className={`mt-1 text-[11px] ${knowledge === "unknown" ? "text-amber-200" : "text-emerald-300"}`}>
          {knowledge === "theme" ? "🤖 봇 팀원이 잘 아는 주제예요" : knowledge === "word" ? "🤖 봇 팀원이 아는 단어예요 — 같은 주제로 묶인 단어를 찾아요" : "🤖 봇 팀원은 이 힌트를 몰라요 — 글자가 겹치는 단어만 찾아요"}
        </p>
      )}
      {sug.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-white/55">💡 추천</span>
          {sug.map((s) => (
            <button
              key={s.word}
              type="button"
              onClick={() => {
                setWord(s.word);
                setNum(s.number);
                onPreview(s.targets);
              }}
              className="rounded-full border border-yellow-300/40 bg-yellow-300/10 px-2 py-0.5 text-[11px] font-semibold text-yellow-100"
            >
              {s.word} {s.number}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function GuessBar({ v, me, myTurnToGuess, nameOf, onStop }: { v: GameState; me: Seat; myTurnToGuess: boolean; nameOf: (s: Seat) => string; onStop: () => void }) {
  const g = guessersOf(v, v.team);
  const stopVotes = g.filter((s) => v.votes[s] === -1);
  const need = votesNeeded(v, v.team);
  const voted = g.filter((s) => v.votes[s] !== null);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/25 px-2 py-1.5 text-xs">
      <span className="flex flex-wrap items-center gap-1 text-white/70">
        투표 {voted.length}/{g.length}
        {voted.map((s) => (
          <span key={s} className="inline-flex items-center gap-0.5">
            <SeatDot seat={s} small />
            <span className="text-[10px]">{v.votes[s] === -1 ? "✋" : v.cards[v.votes[s]!]?.word}</span>
          </span>
        ))}
        {g.length > 1 && voted.length === 0 && <span className="text-white/45">· {g.map(nameOf).join(", ")}</span>}
      </span>
      {myTurnToGuess && (
        <button
          type="button"
          onClick={onStop}
          aria-pressed={v.votes[me] === -1}
          className={`rounded-full border px-3 py-1 font-bold ${v.votes[me] === -1 ? "border-white bg-white text-slate-900" : "border-white/25 text-white/85"}`}
        >
          ✋ 그만 {stopVotes.length}/{need}
        </button>
      )}
    </div>
  );
}

function CoachCard({ iAmMaster }: { iAmMaster: boolean }) {
  return (
    <div className="rounded-xl border border-indigo-300/25 bg-indigo-400/10 px-2.5 py-2 text-[11px] leading-relaxed text-indigo-50/90">
      {iAmMaster ? (
        <>🕵️ 당신은 <b>암호관</b>이에요. 테두리 색이 정답 지도 — 우리 팀 요원 여러 개를 한 단어로 묶어 힌트를 주세요. 💣(빨강 테두리)과 상대 요원이 떠오르는 단어는 피하세요. 게임 중엔 채팅이 막혀요.</>
      ) : (
        <>🔎 당신은 <b>요원</b>이에요. 암호관의 힌트와 숫자를 보고 우리 팀 단어를 눌러 투표하세요. 시민·상대 요원을 열면 차례가 끝나고, 💣을 열면 상대에게 요원 2명을 선물해요.</>
      )}
    </div>
  );
}

function TeamsPanel({ v, me, nameOf, botSeats }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; botSeats: ReadonlySet<Seat> }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {([0, 1] as Team[]).map((t) => (
        <div key={t} className={`${PANEL} p-2`}>
          <div className={`mb-1 text-xs font-bold ${TEAM_STYLE[t].text}`}>
            {TEAM_ICON[t]} {TEAM_NAME[t]}
          </div>
          <ul className="flex flex-col gap-0.5 text-[11px]">
            {seatsOf(v, t).map((s) => (
              <li key={s} className={`flex items-center gap-1 ${s === me ? "font-bold text-white" : "text-white/75"}`}>
                <SeatDot seat={s} small />
                <span className="truncate"><SeatName>{nameOf(s)}</SeatName></span>
                {isMaster(v, s) && <span title="암호관">🕵️</span>}
                {botSeats.has(s) && <span title="봇">🤖</span>}
                {s === me && <span className="text-[10px] text-white/50">나</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function resultIcon(v: GameState, rec: ClueRecord, idx: number): string {
  const k = v.cards[idx].kind;
  if (k === "hidden") return "?";
  if (k === "bomb") return "💣";
  if (k === "vault") return "🗝️";
  if (k === "civ") return "👤";
  return k === TEAM_KIND[rec.team] ? "✅" : TEAM_ICON[k === "sun" ? 0 : 1];
}

function ClueLog({ v, nameOf }: { v: GameState; nameOf: (s: Seat) => string }) {
  if (!v.clues.length) return null;
  return (
    <div className={PANEL}>
      <div className={H}>📜 힌트 기록</div>
      <ul className="flex max-h-52 flex-col gap-1 overflow-y-auto text-[11px]">
        {[...v.clues].reverse().map((rec) => {
          const own = rec.reveals.filter((i) => goodFor(v.cards[i].kind, rec.team)).length;
          return (
            <li key={`${rec.turn}-${rec.word}`} className="flex flex-wrap items-center gap-1 rounded-lg bg-black/20 px-1.5 py-1">
              <span className={`font-bold ${TEAM_STYLE[rec.team].text}`}>{TEAM_ICON[rec.team]}</span>
              <span className="text-white/60">{nameOf(rec.seat)}</span>
              <b>
                “{rec.word}” {rec.number}
              </b>
              {rec.auto && <span className="text-white/45">(자동)</span>}
              <span className="text-white/40">→</span>
              {rec.reveals.length === 0 ? (
                <span className="text-white/45">{v.clue?.turn === rec.turn ? "고르는 중…" : "그만"}</span>
              ) : (
                rec.reveals.map((i) => (
                  <span key={i} className="rounded bg-white/10 px-1">
                    {resultIcon(v, rec, i)} {v.cards[i].word}
                  </span>
                ))
              )}
              {v.clue?.turn !== rec.turn && rec.reveals.length > 0 && <span className="text-white/45">({own}/{rec.number})</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const winner = v.outcome?.winner ?? 0;
  const iWon = teamOf(me) === winner;
  const ranks = computeRankings(v);
  const bombBy = v.cards.find((c) => c.kind === "bomb" && c.revealed)?.by;
  return (
    <div className={`${PANEL} ${winner === 0 ? "border-amber-300/50" : "border-indigo-300/50"}`}>
      <div className="text-center">
        <div className="text-3xl">{TEAM_ICON[winner]}</div>
        <div className="text-lg font-black">{TEAM_NAME[winner]} 승리!</div>
        <div className="text-xs text-white/70">
          {v.outcome?.reason === "turns" ? "턴 제한 — 남은 요원이 더 적었어요" : "요원을 모두 찾았어요"}
          {bombBy !== undefined && bombBy >= 0 && ` · 💣 ${TEAM_NAME[bombBy as Team]}이 폭탄을 열었어요`}
        </div>
        <div className="mt-1 text-sm font-bold">{iWon ? "🎉 작전 성공!" : "🕶️ 다음 작전에서 설욕해요"}</div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
        {([0, 1] as Team[]).map((t) => (
          <div key={t} className="rounded-lg bg-black/20 p-1.5">
            <div className={`font-bold ${TEAM_STYLE[t].text}`}>
              {TEAM_ICON[t]} {TEAM_NAME[t]} — {v.agents[t] - remaining(v, t)}/{v.agents[t]}
            </div>
            {ranks
              .filter((r) => teamOf(r.seat) === t)
              .map((r) => (
                <div key={r.seat} className="flex items-center gap-1">
                  <SeatDot seat={r.seat} small /> {nameOf(r.seat)} {isMaster(v, r.seat) && "🕵️"}
                </div>
              ))}
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-center text-[11px] text-white/55">아래 판에 정답 지도가 모두 펼쳐졌어요.</p>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
