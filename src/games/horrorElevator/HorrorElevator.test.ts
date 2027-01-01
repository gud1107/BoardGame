import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import {
  applyAction,
  autoInDecision,
  computeRankings,
  DEFAULT_OPTIONS,
  elevatorView,
  FAST_FRAC,
  FLOORS,
  HIDDEN_SIGN,
  isAutoIn,
  maskPassenger,
  listCheck,
  makeNight,
  NIGHTS,
  nightSigns,
  NOTICE_MS,
  NOTICE_MAX_MS,
  newSigns,
  noticeMs,
  normalizeDecisions,
  outcomeOf,
  passengerSlotMs,
  pendingSeats,
  POINTS,
  REVEAL_MS,
  scoreNight,
  SIGN_INFO,
  SIGNS,
  stageDurationMs,
  startGame,
  type Decision,
  type GameState,
  type Night,
} from "./engine";
import { flipDoors } from "./engine";
import { botHasWork, chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";
import { elevatorSecure } from "./secure";
import { horrorElevatorStats } from "./stats";
import { AMBIENT_CUES, HORROR_ELEVATOR_SUITE, elevatorSoundCuesFor } from "./horrorElevatorSound";

/** the right call for every passenger, fast */
const perfect = (n: Night): Decision[] => n.passengers.map((p) => ({ board: !p.monster, ms: 1000, tools: 0 }));
const submit = (s: GameState, seat: number, decisions: Decision[]) => applyAction(s, { type: "SUBMIT", seat, stage: s.stage, decisions });

describe("night generation", () => {
  it("is deterministic per seed", () => {
    const a = makeNight(3, "normal", seededRng(42));
    const b = makeNight(3, "normal", seededRng(42));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("follows each night's passenger and monster counts, with signs allowed that night", () => {
    for (let d = 0; d < NIGHTS.length; d++) {
      for (let seed = 1; seed <= 40; seed++) {
        const n = makeNight(d, "normal", seededRng(seed * 97 + d));
        const def = NIGHTS[d];
        expect(n.passengers).toHaveLength(def.passengers);
        const monsters = n.passengers.filter((p) => p.monster);
        expect(monsters.length).toBeGreaterThanOrEqual(def.monsters[0]);
        expect(monsters.length).toBeLessThanOrEqual(def.monsters[1]);
        const allowed = new Set(nightSigns(def));
        for (const m of monsters) {
          expect(m.sign).not.toBeNull();
          expect(allowed.has(m.sign!)).toBe(true);
        }
        for (const p of n.passengers.filter((x) => !x.monster)) expect(p.sign).toBeNull();
        if (d === 0) expect(n.passengers[0].monster).toBe(false);
      }
    }
  });

  it("every sign actually shows up on the passenger (and humans show none)", () => {
    const seen = new Set<string>();
    for (let d = 0; d < NIGHTS.length; d++) {
      for (let seed = 1; seed <= 80; seed++) {
        const n = makeNight(d, "normal", seededRng(seed * 13 + d));
        n.passengers.forEach((p, i) => {
          const b = p.body;
          const list = listCheck(n, p);
          if (!p.monster) {
            expect(b.eyes).toBe("normal");
            expect(b.mouth).toBe("normal");
            expect(Math.abs(b.tilt)).toBeLessThanOrEqual(6);
            expect(b.fingers).toBe(5);
            expect(b.feet).toBe("front");
            expect(b.float).toBe(false);
            expect(b.blinks).toBe(true);
            expect(b.shadow).toBe("normal");
            expect(b.mirror).toBe("same");
            expect(b.face).toBe("normal");
            expect(b.skin).toBe("normal");
            expect(b.legs).toBe("full");
            expect(b.giant).toBe(false);
            expect(p.line).not.toMatch(/예뻐요|데리러|모시러/);
            if (b.wet) expect(n.rain).toBe(true);
            expect(["ok", "visitor"]).toContain(list);
            if (list === "visitor") expect(n.visitors).toBe(true);
            // a human is never an exact copy of someone earlier tonight
            expect(n.passengers.slice(0, i).some((q) => q.name === p.name && JSON.stringify(q.look) === JSON.stringify(p.look))).toBe(false);
            return;
          }
          seen.add(p.sign!);
          switch (p.sign) {
            case "eyes":
              expect(b.eyes).toBe("black");
              break;
            case "smile":
              expect(b.mouth).toBe("grin");
              expect(p.look.acc).not.toBe("mask");
              break;
            case "neck":
              expect(Math.abs(b.tilt)).toBeGreaterThanOrEqual(60);
              break;
            case "fingers":
              expect(b.fingers).toBe(6);
              break;
            case "feet":
              expect(b.feet).toBe("back");
              break;
            case "float":
              expect(b.float).toBe(true);
              break;
            case "wet":
              expect(b.wet).toBe(true);
              expect(n.rain).toBe(false);
              break;
            case "noShadow":
              expect(b.shadow).toBe("none");
              break;
            case "tails":
              expect(b.shadow).toBe("tails");
              break;
            case "faceless":
              expect(b.face).toBe("blank");
              expect(["mask", "glasses"]).not.toContain(p.look.acc);
              break;
            case "ashen":
              expect(b.skin).toBe("ashen");
              break;
            case "noFeet":
              expect(b.legs).toBe("fade");
              break;
            case "tall":
              expect(b.giant).toBe(true);
              break;
            case "reaper":
              // names someone on the list who hasn't come down tonight
              expect(p.line).toMatch(/데리러|모시러/);
              expect(p.line).toContain(`${p.name} 씨`);
              expect(n.passengers.slice(0, i).some((q) => q.name === p.name)).toBe(false);
              break;
            case "redMask":
              expect(p.look.acc).toBe("mask");
              expect(p.line).toContain("예뻐요");
              break;
            case "noBlink":
              expect(b.blinks).toBe(false);
              break;
            case "mirror":
              expect(b.mirror).not.toBe("same");
              break;
            case "badFloor":
              expect(list).toBe("nofloor");
              expect(FLOORS as readonly string[]).not.toContain(p.floor);
              break;
            case "echo":
              expect(p.line).toMatch(/(.+)[.…, ]+\1/);
              break;
            case "notOnList":
              expect(list).toBe("missing");
              expect(p.badge).toBe(false);
              break;
            case "wrongFloor":
              expect(list).toBe("floor");
              break;
            case "twin": {
              const o = n.passengers[p.twinOf];
              expect(p.twinOf).toBeLessThan(i);
              expect(o.monster).toBe(false);
              expect(o.name).toBe(p.name);
              expect(o.look).toEqual(p.look);
              break;
            }
          }
          // a monster carries exactly its one sign: everything else looks human
          if (p.sign !== "eyes") expect(b.eyes).toBe("normal");
          if (p.sign !== "noBlink") expect(b.blinks).toBe(true);
          if (p.sign !== "noShadow" && p.sign !== "tails") expect(b.shadow).toBe("normal");
          if (p.sign !== "faceless") expect(b.face).toBe("normal");
          if (p.sign !== "ashen") expect(b.skin).toBe("normal");
          if (p.sign !== "noFeet") expect(b.legs).toBe("full");
          if (p.sign !== "tall") expect(b.giant).toBe(false);
          if (p.sign !== "mirror") expect(b.mirror).toBe("same");
          if (!["badFloor", "notOnList", "wrongFloor"].includes(p.sign!)) expect(["ok", "visitor"]).toContain(list);
        });
      }
    }
    expect([...seen].sort()).toEqual([...SIGNS].sort());
  });

  it("the rule sheet tiers line up with the nights", () => {
    expect(nightSigns(NIGHTS[0]).every((s) => SIGN_INFO[s].tier === 1)).toBe(true);
    expect(nightSigns(NIGHTS[2])).not.toContain("wet"); // rainy night
    expect(nightSigns(NIGHTS[2])).not.toContain("twin");
    expect(nightSigns(NIGHTS[3])).toContain("twin");
    expect(nightSigns(NIGHTS[3])).toContain("wet");
  });

  it("the notice gives reading time for new signs only", () => {
    let s = startGame(1, 3, { nights: 5, pace: "normal" });
    expect(newSigns(s)).toEqual(s.tonight.signs); // night 1: everything is new
    expect(newSigns(s)).toHaveLength(8);
    expect(noticeMs(s)).toBe(NOTICE_MS + 8 * 1200);
    const slow = startGame(1, 3, { nights: 5, pace: "slow" });
    expect(noticeMs(slow)).toBeGreaterThan(noticeMs(s));
    for (let k = 0; k < 4; k++) {
      s = submit(s, 0, perfect(s.tonight));
      s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    }
    expect(s.night).toBe(5);
    expect(newSigns(s)).toEqual([]); // the last night brings nothing new
    expect(noticeMs(s)).toBe(NOTICE_MS);
    // a 3-night game jumps from ● to the full sheet on night 2 — capped
    let t = startGame(1, 4, { nights: 3, pace: "slow" });
    t = submit(t, 0, perfect(t.tonight));
    t = applyAction(t, { type: "TIMEOUT", stage: t.stage });
    expect(t.night).toBe(2);
    expect(newSigns(t).length).toBeGreaterThan(8);
    expect(noticeMs(t)).toBe(NOTICE_MAX_MS);
  });

  it("pace scales the passenger timer", () => {
    expect(makeNight(0, "slow", seededRng(1)).seconds).toBeGreaterThan(makeNight(0, "normal", seededRng(1)).seconds);
    expect(makeNight(4, "fast", seededRng(1)).seconds).toBeLessThan(makeNight(4, "normal", seededRng(1)).seconds);
  });
});

describe("scoring", () => {
  it("outcomes for each call", () => {
    expect(outcomeOf({ monster: false }, { board: true })).toBe("saved");
    expect(outcomeOf({ monster: false }, { board: false })).toBe("turned");
    expect(outcomeOf({ monster: false }, { board: null })).toBe("left");
    expect(outcomeOf({ monster: true }, { board: false })).toBe("stopped");
    expect(outcomeOf({ monster: true }, { board: true })).toBe("eaten");
    expect(outcomeOf({ monster: true }, { board: null })).toBe("missed");
  });

  it("a perfect fast night gets every bonus; let-everyone-in and shut-everyone-out both lose", () => {
    const n = makeNight(4, "normal", seededRng(9));
    const m = n.passengers.filter((p) => p.monster).length;
    const h = n.passengers.length - m;
    const best = scoreNight(n, perfect(n), 0, false);
    expect(best.points).toBe(n.passengers.length * (POINTS.right + POINTS.fast) + POINTS.perfect);
    expect(best.stars).toBe(3);
    const all = (board: boolean) => scoreNight(n, n.passengers.map(() => ({ board, ms: 9000, tools: 0 })), 0, false);
    expect(all(true).points).toBe(h * POINTS.right + m * POINTS.eaten);
    expect(all(false).points).toBe(m * POINTS.right + h * POINTS.turned);
    expect(all(true).points).toBeLessThanOrEqual(0);
    expect(all(false).points).toBeLessThanOrEqual(0);
  });

  it("fast bonus only under the fast share of the timer", () => {
    const n = makeNight(0, "normal", seededRng(3));
    const at = (ms: number) => scoreNight(n, n.passengers.map((p) => ({ board: !p.monster, ms, tools: 0 })), 0, false).fast;
    expect(at(n.seconds * 1000 * FAST_FRAC)).toBe(n.passengers.length);
    expect(at(n.seconds * 1000 * FAST_FRAC + 1)).toBe(0);
  });

  it("normalizes: pads missing, clamps too-fast, too-slow walked in by itself", () => {
    const n = makeNight(0, "normal", seededRng(3));
    const d = normalizeDecisions(n, [
      { board: true, ms: 10, tools: 0 },
      { board: false, ms: n.seconds * 1000 + 1, tools: 1 },
    ]);
    expect(d).toHaveLength(n.passengers.length);
    expect(d[0].ms).toBe(250);
    expect(d[1]).toEqual({ board: true, ms: n.seconds * 1000, tools: 1 });
    expect(d[2].board).toBeNull();
  });
});

describe("game flow", () => {
  it("everyone submits → reveal → next night; the view hides tonight's truth and others' calls", () => {
    let s = startGame(3, 777, DEFAULT_OPTIONS);
    expect(s.phase).toBe("shift");
    expect(stageDurationMs(s)).toBe(noticeMs(s) + s.tonight.passengers.length * passengerSlotMs(s.tonight) + 4000);
    s = submit(s, 0, perfect(s.tonight));
    const v1 = elevatorView(s, 1);
    expect(v1.tonight.passengers.every((p) => !p.monster && p.sign === null && p.twinOf === -1)).toBe(true);
    expect(v1.subs[0]?.decisions).toEqual([]);
    expect(v1.seed).toBe(0);
    expect(v1.rng).toBe(0);
    expect(elevatorView(s, 0).subs[0]?.decisions.length).toBe(s.tonight.passengers.length);
    s = submit(s, 1, perfect(s.tonight));
    expect(submit(s, 1, perfect(s.tonight))).toBe(s); // twice
    s = submit(s, 2, []);
    expect(s.phase).toBe("reveal");
    expect(stageDurationMs(s)).toBe(REVEAL_MS);
    const v = elevatorView(s, 1);
    expect(v.tonight.passengers.some((p) => p.monster)).toBe(true); // revealed now
    expect(v.subs[0]?.decisions.length).toBeGreaterThan(0);
    expect(s.history[0].rows[2].auto).toBe(true);
    expect(s.idleStreak[2]).toBe(1);
    expect(s.points[0]).toBeGreaterThan(s.points[2]);
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.night).toBe(2);
    expect(s.phase).toBe("shift");
  });

  it("no press in time: everyone walks in by themselves — scored as let in, never fast, and still an idle night", () => {
    const n = makeNight(0, "normal", seededRng(3));
    const autoIn = autoInDecision(n, 0);
    const r = scoreNight(n, normalizeDecisions(n, n.passengers.map(() => autoIn)), 0, false);
    n.passengers.forEach((p, i) => expect(r.outcomes[i]).toBe(p.monster ? "eaten" : "saved"));
    expect(r.fast).toBe(0);
    expect(r.points).toBeLessThanOrEqual(0);
    expect(r.auto).toBe(true);
    expect(r.stars).toBe(0);
    // shutting only the monsters out in time is a full (slow) night
    const m = scoreNight(n, n.passengers.map((p) => (p.monster ? { board: false, ms: 6000, tools: 0 } : autoIn)), 0, false);
    expect(m.perfect).toBe(true);
    expect(m.auto).toBe(false);
    expect(isAutoIn(n, { board: true, ms: n.seconds * 1000 - 1 })).toBe(false);
    expect(isAutoIn(n, { board: false, ms: n.seconds * 1000 })).toBe(false);
  });

  it("server timeout: passengers never met count as never judged", () => {
    let s = startGame(2, 5, { nights: 3, pace: "normal" });
    s = submit(s, 0, perfect(s.tonight));
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.phase).toBe("reveal");
    expect(s.history[0].rows[1].auto).toBe(true);
    expect(s.history[0].rows[1].outcomes.every((o) => o === "missed" || o === "left")).toBe(true);
  });

  it("rejects stale stages, bad shapes and too many decisions", () => {
    const s = startGame(2, 5);
    expect(applyAction(s, { type: "SUBMIT", seat: 0, stage: s.stage + 1, decisions: [] })).toBe(s);
    expect(applyAction(s, { type: "SUBMIT", seat: 5, stage: s.stage, decisions: [] })).toBe(s);
    const tooMany = Array.from({ length: s.tonight.passengers.length + 1 }, () => ({ board: true, ms: 1000, tools: 0 }));
    expect(applyAction(s, { type: "SUBMIT", seat: 0, stage: s.stage, decisions: tooMany })).toBe(s);
    expect(applyAction(s, { type: "SUBMIT", seat: 0, stage: s.stage, decisions: [{ board: true, ms: NaN, tools: 0 }] })).toBe(s);
    expect(applyAction(s, { type: "SUBMIT", seat: 0, stage: s.stage, decisions: [{ board: true, ms: 100, tools: 7 }] })).toBe(s);
  });

  it("a perfect player wins; ranking ties share a place", () => {
    let s = startGame(2, 11, { nights: 3, pace: "normal" });
    while (s.phase !== "ended") {
      if (s.phase === "reveal") {
        s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
        continue;
      }
      s = submit(s, 0, perfect(s.tonight));
      s = submit(s, 1, s.tonight.passengers.map(() => ({ board: true, ms: 3000, tools: 0 })));
    }
    expect(s.outcome?.winners).toEqual([0]);
    expect(s.history).toHaveLength(3);
    const tie = computeRankings({ points: [5, 5], stars: [1, 1], correct: [3, 3], totalMs: [100, 100] });
    expect(tie.map((r) => r.rank)).toEqual([1, 1]);
    const st = horrorElevatorStats(elevatorView(s, 0), 0);
    expect(st.gamesWon).toBe(1);
    expect(st.perfectNights).toBe(3);
    expect(st.cleanGames).toBe(1);
    expect(st.eaten).toBe(0);
    expect(horrorElevatorStats(elevatorView(s, 1), 1).eaten).toBeGreaterThan(0);
  });
});

describe("bots", () => {
  it("submit a full legal night and only while pending", () => {
    const s = startGame(2, 3);
    expect(botHasWork(s, 0)).toBe(true);
    const a = chooseBotAction(s, 0, 5, seededRng(1))!;
    expect(a.type).toBe("SUBMIT");
    const next = applyAction(s, a);
    expect(next).not.toBe(s);
    expect(chooseBotAction(next, 0, 5, seededRng(1))).toBeNull();
    expect(pendingSeats(next)).toEqual([1]);
  });

  it("all-bot games finish", () => {
    for (let g = 0; g < 4; g++) {
      const { state } = playOut([1, 5, 10], 300 + g);
      expect(state.phase).toBe("ended");
      expect(state.history).toHaveLength(5);
    }
  });
});

describe("secure def", () => {
  it("parses client submits and refuses junk", () => {
    const s = elevatorSecure.start(2, 1, DEFAULT_OPTIONS);
    const ok = elevatorSecure.clientAction(s, 1, { type: "SUBMIT", stage: s.stage, decisions: [{ board: false, ms: 1200, tools: 1 }, { board: null, ms: 5, tools: 0 }] });
    expect(ok).toEqual({ type: "SUBMIT", seat: 1, stage: s.stage, decisions: [{ board: false, ms: 1200, tools: 1 }, { board: null, ms: 5, tools: 0 }] });
    expect(elevatorSecure.clientAction(s, 1, { type: "TIMEOUT", stage: s.stage })).toBeNull();
    expect(elevatorSecure.clientAction(s, 1, { type: "SUBMIT", stage: s.stage, decisions: [{ board: "yes", ms: 1, tools: 0 }] })).toBeNull();
    expect(elevatorSecure.clientAction(s, 9, { type: "SUBMIT", stage: s.stage, decisions: [] })).toBeNull();
    const v = elevatorSecure.view(s, 0);
    expect(v.tonight.passengers.every((p) => !p.monster)).toBe(true);
  });
});

describe("sound", () => {
  it("suite has the cues the board plays", () => {
    for (const cue of ["button", "door", "ding", "board", "shut", "flash", "mirror", "page", "scare", "safe", "night", "reveal", "tick", "victory", "move", "growl", "bang", ...AMBIENT_CUES]) expect(HORROR_ELEVATOR_SUITE.sfx[cue]).toBeDefined();
  });
  it("cues on night start / reveal / end", () => {
    const s0 = startGame(1, 1, { nights: 3, pace: "normal" });
    const s1 = submit(s0, 0, perfect(s0.tonight));
    expect(elevatorSoundCuesFor(0)(s0, s1)).toContain("reveal");
  });
});

describe("true forms on screen", () => {
  it("every monster walks up in its own true form, people in none", () => {
    for (let seed = 1; seed <= 40; seed++)
      for (let d = 0; d < NIGHTS.length; d++) {
        const n = makeNight(d, "normal", seededRng(seed * 31 + d));
        for (const p of n.passengers) {
          expect(p.body.form).toBe(p.monster ? p.sign : null);
          if (p.sign === "twin") {
            // the copy looks exactly like the original apart from the form
            const o = n.passengers[p.twinOf];
            expect({ ...p.body, form: null }).toEqual({ ...o.body, form: null });
            expect(p.look).toEqual(o.look);
          }
        }
      }
  });

  it("each of the 22 forms is dressed differently from a person and from each other", async () => {
    const { formFor } = await import("./three/forms");
    const look = { skin: 1, hair: 2, hairColor: 0, top: 4, bottom: 3, acc: "none" as const, height: 1 };
    const person = JSON.stringify(formFor(look, null));
    const seen = new Set<string>([person]);
    for (const s of SIGNS) {
      const f = formFor(look, s);
      const key = JSON.stringify(f);
      expect(key, s).not.toBe(person);
      expect(seen.has(key), s).toBe(false);
      seen.add(key);
      expect(f.headY).toBeGreaterThan(0.9);
    }
  });

  it("people keep the photo-real face: no paint on the skin, eyes or mouth", async () => {
    const { formFor } = await import("./three/forms");
    for (let i = 0; i < 30; i++) {
      const f = formFor({ skin: i % 5, hair: i % 6, hairColor: 0, top: i % 9, bottom: (i * 7) % 9, acc: "none", height: i % 3 }, null, { wet: i % 2 === 0, badge: i % 3 === 0 });
      expect(f.paint.skin ?? f.paint.eyes ?? f.paint.mouth ?? f.paint.face).toBeUndefined();
      expect(f.motion).toBe("walk");
      expect(f.opacity).toBe(1);
    }
  });
});

describe("the hidden one (🕳 5층의 여자)", () => {
  const games = Array.from({ length: 300 }, (_, seed) => playOut([5], seed + 1, { nights: 5, pace: "normal" }).state);
  const hiddenOf = (s: GameState) => s.history.flatMap((h) => h.passengers.filter((p) => p.sign === HIDDEN_SIGN).map((p) => ({ h, p })));

  it("turns up at most once a game, never in the first two nights, in a fair share of games", () => {
    let withIt = 0;
    for (const s of games) {
      const found = hiddenOf(s);
      expect(found.length).toBeLessThanOrEqual(1);
      if (!found.length) continue;
      withIt++;
      expect(found[0].h.def).toBeGreaterThanOrEqual(2);
    }
    // 3 eligible nights at HIDDEN_CHANCE each ≈ half the games
    expect(withIt / games.length).toBeGreaterThan(0.3);
    expect(withIt / games.length).toBeLessThan(0.7);
  });

  it("is a monster in no rule sheet, silent, and never a twin's original", () => {
    for (const s of games) {
      for (const { h, p } of hiddenOf(s)) {
        expect(p.monster).toBe(true);
        expect(p.body.form).toBe(HIDDEN_SIGN);
        expect(p.line).toBe("……");
        expect(h.passengers.some((q) => q.twinOf === p.id)).toBe(false);
      }
    }
    for (let d = 0; d < NIGHTS.length; d++) expect(nightSigns(NIGHTS[d])).not.toContain(HIDDEN_SIGN);
    expect(SIGNS).not.toContain(HIDDEN_SIGN);
  });

  it("keeps the rest of the night as it was", () => {
    const a = makeNight(3, "normal", seededRng(77));
    const b = makeNight(3, "normal", seededRng(77), true);
    expect(b.passengers.filter((p) => p.sign === HIDDEN_SIGN)).toHaveLength(1);
    const same = a.passengers.filter((p, i) => b.passengers[i].sign !== HIDDEN_SIGN);
    expect(same.map((p) => p.name)).toEqual(b.passengers.filter((p) => p.sign !== HIDDEN_SIGN).map((p) => p.name));
    expect(b.passengers.map((p) => p.monster)).toEqual(a.passengers.map((p) => p.monster));
  });

  it("its sign is masked while the night is on (only the visible form shows)", () => {
    const n = makeNight(4, "normal", seededRng(5), true);
    const p = n.passengers.find((q) => q.sign === HIDDEN_SIGN)!;
    const m = maskPassenger(p);
    expect(m.sign).toBeNull();
    expect(m.monster).toBe(false);
  });
});

describe("door buttons", () => {
  const shut = { board: false, ms: 3000, tools: 1 };
  const open = { board: true, ms: 3000, tools: 1 };
  it("the other button turns the call around, both ways, timed at the last press", () => {
    expect(flipDoors(shut, true, 3600.4, 8)).toEqual({ board: true, ms: 3600, tools: 1 });
    expect(flipDoors(open, false, 3600.4, 8)).toEqual({ board: false, ms: 3600, tools: 1 });
    // and back again
    expect(flipDoors(flipDoors(open, false, 3400, 8)!, true, 3900, 8)).toEqual({ board: true, ms: 3900, tools: 1 });
  });
  it("same button again, a walk-in, or past the passenger's time: nothing", () => {
    expect(flipDoors(open, true, 3600, 8)).toBeNull();
    expect(flipDoors(shut, false, 3600, 8)).toBeNull();
    expect(flipDoors({ ...shut, board: null }, true, 3600, 8)).toBeNull();
    expect(flipDoors(undefined, true, 3600, 8)).toBeNull();
    expect(flipDoors(shut, true, 8000, 8)).toBeNull();
    expect(flipDoors(autoInDecision({ seconds: 8 }, 0), false, 7990, 8)).toBeNull();
  });
  it("a late flip can cost the ⚡ but still saves the points", () => {
    const n = makeNight(0, "normal", seededRng(3));
    const calls = perfect(n);
    const k = n.passengers.findIndex((p) => p.monster);
    calls[k] = flipDoors({ board: true, ms: 1000, tools: 0 }, false, n.seconds * 1000 * FAST_FRAC + 200, n.seconds)!;
    const r = scoreNight(n, calls, 0, false);
    expect(r.outcomes[k]).toBe("stopped");
    expect(r.fast).toBe(n.passengers.length - 1);
  });
});
