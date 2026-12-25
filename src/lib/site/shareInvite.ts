/**
 * The "🔗 초대 링크 복사" button in every game's waiting room (2026-12-25).
 * It used to be `navigator.clipboard?.writeText(shareUrl)` copied into 128
 * game files: no feedback, and a silent no-op wherever the Clipboard API is
 * blocked (KakaoTalk/insecure contexts, some in-app browsers).
 *
 * Now: touch devices with the Web Share API open the system share sheet
 * (straight to KakaoTalk etc.); everything else copies and shows a toast;
 * if copying fails too, a prompt shows the link selected for manual copy.
 * Cancelling the share sheet is not an error and falls through to nothing.
 */

const TOAST_ID = "invite-share-toast";

function showToast(message: string) {
  if (typeof document === "undefined") return;
  document.getElementById(TOAST_ID)?.remove();
  const el = document.createElement("div");
  el.id = TOAST_ID;
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.textContent = message;
  Object.assign(el.style, {
    position: "fixed",
    left: "50%",
    bottom: "calc(env(safe-area-inset-bottom, 0px) + 88px)",
    transform: "translateX(-50%)",
    zIndex: "2147483000",
    padding: "10px 16px",
    borderRadius: "9999px",
    background: "rgba(10,10,10,0.92)",
    color: "#fff",
    fontSize: "13px",
    fontWeight: "600",
    boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
    pointerEvents: "none",
    transition: "opacity 200ms",
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = "0";
    window.setTimeout(() => el.remove(), 250);
  }, 1800);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    Object.assign(ta.style, { position: "fixed", top: "0", left: "0", opacity: "0" });
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function prefersShareSheet(): boolean {
  return (
    typeof navigator.share === "function" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

/** Game name for the share text, from the page title ("아발론 · 보드게임 허브"). */
function gameTitle(): string {
  return document.title.split(" · ")[0]?.trim() || "보드게임";
}

/** How the invite went out — callers with their own "✅ 복사됨" label show it only for "copied". */
export type ShareInviteResult = "shared" | "copied" | "manual" | "cancelled" | "skipped";

export async function shareInvite(
  url: string,
  { toast = true }: { toast?: boolean } = {},
): Promise<ShareInviteResult> {
  if (!url || typeof window === "undefined") return "skipped";
  if (prefersShareSheet()) {
    const title = gameTitle();
    try {
      await navigator.share({ title, text: `${title} 같이 해요! 링크 누르면 바로 방으로 들어와요`, url });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
      // Share failed for another reason (e.g. not allowed in this frame) → copy.
    }
  }
  if (await copyText(url)) {
    if (toast) showToast("초대 링크를 복사했어요 · 카톡에 붙여넣기 하세요");
    return "copied";
  }
  window.prompt("아래 링크를 길게 눌러 복사하세요", url);
  return "manual";
}
