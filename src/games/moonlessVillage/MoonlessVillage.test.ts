import { describe, expect, it } from "vitest";
import { COMPOSITION, ROLES, teamOf, type RoleId } from "./roles";
import {
  applyAction,
  aliveCount,
  computeRankings,
  pendingSeats,
  playerSeats,
  startGame,
  teacherHalf,
  aliveNeighbours,
  villageView,
  voteNeed,
  nightNeed,
  winnerSeats,
  type EngineAction,
  type GameState,
} from "./engine";
import { villageSecure } from "./secure";
import { playOut } from "./selfPlay";
import { deduce } from "./deduce";
import { moonlessVillageStats } from "./stats";
import { villageSoundCues } from "./moonlessVillageSound";

/** Force roles onto a fresh game (seat order) and restart the first night with them. */
function rigged(roles: RoleId[], opts: Parameters<typeof startGame>[2] = {}, seed = 7): GameState {
  const s = startGame(roles.length + ((opts?.storyteller === "host") ? 1 : 0), seed, opts);
  const seats = playerSeats(s);
  seats.forEach((seat, i) => {
    s.players[seat].role = roles[i];
    s.players[seat].believed = roles[i] === "sleepwalker" ? "wellkeeper" : roles[i];
  });
  const demon = roles.find((r) => ROLES[r].kind === "demon");
  if (demon) s.demonType = demon;
  s.bluffs = (["chief", "totem", "hunter", "drummer", "magpie"] as RoleId[]).filter((r) => !roles.includes(r)).slice(0, 3);
  // recompute who acts tonight for the forced roles
  s.needs = s.needs.map(() => 0);
  return restartNight(s);
}

function restartNight(s: GameState): GameState {
  const fresh = { ...s, choices: s.choices.map(() => null) } as GameState;
  fresh.needs = Array.from({ length: s.seatCount }, (_, i) => nightNeed(fresh, i));
  return fresh;
}

function act(s: GameState, a: EngineAction): GameState {
  const next = applyAction(s, a);
  expect(next, `rejected ${JSON.stringify(a)} in ${s.phase}`).not.toBe(s);
  return next;
}
const timeout = (s: GameState) => act(s, { type: "TIMEOUT", step: s.step });

/** Submit every pending night choice with `pick(seat)` (default: first legal). */
function finishNight(s: GameState, pick: Record<number, number[]> = {}): GameState {
  let cur = s;
  for (const seat of pendingSeats(cur)) {
    if (cur.phase !== "night") break;
    const targets = pick[seat] ?? playerSeats(cur).filter((i) => i !== seat && cur.players[i].alive).slice(0, cur.needs[seat]);
    cur = act(cur, { type: "NIGHT", seat, step: cur.step, targets });
  }
  return cur;
}

function toDay(s: GameState): GameState {
  let cur = s;
  while (cur.phase !== "day" && cur.phase !== "ended") cur = cur.phase === "night" && pendingSeats(cur).length > 0 ? finishNight(cur) : timeout(cur);
  return cur;
}

function toNominate(s: GameState): GameState {
  let cur = toDay(s);
  if (cur.phase === "day") cur = timeout(cur);
  return cur;
}

/** Nominate `target` by `by`, everyone in `yes` votes yes, rest no. */
function vote(s: GameState, by: number, target: number, yes: number[]): GameState {
  let cur = act(s, { type: "NOMINATE", seat: by, step: s.step, target });
  cur = timeout(cur); // defence
  for (const seat of pendingSeats(cur)) cur = act(cur, { type: "VOTE", seat, step: cur.step, yes: yes.includes(seat) });
  return cur;
}

function endDay(s: GameState): GameState {
  let cur = s;
  if (cur.phase === "nominate") cur = timeout(cur);
  return cur;
}

describe("setup", () => {
  it("deals the composition for every player count", () => {
    for (let n = 5; n <= 12; n++) {
      const s = startGame(n, 100 + n);
      const kinds = { villager: 0, troubled: 0, minion: 0, demon: 0 };
      for (const seat of playerSeats(s)) kinds[ROLES[s.players[seat].role!].kind]++;
      expect(kinds).toEqual(COMPOSITION[n]);
      expect(s.phase).toBe("night");
      expect(s.night).toBe(1);
      // bluffs are good roles that are not in play (and never the sleepwalker or its belief)
      const inPlay = new Set(playerSeats(s).map((i) => s.players[i].role));
      expect(s.bluffs).toHaveLength(3);
      for (const r of s.bluffs) {
        expect(inPlay.has(r)).toBe(false);
        expect(teamOf(r)).toBe("good");
        expect(r).not.toBe("sleepwalker");
      }
    }
  });

  it("gives the sleepwalker a villager role that is not in play", () => {
    for (let seed = 0; seed < 300; seed++) {
      const s = startGame(12, seed);
      const sw = playerSeats(s).find((i) => s.players[i].role === "sleepwalker");
      if (sw === undefined) continue;
      const b = s.players[sw].believed!;
      expect(ROLES[b].kind).toBe("villager");
      expect(playerSeats(s).some((i) => s.players[i].role === b)).toBe(false);
      expect(s.bluffs).not.toContain(b);
      return;
    }
    throw new Error("no sleepwalker dealt in 300 seeds");
  });

  it("a host storyteller seat has no role and is not counted as a player", () => {
    const s = startGame(8, 3, { storyteller: "host", stSeat: 0 });
    expect(s.stSeat).toBe(0);
    expect(s.players[0].role).toBeNull();
    expect(playerSeats(s)).toHaveLength(7);
    expect(computeRankings(s).map((r) => r.seat)).not.toContain(0);
  });

  it("falls back to the automatic storyteller when the seat is invalid", () => {
    const s = startGame(5, 3, { storyteller: "host", stSeat: 0 });
    // 5 seats - storyteller = 4 players < minimum
    expect(s.stSeat).toBe(-1);
    expect(playerSeats(s)).toHaveLength(5);
  });
});

describe("views", () => {
  it("a good player sees only their own (believed) role; evil sees the evil team and bluffs", () => {
    const s = rigged(["sleepwalker", "eoduksini", "poisoner", "shaman", "chief"]);
    const sw = villageView(s, 0);
    expect(sw.players[0].role).toBe("wellkeeper");
    expect(sw.players[1].role).toBeNull();
    expect(sw.bluffs).toEqual([]);
    expect(JSON.stringify(sw)).not.toContain("sleepwalker");
    // the demon type is a fixed placeholder for good players
    expect(sw.demonType).toBe("eoduksini");
    const demon = villageView(s, 1);
    expect(demon.players[2].role).toBe("poisoner");
    expect(demon.players[0].role).toBeNull();
    expect(demon.bluffs).toHaveLength(3);
  });

  it("the storyteller seat and a finished game see everything", () => {
    const s = startGame(8, 11, { storyteller: "host", stSeat: 0 });
    const st = villageView(s, 0);
    for (const seat of playerSeats(s)) expect(st.players[seat].role).toBe(s.players[seat].role);
  });

  it("hides whispers between others and votes still being cast", () => {
    let s = rigged(["eoduksini", "poisoner", "shaman", "chief", "totem", "lamplighter"]);
    s = toDay(s);
    s = act(s, { type: "WHISPER", seat: 2, to: 3, text: "비밀 이야기" });
    expect(villageView(s, 4).feed.at(-1)?.text).toBe("");
    expect(villageView(s, 3).feed.at(-1)?.text).toBe("비밀 이야기");
    s = timeout(s);
    s = act(s, { type: "NOMINATE", seat: 2, step: s.step, target: 0 });
    s = timeout(s);
    s = act(s, { type: "VOTE", seat: 2, step: s.step, yes: true });
    expect(villageView(s, 3).current?.votes).toEqual({});
    expect(villageView(s, 2).current?.votes).toEqual({ 2: true });
  });

  it("a player's notes never carry their verdict", () => {
    let s = rigged(["eoduksini", "poisoner", "shaman", "lamplighter", "teacher"]);
    s = toDay(s);
    const v = villageView(s, 3);
    expect(v.notes.length).toBeGreaterThan(0);
    for (const n of v.notes) expect(n.verdict).toBeNull();
    expect(v.notes.every((n) => n.seat === 3)).toBe(true);
  });
});

describe("night", () => {
  it("the first night has no kill; lamplighter and teacher learn something", () => {
    let s = rigged(["eoduksini", "spy", "lamplighter", "teacher", "chief"]);
    expect(s.needs[0]).toBe(0);
    s = toDay(s);
    expect(aliveCount(s)).toBe(5);
    expect(s.notes.some((n) => n.seat === 2 && n.stmt.kind === "minion")).toBe(true);
    const t = s.notes.find((n) => n.seat === 3 && n.stmt.kind === "count")!;
    expect(t.stmt.seats).toEqual(teacherHalf(s, 3));
    expect(t.verdict).toBe("true");
  });

  it("constable protection and the totem stop the kill; poison breaks both", () => {
    // night 2: demon 0 targets 3 (protected by constable 2)
    let s = rigged(["eoduksini", "spy", "constable", "chief", "totem", "lamplighter"]);
    s = toNominate(s);
    s = endDay(s); // no execution
    s = timeout(s); // execution banner → night 2
    expect(s.night).toBe(2);
    s = finishNight(s, { 0: [3], 2: [3], 1: [4] });
    s = toDay(s);
    expect(s.players[3].alive).toBe(true);
    // totem can't die at night
    s = toNominate(s);
    s = endDay(s);
    s = timeout(s);
    s = finishNight(s, { 0: [4], 2: [5], 1: [5] });
    s = toDay(s);
    expect(s.players[4].alive).toBe(true);
  });

  it("a poisoned constable doesn't protect", () => {
    let s = rigged(["eoduksini", "poisoner", "constable", "chief", "totem", "lamplighter"]);
    s = toNominate(s);
    s = endDay(s);
    s = timeout(s);
    s = finishNight(s, { 0: [3], 1: [2], 2: [3] });
    s = toDay(s);
    expect(s.players[3].alive).toBe(false);
  });

  it("geuseundae kills two after a day without an execution", () => {
    let s = rigged(["geuseundae", "spy", "chief", "totem", "lamplighter", "teacher", "shaman"]);
    s = toNominate(s);
    s = endDay(s);
    s = timeout(s);
    expect(s.killCount).toBe(2);
    expect(s.needs[0]).toBe(2);
  });
});

describe("day", () => {
  it("needs half the living (rounded up); more than the block replaces it, equal empties it", () => {
    let s = rigged(["eoduksini", "spy", "chief", "totem", "lamplighter", "teacher", "shaman"]);
    s = toNominate(s);
    expect(voteNeed(s)).toBe(4);
    s = vote(s, 2, 5, [2, 3, 4, 6]); // 4 → block
    expect(s.block).toBe(5);
    s = vote(s, 3, 6, [2, 3, 4, 5]); // 4 = tie → empty
    expect(s.block).toBe(-1);
    s = vote(s, 4, 1, [2, 3, 4, 5, 6]); // 5 > 4 → block
    expect(s.block).toBe(1);
    s = vote(s, 5, 2, [0, 1, 3]); // 3 < need → fail
    expect(s.block).toBe(1);
    s = endDay(s);
    expect(s.players[1].alive).toBe(false);
    expect(s.deaths.at(-1)).toMatchObject({ seat: 1, cause: "execute" });
  });

  it("a dead player's yes spends the ghost vote", () => {
    let s = rigged(["eoduksini", "spy", "constable", "chief", "totem", "lamplighter"]);
    s = toNominate(s);
    s = vote(s, 3, 5, [0, 1, 2, 3]);
    s = endDay(s);
    expect(s.players[5].ghost).toBe(true);
    s = timeout(s);
    s = finishNight(s, { 0: [2], 2: [3] });
    s = toNominate(s);
    s = vote(s, 3, 1, [5, 3]);
    expect(s.players[5].ghost).toBe(false);
    expect(s.nominations.at(-1)!.count).toBe(2);
  });

  it("the servant's yes counts only when the master also votes yes", () => {
    let s = rigged(["eoduksini", "spy", "servant", "chief", "totem", "lamplighter", "teacher"]);
    s = finishNight(s, { 2: [3], 1: [4] });
    s = toNominate(s);
    s = vote(s, 4, 6, [2, 4]); // master 3 voted no
    expect(s.nominations.at(-1)!.count).toBe(1);
    s = vote(s, 5, 1, [2, 3]); // master voted yes
    expect(s.nominations.at(-1)!.count).toBe(2);
  });

  it("only the living nominate, once a day (chief twice), each target once", () => {
    let s = rigged(["eoduksini", "spy", "chief", "totem", "lamplighter", "teacher"]);
    s = toNominate(s);
    s = vote(s, 2, 4, []);
    s = vote(s, 2, 5, []); // chief's second
    expect(applyAction(s, { type: "NOMINATE", seat: 2, step: s.step, target: 1 })).toBe(s);
    expect(applyAction(s, { type: "NOMINATE", seat: 3, step: s.step, target: 4 })).toBe(s); // 4 already nominated
  });
});

describe("abilities", () => {
  it("the hunter kills evil, backfires on good; anyone else's arrow does nothing", () => {
    let s = rigged(["eoduksini", "spy", "hunter", "chief", "totem", "lamplighter", "teacher"]);
    s = toDay(s);
    s = act(s, { type: "HUNT", seat: 3, target: 1 });
    expect(s.abilities.at(-1)!.outcome).toBe("none");
    expect(s.players[1].alive).toBe(true);
    s = act(s, { type: "HUNT", seat: 2, target: 4 });
    expect(s.abilities.at(-1)!.outcome).toBe("backfire");
    expect(s.players[2].alive).toBe(false);
  });

  it("an arrow on the demon ends the game for good", () => {
    let s = rigged(["eoduksini", "spy", "hunter", "chief", "totem"]);
    s = toDay(s);
    s = act(s, { type: "HUNT", seat: 2, target: 0 });
    expect(s.phase).toBe("ended");
    expect(s.winner).toBe("good");
    expect(winnerSeats(s).sort()).toEqual([2, 3, 4]);
  });

  it("the drummer's count is announced; a fake drum stays silent", () => {
    let s = rigged(["eoduksini", "spy", "drummer", "chief", "totem", "lamplighter"]);
    s = toDay(s);
    s = act(s, { type: "DRUM", seat: 3, targets: [0, 1, 2] });
    expect(s.abilities.at(-1)!.outcome).toBe("none");
    s = act(s, { type: "DRUM", seat: 2, targets: [0, 1, 4] });
    expect(s.abilities.at(-1)).toMatchObject({ outcome: "count", value: 2 });
  });

  it("a magpie killed at night learns one alignment the next day", () => {
    let s = rigged(["eoduksini", "spy", "magpie", "chief", "totem", "lamplighter"]);
    s = toNominate(s);
    s = endDay(s);
    s = timeout(s);
    s = finishNight(s, { 0: [2], 1: [3] });
    s = toDay(s);
    expect(s.magpieOwed).toBe(2);
    expect(pendingSeats(s)).toContain(2);
    s = act(s, { type: "MAGPIE", seat: 2, target: 0 });
    const note = s.notes.at(-1)!;
    expect(note).toMatchObject({ seat: 2, src: "magpie", when: "day" });
    expect(note.stmt).toMatchObject({ kind: "evil", seats: [0], value: 1 });
  });
});

describe("winning", () => {
  it("executing the demon wins for good", () => {
    let s = rigged(["eoduksini", "spy", "chief", "totem", "lamplighter"]);
    s = toNominate(s);
    s = vote(s, 2, 0, [1, 2, 3, 4]);
    s = endDay(s);
    expect(s.winner).toBe("good");
    expect(s.endReason).toBe("demonDead");
  });

  it("the fox becomes the demon when the demon dies with 5+ alive", () => {
    let s = rigged(["eoduksini", "fox", "chief", "totem", "lamplighter", "teacher"]);
    s = toNominate(s);
    s = vote(s, 2, 0, [1, 2, 3, 4, 5]);
    s = endDay(s);
    expect(s.phase).toBe("execution");
    expect(s.players[1].role).toBe(s.demonType);
    expect(s.succession).toMatchObject({ seat: 1 });
    // the new demon kills next night
    s = timeout(s);
    expect(s.needs[1]).toBe(1);
    // and executing it ends the game
    s = finishNight(s, { 1: [5] });
    s = toNominate(s);
    s = vote(s, 2, 1, [2, 3, 4]);
    s = endDay(s);
    expect(s.winner).toBe("good");
  });

  it("evil wins when only two are alive", () => {
    let s = rigged(["eoduksini", "spy", "chief", "totem", "lamplighter"]);
    s = toNominate(s);
    s = vote(s, 2, 4, [0, 1, 2]);
    s = endDay(s); // 4 alive
    s = timeout(s);
    s = finishNight(s, { 0: [2] }); // 3 alive
    s = toNominate(s);
    s = vote(s, 3, 3, [0, 1, 3]);
    s = endDay(s); // 2 alive
    expect(s.winner).toBe("evil");
    expect(s.endReason).toBe("twoLeft");
  });

  it("the chief wins at three alive with no execution", () => {
    let s = rigged(["eoduksini", "spy", "chief", "teacher", "lamplighter"]);
    s = toNominate(s);
    s = vote(s, 2, 4, [0, 1, 2]);
    s = endDay(s);
    s = timeout(s);
    s = finishNight(s, { 0: [3] });
    s = toNominate(s);
    expect(aliveCount(s)).toBe(3);
    s = endDay(s);
    expect(s.winner).toBe("good");
    expect(s.endReason).toBe("chief");
    const stats = moonlessVillageStats(s, 2);
    expect(stats.gamesWon).toBe(1);
    expect(stats.chiefWin).toBe(1);
  });
});

describe("storyteller", () => {
  it("waits for the storyteller after the night and applies the picked answer", () => {
    let s = startGame(8, 21, { storyteller: "host", stSeat: 0 });
    s = finishNight(s);
    expect(s.phase).toBe("stNight");
    expect(pendingSeats(s)).toEqual([0]);
    const d = s.drafts.findIndex((x) => x.options.length > 1);
    if (d >= 0) {
      const pickIdx = s.drafts[d].options.length - 1;
      s = act(s, { type: "ST_PICK", seat: 0, step: s.step, draft: d, pick: pickIdx });
      const seat = s.drafts[d].seat;
      const want = s.drafts[d].options[pickIdx].stmt;
      s = act(s, { type: "ST_CONFIRM", seat: 0, step: s.step });
      expect(s.notes.filter((n) => n.seat === seat).at(-1)!.stmt).toEqual(want);
    } else s = act(s, { type: "ST_CONFIRM", seat: 0, step: s.step });
    expect(s.phase).toBe("dawn");
    // players can't use storyteller actions
    expect(applyAction(s, { type: "ST_NEXT", seat: 1, step: s.step })).toBe(s);
    s = act(s, { type: "ST_EXTEND", seat: 0, step: s.step });
    expect(s.extendMs).toBe(30_000);
    s = act(s, { type: "ST_NEXT", seat: 0, step: s.step });
    expect(s.phase).toBe("day");
  });
});

describe("secure", () => {
  it("rejects server-only and malformed actions", () => {
    const s = startGame(7, 5);
    expect(villageSecure.clientAction(s, 1, { type: "TIMEOUT", step: s.step })).toBeNull();
    expect(villageSecure.clientAction(s, 1, { type: "NIGHT", step: 1, targets: [99] })).toBeNull();
    expect(villageSecure.clientAction(s, 1, { type: "CLAIM", role: "nope", stmts: [] })).toBeNull();
    expect(villageSecure.clientAction(s, 1, { type: "CHAT", text: "x".repeat(500) })).toBeNull();
    expect(villageSecure.clientAction(s, 1, { type: "VOTE", step: 1, yes: true })).toEqual({ type: "VOTE", seat: 1, step: 1, yes: true });
  });

  it("no seat's view contains another seat's hidden role", () => {
    let s = startGame(8, 33);
    for (let k = 0; k < 40 && s.phase !== "ended"; k++) {
      const p = pendingSeats(s);
      s = p.length ? applyAction(s, { type: "NIGHT", seat: p[0], step: s.step, targets: playerSeats(s).filter((i) => i !== p[0] && s.players[i].alive).slice(0, s.needs[p[0]]) }) : applyAction(s, { type: "TIMEOUT", step: s.step });
      if (s.phase === "day") break;
    }
    for (const seat of playerSeats(s)) {
      const v = villageView(s, seat);
      const mine = s.players[seat].role!;
      const evil = teamOf(mine) === "evil";
      for (const other of playerSeats(s)) {
        if (other === seat) continue;
        const shown = v.players[other].role;
        if (evil && teamOf(s.players[other].role!) === "evil") expect(shown).toBe(s.players[other].role);
        else expect(shown).toBeNull();
      }
      expect(v.poisoned).toBe(-1);
      expect(v.drafts).toEqual([]);
      expect(v.rng).toBe(0);
      expect(v.seed).toBe(0);
    }
  });
});

describe("bots", () => {
  it("finish a game at every player count, with and without a host storyteller", () => {
    for (let n = 5; n <= 12; n++) {
      const auto = playOut(Array(n).fill(5), 500 + n);
      expect(auto.state.phase).toBe("ended");
      const hosted = playOut(Array(n + 1).fill(4), 900 + n, { storyteller: "host", stSeat: 0 });
      expect(hosted.state.phase).toBe("ended");
      expect(hosted.state.stSeat).toBe(0);
    }
  }, 120_000);

  it("deduction blames a lone contradicted claimant", () => {
    let s = rigged(["eoduksini", "spy", "chief", "totem", "lamplighter", "teacher", "shaman"]);
    s = toDay(s);
    // two players claim the same role
    s = act(s, { type: "CLAIM", seat: 0, role: "lamplighter", stmts: [] });
    s = act(s, { type: "CLAIM", seat: 4, role: "lamplighter", stmts: [] });
    const b = deduce(villageView(s, 2), 2, { eps: 0.1, selfGood: true });
    expect(b.evil[0] + b.evil[4]).toBeGreaterThan(0.6);
  });

  it("sound cues fire for executions and votes", () => {
    let s = rigged(["eoduksini", "spy", "chief", "totem", "lamplighter"]);
    s = toNominate(s);
    const before = s;
    s = vote(s, 2, 1, [0, 2, 3, 4]);
    s = endDay(s);
    const cues = villageSoundCues(villageView(before, 3), villageView(s, 3));
    expect(cues).toContain("execute");
    expect(cues).toContain("block");
  });
});

describe("neighbours", () => {
  it("skips dead players", () => {
    const s = startGame(7, 2);
    s.players[1].alive = false;
    expect(aliveNeighbours(s, 0)).toEqual([6, 2]);
  });
});
