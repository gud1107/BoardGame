/**
 * 횃불 원정대 — 순수 엔진 (락스텝: 모든 기기가 같은 시드·같은 행동 순서로 같은 상태를 재현).
 *
 * 협동 로그라이크 덱빌딩. 1~4명이 각자 영웅을 골라 3층(짧게 2층) 던전을 내려가요.
 * 층마다 문을 하나씩 골라 열고(모두 투표), 전투는 라운드제 — 영웅들이 자기 덱의
 * 카드로 스스로 싸우고(bot.ts가 고른 PLAY/END_TURN), 모두 턴을 마치면 적이 예고한 행동을 한꺼번에 해요. 방에 들어갈 때마다 🔥 횃불이
 * 1 줄고, 횃불이 없으면 어둠(모두 HP −4 · 적 힘 +2). 마지막 층 보스를 쓰러뜨리면 승리,
 * 한 전투에서 모두 쓰러지면 패배.
 *
 * 규칙 문서: boardGameRule/횃불원정대/횃불원정대.md
 */

import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import {
  BIOMES,
  CARDS,
  CLASSES,
  CLASS_IDS,
  EAT_TORCH,
  ENEMIES,
  EVENTS,
  RELICS,
  RELIC_IDS,
  TUNING,
  type CardDef,
  type ClassId,
  type EnemyMove,
  type Fx,
  type PowerId,
  type RelicId,
  type RoomKind,
} from "./content";

export type Seat = number;
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;

export interface GameOptions {
  length: "full" | "short";
}
export const DEFAULT_OPTIONS: GameOptions = { length: "full" };
/** 영웅들이 스스로 싸우므로 보통은 닿지 않는 안전장치 — 진행 담당 기기가 멈췄을 때만 라운드를 넘긴다. */
export const COMBAT_GUARD_MS = 90_000;

export type Phase = "pick" | "map" | "combat" | "reward" | "relic" | "event" | "campfire" | "shop" | "ended";

export interface CardInst {
  uid: number;
  id: string;
  up: boolean;
}

export interface HeroState {
  cls: ClassId | null;
  hp: number;
  maxHp: number;
  gold: number;
  deck: CardInst[];
}

export interface Intent {
  move: number;
  /** 단일 공격 대상 좌석(예고). 도발이 있으면 실제로는 도발한 영웅이 맞아요. */
  target: Seat | null;
}

export interface EnemyState {
  uid: number;
  id: string;
  hp: number;
  maxHp: number;
  block: number;
  str: number;
  weak: number;
  vuln: number;
  burn: number;
  stun: boolean;
  moveIdx: number;
  intent: Intent | null;
  /** 영웅 수에 맞춘 공격력 배수(단일 공격 / 전체 공격). */
  atkMul: number;
  allMul: number;
}

export interface CombatHero {
  hand: CardInst[];
  draw: CardInst[];
  discard: CardInst[];
  exhaust: CardInst[];
  energy: number;
  block: number;
  str: number;
  weak: number;
  vuln: number;
  taunt: boolean;
  powers: Partial<Record<PowerId, number>>;
  ended: boolean;
  down: boolean;
}

export interface Combat {
  kind: RoomKind;
  enemies: EnemyState[];
  heroes: CombatHero[];
  round: number;
  dark: boolean;
}

export interface ShopItem {
  card: CardInst;
  price: number;
  sold: boolean;
}
export interface ShopState {
  items: ShopItem[];
  removed: boolean;
  bandage: boolean;
  done: boolean;
}

export type CampChoice = "rest" | "smith" | "wood";

/** 화면 연출·소리용 사건. ref: "h0" = 0번 영웅, "e12" = uid 12 적. */
export type FxEvent =
  | { t: "play"; seat: Seat; card: string; up: boolean; target?: string }
  | { t: "hit"; to: string; n: number; blocked: number; from?: string }
  | { t: "block"; to: string; n: number }
  | { t: "heal"; to: string; n: number }
  | { t: "status"; to: string; s: "burn" | "weak" | "vuln" | "str" | "stun" | "taunt" | "power" | "energy" | "draw" | "cleanse"; n: number }
  | { t: "burnTick"; to: string; n: number }
  | { t: "die"; to: string }
  | { t: "down"; to: string }
  | { t: "revive"; to: string }
  | { t: "phoenix"; to: string }
  | { t: "summon"; to: string }
  | { t: "act"; from: string; move: string }
  | { t: "torch"; n: number }
  | { t: "dark" }
  | { t: "enemyTurn" }
  | { t: "round"; n: number }
  | { t: "combat"; kind: RoomKind }
  | { t: "win"; kind: RoomKind }
  | { t: "lose" }
  | { t: "gold"; n: number }
  | { t: "relic"; id: RelicId }
  | { t: "door"; kind: RoomKind }
  | { t: "floor"; n: number }
  | { t: "pick"; seat: Seat; cls: ClassId }
  | { t: "vote"; seat: Seat }
  | { t: "reward"; seat: Seat; card: string | null }
  | { t: "camp"; seat: Seat; choice: CampChoice }
  | { t: "buy"; seat: Seat; what: string }
  | { t: "event"; id: string; option: number; good: boolean }
  | { t: "endTurn"; seat: Seat }
  | { t: "victory" };

export interface Outcome {
  won: boolean;
  floor: number;
  rooms: number;
}

export interface GameState {
  seed: number;
  rng: number;
  /** 시간 제한이 새로 시작될 때마다 +1 (투표·라운드·보상…). */
  stage: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  heroes: HeroState[];
  torch: number;
  torchMax: number;
  relics: RelicId[];
  phoenixUsed: boolean;
  /** 이번 원정의 층 순서(BIOMES 인덱스). */
  floorPlan: number[];
  floorIdx: number;
  step: number;
  /** 이번 층의 방 문: step마다 문 목록. 마지막 step은 수문장/보스 하나. */
  doors: RoomKind[][];
  votes: (number | null)[];
  room: RoomKind | null;
  combat: Combat | null;
  offers: (CardInst[] | null)[];
  relicOffer: RelicId[];
  event: string | null;
  eventsSeen: string[];
  camp: (CampChoice | null)[];
  shop: ShopState[] | null;
  shopTorchBought: number;
  roomsEntered: number;
  log: string[];
  fx: FxEvent[];
  fxSeq: number;
  idleStreak: number[];
  acted: boolean[];
  outcome: Outcome | null;
  tally: StatTally;
  nextUid: number;
}

export type EngineAction =
  | { type: "PICK"; seat: Seat; cls: ClassId }
  | { type: "VOTE"; seat: Seat; stage: number; choice: number }
  | { type: "PLAY"; seat: Seat; uid: number; target?: number }
  | { type: "END_TURN"; seat: Seat; round: number }
  | { type: "REWARD"; seat: Seat; stage: number; pick: number }
  | { type: "CAMP"; seat: Seat; stage: number; choice: CampChoice; uid?: number }
  | { type: "SHOP"; seat: Seat; stage: number; item: "card" | "remove" | "bandage" | "torch" | "done"; idx?: number; uid?: number }
  | { type: "TIMEOUT"; stage: number };

// ── RNG ────────────────────────────────────────────────────

function rnd(s: GameState): number {
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function rint(s: GameState, n: number): number {
  return Math.floor(rnd(s) * n);
}
function shuffle<T>(s: GameState, arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rint(s, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── 카드 ───────────────────────────────────────────────────

export function cardDef(id: string): CardDef {
  return CARDS[id];
}
export function cardCost(c: CardInst): number {
  const d = CARDS[c.id];
  return c.up && d.upCost !== undefined ? d.upCost : d.cost;
}
export function cardFx(c: CardInst): Fx[] {
  const d = CARDS[c.id];
  return c.up && d.up ? d.up : d.fx;
}
export function cardExhausts(c: CardInst): boolean {
  const d = CARDS[c.id];
  return !!d.exhaust && !(c.up && d.upKeep);
}
export function cardName(c: CardInst): string {
  return `${CARDS[c.id].name}${c.up ? "+" : ""}`;
}

function fxText(f: Fx): string {
  switch (f.k) {
    case "dmg":
      return f.hits ? `피해 ${f.n}×${f.hits}` : `피해 ${f.n}`;
    case "dmgRandom":
      return `무작위 적에게 피해 ${f.n}×${f.hits}`;
    case "bash":
      return "내 방어만큼 피해";
    case "detonate":
      return `화상×${f.mult} 피해 (화상 제거)`;
    case "block":
      return `방어 ${f.n}`;
    case "blockT":
      return `방어 ${f.n} 주기`;
    case "blockAll":
      return `모두 방어 ${f.n}`;
    case "heal":
      return `회복 ${f.n}`;
    case "healAll":
      return `모두 회복 ${f.n}`;
    case "draw":
      return `카드 ${f.n}장 뽑기`;
    case "energy":
      return `에너지 +${f.n}`;
    case "giveEnergy":
      return `에너지 +${f.n} 주기`;
    case "allyDraw":
      return `카드 ${f.n}장 뽑게 하기`;
    case "burn":
      return `🔥화상 ${f.n}`;
    case "weak":
      return `🌀약화 ${f.n}`;
    case "vuln":
      return `🎯취약 ${f.n}`;
    case "stun":
      return "💫기절 (다음 행동 취소)";
    case "str":
      return `💪힘 +${f.n}`;
    case "strAll":
      return `모두 💪힘 +${f.n}`;
    case "taunt":
      return "📣도발 (이번 라운드 공격을 내가 받음)";
    case "revive":
      return `쓰러진 동료를 HP ${f.n}로 일으키기`;
    case "power":
      return `지속: ${powerText(f.id, f.n)}`;
    case "torch":
      return `🔥횃불 +${f.n}`;
    case "cleanse":
      return "약화·취약 제거";
    case "selfDmg":
      return `내 HP −${f.n}`;
  }
}
function powerText(id: PowerId, n: number): string {
  switch (id) {
    case "ironWill":
      return `턴 종료 시 방어 ${n}`;
    case "thorns":
      return `맞으면 반격 ${n}`;
    case "shadowStep":
      return `라운드마다 +${n}장`;
    case "bladeStorm":
      return `라운드 시작 모든 적 피해 ${n}`;
    case "flameHeart":
      return `화상 걸 때 +${n}`;
    case "sanctuary":
      return `턴 종료 시 가장 약한 동료 회복 ${n}`;
  }
}

const TARGET_WORD: Record<CardDef["target"], string> = { enemy: "적 1", allEnemies: "모든 적", self: "", ally: "동료 1", downed: "쓰러진 동료", none: "" };

/** 카드 설명 한 줄 — 효과 데이터에서 만든다(룰북·화면·툴팁 공용). */
export function cardText(c: CardInst): string {
  const d = CARDS[c.id];
  if (d.type === "curse") return "낼 수 없어요. 손패만 차지해요.";
  const tw = TARGET_WORD[d.target];
  const body = cardFx(c).map(fxText).join(" · ");
  const ex = cardExhausts(c) ? " · 소멸" : "";
  return `${tw ? `${tw}: ` : ""}${body}${ex}`;
}

// ── 시작 ───────────────────────────────────────────────────

export function startGame(seatCount: number, seed: number, options: GameOptions = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(seatCount)));
  return {
    seed,
    rng: seed >>> 0,
    stage: 1,
    seatCount: n,
    options: { ...DEFAULT_OPTIONS, ...options },
    phase: "pick",
    heroes: Array.from({ length: n }, () => ({ cls: null, hp: 0, maxHp: 0, gold: 0, deck: [] })),
    torch: TUNING.torchStart,
    torchMax: TUNING.torchMax,
    relics: [],
    phoenixUsed: false,
    floorPlan: options.length === "short" ? [0, 1] : [0, 1, 2],
    floorIdx: 0,
    step: 0,
    doors: [],
    votes: Array(n).fill(null),
    room: null,
    combat: null,
    offers: Array(n).fill(null),
    relicOffer: [],
    event: null,
    eventsSeen: [],
    camp: Array(n).fill(null),
    shop: null,
    shopTorchBought: 0,
    roomsEntered: 0,
    log: ["🔥 원정대가 던전 입구에 모였어요. 영웅을 골라 주세요."],
    fx: [],
    fxSeq: 0,
    idleStreak: Array(n).fill(0),
    acted: Array(n).fill(false),
    outcome: null,
    tally: {},
    nextUid: 1,
  };
}

function newCard(s: GameState, id: string, up = false): CardInst {
  return { uid: s.nextUid++, id, up };
}

function log(s: GameState, line: string) {
  s.log = [...s.log, line].slice(-40);
}

function bumpStage(s: GameState) {
  s.stage += 1;
  s.acted = Array(s.seatCount).fill(false);
}

export function biomeOf(s: Pick<GameState, "floorPlan" | "floorIdx">) {
  return BIOMES[s.floorPlan[s.floorIdx] ?? 0];
}
export function isLastFloor(s: Pick<GameState, "floorPlan" | "floorIdx">) {
  return s.floorIdx >= s.floorPlan.length - 1;
}
export function torchbearer(s: Pick<GameState, "roomsEntered" | "seatCount">): Seat {
  return s.roomsEntered % s.seatCount;
}
export function has(s: Pick<GameState, "relics">, r: RelicId) {
  return s.relics.includes(r);
}

// ── 층·방 ──────────────────────────────────────────────────

function genFloor(s: GameState): RoomKind[][] {
  const last = isLastFloor(s);
  const weights: [RoomKind, number][] = [
    ["combat", 40],
    ["event", 20],
    ["treasure", 9],
    ["campfire", 12],
    ["shop", 9],
    ["elite", 13],
  ];
  const pickKind = (exclude: RoomKind[], allowElite: boolean): RoomKind => {
    const pool = weights.filter(([k]) => !exclude.includes(k) && (allowElite || k !== "elite"));
    const total = pool.reduce((a, [, w]) => a + w, 0);
    let r = rnd(s) * total;
    for (const [k, w] of pool) {
      r -= w;
      if (r < 0) return k;
    }
    return pool[0][0];
  };
  const steps: RoomKind[][] = [];
  // step 0: 전투 하나 + 가벼운 방 하나
  steps.push(shuffle(s, ["combat", pickKind(["combat", "elite", "campfire", "shop"], false)]));
  for (let st = 1; st <= 3; st++) {
    const doors: RoomKind[] = [];
    if (st === 3) doors.push("campfire");
    if (st === 1) doors.push("combat");
    while (doors.length < 3) doors.push(pickKind(doors, true));
    steps.push(shuffle(s, doors));
  }
  // 층마다 상인 한 번은 보이게
  if (!steps.slice(1, 4).some((d) => d.includes("shop"))) {
    const d = steps[2];
    const i = d.findIndex((k) => k !== "combat" && k !== "elite");
    d[i >= 0 ? i : 2] = "shop";
  }
  steps.push([last ? "boss" : "guardian"]);
  return steps;
}

function beginFloor(s: GameState, idx: number) {
  s.floorIdx = idx;
  s.step = 0;
  s.doors = genFloor(s);
  s.phase = "map";
  s.room = null;
  s.votes = Array(s.seatCount).fill(null);
  s.fx.push({ t: "floor", n: idx + 1 });
  const b = biomeOf(s);
  log(s, `${b.emoji} ${idx + 1}층 「${b.name}」에 들어섰어요.`);
  bumpStage(s);
}

function toMap(s: GameState) {
  s.step += 1;
  s.phase = "map";
  s.room = null;
  s.event = null;
  s.shop = null;
  s.combat = null;
  s.votes = Array(s.seatCount).fill(null);
  bumpStage(s);
}

function alive(s: GameState): Seat[] {
  return s.heroes.map((_, i) => i);
}

function hurtOutside(s: GameState, seat: Seat, n: number) {
  const h = s.heroes[seat];
  const before = h.hp;
  h.hp = Math.max(1, h.hp - n);
  if (before - h.hp > 0) s.fx.push({ t: "hit", to: `h${seat}`, n: before - h.hp, blocked: 0 });
}
function healHero(s: GameState, seat: Seat, n: number): number {
  const h = s.heroes[seat];
  const before = h.hp;
  h.hp = Math.min(h.maxHp, h.hp + Math.max(0, n));
  const got = h.hp - before;
  if (got > 0) s.fx.push({ t: "heal", to: `h${seat}`, n: got });
  return got;
}
function addTorch(s: GameState, n: number) {
  const before = s.torch;
  s.torch = Math.max(0, Math.min(s.torchMax, s.torch + n));
  if (s.torch !== before) s.fx.push({ t: "torch", n: s.torch - before });
}
function addGold(s: GameState, seat: Seat, n: number) {
  const g = has(s, "pouch") && n > 0 ? Math.round(n * 1.5) : n;
  s.heroes[seat].gold = Math.max(0, s.heroes[seat].gold + g);
  s.fx.push({ t: "gold", n: g });
}

function enterRoom(s: GameState, kind: RoomKind) {
  s.roomsEntered += 1;
  s.room = kind;
  s.fx.push({ t: "door", kind });
  let dark = false;
  const free = has(s, "candle") && s.roomsEntered % 3 === 0;
  if (free) log(s, "🕯️ 영원의 양초 덕분에 횃불을 아꼈어요.");
  else if (s.torch > 0) addTorch(s, -1);
  else {
    dark = true;
    s.fx.push({ t: "dark" });
    log(s, `🌑 횃불이 없어요! 어둠 속에서 모두 HP −${TUNING.darkHpLoss}.`);
    for (const seat of alive(s)) hurtOutside(s, seat, TUNING.darkHpLoss);
  }
  const b = biomeOf(s);
  switch (kind) {
    case "combat": {
      const enc = b.normals[rint(s, b.normals.length)];
      // 3~4명이면 가장 약한 적이 하나 더 나와요(공격 횟수가 인원에 맞게 늘도록)
      const extra = s.seatCount >= TUNING.extraEnemyFrom ? [enc.reduce((a, id) => (ENEMIES[id].hp < ENEMIES[a].hp ? id : a))] : [];
      startCombat(s, kind, [...enc, ...extra], dark);
      return;
    }
    case "elite":
      startCombat(s, kind, [b.elites[rint(s, b.elites.length)]], dark);
      return;
    case "guardian":
      startCombat(s, kind, [b.guardian], dark);
      return;
    case "boss":
      startCombat(s, kind, ["eater"], dark);
      return;
    case "treasure": {
      for (const seat of alive(s)) addGold(s, seat, TUNING.treasureGold);
      addTorch(s, TUNING.treasureTorch);
      log(s, `💰 보물 상자! 모두 골드 +${TUNING.treasureGold} · 🔥 횃불 +${TUNING.treasureTorch}`);
      toMap(s);
      return;
    }
    case "campfire":
      s.phase = "campfire";
      s.camp = Array(s.seatCount).fill(null);
      log(s, "🏕️ 모닥불 — 각자 휴식 · 연마 · 장작 중 하나를 골라요.");
      bumpStage(s);
      return;
    case "shop":
      openShop(s);
      return;
    case "event": {
      const pool = EVENTS.filter((e) => !s.eventsSeen.includes(e.id));
      const ev = (pool.length ? pool : EVENTS)[rint(s, pool.length ? pool.length : EVENTS.length)];
      s.event = ev.id;
      s.eventsSeen = [...s.eventsSeen, ev.id];
      s.phase = "event";
      s.votes = Array(s.seatCount).fill(null);
      log(s, `${ev.emoji} 사건: ${ev.name}`);
      bumpStage(s);
      return;
    }
  }
}

// ── 전투 ───────────────────────────────────────────────────

function spawnEnemy(s: GameState, id: string, kind: RoomKind): EnemyState {
  const def = ENEMIES[id];
  const n = s.seatCount;
  let hp = def.hp * TUNING.hpMul[n];
  if (id === "mimic") hp *= 1 + 0.45 * s.floorIdx;
  if (id === "eater" && s.options.length === "short") hp *= 0.8;
  if (kind === "boss" && id === "shade") hp *= 1;
  hp = Math.max(1, Math.round(hp));
  return {
    uid: s.nextUid++,
    id,
    hp,
    maxHp: hp,
    block: 0,
    str: 0,
    weak: 0,
    vuln: 0,
    burn: 0,
    stun: false,
    moveIdx: def.pattern === "cycle" && !def.boss && kind === "combat" ? rint(s, def.moves.length) : 0,
    intent: null,
    atkMul: TUNING.atkMul[n] * (id === "mimic" ? 1 + 0.25 * s.floorIdx : 1),
    allMul: TUNING.allMul[n],
  };
}

function startCombat(s: GameState, kind: RoomKind, enemyIds: string[], dark: boolean) {
  const enemies = enemyIds.map((id) => spawnEnemy(s, id, kind));
  const heroes: CombatHero[] = s.heroes.map((h) => ({
    hand: [],
    draw: shuffle(s, h.deck.map((c) => ({ ...c }))),
    discard: [],
    exhaust: [],
    energy: 0,
    block: 0,
    str: has(s, "whetstone") ? 1 : 0,
    weak: 0,
    vuln: 0,
    taunt: false,
    powers: {},
    ended: false,
    down: false,
  }));
  s.combat = { kind, enemies, heroes, round: 0, dark };
  for (const e of enemies) {
    if (dark) e.str += ENEMIES[e.id].boss ? TUNING.darkBossStr : TUNING.darkEnemyStr;
    if (has(s, "prophecy")) e.vuln = 2;
    rollIntent(s, e, true);
  }
  s.phase = "combat";
  s.fx.push({ t: "combat", kind });
  const names = enemies.map((e) => `${ENEMIES[e.id].emoji}${ENEMIES[e.id].name}`).join(", ");
  log(s, `${kind === "boss" ? "🌑 최종 보스" : kind === "guardian" ? "🚪 수문장" : kind === "elite" ? "💀 정예" : "⚔️ 전투"}: ${names}${dark ? " (🌑 어둠: 적 힘↑)" : ""}`);
  startRound(s);
}

function aliveEnemies(c: Combat): EnemyState[] {
  return c.enemies.filter((e) => e.hp > 0);
}
function aliveHeroSeats(c: Combat): Seat[] {
  return c.heroes.map((h, i) => (h.down ? -1 : i)).filter((i) => i >= 0);
}

function rollIntent(s: GameState, e: EnemyState, first = false) {
  const def = ENEMIES[e.id];
  if (!first) {
    if (def.pattern === "cycle") e.moveIdx = (e.moveIdx + 1) % def.moves.length;
    else {
      let next = rint(s, def.moves.length);
      if (next === e.moveIdx && def.moves.length > 1 && rnd(s) < 0.6) next = (next + 1) % def.moves.length;
      e.moveIdx = next;
    }
  } else if (def.pattern === "random") e.moveIdx = rint(s, def.moves.length);
  const mv = def.moves[e.moveIdx];
  let target: Seat | null = null;
  if (s.combat && mv.atk && !mv.all) {
    const seats = aliveHeroSeats(s.combat);
    target = seats.length ? seats[rint(s, seats.length)] : null;
  } else if (s.combat && (mv.weak || mv.vuln) && !mv.debuffAll) {
    const seats = aliveHeroSeats(s.combat);
    target = seats.length ? seats[rint(s, seats.length)] : null;
  }
  e.intent = { move: e.moveIdx, target };
}

function drawCards(s: GameState, seat: Seat, n: number) {
  const h = s.combat!.heroes[seat];
  let got = 0;
  for (let i = 0; i < n; i++) {
    if (h.hand.length >= TUNING.maxHand) break;
    if (h.draw.length === 0) {
      if (h.discard.length === 0) break;
      h.draw = shuffle(s, h.discard);
      h.discard = [];
    }
    h.hand.push(h.draw.pop()!);
    got++;
  }
  return got;
}

function startRound(s: GameState) {
  const c = s.combat!;
  c.round += 1;
  s.fx.push({ t: "round", n: c.round });
  for (let seat = 0; seat < c.heroes.length; seat++) {
    const h = c.heroes[seat];
    if (h.down) {
      h.ended = true;
      continue;
    }
    h.block = 0;
    h.taunt = false;
    h.ended = false;
    h.energy = TUNING.energy + (c.round === 1 && has(s, "battery") ? 1 : 0);
    drawCards(s, seat, TUNING.handSize + (c.round === 1 && has(s, "backpack") ? 2 : 0) + (h.powers.shadowStep ?? 0));
  }
  if (has(s, "angel")) {
    const seats = aliveHeroSeats(c);
    if (seats.length) {
      const low = seats.reduce((a, b) => (s.heroes[b].hp < s.heroes[a].hp ? b : a));
      gainBlock(s, low, 5);
    }
  }
  for (let seat = 0; seat < c.heroes.length; seat++) {
    const storm = c.heroes[seat].powers.bladeStorm;
    if (!storm || c.heroes[seat].down) continue;
    for (const e of aliveEnemies(c)) damageEnemy(s, seat, e, storm, true);
  }
  bumpStage(s);
  checkCombatEnd(s);
}

function gainBlock(s: GameState, seat: Seat, n: number) {
  const h = s.combat!.heroes[seat];
  if (h.down || n <= 0) return;
  h.block += n;
  s.fx.push({ t: "block", to: `h${seat}`, n });
  s.tally = tallyAdd(s.tally, seat, "blockGained", n);
}

/** 영웅 → 적 피해. raw=true면 힘·약화 무시(칼날 폭풍·반격·화상). */
function damageEnemy(s: GameState, seat: Seat, e: EnemyState, base: number, raw = false): number {
  if (e.hp <= 0) return 0;
  const h = s.combat!.heroes[seat];
  let n = raw ? base : base + h.str;
  if (!raw && h.weak > 0) n = Math.floor(n * 0.75);
  if (e.vuln > 0) n = Math.floor(n * 1.5);
  n = Math.max(0, n);
  const blocked = Math.min(e.block, n);
  e.block -= blocked;
  const dealt = Math.min(e.hp, n - blocked);
  e.hp -= n - blocked;
  s.fx.push({ t: "hit", to: `e${e.uid}`, n: n - blocked, blocked, from: `h${seat}` });
  s.tally = tallyAdd(s.tally, seat, "damage", dealt);
  s.tally = tallyMax(s.tally, seat, "maxHit", n - blocked);
  if (e.hp <= 0) {
    e.hp = 0;
    e.block = 0;
    e.burn = 0;
    s.fx.push({ t: "die", to: `e${e.uid}` });
    s.tally = tallyAdd(s.tally, seat, "kills");
    log(s, `💀 ${ENEMIES[e.id].emoji}${ENEMIES[e.id].name} 처치!`);
  }
  return dealt;
}

function applyBurn(s: GameState, seat: Seat, e: EnemyState, n: number) {
  if (e.hp <= 0) return;
  const extra = s.combat!.heroes[seat].powers.flameHeart ?? 0;
  e.burn += n + extra;
  s.fx.push({ t: "status", to: `e${e.uid}`, s: "burn", n: n + extra });
}

function downHero(s: GameState, seat: Seat) {
  const c = s.combat!;
  const h = c.heroes[seat];
  if (has(s, "phoenix") && !s.phoenixUsed) {
    s.phoenixUsed = true;
    s.heroes[seat].hp = 12;
    s.fx.push({ t: "phoenix", to: `h${seat}` });
    log(s, `🪶 불사조 깃털이 타오르며 ${CLASSES[s.heroes[seat].cls!].name}이(가) 버텨 냈어요!`);
    return;
  }
  s.heroes[seat].hp = 0;
  h.down = true;
  h.ended = true;
  h.block = 0;
  h.discard.push(...h.hand);
  h.hand = [];
  s.fx.push({ t: "down", to: `h${seat}` });
  s.tally = tallyAdd(s.tally, seat, "downs");
  log(s, `😵 ${CLASSES[s.heroes[seat].cls!].emoji}${CLASSES[s.heroes[seat].cls!].name}이(가) 쓰러졌어요!`);
}

/** 적 → 영웅 피해. */
function damageHero(s: GameState, e: EnemyState, seat: Seat, base: number, all = false) {
  const c = s.combat!;
  const h = c.heroes[seat];
  if (h.down) return;
  let n = Math.round(base * (all ? e.allMul : e.atkMul)) + e.str;
  if (e.weak > 0) n = Math.floor(n * 0.75);
  if (h.vuln > 0) n = Math.floor(n * 1.5);
  n = Math.max(0, n);
  const blocked = Math.min(h.block, n);
  h.block -= blocked;
  const hp = s.heroes[seat];
  const lost = Math.min(hp.hp, n - blocked);
  hp.hp -= lost;
  s.fx.push({ t: "hit", to: `h${seat}`, n: n - blocked, blocked, from: `e${e.uid}` });
  s.tally = tallyAdd(s.tally, seat, "damageTaken", lost);
  s.tally = tallyAdd(s.tally, seat, "blocked", blocked);
  const thorns = h.powers.thorns;
  if (thorns && e.hp > 0) damageEnemy(s, seat, e, thorns, true);
  if (hp.hp <= 0) downHero(s, seat);
}

function checkCombatEnd(s: GameState): boolean {
  const c = s.combat;
  if (!c || s.phase !== "combat") return false;
  if (aliveEnemies(c).length === 0) {
    winCombat(s);
    return true;
  }
  if (aliveHeroSeats(c).length === 0) {
    s.fx.push({ t: "lose" });
    log(s, "🕯️ 마지막 영웅마저 쓰러졌어요… 원정 실패.");
    endGame(s, false);
    return true;
  }
  return false;
}

function endGame(s: GameState, won: boolean) {
  s.phase = "ended";
  s.outcome = { won, floor: s.floorIdx + 1, rooms: s.roomsEntered };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyMax(s.tally, seat, "maxDeck", s.heroes[seat].deck.length);
  }
  if (won) s.fx.push({ t: "victory" });
  bumpStage(s);
}

function rollOffer(s: GameState, seat: Seat, rareChance: number, count = 3): CardInst[] {
  const cls = s.heroes[seat].cls!;
  const pool = Object.values(CARDS).filter((d) => (d.cls === cls || d.cls === "neutral") && (d.rarity === "common" || d.rarity === "rare"));
  const out: string[] = [];
  let guard = 0;
  while (out.length < count && guard++ < 100) {
    const wantRare = rnd(s) < rareChance;
    const sub = pool.filter((d) => (wantRare ? d.rarity === "rare" : d.rarity === "common") && !out.includes(d.id) && (d.cls !== "neutral" || rnd(s) < 0.35));
    if (!sub.length) continue;
    out.push(sub[rint(s, sub.length)].id);
  }
  return out.map((id) => newCard(s, id));
}

function offerRelics(s: GameState, n = 3): RelicId[] {
  const pool = RELIC_IDS.filter((r) => !s.relics.includes(r));
  return shuffle(s, pool).slice(0, n);
}

function winCombat(s: GameState) {
  const c = s.combat!;
  const kind = c.kind;
  s.fx.push({ t: "win", kind });
  for (let seat = 0; seat < s.seatCount; seat++) {
    if (c.heroes[seat].down) {
      const frac = has(s, "herbs") ? 0.5 : TUNING.reviveFrac;
      s.heroes[seat].hp = Math.max(1, Math.round(s.heroes[seat].maxHp * frac));
      s.fx.push({ t: "revive", to: `h${seat}` });
      log(s, `🤝 동료를 부축해 일으켰어요 (${CLASSES[s.heroes[seat].cls!].name} HP ${s.heroes[seat].hp}) · 🔥 횃불 −1`);
      addTorch(s, -1);
    }
  }
  if (has(s, "jerky")) for (const seat of alive(s)) healHero(s, seat, 5);
  if (has(s, "flint")) addTorch(s, 1);
  if (kind === "boss") {
    log(s, "🌅 어둠을 먹는 자가 무너졌어요! 던전에 빛이 돌아왔어요 — 원정 성공!");
    for (let seat = 0; seat < s.seatCount; seat++) s.tally = tallyAdd(s.tally, seat, "bossKills");
    s.combat = null;
    endGame(s, true);
    return;
  }
  const gold = kind === "guardian" ? TUNING.goldGuardian : kind === "elite" ? TUNING.goldElite : TUNING.goldNormal + rint(s, 6);
  for (const seat of alive(s)) addGold(s, seat, gold);
  if (kind === "elite") {
    addTorch(s, 1);
    for (let seat = 0; seat < s.seatCount; seat++) s.tally = tallyAdd(s.tally, seat, "elites");
  }
  if (kind === "guardian") for (let seat = 0; seat < s.seatCount; seat++) s.tally = tallyAdd(s.tally, seat, "guardians");
  const rare = kind === "guardian" ? 0.6 : kind === "elite" ? 0.4 : 0.18;
  s.offers = s.heroes.map((_, seat) => rollOffer(s, seat, rare));
  s.relicOffer = kind === "elite" || kind === "guardian" ? offerRelics(s) : [];
  log(s, `🏆 승리! 모두 골드 +${has(s, "pouch") ? Math.round(gold * 1.5) : gold}${kind === "elite" ? " · 🔥 횃불 +1" : ""} — 카드 보상을 골라요.`);
  s.combat = null;
  s.phase = "reward";
  bumpStage(s);
}

/** 보상 단계가 끝난 뒤 — 유물 투표 → 다음 층 또는 지도. */
function afterReward(s: GameState) {
  if (s.relicOffer.length) {
    s.phase = "relic";
    s.votes = Array(s.seatCount).fill(null);
    bumpStage(s);
    return;
  }
  afterRoom(s);
}

function afterRoom(s: GameState) {
  if (s.room === "guardian") {
    for (const seat of alive(s)) healHero(s, seat, Math.round(s.heroes[seat].maxHp * TUNING.guardianHealFrac));
    log(s, `🪜 계단을 내려가며 숨을 돌려요 — 모두 HP ${Math.round(TUNING.guardianHealFrac * 100)}% 회복.`);
    beginFloor(s, s.floorIdx + 1);
    return;
  }
  toMap(s);
}

export function moveOf(e: EnemyState): EnemyMove {
  return ENEMIES[e.id].moves[e.intent?.move ?? e.moveIdx];
}

/** 단일 공격이 실제로 향할 영웅 — 도발 > 예고 대상 > (쓰러졌으면) 살아 있는 아무나. */
export function attackTarget(c: Combat, e: EnemyState): Seat | null {
  const taunt = c.heroes.findIndex((h) => !h.down && h.taunt);
  if (taunt >= 0) return taunt;
  const t = e.intent?.target;
  if (t !== null && t !== undefined && !c.heroes[t]?.down) return t;
  const seats = aliveHeroSeats(c);
  return seats.length ? seats[0] : null;
}

function enemyPhase(s: GameState) {
  const c = s.combat!;
  s.fx.push({ t: "enemyTurn" });
  // 1) 화상
  for (const e of aliveEnemies(c)) {
    if (e.burn <= 0) continue;
    const n = e.burn;
    e.hp -= n;
    s.fx.push({ t: "burnTick", to: `e${e.uid}`, n });
    e.burn -= 1;
    if (e.hp <= 0) {
      e.hp = 0;
      e.burn = 0;
      s.fx.push({ t: "die", to: `e${e.uid}` });
      log(s, `🔥 ${ENEMIES[e.id].emoji}${ENEMIES[e.id].name}이(가) 불타 쓰러졌어요!`);
    }
  }
  if (checkCombatEnd(s)) return;
  // 2) 적 행동
  for (const e of [...c.enemies]) {
    if (e.hp <= 0 || s.phase !== "combat") continue;
    e.block = 0;
    if (e.stun) {
      e.stun = false;
      s.fx.push({ t: "act", from: `e${e.uid}`, move: "💫 기절해서 아무것도 못 했어요" });
      continue;
    }
    const mv = moveOf(e);
    s.fx.push({ t: "act", from: `e${e.uid}`, move: mv.name });
    if (mv.eatTorch) {
      if (s.torch > 0) {
        addTorch(s, -1);
        e.block += EAT_TORCH.block;
        s.fx.push({ t: "block", to: `e${e.uid}`, n: EAT_TORCH.block });
        log(s, "🌑 어둠을 먹는 자가 횃불을 삼켰어요! (🔥 −1)");
      } else {
        e.str += EAT_TORCH.str;
        s.fx.push({ t: "status", to: `e${e.uid}`, s: "str", n: EAT_TORCH.str });
        log(s, "🌑 삼킬 빛이 없자 어둠을 먹는 자가 더 강해졌어요! (힘 +3)");
      }
    }
    if (mv.block) {
      e.block += mv.block;
      s.fx.push({ t: "block", to: `e${e.uid}`, n: mv.block });
    }
    if (mv.str) {
      e.str += mv.str;
      s.fx.push({ t: "status", to: `e${e.uid}`, s: "str", n: mv.str });
    }
    if (mv.strAll) {
      for (const o of aliveEnemies(c)) {
        o.str += mv.strAll;
        s.fx.push({ t: "status", to: `e${o.uid}`, s: "str", n: mv.strAll });
      }
    }
    if (mv.heal) {
      const got = Math.min(e.maxHp - e.hp, Math.round(mv.heal * TUNING.hpMul[s.seatCount]));
      e.hp += got;
      if (got > 0) s.fx.push({ t: "heal", to: `e${e.uid}`, n: got });
    }
    if (mv.summon) {
      const room = 5 - aliveEnemies(c).length;
      for (let i = 0; i < Math.min(room, mv.summonCount ?? 1); i++) {
        const ne = spawnEnemy(s, mv.summon, "combat");
        if (c.dark) ne.str += TUNING.darkEnemyStr;
        rollIntent(s, ne, true);
        c.enemies.push(ne);
        s.fx.push({ t: "summon", to: `e${ne.uid}` });
      }
    }
    if (mv.atk) {
      const hits = mv.hits ?? 1;
      if (mv.all) {
        for (let k = 0; k < hits; k++) for (const seat of aliveHeroSeats(c)) damageHero(s, e, seat, mv.atk, true);
      } else {
        for (let k = 0; k < hits; k++) {
          const t = attackTarget(c, e);
          if (t === null) break;
          damageHero(s, e, t, mv.atk);
        }
      }
    }
    if (mv.weak || mv.vuln) {
      const targets = mv.debuffAll ? aliveHeroSeats(c) : (() => {
        const t = mv.atk ? attackTarget(c, e) : (e.intent?.target ?? null);
        const ok = t !== null && !c.heroes[t].down ? t : aliveHeroSeats(c)[0];
        return ok === undefined ? [] : [ok];
      })();
      for (const seat of targets) {
        const h = c.heroes[seat];
        if (mv.weak) {
          h.weak += mv.weak;
          s.fx.push({ t: "status", to: `h${seat}`, s: "weak", n: mv.weak });
        }
        if (mv.vuln) {
          h.vuln += mv.vuln;
          s.fx.push({ t: "status", to: `h${seat}`, s: "vuln", n: mv.vuln });
        }
      }
    }
    if (checkCombatEnd(s)) return;
  }
  // 3) 정리
  for (let seat = 0; seat < c.heroes.length; seat++) {
    const h = c.heroes[seat];
    h.discard.push(...h.hand);
    h.hand = [];
    if (h.weak > 0) h.weak -= 1;
    if (h.vuln > 0) h.vuln -= 1;
  }
  for (const e of aliveEnemies(c)) {
    if (e.weak > 0) e.weak -= 1;
    if (e.vuln > 0) e.vuln -= 1;
    rollIntent(s, e);
  }
  startRound(s);
}

function endTurn(s: GameState, seat: Seat) {
  const c = s.combat!;
  const h = c.heroes[seat];
  if (h.ended || h.down) return;
  h.ended = true;
  s.fx.push({ t: "endTurn", seat });
  if (h.powers.ironWill) gainBlock(s, seat, h.powers.ironWill);
  if (h.powers.sanctuary) {
    const seats = aliveHeroSeats(c);
    const low = seats.reduce((a, b) => (s.heroes[b].hp / s.heroes[b].maxHp < s.heroes[a].hp / s.heroes[a].maxHp ? b : a), seats[0]);
    if (low !== undefined) s.tally = tallyAdd(s.tally, seat, "healed", healHero(s, low, h.powers.sanctuary));
  }
  if (c.heroes.every((x) => x.ended || x.down)) enemyPhase(s);
}

/** 카드를 낼 수 있는지(대상 포함). */
export function canPlay(s: GameState, seat: Seat, uid: number, target?: number): boolean {
  const c = s.combat;
  if (s.phase !== "combat" || !c) return false;
  const h = c.heroes[seat];
  if (!h || h.down || h.ended) return false;
  const card = h.hand.find((x) => x.uid === uid);
  if (!card) return false;
  const cost = cardCost(card);
  if (cost < 0 || cost > h.energy) return false;
  const d = CARDS[card.id];
  switch (d.target) {
    case "enemy":
      return target !== undefined && c.enemies.some((e) => e.uid === target && e.hp > 0);
    case "ally":
      return target !== undefined && !!c.heroes[target] && !c.heroes[target].down;
    case "downed":
      return target !== undefined && !!c.heroes[target] && c.heroes[target].down;
    case "allEnemies":
    case "none":
      if (cardFx(card).some((f) => f.k === "dmgRandom")) return aliveEnemies(c).length > 0;
      return true;
    default:
      return true;
  }
}

function playCard(s: GameState, seat: Seat, uid: number, target?: number) {
  const c = s.combat!;
  const h = c.heroes[seat];
  const idx = h.hand.findIndex((x) => x.uid === uid);
  const card = h.hand[idx];
  const d = CARDS[card.id];
  h.energy -= cardCost(card);
  h.hand.splice(idx, 1);
  const tgtRef = d.target === "enemy" ? `e${target}` : d.target === "ally" || d.target === "downed" ? `h${target}` : undefined;
  s.fx.push({ t: "play", seat, card: card.id, up: card.up, target: tgtRef });
  s.tally = tallyAdd(s.tally, seat, "cardsPlayed");
  const enemyTargets = (): EnemyState[] => (d.target === "enemy" ? c.enemies.filter((e) => e.uid === target && e.hp > 0) : d.target === "allEnemies" ? aliveEnemies(c) : []);
  for (const f of cardFx(card)) {
    switch (f.k) {
      case "dmg":
        for (let k = 0; k < (f.hits ?? 1); k++) for (const e of enemyTargets()) damageEnemy(s, seat, e, f.n);
        break;
      case "dmgRandom":
        for (let k = 0; k < f.hits; k++) {
          const list = aliveEnemies(c);
          if (!list.length) break;
          damageEnemy(s, seat, list[rint(s, list.length)], f.n);
        }
        break;
      case "bash":
        for (const e of enemyTargets()) damageEnemy(s, seat, e, h.block);
        break;
      case "detonate":
        for (const e of enemyTargets()) {
          const b = e.burn;
          e.burn = 0;
          damageEnemy(s, seat, e, b * f.mult, true);
        }
        break;
      case "block":
        gainBlock(s, seat, f.n);
        break;
      case "blockT":
        if (target !== undefined) gainBlock(s, target, f.n);
        break;
      case "blockAll":
        for (const t of aliveHeroSeats(c)) gainBlock(s, t, f.n);
        break;
      case "heal":
        if (d.target === "self") s.tally = tallyAdd(s.tally, seat, "healed", healHero(s, seat, f.n));
        else if (target !== undefined && !c.heroes[target].down) s.tally = tallyAdd(s.tally, seat, "healed", healHero(s, target, f.n));
        break;
      case "healAll":
        for (const t of aliveHeroSeats(c)) s.tally = tallyAdd(s.tally, seat, "healed", healHero(s, t, f.n));
        break;
      case "draw":
        drawCards(s, seat, f.n);
        s.fx.push({ t: "status", to: `h${seat}`, s: "draw", n: f.n });
        break;
      case "energy":
        h.energy += f.n;
        s.fx.push({ t: "status", to: `h${seat}`, s: "energy", n: f.n });
        break;
      case "giveEnergy":
        if (target !== undefined && !c.heroes[target].down) {
          c.heroes[target].energy += f.n;
          s.fx.push({ t: "status", to: `h${target}`, s: "energy", n: f.n });
        }
        break;
      case "allyDraw":
        if (target !== undefined && !c.heroes[target].down) {
          drawCards(s, target, f.n);
          s.fx.push({ t: "status", to: `h${target}`, s: "draw", n: f.n });
        }
        break;
      case "burn":
        for (const e of enemyTargets()) applyBurn(s, seat, e, f.n);
        break;
      case "weak":
        for (const e of enemyTargets()) {
          e.weak += f.n;
          s.fx.push({ t: "status", to: `e${e.uid}`, s: "weak", n: f.n });
        }
        break;
      case "vuln":
        for (const e of enemyTargets()) {
          e.vuln += f.n;
          s.fx.push({ t: "status", to: `e${e.uid}`, s: "vuln", n: f.n });
        }
        break;
      case "stun":
        for (const e of enemyTargets()) {
          if (ENEMIES[e.id].boss) continue;
          e.stun = true;
          s.fx.push({ t: "status", to: `e${e.uid}`, s: "stun", n: 1 });
        }
        break;
      case "str":
        h.str += f.n;
        s.fx.push({ t: "status", to: `h${seat}`, s: "str", n: f.n });
        break;
      case "strAll":
        for (const t of aliveHeroSeats(c)) {
          c.heroes[t].str += f.n;
          s.fx.push({ t: "status", to: `h${t}`, s: "str", n: f.n });
        }
        break;
      case "taunt":
        h.taunt = true;
        s.fx.push({ t: "status", to: `h${seat}`, s: "taunt", n: 1 });
        break;
      case "revive":
        if (target !== undefined && c.heroes[target].down) {
          const th = c.heroes[target];
          th.down = false;
          th.ended = false;
          th.energy = 0;
          s.heroes[target].hp = Math.min(s.heroes[target].maxHp, f.n);
          s.fx.push({ t: "revive", to: `h${target}` });
          s.tally = tallyAdd(s.tally, seat, "revives");
          log(s, `🕊️ ${CLASSES[s.heroes[target].cls!].name}이(가) 다시 일어났어요!`);
        }
        break;
      case "power":
        h.powers[f.id] = (h.powers[f.id] ?? 0) + f.n;
        s.fx.push({ t: "status", to: `h${seat}`, s: "power", n: f.n });
        break;
      case "torch":
        addTorch(s, f.n);
        break;
      case "cleanse": {
        const t = target !== undefined ? c.heroes[target] : h;
        t.weak = 0;
        t.vuln = 0;
        s.fx.push({ t: "status", to: `h${target ?? seat}`, s: "cleanse", n: 0 });
        break;
      }
      case "selfDmg": {
        const hp = s.heroes[seat];
        const lost = Math.min(hp.hp - 1, f.n);
        if (lost > 0) {
          hp.hp -= lost;
          s.fx.push({ t: "hit", to: `h${seat}`, n: lost, blocked: 0 });
        }
        break;
      }
    }
  }
  if (d.type === "power") {
    // 지속 카드는 이번 전투 동안 사라져요
  } else if (cardExhausts(card)) h.exhaust.push(card);
  else h.discard.push(card);
  checkCombatEnd(s);
}

// ── 투표 ───────────────────────────────────────────────────

export function voteOptionsCount(s: GameState): number {
  if (s.phase === "map") return s.doors[s.step]?.length ?? 0;
  if (s.phase === "relic") return s.relicOffer.length;
  if (s.phase === "event") return EVENTS.find((e) => e.id === s.event)?.options.length ?? 0;
  return 0;
}

/** 다수결 — 동점이면 횃불잡이 표, 그래도 없으면 앞 번호. */
export function tallyVotes(s: GameState): number {
  const n = voteOptionsCount(s);
  const counts = Array(n).fill(0);
  for (const v of s.votes) if (v !== null && v >= 0 && v < n) counts[v]++;
  const best = Math.max(...counts);
  const tied = counts.map((c, i) => (c === best ? i : -1)).filter((i) => i >= 0);
  if (tied.length === 1) return tied[0];
  const tb = s.votes[torchbearer(s)];
  if (tb !== null && tb !== undefined && tied.includes(tb)) return tb;
  return tied[0] ?? 0;
}

function resolveVote(s: GameState) {
  const choice = tallyVotes(s);
  if (s.phase === "map") {
    enterRoom(s, s.doors[s.step][choice]);
  } else if (s.phase === "relic") {
    const r = s.relicOffer[choice];
    s.relics = [...s.relics, r];
    s.relicOffer = [];
    s.fx.push({ t: "relic", id: r });
    log(s, `${RELICS[r].emoji} 유물 「${RELICS[r].name}」을(를) 얻었어요 — ${RELICS[r].text}`);
    afterRoom(s);
  } else if (s.phase === "event") {
    resolveEvent(s, choice);
  }
}

function resolveEvent(s: GameState, opt: number) {
  const id = s.event!;
  const all = alive(s);
  let good = true;
  const next = () => toMap(s);
  switch (id) {
    case "altar":
      if (opt === 0) {
        for (const seat of all) {
          hurtOutside(s, seat, 7);
          const ups = shuffle(s, s.heroes[seat].deck.filter((c) => !c.up && CARDS[c.id].type !== "curse")).slice(0, 2);
          for (const c of ups) c.up = true;
          s.tally = tallyAdd(s.tally, seat, "upgrades", ups.length);
        }
        log(s, "🗿 피를 바치자 카드가 빛나요 — 각자 카드 2장 강화.");
      }
      break;
    case "camp":
      if (opt === 0) {
        for (const seat of all) healHero(s, seat, 12);
        addTorch(s, -1);
        log(s, "⛺ 푹 쉬었어요 (HP +12 · 🔥 −1).");
      } else {
        addTorch(s, 2);
        log(s, "🪵 장작을 챙겼어요 (🔥 +2).");
      }
      break;
    case "ghost":
      if (opt === 0) {
        for (const seat of all) addGold(s, seat, -30);
        const r = offerRelics(s, 1)[0];
        if (r) {
          s.relics = [...s.relics, r];
          s.fx.push({ t: "relic", id: r });
          log(s, `👻 유령이 ${RELICS[r].emoji}「${RELICS[r].name}」을(를) 건넸어요.`);
        }
      }
      break;
    case "spring":
      if (opt === 0) {
        for (const seat of all) {
          s.heroes[seat].maxHp += 5;
          healHero(s, seat, 5);
        }
        log(s, "💧 샘물을 마시자 몸이 튼튼해졌어요 (최대 HP +5).");
      } else {
        for (const seat of all) {
          addGold(s, seat, -20);
          const deck = s.heroes[seat].deck;
          const i = deck.findIndex((c) => CARDS[c.id].rarity === "basic" && CARDS[c.id].value <= 1);
          if (i >= 0) deck.splice(i, 1);
        }
        log(s, "🪙 동전을 던지자 기본 카드 한 장씩이 사라졌어요.");
      }
      break;
    case "web":
      if (opt === 0) {
        addTorch(s, -2);
        log(s, "🔥 거미줄을 태웠어요 (🔥 −2).");
      } else {
        for (const seat of all) {
          hurtOutside(s, seat, 6);
          addGold(s, seat, 20);
        }
        log(s, "✋ 거미줄을 헤치고 지나갔어요 (HP −6 · 골드 +20).");
      }
      break;
    case "chest":
      if (opt === 0) {
        if (rnd(s) < 0.5) {
          for (const seat of all) addGold(s, seat, 45);
          log(s, "📦 상자 가득 금화! 모두 골드 +45.");
        } else {
          good = false;
          log(s, "📦 상자가 이빨을 드러냈어요 — 미믹이다!");
          s.fx.push({ t: "event", id, option: opt, good });
          startCombat(s, "combat", ["mimic"], s.torch === 0);
          return;
        }
      }
      break;
    case "lost":
      if (opt === 0) {
        addTorch(s, -1);
        s.offers = s.heroes.map((_, seat) => rollOffer(s, seat, 0.45));
        s.relicOffer = [];
        s.phase = "reward";
        s.fx.push({ t: "event", id, option: opt, good });
        log(s, "🧝 탐험가가 비밀 기술을 알려 줬어요 — 카드 보상을 골라요.");
        bumpStage(s);
        return;
      }
      good = false;
      for (const seat of all) s.heroes[seat].deck.push(newCard(s, "x_fear"));
      log(s, "😱 탐험가의 비명이 귓가에 맴돌아요 — 모두 공포 카드를 받았어요.");
      break;
    case "brazier":
      if (opt === 0) {
        addTorch(s, 3);
        for (const seat of all) hurtOutside(s, seat, 5);
        log(s, "🔥 불씨를 옮겨 붙였어요 (🔥 +3 · HP −5).");
      } else {
        for (const seat of all) healHero(s, seat, 8);
        log(s, "🙌 따뜻하게 손을 녹였어요 (HP +8).");
      }
      break;
    case "gambler":
      if (opt === 0) {
        if (rnd(s) < 0.5) {
          for (const seat of all) addGold(s, seat, 40);
          log(s, "🎲 이겼다! 모두 골드 +40.");
        } else {
          good = false;
          for (const seat of all) addGold(s, seat, -25);
          log(s, "🎲 졌어요… 모두 골드 −25.");
        }
      } else {
        for (const seat of all) hurtOutside(s, seat, 3);
        log(s, "👊 고블린을 쫓아냈지만 한 대씩 맞았어요 (HP −3).");
      }
      break;
  }
  s.fx.push({ t: "event", id, option: opt, good });
  next();
}

// ── 상점 ───────────────────────────────────────────────────

function openShop(s: GameState) {
  s.phase = "shop";
  s.shopTorchBought = 0;
  s.shop = s.heroes.map((h, seat) => {
    const cls = h.cls!;
    const commons = shuffle(s, Object.values(CARDS).filter((d) => d.cls === cls && d.rarity === "common")).slice(0, 2);
    const rares = shuffle(s, Object.values(CARDS).filter((d) => d.cls === cls && d.rarity === "rare")).slice(0, 1);
    const neutral = shuffle(s, Object.values(CARDS).filter((d) => d.cls === "neutral")).slice(0, 1);
    void seat;
    const items: ShopItem[] = [
      ...commons.map((d) => ({ card: newCard(s, d.id), price: TUNING.priceCommon + rint(s, 11), sold: false })),
      ...rares.map((d) => ({ card: newCard(s, d.id), price: TUNING.priceRare + rint(s, 11), sold: false })),
      ...neutral.map((d) => ({ card: newCard(s, d.id), price: (d.rarity === "rare" ? TUNING.priceRare : TUNING.priceNeutral) + rint(s, 6), sold: false })),
    ];
    return { items, removed: false, bandage: false, done: false };
  });
  log(s, "🛒 떠돌이 상인을 만났어요 — 각자 골드로 물건을 사요.");
  bumpStage(s);
}

function shopAction(s: GameState, a: Extract<EngineAction, { type: "SHOP" }>) {
  const sh = s.shop?.[a.seat];
  const h = s.heroes[a.seat];
  if (!sh || sh.done) return false;
  switch (a.item) {
    case "card": {
      const it = sh.items[a.idx ?? -1];
      if (!it || it.sold || h.gold < it.price) return false;
      h.gold -= it.price;
      it.sold = true;
      h.deck.push({ ...it.card });
      s.fx.push({ t: "buy", seat: a.seat, what: it.card.id });
      s.tally = tallyAdd(s.tally, a.seat, "bought");
      return true;
    }
    case "remove": {
      const i = h.deck.findIndex((c) => c.uid === a.uid);
      if (sh.removed || i < 0 || h.gold < TUNING.priceRemove) return false;
      h.gold -= TUNING.priceRemove;
      sh.removed = true;
      h.deck.splice(i, 1);
      s.fx.push({ t: "buy", seat: a.seat, what: "remove" });
      s.tally = tallyAdd(s.tally, a.seat, "removed");
      return true;
    }
    case "bandage": {
      if (sh.bandage || h.gold < TUNING.priceBandage || h.hp >= h.maxHp) return false;
      h.gold -= TUNING.priceBandage;
      sh.bandage = true;
      healHero(s, a.seat, TUNING.bandageHeal);
      s.fx.push({ t: "buy", seat: a.seat, what: "bandage" });
      return true;
    }
    case "torch": {
      if (s.shopTorchBought >= TUNING.shopTorchLimit || h.gold < TUNING.priceTorch || s.torch >= s.torchMax) return false;
      h.gold -= TUNING.priceTorch;
      s.shopTorchBought += 1;
      addTorch(s, TUNING.shopTorch);
      s.fx.push({ t: "buy", seat: a.seat, what: "torch" });
      s.tally = tallyAdd(s.tally, a.seat, "torchGiven", TUNING.shopTorch);
      return true;
    }
    case "done":
      sh.done = true;
      if (s.shop!.every((x) => x.done)) {
        log(s, "🛒 상인과 헤어졌어요.");
        toMap(s);
      }
      return true;
  }
}

// ── 모닥불 ─────────────────────────────────────────────────

function campAction(s: GameState, seat: Seat, choice: CampChoice, uid?: number): boolean {
  if (s.camp[seat] !== null) return false;
  const h = s.heroes[seat];
  if (choice === "smith") {
    const c = h.deck.find((x) => x.uid === uid);
    if (!c || c.up || CARDS[c.id].type === "curse") return false;
    c.up = true;
    s.tally = tallyAdd(s.tally, seat, "upgrades");
    log(s, `🔨 ${CLASSES[h.cls!].name}: ${CARDS[c.id].name} → ${CARDS[c.id].name}+`);
  } else if (choice === "rest") {
    const frac = has(s, "herbs") ? 0.5 : TUNING.restFrac;
    const got = healHero(s, seat, Math.round(h.maxHp * frac));
    log(s, `😴 ${CLASSES[h.cls!].name}: 휴식 (HP +${got})`);
  } else {
    addTorch(s, TUNING.woodTorch);
    s.tally = tallyAdd(s.tally, seat, "torchGiven", TUNING.woodTorch);
    log(s, `🪵 ${CLASSES[h.cls!].name}: 장작을 모았어요 (🔥 +${TUNING.woodTorch})`);
  }
  s.camp[seat] = choice;
  s.fx.push({ t: "camp", seat, choice });
  if (s.camp.every((x) => x !== null)) toMap(s);
  return true;
}

// ── 보상 ───────────────────────────────────────────────────

function rewardAction(s: GameState, seat: Seat, pick: number): boolean {
  const offer = s.offers[seat];
  if (!offer) return false;
  if (pick >= 0 && pick < offer.length) {
    s.heroes[seat].deck.push({ ...offer[pick] });
    s.fx.push({ t: "reward", seat, card: offer[pick].id });
    s.tally = tallyAdd(s.tally, seat, "cardsTaken");
  } else s.fx.push({ t: "reward", seat, card: null });
  s.offers[seat] = null;
  if (s.offers.every((o) => o === null)) afterReward(s);
  return true;
}

// ── 영웅 선택 ──────────────────────────────────────────────

function pickHero(s: GameState, seat: Seat, cls: ClassId): boolean {
  if (s.heroes[seat].cls !== null) return false;
  if (s.heroes.some((h) => h.cls === cls)) return false;
  const def = CLASSES[cls];
  s.heroes[seat] = { cls, hp: def.hp, maxHp: def.hp, gold: 30, deck: def.starter.map((id) => newCard(s, id)) };
  s.fx.push({ t: "pick", seat, cls });
  if (s.heroes.every((h) => h.cls !== null)) beginFloor(s, 0);
  return true;
}

// ── 시간 ───────────────────────────────────────────────────

/** 지금 단계의 제한 시간(ms). 0 = 없음. */
export function stageDurationMs(s: GameState): number {
  switch (s.phase) {
    case "pick":
      return 30_000;
    case "map":
    case "relic":
      return 30_000;
    case "event":
      return 35_000;
    case "combat":
      return COMBAT_GUARD_MS;
    case "reward":
    case "campfire":
      return 35_000;
    case "shop":
      return 50_000;
    default:
      return 0;
  }
}

/** 지금 이 좌석이 해야 할 일이 남았는지. */
export function seatPending(s: GameState, seat: Seat): boolean {
  switch (s.phase) {
    case "pick":
      return s.heroes[seat]?.cls === null;
    case "map":
    case "relic":
    case "event":
      return s.votes[seat] === null;
    case "combat": {
      const h = s.combat?.heroes[seat];
      return !!h && !h.down && !h.ended;
    }
    case "reward":
      return s.offers[seat] !== null;
    case "campfire":
      return s.camp[seat] === null;
    case "shop":
      return !!s.shop && !s.shop[seat].done;
    default:
      return false;
  }
}

function timeout(s: GameState) {
  const pending = Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => seatPending(s, i));
  // 전투는 사람이 조작하지 않으니 무응답으로 세지 않는다
  if (s.phase !== "combat") for (const seat of pending) if (!s.acted[seat]) s.idleStreak[seat] += 1;
  switch (s.phase) {
    case "pick":
      for (const seat of pending) {
        const free = CLASS_IDS.filter((c) => !s.heroes.some((h) => h.cls === c));
        if (s.phase !== "pick") break;
        pickHero(s, seat, free[rint(s, free.length)]);
      }
      break;
    case "map":
    case "relic":
    case "event":
      resolveVote(s);
      break;
    case "combat": {
      const c = s.combat!;
      const round = c.round;
      for (const seat of pending) {
        if (s.phase !== "combat" || s.combat?.round !== round) break;
        endTurn(s, seat);
      }
      break;
    }
    case "reward":
      for (const seat of pending) if (s.phase === "reward") rewardAction(s, seat, -1);
      break;
    case "campfire":
      for (const seat of pending) if (s.phase === "campfire") campAction(s, seat, "rest");
      break;
    case "shop":
      for (const seat of pending) if (s.phase === "shop") shopAction(s, { type: "SHOP", seat, stage: s.stage, item: "done" });
      break;
  }
}

// ── 적용 ───────────────────────────────────────────────────

function markActed(s: GameState, seat: Seat) {
  s.acted[seat] = true;
  s.idleStreak[seat] = 0;
}

export function applyAction(state: GameState, action: EngineAction): GameState {
  if (state.phase === "ended") return state;
  const s: GameState = structuredClone(state);
  s.fx = [];
  let changed = false;
  switch (action.type) {
    case "PICK":
      if (s.phase === "pick" && action.seat >= 0 && action.seat < s.seatCount && CLASS_IDS.includes(action.cls)) {
        markActed(s, action.seat);
        changed = pickHero(s, action.seat, action.cls);
      }
      break;
    case "VOTE":
      if ((s.phase === "map" || s.phase === "relic" || s.phase === "event") && action.stage === s.stage && s.votes[action.seat] === null && action.choice >= 0 && action.choice < voteOptionsCount(s)) {
        markActed(s, action.seat);
        s.votes[action.seat] = action.choice;
        s.fx.push({ t: "vote", seat: action.seat });
        changed = true;
        if (s.votes.every((v) => v !== null)) resolveVote(s);
      }
      break;
    // PLAY·END_TURN은 영웅이 스스로 한 행동이라 markActed를 부르지 않는다 — 자리를 비운 사람의 무응답 기록이 지워지면 안 된다
    case "PLAY":
      if (canPlay(s, action.seat, action.uid, action.target)) {
        playCard(s, action.seat, action.uid, action.target);
        changed = true;
      }
      break;
    case "END_TURN":
      if (s.phase === "combat" && s.combat && s.combat.round === action.round && seatPending(s, action.seat)) {
        endTurn(s, action.seat);
        changed = true;
      }
      break;
    case "REWARD":
      if (s.phase === "reward" && action.stage === s.stage) {
        markActed(s, action.seat);
        changed = rewardAction(s, action.seat, action.pick);
      }
      break;
    case "CAMP":
      if (s.phase === "campfire" && action.stage === s.stage) {
        markActed(s, action.seat);
        changed = campAction(s, action.seat, action.choice, action.uid);
      }
      break;
    case "SHOP":
      if (s.phase === "shop" && action.stage === s.stage) {
        markActed(s, action.seat);
        changed = shopAction(s, action);
      }
      break;
    case "TIMEOUT":
      if (action.stage === s.stage && stageDurationMs(s) > 0) {
        timeout(s);
        changed = true;
      }
      break;
  }
  if (!changed) return state;
  s.fxSeq += 1;
  return s;
}

// ── 결과 ───────────────────────────────────────────────────

export interface Ranking {
  seat: Seat;
  rank: number;
}
/** 협동 — 성공하면 모두 1등, 실패하면 모두 2등. */
export function computeRankings(s: GameState): Ranking[] {
  const won = s.outcome?.won === true;
  return Array.from({ length: s.seatCount }, (_, seat) => ({ seat, rank: won ? 1 : 2 }));
}
export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.won ? Array.from({ length: s.seatCount }, (_, i) => i) : [];
}

/** 진행도(0~1) — 층·방 기준. */
export function progressOf(s: GameState): number {
  const per = 5;
  const total = s.floorPlan.length * per;
  return Math.min(1, (s.floorIdx * per + s.step + (s.outcome?.won ? 1 : 0)) / total);
}
