/**
 * 닻 내리기 — static data (rulebook: boardGameRule/닻내리기/닻내리기.md).
 *
 * Every question is a number most people can only estimate. `scale` decides how
 * closeness is measured:
 *  - "log": relative error (10% off is 10% off whether the answer is 9 or 9,000)
 *  - "lin": absolute error in `tol` units (years: ±10 years per unit, percent: ±2%p)
 *
 * `min`/`max` bound the input slider — on purpose not centred on the answer, so
 * the range itself gives nothing away. `sd` is how far an average person's gut
 * feeling strays (natural-log units for "log", `tol` units for "lin"); only the
 * bots read it. Answers are rounded published figures ("약"), checked 2026-11.
 */

export type Scale = "log" | "lin";
/**
 * How well people know the answer, from `sd`. Scales every confidence band
 * (🎯📐🛡️ and the anchor's "pushed past 🎯" line): 🟢 쉬움 ×0.6, 🟡 보통 ×1,
 * 🔴 어려움 ×1.4 — so a roughly-known answer isn't a free 🎯 and an obscure
 * one isn't hopeless. Answers people know exactly or can calculate (한글날
 * 1446, 24×60×60…) aren't in the bank at all: no band stops those, and the
 * anchoring effect needs real uncertainty to work.
 */
export type Tier = "easy" | "normal" | "hard";
export const TIER_INFO: Record<Tier, { icon: string; label: string; scale: number }> = {
  easy: { icon: "🟢", label: "쉬움", scale: 0.6 },
  normal: { icon: "🟡", label: "보통", scale: 1 },
  hard: { icon: "🔴", label: "어려움", scale: 1.4 },
};
/** sd at or below → 🟢, at or above → 🔴 (log: ln units, lin: tol units). */
export const TIER_SD = { log: [0.35, 0.6], lin: [2.5, 5] } as const;
export function tierOf(scale: Scale, sd: number): Tier {
  const [easy, hard] = TIER_SD[scale];
  return sd <= easy + 1e-9 ? "easy" : sd >= hard - 1e-9 ? "hard" : "normal";
}
export type Category = "geo" | "space" | "life" | "history" | "daily" | "sport";

export interface Question {
  text: string;
  unit: string;
  answer: number;
  min: number;
  max: number;
  scale: Scale;
  /** "lin" only: one tolerance unit (🎯 좁게 = ±1, 📐 보통 = ±2.5, 🛡️ 넓게 = ±5). */
  tol?: number;
  /** Decimals the input accepts. */
  dec: number;
  sd: number;
  tier: Tier;
  cat: Category;
  /** One-line fact shown with the answer. */
  note?: string;
}

export const CATEGORY_INFO: Record<Category, { icon: string; label: string }> = {
  geo: { icon: "🌏", label: "지리·건축" },
  space: { icon: "🔭", label: "우주·과학" },
  life: { icon: "🐘", label: "동물·인체" },
  history: { icon: "📜", label: "역사" },
  daily: { icon: "🍜", label: "생활" },
  sport: { icon: "⚽", label: "스포츠" },
};

type Row = [text: string, unit: string, answer: number, min: number, max: number, dec: number, sd: number, cat: Category, note?: string];

/** Relative-scale questions. */
const LOG: Row[] = [
  // 🌏 지리·건축
  ["에베레스트산의 높이는 약 몇 m일까요?", "m", 8849, 100, 100000, 0, 0.25, "geo", "2020년 중국·네팔 공동 측정 8,848.86m"],
  ["한라산의 높이는 약 몇 m일까요?", "m", 1947, 100, 30000, 0, 0.35, "geo", "남한에서 가장 높은 산 (1,947m)"],
  ["백두산의 높이는 약 몇 m일까요?", "m", 2744, 10, 100000, 0, 0.35, "geo", "한반도에서 가장 높은 산 (2,744m)"],
  ["부르즈 할리파(두바이)의 높이는 약 몇 m일까요?", "m", 828, 100, 30000, 0, 0.35, "geo", "2010년부터 세계에서 가장 높은 건물"],
  ["에펠탑의 높이(안테나 포함)는 약 몇 m일까요?", "m", 330, 10, 10000, 0, 0.35, "geo", "1889년 완공 당시 312m, 안테나로 높아졌어요"],
  ["자유의 여신상 높이(받침대 포함)는 약 몇 m일까요?", "m", 93, 1, 3000, 0, 0.45, "geo", "동상만은 46m, 받침대까지 93m"],
  ["여의도 63빌딩의 높이는 약 몇 m일까요?", "m", 249, 10, 10000, 0, 0.35, "geo", "지상 249m, 1985년 완공"],
  ["이집트 쿠푸왕 피라미드의 원래 높이는 약 몇 m일까요?", "m", 147, 10, 3000, 0, 0.45, "geo", "지금은 꼭대기가 깎여 약 138m"],
  ["첨성대의 높이는 약 몇 m일까요?", "m", 9.2, 0.1, 300, 1, 0.45, "geo", "신라 선덕여왕 때, 약 9.17m"],
  ["서울 남산의 높이는 약 몇 m일까요?", "m", 271, 10, 10000, 0, 0.4, "geo", "해발 약 270.85m"],
  ["한강의 길이는 약 몇 km일까요?", "km", 494, 10, 30000, 0, 0.45, "geo", "강원도 태백 검룡소에서 시작, 약 494km"],
  ["나일강의 길이는 약 몇 km일까요?", "km", 6650, 100, 300000, 0, 0.45, "geo", "아마존강과 세계 최장을 다퉈요"],
  ["서울에서 부산까지 직선거리는 약 몇 km일까요?", "km", 325, 10, 10000, 0, 0.3, "geo", "경부고속도로로는 약 416km"],
  ["경부고속도로(서울~부산)의 길이는 약 몇 km일까요?", "km", 416, 10, 30000, 0, 0.3, "geo", "1970년 개통"],
  ["인천대교의 길이는 약 몇 km일까요?", "km", 21.4, 0.1, 1000, 1, 0.5, "geo", "국내에서 가장 긴 다리 (21.38km)"],
  ["만리장성의 총 길이는 약 몇 km일까요? (2012년 중국 정부 조사)", "km", 21196, 100, 1000000, 0, 0.8, "geo", "여러 시대 성벽을 모두 합친 길이"],
  ["마리아나 해구에서 가장 깊은 곳은 약 몇 m일까요?", "m", 10935, 100, 1000000, 0, 0.5, "geo", "챌린저 해연, 에베레스트를 넣어도 2km가 남아요"],
  ["바이칼호의 가장 깊은 곳은 약 몇 m일까요?", "m", 1642, 10, 100000, 0, 0.6, "geo", "세계에서 가장 깊은 호수"],
  ["그랜드캐니언의 가장 깊은 곳은 약 몇 m일까요?", "m", 1857, 100, 100000, 0, 0.6, "geo", "약 1.8km 깊이의 협곡"],
  ["세계에서 가장 높은 폭포(앙헬 폭포)의 높이는 약 몇 m일까요?", "m", 979, 10, 100000, 0, 0.6, "geo", "베네수엘라, 낙차 979m"],
  ["사하라 사막의 넓이는 약 몇 만 km²일까요?", "만 km²", 920, 1, 100000, 0, 0.7, "geo", "미국 본토만 한 크기"],
  ["서울시의 넓이는 약 몇 km²일까요?", "km²", 605, 10, 30000, 0, 0.6, "geo", "약 605km²"],
  ["대한민국(남한)의 넓이는 약 몇 km²일까요?", "km²", 100400, 1000, 3000000, 0, 0.6, "geo", "약 10만 km²"],
  ["러시아의 넓이는 약 몇 만 km²일까요?", "만 km²", 1710, 10, 300000, 0, 0.6, "geo", "세계 육지의 약 11%"],
  ["울릉도에서 독도까지 거리는 약 몇 km일까요?", "km", 87.4, 1, 3000, 1, 0.5, "geo", "맑은 날엔 울릉도에서 독도가 보여요"],
  ["서울 지하철 2호선 순환선을 한 바퀴 돌면 약 몇 km일까요?", "km", 48.8, 1, 3000, 1, 0.5, "geo", "본선 순환 약 48.8km"],
  // 🔭 우주·과학
  ["지구에서 달까지 평균 거리는 약 몇 km일까요?", "km", 384400, 1000, 100000000, 0, 0.55, "space", "빛으로 약 1.3초"],
  ["공기 중(20℃)에서 소리는 1초에 약 몇 m를 갈까요?", "m", 343, 10, 30000, 0, 0.4, "space", "번개가 보이고 3초 뒤 천둥이면 약 1km 거리"],
  ["달의 지름은 약 몇 km일까요?", "km", 3474, 100, 1000000, 0, 0.6, "space", "지구 지름의 약 4분의 1"],
  ["태양 표면의 온도는 약 몇 ℃일까요?", "℃", 5500, 100, 10000000, 0, 0.6, "space", "중심부는 약 1,500만 ℃"],
  ["금성 표면의 평균 온도는 약 몇 ℃일까요?", "℃", 464, 10, 30000, 0, 0.6, "space", "온실효과 때문에 수성보다 뜨거워요"],
  ["국제우주정거장(ISS)은 땅에서 약 몇 km 높이에 떠 있을까요?", "km", 400, 1, 100000, 0, 0.7, "space", "서울~부산 직선거리보다 조금 더 멀어요"],
  ["국제우주정거장은 지구를 한 바퀴 도는 데 약 몇 분 걸릴까요?", "분", 92, 1, 30000, 0, 0.7, "space", "하루에 해돋이를 약 16번 봐요"],
  ["태양의 지름은 지구 지름의 약 몇 배일까요?", "배", 109, 1, 30000, 0, 0.6, "space", "부피로는 약 130만 배"],
  ["목성의 지름은 지구 지름의 약 몇 배일까요?", "배", 11.2, 1, 3000, 1, 0.6, "space", "태양계에서 가장 큰 행성"],
  ["화성의 하루는 약 몇 시간일까요?", "시간", 24.6, 1, 3000, 1, 0.45, "space", "지구보다 약 37분 길어요"],
  ["우주의 나이는 약 몇 억 년일까요?", "억 년", 138, 1, 100000, 0, 0.5, "space", "약 138억 년"],
  ["번개가 지나가는 길의 온도는 약 몇 ℃일까요?", "℃", 27000, 100, 10000000, 0, 0.8, "space", "태양 표면보다 몇 배 뜨거워요"],
  ["금이 녹는 온도는 약 몇 ℃일까요?", "℃", 1064, 10, 100000, 0, 0.5, "space", "약 1,064℃"],
  ["철이 녹는 온도는 약 몇 ℃일까요?", "℃", 1538, 10, 100000, 0, 0.5, "space", "약 1,538℃"],
  ["지구 적도에서 자전 속도는 시속 약 몇 km일까요?", "km/h", 1670, 10, 300000, 0, 0.7, "space", "여객기보다 약 2배 빨라요"],
  ["여객기가 보통 나는 순항 고도는 약 몇 m일까요?", "m", 11000, 100, 1000000, 0, 0.45, "space", "보통 10~12km, 에베레스트보다 높아요"],
  ["세포 하나에 든 사람 DNA를 쭉 펴면 길이가 약 몇 m일까요?", "m", 2, 0.1, 1000, 1, 0.9, "space", "지름 100분의 1mm 핵 안에 접혀 있어요"],
  // 🐘 동물·인체
  ["사람 심장은 하루에 약 몇 번 뛸까요?", "번", 100000, 100, 100000000, 0, 0.7, "life", "1분에 약 70번 × 1,440분"],
  ["사람 머리카락은 약 몇 가닥일까요?", "가닥", 100000, 100, 100000000, 0, 0.8, "life", "약 10만 가닥"],
  ["어른 몸속 피의 양은 약 몇 L일까요?", "L", 5, 0.1, 300, 1, 0.45, "life", "몸무게의 약 7~8%"],
  ["사람은 하루에 숨을 약 몇 번 쉴까요?", "번", 20000, 100, 10000000, 0, 0.7, "life", "1분에 약 12~20번"],
  ["어른 뇌의 무게는 약 몇 g일까요?", "g", 1400, 10, 100000, 0, 0.5, "life", "몸무게의 약 2%인데 에너지는 약 20%를 써요"],
  ["우리나라 신생아의 평균 몸무게는 약 몇 g일까요?", "g", 3300, 100, 100000, 0, 0.35, "life", "약 3.2~3.3kg"],
  ["다 자란 수컷 기린의 키는 약 몇 m일까요?", "m", 5.5, 0.1, 300, 1, 0.4, "life", "목뼈 수는 사람과 같은 7개"],
  ["대왕고래(흰긴수염고래)는 최대 약 몇 m까지 자랄까요?", "m", 30, 1, 3000, 0, 0.45, "life", "지구에 살았던 가장 큰 동물"],
  ["대왕고래의 심장 무게는 약 몇 kg일까요?", "kg", 180, 1, 100000, 0, 0.9, "life", "2014년 실제로 잰 심장이 약 180kg"],
  ["다 자란 수컷 아프리카코끼리의 몸무게는 약 몇 t일까요?", "t", 6, 0.1, 1000, 1, 0.5, "life", "육지에서 가장 무거운 동물"],
  ["치타는 시속 약 몇 km까지 달릴까요?", "km/h", 110, 1, 30000, 0, 0.4, "life", "짧은 거리에서 시속 약 100~120km"],
  ["타조 알 하나의 무게는 약 몇 g일까요?", "g", 1400, 10, 100000, 0, 0.6, "life", "달걀 약 25개 무게"],
  ["코끼리의 임신 기간은 약 몇 개월일까요?", "개월", 22, 1, 1000, 0, 0.55, "life", "포유류 가운데 가장 길어요"],
  ["황제펭귄의 키는 약 몇 cm일까요?", "cm", 115, 10, 10000, 0, 0.4, "life", "펭귄 가운데 가장 커요"],
  // 🍜 생활
  ["중간 크기 바나나 한 개의 열량은 약 몇 kcal일까요?", "kcal", 105, 1, 30000, 0, 0.45, "daily", "약 105kcal"],
  ["공깃밥 한 공기(210g)의 열량은 약 몇 kcal일까요?", "kcal", 310, 10, 30000, 0, 0.4, "daily", "약 300kcal"],
  ["콜라 한 캔(355ml)에 든 설탕은 약 몇 g일까요?", "g", 39, 1, 3000, 0, 0.5, "daily", "각설탕 약 10개"],
  ["큰 달걀 한 개의 열량은 약 몇 kcal일까요?", "kcal", 72, 1, 3000, 0, 0.45, "daily", "약 70~80kcal"],
  ["봉지라면 한 개의 열량은 보통 약 몇 kcal일까요?", "kcal", 500, 10, 30000, 0, 0.35, "daily", "보통 500kcal 안팎"],
  ["한국인 한 명이 1년에 먹는 쌀은 약 몇 kg일까요? (2023년)", "kg", 56.4, 1, 3000, 1, 0.5, "daily", "1980년대에는 130kg이 넘었어요"],
  ["A4 용지의 긴 변은 몇 mm일까요?", "mm", 297, 10, 10000, 0, 0.35, "daily", "210 × 297mm"],
  ["신용카드의 가로 길이는 약 몇 mm일까요?", "mm", 85.6, 1, 3000, 1, 0.35, "daily", "국제 표준 85.60 × 53.98mm"],
  ["500원 동전의 지름은 몇 mm일까요?", "mm", 26.5, 1, 1000, 1, 0.35, "daily", "100원은 24mm"],
  ["1만 원권 지폐의 가로 길이는 몇 mm일까요?", "mm", 148, 10, 10000, 0, 0.35, "daily", "5만 원권은 154mm"],
  ["복사 용지 한 장의 두께는 약 몇 mm일까요?", "mm", 0.1, 0.01, 100, 2, 0.6, "daily", "500장 한 묶음이 약 5cm"],
  ["금 1트로이온스는 약 몇 g일까요?", "g", 31.1, 1, 3000, 1, 0.5, "daily", "금값을 매기는 단위"],
  ["서울 인구는 약 몇 만 명일까요? (2024년 주민등록)", "만 명", 933, 10, 30000, 0, 0.3, "daily", "1천만 명 아래로 내려온 지 오래예요"],
  ["인도 인구는 약 몇 억 명일까요? (2024년)", "억 명", 14.4, 0.1, 1000, 1, 0.35, "daily", "2023년 중국을 넘어 세계 1위"],
  // ⚽ 스포츠
  ["FIFA가 권장하는 축구장 길이는 몇 m일까요?", "m", 105, 10, 10000, 0, 0.35, "sport", "105 × 68m"],
  ["농구 골대 링의 높이는 몇 cm일까요?", "cm", 305, 10, 30000, 0, 0.35, "sport", "10피트 = 3.05m"],
  ["남자 배구 네트의 높이는 몇 cm일까요?", "cm", 243, 10, 30000, 0, 0.35, "sport", "여자는 224cm"],
  ["골프 홀컵의 지름은 몇 mm일까요?", "mm", 108, 1, 10000, 0, 0.5, "sport", "4.25인치"],
  ["탁구공의 지름은 몇 mm일까요?", "mm", 40, 1, 3000, 0, 0.35, "sport", "2000년에 38mm에서 커졌어요"],
  ["볼링 레인(파울라인~1번 핀)의 길이는 약 몇 m일까요?", "m", 18.3, 0.1, 1000, 1, 0.5, "sport", "60피트 = 18.29m"],
  ["야구 투수판에서 홈플레이트까지 거리는 약 몇 m일까요?", "m", 18.4, 0.1, 1000, 1, 0.45, "sport", "60피트 6인치 = 18.44m"],
  ["KBO 프로야구 한 팀의 정규시즌 경기 수는 몇 경기일까요?", "경기", 144, 10, 10000, 0, 0.4, "sport", "2015년부터 144경기"],
  ["기록된 가장 빠른 테니스 서브는 시속 약 몇 km일까요?", "km/h", 263, 10, 30000, 0, 0.45, "sport", "2012년 샘 그로스 263km/h"],
  ["축구공(5호)의 둘레는 약 몇 cm일까요?", "cm", 69, 1, 3000, 0, 0.4, "sport", "68~70cm"],
];

/** Absolute-scale questions: [text, unit, answer, min, max, dec, sd (tol units), cat, note, tol]. */
type LinRow = [text: string, unit: string, answer: number, min: number, max: number, dec: number, sd: number, cat: Category, note: string, tol: number];
const LIN: LinRow[] = [
  ["고려가 세워진 해는 몇 년일까요?", "년", 918, 500, 1500, 0, 4, "history", "태조 왕건", 10],
  ["신라가 삼국을 통일(나당전쟁 승리)한 해는 몇 년일까요?", "년", 676, 300, 1200, 0, 5, "history", "기벌포 전투 이듬해", 10],
  ["현존 가장 오래된 금속활자본 『직지』가 인쇄된 해는 몇 년일까요?", "년", 1377, 900, 2000, 0, 6, "history", "구텐베르크 성경보다 약 78년 앞서요", 10],
  ["경복궁이 처음 지어진 해는 몇 년일까요?", "년", 1395, 1000, 2000, 0, 4, "history", "조선 건국 3년 뒤", 10],
  ["숭례문(남대문)이 처음 완공된 해는 몇 년일까요?", "년", 1398, 1000, 2000, 0, 6, "history", "태조 7년", 10],
  ["프랑스 혁명이 일어난 해는 몇 년일까요?", "년", 1789, 1300, 2025, 0, 3, "history", "바스티유 습격", 10],
  ["셰익스피어가 태어난 해는 몇 년일까요?", "년", 1564, 1100, 2025, 0, 5, "history", "", 10],
  ["베토벤이 태어난 해는 몇 년일까요?", "년", 1770, 1300, 2025, 0, 4, "history", "", 10],
  ["레오나르도 다빈치가 모나리자를 그리기 시작한 해는 약 몇 년일까요?", "년", 1503, 1000, 2025, 0, 6, "history", "1503년 무렵", 10],
  ["에펠탑이 완공된 해는 몇 년일까요?", "년", 1889, 1500, 2025, 0, 5, "history", "파리 만국박람회", 10],
  ["근대 올림픽 첫 대회가 열린 해는 몇 년일까요?", "년", 1896, 1500, 2025, 0, 4, "history", "그리스 아테네", 10],
  ["라이트 형제가 처음 동력 비행에 성공한 해는 몇 년일까요?", "년", 1903, 1500, 2025, 0, 3, "history", "12초 동안 약 37m", 10],
  ["타이타닉호가 침몰한 해는 몇 년일까요?", "년", 1912, 1600, 2025, 0, 3, "history", "", 10],
  ["사람이 에베레스트에 처음 오른 해는 몇 년일까요?", "년", 1953, 1700, 2025, 0, 4, "history", "힐러리와 텐징 노르가이", 10],
  ["서울 지하철 1호선이 개통한 해는 몇 년일까요?", "년", 1974, 1800, 2025, 0, 2.5, "history", "8월 15일", 10],
  ["인천국제공항이 문을 연 해는 몇 년일까요?", "년", 2001, 1850, 2025, 0, 1.5, "history", "", 10],
  ["KTX가 처음 개통한 해는 몇 년일까요?", "년", 2004, 1850, 2025, 0, 1.5, "history", "", 10],
  ["첫 아이폰이 나온 해는 몇 년일까요?", "년", 2007, 1850, 2025, 0, 1, "history", "", 10],
  ["5만 원권 지폐가 처음 나온 해는 몇 년일까요?", "년", 2009, 1850, 2025, 0, 1.2, "history", "신사임당", 10],
  ["어른 몸에서 물이 차지하는 비율은 약 몇 %일까요?", "%", 60, 0, 100, 0, 4, "life", "", 2],
  ["대한민국 땅에서 숲이 차지하는 비율은 약 몇 %일까요?", "%", 63, 0, 100, 0, 6, "geo", "OECD 상위권", 2],
  ["세계 인구 중 왼손잡이의 비율은 약 몇 %일까요?", "%", 10, 0, 100, 0, 4, "life", "", 2],
  ["모차르트는 몇 살에 세상을 떠났을까요?", "살", 35, 10, 100, 0, 5, "history", "1756~1791", 2],
];

/**
 * A range whose middle (on the slider's multiplicative scale) sits near the
 * answer would hint at it, so such ranges get one extra decade on one side —
 * alternating, so "the answer is always left of centre" can't be learned either.
 */
function offCentre(min: number, max: number, answer: number, dec: number, i: number): [number, number] {
  const far = (lo: number, hi: number) => Math.abs(Math.log(answer) - (Math.log(lo) + Math.log(hi)) / 2) >= Math.log(2.5);
  if (far(min, max)) return [min, max];
  const floor = 10 ** -dec;
  const above = Math.log(answer) - (Math.log(min) + Math.log(max)) / 2;
  const lowerFirst = Math.abs(above) < 0.05 ? i % 2 === 0 : above > 0;
  for (const lower of lowerFirst ? [true, false] : [false, true]) {
    let lo = min,
      hi = max;
    for (let k = 0; k < 6 && !far(lo, hi); k++) {
      if (lower) lo /= 10;
      else hi *= 10;
    }
    if (far(lo, hi) && lo >= floor - 1e-12) return [lo, hi];
  }
  return [min, max];
}

export const QUESTIONS: Question[] = [
  ...LOG.map(([text, unit, answer, rawMin, rawMax, dec, sd, cat, note], i) => {
    const [min, max] = offCentre(rawMin, rawMax, answer, dec, i);
    return { text, unit, answer, min, max, dec, sd, cat, note, scale: "log" as const, tier: tierOf("log", sd) };
  }),
  ...LIN.map(([text, unit, answer, min, max, dec, sd, cat, note, tol]) => ({ text, unit, answer, min, max, dec, sd, cat, note: note || undefined, scale: "lin" as const, tol, tier: tierOf("lin", sd) })),
];

/** 📢 앵커 한마디 — cheap talk the anchor attaches to the number. */
export const PHRASES: string[] = [
  "🙂 이건 진짜예요",
  "🤔 저도 좀 헷갈려요",
  "😏 믿거나 말거나",
  "🔥 100% 확실합니다!",
  "🤫 …",
  "📚 어디서 읽었어요",
  "😇 저 거짓말 못해요",
  "👀 잘 생각해 보세요",
  "🎲 대충 이쯤?",
  "🙃 이번엔 반대일지도?",
];

/** Seat colours (Okabe–Ito) — always paired with the seat number, never colour alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB"];
export const SEAT_GLYPHS = ["1", "2", "3", "4", "5", "6", "7", "8"];

/**
 * 🧠 심리학 노트 — one shown on each reveal, picked by round type. Real studies,
 * worded loosely on purpose; the rulebook §11 lists them with full citations.
 */
export const PSYCH_NOTES: Record<"anchor" | "roulette" | "precise" | "crowd" | "herd" | "flash" | "confidence" | "expert", string[]> = {
  anchor: [
    "⚓ 앵커링 효과 — 먼저 본 숫자가 판단의 출발점이 되고, 사람들은 거기서 '충분히' 멀리 조정하지 못해요. (트버스키·카너먼, 1974)",
    "⚓ 간디가 몇 살에 죽었는지 묻기 전에 '9살보다 많았을까요?' 또는 '140살보다…?'를 물으면, 터무니없는 숫자인데도 답이 달라졌어요. (슈트락·무스바일러, 1997)",
  ],
  roulette: [
    "🎡 1974년 실험에서 10 또는 65에서 멈추는 룰렛을 돌린 뒤 '유엔 회원국 중 아프리카 나라의 비율'을 물었더니, 10을 본 사람은 약 25%, 65를 본 사람은 약 45%라고 답했어요. 무작위인 걸 알아도 끌려가요.",
    "🎡 자기 사회보장번호 끝 두 자리를 떠올린 뒤 경매를 하자, 끝자리가 큰 사람들이 같은 물건에 훨씬 비싼 값을 불렀어요. (애리얼리 외, 2003)",
  ],
  precise: [
    "🎯 '5,000'보다 '4,988'처럼 딱 떨어지지 않는 숫자가 닻으로 더 강하게 작용해요 — 정확해 보이면 그만큼 덜 조정하거든요. (야니셰프스키·우이, 2008)",
  ],
  crowd: [
    "🧠 1906년 가축 품평회에서 787명이 황소 무게를 맞혔는데, 답들의 중앙값(1,207파운드)이 실제(1,198파운드)와 1%도 차이 나지 않았어요. (골턴, 1907) — 단, 서로의 답을 보지 않았을 때 얘기예요.",
  ],
  herd: [
    "🐑 서로의 추정을 보고 고치게 하면 답이 한곳으로 모이고 자신감은 커지지만, 정작 정확도는 좋아지지 않을 수 있어요. (로렌츠 외, 2011)",
    "🐑 선 길이처럼 뻔한 문제도, 앞사람들이 모두 틀린 답을 말하면 참가자의 약 3분의 1이 따라 틀렸어요. (애시, 1951)",
  ],
  flash: [
    "⏱️ 시간에 쫓기면 빠르고 직관적인 '시스템 1'이 판단을 맡아요 — 앞에 놓인 숫자에 더 쉽게 기대게 돼요. (카너먼, 『생각에 관한 생각』)",
  ],
  confidence: [
    "😎 사람들은 '거의 확실하다'고 정한 범위가 실제로는 훨씬 자주 빗나가요 — 과신 효과. (앨퍼트·라이파) 🎯 좁게의 적중률을 확인해 보세요.",
  ],
  expert: [
    "🏠 부동산 전문가들도 집을 둘러본 뒤 매긴 가격이 처음 보여 준 '희망 가격'에 끌려갔고, 대부분 자기는 그 숫자를 무시했다고 말했어요. (노스크래프트·닐, 1987)",
    "⚖️ 판사들도 주사위를 굴려 나온 숫자를 본 뒤 매긴 형량이 그 숫자 쪽으로 기울었어요. (잉글리히·무스바일러·슈트락, 2006)",
  ],
};
