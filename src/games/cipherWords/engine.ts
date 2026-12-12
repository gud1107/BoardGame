import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { normalizeClue, relatedness, THEMES, WORD_POOL } from "./words";

/**
 * 암호 단어 작전 (Cipher Words) — original 4-10p team word-association game.
 * Rules: boardGameRule/암호단어작전/암호단어작전.md.
 *
 * Two teams, ☀️ 해 (even seats) and 🌙 달 (odd seats). 25 words on a 5×5 board;
 * each team's 🕵️ 암호관 (cluegiver) secretly sees which words are whose:
 * the starting team's agents 9, the other team's 8, one 🗝️ 열쇠 (key, `vault` in code), one
 * 💣 폭탄 (bomb) and 6 👤 시민 (citizens).
 *
 * Turn: the cluegiver gives one word + a number (1–9); teammates vote on a word
 * (a strict majority of the team's guessers reveals it) up to number + 1
 * times, or vote to stop.
 *  - own agent → keep going · 🗝️ vault → counts as one of yours, keep going
 *  - citizen → turn ends · enemy agent → it is theirs now, turn ends
 *  - 💣 bomb → turn ends and two enemy agents are revealed for them.
 * A team wins as soon as it has no agents left to find (the vault covers one).
 *
 * Pure + deterministic for lockstep and the secure server: randomness comes
 * from `state.rng`. `cipherView` hides unrevealed identities from everyone
 * but the two cluegivers.
 */

export type Seat = number;
export type Team = 0 | 1;
export type Kind = "sun" | "moon" | "vault" | "bomb" | "civ" | "hidden";

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 10;
export const BOARD = 25;
export const COLS = 5;
export const CLUE_SECONDS = [60, 90, 120] as const;
export const GUESS_SECONDS = [45, 60, 90] as const;
export const MAX_NUMBER = 9;
export const MAX_TURNS = 40;
/** 💣 hands the other team this many agents */
export const BOMB_GIFT = 2;

export const TEAM_KIND: readonly ["sun", "moon"] = ["sun", "moon"];
export const TEAM_NAME = ["해 팀", "달 팀"] as const;
export const TEAM_ICON = ["☀️", "🌙"] as const;
export const teamOf = (seat: Seat): Team => (seat % 2) as Team;

export interface GameOptions {
  clueSeconds: (typeof CLUE_SECONDS)[number];
  guessSeconds: (typeof GUESS_SECONDS)[number];
  /** cluegiver seat per team (picked by the room; validated here) */
  masters?: number[];
}
export const DEFAULT_OPTIONS: GameOptions = { clueSeconds: 90, guessSeconds: 60 };

export interface Card {
  word: string;
  kind: Kind;
  revealed: boolean;
  /** team whose vote opened it (-1 = handed over by a 💣) */
  by: number;
}

export interface ClueRecord {
  team: Team;
  seat: Seat;
  word: string;
  number: number;
  turn: number;
  /** cards opened under this clue, in order */
  reveals: number[];
  auto: boolean;
}

export type FxEvent =
  | { seq: number; type: "clue"; team: Team }
  | { seq: number; type: "reveal"; team: Team; card: number; gifted: number[] }
  | { seq: number; type: "stop"; team: Team; timeout: boolean };

export type Phase = "clue" | "guess" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for, -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  masters: [Seat, Seat];
  starter: Team;
  /** agents each team must find (starter 9, other 8) */
  agents: [number, number];
  team: Team;
  turn: number;
  phase: Phase;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  cards: Card[];
  /** the clue being played (also the last entry of `clues`) */
  clue: ClueRecord | null;
  clues: ClueRecord[];
  guessesLeft: number;
  /** per seat: card index, -1 = stop, null = no vote */
  votes: (number | null)[];
  idleStreak: number[];
  last: FxEvent | null;
  tally: StatTally;
  outcome: { winner: Team; reason: "agents" | "turns" } | null;
}

export type EngineAction =
  | { type: "CLUE"; seat: Seat; stage: number; word: string; number: number }
  | { type: "VOTE"; seat: Seat; stage: number; target: number | null }
  | { type: "TIMEOUT"; stage: number };

// ───────────────────────── teams ─────────────────────────

export const seatsOf = (s: Pick<GameState, "seatCount">, team: Team): Seat[] => Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => teamOf(i) === team);
export const isMaster = (s: Pick<GameState, "masters">, seat: Seat) => s.masters[0] === seat || s.masters[1] === seat;
export const guessersOf = (s: Pick<GameState, "seatCount" | "masters">, team: Team): Seat[] => seatsOf(s, team).filter((i) => !isMaster(s, i));
/** votes needed to open a card or stop: a strict majority of the team's guessers */
export const votesNeeded = (s: Pick<GameState, "seatCount" | "masters">, team: Team) => Math.floor(guessersOf(s, team).length / 2) + 1;

export function validMasters(seatCount: number, raw: unknown): [Seat, Seat] {
  const m = Array.isArray(raw) ? raw : [];
  const pick = (team: Team): Seat => {
    const v = m[team];
    return Number.isInteger(v) && v >= 0 && v < seatCount && teamOf(v) === team ? v : team;
  };
  return [pick(0), pick(1)];
}

/** Agents still to find (public: revealed identities only). */
export function remaining(s: Pick<GameState, "agents" | "cards">, team: Team): number {
  const own = TEAM_KIND[team];
  const found = s.cards.filter((c) => c.revealed && c.kind === own).length;
  const vault = s.cards.some((c) => c.revealed && c.kind === "vault" && c.by === team) ? 1 : 0;
  return Math.max(0, s.agents[team] - found - vault);
}

/** Is this card good for `team` (its agent or the vault)? */
export const goodFor = (kind: Kind, team: Team) => kind === TEAM_KIND[team] || kind === "vault";

// ───────────────────────── clues ─────────────────────────

/** Why a clue can't be given right now (null = fine). */
export function clueProblem(s: Pick<GameState, "cards">, raw: string): string | null {
  const c = normalizeClue(raw ?? "");
  if (!c) return "힌트 단어를 입력하세요";
  if (!/^[가-힣a-z]+$/.test(c)) return "한 단어(한글·영문)만 쓸 수 있어요";
  if (c.length > 10) return "10글자까지 쓸 수 있어요";
  for (const card of s.cards) {
    if (card.revealed) continue;
    const w = card.word;
    if (c === w) return `판에 있는 단어 '${w}'는 힌트로 못 써요`;
    if ((w.length >= 2 && c.includes(w)) || w.includes(c)) return `판의 '${w}'와 글자가 겹쳐요`;
  }
  return null;
}

export interface ClueOption {
  word: string;
  /** own cards the guessers should open before anything else */
  safe: number;
  /** own cards that relate at all */
  related: number;
  /** other cards that relate at all (risk for the bonus guess) */
  risky: number;
  bombRisk: boolean;
  theme: boolean;
  targets: number[];
}

let CANDIDATES: { word: string; theme: boolean }[] | null = null;
function candidates() {
  if (!CANDIDATES) {
    const themeNames = new Set(THEMES.map((t) => t.name));
    CANDIDATES = [...THEMES.map((t) => ({ word: t.name, theme: true })), ...WORD_POOL.filter((w) => !themeNames.has(w)).map((w) => ({ word: w, theme: false }))];
  }
  return CANDIDATES;
}

/**
 * Every legal clue scored from `team`'s cluegiver's point of view (needs the
 * real identities). `safe` = own cards that rank strictly above every other
 * related card, i.e. what a guesser reading the clue like the bots would open
 * first.
 */
export function clueOptions(s: Pick<GameState, "cards">, team: Team): ClueOption[] {
  const open = s.cards.map((c, i) => ({ c, i })).filter((x) => !x.c.revealed);
  const out: ClueOption[] = [];
  for (const cand of candidates()) {
    if (clueProblem(s, cand.word)) continue;
    let maxBad = 0;
    let bombScore = 0;
    let risky = 0;
    const good: { i: number; sc: number }[] = [];
    for (const { c, i } of open) {
      const sc = relatedness(cand.word, c.word);
      if (sc <= 0) continue;
      if (goodFor(c.kind, team)) good.push({ i, sc });
      else {
        risky++;
        maxBad = Math.max(maxBad, sc);
        if (c.kind === "bomb") bombScore = sc;
      }
    }
    if (!good.length) continue;
    good.sort((a, b) => b.sc - a.sc);
    const safeCards = good.filter((g) => g.sc > maxBad);
    out.push({
      word: cand.word,
      safe: safeCards.length,
      related: good.length,
      risky,
      bombRisk: bombScore > 0 && bombScore >= (good[Math.min(good.length, Math.max(1, safeCards.length)) - 1]?.sc ?? 0),
      theme: cand.theme,
      targets: (safeCards.length ? safeCards : good).map((g) => g.i),
    });
  }
  return out;
}

const optionValue = (o: ClueOption) => o.safe * 100 - (o.bombRisk ? 60 : 0) - o.risky * 3 + (o.theme ? 2 : 0) + (o.safe === 0 ? o.related : 0);

/** The clue a careful cluegiver gives (also the timeout clue). Deterministic. */
export function bestClue(s: Pick<GameState, "cards">, team: Team): { word: string; number: number } {
  const opts = clueOptions(s, team);
  let best: ClueOption | null = null;
  for (const o of opts) if (!best || optionValue(o) > optionValue(best)) best = o;
  if (!best) return { word: fallbackClue(s), number: 1 };
  return { word: best.word, number: Math.max(1, Math.min(MAX_NUMBER, best.safe || 1)) };
}

/** A legal word when no theme fits (late game with odd words left). */
function fallbackClue(s: Pick<GameState, "cards">): string {
  for (const t of THEMES) if (!clueProblem(s, t.name)) return t.name;
  for (const w of WORD_POOL) if (!clueProblem(s, w)) return w;
  return "암호";
}

// ───────────────────────── rng ─────────────────────────

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    cards: s.cards.map((c) => ({ ...c })),
    clue: s.clue ? { ...s.clue, reveals: [...s.clue.reveals] } : null,
    clues: s.clues.map((c) => ({ ...c, reveals: [...c.reveals] })),
    votes: [...s.votes],
    idleStreak: [...s.idleStreak],
    masters: [...s.masters] as [Seat, Seat],
    agents: [...s.agents] as [number, number],
  };
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    clueSeconds: CLUE_SECONDS.includes(options.clueSeconds as GameOptions["clueSeconds"]) ? (options.clueSeconds as GameOptions["clueSeconds"]) : DEFAULT_OPTIONS.clueSeconds,
    guessSeconds: GUESS_SECONDS.includes(options.guessSeconds as GameOptions["guessSeconds"]) ? (options.guessSeconds as GameOptions["guessSeconds"]) : DEFAULT_OPTIONS.guessSeconds,
  };
  const masters = validMasters(n, options.masters);
  opts.masters = [...masters];
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    masters,
    starter: 0,
    agents: [8, 8],
    team: 0,
    turn: 1,
    phase: "clue",
    stage: 1,
    rng: (seed ^ 0x5c1fe3a7) | 0,
    cards: [],
    clue: null,
    clues: [],
    guessesLeft: 0,
    votes: Array(n).fill(null),
    idleStreak: Array(n).fill(0),
    last: null,
    tally: {},
    outcome: null,
  };
  s.starter = nextRandom(s) < 0.5 ? 0 : 1;
  s.team = s.starter;
  s.agents = s.starter === 0 ? [9, 8] : [8, 9];
  s.cards = dealWords(s).map((word) => ({ word, kind: "civ", revealed: false, by: -1 }));
  const kinds: Kind[] = [...Array(s.agents[0]).fill("sun"), ...Array(s.agents[1]).fill("moon"), "vault", "bomb"];
  while (kinds.length < BOARD) kinds.push("civ");
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  s.cards.forEach((c, i) => (c.kind = kinds[i]));
  return s;
}

/** Words drawn per theme while dealing, so a board has clues that link 2–3 words. */
export const WORDS_PER_THEME = 3;

/**
 * 25 distinct words: themes in random order give up to `WORDS_PER_THEME`
 * members each (a few fully random words mixed in), then shuffled. A word
 * that only differs by containing another board word (눈 · 눈사람) is skipped
 * so the clue rule never blocks half the board.
 */
function dealWords(s: GameState): string[] {
  const words: string[] = [];
  const clash = (w: string) => words.some((x) => x.includes(w) || w.includes(x));
  const themes = THEMES.map((_, i) => i);
  while (words.length < BOARD && themes.length) {
    const t = THEMES[themes.splice(Math.floor(nextRandom(s) * themes.length), 1)[0]];
    const members = t.words.filter((w) => !clash(w));
    for (let k = 0; k < WORDS_PER_THEME && members.length && words.length < BOARD; k++) {
      words.push(members.splice(Math.floor(nextRandom(s) * members.length), 1)[0]);
      if (nextRandom(s) < 0.15 && words.length < BOARD) {
        const extra = WORD_POOL.filter((w) => !clash(w));
        if (extra.length) words.push(extra[Math.floor(nextRandom(s) * extra.length)]);
      }
      for (let j = members.length - 1; j >= 0; j--) if (clash(members[j])) members.splice(j, 1);
    }
  }
  for (let i = words.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [words[i], words[j]] = [words[j], words[i]];
  }
  return words;
}

// ───────────────────────── rules ─────────────────────────

/** Seats that can act right now (the cluegiver, or the active guessers). */
export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "clue") return [s.masters[s.team]];
  if (s.phase === "guess") return guessersOf(s, s.team);
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "clue") return s.options.clueSeconds * 1000;
  if (s.phase === "guess") return s.options.guessSeconds * 1000;
  return 0;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount) return false;
  if (a.type === "CLUE") {
    if (s.phase !== "clue" || a.seat !== s.masters[s.team]) return false;
    if (!Number.isInteger(a.number) || a.number < 1 || a.number > MAX_NUMBER) return false;
    return typeof a.word === "string" && clueProblem(s, a.word) === null;
  }
  if (s.phase !== "guess" || teamOf(a.seat) !== s.team || isMaster(s, a.seat)) return false;
  if (a.target === null || a.target === -1) return true;
  return Number.isInteger(a.target) && a.target >= 0 && a.target < BOARD && !s.cards[a.target].revealed;
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    if (s.phase === "clue") {
      const seat = s.masters[s.team];
      s.idleStreak[seat]++;
      const c = bestClue(s, s.team);
      giveClue(s, seat, c.word, c.number, true);
    } else {
      for (const seat of guessersOf(s, s.team)) {
        if (s.votes[seat] === null) s.idleStreak[seat]++;
        else s.idleStreak[seat] = 0;
      }
      s.last = { seq: (s.last?.seq ?? 0) + 1, type: "stop", team: s.team, timeout: true };
      endTurn(s);
    }
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "CLUE") {
    giveClue(s, a.seat, normalizeClue(a.word), a.number, false);
    return s;
  }
  s.votes[a.seat] = a.target;
  settleVotes(s);
  return s;
}

function giveClue(s: GameState, seat: Seat, word: string, number: number, auto: boolean) {
  const rec: ClueRecord = { team: s.team, seat, word, number, turn: s.turn, reveals: [], auto };
  s.clue = rec;
  s.clues.push(rec);
  s.guessesLeft = number + 1;
  s.votes = s.votes.map(() => null);
  s.phase = "guess";
  s.stage++;
  s.last = { seq: (s.last?.seq ?? 0) + 1, type: "clue", team: s.team };
  s.tally = tallyAdd(s.tally, seat, "clues");
}

/** Open a card or stop once a strict majority of the guessers agree. */
function settleVotes(s: GameState) {
  const need = votesNeeded(s, s.team);
  const counts = new Map<number, Seat[]>();
  for (const seat of guessersOf(s, s.team)) {
    const v = s.votes[seat];
    if (v === null) continue;
    counts.set(v, [...(counts.get(v) ?? []), seat]);
  }
  for (const [target, voters] of counts) {
    if (voters.length < need) continue;
    if (target === -1) {
      s.last = { seq: (s.last?.seq ?? 0) + 1, type: "stop", team: s.team, timeout: false };
      endTurn(s);
    } else reveal(s, target, voters);
    return;
  }
}

function syncClue(s: GameState) {
  if (s.clue) s.clues[s.clues.length - 1] = s.clue;
}

function reveal(s: GameState, idx: number, voters: Seat[]) {
  const team = s.team;
  const card = s.cards[idx];
  card.revealed = true;
  card.by = team;
  s.clue = s.clue ? { ...s.clue, reveals: [...s.clue.reveals, idx] } : null;
  syncClue(s);
  s.votes = s.votes.map(() => null);
  s.guessesLeft--;
  const gifted: number[] = [];
  const good = goodFor(card.kind, team);
  for (const v of voters) {
    if (good) s.tally = tallyAdd(s.tally, v, "correct");
    else s.tally = tallyAdd(s.tally, v, "wrong");
    if (card.kind === "vault") s.tally = tallyAdd(s.tally, v, "vaults");
    if (card.kind === "bomb") s.tally = tallyAdd(s.tally, v, "bombs");
  }
  if (good) s.tally = tallyAdd(s.tally, s.masters[team], "clueHits");
  if (card.kind === "bomb") {
    const enemy = (1 - team) as Team;
    const theirs = s.cards.map((c, i) => (!c.revealed && c.kind === TEAM_KIND[enemy] ? i : -1)).filter((i) => i >= 0);
    for (let k = 0; k < BOMB_GIFT && theirs.length; k++) {
      const pick = theirs.splice(Math.floor(nextRandom(s) * theirs.length), 1)[0];
      s.cards[pick].revealed = true;
      s.cards[pick].by = -1;
      gifted.push(pick);
    }
  }
  s.last = { seq: (s.last?.seq ?? 0) + 1, type: "reveal", team, card: idx, gifted };
  // a team with nothing left wins at once (the guessing team first)
  for (const t of [team, (1 - team) as Team]) {
    if (remaining(s, t) === 0) {
      finish(s, t, "agents");
      return;
    }
  }
  if (!good || s.guessesLeft <= 0) {
    endTurn(s);
    return;
  }
  s.stage++;
}

function endTurn(s: GameState) {
  if (s.clue) {
    const own = s.clue.reveals.filter((i) => goodFor(s.cards[i].kind, s.clue!.team)).length;
    s.tally = tallyMax(s.tally, s.clue.seat, "maxClueHit", own);
  }
  s.votes = s.votes.map(() => null);
  s.clue = null;
  s.guessesLeft = 0;
  if (s.turn >= MAX_TURNS) {
    const r0 = remaining(s, 0);
    const r1 = remaining(s, 1);
    // fewer left wins; a tie goes to the team that did not start
    finish(s, r0 < r1 ? 0 : r1 < r0 ? 1 : ((1 - s.starter) as Team), "turns");
    return;
  }
  s.team = (1 - s.team) as Team;
  s.turn++;
  s.phase = "clue";
  s.stage++;
}

function finish(s: GameState, winner: Team, reason: "agents" | "turns") {
  if (s.clue) {
    const own = s.clue.reveals.filter((i) => goodFor(s.cards[i].kind, s.clue!.team)).length;
    s.tally = tallyMax(s.tally, s.clue.seat, "maxClueHit", own);
  }
  s.phase = "ended";
  s.stage++;
  s.votes = s.votes.map(() => null);
  s.outcome = { winner, reason };
  for (let seat = 0; seat < s.seatCount; seat++) {
    const won = teamOf(seat) === winner;
    if (isMaster(s, seat)) {
      s.tally = tallyAdd(s.tally, seat, "masterGames");
      if (won) s.tally = tallyAdd(s.tally, seat, "masterWins");
    }
    if (won) s.tally = tallyAdd(s.tally, seat, "gamesWon");
    if (won && remaining(s, (1 - winner) as Team) >= 5) s.tally = tallyAdd(s.tally, seat, "bigWins");
  }
}

export interface Ranking {
  seat: Seat;
  score: number;
  rank: number;
}

/** Winning team rank 1, the other rank 2 (score = agents found). */
export function computeRankings(s: GameState): Ranking[] {
  const winner = s.outcome?.winner ?? (remaining(s, 0) <= remaining(s, 1) ? 0 : 1);
  return Array.from({ length: s.seatCount }, (_, seat) => ({
    seat,
    score: s.agents[teamOf(seat)] - remaining(s, teamOf(seat)),
    rank: teamOf(seat) === winner ? 1 : 2,
  }));
}

export function winnerSeats(s: GameState): Seat[] {
  return computeRankings(s)
    .filter((r) => r.rank === 1)
    .map((r) => r.seat);
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: no seed/rng (they would rebuild the key), and the
 * identities of unrevealed cards only for the two cluegivers. Everything is
 * shown once the game ends.
 */
export function cipherView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const sees = s.phase === "ended" || (me >= 0 && isMaster(s, me));
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    cards: sees ? s.cards : s.cards.map((c) => (c.revealed ? c : { ...c, kind: "hidden" })),
  };
}
