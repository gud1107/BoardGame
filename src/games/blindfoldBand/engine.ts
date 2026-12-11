import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 눈 가린 악단 (Blindfold Band) — original 2-5p cooperative card game.
 * Rules: boardGameRule/눈가린악단/눈가린악단.md.
 *
 * Everyone holds score cards facing OUT: you see every teammate's hand but
 * never your own. Five parts (🎻 현악 · 🎺 금관 · 🪈 목관 · 🎹 건반 · 🥁 타악)
 * each have to be played 1→5 in order on the shared stage. On your turn you
 * either 🎵 play a card from your hand (wrong = 삑사리), 🗑 put one away
 * (+1 🎫 cue), or spend a 🎫 cue to point out every card of one part or one
 * number in a teammate's hand. Three 삑사리 (four in rehearsal) stop the
 * concert; when the deck runs out everyone gets one last turn. Score = cards
 * on stage (max 25) — the whole band wins together when it reaches the goal.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness
 * comes from `state.rng`. `bandView` hides the deck, the rng and the
 * viewer's own cards (their cue marks stay — those are public).
 */

export type Seat = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const TURN_SECONDS = [30, 45, 60] as const;
export const MAX_SCORE = 25;

export type Part = "strings" | "brass" | "wind" | "keys" | "drums";
export const PART_IDS: readonly Part[] = ["strings", "brass", "wind", "keys", "drums"];
/** Emoji + name + shape so no part is told apart by color alone (Okabe-Ito colors). */
export const PARTS: Record<Part, { emoji: string; name: string; shape: string; color: string }> = {
  strings: { emoji: "🎻", name: "현악", shape: "●", color: "#E69F00" },
  brass: { emoji: "🎺", name: "금관", shape: "▲", color: "#F0E442" },
  wind: { emoji: "🪈", name: "목관", shape: "■", color: "#56B4E9" },
  keys: { emoji: "🎹", name: "건반", shape: "◆", color: "#CC79A7" },
  drums: { emoji: "🥁", name: "타악", shape: "★", color: "#009E73" },
};
export const NUMS = [1, 2, 3, 4, 5] as const;
/** Copies per number in each part: three 1s, two each of 2-4, one 5. */
export const COPIES: Record<number, number> = { 1: 3, 2: 2, 3: 2, 4: 2, 5: 1 };

export type Mode = "rehearsal" | "concert";
export const MODES: Record<Mode, { label: string; maxMistakes: number; goal: number; hint: string }> = {
  rehearsal: { label: "🎵 리허설", maxMistakes: 4, goal: 15, hint: "삑사리 4번까지 · 15점이면 성공" },
  concert: { label: "🎼 정식 공연", maxMistakes: 3, goal: 18, hint: "삑사리 3번까지 · 18점이면 성공" },
};
export const MAX_CUES = 8;

export interface GameOptions {
  mode: Mode;
  turnSeconds: (typeof TURN_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { mode: "rehearsal", turnSeconds: 45 };

/** `part`/`num` are null for a card the viewer can't see (their own hand in a view). */
export interface Card {
  id: number;
  part: Part | null;
  num: number | null;
}

/** A hand slot: the card plus what its holder has been told (public). */
export interface Slot {
  card: Card;
  /** parts still possible after the cues so far */
  parts: Part[];
  /** numbers still possible after the cues so far */
  nums: number[];
  /** touched by a cue at least once */
  cued: boolean;
}

export type Clue = { kind: "part"; part: Part } | { kind: "num"; num: number };

export type Move =
  | { kind: "play"; seat: Seat; card: Card; ok: boolean; finished: boolean; turn: number; timeout: boolean }
  | { kind: "discard"; seat: Seat; card: Card; turn: number; timeout: boolean }
  | { kind: "cue"; seat: Seat; target: Seat; clue: Clue; touched: number[]; turn: number; timeout: boolean };

export type Phase = "play" | "ended";
export type EndReason = "perfect" | "deck" | "mistakes";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (bandView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** bumps every turn (the timer restarts); actions carry it */
  stage: number;
  /** turns taken so far */
  turn: number;
  current: Seat;
  /** 0 in every view */
  rng: number;
  /** draw pile (empty in every view) */
  deck: Card[];
  deckLeft: number;
  hands: Slot[][];
  /** highest number on stage per part (0 = none yet) */
  played: Record<Part, number>;
  discards: Card[];
  cues: number;
  mistakes: number;
  /** turns left after the deck ran out (null = deck not empty yet) */
  finalTurns: number | null;
  last: Move | null;
  /** recent moves, newest last (capped) */
  log: Move[];
  idleStreak: number[];
  tally: StatTally;
  outcome: { score: number; won: boolean; reason: EndReason } | null;
}

export type EngineAction =
  | { type: "PLAY"; seat: Seat; stage: number; index: number }
  | { type: "DISCARD"; seat: Seat; stage: number; index: number }
  | { type: "CUE"; seat: Seat; stage: number; target: Seat; clue: Clue }
  | { type: "TIMEOUT"; stage: number };

const LOG_CAP = 40;

// ───────────────────────── helpers ─────────────────────────

export const handSize = (seatCount: number) => (seatCount <= 3 ? 5 : 4);
export const maxMistakes = (s: Pick<GameState, "options">) => MODES[s.options.mode].maxMistakes;
export const goalOf = (s: Pick<GameState, "options">) => MODES[s.options.mode].goal;
export const scoreOf = (s: Pick<GameState, "played">) => PART_IDS.reduce((a, p) => a + s.played[p], 0);
export const isPlayable = (s: Pick<GameState, "played">, c: Card) => c.part !== null && c.num !== null && s.played[c.part] + 1 === c.num;
export const cardLabel = (c: Card) => (c.part && c.num ? `${PARTS[c.part].emoji}${c.num}` : "🎴");
export const clueLabel = (c: Clue) => (c.kind === "part" ? `${PARTS[c.part].emoji} ${PARTS[c.part].name}` : `${c.num}번`);
export const clueTouches = (c: Clue, card: Card) => (c.kind === "part" ? card.part === c.part : card.num === c.num);
export const totalCopies = (num: number) => COPIES[num] ?? 0;

/** Copies of (part, num) already gone for good (discarded or misplayed). */
export function lostCopies(s: Pick<GameState, "discards">, part: Part, num: number): number {
  return s.discards.filter((c) => c.part === part && c.num === num).length;
}

/** Highest number a part can still reach (a lower number with every copy discarded caps it). */
export function reachable(s: Pick<GameState, "discards" | "played">, part: Part): number {
  for (let n = s.played[part] + 1; n <= 5; n++) if (lostCopies(s, part, n) >= totalCopies(n)) return n - 1;
  return 5;
}

/** Best score still possible. */
export function maxPossible(s: Pick<GameState, "discards" | "played">): number {
  return PART_IDS.reduce((a, p) => a + reachable(s, p), 0);
}

/** A card that can never be played (already on stage, or its part is capped below it). */
export function isDead(s: Pick<GameState, "discards" | "played">, c: Card): boolean {
  if (!c.part || !c.num) return false;
  return c.num <= s.played[c.part] || c.num > reachable(s, c.part);
}

/** The last living copy of a card the band still needs. */
export function isCritical(s: Pick<GameState, "discards" | "played">, c: Card): boolean {
  if (!c.part || !c.num || isDead(s, c)) return false;
  return totalCopies(c.num) - lostCopies(s, c.part, c.num) === 1;
}

/** "Chop": the slot a player would put away first — their oldest card no cue has touched. */
export function chopIndex(hand: Slot[]): number {
  for (let i = 0; i < hand.length; i++) if (!hand[i].cued) return i;
  return -1;
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    deck: [...s.deck],
    hands: s.hands.map((h) => h.map((x) => ({ ...x, parts: [...x.parts], nums: [...x.nums] }))),
    played: { ...s.played },
    discards: [...s.discards],
    log: [...s.log],
    idleStreak: [...s.idleStreak],
  };
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    mode: options.mode === "concert" ? "concert" : "rehearsal",
    turnSeconds: TURN_SECONDS.includes(options.turnSeconds as GameOptions["turnSeconds"]) ? (options.turnSeconds as GameOptions["turnSeconds"]) : DEFAULT_OPTIONS.turnSeconds,
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    phase: "play",
    stage: 0,
    turn: 0,
    current: 0,
    rng: (seed ^ 0x5b17ba2d) | 0,
    deck: [],
    deckLeft: 0,
    hands: Array.from({ length: n }, () => []),
    played: { strings: 0, brass: 0, wind: 0, keys: 0, drums: 0 },
    discards: [],
    cues: MAX_CUES,
    mistakes: 0,
    finalTurns: null,
    last: null,
    log: [],
    idleStreak: Array(n).fill(0),
    tally: {},
    outcome: null,
  };
  const cards: Card[] = [];
  let id = 0;
  for (const part of PART_IDS) for (const num of NUMS) for (let k = 0; k < COPIES[num]; k++) cards.push({ id: id++, part, num });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  s.deck = cards;
  for (let k = 0; k < handSize(n); k++) for (let seat = 0; seat < n; seat++) draw(s, seat);
  s.deckLeft = s.deck.length;
  // seat 0 opens; a random first player would only add a "who starts" screen
  return s;
}

function freshSlot(card: Card): Slot {
  return { card, parts: [...PART_IDS], nums: [...NUMS], cued: false };
}

/** Newest card goes to the END of the hand (index 0 = oldest). */
function draw(s: GameState, seat: Seat) {
  const card = s.deck.shift();
  if (!card) return;
  s.hands[seat].push(freshSlot(card));
  s.deckLeft = s.deck.length;
  if (s.deck.length === 0 && s.finalTurns === null) s.finalTurns = s.seatCount + 1;
}

// ───────────────────────── rules ─────────────────────────

/** Seats the current stage still waits for. */
export function pendingSeats(s: GameState): Seat[] {
  return s.phase === "play" ? [s.current] : [];
}

export function stageDurationMs(s: GameState): number {
  return s.phase === "play" ? s.options.turnSeconds * 1000 : 0;
}

export function canDiscard(s: Pick<GameState, "cues">): boolean {
  return s.cues < MAX_CUES;
}

/** Clues that would touch at least one card in `target`'s hand (an empty cue is not allowed). */
export function legalClues(s: GameState, target: Seat): Clue[] {
  const hand = s.hands[target] ?? [];
  const out: Clue[] = [];
  for (const part of PART_IDS) if (hand.some((x) => x.card.part === part)) out.push({ kind: "part", part });
  for (const num of NUMS) if (hand.some((x) => x.card.num === num)) out.push({ kind: "num", num });
  return out;
}

function validClue(c: unknown): c is Clue {
  if (!c || typeof c !== "object") return false;
  const x = c as Record<string, unknown>;
  if (x.kind === "part") return PART_IDS.includes(x.part as Part);
  if (x.kind === "num") return NUMS.includes(x.num as (typeof NUMS)[number]);
  return false;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase !== "play" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (a.seat !== s.current) return false;
  const hand = s.hands[a.seat];
  if (a.type === "PLAY") return Number.isInteger(a.index) && a.index >= 0 && a.index < hand.length;
  if (a.type === "DISCARD") return canDiscard(s) && Number.isInteger(a.index) && a.index >= 0 && a.index < hand.length;
  if (a.type === "CUE") {
    if (s.cues <= 0 || !Number.isInteger(a.target) || a.target === a.seat || a.target < 0 || a.target >= s.seatCount || !validClue(a.clue)) return false;
    // the full state knows every card; in a view the target's cards are visible to the giver anyway
    return s.hands[a.target].some((x) => clueTouches(a.clue, x.card));
  }
  return false;
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    const seat = s.current;
    s.idleStreak[seat]++;
    // a silent seat makes the safest move: put away its oldest uncued card, or (cues full) point out the next player's newest card's number
    if (canDiscard(s)) {
      const hand = s.hands[seat];
      const chop = chopIndex(hand);
      doDiscard(s, seat, chop >= 0 ? chop : 0, true);
    } else {
      const target = (seat + 1) % s.seatCount;
      const newest = s.hands[target][s.hands[target].length - 1];
      if (newest?.card.num) doCue(s, seat, target, { kind: "num", num: newest.card.num }, true);
      else doDiscard(s, seat, 0, true);
    }
    endTurn(s);
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "PLAY") doPlay(s, a.seat, a.index);
  else if (a.type === "DISCARD") doDiscard(s, a.seat, a.index, false);
  else doCue(s, a.seat, a.target, a.clue, false);
  endTurn(s);
  return s;
}

function pushMove(s: GameState, m: Move) {
  s.last = m;
  s.log = [...s.log, m].slice(-LOG_CAP);
}

function doPlay(s: GameState, seat: Seat, index: number) {
  const [slot] = s.hands[seat].splice(index, 1);
  const card = slot.card;
  const ok = isPlayable(s, card);
  let finished = false;
  if (ok && card.part) {
    s.played[card.part] = card.num!;
    s.tally = tallyAdd(s.tally, seat, "plays");
    if (slot.cued && slot.parts.length === 1 && slot.nums.length === 1) s.tally = tallyAdd(s.tally, seat, "surePlays");
    if (!slot.cued) s.tally = tallyAdd(s.tally, seat, "blindPlays");
    if (card.num === 5) {
      finished = true;
      s.tally = tallyAdd(s.tally, seat, "fives");
      // 🎉 a finished part earns the band a cue back (applause)
      if (s.cues < MAX_CUES) s.cues++;
    }
  } else {
    s.mistakes++;
    s.discards.push(card);
    s.tally = tallyAdd(s.tally, seat, "misplays");
  }
  pushMove(s, { kind: "play", seat, card, ok, finished, turn: s.turn, timeout: false });
  draw(s, seat);
}

function doDiscard(s: GameState, seat: Seat, index: number, timeout: boolean) {
  const [slot] = s.hands[seat].splice(index, 1);
  s.discards.push(slot.card);
  s.cues = Math.min(MAX_CUES, s.cues + 1);
  s.tally = tallyAdd(s.tally, seat, "discards");
  pushMove(s, { kind: "discard", seat, card: slot.card, turn: s.turn, timeout });
  draw(s, seat);
}

function doCue(s: GameState, seat: Seat, target: Seat, clue: Clue, timeout: boolean) {
  const touched: number[] = [];
  for (const slot of s.hands[target]) {
    const hit = clueTouches(clue, slot.card);
    if (clue.kind === "part") slot.parts = hit ? [clue.part] : slot.parts.filter((p) => p !== clue.part);
    else slot.nums = hit ? [clue.num] : slot.nums.filter((n) => n !== clue.num);
    if (hit) {
      slot.cued = true;
      touched.push(slot.card.id);
    }
  }
  s.cues--;
  s.tally = tallyAdd(s.tally, seat, "cues");
  s.tally = tallyMax(s.tally, seat, "maxTouched", touched.length);
  pushMove(s, { kind: "cue", seat, target, clue, touched, turn: s.turn, timeout });
}

function endTurn(s: GameState) {
  s.turn++;
  const score = scoreOf(s);
  if (score >= MAX_SCORE) return finish(s, "perfect");
  if (s.mistakes >= maxMistakes(s)) return finish(s, "mistakes");
  if (s.finalTurns !== null) {
    // the draw that emptied the deck set seatCount + 1, so after this turn everyone (that player too) has one more turn
    s.finalTurns--;
    if (s.finalTurns <= 0) return finish(s, "deck");
  }
  s.current = (s.current + 1) % s.seatCount;
  s.stage++;
}

function finish(s: GameState, reason: EndReason) {
  s.phase = "ended";
  s.stage++;
  const score = scoreOf(s);
  const won = score >= goalOf(s);
  s.outcome = { score, won, reason };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyMax(s.tally, seat, "maxScore", score);
    if (won) s.tally = tallyAdd(s.tally, seat, "wins");
  }
}

export interface Ranking {
  seat: Seat;
  rank: number;
}

/** Cooperative: everyone shares the result — rank 1 when the band reached the goal, 2 otherwise. */
export function computeRankings(s: Pick<GameState, "seatCount" | "outcome">): Ranking[] {
  const won = s.outcome?.won === true;
  return Array.from({ length: s.seatCount }, (_, seat) => ({ seat, rank: won ? 1 : 2 }));
}

export function winnerSeats(s: Pick<GameState, "seatCount" | "outcome">): Seat[] {
  return s.outcome?.won ? Array.from({ length: s.seatCount }, (_, i) => i) : [];
}

/** Audience reaction for a score (rulebook §5). */
export function ratingOf(score: number): { emoji: string; text: string } {
  if (score >= 25) return { emoji: "🌟", text: "전설의 무대 — 기립 박수가 멈추지 않아요" };
  if (score >= 22) return { emoji: "👏", text: "앙코르! 관객이 자리에서 일어났어요" };
  if (score >= 18) return { emoji: "🎉", text: "훌륭한 공연 — 박수갈채" };
  if (score >= 14) return { emoji: "🙂", text: "무난한 공연 — 따뜻한 박수" };
  if (score >= 9) return { emoji: "😅", text: "몇 군데 삐걱 — 예의 바른 박수" };
  if (score >= 4) return { emoji: "😬", text: "관객이 하나둘 자리를 떠요" };
  return { emoji: "🦗", text: "귀뚜라미 소리만…" };
}

// ───────────────────────── knowledge ─────────────────────────

export interface Possibility {
  part: Part;
  num: number;
  /** copies of this card the viewer can't account for */
  weight: number;
}

/**
 * What a slot in `seat`'s hand could be, from `seat`'s point of view: every
 * (part, num) its cue marks allow, weighted by the copies not visible to that
 * seat (stage, discards and the other hands it can see). Uses only public
 * information plus the cards in `v` that `seat` can see, so it works on
 * `seat`'s own view.
 */
export function possibilities(v: GameState, seat: Seat, index: number): Possibility[] {
  const slot = v.hands[seat]?.[index];
  return slot ? slotPossibilities(slot, seenBy(v, seat)) : [];
}

/** Copies of each card `seat` can see outside its own hand (key `${part}${num}`). */
export function seenBy(v: GameState, seat: Seat): Map<string, number> {
  const seen = new Map<string, number>();
  const see = (c: Card) => {
    if (!c.part || !c.num) return;
    const k = `${c.part}${c.num}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  };
  for (const part of PART_IDS) for (let n = 1; n <= v.played[part]; n++) see({ id: -1, part, num: n });
  v.discards.forEach(see);
  v.hands.forEach((h, other) => {
    if (other !== seat) h.forEach((x) => see(x.card));
  });
  return seen;
}

export function slotPossibilities(slot: Pick<Slot, "parts" | "nums">, seen: Map<string, number>): Possibility[] {
  const out: Possibility[] = [];
  for (const part of slot.parts)
    for (const num of slot.nums) {
      const weight = totalCopies(num) - (seen.get(`${part}${num}`) ?? 0);
      if (weight > 0) out.push({ part, num, weight });
    }
  if (out.length === 0) for (const part of slot.parts) for (const num of slot.nums) out.push({ part, num, weight: 1 }); // inconsistent view — fall back to the marks
  return out;
}

export interface Odds {
  play: number;
  dead: number;
  critical: number;
}

/** Chance (from `seat`'s own knowledge) that the slot is playable right now / dead / the last copy. */
export function slotOdds(v: GameState, seat: Seat, index: number): Odds {
  return oddsOf(v, possibilities(v, seat, index));
}

export function oddsOf(v: Pick<GameState, "played" | "discards">, poss: Possibility[]): Odds {
  const total = poss.reduce((a, p) => a + p.weight, 0) || 1;
  let play = 0,
    dead = 0,
    critical = 0;
  for (const p of poss) {
    const c: Card = { id: -1, part: p.part, num: p.num };
    if (isPlayable(v, c)) play += p.weight;
    if (isDead(v, c)) dead += p.weight;
    if (isCritical(v, c)) critical += p.weight;
  }
  return { play: play / total, dead: dead / total, critical: critical / total };
}

// ───────────────────────── views ─────────────────────────

const HIDDEN = (id: number): Card => ({ id, part: null, num: null });

/**
 * What `seat` may see: no seed/rng/deck (they would replay every draw), and
 * its own cards face down — only their cue marks (public) remain.
 */
export function bandView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    deck: [],
    hands: s.hands.map((h, i) => (i === me ? h.map((x) => ({ ...x, card: HIDDEN(x.card.id) })) : h)),
  };
}
