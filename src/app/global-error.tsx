"use client";

/**
 * Last-resort fallback when the root layout itself crashes (2026-12-25).
 * Renders its own document, so no Tailwind/global CSS — inline styles only.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  return (
    <html lang="ko">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0a0a0a", color: "#f5f5f4", fontFamily: "system-ui, sans-serif" }}>
        <title>잠시 문제가 생겼어요 · 보드게임 허브</title>
        <div role="alert" style={{ textAlign: "center", padding: 24, maxWidth: 420 }}>
          <div style={{ fontSize: 48 }} aria-hidden>
            🎲💥
          </div>
          <h1 style={{ fontSize: 20, margin: "12px 0" }}>사이트를 불러오다 문제가 생겼어요</h1>
          <p style={{ fontSize: 14, opacity: 0.7, lineHeight: 1.6 }}>잠시 후 다시 시도해 주세요.</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 16 }}>
            <button
              type="button"
              onClick={() => retry()}
              style={{ minHeight: 44, padding: "0 20px", borderRadius: 9999, border: 0, background: "#f59e0b", color: "#0a0a0a", fontWeight: 700, fontSize: 14, cursor: "pointer" }}
            >
              ↻ 다시 시도
            </button>
            {/* A full reload on purpose: the root layout is what broke. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{ minHeight: 44, padding: "0 20px", borderRadius: 9999, border: "1px solid rgba(255,255,255,0.25)", color: "#f5f5f4", fontSize: 14, display: "inline-flex", alignItems: "center", textDecoration: "none" }}
            >
              로비로
            </a>
          </div>
          {digest && <p style={{ fontFamily: "monospace", fontSize: 10, opacity: 0.35, marginTop: 16 }}>오류 코드 {digest}</p>}
        </div>
      </body>
    </html>
  );
}
