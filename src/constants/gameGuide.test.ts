import { describe, expect, it } from "vitest";
import { GAME_REGISTRY } from "@/games/registry";
import { GAME_DIFFICULTY } from "./gameDifficulty";
import { ROOM_RULEBOOK_SUMMARIES } from "./roomRulebookSummaries";
import { ORIGINAL_DIFFERENCES, STARTER_COURSE, STARTER_WITH_FRIENDS } from "./gameGuide";
import {
  DEFAULT_GUIDE_FILTERS,
  fitsPlayers,
  levelBucket,
  matchesGuideFilters,
  timeBucket,
} from "@/components/guide/guideFilters";

const playable = GAME_REGISTRY.filter((g) => g.playable && !g.hiddenFromLobby);
const byId = new Map(GAME_REGISTRY.map((g) => [g.id, g]));

describe("게임 도감 coverage", () => {
  it("every playable game has a 30초 룰 summary (shown in /guide, the room screen and the in-game 📖)", () => {
    expect(playable.filter((g) => !ROOM_RULEBOOK_SUMMARIES[g.id]).map((g) => g.id)).toEqual([]);
  });

  it("every playable game has a ★ difficulty (the guide's 난이도 filter)", () => {
    expect(playable.filter((g) => GAME_DIFFICULTY[g.id] == null).map((g) => g.id)).toEqual([]);
  });

  it("every summary has a goal and a first step for the first-play coach", () => {
    for (const g of playable) {
      const s = ROOM_RULEBOOK_SUMMARIES[g.id];
      expect(s.objective.length, g.id).toBeGreaterThan(10);
      expect(s.turnFlow.length, g.id).toBeGreaterThan(0);
    }
  });

  it("house-rule notes live only in ORIGINAL_DIFFERENCES, not duplicated in specialRules", () => {
    for (const [id, s] of Object.entries(ROOM_RULEBOOK_SUMMARIES)) {
      for (const r of s.specialRules) expect(r, id).not.toMatch(/이 앱은 .*(룰북 원문|하우스룰)/);
    }
  });
});

describe("starter course", () => {
  it("points at real, easy, bot-or-solo playable games — one per genre", () => {
    const genres = new Set<string>();
    for (const s of STARTER_COURSE) {
      const g = byId.get(s.gameId);
      expect(g?.playable, s.gameId).toBe(true);
      expect(GAME_DIFFICULTY[s.gameId], s.gameId).toBe(1);
      expect(g!.players.min === 1 || g!.tags?.some((t) => t.includes("봇")), s.gameId).toBe(true);
      genres.add(g!.genres![0]);
    }
    expect(genres.size).toBe(STARTER_COURSE.length);
    expect(byId.get(STARTER_WITH_FRIENDS.gameId)?.playable).toBe(true);
  });

  it("ORIGINAL_DIFFERENCES keys are real games with non-empty notes", () => {
    for (const [id, diffs] of Object.entries(ORIGINAL_DIFFERENCES)) {
      expect(byId.has(id), id).toBe(true);
      expect(diffs.length, id).toBeGreaterThan(0);
    }
  });
});

describe("guide filters", () => {
  const g = (min: number, max: number, tMin = 5, tMax = 10) =>
    ({ players: { min, max }, playTime: { minMinutes: tMin, maxMinutes: tMax } }) as const;

  it("player buckets test table fit, not exact range", () => {
    expect(fitsPlayers(g(1, 1), "solo")).toBe(true);
    expect(fitsPlayers(g(2, 4), "solo")).toBe(false);
    expect(fitsPlayers(g(2, 2), "two")).toBe(true);
    expect(fitsPlayers(g(4, 12), "small")).toBe(true);
    expect(fitsPlayers(g(2, 2), "small")).toBe(false);
    expect(fitsPlayers(g(3, 5), "big")).toBe(true);
  });

  it("time and level buckets", () => {
    expect(timeBucket(g(1, 1, 2, 6))).toBe("short");
    expect(timeBucket(g(1, 1, 10, 20))).toBe("mid");
    expect(timeBucket(g(1, 1, 30, 50))).toBe("long");
    expect([1, 2, 3, 4, 5].map(levelBucket)).toEqual(["easy", "easy", "mid", "hard", "hard"]);
  });

  it("default filters show every game; search matches tags", () => {
    expect(playable.every((x) => matchesGuideFilters(x, DEFAULT_GUIDE_FILTERS))).toBe(true);
    const hits = playable.filter((x) => matchesGuideFilters(x, { ...DEFAULT_GUIDE_FILTERS, query: "블러핑" }));
    expect(hits.length).toBeGreaterThan(0);
  });
});
