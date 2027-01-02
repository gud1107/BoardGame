import { describe, expect, it } from "vitest";
import { fitZoom, frameDelta, fullscreenColumnPx, fullscreenZoom, minFitZoom, minFrameH } from "./GameFullscreen";

describe("fullscreenZoom", () => {
  it("never shrinks below 1 (phones, small windows)", () => {
    expect(fullscreenZoom(390, 844, 672)).toBe(1);
    expect(fullscreenZoom(844, 390, 672)).toBe(1);
    expect(fullscreenZoom(1280, 720, 672)).toBe(1);
  });
  it("scales with resolution, bounded by height", () => {
    expect(fullscreenZoom(1920, 1080, 672)).toBeCloseTo(1.38, 2);
    expect(fullscreenZoom(2560, 1440, 672)).toBeCloseTo(1.84, 2);
    expect(fullscreenZoom(1440, 900, 672)).toBeCloseTo(1.15, 2);
  });
  it("is bounded by width for wide columns and capped at 2", () => {
    expect(fullscreenZoom(1920, 1080, 1536)).toBeCloseTo(1.23, 2);
    expect(fullscreenZoom(5120, 2880, 672)).toBe(2);
  });
});

describe("fullscreenColumnPx", () => {
  it("widens the zoomed column to span the whole monitor", () => {
    const z = fullscreenZoom(1920, 1080, 672);
    expect(fullscreenColumnPx(1920, z) * z).toBeLessThanOrEqual(1920 - 32);
    expect(fullscreenColumnPx(1920, z) * z).toBeGreaterThan(1920 - 32 - 2);
    expect(fullscreenColumnPx(1920, z)).toBeGreaterThan(672);
  });
  it("is safe before the viewport is measured", () => {
    expect(fullscreenColumnPx(0, 1.38)).toBe(0);
  });
});

describe("minFitZoom", () => {
  it("never scales a board down on a phone, upright or sideways", () => {
    expect(minFitZoom(390, 844)).toBe(1);
    expect(minFitZoom(844, 390)).toBe(1);
    expect(fitZoom(1, 2000, 700, minFitZoom(390, 700))).toBe(1);
  });
  it("still lets a laptop screen shrink a long board to 80%", () => {
    expect(minFitZoom(1366, 768)).toBe(0.8);
  });
});

describe("fitZoom", () => {
  it("keeps the resolution zoom when the board fits", () => {
    expect(fitZoom(1.38, 600, 1000)).toBe(1.38);
  });
  it("scales a long board down to fit the screen height", () => {
    expect(fitZoom(1.38, 1000, 1000)).toBe(1);
    expect(fitZoom(1.38, 900, 1000)).toBeCloseTo(1.11, 2);
  });
  it("goes below 1 only down to 0.8", () => {
    expect(fitZoom(1, 1000, 900)).toBe(0.9);
    expect(fitZoom(1, 2000, 700)).toBe(0.8);
  });
  it("is safe before anything is measured", () => {
    expect(fitZoom(1.38, 0, 1000)).toBe(1.38);
  });
});

describe("frameDelta", () => {
  it("grows into free space under the column", () => {
    expect(frameDelta(200, 438, 1080)).toBe(200);
  });
  it("leaves small gaps and overflows alone", () => {
    expect(frameDelta(10, 438, 1080)).toBe(0);
    expect(frameDelta(-5, 438, 1080)).toBe(0);
  });
  it("shrinks the frame when the page runs off the bottom, down to the minimum", () => {
    expect(frameDelta(-100, 600, 768)).toBe(-100);
    expect(frameDelta(-300, 438, 768)).toBe(-(438 - minFrameH(768)));
    expect(frameDelta(-300, minFrameH(768) + 10, 768)).toBe(0);
  });
});
