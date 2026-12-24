import { describe, expect, it } from "vitest";
import {
  applyAction,
  autoProgram,
  beatsOf,
  CELLS,
  computeRankings,
  DECK,
  DOCK_ORDER,
  HAND_SIZE,
  MAPS,
  MAP_IDS,
  moveOrder,
  parseMap,
  pendingSeats,
  programChoices,
  REGISTERS,
  roboView,
  runRegisters,
  SIZE,
  stageDurationMs,
  startGame,
  TUNING,
  type CardKind,
  type Dir,
  type GameState,
  type MapId,
  type Robot,
  type Snap,
  replayLengthMs,
} from "./engine";
import { chooseBotAction, decideProgram } from "./bot";
import { roboSecure } from "./secure";
import { roboVacuumStats } from "./stats";
import { playOut } from "./selfPlay";
import { cueForEvent, roboSoundCuesFor } from "./roboVacuumSound";
import { fxForBeat } from "./RoboVacuumBoard";

const at = (r: number, c: number) => r * SIZE + c;
const bot = (pos: number, dir: Dir, bin = 0, banked = 0): Robot => ({ pos, dir, bin, banked, out: false, jam: 0 });
const snapOf = (robots: Robot[], extra: Partial<Snap> = {}): Snap => ({ robots, dust: Array(CELLS).fill(0), socks: [], cat: -1, ...extra });
const P = (...cards: (CardKind | null)[]): (CardKind | null)[] => [...cards, ...Array(REGISTERS).fill(null)].slice(0, REGISTERS);
const NONE = P();
const run = (map: MapId, sn: Snap, programs: (CardKind | null)[][], docks: number[] = sn.robots.map(() => -1), firstSeat = 0) => runRegisters(map, sn, programs, firstSeat, docks);
/** everyone submits their bot program (Lv.6) */
const allProgram = (s: GameState) => {
  let x = s;
  for (const seat of pendingSeats(s)) x = applyAction(x, { type: "PROGRAM", seat, stage: x.stage, cards: decideProgram(x, seat, 6, () => 0.5) });
  return x;
};
const allReady = (s: GameState) => {
  let x = s;
  for (const seat of pendingSeats(s)) x = applyAction(x, { type: "READY", seat, stage: x.stage });
  return x;
};

describe("maps", () => {
  it("every map is 10×10, 180° symmetric and has 6 docks", () => {
    const flip: Record<string, string> = { ">": "<", "<": ">", "^": "v", v: "^", "0": "3", "1": "4", "2": "5", "3": "0", "4": "1", "5": "2" };
    for (const id of MAP_IDS) {
      const rows = MAPS[id].rows;
      expect(rows).toHaveLength(SIZE);
      for (const row of rows) expect(row).toHaveLength(SIZE);
      const plain = (ch: string) => (ch === "s" ? "." : ch);
      for (let r = 0; r < SIZE; r++)
        for (let c = 0; c < SIZE; c++) {
          const a = plain(rows[r][c]);
          const b = plain(rows[SIZE - 1 - r][SIZE - 1 - c]);
          expect(flip[a] ?? a, `${id} ${r},${c}`).toBe(b);
        }
      const m = parseMap(id);
      expect(m.dockCells.filter((c) => c >= 0)).toHaveLength(6);
      expect(m.tiles[m.cat].k === "floor" || m.tiles[m.cat].k === "rug").toBe(true);
      for (const [r, c] of MAPS[id].props) expect(m.tiles[at(r, c)].k, `${id} prop ${r},${c}`).toBe("wall");
      // every dock can walk to every other dock
      for (const a of m.dockCells) for (const b of m.dockCells) expect(m.dist[a * CELLS + b], `${id} ${a}->${b}`).toBeGreaterThanOrEqual(0);
    }
  });

  it("dock order picks distinct docks for every player count", () => {
    for (let n = 1; n <= 6; n++) expect(new Set(DOCK_ORDER[n]).size).toBe(n);
  });
});

describe("driving", () => {
  it("moves straight and stops at furniture with a bump", () => {
    const r1 = run("living", snapOf([bot(at(8, 0), 0)]), [P("M2")]);
    expect(r1.end.robots[0].pos).toBe(at(6, 0));
    const r2 = run("living", snapOf([bot(at(1, 1), 2)]), [P("M3")]);
    expect(r2.end.robots[0].pos).toBe(at(1, 1));
    expect(r2.beats[0].ev).toContainEqual(expect.objectContaining({ t: "bump", into: "wall" }));
  });

  it("the floor edge is a wall", () => {
    const r = run("living", snapOf([bot(at(1, 0), 3)]), [P("M1")]);
    expect(r.end.robots[0].pos).toBe(at(1, 0));
    expect(r.beats[0].ev[0]).toMatchObject({ t: "bump", into: "edge" });
  });

  it("back moves keep the facing; turns spin in place", () => {
    const r = run("living", snapOf([bot(at(8, 1), 1)]), [P("BK", "TL", "TR", "UT")]);
    expect(r.end.robots[0].pos).toBe(at(8, 0));
    expect(r.end.robots[0].dir).toBe(3);
  });

  it("pushes a robot, which spills one dust that the pusher picks up", () => {
    const r = run("living", snapOf([bot(at(8, 2), 1), bot(at(8, 3), 0, 2)]), [P("M1"), NONE]);
    expect(r.end.robots[1].pos).toBe(at(8, 4));
    expect(r.end.robots[1].bin).toBe(1);
    expect(r.end.robots[0].pos).toBe(at(8, 3));
    expect(r.end.robots[0].bin).toBe(1);
    expect(r.end.dust[at(8, 3)]).toBe(0);
    const ev = r.beats[0].ev.map((e) => e.t);
    expect(ev).toEqual(expect.arrayContaining(["spill", "move", "collect"]));
    expect(r.stats[0].pushes).toBe(1);
    expect(r.stats[0].knocked).toBe(1);
  });

  it("pushes a whole line, and nobody moves if the line ends at furniture", () => {
    const line = run("living", snapOf([bot(at(8, 1), 1), bot(at(8, 2), 0), bot(at(8, 3), 0)]), [P("M1"), NONE, NONE]);
    expect(line.end.robots.map((x) => x.pos)).toEqual([at(8, 2), at(8, 3), at(8, 4)]);
    const blocked = run("living", snapOf([bot(at(2, 6), 1), bot(at(2, 7), 0)]), [P("M1"), NONE]);
    expect(blocked.end.robots.map((x) => x.pos)).toEqual([at(2, 6), at(2, 7)]);
    expect(blocked.beats[0].ev).toContainEqual(expect.objectContaining({ t: "bump", into: "robot" }));
  });

  it("falls down the stairs: bin lost, out for the round", () => {
    const r = run("living", snapOf([bot(at(4, 1), 1, 4)]), [P("M2", "M1")]);
    expect(r.end.robots[0]).toMatchObject({ out: true, bin: 0, pos: at(4, 3) });
    expect(r.beats.some((b) => b.ev.some((e) => e.t === "fall" && e.lost === 4))).toBe(true);
    expect(r.stats[0].falls).toBe(1);
  });

  it("a shove into the stairs counts for the pusher", () => {
    const r = run("living", snapOf([bot(at(4, 1), 1), bot(at(4, 2), 0, 3)]), [P("M1"), NONE]);
    expect(r.end.robots[1].out).toBe(true);
    expect(r.end.robots[0]).toMatchObject({ pos: at(4, 2), bin: 1 }); // picked up the spilled dust
    expect(r.stats[0].pushedOff).toBe(1);
  });

  it("slides on across wet floor until it is dry again", () => {
    // (3,4) rug ↻ facing south → wet (4,4) → wet (5,4) → (6,4) rug ↺ stops; rug turns it left
    const r = run("living", snapOf([bot(at(3, 4), 2)]), [P("M1")]);
    expect(r.end.robots[0].pos).toBe(at(6, 4));
    expect(r.beats[0].ev.filter((e) => e.t === "move" && e.via === "slide")).toHaveLength(2);
    expect(r.end.robots[0].dir).toBe(1);
  });

  it("a sock tangles the next card", () => {
    const r = run("living", snapOf([bot(at(1, 4), 2)], { socks: [at(2, 4)] }), [P("M1", "TR", "TR")]);
    expect(r.end.socks).toEqual([]);
    expect(r.end.robots[0].dir).toBe(3); // only one of the two turns ran
    expect(r.beats.some((b) => b.ev.some((e) => e.t === "jam"))).toBe(true);
  });

  it("toy rails carry robots one tile per register and never shove", () => {
    const r = run("kids", snapOf([bot(at(4, 3), 0)]), [NONE]);
    expect(r.end.robots[0].pos).toBe(at(4, 6));
    expect(r.beats.filter((b) => b.kind === "rail")).toHaveLength(3);
    const blocked = run("kids", snapOf([bot(at(4, 5), 0), bot(at(4, 6), 0)]), [NONE, NONE]);
    expect(blocked.end.robots[0].pos).toBe(at(4, 5));
  });

  it("the cat blocks like furniture", () => {
    const r = run("living", snapOf([bot(at(8, 2), 1)], { cat: at(8, 3) }), [P("M1")]);
    expect(r.end.robots[0].pos).toBe(at(8, 2));
    expect(r.beats[0].ev[0]).toMatchObject({ t: "bump", into: "cat" });
  });
});

describe("dust", () => {
  it("collects up to the bin size and leaves the rest", () => {
    const dust = Array(CELLS).fill(0);
    dust[at(8, 1)] = 3;
    dust[at(8, 2)] = 3;
    dust[at(8, 3)] = 3;
    const r = run("living", snapOf([bot(at(8, 0), 1)], { dust }), [P("M3")]);
    expect(r.end.robots[0].bin).toBe(TUNING.binCap);
    expect(r.end.dust[at(8, 3)]).toBe(9 - TUNING.binCap);
    expect(r.beats[0].ev).toContainEqual(expect.objectContaining({ t: "full" }));
  });

  it("strong suction takes the tile and its four neighbours", () => {
    const dust = Array(CELLS).fill(0);
    dust[at(8, 5)] = 1;
    dust[at(8, 4)] = 2;
    dust[at(7, 5)] = 1;
    dust[at(8, 7)] = 3; // two tiles away — out of reach
    const r = run("living", snapOf([bot(at(8, 5), 0)], { dust }), [P("SK")]);
    expect(r.end.robots[0].bin).toBe(4);
    expect(r.end.dust[at(8, 7)]).toBe(3);
  });

  it("the whirl brush shoves every touching robot away", () => {
    const r = run("living", snapOf([bot(at(8, 5), 0), bot(at(8, 4), 0, 1), bot(at(7, 5), 0)]), [P("SP"), NONE, NONE]);
    expect(r.end.robots[1].pos).toBe(at(8, 3));
    expect(r.end.robots[2].pos).toBe(at(6, 5));
    expect(r.end.dust[at(8, 4)]).toBe(1);
    expect(r.beats[0].ev[0]).toMatchObject({ t: "spin", pushed: [2, 1] });
  });

  it("whirl brush lines go out in four directions and never meet; a blocked line just stays", () => {
    // spinner at (1,5) with robots N (0,5 — edge, can't move), E, S, W
    const r = run("living", snapOf([bot(at(1, 5), 0), bot(at(0, 5), 0, 2), bot(at(1, 6), 0, 1), bot(at(2, 5), 0, 1), bot(at(1, 4), 0, 1)]), [P("SP"), NONE, NONE, NONE, NONE]);
    const pos = r.end.robots.map((x) => x.pos);
    expect(pos[1]).toBe(at(0, 5)); // blocked by the edge: no move, no spill
    expect(r.end.robots[1].bin).toBe(2);
    expect(pos[2]).toBe(at(1, 7));
    expect(pos[3]).toBe(at(3, 5));
    expect(pos[4]).toBe(at(1, 3));
    expect(new Set(pos).size).toBe(pos.length);
    expect(r.beats[0].ev[0]).toMatchObject({ t: "spin", pushed: [2, 3, 4] });
  });

  it("banks the bin on entering my own dock only", () => {
    const docks = [at(0, 2), at(0, 7)];
    const mine = run("living", snapOf([bot(at(1, 2), 0, 3), bot(at(1, 7), 0, 2)]), [P("M1"), NONE], docks);
    expect(mine.end.robots[0]).toMatchObject({ bin: 0, banked: 3 });
    const theirs = run("living", snapOf([bot(at(1, 7), 0, 3), bot(at(5, 5), 0)]), [P("M1"), NONE], docks);
    expect(theirs.end.robots[0]).toMatchObject({ bin: 3, banked: 0 });
  });
});

describe("move order", () => {
  it("lighter bins first, then seats from the first player", () => {
    const sn = snapOf([bot(0, 0, 3), bot(1, 0, 1), bot(2, 0, 1), bot(3, 0, 0)]);
    expect(moveOrder(sn, 0)).toEqual([3, 1, 2, 0]);
    expect(moveOrder(sn, 2)).toEqual([3, 2, 1, 0]);
  });

  it("order decides who gets the tile both drive into", () => {
    // seats 0 and 1 face each other with one tile between them; the lighter one gets there first and is shoved back
    const light0 = run("living", snapOf([bot(at(8, 1), 1, 0), bot(at(8, 3), 3, 2)]), [P("M1"), P("M1")]);
    expect(light0.end.robots.map((r) => r.pos)).toEqual([at(8, 1), at(8, 2)]);
    const light1 = run("living", snapOf([bot(at(8, 1), 1, 2), bot(at(8, 3), 3, 0)]), [P("M1"), P("M1")]);
    expect(light1.end.robots.map((r) => r.pos)).toEqual([at(8, 2), at(8, 3)]);
  });
});

describe("game flow", () => {
  it("starts with full hands, docks and dust", () => {
    const s = startGame(4, 7);
    expect(s.phase).toBe("program");
    expect(s.round).toBe(1);
    expect(s.hands.every((h) => h.length === HAND_SIZE)).toBe(true);
    expect(new Set(s.docks).size).toBe(4);
    expect(s.board.dust.reduce((a, b) => a + b, 0)).toBe(TUNING.dustStartBase + TUNING.dustStartPerSeat * 4);
    expect(s.board.robots.every((r, i) => r.pos === s.docks[i])).toBe(true);
    expect(stageDurationMs(s)).toBe(s.options.programSeconds * 1000);
  });

  it("is deterministic per seed", () => {
    expect(JSON.stringify(allProgram(startGame(3, 99)))).toBe(JSON.stringify(allProgram(startGame(3, 99))));
  });

  it("rejects bad programs", () => {
    const s = startGame(2, 3);
    const hand = s.hands[0];
    const bad = [
      [hand[0], hand[0], hand[1], hand[2], hand[3]],
      hand.slice(0, 4),
      [...hand.slice(0, 4), 999],
    ];
    for (const cards of bad) expect(applyAction(s, { type: "PROGRAM", seat: 0, stage: s.stage, cards })).toBe(s);
    expect(applyAction(s, { type: "PROGRAM", seat: 0, stage: s.stage + 1, cards: hand.slice(0, 5) })).toBe(s);
    expect(applyAction(s, { type: "READY", seat: 0, stage: s.stage })).toBe(s);
  });

  it("program → replay → ready → next round; beats replay to the resolved board", () => {
    const s0 = startGame(3, 11);
    const s1 = allProgram(s0);
    expect(s1.phase).toBe("replay");
    expect(s1.last!.programs.every((p) => p.every((k) => k !== null))).toBe(true);
    const beats = beatsOf(s1, s1.last!);
    expect(beats.length).toBe(s1.last!.beatCount);
    const end = beats[beats.length - 1].snap;
    // banked scores match (round-end only reboots, moves the cat and adds dust)
    expect(end.robots.map((r) => r.banked)).toEqual(s1.board.robots.map((r) => r.banked));
    // the stage timer covers the board's own 1× replay of exactly these beats, plus slack
    expect(s1.last!.replayMs).toBe(replayLengthMs(beats));
    expect(stageDurationMs(s1)).toBe(Math.min(TUNING.replayMaxMs, replayLengthMs(beats) + TUNING.replaySlackMs));
    const s2 = allReady(s1);
    expect(s2.phase).toBe("program");
    expect(s2.round).toBe(2);
    expect(s2.firstSeat).toBe((s0.firstSeat + 1) % 3);
    expect(s2.hands.every((h) => h.length === HAND_SIZE)).toBe(true);
  });

  it("timeout fills silent seats with a legal plan and counts idleness; replay timeout moves on", () => {
    const s = startGame(2, 5);
    const a = applyAction(s, { type: "PROGRAM", seat: 0, stage: s.stage, cards: s.hands[0].slice(0, 5) });
    const t = applyAction(a, { type: "TIMEOUT", stage: a.stage });
    expect(t.phase).toBe("replay");
    expect(t.last!.auto).toEqual([1]);
    expect(t.idleStreak).toEqual([0, 1]);
    const n = applyAction(t, { type: "TIMEOUT", stage: t.stage });
    expect(n.phase).toBe("program");
    expect(n.idleStreak).toEqual([0, 1]);
  });

  it("autoProgram is a legal, deterministic program", () => {
    const s = startGame(4, 21);
    const p = autoProgram(s, 2);
    expect(p).toHaveLength(5);
    expect(new Set(p).size).toBe(5);
    expect(p.every((c) => s.hands[2].includes(c))).toBe(true);
    expect(autoProgram(s, 2)).toEqual(p);
  });

  it("decks recycle the discard pile", () => {
    let s = startGame(1, 4, { rounds: 9 });
    for (let i = 0; i < 6; i++) s = allReady(allProgram(s));
    expect(s.round).toBe(7);
    expect(s.hands[0]).toHaveLength(HAND_SIZE);
    expect(s.draw[0].length + s.discard[0].length + s.hands[0].length).toBe(DECK.length);
  });

  it("fallen robots come back at their dock next round", () => {
    const s = startGame(2, 8, { map: "living" });
    // drive seat 0 straight into trouble: hand-pick M-cards if it has them, else accept any
    const x: GameState = { ...s, board: { ...s.board, robots: s.board.robots.map((r, i) => (i === 0 ? { ...r, pos: at(4, 2), dir: 1 as Dir, bin: 2 } : r)) } };
    const moves = x.hands[0].filter((c) => DECK[c] === "M1" || DECK[c] === "M2" || DECK[c] === "M3");
    if (!moves.length) return;
    const rest = x.hands[0].filter((c) => !moves.includes(c));
    const cards = [moves[0], ...rest, ...moves.slice(1)].slice(0, 5);
    let y = applyAction(x, { type: "PROGRAM", seat: 0, stage: x.stage, cards });
    y = applyAction(y, { type: "PROGRAM", seat: 1, stage: y.stage, cards: y.hands[1].slice(0, 5) });
    expect(y.last!.falls).toContain(0);
    expect(y.last!.end.reboot).toContain(0);
    expect(y.board.robots[0]).toMatchObject({ out: false, bin: 0 });
    expect(y.board.robots[0].pos).toBe(y.docks[0]);
  });

  it("finishes after the last round with rankings by banked dust", () => {
    const { state } = playOut([5, 5, 5], 31, { rounds: 5 });
    expect(state.phase).toBe("ended");
    expect(state.round).toBe(5);
    const ranks = computeRankings(state);
    expect(ranks[0].score).toBe(Math.max(...state.board.robots.map((r) => r.banked)));
    expect(state.outcome!.winners).toContain(ranks[0].seat);
    expect(applyAction(state, { type: "TIMEOUT", stage: state.stage })).toBe(state);
  });

  it("all-bot games on every map and player count end cleanly", () => {
    for (const map of MAP_IDS)
      for (const n of [1, 2, 5, 6]) {
        const { state } = playOut(Array.from({ length: n }, (_, i) => 4 + ((i * 3) % 7)), 400 + n, { map, rounds: 5, cat: n % 2 === 0 });
        expect(state.phase, `${map} ${n}`).toBe("ended");
        const total = state.board.robots.reduce((a, r) => a + r.banked, 0);
        expect(total, `${map} ${n}`).toBeGreaterThan(0);
      }
  }, 120_000);
});

describe("views and server", () => {
  it("hides the rng, draw piles, others' hands and this round's programs", () => {
    const s = startGame(3, 12);
    const a = applyAction(s, { type: "PROGRAM", seat: 1, stage: s.stage, cards: s.hands[1].slice(0, 5) });
    const v = roboView(a, 0);
    expect(v.rng).toBe(0);
    expect(v.seed).toBe(0);
    expect(v.draw.every((d) => d.length === 0)).toBe(true);
    expect(v.drawCount).toEqual(a.draw.map((d) => d.length));
    expect(v.hands[0]).toEqual(a.hands[0]);
    expect(v.hands[1]).toEqual([]);
    expect(v.programs[1]).toBeNull();
    expect(v.submitted[1]).toBe(true);
    // a bot deciding from the full state sees exactly what it would from its view
    expect(decideProgram(a, 2, 8, () => 0.3)).toEqual(decideProgram(roboView(a, 2), 2, 8, () => 0.3));
  });

  it("secure clientAction only accepts well-formed actions for my seat", () => {
    const s = startGame(2, 1);
    expect(roboSecure.clientAction(s, 0, { type: "PROGRAM", stage: s.stage, cards: [1, 2, 3, 4, 5], seat: 1 })).toEqual({ type: "PROGRAM", seat: 0, stage: s.stage, cards: [1, 2, 3, 4, 5] });
    expect(roboSecure.clientAction(s, 0, { type: "READY", stage: 3 })).toEqual({ type: "READY", seat: 0, stage: 3 });
    expect(roboSecure.clientAction(s, 0, { type: "TIMEOUT", stage: s.stage })).toBeNull();
    expect(roboSecure.clientAction(s, 0, { type: "PROGRAM", stage: s.stage, cards: [1, 2, 3, 4, 5, 6] })).toBeNull();
    expect(roboSecure.clientAction(s, 0, { type: "PROGRAM", stage: s.stage, cards: ["x"] })).toBeNull();
    expect(roboSecure.timeoutAction(s)).toEqual({ type: "TIMEOUT", stage: s.stage });
    expect(roboSecure.pendingBot(s, new Set([1]))).toBe(1);
  });

  it("bots answer every phase with a legal action", () => {
    let s = startGame(4, 77);
    for (let step = 0; step < 6; step++) {
      const seat = pendingSeats(s)[0];
      const a = chooseBotAction(s, seat, 1 + step, () => 0.42)!;
      const next = applyAction(s, a);
      expect(next).not.toBe(s);
      s = next;
    }
  });

  it("program choices are distinct kind sequences", () => {
    const hand = [0, 1, 2, 3, 4, 5, 6, 7]; // M1×4 M2×4
    const ch = programChoices(hand);
    expect(ch).toHaveLength(2 ** 5 - 2); // not five of one kind (only four of each)
    expect(new Set(ch.map((c) => c.map((i) => DECK[i]).join())).size).toBe(ch.length);
  });
});

describe("stats, sound, fx", () => {
  it("stats report the tallied keys", () => {
    const { state } = playOut([8, 8], 52, { rounds: 5 });
    const st = roboVacuumStats(state, 0);
    expect(st.maxScore).toBe(state.board.robots[0].banked);
    expect(st.bankedDust).toBe(state.board.robots[0].banked);
    expect(st[`wins_2p`]).toBe(st.gamesWon);
    for (const k of ["collected", "pushes", "falls", "socks", "cleanRuns"]) expect(typeof st[k]).toBe("number");
  });

  it("every replay event has a sound and an fx label", () => {
    const { state } = playOut([3, 6, 9, 10], 64, { rounds: 5, map: "kids" });
    const beats = beatsOf(state, state.last!);
    const kinds = new Set<string>();
    beats.forEach((b, i) => {
      for (const e of b.ev) {
        kinds.add(e.t);
        expect(cueForEvent(e, b.card), e.t).not.toBeNull();
      }
      expect(Array.isArray(fxForBeat(b, `t${i}`))).toBe(true);
    });
    expect(kinds.has("move")).toBe(true);
  });

  it("phase sounds: reveal on replay, start on a new round", () => {
    const s0 = startGame(2, 9);
    const s1 = allProgram(s0);
    const s2 = allReady(s1);
    expect(roboSoundCuesFor(0)(s0, s1)).toContain("reveal");
    expect(roboSoundCuesFor(0)(s1, s2)).toContain("start");
  });
});
