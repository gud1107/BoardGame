"use client";

import MyTurnOverlay, { SIMULTANEOUS_LABEL } from "@/components/common/MyTurnOverlay";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { Frame3D, Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import { resolveLook } from "@/lib/character/avatar";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { characterVoice, speakLineAs } from "@/lib/audio/characterVoice";
import { isHangulSyllable } from "@/games/piecesOfLanguage/hangul";
import {
  CHANGES_INFO,
  MAX_WORD,
  MIN_WORD,
  SEAT_ICONS,
  actError,
  composeError,
  computeRankings,
  knowsAnswer,
  pendingSeats,
  solveGain,
  solversOf,
  type Act,
  type EngineAction,
  type GameState,
  type Seat,
  type StepEvent,
} from "./engine";
import { CATEGORIES, CATEGORY_INFO, PUZZLES, diffCells, puzzlePool, type Category } from "./puzzles";
import { getOneLetterOffSound, oneLetterIntensity, oneLetterSoundCues } from "./oneLetterOffSound";

const OneLetterOffStage3D = dynamic(() => import("./three/OneLetterOffStage3D"), { ssr: false, loading: () => <Loading3D /> });

/**
 * 한끗 차이 board. Always renders the viewer's own `oneView` — the answer, the changed position
 * (unless this seat found it), other seats' probes and whispers are simply not in it. The stage
 * panel is always dark (a classroom after hours), the whiteboard always white, so nothing inside
 * carries `light:` overrides.
 *
 * Reveal staging never leaks a position: another seat's probe sweeps the *whole* board evenly and
 * only shows ✨/💨; your own probe highlights the exact tile on your device only.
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

const sound = getOneLetterOffSound;
const voiceOf = (seat: number) => characterVoice(seat);
const ordinal = (i: number) => `${i + 1}번째`;
const ordinals = (cells: number[]) => cells.map((i) => i + 1).join("·") + "번째";

/* ── whiteboard ───────────────────────────────────────────────────── */

type TileMark = "none" | "ok" | "changed" | "picked";

function Whiteboard({
  word,
  marks,
  sweep,
  pickable,
  onPick,
  fix,
  caption,
  changes = 1,
}: {
  word: string;
  marks: TileMark[];
  sweep?: boolean;
  pickable?: (i: number) => boolean;
  onPick?: (i: number) => void;
  /** Round end: each changed tile is crossed out and its original letter written in. */
  fix?: { pos: number; letter: string }[] | null;
  caption?: string;
  changes?: 1 | 2;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border-[6px] border-[#8b8f98] bg-gradient-to-b from-white to-[#eef1f4] px-3 pb-3 pt-2 shadow-[inset_0_2px_8px_rgba(0,0,0,0.12)]">
      <div className={`mb-1 flex items-center justify-between font-semibold ${marks.includes("changed") ? "text-sm font-black text-rose-600 sm:text-base" : "text-[10px] text-slate-400"}`}>
        <span>{caption ?? (changes > 1 ? "두 글자가 틀렸어요" : "한 글자가 틀렸어요")}</span>
        <span className="flex gap-1" aria-hidden>
          <i className="h-2 w-5 rounded-full bg-rose-400/80" />
          <i className="h-2 w-5 rounded-full bg-sky-500/80" />
          <i className="h-2 w-5 rounded-full bg-slate-700/80" />
        </span>
      </div>
      {sweep && <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-1/3 animate-[olo-sweep_0.9s_ease-in-out] bg-gradient-to-r from-transparent via-amber-200/70 to-transparent" />}
      <div className="flex justify-center gap-1.5 sm:gap-2.5" role="group" aria-label={`문제 단어 ${word}`}>
        {[...word].map((ch, i) => {
          const mark = marks[i] ?? "none";
          const can = !!pickable?.(i);
          const fixed = fix?.find((f) => f.pos === i);
          return (
            <button
              key={i}
              type="button"
              disabled={!can}
              onClick={() => onPick?.(i)}
              aria-label={`${ordinal(i)} 글자 ${ch}${mark === "ok" ? " — 맞는 글자" : mark === "changed" ? " — 바뀐 글자" : ""}`}
              className={`relative flex h-[68px] w-[56px] flex-col items-center justify-center rounded-xl border-2 font-black transition sm:h-[88px] sm:w-[74px] ${
                mark === "picked"
                  ? "-translate-y-1 border-amber-500 bg-amber-100 shadow-lg"
                  : mark === "changed"
                    ? "animate-[olo-wobble_0.5s_ease-in-out_2] border-rose-500 bg-rose-50"
                    : mark === "ok"
                      ? "border-emerald-500/70 bg-emerald-50"
                      : can
                        ? "border-dashed border-amber-500/80 bg-white hover:-translate-y-0.5 hover:bg-amber-50"
                        : "border-transparent bg-transparent"
              } ${can ? "cursor-pointer" : "cursor-default"}`}
            >
              <span
                className={`text-[38px] leading-none sm:text-[52px] ${fixed ? "text-slate-400 line-through decoration-rose-500 decoration-4" : mark === "changed" ? "text-rose-600" : "text-slate-800"}`}
                style={{ fontFamily: "'Nanum Pen Script', 'Gaegu', 'Comic Sans MS', cursive" }}
              >
                {ch}
              </span>
              {fixed && (
                <span className="absolute -top-3 right-0 animate-[olo-write_0.6s_ease-out] rounded-md bg-sky-600 px-1.5 text-2xl font-black text-white shadow sm:text-3xl" style={{ fontFamily: "'Nanum Pen Script', 'Gaegu', cursive" }}>
                  {fixed.letter}
                </span>
              )}
              <span className="absolute bottom-0.5 text-[10px] font-bold">
                {mark === "ok" ? <span className="text-emerald-700">✓ 맞음</span> : mark === "changed" ? <span className="rounded bg-rose-600 px-1 text-[11px] text-white sm:text-xs">✗ 바뀜</span> : <span className="text-slate-300">{i + 1}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── seats ────────────────────────────────────────────────────────── */

function SeatStrip({ v, me, nameOf, raised }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; raised: Set<Seat> }) {
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
      {Array.from({ length: v.seatCount }, (_, seat) => {
        const setter = seat === v.setter;
        const status = setter ? "✏️ 출제" : v.phase === "step" ? (v.submitted[seat] ? "✔ 결정" : "💭 고민") : v.phase === "compose" ? "⏳ 대기" : "";
        return (
          <div
            key={seat}
            className={`relative flex flex-col items-center rounded-xl border px-1 py-1.5 text-center ${seat === me ? "border-amber-300/60 bg-amber-300/10" : "border-white/10 bg-white/5"}`}
          >
            <span className={`text-2xl leading-none ${raised.has(seat) ? "animate-[olo-hand_0.4s_ease-out] " : ""}`} aria-hidden>
              {SEAT_ICONS[seat] ?? "🙂"}
              {raised.has(seat) && <span className="absolute -right-0 top-0 text-lg">🙋</span>}
            </span>
            <span className="mt-0.5 w-full truncate text-[11px] font-bold">{seat === me ? `${nameOf(seat)} (나)` : nameOf(seat)}</span>
            <span className="text-sm font-black tabular-nums text-amber-200">{v.scores[seat]}점</span>
            <span className="flex flex-wrap justify-center gap-0.5 text-[10px] text-white/70">
              {status && <span>{status}</span>}
              {v.found[seat] ? (
                <span className="rounded bg-rose-500/30 px-1 text-rose-100">🔎 {v.options.changes > 1 ? "다 찾음" : "찾음"}</span>
              ) : (v.hits?.[seat] ?? 0) > 0 ? (
                <span className="rounded bg-rose-500/20 px-1 text-rose-100">
                  🔎 {v.hits[seat]}/{v.options.changes}
                </span>
              ) : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ── my turn ──────────────────────────────────────────────────────── */

function ActionPanel({ v, me, onAct, mode, setMode, picked, setPicked }: { v: GameState; me: Seat; onAct: (a: Act) => void; mode: "probe" | "guess" | null; setMode: (m: "probe" | "guess" | null) => void; picked: number | null; setPicked: (n: number | null) => void }) {
  const shown = v.puzzle.shown;
  const k = v.options.changes;
  const probed = v.probes[me] ?? [];
  const open = [...shown].map((_, i) => i).filter((i) => !probed.includes(i));
  // every changed tile is known once all are found, or once the untouched tiles left equal the ones still missing
  const known = v.puzzle.cells.length >= k ? v.puzzle.cells : open.length === k - v.puzzle.cells.length ? [...v.puzzle.cells, ...open].sort((a, b) => a - b) : null;
  const canProbe = !v.found[me] && probed.length < shown.length;
  const [word, setWord] = useState("");
  const [syls, setSyls] = useState<string[]>(() => Array(k).fill(""));
  const [full, setFull] = useState(known === null);
  const [err, setErr] = useState<string | null>(null);

  function submit(act: Act) {
    const e = actError(v, me, act);
    if (e) {
      setErr(e);
      sound().play("invalid");
      return;
    }
    sound().play("lock");
    onAct(act);
  }
  function submitGuess() {
    if (!full && known) {
      const ss = syls.map((x) => x.trim());
      if (!ss.every(isHangulSyllable)) {
        setErr(k > 1 ? "칸마다 완성된 글자를 하나씩 써 주세요" : "완성된 글자 하나를 써 주세요");
        sound().play("invalid");
        return;
      }
      const chars = [...shown];
      known.forEach((p, i) => (chars[p] = ss[i]));
      submit({ kind: "guess", word: chars.join("") });
    } else submit({ kind: "guess", word: word.trim() });
  }
  const onEnter = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submitGuess();
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-amber-300/30 bg-amber-300/5 p-2.5">
      <p className="text-center text-xs font-bold text-amber-100">
        내 차례 — 하나를 몰래 고르세요 <span className="font-normal text-white/50">(모두 고르면 한꺼번에 공개)</span>
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        {[
          { k: "probe" as const, icon: "🔍", label: "짚기", sub: canProbe ? "칸 확인" : v.found[me] ? "찾았어요" : "다 짚음", dis: !canProbe },
          { k: "guess" as const, icon: "📣", label: "외치기", sub: `정답 +${solveGain(v.step)}`, dis: false },
        ].map((b) => (
          <button
            key={b.k}
            type="button"
            disabled={b.dis}
            onClick={() => {
              setErr(null);
              sound().play("ui");
              setPicked(null);
              setMode(mode === b.k ? null : b.k);
            }}
            className={`flex min-h-[56px] flex-col items-center justify-center rounded-xl border text-xs font-bold transition disabled:opacity-35 ${mode === b.k ? "border-amber-300 bg-amber-300/25" : "border-white/15 bg-white/5 hover:border-white/35"}`}
          >
            <span className="text-xl leading-none">{b.icon}</span>
            {b.label}
            <span className="text-[10px] font-normal text-white/50">{b.sub}</span>
          </button>
        ))}
      </div>

      {mode === "probe" && (
        <div className="flex flex-col items-center gap-1.5 text-xs">
          <p className="break-keep text-white/70">
            위 화이트보드에서 &quot;여기가 바뀐 글자?&quot; 싶은 칸을 누르세요. 어느 칸인지는 나만 알아요.
            {k > 1 && ` 바뀐 칸은 ${k}개 — ${v.puzzle.cells.length}개 찾음.`}
          </p>
          <button
            type="button"
            disabled={picked === null}
            onClick={() => picked !== null && submit({ kind: "probe", pos: picked })}
            className="min-h-[44px] rounded-xl bg-amber-400 px-5 text-sm font-black text-slate-900 disabled:opacity-40"
          >
            {picked === null ? "칸을 고르세요" : `🔍 ${ordinal(picked)} 칸 '${shown[picked]}' 짚기`}
          </button>
        </div>
      )}

      {mode === "guess" && (
        <div className="flex flex-col gap-1.5 text-xs">
          {!full && known ? (
            <div className="flex items-center justify-center gap-1">
              {[...shown].map((ch, i) => {
                const slot = known.indexOf(i);
                return slot < 0 ? (
                  <span key={i} className="text-2xl font-black">
                    {ch}
                  </span>
                ) : (
                  <input
                    key={i}
                    autoFocus={slot === 0}
                    value={syls[slot]}
                    onChange={(e) => setSyls((xs) => xs.map((x, j) => (j === slot ? e.target.value.slice(0, 2) : x)))}
                    onKeyDown={onEnter}
                    placeholder="?"
                    aria-label={`${ordinal(i)} 칸에 넣을 글자`}
                    className="h-12 w-12 rounded-lg border-2 border-sky-400 bg-white text-center text-2xl font-black text-slate-900 focus:outline-none"
                  />
                );
              })}
            </div>
          ) : (
            <input
              autoFocus
              value={word}
              onChange={(e) => setWord(e.target.value.slice(0, MAX_WORD + 2))}
              onKeyDown={onEnter}
              placeholder={`${shown.length}글자, ${CHANGES_INFO[k].short}만 바꿔서 (예: ${shown})`}
              className="h-11 rounded-lg border border-white/20 bg-white px-3 text-center text-lg font-bold text-slate-900 placeholder:text-sm placeholder:font-normal placeholder:text-slate-400 focus:border-sky-400 focus:outline-none"
            />
          )}
          <div className="flex items-center justify-center gap-2">
            {known && (
              <button type="button" onClick={() => setFull((f) => !f)} className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-white/60">
                {full ? "바뀐 칸만 입력" : "단어 전체로 입력"}
              </button>
            )}
            <button type="button" onClick={submitGuess} className="min-h-[44px] rounded-xl bg-sky-500 px-5 text-sm font-black text-white">
              📣 외치기
            </button>
          </div>
          <p className="break-keep text-center text-[10px] text-white/45">외친 단어는 모두에게 들려요. 틀리면 −1점, 그리고 내가 노린 칸이 들통나요!</p>
        </div>
      )}
      {err && <p className="rounded-lg bg-rose-500/15 px-2 py-1 text-center text-xs text-rose-200">{err}</p>}
    </div>
  );
}

/* ── setter ───────────────────────────────────────────────────────── */

function ComposePanel({ v, me, onAction }: { v: GameState; me: Seat; onAction: (a: EngineAction) => void }) {
  const k = v.options.changes;
  const [answer, setAnswer] = useState("");
  /** chosen tiles, kept sorted; syllable typed for each tile by position */
  const [cells, setCells] = useState<number[]>([]);
  const [sylAt, setSylAt] = useState<Record<number, string>>({});
  const [cat, setCat] = useState<Category | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const a = answer.trim();
  const syllables = cells.map((p) => (sylAt[p] ?? "").trim()).join("");
  const preview =
    cells.length === k && cells.every((p) => p < a.length && isHangulSyllable((sylAt[p] ?? "").trim()))
      ? [...a].map((ch, i) => (cells.includes(i) ? (sylAt[i] ?? "").trim() : ch)).join("")
      : null;

  function toggleCell(i: number) {
    setCells((cs) => (cs.includes(i) ? cs.filter((c) => c !== i) : k === 1 ? [i] : cs.length >= k ? cs : [...cs, i].sort((x, y) => x - y)));
  }
  function suggest() {
    const pool = puzzlePool(v.options.difficulty, k);
    const p = PUZZLES[pool[Math.floor(Math.random() * pool.length)]];
    const at = diffCells(p.answer, p.shown) ?? [];
    setAnswer(p.answer);
    setCells(at);
    setSylAt(Object.fromEntries(at.map((i) => [i, p.shown[i]])));
    setCat(p.category);
    setErr(null);
    sound().play("ui");
  }
  function send() {
    const e = composeError(v, me, a, cells, syllables, cat ?? "");
    if (e) {
      setErr(e);
      sound().play("invalid");
      return;
    }
    sound().play("marker");
    onAction({ type: "COMPOSE", seat: me, stage: v.stage, answer: a, cells, syllables, category: cat! });
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-sky-300/30 bg-sky-300/5 p-3 text-xs">
      <p className="text-center text-sm font-black text-sky-100">✏️ 내가 출제자! 문제를 적어 주세요</p>
      <p className="break-keep text-center text-[11px] text-white/55">
        정답 단어에서 {k > 1 ? "두 글자를" : "한 글자만"} 바꿔 화이트보드에 적어요. 바꾼 단어도 진짜 단어면 더 헷갈려요({k > 1 ? "고양이 → 고무줄" : "햄버거 → 디버거"}). 3스텝 이후에 풀리면 +4점, 너무 빨리 풀리면 +1점, 아무도 못 풀면 0점.
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-white/60">① 정답 단어 ({MIN_WORD}~{MAX_WORD}글자, 사전에 있는 낱말)</span>
        <input
          value={answer}
          onChange={(e) => {
            setAnswer(e.target.value.slice(0, MAX_WORD + 2));
            setCells([]);
            setSylAt({});
          }}
          placeholder="예: 햄버거"
          className="h-10 rounded-lg bg-white px-3 text-base font-bold text-slate-900 focus:outline-none"
        />
      </label>
      {a.length >= MIN_WORD && (
        <div className="flex flex-col gap-1">
          <span className="text-white/60">
            ② 바꿀 칸{k > 1 ? ` ${k}개 (${cells.length}/${k})` : ""}
          </span>
          <div className="flex gap-1.5">
            {[...a].map((ch, i) => (
              <button key={i} type="button" onClick={() => toggleCell(i)} className={`h-10 w-10 rounded-lg border-2 text-lg font-black ${cells.includes(i) ? "border-amber-400 bg-amber-300/30" : "border-white/20 bg-white/10"}`}>
                {ch}
              </button>
            ))}
          </div>
        </div>
      )}
      {cells.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-white/60">③ 대신 넣을 글자</span>
          {cells.map((p) => (
            <input
              key={p}
              value={sylAt[p] ?? ""}
              onChange={(e) => setSylAt((m) => ({ ...m, [p]: e.target.value.slice(0, 2) }))}
              placeholder={a[p] ?? "?"}
              aria-label={`${ordinal(p)} 칸 대신 넣을 글자`}
              className="h-10 w-14 rounded-lg bg-white text-center text-lg font-black text-slate-900 placeholder:text-slate-300 focus:outline-none"
            />
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className="text-white/60">④ 분류</span>
        <div className="flex flex-wrap gap-1">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" onClick={() => setCat(c)} className={`rounded-lg border px-2 py-1 ${cat === c ? "border-sky-300 bg-sky-300/25" : "border-white/15"}`}>
              {CATEGORY_INFO[c].icon} {c}
            </button>
          ))}
        </div>
      </div>
      {preview && (
        <p className="text-center text-sm">
          화이트보드: <b className="text-lg text-amber-200">{preview}</b> <span className="text-white/45">(정답 {a})</span>
        </p>
      )}
      {err && <p className="rounded-lg bg-rose-500/15 px-2 py-1 text-center text-rose-200">{err}</p>}
      <div className="flex justify-center gap-2">
        <button type="button" onClick={suggest} className="min-h-[44px] rounded-xl border border-white/20 px-3 font-bold">
          🎲 추천 문제
        </button>
        <button type="button" onClick={send} className="min-h-[44px] rounded-xl bg-sky-500 px-5 text-sm font-black text-white">
          ✏️ 화이트보드에 적기
        </button>
      </div>
    </div>
  );
}

/* ── found banner ───────────────────────────────────────────────── */

/** Big, readable "I found the changed tile" callout under the board (only this seat sees it). */
function FoundBanner({ v, me }: { v: GameState; me: Seat }) {
  const cells = v.puzzle.cells;
  const left = v.options.changes - cells.length;
  const all = !!v.found[me] || left <= 0;
  return (
    <div className="flex animate-[olo-pop_0.35s_ease-out] flex-col items-center gap-1.5 rounded-2xl border-2 border-rose-400/70 bg-gradient-to-b from-rose-500/25 to-rose-500/10 px-3 py-2.5 text-center shadow-[0_0_24px_rgba(244,63,94,0.25)]" role="status">
      <p className="break-keep text-lg font-black leading-tight text-rose-100 sm:text-xl">
        ✨ {all ? (v.options.changes > 1 ? "바뀐 글자 2개를 다 찾았어요!" : "바뀐 글자를 찾았어요!") : `바뀐 글자 ${cells.length}개 찾음 — ${left}개 더!`}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {cells.map((p) => (
          <span key={p} className="flex items-baseline gap-1.5 rounded-xl bg-white px-3 py-1 text-slate-800 shadow">
            <span className="text-sm font-bold text-slate-500">{ordinal(p)} 칸</span>
            <span className="text-3xl font-black leading-none text-rose-600 line-through decoration-rose-400/70 decoration-2 sm:text-4xl" style={{ fontFamily: "'Nanum Pen Script', 'Gaegu', 'Comic Sans MS', cursive" }}>
              {v.puzzle.shown[p]}
            </span>
            <span className="text-2xl font-black leading-none text-slate-400">→ ?</span>
          </span>
        ))}
      </div>
      <p className="break-keep text-sm font-bold text-amber-100 sm:text-base">{all ? "원래 글자는 뭘까요? 📣 외치기로 맞혀 보세요!" : "🔍 남은 칸도 짚어 보세요"}</p>
    </div>
  );
}

/* ── reveal ───────────────────────────────────────────────────────── */

function eventLine(e: StepEvent, mine: boolean, v: GameState, myProbe: number | null): { icon: string; text: string; tone: "good" | "bad" | "info" } {
  if (e.kind === "probe") {
    if (mine && myProbe !== null) {
      const ch = v.puzzle.shown[myProbe];
      return e.ok ? { icon: "✨", text: `${ordinal(myProbe)} 칸 '${ch}' — 바뀐 글자 찾음!`, tone: "good" } : { icon: "💨", text: `${ordinal(myProbe)} 칸 '${ch}' — 원래 맞는 글자`, tone: "bad" };
    }
    if (!e.ok) return { icon: "💨", text: "🔍 짚기 실패 — 한 칸은 지웠어요", tone: "bad" };
    const k = v.options.changes;
    return { icon: "✨", text: k > 1 ? `🔍 짚기 성공! 바뀐 칸 ${Math.min(k, v.hits?.[e.seat] ?? 1)}/${k}개 찾음` : "🔍 짚기 성공! 바뀐 칸을 찾았어요", tone: "good" };
  }
  if (e.kind === "guess") return e.ok ? { icon: "🎉", text: `"${e.word}" — 정답!`, tone: "good" } : { icon: "❌", text: `"${e.word}" — 땡!`, tone: "bad" };
  if (e.kind === "hint") return { icon: "👂", text: mine ? "귓속말을 들었어요" : "귓속말을 들었어요 (내용은 비밀)", tone: "info" };
  return { icon: "🤔", text: "이번 스텝은 생각만", tone: "info" };
}

function RevealPanel({ v, me, nameOf, onReady, onShown }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onReady: () => void; onShown: (seat: Seat | null, sweep: boolean, shown: number, e?: StepEvent) => void }) {
  const items = useMemo(() => v.events.filter((e) => e.kind !== "pass"), [v.events]);
  const passers = v.events.filter((e) => e.kind === "pass");
  const [n, setN] = useState(0);
  const myProbeThisStep = v.events.some((e) => e.seat === me && e.kind === "probe") ? (v.probes[me]?.[v.probes[me].length - 1] ?? null) : null;

  useEffect(() => {
    if (n >= items.length) {
      onShown(null, false, n);
      return;
    }
    const id = window.setTimeout(() => setN((x) => x + 1), n === 0 ? 450 : 1250);
    return () => window.clearTimeout(id);
  }, [n, items.length, onShown]);

  // sound + voice for the item that just appeared
  useEffect(() => {
    if (n === 0) return;
    const e = items[n - 1];
    if (!e) return;
    const mine = e.seat === me;
    onShown(e.seat, e.kind === "probe" && !mine, n, e);
    sound().play("hand");
    if (e.kind === "probe") sound().play(e.ok ? "probeHit" : "probeMiss");
    else if (e.kind === "guess") {
      speakLineAs(voiceOf(e.seat), `${e.word}!`, 1, true);
      window.setTimeout(() => sound().play(e.ok ? "correct" : "wrong"), 650);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per revealed item
  }, [n]);

  const done = n >= items.length;
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-white/10 bg-black/30 p-2.5">
      <p className="text-center text-xs font-bold text-white/70">
        📢 {v.step}스텝 공개 {items.length === 0 && "— 모두 생각만 했어요"}
      </p>
      <ul className="flex flex-col gap-1">
        {items.slice(0, n).map((e, i) => {
          const mine = e.seat === me;
          const line = eventLine(e, mine, v, mine ? myProbeThisStep : null);
          const myHit = mine && e.kind === "probe" && e.ok;
          return (
            <li
              key={i}
              className={`flex animate-[olo-pop_0.3s_ease-out] items-center gap-2 rounded-xl px-2.5 ${myHit ? "border-2 border-emerald-300/70 py-2.5 text-lg font-black text-emerald-50 sm:text-xl" : "py-1.5 text-sm"} ${line.tone === "good" ? "bg-emerald-500/20" : line.tone === "bad" ? "bg-rose-500/15" : "bg-sky-500/15"}`}
            >
              <span className="text-lg">{SEAT_ICONS[e.seat]}🙋</span>
              <b className="shrink-0">{mine ? "나" : nameOf(e.seat)}</b>
              <span className="min-w-0 flex-1 break-keep">
                {line.icon} {line.text}
              </span>
            </li>
          );
        })}
      </ul>
      {done && passers.length > 0 && <p className="text-center text-[11px] text-white/45">🤔 생각만 함(시간 초과 포함): {passers.map((e) => (e.seat === me ? "나" : nameOf(e.seat))).join(", ")}</p>}
      {done && (
        <button type="button" onClick={onReady} disabled={v.ready[me]} className="mx-auto min-h-[40px] rounded-xl bg-white/90 px-5 text-sm font-bold text-slate-900 disabled:opacity-40">
          {v.ready[me] ? "다른 사람 기다리는 중…" : v.roundOver ? "정답 보기 ▶" : "다음 스텝 ▶"}
        </button>
      )}
    </div>
  );
}

/* ── round end / game end ─────────────────────────────────────────── */

function RoundEndCard({ v, me, nameOf, onReady }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onReady: () => void }) {
  const r = v.history[v.history.length - 1];
  if (!r) return null;
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-amber-300/30 bg-amber-300/5 p-3 text-center">
      <p className="text-lg font-black">
        <span className="text-white/50 line-through decoration-rose-400">{r.shown}</span> <span className="mx-1">→</span> <span className="text-amber-200">{r.answer}</span>
      </p>
      <p className="text-xs text-white/60">
        {CATEGORY_INFO[r.category].icon} {r.category} · {r.cells.map((p) => `${ordinal(p)} '${r.shown[p]}' → '${r.answer[p]}'`).join(" · ")} · {r.steps}스텝
      </p>
      <p className="break-keep text-sm font-bold">
        {r.solvers.length ? `🎉 ${r.solvers.map((s) => (s === me ? "나" : nameOf(s))).join(", ")} 정답!` : "😶 아무도 못 맞혔어요"}
        {r.setter >= 0 && !v.autoComposed && <span className="ml-1 text-sky-200">· ✏️ 출제자 {nameOf(r.setter)} +{r.gains[r.setter] ?? 0}</span>}
      </p>
      <div className="flex flex-wrap justify-center gap-1 text-[11px]">
        {r.gains.map((g, s) =>
          g !== 0 ? (
            <span key={s} className={`rounded px-1.5 ${g > 0 ? "bg-emerald-500/25" : "bg-rose-500/25"}`}>
              {s === me ? "나" : nameOf(s)} {g > 0 ? `+${g}` : g}
            </span>
          ) : null,
        )}
      </div>
      <button type="button" onClick={onReady} disabled={v.ready[me]} className="min-h-[40px] rounded-xl bg-white/90 px-5 text-sm font-bold text-slate-900 disabled:opacity-40">
        {v.ready[me] ? "다른 사람 기다리는 중…" : v.round >= v.totalRounds ? "최종 결과 ▶" : "다음 라운드 ▶"}
      </button>
    </div>
  );
}

function EndCard({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-black/30 p-3">
      <p className="text-center text-lg font-black">🏆 최종 결과</p>
      <ol className="flex flex-col gap-1">
        {ranks.map((r) => {
          const t = v.tally?.[r.seat] ?? {};
          return (
            <li key={r.seat} className={`flex items-center gap-2 rounded-xl px-3 py-1.5 ${r.rank === 1 ? "bg-amber-300/20" : "bg-white/5"}`}>
              <b className="w-6 text-center">{r.rank === 1 ? "👑" : r.rank}</b>
              <span className="text-xl">{SEAT_ICONS[r.seat]}</span>
              <b className="min-w-0 flex-1 truncate">{r.seat === me ? `${nameOf(r.seat)} (나)` : nameOf(r.seat)}</b>
              <span className="text-[11px] text-white/55">
                정답 {t.solves ?? 0} · 짚기 {t.probeHits ?? 0}/{t.probes ?? 0} · 땡 {t.wrongGuesses ?? 0}
              </span>
              <b className="w-12 text-right tabular-nums text-amber-200">{v.scores[r.seat]}점</b>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-col gap-0.5 text-xs">
        <p className="font-bold text-white/60">📋 오늘의 문제</p>
        {v.history.map((h) => (
          <p key={h.round} className="flex flex-wrap gap-x-1.5 text-white/75">
            <span className="text-white/55">R{h.round}</span>
            <span className="line-through decoration-rose-400/80">{h.shown}</span>→<b className="text-amber-100">{h.answer}</b>
            <span className="text-white/45">· {h.solvers.length ? `${h.solvers.map((s) => (s === me ? "나" : nameOf(s))).join(", ")} ${h.steps}스텝` : "미해결"}</span>
            {h.setter >= 0 && <span className="text-sky-200/70">· 출제 {nameOf(h.setter)}</span>}
          </p>
        ))}
      </div>
      <button type="button" onClick={onGameEnd} className="mx-auto min-h-[44px] rounded-xl bg-white px-5 py-2 text-sm font-bold text-slate-900">
        결과 확인 ▶
      </button>
    </div>
  );
}

/* ── main ─────────────────────────────────────────────────────────── */

export default function OneLetterOffBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: Props) {
  useSoundCues(v, sound, oneLetterSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", oneLetterIntensity(v));

  const nameOf = (s: Seat) => names[s] ?? `${s + 1}번`;
  const ended = v.phase === "ended";
  const myTurn = pendingSeats(v).includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const iAmSetter = v.setter === me;
  const solving = solversOf(v).includes(me);

  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || (v.phase !== "step" && v.phase !== "compose") || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, v.phase]);

  // my-turn UI state, reset each step
  const [mode, setMode] = useState<"probe" | "guess" | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [seenStage, setSeenStage] = useState(v.stage);
  // reveal staging: who has a hand up, whether to sweep the board
  const [raised, setRaised] = useState<Set<Seat>>(new Set());
  const [sweepKey, setSweepKey] = useState(0);
  // the reveal item on screen now (3D stage: who lifts a board / raises a hand)
  const [reveal, setReveal] = useState<{ shown: number; cur: { e: StepEvent; idx: number } | null }>({ shown: 0, cur: null });
  if (seenStage !== v.stage) {
    setSeenStage(v.stage);
    setMode(null);
    setPicked(null);
    setRaised(new Set());
    setReveal({ shown: 0, cur: null });
  }
  const onShown = useMemo(
    () => (seat: Seat | null, sweep: boolean, shown: number, e?: StepEvent) => {
      setReveal((r) => (r.shown === shown && (!e || r.cur?.idx === shown - 1) ? r : { shown, cur: e ? { e, idx: shown - 1 } : r.cur }));
      if (seat === null) return;
      setRaised((r) => new Set(r).add(seat));
      if (sweep) setSweepKey((k) => k + 1);
    },
    [],
  );

  // whiteboard marks for me
  const marks = useMemo(() => {
    const n = v.puzzle.shown.length;
    const out: TileMark[] = Array(n).fill("none");
    for (const p of v.probes[me] ?? []) if (!v.puzzle.cells.includes(p)) out[p] = "ok";
    // the view only carries changed tiles this seat may know (all for setter / round end, else the ones it found)
    for (const p of v.puzzle.cells) if (knowsAnswer(v, me) || (v.probes[me] ?? []).includes(p)) out[p] = "changed";
    if (mode === "probe" && picked !== null) out[picked] = "picked";
    return out;
  }, [v, me, mode, picked]);
  const probeable = (i: number) => mode === "probe" && myTurn && v.phase === "step" && !(v.probes[me] ?? []).includes(i) && !v.found[me];

  const showBoard = v.phase !== "compose" && !ended && v.puzzle.shown;

  // 3D quiz-show stage (default) or the flat whiteboard
  const board3d = useBoardView("one-letter-off-view");
  const lowDetail = useLowDetail();
  const byName = useRoomCharacters((s) => s.byName);
  const looks = useMemo(() => Array.from({ length: v.seatCount }, (_, s) => resolveLook(s, undefined, roomCharacterOf(byName, names[s]))), [v.seatCount, byName, names]);
  const hostLook = useMemo(() => resolveLook(7), []);
  const fix = v.phase === "roundEnd" && v.puzzle.answer ? v.puzzle.cells.map((p) => ({ pos: p, letter: v.puzzle.answer[p] })) : null;
  const caption =
    v.phase === "roundEnd"
      ? "정답 공개!"
      : v.found[me]
        ? v.options.changes > 1
          ? "바뀐 칸을 다 찾았어요 — 원래 글자는?"
          : "바뀐 칸을 찾았어요 — 원래 글자는?"
        : v.options.changes > 1 && v.puzzle.cells.length > 0 && !iAmSetter
          ? `두 글자가 틀렸어요 — ${v.puzzle.cells.length}개 찾음`
          : undefined;
  const pickTile = (i: number) => {
    sound().play("ui");
    setPicked(i);
  };

  return (
    <div className="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1d2533] via-[#202a36] to-[#15202b] p-2 text-white sm:p-3">
      {/* reveal/roundEnd are "다음" acks, not a choice */}
      <MyTurnOverlay isMyTurn={myTurn && (v.phase === "compose" || v.phase === "step")} label={pendingSeats(v).length > 1 ? SIMULTANEOUS_LABEL : undefined} />
      <style>{`@keyframes olo-sweep{0%{transform:translateX(-100%)}100%{transform:translateX(320%)}}@keyframes olo-wobble{0%,100%{transform:rotate(0)}25%{transform:rotate(-6deg)}75%{transform:rotate(6deg)}}@keyframes olo-pop{0%{transform:scale(0.85);opacity:0}100%{transform:scale(1);opacity:1}}@keyframes olo-hand{0%{transform:translateY(6px)}100%{transform:translateY(0)}}@keyframes olo-write{0%{clip-path:inset(0 100% 0 0)}100%{clip-path:inset(0 0 0 0)}}`}</style>

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">🔤</span>
          <span className="break-keep">한끗 차이</span>
          {!ended && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-100">
              {v.round} / {v.totalRounds} 라운드{v.phase !== "compose" && v.step > 0 ? ` · ${v.step}/${v.maxSteps}스텝` : ""}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <ViewToggle board={board3d} />
          <SuiteSoundHud suite={sound} icon="🔤" label="Whiteboard Quiz" preview="correct" />
          <button data-bar-dup="rules" type="button" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {ended ? (
        <EndCard v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />
      ) : (
        <>
          <p className="text-center text-[11px] text-white/55">
            {v.setter >= 0 ? (
              <>
                ✏️ 출제자 <b className="text-sky-200">{iAmSetter ? "나" : nameOf(v.setter)}</b>
                {v.autoComposed && " (시간 초과 — 진행자가 대신 출제)"}
              </>
            ) : (
              "🧑‍🏫 진행자가 화이트보드에 문제를 적었어요"
            )}
          </p>

          {board3d.view === "3d" ? (
            <Frame3D tall hint={mode === "probe" ? "🔍 큰 화이트보드의 칸을 눌러 고르세요" : v.phase === "step" ? "💭 각자 보드에 끄적이는 중 · 고르기는 아래에서" : v.phase === "compose" ? "✏️ 출제자가 큰 보드에 적는 중" : undefined}>
              <OneLetterOffStage3D
                v={v}
                me={me}
                names={names}
                looks={looks}
                hostLook={hostLook}
                marks={marks}
                caption={caption ?? (v.options.changes > 1 ? "두 글자가 틀렸어요" : "한 글자가 틀렸어요")}
                fix={fix}
                pickable={probeable}
                onPick={pickTile}
                current={reveal.cur}
                shown={reveal.shown}
                key={lowDetail ? "low" : "high"}
                lowDetail={lowDetail}
              />
            </Frame3D>
          ) : showBoard ? (
            <Whiteboard key={`wb${sweepKey}`} word={v.puzzle.shown} marks={marks} sweep={sweepKey > 0 && v.phase === "reveal"} pickable={probeable} onPick={pickTile} changes={v.options.changes} fix={fix} caption={caption} />
          ) : (
            <div className="flex h-[120px] items-center justify-center rounded-2xl border-[6px] border-[#8b8f98] bg-gradient-to-b from-white to-[#eef1f4] text-slate-500">
              <span className="animate-pulse text-sm font-bold">✏️ {iAmSetter ? "문제를 적어 주세요" : `${nameOf(v.setter)}님이 문제를 적는 중…`}</span>
            </div>
          )}

          {iAmSetter && v.puzzle.answer && v.phase !== "roundEnd" && (
            <p className="text-center text-xs text-sky-200">
              🔒 출제자만 보여요 — 정답 <b>{v.puzzle.answer}</b> ({ordinals(v.puzzle.cells)} 글자)
            </p>
          )}

          {!iAmSetter && v.puzzle.cells.length > 0 && (v.phase === "step" || v.phase === "reveal") && <FoundBanner v={v} me={me} />}

          <SeatStrip v={v} me={me} nameOf={nameOf} raised={v.phase === "reveal" ? raised : new Set()} />

          {v.phase === "compose" && iAmSetter && <ComposePanel key={`c${v.stage}`} v={v} me={me} onAction={onAction} />}

          {v.phase === "step" && solving && myTurn && (
            <ActionPanel key={`a${v.stage}`} v={v} me={me} onAct={(act) => onAction({ type: "ACT", seat: me, stage: v.stage, act })} mode={mode} setMode={setMode} picked={picked} setPicked={setPicked} />
          )}
          {v.phase === "step" && (!solving || !myTurn) && (
            <div className="flex flex-col items-center gap-1 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-center">
              <span className="animate-pulse text-2xl">{iAmSetter ? "👀" : "🤔"}</span>
              <p className="break-keep text-sm font-bold">{iAmSetter ? "풀이자들이 고민 중… 너무 쉽지도, 어렵지도 않기를!" : "다른 사람이 고르는 중…"}</p>
              {v.choices[me] && (
                <p className="text-xs text-amber-200">
                  내 선택:{" "}
                  {v.choices[me]!.kind === "probe"
                    ? `🔍 ${ordinal((v.choices[me] as { pos: number }).pos)} 칸 짚기`
                    : v.choices[me]!.kind === "guess"
                      ? `📣 "${(v.choices[me] as { word: string }).word}"`
                      : "🤔 생각 중"}
                </p>
              )}
            </div>
          )}

          {v.phase === "reveal" && <RevealPanel key={`r${v.stage}`} v={v} me={me} nameOf={nameOf} onReady={() => onAction({ type: "READY", seat: me, stage: v.stage })} onShown={onShown} />}
          {v.phase === "roundEnd" && <RoundEndCard v={v} me={me} nameOf={nameOf} onReady={() => onAction({ type: "READY", seat: me, stage: v.stage })} />}

          {/* my notes + public clues */}
          {v.phase !== "compose" && v.phase !== "roundEnd" && (
            <div className="grid gap-1.5 text-[11px] sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-black/25 p-2">
                <p className="mb-0.5 font-bold text-white/60">🔒 내 단서 (나만 보여요)</p>
                {iAmSetter ? (
                  <p className="text-white/50">출제자는 지켜봐요.</p>
                ) : (
                  <>
                    <p className="text-white/75">
                      🔍 {v.puzzle.cells.length > 0 && <b className="text-rose-200">{ordinals(v.puzzle.cells)} 칸이 바뀐 글자!{v.found[me] ? "" : ` (${v.options.changes - v.puzzle.cells.length}개 더)`} </b>}
                      {(v.probes[me] ?? []).filter((p) => !v.puzzle.cells.includes(p)).length
                        ? `맞는 글자: ${(v.probes[me] ?? [])
                            .filter((p) => !v.puzzle.cells.includes(p))
                            .map((p) => `${ordinal(p)} '${v.puzzle.shown[p]}'`)
                            .join(", ")}`
                        : v.puzzle.cells.length === 0
                          ? "아직 짚은 칸 없음"
                          : ""}
                    </p>
                  </>
                )}
              </div>
              <div className="rounded-xl border border-white/10 bg-black/25 p-2">
                <p className="mb-0.5 font-bold text-white/60">📢 모두가 아는 것</p>
                {v.wrong.length > 0 ? <p className="text-rose-200">❌ 틀린 외침: {v.wrong.join(", ")}</p> : <p className="text-white/45">아직 틀린 외침 없음</p>}
                {(v.hits ?? []).some((h, i) => h > 0 && i !== me) && (
                  <p className="text-amber-200">
                    🔎 바뀐 칸을 찾은 사람:{" "}
                    {(v.hits ?? [])
                      .map((h, i) => (h > 0 && i !== me ? (v.options.changes > 1 ? `${nameOf(i)} ${h}/${v.options.changes}` : nameOf(i)) : null))
                      .filter(Boolean)
                      .join(", ")}{" "}
                    — 서둘러요!
                  </p>
                )}
                <p className="text-white/45">정답 {solveGain(Math.max(1, v.step))}점 → 스텝마다 1점씩 줄어요 (최소 2점)</p>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
