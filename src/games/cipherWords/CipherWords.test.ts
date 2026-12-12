import { describe, expect, it } from "vitest";
import {
  applyAction,
  BOARD,
  bestClue,
  cipherView,
  clueProblem,
  computeRankings,
  guessersOf,
  remaining,
  startGame,
  teamOf,
  votesNeeded,
  type GameState,
  type Kind,
  type Team,
} from "./engine";
import { botHasWork, chooseBotAction, suggestClues } from "./bot";
import { cipherSecure } from "./secure";
import { playOut } from "./selfPlay";
import { clueKnowledge, relatedness, THEMES, WORD_POOL } from "./words";

const count = (s: GameState, k: Kind) => s.cards.filter((c) => c.kind === k).length;
const find = (s: GameState, k: Kind) => s.cards.findIndex((c) => !c.revealed && c.kind === k);
const own = (t: Team): Kind => (t === 0 ? "sun" : "moon");

/** Give a legal clue for the active team, then return the state in the guess phase. */
function clued(s: GameState, number = 2): GameState {
  const c = bestClue(s, s.team);
  const next = applyAction(s, { type: "CLUE", seat: s.masters[s.team], stage: s.stage, word: c.word, number });
  expect(next.phase).toBe("guess");
  return next;
}

/** Every guesser of the active team votes for `target`. */
function allVote(s: GameState, target: number): GameState {
  let x = s;
  for (const g of guessersOf(x, x.team)) {
    if (x.phase !== "guess") break;
    x = applyAction(x, { type: "VOTE", seat: g, stage: x.stage, target });
  }
  return x;
}

describe("암호 단어 작전 engine", () => {
  it("deals 25 distinct words with 9/8 agents, a vault, a bomb and 6 citizens", () => {
    for (let seed = 1; seed < 30; seed++) {
      const s = startGame(4, seed);
      expect(s.cards).toHaveLength(BOARD);
      expect(new Set(s.cards.map((c) => c.word)).size).toBe(BOARD);
      expect(count(s, own(s.starter))).toBe(9);
      expect(count(s, own((1 - s.starter) as Team))).toBe(8);
      expect(count(s, "vault")).toBe(1);
      expect(count(s, "bomb")).toBe(1);
      expect(count(s, "civ")).toBe(6);
      expect(s.team).toBe(s.starter);
      // no word contains another (눈 · 눈사람)
      for (const a of s.cards) for (const b of s.cards) if (a !== b) expect(b.word.includes(a.word)).toBe(false);
    }
  });

  it("teams by seat parity; masters validated per team", () => {
    const s = startGame(6, 3, { masters: [4, 3] });
    expect(s.masters).toEqual([4, 3]);
    expect(startGame(6, 3, { masters: [1, 2] }).masters).toEqual([0, 1]);
    expect(guessersOf(s, 0)).toEqual([0, 2]);
    expect(votesNeeded(s, 0)).toBe(2);
    expect(votesNeeded(startGame(4, 1), 0)).toBe(1);
    expect(votesNeeded(startGame(10, 1), 1)).toBe(3);
  });

  it("view hides identities from guessers and the seed from everyone", () => {
    const s = startGame(4, 7);
    const guesser = cipherView(s, 2);
    expect(guesser.seed).toBe(0);
    expect(guesser.rng).toBe(0);
    expect(guesser.cards.every((c) => c.kind === "hidden")).toBe(true);
    expect(JSON.stringify(guesser)).not.toMatch(/"(sun|moon|vault|bomb|civ)"/);
    const master = cipherView(s, s.masters[1]);
    expect(master.cards.some((c) => c.kind === "bomb")).toBe(true);
  });

  it("clue rules: no board word, no overlap, one word only", () => {
    const s = startGame(4, 11);
    const w = s.cards.find((c) => c.word.length >= 2)!.word;
    expect(clueProblem(s, w)).not.toBeNull();
    expect(clueProblem(s, `${w}나라`)).not.toBeNull();
    expect(clueProblem(s, "두 단어")).toBeNull(); // spaces are squeezed into one word
    expect(clueProblem(s, "abc1")).not.toBeNull();
    expect(clueProblem(s, "")).not.toBeNull();
    const bad = applyAction(s, { type: "CLUE", seat: s.masters[s.team], stage: s.stage, word: w, number: 1 });
    expect(bad).toBe(s);
    const zero = applyAction(s, { type: "CLUE", seat: s.masters[s.team], stage: s.stage, word: bestClue(s, s.team).word, number: 0 });
    expect(zero).toBe(s);
    // only the active master may clue
    const other = applyAction(s, { type: "CLUE", seat: s.masters[1 - s.team], stage: s.stage, word: bestClue(s, s.team).word, number: 1 });
    expect(other).toBe(s);
  });

  it("a strict majority opens a card; own keeps going, citizen ends the turn", () => {
    let s = clued(startGame(6, 5), 3);
    const team = s.team;
    const g = guessersOf(s, team);
    const target = find(s, own(team));
    s = applyAction(s, { type: "VOTE", seat: g[0], stage: s.stage, target });
    expect(s.cards[target].revealed).toBe(false);
    s = applyAction(s, { type: "VOTE", seat: g[1], stage: s.stage, target });
    expect(s.cards[target].revealed).toBe(true);
    expect(s.phase).toBe("guess");
    expect(s.guessesLeft).toBe(3);
    expect(s.votes.every((v) => v === null)).toBe(true);
    s = allVote(s, find(s, "civ"));
    expect(s.phase).toBe("clue");
    expect(s.team).toBe(1 - team);
  });

  it("number + 1 guesses at most, and stop votes end the turn", () => {
    let s = clued(startGame(4, 9), 1);
    const team = s.team;
    s = allVote(s, find(s, own(team)));
    s = allVote(s, find(s, own(team)));
    expect(s.team).toBe(1 - team);
    s = clued(s, 2);
    s = allVote(s, -1);
    expect(s.team).toBe(team);
    expect(s.phase).toBe("clue");
  });

  it("an enemy card counts for the enemy; the bomb hands them two agents", () => {
    let s = clued(startGame(4, 21));
    const team = s.team;
    const enemy = (1 - team) as Team;
    const before = remaining(s, enemy);
    s = allVote(s, find(s, own(enemy)));
    expect(remaining(s, enemy)).toBe(before - 1);
    expect(s.team).toBe(enemy);
    s = clued(s);
    const teamBefore = remaining(s, team);
    s = allVote(s, find(s, "bomb"));
    expect(remaining(s, team)).toBe(teamBefore - 2);
    expect(s.last?.type === "reveal" && s.last.gifted.length).toBe(2);
    expect(s.team).toBe(team);
  });

  it("the vault covers one agent of the team that opens it", () => {
    let s = clued(startGame(4, 33));
    const team = s.team;
    const before = remaining(s, team);
    s = allVote(s, find(s, "vault"));
    expect(remaining(s, team)).toBe(before - 1);
    expect(s.phase).toBe("guess");
  });

  it("a team with nothing left wins; rankings split by team", () => {
    let s = startGame(4, 41);
    const team = s.team;
    let guard = 0;
    while (s.phase !== "ended" && guard++ < 50) {
      if (s.phase === "clue") s = clued(s, 9);
      else s = allVote(s, s.team === team ? find(s, own(team)) : -1);
    }
    expect(s.outcome).toEqual({ winner: team, reason: "agents" });
    const ranks = computeRankings(s);
    for (const r of ranks) expect(r.rank).toBe(teamOf(r.seat) === team ? 1 : 2);
    expect(cipherView(s, 0).cards.some((c) => c.kind === "bomb")).toBe(true);
  });

  it("timeouts: a silent cluegiver gets an automatic clue, a silent team stops", () => {
    let s = startGame(4, 51);
    const m = s.masters[s.team];
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.phase).toBe("guess");
    expect(s.clue?.auto).toBe(true);
    expect(s.idleStreak[m]).toBe(1);
    const team = s.team;
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.team).toBe(1 - team);
    for (const g of guessersOf(s, team)) expect(s.idleStreak[g]).toBe(1);
    expect(applyAction(s, { type: "TIMEOUT", stage: s.stage - 1 })).toBe(s);
  });
});

describe("암호 단어 작전 bots", () => {
  it("bots second human teammates and never lead them", () => {
    let s = clued(startGame(6, 61), 2);
    const [human, bot] = guessersOf(s, s.team);
    const bots = new Set([bot]);
    expect(botHasWork(s, bot, bots)).toBe(false);
    const target = find(s, own(s.team));
    s = applyAction(s, { type: "VOTE", seat: human, stage: s.stage, target });
    expect(botHasWork(s, bot, bots)).toBe(true);
    const a = chooseBotAction(s, bot, 5, Math.random, bots);
    expect(a).toEqual({ type: "VOTE", seat: bot, stage: s.stage, target });
    s = applyAction(s, a!);
    expect(s.cards[target].revealed).toBe(true);
  });

  it("bot guessers never see the key and their clues are legal", () => {
    const s = clued(startGame(4, 71), 2);
    const g = guessersOf(s, s.team)[0];
    const a = chooseBotAction(s, g, 10, () => 0.5);
    expect(a?.type).toBe("VOTE");
    const fresh = startGame(4, 72);
    for (const lv of [1, 5, 10]) {
      const c = chooseBotAction(fresh, fresh.masters[fresh.team], lv, Math.random);
      expect(c?.type).toBe("CLUE");
      expect(applyAction(fresh, c!)).not.toBe(fresh);
    }
  });

  it("💡 suggestions only for the active cluegiver, and their targets are own cards", () => {
    const s = startGame(4, 81);
    const master = cipherView(s, s.masters[s.team]);
    const sug = suggestClues(master);
    expect(sug.length).toBeGreaterThan(0);
    for (const x of sug) for (const t of x.targets) expect(["sun", "moon", "vault"]).toContain(master.cards[t].kind);
    expect(suggestClues(cipherView(s, guessersOf(s, s.team)[0]))).toEqual([]);
  });

  it("all-bot games finish for every table size", () => {
    for (let n = 4; n <= 10; n++) {
      const { state } = playOut(Array(n).fill(6), 900 + n);
      expect(state.phase).toBe("ended");
    }
  });
});

describe("암호 단어 작전 secure + words", () => {
  it("rejects client timeouts and malformed actions", () => {
    const s = startGame(4, 91);
    expect(cipherSecure.clientAction(s, 0, { type: "TIMEOUT", stage: s.stage })).toBeNull();
    expect(cipherSecure.clientAction(s, 0, { type: "VOTE", stage: s.stage, target: 99 })).toBeNull();
    expect(cipherSecure.clientAction(s, 0, { type: "CLUE", stage: s.stage, word: "바다", number: 12 })).toBeNull();
    expect(cipherSecure.clientAction(s, 1, { type: "VOTE", stage: s.stage, target: -1 })).toEqual({ type: "VOTE", seat: 1, stage: s.stage, target: -1 });
  });

  it("association data is clean", () => {
    expect(WORD_POOL.length).toBeGreaterThan(250);
    for (const t of THEMES) {
      expect(t.name).toMatch(/^[가-힣]+$/);
      expect(t.words.length).toBeGreaterThanOrEqual(3);
      for (const w of t.words) expect(w).toMatch(/^[가-힣]+$/);
    }
    expect(clueKnowledge("바다")).toBe("theme");
    expect(clueKnowledge("바닷가")).toBe("theme");
    expect(clueKnowledge("고래")).toBe("word");
    expect(clueKnowledge("양자역학")).toBe("unknown");
    expect(relatedness("바다", "고래")).toBeGreaterThan(relatedness("바다", "사과"));
  });
});
