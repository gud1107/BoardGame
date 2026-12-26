import { describe, expect, it } from "vitest";
import { HEIR_TURN_MS, hostHeir } from "./hostHeir";

describe("hostHeir", () => {
  it("gives the lowest seat the first turn", () => {
    expect(hostHeir([3, 1, 2], -500)).toBe(1);
    expect(hostHeir([3, 1, 2], 0)).toBe(1);
    expect(hostHeir([], 0)).toBe(-1);
  });

  it("moves on when a candidate does not answer (the old host reloaded and lost its state)", () => {
    expect(hostHeir([0, 1], HEIR_TURN_MS - 1)).toBe(0);
    expect(hostHeir([0, 1], HEIR_TURN_MS)).toBe(1);
    expect(hostHeir([0, 1], HEIR_TURN_MS * 2)).toBe(0);
  });

  it("puts a preferred seat first, then the others", () => {
    expect(hostHeir([0, 2, 4], 0, 4)).toBe(4);
    expect(hostHeir([0, 2, 4], HEIR_TURN_MS, 4)).toBe(0);
    expect(hostHeir([0, 2], 0, 4)).toBe(0);
  });
});
