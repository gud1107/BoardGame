import { describe, expect, it } from "vitest";
import { GAME_REGISTRY } from "@/games/registry";
import { GAME_ADDED } from "@/constants/gameLastUpdated.generated";
import { buildLobbySections } from "./buildLobbySections";

const games = GAME_REGISTRY;
// The generated dates only refresh on build, so pin "now" to just after the
// newest one: there is always at least one 🆕 game then.
const NOW = Math.max(...Object.values(GAME_ADDED).map((d) => Date.parse(d!))) + 3_600_000;

describe("buildLobbySections placeholders (lobby CLS)", () => {
  it("holds the 🔥/🆕 rails' place while stats and the badge clock are pending", () => {
    const sections = buildLobbySections(games, new Map(), 0, { popular: true, fresh: true });
    expect(sections.slice(0, 2).map((s) => [s.id, s.placeholder, s.games.length])).toEqual([
      ["popular", true, 0],
      ["new", true, 0],
    ]);
  });

  it("keeps the same section order once the data arrives", () => {
    const now = NOW;
    const top = games.find((g) => g.playable)!;
    const loaded = buildLobbySections(games, new Map([[top.id, 5]]), now);
    const pending = buildLobbySections(games, new Map(), 0, { popular: true, fresh: true });
    expect(loaded[0]).toMatchObject({ id: "popular", placeholder: false });
    expect(loaded.map((s) => s.id).slice(0, 2)).toEqual(pending.map((s) => s.id).slice(0, 2));
    expect(loaded.slice(2).map((s) => s.id)).toEqual(pending.slice(2).map((s) => s.id));
  });

  it("drops the 🔥 rail when nothing has been played", () => {
    const sections = buildLobbySections(games, new Map(), NOW);
    expect(sections.some((s) => s.id === "popular")).toBe(false);
  });
});
