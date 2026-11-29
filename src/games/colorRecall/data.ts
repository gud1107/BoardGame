/**
 * 그 색 그대로 — 🏷️ 이름만 보고 mode colour list (rulebook §3).
 *
 * Common Korean names for colours with a widely used reference value
 * (mostly the usual web / paint-chart swatches). The names are only a hint:
 * scoring is against the hex here, so the rulebook tells players "the
 * commonly listed value", not "the one true colour". Very pale near-whites
 * (아이보리, 크림) are left out: they all look the same on a phone.
 */
export interface NamedColor {
  name: string;
  hex: string;
  /** One-line flavour shown under the name. */
  hint: string;
}

export const NAMED_COLORS: NamedColor[] = [
  { name: "라벤더", hex: "#B57EDC", hint: "연보랏빛 허브 꽃" },
  { name: "민트", hex: "#3EB489", hint: "민트초코의 그 초록" },
  { name: "코랄", hex: "#FF7F50", hint: "산호초의 주황 분홍" },
  { name: "살몬", hex: "#FA8072", hint: "연어 살빛" },
  { name: "하늘색", hex: "#87CEEB", hint: "맑은 날의 하늘" },
  { name: "네이비", hex: "#000080", hint: "교복 재킷 같은 남색" },
  { name: "올리브", hex: "#808000", hint: "올리브 열매의 누런 초록" },
  { name: "버건디", hex: "#800020", hint: "레드 와인 같은 검붉은색" },
  { name: "머스터드", hex: "#FFDB58", hint: "핫도그 위 겨자" },
  { name: "청록", hex: "#008080", hint: "틸(teal) — 깊은 바다 초록" },
  { name: "터쿼이즈", hex: "#40E0D0", hint: "보석 터키석" },
  { name: "라임", hex: "#BFFF00", hint: "형광에 가까운 연두" },
  { name: "마젠타", hex: "#FF00FF", hint: "프린터 잉크의 자홍" },
  { name: "인디고", hex: "#4B0082", hint: "무지개 남색" },
  { name: "카키", hex: "#C3B091", hint: "군복 바지의 모래빛" },
  { name: "피치", hex: "#FFE5B4", hint: "복숭아 속살" },
  { name: "레몬", hex: "#FFF44F", hint: "갓 딴 레몬 껍질" },
  { name: "오렌지", hex: "#FFA500", hint: "귤보다 진한 주황" },
  { name: "체리", hex: "#DE3163", hint: "체리 과육 빨강" },
  { name: "핫핑크", hex: "#FF69B4", hint: "눈에 확 띄는 분홍" },
  { name: "베이비핑크", hex: "#F4C2C2", hint: "아기 옷 같은 연분홍" },
  { name: "바이올렛", hex: "#8F00FF", hint: "제비꽃 보라" },
  { name: "라일락", hex: "#C8A2C8", hint: "봄꽃 라일락" },
  { name: "에메랄드", hex: "#50C878", hint: "보석 에메랄드" },
  { name: "포레스트 그린", hex: "#228B22", hint: "울창한 숲" },
  { name: "코발트 블루", hex: "#0047AB", hint: "도자기 청화 안료" },
  { name: "로열 블루", hex: "#4169E1", hint: "왕실의 파랑" },
  { name: "베이비 블루", hex: "#89CFF0", hint: "아주 연한 하늘색" },
  { name: "세룰리안", hex: "#007BA7", hint: "지중해 바다" },
  { name: "아쿠아", hex: "#00FFFF", hint: "시안 — 가장 밝은 물빛" },
  { name: "골드", hex: "#FFD700", hint: "금메달" },
  { name: "브론즈", hex: "#CD7F32", hint: "동메달" },
  { name: "초콜릿", hex: "#7B3F00", hint: "밀크 초콜릿" },
  { name: "커피", hex: "#6F4E37", hint: "아메리카노" },
  { name: "테라코타", hex: "#E2725B", hint: "구운 진흙 화분" },
  { name: "벽돌색", hex: "#CB4154", hint: "붉은 벽돌" },
  { name: "크림슨", hex: "#DC143C", hint: "진홍색" },
  { name: "연두", hex: "#9ACD32", hint: "새싹 잎" },
  { name: "플럼", hex: "#8E4585", hint: "자두 껍질" },
  { name: "모브", hex: "#E0B0FF", hint: "연한 분홍 보라" },
  { name: "샴페인", hex: "#F7E7CE", hint: "샴페인 거품" },
  { name: "차콜", hex: "#36454F", hint: "숯처럼 푸른 회색" },
  { name: "슬레이트 그레이", hex: "#708090", hint: "석판 회색" },
  { name: "피스타치오", hex: "#93C572", hint: "피스타치오 아이스크림" },
  { name: "세이지", hex: "#BCB88A", hint: "허브 세이지 잎" },
  { name: "탠저린", hex: "#F28500", hint: "탠저린 귤" },
  { name: "카나리아", hex: "#FFEF00", hint: "카나리아 새" },
  { name: "앰버", hex: "#FFBF00", hint: "호박 보석" },
  { name: "루비", hex: "#E0115F", hint: "보석 루비" },
  { name: "사파이어", hex: "#0F52BA", hint: "보석 사파이어" },
  { name: "자수정", hex: "#9966CC", hint: "보석 자수정" },
  { name: "비취", hex: "#00A86B", hint: "옥(제이드)" },
  { name: "와인", hex: "#722F37", hint: "오래 숙성된 와인" },
  { name: "황토색", hex: "#C68E17", hint: "황토 흙" },
  { name: "진달래색", hex: "#D45E9B", hint: "봄 산의 진달래" },
  { name: "쑥색", hex: "#7C8B4F", hint: "쑥떡" },
  { name: "단풍색", hex: "#C0392B", hint: "가을 단풍잎" },
  { name: "개나리색", hex: "#F9D71C", hint: "봄 개나리" },
];
