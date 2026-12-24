/**
 * 그믐 마을 (Moonless Village) — role script. Original roles for this game
 * (Korean folklore theme); rules text is the source of truth in
 * boardGameRule/그믐마을/그믐마을.md §4.
 */

export type RoleKind = "villager" | "troubled" | "minion" | "demon";
export type Team = "good" | "evil";

export type RoleId =
  // 마을 사람 (villagers)
  | "lamplighter"
  | "fencewatcher"
  | "shaman"
  | "teacher"
  | "constable"
  | "mortician"
  | "hunter"
  | "wellkeeper"
  | "magpie"
  | "chief"
  | "drummer"
  | "totem"
  | "physiognomist"
  // 곤란한 사람 (troubled — good, but hinder the village)
  | "sleepwalker"
  | "drifter"
  | "servant"
  | "coward"
  // 앞잡이 (minions)
  | "poisoner"
  | "fox"
  | "spy"
  | "agitator"
  // 악령 (demons)
  | "eoduksini"
  | "geuseundae";

/** What a role chooses at night (`null` = nothing to choose). */
export interface NightAct {
  /** acts on the first night */
  first: boolean;
  /** acts on every later night */
  other: boolean;
  /** how many players to choose; demons use the night's kill count instead */
  targets: number;
  allowSelf: boolean;
  /** chooses among dead players (염장이) */
  dead?: boolean;
}

export interface RoleDef {
  id: RoleId;
  name: string;
  emoji: string;
  kind: RoleKind;
  /** one line for chips */
  short: string;
  /** full ability text */
  text: string;
  night: NightAct | null;
  /** has information to claim (bots/claim builder) */
  info: boolean;
}

const R = (d: RoleDef) => d;

export const ROLES: Record<RoleId, RoleDef> = {
  lamplighter: R({
    id: "lamplighter",
    name: "등불지기",
    emoji: "🏮",
    kind: "villager",
    short: "첫 밤: 두 사람 중 한 명은 앞잡이",
    text: "첫날 밤, 두 사람을 보고 '이 둘 중 한 명은 앞잡이'라는 것을 알게 된다.",
    night: null,
    info: true,
  }),
  fencewatcher: R({
    id: "fencewatcher",
    name: "담장지기",
    emoji: "🧱",
    kind: "villager",
    short: "매일 밤: 고른 사람의 양옆 중 악한 사람 수",
    text: "매일 밤 한 명(자신 포함)을 골라, 그 사람의 살아 있는 양옆 이웃 두 명 중 악한 사람이 몇 명인지 알게 된다.",
    night: { first: true, other: true, targets: 1, allowSelf: true },
    info: true,
  }),
  shaman: R({
    id: "shaman",
    name: "무당",
    emoji: "🔮",
    kind: "villager",
    short: "매일 밤: 세 명 중에 악령이 있는가",
    text: "매일 밤 세 명(자신 포함 가능)을 골라, 그 셋 중에 악령이 있는지 알게 된다.",
    night: { first: true, other: true, targets: 3, allowSelf: true },
    info: true,
  }),
  teacher: R({
    id: "teacher",
    name: "훈장",
    emoji: "📚",
    kind: "villager",
    short: "첫 밤: 내 왼쪽 절반 중 악한 사람 수",
    text: "첫날 밤, 시계 방향으로 내 다음 자리부터 앉은 사람 절반(자신 제외 인원의 절반, 내림) 중 악한 사람이 몇 명인지 알게 된다.",
    night: null,
    info: true,
  }),
  constable: R({
    id: "constable",
    name: "포졸",
    emoji: "🛡️",
    kind: "villager",
    short: "둘째 밤부터: 한 명을 악령에게서 지킴",
    text: "둘째 밤부터 매일 밤 자신이 아닌 한 명을 골라, 그 사람은 오늘 밤 악령에게 죽지 않는다.",
    night: { first: false, other: true, targets: 1, allowSelf: false },
    info: false,
  }),
  mortician: R({
    id: "mortician",
    name: "염장이",
    emoji: "⚰️",
    kind: "villager",
    short: "둘째 밤부터: 죽은 사람의 역할",
    text: "둘째 밤부터 매일 밤 아직 고르지 않은 죽은 사람 한 명을 골라, 그 사람의 역할을 알게 된다.",
    night: { first: false, other: true, targets: 1, allowSelf: false, dead: true },
    info: true,
  }),
  hunter: R({
    id: "hunter",
    name: "사냥꾼",
    emoji: "🏹",
    kind: "villager",
    short: "한 번: 낮에 쏴서 악이면 처치, 선이면 내가 죽음",
    text: "한 판에 한 번, 낮에 공개적으로 한 명을 쏜다. 그 사람이 악이면 그 사람이 죽고, 선이면 내가 죽는다.",
    night: null,
    info: false,
  }),
  wellkeeper: R({
    id: "wellkeeper",
    name: "우물지기",
    emoji: "🪣",
    kind: "villager",
    short: "매일 밤: 선한 사람 한 명",
    text: "매일 밤, 진행자가 고른 선한 사람 한 명(자신 제외)을 알게 된다.",
    night: null,
    info: true,
  }),
  magpie: R({
    id: "magpie",
    name: "까치",
    emoji: "🐦",
    kind: "villager",
    short: "밤에 죽으면: 한 명이 악인지 확인",
    text: "밤에 죽으면, 다음 낮에 한 명을 골라 그 사람이 악인지 알게 된다.",
    night: null,
    info: true,
  }),
  chief: R({
    id: "chief",
    name: "촌장",
    emoji: "👑",
    kind: "villager",
    short: "지명 두 번 · 3명 남은 날 처형 없으면 선 승리",
    text: "하루에 두 번 지명할 수 있다. 살아 있는 사람이 3명이고 그날 낮이 처형 없이 끝나면 선이 승리한다.",
    night: null,
    info: false,
  }),
  drummer: R({
    id: "drummer",
    name: "고수",
    emoji: "🥁",
    kind: "villager",
    short: "한 번: 낮에 세 명 중 악한 사람 수를 공개",
    text: "한 판에 한 번, 낮에 공개적으로 세 명을 고르면 진행자가 그중 악한 사람이 몇 명인지 모두에게 알린다.",
    night: null,
    info: false,
  }),
  totem: R({
    id: "totem",
    name: "장승지기",
    emoji: "🗿",
    kind: "villager",
    short: "밤에 악령에게 죽지 않음",
    text: "밤에 악령에게 죽지 않는다.",
    night: null,
    info: false,
  }),
  physiognomist: R({
    id: "physiognomist",
    name: "관상가",
    emoji: "👁️",
    kind: "villager",
    short: "매일 밤: 두 사람이 같은 편인가",
    text: "매일 밤 두 명을 골라, 두 사람이 같은 편인지 알게 된다.",
    night: { first: true, other: true, targets: 2, allowSelf: true },
    info: true,
  }),
  sleepwalker: R({
    id: "sleepwalker",
    name: "몽유병자",
    emoji: "🌙",
    kind: "troubled",
    short: "자기가 다른 마을 사람인 줄 앎 — 능력이 안 통함",
    text: "자신이 (이번 판에 없는) 마을 사람 역할이라고 믿는다. 화면에도 그 역할로 보이지만 능력은 실제로 작동하지 않고, 받는 정보는 틀릴 수 있다.",
    night: null,
    info: false,
  }),
  drifter: R({
    id: "drifter",
    name: "떠돌이",
    emoji: "🎒",
    kind: "troubled",
    short: "능력 판정에서 악으로 보일 수 있음",
    text: "선한 사람이지만, 다른 사람의 능력 판정에서 악(앞잡이나 악령)으로 감지될 수 있다.",
    night: null,
    info: false,
  }),
  servant: R({
    id: "servant",
    name: "머슴",
    emoji: "🧹",
    kind: "troubled",
    short: "주인이 찬성할 때만 내 찬성표가 셈",
    text: "매일 밤 자신이 아닌 한 명을 주인으로 고른다. 다음 낮에는 주인도 찬성할 때만 내 찬성표가 센다.",
    night: { first: true, other: true, targets: 1, allowSelf: false },
    info: false,
  }),
  coward: R({
    id: "coward",
    name: "겁쟁이",
    emoji: "😱",
    kind: "troubled",
    short: "내가 처형되면 그날 밤 악령이 한 명 더 죽임",
    text: "내가 처형되면, 그날 밤 악령이 한 명을 더 죽인다.",
    night: null,
    info: false,
  }),
  poisoner: R({
    id: "poisoner",
    name: "독초꾼",
    emoji: "🧪",
    kind: "minion",
    short: "매일 밤: 한 명을 중독시킴",
    text: "매일 밤 자신이 아닌 한 명을 중독시킨다. 중독된 사람은 그 밤과 다음 낮 동안 능력이 망가지고, 받는 정보가 틀릴 수 있다.",
    night: { first: true, other: true, targets: 1, allowSelf: false },
    info: false,
  }),
  fox: R({
    id: "fox",
    name: "둔갑여우",
    emoji: "🦊",
    kind: "minion",
    short: "선으로 보일 수 있음 · 악령이 죽으면 대신 악령이 됨",
    text: "능력 판정에서 선으로 감지될 수 있다. 살아 있는 사람이 5명 이상일 때 악령이 죽으면, 여우가 새 악령이 된다.",
    night: null,
    info: false,
  }),
  spy: R({
    id: "spy",
    name: "밀정",
    emoji: "🕵️",
    kind: "minion",
    short: "매일 밤: 한 명의 진짜 역할",
    text: "매일 밤 자신이 아닌 한 명을 골라, 그 사람의 진짜 역할을 알게 된다.",
    night: { first: true, other: true, targets: 1, allowSelf: false },
    info: false,
  }),
  agitator: R({
    id: "agitator",
    name: "선동꾼",
    emoji: "📣",
    kind: "minion",
    short: "지명 두 번 · 내가 지명한 사람이 처형되면 그날 밤 한 명 더",
    text: "하루에 두 번 지명할 수 있다. 내가 지명한 사람이 그날 처형되면, 그날 밤 악령이 한 명을 더 죽인다.",
    night: null,
    info: false,
  }),
  eoduksini: R({
    id: "eoduksini",
    name: "어둑시니",
    emoji: "🌑",
    kind: "demon",
    short: "둘째 밤부터 매일 밤 한 명을 죽임",
    text: "둘째 밤부터 매일 밤 한 명을 골라 죽인다.",
    night: { first: false, other: true, targets: 1, allowSelf: false },
    info: false,
  }),
  geuseundae: R({
    id: "geuseundae",
    name: "그슨대",
    emoji: "👤",
    kind: "demon",
    short: "매일 밤 한 명 · 처형 없던 날 밤엔 두 명",
    text: "둘째 밤부터 매일 밤 한 명을 골라 죽인다. 그날 낮에 처형이 없었다면 두 명을 죽인다.",
    night: { first: false, other: true, targets: 1, allowSelf: false },
    info: false,
  }),
};

export const VILLAGERS: RoleId[] = ["lamplighter", "fencewatcher", "shaman", "teacher", "constable", "mortician", "hunter", "wellkeeper", "magpie", "chief", "drummer", "totem", "physiognomist"];
export const TROUBLED: RoleId[] = ["sleepwalker", "drifter", "servant", "coward"];
export const MINIONS: RoleId[] = ["poisoner", "fox", "spy", "agitator"];
export const DEMONS: RoleId[] = ["eoduksini", "geuseundae"];
export const ALL_ROLES: RoleId[] = [...VILLAGERS, ...TROUBLED, ...MINIONS, ...DEMONS];

export const KIND_LABEL: Record<RoleKind, string> = { villager: "마을 사람", troubled: "곤란한 사람", minion: "앞잡이", demon: "악령" };
export const KIND_EMOJI: Record<RoleKind, string> = { villager: "🏠", troubled: "🌀", minion: "🗡️", demon: "🌑" };

export const teamOf = (r: RoleId): Team => (ROLES[r].kind === "minion" || ROLES[r].kind === "demon" ? "evil" : "good");
export const isRole = (v: unknown): v is RoleId => typeof v === "string" && v in ROLES;

/**
 * Seats per team by player count (storyteller excluded) — rulebook §2.
 * Evil: 2 up to 9 players, 3 from 10. Troubled seats fill the gap so the
 * village still has 3-7 information roles.
 */
export const COMPOSITION: Record<number, { villager: number; troubled: number; minion: number; demon: number }> = {
  5: { villager: 3, troubled: 0, minion: 1, demon: 1 },
  6: { villager: 4, troubled: 0, minion: 1, demon: 1 },
  7: { villager: 4, troubled: 1, minion: 1, demon: 1 },
  8: { villager: 3, troubled: 3, minion: 1, demon: 1 },
  9: { villager: 5, troubled: 1, minion: 2, demon: 1 },
  10: { villager: 6, troubled: 1, minion: 2, demon: 1 },
  11: { villager: 6, troubled: 2, minion: 2, demon: 1 },
  12: { villager: 7, troubled: 2, minion: 2, demon: 1 },
};
