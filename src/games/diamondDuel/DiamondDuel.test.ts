import { describe, expect, it } from "vitest";
import {
  ALL_LOCS,
  EXTRA_CAP,
  LOC_AWAY,
  LOC_HIGH,
  aimDistance,
  applyAction,
  batError,
  computeRankings,
  countGroup,
  duelView,
  pendingSeats,
  pitchError,
  stealableFrom,
  startGame,
  type BatChoice,
  type GameState,
  type PitchChoice,
} from "./engine";
import { chooseBotAction } from "./bot";
import { duelSecure } from "./secure";
import { duelStats } from "./stats";
import { DIAMOND_DUEL_SUITE, duelReplayCues, duelSoundCues } from "./diamondDuelSound";
import { replayBeats } from "./replayTiming";
import { playOut } from "./selfPlay";

function pitch(s: GameState, pc: PitchChoice, bc: BatChoice): GameState {
  const a = applyAction(s, { type: "PITCH", seat: s.pitcher, stage: s.stage, choice: pc });
  return applyAction(a, { type: "BAT", seat: s.batter, stage: s.stage, choice: bc });
}
/** Re-roll the hidden seed until the pitch comes out the way the test needs. */
function pitchUntil(s: GameState, pc: PitchChoice, bc: BatChoice, ok: (n: GameState) => boolean): GameState {
  for (let seed = 1; seed < 500; seed++) {
    const n = pitch({ ...s, seed }, pc, bc);
    if (ok(n)) return n;
  }
  throw new Error("no seed produced the wanted pitch");
}
const FAST_MIDDLE: PitchChoice = { kind: "pitch", type: "fast", loc: 4 };
const TAKE: BatChoice = { kind: "take", steal: false };
const next = (s: GameState) => applyAction(s, { type: "TIMEOUT", stage: s.stage });

describe("setup", () => {
  it("1:1 — seat 0 (away) bats first against seat 1", () => {
    const s = startGame(2, 1);
    expect(s.half).toBe(0);
    expect(s.batter).toBe(0);
    expect(s.pitcher).toBe(1);
    expect(pendingSeats(s).sort()).toEqual([0, 1]);
  });
  it("2:2 — teams alternate seats, batting order and pitchers rotate", () => {
    const s = startGame(4, 1);
    expect(s.batter).toBe(0);
    expect(s.pitcher).toBe(1);
    const after = next(pitch(s, { kind: "ibb" }, TAKE));
    expect(after.batter).toBe(2);
  });
  it("clamps options", () => {
    const s = startGame(9, 1, { innings: 7 as never, pitchSeconds: 99 as never });
    expect(s.seatCount).toBe(4);
    expect(s.options).toEqual({ innings: 3, pitchSeconds: 20 });
  });
});

describe("rules", () => {
  it("an intentional walk forces runners (bases loaded walk scores a run)", () => {
    let s = startGame(2, 1);
    for (let i = 0; i < 4; i++) s = next(pitch(s, { kind: "ibb" }, TAKE));
    expect(s.score[0]).toBe(1);
    expect(s.bases.every((b) => b !== null)).toBe(true);
    expect(s.tally?.[0]?.rbi).toBe(1);
  });

  it("aim distance treats ball zones as one step beyond the edge", () => {
    expect(aimDistance(4, 4)).toBe(0);
    expect(aimDistance(0, 8)).toBe(4);
    expect(aimDistance(1, LOC_HIGH)).toBe(1);
    expect(aimDistance(0, LOC_AWAY)).toBe(3);
  });

  it("count groups", () => {
    expect(countGroup(3, 2)).toBe("behind");
    expect(countGroup(0, 2)).toBe("ahead");
    expect(countGroup(1, 1)).toBe("even");
  });

  it("three called strikes is a strikeout and resets the count", () => {
    let s = startGame(2, 1);
    for (let k = 0; k < 3; k++) s = next(pitchUntil(s, FAST_MIDDLE, TAKE, (n) => n.last?.kind === "called"));
    expect(s.outs).toBe(1);
    expect(s.balls + s.strikes).toBe(0);
    expect(s.tally?.[0]?.so).toBe(1);
    expect(s.tally?.[1]?.kPitched).toBe(1);
  });

  it("tied after regulation → extra inning starts with a runner on second (승부치기)", () => {
    const base = startGame(2, 1, { innings: 3 });
    const s: GameState = { ...base, inning: 3, half: 1, outs: 2, strikes: 2, batter: 1, pitcher: 0, line: [[0, 0, 0], [0, 0, 0]] };
    const n = next(pitchUntil(s, FAST_MIDDLE, TAKE, (x) => x.last?.kind === "called"));
    expect(n.phase).toBe("pitch");
    expect(n.inning).toBe(4);
    expect(n.half).toBe(0);
    expect(n.bases[1]).not.toBeNull();
    expect(n.bases[0]).toBeNull();
  });

  it("game called a draw after the extra-inning cap", () => {
    const base = startGame(2, 1, { innings: 3 });
    const s: GameState = { ...base, inning: 3 + EXTRA_CAP, half: 1, outs: 2, strikes: 2, batter: 1, pitcher: 0 };
    const n = next(pitchUntil(s, FAST_MIDDLE, TAKE, (x) => x.last?.kind === "called"));
    expect(n.phase).toBe("ended");
    expect(n.outcome?.draw).toBe(true);
    expect(computeRankings(n).every((r) => r.rank === 1)).toBe(true);
  });

  it("walk-off: the home team takes the lead in the last inning → game over at once", () => {
    const base = startGame(2, 1, { innings: 3 });
    const s: GameState = { ...base, inning: 3, half: 1, outs: 0, batter: 1, pitcher: 0, bases: [0, 0, 0], score: [2, 2], balls: 3 };
    const n = pitch(s, { kind: "ibb" }, TAKE);
    expect(n.last?.gameOver).toBe(true);
    const end = next(n);
    expect(end.phase).toBe("ended");
    expect(end.outcome?.winners).toEqual([1]);
    expect(end.tally?.[1]?.walkoffs).toBe(1);
  });

  it("home team leading after the top of the last inning doesn't bat", () => {
    const base = startGame(2, 1, { innings: 3 });
    const s: GameState = { ...base, inning: 3, half: 0, outs: 2, strikes: 2, score: [1, 3] };
    const n = next(pitchUntil(s, FAST_MIDDLE, TAKE, (x) => x.last?.kind === "called"));
    expect(n.phase).toBe("ended");
    expect(n.outcome?.winners).toEqual([1]);
  });

  it("validates choices", () => {
    const s = startGame(2, 1);
    expect(pitchError(s, 0, FAST_MIDDLE)).not.toBeNull(); // the batter can't pitch
    expect(pitchError(s, 1, { kind: "pitchout" })).not.toBeNull(); // nobody on
    expect(batError(s, 0, { kind: "swing", aim: LOC_HIGH, sit: null, steal: false })).not.toBeNull(); // aim must be a zone cell
    expect(batError(s, 0, { kind: "take", steal: true })).not.toBeNull();
    expect(stealableFrom([0, null, null])).toBe(1);
    expect(stealableFrom([0, 0, null])).toBe(2);
    expect(stealableFrom([0, 0, 0])).toBeNull();
  });

  it("ignores stale stages and double submits", () => {
    const s = startGame(2, 1);
    const a = applyAction(s, { type: "PITCH", seat: 1, stage: s.stage, choice: FAST_MIDDLE });
    expect(applyAction(a, { type: "PITCH", seat: 1, stage: s.stage, choice: { kind: "ibb" } })).toBe(a);
    expect(applyAction(s, { type: "BAT", seat: 0, stage: s.stage + 5, choice: TAKE })).toBe(s);
  });

  it("timeout: missing pitcher throws a middle fastball, missing batter takes; idle streak grows", () => {
    const s = startGame(2, 3);
    const n = next(s);
    expect(n.last?.autoP).toBe(true);
    expect(n.last?.autoB).toBe(true);
    expect(n.last?.pc).toEqual(FAST_MIDDLE);
    expect(n.idleStreak).toEqual([1, 1]);
  });

  it("relief: once per half, refreshes stamina, uses a reliever", () => {
    const s0 = startGame(2, 1);
    const s = { ...s0, stamina: [100, 20] as [number, number] };
    const r = applyAction(s, { type: "RELIEF", seat: 1, stage: s.stage });
    expect(r.stamina[1]).toBe(90);
    expect(r.relievers[1]).toBe(0);
    expect(applyAction(r, { type: "RELIEF", seat: 1, stage: r.stage })).toBe(r);
  });
});

describe("hidden information", () => {
  it("the batter never sees the pitcher's pick before the reveal (and vice versa)", () => {
    const s = startGame(2, 1);
    const a = applyAction(s, { type: "PITCH", seat: 1, stage: s.stage, choice: FAST_MIDDLE });
    expect(a.pIn).toBe(true);
    expect(duelView(a, 0).pChoice).toBeNull();
    expect(duelView(a, 0).seed).toBe(0);
    expect(duelView(a, 1).pChoice).toEqual(FAST_MIDDLE);
    const b = applyAction(s, { type: "BAT", seat: 0, stage: s.stage, choice: TAKE });
    expect(duelView(b, 1).bChoice).toBeNull();
  });

  it("teammates see their own side's choice in 2:2", () => {
    const s = startGame(4, 1);
    const a = applyAction(s, { type: "PITCH", seat: 1, stage: s.stage, choice: FAST_MIDDLE });
    expect(duelView(a, 3).pChoice).toEqual(FAST_MIDDLE);
    expect(duelView(a, 2).pChoice).toBeNull();
  });

  it("bots decide from their own view only", () => {
    // the bot's pick must not change with the opponent's hidden choice
    const s = startGame(2, 11);
    const a = applyAction(s, { type: "PITCH", seat: 1, stage: s.stage, choice: FAST_MIDDLE });
    const b = applyAction(s, { type: "PITCH", seat: 1, stage: s.stage, choice: { kind: "pitch", type: "curve", loc: 8 } });
    const rngA = mulberry(5),
      rngB = mulberry(5);
    expect(chooseBotAction(a, 0, 8, rngA)).toEqual(chooseBotAction(b, 0, 8, rngB));
  });
});

function mulberry(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("secure match input", () => {
  it("rejects malformed client actions and the client TIMEOUT", () => {
    const s = startGame(2, 1);
    expect(duelSecure.clientAction(s, 1, { type: "PITCH", stage: 0, choice: { kind: "pitch", type: "knuckle", loc: 4 } })).toBeNull();
    expect(duelSecure.clientAction(s, 1, { type: "PITCH", stage: 0, choice: { kind: "pitch", type: "fast", loc: 13 } })).toBeNull();
    expect(duelSecure.clientAction(s, 0, { type: "BAT", stage: 0, choice: { kind: "swing", aim: 4, sit: null } })).toBeNull(); // steal missing
    expect(duelSecure.clientAction(s, 0, { type: "TIMEOUT", stage: 0 })).toBeNull();
    expect(duelSecure.clientAction(s, 0, { type: "BAT", stage: 0, choice: { kind: "swing", aim: 4, sit: "curve", steal: false } })).toEqual({
      type: "BAT",
      seat: 0,
      stage: 0,
      choice: { kind: "swing", aim: 4, sit: "curve", steal: false },
    });
    expect(ALL_LOCS.length).toBe(13);
  });
});

describe("full games (invariants)", () => {
  it("bot games always finish with consistent scores, outs and a sane winner", () => {
    for (let g = 0; g < 60; g++) {
      const levels = g % 3 === 0 ? [1, 10] : g % 3 === 1 ? [5, 5, 5, 5] : [8, 3, 6];
      const innings = ([3, 5, 9] as const)[g % 3];
      let s = startGame(levels.length, 500 + g, { innings });
      let prev = s;
      let steps = 0;
      while (s.phase !== "ended" && steps < 20000) {
        const seats = pendingSeats(s);
        let n = s;
        for (const seat of seats) {
          const a = chooseBotAction(n, seat, levels[seat], mulberry(g * 7919 + steps));
          if (a) n = applyAction(n, a);
        }
        if (n === s) n = next(s);
        expect(n.outs).toBeLessThanOrEqual(3);
        expect(n.balls).toBeLessThanOrEqual(3);
        expect(n.strikes).toBeLessThanOrEqual(2);
        expect(n.score[0]).toBe(n.line[0].reduce((a, b) => a + (b ?? 0), 0));
        expect(n.score[1]).toBe(n.line[1].reduce((a, b) => a + (b ?? 0), 0));
        const occupied = n.bases.filter((b) => b !== null) as number[];
        for (const r of occupied) expect(r % 2).toBe(n.half); // runners belong to the batting team
        duelSoundCues(prev, n);
        if (n.last && n.last.no !== s.last?.no) {
          // every revealed pitch: a call at the plate, its sounds exist, a verdict only once a ball comes down
          const r = n.last;
          const cues = duelReplayCues(r);
          const beats = replayBeats(r, true);
          expect(cues.some((c) => c.beat === "plate")).toBe(true);
          for (const c of cues) {
            for (const f of c.sfx) expect(DIAMOND_DUEL_SUITE.sfx[f]).toBeDefined();
            if (c.beat === "land") expect(beats.land).not.toBeNull();
          }
          if (r.play && r.kind !== "foul") expect(cues.some((c) => c.text)).toBe(true);
          expect(beats.release).toBeLessThan(beats.plate);
          expect(beats.plate).toBeLessThanOrEqual(beats.settle);
        }
        prev = s;
        s = n;
        steps++;
      }
      expect(s.phase).toBe("ended");
      const [a, h] = s.score;
      if (!s.outcome!.draw) {
        expect(a).not.toBe(h);
        expect(s.inning).toBeGreaterThanOrEqual(innings);
      }
      for (let seat = 0; seat < s.seatCount; seat++) {
        const st = duelStats(duelView(s, seat), seat);
        expect(st.hits).toBeLessThanOrEqual(st.ab);
      }
    }
  }, 120_000);
});

describe("self-play balance", () => {
  it("a stronger bot wins most games; neither side of the field is favoured", () => {
    let strong = 0,
      away = 0,
      decided = 0;
    const G = 80;
    for (let g = 0; g < G; g++) {
      const lv = g % 2 === 0 ? [10, 2] : [2, 10];
      const st = playOut(lv, 3000 + g, {}, { innings: 3 }).state;
      if (st.outcome!.draw) continue;
      decided++;
      const winner = st.outcome!.winners[0];
      if (lv[winner] === 10) strong++;
      if (winner === 0) away++;
    }
    expect(strong / decided).toBeGreaterThan(0.6);
    expect(Math.abs(away / decided - 0.5)).toBeLessThan(0.15);
  }, 120_000);

  it("always throwing a middle fastball gets punished by a Lv.8 batter", () => {
    let runs = 0,
      base = 0;
    for (let g = 0; g < 30; g++) {
      const dumb = playOut([8, 8], 4000 + g, { 1: (s, seat) => (s.phase === "pitch" && s.pitcher === seat && !s.pIn ? { type: "PITCH", seat, stage: s.stage, choice: FAST_MIDDLE } : null) }, { innings: 3 }).state;
      const fair = playOut([8, 8], 4000 + g, {}, { innings: 3 }).state;
      runs += dumb.score[0];
      base += fair.score[0];
    }
    expect(runs).toBeGreaterThan(base * 1.5);
  }, 120_000);
});
