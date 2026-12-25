import { filterProfanity } from "@/lib/chat/profanity";

/**
 * 꿈결 화첩 dream cards + the bot word dictionary (rules: boardGameRule/꿈결화첩/꿈결화첩.md §2, §8).
 *
 * Every card is drawn on screen (CardArt.tsx) from four parts — a background,
 * a main subject, an accent and a modifier — plus a few mood words of its own.
 * The parts' words become the card's dictionary, weighted by how central the
 * part is to the picture. Cards that share parts share words, so a clue like
 * "바다" naturally fits several cards: that is what makes decoys work.
 */

export type BgId =
  | "night" | "dusk" | "dawn" | "day" | "sea" | "space" | "forest" | "desert"
  | "snow" | "rain" | "clouds" | "cave" | "meadow" | "room" | "city" | "aurora";

export type SubjectId =
  | "whale" | "lighthouse" | "key" | "door" | "clock" | "tree" | "bird" | "cat" | "fox" | "rabbit" | "fish"
  | "boat" | "balloon" | "umbrella" | "ladder" | "stairs" | "house" | "castle" | "crown" | "candle" | "book"
  | "eye" | "hand" | "moon" | "sun" | "star" | "heart" | "mirror" | "teacup" | "cage" | "mask" | "knight"
  | "snail" | "mushroom" | "butterfly" | "jellyfish" | "paperboat" | "kite" | "train" | "owl" | "hourglass"
  | "bottle" | "chair" | "deer";

export type ExtraId =
  | "thread" | "footprints" | "petals" | "bubbles" | "fireflies" | "feathers" | "planes" | "notes"
  | "drops" | "person" | "shadow" | "smoke" | "lightning" | "rainbow" | "shooting" | "leaves";

export type ModId = "none" | "giant" | "tiny" | "float" | "upside" | "double" | "bubble" | "glow";

interface Part {
  name: string;
  words: readonly string[];
}

export const BACKGROUNDS: Record<BgId, Part> = {
  night: { name: "별밤", words: ["밤", "별", "어둠", "고요", "잠", "꿈", "자정"] },
  dusk: { name: "노을", words: ["노을", "저녁", "해질녘", "그리움", "이별", "주황", "하루 끝"] },
  dawn: { name: "새벽 안개", words: ["새벽", "안개", "시작", "희망", "아침", "몽롱", "첫날"] },
  day: { name: "맑은 하늘", words: ["하늘", "낮", "맑음", "평화", "소풍", "바람", "언덕"] },
  sea: { name: "깊은 바다", words: ["바다", "물속", "깊이", "비밀", "파랑", "심해", "헤엄"] },
  space: { name: "우주", words: ["우주", "행성", "무한", "미지", "외계", "탐험", "별"] },
  forest: { name: "숲", words: ["숲", "나무", "자연", "길", "모험", "초록", "길을 잃다"] },
  desert: { name: "사막", words: ["사막", "모래", "목마름", "방황", "더위", "신기루", "외로움"] },
  snow: { name: "눈밭", words: ["겨울", "눈", "추위", "순수", "하양", "크리스마스", "고요"] },
  rain: { name: "비 오는 거리", words: ["비", "거리", "우울", "눈물", "기다림", "장마", "슬픔"] },
  clouds: { name: "구름 위", words: ["구름", "천국", "가벼움", "꿈", "높이", "하늘", "분홍"] },
  cave: { name: "동굴", words: ["동굴", "어둠", "보물", "비밀", "두려움", "탐험", "보석"] },
  meadow: { name: "꽃밭", words: ["꽃", "봄", "사랑", "설렘", "들판", "행복", "향기"] },
  room: { name: "방 안", words: ["방", "집", "안락함", "일상", "혼자", "추억", "창문"] },
  city: { name: "도시 야경", words: ["도시", "불빛", "야경", "빌딩", "외로움", "번화가", "밤"] },
  aurora: { name: "오로라", words: ["오로라", "북극", "신비", "빛", "추위", "경이", "춤"] },
};

export const SUBJECTS: Record<SubjectId, Part> = {
  whale: { name: "고래", words: ["고래", "바다", "거대함", "노래", "여행", "외로움", "헤엄"] },
  lighthouse: { name: "등대", words: ["등대", "빛", "길잡이", "바다", "기다림", "희망", "홀로"] },
  key: { name: "열쇠", words: ["열쇠", "비밀", "열다", "해답", "잠금", "기회", "황금"] },
  door: { name: "문", words: ["문", "입구", "새로운 세계", "선택", "시작", "열다", "저편"] },
  clock: { name: "시계", words: ["시계", "시간", "늦음", "약속", "째깍", "기다림", "과거"] },
  tree: { name: "나무", words: ["나무", "자라다", "뿌리", "생명", "세월", "그늘", "자연"] },
  bird: { name: "새", words: ["새", "자유", "날다", "노래", "여행", "하늘", "소식"] },
  cat: { name: "고양이", words: ["고양이", "호기심", "밤", "고집", "낮잠", "신비", "야옹"] },
  fox: { name: "여우", words: ["여우", "꾀", "영리함", "숲", "장난", "주황", "유혹"] },
  rabbit: { name: "토끼", words: ["토끼", "달", "뛰다", "귀", "겁", "하양", "서두름"] },
  fish: { name: "물고기", words: ["물고기", "금붕어", "헤엄", "작은 세상", "물", "비늘", "기억"] },
  boat: { name: "배", words: ["배", "항해", "떠나다", "여행", "파도", "돛", "모험"] },
  balloon: { name: "열기구", words: ["열기구", "떠오르다", "여행", "하늘", "모험", "바람", "높이"] },
  umbrella: { name: "우산", words: ["우산", "비", "보호", "기다림", "빨강", "함께", "피하다"] },
  ladder: { name: "사다리", words: ["사다리", "오르다", "꿈", "도전", "높이", "한 걸음", "성공"] },
  stairs: { name: "계단", words: ["계단", "오르다", "끝없음", "미로", "한 걸음", "노력", "내려가다"] },
  house: { name: "집", words: ["집", "가족", "따뜻함", "고향", "돌아가다", "불빛", "안식"] },
  castle: { name: "성", words: ["성", "왕국", "동화", "공주", "꿈", "요새", "옛날"] },
  crown: { name: "왕관", words: ["왕관", "왕", "권력", "승리", "황금", "욕심", "주인공"] },
  candle: { name: "촛불", words: ["촛불", "빛", "소원", "생일", "희미함", "따뜻함", "기도"] },
  book: { name: "책", words: ["책", "이야기", "지식", "상상", "옛날", "읽다", "도서관"] },
  eye: { name: "눈", words: ["눈", "보다", "감시", "진실", "비밀", "시선", "깨어남"] },
  hand: { name: "손", words: ["손", "잡다", "도움", "만남", "인사", "약속", "손길"] },
  moon: { name: "달", words: ["달", "밤", "소원", "그리움", "보름", "신비", "꿈"] },
  sun: { name: "해", words: ["해", "빛", "아침", "따뜻함", "여름", "희망", "눈부심"] },
  star: { name: "별", words: ["별", "소원", "반짝", "꿈", "밤", "희망", "스타"] },
  heart: { name: "하트", words: ["하트", "사랑", "마음", "설렘", "고백", "빨강", "심장"] },
  mirror: { name: "거울", words: ["거울", "나", "반사", "진실", "얼굴", "다른 세계", "허영"] },
  teacup: { name: "찻잔", words: ["찻잔", "차", "휴식", "오후", "대화", "따뜻함", "티타임"] },
  cage: { name: "새장", words: ["새장", "갇힘", "자유", "탈출", "보호", "외로움", "열린 문"] },
  mask: { name: "가면", words: ["가면", "비밀", "거짓", "연극", "정체", "웃음", "두 얼굴"] },
  knight: { name: "체스 말", words: ["체스", "전략", "말", "게임", "전쟁", "한 수", "기사"] },
  snail: { name: "달팽이", words: ["달팽이", "느림", "집", "여유", "인내", "비", "천천히"] },
  mushroom: { name: "버섯", words: ["버섯", "숲", "동화", "독", "작음", "요정", "빨강"] },
  butterfly: { name: "나비", words: ["나비", "변화", "자유", "봄", "날다", "아름다움", "꿈"] },
  jellyfish: { name: "해파리", words: ["해파리", "바다", "투명", "떠다니다", "빛", "신비", "독"] },
  paperboat: { name: "종이배", words: ["종이배", "어린 시절", "추억", "떠나다", "소원", "물", "작은 여행"] },
  kite: { name: "연", words: ["연", "바람", "날다", "어린 시절", "자유", "줄", "하늘"] },
  train: { name: "기차", words: ["기차", "여행", "떠나다", "역", "칙칙폭폭", "만남", "이별"] },
  owl: { name: "부엉이", words: ["부엉이", "밤", "지혜", "눈", "숲", "깨어 있음", "조용"] },
  hourglass: { name: "모래시계", words: ["모래시계", "시간", "모래", "끝", "기다림", "흐름", "초조"] },
  bottle: { name: "유리병 편지", words: ["유리병", "편지", "소식", "기다림", "바다", "그리움", "비밀"] },
  chair: { name: "빈 의자", words: ["의자", "빈자리", "기다림", "부재", "쉼", "그리움", "혼자"] },
  deer: { name: "사슴", words: ["사슴", "숲", "우아함", "뿔", "순수", "겨울", "조용"] },
};

export const EXTRAS: Record<ExtraId, Part> = {
  thread: { name: "빨간 실", words: ["실", "인연", "연결", "운명", "빨강", "엉킴"] },
  footprints: { name: "발자국", words: ["발자국", "흔적", "길", "누군가", "따라가다", "지나감"] },
  petals: { name: "꽃잎", words: ["꽃잎", "봄", "흩날림", "이별", "분홍", "바람"] },
  bubbles: { name: "거품", words: ["거품", "방울", "덧없음", "놀이", "물", "둥실"] },
  fireflies: { name: "반딧불", words: ["반딧불", "빛", "여름밤", "작은 빛", "희망", "반짝"] },
  feathers: { name: "깃털", words: ["깃털", "가벼움", "날다", "부드러움", "하양", "떨어지다"] },
  planes: { name: "종이비행기", words: ["종이비행기", "편지", "어린 시절", "날다", "소식", "장난"] },
  notes: { name: "음표", words: ["음악", "노래", "음표", "멜로디", "흥얼", "춤"] },
  drops: { name: "물방울", words: ["물방울", "눈물", "비", "슬픔", "방울", "촉촉"] },
  person: { name: "작은 사람", words: ["사람", "혼자", "작음", "나", "여행자", "바라보다"] },
  shadow: { name: "긴 그림자", words: ["그림자", "어둠", "두려움", "또 다른 나", "비밀", "저녁"] },
  smoke: { name: "연기", words: ["연기", "사라짐", "흐릿함", "마법", "김", "불"] },
  lightning: { name: "번개", words: ["번개", "폭풍", "놀람", "충격", "갑자기", "천둥"] },
  rainbow: { name: "무지개", words: ["무지개", "희망", "색깔", "비 갠 뒤", "약속", "행운"] },
  shooting: { name: "별똥별", words: ["별똥별", "소원", "순간", "빛", "행운", "밤하늘"] },
  leaves: { name: "낙엽", words: ["낙엽", "가을", "떨어지다", "세월", "이별", "바람"] },
};

export const MODS: Record<ModId, Part> = {
  none: { name: "", words: [] },
  giant: { name: "거대한", words: ["거대함", "압도", "크다", "웅장"] },
  tiny: { name: "작은", words: ["작음", "소소함", "귀여움", "작다"] },
  float: { name: "떠오른", words: ["떠오르다", "자유", "무중력", "둥실"] },
  upside: { name: "거꾸로 된", words: ["거꾸로", "뒤집힘", "혼란", "이상함"] },
  double: { name: "둘인", words: ["둘", "쌍둥이", "짝", "함께"] },
  bubble: { name: "유리구슬 속", words: ["유리", "갇힘", "보호", "작은 세상", "구슬"] },
  glow: { name: "빛나는", words: ["빛", "마법", "신비", "반짝"] },
};

/** How strongly a part's words belong to the card (rulebook §8). */
export const WEIGHT = { subject: 1, mood: 1, mod: 0.8, extra: 0.7, bg: 0.6 } as const;

export interface DreamCard {
  id: number;
  bg: BgId;
  subject: SubjectId;
  extra: ExtraId | null;
  mod: ModId;
  /** mood words only this card has */
  mood: readonly string[];
}

type Row = [BgId, SubjectId, ModId, ExtraId | null, string[]];

const ROWS: Row[] = [
  ["night", "whale", "float", "fireflies", ["잠 못 드는 밤", "하늘을 나는 꿈"]],
  ["sea", "lighthouse", "glow", "bubbles", ["가라앉은 빛", "잊힌 곳"]],
  ["desert", "key", "giant", "footprints", ["찾아 헤매다", "해답"]],
  ["clouds", "door", "glow", null, ["천국의 문", "저 너머"]],
  ["room", "clock", "upside", "drops", ["멈춘 시간", "후회"]],
  ["snow", "tree", "none", "person", ["홀로 선", "겨울나기"]],
  ["dusk", "bird", "double", "thread", ["인연", "둘이서"]],
  ["city", "cat", "tiny", "shadow", ["골목", "도시의 밤"]],
  ["forest", "fox", "none", "smoke", ["속임수", "숨바꼭질"]],
  ["night", "rabbit", "none", "shooting", ["달토끼", "소원"]],
  ["room", "fish", "bubble", "bubbles", ["어항", "작은 세상"]],
  ["sea", "boat", "upside", "bubbles", ["난파", "가라앉다"]],
  ["dawn", "balloon", "float", null, ["출발", "새로운 여행"]],
  ["rain", "umbrella", "none", "person", ["기다림", "혼자 우산"]],
  ["clouds", "ladder", "giant", null, ["하늘까지", "꿈을 향해"]],
  ["space", "stairs", "float", null, ["끝없는 계단", "어디로"]],
  ["snow", "house", "tiny", "smoke", ["따뜻한 집", "굴뚝"]],
  ["forest", "castle", "tiny", "fireflies", ["동화 속", "숨은 왕국"]],
  ["desert", "crown", "none", "footprints", ["잃어버린 왕", "허무"]],
  ["room", "candle", "glow", "smoke", ["생일", "소원"]],
  ["meadow", "book", "giant", "petals", ["이야기 속으로", "책 속 세상"]],
  ["space", "eye", "giant", null, ["누군가 보고 있다", "감시"]],
  ["sea", "hand", "none", "bubbles", ["손 내밀기", "구조"]],
  ["night", "moon", "double", null, ["두 개의 달", "다른 세계"]],
  ["desert", "sun", "double", null, ["두 개의 태양", "뜨거움"]],
  ["aurora", "star", "glow", "shooting", ["소원", "기적"]],
  ["meadow", "heart", "float", "petals", ["첫사랑", "고백"]],
  ["forest", "mirror", "none", "person", ["또 다른 나", "거울 속"]],
  ["clouds", "teacup", "giant", null, ["티타임", "구름 위 휴식"]],
  ["day", "cage", "none", "feathers", ["떠난 새", "자유"]],
  ["city", "mask", "giant", null, ["가면 무도회", "도시의 얼굴"]],
  ["desert", "knight", "giant", "shadow", ["체스판", "외로운 전사"]],
  ["rain", "snail", "none", "drops", ["천천히", "비 오는 날"]],
  ["forest", "mushroom", "giant", "fireflies", ["요정", "숲의 비밀"]],
  ["dawn", "butterfly", "double", "petals", ["변신", "새 출발"]],
  ["space", "jellyfish", "float", null, ["우주 해파리", "떠다니는 꿈"]],
  ["rain", "paperboat", "none", "drops", ["어린 시절", "빗물"]],
  ["day", "kite", "none", "rainbow", ["봄날", "놀이"]],
  ["night", "train", "float", "shooting", ["은하 열차", "밤 기차"]],
  ["forest", "owl", "none", "leaves", ["밤의 숲", "지켜보다"]],
  ["desert", "hourglass", "giant", null, ["시간이 없다", "사라지는 시간"]],
  ["dusk", "bottle", "none", null, ["표류", "보내지 못한 편지"]],
  ["room", "chair", "none", "shadow", ["떠난 사람", "빈자리"]],
  ["snow", "deer", "glow", null, ["숲의 정령", "신비"]],
  ["sea", "whale", "giant", "notes", ["고래의 노래", "심해"]],
  ["night", "lighthouse", "none", "person", ["밤바다", "등대지기"]],
  ["cave", "key", "glow", null, ["보물", "숨겨진 해답"]],
  ["forest", "door", "tiny", "fireflies", ["요정의 문", "작은 입구"]],
  ["meadow", "clock", "giant", "petals", ["봄날의 시간", "흘러가는"]],
  ["dusk", "tree", "none", "leaves", ["가을", "세월"]],
  ["rain", "bird", "none", "lightning", ["폭풍 속", "버티다"]],
  ["snow", "cat", "none", "footprints", ["눈 위 발자국", "산책"]],
  ["night", "fox", "glow", null, ["구미호", "밤의 여우"]],
  ["meadow", "rabbit", "giant", null, ["거대 토끼", "이상한 나라"]],
  ["clouds", "fish", "float", null, ["하늘을 나는 물고기", "이상한 꿈"]],
  ["dusk", "boat", "none", "thread", ["떠나는 배", "인연"]],
  ["desert", "balloon", "none", "smoke", ["불시착", "표류"]],
  ["day", "umbrella", "float", null, ["날아간 우산", "바람 부는 날"]],
  ["sea", "ladder", "none", "bubbles", ["깊은 곳으로", "내려가다"]],
  ["forest", "stairs", "none", "leaves", ["가을 숲길", "오르막"]],
  ["sea", "house", "bubble", "bubbles", ["물에 잠긴 집", "기억"]],
  ["clouds", "castle", "float", null, ["하늘 성", "천공의 성"]],
  ["cave", "crown", "none", "shadow", ["숨은 보물", "욕망"]],
  ["snow", "candle", "none", null, ["추운 밤", "작은 온기"]],
  ["night", "book", "glow", "fireflies", ["잠들기 전", "동화"]],
  ["forest", "eye", "double", null, ["숲이 보고 있다", "두려움"]],
  ["dawn", "hand", "double", "thread", ["약속", "잡은 손"]],
  ["sea", "moon", "upside", "bubbles", ["물에 비친 달", "거꾸로 세상"]],
  ["snow", "sun", "tiny", null, ["겨울 햇살", "희미한 빛"]],
  ["city", "star", "giant", null, ["스타", "꿈의 무대"]],
  ["rain", "heart", "none", "drops", ["상처", "이별"]],
  ["room", "mirror", "glow", null, ["거울아 거울아", "진실"]],
  ["forest", "teacup", "none", "smoke", ["숲속 다과회", "김"]],
  ["night", "cage", "none", "fireflies", ["갇힌 빛", "놓아주다"]],
  ["aurora", "mask", "float", "notes", ["축제", "춤추는 밤"]],
  ["room", "knight", "double", null, ["대결", "한 수 앞"]],
  ["meadow", "snail", "giant", null, ["느긋함", "거대 달팽이"]],
  ["rain", "mushroom", "double", "drops", ["비 온 뒤", "우산 대신"]],
  ["night", "butterfly", "glow", null, ["밤의 나비", "변신"]],
  ["sea", "jellyfish", "double", null, ["투명한 마음", "떠다니다"]],
  ["clouds", "paperboat", "float", null, ["구름 위 항해", "꿈의 배"]],
  ["dusk", "kite", "none", "person", ["어린 시절", "놓친 줄"]],
  ["snow", "train", "none", "smoke", ["겨울 여행", "떠나는 기차"]],
  ["space", "owl", "giant", null, ["우주의 지혜", "관찰자"]],
  ["room", "hourglass", "upside", null, ["다시 시작", "되돌리기"]],
  ["space", "bottle", "float", null, ["우주로 보낸 편지", "미지의 소식"]],
  ["dawn", "chair", "none", "leaves", ["떠난 계절", "기다림"]],
  ["forest", "deer", "double", null, ["숲의 주인", "가족"]],
  ["cave", "lighthouse", "tiny", null, ["숨겨진 빛", "동굴 속 등대"]],
  ["aurora", "whale", "float", null, ["하늘 고래", "북극의 꿈"]],
  ["day", "door", "none", "rainbow", ["무지개 문", "새로운 시작"]],
  ["city", "clock", "giant", null, ["바쁜 도시", "시간에 쫓기다"]],
  ["cave", "fox", "none", "shadow", ["여우굴", "숨다"]],
  ["meadow", "bird", "tiny", "notes", ["봄노래", "지저귐"]],
  ["aurora", "tree", "glow", null, ["생명의 나무", "신비한 밤"]],
  ["city", "balloon", "tiny", "planes", ["도시 탈출", "작은 꿈"]],
];

export const CARDS: readonly DreamCard[] = ROWS.map(([bg, subject, mod, extra, mood], id) => ({ id, bg, subject, mod, extra, mood }));
export const CARD_COUNT = CARDS.length;

export function cardOf(id: number): DreamCard {
  return CARDS[id] ?? CARDS[0];
}

/** Short human title ("떠오른 고래 · 별밤") — used in logs and the zoom view, never during a round (it would give the card away). */
export function cardTitle(id: number): string {
  const c = cardOf(id);
  const mod = MODS[c.mod].name;
  return `${mod ? `${mod} ` : ""}${SUBJECTS[c.subject].name} · ${BACKGROUNDS[c.bg].name}${c.extra ? ` · ${EXTRAS[c.extra].name}` : ""}`;
}

// ───────────────────────── dictionary ─────────────────────────

/** Comparison key: NFC, no spaces, lower case. */
export function wordKey(raw: string): string {
  return (raw ?? "").normalize("NFC").replace(/\s+/g, "").toLowerCase();
}

/** word key → weight for one card (max over the parts that carry it). */
function buildDictionary(c: DreamCard): Map<string, { word: string; weight: number }> {
  const m = new Map<string, { word: string; weight: number }>();
  const add = (words: readonly string[], weight: number) => {
    for (const w of words) {
      const k = wordKey(w);
      const prev = m.get(k);
      if (!prev || prev.weight < weight) m.set(k, { word: w, weight });
    }
  };
  add(BACKGROUNDS[c.bg].words, WEIGHT.bg);
  if (c.extra) add(EXTRAS[c.extra].words, WEIGHT.extra);
  add(MODS[c.mod].words, WEIGHT.mod);
  add(SUBJECTS[c.subject].words, WEIGHT.subject);
  add(c.mood, WEIGHT.mood);
  return m;
}

const DICTS: ReadonlyArray<Map<string, { word: string; weight: number }>> = CARDS.map(buildDictionary);

/** All [word, weight] pairs of a card, strongest first. */
export function cardWords(id: number): Array<{ word: string; weight: number }> {
  return [...(DICTS[id] ?? DICTS[0]).values()].sort((a, b) => b.weight - a.weight);
}

/** How many cards in the whole deck carry each word (by key). */
export const WORD_FREQUENCY: ReadonlyMap<string, number> = (() => {
  const f = new Map<string, number>();
  for (const d of DICTS) for (const k of d.keys()) f.set(k, (f.get(k) ?? 0) + 1);
  return f;
})();

/** Every distinct dictionary word key. */
export const ALL_WORD_KEYS: ReadonlySet<string> = new Set(WORD_FREQUENCY.keys());

/**
 * How well a clue fits a card (0 = not at all). A clue may be a phrase: each
 * space-separated piece (and the whole clue) is looked up, and the best hit
 * counts — exact word = its weight, one containing the other = 70%, same
 * first two letters (Korean endings: 외로운/외로움) = 50%.
 */
export function clueFit(id: number, clue: string): number {
  const dict = DICTS[id] ?? DICTS[0];
  const pieces = [wordKey(clue), ...(clue ?? "").normalize("NFC").split(/\s+/).map(wordKey)].filter((p) => p.length > 0);
  let best = 0;
  let extra = 0;
  for (const p of new Set(pieces)) {
    let hit = 0;
    for (const [k, { weight }] of dict) {
      let s = 0;
      if (k === p) s = weight;
      else if (p.length >= 2 && k.length >= 2 && (k.includes(p) || p.includes(k))) s = weight * 0.7;
      else if (p.length >= 3 && k.length >= 3 && p.slice(0, 2) === k.slice(0, 2)) s = weight * 0.5;
      if (s > hit) hit = s;
    }
    if (hit > best) {
      extra += best * 0.25;
      best = hit;
    } else extra += hit * 0.25;
  }
  return best + Math.min(0.5, extra);
}

/** Whether bots understand a clue at all (some card in the deck fits it). */
export function clueKnownToBots(clue: string): "exact" | "partial" | "unknown" {
  const pieces = [wordKey(clue), ...(clue ?? "").normalize("NFC").split(/\s+/).map(wordKey)].filter(Boolean);
  if (pieces.some((p) => ALL_WORD_KEYS.has(p))) return "exact";
  for (let id = 0; id < CARD_COUNT; id++) if (clueFit(id, clue) > 0) return "partial";
  return "unknown";
}

// ───────────────────────── clue rules ─────────────────────────

export const CLUE_MAX = 20;

export function normalizeClue(raw: string): string {
  return (raw ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
}

/** Why `raw` can't be told as a story (null = fine). Rulebook §4-1: 1~20 chars, no profanity. */
export function clueProblem(raw: string): string | null {
  const shown = normalizeClue(raw);
  if (!shown) return "이야기를 적어 주세요";
  if ([...shown].length > CLUE_MAX) return `${CLUE_MAX}자까지만 쓸 수 있어요`;
  if (filterProfanity(shown).flagged) return "고운 말을 써 주세요";
  return null;
}

/** The plain story a timeout sends: the card's subject name. */
export function autoClue(id: number): string {
  return SUBJECTS[cardOf(id).subject].words[0];
}
