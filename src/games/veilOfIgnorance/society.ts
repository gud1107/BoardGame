/**
 * 무지의 장막 — the data: classes, law cards, era cards and creeds.
 * Rules: boardGameRule/무지의장막/무지의장막.md (§2 components, §5 creeds).
 *
 * Every card speaks one language: a plain "+/− income per class" row. A player
 * never needs to know the philosophy behind a card to read what it does to the
 * class they might be born into.
 */

export type ClassId = 0 | 1 | 2 | 3 | 4;

export interface SocialClass {
  id: ClassId;
  name: string;
  icon: string;
  /** income before laws and era */
  base: number;
}

/** Highest to lowest. The index is the column in every delta row. */
export const CLASSES: readonly SocialClass[] = [
  { id: 0, name: "부자", icon: "👑", base: 10 },
  { id: 1, name: "상인", icon: "💼", base: 7 },
  { id: 2, name: "장인", icon: "🔧", base: 5 },
  { id: 3, name: "농부", icon: "🌾", base: 3 },
  { id: 4, name: "환자", icon: "🤒", base: 1 },
];

/** How many people of each class a village of n has (rulebook §3). Public. */
export const COMPOSITION: Record<number, readonly number[]> = {
  3: [1, 0, 1, 0, 1],
  4: [1, 1, 0, 1, 1],
  5: [1, 1, 1, 1, 1],
  6: [1, 1, 2, 1, 1],
  7: [1, 1, 2, 2, 1],
  8: [1, 2, 2, 2, 1],
};

export type Deltas = readonly [number, number, number, number, number];
export type Lean = "share" | "free" | "common";

export const LEANS: Record<Lean, { icon: string; label: string }> = {
  share: { icon: "🤲", label: "나눔" },
  free: { icon: "🗽", label: "자유" },
  common: { icon: "🏛️", label: "공동" },
};

export interface Law {
  id: number;
  name: string;
  icon: string;
  lean: Lean;
  deltas: Deltas;
  /** the question the card asks — shown on the card, never scored */
  question: string;
}

const L = (name: string, icon: string, lean: Lean, deltas: Deltas, question: string): Omit<Law, "id"> => ({ name, icon, lean, deltas, question });

export const LAWS: readonly Law[] = [
  // 🤲 나눔
  L("누진세", "📊", "share", [-4, -2, 0, 2, 3], "많이 번 사람이 더 내는 건 공정일까, 벌일까?"),
  L("무상 의료", "🏥", "share", [-2, -1, 0, 0, 4], "아픈 건 누구의 책임일까?"),
  L("기본소득", "🪙", "share", [-3, -1, 0, 2, 2], "일하지 않아도 먹고살 권리가 있을까?"),
  L("상속세", "⚱️", "share", [-5, -1, 1, 2, 2], "부모의 노력은 아이의 것일까?"),
  L("최저임금", "🧾", "share", [-2, -2, 2, 2, 0], "일의 값은 누가 정해야 할까?"),
  L("무상 교육", "🎒", "share", [-2, -1, 1, 2, 1], "출발선이 같으면 결과는 달라도 괜찮을까?"),
  L("빚 탕감", "✂️", "share", [-3, -2, 0, 3, 2], "갚지 못한 약속은 용서해도 될까?"),
  L("토지 나누기", "🗺️", "share", [-4, 0, 0, 4, 1], "땅은 처음에 누구의 것이었을까?"),
  L("공공 주택", "🏘️", "share", [-2, -2, 1, 1, 3], "집은 상품일까, 권리일까?"),
  L("이웃 돌봄 의무", "🫶", "share", [-1, -1, -1, -1, 5], "착한 일을 법으로 시켜도 될까?"),
  L("똑같이 나누기", "🟰", "share", [-6, -2, 0, 2, 4], "모두 똑같으면, 그건 공정할까?"),
  // 🗽 자유
  L("감세", "💸", "free", [4, 2, 0, -1, -2], "내가 번 돈은 전부 내 것일까?"),
  L("자유 무역", "🚢", "free", [2, 4, 1, -2, -1], "모두가 부유해지면 뒤처진 사람은 참아야 할까?"),
  L("사유지 울타리", "🚧", "free", [4, 1, 0, -2, -1], "먼저 온 사람이 임자일까?"),
  L("규제 폐지", "🪓", "free", [3, 3, -1, -1, 0], "막지 않으면 다 잘될까?"),
  L("성과급", "🎯", "free", [2, 2, 2, -1, -2], "재능도 운이라면, 보상은 정당할까?"),
  L("유료 도로", "🛣️", "free", [3, 1, 0, -2, 0], "쓰는 사람만 내면 공평할까?"),
  L("가업 세습", "🏰", "free", [5, 0, -1, -1, -1], "태어난 집도 실력일까?"),
  L("민간 병원", "💊", "free", [2, 2, 1, 0, -3], "더 낸 사람이 먼저 치료받아도 될까?"),
  L("쉬운 해고", "📤", "free", [3, 2, -2, -1, 0], "계약했다면 무엇이든 정당할까?"),
  L("새치기 이용권", "🎟️", "free", [2, 2, -1, -1, -1], "돈으로 줄을 건너뛰어도 될까?"),
  // 🏛️ 공동
  L("대운하", "🌊", "common", [1, 3, 1, -2, -1], "먼 미래를 위해 지금 희생해도 될까?"),
  L("곡물 창고", "🛖", "common", [-1, -1, 1, 3, 0], "내일의 흉년을 오늘 대비해야 할까?"),
  L("장인 조합", "⚒️", "common", [-1, -2, 4, 0, 0], "뭉친 사람만 지켜 주는 건 공정할까?"),
  L("마을 축제", "🎪", "common", [-2, 0, 1, 1, 1], "행복은 세금으로 살 만한 것일까?"),
  L("징병제", "🛡️", "common", [2, 1, 0, -2, 1], "모두의 안전을 위해 몇 명의 자유를 써도 될까?"),
  L("감시탑", "🗼", "common", [2, 2, 0, -1, -2], "안전해진다면 감시받아도 괜찮을까?"),
  L("예술 지원", "🎨", "common", [-2, 1, 3, 0, -1], "배고픈 마을에도 예술이 필요할까?"),
  L("다수를 위한 댐", "🚋", "common", [1, 1, 1, 2, -4], "다수를 위해 한 사람이 희생해도 될까?"),
  L("대도서관", "📚", "common", [-1, 1, 2, 1, -2], "지식과 빵 중 무엇이 먼저일까?"),
].map((law, id) => ({ ...law, id }));

export const lawOf = (id: number): Law => LAWS[id] ?? LAWS[0];

export interface Era {
  id: number;
  name: string;
  icon: string;
  deltas: Deltas;
}

/** The weather of one generation: shown before the vote, gone afterwards. Era 0 is always generation 1. */
export const ERAS: readonly Era[] = [
  { name: "평화로운 시대", icon: "🕊️", deltas: [0, 0, 0, 0, 0] as Deltas },
  { name: "역병", icon: "🦠", deltas: [0, -1, -1, -1, -1] as Deltas },
  { name: "풍년", icon: "🌞", deltas: [0, 0, 0, 3, 1] as Deltas },
  { name: "가뭄", icon: "🏜️", deltas: [0, -1, 0, -2, 0] as Deltas },
  { name: "항구 호황", icon: "⚓", deltas: [1, 3, 1, 0, 0] as Deltas },
  { name: "전쟁", icon: "⚔️", deltas: [-2, -2, 2, -1, 0] as Deltas },
  { name: "발명의 시대", icon: "💡", deltas: [1, 0, 3, -1, 1] as Deltas },
  { name: "금융 불황", icon: "📉", deltas: [-3, -2, -1, 0, 0] as Deltas },
  { name: "골드러시", icon: "⛏️", deltas: [3, 1, 0, 0, 1] as Deltas },
].map((e, id) => ({ ...e, id }));

export const eraOf = (id: number): Era => ERAS[id] ?? ERAS[0];

// ───────────────────────── society math ─────────────────────────

/** Law book size: a passed law beyond this pushes out the oldest one. */
export const LAW_SLOTS = 4;
/** Top income − bottom income at or above this → 🔥 revolution. */
export const REVOLT_GAP = 14;
/** What everyone but the top class loses in a revolution. */
export const REVOLT_LOSS = 1;

export interface Society {
  /** income per class (0 floor); classes nobody is born into are still computed but never counted */
  income: number[];
  /** income before a revolution */
  before: number[];
  min: number;
  max: number;
  avg: number;
  /** the gap that decides the revolution (before it) */
  gap: number;
  revolt: boolean;
  share: number;
  free: number;
}

/** Incomes under `laws` in `era` for a village of `comp`. Pure — also used for previews and by bots. */
export function societyOf(comp: readonly number[], laws: readonly number[], era: number): Society {
  const e = eraOf(era).deltas;
  const before = CLASSES.map((c, i) => Math.max(0, c.base + e[i] + laws.reduce((sum, id) => sum + lawOf(id).deltas[i], 0)));
  const present = before.map((_, i) => i).filter((i) => comp[i] > 0);
  const top = Math.max(...present.map((i) => before[i]));
  const gap = top - Math.min(...present.map((i) => before[i]));
  const revolt = gap >= REVOLT_GAP;
  const income = revolt ? before.map((v) => (v === top ? 0 : Math.max(0, v - REVOLT_LOSS))) : before;
  const people = comp.reduce((a, b) => a + b, 0);
  return {
    income,
    before,
    min: Math.min(...present.map((i) => income[i])),
    max: Math.max(...present.map((i) => income[i])),
    avg: present.reduce((a, i) => a + income[i] * comp[i], 0) / people,
    gap,
    revolt,
    share: laws.filter((id) => lawOf(id).lean === "share").length,
    free: laws.filter((id) => lawOf(id).lean === "free").length,
  };
}

// ───────────────────────── creeds ─────────────────────────

export type CreedId = 0 | 1 | 2 | 3 | 4;

export interface Creed {
  id: CreedId;
  name: string;
  icon: string;
  thinker: string;
  motto: string;
  /** the condition, in the words shown on screen */
  goal: string;
  /** points per generation in which the condition holds (the hardest creed pays more — rulebook §13) */
  points: number;
  met: (s: Society) => boolean;
}

export const CREEDS: readonly Creed[] = [
  { id: 0, name: "정의론자", icon: "⚖️", thinker: "존 롤스", motto: "가장 약한 사람에게 좋은 사회가 좋은 사회다", goal: "가장 낮은 수입이 3 이상", points: 4, met: (s) => s.min >= 3 },
  { id: 1, name: "공리주의자", icon: "🧮", thinker: "벤담과 밀", motto: "최대 다수의 최대 행복", goal: "마을 평균 수입이 6 이상", points: 3, met: (s) => s.avg >= 6 },
  { id: 2, name: "평등주의자", icon: "🤝", thinker: "장 자크 루소", motto: "격차는 자연이 아니라 사람이 만든 것이다", goal: "수입 격차가 7 이하", points: 3, met: (s) => s.max - s.min <= 7 },
  { id: 3, name: "자유지상주의자", icon: "🗽", thinker: "로버트 노직", motto: "정당하게 얻은 것은 빼앗을 수 없다", goal: "🗽 자유 법이 🤲 나눔 법보다 많음", points: 3, met: (s) => s.free > s.share },
  { id: 4, name: "탁월주의자", icon: "🏔️", thinker: "프리드리히 니체", motto: "높은 봉우리가 있어야 골짜기도 깊어진다", goal: "가장 높은 수입이 11 이상 (혁명 없이)", points: 3, met: (s) => !s.revolt && s.max >= 11 },
];

export const creedOf = (id: number): Creed => CREEDS[id] ?? CREEDS[0];
