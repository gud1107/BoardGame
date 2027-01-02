"use client";

import type { ReactNode } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import { ROLES, teamOf } from "./roles";
import { playerSeats, type GameState, type Seat } from "./engine";
import { claimedRoles } from "./deduce";

/** 13 distinct seat colours; every token also shows its number, so colour is never the only cue. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#BBBBBB", "#8DD3C7", "#FB8072", "#80B1D3", "#FDB462", "#B3DE69"];

export interface CircleProps {
  v: GameState;
  me: Seat;
  names: Record<Seat, string>;
  selected: Seat[];
  /** seats that can be tapped right now */
  pickable: (seat: Seat) => boolean;
  onPick: (seat: Seat) => void;
  /** local suspicion marks (✅/❌/🤔) */
  marks: Record<number, string>;
  center: ReactNode;
  flash: Seat[];
}

export default function VillageCircle({ v, me, names, selected, pickable, onPick, marks, center, flash }: CircleProps) {
  const seats = playerSeats(v);
  const n = seats.length;
  const claims = claimedRoles(v);
  const isSt = me === v.stSeat && me >= 0;
  const ended = v.phase === "ended";
  const myRole = !isSt && me >= 0 ? v.players[me]?.role : null;
  const iAmEvil = !!myRole && teamOf(myRole) === "evil";
  const todayNoms = v.nominations.filter((x) => x.day === v.day);
  // smaller tokens for big tables
  const size = n >= 11 ? "w-[3.3rem] sm:w-16" : n >= 8 ? "w-14 sm:w-[4.4rem]" : "w-16 sm:w-20";
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[34rem] select-none" data-testid="village-circle">
      <div className="absolute inset-[13%] rounded-full border border-indigo-300/15 bg-[radial-gradient(circle_at_50%_40%,rgba(99,102,241,0.18),rgba(15,23,42,0.4)_70%)]" />
      <div className="absolute inset-[24%] flex flex-col items-center justify-center text-center">{center}</div>
      {seats.map((seat, idx) => {
        const angle = (idx / n) * Math.PI * 2 - Math.PI / 2;
        const r = 41;
        const x = 50 + r * Math.cos(angle);
        const y = 50 + r * Math.sin(angle);
        const p = v.players[seat];
        const dead = !p.alive;
        const sel = selected.includes(seat);
        const canPick = pickable(seat);
        const claim = claims.get(seat);
        const known = (isSt || ended || (iAmEvil && p.role && teamOf(p.role) === "evil") || seat === me) && p.role ? p.role : null;
        const evilKnown = !!known && teamOf(known) === "evil" && seat !== me;
        const onBlock = v.block === seat;
        const nominated = v.nominatedToday.includes(seat);
        const cur = v.current?.target === seat;
        const nominator = v.current?.by === seat;
        const voted = v.current && seat in v.current.votes ? v.current.votes[seat] : undefined;
        const name = names[seat] ?? seatNoLabel(seat);
        const title = `${seat + 1}번 ${name}${dead ? " (사망)" : ""}${claim ? ` · 주장: ${ROLES[claim].name}` : ""}${known ? ` · 실제: ${ROLES[known].name}` : ""}`;
        return (
          <button
            key={seat}
            type="button"
            onClick={() => canPick && onPick(seat)}
            disabled={!canPick}
            title={title}
            aria-label={title}
            aria-pressed={sel}
            className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 rounded-2xl p-1 transition ${size} ${
              canPick ? "cursor-pointer hover:scale-105 active:scale-95" : "cursor-default"
            } ${sel ? "z-10 scale-110 bg-cyan-400/25 ring-2 ring-cyan-300" : ""} ${flash.includes(seat) ? "animate-[mv-flash_0.9s_ease-out]" : ""}`}
            style={{ left: `${x}%`, top: `${y}%` }}
            data-seat={seat}
          >
            <span className="relative">
              <b
                className={`flex h-9 w-9 items-center justify-center rounded-full border-2 text-sm font-black text-slate-900 shadow sm:h-11 sm:w-11 sm:text-base ${dead ? "opacity-45 grayscale" : ""} ${
                  seat === me ? "border-white" : evilKnown ? "border-rose-500" : "border-black/30"
                }`}
                style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }}
              >
                {dead ? "💀" : seat + 1}
              </b>
              {dead && p.ghost && (
                <span className="absolute -right-1 -top-1 text-xs" title="유령표 남음">
                  👻
                </span>
              )}
              {onBlock && (
                <span className="absolute -left-2 -top-2 text-base" title="처형대">
                  🪓
                </span>
              )}
              {known && (
                <span className={`absolute -bottom-1 -right-2 rounded-full px-0.5 text-xs ${evilKnown ? "bg-rose-900/90" : "bg-slate-900/90"}`} title={`실제 역할: ${ROLES[known].name}`}>
                  {ROLES[known].emoji}
                </span>
              )}
              {isSt && v.poisoned === seat && (
                <span className="absolute -left-2 -bottom-1 text-xs" title="중독">
                  🧪
                </span>
              )}
              {marks[seat] && !known && <span className="absolute -left-2 -bottom-1 text-xs">{marks[seat]}</span>}
            </span>
            <span className={`max-w-full truncate text-[10px] font-semibold leading-tight sm:text-[11px] ${dead ? "text-white/40 line-through" : "text-white/90"}`}>
              {seat === me ? "나" : <SeatName>{name}</SeatName>}
            </span>
            <span className="flex h-4 items-center gap-0.5 text-[10px] leading-none">
              {claim && <span title={`주장: ${ROLES[claim].name}`}>{ROLES[claim].emoji}</span>}
              {v.phase === "day" && v.ready[seat] && !dead && <span title="토론 마침">✔️</span>}
              {v.phase === "nominate" && v.passed[seat] && !dead && <span title="지명 패스">⏭</span>}
              {nominated && !cur && <span title="오늘 지명됨">📣</span>}
              {cur && <span title="지금 지명됨">🎯</span>}
              {nominator && <span title="지명한 사람">👉</span>}
              {voted !== undefined && <span>{voted ? "✋" : "✊"}</span>}
              {todayNoms.some((x) => x.target === seat && x.result === "block") && onBlock && <span className="font-bold text-amber-300">{v.topVotes}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const seatNoLabel = (seat: Seat) => `${seat + 1}번`;
