import { describe, expect, it } from "vitest";
import { SWITCH_MARGIN, chooseDriverSeat, decideBotDriver, driverScore } from "./useBotDriver";

const occ = (...seats: number[]) => seats.map((seat) => ({ seat }));

describe("decideBotDriver", () => {
  it("the room's creator always drives", () => {
    expect(decideBotDriver({ isHost: true, hostAway: false, occupants: occ(0, 1), mySeat: 0 })).toBe(true);
  });

  it("guests never drive while the host is around (or within the grace)", () => {
    expect(decideBotDriver({ isHost: false, hostAway: false, occupants: occ(1, 2), mySeat: 1 })).toBe(false);
  });

  it("once the host is away, only the lowest connected seat drives", () => {
    const occupants = occ(3, 1, 2);
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants, mySeat: 1 })).toBe(true);
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants, mySeat: 2 })).toBe(false);
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants, mySeat: 3 })).toBe(false);
  });

  it("works for string seats and an unseated client", () => {
    const occupants = [{ seat: "p2" }, { seat: "p1" }];
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants, mySeat: "p1" })).toBe(true);
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants, mySeat: null })).toBe(false);
  });

  it("a creator who came back as a guest (no isHost flag) drives again from seat 0", () => {
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants: occ(0, 2), mySeat: 0 })).toBe(true);
  });

  it("follows the chosen driver seat, falling back to the lowest seat if it left", () => {
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants: occ(1, 2), mySeat: 2, driverSeat: 2 })).toBe(true);
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants: occ(1, 2), mySeat: 1, driverSeat: 2 })).toBe(false);
    expect(decideBotDriver({ isHost: false, hostAway: true, occupants: occ(1, 2), mySeat: 1, driverSeat: 3 })).toBe(true);
  });
});

describe("driver choice by device", () => {
  const phone = { visible: true, lagMs: 300, cores: 4, memoryGb: 2, effectiveType: "3g", rttMs: 300 };
  const laptop = { visible: true, lagMs: 20, cores: 8, memoryGb: 8, effectiveType: "4g", rttMs: 50 };

  it("an on-screen tab always beats a backgrounded one", () => {
    expect(driverScore({ ...phone })).toBeGreaterThan(driverScore({ ...laptop, visible: false }));
  });

  it("a fast, idle device beats a slow, busy one", () => {
    expect(driverScore(laptop) - driverScore(phone)).toBeGreaterThan(SWITCH_MARGIN);
  });

  it("picks the best score, ties to the lowest seat, unscored → lowest seat", () => {
    expect(chooseDriverSeat(occ(1, 2, 3), new Map([["1", 90], ["2", 140], ["3", 120]]), null)).toBe(2);
    expect(chooseDriverSeat(occ(1, 2), new Map([["1", 100], ["2", 100]]), null)).toBe(1);
    expect(chooseDriverSeat(occ(2, 3), new Map(), null)).toBe(2);
  });

  it("keeps the current driver unless someone is clearly better", () => {
    expect(chooseDriverSeat(occ(1, 2), new Map([["1", 120], ["2", 130]]), 1)).toBe(1);
    expect(chooseDriverSeat(occ(1, 2), new Map([["1", 20], ["2", 130]]), 1)).toBe(2);
  });

  it("drops a driver who left", () => {
    expect(chooseDriverSeat(occ(2, 3), new Map([["1", 200], ["2", 100], ["3", 90]]), 1)).toBe(2);
  });
});
