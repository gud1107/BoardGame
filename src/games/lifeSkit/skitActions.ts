/**
 * 인생 상황극 — 고른 선택지를 무대 위 배우가 실제로 연기하게 하는 동작 분류.
 *
 * 선택지 문구(예: "엿을 사 먹는다", "고개 숙여 사과한다")에서 동작을 읽어 낸다. 위에서부터 처음
 * 맞는 규칙이 이긴다 — 문구에 동사가 둘이면(“받고 나와 치킨집을 차린다”) 결과가 되는 쪽을 앞에 둔다.
 * 어떤 규칙에도 안 걸리면 "speak"(손짓하며 말하기).
 */

export type SkitAction =
  | "sweep"
  | "write"
  | "read"
  | "give"
  | "point"
  | "bow"
  | "leave"
  | "shout"
  | "eat"
  | "fold"
  | "refuse"
  | "think"
  | "hug"
  | "money"
  | "burn"
  | "work"
  | "dance"
  | "call"
  | "scroll"
  | "open"
  | "cradle"
  | "sit"
  | "fight"
  | "wave"
  | "raise"
  | "cheer"
  | "present"
  | "propose"
  | "sick"
  | "doze"
  | "whisper"
  | "exercise"
  | "bury"
  | "greet"
  | "toast"
  | "speak";

const RULES: [RegExp, SkitAction][] = [
  [/끝까지 쓴다|쓰는 척|낙엽|빗자루|마당을 쓴/, "sweep"],
  [/삼행시|건배/, "toast"],
  [/먹방|먹는다|먹고|뷔페|사 먹/, "eat"],
  [/청혼/, "propose"],
  [/항아리에 묻/, "bury"],
  [/태운다|불을 지른/, "burn"],
  [/배탈|아프다고/, "sick"],
  [/졸음|존다/, "doze"],
  [/흘린다|귓속말|일러바친/, "whisper"],
  [/육아휴직|재운다|안아서/, "cradle"],
  [/운동을|운동한/, "exercise"],
  [/호통|외친다|소리친|소송|압수/, "shout"],
  [/싸운다|전쟁|발로|당겨 잡/, "fight"],
  [/고개 숙여|사과한|인사한|따른다|집사가|절을/, "bow"],
  [/시연|보고에 들어|가르치는/, "present"],
  [/노트북|일한다|고친다|재택/, "work"],
  [/차린다|가게를 연|프랜차이즈를 연|곳간을 연|과거를 새로 연|강당에서 연|라운지에서 연|세운다/, "open"],
  [/엽전|냥|대필을 산|산다$|판다$|팔자|받기로|지참금|갭투자|십만 원|거액|지어 드리고|굿즈|만 원|턴다/, "money"],
  [/연습한|묻어간|풍류/, "dance"],
  [/뛰어간|떠난다|자리를 뜬|옮긴다|나온다|찾아간|간다$|나간다|출근한|배달/, "leave"],
  [/앉는다|앉아|눕는다/, "sit"],
  [/자원한|손을 들어/, "raise"],
  [/부른다|보낸다/, "wave"],
  [/접견|초대|협상한다|조건으로|악수/, "greet"],
  [/신고|맡긴다|전화/, "call"],
  [/주식|넣어 본|넣는다|게임을|영상으로|답하지 않/, "scroll"],
  [/정신을 차리고 외운|공부|야자|읽어 준|외운다/, "read"],
  [/지어|짓는|상소|계약서|적는다|사인|등록한|장부|재계약/, "write"],
  [/가리킨|시킨다|택한다/, "point"],
  [/돌려드린|돌린다|건넨|구휼|양보|넘기고|두고|선물|사 주고|구해 드린|용돈/, "give"],
  [/안 한다|거절|미룬다/, "refuse"],
  [/버틴다|참는다|기다린다|울게 둔다|참고/, "fold"],
  [/상의|비교|묻는다/, "think"],
  [/곁에|축하|비운다|함께|안는다/, "hug"],
  [/탄다|여행/, "cheer"],
];

export function actionOf(label: string): SkitAction {
  // 따옴표 속은 대사 — 동작은 그 바깥 지문에서만 읽는다 ("그냥"의 "냥"이 돈이 되지 않게)
  const s = label.replace(/["“][^"”]*["”]/g, " ").trim();
  if (!s) return "speak";
  for (const [re, act] of RULES) if (re.test(s)) return act;
  return "speak";
}

/** 배우가 소리 내어 말할 대사 — 따옴표 속 대사가 있으면 그것만, 없으면 지문을 1인칭 다짐처럼 그대로. */
export function spokenLine(label: string): string {
  const q = label.match(/["“]([^"”]+)["”]/);
  return stageLine(q ? q[1] : label);
}

/**
 * 소리 내어 읽을 문장으로 다듬는다: 괄호 속 지문("(바닥에 눕는다)")은 연기지 대사가 아니라 빼고,
 * 작은따옴표와 같은 글자의 긴 늘임("응애애애애", "!!!")은 TTS가 웅얼거리거나 끊기게 해서 줄인다.
 */
export function stageLine(line: string): string {
  return line
    .replace(/\([^)]*\)/g, " ")
    .replace(/['‘’]/g, "")
    .replace(/(\p{L})\1{2,}/gu, "$1$1")
    .replace(/([!?])[!?]+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** 상황극 배우 목소리 — 성격 연기(웅얼거림·빠른 말·작은 소리) 없이 또박또박, 최대 음량, 조금 느리게. */
export interface SkitVoice {
  gender: "f" | "m";
  persona: "focused";
  pitch: number;
  rate: number;
  volume: number;
  slot: number;
}

export function skitVoice(gender: "f" | "m", pitch: number, slot: number): SkitVoice {
  return { gender, persona: "focused", pitch: Math.max(0.85, Math.min(1.2, pitch)), rate: 0.9, volume: 1, slot };
}
