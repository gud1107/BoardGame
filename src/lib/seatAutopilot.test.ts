import { describe, expect, it } from "vitest";
import { holdSeatAutopilot, isSeatOnAutopilot, subscribeSeatAutopilot } from "./seatAutopilot";

describe("seat autopilot (bot plays my seat → no MY TURN alerts)", () => {
  it("is on while any hold is active, and release is idempotent", () => {
    expect(isSeatOnAutopilot()).toBe(false);
    const a = holdSeatAutopilot();
    const b = holdSeatAutopilot();
    expect(isSeatOnAutopilot()).toBe(true);
    a();
    a(); // double release must not cancel b's hold
    expect(isSeatOnAutopilot()).toBe(true);
    b();
    expect(isSeatOnAutopilot()).toBe(false);
  });

  it("notifies subscribers on change", () => {
    let calls = 0;
    const off = subscribeSeatAutopilot(() => calls++);
    const release = holdSeatAutopilot();
    release();
    off();
    holdSeatAutopilot()();
    expect(calls).toBe(2);
  });
});
