import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./sha256";
import {
  botValue,
  commitHash,
  deriveSession,
  FALSE_START,
  INVALID,
  MAX_ROUNDS,
  MINI_KINDS,
  reactionDelayMs,
  resolveRound,
  rpsBeats,
  type MiniCommit,
  type MiniKind,
  type MiniReveal,
  type MiniStart,
} from "./engine";
import { seededRng } from "@/lib/rng";

function mkStart(kind: MiniKind, ids: string[], extra: Partial<MiniStart> = {}): MiniStart {
  return {
    sid: "s1",
    kind,
    purpose: "free",
    participants: ids.map((id) => ({ id, name: id.toUpperCase(), bot: id.startsWith("bot") })),
    seed: 1234,
    by: "a",
    at: 0,
    ...extra,
  };
}

/** 사람은 커밋+공개, 봇은 진행자(a)의 대리 공개로 한 라운드를 채운다. */
function play(start: MiniStart, round: number, picks: Record<string, number>, commits: MiniCommit[], reveals: MiniReveal[]) {
  for (const [id, value] of Object.entries(picks)) {
    const p = start.participants.find((x) => x.id === id)!;
    if (p.bot) {
      reveals.push({ sid: start.sid, round, id, value, forced: true, from: start.by });
    } else {
      const salt = `salt-${id}-${round}`;
      commits.push({ sid: start.sid, round, id, hash: commitHash(start.sid, round, id, value, salt) });
      reveals.push({ sid: start.sid, round, id, value, salt, from: id });
    }
  }
}

describe("sha256", () => {
  it("matches node:crypto", () => {
    for (const s of ["", "abc", "가위바위보|1|dev|2|salt", "x".repeat(55), "y".repeat(56), "z".repeat(200)]) {
      expect(sha256Hex(s)).toBe(createHash("sha256").update(s).digest("hex"));
    }
  });
});

describe("rps", () => {
  it("rpsBeats is the usual cycle", () => {
    expect(rpsBeats(1, 0)).toBe(true); // 보 > 바위
    expect(rpsBeats(2, 1)).toBe(true); // 가위 > 보
    expect(rpsBeats(0, 2)).toBe(true); // 바위 > 가위
    expect(rpsBeats(0, 1)).toBe(false);
  });

  it("two shapes → winners survive; one or three shapes → draw", () => {
    const s = mkStart("rps", ["a", "b", "c"]);
    expect(resolveRound(s, 1, ["a", "b", "c"], { a: 0, b: 1, c: 1 }).survivors).toEqual(["b", "c"]);
    expect(resolveRound(s, 1, ["a", "b", "c"], { a: 0, b: 1, c: 2 }).outcome).toBe("draw");
    expect(resolveRound(s, 1, ["a", "b", "c"], { a: 2, b: 2, c: 2 }).outcome).toBe("draw");
  });

  it("a forfeit loses even when the others draw", () => {
    const s = mkStart("rps", ["a", "b", "c"]);
    const r = resolveRound(s, 1, ["a", "b", "c"], { a: 0, b: 0, c: INVALID });
    expect(r.survivors).toEqual(["a", "b"]);
    expect(r.outcome).toBe("narrowed");
  });

  it("a full session narrows to one winner and ranks the rest", () => {
    const s = mkStart("rps", ["a", "b", "c"]);
    const commits: MiniCommit[] = [];
    const reveals: MiniReveal[] = [];
    play(s, 1, { a: 0, b: 0, c: 0 }, commits, reveals); // draw
    play(s, 2, { a: 1, b: 1, c: 0 }, commits, reveals); // c out
    play(s, 3, { a: 2, b: 1 }, commits, reveals); // a wins
    const v = deriveSession(s, commits, reveals);
    expect(v.done).toBe(true);
    expect(v.winner).toBe("a");
    expect(v.ranking).toEqual(["a", "b", "c"]);
    expect(v.rounds.map((r) => r.outcome)).toEqual(["draw", "narrowed", "decided"]);
  });
});

describe("commit–reveal", () => {
  it("waits for the reveal; a reveal that does not match its commit is a forfeit", () => {
    const s = mkStart("rps", ["a", "b"]);
    const commits: MiniCommit[] = [
      { sid: "s1", round: 1, id: "a", hash: commitHash("s1", 1, "a", 0, "x") },
      { sid: "s1", round: 1, id: "b", hash: commitHash("s1", 1, "b", 2, "y") },
    ];
    expect(deriveSession(s, commits, []).committed).toEqual(["a", "b"]);
    expect(deriveSession(s, commits, []).done).toBe(false);
    // b committed 가위(2) but "reveals" 보(1) after seeing a's 바위 → 몰수
    const reveals: MiniReveal[] = [
      { sid: "s1", round: 1, id: "a", value: 0, salt: "x", from: "a" },
      { sid: "s1", round: 1, id: "b", value: 1, salt: "y", from: "b" },
    ];
    const v = deriveSession(s, commits, reveals);
    expect(v.winner).toBe("a");
  });

  it("is order independent and ignores forged / foreign events", () => {
    const s = mkStart("number", ["a", "b", "c"]);
    const commits: MiniCommit[] = [];
    const reveals: MiniReveal[] = [];
    play(s, 1, { a: 30, b: 50, c: 70 }, commits, reveals);
    // forged: b tries to submit a forced value for c, and someone reveals on c's behalf
    reveals.push({ sid: "s1", round: 1, id: "c", value: 33, forced: true, from: "b" });
    reveals.push({ sid: "s1", round: 1, id: "c", value: 33, salt: "z", from: "b" });
    reveals.push({ sid: "other", round: 1, id: "c", value: 33, forced: true, from: "a" });
    const forward = deriveSession(s, commits, reveals);
    const backward = deriveSession(s, [...commits].reverse(), [...reveals].reverse());
    expect(forward).toEqual(backward);
    // avg 50 → target 33 → a(30) closest
    expect(forward.rounds[0].target).toBe(33);
    expect(forward.winner).toBe("a");
  });

  it("only the host may force values (bots / timeouts)", () => {
    const s = mkStart("rps", ["a", "bot-1"]);
    const notHost = deriveSession(s, [], [{ sid: "s1", round: 1, id: "bot-1", value: 0, forced: true, from: "zzz" }]);
    expect(notHost.revealed).toEqual([]);
  });
});

describe("dice", () => {
  it("highest sum wins, ties reroll, and every client computes the same faces", () => {
    const s = mkStart("dice", ["a", "b", "c", "d"]);
    const r = resolveRound(s, 1, ["a", "b", "c", "d"], { a: 11, b: 22, c: 33, d: 44 });
    const again = resolveRound(s, 1, ["a", "b", "c", "d"], { d: 44, c: 33, b: 22, a: 11 });
    expect(r).toEqual(again);
    const sums = Object.values(r.dice!).map(([x, y]) => x + y);
    for (const [x, y] of Object.values(r.dice!)) {
      expect(x).toBeGreaterThanOrEqual(1);
      expect(y).toBeLessThanOrEqual(6);
    }
    const best = Math.max(...sums);
    expect(r.survivors.every((id) => r.dice![id][0] + r.dice![id][1] === best)).toBe(true);
  });

  it("one changed nonce changes the roll (no one can predict it alone)", () => {
    const s = mkStart("dice", ["a", "b"]);
    const seen = new Set<string>();
    for (let n = 0; n < 20; n++) seen.add(JSON.stringify(resolveRound(s, 1, ["a", "b"], { a: n, b: 7 }).dice));
    expect(seen.size).toBeGreaterThan(10);
  });
});

describe("reaction", () => {
  it("fastest wins; false starts and sub-100ms taps are out", () => {
    const s = mkStart("reaction", ["a", "b", "c", "d"]);
    const r = resolveRound(s, 1, ["a", "b", "c", "d"], { a: FALSE_START, b: 412, c: 300, d: 40 });
    expect(r.survivors).toEqual(["c"]);
  });

  it("everyone jumping the gun is a redo", () => {
    const s = mkStart("reaction", ["a", "b"]);
    expect(resolveRound(s, 1, ["a", "b"], { a: FALSE_START, b: FALSE_START }).outcome).toBe("draw");
  });

  it("signal delay is deterministic and 1.5–4s", () => {
    for (let r = 1; r <= 20; r++) {
      const d = reactionDelayMs(99, r);
      expect(d).toBe(reactionDelayMs(99, r));
      expect(d).toBeGreaterThanOrEqual(1500);
      expect(d).toBeLessThan(4000);
    }
  });
});

describe("number", () => {
  it("3+ players aim at ⅔ of the average", () => {
    const s = mkStart("number", ["a", "b", "c"]);
    const r = resolveRound(s, 1, ["a", "b", "c"], { a: 0, b: 30, c: 90 });
    expect(r.target).toBe(27);
    expect(r.targetRule).toBe("two-thirds");
    expect(r.survivors).toEqual(["b"]);
  });

  it("2 players aim at a secret number fixed only after both submit", () => {
    const s = mkStart("number", ["a", "b"]);
    const r = resolveRound(s, 1, ["a", "b"], { a: 10, b: 90 });
    expect(r.targetRule).toBe("secret");
    expect(r.target).toBeGreaterThanOrEqual(0);
    expect(r.target).toBeLessThanOrEqual(100);
  });
});

describe("termination", () => {
  it("endless draws end in a lottery at MAX_ROUNDS", () => {
    const s = mkStart("rps", ["a", "b"]);
    const commits: MiniCommit[] = [];
    const reveals: MiniReveal[] = [];
    for (let r = 1; r <= MAX_ROUNDS; r++) play(s, r, { a: 1, b: 1 }, commits, reveals);
    const v = deriveSession(s, commits, reveals);
    expect(v.done).toBe(true);
    expect(v.rounds.at(-1)!.outcome).toBe("lottery");
    expect(["a", "b"]).toContain(v.winner);
  });

  it("a single participant wins immediately", () => {
    const v = deriveSession(mkStart("dice", ["a"]), [], []);
    expect(v.done).toBe(true);
    expect(v.winner).toBe("a");
  });

  it("bot-only sessions of every kind always finish with one winner", () => {
    for (const kind of MINI_KINDS) {
      for (let seed = 1; seed <= 30; seed++) {
        const ids = ["a", "bot-1", "bot-2", "bot-3", "bot-4"].slice(0, 2 + (seed % 4));
        const s = mkStart(kind, ids, { seed });
        const rng = seededRng(seed);
        const commits: MiniCommit[] = [];
        const reveals: MiniReveal[] = [];
        let v = deriveSession(s, commits, reveals);
        let guard = 0;
        while (!v.done && guard++ < 20) {
          play(s, v.round, Object.fromEntries(v.alive.map((id) => [id, botValue(kind, v.alive.length, rng)])), commits, reveals);
          v = deriveSession(s, commits, reveals);
        }
        expect(v.done).toBe(true);
        expect(v.winner).not.toBeNull();
        expect(v.ranking).toHaveLength(ids.length);
        expect(new Set(v.ranking).size).toBe(ids.length);
      }
    }
  });
});
