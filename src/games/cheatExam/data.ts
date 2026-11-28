/**
 * 제1교시 부정행위 — static data: subjects, the 6-desk classroom, tuning, and
 * the mock-exam question banks used by ✏️ 풀기. Every question is written for
 * this game (no real 평가원 items). Rules: boardGameRule/제1교시부정행위/제1교시부정행위.md.
 */

export type SubjectId = "korean" | "math" | "english" | "history" | "inquiry" | "foreign";

export interface Subject {
  id: SubjectId;
  /** "1교시" etc. — the period label in the real exam order */
  name: string;
  emoji: string;
  beats: number;
  /** clock labels for the beats (start time of each 순간) */
  start: string;
  twist: string;
  /** solve points for a correct answer */
  solvePts: number;
  peekPts: number;
  noteTargetPts: number;
  /** multiplies every out-of-sight 부스럭 chance */
  signalMult: number;
  /** extra multiplier on the first `quietBeats` beats (영어 듣기) */
  quietBeats?: number;
  quietMult?: number;
}

export const SUBJECTS: Record<SubjectId, Subject> = {
  korean: { id: "korean", name: "국어", emoji: "📖", beats: 6, start: "08:40", twist: "기본 규칙 그대로 — 첫 교시라 다들 긴장했어요", solvePts: 2, peekPts: 4, noteTargetPts: 4, signalMult: 1 },
  math: { id: "math", name: "수학", emoji: "📐", beats: 6, start: "10:30", twist: "✏️ 풀기 정답이 +3점 (계산 문제)", solvePts: 3, peekPts: 4, noteTargetPts: 4, signalMult: 1 },
  english: { id: "english", name: "영어", emoji: "🎧", beats: 6, start: "13:10", twist: "🎧 듣기평가 — 처음 2순간은 교실이 조용해서 부스럭 확률 ×1.5", solvePts: 2, peekPts: 4, noteTargetPts: 4, signalMult: 1, quietBeats: 2, quietMult: 1.5 },
  history: { id: "history", name: "한국사", emoji: "📜", beats: 4, start: "14:50", twist: "⏱ 짧은 교시 — 4순간뿐", solvePts: 2, peekPts: 4, noteTargetPts: 4, signalMult: 1 },
  inquiry: { id: "inquiry", name: "탐구", emoji: "🔬", beats: 6, start: "15:35", twist: "🔬 옆자리와 선택 과목이 달라요 — 👀 훔쳐보기 +3, 📝 쪽지 받기 +3", solvePts: 2, peekPts: 3, noteTargetPts: 3, signalMult: 1 },
  foreign: { id: "foreign", name: "제2외국어", emoji: "🌏", beats: 6, start: "17:05", twist: "😪 마지막 교시, 감독관도 지쳤어요 — 부스럭 확률 ×0.8", solvePts: 2, peekPts: 4, noteTargetPts: 4, signalMult: 0.8 },
};

export const SUBJECT_ORDER: readonly SubjectId[] = ["korean", "math", "english", "history", "inquiry", "foreign"];

/** 3 분단 × 2 줄. desk index = col * 2 + row (row 0 = 앞줄). */
export const COLS = 3;
export const ROWS = 2;
export const DESKS = COLS * ROWS;
export const COL_NAMES = ["왼쪽 분단", "가운데 분단", "오른쪽 분단"] as const;
export const COL_SHORT = ["왼쪽", "가운데", "오른쪽"] as const;

/** Seat colours + glyphs so colour is never the only cue (색각 이상 대비). */
export const SEAT_COLORS = ["#38bdf8", "#f472b6", "#facc15", "#4ade80", "#c084fc", "#fb923c"] as const;
export const SEAT_GLYPHS = ["①", "②", "③", "④", "⑤", "⑥"] as const;

/** Numbers tuned by self-play — rulebook §9. */
export const TUNING = {
  periodCap: 24,
  /** per catch: this 교시's points so far are confiscated and −catchPenalty (2nd catch = 🟥 퇴실) */
  catchPenalty: 3,
  /** 🚶 복도 순찰 catches a 🚻 student this often */
  hallwayCatch: 0.8,
  eraserPts: 6,
  toiletPts: 5,
  noteSenderPts: 2,
  accuseCards: 2,
  /** 감독관 base by number of 수험생 (more students = more catches to make) */
  proctorBase: { 2: 10, 3: 7, 4: 8, 5: 12 } as Record<number, number>,
  catchPts: 3,
  falsePenalty: 3,
  /** paid to an honest (mark-free) student who was wrongly accused */
  grievance: 3,
  /** out-of-sight 부스럭 chance per action, before watch / subject multipliers */
  signal: { solve: 0.08, peek: 0.25, noteSend: 0.35, noteRecv: 0.15, eraser: 0.3 },
  /** chance the proctor actually sees a cheat in the watched 분단 */
  witness: 0.65,
  witnessRecv: 0.5,
  /** multiplier for the other 분단 while one is watched closely */
  watchOther: 0.6,
  hallway: 0.4,
  search: 0.8,
};

export interface Question {
  q: string;
  choices: [string, string, string, string];
  answer: 0 | 1 | 2 | 3;
}

const Q = (q: string, c: [string, string, string, string], answer: 0 | 1 | 2 | 3): Question => ({ q, choices: c, answer });

/** Bank questions (수학 is generated in engine.ts). */
export const QUESTION_BANK: Record<Exclude<SubjectId, "math">, Question[]> = {
  korean: [
    Q("맞춤법이 옳은 것은?", ["몇일", "며칠", "몇 일", "멷일"], 1),
    Q("맞춤법이 옳은 것은?", ["왠일이야", "웬일이야", "웬지 좋아", "왠만하면"], 1),
    Q("맞춤법이 옳은 것은?", ["어떻해", "어떡해", "어떻게해", "어떡게"], 1),
    Q("맞춤법이 옳은 것은?", ["금새", "금세", "금쇄", "끔새"], 1),
    Q("맞춤법이 옳은 것은?", ["설겆이", "설거지", "설걷이", "설것이"], 1),
    Q("맞춤법이 옳은 것은?", ["오랫만에", "오랜만에", "오랬만에", "오렌만에"], 1),
    Q("맞춤법이 옳은 것은?", ["되요", "돼요", "됴요", "되여"], 1),
    Q("맞춤법이 옳은 것은?", ["역활", "역할", "역핟", "역홯"], 1),
    Q("‘가랑비에 ○ 젖는 줄 모른다’ ○에 들어갈 말은?", ["신발", "옷", "머리", "우산"], 1),
    Q("‘원숭이도 ○○에서 떨어진다’", ["지붕", "나무", "사다리", "하늘"], 1),
    Q("‘등잔 밑이 ○○’", ["밝다", "어둡다", "뜨겁다", "넓다"], 1),
    Q("‘티끌 모아 ○○’", ["먼지", "태산", "보물", "바다"], 1),
    Q("‘무릎을 치다’의 뜻은?", ["다쳤다", "갑자기 깨달았다", "화가 났다", "춤을 췄다"], 1),
    Q("‘손이 크다’의 뜻은?", ["손재주가 좋다", "씀씀이가 후하다", "힘이 세다", "도둑질하다"], 1),
    Q("‘발이 넓다’의 뜻은?", ["신발이 크다", "아는 사람이 많다", "빨리 걷는다", "여행을 많이 했다"], 1),
    Q("‘미역국을 먹다’ (시험에서)의 뜻은?", ["생일이다", "떨어지다", "합격하다", "배부르다"], 1),
    Q("다음 중 높임말은?", ["밥", "진지", "끼니", "식사거리"], 1),
    Q("‘하늘’의 받침 개수는?", ["0개", "1개", "2개", "3개"], 1),
    Q("‘김소월’의 대표 시는?", ["서시", "진달래꽃", "님의 침묵", "향수"], 1),
    Q("윤동주의 시 ‘○○’ — ‘죽는 날까지 하늘을 우러러’", ["별 헤는 밤", "서시", "자화상", "참회록"], 1),
    Q("다음 중 의성어는?", ["반짝반짝", "멍멍", "살금살금", "울퉁불퉁"], 1),
    Q("다음 중 의태어는?", ["쨍그랑", "아장아장", "꼬끼오", "딩동"], 1),
    Q("‘개구리 올챙이 적 생각 ○ 한다’", ["잘", "못", "다", "꼭"], 1),
    Q("‘낫 놓고 ○ 자도 모른다’", ["가", "기역", "니은", "한"], 1),
  ],
  english: [
    Q("‘apple’의 뜻은?", ["바나나", "사과", "포도", "배"], 1),
    Q("‘library’의 뜻은?", ["실험실", "도서관", "체육관", "매점"], 1),
    Q("‘exam’의 뜻은?", ["숙제", "시험", "방학", "급식"], 1),
    Q("‘cheat’의 뜻은?", ["응원하다", "속이다", "먹다", "자다"], 1),
    Q("‘eraser’의 뜻은?", ["연필", "지우개", "자", "필통"], 1),
    Q("‘whisper’의 뜻은?", ["소리치다", "속삭이다", "노래하다", "웃다"], 1),
    Q("‘borrow’의 뜻은?", ["빌려주다", "빌리다", "사다", "팔다"], 1),
    Q("‘honest’의 뜻은?", ["게으른", "정직한", "용감한", "배고픈"], 1),
    Q("‘nervous’의 뜻은?", ["졸린", "긴장한", "신난", "화난"], 1),
    Q("‘answer’의 반대말은?", ["reply", "question", "result", "score"], 1),
    Q("‘begin’의 반대말은?", ["start", "finish", "open", "go"], 1),
    Q("‘early’의 반대말은?", ["soon", "late", "fast", "now"], 1),
    Q("‘I ___ a student.’", ["is", "am", "are", "be"], 1),
    Q("‘She ___ to school every day.’", ["go", "goes", "going", "gone"], 1),
    Q("‘Two ___ are on the desk.’", ["pen", "pens", "penes", "pennies"], 1),
    Q("‘teacher’의 뜻은?", ["학생", "선생님", "교장", "부모님"], 1),
    Q("‘clock’의 뜻은?", ["열쇠", "시계", "의자", "창문"], 1),
    Q("‘tired’의 뜻은?", ["행복한", "피곤한", "목마른", "시끄러운"], 1),
    Q("‘brave’의 뜻은?", ["무서운", "용감한", "슬픈", "착한"], 1),
    Q("‘quiet’의 뜻은?", ["조용한", "시끄러운", "빠른", "늦은"], 0),
    Q("‘score’의 뜻은?", ["점수", "교실", "공책", "줄"], 0),
    Q("‘Good luck!’의 뜻은?", ["잘 자!", "행운을 빌어!", "배고파!", "다녀왔어!"], 1),
    Q("‘sweat’의 뜻은?", ["단맛", "땀", "스웨터", "달리기"], 1),
    Q("‘mistake’의 뜻은?", ["실수", "기적", "약속", "사건"], 0),
  ],
  history: [
    Q("훈민정음을 만든 왕은?", ["태조", "세종", "영조", "정조"], 1),
    Q("거북선을 이끈 장군은?", ["강감찬", "이순신", "을지문덕", "김유신"], 1),
    Q("고려를 세운 사람은?", ["이성계", "왕건", "주몽", "온조"], 1),
    Q("조선을 세운 사람은?", ["왕건", "이성계", "세종", "정도전"], 1),
    Q("고구려를 세운 사람은?", ["온조", "주몽", "박혁거세", "김수로"], 1),
    Q("살수대첩의 장군은?", ["이순신", "을지문덕", "권율", "계백"], 1),
    Q("귀주대첩의 장군은?", ["강감찬", "서희", "윤관", "최영"], 0),
    Q("3·1 운동이 일어난 해는?", ["1910년", "1919년", "1945년", "1950년"], 1),
    Q("광복절은 몇 월 며칠?", ["3월 1일", "8월 15일", "10월 3일", "10월 9일"], 1),
    Q("한글날은 몇 월 며칠?", ["10월 3일", "10월 9일", "5월 5일", "6월 6일"], 1),
    Q("개천절은 몇 월 며칠?", ["10월 3일", "10월 9일", "8월 15일", "7월 17일"], 0),
    Q("신라의 수도는?", ["한성", "경주(서라벌)", "개성", "평양"], 1),
    Q("고려의 수도는?", ["경주", "개경", "한양", "웅진"], 1),
    Q("조선의 수도는?", ["개경", "한양", "경주", "공주"], 1),
    Q("측우기와 관계 깊은 인물은?", ["장영실", "정약용", "허준", "김정호"], 0),
    Q("‘동의보감’을 쓴 사람은?", ["허준", "정약용", "이황", "이이"], 0),
    Q("‘대동여지도’를 만든 사람은?", ["김정호", "장영실", "정선", "김홍도"], 0),
    Q("수원 화성 건설을 이끈 왕은?", ["세종", "정조", "숙종", "광해군"], 1),
    Q("‘팔만대장경’이 있는 절은?", ["불국사", "해인사", "법주사", "통도사"], 1),
    Q("백제의 마지막 장군 ‘○○’과 황산벌", ["관창", "계백", "김유신", "을지문덕"], 1),
    Q("6·25 전쟁이 시작된 해는?", ["1945년", "1950년", "1953년", "1960년"], 1),
    Q("안중근 의사가 의거를 한 곳은?", ["상하이", "하얼빈", "도쿄", "베이징"], 1),
    Q("신사임당의 아들은?", ["이황", "이이(율곡)", "정약용", "송시열"], 1),
    Q("첨성대가 있는 도시는?", ["부여", "경주", "공주", "강화"], 1),
  ],
  inquiry: [
    Q("물이 끓는 온도(1기압)는?", ["50℃", "100℃", "150℃", "0℃"], 1),
    Q("물이 어는 온도(1기압)는?", ["0℃", "4℃", "−10℃", "10℃"], 0),
    Q("식물이 빛으로 양분을 만드는 일은?", ["호흡", "광합성", "증산", "발효"], 1),
    Q("태양계에서 가장 큰 행성은?", ["토성", "목성", "지구", "해왕성"], 1),
    Q("지구에서 가장 가까운 별은?", ["북극성", "태양", "시리우스", "달"], 1),
    Q("물의 화학식은?", ["CO₂", "H₂O", "O₂", "NaCl"], 1),
    Q("소금의 주성분은?", ["설탕", "염화 나트륨", "탄산칼슘", "철"], 1),
    Q("사람 몸에서 피를 온몸으로 보내는 기관은?", ["폐", "심장", "간", "위"], 1),
    Q("자석의 같은 극끼리는?", ["끌어당긴다", "밀어낸다", "붙는다", "아무 일 없다"], 1),
    Q("빛이 가장 빠른 곳은?", ["물", "진공", "유리", "다이아몬드"], 1),
    Q("대한민국의 수도는?", ["부산", "서울", "세종", "인천"], 1),
    Q("세계에서 가장 넓은 대양은?", ["대서양", "태평양", "인도양", "북극해"], 1),
    Q("우리나라 국회의원 임기는?", ["2년", "4년", "5년", "6년"], 1),
    Q("대한민국 대통령 임기는?", ["4년", "5년", "6년", "7년"], 1),
    Q("수요가 늘고 공급이 같으면 가격은?", ["내린다", "오른다", "그대로", "0이 된다"], 1),
    Q("지구의 위성은?", ["화성", "달", "금성", "태양"], 1),
    Q("곤충의 다리 개수는?", ["4개", "6개", "8개", "10개"], 1),
    Q("거미의 다리 개수는?", ["6개", "8개", "10개", "12개"], 1),
    Q("광합성에 필요한 기체는?", ["산소", "이산화 탄소", "질소", "수소"], 1),
    Q("적도와 가까울수록 기후는?", ["춥다", "덥다", "건조하다", "눈이 많다"], 1),
    Q("독도가 속한 도(道)는?", ["강원도", "경상북도", "전라남도", "제주도"], 1),
    Q("국민의 4대 의무가 아닌 것은?", ["납세", "국방", "투표", "교육"], 2),
    Q("소리가 전달되지 않는 곳은?", ["물속", "진공", "철 속", "공기 중"], 1),
    Q("한라산이 있는 곳은?", ["울릉도", "제주도", "강화도", "거제도"], 1),
  ],
  foreign: [
    Q("일본어 ‘ありがとう’의 뜻은?", ["안녕", "고마워", "미안해", "잘 가"], 1),
    Q("일본어 ‘すみません’의 뜻은?", ["감사합니다", "죄송합니다", "맛있어요", "괜찮아요"], 1),
    Q("일본어 ‘おはよう’의 뜻은?", ["좋은 아침", "잘 자", "배고파", "어서 와"], 0),
    Q("일본어로 ‘물’은?", ["みず", "ひ", "き", "やま"], 0),
    Q("일본어로 ‘고양이’는?", ["いぬ", "ねこ", "とり", "うま"], 1),
    Q("일본어 ‘いただきます’는 언제?", ["잘 때", "밥 먹기 전", "헤어질 때", "시험 볼 때"], 1),
    Q("중국어 ‘你好’의 뜻은?", ["안녕하세요", "감사합니다", "미안합니다", "잘 가요"], 0),
    Q("중국어 ‘谢谢’의 뜻은?", ["안녕", "고마워요", "괜찮아요", "맛있어요"], 1),
    Q("중국어로 숫자 ‘3’은?", ["一", "三", "五", "八"], 1),
    Q("중국어 ‘再见’의 뜻은?", ["또 만나요", "처음 뵙겠습니다", "축하해요", "사랑해요"], 0),
    Q("중국어로 ‘물’은?", ["火", "水", "木", "金"], 1),
    Q("중국어 ‘学生’의 뜻은?", ["선생님", "학생", "학교", "공부"], 1),
    Q("프랑스어 ‘Merci’의 뜻은?", ["안녕", "고마워요", "실례합니다", "사랑해요"], 1),
    Q("프랑스어 ‘Bonjour’의 뜻은?", ["안녕하세요", "잘 자요", "건배", "맛있어요"], 0),
    Q("스페인어 ‘Hola’의 뜻은?", ["안녕", "고마워", "잘 가", "미안"], 0),
    Q("스페인어 ‘Gracias’의 뜻은?", ["축하해", "고마워요", "실례해요", "괜찮아요"], 1),
    Q("독일어 ‘Danke’의 뜻은?", ["안녕", "고마워요", "네", "아니요"], 1),
    Q("독일어 ‘Ja’의 뜻은?", ["네", "아니요", "몰라요", "어디"], 0),
    Q("러시아어 ‘Спасибо’(스파시바)의 뜻은?", ["안녕", "고마워요", "사랑해", "건배"], 1),
    Q("베트남어 ‘Xin chào’(신짜오)의 뜻은?", ["안녕하세요", "감사합니다", "맛있어요", "얼마예요"], 0),
    Q("아랍어 ‘Shukran’(슈크란)의 뜻은?", ["안녕", "고마워요", "미안해요", "잘 자요"], 1),
    Q("일본어 ‘さようなら’의 뜻은?", ["안녕히(작별)", "처음 뵙겠습니다", "잘 먹겠습니다", "다녀왔습니다"], 0),
    Q("중국어 ‘老师’의 뜻은?", ["학생", "선생님", "친구", "아버지"], 1),
    Q("프랑스어 ‘Oui’의 뜻은?", ["아니요", "네", "어쩌면", "언제"], 1),
  ],
};
