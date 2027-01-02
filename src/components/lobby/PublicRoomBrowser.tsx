"use client";

import { useMemo, useState } from "react";
import { getGameMeta } from "@/games/registry";
import type { GameMeta } from "@/games/types";
import RandomGamePicker from "./RandomGamePicker";
import type { ActiveRoomRecord } from "@/lib/activeRooms/types";

/**
 * 🌐 공개방 browser (2026-10-07) — every waiting room whose host picked
 * "공개방" on the room-creation screen (`RulebookGate`), live from the
 * `active_rooms` table via `useActiveRooms`. Clicking a room (or ⚡ 빠른
 * 참가) goes through the same `?room=` deep link every online game already
 * supports for shared invite links, so the joiner lands on that game's
 * nickname step with the code pre-filled — no per-game join code needed.
 *
 * Two placements: the lobby (`gameId` omitted — all games, with a game
 * filter) and each game's room-creation screen (`gameId` set — that game
 * only). 🔒 비공개방 never appear here; they stay invite-code only.
 */
export default function PublicRoomBrowser({
  rooms,
  gameId,
  className = "",
  randomPool,
  randomLabel = null,
  randomRange,
}: {
  rooms: ActiveRoomRecord[];
  gameId?: string;
  className?: string;
  /**
   * Lobby only: the games 🎲 랜덤 게임 may land on — the lobby's current result
   * list (인원/장르/검색 already applied), so a "2인" pick stays 2-player.
   */
  randomPool?: GameMeta[];
  /** Active 인원 filter ("2인") for the button and the picker heading. */
  randomLabel?: string | null;
  /** That filter's player range — the draw favors games made for it. */
  randomRange?: [number, number];
}) {
  const [filter, setFilter] = useState("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pool = (randomPool ?? []).filter((g) => g.playable);

  const publicRooms = useMemo(
    () =>
      rooms
        .filter((r) => r.isPublic && (!gameId || r.gameId === gameId) && getGameMeta(r.gameId))
        // Joinable first, then the fullest (closest to starting).
        .sort((a, b) => Number(isFull(a)) - Number(isFull(b)) || b.playerCount - a.playerCount),
    [rooms, gameId],
  );

  const gameOptions = useMemo(() => [...new Set(publicRooms.map((r) => r.gameId))], [publicRooms]);
  const activeFilter = gameId || !gameOptions.includes(filter) ? "all" : filter;
  const shown = activeFilter === "all" ? publicRooms : publicRooms.filter((r) => r.gameId === activeFilter);

  const quickJoin = () => {
    const target = shown.find((r) => !isFull(r));
    if (target) {
      join(target);
    } else {
      setNotice(gameId ? "지금 들어갈 수 있는 공개방이 없어요. 직접 방을 만들어 보세요!" : "지금 들어갈 수 있는 공개방이 없어요. 게임을 골라 방을 만들어 보세요!");
    }
  };

  // Lobby with nothing open: one slim line instead of an empty box taking
  // prime space above the games (2026-11-28 허브 리디자인).
  if (!gameId && publicRooms.length === 0) {
    return (
      <section
        aria-label="공개방 목록"
        className={`flex w-full items-center gap-2.5 rounded-full border border-white/[0.07] bg-white/[0.025] py-1.5 pr-1.5 pl-3.5 text-left light:border-slate-900/[0.07] light:bg-white/60 ${className}`}
      >
        <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/25 light:bg-slate-400" />
        <span className="shrink-0 text-[13px] font-bold text-amber-50 light:text-slate-900">공개방</span>
        <span className="min-w-0 flex-1 truncate text-xs text-white/45 light:text-slate-500">
          {notice ?? "지금 열린 방이 없어요 · 공개방을 열면 여기서 누구나 들어와요"}
        </span>
        {/* 2026-12-25: with nothing open, 빠른 참가 could only answer "없어요" —
            a dead end for a first visit. Offer a random pick from the current
            results instead (roulette + confirm, `RandomGamePicker`). */}
        <button
          type="button"
          disabled={pool.length === 0}
          onClick={() => setPickerOpen(true)}
          title={randomLabel ? `${randomLabel} 게임 중에서 골라 드려요` : "지금 목록에서 골라 드려요"}
          className="shrink-0 rounded-full border border-amber-300/40 bg-amber-300/[0.06] px-3 py-1 text-xs font-semibold text-amber-100 transition hover:border-amber-200/80 hover:bg-amber-300/[0.12] active:scale-95 disabled:opacity-40 light:border-amber-700/35 light:bg-amber-50/70 light:text-amber-900"
        >
          {randomLabel ? `🎲 ${randomLabel} 랜덤` : "🎲 랜덤 게임"}
        </button>
        {pickerOpen && <RandomGamePicker pool={pool} label={randomLabel} range={randomRange} onClose={() => setPickerOpen(false)} />}
      </section>
    );
  }

  return (
    <section
      aria-label="공개방 목록"
      className={`flex w-full flex-col gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3 text-left light:border-slate-900/[0.07] light:bg-white/60 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-display text-sm font-bold tracking-[0.02em] text-amber-50 light:text-slate-900">{gameId ? "이 게임의 공개방" : "공개방"}</span>
          <span className="flex items-center rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-white/55 tabular-nums light:border-slate-300 light:text-slate-600">
            <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${publicRooms.length > 0 ? "animate-pulse bg-emerald-400" : "bg-white/25 light:bg-slate-400"}`} />
            {publicRooms.length}개 대기중
          </span>
        </div>
        <div className="flex items-center gap-2">
          {!gameId && gameOptions.length > 1 && (
            <select
              value={activeFilter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="게임별 공개방 필터"
              className="rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-xs text-white/80 focus:border-amber-300/60 focus:outline-none light:border-slate-300 light:bg-white light:text-slate-700"
            >
              <option value="all">전체 게임</option>
              {gameOptions.map((id) => (
                <option key={id} value={id}>
                  {getGameMeta(id)?.name ?? id}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={quickJoin}
            className="tap-44 rounded-full border border-amber-300/40 bg-amber-300/[0.06] px-3.5 py-1 text-xs font-semibold tracking-wide text-amber-100 transition hover:border-amber-200/80 hover:bg-amber-300/[0.12] active:scale-95 light:border-amber-700/35 light:bg-amber-50/70 light:text-amber-900 light:hover:border-amber-700/60"
          >
            빠른 참가
          </button>
        </div>
      </div>

      {notice && shown.every(isFull) && (
        <p className="rounded-lg bg-white/5 px-3 py-2 text-xs text-white/60 light:bg-white light:text-slate-600">{notice}</p>
      )}

      {shown.length > 0 ? (
        <ul className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
          {shown.map((room) => (
            <li key={room.id} className="shrink-0">
              <RoomCard room={room} showGame={!gameId} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-1 text-xs text-white/55 light:text-slate-500">
          {gameId ? "아직 열린 공개방이 없어요. 공개방으로 만들면 여기에 바로 보여요." : "지금 열린 공개방이 없어요. 게임을 골라 공개방을 만들어 보세요."}
        </p>
      )}
    </section>
  );
}

function RoomCard({ room, showGame }: { room: ActiveRoomRecord; showGame: boolean }) {
  const meta = getGameMeta(room.gameId);
  const full = isFull(room);
  return (
    <button
      type="button"
      disabled={full}
      onClick={() => join(room)}
      className={`flex w-48 flex-col gap-1.5 rounded-xl border p-2.5 text-left transition ${
        full
          ? "cursor-not-allowed border-white/5 bg-white/[0.02] opacity-50 light:border-slate-200 light:bg-slate-50"
          : "border-white/10 bg-neutral-900/70 hover:border-emerald-400/60 active:scale-[0.98] light:border-slate-200 light:bg-white light:hover:border-emerald-400"
      }`}
    >
      {showGame && (
        <span className="truncate text-[11px] font-semibold text-amber-300 light:text-amber-700">
          {meta?.thumbnail.emoji} {meta?.name}
        </span>
      )}
      <span className="truncate text-sm font-bold text-white light:text-slate-900" title={room.title ?? undefined}>
        {room.title ?? (room.hostName ? `${room.hostName}님의 방` : "공개방")}
      </span>
      {room.title && room.hostName && <span className="-mt-1 truncate text-[11px] text-white/55 light:text-slate-500">방장 {room.hostName}</span>}
      <span className="flex items-center justify-between text-[11px]">
        <span className="text-white/50 light:text-slate-500">
          인원 <strong className={full ? "text-rose-400" : "text-emerald-400 light:text-emerald-600"}>{room.playerCount}</strong>/{room.maxPlayers}
          {/* Bots hold seats too — without this "1/4" read as three open seats. */}
          {!!room.botCount && <span className="ml-1 text-white/55 light:text-slate-400">· 🤖{room.botCount}</span>}
        </span>
        <span className={`rounded-md px-2 py-0.5 font-bold ${full ? "bg-white/10 text-white/60 light:bg-slate-200 light:text-slate-500" : "bg-emerald-500 text-neutral-950"}`}>
          {full ? "만원" : "즉시입장 ➔"}
        </span>
      </span>
      {/* Visible, not a hover tooltip (phones have none): a room whose open seats
          are all bots looks full, but a joiner takes a bot's place. */}
      {!full && !!room.botCount && (
        <span className="-mt-0.5 truncate text-[10px] text-sky-300/80 light:text-sky-700">
          {room.playerCount + room.botCount >= room.maxPlayers ? "🔄 봇 자리에 대신 앉아요" : `빈자리 ${room.maxPlayers - room.playerCount - room.botCount} · 봇 자리도 대신 앉아요`}
        </span>
      )}
    </button>
  );
}

function isFull(room: ActiveRoomRecord): boolean {
  return room.maxPlayers > 0 && room.playerCount >= room.maxPlayers;
}

/** Full navigation (not a client route change) so the game re-reads `?room=` on mount. */
function join(room: ActiveRoomRecord): void {
  window.location.href = `/games/${room.gameId}?room=${encodeURIComponent(room.roomCode)}`;
}
