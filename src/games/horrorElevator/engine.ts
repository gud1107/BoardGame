import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 공포의 엘리베이터 (Horror Elevator) — original 1-8p simultaneous "spot the
 * monster" night shift. Rules: boardGameRule/공포의엘리베이터/공포의엘리베이터.md.
 *
 * You are the night operator of an apartment elevator. The doors open on a
 * passenger in the hallway; you look them over (🔦 flashlight, 🪞 hall mirror,
 * 📋 resident list, tonight's log) and either let them in (🚪) or shut the door
 * (⛔). People must ride; monsters wearing people's faces must not. Every
 * monster carries exactly one sign from `SIGNS` — the rule sheet lists them all.
 *
 * Everyone works the SAME night (same passengers in the same order) on their
 * own elevator and submits the whole night at once. Nobody — not even you —
 * learns who was a monster until the night is over; then the passengers you
 * let in turn around one by one.
 *
 * Pure + deterministic for lockstep and the secure server: randomness comes
 * from `state.rng`. `elevatorView` hides the rng, the truth (`monster`,
 * `sign`, `twinOf`) of the night in progress, and other seats' decisions.
 */

export type Seat = number;

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export const NIGHT_COUNTS = [3, 5] as const;
export const PACES = ["slow", "normal", "fast"] as const;
export type Pace = (typeof PACES)[number];
/** passenger timer multiplier */
export const PACE_SCALE: Record<Pace, number> = { slow: 1.3, normal: 1, fast: 0.75 };
export const PACE_NAMES: Record<Pace, string> = { slow: "여유", normal: "보통", fast: "빠름" };

export interface GameOptions {
  nights: (typeof NIGHT_COUNTS)[number];
  pace: Pace;
}
export const DEFAULT_OPTIONS: GameOptions = { nights: 5, pace: "normal" };

/** tonight's notice card before the first passenger */
export const NOTICE_MS = 4000;
/** extra notice time per sign the player meets for the first time this game (× pace) */
export const NEW_SIGN_MS = 1200;
export const NOTICE_MAX_MS = 18000;
/** the car arriving and the doors opening on a passenger */
export const DOOR_OPEN_MS = 600;
/**
 * After a press: the passenger dashes in (◀▶) or the doors slam (▶◀). Until this runs out the other
 * button still turns it around (`flipDoors`) — every press starts it again.
 */
export const DOOR_CLOSE_MS = 500;
/** doors opening + closing around each passenger */
export const DOOR_MS = DOOR_OPEN_MS + DOOR_CLOSE_MS;
/** slack at the end of a night (network, slow devices) */
export const NIGHT_SLACK_MS = 4000;
export const REVEAL_MS = 16000;
/** fastest believable decision */
export const MIN_DECIDE_MS = 250;

// ───────────────────────── signs ─────────────────────────

export const SIGNS = [
  // ● easy
  "eyes",
  "smile",
  "neck",
  "faceless",
  "badFloor",
  "echo",
  "reaper",
  "redMask",
  // ●● medium
  "fingers",
  "feet",
  "float",
  "noFeet",
  "tall",
  "ashen",
  "wet",
  "noShadow",
  "notOnList",
  // ●●● hard
  "noBlink",
  "mirror",
  "tails",
  "wrongFloor",
  "twin",
] as const;
/**
 * The hidden one — not on any rule sheet, never in the 📕 encyclopedia until someone has met it.
 * It still looks nothing like a person (and never says a word), so "not a normal person = shut the
 * door" is enough to catch it. At most once a game, only from the third night on.
 */
export const HIDDEN_SIGN = "fifth" as const;
/** chance, per eligible night, that one of its monsters is the hidden one */
export const HIDDEN_CHANCE = 0.2;
export type Sign = (typeof SIGNS)[number] | typeof HIDDEN_SIGN;
export type Tier = 1 | 2 | 3;
export type Tool = "look" | "flash" | "mirror" | "list" | "log";

export interface SignInfo {
  tier: Tier;
  icon: string;
  /** short name for the rule sheet / reveal */
  name: string;
  /** how to spot it */
  how: string;
  /** where you see it */
  tool: Tool;
  /** what it really was — the monster / ghost behind this sign */
  monster: string;
  /** one line of lore for the reveal */
  lore: string;
}

export const SIGN_INFO: Record<Sign, SignInfo> = {
  eyes: { tier: 1, icon: "👁", name: "새까만 눈", how: "창백한 아이 — 흰자 없이 새까만 눈에서 검은 눈물이 흘러요", tool: "look", monster: "검은 눈의 아이", lore: "눈동자가 없는 아이들. 들여보내 달라고 문 앞에서 조용히 기다린다." },
  smile: { tier: 1, icon: "😁", name: "찢어진 입", how: "질린 듯 하얀 얼굴, 귀밑까지 찢어진 입에 이빨이 줄지어 있어요", tool: "look", monster: "웃는 사내", lore: "늘 웃고 있다. 웃음이 끝나는 곳은 귀밑이다." },
  neck: { tier: 1, icon: "🦴", name: "꺾인 목", how: "고개가 옆으로 푹 꺾인 채 피를 흘리며 절뚝절뚝 걸어와요", tool: "look", monster: "옥상의 원혼", lore: "옥상에서 떨어진 그날 밤처럼, 아직도 고개를 가누지 못한다." },
  faceless: { tier: 1, icon: "🥚", name: "얼굴 없음", how: "눈·코·입 없이 달걀처럼 매끈한 얼굴로 미끄러지듯 다가와요", tool: "look", monster: "달걀귀신", lore: "얼굴이 없는데도 말을 한다. 어디서 소리가 나는지는 아무도 모른다." },
  badFloor: { tier: 1, icon: "🔢", name: "없는 층", how: "숯처럼 타 버린 몸, 갈라진 틈으로 불씨가 빛나고 눈이 붉어요 (말하는 층도 이 건물에 없는 층)", tool: "look", monster: "13층 손님", lore: "없는 층에서 왔고, 없는 층으로 데려간다." },
  echo: { tier: 1, icon: "🗣", name: "되풀이하는 말", how: "하얀 갈기를 늘어뜨리고 네 발로 기듯 낮게 다가와요 (같은 말을 되풀이해요)", tool: "look", monster: "장산범", lore: "사람 목소리를 흉내 낸다. 흉내가 서툴러 같은 말을 되풀이한다." },
  reaper: { tier: 1, icon: "📜", name: "데리러 온 손님", how: "검은 옷에 갓을 쓰고 분칠한 듯 하얀 얼굴로 미끄러지듯 와요 (누군가를 데리러 왔대요)", tool: "look", monster: "저승사자", lore: "명부에 적힌 이름을 부르러 왔다. 태우면 그 집까지 함께 올라간다." },
  redMask: { tier: 1, icon: "😷", name: "예쁘냐고 묻는 손님", how: "빨간 옷에 긴 머리, 하얀 마스크 양옆으로 귀까지 찢어진 입이 보여요 ('저… 예뻐요?')", tool: "look", monster: "빨간 마스크", lore: "마스크 아래를 보여 주기 전에 꼭 묻는다. 예쁘냐고." },
  fingers: { tier: 2, icon: "✋", name: "손가락 여섯", how: "팔이 무릎 아래까지 늘어지고 손이 비정상적으로 커요", tool: "look", monster: "흉내쟁이", lore: "사람을 꼼꼼히 흉내 냈지만 손가락 수는 세어 보지 않았다." },
  feet: { tier: 2, icon: "🦶", name: "거꾸로 된 발", how: "등을 보인 채 뒷걸음질로 다가오는데, 고개만 뒤로 돌려 이쪽을 봐요", tool: "look", monster: "역족귀", lore: "발자국은 늘 반대로 찍힌다. 다가오는데 멀어지는 것처럼." },
  float: { tier: 2, icon: "🎈", name: "떠 있는 발", how: "하얀 옷, 얼굴을 덮은 긴 머리 — 발이 바닥에서 떠서 미끄러져 와요", tool: "look", monster: "처녀귀신", lore: "긴 머리, 하얀 소복. 바닥을 밟은 적이 없다." },
  noFeet: { tier: 2, icon: "🌫", name: "흐려지는 다리", how: "몸이 반투명하고 무릎 아래가 안개처럼 사라져 있어요", tool: "look", monster: "유령", lore: "다리 끝이 연기처럼 흩어진다. 걷는 소리가 없다." },
  tall: { tier: 2, icon: "📏", name: "너무 큰 키", how: "문틀보다 큰 키, 하얀 옷에 챙 넓은 모자, 귀까지 찢어진 웃음", tool: "look", monster: "팔척귀신", lore: "‘포, 포, 포’ 하는 소리와 함께 담장 너머로 머리가 보인다." },
  ashen: { tier: 2, icon: "🧟", name: "잿빛 피부", how: "잿빛 피부에 검은 핏줄, 피 묻은 입 — 두 팔을 앞으로 뻗고 비틀비틀 걸어와요", tool: "look", monster: "좀비", lore: "아직 걷는다. 아직 배가 고프다." },
  wet: { tier: 2, icon: "💧", name: "젖은 몸", how: "푸르죽죽한 피부, 젖은 머리가 얼굴을 덮고 물이 뚝뚝 떨어져요 (비 오는 밤엔 안 나와요)", tool: "look", monster: "물귀신", lore: "저수지에서 올라왔다. 같이 들어갈 사람을 찾는다." },
  noShadow: { tier: 2, icon: "🔦", name: "그림자 없음", how: "빛을 삼키는 새까만 사람 모양 — 하얀 눈 두 개만 빛나요", tool: "flash", monster: "그림자 없는 자", lore: "빛이 그냥 지나간다. 거기 아무것도 없다는 듯이." },
  notOnList: { tier: 2, icon: "📋", name: "명부에 없는 이름", how: "삼베 자루를 뒤집어쓴 머리에 꿰맨 눈과 입 (명부에도 없는 이름)", tool: "list", monster: "낯선 이웃", lore: "아무도 모르는 이웃. 그런데 모두의 이름을 안다." },
  noBlink: { tier: 3, icon: "👀", name: "깜빡이지 않는 눈", how: "반질반질한 플라스틱 마네킹 — 불이 깜빡일 때마다 자세가 바뀌며 다가와요", tool: "look", monster: "마네킹 인형", lore: "지하 창고에 있던 마네킹. 눈꺼풀이 그려져 있을 뿐이다." },
  mirror: { tier: 3, icon: "🪞", name: "거울 속 다른 모습", how: "온몸이 거울처럼 번쩍이는 은빛이고 얼굴에 금이 가 있어요, 움직임이 지직거려요", tool: "mirror", monster: "거울 귀신", lore: "거울은 거짓말을 하지 않는다." },
  tails: { tier: 3, icon: "🦊", name: "꼬리 달린 그림자", how: "여우 귀에 아홉 개의 꼬리, 금빛 눈", tool: "flash", monster: "구미호", lore: "사람의 모습은 완벽하다. 그림자만이 아홉 꼬리를 숨기지 못한다." },
  wrongFloor: { tier: 3, icon: "🏠", name: "틀린 층", how: "얼굴 반쪽이 벗겨져 붉은 살과 이가 드러나 있어요 (명부와 층도 달라요)", tool: "list", monster: "사칭꾼", lore: "이웃의 이름을 훔쳤다. 집이 어딘지는 미처 훔치지 못했다." },
  fifth: { tier: 3, icon: "🕳", name: "도감에 없는 것", how: "검은 상복의 여자가 천장에 거꾸로 매달린 채 미끄러져 와요 — 붉은 눈, 그리고 아무 말도 하지 않아요", tool: "look", monster: "5층의 여자", lore: "엘리베이터 괴담 속 그 여자. 5층에서 탄다면, 절대 눈을 마주치지 마라." },
  twin: { tier: 3, icon: "👥", name: "또 온 사람", how: "오늘 밤 이미 온 사람과 똑같은 모습인데 눈이 새까맣고 몸이 지직거려요 — 두 번째가 가짜", tool: "log", monster: "도플갱어", lore: "진짜는 이미 올라갔다. 그럼 지금 문 앞에 선 건 누구일까." },
};

export const TOOL_NAMES: Record<Tool, string> = { look: "👀 눈으로", flash: "🔦 손전등", mirror: "🪞 거울", list: "📋 명부", log: "🗒 오늘 밤 기록" };

/** decision tool bits */
export const TOOL_FLASH = 1;
export const TOOL_MIRROR = 2;

// ───────────────────────── nights ─────────────────────────

export interface NightDef {
  title: string;
  passengers: number;
  /** seconds from the doors opening to the passenger walking in (normal pace) */
  seconds: number;
  monsters: readonly [number, number];
  /** weighted pool of sign tiers */
  tiers: readonly Tier[];
  rain: boolean;
  dark: boolean;
  visitors: boolean;
  twins: boolean;
}

export const NIGHTS: readonly NightDef[] = [
  { title: "첫 출근", passengers: 6, seconds: 7, monsters: [2, 2], tiers: [1], rain: false, dark: false, visitors: false, twins: false },
  { title: "두 번째 밤", passengers: 7, seconds: 7, monsters: [2, 3], tiers: [1, 2, 2], rain: false, dark: false, visitors: false, twins: false },
  { title: "비 오는 밤", passengers: 8, seconds: 6, monsters: [3, 3], tiers: [1, 2, 2, 3], rain: true, dark: false, visitors: true, twins: false },
  { title: "정전된 밤", passengers: 9, seconds: 6, monsters: [3, 4], tiers: [1, 2, 2, 3, 3], rain: false, dark: true, visitors: true, twins: true },
  { title: "마지막 밤", passengers: 10, seconds: 5, monsters: [4, 4], tiers: [2, 2, 3, 3, 3], rain: true, dark: true, visitors: true, twins: true },
];
/** which night defs a game plays */
export const NIGHT_PLAN: Record<GameOptions["nights"], readonly number[]> = { 3: [0, 2, 4], 5: [0, 1, 2, 3, 4] };

/** the building: B1, 1F … 12F */
export const FLOORS = ["B1", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] as const;
export const BAD_FLOORS = ["13", "B4", "0", "44", "14"] as const;
export const floorText = (f: string) => (f.startsWith("B") ? `지하 ${f.slice(1)}층` : `${f}층`);

// ───────────────────────── passengers ─────────────────────────

export const ACCS = ["none", "glasses", "cap", "mask", "headphones", "scarf", "bag", "umbrella"] as const;
export type Acc = (typeof ACCS)[number];

export interface Look {
  skin: number;
  hair: number;
  hairColor: number;
  top: number;
  bottom: number;
  acc: Acc;
  /** 0 short · 1 middle · 2 tall */
  height: number;
}
export const SKIN_COUNT = 5;
export const HAIR_COUNT = 6;
export const HAIR_COLOR_COUNT = 5;
export const CLOTH_COUNT = 9;

/** What the passenger looks like on screen — includes the visible half of a sign. */
export interface Body {
  eyes: "normal" | "black";
  mouth: "normal" | "grin";
  /** head tilt in degrees */
  tilt: number;
  fingers: 5 | 6;
  feet: "front" | "back";
  float: boolean;
  wet: boolean;
  blinks: boolean;
  /** what the flashlight throws on the wall */
  shadow: "normal" | "none" | "tails";
  mirror: "same" | "none" | "face";
  face: "normal" | "blank";
  skin: "normal" | "ashen";
  legs: "full" | "fade";
  /** unnaturally tall */
  giant: boolean;
  /**
   * What it really looks like walking down the hall: a monster shows its true form (the sign it
   * carries) from the far end of the corridor, a person is null. Monsters are meant to look like
   * monsters — the challenge is the dark, the distance and the clock, not a lookalike.
   */
  form: Sign | null;
}

export interface Passenger {
  id: number;
  name: string;
  /** claimed floor ("B1", "7", "13" …) */
  floor: string;
  line: string;
  look: Look;
  body: Body;
  /** wears a visitor badge (visitors are not on the list) */
  badge: boolean;
  /** truth — hidden while the night is on */
  monster: boolean;
  sign: Sign | null;
  /** index of the person a twin copies, -1 otherwise */
  twinOf: number;
}

export interface Resident {
  name: string;
  floor: string;
}

export interface Night {
  def: number;
  title: string;
  seconds: number;
  rain: boolean;
  dark: boolean;
  visitors: boolean;
  twins: boolean;
  /** signs a monster can carry tonight (the rule sheet shows these) */
  signs: Sign[];
  roster: Resident[];
  passengers: Passenger[];
  /** false in a view while the night is on */
  revealed: boolean;
}

const SURNAMES = ["김", "이", "박", "최", "정", "강", "조", "윤", "장", "임", "한", "오", "서", "신", "권", "황", "안", "송", "류", "홍"];
const GIVEN = [
  "민준", "서연", "지호", "하은", "도윤", "수아", "예준", "지우", "시우", "하린",
  "주원", "서윤", "건우", "채원", "현우", "지민", "유진", "은서", "태윤", "나연",
  "승민", "다은", "준서", "소율", "재희", "가은", "우진", "예린", "동현", "수빈",
];

function pick<T>(arr: readonly T[], rnd: () => number): T {
  return arr[Math.floor(rnd() * arr.length)];
}
function shuffle<T>(arr: T[], rnd: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function freshName(taken: Set<string>, rnd: () => number): string {
  for (let i = 0; i < 200; i++) {
    const n = pick(SURNAMES, rnd) + pick(GIVEN, rnd);
    if (!taken.has(n)) {
      taken.add(n);
      return n;
    }
  }
  const n = `${pick(SURNAMES, rnd)}${pick(GIVEN, rnd)}${taken.size}`;
  taken.add(n);
  return n;
}

export const ROSTER_SIZE = 16;

function makeRoster(rnd: () => number, taken: Set<string>): Resident[] {
  const out: Resident[] = [];
  for (let i = 0; i < ROSTER_SIZE; i++) out.push({ name: freshName(taken, rnd), floor: FLOORS[1 + (i % 12)] });
  // a couple of B1 (gym / storage) regulars, then shuffle floors around a bit
  out[0].floor = "B1";
  for (const r of out) if (rnd() < 0.35) r.floor = pick(FLOORS.slice(1), rnd);
  return out.sort((a, b) => FLOORS.indexOf(a.floor as (typeof FLOORS)[number]) - FLOORS.indexOf(b.floor as (typeof FLOORS)[number]) || a.name.localeCompare(b.name));
}

function randomLook(rnd: () => number, rain: boolean): Look {
  let acc = pick(ACCS, rnd);
  if (acc === "umbrella" && !rain && rnd() < 0.7) acc = "none";
  if (rnd() < 0.3) acc = "none";
  return {
    skin: Math.floor(rnd() * SKIN_COUNT),
    hair: Math.floor(rnd() * HAIR_COUNT),
    hairColor: Math.floor(rnd() * HAIR_COLOR_COUNT),
    top: Math.floor(rnd() * CLOTH_COUNT),
    bottom: Math.floor(rnd() * CLOTH_COUNT),
    acc,
    height: Math.floor(rnd() * 3),
  };
}

function normalBody(rnd: () => number): Body {
  return {
    eyes: "normal",
    mouth: "normal",
    tilt: Math.round((rnd() - 0.5) * 12),
    fingers: 5,
    feet: "front",
    float: false,
    wet: false,
    blinks: true,
    shadow: "normal",
    mirror: "same",
    face: "normal",
    skin: "normal",
    legs: "full",
    giant: false,
    form: null,
  };
}

const RESIDENT_LINES = ["{F}이요. {N}입니다.", "{N}이에요. {F} 부탁해요.", "안녕하세요, {F} {N}이요.", "{F}… {N}입니다. 늦었네요.", "{N}입니다. {F} 눌러 주세요."];
const VISITOR_LINES = ["방문객 {N}입니다. {F} 가요.", "{F} 친구 집 가요. 방문객 {N}이에요.", "택배 기사 {N}입니다, {F}요."];
const ECHO_LINES = ["{F}… {F}… {F}로 가요…", "{N}이에요. {N}이에요. {N}이에요.", "{F}이요. 같이 가요. 같이… 같이… 같이…", "{N}… {F}… 문 열어 줘. 문 열어 줘. 문 열어 줘."];
/** {T} = the resident the reaper came for */
const REAPER_LINES = ["{F}… {T} 씨를 데리러 왔습니다.", "{T} 씨… 모시러 왔소. {F}로 갑시다.", "{T} 씨 데리러 왔어요. {F}… 시간이 다 됐거든요."];
const RED_MASK_LINES = ["{F}이요. …근데 저, 예뻐요?", "{N}이에요. 저… 예뻐요?", "{F} 눌러 주세요. 그런데… 저 예뻐요?"];

const say = (tpl: string, name: string, floor: string) => tpl.replaceAll("{N}", name).replaceAll("{F}", floorText(floor));

/** Signs a monster may carry on this night (rule sheet + generator). */
export function nightSigns(d: NightDef): Sign[] {
  const tiers = new Set(d.tiers);
  return SIGNS.filter((s) => tiers.has(SIGN_INFO[s].tier) && !(s === "wet" && d.rain) && !(s === "twin" && !d.twins));
}

/** Can `sign` go on a monster at position `i` given what came before? */
function signFits(sign: Sign, look: Look, i: number, list: Passenger[]): boolean {
  if (sign === "smile" && look.acc === "mask") return false;
  if (sign === "twin") return list.slice(0, i).some((p) => !p.monster && !p.badge);
  return true;
}

export function makeNight(defIdx: number, pace: Pace, rnd: () => number, hidden = false): Night {
  const d = NIGHTS[defIdx];
  const taken = new Set<string>();
  const roster = makeRoster(rnd, taken);
  const signs = nightSigns(d);
  const mCount = d.monsters[0] + Math.floor(rnd() * (d.monsters[1] - d.monsters[0] + 1));
  // monster slots — never the very first passenger on night 1 (let the player settle in)
  const slots = shuffle(Array.from({ length: d.passengers }, (_, i) => i).filter((i) => defIdx > 0 || i > 0), rnd).slice(0, mCount);
  const isMonster = new Set(slots);
  // tier pool → sign, avoiding repeats until the pool runs dry
  const used = new Map<Sign, number>();
  const passengers: Passenger[] = [];
  // each resident comes down at most once a night — only a 👥 twin repeats someone
  const fresh = shuffle([...roster], rnd);
  for (let i = 0; i < d.passengers; i++) {
    const look = randomLook(rnd, d.rain);
    const body = normalBody(rnd);
    const resident = fresh.pop() ?? pick(roster, rnd);
    let name = resident.name;
    let floor = resident.floor;
    let line = say(pick(RESIDENT_LINES, rnd), name, floor);
    let badge = false;
    let sign: Sign | null = null;
    let twinOf = -1;
    if (isMonster.has(i)) {
      const cands: Sign[] = [];
      for (let tries = 0; tries < 24 && cands.length === 0; tries++) {
        const tier = pick(d.tiers, rnd);
        const pool = signs.filter((s) => SIGN_INFO[s].tier === tier && signFits(s, look, i, passengers));
        if (!pool.length) continue;
        const least = Math.min(...pool.map((s) => used.get(s) ?? 0));
        cands.push(...pool.filter((s) => (used.get(s) ?? 0) === least));
      }
      sign = cands.length ? pick(cands, rnd) : "eyes";
      used.set(sign, (used.get(sign) ?? 0) + 1);
      switch (sign) {
        case "eyes":
          body.eyes = "black";
          break;
        case "smile":
          body.mouth = "grin";
          break;
        case "neck":
          body.tilt = (rnd() < 0.5 ? -1 : 1) * (62 + Math.floor(rnd() * 20));
          break;
        case "fingers":
          body.fingers = 6;
          break;
        case "feet":
          body.feet = "back";
          break;
        case "float":
          body.float = true;
          break;
        case "wet":
          body.wet = true;
          if (look.acc === "umbrella") look.acc = "none";
          break;
        case "noShadow":
          body.shadow = "none";
          break;
        case "tails":
          body.shadow = "tails";
          break;
        case "faceless":
          body.face = "blank";
          if (look.acc === "mask" || look.acc === "glasses") look.acc = "none";
          break;
        case "ashen":
          body.skin = "ashen";
          break;
        case "noFeet":
          body.legs = "fade";
          break;
        case "tall":
          body.giant = true;
          if (look.acc === "umbrella") look.acc = "none";
          break;
        case "reaper": {
          // it names someone who hasn't come down tonight (and now won't) — the list still checks out
          const target = fresh.pop() ?? pick(roster, rnd);
          name = target.name;
          floor = target.floor;
          line = pick(REAPER_LINES, rnd).replaceAll("{T}", target.name).replaceAll("{F}", floorText(floor));
          break;
        }
        case "redMask":
          look.acc = "mask";
          line = say(pick(RED_MASK_LINES, rnd), name, floor);
          break;
        case "noBlink":
          body.blinks = false;
          break;
        case "mirror":
          body.mirror = rnd() < 0.5 ? "none" : "face";
          break;
        case "badFloor":
          floor = pick(BAD_FLOORS, rnd);
          line = say(pick(RESIDENT_LINES, rnd), name, floor);
          break;
        case "echo":
          line = say(pick(ECHO_LINES, rnd), name, floor);
          break;
        case "notOnList":
          name = freshName(taken, rnd);
          line = say(pick(RESIDENT_LINES, rnd), name, floor);
          break;
        case "wrongFloor": {
          const others = FLOORS.filter((f) => f !== resident.floor && f !== "B1");
          floor = pick(others, rnd);
          line = say(pick(RESIDENT_LINES, rnd), name, floor);
          break;
        }
        case "twin": {
          const originals = passengers.map((p, k) => ({ p, k })).filter(({ p }) => !p.monster && !p.badge);
          const o = pick(originals, rnd);
          twinOf = o.k;
          passengers.push({
            id: i,
            name: o.p.name,
            floor: o.p.floor,
            line: o.p.line,
            look: { ...o.p.look },
            body: { ...o.p.body, form: "twin" },
            badge: false,
            monster: true,
            sign,
            twinOf,
          });
          continue;
        }
      }
      body.form = sign;
    } else {
      if (d.visitors && rnd() < 0.22) {
        name = freshName(taken, rnd);
        floor = pick(FLOORS.slice(1), rnd);
        line = say(pick(VISITOR_LINES, rnd), name, floor);
        badge = true;
      }
      if (d.rain && rnd() < 0.45) {
        body.wet = true;
        if (rnd() < 0.5) look.acc = "umbrella";
      }
    }
    passengers.push({ id: i, name, floor, line, look, body, badge, monster: sign !== null, sign, twinOf });
  }
  if (hidden) hideOne(passengers, rnd);
  return {
    def: defIdx,
    title: d.title,
    seconds: Math.max(4, Math.round(d.seconds * PACE_SCALE[pace])),
    rain: d.rain,
    dark: d.dark,
    visitors: d.visitors,
    twins: d.twins,
    signs,
    roster,
    passengers,
    revealed: false,
  };
}

/**
 * One of tonight's monsters becomes the hidden one (🕳 5층의 여자): drawn after everything else,
 * so the rest of the night is the same as without it. Never a 👥 twin (its copy stays a person).
 */
function hideOne(list: Passenger[], rnd: () => number) {
  const cands = list.filter((p) => p.monster && p.sign !== "twin");
  if (!cands.length) return;
  const p = cands[Math.floor(rnd() * cands.length)];
  const body = normalBody(rnd);
  body.tilt = 180;
  body.form = HIDDEN_SIGN;
  p.sign = HIDDEN_SIGN;
  p.body = body;
  p.look = { ...p.look, acc: "none" };
  p.floor = "5";
  // it never says a word — the only one who doesn't
  p.line = "……";
}

/** Does this claim match the list (or carry a badge)? — what 📋 tells you. */
export function listCheck(n: Pick<Night, "roster">, p: Pick<Passenger, "name" | "floor" | "badge">): "ok" | "visitor" | "missing" | "floor" | "nofloor" {
  if (!FLOORS.includes(p.floor as (typeof FLOORS)[number])) return "nofloor";
  const r = n.roster.find((x) => x.name === p.name);
  if (!r) return p.badge ? "visitor" : "missing";
  return r.floor === p.floor ? "ok" : "floor";
}

// ───────────────────────── decisions & scoring ─────────────────────────

/**
 * The other door button while the last call is still playing out (DOOR_CLOSE_MS): ▶◀ shuts the doors
 * in the face of whoever is dashing in, ◀▶ catches the closing doors. Any number of times, as long as
 * the passenger's own time isn't up, so it never costs the night window extra. Gives the replacement
 * decision (timed at this press — a change of mind can cost the ⚡), or null.
 */
export function flipDoors(last: Decision | undefined, board: boolean, msNow: number, seconds: number): Decision | null {
  const limit = seconds * 1000;
  if (!last || last.board === null || last.board === board || last.ms >= limit || msNow >= limit) return null;
  return { ...last, board, ms: Math.round(msNow) };
}

export interface Decision {
  /** true = let in (or walked in by itself: `isAutoIn`), false = shut the door, null = never judged (away, or the night ran out) */
  board: boolean | null;
  /** ms from the doors opening to the decision */
  ms: number;
  /** TOOL_FLASH | TOOL_MIRROR bits */
  tools: number;
}

/** Nobody pressed a door button in time: the passenger walks in by itself. Scored as let in, never fast. */
export const autoInDecision = (n: Pick<Night, "seconds">, tools: number): Decision => ({ board: true, ms: n.seconds * 1000, tools });
export const isAutoIn = (n: Pick<Night, "seconds">, d: Pick<Decision, "board" | "ms">): boolean => d.board === true && d.ms >= n.seconds * 1000;

export type Outcome = "saved" | "stopped" | "turned" | "eaten" | "missed" | "left";
export const OUTCOME_TEXT: Record<Outcome, string> = {
  saved: "사람 태움",
  stopped: "괴물 막음",
  turned: "사람 돌려보냄",
  eaten: "괴물 태움",
  missed: "못 맞이함 (괴물)",
  left: "못 맞이함 (사람)",
};
export const OUTCOME_ICON: Record<Outcome, string> = { saved: "🙂", stopped: "🛡", turned: "😢", eaten: "👹", missed: "⌛", left: "⌛" };
export const isRight = (o: Outcome) => o === "saved" || o === "stopped";

export const POINTS = { right: 2, fast: 1, turned: -2, eaten: -4, missed: 0, left: -2, perfect: 3 } as const;
/** decided within this share of the timer = fast */
export const FAST_FRAC = 0.5;

export function outcomeOf(p: Pick<Passenger, "monster">, d: Pick<Decision, "board">): Outcome {
  if (p.monster) return d.board === null ? "missed" : d.board ? "eaten" : "stopped";
  return d.board === null ? "left" : d.board ? "saved" : "turned";
}

export function decisionPoints(o: Outcome, fast: boolean): number {
  switch (o) {
    case "saved":
    case "stopped":
      return POINTS.right + (fast ? POINTS.fast : 0);
    case "turned":
      return POINTS.turned;
    case "eaten":
      return POINTS.eaten;
    case "missed":
      return POINTS.missed;
    case "left":
      return POINTS.left;
  }
}

export interface Submission {
  decisions: Decision[];
}

export interface ResultRow {
  seat: Seat;
  outcomes: Outcome[];
  decisions: Decision[];
  points: number;
  correct: number;
  eaten: number;
  turned: number;
  fast: number;
  perfect: boolean;
  stars: number;
  /** night spent fully idle (server timeout / nothing decided) */
  auto: boolean;
  ms: number;
}

export interface NightResult {
  night: number;
  def: number;
  title: string;
  passengers: Passenger[];
  rows: ResultRow[];
}

export type Phase = "shift" | "reveal" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (elevatorView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  /** 1-based night number */
  night: number;
  phase: Phase;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  tonight: Night;
  subs: (Submission | null)[];
  idleStreak: number[];
  points: number[];
  stars: number[];
  correct: number[];
  totalMs: number[];
  history: NightResult[];
  tally: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction = { type: "SUBMIT"; seat: Seat; stage: number; decisions: Decision[] } | { type: "TIMEOUT"; stage: number };

function nextRng(s: GameState): () => number {
  const rnd = seededRng(s.rng);
  s.rng = (s.rng + 0x5bd1e995) | 0;
  return rnd;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    subs: s.subs.map((x) => (x ? { decisions: x.decisions.map((d) => ({ ...d })) } : null)),
    idleStreak: [...s.idleStreak],
    points: [...s.points],
    stars: [...s.stars],
    correct: [...s.correct],
    totalMs: [...s.totalMs],
    history: [...s.history],
  };
}

export function nightDefFor(s: Pick<GameState, "options">, night: number): number {
  const plan = NIGHT_PLAN[s.options.nights];
  return plan[Math.min(plan.length, Math.max(1, night)) - 1];
}

const EMPTY_NIGHT: Night = { def: 0, title: "", seconds: 0, rain: false, dark: false, visitors: false, twins: false, signs: [], roster: [], passengers: [], revealed: false };

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    nights: NIGHT_COUNTS.includes(options.nights as GameOptions["nights"]) ? (options.nights as GameOptions["nights"]) : DEFAULT_OPTIONS.nights,
    pace: PACES.includes(options.pace as Pace) ? (options.pace as Pace) : DEFAULT_OPTIONS.pace,
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    night: 0,
    phase: "shift",
    stage: 0,
    rng: (seed ^ 0x2f6b1d83) | 0,
    tonight: EMPTY_NIGHT,
    subs: Array(n).fill(null),
    idleStreak: Array(n).fill(0),
    points: Array(n).fill(0),
    stars: Array(n).fill(0),
    correct: Array(n).fill(0),
    totalMs: Array(n).fill(0),
    history: [],
    tally: {},
    outcome: null,
  };
  startNight(s);
  return s;
}

/** the hidden one: from the third night's set on, at most once a game, by a roll of its own (keyed on seed + night) */
function hiddenTonight(s: GameState, def: number): boolean {
  if (def < 2 || s.history.some((h) => h.passengers.some((p) => p.sign === HIDDEN_SIGN))) return false;
  return seededRng((s.seed ^ (s.night * 0x9e3779b1)) | 0)() < HIDDEN_CHANCE;
}

function startNight(s: GameState) {
  s.night++;
  const def = nightDefFor(s, s.night);
  s.tonight = makeNight(def, s.options.pace, nextRng(s), hiddenTonight(s, def));
  s.subs = Array(s.seatCount).fill(null);
  s.phase = "shift";
  s.stage++;
}

export function pendingSeats(s: GameState): Seat[] {
  if (s.phase !== "shift") return [];
  return s.subs.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
}

/** One passenger's slot: timer + doors. */
export const passengerSlotMs = (n: Pick<Night, "seconds">) => n.seconds * 1000 + DOOR_MS;

/** Tonight's signs that no earlier night of this game could have had — the ones worth reading. */
export function newSigns(s: Pick<GameState, "options" | "night" | "tonight">): Sign[] {
  const seen = new Set<Sign>();
  for (let k = 1; k < s.night; k++) for (const x of nightSigns(NIGHTS[nightDefFor(s, k)])) seen.add(x);
  return s.tonight.signs.filter((x) => !seen.has(x));
}

/** How long tonight's notice card stays up: a base plus reading time for every new sign. The night window includes it. */
export function noticeMs(s: Pick<GameState, "options" | "night" | "tonight">): number {
  return Math.min(NOTICE_MAX_MS, NOTICE_MS + Math.round(newSigns(s).length * NEW_SIGN_MS * PACE_SCALE[s.options.pace]));
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "shift") return noticeMs(s) + s.tonight.passengers.length * passengerSlotMs(s.tonight) + NIGHT_SLACK_MS;
  if (s.phase === "reveal") return REVEAL_MS;
  return 0;
}

export const lastResult = (s: Pick<GameState, "history">): NightResult | null => s.history[s.history.length - 1] ?? null;

function decisionsShape(v: unknown, max: number): v is Decision[] {
  if (!Array.isArray(v) || v.length > max) return false;
  return v.every(
    (d) =>
      d &&
      typeof d === "object" &&
      ((d as Decision).board === null || typeof (d as Decision).board === "boolean") &&
      typeof (d as Decision).ms === "number" &&
      Number.isFinite((d as Decision).ms) &&
      Number.isInteger((d as Decision).tools) &&
      (d as Decision).tools >= 0 &&
      (d as Decision).tools <= 3,
  );
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (s.phase !== "shift") return false;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount || s.subs[a.seat]) return false;
  return decisionsShape(a.decisions, s.tonight.passengers.length);
}

/** Pad to one decision per passenger (null = never judged); clamp times; a call after the time = it walked in by itself. */
export function normalizeDecisions(n: Night, raw: readonly Decision[]): Decision[] {
  const limit = n.seconds * 1000;
  return n.passengers.map((_, i) => {
    const d = raw[i];
    if (!d || d.board === null) return { board: null, ms: limit, tools: d?.tools ?? 0 };
    if (d.ms >= limit) return autoInDecision(n, d.tools);
    return { board: d.board, ms: Math.round(Math.max(MIN_DECIDE_MS, d.ms)), tools: d.tools };
  });
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    if (s.phase === "reveal") {
      startNight(s);
      return s;
    }
    const auto = pendingSeats(s);
    for (const seat of auto) s.subs[seat] = { decisions: normalizeDecisions(s.tonight, []) };
    resolveNight(s, auto);
    return s;
  }
  s.subs[a.seat] = { decisions: normalizeDecisions(s.tonight, a.decisions) };
  if (pendingSeats(s).length === 0) resolveNight(s, []);
  return s;
}

export function scoreNight(n: Night, decisions: Decision[], seat: Seat, auto: boolean): ResultRow {
  const fastMs = n.seconds * 1000 * FAST_FRAC;
  const outcomes = n.passengers.map((p, i) => outcomeOf(p, decisions[i]));
  let points = 0;
  let fast = 0;
  outcomes.forEach((o, i) => {
    const quick = isRight(o) && decisions[i].ms <= fastMs;
    if (quick) fast++;
    points += decisionPoints(o, quick);
  });
  const correct = outcomes.filter(isRight).length;
  const eaten = outcomes.filter((o) => o === "eaten").length;
  const turned = outcomes.filter((o) => o === "turned").length;
  const perfect = correct === n.passengers.length;
  if (perfect) points += POINTS.perfect;
  // passengers who walked in by themselves are not calls: a night without one press is still idle
  const decided = decisions.filter((d) => d.board !== null && !isAutoIn(n, d)).length;
  const saved = outcomes.filter((o) => o === "saved").length;
  const stars = decided === 0 ? 0 : (correct >= n.passengers.length * 0.6 ? 1 : 0) + (eaten === 0 && saved > 0 ? 1 : 0) + (perfect ? 1 : 0);
  const ms = decisions.reduce((t, d) => t + d.ms, 0);
  return { seat, outcomes, decisions, points, correct, eaten, turned, fast, perfect, stars, auto: auto || decided === 0, ms };
}

function resolveNight(s: GameState, auto: Seat[]) {
  const n = s.tonight;
  const rows = (s.subs as Submission[]).map((x, seat) => scoreNight(n, x.decisions, seat, auto.includes(seat)));
  for (const r of rows) {
    s.points[r.seat] += r.points;
    s.stars[r.seat] += r.stars;
    s.correct[r.seat] += r.correct;
    s.totalMs[r.seat] += r.ms;
    s.idleStreak[r.seat] = r.auto ? s.idleStreak[r.seat] + 1 : 0;
    r.outcomes.forEach((o, i) => {
      if (o === "saved") s.tally = tallyAdd(s.tally, r.seat, "saved");
      if (o === "stopped") s.tally = tallyAdd(s.tally, r.seat, "stopped");
      if (o === "eaten") s.tally = tallyAdd(s.tally, r.seat, "eaten");
      if (o === "turned") s.tally = tallyAdd(s.tally, r.seat, "turned");
      const p = n.passengers[i];
      if (o === "stopped" && p.sign && SIGN_INFO[p.sign].tier === 3) s.tally = tallyAdd(s.tally, r.seat, "hardStops");
      if (o === "stopped" && p.sign === "twin") s.tally = tallyAdd(s.tally, r.seat, "twinStops");
    });
    if (r.fast) s.tally = tallyAdd(s.tally, r.seat, "fastRight", r.fast);
    if (r.perfect) s.tally = tallyAdd(s.tally, r.seat, "perfectNights");
    if (!r.auto && r.eaten === 0) s.tally = tallyAdd(s.tally, r.seat, "safeNights");
  }
  s.history.push({ night: s.night, def: n.def, title: n.title, passengers: n.passengers, rows });
  s.tonight = { ...n, revealed: true };
  if (s.night >= s.options.nights) {
    finish(s);
    return;
  }
  s.phase = "reveal";
  s.stage++;
}

function finish(s: GameState) {
  s.phase = "ended";
  s.stage++;
  const ranks = computeRankings(s);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  s.outcome = { winners };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyMax(s.tally, seat, "maxPoints", s.points[seat]);
    s.tally = tallyMax(s.tally, seat, "maxStars", s.stars[seat]);
    const eatenAll = s.history.reduce((t, h) => t + h.rows[seat].eaten, 0);
    const autoAll = s.history.every((h) => h.rows[seat].auto);
    if (eatenAll === 0 && !autoAll) s.tally = tallyAdd(s.tally, seat, "cleanGames");
    if (winners.includes(seat) && s.seatCount > 1) s.tally = tallyAdd(s.tally, seat, "gamesWon");
  }
}

export interface Ranking {
  seat: Seat;
  score: number;
  rank: number;
}

/** Points, then ⭐, then right calls, then less total time; equal on all = shared rank. */
export function computeRankings(s: Pick<GameState, "points" | "stars" | "correct" | "totalMs">): Ranking[] {
  const rows = s.points.map((score, seat) => ({ seat, score, st: s.stars[seat], c: s.correct[seat], ms: s.totalMs[seat] }));
  const better = (o: (typeof rows)[number], r: (typeof rows)[number]) =>
    o.score > r.score || (o.score === r.score && (o.st > r.st || (o.st === r.st && (o.c > r.c || (o.c === r.c && o.ms < r.ms)))));
  const ranked = rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => better(o, r)).length }));
  return ranked.sort((a, b) => a.rank - b.rank || a.seat - b.seat);
}

export function rankOf(s: Pick<GameState, "points" | "stars" | "correct" | "totalMs">, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.points.length;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

// ───────────────────────── views ─────────────────────────

/** A passenger as seen during the night: the truth fields are blanked. */
export function maskPassenger(p: Passenger): Passenger {
  return { ...p, monster: false, sign: null, twinOf: -1 };
}

/**
 * What `seat` may see: no seed/rng (future nights), no truth for the night in
 * progress, and no one else's decisions until the night is scored (only how
 * many they have made would leak nothing — but a finished list is an answer
 * key for people still deciding).
 */
export function elevatorView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const hide = s.phase === "shift" && !s.tonight.revealed;
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    tonight: hide ? { ...s.tonight, passengers: s.tonight.passengers.map(maskPassenger) } : s.tonight,
    subs: s.subs.map((x, i) => (x && i !== me && hide ? { decisions: [] } : x)),
  };
}
