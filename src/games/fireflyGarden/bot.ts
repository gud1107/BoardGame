import { pickByLevel, type BotLevel, type ScoredCandidate } from "@/games/shared/bot/botDifficulty";
import { CARD_TYPES, COMMISSIONS, WISHES, ZONES, cardType, type CardType, type WishId } from "./cards";
import {
  allPlanted,
  canAfford,
  commissionValue,
  COMPOST_DRAW,
  COMPOST_MAX,
  endPowerVp,
  gardenSize,
  gardenView,
  pendingSeats,
  powerGain,
  PATH_SIZE,
  runningScore,
  STROLL_TAKE,
  suggestPay,
  wishProgress,
  type EngineAction,
  type Garden,
  type GameState,
  type Planted,
  type Seat,
  type TuckPick,
} from "./engine";

/**
 * 반딧불 정원 bots — they decide from their own `gardenView` only (own hand and
 * wish, public gardens, path and counts; never the deck order or others' hands).
 *
 * Every legal action is scored as "how many 🌟 will this add by the end":
 *  🌱 plant: printed 🌟 + the change in my whole garden's 🌙 output × nights
 *     left (so 꿀벌 neighbours, 청개구리 pairs, 반딧불이 bug counts all count) +
 *     🌱 gain + expected 🔦/🍂/👀 use + 🏁 change + wish/commission progress,
 *     minus what the paid cards and seed tokens were worth as resources.
 *  🔦 stroll: the two best path cards (or blind deck draws) + my 🔦 powers.
 *  🍂 compost: 1 🌟 per card + the host's 🍂 power + 남생이/느타리/송이버섯
 *     follow-ups, minus the cards' worth in hand, + the draw.
 * Resources (cards, seeds) lose worth as the last night nears, so bots build
 * early and cash in late. Lv.1–3 ignore wish/commissions and halve future
 * values; noise comes from the shared `pickByLevel` curve.
 */

type Rng = () => number;

/** Knobs from self-play (rulebook §6). */
export const BOT_TUNE = {
  /** worth of a card in hand per turn left (capped) */
  cardBase: 0.55,
  cardPerTurn: 0.08,
  cardMax: 1.15,
  /** worth of a seed token */
  seedBase: 0.35,
  seedPerTurn: 0.07,
  seedMax: 0.75,
  /** share of a card's net plant value it keeps while in hand / on the path */
  keepShare: 0.35,
  /** chance per turn I stroll / compost later (for 🔦 / 🍂 power value) */
  strollRate: 0.33,
  tuckRate: 0.18,
  /** chance per other player's turn that a watch power fires */
  watchPlant: 0.18,
  watchStroll: 0.33,
  /** weight of wish progress (per missing card toward the next tier) */
  wishWeight: 0.8,
  commWeight: 0.45,
};

export type BotTune = typeof BOT_TUNE;

/** Lv.9 / Lv.10 knobs from a self-play sweep vs Lv.8 (rulebook §6): 4p win 33% / 37% vs 25%. */
export const EXPERT_TUNE: Record<9 | 10, Partial<typeof BOT_TUNE>> = {
  9: { cardBase: 0.3, keepShare: 0.18, commWeight: 0.7 },
  10: { cardBase: 0.35, keepShare: 0.12, commWeight: 0.8, seedBase: 0.25, wishWeight: 1 },
};

interface Ctx {
  t: BotTune;
  v: GameState;
  me: Seat;
  level: number;
  /** nights still to come, including this round's */
  nights: number;
  /** my turns left after this one */
  turnsAfter: number;
  cw: number;
  sw: number;
  full: boolean;
}

function makeCtx(state: GameState, seat: Seat, level: number, tune?: Partial<BotTune>): Ctx {
  const v = state.viewer === seat ? state : gardenView(state, seat);
  const nights = v.options.rounds - v.round + 1;
  const turnsAfter = nights - 1;
  const t: BotTune = { ...BOT_TUNE, ...(level >= 10 ? EXPERT_TUNE[10] : level >= 9 ? EXPERT_TUNE[9] : {}), ...tune };
  return {
    t,
    v,
    me: seat,
    level,
    nights,
    turnsAfter,
    cw: turnsAfter <= 0 ? 0.05 : Math.min(t.cardMax, t.cardBase + t.cardPerTurn * turnsAfter),
    sw: turnsAfter <= 0 ? 0 : Math.min(t.seedMax, t.seedBase + t.seedPerTurn * turnsAfter),
    full: level >= 4,
  };
}

const gainWorth = (c: Ctx, g: { vp: number; seed: number; card: number }) => g.vp + g.seed * c.sw + g.card * c.cw;

/** A garden with `card` planted at the end of its row (for what-if maths). */
function withPlanted(g: Garden, card: number): { garden: Garden; p: Planted } {
  const p: Planted = { c: card, tucked: [], used: 0 };
  const z = cardType(card).zone;
  return { garden: { ...g, [z]: [...g[z], p] }, p };
}

function nightOutput(c: Ctx, gardens: Garden[]): number {
  const s = { ...c.v, gardens };
  let sum = 0;
  for (const p of allPlanted(gardens[c.me])) {
    const pw = cardType(p.c).power;
    if (pw.t === "night") sum += gainWorth(c, powerGain(s, c.me, pw, p));
  }
  return sum;
}

function endOutput(c: Ctx, gardens: Garden[]): number {
  const s = { ...c.v, gardens };
  return allPlanted(gardens[c.me]).reduce((a, p) => a + endPowerVp(s, c.me, p), 0);
}

function wishScore(c: Ctx, g: Garden): number {
  const w = c.v.wish[c.me];
  if (!w || !c.full) return 0;
  const n = wishProgress(w, g);
  const [[lo, loVp], [hi, hiVp]] = WISHES[w].tiers;
  if (n >= hi) return hiVp;
  if (n >= lo) return loVp + ((hiVp - loVp) * (n - lo)) / (hi - lo) * c.t.wishWeight;
  return (loVp * n) / lo * c.t.wishWeight;
}

function commScore(c: Ctx, gardens: Garden[]): number {
  if (!c.full) return 0;
  const s = { ...c.v, gardens };
  let sum = 0;
  for (const id of c.v.commissions) {
    const mine = commissionValue(id, s, c.me);
    let best = 0;
    for (let o = 0; o < c.v.seatCount; o++) if (o !== c.me) best = Math.max(best, commissionValue(id, s, o));
    // smooth: closer to (or above) the best rival = more of the 6
    sum += 6 / (1 + Math.exp(-(mine - best + 0.5) * 1.1));
  }
  return sum * c.t.commWeight;
}

/** 🌟 planting `card` adds by the end (before paying for it). */
export function plantValue(c: Ctx, card: number): number {
  const ct = cardType(card);
  const g0 = c.v.gardens[c.me];
  const { garden: g1, p } = withPlanted(g0, card);
  const gardens1 = c.v.gardens.map((g, i) => (i === c.me ? g1 : g));
  const future = c.level <= 3 ? 0.5 : 1;
  let val = ct.vp;
  val += (nightOutput(c, gardens1) - nightOutput(c, c.v.gardens)) * c.nights * future;
  val += (endOutput(c, gardens1) - endOutput(c, c.v.gardens)) * future;
  const s1 = { ...c.v, gardens: gardens1 };
  const pw = ct.power;
  if (pw.t === "plant") {
    if (pw.special === "tuckFree") val += c.v.hands[c.me].length > 1 ? 1 + 0.4 - c.cw * 0.6 : 0;
    else val += gainWorth(c, powerGain(s1, c.me, pw, p));
  } else if (pw.t === "stroll") val += gainWorth(c, powerGain(s1, c.me, pw, p)) * c.turnsAfter * c.t.strollRate * future;
  else if (pw.t === "tuck") val += gainWorth(c, powerGain(s1, c.me, pw, p)) * c.turnsAfter * c.t.tuckRate * future;
  else if (pw.t === "watch") {
    const rate = pw.watch === "plant" ? c.t.watchPlant : c.t.watchStroll;
    const per = Math.min(pw.perRound ?? 9, (c.v.seatCount - 1) * rate);
    val += per * (pw.n ?? 0) * c.nights * future;
  }
  // a host with compost-keyed powers is worth more if I'll compost
  if (ct.id === "turtle" || ct.id === "oyster" || ct.id === "matsutake") val += c.turnsAfter > 1 ? 0.8 * future : 0;
  val += wishScore(c, g1) - wishScore(c, g0);
  val += commScore(c, gardens1) - commScore(c, c.v.gardens);
  return val;
}

/** What a card is worth to me while I hold it (a resource, plus a share of what planting it would net). */
export function keepValue(c: Ctx, card: number): number {
  const ct = cardType(card);
  const net = plantValue(c, card) - ct.cost * Math.max(c.sw, 0.6) - c.cw;
  return Math.max(c.cw * (ct.seed === 2 ? 1.3 : 1), c.cw + c.t.keepShare * net * (c.turnsAfter > 0 ? 1 : 0));
}

/** Extra 🌟 one compost card brings under `host` (beyond the base 1). */
function tuckBonus(c: Ctx, host: Planted, first = true): number {
  const ct = cardType(host.c);
  const pw = ct.power;
  let v = 0;
  const s = c.v;
  if (pw.t === "tuck" && first) v += gainWorth(c, powerGain(s, c.me, pw, host));
  if (ct.id === "turtle") v += 1;
  if (ct.id === "oyster" && host.tucked.length < (pw.cap ?? 2)) v += c.sw * Math.max(0, c.nights);
  if (ct.id === "matsutake" && host.tucked.length === 0) v += 2 * c.nights;
  return v;
}

function bestHosts(c: Ctx, count: number, extra: Planted | null = null): Planted[] {
  const hosts = [...allPlanted(c.v.gardens[c.me]), ...(extra ? [extra] : [])];
  if (hosts.length === 0) return [];
  const out: Planted[] = [];
  const used = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    let best = hosts[0];
    let bestV = -Infinity;
    for (const h of hosts) {
      const sim = { ...h, tucked: [...h.tucked, ...Array(used.get(h.c) ?? 0).fill(-1)] };
      const val = tuckBonus(c, sim, !used.has(h.c));
      if (val > bestV) {
        bestV = val;
        best = h;
      }
    }
    out.push(best);
    used.set(best.c, (used.get(best.c) ?? 0) + 1);
  }
  return out;
}

function compostScore(c: Ctx, tucks: TuckPick[], keep: (x: number) => number): number {
  const g = c.v.gardens[c.me];
  let val = 0;
  const added = new Map<number, number>();
  for (const t of tucks) {
    const h = allPlanted(g).find((p) => p.c === t.host);
    if (!h) continue;
    const sim = { ...h, tucked: [...h.tucked, ...Array(added.get(h.c) ?? 0).fill(-1)] };
    val += 1 + tuckBonus(c, sim, !added.has(h.c)) - keep(t.card);
    added.set(h.c, (added.get(h.c) ?? 0) + 1);
  }
  // wish/commission progress on compost
  if (c.full) {
    const w = c.v.wish[c.me];
    if (w === "compost") val += tucks.length * 0.7 * c.t.wishWeight;
    if (c.v.commissions.includes("compost")) val += tucks.length * 0.5 * c.t.commWeight;
  }
  return val + c.cw * COMPOST_DRAW; // the draw
}

export function chooseWish(state: GameState, seat: Seat, level: number, rng: Rng = Math.random): WishId {
  const v = state.viewer === seat ? state : gardenView(state, seat);
  const offer = v.wishOffer[seat];
  if (level <= 3 || offer.length < 2) return offer[Math.floor(rng() * offer.length)] ?? offer[0];
  const hand = v.hands[seat].map((id) => cardType(id));
  const fit = (w: WishId): number => {
    const m = (pred: (ct: CardType) => boolean) => hand.filter(pred).length;
    switch (w) {
      case "meadow":
      case "pond":
      case "grove":
        return m((ct) => ct.zone === w);
      case "bugs":
        return m((ct) => ct.fam === "bug") * 1.4;
      case "critters":
        return m((ct) => ct.fam === "critter");
      case "plants":
        return m((ct) => ct.fam === "plant");
      case "compost":
        return 1.8;
      case "big":
        return m((ct) => ct.cost >= 4) * 1.6;
      case "thrifty":
        return m((ct) => ct.cost <= 1) * 1.1;
      case "even":
        return 1.6;
    }
  };
  return fit(offer[0]) >= fit(offer[1]) ? offer[0] : offer[1];
}

/** Every candidate action with its score (exported for tests / sims). */
export function scoredActions(state: GameState, seat: Seat, level: number, tune?: Partial<BotTune>): ScoredCandidate<EngineAction>[] {
  const c = makeCtx(state, seat, level, tune);
  const v = c.v;
  const hand = v.hands[seat];
  const keepCache = new Map<number, number>();
  const keep = (x: number) => {
    let k = keepCache.get(x);
    if (k === undefined) {
      k = keepValue(c, x);
      keepCache.set(x, k);
    }
    return k;
  };
  const out: ScoredCandidate<EngineAction>[] = [];

  // 🌱 plant
  for (const card of hand) {
    if (!canAfford(v, seat, card)) continue;
    const pv = plantValue(c, card);
    const tries = [suggestPay(v, seat, card, keep), suggestPay(v, seat, card, keep, 0)];
    const seen = new Set<string>();
    for (const pay of tries) {
      if (!pay) continue;
      const key = `${pay.pay.join(",")}|${pay.seeds}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let tuck: TuckPick | null = null;
      let extra = 0;
      if (cardType(card).power.special === "tuckFree") {
        const left = hand.filter((h) => h !== card && !pay.pay.includes(h)).sort((a, b) => keep(a) - keep(b));
        if (left.length) {
          const self: Planted = { c: card, tucked: [], used: 0 };
          const [host] = bestHosts(c, 1, self);
          tuck = { card: left[0], host: host.c };
          extra = 1 + tuckBonus(c, host) - keep(left[0]);
        }
      }
      const cost = pay.pay.reduce((a, x) => a + keep(x), 0) + pay.seeds * c.sw;
      out.push({ move: { type: "PLANT", seat, stage: v.stage, card, pay: pay.pay, seeds: pay.seeds, tuck }, score: pv + extra - cost - c.cw });
    }
  }

  // 🔦 stroll
  {
    const avail = v.path.filter((x) => x !== null).length + v.deckCount + v.discardCount;
    const want = Math.min(STROLL_TAKE, avail);
    const deckAvail = v.deckCount + v.discardCount;
    const deckWorth = c.cw * 1.05;
    const options: { pick: "deck" | number; worth: number }[] = [];
    for (let i = 0; i < PATH_SIZE; i++) {
      const x = v.path[i];
      if (x !== null) options.push({ pick: i, worth: keep(x) });
    }
    options.sort((a, b) => b.worth - a.worth);
    const picks: ("deck" | number)[] = [];
    let worth = 0;
    let deckUsed = 0;
    let oi = 0;
    while (picks.length < want) {
      const next = options[oi];
      if (next && (next.worth >= deckWorth || deckUsed >= deckAvail)) {
        picks.push(next.pick);
        worth += next.worth;
        oi++;
      } else if (deckUsed < deckAvail) {
        picks.push("deck");
        worth += deckWorth;
        deckUsed++;
      } else break;
    }
    const room = Math.max(0, 10 - hand.length);
    worth = Math.min(worth, room * c.cw + 0.01);
    let trig = 0;
    for (const p of allPlanted(v.gardens[seat])) {
      const pw = cardType(p.c).power;
      if (pw.t === "stroll") trig += gainWorth(c, powerGain(v, seat, pw, p));
    }
    if (picks.length === want) out.push({ move: { type: "STROLL", seat, stage: v.stage, picks }, score: worth + trig });
  }

  // 🍂 compost
  if (gardenSize(v.gardens[seat]) > 0 && hand.length > 0) {
    const sorted = [...hand].sort((a, b) => keep(a) - keep(b));
    for (let n = 1; n <= Math.min(COMPOST_MAX, sorted.length); n++) {
      const cards = sorted.slice(0, n);
      const hosts = bestHosts(c, n);
      const tucks = cards.map((card, i) => ({ card, host: hosts[i].c }));
      out.push({ move: { type: "COMPOST", seat, stage: v.stage, tucks }, score: compostScore(c, tucks, keep) });
    }
  }
  return out;
}

/** Does `seat` have something to do right now? */
export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel, rng: Rng = Math.random, tune?: Partial<BotTune>): EngineAction | null {
  if (!botHasWork(state, seat)) return null;
  if (state.phase === "wish") return { type: "WISH", seat, stage: state.stage, wish: chooseWish(state, seat, level, rng) };
  const cands = scoredActions(state, seat, level, tune);
  if (cands.length === 0) return { type: "TIMEOUT", stage: state.stage };
  return pickByLevel(cands, level, rng);
}

/** Visible-score leader check used by hints. */
export const isLeader = (v: GameState, seat: Seat) => {
  const me = runningScore(v, seat);
  for (let o = 0; o < v.seatCount; o++) if (o !== seat && runningScore(v, o) >= me) return false;
  return true;
};

export { CARD_TYPES, COMMISSIONS, ZONES };
