import { describe, expect, it } from "vitest";
import { generateMetadata } from "./games/[gameId]/layout";
import sitemap from "./sitemap";
import robots from "./robots";
import { GAME_REGISTRY } from "@/games/registry";

describe("share previews + sitemap", () => {
  it("gives every playable game its own title, description and preview", async () => {
    for (const g of GAME_REGISTRY.filter((x) => x.playable)) {
      const meta = await generateMetadata({ params: Promise.resolve({ gameId: g.id }) });
      expect(meta.title).toContain(g.name);
      expect(String(meta.description).length).toBeGreaterThan(10);
      expect(meta.openGraph?.url).toBe(`/games/${g.id}`);
    }
  });

  it("does not index unknown game ids", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ gameId: "no-such-game" }) });
    expect(meta.robots).toEqual({ index: false });
  });

  it("lists the lobby and each playable game once, with absolute URLs", () => {
    const urls = sitemap().map((e) => e.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every((u) => /^https:\/\//.test(u))).toBe(true);
    expect(urls.filter((u) => u.includes("/games/")).length).toBe(GAME_REGISTRY.filter((g) => g.playable).length);
  });

  it("keeps admin out of search and points at the sitemap", () => {
    const r = robots();
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rules.disallow).toContain("/admin");
    expect(r.sitemap).toMatch(/\/sitemap\.xml$/);
  });
});
