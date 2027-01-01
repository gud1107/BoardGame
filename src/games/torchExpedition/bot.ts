/**
 * 횃불 원정대 봇 — 좌석 하나의 다음 행동을 고른다.
 *
 * 전투는 사람의 영웅도 이 AI로 스스로 싸운다(순서 `nextFighter`, 실력 `HERO_AI_LEVEL`).
 *
 * 전투: 낼 수 있는 카드(×대상)를 엔진으로 직접 한 번씩 내 보고, 결과 상태를 `evaluate`로
 * 점수 매겨 가장 좋은 수를 고른다(턴 종료도 후보). 평가는 "이번 적 차례에 받을 피해"와
 * 적 HP·디버프·힘·지속 효과를 본다 — 동료의 방어·도발도 같이 계산하므로 사람과 자연스럽게
 * 협동한다. 레벨이 낮을수록 pickByLevel로 실수가 섞인다.
 */

import { pickByLevel, type BotLevel, type ScoredCandidate } from "@/games/shared/bot/botDifficulty";
import { CARDS, ENEMIES, RELICS, TUNING, type ClassId } from "./content";
import {
  applyAction,
  attackTarget,
  canPlay,
  cardCost,
  moveOf,
  seatPending,
  type CardInst,
  type Combat,
  type EngineAction,
  type GameState,
  type Seat,
} from "./engine";

/** 사람이 맡은 영웅의 전투 실력 — 실수하지 않는다. 봇 좌석은 방에서 정한 레벨대로 싸운다. */
export const HERO_AI_LEVEL: BotLevel = 10;

/** 전투에서 다음에 움직일 영웅. 에너지가 가장 많이 남은 쪽부터라 여러 명이 번갈아 싸운다(같으면 앞자리). */
export function nextFighter(s: GameState): Seat | null {
  if (s.phase !== "combat" || !s.combat) return null;
  let best: Seat | null = null;
  s.combat.heroes.forEach((h, seat) => {
    if (seatPending(s, seat) && (best === null || h.energy > s.combat!.heroes[best].energy)) best = seat;
  });
  return best;
}

export function botHasWork(s: GameState, seat: Seat): boolean {
  return s.phase !== "ended" && seatPending(s, seat);
}

function avgHpFrac(s: GameState): number {
  const hs = s.heroes.filter((h) => h.maxHp > 0);
  return hs.length ? hs.reduce((a, h) => a + h.hp / h.maxHp, 0) / hs.length : 1;
}
function avgGold(s: GameState): number {
  return s.heroes.reduce((a, h) => a + h.gold, 0) / s.heroes.length;
}

/** 이번 적 차례에 각 영웅이 받을(방어 뒤) 피해 예상. */
export function incomingDamage(s: GameState, c: Combat): number[] {
  const out = c.heroes.map(() => 0);
  const raw = c.heroes.map(() => 0);
  for (const e of c.enemies) {
    if (e.hp <= 0 || e.stun) continue;
    if (e.burn >= e.hp) continue; // 화상으로 먼저 쓰러져요
    const mv = moveOf(e);
    if (!mv.atk) continue;
    const per = (seat: Seat) => {
      let n = Math.round(mv.atk! * e.atkMul) + e.str;
      if (e.weak > 0) n = Math.floor(n * 0.75);
      if (c.heroes[seat].vuln > 0) n = Math.floor(n * 1.5);
      return Math.max(0, n) * (mv.hits ?? 1);
    };
    if (mv.all) c.heroes.forEach((h, seat) => !h.down && (raw[seat] += per(seat)));
    else {
      const t = attackTarget(c, e);
      if (t !== null) raw[t] += per(t);
    }
  }
  c.heroes.forEach((h, seat) => (out[seat] = h.down ? 0 : Math.max(0, raw[seat] - h.block)));
  return out;
}

const POWER_W = { ironWill: 2.6, thorns: 1.6, shadowStep: 7, bladeStorm: 2.6, flameHeart: 2.4, sanctuary: 2.2 } as const;

/** 전투 중 상태 점수(높을수록 원정대에게 좋음). */
export function evaluate(s: GameState): number {
  if (s.phase === "ended") return s.outcome?.won ? 10_000 : -10_000;
  const c = s.combat;
  if (!c) return 5_000; // 전투에서 이김
  let v = 0;
  const inc = incomingDamage(s, c);
  c.heroes.forEach((h, seat) => {
    const hero = s.heroes[seat];
    if (h.down) {
      v -= 45;
      return;
    }
    const hpAfter = hero.hp - inc[seat];
    const lowW = 1 + 0.8 * (1 - hero.hp / hero.maxHp);
    v += Math.min(hero.hp, hero.maxHp) * 1.0 * lowW;
    v -= inc[seat] * 1.15 * lowW;
    if (hpAfter <= 0) v -= 45;
    v += h.str * 3.5;
    v -= h.weak * 1.5 + h.vuln * 1.5;
    for (const [k, n] of Object.entries(h.powers)) v += (POWER_W[k as keyof typeof POWER_W] ?? 2) * (n ?? 0);
    if (!h.ended) v += h.hand.length * 0.6;
  });
  for (const e of c.enemies) {
    if (e.hp <= 0) {
      v += 8;
      continue;
    }
    const burnDmg = Math.min(e.hp, (e.burn * (e.burn + 1)) / 2);
    const eff = e.hp - burnDmg * 0.85;
    v -= eff * 0.55 + e.block * 0.25;
    const attacks = ENEMIES[e.id].moves.some((m) => m.atk);
    if (attacks) v += Math.min(e.weak, 3) * 1.6;
    v += Math.min(e.vuln, 3) * 2.2;
    v -= e.str * 2;
    if (e.stun) v += 3;
  }
  v += s.torch * 2.5;
  return v;
}

function combatCandidates(s: GameState, seat: Seat): ScoredCandidate<EngineAction>[] {
  const c = s.combat!;
  const h = c.heroes[seat];
  const out: ScoredCandidate<EngineAction>[] = [];
  const end: EngineAction = { type: "END_TURN", seat, round: c.round };
  // 턴 종료: 지속 효과(강철 의지·성역)는 엔진이 처리 — 결과 상태로 평가하면 적 차례까지 가 버리므로
  // 지금 상태 그대로를 기준점으로 쓴다.
  const base = evaluate(s);
  out.push({ move: end, score: base });
  const seen = new Set<string>();
  for (const card of h.hand) {
    if (cardCost(card) < 0 || cardCost(card) > h.energy) continue;
    const key = `${card.id}${card.up ? "+" : ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const d = CARDS[card.id];
    const targets: (number | undefined)[] =
      d.target === "enemy" ? c.enemies.filter((e) => e.hp > 0).map((e) => e.uid) : d.target === "ally" ? c.heroes.map((x, i) => (x.down ? -1 : i)).filter((i) => i >= 0) : d.target === "downed" ? c.heroes.map((x, i) => (x.down ? i : -1)).filter((i) => i >= 0) : [undefined];
    for (const target of targets) {
      if (!canPlay(s, seat, card.uid, target)) continue;
      const next = applyAction(s, { type: "PLAY", seat, uid: card.uid, target });
      // 에너지를 아끼는 쪽이 조금 낫다(같은 결과면 싼 카드)
      const score = evaluate(next) - cardCost(card) * 0.4 + (d.type === "power" && c.round <= 2 ? 3 : 0);
      out.push({ move: { type: "PLAY", seat, uid: card.uid, target }, score });
    }
  }
  return out;
}

function mapScore(s: GameState, kind: string): number {
  const hp = avgHpFrac(s);
  const torchLow = s.torch <= 2;
  switch (kind) {
    case "combat":
      return 5 - (hp < 0.4 ? 3 : 0);
    case "elite":
      return hp > 0.8 ? 7 : hp > 0.6 ? 3 : -6;
    case "event":
      return 4.5;
    case "treasure":
      return 6 + (torchLow ? 4 : 0);
    case "campfire":
      return (hp < 0.5 ? 10 : hp < 0.7 ? 6.5 : 3) + (torchLow ? 3 : 0);
    case "shop":
      return avgGold(s) >= 80 ? 6.5 : avgGold(s) >= 50 ? 4 : 1;
    default:
      return 5;
  }
}

function eventChoice(s: GameState): number {
  const hp = avgHpFrac(s);
  switch (s.event) {
    case "altar":
      return hp > 0.6 ? 0 : 1;
    case "camp":
      return s.torch <= 3 ? 1 : hp < 0.65 ? 0 : 1;
    case "ghost":
      return avgGold(s) >= 30 ? 0 : 1;
    case "spring":
      return avgGold(s) >= 20 && hp > 0.85 ? 1 : 0;
    case "web":
      return s.torch >= 5 && hp < 0.7 ? 0 : 1;
    case "chest":
      return hp > 0.55 ? 0 : 1;
    case "lost":
      return 0;
    case "brazier":
      return s.torch <= 4 && hp > 0.45 ? 0 : 1;
    case "gambler":
      return avgGold(s) >= 25 ? 0 : 1;
    default:
      return 0;
  }
}

function cardWorth(s: GameState, seat: Seat, id: string): number {
  const d = CARDS[id];
  const deck = s.heroes[seat].deck;
  let v = d.value;
  const copies = deck.filter((c) => c.id === id).length;
  v -= copies * 1.2;
  if (d.type === "power" && deck.some((c) => CARDS[c.id].type === "power" && c.id === id)) v -= 2;
  if (deck.length > 20) v -= 1;
  return v;
}

function bestSmith(s: GameState, seat: Seat): CardInst | null {
  const deck = s.heroes[seat].deck.filter((c) => !c.up && CARDS[c.id].type !== "curse");
  if (!deck.length) return null;
  return deck.reduce((a, b) => (CARDS[b.id].value > CARDS[a.id].value ? b : a));
}

function rngFrom(s: GameState, seat: Seat): () => number {
  let x = (s.seed ^ (s.stage * 2654435761) ^ (seat * 40503) ^ (s.fxSeq * 97)) >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 레벨별 전투 실수 확률(낼 수 있는 카드 중 아무거나). */
const COMBAT_MISTAKE = [0, 0.4, 0.32, 0.25, 0.19, 0.14, 0.1, 0.06, 0.03, 0.01, 0];

const CLASS_PREF: ClassId[] = ["knight", "cleric", "mage", "blade"];

export function chooseBotAction(s: GameState, seat: Seat, level: BotLevel, rng: () => number = rngFrom(s, seat)): EngineAction | null {
  if (!botHasWork(s, seat)) return null;
  switch (s.phase) {
    case "pick": {
      const free = CLASS_PREF.filter((c) => !s.heroes.some((h) => h.cls === c));
      if (!free.length) return null;
      const cls = rng() < 0.5 ? free[0] : free[Math.floor(rng() * free.length)];
      return { type: "PICK", seat, cls };
    }
    case "map": {
      const doors = s.doors[s.step] ?? [];
      const cands = doors.map((k, i) => ({ move: i, score: mapScore(s, k) }));
      return { type: "VOTE", seat, stage: s.stage, choice: pickByLevel(cands, level, rng) };
    }
    case "relic": {
      const cands = s.relicOffer.map((r, i) => ({ move: i, score: RELICS[r].value }));
      return { type: "VOTE", seat, stage: s.stage, choice: pickByLevel(cands, level, rng) };
    }
    case "event": {
      const want = eventChoice(s);
      const cands = [0, 1].map((i) => ({ move: i, score: i === want ? 5 : 1 }));
      return { type: "VOTE", seat, stage: s.stage, choice: pickByLevel(cands, level, rng) };
    }
    case "combat": {
      // 협동 게임이라 '턴을 그냥 넘기는' 실수는 너무 치명적 — 낮은 레벨의 실수는 엉뚱한 카드·대상 고르기로만.
      const cands = combatCandidates(s, seat);
      const plays = cands.filter((c) => c.move.type === "PLAY");
      if (plays.length && rng() < COMBAT_MISTAKE[Math.max(1, Math.min(10, Math.round(level)))]) return plays[Math.floor(rng() * plays.length)].move;
      return cands.reduce((a, b) => (b.score > a.score ? b : a)).move;
    }
    case "reward": {
      const offer = s.offers[seat] ?? [];
      const cands: ScoredCandidate<number>[] = offer.map((c, i) => ({ move: i, score: cardWorth(s, seat, c.id) }));
      cands.push({ move: -1, score: 2.5 });
      return { type: "REWARD", seat, stage: s.stage, pick: pickByLevel(cands, level, rng) };
    }
    case "campfire": {
      const h = s.heroes[seat];
      const frac = h.hp / h.maxHp;
      const beforeBoss = s.step >= 3;
      const othersWood = s.camp.some((x) => x === "wood");
      if (frac < (beforeBoss ? 0.7 : 0.55)) return { type: "CAMP", seat, stage: s.stage, choice: "rest" };
      if (s.torch <= 3 && !othersWood) return { type: "CAMP", seat, stage: s.stage, choice: "wood" };
      const c = bestSmith(s, seat);
      if (c) return { type: "CAMP", seat, stage: s.stage, choice: "smith", uid: c.uid };
      return { type: "CAMP", seat, stage: s.stage, choice: "rest" };
    }
    case "shop": {
      const sh = s.shop![seat];
      const h = s.heroes[seat];
      if (s.torch <= 3 && h.gold >= TUNING.priceTorch && s.shopTorchBought < TUNING.shopTorchLimit && s.torch < s.torchMax) return { type: "SHOP", seat, stage: s.stage, item: "torch" };
      if (!sh.bandage && h.hp / h.maxHp < 0.55 && h.gold >= TUNING.priceBandage) return { type: "SHOP", seat, stage: s.stage, item: "bandage" };
      const buys = sh.items.map((it, i) => ({ it, i })).filter(({ it }) => !it.sold && it.price <= h.gold).sort((a, b) => cardWorth(s, seat, b.it.card.id) - cardWorth(s, seat, a.it.card.id));
      if (buys.length && cardWorth(s, seat, buys[0].it.card.id) >= 5 && (level >= 4 || rng() < 0.6)) return { type: "SHOP", seat, stage: s.stage, item: "card", idx: buys[0].i };
      if (!sh.removed && h.gold >= TUNING.priceRemove) {
        const junk = h.deck.find((c) => CARDS[c.id].type === "curse") ?? h.deck.find((c) => CARDS[c.id].rarity === "basic" && CARDS[c.id].value <= 1 && !c.up);
        if (junk) return { type: "SHOP", seat, stage: s.stage, item: "remove", uid: junk.uid };
      }
      return { type: "SHOP", seat, stage: s.stage, item: "done" };
    }
    default:
      return null;
  }
}
