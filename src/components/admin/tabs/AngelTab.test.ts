import { describe, expect, it } from "vitest";
import { summarizeAngelRows } from "./AngelTab";

describe("summarizeAngelRows", () => {
  it("splits first-match counts by cohort and tallies on/off", () => {
    const s = summarizeAngelRows([
      { event: "first_start", detail: "angel", n: 10, devices: 9 },
      { event: "first_complete", detail: "angel", n: 7, devices: 7 },
      { event: "first_takeover", detail: "angel", n: 1, devices: 1 },
      { event: "first_start", detail: "none", n: 20, devices: 20 },
      { event: "first_complete", detail: "none", n: 8, devices: 8 },
      { event: "angel_on", detail: "ask", n: 6, devices: 6 },
      { event: "angel_on", detail: "toggle", n: 2, devices: 2 },
      { event: "angel_decline", detail: "ask", n: 4, devices: 4 },
      { event: "angel_off", detail: "bubble", n: 1, devices: 1 },
      { event: "angel_graduate", detail: "", n: 3, devices: 3 },
      { event: "first_start", detail: "bogus", n: 99, devices: 99 },
    ]);
    expect(s.first.angel).toEqual({ starts: 10, completes: 7, takeovers: 1 });
    expect(s.first.none).toEqual({ starts: 20, completes: 8, takeovers: 0 });
    expect(s.first.declined).toEqual({ starts: 0, completes: 0, takeovers: 0 });
    expect(s.on).toEqual({ ask: 6, toggle: 2 });
    expect([s.declined, s.off, s.graduated]).toEqual([4, 1, 3]);
  });
  it("tallies folded lines by wiggle state and when they were opened", () => {
    const s = summarizeAngelRows([
      { event: "fold_seen", detail: "nudge", n: 20, devices: 5 },
      { event: "fold_seen", detail: "quiet", n: 4, devices: 2 },
      { event: "fold_open", detail: "early", n: 3, devices: 3 },
      { event: "fold_open", detail: "nudged", n: 6, devices: 4 },
      { event: "fold_open", detail: "late", n: 1, devices: 1 },
      { event: "fold_open", detail: "quiet", n: 1, devices: 1 },
      { event: "fold_open", detail: "bogus", n: 9, devices: 9 },
    ]);
    expect(s.folds).toEqual({ seen: { nudge: 20, quiet: 4 }, open: { early: 3, nudged: 6, late: 1, quiet: 1 } });
  });
});
