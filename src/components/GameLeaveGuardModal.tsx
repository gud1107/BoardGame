"use client";

import Overlay from "@/components/Overlay";

/**
 * Confirm-leave modal shown by `useGameLeaveGuard` when a mobile back
 * gesture / browser back button is intercepted mid-game. Copy/design
 * extracted verbatim from the original DestinyWar39Game.tsx implementation
 * — standardized here so every online game shows the exact same modal.
 */
export default function GameLeaveGuardModal({
  open,
  onCancel,
  onConfirm,
  message = "진행 중인 게임에서 나가면 다시 들어오기 전까지 참여할 수 없어요.",
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  message?: string;
}) {
  if (!open) return null;

  return (
    <Overlay title="게임에서 나갈까요?" onClose={onCancel}>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <p>{message}</p>
        <div className="flex gap-2">
          {/* The safe choice is the filled one, in the easiest spot to reach (HIG: a
              destructive button is never the primary). Leaving stays red, as text. */}
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 flex-1 rounded-xl border border-white/15 text-sm font-semibold text-rose-300 hover:border-rose-300/50 light:border-slate-300 light:text-rose-700 light:hover:border-rose-400"
          >
            나가기
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 flex-1 rounded-xl bg-amber-400 text-sm font-bold text-neutral-950 hover:bg-amber-300"
          >
            계속하기
          </button>
        </div>
      </div>
    </Overlay>
  );
}
