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
  /** points for a correct answer (honest or copied) */
  solvePts: number;
  noteTargetPts: number;
  /** multiplies every 👀/🦒 peek accuracy (탐구: the neighbour sits a different 선택 과목) */
  peekAccMult: number;
  /** multiplies every out-of-sight 부스럭 chance */
  signalMult: number;
  /** extra multiplier on the first `quietBeats` beats (영어 듣기) */
  quietBeats?: number;
  quietMult?: number;
}

export const SUBJECTS: Record<SubjectId, Subject> = {
  korean: { id: "korean", name: "국어", emoji: "📖", beats: 6, start: "08:40", twist: "기본 규칙 그대로 — 첫 교시라 다들 긴장했어요", solvePts: 4, noteTargetPts: 4, peekAccMult: 1, signalMult: 1 },
  math: { id: "math", name: "수학", emoji: "📐", beats: 6, start: "10:30", twist: "🧮 킬러 계산 문제 — 정답이 +5점", solvePts: 5, noteTargetPts: 4, peekAccMult: 1, signalMult: 1 },
  english: { id: "english", name: "영어", emoji: "🎧", beats: 6, start: "13:10", twist: "🎧 듣기평가 — 처음 2순간은 교실이 조용해서 부스럭 확률 ×1.5", solvePts: 4, noteTargetPts: 4, peekAccMult: 1, signalMult: 1, quietBeats: 2, quietMult: 1.5 },
  history: { id: "history", name: "한국사", emoji: "📜", beats: 4, start: "14:50", twist: "⏱ 짧은 교시 — 4순간뿐", solvePts: 4, noteTargetPts: 4, peekAccMult: 1, signalMult: 1 },
  inquiry: { id: "inquiry", name: "탐구", emoji: "🔬", beats: 6, start: "15:35", twist: "🔬 옆자리와 선택 과목이 달라요 — 👀🦒 훔쳐본 답이 덜 정확해요, 📝 쪽지 받기 +3", solvePts: 4, noteTargetPts: 3, peekAccMult: 0.8, signalMult: 1 },
  foreign: { id: "foreign", name: "제2외국어", emoji: "🌏", beats: 6, start: "17:05", twist: "😪 마지막 교시, 감독관도 지쳤어요 — 부스럭 확률 ×0.8", solvePts: 4, noteTargetPts: 4, peekAccMult: 1, signalMult: 0.8 },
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
  toiletPts: 5,
  noteSenderPts: 2,
  accuseCards: 2,
  /** 감독관 base by number of 수험생 (more students = more catches to make) */
  proctorBase: { 2: 14, 3: 12, 4: 12, 5: 12 } as Record<number, number>,
  catchPts: 3,
  falsePenalty: 3,
  /** paid to an honest (mark-free) student who was wrongly accused */
  grievance: 3,
  /** out-of-sight 부스럭 chance per plain action, before watch / subject multipliers */
  signal: { solve: 0.08, noteSend: 0.35, noteRecv: 0.15 },
  /** chance the proctor actually sees a 📝 in the watched 분단 */
  witness: 0.65,
  witnessRecv: 0.5,
  /** multiplier for the other 분단 while one is watched closely */
  watchOther: 0.6,
  hallway: 0.4,
  search: 0.8,
};

/**
 * 커닝 도구 — 먼저 하나 쓰면 답 힌트가 보이고, 그다음 답을 고른다. 맞힌 점수는 전부 커닝 점수(적발 시 몰수).
 * acc = 힌트가 진짜 정답일 확률 (👀 곁눈질은 짝꿍이 😐 모범생이면 accNpc), signal = 감시 밖 🫨 부스럭,
 * witness = 🔦 노려보는 분단에서 현행범으로 걸릴 확률.
 */
export type AidKind = "glance" | "stretch" | "eraser" | "cough";
export const AIDS: Record<AidKind, { acc: number; accNpc?: number; signal: number; witness: number; cheat: boolean }> = {
  /** 👀 곁눈질: 짝꿍(같은 분단 앞/뒤) 답안지 */
  glance: { acc: 0.6, accNpc: 0.9, signal: 0.18, witness: 0.5, cheat: true },
  /** 🦒 목 빼고 보기: 옆 분단 모범생 답안지까지 — 정확하지만 크게 움직인다 */
  stretch: { acc: 0.95, signal: 0.4, witness: 0.85, cheat: true },
  /** 🧴 지우개 메모: 교시당 1번, 정답 확정 — 지우개는 물증이라 🎒 검사에 언제든 걸림 */
  eraser: { acc: 1, signal: 0.3, witness: 0.65, cheat: true },
  /** 🤧 헛기침 미끼: 커닝이 아니다 — 일부러 🫨 부스럭을 내서 🚨 헛짚기(억울함 보상)를 유도 */
  cough: { acc: 0, signal: 1, witness: 0, cheat: false },
};
export const AID_ORDER: readonly AidKind[] = ["glance", "stretch", "eraser", "cough"];

export const CHOICES = 5;

export interface Question {
  q: string;
  choices: string[];
  answer: number;
}

type C5 = [string, string, string, string, string];
const Q = (q: string, c: C5, answer: 0 | 1 | 2 | 3 | 4): Question => ({ q, choices: c, answer });

/**
 * Bank questions (수학 is generated in engine.ts). 수능처럼 5지선다, 일부러 어렵게 —
 * 정직하게 풀면 반타작도 힘들어서 결국 훔쳐보고 싶어지게. 모두 이 게임용으로 새로 쓴 문항.
 */
export const QUESTION_BANK: Record<Exclude<SubjectId, "math">, Question[]> = {
  korean: [
    Q("맞춤법이 옳은 문장은?", ["내일 뵈요.", "내일 봬요.", "내일 뵈여.", "내일 뵈워요.", "내일 봽요."], 1),
    Q("맞춤법이 옳은 것은?", ["설레임", "설래임", "설렘", "설램", "설레음"], 2),
    Q("맞춤법이 옳은 것은?", ["희안하다", "히한하다", "희얀하다", "히안하다", "희한하다"], 4),
    Q("사이시옷 표기가 옳은 것은?", ["햇님", "전셋방", "횟수", "갯수", "숫자리"], 2),
    Q("띄어쓰기가 옳은 것은?", ["먹을만큼 먹어라", "먹을 만큼 먹어라", "먹을만 큼 먹어라", "먹을 만 큼 먹어라", "먹을만큼먹어라"], 1),
    Q("‘결재’가 바르게 쓰인 것은?", ["카드로 결재했다", "현금 결재 할인", "부장님께 결재를 받았다", "결재 금액을 확인했다", "온라인 결재 오류"], 2),
    Q("‘-로서/-로써’가 바르게 쓰인 것은?", ["학생으로써 본분", "대화로서 해결했다", "눈물로서 호소했다", "교사로서 책임", "돈으로서 샀다"], 3),
    Q("‘반증’의 사전적 뜻은?", ["어떤 사실을 간접적으로 뒷받침함", "주장이 틀렸음을 반대 근거로 증명함", "반대로 생각해 봄", "증거를 숨김", "증언을 번복함"], 1),
    Q("‘타산지석’의 뜻은?", ["돌 하나로 두 마리 새를 잡음", "어려울 때 친구가 진짜 친구", "남의 하찮은 언행도 내 수양에 도움이 됨", "작은 일로 큰일을 그르침", "옛것을 익혀 새것을 앎"], 2),
    Q("‘수주대토’의 뜻은?", ["끊임없이 노력함", "노력 없이 요행만 바람", "은혜를 잊지 않음", "적을 알고 나를 앎", "뜻밖의 행운을 얻음"], 1),
    Q("‘괄목상대’의 뜻은?", ["서로 원수처럼 지냄", "눈을 감고 모른 척함", "마주 보고 크게 웃음", "학식·재주가 놀랄 만큼 늘어남", "상대를 깔봄"], 3),
    Q("‘곡학아세’의 뜻은?", ["배움에 끝이 없음", "학문을 굽혀 세상에 아첨함", "굽은 나무가 산을 지킴", "학문을 널리 알림", "옛 학문만 고집함"], 1),
    Q("‘맑다’의 표준 발음은?", ["[말따]", "[맑다]", "[막따]", "[말다]", "[막다]"], 2),
    Q("‘밟다’의 표준 발음은?", ["[발따]", "[발ː따]", "[밤따]", "[밥ː따]", "[바따]"], 3),
    Q("‘넓죽하다’의 표준 발음은?", ["[널쭈카다]", "[넙쭈카다]", "[넓주카다]", "[넙주카다]", "[널주카다]"], 1),
    Q("‘닭이’의 표준 발음은?", ["[다기]", "[닥기]", "[달기]", "[다리]", "[닭기]"], 2),
    Q("‘홑이불’의 표준 발음은?", ["[호디불]", "[호치불]", "[홑니불]", "[호니불]", "[혼니불]"], 4),
    Q("‘늘이다’가 바르게 쓰인 것은?", ["시험 시간을 늘였다", "재산을 늘였다", "고무줄을 늘였다", "실력을 늘였다", "인원을 늘였다"], 2),
    Q("‘-든지’가 바르게 쓰인 것은?", ["얼마나 춥든지 손이 얼었다", "어제 얼마나 웃든지", "그때 배가 고프든지", "어찌나 크든지 놀랐다", "가든지 말든지 맘대로 해"], 4),
    Q("‘가르치다’가 바르게 쓰인 것은?", ["손가락으로 북쪽을 가르쳤다", "시계가 3시를 가르쳤다", "화살표가 출구를 가르쳤다", "동생에게 수학을 가르쳤다", "지도에서 서울을 가르쳤다"], 3),
    Q("‘깨나’가 바르게 쓰인 것은?", ["돈깨나 있어 보인다", "돈께나 있어 보인다", "돈꽤나 있어 보인다", "돈 깨나 있어 보인다", "돈께 나 있어 보인다"], 0),
  ],
  english: [
    Q("‘ubiquitous’의 뜻은?", ["희귀한", "모호한", "어디에나 있는", "일시적인", "거대한"], 2),
    Q("‘ephemeral’의 뜻은?", ["영원한", "덧없는", "정교한", "두려운", "관대한"], 1),
    Q("‘meticulous’의 뜻은?", ["무모한", "겸손한", "게으른", "꼼꼼한", "거만한"], 3),
    Q("‘mitigate’의 뜻은?", ["악화시키다", "모방하다", "이주하다", "측정하다", "완화하다"], 4),
    Q("‘reluctant’의 뜻은?", ["열성적인", "꺼리는", "관련된", "믿을 만한", "반복되는"], 1),
    Q("‘scrutinize’의 뜻은?", ["비웃다", "흩뿌리다", "면밀히 조사하다", "속삭이다", "망설이다"], 2),
    Q("‘deteriorate’의 뜻은?", ["개선되다", "결정하다", "장식하다", "악화되다", "분리하다"], 3),
    Q("‘ambiguous’의 뜻은?", ["야심 찬", "모호한", "양손잡이의", "적대적인", "명확한"], 1),
    Q("‘contemplate’의 뜻은?", ["경멸하다", "완성하다", "오염시키다", "경쟁하다", "숙고하다"], 4),
    Q("‘feasible’의 뜻은?", ["실현 가능한", "축제의", "연약한", "치명적인", "무서운"], 0),
    Q("‘hinder’의 뜻은?", ["돕다", "숨기다", "방해하다", "암시하다", "고용하다"], 2),
    Q("‘candid’의 뜻은?", ["후보의", "솔직한", "달콤한", "교활한", "조심스러운"], 1),
    Q("‘obsolete’의 뜻은?", ["의무적인", "명백한", "고집 센", "구식이 된", "관찰하는"], 3),
    Q("‘indigenous’의 뜻은?", ["가난한", "분개한", "토착의", "소화되지 않는", "무관심한"], 2),
    Q("‘If I ___ you, I would apologize.’", ["am", "was being", "have been", "will be", "were"], 4),
    Q("‘She suggested that he ___ a doctor.’", ["sees", "see", "saw", "seeing", "to see"], 1),
    Q("‘Hardly ___ arrived when it started to rain.’", ["I had", "I have", "had I", "have I", "did I"], 2),
    Q("‘I'm looking forward to ___ you.’", ["see", "seen", "be seen", "seeing", "saw"], 3),
    Q("‘The number of students ___ increasing.’", ["are", "is", "were", "have", "be"], 1),
    Q("‘He denied ___ the window.’", ["break", "to break", "broke", "to have broke", "breaking"], 4),
    Q("‘Not until midnight ___ home.’", ["he came", "did he come", "he did come", "came he", "has he come"], 1),
  ],
  history: [
    Q("갑신정변이 일어난 해는?", ["1876년", "1882년", "1884년", "1894년", "1897년"], 2),
    Q("임오군란이 일어난 해는?", ["1876년", "1882년", "1884년", "1895년", "1905년"], 1),
    Q("강화도 조약이 맺어진 해는?", ["1866년", "1871년", "1882년", "1876년", "1894년"], 3),
    Q("을사늑약이 강요된 해는?", ["1897년", "1904년", "1907년", "1910년", "1905년"], 4),
    Q("대한제국이 선포된 해는?", ["1894년", "1895년", "1897년", "1896년", "1899년"], 2),
    Q("신미양요가 일어난 해는?", ["1866년", "1868년", "1875년", "1871년", "1882년"], 3),
    Q("균역법을 실시한 왕은?", ["숙종", "영조", "정조", "효종", "인조"], 1),
    Q("대동법을 경기도에서 처음 시행한 왕은?", ["선조", "인조", "광해군", "효종", "숙종"], 2),
    Q("규장각을 설치한 왕은?", ["세종", "성종", "영조", "순조", "정조"], 4),
    Q("『경국대전』을 완성·반포한 왕은?", ["세종", "세조", "태종", "성종", "중종"], 3),
    Q("고려에서 과거제를 처음 실시한 왕은?", ["광종", "태조", "성종", "현종", "문종"], 0),
    Q("고려 성종에게 최승로가 올린 개혁안은?", ["훈요 10조", "시무 28조", "봉사 10조", "정방 설치", "만권당"], 1),
    Q("여진 정벌을 위해 별무반을 조직한 인물은?", ["강감찬", "서희", "김부식", "윤관", "최무선"], 3),
    Q("서희가 외교 담판으로 강동 6주를 얻은 상대는?", ["여진", "몽골", "거란", "왜", "송"], 2),
    Q("묘청의 서경 천도 운동을 진압한 인물은?", ["정중부", "김부식", "최충헌", "이자겸", "윤관"], 1),
    Q("무신정변이 일어난 해는?", ["1135년", "1196년", "1231년", "1170년", "1270년"], 3),
    Q("위화도 회군이 일어난 해는?", ["1359년", "1376년", "1392년", "1398년", "1388년"], 4),
    Q("고구려 장수왕이 평양으로 도읍을 옮긴 해는?", ["372년", "396년", "427년", "475년", "551년"], 2),
    Q("통일 신라 신문왕의 정책은?", ["독서삼품과", "녹읍 폐지", "집사부 설치", "율령 반포", "불교 공인"], 1),
    Q("독서삼품과를 실시한 신라 왕은?", ["신문왕", "성덕왕", "경덕왕", "원성왕", "진성 여왕"], 3),
    Q("『직지심체요절』이 인쇄된 해는?", ["1234년", "1446년", "1377년", "1592년", "1610년"], 2),
    Q("4군 6진을 개척한 왕은?", ["세종", "태종", "세조", "성종", "중종"], 0),
  ],
  inquiry: [
    Q("원소 기호 ‘W’는?", ["백금", "텅스텐", "아연", "주석", "망가니즈"], 1),
    Q("원소 기호 ‘Pb’는?", ["백금", "인", "칼륨", "납", "팔라듐"], 3),
    Q("원소 기호 ‘Hg’는?", ["수소", "헬륨", "하프늄", "은", "수은"], 4),
    Q("원소 기호 ‘K’는?", ["칼슘", "크립톤", "칼륨", "코발트", "탄소"], 2),
    Q("원소 기호 ‘Sn’은?", ["주석", "황", "규소", "나트륨", "스칸듐"], 0),
    Q("전기 용량의 단위는?", ["헨리(H)", "테슬라(T)", "패럿(F)", "웨버(Wb)", "지멘스(S)"], 2),
    Q("자기 선속의 단위는?", ["테슬라(T)", "웨버(Wb)", "패럿(F)", "줄(J)", "파스칼(Pa)"], 1),
    Q("세포에서 ATP를 가장 많이 만드는 곳은?", ["리보솜", "골지체", "리소좀", "미토콘드리아", "소포체"], 3),
    Q("단백질이 합성되는 세포 소기관은?", ["중심체", "액포", "리보솜", "핵소체", "리소좀"], 2),
    Q("사람 체세포 하나의 염색체 수는?", ["23개", "44개", "48개", "92개", "46개"], 4),
    Q("혈액 응고에 직접 관여하는 것은?", ["적혈구", "혈소판", "백혈구", "림프구", "알부민"], 1),
    Q("물(H₂O) 1몰의 질량은?", ["16 g", "17 g", "20 g", "18 g", "32 g"], 3),
    Q("기체의 온도가 일정할 때 압력을 2배로 하면 부피는?", ["4배", "2배", "그대로", "1/4배", "1/2배"], 4),
    Q("정지 상태에서 자유 낙하한 물체의 2초 뒤 속력은? (g = 10 m/s²)", ["5 m/s", "10 m/s", "20 m/s", "40 m/s", "2 m/s"], 2),
    Q("‘기회비용’이란?", ["실제로 지출한 돈", "선택 때문에 포기한 대안 중 가장 큰 가치", "되돌릴 수 없는 비용", "세금", "이자"], 1),
    Q("‘매몰 비용’이란?", ["앞으로 들 비용", "포기한 대안의 가치", "숨겨진 세금", "이미 지불해 되돌릴 수 없는 비용", "재고 관리 비용"], 3),
    Q("대한민국 헌법 개정안이 확정되려면?", ["대통령 서명만", "국회 과반 찬성만", "헌법재판소 결정", "국무회의 의결", "국회 의결 후 국민 투표"], 4),
    Q("영국 런던이 정오(표준시)일 때 서울은?", ["오전 3시", "오후 6시", "오후 3시", "오후 9시", "자정"], 3),
    Q("히말라야 산맥이 만들어진 판 경계는?", ["발산형", "보존형", "수렴형(충돌)", "열점", "해령"], 2),
    Q("경도 0°인 선의 이름은?", ["적도", "본초 자오선", "날짜 변경선", "북회귀선", "극권"], 1),
    Q("산성비의 주요 원인 물질은?", ["질소·황 산화물", "메테인", "오존", "프레온", "수소"], 0),
  ],
  foreign: [
    Q("일본어 ‘一生懸命’의 읽기는?", ["いちせいけんめい", "いっせいけんめい", "いっしょうけんめい", "ひとしょうけんめい", "いっしょけめい"], 2),
    Q("일본어 ‘大丈夫’의 뜻은?", ["대장부", "크다", "남편", "괜찮다", "위험하다"], 3),
    Q("일본어 ‘手紙’의 뜻은?", ["휴지", "손수건", "편지", "장갑", "종이접기"], 2),
    Q("일본어 ‘留守’의 뜻은?", ["유학", "보호", "유지", "휴식", "부재중(집을 비움)"], 4),
    Q("일본어 ‘行く’의 て형은?", ["行いて", "行って", "行きて", "行んで", "行いで"], 1),
    Q("일본어 ‘勉強’의 뜻은?", ["강요", "근면", "노동", "공부", "시험"], 3),
    Q("응원할 때 외치는 중국어 ‘加油’의 뜻은?", ["주유하다", "천천히", "힘내!", "조심해", "잘 가"], 2),
    Q("중국어 ‘东西(dōngxi)’의 뜻은?", ["동쪽과 서쪽", "물건", "동서남북", "손님", "동생"], 1),
    Q("중국어 ‘手机’의 뜻은?", ["손목시계", "장갑", "비행기", "휴대폰", "손수건"], 3),
    Q("중국어 ‘火车’의 뜻은?", ["소방차", "자동차", "불꽃", "택시", "기차"], 4),
    Q("중국어 ‘妈(mā)’의 성조는?", ["1성", "2성", "3성", "4성", "경성"], 0),
    Q("프랑스어 ‘pain’의 뜻은?", ["고통", "물감", "빵", "소나무", "창문"], 2),
    Q("프랑스어 ‘quatre-vingts’는 숫자로?", ["48", "84", "90", "80", "400"], 3),
    Q("프랑스어 ‘livre(le livre)’의 뜻은?", ["자유", "책", "살아 있는", "간(肝)", "리라"], 1),
    Q("스페인어 ‘embarazada’의 뜻은?", ["당황한", "결혼한", "비어 있는", "배를 탄", "임신한"], 4),
    Q("스페인어 ‘biblioteca’의 뜻은?", ["서점", "성경", "도서관", "병원", "박물관"], 2),
    Q("독일어 ‘Gift’의 뜻은?", ["선물", "독(毒)", "재능", "결혼", "돈"], 1),
    Q("독일어 ‘Handy’의 뜻은?", ["손", "편리한", "장갑", "휴대폰", "수건"], 3),
    Q("베트남어 ‘Cảm ơn’의 뜻은?", ["안녕하세요", "미안합니다", "감사합니다", "얼마예요", "맛있어요"], 2),
    Q("러시아어 ‘Спасибо’의 뜻은?", ["고마워요", "안녕", "사랑해", "건배", "잘 자요"], 0),
  ],
};
