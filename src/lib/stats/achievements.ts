import type { StatTotalsRecord } from "@/lib/db/types";
import { GAME_REGISTRY } from "@/games/registry";
import type { StatDetails } from "./details";

/**
 * Per-game achievements (업적), derived purely from the personal stat totals
 * (`played` / `wins` / `details` / bot-filter slices). Nothing extra is
 * stored: the totals already sync to the account through
 * `record_match_stats`, so an achievement unlocked on one device shows on
 * every device, and adding a new achievement retroactively unlocks it for
 * anyone whose past totals already qualify.
 *
 * Detail keys come from each game's `self.details` (merge rules in
 * details.ts: `max*` = best, `min*` = lowest, others summed).
 */
export interface Achievement {
  /** `${gameId}:${key}` — stable, used to diff before/after a match. */
  id: string;
  gameId: string;
  emoji: string;
  title: string;
  desc: string;
  goal: number;
  /** Current progress toward `goal` (clamped by the caller). */
  value: (t: StatTotalsRecord) => number;
}

type Spec = [key: string, emoji: string, title: string, desc: string, goal: number, value: (t: StatTotalsRecord) => number];

const d = (t: StatTotalsRecord): StatDetails => t.details ?? {};
/** Sum / best-value detail as progress. */
const k = (key: string) => (t: StatTotalsRecord) => d(t)[key] ?? 0;
/** `min*` detail: done (1) once it has ever been at or under `limit`. */
const atMost = (key: string, limit: number) => (t: StatTotalsRecord) => {
  const v = d(t)[key];
  return v !== undefined && v <= limit ? 1 : 0;
};

const SOLO_IDS = new Set(GAME_REGISTRY.filter((g) => g.players.max === 1).map((g) => g.id));

/** Every game gets these. */
function commonSpecs(gameId: string): Spec[] {
  if (SOLO_IDS.has(gameId)) {
    return [
      ["first-run", "🎮", "첫 도전", "첫 판을 끝까지 마치기", 1, (t) => t.played],
      ["ten-runs", "🔁", "단골 도전자", "10판 플레이", 10, (t) => t.played],
      ["fifty-runs", "🏅", "끈기의 화신", "50판 플레이", 50, (t) => t.played],
    ];
  }
  return [
    ["first-win", "🥇", "첫 승리", "1등으로 한 판 끝내기", 1, (t) => t.wins],
    ["ten-games", "🎲", "단골손님", "10판 플레이", 10, (t) => t.played],
    ["ten-wins", "🏆", "베테랑", "누적 10승", 10, (t) => t.wins],
    ["human-wins", "👥", "사람 잡는 고수", "봇 없이 사람끼리 한 판에서 5승", 5, (t) => t.noBot?.wins ?? 0],
    ["bot-slayer", "🤖", "AI 정복자", "Lv.10 봇이 있는 판에서 1등", 1, (t) => t.byBotLevel?.["10"]?.wins ?? 0],
  ];
}

/** Game-specific conditions. */
const GAME_SPECS: Record<string, Spec[]> = {
  "peddler-road": [
    ["win-1", "🎒", "장돌뱅이 으뜸", "1등 하기", 1, k("gamesWon")],
    ["far-20", "🐎", "천 리 길 장사", "산지에서 3칸 떨어진 장터에서 판매 누적 20번", 20, k("farSales")],
    ["turn-15", "💰", "한탕 장사", "한 차례에 판매로 15⭐ 이상", 15, k("maxTurnFame")],
    ["fair-10", "🎉", "장날의 단골", "장날 장터에서 판매 누적 10번", 10, k("fairSales")],
    ["deed-3", "📜", "객주 큰손", "한 판에 객주 증서 3장 갖기", 3, k("maxDeeds")],
    ["sales-150", "🧺", "팔도 보부상", "특산물 누적 150개 팔기", 150, k("sales")],
  ],
  "cipher-words": [
    ["win-1", "🕵️", "작전 성공", "팀으로 1승", 1, k("gamesWon")],
    ["master-3", "🗝️", "명암호관", "암호관으로 3승", 3, k("masterWins")],
    ["clue-4", "🎯", "한 단어 네 명", "힌트 하나로 우리 요원 4명 찾기", 4, k("maxClueHit")],
    ["correct-50", "🔎", "눈치 빠른 요원", "우리 요원 맞히기 누적 50번", 50, k("correct")],
    ["vault-3", "🗝️", "열쇠 수집가", "🗝️ 열쇠 열기 누적 3번", 3, k("vaults")],
    ["big-3", "🏆", "완벽한 작전", "상대 요원이 5명 이상 남았을 때 이기기 3번", 3, k("bigWins")],
  ],
  "hanyang-walls": [
    ["win-1", "🏯", "한양 도편수", "1등 하기", 1, k("gamesWon")],
    ["wall-8", "🧱", "큰 고을", "8칸 이상 성곽 마을을 1등으로 완성하기", 8, k("maxWall")],
    ["banner-5", "🚩", "깃발이 지켜 준 마을", "깃발 덕분에 1등으로 완성하기 누적 5번", 5, k("bannerWins")],
    ["payout-20", "🏮", "장터 대박", "한 구역에서 20점 이상 받기", 20, k("maxPayout")],
    ["score-90", "⭐", "도성 설계자", "한 판 90점 이상", 90, k("maxScore")],
    ["tiles-300", "🪨", "돌 나르는 사람", "타일 누적 300장 놓기", 300, k("tiles")],
  ],
  avalon: [
    ["good-5", "🛡️", "원탁의 수호자", "선 진영으로 5승", 5, k("goodWins")],
    ["evil-5", "🗡️", "어둠의 군주", "악 진영으로 5승", 5, k("evilWins")],
    ["merlin", "🔮", "들키지 않은 멀린", "멀린으로 승리", 1, k("merlinWins")],
    ["assassin", "🎯", "정확한 암살", "암살자로 멀린 지목 성공", 1, k("assassinSnipes")],
    ["flawless", "✨", "완벽한 원정", "실패 원정 없이 선 진영 승리", 1, k("flawlessQuests")],
  ],
  bang: [
    ["sheriff", "⭐", "마을의 보안관", "보안관으로 승리", 1, k("sheriffWins")],
    ["deputy", "🤠", "든든한 부관", "부관으로 승리", 1, k("deputyWins")],
    ["outlaw-3", "💰", "현상수배범", "무법자로 3승", 3, k("outlawWins")],
    ["renegade", "🐍", "배신자의 꿈", "배신자로 단독 승리", 1, k("renegadeWins")],
    ["survivor-5", "❤️", "끝까지 서 있는 자", "살아남은 채로 5승", 5, k("survivedWins")],
  ],
  mafia: [
    ["mafia-3", "🕴️", "완전범죄", "마피아 팀으로 3승", 3, k("mafiaWins")],
    ["citizen-5", "⚖️", "정의 구현", "시민 팀으로 5승", 5, k("citizenWins")],
    ["survivor-3", "🌅", "살아남은 증인", "살아남은 채로 3승", 3, k("survivedWins")],
  ],
  "grid-poker": [["score-30", "🃏", "족보 수집가", "누적 30점", 30, k("totalScore")]],
  "lost-cities": [
    ["score-50", "🧭", "탐험가", "한 판 50점 이상", 50, k("maxScore")],
    ["score-100", "🗺️", "전설의 원정대", "한 판 100점 이상", 100, k("maxScore")],
  ],
  "lotr-duel": [
    ["fellowship", "💍", "반지 원정대", "원정대로 승리", 1, k("fellowshipWins")],
    ["sauron", "👁️", "어둠의 군주", "사우론으로 승리", 1, k("sauronWins")],
    ["ring-quest", "🌋", "운명의 산", "반지 운반으로 승리", 1, k("ringQuestWins")],
    ["conquest", "⚔️", "정복자", "정복으로 승리", 1, k("conquestWins")],
  ],
  "mine-of-oblivion": [
    ["treasure-10", "💎", "보물 사냥꾼", "누적 보물 10개", 10, k("treasures")],
    ["flawless", "🦺", "무사고 광부", "지뢰를 한 번도 안 밟고 승리", 1, k("flawlessWins")],
  ],
  "mine-of-oblivion-2": [
    ["treasure-10", "💎", "보물 사냥꾼", "누적 보물 10개", 10, k("treasures")],
    ["safe-bomb-5", "💣", "폭탄 전문가", "빈 곳에서 안전 격발 5회", 5, k("safeBombs")],
    ["flawless", "🦺", "무사고 광부", "지뢰·폭발 피해 없이 승리", 1, k("flawlessWins")],
  ],
  "splendor-duel": [
    ["prestige", "💠", "명성의 승리", "명성 점수로 승리", 1, k("prestigeWins")],
    ["crowns", "👑", "왕관의 승리", "왕관으로 승리", 1, k("crownWins")],
    ["color", "🎨", "한 색의 장인", "한 색 점수로 승리", 1, k("colorWins")],
  ],
  hanamikoji: [
    ["first-round", "🌸", "단숨의 매혹", "1라운드 만에 승리", 1, k("firstRoundWins")],
    ["geisha-5", "🏮", "꽃길의 주인", "게이샤 5명 이상 확보한 채로 끝내기", 5, k("maxGeishas")],
  ],
  "love-wins-all": [
    ["lwa2-3", "💞", "시즌 2의 연인", "러브 윈즈 올 2 규칙으로 3승", 3, k("lwa2Wins")],
    ["chips-60", "🪙", "사랑의 독점", "칩 60개 이상으로 끝내기", 60, k("maxChips")],
  ],
  "mal-dalli-ja": [["fast-40", "🐎", "질주하는 말", "40턴 안에 승리", 1, atMost("minWinTurns", 40)]],
  "memory-feast": [
    ["perfect", "🍽️", "완벽한 기억력", "벌점 없이 승리", 1, k("perfectWins")],
    ["hard-3", "🧠", "만찬의 대가", "어려움 난이도 3승", 3, k("hardWins")],
  ],
  "pieces-of-language": [
    ["two-guess", "🔤", "직감의 언어", "2번 이내 추측으로 승리", 1, atMost("minWinGuesses", 2)],
    ["one-guess", "🎯", "한 방에!", "첫 추측으로 정답", 1, atMost("minWinGuesses", 1)],
  ],
  "show-me-the-coin": [
    ["fast-5", "⚡", "속전속결", "5라운드 안에 승리", 1, atMost("minWinRounds", 5)],
    ["fast-3", "🥊", "원펀치 KO", "3라운드 안에 승리", 1, atMost("minWinRounds", 3)],
  ],
  "city-chase": [
    ["thief-3", "🦹", "잡히지 않는 괴도", "도둑으로 3승", 3, k("thiefWins")],
    ["police-3", "🚓", "명수사관", "경찰로 3승", 3, k("policeWins")],
    ["quick-catch", "🚨", "신속 검거", "4라운드 안에 도둑 검거", 1, atMost("minCatchRound", 4)],
  ],
  coup: [
    ["flawless", "🎭", "무결점 정치가", "영향력을 하나도 잃지 않고 승리", 1, k("flawlessWins")],
    ["coins-10", "💰", "쿠데타 자금", "코인 10개 이상으로 끝내기", 10, k("maxCoins")],
  ],
  "destiny-war-39": [
    ["exact-20", "🔮", "운명을 읽는 자", "누적 예측 적중 20라운드", 20, k("exactRounds")],
    ["exact-6", "📜", "예언자", "한 판에 6라운드 이상 예측 적중", 6, k("maxExactRounds")],
  ],
  "ink-duel": [
    ["dmg-100", "🖋️", "잉크 폭풍", "한 판에 피해 100 이상", 100, k("maxDamage")],
    ["dmg-2000", "🌊", "잉크의 바다", "누적 피해 2,000", 2000, k("damage")],
  ],
  "las-vegas": [
    ["money-300k", "🎰", "카지노 거물", "한 판에 $300,000 이상", 300_000, k("maxMoney")],
    ["bill-90k", "💸", "잭팟", "$90,000 지폐 획득", 90_000, k("maxBill")],
  ],
  "love-letter": [
    ["princess", "👸", "공주의 편지", "공주를 들고 승리", 1, k("princessWins")],
    ["last-standing-5", "💌", "마지막 연인", "모두 탈락시키고 5승", 5, k("eliminationWins")],
  ],
  "no-thanks": [
    ["zero-card", "🙅", "노땡스 장인", "카드 한 장 없이 승리", 1, k("zeroCardWins")],
    ["chips-20", "🪙", "칩 부자", "칩 20개 이상 남기고 끝내기", 20, k("maxChipsLeft")],
  ],
  splendor: [
    ["score-20", "💎", "보석 상단주", "한 판 20점 이상", 20, k("maxScore")],
    ["nobles-10", "🎩", "귀족의 후원", "누적 귀족 10명", 10, k("nobles")],
  ],
  "summoners-rift": [
    ["flawless", "🧙", "무결점 소환사", "실패 토큰 없이 승리", 1, k("flawlessWins")],
    ["success-20", "✨", "소환의 대가", "누적 성공 토큰 20개", 20, k("successes")],
  ],
  "bluff-roulette": [
    ["detector-20", "🕵", "거짓말 탐지기", "\"거짓말!\" 적중 누적 20회", 20, k("liarCorrect")],
    ["steel-4", "🍀", "강철 심장", "한 판에서 방아쇠 4번 당기고 살아남기", 4, k("maxPullsSurvived")],
    ["untouched", "😎", "손대지 않은 리볼버", "방아쇠 없이 1위", 1, k("flawlessWins")],
    ["skull", "💀", "해골의 주인", "해골 발동 성공", 1, k("skullTriggers")],
  ],
  "tavern-brawl": [
    ["champion-1", "🍺", "여관의 챔피언", "1위 달성", 1, k("firstPlaces")],
    ["top4-10", "🍻", "단골 손님", "4위 안에 10번", 10, k("topFour")],
    ["golden-10", "✨", "황금 수집가", "황금 유닛 10개 만들기", 10, k("triples")],
    ["tier6-3", "🏰", "최고급 여관", "여관 6등급 3번", 3, k("tier6")],
  ],
  "god-life-planner": [
    ["score-150", "📅", "갓생 장인", "한 판 150점 이상", 150, k("maxScore")],
    ["goals-5", "🎯", "인생 설계자", "인생 목표 달성 5번", 5, k("goalsMet")],
    ["habits-4", "🌱", "루틴 마스터", "수면이 아닌 습관 4개로 마무리", 4, k("maxHabits")],
    ["flawless-3", "🧘", "번아웃 제로", "붕괴 없이 일주일 3번", 3, k("flawlessWeeks")],
  ],
  chess: [
    ["mate-1", "♚", "첫 체크메이트", "체크메이트로 1번 이기기", 1, k("mateWins")],
    ["ep-1", "👻", "지나가는 폰", "앙파상 1번", 1, k("enPassants")],
    ["promo-1", "♛", "승진", "프로모션 1번", 1, k("promotions")],
    ["under-1", "♞", "언더프로모션", "퀸이 아닌 기물로 승진 1번", 1, k("underPromotions")],
    ["quick-1", "⚡", "번개 메이트", "20반수 안에 체크메이트 승", 1, k("quickMates")],
    ["castle-20", "🏰", "성 쌓기", "캐슬링 누적 20번", 20, k("castles")],
    ["capture-100", "⚔️", "학살자", "기물 누적 100개 잡기", 100, k("captures")],
    ["mate-10", "🎖️", "그랜드마스터의 길", "체크메이트 승 누적 10번", 10, k("mateWins")],
  ],
  "tagger-among-us": [
    ["escape-1", "🚪", "교문 밖으로", "도망자로 탈출하기", 1, k("escapes")],
    ["clean-1", "🍃", "한 번도 안 잡혔다", "한 번도 얼지 않고 탈출하기", 1, k("cleanEscapes")],
    ["tagger-1", "👹", "탈의 주인", "술래로 이기기", 1, k("taggerWins")],
    ["sweep-1", "🕸️", "아무도 못 나간다", "술래로 한 명도 탈출시키지 않기", 1, k("sweeps")],
    ["thaw-10", "🫱", "땡!", "얼어붙은 친구 누적 10번 녹이기", 10, k("thaws")],
    ["seal-20", "🧧", "봉인 당번", "봉인 누적 20곳 끝내기", 20, k("seals")],
    ["unmask-3", "🧂", "너였구나", "변장 중인 술래를 소금으로 누적 3번 들춰내기", 3, k("unmasks")],
  ],
  "mannequin-mall": [
    ["escape-1", "🚪", "폐점 후 퇴근", "백화점에서 탈출하기", 1, k("escapes")],
    ["perfect-1", "🛍️", "아무도 진열되지 않았다", "전원이 한 번도 안 붙잡히고 탈출 (S등급)", 1, k("perfect")],
    ["solo-1", "🔦", "혼자서도 눈싸움", "혼자 들어가 탈출하기", 1, k("soloEscapes")],
    ["topple-20", "💥", "와르르", "노려봐서 마네킹 누적 20번 쓰러뜨리기", 20, k("topples")],
    ["revive-5", "✚", "굳은 손을 녹이는 사람", "굳은 동료 누적 5번 풀어 주기", 5, k("revives")],
    ["stare-600", "👁", "눈싸움 장인", "살아 있는 마네킹을 누적 600초 붙들어 두기", 600, k("stareSec")],
    ["nightmare-1", "💀", "악몽의 쇼핑", "악몽 난이도에서 탈출하기", 1, k("nightmareEscapes")],
  ],
  "possession-night": [
    ["exorcise-1", "🔥", "첫 퇴마", "퇴마사로 이기기", 1, k("hunterWins")],
    ["haunt-1", "👻", "고택의 주인", "원귀로 이기기", 1, k("ghostWins")],
    ["clean-1", "🧿", "씌지 않는 마음", "한 번도 빙의 안 당하고 퇴마사로 이기기", 1, k("cleanWins")],
    ["burn-20", "🪆", "불쏘시개", "저주받은 물건 누적 20개 태우기", 20, k("burned")],
    ["water-10", "💧", "명중하는 성수", "성수로 원귀 누적 10번 맞히기", 10, k("waterHits")],
    ["revive-10", "✚", "곁을 지키는 사람", "빙의된 동료 누적 10번 퇴마하기", 10, k("revives")],
    ["possess-30", "🗣️", "속삭이는 원한", "원귀로 누적 30번 빙의하기", 30, k("possessions")],
  ],
  "hushed-ward": [
    ["escape-1", "🚪", "첫 새벽", "병동에서 탈출하기", 1, k("escapes")],
    ["perfect-1", "🌅", "아무도 두고 가지 않는다", "전원이 한 번도 안 붙잡히고 탈출 (S등급)", 1, k("perfect")],
    ["solo-1", "🔦", "혼자서도", "혼자 들어가 탈출하기", 1, k("soloEscapes")],
    ["revive-5", "✚", "손을 내미는 사람", "쓰러진 동료 누적 5번 일으키기", 5, k("revives")],
    ["hush-10", "🔔", "숨죽인 자", "종을 들키지 않고 누적 10번 넘기기", 10, k("hushOk")],
    ["talisman-20", "🧧", "봉인사", "봉인 부적 누적 20장 붙이기", 20, k("talPlaced")],
    ["nightmare-1", "💀", "악몽에서 깨어나다", "악몽 난이도에서 탈출하기", 1, k("nightmareEscapes")],
  ],
  "rope-climbers": [
    ["summit-1", "🚩", "첫 완등", "모두 함께 정상에 오르기", 1, k("summits")],
    ["summit-10", "🏔️", "단골 등반대", "완등 누적 10번", 10, k("summits")],
    ["stars3-1", "⭐", "깔끔한 등반", "⭐⭐⭐로 완등하기", 1, k("stars3")],
    ["volcano-1", "🌋", "불티 화산 정복", "불티 화산 완등하기", 1, k("volcano")],
    ["catch-10", "🪢", "믿음직한 확보", "떨어지는 동료를 줄로 누적 10번 받아내기", 10, k("catches")],
    ["haul-100", "💪", "인간 도르래", "동료를 누적 100m 끌어올리기", 100, k("haulM")],
    ["lead-300", "🧗", "선등 대장", "선등 누적 300m", 300, k("leadM")],
  ],
  "beat-mayhem": [
    ["fc-1", "✨", "풀 콤보", "미스 없이 한 곡 끝내기", 1, k("fullCombos")],
    ["combo-100", "🔥", "100 콤보", "한 곡에서 100 콤보 넘기기", 100, k("maxCombo")],
    ["acc-95", "🎯", "칼박", "한 곡 정확도 95% 넘기기", 95, k("maxAcc")],
    ["perfect-1000", "💎", "퍼펙트 수집가", "퍼펙트 누적 1,000개", 1000, k("perfects")],
    ["prank-10", "⚡", "장난꾸러기", "장난 누적 10번 쏘기", 10, k("pranksSent")],
    ["shield-5", "🛡", "철벽", "날아온 장난 누적 5번 막기", 5, k("pranksBlocked")],
    ["win-10", "🏆", "무대의 주인공", "곡 1등 누적 10번", 10, k("roundWins")],
  ],
  "billiards-party": [
    ["pot-1", "🎱", "첫 포켓", "공을 구멍에 넣기", 1, k("pots")],
    ["pot-50", "🕳️", "포켓 사냥꾼", "공 누적 50개 넣기", 50, k("pots")],
    ["gold-1", "⭐", "황금 9번", "★9를 넣기", 1, k("golds")],
    ["lucky-5", "🍀", "럭키 포켓", "×2 포켓으로 누적 5번 득점", 5, k("luckyPots")],
    ["run-4", "🔥", "연속 4타", "한 차례에 4번 연속 득점", 4, k("bestRun")],
    ["carom-20", "🎯", "캐롬 장인", "캐롬 누적 20번", 20, k("caroms")],
    ["three-1", "🌈", "쓰리쿠션", "쓰리쿠션 성공하기", 1, k("threeCushions")],
  ],
  "domino-chain": [
    ["bell-1", "🔔", "딩동", "종 울리기", 1, k("bells")],
    ["bell-50", "🛎️", "종지기", "종 누적 50번 울리기", 50, k("bells")],
    ["big-1", "🏆", "가운데 큰 종", "가운데 3점 종 울리기", 1, k("bigBells")],
    ["steal-1", "🦝", "가로채기", "남의 도미노를 내 사슬로 가로채기", 1, k("steals")],
    ["steal-30", "🦹", "연쇄 강도", "도미노 누적 30개 가로채기", 30, k("steals")],
    ["chain-20", "🁢", "긴 사슬", "한 라운드에 20개 넘게 쓰러뜨리기", 20, k("maxChain")],
    ["topple-500", "💥", "와르르 장인", "누적 500개 쓰러뜨리기", 500, k("toppled")],
  ],
  "snowball-fort": [
    ["hit-1", "❄️", "첫 명중", "눈덩이 맞히기", 1, k("hits")],
    ["freeze-10", "🥶", "얼음 마왕", "누적 10명 얼리기", 10, k("freezes")],
    ["snowman-30", "☃️", "요새 파괴자", "상대 눈사람 누적 30번 맞히기", 30, k("snowmanHits")],
    ["finisher-1", "🏁", "마무리 한 방", "상대 눈사람을 무너뜨리는 마지막 한 방", 1, k("finishers")],
    ["lob-10", "🌈", "포물선 장인", "높은 포물선으로 누적 10번 맞히기", 10, k("lobHits")],
    ["wall-30", "🧱", "건축왕", "눈벽 누적 30개 세우기", 30, k("walls")],
    ["win-10", "🏆", "눈싸움 챔피언", "팀 승리 누적 10번", 10, k("matchWins")],
  ],
  "parcel-panic": [
    ["clear-1", "🙂", "첫 출근", "협동 ★1 이상으로 근무 마치기", 1, k("coopClears")],
    ["star-3", "🏆", "전설의 물류팀", "협동 ★3 받기", 1, k("threeStars")],
    ["shot-30", "🎯", "명사수", "트럭에 던져 넣기 누적 30번", 30, k("shots")],
    ["duo-10", "🛋️", "영차 콤비", "대형 가구 둘이 들어 누적 10개 싣기", 10, k("heavyDuo")],
    ["streak-10", "🔥", "쉬지 않는 손", "6초 안에 이어서 10연속 싣기", 10, k("bestStreak")],
    ["scan-20", "🔍", "꼼꼼 검수", "라벨 없는 상자 누적 20번 스캔", 20, k("scans")],
    ["vs-win-1", "🥇", "이달의 사원", "⚔️ 실적 경쟁 1등", 1, k("versusWins")],
  ],
  "pocha-panic": [
    ["clear-1", "🏮", "첫 장사", "★1 이상으로 영업 마치기", 1, k("coopClears")],
    ["star-3", "🏆", "전설의 포차", "★3 받기", 1, k("threeStars")],
    ["serve-100", "🍽️", "서빙 달인", "누적 100그릇 서빙", 100, k("serves")],
    ["chop-100", "🔪", "칼질 백 번", "누적 100번 손질", 100, k("chops")],
    ["wash-100", "🧽", "설거지 장인", "누적 100장 설거지", 100, k("washes")],
    ["fire-10", "🧯", "포차 소방관", "불 누적 10번 끄기", 10, k("extinguished")],
    ["goal-20", "🎯", "골인!", "던져서 기구에 바로 넣기 누적 20번", 20, k("goals")],
    ["streak-8", "🔥", "쉬지 않는 쟁반", "9초 안에 이어서 8연속 서빙", 8, k("bestStreak")],
  ],
  "toy-room-race": [
    ["win-1", "🏆", "첫 우승", "1등으로 들어오기", 1, k("raceWins")],
    ["pass-30", "⬆️", "추월의 달인", "누적 30번 추월하기", 30, k("passes")],
    ["drift-50", "🌀", "드리프트 장인", "드리프트 부스트 누적 50번", 50, k("driftBoosts")],
    ["rocket-10", "🚀", "칼출발", "출발 부스트 누적 10번 성공", 10, k("rockets")],
    ["toy-1", "🧸", "꼴찌의 반격", "내 장난감 벽에 선두가 박기", 1, k("toyHits")],
    ["hit-20", "🎯", "명사수", "내 아이템으로 누적 20번 빙글 돌리기", 20, k("hits")],
    ["gp-1", "🏆", "그랑프리 챔피언", "그랑프리 종합 우승", 1, k("gpWins")],
  ],
  "finders-keepers": [
    ["snatch-1", "✂️", "첫 가로채기", "남의 줄 가로채기", 1, k("snatches")],
    ["win-1", "🏆", "폐점 왕", "1등 하기", 1, k("wins")],
    ["train-12", "🚂", "기차놀이", "한 번에 12개 넣기", 12, k("bestRunToys")],
    ["snatch-50", "🦹", "전설의 소매치기", "누적 50번 가로채기", 50, k("snatches")],
    ["trophy-1", "🏅", "트로피 헌터", "🏆 황금 트로피를 바구니에 넣기", 1, k("trophies")],
    ["set-20", "🌈", "세트 장인", "세트 보너스 누적 20점", 20, k("setBonus")],
    ["greedy-20", "😭", "욕심쟁이", "줄에 20점 넘게 남기고 끝나기", 20, k("maxWasted")],
  ],
  "crown-thief": [
    ["steal-1", "👑", "첫 왕관", "왕관 뺏기", 1, k("steals")],
    ["win-1", "🏆", "진짜 왕", "1등 하기", 1, k("wins")],
    ["reign-20", "⏳", "철옹성", "한 번에 20초 넘게 왕관 지키기", 20, k("bestReignSec")],
    ["steal-50", "🦹", "전설의 도둑", "왕관 누적 50번 뺏기", 50, k("steals")],
    ["kingko-1", "💥", "왕을 떨어뜨려라", "왕을 광장 밖으로 밀어 떨어뜨리기", 1, k("kingKos")],
    ["banana-5", "🍌", "바나나 장인", "내 바나나로 누적 5명 미끄러뜨리기", 5, k("bananaHits")],
    ["end-crown-5", "✨", "마지막 순간의 왕", "끝날 때 왕관을 쓰고 있기 누적 5번", 5, k("crownAtEnd")],
  ],
  "bullet-parcel": [
    ["win-1", "🏆", "배송 완료", "1등 하기", 1, k("wins")],
    ["send-30", "📦", "택배 기사", "택배 누적 30번 발송", 30, k("sent")],
    ["container-5", "🚛", "특급 배송", "⭐5 특급 컨테이너 누적 5번 발송", 5, k("containers")],
    ["offset-30", "↩️", "반송 전문가", "오던 택배 공격력 누적 30 반송", 30, k("offsetStars")],
    ["ko-10", "💥", "택배 폭탄", "내 택배로 누적 10명 탈락시키기", 10, k("kos")],
    ["graze-500", "✨", "아슬아슬 장인", "탄 누적 500번 스치기", 500, k("grazes")],
    ["nohit-1", "🛡️", "무사고 배송", "한 번도 안 맞고 1등", 1, k("noHitWins")],
  ],
  "lifeboat-rush": [
    ["survive-1", "🛟", "첫 탑승", "보트에 딱 맞춰 타서 살아남기", 1, k("survived")],
    ["win-1", "🏆", "마지막 생존자", "1등 하기", 1, k("wins")],
    ["lastin-10", "🚌", "막차 장인", "잠긴 보트에 마지막으로 타기 누적 10번", 10, k("lastIn")],
    ["kick-10", "🤚", "정원 관리인", "넘친 보트에서 누적 10명 밀어내기", 10, k("kickOuts")],
    ["clutch-10", "⏱️", "아슬아슬", "끝나기 1.5초 안에 타서 살아남기 누적 10번", 10, k("clutch")],
    ["perfect-1", "💯", "한 번도 안 놓쳤다", "3라운드 이상 한 번도 안 놓치고 끝까지", 1, k("perfect")],
    ["gull-10", "🐦", "갈매기 예언가", "유령 갈매기로 살아남을 보트 누적 10번 맞히기", 10, k("betWins")],
    ["survive-100", "⚓", "바다의 베테랑", "누적 100라운드 살아남기", 100, k("survived")],
  ],
  "bomb-range": [
    ["clear-1", "💣", "첫 작전 성공", "작전 성공 (마지막 보스 폭탄 해체)", 1, k("clears")],
    ["defuse-500", "🧯", "해체 장인", "폭탄 누적 500개 해체", 500, k("defuses")],
    ["clutch-30", "⏱️", "간발의 차", "남은 시간 1초 안에 누적 30번 해체", 30, k("clutch")],
    ["twin-20", "⛓", "쌍둥이 콤비", "쌍둥이 폭탄 누적 20쌍 해체", 20, k("twins")],
    ["lastcut-5", "✂", "마지막 한 가닥", "보스 폭탄 마지막 전선 누적 5번 끊기", 5, k("lastCuts")],
    ["perfect-1", "🎈", "풍선은 지켰다", "풍선 친구를 한 번도 안 쏘고 작전 성공", 1, k("perfectClears")],
  ],
  "cloud-squadron": [
    ["clear-1", "✈️", "첫 원정", "원정 성공 (마지막 보스 격파)", 1, k("clears")],
    ["revive-10", "💚", "든든한 윙맨", "쓰러진 동료 누적 10번 구하기", 10, k("revives")],
    ["graze-300", "✨", "아슬아슬", "적탄 누적 300번 스치기", 300, k("grazes")],
    ["combo-5", "🤝", "환상의 호흡", "합동 궁극기 누적 5번", 5, k("combos")],
    ["nohit-1", "🛡", "털끝 하나", "한 번도 안 맞고 원정 성공", 1, k("noHitClears")],
    ["kills-1000", "💥", "하늘의 에이스", "적 누적 1000대 격추", 1000, k("kills")],
  ],
  "lightning-pair": [
    ["win-1", "🏆", "번개 눈썰미", "1등 하기", 1, k("wins")],
    ["swift-1", "✨", "번개 손", "1초 안에 짝 찾기", 1, k("swift")],
    ["claim-100", "⚡", "짝꿍 수집가", "짝 누적 100번 찾기", 100, k("claims")],
    ["golden-10", "🌟", "번개 사냥꾼", "⚡ 번개 카드 누적 10장", 10, k("goldens")],
    ["clean-1", "🎯", "헛손질 없음", "한 번도 안 틀리고 1등", 1, k("cleanWins")],
    ["streak-5", "🔥", "연속 번개", "한 판에서 5번 연속 짝 찾기", 5, k("maxStreak")],
  ],
  "trick-shot": [
    ["win-1", "🏆", "쇼의 주인공", "2명 이상 판에서 1등 하기", 1, k("wins")],
    ["perfect-1", "💎", "퍼펙트 샷", "한 스테이지 95점 이상", 1, k("perfects")],
    ["head-30", "💀", "헤드헌터", "헤드샷·정중앙·크리티컬 누적 30번", 30, k("heads")],
    ["save-20", "🛟", "구조대장", "친구·인질·소 구출 누적 20번", 20, k("saves")],
    ["clear-30", "🎪", "만능 사수", "스테이지 클리어 누적 30번", 30, k("clears")],
    ["hits-300", "🔫", "백발백중", "명중 누적 300발", 300, k("hits")],
  ],
  "color-recall": [
    ["win-1", "🏆", "색의 주인", "2명 이상 판에서 1등 하기", 1, k("wins")],
    ["perfect-1", "💎", "완벽한 재현", "한 라운드 97점 이상", 1, k("perfects")],
    ["perfect-20", "🌈", "인간 색상환", "💎 97점 이상 누적 20번", 20, k("perfects")],
    ["eye-99", "👁️", "신의 눈", "한 라운드 99점 이상", 99, k("maxRound")],
    ["great-50", "🎯", "거의 똑같아요", "90점 이상 누적 50번", 50, k("greats")],
    ["round-100", "🎨", "백 가지 색", "색 100개 만들기", 100, k("answers")],
  ],
  "everyone-choice": [
    ["win-1", "🏆", "모두의 마음", "1등 하기", 1, k("wins")],
    ["allin-10", "🪙", "올인 장인", "칩 3개 걸고 이기기 누적 10번", 10, k("allInWins")],
    ["lone-1", "🐺", "고독한 늑대", "🐺 외톨이로 혼자 이기기", 1, k("loneWolves")],
    ["reverse-5", "🔄", "반전의 귀재", "🔄 반전 라운드 누적 5번 이기기", 5, k("reverseWins")],
    ["score-20", "🎯", "대세 감별사", "한 판에 20점 이상", 20, k("maxScore")],
    ["round-100", "🗳️", "백 번의 눈치", "이긴 라운드 누적 100번", 100, k("roundWins")],
  ],
  "noon-draw": [
    ["win-1", "🏆", "정오의 승자", "1등 하기", 1, k("wins")],
    ["swift-1", "✨", "번개 손", "200ms 미만으로 뽑기", 1, k("swift")],
    ["bout-30", "🗡️", "백전노장", "합 누적 30번 이기기", 30, k("boutWins")],
    ["feint-30", "🧘", "부동심", "가짜 신호가 나온 합에서 속지 않고 뽑기 누적 30번", 30, k("feintsResisted")],
    ["clean-1", "🎎", "깨끗한 승리", "부정 출발 없이 1등", 1, k("cleanWins")],
    ["predict-10", "🔮", "점쟁이", "🔮 예측 누적 10번 맞히기", 10, k("predictHits")],
    ["brawl-5", "🌪️", "난투의 왕", "🌪️ 난투 우승 누적 5번", 5, k("brawlWins")],
  ],
  "tug-race": [
    ["win-1", "🪢", "첫 승리", "한 판 이기기", 1, k("wins")],
    ["perfect-100", "🎯", "박자 장인", "완벽 누적 100번", 100, k("perfect")],
    ["combo-30", "🔥", "멈추지 않는 손", "한 판 최대 콤보 30", 30, k("maxCombo")],
    ["heave-20", "💪", "영차 영차", "영차 박자에 완벽 누적 20번", 20, k("heavePerfects")],
    ["clean-1", "🧤", "깔끔한 손", "헛손질 없이 이기기", 1, k("cleanWins")],
    ["sweep-1", "🧹", "싹쓸이", "3판 2선승에서 한 세트도 안 내주고 이기기", 1, k("sweepWins")],
    ["sync-30", "🤝", "한마음 한뜻", "팀 전원 호흡 착착 누적 30번 (4인 이상)", 30, k("syncs")],
  ],
  "pet-guard": [
    ["safe-1", "🛡️", "첫 구조", "재난에서 펫 지키기", 1, k("survived")],
    ["win-1", "🏆", "동네 수호자", "1등 하기", 1, k("gamesWon")],
    ["hard-5", "🌋", "재난 전문가", "⭐⭐⭐ 재난 누적 5번 버티기", 5, k("tier3Survived")],
    ["save-40", "🪙", "알뜰 설계사", "버틴 라운드에서 남긴 🪙 누적 40", 40, k("coinsSaved")],
    ["flawless", "💎", "무결점 방어선", "한 게임 6라운드 모두 버티기", 1, k("flawless")],
    ["twist-10", "🎴", "훼방꾼", "보낸 변수로 상대 펫이 다친 횟수 누적 10", 10, k("twistHits")],
    ["safe-50", "🏠", "펫 보호소", "누적 50라운드 버티기", 50, k("survived")],
  ],
  "camel-derby": [
    ["win-1", "🐫", "사막의 큰손", "여럿이 한 판에서 1등 하기", 1, k("gamesWon")],
    ["coins-40", "💰", "모래 부자", "한 판을 40코인 이상으로 끝내기", 40, k("maxCoins")],
    ["leg-hit-30", "🎫", "구간의 달인", "1등 낙타 구간 표 누적 30장", 30, k("legHits")],
    ["final-first-5", "🏆", "예언자", "최종 베팅 8코인(첫 정답) 누적 5번", 5, k("finalFirst")],
    ["tile-30", "🌴", "오아시스 지주", "사막 타일로 누적 30코인", 30, k("tileCoins")],
    ["roll-100", "🎲", "항아리 단골", "주사위 누적 100번 뽑기", 100, k("rolls")],
  ],
  "split-clue-escape": [
    ["escape-1", "🗝️", "첫 탈출", "한 번 탈출하기", 1, k("escapes")],
    ["escape-10", "🚪", "탈출 전문가", "누적 10번 탈출", 10, k("escapes")],
    ["stars-3", "⭐", "여유로운 탈출", "★★★로 탈출하기", 3, k("maxStars")],
    ["no-hint-1", "🧠", "힌트는 사치", "힌트 없이 탈출하기", 1, k("noHintEscapes")],
    ["perfect-1", "🎯", "한 번에 척척", "오답 없이 탈출하기", 1, k("perfectEscapes")],
    ["hard-1", "💀", "지옥의 방", "어려움 난이도로 탈출하기", 1, k("hardEscapes")],
  ],
  "fruit-bell": [
    ["win-1", "🔔", "과수원의 왕", "한 판 이기기", 1, k("wins")],
    ["swift-1", "⚡", "번개 손", "0.6초 안에 맞게 종 치기", 1, k("swift")],
    ["ring-100", "🛎️", "종지기", "맞은 종 누적 100번", 100, k("rings")],
    ["big-20", "🧺", "한 바구니 가득", "한 번에 카드 20장 쓸어 오기", 20, k("maxBigWin")],
    ["clean-1", "🎯", "헛종 없음", "한 번도 잘못 치지 않고 우승", 1, k("cleanWins")],
    ["monkey-10", "🐒", "원숭이 사냥꾼", "원숭이로 종 누적 10번", 10, k("monkeys")],
  ],
  omok: [
    ["win-1", "⚫", "첫 오목", "한 판 이기기", 1, k("gamesWon")],
    ["win-10", "🏆", "오목 고수", "누적 10승", 10, k("gamesWon")],
    ["white-5", "⚪", "백의 반격", "백으로 누적 5승 (흑이 유리한 게임!)", 5, k("whiteWins")],
    ["block-30", "🛡️", "철벽 수비", "상대의 5목 자리 막기 누적 30번", 30, k("blocks")],
    ["fourthree-5", "⚔️", "사삼 명수", "4와 열린 3을 한 수에 만들기 누적 5번", 5, k("fourThrees")],
    ["short-1", "⚡", "속전속결", "내 돌 15개 이하로 5목 승리", 1, k("shortWins")],
  ],
  "pyramid-stack": [
    ["win-1", "🔺", "첫 피라미드", "한 판 이기기", 1, k("gamesWon")],
    ["top-10", "👑", "꼭대기의 주인", "꼭대기에 마지막 공을 올려 누적 10승", 10, k("topWins")],
    ["raise-50", "⬆️", "알뜰한 건축가", "공 올리기 누적 50번", 50, k("raises")],
    ["shape-20", "✨", "정사각형 장인", "정사각형으로 공 되찾기 누적 20번", 20, k("shapes")],
    ["left-5", "💰", "넉넉한 승리", "남은 공 5개 이상 남기고 이기기", 5, k("maxLeft")],
    ["dark-5", "🟤", "후공의 반격", "어두운 공으로 누적 5승", 5, k("darkWins")],
  ],
  santorini: [
    ["win-1", "🏛️", "섬의 주인", "한 판 이기기", 1, k("gamesWon")],
    ["tower-30", "🔵", "돔 장인", "3층 위에 돔 누적 30개 (완성된 탑)", 30, k("towers")],
    ["block-10", "🛡️", "철벽 수비", "상대가 오르려던 3층을 돔으로 막기 누적 10번", 10, k("blocks")],
    ["climb-100", "⛰️", "등반가", "위로 올라가기 누적 100번", 100, k("climbs")],
    ["pan-1", "🐐", "판의 뛰어내리기", "두 층 아래로 뛰어내려 승리", 1, k("panWins")],
    ["god-10", "⚡", "신들의 총애", "신의 능력을 쓴 판에서 누적 10승", 10, k("godWins")],
  ],
  "yut-party": [
    ["win-1", "🥢", "윷판의 주인", "한 판 이기기", 1, k("gamesWon")],
    ["capture-30", "💥", "잡기 대장", "상대 말 누적 30개 잡기", 30, k("captures")],
    ["backdo-capture", "↩️", "빽도의 역습", "빽도로 상대 말 잡기", 1, k("backdoCaptures")],
    ["mo-20", "🐴", "모 수집가", "모 누적 20번 던지기", 20, k("mo")],
    ["stack-4", "🤝", "넉 동 업기", "말 4개를 한 덩어리로 업기", 4, k("maxStack")],
    ["shortcut-50", "↗️", "지름길 박사", "지름길 누적 50번 타기", 50, k("shortcuts")],
  ],
  "dokkaebi-cave": [
    ["win-1", "👹", "동굴 왕", "1등 하기", 1, k("gamesWon")],
    ["relic-5", "🏺", "유물 사냥꾼", "유물 누적 5개 챙기기", 5, k("relics")],
    ["night-30", "💎", "한밤의 대박", "한 밤에 보석 30개 이상 챙기기", 30, k("maxNight")],
    ["deep-15", "🕳️", "겁 없는 탐험가", "한 밤에 카드 15장을 버티기", 15, k("maxDepth")],
    ["solo-10", "🏃", "혼자 빠지기 장인", "혼자 돌아가기 누적 10번", 10, k("soloExits")],
    ["save-3", "🧧", "부적 덕분에", "부적으로 주머니 지키기 누적 3번", 3, k("saves")],
  ],
  "alley-map": [
    ["win-1", "🗺️", "동네 최고의 지도", "1등 하기", 1, k("gamesWon")],
    ["link-7", "🏘️", "온 동네가 한 골목", "랜드마크 7곳을 한 골목으로 잇기", 7, k("maxLinked")],
    ["clean-1", "🚪", "막다른 길 없음", "막다른 길 0개로 지도 완성하기", 1, k("cleanMaps")],
    ["first-10", "🛵", "총알 배달", "배달 주문 1등 누적 10번", 10, k("ordersFirst")],
    ["score-40", "⭐", "골목 설계사", "한 판 40점 이상", 40, k("maxScore")],
    ["roads-200", "✏️", "몽당연필", "길 누적 200개 그리기", 200, k("roads")],
  ],
  "herbal-brew": [
    ["win-1", "🫖", "오늘의 명의", "1등 하기", 1, k("gamesWon")],
    ["potency-30", "💪", "보약 중의 보약", "하루 약효 30 이상 달이기", 30, k("maxPotency")],
    ["edge-5", "🔥", "아슬아슬 장인", "독기 딱 7에서 멈추기 누적 5번", 5, k("edges")],
    ["recipe-10", "📜", "처방전대로", "처방전 누적 10번 맞추기", 10, k("recipes")],
    ["ginseng-10", "🥕", "인삼밭 주인", "인삼 누적 10뿌리 사기", 10, k("ginsengs")],
    ["over-10", "💥", "또 넘쳤어", "탕약 누적 10번 넘치기", 10, k("overs")],
  ],
  "firefly-garden": [
    ["win-1", "🪲", "가장 빛나는 정원", "1등 하기", 1, k("gamesWon")],
    ["score-60", "🌟", "반딧불 축제", "한 판 60점 이상", 60, k("maxScore")],
    ["garden-10", "🌳", "울창한 정원", "정원 카드 10장 채우기", 10, k("maxGarden")],
    ["compost-8", "🍂", "기름진 흙", "한 판에 거름 8장 끼우기", 8, k("maxCompost")],
    ["night-6", "🌙", "잠들지 않는 정원", "한 밤에 🌟 6개 벌기", 6, k("maxNight")],
    ["wish-9", "💫", "소원 성취", "소원 높은 단계(🌟9) 이루기 누적 3번", 3, k("bigWishes")],
    ["plant-100", "🌱", "정원사의 손", "카드 누적 100장 심기", 100, k("planted")],
  ],
  "blindfold-band": [
    ["win-1", "🎼", "첫 커튼콜", "공연 성공하기", 1, k("gamesWon")],
    ["concert-1", "🎻", "정식 무대 데뷔", "정식 공연에서 성공하기", 1, k("wins_concert")],
    ["perfect", "🌟", "전설의 무대", "25점 만점 공연", 1, k("perfect")],
    ["flawless", "🎯", "삑사리 제로", "삑사리 없이 공연 성공", 1, k("flawless")],
    ["sure-30", "🧠", "추리하는 연주자", "단서로 확정된 카드 누적 30장 연주", 30, k("surePlays")],
    ["five-10", "🎉", "피날레 담당", "파트의 5번 누적 10장 연주", 10, k("fives")],
  ],
  "jogakbo-workshop": [
    ["win-1", "🧵", "공방 명인", "1등 하기", 1, k("gamesWon")],
    ["sew-100", "✂️", "부지런한 바늘", "조각보 칸 누적 100칸 꿰매기", 100, k("sews")],
    ["col-10", "🎋", "세로 솜씨", "세로줄 누적 10줄 완성", 10, k("colsDone")],
    ["color-5", "🎨", "오방색 장인", "한 색 다섯 장 누적 5번 완성", 5, k("colorsDone")],
    ["commission-10", "📜", "단골 의뢰인", "의뢰서 보너스 누적 10번", 10, k("commissions")],
    ["sew-8", "💥", "한 땀에 대박", "한 번 꿰매서 8점 이상 받기", 8, k("maxSew")],
  ],
  "alchemy-workshop": [
    ["win-1", "⚗️", "공방 주인", "1등 하기", 1, k("gamesWon")],
    ["brew-30", "🧪", "단골 많은 공방", "물약 주문 누적 30개 완성", 30, k("brews")],
    ["resonance-20", "🎵", "원소의 화음", "🎵 공명 누적 20번", 20, k("resonance")],
    ["melt-30", "🔥", "용광로 장인", "카드 누적 30장 녹이기", 30, k("melted")],
    ["elixir-1", "✨", "불로장생", "⭐10 불로장생 엘릭서 완성하기", 1, k("elixirs")],
    ["hand-10", "🃏", "끝없는 손패", "한 턴에 카드 10장 이상 쓰기", 10, k("maxHand")],
  ],
  "midnight-trick": [
    ["win-1", "🌙", "야식 챔피언", "1등 하기", 1, k("gamesWon")],
    ["exact-20", "🎯", "족집게", "예측 정확히 맞히기 누적 20번", 20, k("exact")],
    ["zero-5", "🥗", "참을 수 있어", "0개 예측을 지켜내기 누적 5번", 5, k("zeroExact")],
    ["big-5", "🍗", "대식가", "5개 이상 예측을 정확히 맞히기", 5, k("maxExactBid")],
    ["double-3", "🍱", "곱빼기 성공", "🍱 곱빼기 라운드에서 정확히 맞히기 누적 3번", 3, k("doubleExact")],
    ["perfect-1", "✨", "완벽한 야식", "한 게임 6라운드 모두 정확히 맞히기", 1, k("perfectGames")],
  ],
  "lunchbox-shop": [
    ["win-1", "🍱", "첫 개업 성공", "1등 하기", 1, k("gamesWon")],
    ["set-5", "🌈", "오방색 장인", "🌈 오방색 세트 누적 5벌", 5, k("sets")],
    ["ripe-5", "🌶️", "김치 명인", "🌶️ 잘 익은 김치(3장+) 누적 5번", 5, k("ripeKimchi")],
    ["order-10", "📝", "주문 백발백중", "📝 주문서 누적 10장 성공", 10, k("ordersDone")],
    ["rice-5", "🍙", "주먹밥 왕", "🍙 주먹밥 1등 누적 5번", 5, k("riceKing")],
    ["round-30", "🔥", "대박 장사", "한 라운드 도시락 30점 이상", 30, k("maxRound")],
  ],
  "dice-city": [
    ["win-1", "🏛️", "명예 시장", "여럿이 한 판에서 1등 하기", 1, k("gamesWon")],
    ["score-80", "🏙️", "메가시티", "한 판에 80점 이상", 80, k("maxScore")],
    ["park-6", "🌳", "센트럴 파크", "공원 6칸을 하나로 잇기", 6, k("maxPark")],
    ["plaza-4", "⛲", "광장의 중심", "4점짜리 광장 짓기", 4, k("maxPlaza")],
    ["goal-first-5", "🥇", "개발 선점", "공공 목표 1등 누적 5번", 5, k("goalsFirst")],
    ["build-240", "🏗️", "건설왕", "건물 누적 240채 짓기", 240, k("buildings")],
  ],
  "three-day-resolve": [
    ["success-1", "✅", "작심 나흘째", "결심 7일 완주하기", 1, k("successes")],
    ["win-1", "🏆", "결심의 아이콘", "1등 하기", 1, k("gamesWon")],
    ["hard-5", "🔥", "독한 사람", "🔥 독하게 결심 누적 5번 성공", 5, k("hardSuccess")],
    ["sns-3", "📢", "인증 완료", "📢 SNS 공개 결심 누적 3번 성공", 3, k("snsSuccess")],
    ["crisis-20", "🧗", "고비 장인", "3일차 고비 누적 20번 넘기기", 20, k("crisisSurvived")],
    ["lesson-10", "📘", "실패는 성공의 어머니", "📘 교훈 누적 10번 쓰기", 10, k("lessonsUsed")],
    ["season-20", "💯", "인생 시즌", "한 시즌에 20점 이상 얻기", 20, k("maxSeasonGain")],
  ],
  "magic-shop": [
    ["order-1", "📜", "첫 손님", "손님 의뢰 채우기", 1, k("orders")],
    ["win-1", "🧙", "거리 제일 상점", "1등 하기", 1, k("gamesWon")],
    ["big-11", "🐲", "전설의 물약", "명성 11 이상 의뢰를 채우기", 11, k("maxOrderFame")],
    ["star-5", "✨", "별빛 조향사", "✨ 2개가 드는 의뢰 누적 5번", 5, k("starOrders")],
    ["trash-30", "🧹", "깔끔한 가게", "카드 누적 30장 폐기", 30, k("trashed")],
    ["web-20", "🐈‍⬛", "심술 고양이", "🕸️ 거미줄 누적 20장 보내기", 20, k("websSent")],
    ["orders-100", "🏪", "단골 장인", "의뢰 누적 100번", 100, k("orders")],
  ],
  "crumble-climb": [
    ["climb-1", "👑", "첫 등정", "꼭대기 왕관 발판에 오르기", 1, k("finishes")],
    ["win-1", "🥇", "탑의 주인", "라운드에서 1등으로 등정하기", 1, k("roundWins")],
    ["climb-20", "🧗", "등반 장인", "누적 20번 등정하기", 20, k("finishes")],
    ["fast-35", "⚡", "번개 등반", "35초 안에 꼭대기에 오르기", 1, atMost("minClimbSec", 35)],
    ["shove-30", "👊", "밀치기 장인", "밀치기로 누적 30번 맞히기", 30, k("shoveHits")],
    ["rock-5", "🪨", "낙석 저격수", "내 낙석으로 누적 5명 맞히기", 5, k("sabHits")],
    ["bounce-50", "🟩", "통통 등반가", "트램펄린 누적 50번 밟기", 50, k("bounces")],
  ],
  "one-card": [
    ["win-1", "🃏", "첫 털기", "원카드 첫 우승", 1, k("gamesWon")],
    ["win-10", "🏆", "털기 장인", "원카드 누적 10번 우승", 10, k("gamesWon")],
    ["counter-10", "⚔️", "되받아치기", "공격을 누적 10번 받아치기", 10, k("counters")],
    ["block-1", "🛡️", "3의 방패", "같은 무늬 3으로 2 공격 막기", 1, k("blocks")],
    ["catch-5", "🚨", "매의 눈", "원카드 못 외친 사람 누적 5번 잡기", 5, k("catches")],
    ["stack-10", "💥", "폭탄 돌리기", "한 번에 10장 넘게 쌓인 공격 만들기", 10, k("maxStack")],
    ["clean-1", "✨", "한 장도 안 먹고", "카드를 한 장도 안 뽑고 우승", 1, k("cleanWins")],
    ["joker-1", "🤡", "조커로 마무리", "마지막 한 장을 조커로 털고 우승", 1, k("jokerFinish")],
  ],
  "dream-sketchbook": [
    ["win-1", "🎴", "첫 꿈꾼이", "꿈결 화첩에서 1등 하기", 1, k("gamesWon")],
    ["find-1", "🔎", "꿈 읽기", "이야기꾼의 카드 찾기", 1, k("finds")],
    ["find-30", "🔮", "꿈 해몽가", "이야기꾼의 카드 누적 30번 찾기", 30, k("finds")],
    ["hit-1", "🌙", "딱 좋은 이야기", "이야기꾼으로 몇 명만 찾게 만들기", 1, k("tellerHits")],
    ["hit-15", "📖", "이야기 장인", "이야기꾼으로 몇 명만 찾게 만들기 누적 15번", 15, k("tellerHits")],
    ["decoy-3", "🎭", "감쪽같은 덧칠", "한 라운드에 내 카드로 표 3개 받기", 3, k("maxDecoy")],
    ["decoy-40", "🖌", "덧칠 화가", "내 카드가 받은 표 누적 40개", 40, k("decoyVotes")],
    ["score-30", "🏆", "꿈의 화첩", "한 판에 30점 이상 얻기", 30, k("maxScore")],
  ],
  "zodiac-clap": [
    ["trio-1", "👏", "첫 짝짝짝", "같은 띠 셋 모으기", 1, k("trios")],
    ["trio-30", "🏮", "축제의 단골", "짝짝짝 누적 30번", 30, k("trios")],
    ["win-1", "🏆", "축제의 주인공", "짝짝짝 십이지 첫 우승", 1, k("gamesWon")],
    ["lucky-1", "🎊", "올해의 운", "올해의 띠 셋 모으기", 1, k("luckyTrios")],
    ["self-1", "🙌", "혼자서 짝짝짝", "내 손패 세 장만으로 짝짝짝", 1, k("selfTrios")],
    ["yard-1", "🎐", "마당의 기억력", "마당 카드 세 장으로 짝짝짝", 1, k("yardTrios")],
    ["clean-1", "🧠", "꽝 없는 우승", "한 번도 꽝 없이 우승", 1, k("cleanWins")],
  ],
  "moonless-village": [
    ["win-1", "🌑", "그믐밤을 넘기다", "그믐 마을에서 첫 승리", 1, k("gamesWon")],
    ["good-5", "🌅", "마을의 수호자", "선으로 누적 5번 승리", 5, k("wonGood")],
    ["evil-3", "🎭", "거짓의 달인", "악으로 누적 3번 승리", 3, k("wonEvil")],
    ["demon-1", "👤", "어둠 그 자체", "악령으로 승리", 1, k("wonDemon")],
    ["votes-10", "✋", "날카로운 손", "악한 자에게 찬성표 누적 10번", 10, k("goodVotes")],
    ["hunter-1", "🏹", "단 한 발", "사냥꾼 화살로 악 쓰러뜨리기", 1, k("hunterHits")],
    ["chief-1", "👑", "촌장의 결단", "3명 남은 날 촌장 승리", 1, k("chiefWin")],
  ],
  "seal-breakers": [
    ["clear-1", "🔓", "첫 봉인 해제", "팀과 함께 봉인 풀기", 1, k("gamesWon")],
    ["normal-1", "🔮", "정식 해제사", "🔮 정식 봉인 풀기", 1, k("wins_normal")],
    ["hard-1", "🌋", "대마법사의 증표", "🌋 대마법사 봉인 풀기", 1, k("wins_hard")],
    ["flawless-1", "💎", "금 하나 없이", "균열 0으로 봉인 풀기", 1, k("flawless")],
    ["pairs-50", "✨", "공명 장인", "공명으로 짝 누적 50번 맞히기", 50, k("pairs")],
    ["streak-3", "🎯", "연속 적중", "한 판에 내 차례 3번 연속 공명", 3, k("maxStreak")],
    ["solo-5", "🌟", "혼자서도 척척", "단독 해제 누적 5번", 5, k("solos")],
  ],
  "tiger-pass": [
    ["win-1", "🐯", "첫 고개", "짝꿍과 함께 한 판 이기기", 1, k("gamesWon")],
    ["win-10", "⛰️", "고갯길 단골", "누적 10판 이기기", 10, k("gamesWon")],
    ["first-10", "🥇", "선두 등반가", "라운드 1등으로 나가기 누적 10번", 10, k("firstOut")],
    ["call-5", "🗣", "말한 대로", "장담 성공 누적 5번", 5, k("smallWins")],
    ["grand-1", "📣", "큰소리 친 만큼", "큰 장담 성공하기", 1, k("grandWins")],
    ["double-3", "🏔️", "쌍봉 등정", "짝꿍과 1·2등 누적 3번", 3, k("doubles")],
    ["bomb-10", "💣", "산사태 전문가", "산사태 누적 10번 터뜨리기", 10, k("bombs")],
    ["full-1000", "🏆", "정식 완주", "목표 1000점 판 이기기", 1, k("wins_1000")],
  ],
  "mind-frequency": [
    ["win-1", "📻", "첫 베스트 청취자", "마음 주파수에서 1등 하기", 1, k("gamesWon")],
    ["perfect-1", "📡", "완벽 수신", "정답과 3칸 안으로 바늘 맞히기", 1, k("perfects")],
    ["perfect-25", "🎧", "황금 귀", "완벽 수신 누적 25번", 25, k("perfects")],
    ["boost-1", "🎯", "확신의 한 방", "🎯 확신 칩을 걸고 완벽 수신", 1, k("boostPerfects")],
    ["alltuned-5", "📶", "모두의 DJ", "📶 전원 수신 보너스 누적 5번", 5, k("allTuned")],
    ["score-30", "🏆", "골든 마이크", "한 판에 30점 이상 얻기", 30, k("maxScore")],
    ["round-8", "💥", "대박 사연", "한 라운드에 8점(확신 완벽 수신) 얻기", 8, k("maxRound")],
  ],
  "robo-vacuum": [
    ["bank-1", "⚡", "첫 충전", "충전기에 먼지 비우기", 1, k("bankedDust")],
    ["bank-100", "🧹", "우리 집 청소왕", "충전기에 비운 먼지 누적 100개", 100, k("bankedDust")],
    ["full-6", "🗑️", "한 번에 꽉꽉", "먼지통 6칸을 꽉 채워 한 번에 비우기", 6, k("maxBank")],
    ["push-20", "💥", "범퍼카 본능", "다른 로봇 누적 20번 밀어내기", 20, k("pushes")],
    ["off-1", "⬇️", "계단 조심하세요", "다른 로봇을 계단으로 밀어 떨어뜨리기", 1, k("pushedOff")],
    ["sock-5", "🧦", "양말 수집가", "양말 누적 5개 빨아들이기", 5, k("socks")],
    ["clean-5", "🛡️", "안전 운전", "한 번도 안 떨어지고 끝낸 판 누적 5번", 5, k("cleanRuns")],
    ["win-1", "🏆", "청소 대회 우승", "여럿이서 최종 1등 하기", 1, k("gamesWon")],
  ],
  "rope-untangle": [
    ["solve-1", "🪢", "첫 매듭 풀기", "한 판 풀기", 1, k("solved")],
    ["solve-30", "🧶", "매듭 장인", "누적 30판 풀기", 30, k("solved")],
    ["clean-10", "💎", "군더더기 없이", "기준 수 이하로 누적 10판 풀기", 10, k("cleanSolves")],
    ["under-1", "🧠", "설계자보다 한 수 앞", "기준 수보다 적게 풀기", 1, k("underPar")],
    ["perfect-5", "⭐", "별 세 개", "⭐⭐⭐ 판 누적 5번", 5, k("perfectRounds")],
    ["stars-15", "🌟", "완벽한 연습", "한 게임(5판)에서 별 15개 모두 모으기", 15, k("maxStars")],
    ["first-10", "⚡", "가장 빠른 손", "여럿이서 가장 먼저 풀기 누적 10번", 10, k("firsts")],
    ["win-1", "🏆", "매듭장이 1등", "여럿이서 최종 1등 하기", 1, k("gamesWon")],
  ],
  "horror-elevator": [
    ["stop-1", "🛡", "첫 퇴치", "괴물 한 명 막기", 1, k("stopped")],
    ["stop-50", "🚪", "철벽 관리인", "괴물 누적 50명 막기", 50, k("stopped")],
    ["save-100", "🙂", "모두의 엘리베이터", "사람 누적 100명 태우기", 100, k("saved")],
    ["hard-10", "🔍", "매의 눈", "어려운 징후(●●●) 괴물 누적 10명 막기", 10, k("hardStops")],
    ["twin-3", "👥", "도플갱어 사냥꾼", "또 온 사람(도플갱어) 누적 3명 막기", 3, k("twinStops")],
    ["perfect-5", "🛗", "완벽한 근무", "완벽한 밤 누적 5번", 5, k("perfectNights")],
    ["clean-1", "🌅", "무사히 퇴근", "한 게임 내내 괴물을 한 명도 안 태우기", 1, k("cleanGames")],
    ["win-1", "🏆", "믿음직한 관리인", "여럿이서 최종 1등 하기", 1, k("gamesWon")],
  ],
  "torch-expedition": [
    ["win-1", "🌅", "빛을 되찾은 자", "원정 성공하기", 1, k("gamesWon")],
    ["floor-3", "🪜", "더 깊이", "3층까지 내려가기", 3, k("maxFloor")],
    ["boss-3", "🌑", "어둠 사냥꾼", "어둠을 먹는 자 누적 3번 쓰러뜨리기", 3, k("bossKills")],
    ["hit-30", "💥", "한 방의 미학", "한 번에 30 이상 피해 주기", 30, k("maxHit")],
    ["heal-300", "💖", "원정대의 생명줄", "누적 300 회복시키기", 300, k("healed")],
    ["block-1000", "🛡️", "움직이는 성벽", "누적 방어 1000 쌓기", 1000, k("blockGained")],
    ["elite-10", "💀", "정예 사냥", "정예 누적 10마리 쓰러뜨리기", 10, k("elites")],
    ["solo-1", "🕯️", "홀로 걷는 길", "혼자 원정 성공하기", 1, k("wins_1p")],
  ],
  "pin-panic": [
    ["solo-30", "⏱", "버티는 핀", "혼자 기록 도전 30초 버티기", 30, k("maxSoloSec")],
    ["solo-90", "🔥", "불굴의 핀", "혼자 기록 도전 90초 버티기", 90, k("maxSoloSec")],
    ["solo-150", "👑", "레인의 전설", "혼자 기록 도전 150초 버티기", 150, k("maxSoloSec")],
    ["close-50", "💨", "아슬아슬 장인", "공을 아슬아슬하게 누적 50번 스치기", 50, k("close")],
    ["hurdle-20", "🦘", "허들 선수", "점프로 공 누적 20번 넘기", 20, k("hurdles")],
    ["win-1", "🏆", "마지막 핀", "파티 라운드를 끝까지 버티기", 1, k("roundWins")],
    ["bowl-5", "😈", "복수의 볼러", "볼러 공으로 누적 5명 쓰러뜨리기", 5, k("bowlHits")],
  ],
  "thin-ice-party": [
    ["ko-1", "💥", "첫 풍덩", "상대를 물에 빠뜨리기", 1, k("kos")],
    ["win-1", "🏆", "마지막 생존자", "라운드를 끝까지 버티기", 1, k("roundWins")],
    ["survive-60", "⏱", "살얼음 장인", "한 라운드 60초 이상 버티기", 60, k("maxSurviveSec")],
    ["ko-3r", "🎳", "한 라운드 3풍덩", "한 라운드에 3명 빠뜨리기", 3, k("maxKosRound")],
    ["fish-10", "🐟", "얼음 낚시꾼", "물고기 누적 10마리", 10, k("fish")],
    ["vote-3", "☀️", "해빙 지휘자", "유령으로 고른 해빙에 누적 3명 빠뜨리기", 3, k("voteHits")],
    ["break-50", "🔨", "얼음 깨기 장인", "내려찍기로 얼음 누적 50칸 깨기", 50, k("tilesBroken")],
  ],
  curling: [
    ["button-1", "🎯", "첫 버튼", "아무것도 안 맞히고 버튼 위에 멈추기", 1, k("buttons")],
    ["button-10", "🥌", "버튼 장인", "버튼 누적 10번", 10, k("buttons")],
    ["double-1", "🔥", "더블 테이크아웃", "한 번에 상대 스톤 2개 이상 내보내기", 1, k("doubles")],
    ["big-end", "🏔️", "빅 엔드", "한 엔드에 3점 이상", 3, k("maxEnd")],
    ["steal-1", "🕵️", "스틸!", "해머 없이 엔드 득점", 1, k("steals")],
    ["party-20", "🎉", "파티 피플", "파티 스톤 20번 사용", 20, k("partyStones")],
    ["takeout-50", "💥", "테이크아웃 머신", "상대 스톤 누적 50개 내보내기", 50, k("takeouts")],
  ],
  alkkagi: [
    ["knock-1", "⚫", "첫 알까기", "상대 알 1개 떨어뜨리기", 1, k("knocked")],
    ["double-1", "💥", "더블킬", "한 번에 2개 이상 떨어뜨리기", 1, k("multiKnocks")],
    ["flawless-1", "🛡️", "무결점 승리", "알을 하나도 안 잃고 판 1등", 1, k("flawless")],
    ["king-3", "👑", "왕 사냥꾼", "왕알 모드에서 왕 잡기 3번", 3, k("kingKills")],
    ["knock-100", "🎯", "알까기 장인", "상대 알 누적 100개", 100, k("knocked")],
  ],
  "bowling-mayhem": [
    ["strike-1", "🎳", "첫 스트라이크", "스트라이크 1번", 1, k("strikes")],
    ["turkey-1", "🦃", "터키!", "스트라이크 3번 연속", 1, k("turkeys")],
    ["split-1", "🤯", "스플릿 처리", "스플릿을 스페어로 만들기", 1, k("splitsConverted")],
    ["club-200", "🏆", "200점 클럽", "10프레임 정식 게임에서 200점 이상", 200, k("maxScore10")],
    ["strike-100", "💯", "스트라이크 머신", "스트라이크 누적 100개", 100, k("strikes")],
    ["beat-10", "🛡️", "방해 따위", "방해받은 프레임에서 스트라이크·스페어 10번", 10, k("hazardBeaten")],
  ],
  "bumper-arena": [
    ["ko-1", "💥", "첫 KO", "상대를 섬 밖으로 떨어뜨리기", 1, k("kos")],
    ["win-1", "🏆", "최후의 1인", "라운드를 마지막까지 살아남기", 1, k("roundWins")],
    ["ko-3r", "🎳", "한 라운드 3KO", "한 라운드에 3명 떨어뜨리기", 3, k("maxKosRound")],
    ["hot-150", "🔥", "불타는 생존자", "열기 150% 이상으로 라운드 승리", 150, k("maxHeatWin")],
    ["clean-1", "🧊", "털끝 하나 안 다침", "열기 20% 미만으로 라운드 승리", 1, k("cleanWins")],
    ["pound-10", "🌋", "땅 울리기", "착지 충격파로 누적 10명 밀기", 10, k("pounds")],
    ["ko-50", "🥊", "범퍼 챔피언", "KO 누적 50번", 50, k("kos")],
  ],
  "cargo-stack": [
    ["place-1", "🏗️", "첫 화물", "컨테이너 하나 싣기", 1, k("placed")],
    ["tier-6", "🗼", "꼭대기 층", "6층에 컨테이너 싣기", 6, k("maxTier")],
    ["place-24", "💰", "한 방 화물", "한 번에 24점 이상 얻기", 24, k("maxPlace")],
    ["clean-5", "🧘", "흔들림 없는 선장", "하나도 안 잃은 항해 5번", 5, k("cleanVoyages")],
    ["glass-5", "🥚", "조심조심 배달부", "유리 컨테이너 5개 무사히 배달", 5, k("fragileSaved")],
    ["gold-10", "💎", "보물선", "귀중품 10개 싣기", 10, k("golds")],
    ["place-200", "🚢", "만선의 항해사", "컨테이너 누적 200개 싣기", 200, k("placed")],
  ],
  "island-pioneers": [
    ["region-1", "🚩", "첫 개척", "지역을 완성해 점수 받기", 1, k("regionsCompleted")],
    ["big-12", "🏞️", "대개척", "한 번의 완성으로 12점 이상", 12, k("maxRegionPoints")],
    ["lagoon-1", "🏝️", "비밀의 석호", "석호를 완성해 점수 받기", 1, k("lagoons")],
    ["quest-first-5", "📜", "의뢰 해결사", "개척 의뢰를 가장 먼저 이루기 누적 5번", 5, k("questsFirst")],
    ["set-1", "🎒", "만물상", "자원 4종 세트 완성", 1, k("sets")],
    ["contest-3", "⚔️", "땅따먹기", "남과 겹친 지역에서 다수로 이기기 누적 3번", 3, k("contestsWon")],
    ["tiles-300", "🧱", "섬 건축가", "타일 누적 300장 놓기", 300, k("tilesPlaced")],
  ],
  "hundred-tales": [
    ["tell-1", "🕯️", "첫 괴담", "괴담 하나 들려주기", 1, k("told")],
    ["chain-4", "📜", "이야기꾼", "한 번에 네 이야기 이어서 모으기", 4, k("maxChain")],
    ["story-12", "😨", "등골이 오싹", "한 번에 12점 이상 모으기", 12, k("maxStory")],
    ["perfect-1", "👻", "다섯 귀신", "다섯 귀신을 한 이야기에 모으기", 1, k("perfects")],
    ["salt-5", "🧂", "소금 뿌리는 사람", "소금 부적으로 5번 살아남기", 5, k("saltSaves")],
    ["bust-10", "😱", "귀신 자석", "누적 10번 씌기", 10, k("busts")],
    ["tell-200", "🌑", "백 개의 밤을 넘어", "괴담 누적 200개 들려주기", 200, k("told")],
  ],
  "hush-night": [
    ["bank-1", "🗝️", "첫 열쇠", "열쇠를 지하실까지 가져가기", 1, k("banked")],
    ["bank-3", "🎒", "한 번에 셋", "열쇠 3개를 한 번에 가져가기", 3, k("maxBank")],
    ["lure-1", "🪨", "저쪽이야", "내가 던진 돌로 괴물 끌기", 1, k("lured")],
    ["score-5", "🌅", "밤의 승자", "한 판에 열쇠 5개 가져가기", 5, k("maxScore")],
    ["hush-30", "🤫", "숨 참기 달인", "누적 30번 숨죽이기", 30, k("hushes")],
    ["caught-10", "😱", "괴물의 단골", "누적 10번 잡히기", 10, k("caught")],
    ["bank-50", "🕳️", "지하실 열쇠지기", "열쇠 누적 50개 가져가기", 50, k("banked")],
  ],
  "strange-corridor": [
    ["find-1", "🔍", "첫 발견", "이상 현상 하나 찾기", 1, k("found")],
    ["streak-5", "🔥", "눈썰미", "5복도 연속 정답", 5, k("maxStreak")],
    ["speed-90", "⚡", "보자마자", "속도 보너스 90 이상으로 맞히기", 90, k("maxSpeed")],
    ["clear-20", "🧘", "아무 일도 없었다", "평범한 복도 20번 통과", 20, k("cleared")],
    ["perfect-1", "🏆", "완벽한 산책", "한 판의 모든 복도 정답", 1, k("perfectGames")],
    ["find-50", "👁️", "이상 현상 수집가", "이상 현상 누적 50개 찾기", 50, k("found")],
    ["round-200", "🚪", "끝없는 복도", "복도 누적 200번 걷기", 200, k("rounds")],
  ],
  "mini-golf": [
    ["hio-1", "⛳", "홀인원!", "한 번에 컵에 넣기", 1, k("holeInOnes")],
    ["birdie-10", "🐦", "버디 사냥꾼", "버디 누적 10번", 10, k("birdies")],
    ["under-1", "🏆", "언더파", "한 게임을 파보다 적은 타수로 끝내기", 1, k("maxUnderPar")],
    ["jump-5", "🛹", "하늘을 나는 공", "점프대로 낭떠러지 넘기 누적 5번", 5, k("jumps")],
    ["windmill-10", "🌀", "풍차 타이밍", "풍차 터널 통과 누적 10번", 10, k("windmillPasses")],
    ["knock-10", "💥", "섬 밖으로!", "남의 공을 섬 밖으로 떨어뜨리기 누적 10번", 10, k("knockOffs")],
    ["hio-10", "🌟", "홀인원 장인", "홀인원 누적 10번", 10, k("holeInOnes")],
  ],
  "wobble-tower": [
    ["builder-1", "🏅", "마지막 건축가", "무너지기 직전에 마지막으로 올리기 1번", 1, k("lastBuilder")],
    ["pulls-50", "🪵", "목수의 손", "빼기 성공 누적 50번", 50, k("pulls")],
    ["perfect-10", "🧘", "숨 참고 쑥", "손놀림 95% 이상 빼기 10번", 10, k("perfectPulls")],
    ["risky-15", "😰", "외줄 타기", "빈칸 있는 층에서 빼고 버티기 15번", 15, k("riskyPulls")],
    ["tall-30", "🏗️", "하늘 찌르기", "탑을 30층 이상 쌓기", 30, k("maxLevels")],
  ],
  qplay: [
    ["mini-1", "🎙️", "첫 우승 마이크", "미니 게임 1등 1번", 1, k("miniWins")],
    ["score-400", "💯", "퀴즈 왕", "한 판 400점 이상", 400, k("maxScore")],
    ["ox-5", "⭕", "끝까지 생존", "OX 서바이벌 끝까지 살아남기 5번", 5, k("oxSurvived")],
    ["kill-10", "🚀", "명사수", "미사일로 10명 격추", 10, k("missileKills")],
    ["climb-3", "🧗", "정상 정복자", "올라올라 1등 완주 3번", 3, k("climbFirst")],
    ["correct-300", "📚", "걸어 다니는 백과사전", "누적 정답 300개", 300, k("correct")],
  ],
  "word-tower": [
    ["win-1", "🏙️", "첫 마천루", "라운드 1등 1번", 1, k("roundWins")],
    ["height-40", "🏗️", "초고층 건축가", "한 라운드 40층 이상", 40, k("maxHeight")],
    ["streak-3", "🔥", "연속 준공", "라운드 3연승", 3, k("bestStreak")],
    ["words-300", "📚", "걸어 다니는 사전", "누적 단어 300개", 300, k("words")],
    ["approved-20", "🗳️", "설득의 달인", "심사로 인정받은 단어 20개", 20, k("approvedWords")],
    ["complete-3", "🧹", "싹쓸이", "정답 모으기에서 정답을 혼자 전부 차지 3번", 3, k("completedTopics")],
  ],
  "liar-game": [
    ["escape-5", "🎭", "완벽한 위장", "라이어로 지목을 5번 피함", 5, k("liarEscapes")],
    ["guess-3", "🔍", "역전의 한 수", "들킨 뒤 제시어를 맞혀 역전 3번", 3, k("liarGuesses")],
    ["detect-20", "🕵️", "거짓말 탐지기", "라이어에게 투표 적중 20번", 20, k("correctVotes")],
    ["score-15", "🏆", "판의 지배자", "한 판 15점 이상", 15, k("maxScore")],
  ],
  telepathy: [
    ["level-5", "📡", "주파수 맞추기", "한 판에 레벨 5 통과", 5, k("maxLevel")],
    ["flawless", "🌌", "완전한 동기화", "실수 없이 마지막 레벨까지 승리", 1, k("flawlessWins")],
    ["no-star", "🧘", "번뜩임 없이", "⚡를 한 번도 안 쓰고 승리", 1, k("noStarWins")],
    ["perfect-20", "✨", "흔들림 없는 마음", "실수 없이 통과한 레벨 누적 20개", 20, k("perfectLevels")],
    ["grace-10", "⏱", "아슬아슬", "0.25초 관용 판정으로 실수를 피한 순간 10번", 10, k("graceSaves")],
  ],
  worm: [
    ["len-50", "🐛", "거대 지렁이", "길이 50 달성", 50, k("maxLength")],
    ["len-150", "🐉", "대지의 용", "길이 150 달성", 150, k("maxLength")],
  ],
  "hill-of-truth": [
    ["green-30", "🟢", "진실 탐구자", "누적 초록불 30개", 30, k("greenAnswers")],
    ["quick-3", "💡", "번뜩이는 추리", "질문 3개 이내로 정답", 1, atMost("minWinQuestions", 3)],
  ],
  perudo: [
    ["dudo-20", "🎲", "거짓말 탐지기", "\"페루도!\" 적중 20회", 20, k("dudoCorrect")],
    ["exact", "🎯", "경계 적중", "모두를 1개씩 잃게 하기", 1, k("exactHits")],
    ["comeback", "🔥", "주사위 하나의 기적", "주사위 1개에서 역전승", 1, k("oneDieComebacks")],
  ],
  dalmuti: [
    ["peon-win", "🧹", "농노의 반란", "농노로 시작해 1등", 1, k("winAsPeon")],
    ["grand-revolution", "🚩", "대혁명", "대혁명 일으키기", 1, k("grandRevolutions")],
    ["joker-finish", "🃏", "광대의 마무리", "조커로 마무리", 1, k("jokerFinishes")],
  ],
  "five-cucumbers": [
    ["one-defense", "🥒", "1의 방패", "마지막 트릭에서 1로 방어", 1, k("oneCardDefenses")],
    ["top-10", "🔝", "15의 지배자", "15 카드로 트릭 10회", 10, k("topCardTricks")],
  ],
  coyote: [
    ["coyote-20", "🐺", "코요테 사냥꾼", "\"코요테!\" 적중 20회", 20, k("coyoteCorrect")],
    ["flawless", "💖", "무결점 승리", "하트를 잃지 않고 1위", 1, k("flawlessWins")],
  ],
  "rat-a-tat-cat": [
    ["zero", "🐱", "퍼펙트 핸드", "0점 핸드 만들기", 1, k("zeroHands")],
    ["call-5", "📣", "확신의 외침", "\"랫어탯캣!\" 선언 후 1등 5회", 5, k("ratCallWins")],
  ],
  century: [
    ["gold-10", "🥇", "금화 수집가", "누적 금화 10개", 10, k("goldCoins")],
    ["fast-win", "🐫", "빠른 대상", "25라운드 안에 승리", 1, atMost("minWinRounds", 25)],
  ],
  "spot-difference": [
    ["spots-100", "🔍", "매의 눈", "누적 틀린 곳 100개", 100, k("spotsFound")],
    ["perfect", "🎯", "오답 제로", "오클릭 없는 퍼펙트 판", 1, k("perfectGames")],
    ["lv10", "🤖", "AI보다 빠른 눈", "Lv.10 봇 상대 승리", 1, k("lv10BotWins")],
  ],
  "doodle-phone": [
    ["exact", "🎯", "텔레파시", "원래 문장을 정확히 맞히기", 1, k("exactGuesses")],
    ["reactions-50", "😂", "인기 화백", "누적 반응 50개", 50, k("reactionsReceived")],
    ["drawings-30", "🖍️", "열정 화가", "그림 30장 그리기", 30, k("drawings")],
  ],
  "for-sale": [
    ["won-30", "🏰", "30번 매물의 주인", "30번 매물 보유 + 1위", 1, k("won30")],
    ["sold-30-zero", "🤦", "뼈아픈 거래", "30번 매물을 0원에 팔기", 1, k("sold30ForZero")],
  ],
  "great-legacy": [
    ["synergy-3", "🏛️", "컬렉터", "한 판에 컬렉션 3개 완성", 3, k("maxSynergies")],
    ["broke", "💸", "빈털터리", "코인 0으로 끝낸 판", 1, k("brokeGames")],
  ],
  "merge-defense": [
    ["wave-30", "🌊", "30웨이브 생존", "WAVE 30 도달", 30, k("maxWave")],
    ["rage", "😡", "광폭화 진압", "광폭화 보스·전쟁군주 처치", 1, k("rageKills")],
    ["combo-8", "⚡", "치명타 연쇄", "치명타 8콤보", 8, k("maxCritCombo")],
  ],
  "hungry-shark": [
    ["all-clear", "🦈", "미션 올클리어", "한 잠수에서 미션 모두 달성", 1, k("missionAllClears")],
    ["streak-5", "🔥", "연속 올클리어", "5연속 미션 올클리어", 5, k("maxMissionStreak")],
  ],
  "morph-hide": [
    ["survive-10", "🦎", "완벽한 변신", "끝까지 숨어 있기 누적 10번", 10, k("survives")],
    ["catch-20", "👁️", "눈썰미", "술래로 누적 20명 찾기", 20, k("catches")],
    ["sweep-3", "🧹", "한 판에 셋", "한 라운드에 3명 이상 찾기", 3, k("maxCatches")],
    ["escape-5", "🏁", "꼼꼼이 탈출", "찜 장소 탈출 누적 5번", 5, k("escapes")],
    ["decoy-10", "👯", "분신술", "분신 누적 10개 만들기", 10, k("decoys")],
  ],
  "life-skit": [
    ["life-1", "🎬", "첫 막", "인생 한 번 끝까지 살기", 1, k("lives")],
    ["life-10", "🎭", "열 번의 인생", "누적 10번 살아 보기", 10, k("lives")],
    ["best-1", "🌟", "명장면", "보너스가 큰 엔딩 보기", 1, k("bestEndings")],
    ["clean-1", "🧭", "정도를 걷다", "⚡ 지름길 없이 인생 완주", 1, k("noFast")],
    ["echo-10", "🦋", "나비효과 수집가", "나비효과 누적 10번 맞기", 10, k("echoes")],
    ["clap-20", "👏", "박수 받는 인생", "박수 누적 20번 받기", 20, k("claps")],
    ["score-120", "🏆", "잘 산 인생", "한 판 120점 이상", 120, k("maxScore")],
  ],
  "cheat-exam": [
    ["win-1", "🎓", "수석 합격", "1등 하기", 1, k("gamesWon")],
    ["catch-10", "👮", "매의 눈 감독관", "감독관으로 누적 10명 적발", 10, k("catches")],
    ["escape-10", "🕶️", "완전 범죄", "커닝하고도 안 걸린 교시 누적 10번", 10, k("escapes")],
    ["perfect-1", "💯", "만점자", "한 교시에 24점 채우기", 1, k("perfect")],
    ["toilet-10", "🚻", "화장실의 달인", "🚻 화장실 다녀와서 무사히 마친 교시 누적 10번", 10, k("toiletWins")],
    ["spotless-1", "😇", "정직상", "한 번도 커닝하지 않고 한 판 마치기", 1, k("spotlessGames")],
    ["clean-proctor-5", "⚖️", "공정한 감독", "헛짚기 없이 적발한 교시 누적 5번", 5, k("cleanProctor")],
    ["wronged-5", "😤", "억울합니다!", "결백한데 지목당해 보상받기 누적 5번", 5, k("wrongedTimes")],
  ],
  "anchor-drop": [
    ["win-1", "⚓", "1등 선장", "1등 하기", 1, k("gamesWon")],
    ["narrow-10", "🎯", "정밀 사수", "🎯 좁게로 적중 누적 10번", 10, k("narrowHits")],
    ["mind-20", "🔮", "독심술사", "앵커의 미션 맞히기 누적 20번", 20, k("guessOk")],
    ["lie-5", "🎭", "거짓말 장인", "⬆️⬇️ 미션으로 ¾ 이상을 끌고 가기 누적 5번", 5, k("bigLies")],
    ["trust-3", "🤝", "믿음의 닻", "🙂 정직 미션에서 ¾ 이상 맞히게 하기 누적 3번", 3, k("trustWins")],
    ["rock-10", "🪨", "흔들리지 않는 바위", "엉뚱한 닻에 거의 안 끌린 추정 누적 10번", 10, k("rocks")],
    ["closest-15", "🏅", "근접왕", "가장 가까운 추정 누적 15번", 15, k("closest")],
    ["score-80", "🏆", "만선", "한 판 80점 이상", 80, k("maxScore")],
  ],
  "one-letter-off": [
    ["win-1", "🔤", "첫 우승", "한 판 우승하기", 1, k("gamesWon")],
    ["win-10", "🏆", "국어 시간의 왕", "누적 10번 우승", 10, k("gamesWon")],
    ["solve-30", "📣", "정답 제조기", "정답 누적 30번", 30, k("solves")],
    ["first-5", "⚡", "보자마자", "1스텝 만에 정답 누적 5번", 5, k("firstStepSolves")],
    ["blind-10", "🎯", "짚지도 않고", "칸을 짚기 전에 정답 누적 10번", 10, k("blindSolves")],
    ["probe-30", "🔍", "족집게", "짚기 성공 누적 30번", 30, k("probeHits")],
    ["gold-5", "✏️", "골디락스 출제자", "3스텝 이후에 풀리는 문제 내기 누적 5번", 5, k("goldilocks")],
  ],
  "diamond-duel": [
    ["win-1", "⚾", "첫 승", "경기에서 이기기", 1, k("gamesWon")],
    ["win-10", "🏆", "에이스 구단", "누적 10승", 10, k("gamesWon")],
    ["hr-10", "🎆", "홈런 타자", "홈런 누적 10개", 10, k("hr")],
    ["grand-1", "💎", "그랜드 슬램", "만루 홈런 치기", 1, k("grandSlams")],
    ["walkoff-1", "🎉", "끝내기의 사나이", "끝내기 타점 올리기", 1, k("walkoffs")],
    ["sit-15", "🎯", "노림수 장인", "노린 구종을 쳐서 안타 누적 15개", 15, k("sitHits")],
    ["k-50", "🔥", "닥터 K", "탈삼진 누적 50개", 50, k("kPitched")],
    ["steal-10", "🏃", "대도", "도루 성공 누적 10번", 10, k("steals")],
    ["shutout-1", "🧱", "완봉승", "상대를 0점으로 막고 이기기", 1, k("shutouts")],
  ],
  "cctv-alibi": [
    ["catch-1", "🚔", "첫 검거", "손님으로 범인 잡기", 1, k("catches")],
    ["escape-1", "💨", "완전 범죄", "범인으로 투표에서 달아나기", 1, k("escapes")],
    ["clean-1", "🕶️", "그림자", "범인인데 한 표도 안 받고 달아나기", 1, k("cleanEscapes")],
    ["vote-20", "🎯", "매의 눈", "범인을 정확히 찍은 표 누적 20번", 20, k("correctVotes")],
    ["hit-10", "🚨", "센서 감식반", "센서 대조로 가짜 칸 누적 10번 찾기", 10, k("hits")],
    ["witness-5", "👀", "결정적 목격자", "내 기억과 영상이 어긋난 걸 누적 5번 목격", 5, k("witnessed")],
    ["full-house", "🏰", "만원 저택", "6인전에서 승리", 1, k("fullHouse")],
  ],
  "fog-manor": [
    ["solve-1", "🕯️", "첫 사건 해결", "사건을 풀어 1위 하기", 1, k("solves")],
    ["accuse-10", "⚖️", "명탐정", "고발로 사건 누적 10번 해결", 10, k("accuseSolves")],
    ["fast-1", "⚡", "자정의 추리", "시계 절반이 지나기 전에 고발로 해결", 1, k("fastSolves")],
    ["dawn-1", "🌅", "새벽의 한 수", "새벽 비밀 추리로 맞히기", 1, k("dawnSolves")],
    ["silent-1", "🤫", "말없는 탐정", "심문 한 번 없이 사건 해결", 1, k("silentSolves")],
    ["full-house", "🏰", "만원 저택", "6인전에서 사건 해결", 1, k("fullHouse")],
    ["search-50", "🔍", "현장 감식반", "현장 수색 누적 50번", 50, k("searches")],
    ["ask-100", "🗣️", "심문의 달인", "대질 심문 누적 100번", 100, k("asks")],
  ],
  "lantern-keepers": [
    ["escape-1", "🌅", "첫 새벽", "숲을 빠져나와 탈출하기", 1, k("escapes")],
    ["three-star", "🌟", "완벽한 탐험", "별 3개로 탈출", 1, k("threeStars")],
    ["shadow-1", "🌑", "그림자 숲 정복", "그림자 숲에서 탈출", 1, k("escapes_shadow")],
    ["flawless", "🕊️", "상처 하나 없이", "생명을 하나도 잃지 않고 탈출", 1, k("flawless")],
    ["disarm-10", "🛠️", "함정 해체반", "내 색 함정 누적 10개 해제", 10, k("disarms")],
    ["banish-5", "✨", "괴물 사냥꾼", "내 색 괴물 누적 5마리 퇴치", 5, k("banishes")],
    ["shard-20", "💠", "빛 수집가", "빛 조각 누적 20개 줍기", 20, k("shards")],
    ["full-party", "🏮", "다섯 등불", "5인 탐험대로 탈출", 1, k("fullParty")],
  ],
  "time-loop-heist": [
    ["clear-1", "💎", "첫 작전 성공", "작전 하나를 성공하기", 1, k("clears")],
    ["three-star", "🌟", "완벽한 루프", "별 3개로 작전 성공", 1, k("threeStars")],
    ["vault-clear", "🏛️", "대금고 털이", "4호 대금고 · 시간의 사슬 성공", 1, k("clears_grand-vault")],
    ["clean-5", "🧤", "흔적 없는 도둑", "내 자아가 역설·체포 없이 성공 5번", 5, k("cleanClears")],
    ["solo-1", "🕴️", "혼자서도 도둑단", "혼자(1인) 작전 성공", 1, k("soloClears")],
    ["gems-30", "💰", "보석 30개", "내 자아가 입금한 보석 누적 30개", 30, k("gemsBanked")],
    ["stars-30", "⭐", "별 수집가", "작전에서 받은 별 누적 30개", 30, k("stars")],
  ],
  "hide-and-seek": [
    ["home-10", "🙌", "찜의 달인", "술래 기둥까지 달려 찜 누적 10번", 10, k("homes")],
    ["survive-10", "🐦", "못 찾겠다 꾀꼬리", "끝까지 숨어 있기 누적 10번", 10, k("survives")],
    ["catch-20", "👁️", "매의 눈", "술래로 누적 20명 찾기", 20, k("catches")],
    ["sweep-1", "🧹", "싹쓸이", "한 라운드에 모두 찾아내기", 1, k("sweeps")],
    ["block-5", "🚫", "기둥 지킴이", "찜하러 뛰는 사람 막기 누적 5번", 5, k("blocks")],
    ["helper-5", "🔦", "꼬마 술래", "잡힌 뒤 직접 찾아내기 누적 5번", 5, k("helperCatches")],
    ["close-15", "💓", "심장이 쫄깃", "술래와 같은 방에서 안 들키기 누적 15번", 15, k("closeCalls")],
  ],
  "star-rummy": [
    ["rummy-1", "🎉", "첫 러미", "손의 타일을 모두 내려놓아 라운드 끝내기", 1, k("rummyOuts")],
    ["rummy-10", "🌌", "별자리 장인", "러미 누적 10번", 10, k("rummyOuts")],
    ["big-turn", "✨", "유성우", "한 차례에 타일 8장 이상 내려놓기", 8, k("maxTurnTiles")],
    ["rearrange-20", "🔀", "재배치의 달인", "테이블을 재배치한 차례 누적 20", 20, k("rearranges")],
    ["tiles-200", "🀄", "타일 200장", "내려놓은 타일 누적 200장", 200, k("tilesPlayed")],
    ["comet-10", "☄️", "혜성 사냥꾼", "혜성 누적 10장 내려놓기", 10, k("wildsPlayed")],
  ],
  "play-dead": [
    ["survive-1", "🧍", "최후의 생존자", "마지막까지 살아남아 승리", 1, k("survived")],
    ["kills-10", "🎯", "백전노장", "상대를 쓰러뜨려 진짜로 끝내기 누적 10번", 10, k("kills")],
    ["actor-15", "🎭", "명배우", "살아서 죽은 척한 라운드 누적 15", 15, k("fakeRounds")],
    ["ambush-5", "⚡", "벌떡!", "벌떡 기습 명중 누적 5번", 5, k("ambushHits")],
    ["expose-3", "🔪", "거짓말 탐지기", "확인사살로 죽은 척 폭로 3번", 3, k("exposes")],
    ["loot-20", "🎒", "시체 털이범", "탄약 뺏기로 누적 탄약 20발", 20, k("ammoLooted")],
    ["fake-win", "😏", "사실 살아있었지롱", "죽은 척하는 채로 승리", 1, k("fakeWins")],
  ],
  "one-shot": [
    ["clear-1", "🎯", "첫 명중", "스테이지 하나 클리어", 1, k("maxCleared")],
    ["clear-20", "🤠", "사격장의 전설", "20스테이지 모두 클리어", 20, k("maxCleared")],
    ["stars-30", "⭐", "별 수집가", "별 30개 모으기", 30, k("maxStars")],
    ["stars-60", "🌟", "완벽한 한 발", "별 60개 모두 모으기", 60, k("maxStars")],
    ["myosu-1", "💎", "묘수 발견", "숨은 묘수 하나 찾기", 1, k("maxMyosu")],
    ["myosu-4", "🧠", "묘수의 달인", "숨은 묘수 4개 모두 찾기", 4, k("maxMyosu")],
    ["live-10", "🔥", "손이 기억한다", "실전 모드 클리어 누적 10번", 10, k("liveClears")],
  ],
  "myosu-dojo": [
    ["clear-1", "🥋", "입문", "문제 하나 풀기", 1, k("maxCleared")],
    ["clear-35", "🏯", "도장 깨기", "35문제 모두 풀기", 35, k("maxCleared")],
    ["stars-50", "⭐", "별 수집가", "별 50개 모으기", 50, k("maxStars")],
    ["stars-105", "🌟", "사범", "별 105개 모두 모으기", 105, k("maxStars")],
    ["chess-45", "♟️", "메이트 장인", "체스 문제 별 45개 모두", 45, k("maxChessStars")],
    ["cue-18", "🎱", "한 큐의 달인", "당구 문제 별 18개 모두", 18, k("maxCueStars")],
    ["flick-27", "🥏", "손끝의 물리학", "알까기·컬링 별 27개 모두", 27, k("maxFlickStars")],
    ["domino-15", "🔔", "최소의 설계", "도미노 문제 별 15개 모두", 15, k("maxDominoStars")],
  ],
  "prism-five": [
    ["clear-1", "🦸", "첫 출동", "스테이지 하나 클리어", 1, k("clears")],
    ["final", "👑", "암흑제국 격멸", "FINAL 스테이지 클리어", 1, k("finalClears")],
    ["combo-50", "💥", "50 HITS", "한 번에 50콤보", 50, k("maxCombo")],
    ["s-grade", "⭐", "S랭크 히어로", "S 등급으로 클리어", 1, k("sGrades")],
    ["no-death", "🛡️", "무결점 변신", "변신 해제 없이 클리어", 1, k("noDeathClears")],
    ["perfect-30", "✨", "섬광의 달인", "섬광 회피 누적 30회", 30, k("perfectDodges")],
  ],
  "crab-survival": [
    ["first", "👑", "게들의 왕", "1등으로 살아남기", 1, k("firsts")],
    ["kills-10", "🦀", "집게 폭풍", "한 판에 10마리 처치", 10, k("maxKills")],
  ],
};

const cache = new Map<string, Achievement[]>();

export function achievementsFor(gameId: string): Achievement[] {
  let list = cache.get(gameId);
  if (!list) {
    list = [...commonSpecs(gameId), ...(GAME_SPECS[gameId] ?? [])].map(([key, emoji, title, desc, goal, value]) => ({
      id: `${gameId}:${key}`,
      gameId,
      emoji,
      title,
      desc,
      goal,
      value,
    }));
    cache.set(gameId, list);
  }
  return list;
}

export interface AchievementStatus extends Achievement {
  progress: number;
  unlocked: boolean;
}

export function evaluateAchievements(gameId: string, totals: StatTotalsRecord | null | undefined): AchievementStatus[] {
  return achievementsFor(gameId).map((a) => {
    const raw = totals ? a.value(totals) : 0;
    const progress = Math.max(0, Math.min(a.goal, Number.isFinite(raw) ? raw : 0));
    return { ...a, progress, unlocked: progress >= a.goal };
  });
}

/** Achievements that `after` has and `before` didn't — for the post-game card. */
export function newlyUnlocked(gameId: string, before: StatTotalsRecord | null, after: StatTotalsRecord | null): AchievementStatus[] {
  const was = new Set(evaluateAchievements(gameId, before).filter((a) => a.unlocked).map((a) => a.id));
  return evaluateAchievements(gameId, after).filter((a) => a.unlocked && !was.has(a.id));
}

/** Game ids that have achievements, in registry order (playable only). */
export const ACHIEVEMENT_GAME_IDS = GAME_REGISTRY.filter((g) => g.playable).map((g) => g.id);
