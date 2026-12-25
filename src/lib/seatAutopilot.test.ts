import { describe, expect, it, vi } from "vitest";
import { holdSeatAutopilot, isSeatOnAutopilot, seatAutopilotEndedWithin, subscribeSeatAutopilot } from "./seatAutopilot";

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

  it("reports a just-ended takeover only briefly, and never while a hold is active", () => {
    const a = holdSeatAutopilot();
    const b = holdSeatAutopilot();
    a();
    expect(seatAutopilotEndedWithin(4000)).toBe(false); // b still holds
    b();
    const now = Date.now();
    expect(seatAutopilotEndedWithin(4000, now)).toBe(true);
    expect(seatAutopilotEndedWithin(4000, now + 5000)).toBe(false);
    const c = holdSeatAutopilot();
    expect(seatAutopilotEndedWithin(4000, now)).toBe(false);
    c();
  });

  it("times the reclaim window from the release, not the hold or the click (slow network)", () => {
    vi.useFakeTimers();
    try {
      const release = holdSeatAutopilot();
      vi.advanceTimersByTime(5000); // the reclaim broadcast takes 5 s to come back
      expect(seatAutopilotEndedWithin(1500)).toBe(false);
      release(); // banner unmounts when the echo arrives
      vi.advanceTimersByTime(30); // MY TURN edge on the next render
      expect(seatAutopilotEndedWithin(1500)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
