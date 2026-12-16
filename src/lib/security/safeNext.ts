const BASE = "https://internal.invalid";

/**
 * A post-login `next` target, only if it stays on this site. Resolved with the
 * URL parser rather than by prefix, because browsers drop tabs/newlines and
 * treat `\` as `/` ("/\t/evil.com" → "//evil.com").
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/")) return "/";
  try {
    const url = new URL(raw, BASE);
    if (url.origin !== BASE) return "/";
    const path = url.pathname + url.search + url.hash;
    return path.startsWith("//") ? "/" : path;
  } catch {
    return "/";
  }
}
