import { describe, expect, it } from "vitest";
import { chooseDrop } from "./bot";
import { cleanCheer } from "./cheer";
import { aimMs, applyAction, goldRound, startGame } from "./engine";
import { RunPlayer } from "./replay";

/** Plays one coin at 60 fps with (or without) the first-time needle helper; presses the first time the needle is in the middle. */
function playCoin(help: boolean, press: boolean) {
  let s = startGame(1, 12, { coins: 3 });
  s = applyAction(s, { type: "drop", seat: 0, turn: 0, drop: chooseDrop(s, 0, 10, () => 0.5) });
  const p = new RunPlayer();
  p.setHelp(help);
  let now = 1000;
  let slowFrames = 0;
  let squeezeAt: number | null = null;
  let decided = false;
  for (let f = 0; f < 3000 && !decided; f++) {
    now += 1000 / 60;
    const v = p.sample(s, 0, now, null, null, (e) => {
      if (e.kind === "decided") {
        decided = true;
        squeezeAt = e.squeezeAt;
      }
    });
    if (v.now) slowFrames++;
    if (press && v.canSqueeze && v.grip < 0.6 && Math.abs(v.swing) < 0.2) p.squeeze();
  }
  const end = decided ? applyAction(s, { type: "finish", seat: 0, turn: 0, squeezeAt }) : s;
  return { slowFrames, decided, squeezeAt, end, ms: now - 1000 };
}

describe("first-time needle helper", () => {
  it("slows the screen near the middle but gives the same coin", () => {
    const plain = playCoin(false, false);
    const helped = playCoin(true, false);
    expect(plain.decided && helped.decided).toBe(true);
    expect(plain.slowFrames).toBe(0);
    expect(helped.slowFrames).toBeGreaterThan(5);
    expect(helped.ms).toBeGreaterThan(plain.ms);
    expect(helped.ms - plain.ms).toBeLessThan(3000);
    expect(helped.end).toEqual(plain.end);
  });
  it("stops once 꽉 잡기 has been pressed, and the press counts", () => {
    const r = playCoin(true, true);
    expect(r.squeezeAt).not.toBeNull();
    expect(r.end.last?.grade).toBe("perfect");
  });
});

describe("table size", () => {
  it("shortens aiming at a full table and drops the golden pig a round earlier for two", () => {
    expect([1, 2, 4, 5, 6].map(aimMs)).toEqual([20_000, 20_000, 20_000, 15_000, 15_000]);
    expect([1, 2, 3, 6].map((n) => goldRound(startGame(n, 1, { coins: 4 })))).toEqual([5, 2, 3, 3]);
  });
});

describe("cheers from the network", () => {
  it("accepts only known reactions from real seats", () => {
    expect(cleanCheer({ seat: 2, i: 1 })).toEqual({ seat: 2, i: 1 });
    for (const bad of [null, "x", {}, { seat: 9, i: 0 }, { seat: 0, i: 7 }, { seat: 0.5, i: 0 }, { seat: 0, i: -1 }]) expect(cleanCheer(bad)).toBeNull();
  });
});
