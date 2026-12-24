import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 호랑이 고개 (Tiger Pass) — original 4-player 2:2 team climbing card game.
 * Rules (source of truth): boardGameRule/호랑이고개/호랑이고개.md.
 *
 * Partners sit opposite (seats 0+2 = ☀️ 해 팀, 1+3 = 🌙 달 팀). 56 cards:
 * four seasons × 2..A, plus four mountain spirits — 🧭 나침반 (1, leads the
 * first trick, may make a wish), 🪢 밧줄 (hands the lead to the partner),
 * 🦊 여우 (wild card, −25) and 🐯 호랑이 (highest single, +25, its trick goes
 * to an opponent). Play climbs: follow with the same shape, one step higher,
 * or pass; 💣 산사태 bombs beat anything, even out of turn. Empty your hand
 * first; partners finishing 1-2 score a 200-point 쌍봉 등정.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness
 * comes from `state.rng`. `tigerView` hides the rng and every card the viewer
 * may not see.
 */

export type Seat = number;

export const PLAYERS = 4;
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 14;
export const FIRST_DEAL = 8;
export const DECK_SIZE = 56;

/** Special card ids (normal cards are 0..51 = suit × 13 + rank − 2). */
export const COMPASS = 52;
export const ROPE = 53;
export const FOX = 54;
export const TIGER = 55;

export const SMALL_CALL_POINTS = 100;
export const GRAND_CALL_POINTS = 200;
export const DOUBLE_WIN_POINTS = 200;
export const MAX_ROUNDS = 40;

export const TARGETS = [300, 500, 1000] as const;
export const TURN_SECONDS = [20, 30, 45] as const;
export const GRAND_SECONDS = 20;
export const EXCHANGE_SECONDS = 45;
export const GIFT_SECONDS = 15;
export const ROUND_END_SECONDS = 12;

export interface GameOptions {
  target: (typeof TARGETS)[number];
  turnSeconds: (typeof TURN_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { target: 500, turnSeconds: 30 };

export const SUITS = [
  { key: "spring", emoji: "🌸", name: "봄", color: "#f9a8d4" },
  { key: "summer", emoji: "🌿", name: "여름", color: "#86efac" },
  { key: "autumn", emoji: "🍁", name: "가을", color: "#fdba74" },
  { key: "winter", emoji: "❄️", name: "겨울", color: "#93c5fd" },
] as const;

export const SPECIALS: Record<number, { emoji: string; name: string; short: string; help: string }> = {
  [COMPASS]: { emoji: "🧭", name: "나침반", short: "1", help: "숫자 1. 이 카드를 가진 사람이 첫 트릭을 엽니다. 낼 때 소원 숫자를 지목할 수 있어요." },
  [ROPE]: { emoji: "🪢", name: "밧줄", short: "줄", help: "내가 선을 잡았을 때만, 혼자 냅니다. 선이 바로 짝꿍에게 넘어가요. 0점." },
  [FOX]: { emoji: "🦊", name: "여우", short: "여우", help: "만능 카드 — 조합 속에서 아무 숫자나 대신해요(산사태 제외). 한 장으로 내면 직전 카드보다 ½ 높아요. −25점." },
  [TIGER]: { emoji: "🐯", name: "호랑이", short: "범", help: "가장 센 한 장(산사태만 이겨요). +25점이지만, 이 카드로 딴 트릭은 상대 한 명에게 줘야 해요." },
};

export const TEAM_INFO = [
  { emoji: "☀️", name: "해 팀", color: "#fbbf24" },
  { emoji: "🌙", name: "달 팀", color: "#a5b4fc" },
] as const;

// ───────────────────────── cards ─────────────────────────

export const isNatural = (id: number) => id >= 0 && id < 52;
export const isSpecial = (id: number) => id >= 52 && id < DECK_SIZE;
/** 2..14 for normal cards, 1 = 🧭, 0 = 🪢, 15 = 🐯, −1 = 🦊 (it has no fixed rank). */
export function rankOf(id: number): number {
  if (isNatural(id)) return 2 + (id % 13);
  if (id === COMPASS) return 1;
  if (id === ROPE) return 0;
  if (id === TIGER) return 15;
  return -1;
}
export const suitOf = (id: number) => (isNatural(id) ? Math.floor(id / 13) : -1);
export const cardId = (suit: number, rank: number) => suit * 13 + (rank - 2);

export function cardPoints(id: number): number {
  if (id === TIGER) return 25;
  if (id === FOX) return -25;
  if (!isNatural(id)) return 0;
  const r = rankOf(id);
  return r === 5 ? 5 : r === 10 || r === 13 ? 10 : 0;
}
export const pointsOf = (ids: readonly number[]) => ids.reduce((sum, id) => sum + cardPoints(id), 0);

export function rankLabel(r: number): string {
  if (r === 11) return "J";
  if (r === 12) return "Q";
  if (r === 13) return "K";
  if (r === 14) return "A";
  if (r === 15) return "🐯";
  if (!Number.isInteger(r)) return `${Math.floor(r)}½`;
  return String(r);
}

export function cardLabel(id: number): string {
  if (isSpecial(id)) return `${SPECIALS[id].emoji}${SPECIALS[id].name}`;
  return `${SUITS[suitOf(id)].emoji}${rankLabel(rankOf(id))}`;
}

/** Sort key: 🪢 0, 🧭 1, 2..A by rank then season, 🦊, 🐯. */
function sortKey(id: number): number {
  if (id === ROPE) return 0;
  if (id === COMPASS) return 1;
  if (id === FOX) return 900;
  if (id === TIGER) return 950;
  return rankOf(id) * 10 + suitOf(id);
}
export function sortHand(ids: readonly number[]): number[] {
  return [...ids].sort((a, b) => sortKey(a) - sortKey(b));
}

export const teamOf = (seat: Seat) => seat % 2;
export const partnerOf = (seat: Seat) => (seat + 2) % 4;
export const nextSeat = (seat: Seat) => (seat + 1) % 4;
export const prevSeat = (seat: Seat) => (seat + 3) % 4;
export const teamSeats = (team: number) => [team, team + 2];

// ───────────────────────── combinations ─────────────────────────

export type ComboType = "single" | "pair" | "triple" | "fullhouse" | "straight" | "stairs" | "bomb4" | "bombSF" | "rope";

export interface Combo {
  type: ComboType;
  /** Compare key: single rank (🦊 single = previous + ½, 🐯 15), triple rank in a full house, top rank of runs, bomb rank. */
  rank: number;
  /** number of cards */
  len: number;
  cards: number[];
}

export const COMBO_LABEL: Record<ComboType, string> = {
  single: "한 장",
  pair: "페어",
  triple: "트리플",
  fullhouse: "풀하우스",
  straight: "스트레이트",
  stairs: "계단",
  bomb4: "산사태(포카드)",
  bombSF: "산사태(스트레이트 플러시)",
  rope: "밧줄",
};

export const isBomb = (c: Pick<Combo, "type">) => c.type === "bomb4" || c.type === "bombSF";

export function comboText(c: Combo): string {
  switch (c.type) {
    case "single":
      if (c.cards[0] === TIGER) return "🐯 호랑이";
      if (c.cards[0] === FOX) return `🦊 여우 (${rankLabel(c.rank)})`;
      if (c.cards[0] === COMPASS) return "🧭 나침반 (1)";
      return `한 장 ${rankLabel(c.rank)}`;
    case "pair":
      return `페어 ${rankLabel(c.rank)}`;
    case "triple":
      return `트리플 ${rankLabel(c.rank)}`;
    case "fullhouse":
      return `풀하우스 ${rankLabel(c.rank)}`;
    case "straight":
      return `스트레이트 ${c.len}장 (~${rankLabel(c.rank)})`;
    case "stairs":
      return `계단 ${c.len / 2}쌍 (~${rankLabel(c.rank)})`;
    case "bomb4":
      return `💣 산사태 포카드 ${rankLabel(c.rank)}`;
    case "bombSF":
      return `💣 산사태 스트레이트 플러시 ${c.len}장 (~${rankLabel(c.rank)})`;
    case "rope":
      return "🪢 밧줄";
  }
}

/** Every way the selected cards can be read as one combination (🦊 single uses `top` for its value). */
export function interpretations(ids: readonly number[], top: Combo | null): Combo[] {
  const n = ids.length;
  if (n === 0 || new Set(ids).size !== n || ids.some((id) => !Number.isInteger(id) || id < 0 || id >= DECK_SIZE)) return [];
  const cards = [...ids];
  if (n === 1) {
    const id = ids[0];
    if (id === ROPE) return [{ type: "rope", rank: 0, len: 1, cards }];
    if (id === TIGER) return [{ type: "single", rank: 15, len: 1, cards }];
    if (id === FOX) {
      const base = top && top.type === "single" ? top.rank : 1;
      if (base >= 15) return [];
      return [{ type: "single", rank: base + 0.5, len: 1, cards }];
    }
    return [{ type: "single", rank: rankOf(id), len: 1, cards }];
  }
  if (ids.includes(ROPE) || ids.includes(TIGER)) return [];
  const fox = ids.includes(FOX);
  const compass = ids.includes(COMPASS);
  const nat = ids.filter(isNatural);
  const counts = new Map<number, number>();
  for (const id of nat) counts.set(rankOf(id), (counts.get(rankOf(id)) ?? 0) + 1);
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const out: Combo[] = [];

  // 💣 bombs — no 🦊, no 🧭. A four of a kind / straight flush is always a bomb.
  if (!fox && !compass) {
    if (n === 4 && counts.size === 1) return [{ type: "bomb4", rank: ranks[0], len: 4, cards }];
    if (n >= 5 && counts.size === n && new Set(nat.map(suitOf)).size === 1 && ranks[n - 1] - ranks[0] === n - 1) {
      return [{ type: "bombSF", rank: ranks[n - 1], len: n, cards }];
    }
  }

  // runs (🧭 only ever sits in a straight as 1)
  if (n >= 5) out.push(...straightReadings(ranks, counts, fox, compass, n, cards));
  if (compass) return out;

  if (n <= 3) {
    if (counts.size === 1) out.push({ type: n === 2 ? "pair" : "triple", rank: ranks[0], len: n, cards });
    return out;
  }
  if (n === 5) {
    const c = ranks.map((r) => counts.get(r)!);
    if (!fox && ranks.length === 2) {
      if (c[0] === 3 && c[1] === 2) out.push({ type: "fullhouse", rank: ranks[0], len: 5, cards });
      if (c[0] === 2 && c[1] === 3) out.push({ type: "fullhouse", rank: ranks[1], len: 5, cards });
    }
    if (fox && ranks.length === 2) {
      if (c[0] === 2 && c[1] === 2) {
        out.push({ type: "fullhouse", rank: ranks[0], len: 5, cards });
        out.push({ type: "fullhouse", rank: ranks[1], len: 5, cards });
      }
      if (c[0] === 3 && c[1] === 1) out.push({ type: "fullhouse", rank: ranks[0], len: 5, cards });
      if (c[0] === 1 && c[1] === 3) out.push({ type: "fullhouse", rank: ranks[1], len: 5, cards });
    }
  }
  if (n >= 4 && n % 2 === 0) {
    const k = n / 2;
    const span = ranks.length > 0 ? ranks[ranks.length - 1] - ranks[0] + 1 : 0;
    if (ranks.length === k && span === k) {
      const singles = ranks.filter((r) => counts.get(r) === 1).length;
      const overs = ranks.some((r) => counts.get(r)! > 2);
      if (!overs && ((fox && singles === 1) || (!fox && singles === 0))) out.push({ type: "stairs", rank: ranks[ranks.length - 1], len: n, cards });
    }
  }
  return out;
}

function straightReadings(natRanks: number[], counts: Map<number, number>, fox: boolean, compass: boolean, n: number, cards: number[]): Combo[] {
  if ([...counts.values()].some((c) => c > 1)) return [];
  const rs = compass ? [1, ...natRanks] : natRanks;
  const distinct = rs.length;
  if (distinct + (fox ? 1 : 0) !== n || distinct === 0) return [];
  const lo = rs[0];
  const hi = rs[distinct - 1];
  const span = hi - lo + 1;
  if (!fox) return span === n ? [{ type: "straight", rank: hi, len: n, cards }] : [];
  if (span === n) return [{ type: "straight", rank: hi, len: n, cards }]; // 🦊 fills the gap
  if (span !== n - 1) return [];
  const out: Combo[] = [];
  if (hi < 14) out.push({ type: "straight", rank: hi + 1, len: n, cards }); // 🦊 on top
  if (lo - 1 >= 2) out.push({ type: "straight", rank: hi, len: n, cards }); // 🦊 below (never as 1)
  return out;
}

/** Does `c` beat the combination on the table (`null` = I'm leading)? */
export function beats(c: Combo, top: Combo | null): boolean {
  if (c.type === "rope") return top === null;
  if (!top) return true;
  const cb = isBomb(c);
  const tb = isBomb(top);
  if (cb && !tb) return true;
  if (!cb && tb) return false;
  if (cb && tb) {
    if (c.type !== top.type) return c.type === "bombSF";
    if (c.type === "bombSF" && c.len !== top.len) return c.len > top.len;
    return c.rank > top.rank;
  }
  if (c.type !== top.type || c.len !== top.len) return false;
  return c.rank > top.rank;
}

/** The strongest legal reading of the selected cards against `top`, or null. */
export function bestCombo(ids: readonly number[], top: Combo | null): Combo | null {
  let best: Combo | null = null;
  for (const c of interpretations(ids, top)) {
    if (!beats(c, top)) continue;
    if (!best || (isBomb(c) && !isBomb(best)) || c.rank > best.rank) best = c;
  }
  return best;
}

export const hasNaturalRank = (ids: readonly number[], r: number) => ids.some((id) => isNatural(id) && rankOf(id) === r);

/**
 * Every distinct legal play from `hand` against `top` (rank-level: one card set
 * per shape). Normal cards are always used before the 🦊, so a play that needs
 * a rank I hold contains the real card.
 */
export function allPlays(hand: readonly number[], top: Combo | null): Combo[] {
  const byRank: number[][] = Array.from({ length: 15 }, () => []);
  for (const id of sortHand(hand)) if (isNatural(id)) byRank[rankOf(id)].push(id);
  const fox = hand.includes(FOX);
  const compass = hand.includes(COMPASS);
  const res: Combo[] = [];
  const seen = new Set<string>();
  const add = (ids: number[]) => {
    const key = [...ids].sort((a, b) => a - b).join(",");
    if (seen.has(key)) return;
    seen.add(key);
    const c = bestCombo(ids, top);
    if (c) res.push(c);
  };
  // singles
  if (!top || top.type === "single") {
    for (let r = 2; r <= 14; r++) if (byRank[r].length) add([byRank[r][0]]);
    if (compass) add([COMPASS]);
    if (fox) add([FOX]);
    if (hand.includes(TIGER)) add([TIGER]);
  }
  if (!top && hand.includes(ROPE)) add([ROPE]);

  // pairs / triples
  if (!top || top.type === "pair" || top.type === "triple") {
    for (let r = 2; r <= 14; r++) {
      const b = byRank[r];
      if (!top || top.type === "pair") {
        if (b.length >= 2) add([b[0], b[1]]);
        else if (b.length === 1 && fox) add([b[0], FOX]);
      }
      if (!top || top.type === "triple") {
        if (b.length >= 3) add([b[0], b[1], b[2]]);
        else if (b.length === 2 && fox) add([b[0], b[1], FOX]);
      }
    }
  }

  // full houses
  if (!top || top.type === "fullhouse") {
    for (let t = 2; t <= 14; t++) {
      const bt = byRank[t];
      const tripleNat = bt.length >= 3 ? bt.slice(0, 3) : null;
      const tripleFox = bt.length === 2 && fox ? [bt[0], bt[1], FOX] : null;
      for (const tri of [tripleNat, tripleFox]) {
        if (!tri) continue;
        const foxUsed = tri.includes(FOX);
        for (let p = 2; p <= 14; p++) {
          if (p === t) continue;
          const bp = byRank[p];
          if (bp.length >= 2) add([...tri, bp[0], bp[1]]);
          else if (bp.length === 1 && fox && !foxUsed) add([...tri, bp[0], FOX]);
        }
      }
    }
  }

  // straights
  if (!top || top.type === "straight") {
    for (let hi = 5; hi <= 14; hi++) {
      for (let len = 5; hi - len + 1 >= 1; len++) {
        if (top && len !== top.len) continue;
        const ids: number[] = [];
        let missing = 0;
        let ok = true;
        for (let r = hi - len + 1; r <= hi; r++) {
          if (r === 1) {
            if (compass) ids.push(COMPASS);
            else ok = false;
          } else if (byRank[r].length) ids.push(byRank[r][0]);
          else missing++;
        }
        if (!ok || missing > (fox ? 1 : 0)) {
          if (missing > 1) break;
          continue;
        }
        if (missing === 1) ids.push(FOX);
        add(ids);
      }
    }
  }

  // stairs (consecutive pairs)
  if (!top || top.type === "stairs") {
    for (let hi = 3; hi <= 14; hi++) {
      for (let k = 2; hi - k + 1 >= 2; k++) {
        if (top && k * 2 !== top.len) continue;
        const ids: number[] = [];
        let missing = 0;
        for (let r = hi - k + 1; r <= hi; r++) {
          const b = byRank[r];
          ids.push(...b.slice(0, 2));
          missing += Math.max(0, 2 - b.length);
        }
        if (missing > (fox ? 1 : 0)) {
          if (missing > 1) break;
          continue;
        }
        if (missing === 1) ids.push(FOX);
        add(ids);
      }
    }
  }

  // 💣 bombs (always allowed as a shape)
  for (let r = 2; r <= 14; r++) if (byRank[r].length === 4) add([...byRank[r]]);
  for (let suit = 0; suit < 4; suit++) {
    const has = (r: number) => hand.includes(cardId(suit, r));
    for (let hi = 6; hi <= 14; hi++) {
      for (let len = 5; hi - len + 1 >= 2; len++) {
        let ok = true;
        for (let r = hi - len + 1; r <= hi; r++) if (!has(r)) ok = false;
        if (!ok) break;
        add(Array.from({ length: len }, (_, i) => cardId(suit, hi - len + 1 + i)));
      }
    }
  }
  return res;
}

export const bombsIn = (hand: readonly number[], top: Combo | null) => allPlays(hand, top).filter(isBomb);

// ───────────────────────── state ─────────────────────────

export type Phase = "grand" | "exchange" | "play" | "gift" | "roundEnd" | "ended";
export type Call = "none" | "small" | "grand";

export interface TablePlay {
  seat: Seat;
  combo: Combo;
}

export type LogKind =
  | "round"
  | "grand"
  | "noGrand"
  | "call"
  | "exchanged"
  | "play"
  | "bomb"
  | "rope"
  | "pass"
  | "trick"
  | "gift"
  | "out"
  | "wish"
  | "wishDone"
  | "double"
  | "roundEnd"
  | "timeout"
  | "gameEnd";

export interface LogEntry {
  kind: LogKind;
  seat: Seat;
  combo?: Combo;
  to?: Seat;
  points?: number;
  /** wish rank, finish place (1..4), round number… */
  n?: number;
  /** seq of the action that produced it */
  seq: number;
}

export interface RoundResult {
  round: number;
  /** finish order, all four seats (the last one appended) — shorter on a 쌍봉 등정 */
  order: Seat[];
  doubleTeam: number | null;
  cardPoints: [number, number];
  callPoints: [number, number];
  total: [number, number];
  calls: Call[];
  /** cards the last player still held (they go to the other team) */
  lastHand: number[];
}

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for, −1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** timer key: bumps on every turn / phase change; turn actions carry it */
  stage: number;
  /** bumps on every applied action */
  seq: number;
  /** 0 in every view */
  rng: number;
  round: number;
  /** cards in hand; in a view other players' cards are −1 (count kept) */
  hands: number[][];
  /** the last 6 cards during the 📣 big-call phase (hidden from everyone in a view) */
  pendingDeal: number[][];
  grandDecided: boolean[];
  calls: Call[];
  /** submitted pass cards [to next, to partner, to previous]; others are null in a view */
  exchange: (number[] | null)[];
  exchangeDone: boolean[];
  /** cards received [from previous, from partner, from next]; own only in a view */
  received: (number[] | null)[];
  turn: Seat;
  /** plays in the current trick, oldest first */
  table: TablePlay[];
  top: Combo | null;
  topSeat: Seat;
  passes: number;
  passed: boolean[];
  /** active 🧭 wish rank (2..14) or null */
  wish: number | null;
  wishBy: Seat;
  out: Seat[];
  /** captured trick cards (public: everybody saw them played) */
  won: number[][];
  playedAny: boolean[];
  /** 🐯 trick waiting to be handed to an opponent */
  gift: { seat: Seat; cards: number[]; thenEnd: boolean } | null;
  scores: [number, number];
  history: RoundResult[];
  roundResult: RoundResult | null;
  /** events of the latest action (sounds + spotlight) */
  events: LogEntry[];
  /** newest first, capped */
  log: LogEntry[];
  idleStreak: number[];
  tally: StatTally;
  outcome: { winnerTeam: number; reason: "target" | "rounds" } | null;
}

export type EngineAction =
  | { type: "GRAND"; seat: Seat; call: boolean }
  | { type: "EXCHANGE"; seat: Seat; cards: number[] }
  | { type: "CALL"; seat: Seat }
  | { type: "PLAY"; seat: Seat; stage: number; cards: number[]; wish?: number | null }
  | { type: "PASS"; seat: Seat; stage: number }
  | { type: "GIFT"; seat: Seat; stage: number; to: Seat }
  | { type: "TIMEOUT"; stage: number };

const LOG_CAP = 80;

function clone(s: GameState): GameState {
  return {
    ...s,
    hands: s.hands.map((h) => [...h]),
    pendingDeal: s.pendingDeal.map((h) => [...h]),
    grandDecided: [...s.grandDecided],
    calls: [...s.calls],
    exchange: s.exchange.map((e) => (e ? [...e] : null)),
    exchangeDone: [...s.exchangeDone],
    received: s.received.map((e) => (e ? [...e] : null)),
    table: [...s.table],
    passed: [...s.passed],
    out: [...s.out],
    won: s.won.map((w) => [...w]),
    playedAny: [...s.playedAny],
    gift: s.gift ? { ...s.gift, cards: [...s.gift.cards] } : null,
    scores: [...s.scores] as [number, number],
    history: [...s.history],
    events: [],
    log: [...s.log],
    idleStreak: [...s.idleStreak],
  };
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function emit(s: GameState, e: Omit<LogEntry, "seq">) {
  const entry = { ...e, seq: s.seq } as LogEntry;
  s.events.push(entry);
  s.log = [entry, ...s.log].slice(0, LOG_CAP);
}

// ───────────────────────── setup ─────────────────────────

export function startGame(_playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const opts: GameOptions = {
    target: TARGETS.includes(options.target as GameOptions["target"]) ? (options.target as GameOptions["target"]) : DEFAULT_OPTIONS.target,
    turnSeconds: TURN_SECONDS.includes(options.turnSeconds as GameOptions["turnSeconds"]) ? (options.turnSeconds as GameOptions["turnSeconds"]) : DEFAULT_OPTIONS.turnSeconds,
  };
  const four = <T,>(f: () => T) => Array.from({ length: PLAYERS }, f);
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: PLAYERS,
    options: opts,
    phase: "grand",
    stage: 0,
    seq: 0,
    rng: seed | 0,
    round: 0,
    hands: four(() => []),
    pendingDeal: four(() => []),
    grandDecided: four(() => false),
    calls: four(() => "none" as Call),
    exchange: four(() => null),
    exchangeDone: four(() => false),
    received: four(() => null),
    turn: 0,
    table: [],
    top: null,
    topSeat: -1,
    passes: 0,
    passed: four(() => false),
    wish: null,
    wishBy: -1,
    out: [],
    won: four(() => []),
    playedAny: four(() => false),
    gift: null,
    scores: [0, 0],
    history: [],
    roundResult: null,
    events: [],
    log: [],
    idleStreak: four(() => 0),
    tally: {},
    outcome: null,
  };
  dealRound(s);
  return s;
}

function dealRound(s: GameState) {
  s.round++;
  const deck = Array.from({ length: DECK_SIZE }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  for (let seat = 0; seat < PLAYERS; seat++) {
    const mine = deck.slice(seat * HAND_SIZE, (seat + 1) * HAND_SIZE);
    s.hands[seat] = sortHand(mine.slice(0, FIRST_DEAL));
    s.pendingDeal[seat] = mine.slice(FIRST_DEAL);
  }
  s.phase = "grand";
  s.grandDecided = [false, false, false, false];
  s.calls = ["none", "none", "none", "none"];
  s.exchange = [null, null, null, null];
  s.exchangeDone = [false, false, false, false];
  s.received = [null, null, null, null];
  s.table = [];
  s.top = null;
  s.topSeat = -1;
  s.passes = 0;
  s.passed = [false, false, false, false];
  s.wish = null;
  s.wishBy = -1;
  s.out = [];
  s.won = [[], [], [], []];
  s.playedAny = [false, false, false, false];
  s.gift = null;
  s.roundResult = null;
  s.stage++;
  emit(s, { kind: "round", seat: -1, n: s.round });
}

// ───────────────────────── flow ─────────────────────────

export function pendingSeats(s: GameState): Seat[] {
  switch (s.phase) {
    case "grand":
      return [0, 1, 2, 3].filter((seat) => !s.grandDecided[seat]);
    case "exchange":
      return [0, 1, 2, 3].filter((seat) => !s.exchangeDone[seat]);
    case "play":
      return [s.turn];
    case "gift":
      return s.gift ? [s.gift.seat] : [];
    default:
      return [];
  }
}

export function stageDurationMs(s: GameState): number {
  switch (s.phase) {
    case "grand":
      return GRAND_SECONDS * 1000;
    case "exchange":
      return EXCHANGE_SECONDS * 1000;
    case "play":
      return s.options.turnSeconds * 1000;
    case "gift":
      return GIFT_SECONDS * 1000;
    case "roundEnd":
      return ROUND_END_SECONDS * 1000;
    default:
      return 0;
  }
}

export const isActive = (s: Pick<GameState, "hands">, seat: Seat) => (s.hands[seat]?.length ?? 0) > 0;

export function nextActive(s: Pick<GameState, "hands">, from: Seat): Seat {
  for (let k = 1; k <= PLAYERS; k++) {
    const seat = (from + k) % PLAYERS;
    if (isActive(s, seat)) return seat;
  }
  return from;
}

export const canCallSmall = (s: GameState, seat: Seat) =>
  (s.phase === "exchange" || s.phase === "play") && s.calls[seat] === "none" && !s.playedAny[seat] && (s.hands[seat]?.length ?? 0) === HAND_SIZE;

/** Must `seat` (whose turn it is) play the wished rank? Only non-bomb plays count; bombs stay optional. */
export function wishForces(s: GameState, seat: Seat): boolean {
  if (s.phase !== "play" || s.wish === null || seat !== s.turn) return false;
  const hand = s.hands[seat];
  if (!hasNaturalRank(hand, s.wish)) return false;
  const w = s.wish;
  return allPlays(hand, s.top).some((c) => !isBomb(c) && c.type !== "rope" && hasNaturalRank(c.cards, w));
}

const owns = (hand: readonly number[], ids: readonly number[]) => ids.every((id) => hand.includes(id)) && new Set(ids).size === ids.length;

/** The combination this PLAY would put on the table, or null when illegal. */
export function playCombo(s: GameState, seat: Seat, cards: readonly number[]): Combo | null {
  if (s.phase !== "play" || seat < 0 || seat >= PLAYERS || !isActive(s, seat)) return null;
  if (!owns(s.hands[seat], cards)) return null;
  const c = bestCombo(cards, s.top);
  if (!c) return null;
  if (seat !== s.turn) {
    // 💣 out of turn: only on top of something already on the table
    return isBomb(c) && s.top !== null ? c : null;
  }
  if (c.type === "rope" && s.top !== null) return null;
  if (wishForces(s, seat) && !hasNaturalRank(c.cards, s.wish!)) return null;
  return c;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  switch (a.type) {
    case "GRAND":
      return s.phase === "grand" && isSeat(a.seat) && !s.grandDecided[a.seat];
    case "EXCHANGE":
      return (
        s.phase === "exchange" &&
        isSeat(a.seat) &&
        !s.exchangeDone[a.seat] &&
        Array.isArray(a.cards) &&
        a.cards.length === 3 &&
        owns(s.hands[a.seat], a.cards)
      );
    case "CALL":
      return isSeat(a.seat) && canCallSmall(s, a.seat);
    case "PLAY":
      if (a.stage !== s.stage) return false;
      if (a.wish !== undefined && a.wish !== null && !(Number.isInteger(a.wish) && a.wish >= 2 && a.wish <= 14)) return false;
      return playCombo(s, a.seat, a.cards) !== null;
    case "PASS":
      return s.phase === "play" && a.stage === s.stage && a.seat === s.turn && s.top !== null && !wishForces(s, a.seat);
    case "GIFT":
      return s.phase === "gift" && a.stage === s.stage && !!s.gift && a.seat === s.gift.seat && isSeat(a.to) && teamOf(a.to) !== teamOf(a.seat);
    case "TIMEOUT":
      return a.stage === s.stage && s.phase !== "ended";
  }
}

const isSeat = (v: unknown): v is Seat => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < PLAYERS;

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.seq++;
  switch (a.type) {
    case "GRAND":
      s.idleStreak[a.seat] = 0;
      decideGrand(s, a.seat, a.call);
      break;
    case "EXCHANGE":
      s.idleStreak[a.seat] = 0;
      submitExchange(s, a.seat, a.cards);
      break;
    case "CALL":
      s.idleStreak[a.seat] = 0;
      s.calls[a.seat] = "small";
      s.tally = tallyAdd(s.tally, a.seat, "smallCalls");
      emit(s, { kind: "call", seat: a.seat });
      break;
    case "PLAY":
      s.idleStreak[a.seat] = 0;
      doPlay(s, a.seat, a.cards, a.wish ?? null);
      break;
    case "PASS":
      s.idleStreak[a.seat] = 0;
      doPass(s, a.seat);
      break;
    case "GIFT":
      s.idleStreak[a.seat] = 0;
      doGift(s, a.to);
      break;
    case "TIMEOUT":
      doTimeout(s);
      break;
  }
  return s;
}

function decideGrand(s: GameState, seat: Seat, call: boolean) {
  s.grandDecided[seat] = true;
  if (call) {
    s.calls[seat] = "grand";
    s.tally = tallyAdd(s.tally, seat, "grandCalls");
  }
  emit(s, { kind: call ? "grand" : "noGrand", seat });
  if (s.grandDecided.every(Boolean)) {
    for (let p = 0; p < PLAYERS; p++) {
      s.hands[p] = sortHand([...s.hands[p], ...s.pendingDeal[p]]);
      s.pendingDeal[p] = [];
    }
    s.phase = "exchange";
    s.stage++;
  }
}

function submitExchange(s: GameState, seat: Seat, cards: number[]) {
  s.exchange[seat] = [...cards];
  s.exchangeDone[seat] = true;
  if (!s.exchangeDone.every(Boolean)) return;
  const recv: number[][] = [[], [], [], []];
  for (let p = 0; p < PLAYERS; p++) {
    const [toNext, toPartner, toPrev] = s.exchange[p]!;
    s.hands[p] = s.hands[p].filter((id) => id !== toNext && id !== toPartner && id !== toPrev);
    recv[nextSeat(p)][0] = toNext; // from its previous seat
    recv[partnerOf(p)][1] = toPartner;
    recv[prevSeat(p)][2] = toPrev; // from its next seat
  }
  for (let p = 0; p < PLAYERS; p++) {
    s.hands[p] = sortHand([...s.hands[p], ...recv[p]]);
    s.received[p] = recv[p];
  }
  s.phase = "play";
  s.turn = s.hands.findIndex((h) => h.includes(COMPASS));
  if (s.turn < 0) s.turn = 0;
  s.stage++;
  emit(s, { kind: "exchanged", seat: s.turn });
}

function doPlay(s: GameState, seat: Seat, cards: number[], wish: number | null) {
  const combo = playCombo(s, seat, cards)!;
  s.hands[seat] = s.hands[seat].filter((id) => !cards.includes(id));
  s.playedAny[seat] = true;
  s.stage++;
  const bomb = isBomb(combo);
  if (bomb) {
    s.tally = tallyAdd(s.tally, seat, "bombs");
    emit(s, { kind: "bomb", seat, combo, n: s.top ? 1 : 0 });
  } else {
    emit(s, { kind: combo.type === "rope" ? "rope" : "play", seat, combo });
  }

  // 🧭 wish: fulfilled by any real card of that rank, then (re)made with the 🧭
  if (s.wish !== null && hasNaturalRank(combo.cards, s.wish)) {
    emit(s, { kind: "wishDone", seat, n: s.wish });
    s.wish = null;
    s.wishBy = -1;
  }
  if (combo.cards.includes(COMPASS) && wish !== null) {
    s.wish = wish;
    s.wishBy = seat;
    s.tally = tallyAdd(s.tally, seat, "wishes");
    emit(s, { kind: "wish", seat, n: wish });
  }

  if (combo.type === "rope") {
    // the 🪢 leaves the table at once; the lead jumps to the partner
    s.tally = tallyAdd(s.tally, seat, "ropes");
    s.won[seat].push(ROPE); // 0 points — kept so every played card stays countable
    s.table = [];
    s.top = null;
    s.topSeat = -1;
    s.passes = 0;
    s.passed = [false, false, false, false];
    const wentOut = s.hands[seat].length === 0;
    if (wentOut && finishOut(s, seat)) return;
    const partner = partnerOf(seat);
    s.turn = isActive(s, partner) ? partner : nextActive(s, partner);
    return;
  }

  s.table.push({ seat, combo });
  s.top = combo;
  s.topSeat = seat;
  s.passes = 0;
  s.passed = [false, false, false, false];
  if (s.hands[seat].length === 0 && finishOut(s, seat)) return;
  s.turn = nextActive(s, seat);
}

/** Records `seat` going out. True when that ended the round (the caller must stop). */
function finishOut(s: GameState, seat: Seat): boolean {
  s.out.push(seat);
  emit(s, { kind: "out", seat, n: s.out.length });
  if (s.out.length === 1) s.tally = tallyAdd(s.tally, seat, "firstOut");
  if (s.out.length === 2 && teamOf(s.out[0]) === teamOf(s.out[1])) {
    // 쌍봉 등정: the round stops at once, card points don't count
    s.table = [];
    s.top = null;
    endRound(s, teamOf(seat));
    return true;
  }
  if (s.out.length === 3) {
    // only one player left: the current trick goes to its winner, then the round ends
    if (s.table.length > 0) {
      const done = collectTrick(s, true);
      if (!done) return true; // waiting for the 🐯 gift
    }
    endRound(s, null);
    return true;
  }
  return false;
}

function doPass(s: GameState, seat: Seat) {
  s.passes++;
  s.passed[seat] = true;
  s.stage++;
  emit(s, { kind: "pass", seat });
  afterPass(s, seat);
}

function afterPass(s: GameState, seat: Seat) {
  const active = [0, 1, 2, 3].filter((p) => isActive(s, p)).length;
  const needed = isActive(s, s.topSeat) ? active - 1 : active;
  if (s.passes >= needed) {
    collectTrick(s, false);
    return;
  }
  s.turn = nextActive(s, seat);
}

/**
 * The trick goes to the last player who beat it. A 🐯 trick waits for the
 * winner to pick an opponent (gift phase). Returns false while waiting.
 */
function collectTrick(s: GameState, thenEnd: boolean): boolean {
  const winner = s.topSeat;
  const cards = s.table.flatMap((p) => p.combo.cards);
  const tigerTop = s.top?.type === "single" && s.top.cards[0] === TIGER;
  s.table = [];
  s.top = null;
  s.topSeat = -1;
  s.passes = 0;
  s.passed = [false, false, false, false];
  if (tigerTop) {
    s.phase = "gift";
    s.gift = { seat: winner, cards, thenEnd };
    s.tally = tallyAdd(s.tally, winner, "tigerTricks");
    s.stage++;
    return false;
  }
  s.won[winner].push(...cards);
  emit(s, { kind: "trick", seat: winner, points: pointsOf(cards) });
  if (!thenEnd) s.turn = isActive(s, winner) ? winner : nextActive(s, winner);
  return true;
}

function doGift(s: GameState, to: Seat) {
  const g = s.gift!;
  s.won[to].push(...g.cards);
  emit(s, { kind: "gift", seat: g.seat, to, points: pointsOf(g.cards) });
  s.gift = null;
  s.stage++;
  if (g.thenEnd) {
    endRound(s, null);
    return;
  }
  s.phase = "play";
  s.turn = isActive(s, g.seat) ? g.seat : nextActive(s, g.seat);
}

function endRound(s: GameState, doubleTeam: number | null) {
  const order = [...s.out];
  const cardPts: [number, number] = [0, 0];
  let lastHand: number[] = [];
  if (doubleTeam === null) {
    const last = [0, 1, 2, 3].find((p) => !order.includes(p))!;
    order.push(last);
    lastHand = [...s.hands[last]];
    // the last player's tricks go to the first finisher, their hand to the other team
    s.won[order[0]].push(...s.won[last]);
    s.won[last] = [];
    for (let p = 0; p < PLAYERS; p++) cardPts[teamOf(p)] += pointsOf(s.won[p]);
    cardPts[1 - teamOf(last)] += pointsOf(lastHand);
  } else {
    cardPts[doubleTeam] = DOUBLE_WIN_POINTS;
    emit(s, { kind: "double", seat: s.out[0], n: doubleTeam });
    for (const p of teamSeats(doubleTeam)) s.tally = tallyAdd(s.tally, p, "doubles");
  }
  const callPts: [number, number] = [0, 0];
  for (let p = 0; p < PLAYERS; p++) {
    const c = s.calls[p];
    if (c === "none") continue;
    const value = c === "grand" ? GRAND_CALL_POINTS : SMALL_CALL_POINTS;
    const made = order[0] === p;
    callPts[teamOf(p)] += made ? value : -value;
    if (made) s.tally = tallyAdd(s.tally, p, c === "grand" ? "grandWins" : "smallWins");
  }
  const total: [number, number] = [cardPts[0] + callPts[0], cardPts[1] + callPts[1]];
  s.scores = [s.scores[0] + total[0], s.scores[1] + total[1]];
  const result: RoundResult = { round: s.round, order, doubleTeam, cardPoints: cardPts, callPoints: callPts, total, calls: [...s.calls], lastHand };
  s.roundResult = result;
  s.history = [...s.history, result];
  for (let p = 0; p < PLAYERS; p++) {
    s.tally = tallyAdd(s.tally, p, "rounds");
    s.tally = tallyAdd(s.tally, p, "cardPoints", Math.max(0, pointsOf(s.won[p])));
    s.tally = tallyMax(s.tally, p, "maxRoundTeam", total[teamOf(p)]);
  }
  s.table = [];
  s.top = null;
  s.topSeat = -1;
  s.gift = null;
  s.phase = "roundEnd";
  s.stage++;
  emit(s, { kind: "roundEnd", seat: -1, n: s.round });
}

function nextRoundOrEnd(s: GameState) {
  const [a, b] = s.scores;
  const reached = Math.max(a, b) >= s.options.target && a !== b;
  if (reached || s.round >= MAX_ROUNDS) {
    s.phase = "ended";
    const winnerTeam = a === b ? 0 : a > b ? 0 : 1;
    s.outcome = { winnerTeam, reason: reached ? "target" : "rounds" };
    for (const p of teamSeats(winnerTeam)) s.tally = tallyAdd(s.tally, p, "wins");
    s.stage++;
    emit(s, { kind: "gameEnd", seat: -1, n: winnerTeam });
    return;
  }
  dealRound(s);
}

// ───────────────────────── timeouts / auto moves ─────────────────────────

/** Three lowest ordinary cards: [to next, to partner, to previous]. Used on a timeout. */
export function autoExchange(hand: readonly number[]): number[] {
  const plain = sortHand(hand).filter((id) => isNatural(id));
  const pool = plain.length >= 3 ? plain : sortHand(hand);
  return [pool[0], pool[2], pool[1]];
}

/** The move a timed-out player makes: the lowest forced/leading single, else pass. */
export function autoPlay(s: GameState, seat: Seat): EngineAction {
  const plays = allPlays(s.hands[seat], s.top).filter((c) => !isBomb(c));
  const forced = wishForces(s, seat);
  const pool = forced ? plays.filter((c) => hasNaturalRank(c.cards, s.wish!)) : plays;
  if (s.top === null || forced) {
    const pick = [...pool].sort((x, y) => x.len - y.len || x.rank - y.rank)[0] ?? allPlays(s.hands[seat], s.top)[0];
    return { type: "PLAY", seat, stage: s.stage, cards: pick.cards, wish: null };
  }
  return { type: "PASS", seat, stage: s.stage };
}

function giftTargetAuto(s: GameState, from: Seat): Seat {
  const a = nextSeat(from);
  const b = prevSeat(from);
  return s.hands[b].length > s.hands[a].length ? b : a;
}

function doTimeout(s: GameState) {
  switch (s.phase) {
    case "grand":
      for (let p = 0; p < PLAYERS; p++) {
        if (s.grandDecided[p]) continue; // declining is the default — not counted as idle
        decideGrand(s, p, false);
      }
      return;
    case "exchange":
      for (let p = 0; p < PLAYERS; p++) {
        if (s.exchangeDone[p]) continue;
        s.idleStreak[p]++;
        emit(s, { kind: "timeout", seat: p });
        submitExchange(s, p, autoExchange(s.hands[p]));
      }
      return;
    case "play": {
      const seat = s.turn;
      s.idleStreak[seat]++;
      emit(s, { kind: "timeout", seat });
      const move = autoPlay(s, seat);
      if (move.type === "PLAY") doPlay(s, seat, move.cards, null);
      else doPass(s, seat);
      return;
    }
    case "gift": {
      const from = s.gift!.seat;
      s.idleStreak[from]++;
      emit(s, { kind: "timeout", seat: from });
      doGift(s, giftTargetAuto(s, from));
      return;
    }
    case "roundEnd":
      nextRoundOrEnd(s);
      return;
  }
}

// ───────────────────────── results ─────────────────────────

export interface Ranking {
  seat: Seat;
  rank: number;
  score: number;
}

/** Team game: both winners rank 1, both losers rank 2. Score = the team's points. */
export function computeRankings(s: Pick<GameState, "scores" | "outcome">): Ranking[] {
  const winner = s.outcome?.winnerTeam ?? (s.scores[0] >= s.scores[1] ? 0 : 1);
  return [0, 1, 2, 3].map((seat) => ({ seat, rank: teamOf(seat) === winner ? 1 : 2, score: s.scores[teamOf(seat)] }));
}

export function winnerSeats(s: GameState): Seat[] {
  return computeRankings(s)
    .filter((r) => r.rank === 1)
    .map((r) => r.seat);
}

/** Card points a team has captured so far this round (public). */
export const teamTrickPoints = (s: Pick<GameState, "won">, team: number) => teamSeats(team).reduce((sum, p) => sum + pointsOf(s.won[p]), 0);

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: own hand, own pass cards, own received cards; other
 * hands only as counts; the big-call phase's last 6 cards hidden from all.
 * Hands are revealed at round end (they are counted) and when the game ends.
 */
export function tigerView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < PLAYERS ? seat : -1;
  if (s.phase === "ended") return { ...s, seed: 0, rng: 0, viewer: me };
  const showHands = s.phase === "roundEnd";
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    hands: s.hands.map((h, p) => (p === me || showHands ? h : h.map(() => -1))),
    pendingDeal: s.pendingDeal.map((h) => h.map(() => -1)),
    exchange: s.exchange.map((e, p) => (p === me ? e : null)),
    received: s.received.map((e, p) => (p === me ? e : null)),
  };
}
