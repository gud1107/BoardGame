"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  clockNoteText,
  deadline,
  DIFFICULTY,
  doorCode,
  fmtTime,
  fragmentsRevealed,
  hintTexts,
  holdingsOf,
  mapNoteText,
  maxHints,
  ORD,
  SHAPES,
  stars,
  THEMES,
  WIRE_INFO,
  wireFallbackText,
  wireRuleText,
  type CodePuzzle,
  type DoorPuzzle,
  type EngineAction,
  type EscapeState,
  type LogEntry,
  type MapPuzzle,
  type Puzzle,
  type SeatIndex,
  type SymbolsPuzzle,
  type WiresPuzzle,
} from "./engine";
import { escapeIntensity, escapeSoundCues, getSplitClueEscapeSound } from "./splitClueEscapeSound";

export interface SplitClueEscapeBoardProps {
  state: EscapeState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  /** host clock − this client's clock, ms */
  clockOffset: number;
  onAction: (action: EngineAction) => void;
  /** post a clue line to the room chat as me */
  onShare: (text: string) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
  /** the room chat, rendered beside the device */
  chat: ReactNode;
}

// The board is always dark (inline theme gradient) — no `light:` overrides inside it.
const PANEL = "rounded-2xl border border-white/10 bg-black/35 p-3 text-white";
const H = "mb-2 flex items-center justify-between gap-2 text-xs font-bold text-white/80";
const BTN = "rounded-xl px-3 py-2 text-sm font-bold transition disabled:opacity-40";
const COACH_KEY = "split-clue-escape-coach-v1";

const mmss = (ms: number) => {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};

/** Ms left on the shared clock, re-rendering once a second. */
function useRemaining(state: EscapeState, clockOffset: number): number {
  const dl = deadline(state);
  const [now, setNow] = useState(() => Date.now() + clockOffset);
  useEffect(() => {
    const id = window.setInterval(() => {
      const t = Date.now() + clockOffset;
      setNow((prev) => (Math.ceil((dl - prev) / 1000) === Math.ceil((dl - t) / 1000) ? prev : t));
    }, 250);
    return () => window.clearInterval(id);
  }, [clockOffset, dl]);
  return dl - now;
}

// ───────────────────────── small pieces ─────────────────────────

function AnalogClock({ h, m, size = 150 }: { h: number; m: number; size?: number }) {
  const hourAngle = ((h % 12) + m / 60) * 30;
  const minAngle = m * 6;
  return (
    <svg viewBox="-50 -50 100 100" width={size} height={size} aria-label="시계" role="img">
      <circle r={47} fill="#f5ecd7" stroke="#5b4630" strokeWidth={3} />
      {Array.from({ length: 60 }, (_, i) => {
        const big = i % 5 === 0;
        const a = (i * 6 * Math.PI) / 180;
        return <line key={i} x1={Math.sin(a) * (big ? 36 : 40)} y1={-Math.cos(a) * (big ? 36 : 40)} x2={Math.sin(a) * 43} y2={-Math.cos(a) * 43} stroke="#3b2a1a" strokeWidth={big ? 2 : 0.7} />;
      })}
      {Array.from({ length: 12 }, (_, i) => {
        const n = i + 1;
        const a = (n * 30 * Math.PI) / 180;
        return (
          <text key={n} x={Math.sin(a) * 29} y={-Math.cos(a) * 29 + 3.5} textAnchor="middle" fontSize={10} fontWeight={800} fill="#3b2a1a">
            {n}
          </text>
        );
      })}
      <line x1={0} y1={0} x2={0} y2={-21} stroke="#1f1408" strokeWidth={4.2} strokeLinecap="round" transform={`rotate(${hourAngle})`} />
      <line x1={0} y1={0} x2={0} y2={-35} stroke="#7f1d1d" strokeWidth={2.4} strokeLinecap="round" transform={`rotate(${minAngle})`} />
      <circle r={3} fill="#1f1408" />
    </svg>
  );
}

function ShareButton({ text, onShare }: { text: string; onShare: (t: string) => void }) {
  const [sent, setSent] = useState(false);
  return (
    <button
      onClick={() => {
        onShare(text);
        setSent(true);
      }}
      className="shrink-0 rounded-lg border border-white/20 px-2 py-1 text-[11px] font-semibold text-white/80 hover:border-white/50"
      aria-label="이 단서를 채팅으로 보내기"
    >
      {sent ? "✓ 보냄" : "📢 채팅으로"}
    </button>
  );
}

function NoteCard({ text, onShare }: { text: string; onShare: (t: string) => void }) {
  return (
    <div className="flex items-start justify-between gap-2 rounded-xl border border-amber-200/40 bg-[#f6e7c1] px-3 py-2 text-sm font-semibold text-[#3b2a1a] shadow">
      <span>📜 {text}</span>
      <span className="[&_button]:border-[#3b2a1a]/30 [&_button]:text-[#3b2a1a]">
        <ShareButton text={`📜 쪽지: ${text}`} onShare={onShare} />
      </span>
    </div>
  );
}

function DigitWheel({ value, onChange, label, accent }: { value: number; onChange: (v: number) => void; label?: ReactNode; accent?: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      {label && <div className="text-lg font-black leading-none" style={{ color: accent }}>{label}</div>}
      <button onClick={() => onChange((value + 1) % 10)} className="h-8 w-12 rounded-t-lg bg-white/10 text-sm hover:bg-white/20" aria-label="숫자 올리기">
        ▲
      </button>
      <div className="flex h-12 w-12 items-center justify-center rounded bg-black/60 text-3xl font-black tabular-nums" aria-live="polite">
        {value}
      </div>
      <button onClick={() => onChange((value + 9) % 10)} className="h-8 w-12 rounded-b-lg bg-white/10 text-sm hover:bg-white/20" aria-label="숫자 내리기">
        ▼
      </button>
    </div>
  );
}

function WireRow({ color, index, cut, selected, onClick }: { color: WiresPuzzle["wires"][number]; index: number; cut: boolean; selected?: boolean; onClick?: () => void }) {
  const info = WIRE_INFO[color];
  return (
    <button
      onClick={onClick}
      disabled={!onClick || cut}
      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${selected ? "bg-white/15 ring-2 ring-amber-300" : "hover:bg-white/5"} disabled:cursor-default`}
      aria-label={`위에서 ${index + 1}번째 ${info.name} 선${cut ? " (잘림)" : ""}`}
    >
      <span className="w-5 text-xs font-bold text-white/60">{index + 1}</span>
      <svg viewBox="0 0 200 14" className="h-5 flex-1" preserveAspectRatio="none" aria-hidden>
        <line x1={0} y1={7} x2={cut ? 88 : 200} y2={7} stroke="#9ca3af" strokeWidth={9} strokeLinecap="round" />
        <line x1={0} y1={7} x2={cut ? 88 : 200} y2={7} stroke={info.hex} strokeWidth={7} strokeDasharray={info.dash} strokeLinecap="round" />
        {cut && (
          <>
            <line x1={112} y1={7} x2={200} y2={7} stroke="#9ca3af" strokeWidth={9} strokeLinecap="round" />
            <line x1={112} y1={7} x2={200} y2={7} stroke={info.hex} strokeWidth={7} strokeDasharray={info.dash} strokeLinecap="round" />
          </>
        )}
      </svg>
      <span className="w-10 text-right text-xs font-semibold text-white/80">{info.name}</span>
      {cut && <span aria-hidden>✂️</span>}
    </button>
  );
}

function MapGrid({ p, showMark, selected, onPick }: { p: MapPuzzle; showMark: boolean; selected?: [number, number] | null; onPick?: (r: number, c: number) => void }) {
  return (
    <div className="mx-auto grid w-full max-w-[19rem] gap-1" style={{ gridTemplateColumns: `repeat(${p.size}, minmax(0, 1fr))` }}>
      {Array.from({ length: p.size * p.size }, (_, i) => {
        const r = Math.floor(i / p.size);
        const c = i % p.size;
        const lm = p.landmarks.find((l) => l.r === r && l.c === c);
        const mark = showMark && p.mark[0] === r && p.mark[1] === c;
        const opened = p.opened.some(([x, y]) => x === r && y === c);
        const sel = selected && selected[0] === r && selected[1] === c;
        const cls = onPick
          ? `rounded-md border-2 ${sel ? "border-amber-300 bg-amber-300/25" : "border-[#6b4a2b] bg-[#3a2716] hover:bg-[#4a321d]"}`
          : "rounded-sm border border-[#b9975f]/50 bg-[#e8d3a3]";
        return (
          <button
            key={i}
            onClick={onPick ? () => onPick(r, c) : undefined}
            disabled={!onPick || opened}
            className={`relative flex aspect-square items-center justify-center text-xl ${cls} disabled:cursor-default`}
            aria-label={`위에서 ${r + 1}번째 줄 왼쪽에서 ${c + 1}번째 칸${lm ? ` ${lm.name}` : ""}${mark ? " X 표시" : ""}${opened ? " 이미 열어 봄" : ""}`}
          >
            {onPick && !lm && <span className="absolute bottom-1 h-1 w-3 rounded-full bg-[#c9a06a]/70" aria-hidden />}
            {lm && <span aria-hidden>{lm.icon}</span>}
            {mark && <span className="absolute text-3xl font-black text-red-600 drop-shadow" aria-hidden>✕</span>}
            {opened && <span className="absolute text-2xl text-rose-400" aria-hidden>🚫</span>}
          </button>
        );
      })}
    </div>
  );
}

// ───────────────────────── operator panels ─────────────────────────

type Submit = (value: string) => void;

function SymbolsOperator({ p, submit }: { p: SymbolsPuzzle; submit: Submit }) {
  const [buf, setBuf] = useState<string[]>([]);
  const sound = getSplitClueEscapeSound;
  const press = (sym: string) => {
    if (buf.length >= p.seq.length) return;
    sound().play("press");
    const next = [...buf, sym];
    setBuf(next);
    if (next.length === p.seq.length) {
      submit(next.join(","));
      window.setTimeout(() => setBuf([]), 350);
    }
  };
  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-center text-xs text-white/70">동료가 말해 주는 순서대로 그림을 누르세요. 다 누르면 자동으로 열어 봐요.</p>
      <div className="flex gap-1.5" aria-label="입력한 그림">
        {p.seq.map((_, i) => (
          <span key={i} className={`flex h-11 w-11 items-center justify-center rounded-lg border-2 text-2xl ${buf[i] ? "border-amber-300 bg-amber-300/15" : "border-dashed border-white/25"}`}>
            {buf[i] ?? <span className="text-xs text-white/40">{i + 1}</span>}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {p.keypad.map((sym) => (
          <button key={sym} onClick={() => press(sym)} className="flex h-16 w-16 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-4xl shadow transition hover:bg-white/20 active:scale-95 sm:h-[4.5rem] sm:w-[4.5rem]">
            {sym}
          </button>
        ))}
      </div>
      <button onClick={() => setBuf((b) => b.slice(0, -1))} disabled={!buf.length} className={`${BTN} border border-white/20 text-white/80`}>
        ⌫ 하나 지우기
      </button>
    </div>
  );
}

function WiresOperator({ p, submit }: { p: WiresPuzzle; submit: Submit }) {
  const [sel, setSel] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-white/70">
        전선이 <b className="text-amber-200">{p.wires.length}가닥</b>이에요. 색과 순서를 동료에게 알려 주고, 설명서가 가리키는 선 <b>하나만</b> 자르세요.
      </p>
      <div className="rounded-xl border-4 border-[#475569] bg-[#0f172a] p-2">
        {p.wires.map((w, i) => (
          <WireRow key={i} color={w} index={i} cut={p.cut.includes(i)} selected={sel === i} onClick={() => setSel(i)} />
        ))}
      </div>
      <button onClick={() => sel !== null && submit(String(sel))} disabled={sel === null || p.cut.includes(sel)} className={`${BTN} bg-rose-500 text-white hover:bg-rose-400`}>
        ✂️ {sel === null ? "자를 선을 고르세요" : `위에서 ${sel + 1}번째 선 자르기`}
      </button>
    </div>
  );
}

function MapOperator({ p, submit }: { p: MapPuzzle; submit: Submit }) {
  const [sel, setSel] = useState<[number, number] | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-white/70">서랍이 {p.size}×{p.size}로 놓여 있어요. 지도를 가진 동료의 설명을 듣고 보물이 든 서랍 하나를 여세요.</p>
      <MapGrid p={p} showMark={false} selected={sel} onPick={(r, c) => setSel([r, c])} />
      <button onClick={() => sel && submit(`${sel[0]},${sel[1]}`)} disabled={!sel} className={`${BTN} bg-amber-500 text-black hover:bg-amber-400`}>
        🗄️ {sel ? `위에서 ${sel[0] + 1}번째 줄 · 왼쪽에서 ${sel[1] + 1}번째 서랍 열기` : "열 서랍을 고르세요"}
      </button>
    </div>
  );
}

function CodeOperator({ p, submit }: { p: CodePuzzle; submit: Submit }) {
  const [digits, setDigits] = useState<number[]>(() => p.code.map(() => 0));
  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-center text-xs text-white/70">모두의 단서를 합치면 {p.code.length}자리 번호가 딱 하나로 정해져요. 다이얼을 맞추고 여세요.</p>
      <div className="flex gap-2">
        {digits.map((d, i) => (
          <DigitWheel key={i} value={d} onChange={(v) => setDigits((ds) => ds.map((x, k) => (k === i ? v : x)))} label={<span className="text-[10px] text-white/60">{ORD[i]}</span>} />
        ))}
      </div>
      <button onClick={() => submit(digits.join(""))} className={`${BTN} w-full bg-amber-500 text-black hover:bg-amber-400`}>
        🔓 {digits.join("")} 으로 열기
      </button>
    </div>
  );
}

function ClockOperator({ submit }: { submit: Submit }) {
  const [h, setH] = useState(12);
  const [m, setM] = useState(0);
  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-center text-xs text-white/70">시계를 봐 둔 동료와 쪽지를 가진 동료의 말을 합쳐 <b>진짜 시각</b>으로 바늘을 맞추세요.</p>
      <AnalogClock h={h} m={m} size={140} />
      <div className="flex items-center gap-3">
        <div className="flex flex-col items-center gap-1">
          <span className="text-[11px] text-white/60">시</span>
          <div className="flex items-center gap-1">
            <button onClick={() => setH((x) => (x === 1 ? 12 : x - 1))} className="h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20" aria-label="한 시간 전">
              −
            </button>
            <span className="w-10 text-center text-2xl font-black tabular-nums">{h}</span>
            <button onClick={() => setH((x) => (x === 12 ? 1 : x + 1))} className="h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20" aria-label="한 시간 뒤">
              +
            </button>
          </div>
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-[11px] text-white/60">분</span>
          <div className="flex items-center gap-1">
            <button onClick={() => setM((x) => (x + 55) % 60)} className="h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20" aria-label="5분 전">
              −
            </button>
            <span className="w-10 text-center text-2xl font-black tabular-nums">{String(m).padStart(2, "0")}</span>
            <button onClick={() => setM((x) => (x + 5) % 60)} className="h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20" aria-label="5분 뒤">
              +
            </button>
          </div>
        </div>
      </div>
      <button onClick={() => submit(`${h}:${m}`)} className={`${BTN} w-full bg-amber-500 text-black hover:bg-amber-400`}>
        🕰️ {fmtTime({ h, m })}으로 맞추기
      </button>
    </div>
  );
}

function DoorOperator({ p, submit }: { p: DoorPuzzle; submit: Submit }) {
  const [digits, setDigits] = useState<number[]>(() => p.order.map(() => 0));
  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-center text-xs text-white/70">문에 모양이 새겨져 있어요. 모두가 모은 🗝️ 열쇠 조각(모양 = 숫자)을 이 순서대로 맞추세요.</p>
      <div className="flex flex-wrap justify-center gap-2 rounded-2xl border-4 border-[#78350f] bg-[#451a03] p-3">
        {p.order.map((shape, i) => (
          <DigitWheel
            key={i}
            value={digits[i]}
            onChange={(v) => setDigits((ds) => ds.map((x, k) => (k === i ? v : x)))}
            accent={SHAPES[shape].color}
            label={
              <span title={SHAPES[shape].name}>
                {SHAPES[shape].glyph}
                <span className="block text-[9px] font-semibold text-white/70">{SHAPES[shape].name}</span>
              </span>
            }
          />
        ))}
      </div>
      <button onClick={() => submit(digits.join(""))} className={`${BTN} w-full bg-emerald-500 text-black hover:bg-emerald-400`}>
        🚪 탈출문 열기
      </button>
    </div>
  );
}

// ───────────────────────── clue views ─────────────────────────

function renderClue(s: EscapeState, p: Puzzle, seat: SeatIndex, onShare: (t: string) => void): ReactNode {
  switch (p.kind) {
    case "symbols": {
      const part = p.parts.find((x) => x.seat === seat);
      if (!part) return null;
      return (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-white/70">그림의 순서를 조작 담당에게 <b>말로</b> 설명하세요. 키패드엔 닮은 그림이 섞여 있어요!</p>
          <div className="flex flex-wrap justify-center gap-2">
            {p.seq.map((sym, i) => {
              const mine = part.positions.includes(i);
              return (
                <div key={i} className={`flex h-20 w-16 flex-col items-center justify-center rounded-lg border-4 ${mine ? "border-[#b08d57] bg-[#f5ecd7]" : "border-white/10 bg-white/5"}`}>
                  <span className={`text-[10px] font-bold ${mine ? "text-[#5b4630]" : "text-white/40"}`}>{i + 1}번째</span>
                  <span className="text-4xl">{mine ? sym : <span className="text-2xl text-white/30">?</span>}</span>
                </div>
              );
            })}
          </div>
        </div>
      );
    }
    case "wires": {
      const h = p.pageHolders.find((x) => x.seat === seat);
      if (!h) return null;
      return (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-white/70">조작 담당에게 전선이 몇 가닥인지 먼저 물어보세요. 해당 가닥 수의 설명서에서 <b>위에서부터 처음 맞는 규칙 하나</b>만 따라요.</p>
          {h.pages.map((i) => {
            const page = p.pages[i];
            const lines = [...page.rules.map((r, k) => `${k + 1}) ${wireRuleText(r)}`), `${page.rules.length + 1}) ${wireFallbackText(page)}`];
            return (
              <div key={i} className="rounded-xl bg-[#dbeafe] p-2.5 text-[13px] text-[#0f172a] shadow">
                <div className="mb-1 flex items-center justify-between gap-2 font-black">
                  <span>📘 전선 {page.count}가닥일 때</span>
                  <span className="[&_button]:border-[#0f172a]/30 [&_button]:text-[#0f172a]">
                    <ShareButton text={`📘 ${page.count}가닥 설명서: ${lines.join(" / ")}`} onShare={onShare} />
                  </span>
                </div>
                <ol className="space-y-0.5">
                  {lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ol>
              </div>
            );
          })}
        </div>
      );
    }
    case "map": {
      const note = p.notes.find((n) => n.seat === seat);
      if (p.viewer !== seat && !note) return null;
      return (
        <div className="flex flex-col gap-2">
          {p.viewer === seat && (
            <>
              <p className="text-xs text-white/70">보물 지도예요. ✕ 표시가 서랍장의 어느 칸인지 그림을 기준으로 설명하세요.</p>
              <MapGrid p={p} showMark />
            </>
          )}
          {note && <NoteCard text={mapNoteText(note)} onShare={onShare} />}
        </div>
      );
    }
    case "code": {
      const mine = p.clues.filter((c) => c.seat === seat);
      if (!mine.length) return null;
      return (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-white/70">내 숫자 단서예요. 혼자선 못 풀어요 — 모두의 단서를 모으세요.</p>
          {mine.map((c) => (
            <div key={c.text} className="flex items-center justify-between gap-2 rounded-xl bg-[#fef3c7] px-3 py-2 text-sm font-semibold text-[#3b2a1a]">
              <span>🔢 {c.text}</span>
              <span className="[&_button]:border-[#3b2a1a]/30 [&_button]:text-[#3b2a1a]">
                <ShareButton text={`🔢 ${c.text}`} onShare={onShare} />
              </span>
            </div>
          ))}
        </div>
      );
    }
    case "clock": {
      const note = p.notes.find((n) => n.seat === seat);
      if (p.viewer !== seat && !note) return null;
      return (
        <div className="flex flex-col items-center gap-2">
          {p.viewer === seat && (
            <>
              <p className="text-xs text-white/70">벽에 걸린 시계예요. 바늘이 가리키는 시각을 설명하세요.</p>
              <AnalogClock h={p.shown.h} m={p.shown.m} size={170} />
            </>
          )}
          {note && <NoteCard text={clockNoteText(note)} onShare={onShare} />}
        </div>
      );
    }
    case "door": {
      const mine = fragmentsRevealed(s).filter((f) => f.seat === seat);
      if (!mine.length) return null;
      return (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-white/70">지금까지 모은 내 열쇠 조각이에요. 문의 순서는 조작 담당만 볼 수 있어요.</p>
          <FragmentChips frags={mine} onShare={onShare} />
        </div>
      );
    }
  }
}

function FragmentChips({ frags, onShare }: { frags: ReturnType<typeof fragmentsRevealed>; onShare?: (t: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {frags.map((f) => (
        <span key={f.shape} className="flex items-center gap-1 rounded-full border border-white/15 bg-black/40 px-2.5 py-1 text-sm font-bold">
          <span style={{ color: SHAPES[f.shape].color }}>{SHAPES[f.shape].glyph}</span>
          <span className="text-[11px] text-white/70">{SHAPES[f.shape].name}</span>= <span className="text-amber-200">{f.digit}</span>
        </span>
      ))}
      {onShare && frags.length > 0 && <ShareButton text={`🗝️ 내 조각: ${frags.map((f) => `${SHAPES[f.shape].glyph}${SHAPES[f.shape].name}=${f.digit}`).join(", ")}`} onShare={onShare} />}
    </div>
  );
}

// ───────────────────────── log line ─────────────────────────

function logText(e: LogEntry, s: EscapeState, nameOf: (seat: SeatIndex) => string): string | null {
  const pen = e.penaltyMs ? ` (−${Math.round(e.penaltyMs / 1000)}초)` : "";
  const dev = e.stage !== undefined ? THEMES[s.theme].names[s.puzzles[e.stage].kind] : "";
  switch (e.kind) {
    case "start":
      return `${THEMES[s.theme].emoji} ${THEMES[s.theme].intro}`;
    case "solve":
      return `🔓 ${dev} 열림! (${nameOf(e.seat!)})`;
    case "wrong":
      return `❌ ${dev} — 틀렸어요${pen}`;
    case "hint":
      return `💡 ${nameOf(e.seat!)}님이 힌트를 썼어요${pen}`;
    case "fragment":
      return `🗝️ ${nameOf(e.seat!)}님이 열쇠 조각을 주웠어요`;
    case "escape":
      return "🎉 탈출 성공!";
    case "timeUp":
      return "⌛ 시간이 다 됐어요…";
  }
}

// ───────────────────────── board ─────────────────────────

export default function SplitClueEscapeBoard({ state, viewerSeat, names, connectedSeats, isHost, clockOffset, onAction, onShare, onGameEnd, onRulebook, chat }: SplitClueEscapeBoardProps) {
  const sound = getSplitClueEscapeSound;
  const remaining = useRemaining(state, clockOffset);
  const over = state.phase === "gameOver";
  useSoundCues(state, sound, escapeSoundCues);
  useSuiteBgm(sound, !over, escapeIntensity(remaining, over));

  const theme = THEMES[state.theme];
  const spec = DIFFICULTY[state.options.difficulty];
  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const hostNow = () => Date.now() + clockOffset;

  // ── time-up: the host calls it; anyone else after a grace in case the host is gone ──
  const timeUpSentRef = useRef(-1);
  useEffect(() => {
    if (over || remaining > 0 || timeUpSentRef.current === state.step) return;
    if (isHost || remaining <= -4000) {
      timeUpSentRef.current = state.step;
      onAction({ type: "timeUp", at: Date.now() + clockOffset });
    }
  }, [remaining, over, isHost, state.step, onAction, clockOffset]);

  // ── last-10-seconds tick ──
  const sec = Math.ceil(remaining / 1000);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (over || sec > 10 || sec <= 0 || tickRef.current === sec) return;
    tickRef.current = sec;
    sound().play("tick");
  }, [sec, over, sound]);

  // ── coach card ──
  const [coach, setCoach] = useState(() => {
    try {
      return typeof window !== "undefined" && !window.localStorage.getItem(COACH_KEY);
    } catch {
      return false;
    }
  });
  const closeCoach = () => {
    setCoach(false);
    try {
      window.localStorage.setItem(COACH_KEY, "1");
    } catch {
      /* private mode */
    }
  };

  // ── hint: two taps to confirm ──
  const [hintArmed, setHintArmed] = useState<number | null>(null);
  useEffect(() => {
    if (hintArmed === null) return;
    const id = window.setTimeout(() => setHintArmed(null), 3000);
    return () => window.clearTimeout(id);
  }, [hintArmed]);

  if (over) return <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />;

  const p = state.puzzles[state.stage];
  const iOperate = p.operator === viewerSeat;
  const submit: Submit = (value) => onAction({ type: "answer", seat: viewerSeat, stage: state.stage, value, at: hostNow() });
  const hints = hintTexts(state, state.stage);
  const canHint = state.hintsLeft > 0 && state.hintsUsed[state.stage] < maxHints(p);
  const myFrags = fragmentsRevealed(state).filter((f) => f.seat === viewerSeat);
  const clue = renderClue(state, p, viewerSeat, onShare);
  const recent = state.log.slice(-4).reverse();
  const low = remaining < 60_000;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl p-2 text-white sm:p-3" style={{ background: theme.bg }}>
      <style>{`@keyframes sce-pulse{0%,100%{opacity:.55}50%{opacity:1}}`}</style>
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl" aria-hidden>
            {theme.emoji}
          </span>
          <span className="truncate">{theme.name}</span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold">{spec.label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-3 py-1 text-base font-black tabular-nums ${low ? "bg-rose-600" : "bg-black/40"}`} style={low ? { animation: "sce-pulse 1s infinite" } : undefined} aria-label={`남은 시간 ${mmss(remaining)}`}>
            ⏳ {mmss(remaining)}
          </span>
          <SuiteSoundHud suite={sound} icon={theme.emoji} label="째깍째깍" preview="unlock" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* device track */}
      <ol className="grid grid-cols-6 gap-1" aria-label="장치 진행">
        {state.puzzles.map((q, i) => {
          const done = i < state.stage;
          const cur = i === state.stage;
          return (
            <li key={i} className={`flex flex-col items-center rounded-lg px-0.5 py-1 text-center ${cur ? "bg-white/15 ring-2" : done ? "bg-emerald-500/20" : "bg-black/30"}`} style={cur ? { boxShadow: `0 0 0 2px ${theme.accent}` } : undefined}>
              <span className="text-lg leading-none">{done ? "🔓" : cur ? theme.icons[q.kind] : "🔒"}</span>
              <span className={`mt-0.5 line-clamp-2 text-[9px] leading-tight sm:text-[10px] ${cur ? "font-bold" : "text-white/60"}`}>{theme.names[q.kind]}</span>
            </li>
          );
        })}
      </ol>

      {coach && (
        <div className="rounded-2xl border border-amber-200/40 bg-amber-200/10 p-3 text-xs">
          <div className="mb-1 flex items-center justify-between font-bold">
            <span>🔰 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-white/10 px-2 py-0.5 text-[11px]">
              알겠어요
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-white/85">
            <li>장치마다 <b>🔧 조작 담당</b> 한 명만 답을 넣을 수 있어요.</li>
            <li>단서는 <b>다른 사람 화면</b>에 나뉘어 있어요 — 채팅으로 설명해 주세요.</li>
            <li>틀리거나 💡 힌트를 쓰면 시간이 깎여요. 장치를 열면 누군가 🗝️ 열쇠 조각을 얻어요 — 마지막 문에 필요해요!</li>
          </ol>
        </div>
      )}

      <div className="grid gap-2.5 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="flex min-w-0 flex-col gap-2.5">
          {/* role banner */}
          <div className={`rounded-2xl px-3 py-2 text-sm font-bold ${iOperate ? "bg-amber-400 text-black" : "bg-sky-500/25"}`}>
            {theme.icons[p.kind]} {state.stage + 1}/6 · {theme.names[p.kind]} —{" "}
            {iOperate ? "🔧 이번엔 내가 조작 담당! 동료의 설명을 듣고 입력하세요" : `🔎 나는 단서 담당 · 조작은 ${nameOf(p.operator)}님`}
          </div>

          {/* the device */}
          {iOperate && (
            <div className={PANEL}>
              <div className={H}>🔧 {theme.names[p.kind]}</div>
              {p.kind === "symbols" && <SymbolsOperator key={state.stage} p={p} submit={submit} />}
              {p.kind === "wires" && <WiresOperator key={state.stage} p={p} submit={submit} />}
              {p.kind === "map" && <MapOperator key={state.stage} p={p} submit={submit} />}
              {p.kind === "code" && <CodeOperator key={state.stage} p={p} submit={submit} />}
              {p.kind === "clock" && <ClockOperator key={state.stage} submit={submit} />}
              {p.kind === "door" && <DoorOperator key={state.stage} p={p} submit={submit} />}
            </div>
          )}
          {clue ? (
            <div className={PANEL}>
              <div className={H}>🔎 내 단서</div>
              {clue}
            </div>
          ) : (
            !iOperate && (
              <div className={`${PANEL} text-center text-sm text-white/75`}>
                이번 장치엔 내 화면에 단서가 없어요. 🗨️ 채팅으로 동료들의 설명을 정리해 주거나 💡 힌트 쓸지 같이 정해요!
              </div>
            )
          )}

          {/* who holds what */}
          <div className={PANEL}>
            <div className={H}>
              <span>👥 누가 뭘 갖고 있나</span>
              <span className="text-[10px] font-normal text-white/55">조작 담당은 장치마다 바뀌어요</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {Array.from({ length: state.playerCount }, (_, seat) => (
                <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${seat === p.operator ? "border-amber-300 bg-amber-300/10" : "border-white/10 bg-black/25"}`}>
                  <div className="flex items-center gap-1 font-bold">
                    <span className="truncate">{nameOf(seat)}{seat === viewerSeat ? " (나)" : ""}</span>
                    {!connectedSeats.has(seat) && <span title="연결 끊김">📡</span>}
                  </div>
                  <div className="text-white/70">{holdingsOf(state, state.stage, seat).join(" · ") || "—"}</div>
                </div>
              ))}
            </div>
          </div>

          {/* hints + fragments */}
          <div className={PANEL}>
            <div className={H}>
              <span>💡 힌트 (남은 {state.hintsLeft}개 · 한 번에 −{spec.penaltyMs / 1000}초)</span>
              <button
                onClick={() => {
                  if (!canHint) return;
                  if (hintArmed === state.stage) {
                    setHintArmed(null);
                    onAction({ type: "hint", seat: viewerSeat, stage: state.stage, at: hostNow() });
                  } else setHintArmed(state.stage);
                }}
                disabled={!canHint}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${hintArmed === state.stage ? "bg-rose-500 text-white" : "bg-white/15 text-white hover:bg-white/25"} disabled:opacity-40`}
              >
                {hintArmed === state.stage ? "한 번 더 누르면 사용" : "힌트 쓰기"}
              </button>
            </div>
            {hints.length ? (
              <ul className="space-y-0.5 text-sm text-amber-100">
                {hints.map((h) => (
                  <li key={h}>💡 {h}</li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-white/55">힌트는 모두에게 보이고, 정답의 일부를 한 조각씩 알려줘요.</p>
            )}
            <div className="mt-2 border-t border-white/10 pt-2">
              <div className="mb-1 text-[11px] font-bold text-white/70">🗝️ 내 열쇠 조각 ({myFrags.length})</div>
              {myFrags.length ? <FragmentChips frags={myFrags} /> : <p className="text-[11px] text-white/50">장치를 열 때마다 누군가 조각을 얻어요.</p>}
            </div>
          </div>
        </div>

        {/* chat + log */}
        <div className="flex min-w-0 flex-col gap-2">
          <div className="h-[22rem] rounded-2xl border border-white/10 bg-black/40 p-2 light:bg-white lg:h-[30rem]">{chat}</div>
          <ul className="rounded-2xl bg-black/30 p-2 text-[11px] text-white/75" aria-live="polite">
            {recent.map((e) => {
              const t = logText(e, state, nameOf);
              return t ? <li key={e.seq}>{t}</li> : null;
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── results ─────────────────────────

function answerLabel(s: EscapeState, i: number): string {
  const p = s.puzzles[i];
  switch (p.kind) {
    case "symbols":
      return p.seq.join(" ");
    case "wires":
      return `위에서 ${p.answer + 1}번째 ${WIRE_INFO[p.wires[p.answer]].name} 선`;
    case "map":
      return `위 ${p.answer[0] + 1}줄 · 왼쪽 ${p.answer[1] + 1}칸`;
    case "code":
      return p.code.join("");
    case "clock":
      return fmtTime(p.answer);
    case "door":
      return doorCode(s).join("");
  }
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: EscapeState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const theme = THEMES[state.theme];
  const escaped = state.outcome === "escaped";
  const st = stars(state);
  const used = Math.min(state.timeLimitMs, state.penaltyMs + (state.finishedAt ?? 0));
  return (
    <div className="flex flex-col gap-3 rounded-3xl p-3 text-white sm:p-4" style={{ background: theme.bg }}>
      <div className="text-center">
        <div className="text-5xl">{escaped ? "🎉" : "⌛"}</div>
        <h2 className="mt-1 text-xl font-black">{escaped ? "탈출 성공!" : "시간 초과… 탈출 실패"}</h2>
        <p className="mt-1 text-sm text-white/75">{escaped ? theme.outro : `${state.solvedAt.length}/6개 장치를 열었어요. 다음엔 더 빨리!`}</p>
        {escaped && (
          <div className="mt-2 text-3xl tracking-widest" aria-label={`별 ${st}개`}>
            {"★".repeat(st)}
            <span className="text-white/25">{"★".repeat(3 - st)}</span>
          </div>
        )}
        <p className="mt-1 text-xs text-white/60">
          {DIFFICULTY[state.options.difficulty].label} · 걸린 시간(벌점 포함) {mmss(used)} / {mmss(state.timeLimitMs)} · 오답 {state.wrong.reduce((a, b) => a + b, 0)}번 · 힌트 {state.hintsUsed.reduce((a, b) => a + b, 0)}개
        </p>
      </div>
      <div className={PANEL}>
        <div className={H}>🔍 정답 공개</div>
        <ol className="space-y-1 text-sm">
          {state.puzzles.map((p, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-black/25 px-2 py-1">
              <span>
                {i < state.solvedAt.length ? "🔓" : "🔒"} {theme.icons[p.kind]} {theme.names[p.kind]} <span className="text-[11px] text-white/55">· 조작 {nameOf(p.operator)}{p.operator === viewerSeat ? "(나)" : ""}</span>
              </span>
              <span className="font-bold text-amber-200">
                {answerLabel(state, i)}
                {i < state.solvedAt.length && <span className="ml-1.5 text-[11px] font-normal text-white/55">{mmss(state.solvedAt[i])}</span>}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <button onClick={onGameEnd} className="w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

