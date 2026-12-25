import { describe, expect, it } from "vitest";
import { GAME_REGISTRY } from "@/games/registry";
import { ADMIN_DATE_FILTER_OFF, applyAdminDateFilter, gameDateFor, kstDay, kstDayFromNow } from "./adminDateFilter";

describe("adminDateFilter", () => {
  it("reads timestamps as KST days", () => {
    expect(kstDay("2026-12-24T23:30:00+09:00")).toBe("2026-12-24");
    expect(kstDay("2026-12-24T15:30:00Z")).toBe("2026-12-25");
    expect(kstDay("2026-12-01")).toBe("2026-12-01");
    expect(kstDay("")).toBe("");
    expect(kstDayFromNow(Date.parse("2026-12-25T00:10:00+09:00"), -1)).toBe("2026-12-24");
  });

  it("is a no-op while off", () => {
    expect(applyAdminDateFilter(GAME_REGISTRY, ADMIN_DATE_FILTER_OFF)).toBe(GAME_REGISTRY);
  });

  it("keeps only games inside the day range, ordered by that date", () => {
    for (const basis of ["added", "updated"] as const) {
      const dated = GAME_REGISTRY.filter((g) => gameDateFor(g.id, basis));
      expect(dated.length).toBeGreaterThan(0);
      const day = kstDay(gameDateFor(dated[0].id, basis));
      const out = applyAdminDateFilter(GAME_REGISTRY, { basis, from: day, to: day, order: "desc" });
      expect(out.map((g) => g.id)).toContain(dated[0].id);
      for (const g of out) expect(kstDay(gameDateFor(g.id, basis))).toBe(day);

      const all = applyAdminDateFilter(GAME_REGISTRY, { basis, from: "", to: "", order: "desc" });
      expect(all).toHaveLength(GAME_REGISTRY.length);
      const times = all.map((g) => Date.parse(gameDateFor(g.id, basis))).filter(Number.isFinite);
      expect(times).toEqual([...times].sort((a, b) => b - a));
      const asc = applyAdminDateFilter(GAME_REGISTRY, { basis, from: "", to: "", order: "asc" });
      expect(asc[0].id).toBe(all.filter((g) => gameDateFor(g.id, basis)).at(-1)?.id);
    }
  });

  it("accepts a reversed range", () => {
    const a = applyAdminDateFilter(GAME_REGISTRY, { basis: "added", from: "2026-12-01", to: "2026-11-01", order: "desc" });
    const b = applyAdminDateFilter(GAME_REGISTRY, { basis: "added", from: "2026-11-01", to: "2026-12-01", order: "desc" });
    expect(a.map((g) => g.id)).toEqual(b.map((g) => g.id));
  });
});
