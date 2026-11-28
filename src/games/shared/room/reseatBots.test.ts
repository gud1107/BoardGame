import { describe, expect, it } from "vitest";
import { distinctSeatsFilled, reseatBots } from "./reseatBots";

describe("distinctSeatsFilled", () => {
  it("waits while two guests share a seat even though the head count is full", () => {
    expect(distinctSeatsFilled([0, 1, 1], [], 3)).toBe(false);
  });
  it("starts once every seat is distinct", () => {
    expect(distinctSeatsFilled([0, 1, 2], [], 3)).toBe(true);
    expect(distinctSeatsFilled([0], [1, 2], 3)).toBe(true);
  });
  it("counts a human sitting on a bot's seat as a clash", () => {
    expect(distinctSeatsFilled([0, 1], [1, 2], 3)).toBe(false);
  });
  it("is not full below the target", () => {
    expect(distinctSeatsFilled([0, 1], [], 3)).toBe(false);
  });
});

describe("reseatBots", () => {
  it("leaves the roster alone when no human sits on a bot", () => {
    expect(reseatBots([1, 2], [0], 4, true)).toEqual({ changed: false, seats: [1, 2], from: [0, 1] });
  });

  it("moves a bot to the free seat when a guest lands on it while waiting", () => {
    // host 0 + bots 1,2 in a 4-seat room; a guest who hadn't heard the roster takes seat 1
    const r = reseatBots([1, 2], [0, 1], 4, true);
    expect(r.changed).toBe(true);
    expect(r.seats).toEqual([3, 2]);
    expect(r.from).toEqual([0, 1]);
    // every seat is now filled, so the room can auto-start
    expect(new Set([0, 1, ...r.seats]).size).toBe(4);
  });

  it("drops the bot when no seat is free", () => {
    expect(reseatBots([1, 2, 3], [0, 1], 4, true)).toEqual({ changed: true, seats: [2, 3], from: [1, 2] });
  });

  it("only drops (never moves) mid-match, where taking a bot's seat reclaims it", () => {
    expect(reseatBots([1, 2], [0, 1], 4, false)).toEqual({ changed: true, seats: [2], from: [1] });
  });

  it("gives two displaced bots two different free seats", () => {
    const r = reseatBots([1, 2], [0, 1, 2], 6, true);
    expect(r.seats).toEqual([3, 4]);
  });
});
