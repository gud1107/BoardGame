import { describe, expect, it } from "vitest";
import { secondTick } from "./secondTick";

const shown = (deadline: number, now: number) => Math.ceil((deadline - now) / 1000);

describe("secondTick", () => {
  it("keeps the previous value inside the same countdown second", () => {
    const deadline = 10_340;
    expect(secondTick(1_400, 1_600, deadline)).toBe(1_400);
    expect(secondTick(1_400, 2_339, deadline)).toBe(1_400);
    expect(secondTick(1_400, 2_340, deadline)).toBe(2_340);
  });

  it("never changes the countdown a board shows", () => {
    const deadline = 30_777;
    let state = 0;
    for (let now = 0; now <= 31_000; now += 250) {
      state = secondTick(state, now, deadline);
      expect(shown(deadline, state)).toBe(shown(deadline, now));
    }
  });

  it("re-renders at most once per second", () => {
    let state = 0;
    let renders = 0;
    for (let now = 0; now < 10_000; now += 250) {
      const next = secondTick(state, now, 123);
      if (next !== state) renders++;
      state = next;
    }
    expect(renders).toBeLessThanOrEqual(10);
  });

  it("falls back to wall-clock seconds with no anchor", () => {
    expect(secondTick(5_100, 5_900, null)).toBe(5_100);
    expect(secondTick(5_100, 6_000, null)).toBe(6_000);
  });
});
