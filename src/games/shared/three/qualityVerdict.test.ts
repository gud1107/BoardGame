import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PROBE, activeTier, autoTier, judgeWindow, median, noteActiveTier, readDetailPref, readVerdict, recordVerdict, savedTier, writeDetailPref } from "./qualityVerdict";

describe("judgeWindow", () => {
  it("upgrades a low-detail device only with plenty of room and real 60 fps", () => {
    expect(judgeWindow("low", 4, 16.7)).toBe("high");
    expect(judgeWindow("low", PROBE.upgradeWorkMs, PROBE.upgradeIntervalMs)).toBe("high");
    // measured on a mid laptop: 23 ms of work at low detail — high would not fit
    expect(judgeWindow("low", 23, 25)).toBeNull();
    // light main thread but frames arriving slowly (GPU-bound) — stay low
    expect(judgeWindow("low", 4, 33)).toBeNull();
  });

  it("sends a device back to low when high detail runs at 40 fps or worse", () => {
    expect(judgeWindow("high", 30, 25)).toBe("low");
    expect(judgeWindow("high", 40, 47)).toBe("low");
    expect(judgeWindow("high", 12, 16.7)).toBeNull();
    expect(judgeWindow("high", 14, 20)).toBeNull();
  });
});

describe("median", () => {
  it("is the middle value (mean of the middle two for even counts), 0 when empty", () => {
    expect(median([])).toBe(0);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("remembered verdict", () => {
  const store = new Map<string, string>();
  const g = globalThis as unknown as { window?: unknown };
  beforeEach(() => {
    store.clear();
    g.window = { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } };
  });
  afterEach(() => {
    delete g.window;
  });

  it("opens low until the device has proved itself, then high", () => {
    expect(readVerdict()).toBeNull();
    expect(savedTier()).toBe("low");
    recordVerdict("high", { workMs: 4.23, intervalMs: 16.7 });
    expect(readVerdict()).toBe("high");
    expect(savedTier()).toBe("high");
    recordVerdict("low", { workMs: 30, intervalMs: 28 });
    expect(savedTier()).toBe("low");
  });

  it("treats a corrupt or foreign value as no verdict", () => {
    store.set("bg.gfx.verdict.v1", "{not json");
    expect(readVerdict()).toBeNull();
    store.set("bg.gfx.verdict.v1", JSON.stringify({ tier: "ultra" }));
    expect(savedTier()).toBe("low");
  });

  it("lets the player's ••• choice override the verdict, and 자동 follow it again", () => {
    recordVerdict("high", { workMs: 4, intervalMs: 16.7 });
    expect(readDetailPref()).toBe("auto");
    writeDetailPref("low");
    expect(readDetailPref()).toBe("low");
    expect(savedTier()).toBe("low");
    expect(autoTier()).toBe("high");
    writeDetailPref("high");
    expect(savedTier()).toBe("high");
    writeDetailPref("auto");
    expect(store.has("bg.gfx.pref.v1")).toBe(false);
    recordVerdict("low", { workMs: 30, intervalMs: 30 });
    expect(savedTier()).toBe("low");
  });

  it("ignores an unknown stored choice", () => {
    store.set("bg.gfx.pref.v1", "ultra");
    expect(readDetailPref()).toBe("auto");
  });

  it("opens low on the server", () => {
    delete g.window;
    expect(savedTier()).toBe("low");
  });
});

describe("active tier", () => {
  it("passes the tier through and remembers it for the probe", () => {
    expect(noteActiveTier("high")).toBe("high");
    expect(activeTier()).toBe("high");
    noteActiveTier("low");
    expect(activeTier()).toBe("low");
  });
});
