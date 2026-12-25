"use client";

import { useHostAwayInfo } from "@/games/shared/room/useBotDriver";

/**
 * "📡 방장 연결이 끊겼어요" strip while a turn-based room's creator is gone
 * (`useBotDriver`, 2026-12-25). Before, remaining players saw bots simply stop
 * with no explanation. Says who runs the bots now so nobody leaves thinking
 * the room is dead. Rendered once by the game page; silent when not away.
 */
export default function HostAwayBanner() {
  const { away, iDrive } = useHostAwayInfo();
  if (!away) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)+8px)] z-[70] flex justify-center px-3"
    >
      <p className="max-w-md rounded-full border border-sky-300/40 bg-neutral-950/90 px-4 py-2 text-center text-xs font-semibold text-sky-100 shadow-lg break-keep backdrop-blur light:border-sky-400 light:bg-white/95 light:text-sky-900">
        📡 방장 연결이 끊겼어요 · {iDrive ? "봇 차례는 내 화면에서 이어서 진행해요" : "봇 차례는 다른 참가자 화면에서 이어서 진행돼요"}
      </p>
    </div>
  );
}
