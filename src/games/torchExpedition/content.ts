/**
 * 횃불 원정대 — 콘텐츠 데이터 (영웅 · 카드 · 적 · 층 · 유물 · 사건).
 * 규칙의 기준은 boardGameRule/횃불원정대/횃불원정대.md — 숫자를 바꾸면 그 문서 §표와
 * balance.sim.test.ts 승률도 함께 확인한다.
 */

export type ClassId = "knight" | "blade" | "mage" | "cleric";
export type CardClass = ClassId | "neutral" | "curse";
export type Rarity = "basic" | "common" | "rare" | "curse";
export type CardType = "attack" | "skill" | "power" | "curse";
/** 카드가 고르게 하는 대상. ally = 쓰러지지 않은 영웅(나 포함), downed = 쓰러진 동료. */
export type CardTarget = "enemy" | "allEnemies" | "self" | "ally" | "downed" | "none";
export type PowerId = "ironWill" | "thorns" | "shadowStep" | "bladeStorm" | "flameHeart" | "sanctuary";

export type Fx =
  | { k: "dmg"; n: number; hits?: number }
  | { k: "dmgRandom"; n: number; hits: number }
  | { k: "bash" }
  | { k: "detonate"; mult: number }
  | { k: "block"; n: number }
  | { k: "blockT"; n: number }
  | { k: "blockAll"; n: number }
  | { k: "heal"; n: number }
  | { k: "healAll"; n: number }
  | { k: "draw"; n: number }
  | { k: "energy"; n: number }
  | { k: "giveEnergy"; n: number }
  | { k: "allyDraw"; n: number }
  | { k: "burn"; n: number }
  | { k: "weak"; n: number }
  | { k: "vuln"; n: number }
  | { k: "stun" }
  | { k: "str"; n: number }
  | { k: "strAll"; n: number }
  | { k: "taunt" }
  | { k: "revive"; n: number }
  | { k: "power"; id: PowerId; n: number }
  | { k: "torch"; n: number }
  | { k: "cleanse" }
  | { k: "selfDmg"; n: number };

export interface CardDef {
  id: string;
  name: string;
  emoji: string;
  cls: CardClass;
  rarity: Rarity;
  type: CardType;
  /** -1 = 낼 수 없음(저주). */
  cost: number;
  target: CardTarget;
  fx: Fx[];
  /** 강화(+) 효과. 없으면 fx 그대로. */
  up?: Fx[];
  upCost?: number;
  exhaust?: boolean;
  /** 강화하면 소멸이 사라짐. */
  upKeep?: boolean;
  /** 봇이 보상·상점에서 매기는 대략적인 가치(0~10). */
  value: number;
}

const C = (d: CardDef) => d;

export const CARDS: Record<string, CardDef> = Object.fromEntries(
  [
    // ── 🛡 기사 ─────────────────────────────────────────────
    C({ id: "k_strike", name: "베기", emoji: "⚔️", cls: "knight", rarity: "basic", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 6 }], up: [{ k: "dmg", n: 9 }], value: 1 }),
    C({ id: "k_guard", name: "방패 들기", emoji: "🛡️", cls: "knight", rarity: "basic", type: "skill", cost: 1, target: "self", fx: [{ k: "block", n: 5 }], up: [{ k: "block", n: 8 }], value: 1 }),
    C({ id: "k_cover", name: "엄호", emoji: "🙌", cls: "knight", rarity: "basic", type: "skill", cost: 1, target: "ally", fx: [{ k: "blockT", n: 7 }], up: [{ k: "blockT", n: 10 }], value: 4 }),
    C({ id: "k_bash", name: "방패 밀치기", emoji: "💥", cls: "knight", rarity: "basic", type: "attack", cost: 1, target: "enemy", fx: [{ k: "bash" }], upCost: 0, value: 4 }),
    C({ id: "k_taunt", name: "도발의 함성", emoji: "📣", cls: "knight", rarity: "common", type: "skill", cost: 1, target: "self", fx: [{ k: "taunt" }, { k: "block", n: 8 }], up: [{ k: "taunt" }, { k: "block", n: 12 }], value: 7 }),
    C({ id: "k_wall", name: "철벽", emoji: "🧱", cls: "knight", rarity: "common", type: "skill", cost: 2, target: "self", fx: [{ k: "block", n: 14 }], up: [{ k: "block", n: 19 }], value: 5 }),
    C({ id: "k_cleave", name: "휩쓸기", emoji: "🌀", cls: "knight", rarity: "common", type: "attack", cost: 1, target: "allEnemies", fx: [{ k: "dmg", n: 7 }], up: [{ k: "dmg", n: 10 }], value: 6 }),
    C({ id: "k_heavy", name: "내려치기", emoji: "🔨", cls: "knight", rarity: "common", type: "attack", cost: 2, target: "enemy", fx: [{ k: "dmg", n: 14 }, { k: "weak", n: 1 }], up: [{ k: "dmg", n: 19 }, { k: "weak", n: 2 }], value: 6 }),
    C({ id: "k_shout", name: "위협", emoji: "😤", cls: "knight", rarity: "common", type: "skill", cost: 1, target: "allEnemies", fx: [{ k: "weak", n: 1 }, { k: "block", n: 5 }], up: [{ k: "weak", n: 2 }, { k: "block", n: 7 }], value: 5 }),
    C({ id: "k_thorns", name: "가시 갑옷", emoji: "🌵", cls: "knight", rarity: "common", type: "power", cost: 1, target: "self", fx: [{ k: "power", id: "thorns", n: 3 }], up: [{ k: "power", id: "thorns", n: 5 }], value: 5 }),
    C({ id: "k_rally", name: "결의", emoji: "💪", cls: "knight", rarity: "common", type: "skill", cost: 1, target: "self", fx: [{ k: "str", n: 2 }], up: [{ k: "str", n: 3 }], exhaust: true, value: 5 }),
    C({ id: "k_shieldAll", name: "방진", emoji: "🏰", cls: "knight", rarity: "rare", type: "skill", cost: 2, target: "none", fx: [{ k: "blockAll", n: 8 }], up: [{ k: "blockAll", n: 11 }], value: 8 }),
    C({ id: "k_ironWill", name: "강철 의지", emoji: "⛓️", cls: "knight", rarity: "rare", type: "power", cost: 1, target: "self", fx: [{ k: "power", id: "ironWill", n: 4 }], up: [{ k: "power", id: "ironWill", n: 6 }], value: 8 }),
    C({ id: "k_bodySlam", name: "몸통 박치기", emoji: "🐗", cls: "knight", rarity: "rare", type: "attack", cost: 1, target: "enemy", fx: [{ k: "block", n: 6 }, { k: "bash" }], up: [{ k: "block", n: 10 }, { k: "bash" }], value: 8 }),
    C({ id: "k_oath", name: "수호자의 맹세", emoji: "🛐", cls: "knight", rarity: "rare", type: "skill", cost: 1, target: "ally", fx: [{ k: "blockT", n: 12 }, { k: "cleanse" }], up: [{ k: "blockT", n: 17 }, { k: "cleanse" }], value: 8 }),

    // ── 🗡 검객 ─────────────────────────────────────────────
    C({ id: "b_strike", name: "찌르기", emoji: "🗡️", cls: "blade", rarity: "basic", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 6 }], up: [{ k: "dmg", n: 9 }], value: 1 }),
    C({ id: "b_dodge", name: "몸 낮추기", emoji: "🌫️", cls: "blade", rarity: "basic", type: "skill", cost: 1, target: "self", fx: [{ k: "block", n: 5 }], up: [{ k: "block", n: 8 }], value: 1 }),
    C({ id: "b_twin", name: "쌍검", emoji: "⚔️", cls: "blade", rarity: "basic", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 4, hits: 2 }], up: [{ k: "dmg", n: 6, hits: 2 }], value: 4 }),
    C({ id: "b_mark", name: "급소 노리기", emoji: "🎯", cls: "blade", rarity: "basic", type: "attack", cost: 1, target: "enemy", fx: [{ k: "vuln", n: 2 }, { k: "dmg", n: 3 }], up: [{ k: "vuln", n: 3 }, { k: "dmg", n: 5 }], value: 5 }),
    C({ id: "b_flurry", name: "연속 찌르기", emoji: "✴️", cls: "blade", rarity: "common", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 2, hits: 4 }], up: [{ k: "dmg", n: 3, hits: 4 }], value: 6 }),
    C({ id: "b_backstab", name: "기습", emoji: "🔪", cls: "blade", rarity: "common", type: "attack", cost: 0, target: "enemy", fx: [{ k: "dmg", n: 9 }], up: [{ k: "dmg", n: 13 }], exhaust: true, value: 5 }),
    C({ id: "b_prep", name: "준비 동작", emoji: "🧘", cls: "blade", rarity: "common", type: "skill", cost: 0, target: "self", fx: [{ k: "draw", n: 2 }], up: [{ k: "draw", n: 3 }], exhaust: true, value: 5 }),
    C({ id: "b_fan", name: "칼날 부채", emoji: "🪭", cls: "blade", rarity: "common", type: "attack", cost: 1, target: "allEnemies", fx: [{ k: "dmg", n: 5 }], up: [{ k: "dmg", n: 8 }], value: 5 }),
    C({ id: "b_smoke", name: "연막탄", emoji: "💨", cls: "blade", rarity: "common", type: "skill", cost: 1, target: "allEnemies", fx: [{ k: "weak", n: 2 }], up: [{ k: "weak", n: 3 }], value: 6 }),
    C({ id: "b_team", name: "협공", emoji: "🤝", cls: "blade", rarity: "common", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 7 }, { k: "vuln", n: 1 }], up: [{ k: "dmg", n: 10 }, { k: "vuln", n: 2 }], value: 6 }),
    C({ id: "b_evade", name: "잔상", emoji: "👥", cls: "blade", rarity: "common", type: "skill", cost: 1, target: "self", fx: [{ k: "block", n: 8 }, { k: "draw", n: 1 }], up: [{ k: "block", n: 11 }, { k: "draw", n: 1 }], value: 6 }),
    C({ id: "b_execute", name: "처형", emoji: "☠️", cls: "blade", rarity: "rare", type: "attack", cost: 2, target: "enemy", fx: [{ k: "dmg", n: 18 }], up: [{ k: "dmg", n: 25 }], value: 8 }),
    C({ id: "b_shadow", name: "그림자 걸음", emoji: "🌑", cls: "blade", rarity: "rare", type: "power", cost: 1, target: "self", fx: [{ k: "power", id: "shadowStep", n: 1 }], upCost: 0, value: 8 }),
    C({ id: "b_storm", name: "칼날 폭풍", emoji: "🌪️", cls: "blade", rarity: "rare", type: "power", cost: 2, target: "self", fx: [{ k: "power", id: "bladeStorm", n: 3 }], up: [{ k: "power", id: "bladeStorm", n: 5 }], value: 8 }),
    C({ id: "b_focus", name: "암살자의 집중", emoji: "👁️", cls: "blade", rarity: "rare", type: "skill", cost: 0, target: "self", fx: [{ k: "energy", n: 2 }], up: [{ k: "energy", n: 2 }, { k: "draw", n: 2 }], exhaust: true, value: 7 }),

    // ── 🔥 마법사 ───────────────────────────────────────────
    C({ id: "m_bolt", name: "마력탄", emoji: "🔮", cls: "mage", rarity: "basic", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 6 }], up: [{ k: "dmg", n: 9 }], value: 1 }),
    C({ id: "m_ward", name: "마력 방벽", emoji: "🔷", cls: "mage", rarity: "basic", type: "skill", cost: 1, target: "self", fx: [{ k: "block", n: 5 }], up: [{ k: "block", n: 8 }], value: 1 }),
    C({ id: "m_ember", name: "불씨", emoji: "🔥", cls: "mage", rarity: "basic", type: "skill", cost: 1, target: "enemy", fx: [{ k: "burn", n: 5 }], up: [{ k: "burn", n: 8 }], value: 4 }),
    C({ id: "m_think", name: "명상", emoji: "📘", cls: "mage", rarity: "basic", type: "skill", cost: 0, target: "self", fx: [{ k: "draw", n: 1 }], up: [{ k: "draw", n: 2 }], value: 3 }),
    C({ id: "m_fireball", name: "화염구", emoji: "☄️", cls: "mage", rarity: "common", type: "attack", cost: 2, target: "enemy", fx: [{ k: "dmg", n: 11 }, { k: "burn", n: 3 }], up: [{ k: "dmg", n: 15 }, { k: "burn", n: 4 }], value: 6 }),
    C({ id: "m_wave", name: "화염 파도", emoji: "🌊", cls: "mage", rarity: "common", type: "attack", cost: 2, target: "allEnemies", fx: [{ k: "dmg", n: 7 }, { k: "burn", n: 2 }], up: [{ k: "dmg", n: 10 }, { k: "burn", n: 3 }], value: 7 }),
    C({ id: "m_frost", name: "냉기 화살", emoji: "❄️", cls: "mage", rarity: "common", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 5 }, { k: "weak", n: 2 }], up: [{ k: "dmg", n: 8 }, { k: "weak", n: 2 }], value: 6 }),
    C({ id: "m_barrier", name: "마력 장막", emoji: "🫧", cls: "mage", rarity: "common", type: "skill", cost: 2, target: "none", fx: [{ k: "blockAll", n: 6 }], up: [{ k: "blockAll", n: 9 }], value: 6 }),
    C({ id: "m_haste", name: "가속 주문", emoji: "⏩", cls: "mage", rarity: "common", type: "skill", cost: 1, target: "ally", fx: [{ k: "giveEnergy", n: 1 }, { k: "allyDraw", n: 1 }], upCost: 0, value: 5 }),
    C({ id: "m_arcane", name: "비전 탄막", emoji: "✨", cls: "mage", rarity: "common", type: "attack", cost: 1, target: "none", fx: [{ k: "dmgRandom", n: 3, hits: 4 }], up: [{ k: "dmgRandom", n: 4, hits: 4 }], value: 5 }),
    C({ id: "m_shock", name: "벼락", emoji: "⚡", cls: "mage", rarity: "rare", type: "attack", cost: 2, target: "enemy", fx: [{ k: "dmg", n: 10 }, { k: "stun" }], up: [{ k: "dmg", n: 15 }, { k: "stun" }], exhaust: true, value: 8 }),
    C({ id: "m_detonate", name: "점화 폭발", emoji: "💣", cls: "mage", rarity: "rare", type: "attack", cost: 1, target: "enemy", fx: [{ k: "detonate", mult: 2 }], up: [{ k: "detonate", mult: 3 }], value: 7 }),
    C({ id: "m_heart", name: "불꽃 심장", emoji: "❤️‍🔥", cls: "mage", rarity: "rare", type: "power", cost: 1, target: "self", fx: [{ k: "power", id: "flameHeart", n: 2 }], up: [{ k: "power", id: "flameHeart", n: 3 }], value: 7 }),
    C({ id: "m_inferno", name: "업화", emoji: "🌋", cls: "mage", rarity: "rare", type: "skill", cost: 2, target: "allEnemies", fx: [{ k: "burn", n: 7 }], up: [{ k: "burn", n: 10 }], value: 8 }),
    C({ id: "m_kindle", name: "횃불 지피기", emoji: "🕯️", cls: "mage", rarity: "rare", type: "skill", cost: 1, target: "none", fx: [{ k: "torch", n: 2 }, { k: "draw", n: 1 }], up: [{ k: "torch", n: 3 }, { k: "draw", n: 1 }], exhaust: true, value: 6 }),

    // ── ✨ 사제 ─────────────────────────────────────────────
    C({ id: "c_smite", name: "징벌", emoji: "🔆", cls: "cleric", rarity: "basic", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 6 }], up: [{ k: "dmg", n: 9 }], value: 1 }),
    C({ id: "c_shield", name: "보호막", emoji: "🛡️", cls: "cleric", rarity: "basic", type: "skill", cost: 1, target: "ally", fx: [{ k: "blockT", n: 5 }], up: [{ k: "blockT", n: 8 }], value: 2 }),
    C({ id: "c_heal", name: "치유의 빛", emoji: "💖", cls: "cleric", rarity: "basic", type: "skill", cost: 1, target: "ally", fx: [{ k: "heal", n: 6 }], up: [{ k: "heal", n: 9 }], value: 4 }),
    C({ id: "c_cheer", name: "격려", emoji: "📯", cls: "cleric", rarity: "basic", type: "skill", cost: 1, target: "ally", fx: [{ k: "allyDraw", n: 2 }], up: [{ k: "allyDraw", n: 3 }], value: 4 }),
    C({ id: "c_prayer", name: "기도", emoji: "🙏", cls: "cleric", rarity: "common", type: "skill", cost: 1, target: "none", fx: [{ k: "healAll", n: 4 }], up: [{ k: "healAll", n: 6 }], value: 6 }),
    C({ id: "c_holy", name: "성광", emoji: "🌟", cls: "cleric", rarity: "common", type: "attack", cost: 2, target: "allEnemies", fx: [{ k: "dmg", n: 7 }, { k: "weak", n: 1 }], up: [{ k: "dmg", n: 10 }, { k: "weak", n: 1 }], value: 6 }),
    C({ id: "c_aegis", name: "신성한 방패", emoji: "⛨", cls: "cleric", rarity: "common", type: "skill", cost: 2, target: "none", fx: [{ k: "blockAll", n: 8 }], up: [{ k: "blockAll", n: 11 }], value: 7 }),
    C({ id: "c_purify", name: "정화", emoji: "💧", cls: "cleric", rarity: "common", type: "skill", cost: 0, target: "ally", fx: [{ k: "cleanse" }, { k: "heal", n: 3 }], up: [{ k: "cleanse" }, { k: "heal", n: 6 }], value: 4 }),
    C({ id: "c_inspire", name: "고무", emoji: "🎺", cls: "cleric", rarity: "common", type: "skill", cost: 1, target: "ally", fx: [{ k: "giveEnergy", n: 1 }, { k: "blockT", n: 4 }], up: [{ k: "giveEnergy", n: 1 }, { k: "blockT", n: 8 }], value: 5 }),
    C({ id: "c_martyr", name: "희생", emoji: "🩸", cls: "cleric", rarity: "common", type: "skill", cost: 1, target: "ally", fx: [{ k: "heal", n: 11 }, { k: "selfDmg", n: 3 }], up: [{ k: "heal", n: 15 }, { k: "selfDmg", n: 3 }], value: 5 }),
    C({ id: "c_guide", name: "인도의 빛", emoji: "🕯️", cls: "cleric", rarity: "common", type: "skill", cost: 1, target: "none", fx: [{ k: "torch", n: 1 }, { k: "draw", n: 1 }], up: [{ k: "torch", n: 2 }, { k: "draw", n: 1 }], exhaust: true, value: 4 }),
    C({ id: "c_judge", name: "심판", emoji: "⚖️", cls: "cleric", rarity: "rare", type: "attack", cost: 2, target: "enemy", fx: [{ k: "dmg", n: 12 }, { k: "vuln", n: 2 }], up: [{ k: "dmg", n: 16 }, { k: "vuln", n: 3 }], value: 7 }),
    C({ id: "c_sanct", name: "성역", emoji: "⛪", cls: "cleric", rarity: "rare", type: "power", cost: 1, target: "self", fx: [{ k: "power", id: "sanctuary", n: 3 }], up: [{ k: "power", id: "sanctuary", n: 5 }], value: 8 }),
    C({ id: "c_revive", name: "부활", emoji: "🕊️", cls: "cleric", rarity: "rare", type: "skill", cost: 2, target: "downed", fx: [{ k: "revive", n: 15 }], up: [{ k: "revive", n: 25 }], exhaust: true, value: 7 }),
    C({ id: "c_bless", name: "축복", emoji: "👼", cls: "cleric", rarity: "rare", type: "skill", cost: 1, target: "none", fx: [{ k: "strAll", n: 1 }], upCost: 0, exhaust: true, value: 8 }),

    // ── 🎒 공용 ─────────────────────────────────────────────
    C({ id: "n_potion", name: "회복 물약", emoji: "🧪", cls: "neutral", rarity: "common", type: "skill", cost: 0, target: "self", fx: [{ k: "heal", n: 8 }], up: [{ k: "heal", n: 12 }], exhaust: true, value: 4 }),
    C({ id: "n_rope", name: "밧줄 던지기", emoji: "🪢", cls: "neutral", rarity: "common", type: "skill", cost: 1, target: "ally", fx: [{ k: "blockT", n: 6 }, { k: "allyDraw", n: 1 }], up: [{ k: "blockT", n: 9 }, { k: "allyDraw", n: 1 }], value: 5 }),
    C({ id: "n_flask", name: "화염병", emoji: "🍾", cls: "neutral", rarity: "common", type: "attack", cost: 1, target: "allEnemies", fx: [{ k: "dmg", n: 4 }, { k: "burn", n: 2 }], up: [{ k: "dmg", n: 6 }, { k: "burn", n: 3 }], value: 5 }),
    C({ id: "n_torch", name: "횃불 휘두르기", emoji: "🔥", cls: "neutral", rarity: "common", type: "attack", cost: 1, target: "enemy", fx: [{ k: "dmg", n: 8 }, { k: "burn", n: 2 }], up: [{ k: "dmg", n: 11 }, { k: "burn", n: 3 }], value: 5 }),
    C({ id: "n_rations", name: "비상식량", emoji: "🍞", cls: "neutral", rarity: "rare", type: "skill", cost: 1, target: "none", fx: [{ k: "healAll", n: 6 }], up: [{ k: "healAll", n: 9 }], exhaust: true, value: 6 }),
    C({ id: "n_map", name: "탐험가의 지도", emoji: "🗺️", cls: "neutral", rarity: "rare", type: "skill", cost: 0, target: "self", fx: [{ k: "draw", n: 2 }, { k: "energy", n: 1 }], up: [{ k: "draw", n: 3 }, { k: "energy", n: 1 }], exhaust: true, value: 6 }),

    // ── 저주 ────────────────────────────────────────────────
    C({ id: "x_fear", name: "공포", emoji: "😱", cls: "curse", rarity: "curse", type: "curse", cost: -1, target: "none", fx: [], value: -4 }),
  ].map((c) => [c.id, c]),
);

export interface ClassDef {
  id: ClassId;
  name: string;
  emoji: string;
  hp: number;
  color: string;
  role: string;
  starter: string[];
}

export const CLASSES: Record<ClassId, ClassDef> = {
  knight: { id: "knight", name: "기사", emoji: "🛡️", hp: 50, color: "#60a5fa", role: "튼튼한 방패 — 동료를 엄호하고 적의 공격을 끌어와요", starter: ["k_strike", "k_strike", "k_strike", "k_strike", "k_guard", "k_guard", "k_guard", "k_guard", "k_cover", "k_bash"] },
  blade: { id: "blade", name: "검객", emoji: "🗡️", hp: 40, color: "#f472b6", role: "연타의 달인 — 약점을 찌르고 한 번에 많이 베요", starter: ["b_strike", "b_strike", "b_strike", "b_strike", "b_dodge", "b_dodge", "b_dodge", "b_dodge", "b_twin", "b_mark"] },
  mage: { id: "mage", name: "마법사", emoji: "🔥", hp: 34, color: "#fb923c", role: "불꽃 마법 — 화상으로 여러 적을 서서히 태워요", starter: ["m_bolt", "m_bolt", "m_bolt", "m_bolt", "m_ward", "m_ward", "m_ward", "m_ward", "m_ember", "m_think"] },
  cleric: { id: "cleric", name: "사제", emoji: "✨", hp: 42, color: "#a3e635", role: "빛의 치유사 — 동료를 고치고 지켜 주고 힘을 보태요", starter: ["c_smite", "c_smite", "c_smite", "c_smite", "c_shield", "c_shield", "c_shield", "c_shield", "c_heal", "c_cheer"] },
};
export const CLASS_IDS: ClassId[] = ["knight", "blade", "mage", "cleric"];

export const POWERS: Record<PowerId, { name: string; emoji: string; text: (n: number) => string }> = {
  ironWill: { name: "강철 의지", emoji: "⛓️", text: (n) => `내 턴을 마칠 때 방어 ${n}` },
  thorns: { name: "가시", emoji: "🌵", text: (n) => `나를 때린 적에게 피해 ${n}` },
  shadowStep: { name: "그림자 걸음", emoji: "🌑", text: (n) => `라운드마다 카드 ${n}장 더 뽑기` },
  bladeStorm: { name: "칼날 폭풍", emoji: "🌪️", text: (n) => `라운드 시작에 모든 적에게 피해 ${n}` },
  flameHeart: { name: "불꽃 심장", emoji: "❤️‍🔥", text: (n) => `화상을 걸 때마다 화상 +${n}` },
  sanctuary: { name: "성역", emoji: "⛪", text: (n) => `내 턴을 마칠 때 HP가 가장 낮은 동료 회복 ${n}` },
};

// ── 적 ─────────────────────────────────────────────────────

export interface EnemyMove {
  name: string;
  atk?: number;
  hits?: number;
  /** atk가 모든 영웅에게. */
  all?: boolean;
  block?: number;
  str?: number;
  /** 모든 적 힘 +n. */
  strAll?: number;
  weak?: number;
  vuln?: number;
  /** weak/vuln을 모든 영웅에게. */
  debuffAll?: boolean;
  heal?: number;
  summon?: string;
  summonCount?: number;
  eatTorch?: boolean;
}

export interface EnemyDef {
  id: string;
  name: string;
  emoji: string;
  hp: number;
  moves: EnemyMove[];
  pattern: "cycle" | "random";
  /** 기절에 면역. */
  boss?: boolean;
}

const E = (d: EnemyDef) => d;

export const ENEMIES: Record<string, EnemyDef> = Object.fromEntries(
  [
    // 1층 — 이끼 낀 회랑
    E({ id: "slime", name: "이끼 슬라임", emoji: "🟢", hp: 15, pattern: "cycle", moves: [{ name: "몸통 박치기", atk: 6 }, { name: "끈적이 뱉기", atk: 3, weak: 1 }] }),
    E({ id: "rat", name: "굴쥐", emoji: "🐀", hp: 10, pattern: "random", moves: [{ name: "물기", atk: 5 }, { name: "할퀴기", atk: 3, hits: 2 }] }),
    E({ id: "goblin", name: "고블린 약탈자", emoji: "👺", hp: 20, pattern: "cycle", moves: [{ name: "약탈", atk: 8 }, { name: "함성", str: 2, block: 5 }, { name: "칼질", atk: 6 }] }),
    E({ id: "bat", name: "동굴 박쥐", emoji: "🦇", hp: 9, pattern: "random", moves: [{ name: "초음파", atk: 2, hits: 3 }, { name: "흡혈", atk: 5 }] }),
    E({ id: "golem", name: "바위 골렘", emoji: "🪨", hp: 58, pattern: "cycle", moves: [{ name: "바위 주먹", atk: 13 }, { name: "굳기", block: 14 }, { name: "지진", atk: 7, all: true }] }),
    E({ id: "wolf", name: "늑대 우두머리", emoji: "🐺", hp: 48, pattern: "cycle", moves: [{ name: "연속 물기", atk: 6, hits: 2 }, { name: "울부짖음", str: 3, block: 6 }, { name: "목덜미 물기", atk: 12, vuln: 1 }] }),
    E({ id: "troll", name: "동굴 트롤", emoji: "🧌", hp: 88, pattern: "cycle", boss: true, moves: [{ name: "몽둥이", atk: 12 }, { name: "포효", str: 3, block: 8 }, { name: "휩쓸기", atk: 8, all: true }, { name: "내려찍기", atk: 17 }] }),

    // 2층 — 버섯 지하 호수
    E({ id: "spore", name: "포자 버섯", emoji: "🍄", hp: 22, pattern: "cycle", moves: [{ name: "포자 구름", atk: 3, all: true, weak: 1, debuffAll: true }, { name: "박치기", atk: 9 }] }),
    E({ id: "skeleton", name: "해골 병사", emoji: "💀", hp: 26, pattern: "cycle", moves: [{ name: "녹슨 칼", atk: 10 }, { name: "방패", block: 10 }, { name: "찌르기", atk: 7, vuln: 1 }] }),
    E({ id: "cultist", name: "그림자 신도", emoji: "🧙", hp: 24, pattern: "cycle", moves: [{ name: "어둠의 의식", strAll: 2 }, { name: "저주의 칼", atk: 9 }, { name: "저주의 칼", atk: 9 }] }),
    E({ id: "spider", name: "동굴 거미", emoji: "🕷️", hp: 28, pattern: "random", moves: [{ name: "독니", atk: 5, hits: 2, weak: 1 }, { name: "덮치기", atk: 12 }] }),
    E({ id: "croc", name: "늪 악어", emoji: "🐊", hp: 92, pattern: "cycle", moves: [{ name: "물어뜯기", atk: 17 }, { name: "단단한 껍질", block: 14, str: 2 }, { name: "꼬리치기", atk: 8, all: true }] }),
    E({ id: "mushKing", name: "버섯 왕", emoji: "👑", hp: 80, pattern: "cycle", moves: [{ name: "포자 폭발", atk: 6, all: true, vuln: 1, debuffAll: true }, { name: "버섯 소환", summon: "spore", summonCount: 1 }, { name: "왕의 일격", atk: 16 }] }),
    E({ id: "hydra", name: "늪지 히드라", emoji: "🐍", hp: 122, pattern: "cycle", boss: true, moves: [{ name: "세 머리 물기", atk: 7, hits: 3 }, { name: "독안개", atk: 9, all: true, weak: 1, debuffAll: true }, { name: "재생", heal: 18, str: 2 }, { name: "집중 공격", atk: 19 }] }),

    // 3층 — 용암 심층
    E({ id: "imp", name: "불꽃 임프", emoji: "👹", hp: 26, pattern: "cycle", moves: [{ name: "불똥", atk: 5, all: true }, { name: "할퀴기", atk: 11 }] }),
    E({ id: "lavaGolem", name: "용암 골렘", emoji: "🗿", hp: 44, pattern: "cycle", moves: [{ name: "굳기", block: 15 }, { name: "용암 주먹", atk: 17 }] }),
    E({ id: "darkKnight", name: "타락 기사", emoji: "🦹", hp: 40, pattern: "cycle", moves: [{ name: "검은 베기", atk: 13 }, { name: "약점 찌르기", atk: 8, vuln: 2 }, { name: "방어 태세", block: 13 }] }),
    E({ id: "wraith", name: "망령", emoji: "👻", hp: 30, pattern: "cycle", moves: [{ name: "저주", weak: 2, vuln: 1 }, { name: "영혼 흡수", atk: 14 }] }),
    E({ id: "wyvern", name: "화염 와이번", emoji: "🐉", hp: 125, pattern: "cycle", moves: [{ name: "화염 숨결", atk: 11, all: true }, { name: "할퀴기", atk: 9, hits: 2 }, { name: "비상", str: 3, block: 16 }] }),
    E({ id: "magmaLord", name: "마그마 군주", emoji: "🌋", hp: 115, pattern: "cycle", moves: [{ name: "분화", atk: 9, all: true }, { name: "마그마 갑옷", block: 20 }, { name: "용암 망치", atk: 22 }] }),
    E({ id: "eater", name: "어둠을 먹는 자", emoji: "🌑", hp: 230, pattern: "cycle", boss: true, moves: [{ name: "빛 삼키기", eatTorch: true }, { name: "어둠의 손", atk: 17 }, { name: "칠흑 파도", atk: 11, all: true }, { name: "그림자 소환", summon: "shade", summonCount: 2 }, { name: "심연", atk: 8, hits: 3 }] }),
    E({ id: "shade", name: "그림자", emoji: "👤", hp: 12, pattern: "cycle", moves: [{ name: "그림자 손톱", atk: 7 }] }),

    // 사건 — 수상한 상자
    E({ id: "mimic", name: "미믹", emoji: "📦", hp: 42, pattern: "cycle", moves: [{ name: "덥석 물기", atk: 11 }, { name: "혀 휘감기", atk: 4, weak: 2 }, { name: "뚜껑 닫기", block: 12 }] }),
  ].map((e) => [e.id, e]),
);

/** 빛 삼키기: 횃불이 남아 있으면 1 태우고 방어, 없으면 힘. */
export const EAT_TORCH = { block: 12, str: 3 };

export interface Biome {
  name: string;
  emoji: string;
  /** 일반 전투 조합. */
  normals: string[][];
  elites: string[];
  guardian: string;
  /** 배경 그라데이션. */
  bg: [string, string];
}

export const BIOMES: Biome[] = [
  {
    name: "이끼 낀 회랑",
    emoji: "🌿",
    normals: [["slime", "rat"], ["goblin"], ["rat", "rat", "bat"], ["bat", "slime"], ["slime", "slime"], ["goblin", "rat"]],
    elites: ["golem", "wolf"],
    guardian: "troll",
    bg: ["#16341f", "#07120b"],
  },
  {
    name: "버섯 지하 호수",
    emoji: "🍄",
    normals: [["skeleton", "spore"], ["spider", "spore"], ["cultist", "skeleton"], ["spider", "spider"], ["cultist", "spore", "spore"], ["skeleton", "skeleton"]],
    elites: ["croc", "mushKing"],
    guardian: "hydra",
    bg: ["#1d1838", "#0a0816"],
  },
  {
    name: "용암 심층",
    emoji: "🌋",
    normals: [["imp", "imp"], ["lavaGolem", "imp"], ["darkKnight"], ["wraith", "imp"], ["darkKnight", "wraith"], ["lavaGolem", "wraith"]],
    elites: ["wyvern", "magmaLord"],
    guardian: "eater",
    bg: ["#3a130a", "#120503"],
  },
];

// ── 방 ─────────────────────────────────────────────────────

export type RoomKind = "combat" | "elite" | "event" | "treasure" | "campfire" | "shop" | "guardian" | "boss";

export const ROOMS: Record<RoomKind, { name: string; emoji: string; hint: string }> = {
  combat: { name: "전투", emoji: "⚔️", hint: "몬스터와 싸워요 · 이기면 카드 보상과 골드" },
  elite: { name: "정예", emoji: "💀", hint: "강한 적 · 이기면 유물과 좋은 카드, 횃불 +1" },
  event: { name: "사건", emoji: "❓", hint: "무슨 일이 생길지 몰라요 · 모두 함께 선택" },
  treasure: { name: "보물", emoji: "💰", hint: "골드 +25 · 횃불 +2" },
  campfire: { name: "모닥불", emoji: "🏕️", hint: "각자 휴식(회복) · 연마(카드 강화) · 장작(횃불 +2)" },
  shop: { name: "상인", emoji: "🛒", hint: "각자 골드로 카드 구매 · 카드 제거 · 붕대 · 횃불" },
  guardian: { name: "층 수문장", emoji: "🚪", hint: "이 층의 수문장 · 이기면 유물을 얻고 다음 층으로" },
  boss: { name: "최종 보스", emoji: "🌑", hint: "어둠을 먹는 자 · 이기면 원정 성공!" },
};

// ── 유물 ───────────────────────────────────────────────────

export type RelicId = "candle" | "amulet" | "battery" | "jerky" | "pouch" | "whetstone" | "prophecy" | "phoenix" | "backpack" | "flint" | "herbs" | "angel";

export const RELICS: Record<RelicId, { name: string; emoji: string; text: string; value: number }> = {
  candle: { name: "영원의 양초", emoji: "🕯️", text: "방에 들어갈 때 3번에 1번은 횃불을 태우지 않아요", value: 6 },
  amulet: { name: "수호의 부적", emoji: "🧿", text: "전투 시작 시 모든 영웅 방어 6", value: 7 },
  battery: { name: "번개 병", emoji: "⚡", text: "전투 첫 라운드에 모든 영웅 에너지 +1", value: 7 },
  jerky: { name: "말린 고기", emoji: "🍖", text: "전투에서 이기면 모든 영웅 HP 5 회복", value: 6 },
  pouch: { name: "행운 주머니", emoji: "💰", text: "얻는 골드 +50%", value: 4 },
  whetstone: { name: "숫돌", emoji: "🪨", text: "전투 시작 시 모든 영웅 힘 +1", value: 8 },
  prophecy: { name: "예언 수정", emoji: "🔮", text: "전투 시작 시 모든 적 취약 2", value: 7 },
  phoenix: { name: "불사조 깃털", emoji: "🪶", text: "원정 중 한 번, 쓰러질 영웅이 HP 12로 버텨요", value: 6 },
  backpack: { name: "큰 배낭", emoji: "🎒", text: "전투 첫 라운드에 모든 영웅 카드 2장 더", value: 6 },
  flint: { name: "부싯돌", emoji: "🪵", text: "전투에서 이길 때마다 횃불 +1", value: 6 },
  herbs: { name: "약초 주머니", emoji: "🌿", text: "모닥불 휴식 회복 30% → 50% · 쓰러졌던 영웅이 HP 50%로 일어나요", value: 5 },
  angel: { name: "수호 천사", emoji: "👼", text: "라운드마다 HP가 가장 낮은 영웅 방어 5", value: 7 },
};
export const RELIC_IDS = Object.keys(RELICS) as RelicId[];

// ── 사건 ───────────────────────────────────────────────────

export interface EventDef {
  id: string;
  name: string;
  emoji: string;
  text: string;
  options: { label: string; desc: string }[];
}

export const EVENTS: EventDef[] = [
  { id: "altar", name: "고대 제단", emoji: "🗿", text: "핏자국이 말라붙은 제단이 희미하게 빛나요. 무언가를 바치면 힘을 줄 것 같아요.", options: [{ label: "🩸 피를 바친다", desc: "모두 HP −7 · 각자 무작위 카드 2장 강화" }, { label: "🚶 지나친다", desc: "아무 일도 없어요" }] },
  { id: "camp", name: "버려진 야영지", emoji: "⛺", text: "누군가 급히 떠난 야영지. 아직 따뜻한 침낭과 마른 장작이 남아 있어요.", options: [{ label: "😴 쉬어 간다", desc: "모두 HP +12 · 횃불 −1" }, { label: "🪵 장작을 챙긴다", desc: "횃불 +2" }] },
  { id: "ghost", name: "떠도는 상인 유령", emoji: "👻", text: "반투명한 상인이 보따리를 펼쳐요. \"골드만 주면 귀한 물건을 드리지…\"", options: [{ label: "💰 거래한다", desc: "모두 골드 −30 (모자라면 있는 만큼) · 유물 1개" }, { label: "🙅 거절한다", desc: "아무 일도 없어요" }] },
  { id: "spring", name: "신비한 샘", emoji: "💧", text: "푸른빛 샘물이 솟아요. 바닥엔 동전이 잔뜩 깔려 있어요.", options: [{ label: "🥤 마신다", desc: "모두 최대 HP +5 (HP도 +5)" }, { label: "🪙 동전을 던진다", desc: "모두 골드 −20 · 각자 기본 카드 1장 제거" }] },
  { id: "web", name: "거미줄 통로", emoji: "🕸️", text: "길이 끈적한 거미줄로 꽉 막혀 있어요. 속에 반짝이는 것이 걸려 있네요.", options: [{ label: "🔥 불태운다", desc: "횃불 −2" }, { label: "✋ 헤치고 간다", desc: "모두 HP −6 · 골드 +20" }] },
  { id: "chest", name: "수상한 상자", emoji: "📦", text: "복도 한가운데 놓인 화려한 상자. 너무 수상해요… 숨소리가 들리는 것 같기도?", options: [{ label: "🔓 연다", desc: "반반 확률: 모두 골드 +45 / 미믹과 전투" }, { label: "🚶 무시한다", desc: "아무 일도 없어요" }] },
  { id: "lost", name: "길 잃은 탐험가", emoji: "🧝", text: "횃불이 꺼진 탐험가가 떨고 있어요. 불을 나눠 주면 비밀 기술을 알려 준대요.", options: [{ label: "🔥 불을 나눠 준다", desc: "횃불 −1 · 모두 카드 보상 1번 (희귀 확률↑)" }, { label: "🙈 모른 척한다", desc: "모두 공포 카드를 받아요 (낼 수 없는 카드)" }] },
  { id: "brazier", name: "꺼져가는 화로", emoji: "🔥", text: "오래된 화로에 불씨가 아직 남아 있어요. 손을 데면서라도 옮겨 붙일까요?", options: [{ label: "🔥 불씨를 옮긴다", desc: "횃불 +3 · 모두 HP −5" }, { label: "🙌 손을 녹인다", desc: "모두 HP +8" }] },
  { id: "gambler", name: "도박꾼 고블린", emoji: "🎲", text: "\"주사위 한 판 어때? 이기면 두 배!\" 고블린이 이를 드러내며 웃어요.", options: [{ label: "🎲 내기를 건다", desc: "반반 확률: 모두 골드 +40 / 모두 골드 −25" }, { label: "👊 쫓아낸다", desc: "모두 HP −3" }] },
];

// ── 숫자 ───────────────────────────────────────────────────

export const TUNING = {
  energy: 3,
  handSize: 5,
  maxHand: 10,
  torchStart: 7,
  torchMax: 10,
  darkHpLoss: 4,
  darkEnemyStr: 2,
  darkBossStr: 4,
  reviveFrac: 0.3,
  restFrac: 0.3,
  guardianHealFrac: 0.3,
  woodTorch: 2,
  treasureGold: 25,
  treasureTorch: 2,
  goldNormal: 15,
  goldElite: 30,
  goldGuardian: 40,
  /** 영웅 수(1~4)별 적 HP 배수. */
  hpMul: [1, 0.8, 1.8, 2.7, 3.9],
  /** 영웅 수별 적 단일 공격 배수. */
  atkMul: [1, 0.9, 1.45, 1.9, 2.45],
  /** 영웅 수별 적 전체 공격 배수. */
  allMul: [1, 0.9, 1.15, 1.3, 1.5],
  /** 이 인원부터 일반 전투에 약한 적 하나 추가. */
  extraEnemyFrom: 3,
  priceCommon: 45,
  priceRare: 75,
  priceNeutral: 50,
  priceRemove: 60,
  priceBandage: 30,
  bandageHeal: 15,
  priceTorch: 40,
  shopTorch: 2,
  shopTorchLimit: 2,
};
