import Link from "next/link";

export const metadata = { title: "페이지를 찾을 수 없어요 · 보드게임 허브" };

/** 404 for unknown URLs (2026-12-25) — points back to the lobby and the game guide. */
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-20 text-center">
      <div aria-hidden className="text-5xl">🃏❓</div>
      <h1 className="font-display text-xl font-bold text-amber-50 light:text-slate-900">이 페이지는 없는 카드예요</h1>
      <p className="text-sm text-white/65 break-keep light:text-slate-600">
        주소가 바뀌었거나 사라진 페이지예요. 초대 링크라면 방장에게 새 링크를 받아 주세요.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Link
          href="/"
          className="flex min-h-11 items-center rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-5 text-sm font-bold text-neutral-950"
        >
          로비로 가기
        </Link>
        <Link
          href="/guide"
          className="flex min-h-11 items-center rounded-full border border-white/20 px-5 text-sm font-semibold text-white/85 light:border-slate-300 light:text-slate-700"
        >
          게임 도감
        </Link>
      </div>
    </div>
  );
}
