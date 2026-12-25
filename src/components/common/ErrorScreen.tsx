"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Shared fallback for `app/error.tsx` and `app/games/[gameId]/error.tsx`
 * (2026-12-25). Before these existed a render crash showed Next's bare
 * default screen with no way back. Offers 다시 시도 (re-render the segment),
 * 로비로, and 버그 신고; the error code (digest) is shown so a report can
 * quote it and be matched to the server log.
 */
export default function ErrorScreen({
  error,
  retry,
  title,
  hint,
}: {
  error: unknown;
  retry: () => void;
  title: string;
  hint: string;
}) {
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-20 text-center">
      <div aria-hidden className="text-5xl">🎲💥</div>
      <h1 className="font-display text-xl font-bold text-amber-50 light:text-slate-900">{title}</h1>
      <p className="text-sm text-white/65 break-keep light:text-slate-600">{hint}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => retry()}
          className="min-h-11 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-5 text-sm font-bold text-neutral-950 shadow-[0_4px_14px_-4px_rgba(245,158,11,0.6)] active:scale-95"
        >
          ↻ 다시 시도
        </button>
        <Link
          href="/"
          className="flex min-h-11 items-center rounded-full border border-white/20 px-5 text-sm font-semibold text-white/85 hover:border-amber-300/60 light:border-slate-300 light:text-slate-700"
        >
          로비로
        </Link>
        <Link
          href="/bug-reports"
          className="flex min-h-11 items-center rounded-full border border-white/10 px-4 text-sm text-white/60 hover:text-white light:border-slate-200 light:text-slate-500"
        >
          🐞 버그 신고
        </Link>
      </div>
      {digest && <p className="font-mono text-[10px] text-white/30 light:text-slate-400">오류 코드 {digest}</p>}
    </div>
  );
}
