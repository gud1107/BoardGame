"use client";

import { useEffect, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  boardScore,
  computeRankings,
  deadEnds,
  firstClaimRound,
  LANDMARKS,
  LINK_POINTS,
  maskOf,
  movesNeeded,
  networks,
  opensOrderAt,
  orderPoints,
  pendingSeats,
  scoreOf,
  SHAPES,
  SIZE,
  TUNING,
  withMoves,
  type Cell,
  type DeadEnd,
  type EngineAction,
  type GameState,
  type Move,
  type Order,
  type Seat,
  type Shape,
} from "./engine";
import { alleyIntensity, alleySoundCuesFor, getAlleyMapSound } from "./alleyMapSound";

export interface AlleyMapBoardProps {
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

const PANEL = "rounded-2xl border border-white/10 bg-[#1b2230]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-sky-100/85";

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

const lm = (id: number) => LANDMARKS[id];
const orderLabel = (o: Order) => `${lm(o.a).emoji} ${lm(o.a).name} ↔ ${lm(o.b).emoji} ${lm(o.b).name}`;

// ───────────────────────── drawing ─────────────────────────

const SIDE_VEC: [number, number, number][] = [
  [1, 0, -1],
  [2, 1, 0],
  [4, 0, 1],
  [8, -1, 0],
];

function RoadGlyph({ x, y, mask, gate, tone }: { x: number; y: number; mask: number; gate: boolean; tone: "ink" | "draft" | "ghost" }) {
  const cx = x + 0.5;
  const cy = y + 0.5;
  const color = tone === "ink" ? "#334155" : tone === "draft" ? "#2563eb" : "#64748b";
  const opacity = tone === "ghost" ? 0.45 : 1;
  return (
    <g opacity={opacity} pointerEvents="none">
      {SIDE_VEC.filter(([b]) => mask & b).map(([b, dx, dy]) => (
        <line key={b} x1={cx} y1={cy} x2={cx + dx * 0.5} y2={cy + dy * 0.5} stroke={color} strokeWidth={0.34} strokeLinecap={gate ? "butt" : "round"} />
      ))}
      {SIDE_VEC.filter(([b]) => mask & b).map(([b, dx, dy]) => (
        <line key={`d${b}`} x1={cx + dx * 0.08} y1={cy + dy * 0.08} x2={cx + dx * 0.5} y2={cy + dy * 0.5} stroke="#f8fafc" strokeWidth={0.04} strokeDasharray="0.08 0.08" />
      ))}
      {gate && <rect x={cx - 0.17} y={cy - 0.17} width={0.34} height={0.34} rx={0.05} fill="#b45309" stroke="#fde68a" strokeWidth={0.04} />}
    </g>
  );
}

function DeadEndMark({ d }: { d: DeadEnd }) {
  const v = SIDE_VEC.find(([b]) => b === d.side)!;
  const [r, c] = [Math.floor(d.cell / SIZE), d.cell % SIZE];
  const x = c + 0.5 + v[1] * 0.4;
  const y = r + 0.5 + v[2] * 0.4;
  const k = 0.06;
  return (
    <g>
      <circle cx={x} cy={y} r={0.12} fill={d.kind === "empty" ? "#f59e0b" : "#e11d48"} stroke="#fff" strokeWidth={0.025} />
      <line x1={x - k} y1={y - k} x2={x + k} y2={y + k} stroke="#fff" strokeWidth={0.035} />
      <line x1={x - k} y1={y + k} x2={x + k} y2={y - k} stroke="#fff" strokeWidth={0.035} />
    </g>
  );
}

interface MapSvgProps {
  board: Cell[];
  draftCells?: Set<number>;
  ghost?: { cell: number; mask: number; gate: boolean } | null;
  showDead?: boolean;
  /** cells to outline (this round's roads on mini maps) */
  fresh?: Set<number>;
  onCell?: (cell: number) => void;
  onHover?: (cell: number | null) => void;
  label: string;
  className?: string;
}

function MapSvg({ board, draftCells, ghost, showDead, fresh, onCell, onHover, label, className }: MapSvgProps) {
  const dead = showDead ? deadEnds(board) : [];
  return (
    <svg viewBox={`-0.06 -0.06 ${SIZE + 0.12} ${SIZE + 0.12}`} className={className} role="img" aria-label={label} onMouseLeave={() => onHover?.(null)}>
      <rect x={-0.06} y={-0.06} width={SIZE + 0.12} height={SIZE + 0.12} rx={0.18} fill="#efe6d2" />
      {board.map((x, cell) => {
        const r = Math.floor(cell / SIZE);
        const c = cell % SIZE;
        const interactive = !!onCell && (!x || draftCells?.has(cell));
        return (
          <g key={cell}>
            <rect
              x={c + 0.03}
              y={r + 0.03}
              width={0.94}
              height={0.94}
              rx={0.08}
              fill={x?.t === "lm" ? "#fff7e6" : fresh?.has(cell) ? "#dbeafe" : "#f7f1e3"}
              stroke={draftCells?.has(cell) ? "#2563eb" : "#d6c7a5"}
              strokeWidth={draftCells?.has(cell) ? 0.06 : 0.02}
              className={interactive ? "cursor-pointer" : undefined}
              onClick={interactive ? () => onCell?.(cell) : undefined}
              onMouseEnter={onHover ? () => onHover(cell) : undefined}
            >
              <title>{x?.t === "lm" ? `${lm(x.id).emoji} ${lm(x.id).name}` : x?.t === "road" ? `${SHAPES[x.shape].name}` : `${r + 1}행 ${c + 1}열 빈칸`}</title>
            </rect>
            {x?.t === "road" && <RoadGlyph x={c} y={r} mask={x.mask} gate={x.shape === "gate"} tone={draftCells?.has(cell) ? "draft" : "ink"} />}
            {x?.t === "lm" && (
              <>
                <circle cx={c + 0.5} cy={r + 0.5} r={0.4} fill="#fff" stroke="#b45309" strokeWidth={0.05} pointerEvents="none" />
                <text x={c + 0.5} y={r + 0.54} fontSize={0.5} textAnchor="middle" dominantBaseline="middle" pointerEvents="none">
                  {lm(x.id).emoji}
                </text>
              </>
            )}
          </g>
        );
      })}
      {ghost && board[ghost.cell] === null && (
        <g pointerEvents="none">
          <RoadGlyph x={ghost.cell % SIZE} y={Math.floor(ghost.cell / SIZE)} mask={ghost.mask} gate={ghost.gate} tone="ghost" />
        </g>
      )}
      {dead.map((d, i) => (
        <g key={i} pointerEvents="none">
          <DeadEndMark d={d} />
        </g>
      ))}
    </svg>
  );
}

function ShapeChip({ shape, rot, size = 40 }: { shape: Shape; rot: number; size?: number }) {
  return (
    <svg viewBox="0 0 1 1" width={size} height={size} aria-hidden>
      <rect x={0.02} y={0.02} width={0.96} height={0.96} rx={0.14} fill="#f7f1e3" />
      <RoadGlyph x={0} y={0} mask={maskOf(shape, rot)} gate={shape === "gate"} tone="ink" />
    </svg>
  );
}

// ───────────────────────── board ─────────────────────────

function roundLines(v: GameState, nameOf: (s: Seat) => string): string[] {
  const rec = v.last;
  if (!rec) return [];
  const out: string[] = [];
  for (const seat of rec.auto) out.push(`⏱ ${nameOf(seat)} 시간 초과 — 자동으로 그렸어요`);
  for (const c of rec.claims) out.push(`🛵 ${nameOf(c.seat)}: ${orderLabel(v.orders[c.order])} 배달 완료 ⭐+${c.points}${c.points > 1 ? " (1등!)" : ""}`);
  out.push(`🗺️ ${rec.round}라운드 그림 공개`);
  return out;
}

export default function AlleyMapBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: AlleyMapBoardProps) {
  const sound = getAlleyMapSound;
  useSoundCues(v, sound, alleySoundCuesFor(me));
  useSuiteBgm(sound, v.phase !== "ended", alleyIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(v);
  const myPending = pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;

  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myPending, secLeft, sound]);

  // running log (each round change carries one record)
  const [log, setLog] = useState<{ k: string; text: string }[]>([]);
  const [loggedStage, setLoggedStage] = useState(-1);
  if (v.stage !== loggedStage) {
    setLoggedStage(v.stage);
    const lines: string[] = [];
    if (v.last) lines.push(...roundLines(v, nameOf));
    if (v.phase === "place") {
      lines.push(`🎲 ${v.round}라운드 주사위: ${v.dice.map((d) => `${SHAPES[d].glyph} ${SHAPES[d].name}`).join(" · ")}`);
      if (v.round > 1 && opensOrderAt(v.round)) lines.push(`🛵 새 배달 주문: ${orderLabel(v.orders[v.orders.length - 1])}`);
    }
    if (lines.length) setLog((prev) => [...lines.reverse().map((text, i) => ({ k: `${v.stage}-${i}`, text })), ...prev].slice(0, 16));
  }

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#24324a] via-[#151c29] to-[#0b0f17] p-2 text-white sm:p-3">
      <style>{`@keyframes am-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}`}</style>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🗺️</span>
          골목 지도 그리기
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-sky-100">
            🎲 {Math.min(v.round, v.options.rounds)}/{v.options.rounds}라운드
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase !== "ended" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="🗺️" label="Chalk Alley" preview="link" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {v.round === 1 && v.phase === "place" && <CoachCard />}

      {v.phase === "place" && <MyMap key={v.stage} v={v} me={me} myPending={myPending} onPlace={(moves) => onAction({ type: "PLACE", seat: me, stage: v.stage, moves })} />}
      {v.phase === "ended" && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      <OrdersPanel v={v} me={me} />

      {v.seatCount > 1 && (
        <div className={PANEL}>
          <div className={H}>
            <span>👥 동네 지도들</span>
            <span className="font-normal text-white/55">이번 라운드 그림은 모두 확정되면 공개</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {v.boards.map((b, seat) => {
              const fresh = new Set(v.last ? v.last.placed[seat]?.map((m) => m.cell) : []);
              const sc = scoreOf(v, seat);
              return (
                <div key={seat} className={`flex flex-col gap-1 rounded-xl border p-1.5 ${seat === me ? "border-sky-300/60 bg-sky-400/10" : "border-white/10 bg-black/20"}`}>
                  <div className="flex items-center justify-between gap-1 text-[11px] font-bold">
                    <span className="flex min-w-0 items-center gap-1">
                      <SeatDot seat={seat} />
                      <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 tabular-nums">
                      {v.phase === "place" && <span className="text-[10px]">{pending.includes(seat) ? "🤔" : "✔"}</span>}
                      <b className="rounded-md bg-white/10 px-1">⭐{sc.total}</b>
                    </span>
                  </div>
                  <MapSvg board={b} fresh={fresh} showDead={v.phase === "ended"} label={`${nameOf(seat)}의 지도`} className="w-full" />
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {log.length === 0 && <li className="text-white/50">연필을 깎았어요.</li>}
          {log.map((l, i) => (
            <li key={l.k} className={i === 0 ? "animate-[am-in_0.3s_ease-out] font-semibold text-white" : ""}>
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
    <div className="rounded-2xl border border-sky-300/40 bg-sky-400/10 p-2.5 text-[12px] text-sky-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🗺️ 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>매 라운드 주사위 2개가 나온 모양의 길을 <b>둘 다</b> 내 지도 빈칸에 그려요. 놓은 칸을 다시 누르면 돌아가요.</li>
        <li>길이 이어진 랜드마크가 많을수록 점수 폭발: 2곳 3 · 3곳 6 · 4곳 10 · 5곳 15 · 6곳 21 · 7곳 28.</li>
        <li>🛵 배달 주문의 두 곳을 가장 먼저 이으면 ⭐{TUNING.orderFirst}, 나중이면 ⭐{TUNING.orderLater}.</li>
        <li>
          🚧 어디로도 안 이어지는 길 끝(지도 밖·빈칸·막힌 옆면)은 하나에 −{TUNING.deadEnd}. <span className="text-amber-200">주황 ✕</span>는 아직 고칠 수 있고 <span className="text-rose-300">빨강 ✕</span>는 막혔어요. 🚪 대문은 길을 닫아 줘요.
        </li>
      </ul>
    </div>
  );
}

function MyMap({ v, me, myPending, onPlace }: { v: GameState; me: Seat; myPending: boolean; onPlace: (moves: Move[]) => void }) {
  const sound = getAlleyMapSound;
  const need = movesNeeded(v, me);
  const submitted = v.pending[me];
  const [draft, setDraft] = useState<Move[]>([]);
  const [rots, setRots] = useState<number[]>(() => v.dice.map(() => 0));
  const [active, setActive] = useState<number | null>(need > 0 ? 0 : null);
  const [hover, setHover] = useState<number | null>(null);

  const moves = submitted ?? draft;
  const board = withMoves(v.boards[me], v.dice, moves, v.round);
  const draftCells = new Set(moves.map((m) => m.cell));
  const placedDice = new Set(moves.map((m) => m.die));
  const sc = boardScore(board, orderPoints(v, me));
  const nets = networks(board);
  const linkedNow = nets.reduce((a, n) => Math.max(a, n.landmarks.length), 0);
  // orders this drawing would finish now
  const willClaim = v.orders.filter((o) => !o.claims[me] && nets.some((n) => n.landmarks.includes(o.a) && n.landmarks.includes(o.b)));
  const claimPts = willClaim.reduce((a, o) => a + (firstClaimRound(o) ? TUNING.orderLater : TUNING.orderFirst), 0);
  const editable = myPending && !submitted;

  const nextFree = (placed: Set<number>) => {
    for (let d = 0; d < need; d++) if (!placed.has(d)) return d;
    return null;
  };

  const onCell = (cell: number) => {
    if (!editable) return;
    const at = draft.findIndex((m) => m.cell === cell);
    if (at >= 0) {
      // tap a drawn road again → turn it
      const m = draft[at];
      const turns = SHAPES[v.dice[m.die]].turns;
      const next = draft.map((x, i) => (i === at ? { ...x, rot: (x.rot + 1) % turns } : x));
      setDraft(next);
      setRots((r) => r.map((x, i) => (i === m.die ? (m.rot + 1) % turns : x)));
      sound().play("rotate");
      return;
    }
    if (active === null || v.boards[me][cell]) return;
    const next = [...draft, { die: active, cell, rot: rots[active] ?? 0 }];
    setDraft(next);
    setActive(nextFree(new Set(next.map((m) => m.die))));
    sound().play("draw");
  };

  const pickDie = (die: number) => {
    if (!editable) return;
    if (placedDice.has(die)) {
      // pick the road back up
      const next = draft.filter((m) => m.die !== die);
      setDraft(next);
    }
    setActive(die);
    sound().play("ui");
  };

  const rotateActive = () => {
    if (!editable || active === null) return;
    const turns = SHAPES[v.dice[active]].turns;
    setRots((r) => r.map((x, i) => (i === active ? (x + 1) % turns : x)));
    sound().play("rotate");
  };

  const ghost = editable && active !== null && hover !== null && !draftCells.has(hover) && v.boards[me][hover] === null ? { cell: hover, mask: maskOf(v.dice[active], rots[active] ?? 0), gate: v.dice[active] === "gate" } : null;

  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🗺️ 내 지도</span>
        <span className="flex items-center gap-2 text-[11px] font-semibold">
          <span title="연결 점수">🏘️ {sc.link}</span>
          <span title="배달 주문 점수">🛵 {sc.orders + claimPts}</span>
          <span title="막다른 길" className="text-rose-200">
            🚧 −{sc.dead}
          </span>
          <b className="rounded-md bg-sky-400/25 px-1.5 text-sm text-sky-50">⭐ {sc.total + claimPts}</b>
        </span>
      </div>

      <div className="flex flex-col items-center gap-2 sm:flex-row sm:items-start">
        <MapSvg
          board={board}
          draftCells={draftCells}
          ghost={ghost}
          showDead
          onCell={editable ? onCell : undefined}
          onHover={editable ? setHover : undefined}
          label="내 지도 — 빈칸을 눌러 길 그리기"
          className="w-full max-w-[26rem] touch-manipulation select-none"
        />

        <div className="flex w-full flex-col gap-2 sm:w-44">
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="이번 라운드 주사위">
            {v.dice.map((shape, die) => {
              const placed = placedDice.has(die);
              const on = active === die && !placed;
              const rot = moves.find((m) => m.die === die)?.rot ?? rots[die] ?? 0;
              return (
                <button
                  key={die}
                  onClick={() => pickDie(die)}
                  disabled={!editable || die >= need}
                  aria-pressed={on}
                  className={`flex flex-col items-center gap-0.5 rounded-xl border-2 p-1.5 text-[11px] font-bold transition ${on ? "border-sky-300 bg-sky-500/30" : placed ? "border-emerald-300/60 bg-emerald-500/15" : "border-white/15 bg-black/25"} disabled:opacity-60`}
                >
                  <ShapeChip shape={shape} rot={rot} size={44} />
                  <span>
                    {SHAPES[shape].name}
                    {placed ? " ✔" : ""}
                  </span>
                </button>
              );
            })}
          </div>
          {editable && (
            <>
              <button onClick={rotateActive} disabled={active === null} className="rounded-xl border border-white/20 py-2 text-xs font-semibold text-white/85 hover:border-white/40 disabled:opacity-40">
                ↻ 돌리기 <span className="text-white/50">(놓은 길은 다시 눌러 돌려요)</span>
              </button>
              <div className="flex gap-1.5">
                <button
                  onClick={() => {
                    setDraft([]);
                    setActive(need > 0 ? 0 : null);
                  }}
                  disabled={draft.length === 0}
                  className="flex-1 rounded-xl border border-white/15 py-2 text-xs text-white/70 hover:border-white/35 disabled:opacity-40"
                >
                  ↺ 다시
                </button>
                <button onClick={() => onPlace(draft)} disabled={draft.length !== need} className="flex-[2] rounded-xl bg-sky-400 py-2.5 text-sm font-black text-slate-950 hover:bg-sky-300 disabled:bg-white/15 disabled:text-white/50">
                  ✔ 이렇게 그리기
                </button>
              </div>
            </>
          )}
          {!editable && (
            <p className="rounded-xl bg-black/30 px-2 py-1.5 text-center text-[12px] text-white/75">✔ 그렸어요 — 다른 사람을 기다리는 중… <span className="text-white/50">(모두 확정되면 동시에 공개)</span></p>
          )}
          <p className="text-[10px] leading-snug text-white/60">
            한 골목에 랜드마크 최대 <b className="text-white">{linkedNow}</b>곳 ({LINK_POINTS[linkedNow]}점)
            {willClaim.length > 0 && <span className="block text-emerald-200">🛵 이대로면 {willClaim.map((o) => `${lm(o.a).emoji}↔${lm(o.b).emoji}`).join(", ")} 배달 완료!</span>}
          </p>
        </div>
      </div>
    </div>
  );
}

function OrdersPanel({ v, me }: { v: GameState; me: Seat }) {
  const next = v.phase === "place" ? Array.from({ length: v.options.rounds - v.round }, (_, i) => v.round + 1 + i).find(opensOrderAt) : undefined;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🛵 배달 주문 — 두 곳을 한 골목으로</span>
        <span className="font-normal text-white/55">
          1등 ⭐{TUNING.orderFirst} · 나중 ⭐{TUNING.orderLater}
          {next ? ` · 다음 주문 ${next}라운드` : ""}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        {v.orders.map((o, i) => {
          const first = firstClaimRound(o);
          const mine = o.claims[me];
          return (
            <div key={i} className={`flex flex-wrap items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs ${mine ? "bg-emerald-500/20" : "bg-black/20"}`}>
              <span className="font-bold">
                {orderLabel(o)} {mine ? `✔ ⭐${mine === first ? TUNING.orderFirst : TUNING.orderLater}` : ""}
              </span>
              <span className="flex items-center gap-0.5">
                {o.claims.map((r, seat) =>
                  r ? (
                    <span key={seat} title={`${r}라운드${r === first ? " · 1등" : ""}`} className="flex items-center">
                      <SeatDot seat={seat} />
                      {r === first && <span className="text-[10px]">🥇</span>}
                    </span>
                  ) : null,
                )}
                {!first && <span className="text-[10px] text-white/50">아직 아무도</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  return (
    <div className={`${PANEL} border-sky-300/40`}>
      <div className={H}>🏆 최종 결과 — 동네 최고의 지도</div>
      <div className="flex flex-col gap-1">
        {ranks.map((r) => {
          const sc = scoreOf(v, r.seat);
          return (
            <div key={r.seat} className={`rounded-lg px-2 py-1.5 ${r.seat === me ? "bg-sky-400/15" : "bg-black/20"}`}>
              <div className="flex items-center justify-between text-sm font-bold">
                <span className="flex items-center gap-1">
                  {v.seatCount > 1 ? (r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`) : "🗺️"} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
                </span>
                <span className="tabular-nums">⭐ {r.score}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] text-white/70">
                <span>🏘️ 연결 {sc.link} (최대 {sc.maxLinked}곳)</span>
                <span>🛵 배달 {sc.orders}</span>
                <span>🚧 막다른 길 −{sc.dead}</span>
              </div>
            </div>
          );
        })}
      </div>
      {v.seatCount === 1 && <p className="mt-1.5 text-center text-[11px] text-white/60">혼자 연습 기록 — 30점을 넘기면 잘 그린 지도예요.</p>}
      <div className="mt-2 flex justify-center">
        <MapSvg board={v.boards[me]} showDead label="내 최종 지도" className="w-full max-w-[18rem]" />
      </div>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-sky-400 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

