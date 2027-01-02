import type { StatDetails } from "./details";
import { RP_GAIN_KEY, RP_LOSS_KEY, tierOf } from "./rankTier";

const n = (v: number | undefined) => (v ?? 0).toLocaleString("ko-KR");

// ---------------------------------------------------------------------------
// "이번 판 기록" — one finished match's `details` on the post-game card.
// Rows whose value is 0/absent are hidden so the card only shows what
// actually happened this game.
// ---------------------------------------------------------------------------

export interface MatchRow {
  label: string;
  key: string;
  /** Shown as "key/den" (e.g. 적중 2/3) when set. */
  den?: string;
  unit?: string;
  /** 0/1 flag — shown as just a check. */
  flag?: boolean;
  money?: boolean;
}

export const MATCH_SUMMARY_ROWS: Record<string, MatchRow[]> = {
  "peddler-road": [
    { label: "최종 명성", key: "maxScore", unit: "⭐" },
    { label: "판매", key: "sales", unit: "건" },
    { label: "한 차례 최고", key: "maxTurnFame", unit: "⭐" },
    { label: "걸은 길", key: "steps", unit: "발" },
  ],
  "cipher-words": [
    { label: "맞힌 요원", key: "correct", unit: "번" },
    { label: "보낸 힌트", key: "clues", unit: "개" },
    { label: "한 힌트 최고", key: "maxClueHit", unit: "명" },
  ],
  "hanyang-walls": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "마을 1등", key: "walls", unit: "개" },
    { label: "최대 마을", key: "maxWall", unit: "칸" },
    { label: "놓은 타일", key: "tiles", unit: "장" },
  ],
  "great-legacy": [
    { label: "점수", key: "maxScore", unit: "점" },
    { label: "최고가 낙찰", key: "maxWinningBid", unit: "코인" },
    { label: "완성한 컬렉션", key: "synergies", unit: "개" },
    { label: "초대형호재 맞은 자산", key: "boosted", unit: "개" },
    { label: "악재 맞은 자산", key: "crashed", unit: "개" },
    { label: "상장폐지·반대매매로 잃은 자산", key: "delisted", unit: "개" },
    { label: "코인 0으로 끝냄 (파산)", key: "brokeGames", flag: true },
  ],
  "for-sale": [
    { label: "최종 자산", key: "maxTotal", money: true },
    { label: "가장 큰 수표", key: "maxCheck", money: true },
    { label: "0원 수표", key: "zeroChecks", unit: "장" },
    { label: "30번 매물 보유", key: "had30", flag: true },
    { label: "30번 매물을 0원에 판 굴욕", key: "sold30ForZero", flag: true },
  ],
  perudo: [
    { label: "“페루도!” 적중", key: "dudoCorrect", den: "dudoCalls" },
    { label: "“맞아!” 적중", key: "calzaCorrect", den: "calzaCalls" },
    { label: "의심받고 버텨낸 선언", key: "bidsHeld", unit: "번" },
    { label: "들킨 선언", key: "bluffsCaught", unit: "번" },
    { label: "경계 적중", key: "exactHits", unit: "번" },
    { label: "주사위 1개에서 역전승", key: "oneDieComebacks", flag: true },
    { label: "한 번에 잃은 최대 주사위", key: "maxDiceLostOnce", unit: "개" },
  ],
  dalmuti: [
    { label: "농노로 시작해 1등", key: "winAsPeon", flag: true },
    { label: "달무티로 시작해 꼴찌", key: "loseAsDalmuti", flag: true },
    { label: "혁명", key: "revolutions", flag: true },
    { label: "대혁명", key: "grandRevolutions", flag: true },
    { label: "조커로 마무리", key: "jokerFinishes", flag: true },
    { label: "한 번에 낸 최대 카드", key: "maxCardsInOnePlay", unit: "장" },
  ],
  "five-cucumbers": [
    { label: "먹은 오이", key: "cucumbersEaten", unit: "개" },
    { label: "마지막 트릭 생존", key: "finalTricksSurvived", den: "finalTricks" },
    { label: "15로 따낸 트릭", key: "topCardTricks", unit: "번" },
    { label: "마지막 트릭 1로 방어", key: "oneCardDefenses", unit: "번" },
    { label: "탈락", key: "eliminated", flag: true },
  ],
  "bluff-roulette": [
    { label: "“거짓말!” 적중", key: "liarCorrect", den: "liarCalls" },
    { label: "들킨 거짓말", key: "liesCaught", den: "liesTold" },
    { label: "방아쇠 생존", key: "survivedPulls", den: "triggerPulls" },
    { label: "방아쇠 없이 1위", key: "flawlessWins", flag: true },
    { label: "해골 발동", key: "skullTriggers", unit: "번" },
  ],
  coyote: [
    { label: "“코요테!” 적중", key: "coyoteCorrect", den: "coyoteCalls" },
    { label: "의심받고 버텨낸 선언", key: "bidsHeld", den: "bidsChallenged" },
    { label: "하트 무손실 1위", key: "flawlessWins", flag: true },
    { label: "이마에 특수 카드", key: "specialCardRounds", unit: "라운드" },
  ],
  "rat-a-tat-cat": [
    { label: "최종 점수 (낮을수록 좋음)", key: "minHandScore", unit: "점" },
    { label: "0점 퍼펙트 핸드", key: "zeroHands", flag: true },
    { label: "“랫어탯캣!” 선언", key: "ratCalls", flag: true },
    { label: "이득 본 Swap", key: "gainfulSwaps", den: "swaps" },
  ],
  century: [
    { label: "승점", key: "maxScore", unit: "점" },
    { label: "금화", key: "goldCoins", unit: "개" },
    { label: "은화", key: "silverCoins", unit: "개" },
    { label: "승점 카드", key: "pointCards", unit: "장" },
    { label: "갈색(시나몬) 확보", key: "brownGained", unit: "개" },
    { label: "승리까지 걸린 라운드", key: "minWinRounds", unit: "라운드" },
  ],
  "spot-difference": [
    { label: "찾은 틀린 곳", key: "spotsFound", unit: "곳" },
    { label: "오클릭", key: "missClicks", unit: "번" },
    { label: "오답 없는 퍼펙트", key: "perfectGames", flag: true },
    { label: "Lv.10 봇 상대 승리", key: "lv10BotWins", flag: true },
  ],
  "tavern-brawl": [
    { label: "황금 유닛", key: "triples", unit: "개" },
    { label: "전투 승리", key: "combatWins", unit: "번" },
    { label: "최고 여관 등급", key: "maxTier", unit: "등급" },
    { label: "여관 6등급", key: "tier6", flag: true },
  ],
  "god-life-planner": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "인생 목표 달성", key: "goalsMet", flag: true },
    { label: "만든 습관", key: "habitsFormed", unit: "개" },
    { label: "붕괴 없는 일주일", key: "flawlessWeeks", flag: true },
  ],
  chess: [
    { label: "체크메이트 승", key: "mateWins", flag: true },
    { label: "잡은 기물", key: "captures", unit: "개" },
    { label: "체크", key: "checks", unit: "번" },
    { label: "승진", key: "promotions", unit: "번" },
  ],
  "windup-pretend": [
    { label: "탈출", key: "escapes", unit: "번" },
    { label: "별사탕", key: "candies", unit: "개" },
    { label: "찾아냄", key: "catches", unit: "명" },
    { label: "바람잡이", key: "pranks", unit: "번" },
  ],
  "tagger-among-us": [
    { label: "탈출", key: "escapes", unit: "번" },
    { label: "봉인", key: "seals", unit: "곳" },
    { label: "땡!", key: "thaws", unit: "번" },
    { label: "술래로 얼림", key: "catches", unit: "번" },
  ],
  "mannequin-mall": [
    { label: "퓨즈 꽂음", key: "fusePlaced", unit: "개" },
    { label: "쓰러뜨림", key: "topples", unit: "번" },
    { label: "풀어 준 동료", key: "revives", unit: "번" },
    { label: "붙잡힘", key: "downs", unit: "번" },
  ],
  "possession-night": [
    { label: "태운 물건", key: "burned", unit: "개" },
    { label: "성수 명중", key: "waterHits", unit: "번" },
    { label: "퇴마해 준 동료", key: "revives", unit: "번" },
    { label: "빙의 (원귀)", key: "possessions", unit: "번" },
  ],
  "hushed-ward": [
    { label: "부적 붙임", key: "talPlaced", unit: "장" },
    { label: "뒤진 서랍", key: "searches", unit: "개" },
    { label: "일으킨 동료", key: "revives", unit: "번" },
    { label: "붙잡힘", key: "downs", unit: "번" },
  ],
  "rope-climbers": [
    { label: "완등", key: "summits", unit: "번" },
    { label: "선등", key: "leadM", unit: "m" },
    { label: "받아냄", key: "catches", unit: "번" },
    { label: "최고 높이", key: "maxAlt", unit: "m" },
  ],
  "beat-mayhem": [
    { label: "최대 콤보", key: "maxCombo", unit: "" },
    { label: "최고 정확도", key: "maxAcc", unit: "%" },
    { label: "퍼펙트", key: "perfects", unit: "개" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "billiards-party": [
    { label: "넣은 공", key: "pots", unit: "개" },
    { label: "연속 득점", key: "bestRun", unit: "타" },
    { label: "캐롬", key: "caroms", unit: "번" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "domino-chain": [
    { label: "울린 종", key: "bells", unit: "번" },
    { label: "가로챔", key: "steals", unit: "개" },
    { label: "최장 사슬", key: "maxChain", unit: "개" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "snowball-fort": [
    { label: "얼림", key: "freezes", unit: "명" },
    { label: "맞힘", key: "hits", unit: "번" },
    { label: "눈사람 명중", key: "snowmanHits", unit: "번" },
    { label: "세운 벽", key: "walls", unit: "개" },
  ],
  "parcel-panic": [
    { label: "실은 상자", key: "loads", unit: "개" },
    { label: "팀 점수", key: "teamScore", unit: "점" },
    { label: "별", key: "stars", unit: "개" },
    { label: "던져 넣기", key: "shots", unit: "번" },
  ],
  "pocha-panic": [
    { label: "서빙", key: "serves", unit: "그릇" },
    { label: "팀 매출", key: "teamScore", unit: "원" },
    { label: "별", key: "stars", unit: "개" },
    { label: "손질", key: "chops", unit: "번" },
  ],
  "toy-room-race": [
    { label: "레이스 1등", key: "raceWins", unit: "번" },
    { label: "추월", key: "passes", unit: "번" },
    { label: "드리프트 부스트", key: "driftBoosts", unit: "번" },
    { label: "맞힘", key: "hits", unit: "번" },
  ],
  "finders-keepers": [
    { label: "넣은 값", key: "depositValue", unit: "점" },
    { label: "가로채기", key: "snatches", unit: "번" },
    { label: "한 번 최고", key: "bestRun", unit: "점" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "crown-thief": [
    { label: "왕관 시간", key: "crownSec", unit: "초" },
    { label: "뺏기", key: "steals", unit: "번" },
    { label: "최장 집권", key: "bestReignSec", unit: "초" },
    { label: "떨어뜨림", key: "kos", unit: "명" },
  ],
  "bullet-parcel": [
    { label: "배송 완료", key: "delivered", unit: "건" },
    { label: "보낸 공격력", key: "starsSent", unit: "" },
    { label: "KO", key: "kos", unit: "명" },
    { label: "생존", key: "maxSurviveSec", unit: "초" },
  ],
  "lifeboat-rush": [
    { label: "생존 라운드", key: "survived", unit: "번" },
    { label: "막차", key: "lastIn", unit: "번" },
    { label: "밀어냄", key: "kickOuts", unit: "명" },
    { label: "한 판 최다", key: "maxSurvived", unit: "라운드" },
  ],
  "bomb-range": [
    { label: "해체", key: "defuses", unit: "개" },
    { label: "간발", key: "clutch", unit: "번" },
    { label: "최고 연속", key: "maxCombo", unit: "발" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "cloud-squadron": [
    { label: "격추", key: "kills", unit: "대" },
    { label: "동료 부활", key: "revives", unit: "번" },
    { label: "스침", key: "grazes", unit: "번" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "lightning-pair": [
    { label: "찾은 짝", key: "claims", unit: "번" },
    { label: "최고 연속", key: "maxStreak", unit: "번" },
    { label: "틀림", key: "wrong", unit: "번" },
  ],
  "trick-shot": [
    { label: "총점", key: "maxScore", unit: "점" },
    { label: "💀 헤드샷", key: "heads", unit: "번" },
    { label: "🛟 구출", key: "saves", unit: "명" },
  ],
  "color-recall": [
    { label: "총점", key: "maxScore", unit: "점" },
    { label: "💎 완벽", key: "perfects", unit: "번" },
    { label: "라운드 최고", key: "maxRound", unit: "점" },
  ],
  "everyone-choice": [
    { label: "점수", key: "maxScore", unit: "점" },
    { label: "이긴 라운드", key: "roundWins", unit: "번" },
    { label: "올인 성공", key: "allInWins", unit: "번" },
  ],
  "noon-draw": [
    { label: "최고 반응", key: "minRt", unit: "ms" },
    { label: "이긴 합", key: "boutWins", unit: "번" },
    { label: "부정 출발", key: "early", unit: "번" },
  ],
  "tug-race": [
    { label: "완벽", key: "perfect", unit: "번" },
    { label: "최대 콤보", key: "maxCombo", unit: "" },
    { label: "당긴 힘", key: "force", unit: "" },
  ],
  "pet-guard": [
    { label: "버틴 라운드", key: "survived", unit: "번" },
    { label: "남긴 예산", key: "coinsSaved", unit: "🪙" },
    { label: "변수 적중", key: "twistHits", unit: "번" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "camel-derby": [
    { label: "최종 코인", key: "maxCoins", unit: "코인" },
    { label: "구간 1등 적중", key: "legHits", unit: "장" },
    { label: "최종 베팅 적중", key: "finalHits", unit: "장" },
    { label: "타일 수입", key: "tileCoins", unit: "코인" },
  ],
  "split-clue-escape": [
    { label: "연 장치", key: "devices", unit: "개" },
    { label: "내가 연 장치", key: "solves", unit: "개" },
    { label: "별", key: "maxStars", unit: "개" },
  ],
  "fruit-bell": [
    { label: "맞은 종", key: "rings", unit: "번" },
    { label: "쓸어 온 카드", key: "cardsWon", unit: "장" },
    { label: "헛종", key: "wrongs", unit: "번" },
  ],
  omok: [
    { label: "둔 돌", key: "stones", unit: "개" },
    { label: "4 만들기", key: "fours", unit: "번" },
    { label: "4-3", key: "fourThrees", unit: "번" },
    { label: "5목 막기", key: "blocks", unit: "번" },
  ],
  "pyramid-stack": [
    { label: "올리기", key: "raises", unit: "번" },
    { label: "정사각형", key: "shapes", unit: "번" },
    { label: "되찾은 공", key: "recovered", unit: "개" },
    { label: "위층에 둔 공", key: "upper", unit: "개" },
  ],
  santorini: [
    { label: "오르기", key: "climbs", unit: "번" },
    { label: "건설", key: "builds", unit: "층" },
    { label: "돔", key: "domes", unit: "개" },
    { label: "막기", key: "blocks", unit: "번" },
  ],
  "yut-party": [
    { label: "골인시킨 말", key: "piecesHome", unit: "개" },
    { label: "잡기", key: "captures", unit: "개" },
    { label: "지름길", key: "shortcuts", unit: "번" },
    { label: "모", key: "mo", unit: "번" },
  ],
  "dokkaebi-cave": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "챙긴 보석", key: "banked", unit: "개" },
    { label: "유물", key: "relics", unit: "개" },
    { label: "무너짐", key: "busts", unit: "번" },
  ],
  "alley-map": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "이은 랜드마크", key: "maxLinked", unit: "곳" },
    { label: "배달 1등", key: "ordersFirst", unit: "번" },
    { label: "막다른 길", key: "deadEnds", unit: "개" },
  ],
  "herbal-brew": [
    { label: "최종 명성", key: "maxScore", unit: "점" },
    { label: "최고 약효", key: "maxPotency", unit: "" },
    { label: "처방전", key: "recipes", unit: "번" },
    { label: "넘침", key: "overs", unit: "번" },
  ],
  "firefly-garden": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "정원", key: "maxGarden", unit: "장" },
    { label: "거름", key: "maxCompost", unit: "장" },
    { label: "한 밤 최고", key: "maxNight", unit: "🌟" },
  ],
  "blindfold-band": [
    { label: "공연 점수", key: "maxScore", unit: "점" },
    { label: "연주", key: "plays", unit: "장" },
    { label: "단서", key: "cues", unit: "번" },
    { label: "삑사리", key: "misplays", unit: "번" },
  ],
  "jogakbo-workshop": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "꿰맨 칸", key: "sews", unit: "칸" },
    { label: "세로줄 완성", key: "colsDone", unit: "줄" },
    { label: "바닥 감점", key: "floorPenalty", unit: "점" },
  ],
  "alchemy-workshop": [
    { label: "최종 별", key: "maxScore", unit: "개" },
    { label: "완성한 주문", key: "brews", unit: "개" },
    { label: "공명", key: "resonance", unit: "번" },
    { label: "녹인 카드", key: "melted", unit: "장" },
  ],
  "midnight-trick": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "정확히 맞힘", key: "exact", unit: "번" },
    { label: "가져간 트릭", key: "tricks", unit: "개" },
    { label: "으뜸패로 끊기", key: "trumpCuts", unit: "번" },
  ],
  "lunchbox-shop": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "오방색 세트", key: "sets", unit: "벌" },
    { label: "주문 성공", key: "ordersDone", unit: "장" },
    { label: "라운드 최고", key: "maxRound", unit: "점" },
  ],
  "dice-city": [
    { label: "최종 점수", key: "maxScore", unit: "점" },
    { label: "건물 점수", key: "maxCity", unit: "점" },
    { label: "공공 목표", key: "goals", unit: "개" },
    { label: "최대 공원", key: "maxPark", unit: "칸" },
  ],
  "three-day-resolve": [
    { label: "성공한 시즌", key: "successes", unit: "번" },
    { label: "무너진 시즌", key: "fails", unit: "번" },
    { label: "고비 넘김", key: "crisisSurvived", unit: "번" },
    { label: "최종 점수", key: "maxScore", unit: "점" },
  ],
  "magic-shop": [
    { label: "채운 의뢰", key: "orders", unit: "번" },
    { label: "산 카드", key: "bought", unit: "장" },
    { label: "폐기", key: "trashed", unit: "장" },
    { label: "최고 명성", key: "maxScore", unit: "점" },
  ],
  "crumble-climb": [
    { label: "등정", key: "finishes", unit: "번" },
    { label: "라운드 1등", key: "roundWins", unit: "번" },
    { label: "가장 높이", key: "maxHeight", unit: "m" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "one-card": [
    { label: "우승", key: "gamesWon", unit: "번" },
    { label: "공격", key: "attacks", unit: "번" },
    { label: "받아치기", key: "counters", unit: "번" },
    { label: "잡기", key: "catches", unit: "번" },
  ],
  "dream-sketchbook": [
    { label: "1등", key: "gamesWon", unit: "번" },
    { label: "찾은 횟수", key: "finds", unit: "번" },
    { label: "받은 표", key: "decoyVotes", unit: "표" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "zodiac-clap": [
    { label: "우승", key: "gamesWon", unit: "번" },
    { label: "짝짝짝", key: "trios", unit: "번" },
    { label: "올해의 띠", key: "luckyTrios", unit: "번" },
    { label: "꽝", key: "fails", unit: "번" },
  ],
  "moonless-village": [
    { label: "승리", key: "gamesWon", unit: "번" },
    { label: "악에게 찬성", key: "goodVotes", unit: "번" },
    { label: "증언", key: "claims", unit: "번" },
    { label: "악령 처치", key: "kills", unit: "명" },
  ],
  "seal-breakers": [
    { label: "해제 성공", key: "gamesWon", unit: "번" },
    { label: "공명", key: "pairs", unit: "번" },
    { label: "단독 해제", key: "solos", unit: "번" },
    { label: "최고 연속", key: "maxStreak", unit: "번" },
  ],
  "tiger-pass": [
    { label: "승리", key: "gamesWon", unit: "판" },
    { label: "1등 탈출", key: "firstOut", unit: "번" },
    { label: "장담 성공", key: "smallWins", unit: "번" },
    { label: "산사태", key: "bombs", unit: "번" },
  ],
  "veil-of-ignorance": [
    { label: "1등", key: "gamesWon", unit: "번" },
    { label: "신념 점수", key: "creedPoints", unit: "점" },
    { label: "양심 투표", key: "conscience", unit: "번" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "mind-frequency": [
    { label: "1등", key: "gamesWon", unit: "번" },
    { label: "완벽 수신", key: "perfects", unit: "번" },
    { label: "전원 수신", key: "allTuned", unit: "번" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "robo-vacuum": [
    { label: "비운 먼지", key: "bankedDust", unit: "개" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
    { label: "밀치기", key: "pushes", unit: "번" },
    { label: "추락", key: "falls", unit: "번" },
  ],
  "shadow-sculptor": [
    { label: "찾은 그림자", key: "solved", unit: "개" },
    { label: "⚡ 시간 안에", key: "quicks", unit: "번" },
    { label: "가장 먼저", key: "firsts", unit: "번" },
    { label: "최고 별", key: "maxStars", unit: "개" },
  ],
  "rope-untangle": [
    { label: "푼 판", key: "solved", unit: "판" },
    { label: "기준 수 이하", key: "cleanSolves", unit: "판" },
    { label: "가장 먼저", key: "firsts", unit: "번" },
    { label: "최고 별", key: "maxStars", unit: "개" },
  ],
  "horror-elevator": [
    { label: "막은 괴물", key: "stopped", unit: "명" },
    { label: "태운 사람", key: "saved", unit: "명" },
    { label: "태운 괴물", key: "eaten", unit: "명" },
    { label: "완벽한 밤", key: "perfectNights", unit: "번" },
  ],
  "torch-expedition": [
    { label: "준 피해", key: "damage", unit: "" },
    { label: "최고 한 방", key: "maxHit", unit: "" },
    { label: "회복", key: "healed", unit: "" },
    { label: "처치", key: "kills", unit: "마리" },
  ],
  "hanpan-fight": [
    { label: "최고 연승 도전", key: "maxClimb", unit: "연승" },
    { label: "이긴 시합", key: "fightWins", unit: "번" },
    { label: "최대 이어 치기", key: "maxCombo", unit: "대" },
    { label: "메치기", key: "throws", unit: "번" },
  ],
  "floor-arcade": [
    { label: "합계", key: "score", unit: "점" },
    { label: "1등 한 라운드", key: "firsts", unit: "번" },
    { label: "밀어서 퐁당", key: "drops", unit: "명" },
    { label: "안 떨어진 라운드", key: "clean", unit: "번" },
  ],
  "ding-dong-dash": [
    { label: "점수", key: "score", unit: "점" },
    { label: "도망 성공", key: "escapes", unit: "번" },
    { label: "잡은 사람", key: "catches", unit: "명" },
    { label: "최고 배짱", key: "maxNerve", unit: "점" },
  ],
  "paint-fight": [
    { label: "칠한 넓이", key: "area", unit: "㎡" },
    { label: "흠뻑 적심", key: "kos", unit: "번" },
    { label: "미끄러진 거리", key: "slid", unit: "m" },
    { label: "우리 팀 최고", key: "maxTeamPct", unit: "%" },
  ],
  "slope-sled": [
    { label: "달린 거리", key: "meters", unit: "m" },
    { label: "공중 회전", key: "tricks", unit: "바퀴" },
    { label: "밀쳐서 넘어뜨림", key: "kos", unit: "번" },
    { label: "최고 속도", key: "maxKmh", unit: "km/h" },
  ],
  "night-fishing": [
    { label: "낚은 고기", key: "fish", unit: "마리" },
    { label: "가장 긴 고기", key: "maxCm", unit: "cm" },
    { label: "정확한 챔질", key: "perfects", unit: "번" },
    { label: "월척 붕어", key: "wolcheok", unit: "마리" },
  ],
  "claw-catch": [
    { label: "뽑은 인형", key: "plushes", unit: "개" },
    { label: "금색 꽉 잡기", key: "perfects", unit: "번" },
    { label: "출구 앞에서 놓침", key: "nearMiss", unit: "번" },
    { label: "예측 적중", key: "guessRight", unit: "번" },
  ],
  "muk-escape": [
    { label: "매운맛 최고", key: "maxPctSpicy", unit: "%" },
    { label: "끝없는 도마", key: "maxEndlessSec", unit: "초" },
    { label: "완주", key: "arrived", unit: "번" },
    { label: "아슬아슬", key: "close", unit: "번" },
  ],
  "ball-storm": [
    { label: "최장 버티기", key: "maxSurviveSec", unit: "초" },
    { label: "아슬아슬", key: "close", unit: "번" },
    { label: "되받아쳐 맞힘", key: "kos", unit: "명" },
    { label: "라운드 1등", key: "roundWins", unit: "번" },
  ],
  "pin-panic": [
    { label: "최장 버티기", key: "maxSurviveSec", unit: "초" },
    { label: "아슬아슬", key: "close", unit: "번" },
    { label: "점프로 넘기", key: "hurdles", unit: "번" },
    { label: "라운드 1등", key: "roundWins", unit: "번" },
  ],
  "thin-ice-party": [
    { label: "KO", key: "kos", unit: "번" },
    { label: "라운드 1등", key: "roundWins", unit: "번" },
    { label: "최장 버티기", key: "maxSurviveSec", unit: "초" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  curling: [
    { label: "🎯 버튼", key: "buttons", unit: "번" },
    { label: "테이크아웃", key: "takeouts", unit: "개" },
    { label: "엔드 최고 득점", key: "maxEnd", unit: "점" },
    { label: "스틸", key: "steals", unit: "번" },
  ],
  alkkagi: [
    { label: "떨어뜨린 알", key: "knocked", unit: "개" },
    { label: "잃은 알", key: "lost", unit: "개" },
    { label: "한 번에 최다", key: "bestShot", unit: "개" },
    { label: "판 1등", key: "roundWins", unit: "번" },
  ],
  "bowling-mayhem": [
    { label: "점수", key: "maxScore", unit: "점" },
    { label: "스트라이크", key: "strikes", unit: "개" },
    { label: "스페어", key: "spares", unit: "개" },
    { label: "최장 연속 스트라이크", key: "maxStreak", unit: "연속" },
  ],
  "bumper-arena": [
    { label: "KO", key: "kos", unit: "번" },
    { label: "라운드 승", key: "roundWins", unit: "번" },
    { label: "떨어짐", key: "falls", unit: "번" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "cargo-stack": [
    { label: "실은 컨테이너", key: "placed", unit: "개" },
    { label: "최고 층", key: "maxTier", unit: "층" },
    { label: "바다에 잃음", key: "lost", unit: "개" },
    { label: "최고 점수", key: "maxScore", unit: "점" },
  ],
  "island-pioneers": [
    { label: "완성한 지역", key: "regionsCompleted", unit: "개" },
    { label: "개척 의뢰", key: "questsDone", unit: "개" },
    { label: "자원", key: "resourcesTotal", unit: "개" },
    { label: "최종 점수", key: "maxScore", unit: "점" },
  ],
  "hundred-tales": [
    { label: "들려준 괴담", key: "told", unit: "개" },
    { label: "한 번에 최고", key: "maxStory", unit: "점" },
    { label: "씌임", key: "busts", unit: "번" },
    { label: "최종 점수", key: "maxScore", unit: "점" },
  ],
  "hush-night": [
    { label: "가져간 열쇠", key: "banked", unit: "개" },
    { label: "잡힘", key: "caught", unit: "번" },
    { label: "괴물을 끈 돌", key: "lured", unit: "번" },
    { label: "한 판 최고", key: "maxScore", unit: "개" },
  ],
  "strange-corridor": [
    { label: "정답", key: "correct", unit: "개" },
    { label: "찾은 이상", key: "found", unit: "개" },
    { label: "최고 연속", key: "maxStreak", unit: "연속" },
    { label: "최종 점수", key: "maxScore", unit: "점" },
  ],
  "mini-golf": [
    { label: "홀인원", key: "holeInOnes", unit: "번" },
    { label: "버디", key: "birdies", unit: "번" },
    { label: "파", key: "pars", unit: "번" },
    { label: "언더파", key: "maxUnderPar", unit: "타" },
  ],
  "wobble-tower": [
    { label: "빼기 성공", key: "pulls", unit: "번" },
    { label: "🏅 마지막 건축가", key: "lastBuilder", unit: "번" },
    { label: "완벽한 빼기", key: "perfectPulls", unit: "번" },
    { label: "무너뜨리지 않음", key: "cleanGames", flag: true },
  ],
  qplay: [
    { label: "미니 게임 1등", key: "miniWins", unit: "번" },
    { label: "점수", key: "score", unit: "점" },
    { label: "정답", key: "correct", unit: "개" },
    { label: "미사일 격추", key: "missileKills", unit: "명" },
  ],
  "word-tower": [
    { label: "라운드 1등", key: "roundWins", unit: "번" },
    { label: "최고 층수", key: "maxHeight", unit: "층" },
    { label: "최고 연승", key: "bestStreak", unit: "연승" },
    { label: "쌓은 단어", key: "words", unit: "개" },
  ],
  "life-skit": [
    { label: "한 판 최고", key: "maxScore", unit: "점" },
    { label: "명장면 엔딩", key: "bestEndings", unit: "번" },
    { label: "받은 박수", key: "claps", unit: "번" },
    { label: "나비효과", key: "echoes", unit: "번" },
  ],
  "cheat-exam": [
    { label: "감독관으로 적발", key: "catches", unit: "명" },
    { label: "안 걸린 커닝 교시", key: "escapes", unit: "번" },
    { label: "적발당함", key: "caught", unit: "번" },
    { label: "최종 점수", key: "maxScore", unit: "점" },
  ],
  "anchor-drop": [
    { label: "🎯 좁게 적중", key: "narrowHits", unit: "번" },
    { label: "미션 추리 성공", key: "guessOk", unit: "번" },
    { label: "앵커로 데려간 사람", key: "anchorSucc", unit: "명" },
    { label: "최종 점수", key: "maxScore", unit: "점" },
  ],
  "one-letter-off": [
    { label: "정답", key: "solves", unit: "번" },
    { label: "짚기 성공", key: "probeHits", unit: "번" },
    { label: "틀린 외침", key: "wrongGuesses", unit: "번" },
    { label: "최종 점수", key: "maxScore", unit: "점" },
  ],
  "diamond-duel": [
    { label: "안타", key: "hits", unit: "개" },
    { label: "홈런", key: "hr", unit: "개" },
    { label: "탈삼진", key: "kPitched", unit: "개" },
    { label: "팀 득점", key: "maxRuns", unit: "점" },
  ],
  "cctv-alibi": [
    { label: "범인 검거", key: "catches", unit: "번" },
    { label: "범인으로 도주", key: "escapes", unit: "번" },
    { label: "범인 적중 표", key: "correctVotes", unit: "번" },
    { label: "센서 적중", key: "hits", unit: "번" },
  ],
  "fog-manor": [
    { label: "사건 해결", key: "solves", unit: "번" },
    { label: "대질 심문", key: "asks", unit: "번" },
    { label: "현장 수색", key: "searches", unit: "번" },
    { label: "찾은 단서", key: "clues", unit: "장" },
  ],
  "liar-game": [
    { label: "라이어로 지목 피함", key: "liarEscapes", unit: "번" },
    { label: "들킨 뒤 정답 역전", key: "liarGuesses", unit: "번" },
    { label: "라이어 투표 적중", key: "correctVotes", unit: "번" },
    { label: "한 판 최고 점수", key: "maxScore", unit: "점" },
  ],
  "doodle-phone": [
    { label: "그린 그림", key: "drawings", unit: "장" },
    { label: "원래 문장 정확히 맞힘", key: "exactGuesses", unit: "번" },
    { label: "받은 반응", key: "reactionsReceived", unit: "개" },
    { label: "받은 투표", key: "votesReceived", unit: "표" },
  ],
};

/**
 * Formatted rows for one match, skipping anything that didn't happen. A
 * `min*` key (lower-is-better score) is shown even at 0 — a 0 there is the
 * best possible result, not "nothing happened".
 */
export function matchSummaryLines(gameId: string, d: StatDetails | undefined): { label: string; value: string }[] {
  const rows = MATCH_SUMMARY_ROWS[gameId];
  if (!rows || !d) return [];
  const out: { label: string; value: string }[] = [];
  for (const r of rows) {
    const v = d[r.key];
    if (r.den) {
      const total = d[r.den] ?? 0;
      if (total > 0) out.push({ label: r.label, value: `${n(v)}/${n(total)}` });
      continue;
    }
    const shown = v !== undefined && (v > 0 || r.key.startsWith("min"));
    if (!shown) continue;
    out.push({ label: r.label, value: r.flag ? "✔" : r.money ? `$${n(v)}` : `${n(v)}${r.unit ?? ""}` });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Detail-stat leaderboards (public_metric_leaderboard RPC).
// ---------------------------------------------------------------------------

export interface RankMetric {
  id: string;
  label: string;
  num: string;
  /** Ratio denominator: another details key, or "played" for a per-game average. */
  den?: string;
  /** Lower is better (min* keys, averages in low-score games). */
  asc?: boolean;
  /** Minimum denominator to qualify for a ratio/average board. */
  minDen?: number;
  /** Subtracted details key: value = num − sub (e.g. 랭크 점수 rpGain − rpLoss). Needs the p_sub SQL. */
  sub?: string;
  format: "count" | "percent" | "avg" | "money" | "rp";
  unit?: string;
}

export const STAT_RANK_METRICS: Record<string, RankMetric[]> = {
  "peddler-road": [
    { id: "pdr-best", label: "🎒 최고 명성", num: "maxScore", format: "count", unit: "⭐" },
    { id: "pdr-turn", label: "💰 한 차례 최고", num: "maxTurnFame", format: "count", unit: "⭐" },
  ],
  "cipher-words": [
    { id: "cw-correct", label: "🔎 맞힌 요원", num: "correct", format: "count", unit: "번" },
    { id: "cw-clue", label: "🎯 한 힌트 최고", num: "maxClueHit", format: "count", unit: "명" },
  ],
  "hanyang-walls": [
    { id: "hyw-best", label: "🏯 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "hyw-wall", label: "🧱 최대 마을", num: "maxWall", format: "count", unit: "칸" },
  ],
  "great-legacy": [
    { id: "gl-max", label: "최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "gl-bid", label: "최고가 낙찰", num: "maxWinningBid", format: "count", unit: "코인" },
    { id: "gl-syn", label: "컬렉션 완성", num: "synergies", format: "count", unit: "개" },
  ],
  "for-sale": [
    { id: "fs-max", label: "최고 자산", num: "maxTotal", format: "money" },
    { id: "fs-avg", label: "평균 자산", num: "totalMoney", den: "played", minDen: 10, format: "money" },
    { id: "fs-30", label: "30번 보유 승리", num: "won30", format: "count", unit: "번" },
  ],
  perudo: [
    { id: "pe-dudo", label: "페루도! 적중률", num: "dudoCorrect", den: "dudoCalls", minDen: 10, format: "percent" },
    { id: "pe-calza", label: "맞아! 적중률", num: "calzaCorrect", den: "calzaCalls", minDen: 5, format: "percent" },
    { id: "pe-one", label: "1개 역전승", num: "oneDieComebacks", format: "count", unit: "번" },
  ],
  dalmuti: [
    { id: "da-peon", label: "농노 역전승", num: "winAsPeon", format: "count", unit: "번" },
    { id: "da-rev", label: "혁명", num: "revolutions", format: "count", unit: "번" },
    { id: "da-joker", label: "조커 마무리", num: "jokerFinishes", format: "count", unit: "번" },
  ],
  "five-cucumbers": [
    { id: "fc-surv", label: "마지막 트릭 생존율", num: "finalTricksSurvived", den: "finalTricks", minDen: 10, format: "percent" },
    { id: "fc-avg", label: "판당 오이 (적을수록)", num: "cucumbersEaten", den: "played", asc: true, minDen: 10, format: "avg", unit: "개" },
    { id: "fc-15", label: "15로 딴 트릭", num: "topCardTricks", format: "count", unit: "번" },
  ],
  "bluff-roulette": [
    { id: "br-call", label: "거짓말! 적중률", num: "liarCorrect", den: "liarCalls", minDen: 10, format: "percent" },
    { id: "br-pull", label: "방아쇠 생존", num: "survivedPulls", format: "count", unit: "번" },
    { id: "br-clean", label: "방아쇠 없이 1위", num: "flawlessWins", format: "count", unit: "번" },
  ],
  coyote: [
    { id: "co-call", label: "코요테! 적중률", num: "coyoteCorrect", den: "coyoteCalls", minDen: 10, format: "percent" },
    { id: "co-held", label: "선언 버팀률", num: "bidsHeld", den: "bidsChallenged", minDen: 10, format: "percent" },
    { id: "co-flaw", label: "무손실 승리", num: "flawlessWins", format: "count", unit: "번" },
  ],
  "rat-a-tat-cat": [
    { id: "rc-min", label: "최저 점수", num: "minHandScore", asc: true, format: "count", unit: "점" },
    { id: "rc-avg", label: "평균 점수 (낮을수록)", num: "totalHandScore", den: "played", asc: true, minDen: 10, format: "avg", unit: "점" },
    { id: "rc-zero", label: "0점 핸드", num: "zeroHands", format: "count", unit: "번" },
  ],
  century: [
    { id: "ce-max", label: "최고 승점", num: "maxScore", format: "count", unit: "점" },
    { id: "ce-fast", label: "최단 승리", num: "minWinRounds", asc: true, format: "count", unit: "라운드" },
    { id: "ce-brown", label: "갈색 확보", num: "brownGained", format: "count", unit: "개" },
  ],
  "spot-difference": [
    { id: "sd-found", label: "찾은 곳", num: "spotsFound", format: "count", unit: "곳" },
    { id: "sd-perfect", label: "퍼펙트 판", num: "perfectGames", format: "count", unit: "판" },
    { id: "sd-lv10", label: "Lv.10 봇 격파", num: "lv10BotWins", format: "count", unit: "번" },
  ],
  "merge-defense": [
    { id: "md-wave", label: "최고 웨이브", num: "maxWave", format: "count", unit: "웨이브" },
    { id: "md-s-hard", label: "생존전 어려움 최고", num: "maxWaveSurvivalHard", format: "count", unit: "웨이브" },
    { id: "md-s-normal", label: "생존전 보통 최고", num: "maxWaveSurvivalNormal", format: "count", unit: "웨이브" },
    { id: "md-v-hard", label: "유닛 대결 어려움 최고", num: "maxWaveVersusHard", format: "count", unit: "웨이브" },
    { id: "md-kills", label: "누적 처치", num: "kills", format: "count", unit: "마리" },
    { id: "md-rage", label: "광폭 보스 처치", num: "rageKills", format: "count", unit: "회" },
    { id: "md-combo", label: "최고 치명타 콤보", num: "maxCritCombo", format: "count", unit: "콤보" },
    { id: "md-bonus", label: "콤보 보너스 달성률", num: "comboBonusWaves", den: "lateWaves", minDen: 30, format: "percent" },
  ],
  telepathy: [
    { id: "tp-2p", label: "2인 최고 점수", num: "maxScore2p", format: "count", unit: "점" },
    { id: "tp-3p", label: "3인 최고 점수", num: "maxScore3p", format: "count", unit: "점" },
    { id: "tp-4p", label: "4인 최고 점수", num: "maxScore4p", format: "count", unit: "점" },
    { id: "tp-5p", label: "5인 최고 점수", num: "maxScore5p", format: "count", unit: "점" },
    { id: "tp-6p", label: "6인 최고 점수", num: "maxScore6p", format: "count", unit: "점" },
    { id: "tp-perfect", label: "무실수 레벨", num: "perfectLevels", format: "count", unit: "개" },
  ],
  "tavern-brawl": [
    { id: "tb-rp", label: "🏆 랭크 점수", num: RP_GAIN_KEY, sub: RP_LOSS_KEY, format: "rp" },
    { id: "tb-wins", label: "1위 횟수", num: "firstPlaces", format: "count", unit: "번" },
    { id: "tb-top4", label: "4위 안 비율", num: "topFour", den: "played", minDen: 10, format: "percent" },
    { id: "tb-golden", label: "황금 유닛", num: "triples", format: "count", unit: "개" },
  ],
  "god-life-planner": [
    { id: "glp-score", label: "한 판 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "glp-goals", label: "인생 목표 달성", num: "goalsMet", format: "count", unit: "번" },
    { id: "glp-habits", label: "만든 습관", num: "habitsFormed", format: "count", unit: "개" },
  ],
  chess: [
    { id: "chs-mates", label: "체크메이트 승", num: "mateWins", format: "count", unit: "번" },
    { id: "chs-captures", label: "잡은 기물", num: "captures", format: "count", unit: "개" },
    { id: "chs-quick", label: "번개 메이트", num: "quickMates", format: "count", unit: "번" },
  ],
  "windup-pretend": [
    { id: "wp-escapes", label: "🚪 탈출", num: "escapes", format: "count", unit: "번" },
    { id: "wp-catches", label: "🗝️ 찾아냄", num: "catches", format: "count", unit: "명" },
    { id: "wp-candies", label: "🍬 별사탕", num: "candies", format: "count", unit: "개" },
  ],
  "tagger-among-us": [
    { id: "tau-escapes", label: "🚪 탈출", num: "escapes", format: "count", unit: "번" },
    { id: "tau-tagger", label: "👹 술래 승", num: "taggerWins", format: "count", unit: "번" },
    { id: "tau-thaws", label: "🫱 땡!", num: "thaws", format: "count", unit: "번" },
  ],
  "mannequin-mall": [
    { id: "mm-escapes", label: "🚪 탈출", num: "escapes", format: "count", unit: "번" },
    { id: "mm-topples", label: "🔦 쓰러뜨림", num: "topples", format: "count", unit: "번" },
  ],
  "possession-night": [
    { id: "pn-wins", label: "🏆 승리", num: "wins", format: "count", unit: "번" },
    { id: "pn-possess", label: "👻 빙의", num: "possessions", format: "count", unit: "번" },
  ],
  "hushed-ward": [
    { id: "hw-escapes", label: "🚪 탈출", num: "escapes", format: "count", unit: "번" },
    { id: "hw-revives", label: "✚ 일으킨 동료", num: "revives", format: "count", unit: "번" },
  ],
  "rope-climbers": [
    { id: "rc-summits", label: "🚩 완등", num: "summits", format: "count", unit: "번" },
    { id: "rc-catches", label: "🪢 받아냄", num: "catches", format: "count", unit: "번" },
  ],
  "beat-mayhem": [
    { id: "bm-perfects", label: "✨ 퍼펙트", num: "perfects", format: "count", unit: "개" },
    { id: "bm-wins", label: "🏆 곡 1등", num: "roundWins", format: "count", unit: "번" },
  ],
  "billiards-party": [
    { id: "bp-pots", label: "🎱 넣은 공", num: "pots", format: "count", unit: "개" },
    { id: "bp-caroms", label: "🎯 캐롬", num: "caroms", format: "count", unit: "번" },
  ],
  "domino-chain": [
    { id: "dc-bells", label: "🔔 울린 종", num: "bells", format: "count", unit: "번" },
    { id: "dc-steals", label: "🦝 가로챔", num: "steals", format: "count", unit: "개" },
  ],
  "snowball-fort": [
    { id: "sf-freezes", label: "❄️ 얼림", num: "freezes", format: "count", unit: "명" },
    { id: "sf-wins", label: "🏆 팀 승리", num: "matchWins", format: "count", unit: "번" },
  ],
  "parcel-panic": [
    { id: "pp-loads", label: "📦 실은 상자", num: "loads", format: "count", unit: "개" },
    { id: "pp-shots", label: "🎯 던져 넣기", num: "shots", format: "count", unit: "번" },
  ],
  "pocha-panic": [
    { id: "pc-serves", label: "🍽️ 서빙", num: "serves", format: "count", unit: "그릇" },
    { id: "pc-chops", label: "🔪 손질", num: "chops", format: "count", unit: "번" },
  ],
  "toy-room-race": [
    { id: "trr-wins", label: "🏁 레이스 1등", num: "raceWins", format: "count", unit: "번" },
    { id: "trr-passes", label: "⬆️ 추월", num: "passes", format: "count", unit: "번" },
  ],
  "finders-keepers": [
    { id: "fk-score", label: "🧺 넣은 값", num: "depositValue", format: "count", unit: "점" },
    { id: "fk-snatch", label: "✂️ 가로채기", num: "snatches", format: "count", unit: "번" },
  ],
  "crown-thief": [
    { id: "ct-steals", label: "🦹 왕관 뺏기", num: "steals", format: "count", unit: "번" },
    { id: "ct-crown", label: "👑 왕관 시간", num: "crownSec", format: "count", unit: "초" },
  ],
  "bullet-parcel": [
    { id: "bp-delivered", label: "📷 배송 완료", num: "delivered", format: "count", unit: "건" },
    { id: "bp-sent", label: "📦 보낸 공격력", num: "starsSent", format: "count", unit: "" },
    { id: "bp-kos", label: "💥 KO", num: "kos", format: "count", unit: "명" },
  ],
  "lifeboat-rush": [
    { id: "lr-survived", label: "🛟 살아남은 라운드", num: "survived", format: "count", unit: "번" },
    { id: "lr-lastin", label: "🚌 막차", num: "lastIn", format: "count", unit: "번" },
  ],
  "bomb-range": [
    { id: "br-clears", label: "🏁 작전 성공", num: "clears", format: "count", unit: "번" },
    { id: "br-defuses", label: "🧯 해체", num: "defuses", format: "count", unit: "개" },
  ],
  "cloud-squadron": [
    { id: "cs-clears", label: "🏁 원정 성공", num: "clears", format: "count", unit: "번" },
    { id: "cs-kills", label: "💥 격추", num: "kills", format: "count", unit: "대" },
  ],
  "lightning-pair": [
    { id: "lp-min", label: "⚡ 가장 빠른 짝", num: "minRt", asc: true, format: "count", unit: "ms" },
    { id: "lp-claims", label: "🃏 찾은 짝", num: "claims", format: "count", unit: "번" },
  ],
  "trick-shot": [
    { id: "ts-best", label: "🔫 한 판 최고", num: "maxScore", format: "count", unit: "점" },
    { id: "ts-heads", label: "💀 헤드샷", num: "heads", format: "count", unit: "번" },
  ],
  "color-recall": [
    { id: "cr-best", label: "🎨 한 판 최고", num: "maxScore", format: "count", unit: "점" },
    { id: "cr-perfect", label: "💎 97점 이상", num: "perfects", format: "count", unit: "번" },
  ],
  "everyone-choice": [
    { id: "ec-best", label: "🗳️ 한 판 최고", num: "maxScore", format: "count", unit: "점" },
    { id: "ec-rounds", label: "👥 이긴 라운드", num: "roundWins", format: "count", unit: "번" },
  ],
  "noon-draw": [
    { id: "nd-min", label: "⚡ 최고 반응", num: "minRt", asc: true, format: "count", unit: "ms" },
    { id: "nd-wins", label: "🗡️ 이긴 합", num: "boutWins", format: "count", unit: "번" },
  ],
  "tug-race": [
    { id: "tr-perfect", label: "🎯 완벽", num: "perfect", format: "count", unit: "번" },
    { id: "tr-combo", label: "🔥 최대 콤보", num: "maxCombo", format: "count", unit: "" },
  ],
  "pet-guard": [
    { id: "pg-safe", label: "🛡️ 버틴 라운드", num: "survived", format: "count", unit: "번" },
    { id: "pg-best", label: "🐶 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "split-clue-escape": [
    { id: "sce-escapes", label: "🗝️ 탈출", num: "escapes", format: "count", unit: "번" },
    { id: "sce-solves", label: "🔧 연 장치", num: "solves", format: "count", unit: "개" },
  ],
  "fruit-bell": [
    { id: "fb-min", label: "⚡ 가장 빠른 종", num: "minRt", asc: true, format: "count", unit: "ms" },
    { id: "fb-rings", label: "🔔 맞은 종", num: "rings", format: "count", unit: "번" },
  ],
  omok: [
    { id: "om-wins", label: "⚫ 우승", num: "gamesWon", format: "count", unit: "번" },
    { id: "om-white", label: "⚪ 백으로 이긴 판", num: "whiteWins", format: "count", unit: "번" },
  ],
  "pyramid-stack": [
    { id: "pys-wins", label: "🔺 우승", num: "gamesWon", format: "count", unit: "번" },
    { id: "pys-top", label: "👑 꼭대기 승", num: "topWins", format: "count", unit: "번" },
  ],
  santorini: [
    { id: "st-wins", label: "🏛️ 우승", num: "gamesWon", format: "count", unit: "번" },
    { id: "st-towers", label: "🔵 완성한 탑", num: "towers", format: "count", unit: "개" },
  ],
  "yut-party": [
    { id: "yp-wins", label: "🥢 우승", num: "gamesWon", format: "count", unit: "번" },
    { id: "yp-captures", label: "💥 잡기", num: "captures", format: "count", unit: "개" },
  ],
  "dokkaebi-cave": [
    { id: "dkc-best", label: "👹 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "dkc-relics", label: "🏺 유물", num: "relics", format: "count", unit: "개" },
  ],
  "alley-map": [
    { id: "alm-best", label: "🗺️ 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "alm-first", label: "🛵 배달 1등", num: "ordersFirst", format: "count", unit: "번" },
  ],
  "herbal-brew": [
    { id: "hbw-best", label: "🫖 최고 명성", num: "maxScore", format: "count", unit: "점" },
    { id: "hbw-potency", label: "💪 하루 최고 약효", num: "maxPotency", format: "count", unit: "" },
  ],
  "firefly-garden": [
    { id: "ffg-best", label: "🪲 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "ffg-garden", label: "🌳 최대 정원", num: "maxGarden", format: "count", unit: "장" },
  ],
  "blindfold-band": [
    { id: "bfb-best", label: "🎼 최고 공연 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "bfb-sure", label: "🎯 확정 연주", num: "surePlays", format: "count", unit: "장" },
  ],
  "jogakbo-workshop": [
    { id: "jgb-best", label: "🧵 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "jgb-sews", label: "✂️ 꿰맨 칸", num: "sews", format: "count", unit: "칸" },
  ],
  "alchemy-workshop": [
    { id: "alw-best", label: "⚗️ 최고 별", num: "maxScore", format: "count", unit: "개" },
    { id: "alw-brews", label: "🧪 완성한 주문", num: "brews", format: "count", unit: "개" },
  ],
  "midnight-trick": [
    { id: "mtk-best", label: "🌙 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "mtk-exact", label: "🎯 정확히 맞힘", num: "exact", format: "count", unit: "번" },
  ],
  "lunchbox-shop": [
    { id: "lbs-best", label: "🍱 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "lbs-sets", label: "🌈 오방색 세트", num: "sets", format: "count", unit: "벌" },
  ],
  "dice-city": [
    { id: "dc-best", label: "🏙️ 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "dc-goals", label: "🎯 공공 목표", num: "goals", format: "count", unit: "개" },
  ],
  "three-day-resolve": [
    { id: "tdr-success", label: "✅ 성공한 결심", num: "successes", format: "count", unit: "번" },
    { id: "tdr-best", label: "🔥 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "magic-shop": [
    { id: "ms-orders", label: "📜 채운 의뢰", num: "orders", format: "count", unit: "번" },
    { id: "ms-best", label: "🧙 최고 명성", num: "maxScore", format: "count", unit: "점" },
  ],
  "crumble-climb": [
    { id: "cc-finishes", label: "👑 등정", num: "finishes", format: "count", unit: "번" },
    { id: "cc-wins", label: "🥇 라운드 1등", num: "roundWins", format: "count", unit: "번" },
  ],
  "one-card": [
    { id: "oc-wins", label: "🃏 우승", num: "gamesWon", format: "count", unit: "번" },
    { id: "oc-counters", label: "⚔️ 받아치기", num: "counters", format: "count", unit: "번" },
  ],
  "dream-sketchbook": [
    { id: "ds-finds", label: "🔎 찾은 횟수", num: "finds", format: "count", unit: "번" },
    { id: "ds-best", label: "🎴 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "zodiac-clap": [
    { id: "zc-wins", label: "🏆 우승", num: "gamesWon", format: "count", unit: "번" },
    { id: "zc-trios", label: "👏 짝짝짝", num: "trios", format: "count", unit: "번" },
  ],
  "moonless-village": [
    { id: "mv-wins", label: "🌑 승리", num: "gamesWon", format: "count", unit: "번" },
    { id: "mv-sharp", label: "✋ 악에게 찬성", num: "goodVotes", format: "count", unit: "번" },
  ],
  "seal-breakers": [
    { id: "sb-clears", label: "🔓 봉인 해제", num: "gamesWon", format: "count", unit: "번" },
    { id: "sb-pairs", label: "✨ 공명", num: "pairs", format: "count", unit: "번" },
  ],
  "tiger-pass": [
    { id: "tp-wins", label: "🐯 승리", num: "gamesWon", format: "count", unit: "판" },
    { id: "tp-first", label: "🥇 라운드 1등", num: "firstOut", format: "count", unit: "번" },
  ],
  "veil-of-ignorance": [
    { id: "vi-creed", label: "🕯️ 신념 점수", num: "creedPoints", format: "count", unit: "점" },
    { id: "vi-best", label: "🎭 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "mind-frequency": [
    { id: "mf-perfects", label: "📡 완벽 수신", num: "perfects", format: "count", unit: "번" },
    { id: "mf-best", label: "📻 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "robo-vacuum": [
    { id: "rv-banked", label: "⚡ 비운 먼지", num: "bankedDust", format: "count", unit: "개" },
    { id: "rv-best", label: "🏆 한 판 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "shadow-sculptor": [
    { id: "ss-solved", label: "🏮 찾은 그림자", num: "solved", format: "count", unit: "개" },
    { id: "ss-quick", label: "⚡ 시간 안에", num: "quicks", format: "count", unit: "번" },
  ],
  "rope-untangle": [
    { id: "ru-solved", label: "🪢 푼 판", num: "solved", format: "count", unit: "판" },
    { id: "ru-clean", label: "💎 기준 수 이하", num: "cleanSolves", format: "count", unit: "판" },
  ],
  "horror-elevator": [
    { id: "he-stopped", label: "🛡 막은 괴물", num: "stopped", format: "count", unit: "명" },
    { id: "he-perfect", label: "🛗 완벽한 밤", num: "perfectNights", format: "count", unit: "번" },
  ],
  "torch-expedition": [
    { id: "te-hit", label: "💥 최고 한 방", num: "maxHit", format: "count", unit: "" },
    { id: "te-boss", label: "🌑 보스 격파", num: "bossKills", format: "count", unit: "번" },
  ],
  "hanpan-fight": [
    { id: "hf-climb", label: "🏆 연승 도전 최고", num: "maxClimb", format: "count", unit: "연승" },
    { id: "hf-duel", label: "👊 1:1 승리", num: "duelWins", format: "count", unit: "번" },
    { id: "hf-wins", label: "🔥 이긴 시합", num: "fightWins", format: "count", unit: "번" },
  ],
  "floor-arcade": [
    { id: "fa-wins", label: "🏆 이긴 경기", num: "wins", format: "count", unit: "번" },
    { id: "fa-firsts", label: "🥇 1등 한 라운드", num: "firsts", format: "count", unit: "번" },
    { id: "fa-drops", label: "👊 밀어서 퐁당", num: "drops", format: "count", unit: "명" },
  ],
  "ding-dong-dash": [
    { id: "dd-wins", label: "🏆 이긴 경기", num: "wins", format: "count", unit: "번" },
    { id: "dd-score", label: "🔔 한 경기 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "dd-catch", label: "🖐️ 잡은 사람", num: "catches", format: "count", unit: "명" },
  ],
  "paint-fight": [
    { id: "pf-wins", label: "🏆 이긴 시합", num: "matchWins", format: "count", unit: "번" },
    { id: "pf-area", label: "🎨 한 시합 최고 넓이", num: "maxArea", format: "count", unit: "㎡" },
    { id: "pf-ko", label: "💦 흠뻑 적심", num: "kos", format: "count", unit: "번" },
  ],
  "slope-sled": [
    { id: "ss-endless", label: "♾️ 끝없는 비탈 최고", num: "maxEndless", format: "count", unit: "m" },
    { id: "ss-wins", label: "🥇 판 1등", num: "roundWins", format: "count", unit: "번" },
    { id: "ss-ko", label: "👊 밀쳐서 넘어뜨림", num: "kos", format: "count", unit: "번" },
  ],
  "night-fishing": [
    { id: "nf-solo4", label: "🏆 혼자 최고 (4분)", num: "maxSolo4", format: "count", unit: "점" },
    { id: "nf-long", label: "📏 가장 긴 고기", num: "maxCm", format: "count", unit: "cm" },
    { id: "nf-lord", label: "🐉 저수지의 주인", num: "lords", format: "count", unit: "번" },
  ],
  "claw-catch": [
    { id: "cc-solo8", label: "🏆 혼자 최고 (코인 8)", num: "maxSolo8", format: "count", unit: "점" },
    { id: "cc-plush", label: "🧸 뽑은 인형", num: "plushes", format: "count", unit: "개" },
    { id: "cc-gold", label: "🐷 황금 돼지", num: "golds", format: "count", unit: "번" },
  ],
  "muk-escape": [
    { id: "mk-spicy", label: "🌶️ 매운맛 최고 %", num: "maxPctSpicy", format: "count", unit: "%" },
    { id: "mk-fire", label: "🔥 불맛 최고 %", num: "maxPctFire", format: "count", unit: "%" },
    { id: "mk-endless", label: "♾️ 끝없는 도마", num: "maxEndlessSec", format: "count", unit: "초" },
  ],
  "ball-storm": [
    { id: "bs-solo", label: "🏆 혼자 최고 기록", num: "maxSoloSec", format: "count", unit: "초" },
    { id: "bs-wins", label: "⛈️ 라운드 1등", num: "roundWins", format: "count", unit: "번" },
    { id: "bs-kos", label: "🏏 되받아쳐 맞힘", num: "kos", format: "count", unit: "명" },
  ],
  "pin-panic": [
    { id: "pp-solo", label: "🏆 혼자 최고 기록", num: "maxSoloSec", format: "count", unit: "초" },
    { id: "pp-wins", label: "🎳 라운드 1등", num: "roundWins", format: "count", unit: "번" },
  ],
  "thin-ice-party": [
    { id: "ti-kos", label: "💥 KO", num: "kos", format: "count", unit: "번" },
    { id: "ti-wins", label: "🏆 라운드 1등", num: "roundWins", format: "count", unit: "번" },
  ],
  curling: [
    { id: "crl-buttons", label: "🎯 버튼", num: "buttons", format: "count", unit: "번" },
    { id: "crl-takeouts", label: "테이크아웃", num: "takeouts", format: "count", unit: "개" },
    { id: "crl-maxend", label: "엔드 최고 득점", num: "maxEnd", format: "count", unit: "점" },
  ],
  alkkagi: [
    { id: "akg-knocked", label: "떨어뜨린 알", num: "knocked", format: "count", unit: "개" },
    { id: "akg-wins", label: "판 1등", num: "roundWins", format: "count", unit: "번" },
    { id: "akg-double", label: "더블킬", num: "multiKnocks", format: "count", unit: "번" },
  ],
  "bowling-mayhem": [
    { id: "bwl-score", label: "최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "bwl-strikes", label: "스트라이크", num: "strikes", format: "count", unit: "개" },
    { id: "bwl-turkeys", label: "🦃 터키", num: "turkeys", format: "count", unit: "번" },
  ],
  "bumper-arena": [
    { id: "ba-kos", label: "💥 KO", num: "kos", format: "count", unit: "번" },
    { id: "ba-wins", label: "🏆 라운드 승", num: "roundWins", format: "count", unit: "번" },
  ],
  "cargo-stack": [
    { id: "cs-placed", label: "🏗️ 실은 컨테이너", num: "placed", format: "count", unit: "개" },
    { id: "cs-best", label: "🚢 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "island-pioneers": [
    { id: "ip-regions", label: "🚩 완성 지역", num: "regionsCompleted", format: "count", unit: "개" },
    { id: "ip-quests", label: "📜 먼저 이룬 의뢰", num: "questsFirst", format: "count", unit: "개" },
  ],
  "hundred-tales": [
    { id: "ht-told", label: "🕯️ 들려준 괴담", num: "told", format: "count", unit: "개" },
    { id: "ht-best", label: "😨 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "hush-night": [
    { id: "hn-banked", label: "🗝️ 가져간 열쇠", num: "banked", format: "count", unit: "개" },
    { id: "hn-best", label: "🤫 한 판 최고", num: "maxScore", format: "count", unit: "개" },
  ],
  "strange-corridor": [
    { id: "sc-found", label: "🔍 찾은 이상", num: "found", format: "count", unit: "개" },
    { id: "sc-best", label: "🚪 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "mini-golf": [
    { id: "mg-hio", label: "⛳ 홀인원", num: "holeInOnes", format: "count", unit: "번" },
    { id: "mg-birdie", label: "🐦 버디", num: "birdies", format: "count", unit: "번" },
    { id: "mg-knock", label: "💥 섬 밖으로", num: "knockOffs", format: "count", unit: "번" },
  ],
  "wobble-tower": [
    { id: "wbt-pulls", label: "빼기 성공", num: "pulls", format: "count", unit: "번" },
    { id: "wbt-builder", label: "마지막 건축가", num: "lastBuilder", format: "count", unit: "번" },
    { id: "wbt-perfect", label: "완벽한 빼기", num: "perfectPulls", format: "count", unit: "번" },
  ],
  qplay: [
    { id: "qp-score", label: "한 판 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "qp-acc", label: "정답률", num: "correct", den: "answered", minDen: 30, format: "percent" },
    { id: "qp-wins", label: "미니 게임 1등", num: "miniWins", format: "count", unit: "번" },
  ],
  "word-tower": [
    { id: "wt-height", label: "한 라운드 최고 층수", num: "maxHeight", format: "count", unit: "층" },
    { id: "wt-wins", label: "라운드 1등", num: "roundWins", format: "count", unit: "번" },
    { id: "wt-streak", label: "최고 연승", num: "bestStreak", format: "count", unit: "연승" },
  ],
  "life-skit": [
    { id: "ls-best", label: "🏆 최고 점수", num: "maxScore", format: "count", unit: "점" },
    { id: "ls-clap", label: "👏 받은 박수", num: "claps", format: "count", unit: "번" },
    { id: "ls-end", label: "🌟 명장면 엔딩", num: "bestEndings", format: "count", unit: "번" },
  ],
  "cheat-exam": [
    { id: "ce-catch", label: "👮 적발한 수험생", num: "catches", format: "count", unit: "명" },
    { id: "ce-escape", label: "🕶️ 완전 범죄 교시", num: "escapes", format: "count", unit: "번" },
    { id: "ce-best", label: "🎓 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "anchor-drop": [
    { id: "ad-narrow", label: "🎯 좁게 적중", num: "narrowHits", format: "count", unit: "번" },
    { id: "ad-mind", label: "🔮 미션 추리 성공", num: "guessOk", format: "count", unit: "번" },
    { id: "ad-best", label: "⚓ 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "one-letter-off": [
    { id: "olo-solve", label: "📣 정답", num: "solves", format: "count", unit: "번" },
    { id: "olo-fast", label: "⚡ 1스텝 정답", num: "firstStepSolves", format: "count", unit: "번" },
    { id: "olo-win", label: "🔤 우승", num: "gamesWon", format: "count", unit: "번" },
  ],
  "diamond-duel": [
    { id: "dd-hr", label: "🎆 홈런", num: "hr", format: "count", unit: "개" },
    { id: "dd-k", label: "🔥 탈삼진", num: "kPitched", format: "count", unit: "개" },
    { id: "dd-win", label: "⚾ 승리", num: "gamesWon", format: "count", unit: "승" },
  ],
  "cctv-alibi": [
    { id: "ca-catch", label: "🚔 범인 검거", num: "catches", format: "count", unit: "번" },
    { id: "ca-escape", label: "💨 완전 범죄", num: "escapes", format: "count", unit: "번" },
    { id: "ca-eye", label: "🎯 범인 적중률", num: "correctVotes", den: "guestCases", minDen: 10, format: "percent" },
  ],
  "fog-manor": [
    { id: "fm-solves", label: "🕯️ 사건 해결", num: "solves", format: "count", unit: "번" },
    { id: "fm-fast", label: "⚡ 자정의 추리", num: "fastSolves", format: "count", unit: "번" },
  ],
  "liar-game": [
    { id: "lg-escape", label: "라이어 생존", num: "liarEscapes", format: "count", unit: "번" },
    { id: "lg-detect", label: "라이어 적중률", num: "correctVotes", den: "citizenRounds", minDen: 10, format: "percent" },
    { id: "lg-score", label: "한 판 최고 점수", num: "maxScore", format: "count", unit: "점" },
  ],
  "doodle-phone": [
    { id: "dp-react", label: "받은 반응", num: "reactionsReceived", format: "count", unit: "개" },
    { id: "dp-exact", label: "정확히 맞힘", num: "exactGuesses", format: "count", unit: "번" },
    { id: "dp-vote", label: "받은 투표", num: "votesReceived", format: "count", unit: "표" },
  ],
};

export function formatRankMetric(m: RankMetric, value: number, num: number, den: number | null): string {
  if (m.format === "percent") return `${Math.round(value * 1000) / 10}% (${n(num)}/${n(den ?? 0)})`;
  if (m.format === "avg") return `${value.toFixed(1)}${m.unit ?? ""}`;
  if (m.format === "money") return `$${n(Math.round(value))}`;
  if (m.format === "rp") {
    const { tier } = tierOf(Math.max(0, value));
    return `${tier.emoji} ${tier.name} · ${n(Math.max(0, value))} RP`;
  }
  return `${n(value)}${m.unit ?? ""}`;
}
