import type { MetadataRoute } from "next";
import { GAME_REGISTRY } from "@/games/registry";
import { getGameLastUpdated } from "@/constants/gameUpdateCount";
import { SITE_URL } from "@/lib/site/siteUrl";

/** Lobby, public guide pages and every playable game (2026-12-25). */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = ["", "/guide", "/patch-notes", "/stats"].map((path) => ({
    url: `${SITE_URL}${path}`,
    changeFrequency: path === "" ? "daily" : "weekly",
    priority: path === "" ? 1 : 0.5,
  }));
  const games: MetadataRoute.Sitemap = GAME_REGISTRY.filter((g) => g.playable).map((g) => {
    const updated = getGameLastUpdated(g.id);
    return {
      url: `${SITE_URL}/games/${g.id}`,
      lastModified: updated ? new Date(updated) : undefined,
      changeFrequency: "weekly",
      priority: 0.8,
    };
  });
  return [...pages, ...games];
}
