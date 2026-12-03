import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { afterDisconnectGrace, DISCONNECT_VOTE_GRACE_MS, isBackInPresence } from "./disconnectGrace";

type P = { deviceId: string; seat: number };

function fakeChannel(present: P[], state = "joined") {
  return { state, presenceState: () => ({ a: present }) };
}

describe("afterDisconnectGrace", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does nothing before the grace period ends", () => {
    const cb = vi.fn();
    afterDisconnectGrace(fakeChannel([]), [{ deviceId: "x", seat: 1 }], cb);
    vi.advanceTimersByTime(DISCONNECT_VOTE_GRACE_MS - 1);
    expect(cb).not.toHaveBeenCalled();
  });

  it("reports a player who stayed away", () => {
    const cb = vi.fn();
    afterDisconnectGrace(fakeChannel([{ deviceId: "h", seat: 0 }]), [{ deviceId: "x", seat: 1 }], cb);
    vi.advanceTimersByTime(DISCONNECT_VOTE_GRACE_MS);
    expect(cb).toHaveBeenCalledWith([{ deviceId: "x", seat: 1 }]);
  });

  it("skips a player who came back (presence flap)", () => {
    const present: P[] = [{ deviceId: "h", seat: 0 }];
    const cb = vi.fn();
    afterDisconnectGrace(fakeChannel(present), [{ deviceId: "x", seat: 1 }], cb);
    present.push({ deviceId: "x", seat: 1 });
    vi.advanceTimersByTime(DISCONNECT_VOTE_GRACE_MS);
    expect(cb).not.toHaveBeenCalled();
  });

  it("only reports the ones still gone", () => {
    const cb = vi.fn();
    afterDisconnectGrace(
      fakeChannel([{ deviceId: "y", seat: 2 }]),
      [{ deviceId: "x", seat: 1 }, { deviceId: "y", seat: 2 }],
      cb,
    );
    vi.advanceTimersByTime(DISCONNECT_VOTE_GRACE_MS);
    expect(cb).toHaveBeenCalledWith([{ deviceId: "x", seat: 1 }]);
  });

  it("stays quiet once the channel is closed", () => {
    const cb = vi.fn();
    afterDisconnectGrace(fakeChannel([], "closed"), [{ deviceId: "x", seat: 1 }], cb);
    vi.advanceTimersByTime(DISCONNECT_VOTE_GRACE_MS);
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("isBackInPresence", () => {
  it("matches the same seat from a new device (reload / new tab)", () => {
    expect(isBackInPresence({ deviceId: "old", seat: 3 }, [{ deviceId: "new", seat: 3 }])).toBe(true);
  });
  it("matches by role for role-keyed rooms", () => {
    expect(isBackInPresence({ role: "white" }, [{ role: "white" }])).toBe(true);
    expect(isBackInPresence({ role: "white" }, [{ role: "black" }])).toBe(false);
  });
});
