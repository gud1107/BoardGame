/**
 * Public origin of the site, for absolute URLs in share previews (Open Graph),
 * the sitemap and robots.txt. Override with NEXT_PUBLIC_SITE_URL when the
 * site moves to a custom domain; preview deploys fall back to prod on purpose
 * so a link shared from a preview still points at the live site.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://board-game-tau-navy.vercel.app").replace(/\/+$/, "");

export const SITE_NAME = "보드게임 허브";
