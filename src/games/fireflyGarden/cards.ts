/**
 * 반딧불 정원 (Firefly Garden) — card catalog, wishes and commissions.
 * Rules: boardGameRule/반딧불정원/반딧불정원.md (§4 card list, §6 tuning).
 *
 * Every card can be used three ways: 🌱 planted in its zone row, 🌰 paid away
 * as seeds (its seed value), or 🍂 tucked face-down under a planted card as
 * compost (1 🌟 at the end + that host's 🍂 power).
 */

export type Zone = "meadow" | "pond" | "grove";
export type Fam = "plant" | "fungus" | "bug" | "critter";
export type Gain = "vp" | "seed" | "card";
export type Trigger = "plant" | "night" | "stroll" | "tuck" | "watch" | "end" | "none";

export const ZONES: readonly Zone[] = ["meadow", "pond", "grove"];
export const FAMS: readonly Fam[] = ["plant", "fungus", "bug", "critter"];

/** Emoji + a shape mark per zone so rows never rely on colour alone. */
export const ZONE_INFO: Record<Zone, { emoji: string; name: string; shape: string; color: string; bg: string }> = {
  meadow: { emoji: "🌷", name: "꽃밭", shape: "●", color: "#f9a8d4", bg: "#3b1d2e" },
  pond: { emoji: "🪷", name: "연못", shape: "◆", color: "#7dd3fc", bg: "#0f2a3d" },
  grove: { emoji: "🌳", name: "숲", shape: "▲", color: "#86efac", bg: "#132a1c" },
};

export const FAM_INFO: Record<Fam, { emoji: string; name: string }> = {
  plant: { emoji: "🌿", name: "식물" },
  fungus: { emoji: "🍄", name: "버섯" },
  bug: { emoji: "🐞", name: "곤충" },
  critter: { emoji: "🐾", name: "동물" },
};

/** What a counted power multiplies by. */
export type Count =
  | { k: "zone"; z: Zone }
  | { k: "fam"; f: Fam }
  | { k: "tuckHere" }
  | { k: "zones" }
  | { k: "neighborsFam"; f: Fam }
  | { k: "pairsZone"; z: Zone }
  | { k: "pairsFam"; f: Fam };

export interface Power {
  t: Trigger;
  gain?: Gain;
  /** fixed amount (or amount per counted thing when `per` is set) */
  n?: number;
  /** added before `per` counting (still under `cap`) */
  base?: number;
  per?: Count;
  cap?: number;
  /** a second fixed gain */
  gain2?: Gain;
  n2?: number;
  /** watch powers: what another player does (and of which family, if any) */
  watch?: "plant" | "stroll";
  watchFam?: Fam;
  /** watch powers: at most this many triggers per round */
  perRound?: number;
  /** night powers: only if this card has compost under it / only if I'm not the leader */
  cond?: "hasTuck" | "catchUp" | "allZones";
  /** 고슴도치: tuck one hand card for free when planted */
  special?: "tuckFree";
}

export type CardTypeId =
  | "dandelion" | "sunflower" | "tulip" | "bee" | "butterfly" | "ladybug" | "rabbit" | "cricket" | "foxtail" | "sparrow"
  | "lotus" | "frog" | "minnow" | "duck" | "cattail" | "turtle" | "strider" | "snail" | "heron" | "firefly"
  | "shiitake" | "oyster" | "matsutake" | "hedgehog" | "owl" | "squirrel" | "pine" | "fox" | "leafpile" | "bear" | "spider" | "deer" | "zelkova";

export interface CardType {
  id: CardTypeId;
  name: string;
  emoji: string;
  zone: Zone;
  fam: Fam;
  /** 🌰 seeds to plant it */
  cost: number;
  /** 🌟 printed on the card (scored while planted) */
  vp: number;
  /** 🌰 it is worth when paid away */
  seed: 1 | 2;
  copies: number;
  power: Power;
  /** one-line power text (Korean) */
  text: string;
}

const T = (c: Omit<CardType, "text"> & { text?: string }): CardType => ({ text: "", ...c });

/** Numbers tuned by self-play (rulebook §6). */
export const CARD_TYPES: Record<CardTypeId, CardType> = {
  // ───── 🌷 꽃밭 ─────
  dandelion: T({ id: "dandelion", name: "민들레", emoji: "🌼", zone: "meadow", fam: "plant", cost: 0, vp: 1, seed: 1, copies: 4, power: { t: "plant", gain: "card", n: 1 }, text: "🌱 카드 1장 뽑기" }),
  sunflower: T({ id: "sunflower", name: "해바라기", emoji: "🌻", zone: "meadow", fam: "plant", cost: 2, vp: 1, seed: 1, copies: 3, power: { t: "night", gain: "seed", n: 1 }, text: "🌙 씨앗 +1" }),
  tulip: T({ id: "tulip", name: "튤립", emoji: "🌷", zone: "meadow", fam: "plant", cost: 3, vp: 4, seed: 2, copies: 3, power: { t: "none" }, text: "능력 없음 · 씨앗 값 2" }),
  bee: T({ id: "bee", name: "꿀벌", emoji: "🐝", zone: "meadow", fam: "bug", cost: 2, vp: 1, seed: 1, copies: 3, power: { t: "night", gain: "vp", n: 1, per: { k: "neighborsFam", f: "plant" }, cap: 2 }, text: "🌙 양옆 🌿식물 1장마다 🌟1 (최대 2)" }),
  butterfly: T({ id: "butterfly", name: "나비", emoji: "🦋", zone: "meadow", fam: "bug", cost: 3, vp: 2, seed: 1, copies: 2, power: { t: "night", gain: "vp", n: 1, cond: "allZones" }, text: "🌙 세 구역에 모두 카드가 있으면 🌟1" }),
  ladybug: T({ id: "ladybug", name: "무당벌레", emoji: "🐞", zone: "meadow", fam: "bug", cost: 1, vp: 1, seed: 1, copies: 3, power: { t: "stroll", gain: "vp", n: 1 }, text: "🔦 내가 산책할 때 🌟1" }),
  rabbit: T({ id: "rabbit", name: "산토끼", emoji: "🐇", zone: "meadow", fam: "critter", cost: 2, vp: 2, seed: 1, copies: 3, power: { t: "plant", gain: "seed", n: 2 }, text: "🌱 씨앗 +2" }),
  cricket: T({ id: "cricket", name: "귀뚜라미", emoji: "🦗", zone: "meadow", fam: "bug", cost: 3, vp: 1, seed: 1, copies: 3, power: { t: "night", gain: "card", n: 1 }, text: "🌙 카드 1장 뽑기" }),
  foxtail: T({ id: "foxtail", name: "강아지풀", emoji: "🌾", zone: "meadow", fam: "plant", cost: 1, vp: 1, seed: 1, copies: 3, power: { t: "tuck", gain: "seed", n: 2 }, text: "🍂 거름을 받으면 씨앗 +2" }),
  sparrow: T({ id: "sparrow", name: "참새", emoji: "🐦", zone: "meadow", fam: "critter", cost: 2, vp: 1, seed: 1, copies: 2, power: { t: "watch", watch: "plant", watchFam: "plant", gain: "vp", n: 1, perRound: 2 }, text: "👀 다른 사람이 🌿식물을 심을 때마다 🌟1 (한 밤에 최대 2)" }),
  // ───── 🪷 연못 ─────
  lotus: T({ id: "lotus", name: "연꽃", emoji: "🪷", zone: "pond", fam: "plant", cost: 4, vp: 2, seed: 2, copies: 2, power: { t: "night", gain: "vp", n: 1 }, text: "🌙 🌟1" }),
  frog: T({ id: "frog", name: "청개구리", emoji: "🐸", zone: "pond", fam: "critter", cost: 3, vp: 1, seed: 1, copies: 3, power: { t: "night", gain: "vp", n: 1, per: { k: "pairsZone", z: "pond" }, cap: 2 }, text: "🌙 내 🪷연못 카드 2장마다 🌟1 (최대 2)" }),
  minnow: T({ id: "minnow", name: "송사리", emoji: "🐟", zone: "pond", fam: "critter", cost: 1, vp: 1, seed: 1, copies: 3, power: { t: "stroll", gain: "card", n: 1 }, text: "🔦 내가 산책할 때 카드 1장 더" }),
  duck: T({ id: "duck", name: "원앙", emoji: "🦆", zone: "pond", fam: "critter", cost: 4, vp: 3, seed: 1, copies: 2, power: { t: "plant", gain: "card", n: 3 }, text: "🌱 카드 3장 뽑기" }),
  cattail: T({ id: "cattail", name: "부들", emoji: "🎋", zone: "pond", fam: "plant", cost: 1, vp: 1, seed: 1, copies: 3, power: { t: "tuck", gain: "card", n: 1 }, text: "🍂 거름을 받으면 카드 1장 뽑기" }),
  turtle: T({ id: "turtle", name: "남생이", emoji: "🐢", zone: "pond", fam: "critter", cost: 3, vp: 2, seed: 1, copies: 2, power: { t: "end", gain: "vp", n: 1, per: { k: "tuckHere" } }, text: "🏁 이 카드 아래 거름 1장마다 🌟1 더" }),
  strider: T({ id: "strider", name: "소금쟁이", emoji: "🦟", zone: "pond", fam: "bug", cost: 0, vp: 0, seed: 1, copies: 3, power: { t: "plant", gain: "seed", n: 1 }, text: "🌱 씨앗 +1" }),
  snail: T({ id: "snail", name: "달팽이", emoji: "🐌", zone: "pond", fam: "critter", cost: 2, vp: 1, seed: 1, copies: 2, power: { t: "tuck", gain: "vp", n: 2 }, text: "🍂 거름을 받으면 🌟2" }),
  heron: T({ id: "heron", name: "백로", emoji: "🦢", zone: "pond", fam: "critter", cost: 5, vp: 7, seed: 2, copies: 2, power: { t: "none" }, text: "능력 없음 · 씨앗 값 2" }),
  firefly: T({ id: "firefly", name: "반딧불이", emoji: "🪲", zone: "pond", fam: "bug", cost: 4, vp: 1, seed: 1, copies: 3, power: { t: "night", gain: "vp", n: 1, per: { k: "pairsFam", f: "bug" }, cap: 2 }, text: "🌙 내 🐞곤충 2장마다 🌟1 (최대 2, 자기 포함)" }),
  // ───── 🌳 숲 ─────
  shiitake: T({ id: "shiitake", name: "표고버섯", emoji: "🍄", zone: "grove", fam: "fungus", cost: 1, vp: 1, seed: 1, copies: 3, power: { t: "tuck", gain: "vp", n: 1 }, text: "🍂 거름을 받으면 🌟1" }),
  oyster: T({ id: "oyster", name: "느타리", emoji: "🍄‍🟫", zone: "grove", fam: "fungus", cost: 2, vp: 1, seed: 1, copies: 3, power: { t: "night", gain: "seed", base: 1, n: 1, per: { k: "tuckHere" }, cap: 2 }, text: "🌙 씨앗 +1 (아래 거름이 있으면 +2)" }),
  matsutake: T({ id: "matsutake", name: "송이버섯", emoji: "🟤", zone: "grove", fam: "fungus", cost: 2, vp: 1, seed: 1, copies: 2, power: { t: "night", gain: "vp", n: 1, cond: "hasTuck" }, text: "🌙 이 카드 아래 거름이 있으면 🌟1" }),
  hedgehog: T({ id: "hedgehog", name: "고슴도치", emoji: "🦔", zone: "grove", fam: "critter", cost: 3, vp: 3, seed: 1, copies: 2, power: { t: "plant", special: "tuckFree" }, text: "🌱 손의 카드 1장을 공짜로 거름 주기 (아무 카드 아래)" }),
  owl: T({ id: "owl", name: "부엉이", emoji: "🦉", zone: "grove", fam: "critter", cost: 6, vp: 1, seed: 1, copies: 2, power: { t: "night", gain: "card", n: 1, gain2: "vp", n2: 1 }, text: "🌙 카드 1장 + 🌟1" }),
  squirrel: T({ id: "squirrel", name: "다람쥐", emoji: "🐿️", zone: "grove", fam: "critter", cost: 2, vp: 2, seed: 1, copies: 3, power: { t: "stroll", gain: "seed", n: 1 }, text: "🔦 내가 산책할 때 씨앗 +1" }),
  pine: T({ id: "pine", name: "소나무", emoji: "🌲", zone: "grove", fam: "plant", cost: 3, vp: 3, seed: 2, copies: 2, power: { t: "end", gain: "vp", n: 1, per: { k: "zone", z: "grove" } }, text: "🏁 내 🌳숲 카드 1장마다 🌟1 (자기 포함)" }),
  fox: T({ id: "fox", name: "여우", emoji: "🦊", zone: "grove", fam: "critter", cost: 3, vp: 2, seed: 1, copies: 2, power: { t: "night", gain: "vp", n: 1, cond: "catchUp" }, text: "🌙 내가 🌟 단독 1등이 아니면 🌟1, 단독 꼴등이면 🌟2" }),
  leafpile: T({ id: "leafpile", name: "낙엽더미", emoji: "🍂", zone: "grove", fam: "plant", cost: 0, vp: 0, seed: 1, copies: 3, power: { t: "plant", gain: "card", n: 2 }, text: "🌱 카드 2장 뽑기" }),
  bear: T({ id: "bear", name: "반달곰", emoji: "🐻", zone: "grove", fam: "critter", cost: 6, vp: 10, seed: 2, copies: 1, power: { t: "none" }, text: "능력 없음 · 씨앗 값 2" }),
  spider: T({ id: "spider", name: "거미", emoji: "🕷️", zone: "grove", fam: "bug", cost: 2, vp: 1, seed: 1, copies: 2, power: { t: "watch", watch: "stroll", gain: "vp", n: 1, perRound: 1 }, text: "👀 다른 사람이 산책하면 🌟1 (한 밤에 1번)" }),
  deer: T({ id: "deer", name: "고라니", emoji: "🦌", zone: "grove", fam: "critter", cost: 3, vp: 2, seed: 1, copies: 2, power: { t: "plant", gain: "seed", n: 1, per: { k: "zone", z: "grove" }, cap: 3 }, text: "🌱 내 🌳숲 카드 1장마다 씨앗 +1 (최대 3, 자기 포함)" }),
  zelkova: T({ id: "zelkova", name: "느티나무", emoji: "🌳", zone: "grove", fam: "plant", cost: 3, vp: 3, seed: 2, copies: 2, power: { t: "tuck", gain: "card", n: 1, gain2: "vp", n2: 1 }, text: "🍂 거름을 받으면 카드 1장 + 🌟1" }),
};

export const CARD_TYPE_IDS = Object.keys(CARD_TYPES) as CardTypeId[];

/** The deck: card id (index) → type. Fixed order; shuffled by the engine. */
export const DECK: readonly CardTypeId[] = CARD_TYPE_IDS.flatMap((id) => Array<CardTypeId>(CARD_TYPES[id].copies).fill(id));

export const cardType = (id: number): CardType => CARD_TYPES[DECK[id]];

export const TRIGGER_INFO: Record<Trigger, { icon: string; name: string }> = {
  plant: { icon: "🌱", name: "심을 때" },
  night: { icon: "🌙", name: "밤마다" },
  stroll: { icon: "🔦", name: "산책할 때" },
  tuck: { icon: "🍂", name: "거름 받을 때" },
  watch: { icon: "👀", name: "남이 할 때" },
  end: { icon: "🏁", name: "끝날 때" },
  none: { icon: "·", name: "능력 없음" },
};

// ───────────────────────── wishes (secret goals) ─────────────────────────

export type WishId = "meadow" | "pond" | "grove" | "bugs" | "critters" | "plants" | "compost" | "big" | "thrifty" | "even";

export interface WishInfo {
  emoji: string;
  name: string;
  text: string;
  /** [needed, 🌟] low and high tiers */
  tiers: [[number, number], [number, number]];
}

export const WISHES: Record<WishId, WishInfo> = {
  meadow: { emoji: "🌷", name: "꽃밭지기", text: "🌷꽃밭 카드", tiers: [[4, 5], [6, 9]] },
  pond: { emoji: "🪷", name: "연못지기", text: "🪷연못 카드", tiers: [[4, 5], [6, 9]] },
  grove: { emoji: "🌳", name: "숲지기", text: "🌳숲 카드", tiers: [[4, 5], [6, 9]] },
  bugs: { emoji: "🐞", name: "곤충 박사", text: "🐞곤충 카드", tiers: [[3, 5], [5, 9]] },
  critters: { emoji: "🐾", name: "동물 친구", text: "🐾동물 카드", tiers: [[4, 5], [6, 9]] },
  plants: { emoji: "🌿", name: "식물 도감", text: "🌿식물 카드", tiers: [[4, 5], [6, 9]] },
  compost: { emoji: "🍂", name: "거름 장인", text: "정원 전체의 거름", tiers: [[5, 5], [9, 9]] },
  big: { emoji: "💎", name: "큰손 정원사", text: "비용 4 이상 카드", tiers: [[2, 5], [3, 9]] },
  thrifty: { emoji: "🪙", name: "알뜰 정원사", text: "비용 0~1 카드", tiers: [[4, 5], [6, 9]] },
  even: { emoji: "🌈", name: "고른 정원", text: "세 구역 중 가장 적은 구역의 카드", tiers: [[2, 5], [3, 9]] },
};
export const WISH_IDS = Object.keys(WISHES) as WishId[];

// ───────────────────────── commissions (public majorities) ─────────────────────────

export type CommissionId = "meadow" | "pond" | "grove" | "bugs" | "critters" | "plants" | "compost" | "row" | "fireflies";

export interface CommissionInfo {
  emoji: string;
  name: string;
  text: string;
}

export const COMMISSIONS: Record<CommissionId, CommissionInfo> = {
  meadow: { emoji: "🌷", name: "꽃밭 의뢰", text: "🌷꽃밭 카드가 가장 많은 정원" },
  pond: { emoji: "🪷", name: "연못 의뢰", text: "🪷연못 카드가 가장 많은 정원" },
  grove: { emoji: "🌳", name: "숲 의뢰", text: "🌳숲 카드가 가장 많은 정원" },
  bugs: { emoji: "🐞", name: "곤충 의뢰", text: "🐞곤충 카드가 가장 많은 정원" },
  critters: { emoji: "🐾", name: "동물 의뢰", text: "🐾동물 카드가 가장 많은 정원" },
  plants: { emoji: "🌿", name: "식물 의뢰", text: "🌿식물·🍄버섯 카드가 가장 많은 정원" },
  compost: { emoji: "🍂", name: "거름 의뢰", text: "거름이 가장 많은 정원" },
  row: { emoji: "📏", name: "긴 줄 의뢰", text: "가장 긴 한 줄(구역)" },
  fireflies: { emoji: "✨", name: "반딧불 의뢰", text: "모은 🌟 토큰이 가장 많은 정원" },
};
export const COMMISSION_IDS = Object.keys(COMMISSIONS) as CommissionId[];
/** 🌟 for 1st / 2nd place on a commission (2 players: 1st only gets the 2-player value). */
export const COMMISSION_PRIZE = { first: 6, second: 3, duoFirst: 5, duoSecond: 2 };
