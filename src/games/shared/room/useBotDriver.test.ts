import { describe, expect, it } from "vitest";
import { decideBotDriver } from "./useBotDriver";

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
});
