import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CONFIRM_KEY, CONFIRM_MIN_MS, GAMES_DONE_KEY, QUICK_FLIP_MS, confirmTap, emptyTally, markGameDone, noteFail, noteFlip, noteTurnEnd, readConfirmPref, srcKey, writeConfirmPref } from "./touch";
import { clapView, startGame } from "./engine";
import ZodiacClapBoard from "./ZodiacClapBoard";

function memStore(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe("두 번 눌러 뒤집기 preference", () => {
  it("is on for a device that never finished a game, off after one", () => {
    const st = memStore();
    expect(readConfirmPref(st)).toBe(true);
    markGameDone(st);
    expect(st.m.get(GAMES_DONE_KEY)).toBe("1");
    expect(readConfirmPref(st)).toBe(false);
  });
  it("an explicit choice wins over the games count", () => {
    const st = memStore({ [GAMES_DONE_KEY]: "5" });
    writeConfirmPref(st, true);
    expect(st.m.get(CONFIRM_KEY)).toBe("on");
    expect(readConfirmPref(st)).toBe(true);
    writeConfirmPref(st, false);
    expect(readConfirmPref(memStore({ [CONFIRM_KEY]: "off" }))).toBe(false);
    expect(readConfirmPref(st)).toBe(false);
  });
  it("no storage (SSR / blocked) means off and never throws", () => {
    expect(readConfirmPref(null)).toBe(false);
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(readConfirmPref(broken)).toBe(false);
    expect(() => writeConfirmPref(broken, true)).not.toThrow();
    expect(() => markGameDone(broken)).not.toThrow();
  });
});

describe("confirmTap", () => {
  const y3 = srcKey({ kind: "yard", index: 3 });
  it("first tap lifts, a second tap on the same card flips", () => {
    expect(confirmTap(null, 4, y3, 1000)).toBe("arm");
    expect(confirmTap({ stage: 4, key: y3, at: 1000 }, 4, y3, 1000 + CONFIRM_MIN_MS)).toBe("flip");
  });
  it("a thumb bounce on the lifted card does not confirm it", () => {
    expect(confirmTap({ stage: 4, key: y3, at: 1000 }, 4, y3, 1000 + CONFIRM_MIN_MS - 1)).toBe("ignore");
  });
  it("tapping another card, or the same card after the table moved on, lifts again", () => {
    expect(confirmTap({ stage: 4, key: y3, at: 1000 }, 4, srcKey({ kind: "yard", index: 4 }), 2000)).toBe("arm");
    expect(confirmTap({ stage: 4, key: y3, at: 1000 }, 5, y3, 2000)).toBe("arm");
  });
  it("keys tell sources apart", () => {
    const keys = [srcKey({ kind: "low", seat: 1 }), srcKey({ kind: "high", seat: 1 }), srcKey({ kind: "low", seat: 2 }), srcKey({ kind: "yard", index: 1 })];
    expect(new Set(keys).size).toBe(4);
  });
});

describe("tap tally", () => {
  it("only 2nd/3rd flips can be quick, and quick 꽝 are counted apart", () => {
    const t = emptyTally();
    expect(noteFlip(t, 0, 10)).toBe(false); // first card of a turn: never "quick"
    expect(noteFlip(t, 1, QUICK_FLIP_MS - 1)).toBe(true);
    noteFail(t, true);
    expect(noteFlip(t, 1, QUICK_FLIP_MS)).toBe(false);
    noteFail(t, false);
    expect(t).toMatchObject({ flips: 3, later: 2, quickLater: 1, fails: 2, quickFails: 1 });
  });
  it("counts my turns that ran out of time, and those lost with a card still lifted", () => {
    const t = emptyTally();
    noteTurnEnd(t, { actor: 1, result: "pass", turn: 3 }, 0, null); // someone else
    noteTurnEnd(t, { actor: 0, result: "fail", turn: 4 }, 0, 4); // a real 꽝, not the clock
    noteTurnEnd(t, { actor: 0, result: "pass", turn: 5 }, 0, null); // no card up, nothing lifted
    noteTurnEnd(t, { actor: 0, result: "timeout", turn: 6 }, 0, 6); // lifted a card and ran out
    noteTurnEnd(t, { actor: 0, result: "pass", turn: 7 }, 0, 6); // a stale lift from an earlier turn does not count
    expect(t).toMatchObject({ timeouts: 3, armedTimeouts: 1 });
  });
});

describe("board renders with the touch features", () => {
  it("shows the confirm toggle and the tap hint on my turn", () => {
    const s = startGame(3, 7);
    const me = s.turn;
    const html = renderToStaticMarkup(
      createElement(ZodiacClapBoard, { state: clapView(s, me), viewerSeat: me, names: { 0: "가", 1: "나", 2: "다" }, deadlineMs: null, nowMs: 0, onAction: () => {}, onGameEnd: () => {}, onRulebook: () => {} }),
    );
    expect(html).toContain("두 번 눌러 뒤집기");
    expect(html).toContain("마당 1번");
  });
});
