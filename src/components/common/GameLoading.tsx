"use client";

import { useParams } from "next/navigation";
import { getGameMeta } from "@/games/registry";
import GameThumbnail from "@/components/GameThumbnail";

/**
 * Shown while a game's code chunk downloads (every `dynamic()` entry in
 * playableGames.tsx): the game's poster + its one-line pitch instead of a
 * blank column, so entering a game feels like walking in, not a stall.
 */
export default function GameLoading() {
  const { gameId } = useParams<{ gameId: string }>();
  const game = gameId ? getGameMeta(gameId) : undefined;
  if (!game) return null;
  const pitch = game.description.split(/(?<=[.!?。！])\s/)[0];
  return (
    <div role="status" aria-live="polite" className="flex min-h-[60svh] flex-col items-center justify-center gap-5 px-4 text-center">
      <div className="game-loading-poster relative flex h-40 w-32 items-center justify-center overflow-hidden rounded-xl bg-white/5 shadow-2xl light:bg-slate-100">
        <GameThumbnail game={game} className="text-6xl" imageClassName="object-cover" imageSizes="128px" />
      </div>
      <div className="max-w-md">
        <p className="text-lg font-bold text-white light:text-slate-900">{game.name}</p>
        <p className="mt-1 line-clamp-3 text-sm text-white/60 light:text-slate-500">{pitch}</p>
      </div>
      <div className="flex items-center gap-2 text-xs text-white/45 light:text-slate-400">
        <span className="game-loading-dot" />
        <span className="game-loading-dot [animation-delay:150ms]" />
        <span className="game-loading-dot [animation-delay:300ms]" />
        <span className="ml-1">입장 준비 중</span>
      </div>
    </div>
  );
}
