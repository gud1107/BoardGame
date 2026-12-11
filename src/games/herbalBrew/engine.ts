import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 탕약 달이기 (Herbal Brew) — original 2-8p simultaneous bag-building push-your-luck game.
 * Rules: boardGameRule/탕약달이기/탕약달이기.md.
 *
 * Every day each apprentice draws herbs one at a time from their own pouch into
 * their own pot. Potency (약효) piles up, but ☠️ 독초 and 🌶️ 부자 add 독기
 * (toxicity) and 🌿 감초 takes it away; once 독기 goes over 7 the pot boils over
 * and the day's potency is halved (no prescription, no best-brew bonus).
 * While no herb left in my pouch could boil me over, I draw automatically;
 * after that, everyone still brewing secretly picks 🥄 one more / 🔥 stop at
 * the same time. Potency pays ⭐ fame and 🪙 coins; coins buy better herbs at
 * the market (up to 2 a day), so the pouch grows. Most ⭐ after the last day wins.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness comes
 * from `state.rng`. `brewView` hides the rng, every pouch's draw order and
 * others' pending choices / purchases.
 */

export type Seat = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const CHOOSE_SECONDS = [10, 15, 20] as const;
export const SHOP_SECONDS = 45;
/** The pot boils over when 독기 goes OVER this. */
export const TOX_LIMIT = 7;
export const MAX_BUYS = 2;

export interface GameOptions {
  days: 4 | 6;
  chooseSeconds: (typeof CHOOSE_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { days: 6, chooseSeconds: 15 };

export type HerbKind = "jujube" | "ginger" | "licorice" | "honey" | "angelica" | "reishi" | "ginseng" | "aconite" | "poison";
export interface Herb {
  k: HerbKind;
  /** ☠️ 독초 only: its 독기 (1~3) */
  v?: number;
}

export interface HerbInfo {
  emoji: string;
  name: string;
  /** Shape mark so no herb is told apart by colour alone. */
  shape: string;
  color: string;
  /** market price (0 = not sold) */
  cost: number;
  /** one-line effect for tooltips / the market */
  text: string;
}

/** Numbers tuned by self-play (rulebook §7). */
export const TUNING = {
  potency: { jujube: 1, ginger: 2, licorice: 1, honey: 1, angelica: 3, ginseng: 4, aconite: 8 } as Record<string, number>,
  /** each 인삼 already in the pot adds this to the next one */
  ginsengStep: 2,
  aconiteTox: 2,
  /** ⭐ per potency point (floored) */
  famePer: 2,
  /** 🪙 per potency point (floored, from the full pot even when it boiled over) */
  coinPer: 2,
  /** best brew of the day (not boiled over) */
  bestBonus: 3,
  /** 🪙 left at the end → ⭐ (floored) */
  coinsPerFame: 4,
  /** 밑국물: behind the leader by this many ⭐ → +1 starting potency */
  brothPer: 4,
  brothMax: 5,
  /** 🍯 꿀 extra 🪙 */
  honeyCoins: 2,
};

export const HERBS: Record<HerbKind, HerbInfo> = {
  jujube: { emoji: "🌰", name: "대추", shape: "●", color: "#b45309", cost: 0, text: "약효 1 · 🪙 +1" },
  ginger: { emoji: "🫚", name: "생강", shape: "▲", color: "#facc15", cost: 2, text: "약효 2" },
  licorice: { emoji: "🌿", name: "감초", shape: "◆", color: "#4ade80", cost: 0, text: "약효 1 · 독기 −1 (해독)" },
  honey: { emoji: "🍯", name: "꿀", shape: "⬢", color: "#fbbf24", cost: 3, text: "약효 1 · 🪙 +2" },
  angelica: { emoji: "🌸", name: "당귀", shape: "■", color: "#f472b6", cost: 4, text: "약효 3" },
  reishi: { emoji: "🍄", name: "영지", shape: "✚", color: "#c2410c", cost: 5, text: "바로 앞 약재의 약효 + 2 (최소 3)" },
  ginseng: { emoji: "🥕", name: "인삼", shape: "★", color: "#fb923c", cost: 7, text: "약효 4 · 먼저 들어간 인삼 하나마다 +2" },
  aconite: { emoji: "🌶️", name: "부자", shape: "▼", color: "#ef4444", cost: 3, text: "약효 8 · 독기 +2" },
  poison: { emoji: "☠️", name: "독초", shape: "✖", color: "#a78bfa", cost: 0, text: "독기 +1~3 · 약효 없음" },
};

export const MARKET: readonly HerbKind[] = ["ginger", "honey", "angelica", "reishi", "aconite", "ginseng"];
export type ShopItem = HerbKind;
export const shopCost = (item: ShopItem) => HERBS[item].cost;

export const STARTER_BAG: Herb[] = [
  { k: "jujube" },
  { k: "jujube" },
  { k: "jujube" },
  { k: "ginger" },
  { k: "ginger" },
  { k: "licorice" },
  { k: "poison", v: 1 },
  { k: "poison", v: 1 },
  { k: "poison", v: 1 },
  { k: "poison", v: 2 },
  { k: "poison", v: 2 },
  { k: "poison", v: 3 },
];

export type RecipeId = "ginseng" | "honey" | "jujube" | "variety" | "aconite" | "edge" | "bigpot" | "strong" | "rare";
export interface RecipeInfo {
  emoji: string;
  name: string;
  text: string;
  bonus: number;
  /** can a starter pouch meet it? (day 1 only draws from these) */
  starter: boolean;
}
export const RECIPES: Record<RecipeId, RecipeInfo> = {
  ginseng: { emoji: "🥕", name: "인삼 처방", text: "인삼이 들어간 탕약", bonus: 4, starter: false },
  honey: { emoji: "🍯", name: "꿀 처방", text: "꿀이 들어간 탕약", bonus: 3, starter: false },
  jujube: { emoji: "🌰", name: "대추 처방", text: "대추 3개 이상", bonus: 3, starter: true },
  variety: { emoji: "🌈", name: "백 가지 약재", text: "서로 다른 약재 5종 이상 (독초 빼고)", bonus: 4, starter: false },
  aconite: { emoji: "🌶️", name: "부자 처방", text: "부자가 들어간 탕약", bonus: 3, starter: false },
  edge: { emoji: "🔥", name: "아슬아슬", text: "독기 6 이상인데 안 넘친 탕약", bonus: 4, starter: true },
  bigpot: { emoji: "🍲", name: "큰 솥", text: "약재 9개 이상 (독초 포함)", bonus: 3, starter: true },
  strong: { emoji: "💪", name: "진한 탕약", text: "약효 16 이상", bonus: 4, starter: false },
  rare: { emoji: "🍄", name: "귀한 약재", text: "당귀나 영지가 들어간 탕약", bonus: 3, starter: false },
};
export const RECIPE_IDS = Object.keys(RECIPES) as RecipeId[];

export type Status = "brewing" | "done" | "over";

export interface DayResult {
  potency: number;
  over: boolean;
  fame: number;
  coins: number;
  recipe: boolean;
  best: boolean;
  broth: number;
  herbs: number;
}

export interface DayRecord {
  day: number;
  recipe: RecipeId;
  seats: DayResult[];
}

/** What one engine step drew, per seat, in order (for animation + log). */
export interface StepRecord {
  draws: { seat: Seat; herbs: Herb[]; auto: boolean }[];
  stopped: Seat[];
  over: Seat[];
}

export type Phase = "brew" | "shop" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (brewView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  day: number;
  phase: Phase;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  /** each seat's whole pouch (what they own) */
  bags: Herb[][];
  /** herbs still in the pouch this day; order is secret (sorted in views) */
  remaining: Herb[][];
  /** herbs in the pot this day, in draw order */
  pots: Herb[][];
  status: Status[];
  /** 밑국물 starting potency this day */
  broth: number[];
  fame: number[];
  coins: number[];
  /** today's and upcoming prescriptions (recipes[day-1] is today's) */
  recipes: RecipeId[];
  /** secret choice this step (only mine in a view); true = draw */
  choices: (boolean | null)[];
  submitted: boolean[];
  /** secret purchases (only mine in a view) */
  buys: (ShopItem[] | null)[];
  idleStreak: number[];
  last: StepRecord | null;
  history: DayRecord[];
  /** what everyone bought after each day (revealed when the shop closes) */
  boughtLog: ShopItem[][][];
  tally: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction =
  | { type: "CHOOSE"; seat: Seat; stage: number; draw: boolean }
  | { type: "SHOP"; seat: Seat; stage: number; items: ShopItem[] }
  | { type: "TIMEOUT"; stage: number };

// ───────────────────────── herb maths ─────────────────────────

export const herbTox = (h: Herb): number => (h.k === "poison" ? (h.v ?? 1) : h.k === "aconite" ? TUNING.aconiteTox : h.k === "licorice" ? -1 : 0);

/** 독기 of a pot (may be negative while 감초 is ahead). */
export const toxOf = (pot: Herb[]): number => pot.reduce((a, h) => a + herbTox(h), 0);

/** Potency each herb added, in order (영지 copies the previous herb's contribution). */
export function potencySteps(pot: Herb[]): number[] {
  const out: number[] = [];
  let ginsengs = 0;
  for (const h of pot) {
    let p: number;
    if (h.k === "poison") p = 0;
    else if (h.k === "reishi") p = Math.max(3, (out.length ? out[out.length - 1] : 0) + 2);
    else if (h.k === "ginseng") {
      p = TUNING.potency.ginseng + TUNING.ginsengStep * ginsengs;
      ginsengs++;
    } else p = TUNING.potency[h.k] ?? 0;
    out.push(p);
  }
  return out;
}

export const rawPotency = (pot: Herb[], broth = 0): number => broth + potencySteps(pot).reduce((a, b) => a + b, 0);

/** The day's final potency for a seat (halved when boiled over). */
export function potencyOf(s: Pick<GameState, "pots" | "broth" | "status">, seat: Seat): number {
  const p = rawPotency(s.pots[seat] ?? [], s.broth[seat] ?? 0);
  return s.status[seat] === "over" ? Math.floor(p / 2) : p;
}

/** How much more 독기 the pot can take before boiling over. */
export const marginOf = (pot: Herb[]): number => TOX_LIMIT - toxOf(pot);

/** Could the next draw boil this pot over? (false = safe: draws automatically) */
export function atRisk(remaining: Herb[], pot: Herb[]): boolean {
  const m = marginOf(pot);
  return remaining.some((h) => herbTox(h) > m);
}

/** Chance the next draw boils the pot over (public: pouch contents are open information). */
export function overChance(remaining: Herb[], pot: Herb[]): number {
  if (remaining.length === 0) return 0;
  const m = marginOf(pot);
  return remaining.filter((h) => herbTox(h) > m).length / remaining.length;
}

/** Average potency the next draw adds, if it doesn't boil over (영지 counted against my last herb). */
export function expectedGain(remaining: Herb[], pot: Herb[]): number {
  const m = marginOf(pot);
  const safe = remaining.filter((h) => herbTox(h) <= m);
  if (safe.length === 0) return 0;
  const base = potencySteps(pot);
  const now = base.reduce((a, b) => a + b, 0);
  return safe.reduce((a, h) => a + potencySteps([...pot, h]).reduce((x, y) => x + y, 0) - now, 0) / safe.length;
}

export function recipeMet(id: RecipeId, pot: Herb[], potency: number): boolean {
  const count = (k: HerbKind) => pot.filter((h) => h.k === k).length;
  switch (id) {
    case "ginseng":
      return count("ginseng") > 0;
    case "honey":
      return count("honey") > 0;
    case "jujube":
      return count("jujube") >= 3;
    case "variety":
      return new Set(pot.filter((h) => h.k !== "poison").map((h) => h.k)).size >= 5;
    case "aconite":
      return count("aconite") > 0;
    case "edge":
      return toxOf(pot) >= 6 && toxOf(pot) <= TOX_LIMIT;
    case "bigpot":
      return pot.length >= 9;
    case "strong":
      return potency >= 16;
    case "rare":
      return count("angelica") + count("reishi") > 0;
  }
}

export function herbKey(h: Herb): string {
  return `${String(Object.keys(HERBS).indexOf(h.k)).padStart(2, "0")}${h.v ?? 0}`;
}
export const sortHerbs = (hs: Herb[]): Herb[] => [...hs].sort((a, b) => (herbKey(a) < herbKey(b) ? -1 : herbKey(a) > herbKey(b) ? 1 : 0));

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function shuffle<T>(s: GameState, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    bags: s.bags.map((b) => [...b]),
    remaining: s.remaining.map((b) => [...b]),
    pots: s.pots.map((b) => [...b]),
    status: [...s.status],
    broth: [...s.broth],
    fame: [...s.fame],
    coins: [...s.coins],
    recipes: [...s.recipes],
    choices: [...s.choices],
    submitted: [...s.submitted],
    buys: s.buys.map((b) => (b ? [...b] : null)),
    idleStreak: [...s.idleStreak],
    history: [...s.history],
    boughtLog: [...s.boughtLog],
  };
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    days: options.days === 4 ? 4 : 6,
    chooseSeconds: CHOOSE_SECONDS.includes(options.chooseSeconds as GameOptions["chooseSeconds"]) ? (options.chooseSeconds as GameOptions["chooseSeconds"]) : DEFAULT_OPTIONS.chooseSeconds,
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    day: 0,
    phase: "brew",
    stage: 0,
    rng: (seed ^ 0x51ed270b) | 0,
    bags: Array.from({ length: n }, () => STARTER_BAG.map((h) => ({ ...h }))),
    remaining: Array.from({ length: n }, () => []),
    pots: Array.from({ length: n }, () => []),
    status: Array(n).fill("brewing"),
    broth: Array(n).fill(0),
    fame: Array(n).fill(0),
    coins: Array(n).fill(0),
    recipes: [],
    choices: Array(n).fill(null),
    submitted: Array(n).fill(false),
    buys: Array(n).fill(null),
    idleStreak: Array(n).fill(0),
    last: null,
    history: [],
    boughtLog: [],
    tally: {},
    outcome: null,
  };
  // prescriptions: day 1 is one a starter pouch can meet, the rest are shuffled without repeats
  const starters = RECIPE_IDS.filter((r) => RECIPES[r].starter);
  const first = starters[Math.floor(nextRandom(s) * starters.length)];
  s.recipes = [first, ...shuffle(s, RECIPE_IDS.filter((r) => r !== first))].slice(0, opts.days);
  startDay(s);
  return s;
}

function startDay(s: GameState) {
  s.day++;
  const lead = Math.max(...s.fame);
  for (let i = 0; i < s.seatCount; i++) {
    s.remaining[i] = shuffle(s, s.bags[i]);
    s.pots[i] = [];
    s.status[i] = "brewing";
    s.broth[i] = Math.min(TUNING.brothMax, Math.floor((lead - s.fame[i]) / TUNING.brothPer));
    s.choices[i] = null;
    s.submitted[i] = false;
    s.buys[i] = null;
  }
  s.phase = "brew";
  const rec: StepRecord = { draws: [], stopped: [], over: [] };
  settleAuto(s, rec);
  s.last = rec;
  afterStep(s);
}

// ───────────────────────── rules ─────────────────────────

export const brewingSeats = (s: GameState): Seat[] => s.status.map((st, i) => (st === "brewing" ? i : -1)).filter((i) => i >= 0);

/** Seats the current stage still waits for. */
export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "brew") return brewingSeats(s).filter((i) => !s.submitted[i]);
  if (s.phase === "shop") return s.buys.map((b, i) => (b ? -1 : i)).filter((i) => i >= 0);
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "brew") return s.options.chooseSeconds * 1000;
  if (s.phase === "shop") return SHOP_SECONDS * 1000;
  return 0;
}

/** Is this purchase list legal for `seat` right now (≤2 different market herbs, affordable)? */
export function shopLegal(s: GameState, seat: Seat, items: unknown): items is ShopItem[] {
  if (!Array.isArray(items) || items.length > MAX_BUYS) return false;
  if (new Set(items).size !== items.length) return false;
  let total = 0;
  for (const it of items) {
    if (!MARKET.includes(it as HerbKind)) return false;
    total += shopCost(it as ShopItem);
  }
  return total <= s.coins[seat];
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount) return false;
  if (a.type === "CHOOSE") return s.phase === "brew" && s.status[a.seat] === "brewing" && !s.submitted[a.seat] && typeof a.draw === "boolean";
  return s.phase === "shop" && !s.buys[a.seat] && shopLegal(s, a.seat, a.items);
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    if (s.phase === "brew") {
      // a silent seat turns the fire off — an AFK player never boils over
      for (const seat of pendingSeats(s)) {
        s.choices[seat] = false;
        s.submitted[seat] = true;
        s.idleStreak[seat]++;
      }
      resolveStep(s);
    } else if (s.phase === "shop") {
      for (const seat of pendingSeats(s)) {
        s.buys[seat] = [];
        s.idleStreak[seat]++;
      }
      closeShop(s);
    }
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "CHOOSE") {
    s.choices[a.seat] = a.draw;
    s.submitted[a.seat] = true;
    if (pendingSeats(s).length === 0) resolveStep(s);
  } else {
    s.buys[a.seat] = [...a.items];
    if (pendingSeats(s).length === 0) closeShop(s);
  }
  return s;
}

function drawOne(s: GameState, seat: Seat): Herb | null {
  const h = s.remaining[seat].shift();
  if (!h) return null;
  s.pots[seat].push(h);
  if (toxOf(s.pots[seat]) > TOX_LIMIT) s.status[seat] = "over";
  return h;
}

function recordDraw(rec: StepRecord, seat: Seat, h: Herb, auto: boolean) {
  const row = rec.draws.find((d) => d.seat === seat && d.auto === auto);
  if (row) row.herbs.push(h);
  else rec.draws.push({ seat, herbs: [h], auto });
}

/** Every brewing seat that can't boil over draws until it could; an empty pouch is done. */
function settleAuto(s: GameState, rec: StepRecord) {
  for (let guard = 0; guard < 200; guard++) {
    let any = false;
    for (const seat of brewingSeats(s)) {
      if (s.remaining[seat].length === 0) {
        s.status[seat] = "done";
        continue;
      }
      if (atRisk(s.remaining[seat], s.pots[seat])) continue;
      const h = drawOne(s, seat);
      if (h) {
        recordDraw(rec, seat, h, true);
        any = true;
      }
    }
    if (!any) break;
  }
}

function resolveStep(s: GameState) {
  const rec: StepRecord = { draws: [], stopped: [], over: [] };
  for (const seat of brewingSeats(s)) {
    if (s.choices[seat]) {
      const h = drawOne(s, seat);
      if (h) {
        recordDraw(rec, seat, h, false);
        s.tally = tallyAdd(s.tally, seat, "riskyDraws");
        if (s.status[seat] === "over") rec.over.push(seat);
      } else s.status[seat] = "done";
    } else {
      s.status[seat] = "done";
      rec.stopped.push(seat);
    }
  }
  for (let i = 0; i < s.seatCount; i++) {
    s.choices[i] = null;
    s.submitted[i] = false;
  }
  settleAuto(s, rec);
  s.last = rec;
  afterStep(s);
}

function afterStep(s: GameState) {
  if (brewingSeats(s).length === 0) endDay(s);
  else s.stage++;
}

function endDay(s: GameState) {
  const recipe = s.recipes[s.day - 1];
  const raw = s.pots.map((_, seat) => potencyOf(s, seat));
  const clean = raw.filter((_, seat) => s.status[seat] !== "over");
  const top = clean.length ? Math.max(...clean) : -1;
  const seats: DayResult[] = s.pots.map((pot, seat) => {
    const over = s.status[seat] === "over";
    const potency = raw[seat];
    const r = !over && recipeMet(recipe, pot, potency);
    const best = !over && potency === top && top > 0;
    const fame = Math.floor(potency / TUNING.famePer) + (r ? RECIPES[recipe].bonus : 0) + (best ? TUNING.bestBonus : 0);
    // boiling over halves the ⭐ only — the 🪙 from the full pot are still paid
    const coins = Math.floor(rawPotency(pot, s.broth[seat]) / TUNING.coinPer) + pot.filter((h) => h.k === "jujube").length + TUNING.honeyCoins * pot.filter((h) => h.k === "honey").length;
    return { potency, over, fame, coins, recipe: r, best, broth: s.broth[seat], herbs: pot.length };
  });
  seats.forEach((r, seat) => {
    s.fame[seat] += r.fame;
    s.coins[seat] += r.coins;
    s.tally = tallyMax(s.tally, seat, "maxPotency", r.potency);
    s.tally = tallyMax(s.tally, seat, "maxHerbs", r.herbs);
    s.tally = tallyMax(s.tally, seat, "maxDayFame", r.fame);
    if (r.over) s.tally = tallyAdd(s.tally, seat, "overs");
    else if (toxOf(s.pots[seat]) === TOX_LIMIT) s.tally = tallyAdd(s.tally, seat, "edges");
    if (r.recipe) s.tally = tallyAdd(s.tally, seat, "recipes");
    if (r.best) s.tally = tallyAdd(s.tally, seat, "bests");
  });
  s.history.push({ day: s.day, recipe, seats });
  if (s.day >= s.options.days) {
    finish(s);
    return;
  }
  for (let i = 0; i < s.seatCount; i++) s.buys[i] = null;
  s.phase = "shop";
  s.stage++;
}

function closeShop(s: GameState) {
  const log: ShopItem[][] = [];
  for (let seat = 0; seat < s.seatCount; seat++) {
    const items = s.buys[seat] ?? [];
    log.push([...items]);
    for (const it of items) {
      s.coins[seat] -= shopCost(it);
      s.bags[seat].push({ k: it });
      s.tally = tallyAdd(s.tally, seat, "bought");
      if (it === "ginseng") s.tally = tallyAdd(s.tally, seat, "ginsengs");
      if (it === "aconite") s.tally = tallyAdd(s.tally, seat, "aconites");
    }
    s.tally = tallyMax(s.tally, seat, "maxBag", s.bags[seat].length);
  }
  s.boughtLog.push(log);
  startDay(s);
}

/** ⭐ the leftover coins are worth at the end. */
export const coinFame = (coins: number) => Math.floor(coins / TUNING.coinsPerFame);

function finish(s: GameState) {
  s.phase = "ended";
  s.stage++;
  for (let seat = 0; seat < s.seatCount; seat++) s.fame[seat] += coinFame(s.coins[seat]);
  const ranks = computeRankings(s);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  s.outcome = { winners };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyMax(s.tally, seat, "maxScore", s.fame[seat]);
    if (winners.includes(seat)) s.tally = tallyAdd(s.tally, seat, "gamesWon");
  }
}

export interface Ranking {
  seat: Seat;
  score: number;
  rank: number;
}

/** ⭐ fame, then the last day's potency; equal on both = shared rank. */
export function computeRankings(s: Pick<GameState, "fame" | "history">): Ranking[] {
  const lastDay = s.history[s.history.length - 1];
  const rows = s.fame.map((f, seat) => ({ seat, score: f, tb: lastDay?.seats[seat]?.potency ?? 0 }));
  rows.sort((a, b) => b.score - a.score || b.tb - a.tb || a.seat - b.seat);
  return rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => o.score > r.score || (o.score === r.score && o.tb > r.tb)).length }));
}

export function rankOf(s: Pick<GameState, "fame" | "history">, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.fame.length;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: no seed/rng (they would replay every shuffle), every
 * pouch's make-up but not its order, and only my own pending choice / purchase.
 */
export function brewView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    remaining: s.remaining.map(sortHerbs),
    choices: s.choices.map((c, i) => (i === me ? c : null)),
    // others' purchases stay secret until the shop closes; only "has bought" shows
    buys: s.buys.map((b, i) => (i === me ? b : b ? [] : null)),
  };
}
