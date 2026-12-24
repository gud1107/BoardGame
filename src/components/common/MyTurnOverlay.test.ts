import { describe, expect, it } from "vitest";
import { myTurnAlertStep, readMyTurnBannerPref, resolveMyTurnBanner, type MyTurnAlertMemo } from "./MyTurnOverlay";

describe("banner size setting", () => {
  it("auto is the default and shrinks only frequent games", () => {
    expect(readMyTurnBannerPref()).toBe("auto"); // no localStorage in node → default
    expect(resolveMyTurnBanner("auto", false)).toBe("big");
    expect(resolveMyTurnBanner("auto", true)).toBe("small");
  });

  it("an explicit choice wins over the game's frequent flag", () => {
    expect(resolveMyTurnBanner("big", true)).toBe("big");
    expect(resolveMyTurnBanner("small", false)).toBe("small");
    expect(resolveMyTurnBanner("off", true)).toBe("off");
  });
});

/** Feed a sequence of (isMyTurn, hidden) samples and count chimes/banners. */
function run(samples: [boolean, boolean][]) {
  let memo: MyTurnAlertMemo = { was: false, deferred: false };
  let chimes = 0;
  let banners = 0;
  for (const [mine, hidden] of samples) {
    const step = myTurnAlertStep(memo, mine, hidden);
    memo = step.memo;
    if (step.chime) chimes++;
    if (step.banner) banners++;
  }
  return { chimes, banners };
}

describe("myTurnAlertStep", () => {
  it("fires once per turn handed to me, not on re-renders during it", () => {
    expect(run([[false, false], [true, false], [true, false], [true, false], [false, false], [true, false]])).toEqual({ chimes: 2, banners: 2 });
  });

  it("fires on mount when it is already my turn (reload, reconnect, back from bot takeover)", () => {
    expect(run([[true, false]])).toEqual({ chimes: 1, banners: 1 });
  });

  it("rings in a hidden tab but holds the banner until the tab is visible", () => {
    const hiddenOnly = run([[false, true], [true, true], [true, true]]);
    expect(hiddenOnly).toEqual({ chimes: 1, banners: 0 });
    expect(run([[false, true], [true, true], [true, true], [true, false], [true, false]])).toEqual({ chimes: 1, banners: 1 });
  });

  it("drops a held banner if the turn passed before I came back", () => {
    expect(run([[true, true], [false, true], [false, false]])).toEqual({ chimes: 1, banners: 0 });
  });

  it("matches turn hand-overs one-to-one over a long alternating game", () => {
    const samples: [boolean, boolean][] = [];
    let handOvers = 0;
    for (let ply = 0; ply < 400; ply++) {
      const mine = ply % 2 === 1;
      if (mine) handOvers++;
      for (let r = 0; r < 3; r++) samples.push([mine, false]); // a few re-renders per ply
    }
    expect(run(samples)).toEqual({ chimes: handOvers, banners: handOvers });
  });
});
