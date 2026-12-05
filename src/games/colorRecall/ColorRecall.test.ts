import { describe, expect, it } from "vitest";
import { deltaE2000, hexToHsb, hintsFor, hsbToHex, hsbToRgb, pointsFor, rgbToHsb, rgbToLab, tierOf, withIga } from "./color";
import { NAMED_COLORS } from "./data";
import { applyAction, computeRankings, isLegal, moveHash, phaseMs, sanitizeOptions, shareText, startColor, startGame, targetOf, targetVisible, titles, type ColorState, type Move } from "./engine";
import { chooseBotMove } from "./bot";
import { colorRecallStatDetails } from "./stats";
import { colorRecallCues } from "./colorRecallSound";
import { seededRng } from "@/lib/rng";

const adv = (s: ColorState) => applyAction(s, { type: "advance", step: s.step });
/** From ready, step to the make phase. */
function toMake(s: ColorState): ColorState {
  while (s.phase === "ready" || s.phase === "memorize") s = adv(s);
  return s;
}
/** Commit + reveal everyone's moves (null = stay silent). */
function play(s: ColorState, moves: (Move | null)[]): ColorState {
  s = toMake(s);
  moves.forEach((m, seat) => {
    if (m) s = applyAction(s, { type: "commit", seat, step: s.step, hash: moveHash(m, `salt${seat}`) });
  });
  if (s.phase === "make") s = adv(s);
  moves.forEach((m, seat) => {
    if (m && s.phase === "reveal") s = applyAction(s, { type: "reveal", seat, step: s.step, move: m, salt: `salt${seat}` });
  });
  return s;
}

describe("colour math", () => {
  it("round-trips HSB ↔ RGB ↔ hex", () => {
    expect(hsbToRgb({ h: 0, s: 100, b: 100 })).toEqual([255, 0, 0]);
    expect(hsbToRgb({ h: 120, s: 100, b: 100 })).toEqual([0, 255, 0]);
    expect(hsbToRgb({ h: 240, s: 100, b: 50 })).toEqual([0, 0, 128]);
    expect(hsbToHex({ h: 0, s: 0, b: 100 })).toBe("#FFFFFF");
    expect(rgbToHsb(255, 165, 0)).toEqual({ h: 39, s: 100, b: 100 });
    for (const c of NAMED_COLORS) {
      const back = hsbToHex(hexToHsb(c.hex));
      const a = rgbToLab(hsbToRgb(hexToHsb(c.hex)));
      const n = parseInt(c.hex.slice(1), 16);
      expect(deltaE2000(a, rgbToLab([(n >> 16) & 255, (n >> 8) & 255, n & 255]))).toBeLessThan(1.2);
      expect(back).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it("CIEDE2000 matches Sharma et al. reference pairs", () => {
    // pairs 1, 7, 17, 25 of the published test data
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(deltaE2000([50, 0, 0], [50, -1, 2])).toBeCloseTo(2.3669, 3);
    expect(deltaE2000([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 3);
    expect(deltaE2000([60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387])).toBeCloseTo(1.2644, 3);
    expect(deltaE2000([40, 10, 10], [40, 10, 10])).toBe(0);
  });

  it("points curve and tiers", () => {
    expect(pointsFor(0)).toBe(100);
    expect(pointsFor(2)).toBe(97.3);
    expect(pointsFor(5)).toBe(85.2);
    expect(pointsFor(10)).toBe(59);
    expect(pointsFor(20)).toBe(26.5);
    expect(tierOf(97)).toBe("perfect");
    expect(tierOf(96.9)).toBe("great");
    expect(tierOf(10)).toBe("miss");
  });

  it("hints name the worst channel first and use the right particle", () => {
    expect(withIga("보라")).toBe("보라가");
    expect(withIga("초록")).toBe("초록이");
    const h = hintsFor({ h: 200, s: 80, b: 80 }, { h: 200, s: 80, b: 40 });
    expect(h[0]).toContain("밝게");
    expect(hintsFor({ h: 10, s: 50, b: 50 }, { h: 10, s: 50, b: 50 })).toEqual([]);
    expect(hintsFor({ h: 120, s: 90, b: 90 }, { h: 300, s: 90, b: 90 })[0]).toContain("초록 쪽");
  });
});

describe("setup", () => {
  it("random targets: legal, not murky, consecutive hues ≥ 45° apart", () => {
    for (let seed = 1; seed < 80; seed++) {
      const s = startGame(4, seed, { rounds: 10 });
      expect(s.targets.length).toBe(10);
      s.targets.forEach((t, i) => {
        expect(isLegal(t.color)).toBe(true);
        expect(t.color.s).toBeGreaterThanOrEqual(25);
        expect(t.color.b).toBeGreaterThanOrEqual(30);
        if (i > 0) {
          const d = Math.abs(((t.color.h - s.targets[i - 1].color.h + 540) % 360) - 180);
          expect(d).toBeGreaterThanOrEqual(45);
        }
      });
    }
  });

  it("name mode uses distinct named colours", () => {
    const s = startGame(3, 9, { mode: "name", rounds: 10 });
    expect(new Set(s.targets.map((t) => t.named)).size).toBe(10);
    expect(NAMED_COLORS.length).toBeGreaterThanOrEqual(50);
    expect(new Set(NAMED_COLORS.map((c) => c.name)).size).toBe(NAMED_COLORS.length);
  });

  it("sanitizes options and is deterministic", () => {
    expect(sanitizeOptions({ mode: "nope" as never, rounds: 7 as never, memoSec: 9 as never })).toEqual({ mode: "memory", rounds: 5, memoSec: 3, tool: "slider" });
    expect(startGame(4, 77, { mode: "match" })).toEqual(startGame(4, 77, { mode: "match" }));
  });

  it("start colours are seeded, per seat, and never close to the target", () => {
    const s = startGame(8, 5, { rounds: 10 });
    for (let round = 1; round <= 10; round++)
      for (let seat = 0; seat < 8; seat++) {
        const c = startColor(s, seat, round);
        expect(isLegal(c)).toBe(true);
        expect(pointsFor(deltaE2000(rgbToLab(hsbToRgb(c)), rgbToLab(hsbToRgb(targetOf(s, round).color))))).toBeLessThan(60);
      }
    expect(startColor(s, 0)).toEqual(startColor(s, 0));
    expect(startColor(s, 0)).not.toEqual(startColor(s, 1));
  });
});

describe("phases", () => {
  it("memory: ready → memorize (memoSec) → make → reveal → resolved", () => {
    let s = startGame(2, 1, { mode: "memory", memoSec: 5 });
    expect(s.phase).toBe("ready");
    expect(targetVisible(s)).toBe(false);
    s = adv(s);
    expect(s.phase).toBe("memorize");
    expect(phaseMs(s)).toBe(5000);
    expect(targetVisible(s)).toBe(true);
    s = adv(s);
    expect(s.phase).toBe("make");
    expect(targetVisible(s)).toBe(false);
    expect(phaseMs(s)).toBe(20000);
  });

  it("match shows the target while making; name never shows it before results", () => {
    let m = adv(startGame(2, 1, { mode: "match" }));
    expect(m.phase).toBe("make");
    expect(targetVisible(m)).toBe(true);
    expect(phaseMs(m)).toBe(15000);
    let n = adv(startGame(2, 1, { mode: "name" }));
    expect(n.phase).toBe("make");
    expect(targetVisible(n)).toBe(false);
    n = play(n, [{ h: 0, s: 0, b: 50 }, null]);
    expect(targetVisible(n)).toBe(true);
    m = play(m, [null, null]);
    expect(m.phase).toBe("resolved");
  });

  it("rejects commits outside make, stale steps and double commits", () => {
    let s = startGame(2, 3);
    const mv: Move = { h: 10, s: 50, b: 50 };
    expect(applyAction(s, { type: "commit", seat: 0, step: s.step, hash: "x1" })).toBe(s);
    s = toMake(s);
    const a = applyAction(s, { type: "commit", seat: 0, step: s.step, hash: moveHash(mv, "q") });
    expect(applyAction(a, { type: "commit", seat: 0, step: a.step, hash: "other" })).toBe(a);
    expect(applyAction(a, { type: "commit", seat: 1, step: a.step - 1, hash: "z" })).toBe(a);
  });
});

describe("scoring", () => {
  it("exact colour = 100, ranks share ties, silent seats score 0", () => {
    let s = startGame(4, 11);
    const t = targetOf(s).color;
    const off: Move = { h: (t.h + 40) % 360, s: t.s, b: t.b };
    s = play(s, [t, t, off, null]);
    expect(s.phase).toBe("resolved");
    expect(s.last!.points[0]).toBe(100);
    expect(s.last!.ranks).toEqual([1, 1, 3, null]);
    expect(s.last!.points[3]).toBe(0);
    expect(s.scores[0]).toBe(100);
    expect(s.last!.points[2]).toBeLessThan(80);
  });

  it("a reveal that doesn't match its hash (or is illegal) counts as no answer", () => {
    let s = toMake(startGame(2, 4));
    const good: Move = { h: 100, s: 50, b: 50 };
    s = applyAction(s, { type: "commit", seat: 0, step: s.step, hash: moveHash(good, "a") });
    s = applyAction(s, { type: "commit", seat: 1, step: s.step, hash: moveHash(good, "b") });
    expect(s.phase).toBe("reveal");
    s = applyAction(s, { type: "reveal", seat: 0, step: s.step, move: { h: 101, s: 50, b: 50 }, salt: "a" });
    expect(s.commits[0]).toBe("x");
    s = applyAction(s, { type: "reveal", seat: 1, step: s.step, move: good, salt: "b" });
    expect(s.phase).toBe("resolved");
    expect(s.last!.moves[0]).toBeNull();
    expect(s.last!.moves[1]).toEqual(good);
    expect(isLegal({ h: 360, s: 0, b: 0 })).toBe(false);
    expect(isLegal({ h: 1.5, s: 0, b: 0 })).toBe(false);
  });

  it("full game ends after the last round with rankings, stats, titles and share text", () => {
    let s = startGame(3, 21, { rounds: 5 });
    while (s.phase !== "ended") {
      if (s.phase === "ready") {
        const t = targetOf(s).color;
        s = play(s, [t, { h: (t.h + 8) % 360, s: t.s, b: t.b }, { h: (t.h + 90) % 360, s: 10, b: 20 }]);
      } else s = adv(s);
    }
    expect(s.history.length).toBe(5);
    const rk = computeRankings(s);
    expect(rk[0].seat).toBe(0);
    expect(s.scores[0]).toBe(500);
    const d = colorRecallStatDetails(s, 0);
    expect(d.perfects).toBe(5);
    expect(d.wins).toBe(1);
    expect(d.maxScore).toBe(500);
    expect(d.roundTops).toBe(5);
    expect(colorRecallStatDetails(s, 2).wins).toBe(0);
    expect(titles(s).sharpest).toBe(0);
    expect(shareText(s, 0)).toContain("500.0/500");
    expect(shareText(s, 0)).toContain("🟪🟪🟪🟪🟪");
  });

  it("solo games never count a win", () => {
    let s = startGame(1, 2);
    while (s.phase !== "ended") s = s.phase === "ready" ? play(s, [targetOf(s).color]) : adv(s);
    expect(colorRecallStatDetails(s, 0).wins).toBe(0);
    expect(titles(s)).toEqual({ sharpest: null, steady: null });
  });
});

describe("bots and sound", () => {
  it("bot moves are legal and higher levels land closer", () => {
    const rng = seededRng(5);
    const avg = (lv: number) => {
      let sum = 0;
      for (let g = 0; g < 60; g++) {
        const s = toMake(startGame(2, 100 + g));
        const m = chooseBotMove(s, 1, lv as never, rng);
        expect(isLegal(m)).toBe(true);
        sum += pointsFor(deltaE2000(rgbToLab(hsbToRgb(m)), rgbToLab(hsbToRgb(targetOf(s).color))));
      }
      return sum / 60;
    };
    const lo = avg(1);
    const hi = avg(10);
    expect(hi).toBeGreaterThan(lo + 20);
    expect(hi).toBeGreaterThan(60);
  });

  it("cues: card, show, hide, reveal + my tier, victory", () => {
    const cue = colorRecallCues(0);
    let s = startGame(1, 8);
    const s1 = adv(s);
    expect(cue(s, s1)).toContain("show");
    const s2 = adv(s1);
    expect(cue(s1, s2)).toContain("hide");
    s = play(s2, [targetOf(s2).color]);
    expect(cue(s2, s)).toEqual(expect.arrayContaining(["reveal", "perfect"]));
  });
});

describe("🎨 paint tool", () => {
  it("mixes like paint, not like light", async () => {
    const { mixToHsb, isValidMix } = await import("./paint");
    const { familyOf } = await import("./color");
    expect(familyOf(mixToHsb([0, 1, 1, 0, 0])!)).toBe("초록");
    expect(familyOf(mixToHsb([1, 1, 0, 0, 0])!)).toBe("주황");
    expect(familyOf(mixToHsb([1, 0, 1, 0, 0])!)).toBe("보라");
    expect(familyOf(mixToHsb([0, 0, 0, 1, 1])!)).toBe("회색");
    expect(mixToHsb([2, 0, 2, 0, 0])).toEqual(mixToHsb([1, 0, 1, 0, 0]));
    expect(mixToHsb([0, 0, 0, 0, 0])).toBeNull();
    expect(isValidMix([0, 0, 0, 0, 0])).toBe(false);
    expect(isValidMix([99, 0, 0, 0, 0])).toBe(true);
    expect(isValidMix([100, 0, 0, 0, 0])).toBe(false);
    expect(isValidMix([1, 0, 0, 0])).toBe(false);
  });

  it("name mode can't use paint; targets carry recipes; exact recipe scores 100", async () => {
    const { mixToHsb } = await import("./paint");
    expect(sanitizeOptions({ mode: "name", tool: "paint" }).tool).toBe("slider");
    let s = startGame(2, 42, { mode: "match", tool: "paint" });
    for (const t of s.targets) expect(mixToHsb(t.mix!)).toEqual(t.color);
    const mix = targetOf(s).mix!;
    // seat 1 claims the exact target colour without a recipe → rejected
    s = play(s, [{ ...mixToHsb(mix)!, mix }, { ...targetOf(s).color }]);
    expect(s.last!.points[0]).toBe(100);
    expect(s.last!.moves[1]).toBeNull();
  });

  it("paint colour comes from the recipe, not the claimed h/s/b", async () => {
    const { mixToHsb } = await import("./paint");
    let s = startGame(1, 7, { mode: "memory", tool: "paint" });
    const mix = [0, 0, 1, 0, 0];
    s = play(s, [{ h: 0, s: 0, b: 100, mix }]);
    expect(s.last!.moves[0]).toEqual({ ...mixToHsb(mix)!, mix });
    expect(phaseMs({ ...s, phase: "make" })).toBe(30_000);
  });

  it("paint bots return valid recipes", async () => {
    const { isValidMix, mixToHsb } = await import("./paint");
    const s = toMake(startGame(3, 9, { mode: "memory", tool: "paint" }));
    const rng = seededRng(1);
    for (const lv of [1, 5, 10]) {
      const m = chooseBotMove(s, 0, lv as never, rng);
      expect(isValidMix(m.mix)).toBe(true);
      expect(mixToHsb(m.mix!)).toEqual({ h: m.h, s: m.s, b: m.b });
    }
  });
});
