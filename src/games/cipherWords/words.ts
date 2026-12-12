/**
 * 암호 단어 작전 — word pool and the association map the bots use.
 *
 * Each theme is a clue word with the board words it points at. The board pool
 * is the union of every theme's members, so every board word can be hinted
 * (most belong to two or more themes, which is what makes a clue risky).
 * `aliases` are other spellings a human might type for the same theme.
 *
 * Bots never see more than this map: a bot cluegiver picks the theme that
 * covers the most of its team's words without touching anyone else's, and a
 * bot guesser ranks the board by how strongly each word relates to the clue
 * (`relatedness`). A clue outside this map is only understood through shared
 * syllables, so the room tells human cluegivers which clues their bot
 * teammates know.
 */

interface ThemeDef {
  words: string;
  aliases?: string;
}

const THEME_DEFS: Record<string, ThemeDef> = {
  바다: { words: "고래 파도 해적 섬 모래 조개 배 상어 등대 소금 문어 갈매기", aliases: "바닷가 해변 해수욕장 오션" },
  과일: { words: "사과 배 수박 딸기 포도 귤 바나나 감 복숭아 레몬", aliases: "후식 과일가게" },
  겨울: { words: "눈 눈사람 장갑 썰매 귤 목도리 얼음 펭귄 난로 스키", aliases: "한겨울 추위" },
  얼굴: { words: "눈 코 입 귀 수염 안경 마스크 거울", aliases: "이목구비" },
  한밤중: { words: "달 별 부엉이 꿈 박쥐 촛불 유령 늑대 야식 잠옷", aliases: "자정 깜깜" },
  우주: { words: "달 별 로켓 외계인 태양 블랙홀 망원경 운석 혜성", aliases: "은하 은하수 천문대 스페이스" },
  동물원: { words: "사자 호랑이 기린 코끼리 원숭이 펭귄 판다 곰 하마 앵무새", aliases: "사파리" },
  학교: { words: "칠판 연필 시험 선생님 급식 종 가방 숙제 지우개 운동장", aliases: "교실 학생 수업" },
  부엌: { words: "냄비 칼 도마 국자 냉장고 소금 숟가락 접시 프라이팬 계란", aliases: "주방 요리 요리사" },
  숲: { words: "나무 곰 다람쥐 버섯 늑대 부엉이 사슴 도토리 여우", aliases: "산속 정글 수풀" },
  음악: { words: "피아노 기타 북 노래 마이크 바이올린 피리 악보 박수", aliases: "연주 악기 밴드 콘서트" },
  운동: { words: "축구 야구 수영 달리기 공 심판 메달 농구 스키 줄넘기", aliases: "스포츠 체육 올림픽" },
  병원: { words: "의사 주사 약 붕대 구급차 마스크 체온계 간호사", aliases: "아픔 감기 진료" },
  날씨: { words: "비 눈 구름 번개 무지개 바람 태양 우산 태풍", aliases: "일기예보 기상" },
  빨강: { words: "사과 딸기 소방차 장미 고추 토마토 우체통 하트 피", aliases: "빨간색 빨간 붉은 레드" },
  노랑: { words: "바나나 병아리 레몬 해바라기 개나리 치즈 황금 은행", aliases: "노란색 노란 옐로" },
  동화: { words: "공주 왕자 마녀 용 성 거인 요정 늑대 유리구두", aliases: "옛날이야기 전래동화 그림책" },
  왕: { words: "왕관 성 왕자 공주 사자 체스 보석 망토", aliases: "임금 왕국 왕족" },
  교통: { words: "버스 기차 자동차 비행기 배 자전거 지하철 택시 오토바이", aliases: "탈것 교통수단 출퇴근" },
  하늘: { words: "새 비행기 연 풍선 구름 로켓 헬리콥터 독수리 무지개", aliases: "공중 날다 비행" },
  생일: { words: "케이크 촛불 선물 풍선 고깔 노래 파티 미역국 박수", aliases: "생일파티 축하" },
  크리스마스: { words: "산타 눈사람 선물 트리 양말 썰매 종 루돌프 별", aliases: "성탄절 성탄" },
  컴퓨터: { words: "마우스 키보드 화면 바이러스 게임 인터넷 로봇 메일", aliases: "노트북 피시 코딩" },
  고양이: { words: "생선 상자 털실 쥐 수염 발톱 우유 꼬리", aliases: "야옹 냥이 집사" },
  돈: { words: "황금 은행 동전 지갑 다이아몬드 금고 복권 보석", aliases: "부자 재산 월급" },
  보물: { words: "해적 지도 섬 황금 보석 상자 금고 다이아몬드 왕관", aliases: "보물찾기 보물상자" },
  공포: { words: "유령 해골 박쥐 좀비 거미 묘지 마녀 피", aliases: "무서움 귀신 호러 괴담 핼러윈" },
  곤충: { words: "개미 나비 벌 거미 모기 매미 무당벌레 잠자리 반딧불", aliases: "벌레 곤충채집" },
  봄: { words: "개나리 벚꽃 나비 벌 새싹 튤립 소풍 병아리", aliases: "봄날 새학기" },
  꽃: { words: "장미 해바라기 개나리 벚꽃 튤립 꿀 벌 나비 화분", aliases: "꽃집 정원 꽃다발" },
  여름: { words: "수박 모기 매미 선풍기 아이스크림 수영 휴가 파도 해바라기", aliases: "한여름 더위 방학" },
  차가운: { words: "얼음 아이스크림 냉장고 눈 펭귄 빙하 눈사람", aliases: "차갑다 시원한 꽁꽁" },
  뜨거운: { words: "태양 불 난로 커피 사막 화산 고추 라면", aliases: "뜨겁다 화끈 매운" },
  불: { words: "촛불 화산 소방차 용 난로 성냥 불꽃놀이 고추", aliases: "불꽃 화재 활활" },
  사막: { words: "낙타 모래 선인장 피라미드 태양 오아시스 전갈", aliases: "모래사막" },
  이집트: { words: "피라미드 미라 낙타 스핑크스 파라오 사막", aliases: "고대 나일강" },
  아침: { words: "알람 커피 빵 우유 계란 칫솔 닭 태양", aliases: "출근 등교 기상" },
  농장: { words: "소 닭 돼지 말 양 트랙터 우유 계란 허수아비", aliases: "시골 목장 농부" },
  흰색: { words: "우유 눈 소금 구름 두부 백조 쌀 눈사람", aliases: "하얀 하얀색 흰 화이트" },
  검정: { words: "까마귀 박쥐 석탄 블랙홀 판다 피아노 문어", aliases: "검은색 까만 검은 블랙" },
  분식: { words: "떡 김밥 라면 만두 순대 어묵 튀김", aliases: "떡볶이 포장마차 간식" },
  명절: { words: "한복 떡 윷 송편 세배 탈 부채 연", aliases: "설날 추석 전통" },
  날개: { words: "새 나비 비행기 천사 용 박쥐 잠자리 벌 독수리", aliases: "날갯짓 깃털" },
  둥근: { words: "공 달 동전 피자 바퀴 시계 수박 도넛 단추", aliases: "동그라미 원 동그란" },
  바퀴: { words: "자전거 자동차 버스 기차 트랙터 스케이트보드 유모차", aliases: "굴러가는" },
  마법: { words: "마녀 지팡이 요정 빗자루 물약 용 망토 마술", aliases: "마법사 주문 판타지" },
  청소: { words: "빗자루 걸레 청소기 먼지 쓰레기 비누", aliases: "대청소 정리" },
  욕실: { words: "비누 칫솔 수건 거울 샤워 휴지", aliases: "화장실 목욕 세수" },
  빛: { words: "태양 촛불 별 등대 전구 번개 반딧불 손전등", aliases: "반짝 밝은 조명" },
  꼬리: { words: "강아지 고양이 원숭이 쥐 공룡 연 혜성 여우", aliases: "꼬랑지" },
  공룡: { words: "화석 박물관 운석 알 용 티라노", aliases: "쥐라기 멸종" },
  느린: { words: "거북이 달팽이 나무늘보 버스", aliases: "느림 느릿느릿 천천히" },
  빠른: { words: "치타 로켓 번개 기차 토끼 달리기 비행기", aliases: "빠름 속도 스피드" },
  토끼: { words: "당근 달 거북이 마술 귀 모자", aliases: "깡충" },
  모자: { words: "마녀 마술 요리사 산타 해적 고깔 왕관", aliases: "모자가게" },
  경찰: { words: "도둑 수갑 사이렌 순찰차 탐정 지문", aliases: "경찰서 순경 수사" },
  탐정: { words: "돋보기 지문 범인 도둑 파이프 망토", aliases: "추리 명탐정" },
  놀이: { words: "주사위 체스 카드 윷 퍼즐 게임 공 연", aliases: "보드게임 장난감" },
  강아지: { words: "뼈 산책 공 꼬리 목줄 개집", aliases: "멍멍 댕댕이 반려견" },
  둥지: { words: "알 새 나뭇가지 독수리 까마귀 앵무새", aliases: "새집" },
  편지: { words: "우체통 우표 메일 엽서 선물", aliases: "택배 우편" },
  우산: { words: "비 구름 장화 태풍 바람", aliases: "장마 비옷" },
  산: { words: "등산 버섯 다람쥐 화산 메아리 스키 눈사람", aliases: "등산로 산꼭대기" },
  카페: { words: "커피 케이크 빵 도넛 우유 와플", aliases: "디저트 빵집" },
  영화: { words: "팝콘 배우 좀비 외계인 로봇 공룡 스크린", aliases: "극장 영화관 시네마" },
  중국: { words: "판다 만두 용 짜장면 탁구", aliases: "중식 중화" },
  한국: { words: "한복 김치 태권도 윷 송편 탈", aliases: "우리나라 코리아" },
  손: { words: "장갑 반지 박수 손톱 연필 젓가락", aliases: "손가락 손바닥" },
  발: { words: "양말 장화 발톱 축구 달리기 유리구두", aliases: "발가락 신발" },
  시간: { words: "시계 알람 달력 모래 촛불 타임머신", aliases: "시곗바늘 초침 모래시계" },
  병: { words: "물약 약 우유 주사 꿀", aliases: "유리병 물병" },
  달콤한: { words: "꿀 케이크 사탕 아이스크림 초콜릿 도넛 딸기 솜사탕", aliases: "단것 디저트 달달" },
  놀이공원: { words: "솜사탕 풍선 회전목마 롤러코스터 유령 팝콘", aliases: "유원지 테마파크" },
  미술: { words: "물감 붓 연필 지우개 크레파스 액자", aliases: "그림 화가 미술관" },
  전기: { words: "번개 전구 로봇 선풍기 냉장고 배터리 손전등", aliases: "전기세 콘센트" },
  직업: { words: "의사 간호사 선생님 요리사 배우 탐정 심판 산타 농부", aliases: "일 직장 장래희망" },
  수족관: { words: "고래 상어 문어 조개 거북이 펭귄 생선", aliases: "아쿠아리움 물고기" },
  초원: { words: "사자 기린 코끼리 하마 치타 소 양 말", aliases: "아프리카 들판" },
  점무늬: { words: "무당벌레 주사위 기린 치타 단추", aliases: "물방울무늬 점박이" },
  배달: { words: "피자 짜장면 오토바이 상자 우표", aliases: "배달음식 택배기사" },
  시끄러운: { words: "사이렌 북 알람 매미 마이크 메아리", aliases: "소음 시끄럽다" },
  여행: { words: "비행기 가방 휴가 지도 기차 엽서 섬", aliases: "관광 공항 배낭" },
  전시: { words: "화석 미라 액자 보석 티라노 왕관", aliases: "전시회 유물" },
  범죄: { words: "범인 도둑 금고 지문 수갑", aliases: "범죄자 감옥" },
  뾰족한: { words: "칼 발톱 손톱 선인장 전갈 연필", aliases: "날카로운 가시" },
  무거운: { words: "코끼리 하마 석탄 금고 냉장고", aliases: "무게 묵직" },
  작은: { words: "개미 단추 쌀 먼지 반지", aliases: "조그만 꼬마" },
  길쭉한: { words: "기린 기차 줄넘기 목도리 바나나 연필", aliases: "긴 길다" },
  아기: { words: "유모차 병아리 우유", aliases: "아가 갓난아기" },
  휴대폰: { words: "화면 배터리 알람 메일 인터넷 게임", aliases: "스마트폰 핸드폰" },
  몸: { words: "코 입 귀 손톱 뼈 피 수염", aliases: "신체 몸통" },
  운동회: { words: "줄넘기 달리기 메달 운동장 박수", aliases: "체육대회" },
  부드러운: { words: "두부 털실 솜사탕 구름 수건", aliases: "푹신 말랑" },
  비싼: { words: "다이아몬드 보석 반지 황금 왕관", aliases: "명품 고급" },
  주황: { words: "귤 당근 감", aliases: "주황색 오렌지색" },
  초록: { words: "선인장 나무 새싹 화분", aliases: "초록색 녹색" },
  가을: { words: "감 도토리 다람쥐 허수아비 잠자리 송편", aliases: "단풍 추수" },
  생쥐: { words: "치즈 고양이 마우스 쥐", aliases: "찍찍" },
  종이: { words: "우표 엽서 달력 휴지 지도 카드 악보", aliases: "종이접기 페이퍼" },
  공부: { words: "시험 숙제 선생님 칠판 돋보기", aliases: "공부벌레 학원" },
  구조: { words: "구급차 소방차 사이렌 헬리콥터 붕대", aliases: "구조대 응급" },
};

export interface Theme {
  name: string;
  words: readonly string[];
  aliases: readonly string[];
}

export const THEMES: readonly Theme[] = Object.entries(THEME_DEFS).map(([name, d]) => ({
  name,
  words: [...new Set(d.words.split(/\s+/).filter(Boolean))],
  aliases: (d.aliases ?? "").split(/\s+/).filter(Boolean),
}));

/** Every board word (union of theme members), in a stable order. */
export const WORD_POOL: readonly string[] = [...new Set(THEMES.flatMap((t) => t.words))];

/** word → indexes of the themes it belongs to */
const THEMES_OF = new Map<string, number[]>();
THEMES.forEach((t, i) => {
  for (const w of t.words) THEMES_OF.set(w, [...(THEMES_OF.get(w) ?? []), i]);
});
export const themesOf = (word: string): readonly number[] => THEMES_OF.get(word) ?? [];

/** clue spelling (theme name or alias) → theme index */
const THEME_BY_NAME = new Map<string, number>();
THEMES.forEach((t, i) => {
  THEME_BY_NAME.set(t.name, i);
  for (const a of t.aliases) if (!THEME_BY_NAME.has(a)) THEME_BY_NAME.set(a, i);
});

/** Trim, drop inner spaces, lower-case latin letters. */
export function normalizeClue(raw: string): string {
  return raw.normalize("NFC").replace(/\s+/g, "").toLowerCase();
}

/** How the bots read a clue: a theme, a pool word, both, or only syllables. */
export function clueKnowledge(clue: string): "theme" | "word" | "unknown" {
  const c = normalizeClue(clue);
  if (THEME_BY_NAME.has(c)) return "theme";
  if (THEMES_OF.has(c)) return "word";
  return "unknown";
}

/**
 * How strongly `word` relates to `clue` in the bots' eyes (0 = not at all).
 * Theme member 6 · shares a theme with a pool-word clue 2 per theme ·
 * shares syllables 1 each (only for clues the map does not know).
 */
export function relatedness(clue: string, word: string): number {
  const c = normalizeClue(clue);
  let score = 0;
  const theme = THEME_BY_NAME.get(c);
  if (theme !== undefined && THEMES[theme].words.includes(word)) score += 6;
  const clueThemes = THEMES_OF.get(c);
  if (clueThemes) {
    const mine = themesOf(word);
    score += 2 * clueThemes.filter((t) => mine.includes(t)).length;
  }
  if (score === 0 && theme === undefined && !clueThemes) {
    // unknown clue: shared syllables ("고래상어" → 고래, 상어)
    const syl = new Set([...c]);
    score += [...word].filter((ch) => syl.has(ch)).length >= Math.min(2, word.length) ? 1 : 0;
  }
  return score;
}
