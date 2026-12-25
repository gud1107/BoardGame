import { describe, expect, it } from "vitest";
import { generateMetadata } from "./games/[gameId]/layout";
import sitemap from "./sitemap";
import robots from "./robots";
import { existsSync } from "node:fs";
import path from "node:path";
import { GAME_REGISTRY } from "@/games/registry";
import { OG_IMAGE_IDS } from "@/constants/ogImages.generated";

describe("share previews + sitemap", () => {
  it("gives every playable game its own title, description and preview", async () => {
    for (const g of GAME_REGISTRY.filter((x) => x.playable)) {
      const meta = await generateMetadata({ params: Promise.resolve({ gameId: g.id }) });
      expect(meta.title).toContain(g.name);
      expect(String(meta.description).length).toBeGreaterThan(10);
      expect(meta.openGraph?.url).toBe(`/games/${g.id}`);
    }
  });

  it("uses the 1200×630 card where one exists, and every listed card is on disk", async () => {
    for (const id of OG_IMAGE_IDS) {
      expect(existsSync(path.join(process.cwd(), "public/og", `${id}.jpg`))).toBe(true);
      const meta = await generateMetadata({ params: Promise.resolve({ gameId: id }) });
      const images = meta.openGraph?.images as { url: string; width: number }[];
      expect(images[0]).toMatchObject({ url: `/og/${id}.jpg`, width: 1200 });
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
