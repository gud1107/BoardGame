/**
 * Game-specific detail stats carried in `GameSelfResult.details`.
 *
 * Merge rule (mirrored by `merge_stat_details()` in supabase/player_stats.sql
 * — keep the two in sync): keys starting with `max` keep the highest value,
 * keys starting with `min` keep the lowest, every other key is summed.
 * Values are non-negative numbers.
 */
import { RP_GAIN_KEY, rpFromDetails, tierOf } from "./rankTier";
export type StatDetails = Record<string, number>;

export function mergeStatDetails(base: StatDetails | undefined, delta: StatDetails | undefined): StatDetails {
  const out: StatDetails = { ...(base ?? {}) };
  for (const [key, value] of Object.entries(delta ?? {})) {
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const prev = out[key];
    if (key.startsWith("max")) out[key] = Math.max(prev ?? value, value);
    else if (key.startsWith("min")) out[key] = Math.min(prev ?? value, value);
    else out[key] = (prev ?? 0) + value;
  }
  return out;
}

interface DetailRow {
  label: string;
  value: (d: StatDetails, played: number) => string | null;
}

const n = (v: number | undefined) => (v ?? 0).toLocaleString("ko-KR");
const ratio = (hit: number | undefined, total: number | undefined) =>
  total ? `${Math.round(((hit ?? 0) / total) * 100)}% (${n(hit)}/${n(total)})` : null;
const avg = (sum: number | undefined, count: number, digits = 1) =>
  count > 0 && sum !== undefined ? (sum / count).toFixed(digits) : null;

const waves3 = (...v: (number | undefined)[]) => (v.some((x) => x) ? v.map((x) => (x ? `W${n(x)}` : "-")).join(" · ") : null);

/** One-line headline per 1-player game for the /stats 솔로 기록 table. */
export const SOLO_HEADLINE: Record<string, (d: StatDetails) => string> = {
  "hungry-shark": (d) => `최고 ${n(d.maxScore)}점 · 🔥 최고 연속 올클리어 ${n(d.maxMissionStreak)}회`,
  "crab-survival": (d) => `최고 ${n(d.maxScore)}점 · 👑 1등 ${n(d.firsts)}회${d.minRank !== undefined ? ` · 최고 ${n(d.minRank)}위` : ""}`,
  "prism-five": (d) => `최고 ${n(d.maxScore)}점 · STAGE ${n(d.maxStage)} · 최대 ${n(d.maxCombo)}콤보`,
  "one-shot": (d) => `⭐ ${n(d.maxStars)}/60 · 클리어 ${n(d.maxCleared)}/20 · 💎 묘수 ${n(d.maxMyosu)}`,
  "myosu-dojo": (d) => `⭐ ${n(d.maxStars)}/105 · 클리어 ${n(d.maxCleared)}/35 · ⭐⭐⭐ ${n(d.maxPerfect)}`,
};

/** What /stats shows per game — only games listed here have a detail panel. */
export const STAT_DETAIL_ROWS: Record<string, DetailRow[]> = {
  "peddler-road": [
    { label: "최종 우승 / 최고 명성", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🪙 판매 건수 · 판매 명성 · 한 건 최고 · 한 차례 최고", value: (d) => `${n(d.sales)} · ${n(d.saleFame)} · ${n(d.maxSale)} · ${n(d.maxTurnFame)}` },
    { label: "🐎 3칸 판매 · 🎉 장날 판매 · 🩴 걸은 발", value: (d) => `${n(d.farSales)} · ${n(d.fairSales)} · ${n(d.steps)}` },
    { label: "🛒 특산물 · 도구 · 📜 증서 구입 · 📒 정리", value: (d) => `${n(d.goodsBought)} · ${n(d.toolsBought)} · ${n(d.deeds)} · ${n(d.trashed)}` },
  ],
  "cipher-words": [
    { label: "팀 승리 / 암호관 승리 (암호관 판)", value: (d) => `${n(d.gamesWon)} / ${n(d.masterWins)} (${n(d.masterGames)})` },
    { label: "🕵️ 보낸 힌트 · 힌트로 찾은 요원 · 한 힌트 최고", value: (d) => `${n(d.clues)} · ${n(d.clueHits)} · ${n(d.maxClueHit)}명` },
    { label: "🔎 맞힘 · 헛짚음 · 🗝️ 열쇠 · 💣 폭탄", value: (d) => `${n(d.correct)} · ${n(d.wrong)} · ${n(d.vaults)} · ${n(d.bombs)}` },
  ],
  "hanyang-walls": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🏯 마을 1등 · 🛤️ 길 1등 · 🧱 최대 마을", value: (d) => `${n(d.walls)} · ${n(d.roads)} · ${n(d.maxWall)}칸` },
    { label: "🚩 깃발 꽂기 (깃발로 1등) · 🏮 한 구역 최고", value: (d) => `${n(d.banners)} (${n(d.bannerWins)}) · ${n(d.maxPayout)}점` },
    { label: "🪨 놓은 타일 · ✅ 완성 정산 · 🏁 미완성 정산", value: (d) => `${n(d.tiles)} · ${n(d.closedPoints)} · ${n(d.openPoints)}` },
  ],
  "great-legacy": [
    { label: "최고 점수", value: (d) => n(d.maxScore) },
    { label: "평균 점수", value: (d, played) => avg(d.totalScore, played) },
    { label: "최고가 낙찰", value: (d) => `${n(d.maxWinningBid)}코인` },
    {
      label: "투자 효율 (자산점수 ÷ 낙찰가)",
      value: (d) => (d.totalPaid ? `${((d.totalAssetScore ?? 0) / d.totalPaid).toFixed(2)}점/코인` : null),
    },
    { label: "완성한 컬렉션", value: (d) => `${n(d.synergies)}개 (한 판 최고 ${n(d.maxSynergies)}개)` },
    { label: "초대형호재 / 악재 맞은 자산", value: (d) => `${n(d.boosted)} / ${n(d.crashed)}` },
    { label: "상장폐지·반대매매로 잃은 자산", value: (d) => n(d.delisted) },
    { label: "코인 0으로 끝낸 판 (파산)", value: (d) => n(d.brokeGames) },
  ],
  "bluff-roulette": [
    { label: "\"거짓말!\" 적중률", value: (d) => ratio(d.liarCorrect, d.liarCalls) },
    { label: "들킨 거짓말 / 거짓 선언", value: (d) => `${n(d.liesCaught)} / ${n(d.liesTold)}` },
    { label: "방아쇠 생존 / 당긴 방아쇠", value: (d) => `${n(d.survivedPulls)} / ${n(d.triggerPulls)}` },
    { label: "한 판 최다 생존 방아쇠", value: (d) => n(d.maxPullsSurvived) },
    { label: "방아쇠 없이 1위", value: (d) => n(d.flawlessWins) },
    { label: "해골 발동", value: (d) => n(d.skullTriggers) },
  ],
  "tavern-brawl": [
    {
      label: "🏆 랭크",
      value: (d) => (d[RP_GAIN_KEY] === undefined ? null : `${tierOf(rpFromDetails(d)).tier.emoji} ${tierOf(rpFromDetails(d)).tier.name} · ${n(rpFromDetails(d))} RP`),
    },
    { label: "1위 / 4위 안", value: (d) => `${n(d.firstPlaces)} / ${n(d.topFour)}` },
    { label: "황금 유닛", value: (d) => n(d.triples) },
    { label: "전투 승리", value: (d) => n(d.combatWins) },
    { label: "여관 6등급 도달", value: (d) => n(d.tier6) },
    { label: "준 피해 합계", value: (d) => n(d.damageDealt) },
  ],
  "god-life-planner": [
    { label: "한 판 최고 점수", value: (d) => n(d.maxScore) },
    { label: "인생 목표 달성", value: (d) => n(d.goalsMet) },
    { label: "만든 습관", value: (d) => n(d.habitsFormed) },
    { label: "붕괴 없는 일주일", value: (d) => n(d.flawlessWeeks) },
    { label: "약속 성사 / 기회 카드", value: (d) => `${n(d.matches)} / ${n(d.opportunities)}` },
  ],
  chess: [
    { label: "체크메이트 승 / 빠른 메이트", value: (d) => `${n(d.mateWins)} / ${n(d.quickMates)}` },
    { label: "수 / 체크", value: (d) => `${n(d.moves)} / ${n(d.checks)}` },
    { label: "잡은 기물 (한 판 최다)", value: (d) => `${n(d.captures)}개 (${n(d.maxCaptures)})` },
    { label: "캐슬링 / 앙파상", value: (d) => `${n(d.castles)} / ${n(d.enPassants)}` },
    { label: "승진 (언더프로모션)", value: (d) => `${n(d.promotions)} (${n(d.underPromotions)})` },
  ],
  "windup-pretend": [
    { label: "🚪 탈출 · ⏰ 안 들킴 / 인형 라운드", value: (d) => `${n(d.escapes)} · ${n(d.survived)} / ${n(d.dollRounds)}` },
    { label: "🍬 별사탕 · 🤹 장난 (못 참고 터짐)", value: (d) => `${n(d.candies)} · ${n(d.gags)} (${n(d.bursts)})` },
    { label: "🗝️ 찾아냄 · 헛다리 / 시계공 라운드 (모두 잡음)", value: (d) => `${n(d.catches)} · ${n(d.wrong)} / ${n(d.keeperRounds)} (${n(d.sweeps)})` },
    { label: "🧺 들킴 · 🎭 바람잡이", value: (d) => `${n(d.caught)} · ${n(d.pranks)}` },
    { label: "🏆 한 판 최고 점수", value: (d) => `${n(d.maxScore)}점` },
  ],
  "tagger-among-us": [
    { label: "🏃 탈출 / 도망자 판 (한 번도 안 얼고)", value: (d) => `${n(d.escapes)} / ${n(d.runnerGames)} (${n(d.cleanEscapes)})` },
    { label: "🧧 봉인 · 🫱 땡! · ❄ 얼음", value: (d) => `${n(d.seals)} · ${n(d.thaws)} · ${n(d.frozen)}` },
    { label: "🧂 소금 명중 / 뿌림 (변장 들춤 · 친구 맞힘)", value: (d) => `${n(d.saltHits)} / ${n(d.salts)} (${n(d.unmasks)} · ${n(d.friendly)})` },
    { label: "👹 술래 승 / 술래 판 (전원 저지)", value: (d) => `${n(d.taggerWins)} / ${n(d.taggerGames)} (${n(d.sweeps)})` },
    { label: "❄ 얼린 횟수 (한 판 최다) · 👣 걷어참", value: (d) => `${n(d.catches)} (${n(d.maxCatches)}) · ${n(d.kicks)}` },
    { label: "⏱ 가장 빠른 탈출", value: (d) => (d.minEscapeSec !== undefined ? `${n(d.minEscapeSec)}초` : "-") },
  ],
  "mannequin-mall": [
    { label: "🚪 탈출 / 팀 승리 (전원 무사 S)", value: (d) => `${n(d.escapes)} / ${n(d.teamWins)} (${n(d.perfect)})` },
    { label: "⚡ 퓨즈 찾음 / 꽂음 · 뒤진 상자", value: (d) => `${n(d.fuseFound)} / ${n(d.fusePlaced)} · ${n(d.searches)}` },
    { label: "👁 붙들어 둔 시간 · 🔦 쓰러뜨림 · 🛡 동료 구함", value: (d) => `${n(d.stareSec)}초 · ${n(d.topples)} · ${n(d.saves)}` },
    { label: "📸 플래시 (드러냄) · 🎀 묶음 (그냥 마네킹)", value: (d) => `${n(d.flashes)} (${n(d.revealed)}) · ${n(d.binds)} (${n(d.decoys)})` },
    { label: "✚ 풀어 준 동료 · 붙잡힘", value: (d) => `${n(d.revives)} · ${n(d.downs)}` },
    { label: "⏱ 가장 빠른 탈출 · 🔦 혼자 탈출 · 💀 악몽 탈출", value: (d) => `${d.minEscapeSec !== undefined ? `${n(d.minEscapeSec)}초` : "-"} · ${n(d.soloEscapes)} · ${n(d.nightmareEscapes)}` },
  ],
  "possession-night": [
    { label: "🏆 승리 · 🧿 퇴마사 승/판 · 👻 원귀 승/판", value: (d) => `${n(d.wins)} · ${n(d.hunterWins)}/${n(d.hunterGames)} · ${n(d.ghostWins)}/${n(d.ghostGames)}` },
    { label: "🪆 찾음 / 태움 · 뒤진 곳 · 🏮 등잔", value: (d) => `${n(d.cursesFound)} / ${n(d.burned)} · ${n(d.searches)} · ${n(d.lanterns)}` },
    { label: "💧 성수 맞힘/뿌림 · 🍵 청심환 · ✚ 퇴마해 줌", value: (d) => `${n(d.waterHits)}/${n(d.waters)} · ${n(d.teas)} · ${n(d.revives)}` },
    { label: "👻 빙의당함 · 😱 공황 · 🔥 의식 곁", value: (d) => `${n(d.possessed)} · ${n(d.panics)} · ${n(d.ritualSec)}초` },
    { label: "👻 원귀: 빙의 · 🗣️ 속삭임 · 💥 덜컹 · 👁️ 현신 · 💧 맞음", value: (d) => `${n(d.possessions)} · ${n(d.whispers)} · ${n(d.slams)} · ${n(d.manifests)} · ${n(d.hits)}` },
    { label: "⏱ 가장 빠른 승리", value: (d) => (d.minWinSec !== undefined ? `${n(d.minWinSec)}초` : "-") },
  ],
  "hushed-ward": [
    { label: "🚪 탈출 / 팀 승리 (전원 무사 S)", value: (d) => `${n(d.escapes)} / ${n(d.teamWins)} (${n(d.perfect)})` },
    { label: "🧧 부적 찾음 / 붙임 · 뒤진 서랍", value: (d) => `${n(d.talFound)} / ${n(d.talPlaced)} · ${n(d.searches)}` },
    { label: "😱 쫓김 / 붙잡힘 · 🧿 타 버린 부적", value: (d) => `${n(d.hunted)} / ${n(d.downs)} · ${n(d.charmsBurnt)}` },
    { label: "✚ 일으킨 동료 · 🔔 들키지 않고 넘긴 종", value: (d) => `${n(d.revives)} · ${n(d.hushOk)}` },
    { label: "🍾 던진 약병 / 💊 진정제", value: (d) => `${n(d.bottles)} / ${n(d.pills)}` },
    { label: "⏱ 가장 빠른 탈출 · 🔦 혼자 탈출 · 💀 악몽 탈출", value: (d) => `${d.minEscapeSec !== undefined ? `${n(d.minEscapeSec)}초` : "-"} · ${n(d.soloEscapes)} · ${n(d.nightmareEscapes)}` },
  ],
  "rope-climbers": [
    { label: "🚩 완등 (⭐⭐⭐ · 🌋 화산)", value: (d) => `${n(d.summits)} (${n(d.stars3)} · ${n(d.volcano)})` },
    { label: "🧗 선등 / 💪 끌어올림", value: (d) => `${n(d.leadM)}m / ${n(d.haulM)}m` },
    { label: "🪢 받아냄 / 줄 덕에 삶", value: (d) => `${n(d.catches)} / ${n(d.saved)}` },
    { label: "😵 손 놓침 / 🪨 낙석 맞음 / 💥 팀 추락", value: (d) => `${n(d.slips)} / ${n(d.rockHits)} / ${n(d.falls)}` },
    { label: "⭐ 별 · 📍 최고 높이", value: (d) => `${n(d.stars)}개 · ${n(d.maxAlt)}m` },
    { label: "🪢 줄에 매달린 시간", value: (d) => `${n(d.hangSec)}초` },
  ],
  "beat-mayhem": [
    { label: "🎵 친 곡 / 🏆 곡 1등", value: (d) => `${n(d.songs)} / ${n(d.roundWins)}` },
    { label: "퍼펙트 / 그레이트 / 굿 / 미스", value: (d) => `${n(d.perfects)} / ${n(d.greats)} / ${n(d.goods)} / ${n(d.misses)}` },
    { label: "🔥 최대 콤보 · ✨ 풀 콤보", value: (d) => `${n(d.maxCombo)} · ${n(d.fullCombos)}곡` },
    { label: "🎯 한 곡 최고 정확도", value: (d) => `${n(d.maxAcc)}%` },
    { label: "⚡ 쏜 장난 / 🛡 막음 / 😵 걸림", value: (d) => `${n(d.pranksSent)} / ${n(d.pranksBlocked)} / ${n(d.pranksTaken)}` },
  ],
  "billiards-party": [
    { label: "🎱 넣은 공 (⭐9 · ×2)", value: (d) => `${n(d.pots)} (${n(d.golds)} · ${n(d.luckyPots)})` },
    { label: "🔥 최다 연속 득점 · 한 번에 최다", value: (d) => `${n(d.bestRun)}타 · ${n(d.bestShot)}개` },
    { label: "🎯 캐롬 / 🌈 쓰리쿠션", value: (d) => `${n(d.caroms)} / ${n(d.threeCushions)}` },
    { label: "❌ 반칙 (흰 공 빠짐)", value: (d) => `${n(d.fouls)} (${n(d.scratches)})` },
    { label: "🏆 판 1등 · 친 횟수", value: (d) => `${n(d.rackWins)} · ${n(d.shots)}타` },
  ],
  "domino-chain": [
    { label: "🔔 울린 종 (가운데 큰 종)", value: (d) => `${n(d.bells)} (${n(d.bigBells)})` },
    { label: "🦝 가로챈 도미노", value: (d) => `${n(d.steals)}개` },
    { label: "🁢 쓰러뜨림 · 최장 사슬", value: (d) => `${n(d.toppled)} · ${n(d.maxChain)}개` },
    { label: "🏁 최장 보너스 / 💣 폭탄", value: (d) => `${n(d.longest)} / ${n(d.bombs)}` },
    { label: "🧱 세운 도미노 · 🔀 · 벽", value: (d) => `${n(d.placed)} · ${n(d.splits)} · ${n(d.walls)}` },
    { label: "🏆 라운드 1등 · 최고 라운드", value: (d) => `${n(d.roundWins)} · ${n(d.bestRound)}점` },
  ],
  "snowball-fort": [
    { label: "🏆 팀 승리 / 이긴 라운드", value: (d) => `${n(d.matchWins)} / ${n(d.roundWins)}` },
    { label: "🎯 맞힘 / 던짐 · ❄️ 얼림", value: (d) => `${n(d.hits)} / ${n(d.throws)} · ${n(d.freezes)}` },
    { label: "☃️ 눈사람 명중 · 🏁 마무리", value: (d) => `${n(d.snowmanHits)} · ${n(d.finishers)}` },
    { label: "🧱 세운 벽 / 부순 벽", value: (d) => `${n(d.walls)} / ${n(d.wallBreaks)}` },
    { label: "🌈 포물선 명중 · 🥶 얼음", value: (d) => `${n(d.lobHits)} · ${n(d.frozen)}` },
    { label: "⛄ 뭉친 눈덩이 · 🍫 아이템 · 🌟 MVP", value: (d) => `${n(d.gathered)} · ${n(d.items)} · ${n(d.mvps)}` },
  ],
  "parcel-panic": [
    { label: "📦 실은 상자 (점수) · 🔥 최고 연속", value: (d) => `${n(d.loads)} (${n(d.loadValue)}) · ${n(d.bestStreak)}` },
    { label: "🤝 협동 클리어 · ★3 · 최고 팀 점수", value: (d) => `${n(d.coopClears)} · ${n(d.threeStars)} · ${n(d.maxTeamScore)}` },
    { label: "🎯 슛 / 던지기 · 🙌 받기 · 🔍 스캔", value: (d) => `${n(d.shots)} / ${n(d.throws)} · ${n(d.catches)} · ${n(d.scans)}` },
    { label: "🛋️ 둘이서 · ⚡ 시간 안 · 🚚 가득 채움", value: (d) => `${n(d.heavyDuo)} · ${n(d.expressOnTime)} · ${n(d.fullTrucks)}` },
    { label: "🥚 깨뜨림·녹임 · 🚜 지게차 · ⚔️ 들이받기 / 당함", value: (d) => `${n(d.breaks)} · ${n(d.forkHits)} · ${n(d.knocks)} / ${n(d.knocked)}` },
  ],
  "pocha-panic": [
    { label: "🍽️ 서빙 (매출) · 💰 팁 · 🔥 최고 연속", value: (d) => `${n(d.serves)} (${n(d.serveValue)}) · ${n(d.tips)} · ${n(d.bestStreak)}` },
    { label: "🤝 ★1 이상 · ★3 · 최고 팀 매출", value: (d) => `${n(d.coopClears)} · ${n(d.threeStars)} · ${n(d.maxTeamScore)}` },
    { label: "🔪 손질 · 🍳 조리 · 🍽️ 담기 · 🧽 설거지", value: (d) => `${n(d.chops)} · ${n(d.cooks)} · ${n(d.plated)} · ${n(d.washes)}` },
    { label: "🎯 골인 / 던지기 · 🙌 받기 · 🧯 소화 · 🐈 고양이 쫓기", value: (d) => `${n(d.goals)} / ${n(d.throws)} · ${n(d.catches)} · ${n(d.extinguished)} · ${n(d.catChases)}` },
  ],
  "toy-room-race": [
    { label: "🏁 레이스 1등 / 레이스 수 · 🏆 그랑프리 우승", value: (d) => `${n(d.raceWins)} / ${n(d.races)} · ${n(d.gpWins)}` },
    { label: "⏱ 가장 빠른 랩", value: (d) => (d.minLapCs ? `${Math.floor(d.minLapCs / 6000)}:${((d.minLapCs % 6000) / 100).toFixed(2).padStart(5, "0")}` : null) },
    { label: "⬆️ 추월 · 🚀 출발 부스트 (시동 꺼짐)", value: (d) => `${n(d.passes)} · ${n(d.rockets)} (${n(d.stalls)})` },
    { label: "🌀 드리프트 부스트 (2단) · ✨ 완벽한 착지", value: (d) => `${n(d.driftBoosts)} (${n(d.bigDrifts)}) · ${n(d.perfectLands)}` },
    { label: "🎁 아이템 · 🎯 맞힘 / 💫 맞음 · 🫧 막음", value: (d) => `${n(d.items)} · ${n(d.hits)} / ${n(d.spun)} · ${n(d.blocked)}` },
    { label: "🧸 장난감 투하 / 선두 명중 · 🧱 박음", value: (d) => `${n(d.toyDrops)} / ${n(d.toyHits)} · ${n(d.crashes)}` },
  ],
  "finders-keepers": [
    { label: "🧺 넣은 값 (개수) · 한 번 최고", value: (d) => `${n(d.depositValue)} (${n(d.deposits)}) · ${n(d.bestRun)}점` },
    { label: "🧸 바닥 줍기 · ✂️ 가로채기 (값)", value: (d) => `${n(d.picks)} · ${n(d.snatches)} (${n(d.snatchedValue)})` },
    { label: "😱 가로채기 당함 (값) · 😭 줄에 남김", value: (d) => `${n(d.lost)} (${n(d.lostValue)}) · ${n(d.wastedValue)}` },
    { label: "🌈 세트 보너스 · 🏷️ 타임세일 덤 · 🎖 목표", value: (d) => `${n(d.setBonus)} · ${n(d.saleBonus)} · ${n(d.goalsWon)}` },
    { label: "🔥 털기 / 털림 · ✂️ 줄 끊기 · 🤝 넘기기", value: (d) => `${n(d.loots)} / ${n(d.looted)} · ${n(d.cuts)} · ${n(d.passes)}` },
    { label: "🏆 트로피 · 💣 떠넘김 / 펑", value: (d) => `${n(d.trophies)} · ${n(d.bombPasses)} / ${n(d.bombBooms)}` },
  ],
  "crown-thief": [
    { label: "👑 왕관 쓴 시간 합 · 한 번 최장", value: (d) => `${n(d.crownSec)}초 · ${n(d.bestReignSec)}초` },
    { label: "🦹 뺏기 / 뺏김 / 바닥 줍기", value: (d) => `${n(d.steals)} / ${n(d.lost)} / ${n(d.pickups)}` },
    { label: "💨 돌진 (박치기) · 📣 호령 (밀침)", value: (d) => `${n(d.dashes)} (${n(d.dashHits)}) · ${n(d.roars)} (${n(d.roarHits)})` },
    { label: "☁️ 떨어짐 (혼자) / 💥 떨어뜨림 (왕)", value: (d) => `${n(d.falls)} (${n(d.selfFalls)}) / ${n(d.kos)} (${n(d.kingKos)})` },
    { label: "🎁 아이템 · 🍌 미끄러뜨림 · 🌀 점프대", value: (d) => `${n(d.items)} · ${n(d.bananaHits)} · ${n(d.padJumps)}` },
    { label: "💀 저주 쌓인 시간 · 저주 모드 1등", value: (d) => `${n(d.curseSec)}초 · ${n(d.curseWins)}` },
  ],
  "bullet-parcel": [
    { label: "🏆 1등 · ⏱ 최장 생존 · 혼자 버티기 최고", value: (d) => `${n(d.wins)} · ${n(d.maxSurviveSec)}초 · ${n(d.maxSoloSec)}초` },
    { label: "📦 발송 (보낸 공격력) · 🚛 컨테이너", value: (d) => `${n(d.sent)} (${n(d.starsSent)}) · ${n(d.containers)}` },
    { label: "↩️ 반송 (지운 공격력) · 🚚 받은 택배", value: (d) => `${n(d.offsets)} (${n(d.offsetStars)}) · ${n(d.received)}` },
    { label: "📷 배송 완료 (한 판 최다) · 💧 생수 · 나른 무게", value: (d) => `${n(d.delivered)}건 (${n(d.maxDelivered)}) · ${n(d.heavy)} · ${n(d.kg)}kg` },
    { label: "🔕 부재중 · 💔 파손 · 📞 미배송 (클레임)", value: (d) => `${n(d.absents)} · ${n(d.broken)} · ${n(d.missed)} (${n(d.claims)})` },
    { label: "💥 KO · 🤕 맞음 · ✨ 스침 · 🫧", value: (d) => `${n(d.kos)} · ${n(d.hits)} · ${n(d.grazes)} · ${n(d.bubbles)}` },
    { label: "👻 유령 돌풍 (맞힘)", value: (d) => `${n(d.gusts)} (${n(d.gustHits)})` },
  ],
  "lifeboat-rush": [
    { label: "🛟 살아남은 라운드 / 참가 · 한 판 최다", value: (d) => `${n(d.survived)} / ${n(d.rounds)} · ${n(d.maxSurvived)}` },
    { label: "🏆 1등 (서바이벌 · 목숨 · 점수전) · 🏁 결승", value: (d) => `${n(d.wins)} (${n(d.survivalWins)} · ${n(d.livesWins)} · ${n(d.scoreWins)}) · ${n(d.finals)}` },
    { label: "🔒 잠금 · 🚌 막차 · ⏱️ 아슬아슬 · 💯 무실수", value: (d) => `${n(d.locks)} · ${n(d.lastIn)} · ${n(d.clutch)} · ${n(d.perfect)}` },
    { label: "🤚 밀치기 (맞힘) · 밀어냄 · 💫 밀쳐짐", value: (d) => `${n(d.pushes)} (${n(d.pushHits)}) · ${n(d.kickOuts)} · ${n(d.shoved)}` },
    { label: "👊 공격 (맞힘) · 눕힘 · 🤕 넘어짐 · 🩹 붕대", value: (d) => `${n(d.punches)} (${n(d.punchHits)}) · ${n(d.downs)} · ${n(d.knocked)} · ${n(d.heals)}` },
    { label: "⭐ 흥 · 🕳️ 구멍 보트 · 🐦 예측 (적중)", value: (d) => `${n(d.danceSec)}초 · ${n(d.leaks)} · ${n(d.bets)} (${n(d.betWins)})` },
  ],
  "bomb-range": [
    { label: "🏁 작전 성공 · 해체한 보스 · ✂ 마지막 전선", value: (d) => `${n(d.clears)} · ${n(d.stagesCleared)} · ${n(d.lastCuts)}` },
    { label: "🧯 해체 · ⏱️ 간발 · ⛓ 쌍둥이", value: (d) => `${n(d.defuses)} · ${n(d.clutch)} · ${n(d.twins)}` },
    { label: "🎯 명중 / 발사 · 🎈 풍선 친구", value: (d) => `${n(d.hits)} / ${n(d.shots)} · ${n(d.civHits)}` },
    { label: "✂ 전선 (순서 틀림) · 🎁 보너스 · 💥 폭발탄 해체", value: (d) => `${n(d.wires)} (${n(d.wrongWires)}) · ${n(d.items)} · ${n(d.blastKills)}` },
  ],
  "cloud-squadron": [
    { label: "🏁 원정 성공 · 돌파한 스테이지 · 보스 격파", value: (d) => `${n(d.clears)} · ${n(d.stagesCleared)} · ${n(d.bossKills)}` },
    { label: "💥 격추 · 💚 동료 부활 · 🪂 격추당함", value: (d) => `${n(d.kills)} · ${n(d.revives)} · ${n(d.downs)}` },
    { label: "✨ 스침 · ★ 궁극기 (합동) · ⚡ 스킬", value: (d) => `${n(d.grazes)} · ${n(d.ults)} (${n(d.combos)}) · ${n(d.skills)}` },
    { label: "🛡 무피격 원정 성공 · 🎁 아이템", value: (d) => `${n(d.noHitClears)} · ${n(d.items)}` },
  ],
  "lightning-pair": [
    { label: "⚡ 가장 빠른 짝 · 평균", value: (d) => `${d.minRt !== undefined ? `${(d.minRt / 1000).toFixed(2)}초` : "-"} · ${d.claims ? `${((d.rtSum ?? 0) / d.claims / 1000).toFixed(2)}초` : "-"}` },
    { label: "🃏 찾은 짝 · ✨ 1초 안 · 🌟 번개 카드", value: (d) => `${n(d.claims)} · ${n(d.swift)} · ${n(d.goldens)}` },
    { label: "❄️ 틀림 · 😣 아깝게 늦음 · 🔥 최고 연속", value: (d) => `${n(d.wrong)} · ${n(d.close)} · ${n(d.maxStreak)}` },
    { label: "🏆 우승 (⚡ 쟁탈전 · 🎯 떨이전)", value: (d) => `${n(d.wins)} (${n(d.grabWins)} · ${n(d.dumpWins)})` },
  ],
  "trick-shot": [
    { label: "🎪 스테이지 · 평균 점수 · ✅ 클리어 · 🤐 못 냄", value: (d) => `${n(d.stages)} · ${d.stages ? Math.round(d.pointSum / d.stages) : "-"}점 · ${n(d.clears)} · ${n(d.skips)}` },
    { label: "🎯 명중 / 발사 · 💀 헤드샷 · 🛟 구출 · ⚠️ 아군 사격", value: (d) => `${n(d.hits)} / ${n(d.shots)} · ${n(d.heads)} · ${n(d.saves)} · ${n(d.oops)}` },
    { label: "🪢 · 🍎 · 🥫 · 🤠 · 🍉 · 🛸 클리어", value: (d) => [d.clear_rescue, d.clear_pipes, d.clear_juggle, d.clear_saloon, d.clear_fruit, d.clear_ufo].map(n).join(" · ") },
    { label: "🏆 1위 · 💎 95+ · 🥇 스테이지 1등 · 한 판 최고", value: (d) => `${n(d.wins)} · ${n(d.perfects)} · ${n(d.stageTops)} · ${n(d.maxScore)}점` },
  ],
  "color-recall": [
    { label: "🎨 만든 색 · 평균 점수 · 🤐 못 냄", value: (d) => `${n(d.answers)} · ${d.answers ? (d.pointSum / d.answers).toFixed(1) : "-"}점 · ${n(d.skips)}` },
    { label: "💎 97+ · 🎯 90+ · 🥇 라운드 1등", value: (d) => `${n(d.perfects)} · ${n(d.greats)} · ${n(d.roundTops)}` },
    { label: "🧠 외워서 · 👀 보면서 · 🏷️ 이름만", value: (d) => `${n(d.mode_memory)} · ${n(d.mode_match)} · ${n(d.mode_name)}` },
    { label: "🏆 1위 · 한 판 최고 · 한 라운드 최고", value: (d) => `${n(d.wins)} · ${n(d.maxScore)}점 · ${n(d.maxRound)}점` },
  ],
  "everyone-choice": [
    { label: "🗳️ 이긴 라운드 / 답한 라운드 · 🤐 못 답함", value: (d) => `${n(d.roundWins)} / ${n(d.answers)} · ${n(d.skips)}` },
    { label: "🪙 올인(칩 3개) 이김 / 짐", value: (d) => `${n(d.allInWins)} / ${n(d.allInLosses)}` },
    { label: "🔄 반전 승리 · 🐺 외톨이 · 🦄 소수 쪽 선택", value: (d) => `${n(d.reverseWins)} · ${n(d.loneWolves)} · ${n(d.minorityPicks)}` },
    { label: "🏆 1위 · 한 판 최고 · 한 라운드 최고", value: (d) => `${n(d.wins)} · ${n(d.maxScore)}점 · ${n(d.maxRound)}점` },
  ],
  "noon-draw": [
    { label: "⚡ 최고 반응 · 평균", value: (d) => `${d.minRt !== undefined ? `${n(d.minRt)}ms` : "-"} · ${d.valid ? `${Math.round((d.rtSum ?? 0) / d.valid)}ms` : "-"}` },
    { label: "🗡️ 이긴 합 / 합 · ✨ 200ms 미만", value: (d) => `${n(d.boutWins)} / ${n(d.bouts)} · ${n(d.swift)}` },
    { label: "⚠️ 부정 출발 · ⌛ 못 뽑음 · 🧘 속지 않음", value: (d) => `${n(d.early)} · ${n(d.misses)} · ${n(d.feintsResisted)}` },
    { label: "🏆 우승 (⚔️ 토너먼트 · 🌪️ 난투) · 🔮 예측", value: (d) => `${n(d.wins)} (${n(d.tournamentWins)} · ${n(d.brawlWins)}) · ${n(d.predictHits)}/${n(d.predictions)}` },
  ],
  "tug-race": [
    { label: "🏆 승리 · 이긴 세트 / 세트 · 끝선까지 끌어옴", value: (d) => `${n(d.wins)} · ${n(d.setsWon)} / ${n(d.sets)} · ${n(d.pullOvers)}` },
    { label: "🎯 완벽 · 좋아 · 괜찮아 · 빗나감", value: (d) => `${n(d.perfect)} · ${n(d.great)} · ${n(d.good)} · ${n(d.misses)}` },
    { label: "🔥 최대 콤보 · 💪 영차 완벽 · 🙅 헛손질", value: (d) => `${n(d.maxCombo)} · ${n(d.heavePerfects)} · ${n(d.slips)}` },
    { label: "🙌 두 손 영차 · 🤝 호흡 착착", value: (d) => `${n(d.twoHands)} · ${n(d.syncs)}` },
  ],
  "pet-guard": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🛡️ 버틴 라운드 / 전체 · ⭐⭐⭐ 버팀", value: (d) => `${n(d.survived)} / ${n(d.rounds)} · ${n(d.tier3Survived)}` },
    { label: "🪙 남긴 예산 · 🧱 놓은 기물 · 💎 무결점", value: (d) => `${n(d.coinsSaved)} · ${n(d.pieces)} · ${n(d.flawless)}` },
    { label: "🕳️ 삼킨 물질 · 💧 빠뜨린 생물 · ⚡ 피뢰침 · 🎴 변수 적중", value: (d) => `${n(d.drained)} · ${n(d.drowned)} · ${n(d.rodCatches)} · ${n(d.twistHits)}` },
  ],
  "camel-derby": [
    { label: "최종 우승 / 최고 코인", value: (d) => `${n(d.gamesWon)} / ${n(d.maxCoins)}` },
    { label: "🎲 뽑기 · 🎫 구간 표 (1등 적중)", value: (d) => `${n(d.rolls)} · ${n(d.legBets)} (${n(d.legHits)})` },
    { label: "🌴 타일 · 타일 수입", value: (d) => `${n(d.tiles)} · ${n(d.tileCoins)}코인` },
    { label: "🏁 최종 베팅 (적중 · 첫 정답)", value: (d) => `${n(d.finalBets)} (${n(d.finalHits)} · ${n(d.finalFirst)})` },
  ],
  "split-clue-escape": [
    { label: "🗝️ 탈출 (💀 어려움) · ⭐ 최고 별", value: (d) => `${n(d.escapes)} (${n(d.hardEscapes)}) · ${"★".repeat(d.maxStars ?? 0) || "-"}` },
    { label: "🔧 내가 연 장치 (한 번에) · 함께 연 장치", value: (d) => `${n(d.solves)} (${n(d.cleanSolves)}) · ${n(d.devices)}` },
    { label: "❌ 내 오답 · 💡 내가 쓴 힌트", value: (d) => `${n(d.wrongs)} · ${n(d.hints)}` },
    { label: "🧠 힌트 없이 · 🎯 오답 없이 탈출 · ⏳ 최고 남은 시간", value: (d) => `${n(d.noHintEscapes)} · ${n(d.perfectEscapes)} · ${d.maxTimeLeftSec ? `${Math.floor(d.maxTimeLeftSec / 60)}분 ${d.maxTimeLeftSec % 60}초` : "-"}` },
  ],
  "fruit-bell": [
    { label: "🏆 우승 (🔔 정석 · 🐒 원숭이) · 🛟 끝까지 살아남음", value: (d) => `${n(d.wins)} (${n(d.classicWins)} · ${n(d.monkeyModeWins)}) · ${n(d.survived)}` },
    { label: "🔔 맞은 종 · 🙅 헛종 · 😣 아깝게 늦음", value: (d) => `${n(d.rings)} · ${n(d.wrongs)} · ${n(d.close)}` },
    { label: "⚡ 가장 빠른 종 · 평균 · 0.6초 안", value: (d) => `${d.minRt !== undefined ? `${(d.minRt / 1000).toFixed(2)}초` : "-"} · ${d.rings ? `${((d.rtSum ?? 0) / d.rings / 1000).toFixed(2)}초` : "-"} · ${n(d.swift)}` },
    { label: "🧺 쓸어 온 카드 · 한 번에 최고 · 🎁 벌칙으로 준 카드", value: (d) => `${n(d.cardsWon)} · ${n(d.maxBigWin)} · ${n(d.given)}` },
    { label: "🃏 직접 뒤집기 · 🐒 원숭이 종 · 가장 많이 가진 카드", value: (d) => `${n(d.flips)} · ${n(d.monkeys)} · ${n(d.maxHeld)}` },
  ],
  omok: [
    { label: "우승 / ⚫ 흑으로 · ⚪ 백으로", value: (d) => `${n(d.gamesWon)} / ${n(d.blackWins)} · ${n(d.whiteWins)}` },
    { label: "판 수 (흑 · 백) · 🤝 무승부", value: (d) => `${n(d.gamesBlack)} · ${n(d.gamesWhite)} · ${n(d.draws)}` },
    { label: "🔥 4 · 열린 4 · ⚔️ 4-3 · 쌍방 공격", value: (d) => `${n(d.fours)} · ${n(d.openFours)} · ${n(d.fourThrees)} · ${n(d.doubleThreats)}` },
    { label: "🛡️ 5목 막기 · ⚡ 속전속결 승 · ⚫ 둔 돌", value: (d) => `${n(d.blocks)} · ${n(d.shortWins)} · ${n(d.stones)}` },
    { label: "↩ 무르기 · ⏱️ 시간 초과", value: (d) => `${n(d.takebacks)} · ${n(d.timeouts)}` },
  ],
  "pyramid-stack": [
    { label: "우승 / 🔺 꼭대기 승 · 🫙 공 소진 승", value: (d) => `${n(d.gamesWon)} / ${n(d.topWins)} · ${n(d.exhaustWins)}` },
    { label: "판 수 (⚪ 밝은 · 🟤 어두운) · 이긴 판", value: (d) => `${n(d.gamesLight)} · ${n(d.gamesDark)} · ${n(d.lightWins)} · ${n(d.darkWins)}` },
    { label: "🟤 놓기 · ⬆️ 올리기 · 🏔️ 위층에 둔 공", value: (d) => `${n(d.places)} · ${n(d.raises)} · ${n(d.upper)}` },
    { label: "✨ 정사각형 · ♻️ 되찾은 공 · 🏅 이기고 남긴 공(최고)", value: (d) => `${n(d.shapes)} · ${n(d.recovered)} · ${n(d.maxLeft)}` },
    { label: "↩ 무르기 · ⏱️ 시간 초과", value: (d) => `${n(d.takebacks)} · ${n(d.timeouts)}` },
  ],
  santorini: [
    { label: "우승 / ⛰️ 3층 정복 승", value: (d) => `${n(d.gamesWon)} / ${n(d.climbWins)}` },
    { label: "🚶 이동 · ⬆️ 오르기 · 🧱 건설", value: (d) => `${n(d.moves)} · ${n(d.climbs)} · ${n(d.builds)}` },
    { label: "🔵 돔 (탑 완성) · 🛡️ 막기", value: (d) => `${n(d.domes)} (${n(d.towers)}) · ${n(d.blocks)}` },
    { label: "⚡ 신 능력: 자리 바꾸기 · 밀기 · 두 번 이동 · 두 번 짓기 · 먼저 짓기", value: (d) => `${n(d.swaps)} · ${n(d.pushes)} · ${n(d.doubleMoves)} · ${n(d.doubleBuilds)} · ${n(d.prebuilds)}` },
  ],
  "yut-party": [
    { label: "우승 / 골인시킨 말", value: (d) => `${n(d.gamesWon)} / ${n(d.piecesHome)}` },
    { label: "🥢 던지기 · 🐮 윷 · 🐴 모 · ↩ 빽도", value: (d) => `${n(d.throws)} · ${n(d.yut)} · ${n(d.mo)} · ${n(d.backdo)}` },
    { label: "💥 잡기 (빽도로) · 😵 잡힘", value: (d) => `${n(d.captures)} (${n(d.backdoCaptures)}) · ${n(d.caught)}` },
    { label: "🤝 업기 · 최대 덩어리 · ↗️ 지름길 · 🎪 이벤트 칸", value: (d) => `${n(d.stacks)} · ${n(d.maxStack)}동 · ${n(d.shortcuts)} · ${n(d.tiles)}` },
  ],
  "dokkaebi-cave": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "📦 챙긴 보석 · 💎 한 밤 최고 · 🏺 유물", value: (d) => `${n(d.banked)} · ${n(d.maxNight)} · ${n(d.relics)}` },
    { label: "🏃 혼자 돌아가기 · 💥 무너짐 · 🧧 부적 · 🕳️ 최고 깊이", value: (d) => `${n(d.soloExits)} · ${n(d.busts)} · ${n(d.saves)} · ${n(d.maxDepth)}장` },
  ],
  "alley-map": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🏘️ 한 골목 최다 랜드마크 · 🛣️ 최대 골목", value: (d) => `${n(d.maxLinked)}곳 · ${n(d.maxNetwork)}칸` },
    { label: "🛵 배달 완료 (1등) · 🚪 막다른 길 0 지도", value: (d) => `${n(d.orders)} (${n(d.ordersFirst)}) · ${n(d.cleanMaps)}` },
    { label: "✏️ 그린 길 · ╋ 사거리 · 🚧 막다른 길", value: (d) => `${n(d.roads)} · ${n(d.crosses)} · ${n(d.deadEnds)}` },
  ],
  "herbal-brew": [
    { label: "최종 우승 / 최고 명성", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "💪 하루 최고 약효 · 🫖 최다 약재 · 👝 최대 주머니", value: (d) => `${n(d.maxPotency)} · ${n(d.maxHerbs)}개 · ${n(d.maxBag)}개` },
    { label: "📜 처방전 · 🏅 최고 탕약 · 🔥 독기 7 멈춤 · 💥 넘침", value: (d) => `${n(d.recipes)} · ${n(d.bests)} · ${n(d.edges)} · ${n(d.overs)}` },
    { label: "🛒 산 약재 · 🥕 인삼 · 🌶️ 부자", value: (d) => `${n(d.bought)} · ${n(d.ginsengs)} · ${n(d.aconites)}` },
  ],
  "firefly-garden": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🌳 최대 정원 · 🍂 최대 거름 · 🌙 한 밤 최고 🌟", value: (d) => `${n(d.maxGarden)}장 · ${n(d.maxCompost)}장 · ${n(d.maxNight)}` },
    { label: "🌱 심기 · 🔦 산책 · 🍂 거름 (누적)", value: (d) => `${n(d.planted)} · ${n(d.strolls)} · ${n(d.composted)}` },
    { label: "💫 소원 성취 (높은 단계) · 📜 의뢰 상 · 👀 남의 차례 발동", value: (d) => `${n(d.wishes)} (${n(d.bigWishes)}) · ${n(d.commissions)} · ${n(d.watchHits)}` },
  ],
  "blindfold-band": [
    { label: "공연 성공 (정식) / 최고 점수", value: (d) => `${n(d.gamesWon)} (${n(d.wins_concert)}) / ${n(d.maxScore)}` },
    { label: "🎵 연주 · 🎯 확정 연주 · 🎉 5번 · 💥 삑사리", value: (d) => `${n(d.plays)} · ${n(d.surePlays)} · ${n(d.fives)} · ${n(d.misplays)}` },
    { label: "🎫 단서 · 한 번에 최다 · 🗑 넘기기 · 🌟 만점", value: (d) => `${n(d.cues)} · ${n(d.maxTouched)}장 · ${n(d.discards)} · ${n(d.perfect)}` },
  ],
  "jogakbo-workshop": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "✂️ 꿰맨 칸 · 가로 · 세로 · 한 색 다섯", value: (d) => `${n(d.sews)} · ${n(d.rowsDone)} · ${n(d.colsDone)} · ${n(d.colorsDone)}` },
    { label: "📜 의뢰 · 🧵 실타래 · 🍂 바닥 감점 · 💥 최고 한 땀", value: (d) => `${n(d.commissions)} · ${n(d.threads)} · −${n(d.floorPenalty)} · ${n(d.maxSew)}점` },
  ],
  "alchemy-workshop": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🧪 완성한 주문 (⭐) · ✨ 엘릭서 · 최대 주문", value: (d) => `${n(d.brews)} (${n(d.brewStars)}) · ${n(d.elixirs)} · ⭐${n(d.maxBrew)}` },
    { label: "🎵 공명 (⭐) · 🛒 산 카드 · 🔥 녹인 카드 · 🃏 최대 손패", value: (d) => `${n(d.resonance)} (${n(d.resonanceStars)}) · ${n(d.bought)} · ${n(d.melted)} · ${n(d.maxHand)}장` },
  ],
  "midnight-trick": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🎯 정확히 맞힘 / 라운드 · 🥗 0개 지킴 · 🍱 곱빼기 성공", value: (d) => `${n(d.exact)} / ${n(d.rounds)} · ${n(d.zeroExact)} · ${n(d.doubleExact)}` },
    { label: "🍽 가져간 트릭 · ⭐ 으뜸패로 끊기 · 최대 정확 예측", value: (d) => `${n(d.tricks)} · ${n(d.trumpCuts)} · ${n(d.maxExactBid)}` },
  ],
  "lunchbox-shop": [
    { label: "최종 우승 / 최고 점수 · 라운드 최고", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)} · ${n(d.maxRound)}` },
    { label: "🌈 오방색 세트 · 🌶️ 잘 익은 김치 · 🤝 고기+채소 짝", value: (d) => `${n(d.sets)} · ${n(d.ripeKimchi)} · ${n(d.pairs)}` },
    { label: "🍙 주먹밥 1등 · 📝 주문 성공 / 실패", value: (d) => `${n(d.riceKing)} · ${n(d.ordersDone)} / ${n(d.ordersFailed)}` },
  ],
  "dice-city": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🏗️ 지은 건물 · 🏙️ 최고 건물 점수", value: (d) => `${n(d.buildings)} · ${n(d.maxCity)}` },
    { label: "🎯 공공 목표 (1등) · 🔧 쓴 특례", value: (d) => `${n(d.goals)} (${n(d.goalsFirst)}) · ${n(d.permitsUsed)}` },
    { label: "🌳 최대 공원 · ⛲ 최고 광장", value: (d) => `${n(d.maxPark)}칸 · ${n(d.maxPlaza)}점` },
  ],
  "three-day-resolve": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "✅ 성공 · 💥 실패 · 🤝 타협", value: (d) => `${n(d.successes)} · ${n(d.fails)} · ${n(d.compromises)}` },
    { label: "🔥 독하게 성공 · 📢 SNS 성공 · 🧗 고비 넘김", value: (d) => `${n(d.hardSuccess)} · ${n(d.snsSuccess)} · ${n(d.crisisSurvived)}` },
    { label: "📘 교훈 · 👏 응원 적중 · 🍿 구경 적중", value: (d) => `${n(d.lessonsUsed)} · ${n(d.cheerHits)} · ${n(d.watchHits)}` },
  ],
  "magic-shop": [
    { label: "최종 우승 / 최고 명성", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "📜 채운 의뢰 (✨✨ 의뢰) · 한 번 최고", value: (d) => `${n(d.orders)} (${n(d.starOrders)}) · ⭐${n(d.maxOrderFame)}` },
    { label: "🛒 산 카드 / 🧹 폐기 / 🃏 낸 카드", value: (d) => `${n(d.bought)} / ${n(d.trashed)} / ${n(d.played)}` },
    { label: "🐈‍⬛ 보낸 거미줄 · 🧪 보관한 원소 · 🪧 간판 명성", value: (d) => `${n(d.websSent)} · ${n(d.kept)} · ${n(d.signFame)}` },
  ],
  "crumble-climb": [
    { label: "👑 등정 / 🥇 라운드 1등 / 💨 휩쓸림", value: (d) => `${n(d.finishes)} / ${n(d.roundWins)} / ${n(d.caught)}` },
    { label: "⚡ 가장 빠른 등정 · ⛰ 가장 높이", value: (d) => `${d.minClimbSec !== undefined ? `${n(d.minClimbSec)}초` : "-"} · ${n(d.maxHeight)}m` },
    { label: "⤴ 점프 (🪶 공중) · 🟩 트램펄린 · 🪂 큰 낙하", value: (d) => `${n(d.jumps)} (${n(d.airJumps)}) · ${n(d.bounces)} · ${n(d.drops)}` },
    { label: "👊 밀치기 (맞힘) · 🛡 막음", value: (d) => `${n(d.shoves)} (${n(d.shoveHits)}) · ${n(d.blocks)}` },
    { label: "🧱 방해 카드 · 🪨 낙석에 맞은 사람 · 🎁 아이템", value: (d) => `${n(d.cards)} · ${n(d.sabHits)} · ${n(d.items)}` },
  ],
  "one-card": [
    { label: "🏆 우승 (✨ 안 먹고 · 🤡 조커 마무리)", value: (d) => `${n(d.gamesWon)} (${n(d.cleanWins)} · ${n(d.jokerFinish)})` },
    { label: "💥 공격 · ⚔️ 받아치기 · 🛡️ 막기 · 💣 최대 누적", value: (d) => `${n(d.attacks)} · ${n(d.counters)} · ${n(d.blocks)} · ${n(d.maxStack)}장` },
    { label: "🙌 원카드 · 🚨 잡기 · 😳 잡힘", value: (d) => `${n(d.calls)} · ${n(d.catches)} · ${n(d.caught)}` },
    { label: "📥 먹은 카드 (공격으로) · 💸 파산", value: (d) => `${n(d.drawn)} (${n(d.penaltyTaken)}) · ${n(d.bankrupt)}` },
  ],
  "dream-sketchbook": [
    { label: "🏆 1등 / ⭐ 최고 점수 · 💥 한 라운드 최고", value: (d) => `${n(d.gamesWon)} / ⭐${n(d.maxScore)} · ${n(d.maxRound)}점` },
    { label: "🔎 찾은 횟수 / 투표 · 🎭 받은 표 · 한 라운드 최다", value: (d) => `${n(d.finds)} / ${n(d.voted)} · ${n(d.decoyVotes)} · ${n(d.maxDecoy)}표` },
    { label: "🌙 이야기꾼 · 딱 좋음 · 🙈 너무 쉬움 · 🌫 너무 어려움", value: (d) => `${n(d.tellRounds)} · ${n(d.tellerHits)} · ${n(d.tooEasy)} · ${n(d.tooHard)}` },
    { label: "🌙 이야기꾼 점수 · 🔄 꿈 바꾸기", value: (d) => `${n(d.tellerPoints)} · ${n(d.swaps)}` },
  ],
  "zodiac-clap": [
    { label: "🏆 우승 (🎊 올해의 띠로 마무리)", value: (d) => `${n(d.gamesWon)} (${n(d.luckyWins)})` },
    { label: "👏 짝짝짝 · 🎊 올해의 띠 · 🙌 혼자 · 🎐 마당만 · 🤝 여럿에게서", value: (d) => `${n(d.trios)} · ${n(d.luckyTrios)} · ${n(d.selfTrios)} · ${n(d.yardTrios)} · ${n(d.tableTrios)}` },
    { label: "🃏 뒤집은 카드 · 💨 꽝 · 🧠 꽝 없는 우승", value: (d) => `${n(d.reveals)} · ${n(d.fails)} · ${n(d.cleanWins)}` },
  ],
  "moonless-village": [
    { label: "🏆 승리 (🌅 선 · 🎭 악 · 👤 악령)", value: (d) => `${n(d.gamesWon)} (${n(d.wonGood)} · ${n(d.wonEvil)} · ${n(d.wonDemon)})` },
    { label: "🎲 선으로 · 악으로 플레이 · 🌙 끝까지 생존", value: (d) => `${n(d.playedGood)} · ${n(d.playedEvil)} · ${n(d.survived)}` },
    { label: "✋ 악에게 찬성 · 선에게 찬성 · 📣 지명 · 📢 증언", value: (d) => `${n(d.goodVotes)} · ${n(d.badVotes)} · ${n(d.nominations)} · ${n(d.claims)}` },
    { label: "🌑 악령으로 처치 · 🏹 화살 적중 · 👑 촌장 승리", value: (d) => `${n(d.kills)} · ${n(d.hunterHits)} · ${n(d.chiefWin)}` },
  ],
  "seal-breakers": [
    { label: "🔓 해제 성공 (🌱 견습 · 🔮 정식 · 🌋 대마법사)", value: (d) => `${n(d.gamesWon)} (${n(d.wins_easy)} · ${n(d.wins_normal)} · ${n(d.wins_hard)})` },
    { label: "✨ 공명 · 🌟 단독 해제 · 🗝 연 룬", value: (d) => `${n(d.pairs)} · ${n(d.solos)} · ${n(d.revealed)}` },
    { label: "💥 빗나감 · ☠ 저주석 · 🎯 최고 연속 · 💎 무결점", value: (d) => `${n(d.misses)} · ${n(d.curses)} · ${n(d.maxStreak)} · ${n(d.flawless)}` },
  ],
  "tiger-pass": [
    { label: "승리 · 라운드 · 🥇 1등", value: (d) => `${n(d.gamesWon)} · ${n(d.rounds)} · ${n(d.firstOut)}` },
    { label: "🗣 장담 (성공/시도) · 📣 큰 장담", value: (d) => `${n(d.smallWins)}/${n(d.smallCalls)} · ${n(d.grandWins)}/${n(d.grandCalls)}` },
    { label: "🏔️ 쌍봉 등정 · 💣 산사태 · 🐯 호랑이 트릭", value: (d) => `${n(d.doubles)} · ${n(d.bombs)} · ${n(d.tigerTricks)}` },
    { label: "🧺 딴 카드 점수 · 최고 라운드 팀 점수", value: (d) => `${n(d.cardPoints)} · ${n(d.maxRoundTeam)}점` },
  ],
  "veil-of-ignorance": [
    { label: "🏆 1등 / ⭐ 최고 점수 · 🕯️ 신념 점수", value: (d) => `${n(d.gamesWon)} / ⭐${n(d.maxScore)} · ${n(d.creedPoints)}점` },
    { label: "🗳️ 신념대로 · 이익대로 · 🕊️ 손해를 감수한 투표", value: (d) => `${n(d.creedVotes)} · ${n(d.selfVotes)} · ${n(d.conscience)}` },
    { label: "👑 부자로 산 생 · 🤒 환자로 산 생 · 🔥 혁명 · 📜 통과시킨 법", value: (d) => `${n(d.richLives)} · ${n(d.sickLives)} · ${n(d.revolts)} · ${n(d.lawsPassed)}` },
  ],
  "mind-frequency": [
    { label: "🏆 1등 / ⭐ 최고 점수 · 💥 한 라운드 최고", value: (d) => `${n(d.gamesWon)} / ⭐${n(d.maxScore)} · ${n(d.maxRound)}점` },
    { label: "📡 완벽 수신 · 🎵 3점 이상 · 🔇 불통 / 맞춘 판", value: (d) => `${n(d.perfects)} · ${n(d.clears)} · ${n(d.lost)} / ${n(d.tuned)}` },
    { label: "🎙 DJ 라운드 · DJ 점수 · 📶 전원 수신 · 🎯 확신 적중", value: (d) => `${n(d.djRounds)} · ${n(d.djPoints)} · ${n(d.allTuned)} · ${n(d.boostHits)}` },
  ],
  "robo-vacuum": [
    { label: "최종 우승 / 최고 점수 · 한 번에 비운 최대", value: (d) => `${n(d.gamesWon)} / ⭐${n(d.maxScore)} · ${n(d.maxBank)}개` },
    { label: "⚡ 비운 먼지 · 🧹 주운 먼지", value: (d) => `${n(d.bankedDust)} · ${n(d.collected)}` },
    { label: "💥 밀치기 · 먼지 털어내기 · ⬇️ 계단으로 밀기", value: (d) => `${n(d.pushes)} · ${n(d.knocked)} · ${n(d.pushedOff)}` },
    { label: "⬇️ 추락 · 🧦 양말 · 🛡️ 무사고 판", value: (d) => `${n(d.falls)} · ${n(d.socks)} · ${n(d.cleanRuns)}` },
  ],
  "shadow-sculptor": [
    { label: "최종 우승 / 최고 점수 · 별", value: (d) => `${n(d.gamesWon)} / ${n(d.maxPoints)}점 · ⭐${n(d.maxStars)}` },
    { label: "🏮 찾은 그림자 · 힌트 없이 · ⚡ 시간 안에", value: (d) => `${n(d.solved)} · ${n(d.noHint)} · ${n(d.quicks)}` },
    { label: "🕯️ 두 등불 · 🧩 두 조각 · 🗿 장인의 시험", value: (d) => `${n(d.doubles)} · ${n(d.pairs)} · ${n(d.masters)}` },
    { label: "👁️ 가장 먼저 · ⭐⭐⭐ 판", value: (d) => `${n(d.firsts)} · ${n(d.perfectRounds)}` },
  ],
  "rope-untangle": [
    { label: "최종 우승 / 최고 점수 · 별", value: (d) => `${n(d.gamesWon)} / ${n(d.maxPoints)}점 · ⭐${n(d.maxStars)}` },
    { label: "🪢 푼 판 · 💎 기준 수 이하 · 🧠 기준보다 적게", value: (d) => `${n(d.solved)} · ${n(d.cleanSolves)} · ${n(d.underPar)}` },
    { label: "⚡ 가장 먼저 · ⭐⭐⭐ 판 · 쓴 수 합", value: (d) => `${n(d.firsts)} · ${n(d.perfectRounds)} · ${n(d.movesUsed)}수` },
  ],
  "horror-elevator": [
    { label: "최종 우승 / 최고 점수 · 별", value: (d) => `${n(d.gamesWon)} / ${n(d.maxPoints)}점 · ⭐${n(d.maxStars)}` },
    { label: "🙂 태운 사람 · 🛡 막은 괴물 · ⚡ 빠른 정답", value: (d) => `${n(d.saved)} · ${n(d.stopped)} · ${n(d.fastRight)}` },
    { label: "👹 태운 괴물 · 😢 돌려보낸 사람", value: (d) => `${n(d.eaten)} · ${n(d.turned)}` },
    { label: "🔍 어려운 징후 막음 · 👥 도플갱어 · 🛗 완벽한 밤", value: (d) => `${n(d.hardStops)} · ${n(d.twinStops)} · ${n(d.perfectNights)}` },
  ],
  "torch-expedition": [
    { label: "원정 성공 / 최고 도달 층", value: (d) => `${n(d.gamesWon)} / ${n(d.maxFloor)}층` },
    { label: "⚔️ 준 피해 · 💥 최고 한 방 · 💀 처치", value: (d) => `${n(d.damage)} · ${n(d.maxHit)} · ${n(d.kills)}` },
    { label: "🛡️ 방어 · 💖 회복 · 🕊️ 부활 · 😵 쓰러짐", value: (d) => `${n(d.blockGained)} · ${n(d.healed)} · ${n(d.revives)} · ${n(d.downs)}` },
    { label: "💀 정예 · 🚪 수문장 · 🌑 보스 · 🔨 강화 · 🔥 보탠 횃불", value: (d) => `${n(d.elites)} · ${n(d.guardians)} · ${n(d.bossKills)} · ${n(d.upgrades)} · ${n(d.torchGiven)}` },
  ],
  "hanpan-fight": [
    { label: "🏆 연승 도전 최고 / 도전", value: (d) => `${n(d.maxClimb)}연승 / ${n(d.climbs)}번` },
    { label: "👊 이긴 시합 / 싸운 시합", value: (d) => `${n(d.fightWins)} / ${n(d.fights)}` },
    { label: "🥊 1:1 승 / 판 · 👑 연승전 우승 / 판 · 최다 연승", value: (d) => `${n(d.duelWins)} / ${n(d.duels)} · ${n(d.kingWins)} / ${n(d.kings)} · ${n(d.maxStreak)}` },
    { label: "💥 준 피해 · 🌀 최대 연속 · 맞힌 횟수", value: (d) => `${n(d.dmg)} · ${n(d.maxCombo)}대 · ${n(d.hits)}` },
    { label: "🤼 메치기 · 잡기 풀기 · 🛡️ 정확히 막기 · 🎯 카운터", value: (d) => `${n(d.throws)} · ${n(d.techs)} · ${n(d.justs)} · ${n(d.counters)}` },
    { label: "⚡ 초필살 · 탈출 · ✨ 완승 라운드 · 🔮 예측 적중", value: (d) => `${n(d.supers)} · ${n(d.bursts)} · ${n(d.perfects)} · ${n(d.guess)}` },
  ],
  "muk-escape": [
    { label: "🏁 혼자 완주 최고 (🌱 / 🌶️ / 🔥)", value: (d) => `${n(d.maxPctMild)}% / ${n(d.maxPctSpicy)}% / ${n(d.maxPctFire)}%` },
    { label: "♾️ 끝없는 도마 최고 / 판", value: (d) => `${n(d.maxEndlessSec)}초 / ${n(d.endlessRuns)}판` },
    { label: "🏁 완주 / 🥣 묵사발 · 🧱 안 베인 완주", value: (d) => `${n(d.arrived)} / ${n(d.bowls)} · ${n(d.perfect)}` },
    { label: "🔪 베임 · 💨 아슬 · 🌰 도토리", value: (d) => `${n(d.hits)} · ${n(d.close)} · ${n(d.acorns)}` },
    { label: "👨‍🍳 놓은 칼 / 벤 횟수 / 묵사발로 만듦", value: (d) => `${n(d.cuts)} / ${n(d.cutHits)} / ${n(d.bowled)}` },
    { label: "🎉 여럿이 한 판 · 1등 라운드 · 주방장 최고점", value: (d) => `${n(d.partyGames)}판 · ${n(d.roundWins)} · ${n(d.maxChef)}점` },
  ],
  "ball-storm": [
    { label: "🏆 혼자 기록 도전 최고 / 판", value: (d) => `${n(d.maxSoloSec)}초 / ${n(d.soloRuns)}판` },
    { label: "🎉 파티 라운드 1등 / 3등 안 / 판", value: (d) => `${n(d.roundWins)} / ${n(d.podiums)} / ${n(d.partyGames)}판` },
    { label: "🏏 되받아친 공 / 맞힌 사람 · 💥 맞음", value: (d) => `${n(d.returns)} / ${n(d.kos)} · ${n(d.hits)}` },
    { label: "💨 아슬 · 🦘 넘기 · 🌀 구르기", value: (d) => `${n(d.close)} · ${n(d.hurdles)} · ${n(d.rolls)}` },
    { label: "⏱ 버틴 시간 합 · 한 번 최장", value: (d) => `${n(d.surviveSec)}초 · ${n(d.maxSurviveSec)}초` },
    { label: "🎪 관중 대포 발사 / 명중 · 🪙 코인 · 🎁 상자", value: (d) => `${n(d.shots)} / ${n(d.shotHits)} · ${n(d.coins)} · ${n(d.crates)}` },
  ],
  "pin-panic": [
    { label: "🏆 혼자 기록 도전 최고 / 판", value: (d) => `${n(d.maxSoloSec)}초 / ${n(d.soloRuns)}판` },
    { label: "🎉 파티 라운드 1등 / 3등 안 / 판", value: (d) => `${n(d.roundWins)} / ${n(d.podiums)} / ${n(d.partyGames)}판` },
    { label: "💨 아슬 · 🦘 넘기 · 🛡️ 막기 · 🎳 맞음", value: (d) => `${n(d.close)} · ${n(d.hurdles)} · ${n(d.blocks)} · ${n(d.hits)}` },
    { label: "⏱ 버틴 시간 합 · 한 번 최장", value: (d) => `${n(d.surviveSec)}초 · ${n(d.maxSurviveSec)}초` },
    { label: "😈 굴린 공 / 쓰러뜨림 · 💨 밀어서 쓰러뜨림", value: (d) => `${n(d.rolls)} / ${n(d.bowlHits)} · ${n(d.pushKos)}` },
  ],
  "thin-ice-party": [
    { label: "💥 KO / 🌊 빠짐 (혼자)", value: (d) => `${n(d.kos)} / ${n(d.falls)} (${n(d.selfFalls)})` },
    { label: "🏆 라운드 1등 / 3등 안", value: (d) => `${n(d.roundWins)} / ${n(d.podiums)}` },
    { label: "⏱ 버틴 시간 합 · 한 라운드 최장", value: (d) => `${n(d.surviveSec)}초 · ${n(d.maxSurviveSec)}초` },
    { label: "💥 내려찍기 / 밀친 사람 / 깬 얼음", value: (d) => `${n(d.stomps)} / ${n(d.stompHits)} / ${n(d.tilesBroken)}` },
    { label: "🎁 아이템 (🐟 물고기 · ❄️ 냉기)", value: (d) => `${n(d.items)} (${n(d.fish)} · ${n(d.frosts)})` },
    { label: "👻 내 표로 정한 해빙 / 그때 빠진 사람", value: (d) => `${n(d.votes)} / ${n(d.voteHits)}` },
  ],
  curling: [
    { label: "투구 / 🎯 버튼", value: (d) => `${n(d.throws)} / ${n(d.buttons)}` },
    { label: "테이크아웃 (더블 이상)", value: (d) => `${n(d.takeouts)}개 (${n(d.doubles)})` },
    { label: "득점 엔드 / 엔드 최고", value: (d) => `${n(d.endsWon)} / ${n(d.maxEnd)}점` },
    { label: "스틸 / 🧊 프리즈", value: (d) => `${n(d.steals)} / ${n(d.freezes)}` },
    { label: "파티 스톤 / 호그 라인 미달", value: (d) => `${n(d.partyStones)} / ${n(d.hogs)}` },
  ],
  alkkagi: [
    { label: "떨어뜨린 알 / 잃은 알", value: (d) => `${n(d.knocked)} / ${n(d.lost)}` },
    { label: "판 1등 / 무결점 승리", value: (d) => `${n(d.roundWins)} / ${n(d.flawless)}` },
    { label: "더블킬 (한 번에 2개+)", value: (d) => n(d.multiKnocks) },
    { label: "한 번에 최다", value: (d) => `${n(d.bestShot)}개` },
    { label: "왕 잡기 / 스스로 떨어짐", value: (d) => `${n(d.kingKills)} / ${n(d.selfFalls)}` },
    { label: "🎒 쓴 아이템", value: (d) => n(d.items) },
  ],
  "bowling-mayhem": [
    { label: "최고 점수 (10프레임 정식)", value: (d) => `${n(d.maxScore)}점 (${n(d.maxScore10)}점)` },
    { label: "스트라이크 / 스페어", value: (d) => `${n(d.strikes)} / ${n(d.spares)}` },
    { label: "🦃 터키 / 최장 연속 스트라이크", value: (d) => `${n(d.turkeys)} / ${n(d.maxStreak)}연속` },
    { label: "스플릿 처리", value: (d) => ratio(d.splitsConverted, d.splits) },
    { label: "거터 / 던진 공", value: (d) => `${n(d.gutters)} / ${n(d.rolls)}` },
    { label: "방해 / 방해받고 X·/", value: (d) => `${n(d.sabotages)} / ${n(d.hazardBeaten)}` },
  ],
  "bumper-arena": [
    { label: "💥 KO / ☁️ 떨어짐 (혼자)", value: (d) => `${n(d.kos)} / ${n(d.falls)} (${n(d.selfFalls)})` },
    { label: "🏆 라운드 승 / 무승부", value: (d) => `${n(d.roundWins)} / ${n(d.draws)}` },
    { label: "한 라운드 최다 KO · 승리 때 최고 열기", value: (d) => `${n(d.maxKosRound)} · ${n(d.maxHeatWin)}%` },
    { label: "💨 대시 명중 / 🌋 충격파로 밂", value: (d) => `${n(d.dashHits)} / ${n(d.pounds)}` },
    { label: "🎁 아이템 / 🛡️ 방패로 막음", value: (d) => `${n(d.items)} / ${n(d.shieldBlocks)}` },
    { label: "👻 입김으로 밂 / 📍 범퍼 기둥", value: (d) => `${n(d.gusts)} / ${n(d.postBounces)}` },
  ],
  "cargo-stack": [
    { label: "🏗️ 실은 컨테이너 / 얻은 점수", value: (d) => `${n(d.placed)} / ${n(d.points)}` },
    { label: "🗼 최고 층 · 💰 한 번에 최고", value: (d) => `${n(d.maxTier)}층 · ${n(d.maxPlace)}점` },
    { label: "🌊 내가 쏟음 / 잃음 (출항 때)", value: (d) => `${n(d.spills)} / ${n(d.lost)} (${n(d.stormLost)})` },
    { label: "🚨 전복 · 🥚 깨뜨림 / 배달", value: (d) => `${n(d.capsizes)} · ${n(d.crushes)} / ${n(d.fragileSaved)}` },
    { label: "💎 귀중품 / ⚙️ 철강 / ⚓ 밸러스트", value: (d) => `${n(d.golds)} / ${n(d.steel)} / ${n(d.ballasts)}` },
    { label: "🧘 무손실 항해 / 항해", value: (d) => `${n(d.cleanVoyages)} / ${n(d.voyages)}` },
  ],
  "island-pioneers": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "🚩 완성한 지역 (석호)", value: (d) => `${n(d.regionsCompleted)} (${n(d.lagoons)})` },
    { label: "한 번 최고 완성 점수 · 최대 칸 수", value: (d) => `${n(d.maxRegionPoints)} · ${n(d.maxRegionTiles)}` },
    { label: "📜 의뢰 (처음 이룸)", value: (d) => `${n(d.questsDone)} (${n(d.questsFirst)})` },
    { label: "🎒 자원 / 4종 세트", value: (d) => `${n(d.resourcesTotal)} / ${n(d.sets)}` },
    { label: "🧱 놓은 타일 / 세운 개척자", value: (d) => `${n(d.tilesPlaced)} / ${n(d.settlersPlaced)}` },
  ],
  "hundred-tales": [
    { label: "🕯️ 들려준 괴담 / 끈 촛불", value: (d) => `${n(d.told)} / ${n(d.snuffed)}` },
    { label: "📜 모은 이야기 / 모은 점수", value: (d) => `${n(d.stories)} / ${n(d.banked)}` },
    { label: "😨 한 번에 최고 · 최대 장수", value: (d) => `${n(d.maxStory)}점 · ${n(d.maxChain)}장` },
    { label: "😱 씌임 / 날린 점수", value: (d) => `${n(d.busts)} / ${n(d.lostToBust)}` },
    { label: "👻 다섯 귀신 · 💀 저주", value: (d) => `${n(d.perfects)} · ${n(d.curses)}` },
    { label: "🧂 부적으로 버팀 / 🕯️ 새 초 / 🪞 거울", value: (d) => `${n(d.saltSaves)} / ${n(d.relit)} / ${n(d.mirrors)}` },
  ],
  "hush-night": [
    { label: "🗝️ 주운 열쇠 / 🕳️ 가져간 열쇠", value: (d) => `${n(d.picked)} / ${n(d.banked)}` },
    { label: "한 번에 가져간 최대 · 한 판 최고", value: (d) => `${n(d.maxBank)} · ${n(d.maxScore)}` },
    { label: "😱 잡힘 / 떨어뜨린 열쇠", value: (d) => `${n(d.caught)} / ${n(d.dropped)}` },
    { label: "🤫 숨죽임 / 🚶 걷기 / 🏃 달리기", value: (d) => `${n(d.hushes)} / ${n(d.walks)} / ${n(d.runs)}` },
    { label: "🪨 던진 돌 / 괴물을 끈 돌", value: (d) => `${n(d.throws)} / ${n(d.lured)}` },
  ],
  "strange-corridor": [
    { label: "🚪 걸은 복도 / 정답", value: (d) => `${n(d.rounds)} / ${n(d.correct)}` },
    { label: "🔍 찾은 이상 / 놓친 이상", value: (d) => `${n(d.found)} / ${n(d.missed)}` },
    { label: "🧘 평범한 복도 통과 / 헛것", value: (d) => `${n(d.cleared)} / ${n(d.falseAlarms)}` },
    { label: "🔥 최고 연속 · ⚡ 최고 속도", value: (d) => `${n(d.maxStreak)} · ${n(d.maxSpeed)}` },
    { label: "🏆 완벽한 판 · ⏰ 시간 초과", value: (d) => `${n(d.perfectGames)} · ${n(d.timeouts)}` },
  ],
  "mini-golf": [
    { label: "⛳ 홀인원 / 이글 / 버디", value: (d) => `${n(d.holeInOnes)} / ${n(d.eagles)} / ${n(d.birdies)}` },
    { label: "파 / 보기 이상", value: (d) => `${n(d.pars)} / ${n(d.bogeys)}` },
    { label: "최고 언더파 · 9홀 최소 타수", value: (d) => `${n(d.maxUnderPar)} · ${d.min9 ? `${n(d.min9)}타` : "—"}` },
    { label: "☁️ 추락 / 공 줍기", value: (d) => `${n(d.falls)} / ${n(d.pickups)}` },
    { label: "💥 남의 공 떨어뜨림 / 🎁 넣어 줌", value: (d) => `${n(d.knockOffs)} / ${n(d.gifts)}` },
    { label: "🛹 점프 / 🌀 풍차 통과", value: (d) => `${n(d.jumps)} / ${n(d.windmillPasses)}` },
  ],
  "wobble-tower": [
    { label: "빼기 성공 / 무너뜨림", value: (d) => `${n(d.pulls)} / ${n(d.collapses)}` },
    { label: "🏅 마지막 건축가", value: (d) => n(d.lastBuilder) },
    { label: "완벽한 빼기 (95%+)", value: (d) => n(d.perfectPulls) },
    { label: "빈칸 층에서 버틴 빼기", value: (d) => n(d.riskyPulls) },
    { label: "최고 층수 / 최고 손놀림", value: (d) => `${n(d.maxLevels)}층 / ${n(d.bestQuality)}%` },
  ],
  qplay: [
    { label: "미니 게임 1등", value: (d) => n(d.miniWins) },
    { label: "한 판 최고 점수", value: (d) => `${n(d.maxScore)}점` },
    { label: "정답 / 푼 문제", value: (d) => `${n(d.correct)} / ${n(d.answered)}` },
    { label: "OX 끝까지 생존", value: (d) => n(d.oxSurvived) },
    { label: "미사일 명중 / 격추", value: (d) => `${n(d.missileHits)} / ${n(d.missileKills)}` },
    { label: "올라올라 완주 / 1등", value: (d) => `${n(d.climbFinishes)} / ${n(d.climbFirst)}` },
    { label: "초성 퀴즈 1등 정답", value: (d) => n(d.chosungFirst) },
  ],
  "word-tower": [
    { label: "라운드 1등", value: (d) => n(d.roundWins) },
    { label: "최고 연승", value: (d) => n(d.bestStreak) },
    { label: "한 라운드 최고 층수", value: (d) => `${n(d.maxHeight)}층` },
    { label: "쌓은 단어 / 누적 층수", value: (d) => `${n(d.words)} / ${n(d.totalHeight)}층` },
    { label: "심사 인정 / 거절·오답", value: (d) => `${n(d.approvedWords)} / ${n(d.rejectedWords)}` },
    { label: "싹쓸이 (🎯 정답 모으기)", value: (d) => n(d.completedTopics) },
  ],
  "liar-game": [
    { label: "라이어로 지목 피함 / 라이어 라운드", value: (d) => `${n(d.liarEscapes)} / ${n(d.liarRounds)}` },
    { label: "들킨 뒤 제시어 맞혀 역전", value: (d) => n(d.liarGuesses) },
    { label: "시민으로 승리 / 시민 라운드", value: (d) => `${n(d.citizenWins)} / ${n(d.citizenRounds)}` },
    { label: "라이어에게 투표 적중률", value: (d) => ratio(d.correctVotes, d.citizenRounds) },
    { label: "한 판 최고 점수", value: (d) => n(d.maxScore) },
  ],
  telepathy: [
    { label: "최고 도달 레벨", value: (d) => `레벨 ${n(d.maxLevel)}` },
    {
      label: "인원별 최고 점수",
      value: (d) => {
        const parts = [2, 3, 4, 5, 6].filter((c) => d[`maxScore${c}p`]).map((c) => `${c}인 ${n(d[`maxScore${c}p`])}`);
        return parts.length > 0 ? parts.join(" · ") : null;
      },
    },
    { label: "최고 점수", value: (d) => n(d.maxScore) },
    { label: "실수 없이 통과한 레벨", value: (d) => n(d.perfectLevels) },
    { label: "실수 / ⚡ 사용", value: (d) => `${n(d.mistakes)} / ${n(d.starsUsed)}` },
    { label: "0.25초 관용 판정으로 피한 실수", value: (d) => n(d.graceSaves) },
  ],
  perudo: [
    { label: "\"페루도!\" 적중률", value: (d) => ratio(d.dudoCorrect, d.dudoCalls) },
    { label: "\"맞아!\" 적중률", value: (d) => ratio(d.calzaCorrect, d.calzaCalls) },
    { label: "내 선언이 의심받고 버텨냄", value: (d) => n(d.bidsHeld) },
    { label: "내 선언이 들킴", value: (d) => n(d.bluffsCaught) },
    { label: "경계 적중 (모두 1개씩 잃게 함)", value: (d) => n(d.exactHits) },
    { label: "주사위 1개에서 역전승", value: (d) => n(d.oneDieComebacks) },
    { label: "한 번에 가장 많이 잃은 주사위", value: (d) => `${n(d.maxDiceLostOnce)}개` },
  ],
  dalmuti: [
    { label: "1등으로 끝냄 / 꼴찌로 끝냄", value: (d) => `${n(d.finishedFirst)} / ${n(d.finishedLast)}` },
    { label: "농노로 시작해 1등 (역전승)", value: (d) => n(d.winAsPeon) },
    { label: "달무티로 시작해 꼴찌 (강등)", value: (d) => n(d.loseAsDalmuti) },
    { label: "혁명 / 대혁명", value: (d) => `${n(d.revolutions)} / ${n(d.grandRevolutions)}` },
    { label: "조커로 마무리", value: (d) => n(d.jokerFinishes) },
    { label: "한 번에 낸 최대 카드 수", value: (d) => `${n(d.maxCardsInOnePlay)}장` },
  ],
  "five-cucumbers": [
    { label: "누적 먹은 오이", value: (d) => `${n(d.cucumbersEaten)}개` },
    { label: "판당 평균 오이", value: (d, played) => avg(d.cucumbersEaten, played) },
    { label: "마지막 트릭 생존율", value: (d) => ratio(d.finalTricksSurvived, d.finalTricks) },
    { label: "15 카드로 따낸 트릭", value: (d) => n(d.topCardTricks) },
    { label: "마지막 트릭에서 1로 방어", value: (d) => n(d.oneCardDefenses) },
    { label: "한 번에 먹은 최대 오이", value: (d) => `${n(d.maxPenaltyOnce)}개` },
    { label: "탈락한 판", value: (d) => n(d.eliminated) },
  ],
  coyote: [
    { label: "\"코요테!\" 적중률", value: (d) => ratio(d.coyoteCorrect, d.coyoteCalls) },
    { label: "내 선언이 의심받고 버텨낸 비율", value: (d) => ratio(d.bidsHeld, d.bidsChallenged) },
    { label: "하트를 하나도 잃지 않고 1위", value: (d) => n(d.flawlessWins) },
    { label: "이마에 ?·MAX→0·x2가 붙은 라운드", value: (d) => n(d.specialCardRounds) },
  ],
  "rat-a-tat-cat": [
    { label: "최저 점수 (낮을수록 좋음)", value: (d) => (d.minHandScore === undefined ? null : `${n(d.minHandScore)}점`) },
    { label: "평균 점수", value: (d, played) => avg(d.totalHandScore, played) },
    { label: "0점 퍼펙트 핸드", value: (d) => n(d.zeroHands) },
    { label: "\"랫어탯캣!\" 선언 후 1등", value: (d) => ratio(d.ratCallWins, d.ratCalls) },
    { label: "Swap 사용 / 이득 본 Swap", value: (d) => `${n(d.swaps)} / ${n(d.gainfulSwaps)}` },
  ],
  century: [
    { label: "최고 승점", value: (d) => n(d.maxScore) },
    { label: "평균 승점", value: (d, played) => avg(d.totalScore, played) },
    { label: "금화(3점) / 은화(1점)", value: (d) => `${n(d.goldCoins)} / ${n(d.silverCoins)}` },
    { label: "모은 승점 카드", value: (d) => `${n(d.pointCards)}장` },
    { label: "갈색(시나몬) 확보량", value: (d) => n(d.brownGained) },
    { label: "가장 빨리 이긴 판", value: (d) => (d.minWinRounds === undefined ? null : `${n(d.minWinRounds)}라운드`) },
  ],
  "spot-difference": [
    { label: "누적 찾은 틀린 곳", value: (d) => n(d.spotsFound) },
    { label: "오클릭률", value: (d) => ratio(d.missClicks, (d.spotsFound ?? 0) + (d.missClicks ?? 0)) },
    { label: "한 판 최다 발견", value: (d) => n(d.maxSpotsInGame) },
    { label: "오답 없는 퍼펙트 판", value: (d) => n(d.perfectGames) },
    { label: "Lv.10 봇 상대 승리", value: (d) => n(d.lv10BotWins) },
  ],
  "doodle-phone": [
    { label: "그린 그림 / 쓴 문장", value: (d) => `${n(d.drawings)} / ${n(d.texts)}` },
    { label: "원래 문장을 정확히 맞힘", value: (d) => n(d.exactGuesses) },
    { label: "받은 반응 (😂🤯👏❤️🤔)", value: (d) => n(d.reactionsReceived) },
    { label: "한 장에 받은 최다 반응", value: (d) => n(d.maxReactionsOnePage) },
    { label: "받은 투표 (점수 모드)", value: (d) => n(d.votesReceived) },
    { label: "시간 초과로 자동 제출", value: (d) => n(d.autoFilled) },
  ],
  "morph-hide": [
    { label: "최고 점수", value: (d) => n(d.maxScore) },
    { label: "끝까지 숨음 / 찜 탈출", value: (d) => `${n(d.survives)} / ${n(d.escapes)}` },
    { label: "술래로 찾은 사람 (한 판 최다)", value: (d) => `${n(d.catches)} (${n(d.maxCatches)})` },
    { label: "엉뚱한 걸 친 횟수", value: (d) => n(d.wrongHits) },
    { label: "만든 분신", value: (d) => n(d.decoys) },
  ],
  "life-skit": [
    { label: "🎬 살아 본 인생 / 장면", value: (d) => `${n(d.lives)} / ${n(d.scenes)}` },
    { label: "🏆 한 판 최고 점수", value: (d) => n(d.maxScore) },
    { label: "🌟 명장면 엔딩 / 🧭 지름길 없이 완주", value: (d) => `${n(d.bestEndings)} / ${n(d.noFast)}` },
    { label: "⚡ 지름길 / 굳은 성격", value: (d) => `${n(d.fastPicks)} / ${n(d.traits)}` },
    { label: "🦋 나비효과 / 성격이 바꾼 선택", value: (d) => `${n(d.echoes)} / ${n(d.swaps)}` },
    { label: "👏 받은 박수 / 쳐 준 박수", value: (d) => `${n(d.claps)} / ${n(d.clapsGiven)}` },
    { label: "최고 ❤️ 관계 · 최고 💰 재산", value: (d) => `${n(d.maxLove)} · ${n(d.maxMoney)}` },
  ],
  "cheat-exam": [
    { label: "최종 우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "👮 적발 · 헛짚기 · 공정한 감독", value: (d) => `${n(d.catches)} · ${n(d.falseAccuse)} · ${n(d.cleanProctor)}` },
    { label: "🕶 커닝 · 안 걸린 교시 · 걸린 횟수 · 퇴실", value: (d) => `${n(d.cheats)} · ${n(d.escapes)} · ${n(d.caught)} · ${n(d.expelled)}` },
    { label: "😇 결백 교시 · 정직상 판 · 😤 억울함", value: (d) => `${n(d.honestPeriods)} · ${n(d.spotlessGames)} · ${n(d.wrongedTimes)}` },
    { label: "💯 만점 교시 · 🚻 화장실 성공 · 🧴 지우개 성공 · 📝 쪽지", value: (d) => `${n(d.perfect)} · ${n(d.toiletWins)} · ${n(d.eraserWins)} · ${n(d.notesSent)}` },
  ],
  "anchor-drop": [
    { label: "최종 우승 / 최고 점수 · 최고 라운드", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)} · ${n(d.maxRound)}` },
    { label: "🎯 적중 / 추정 · 🎯 좁게 적중 / 좁게", value: (d) => `${n(d.hits)} / ${n(d.estimates)} · ${n(d.narrowHits)} / ${n(d.narrowBets)}` },
    { label: "⚓ 평균 닻 끌림 · 🪨 바위 · 🎈 풍선", value: (d) => `${d.pullN ? `${Math.round((d.pullSum ?? 0) / d.pullN)}%` : "—"} · ${n(d.rocks)} · ${n(d.balloons)}` },
    { label: "🔮 미션 추리 · 🏅 가장 가까움 · 🐑 따라 고침", value: (d) => `${n(d.guessOk)} / ${n(d.guesses)} · ${n(d.closest)} · ${n(d.herdRevised)}` },
    { label: "⚓ 앵커 횟수 · 데려간 사람 · 🎭 큰 거짓말 · 🤝 믿음", value: (d) => `${n(d.anchorTurns)} · ${n(d.anchorSucc)} / ${n(d.anchorFaced)} · ${n(d.bigLies)} · ${n(d.trustWins)}` },
  ],
  "one-letter-off": [
    { label: "우승 / 최고 점수", value: (d) => `${n(d.gamesWon)} / ${n(d.maxScore)}` },
    { label: "📣 정답 · ⚡ 1스텝 정답 · 🎯 짚기 전 정답 · ❌ 땡", value: (d) => `${n(d.solves)} · ${n(d.firstStepSolves)} · ${n(d.blindSolves)} · ${n(d.wrongGuesses)}` },
    { label: "🔍 짚기 성공 / 짚기", value: (d) => `${n(d.probeHits)} / ${n(d.probes)}` },
    { label: "✏️ 출제 · 출제 점수 · 골디락스", value: (d) => `${n(d.composed)} · ${n(d.setterPoints)} · ${n(d.goldilocks)}` },
  ],
  "diamond-duel": [
    { label: "승 · 무 / 최다 득점", value: (d) => `${n(d.gamesWon)} · ${n(d.draws)} / ${n(d.maxRuns)}` },
    { label: "🏏 타율 (안타/타수) · 홈런 · 타점", value: (d) => `${d.ab ? ((d.hits ?? 0) / d.ab).toFixed(3).replace(/^0/, "") : "—"} (${n(d.hits)}/${n(d.ab)}) · ${n(d.hr)} · ${n(d.rbi)}` },
    { label: "🚶 볼넷 · 삼진 · 🎯 노림수 안타 · 🏃 도루/실패", value: (d) => `${n(d.bb)} · ${n(d.so)} · ${n(d.sitHits)} · ${n(d.steals)}/${n(d.caught)}` },
    { label: "⚾ 투구 아웃 · 탈삼진 · 실점 · 무실점 이닝", value: (d) => `${n(d.outsPitched)} · ${n(d.kPitched)} · ${n(d.runsAllowed)} · ${n(d.zeroInnings)}` },
    { label: "🎉 끝내기 · 💎 만루 홈런 · 🧱 완봉 · 노히트", value: (d) => `${n(d.walkoffs)} · ${n(d.grandSlams)} · ${n(d.shutouts)} · ${n(d.noHitters)}` },
  ],
  "cctv-alibi": [
    { label: "손님으로 검거 / 손님 사건", value: (d) => `${n(d.catches)} / ${n(d.guestCases)}` },
    { label: "범인 적중 표", value: (d) => n(d.correctVotes) },
    { label: "범인으로 도주 / 범인 사건", value: (d) => `${n(d.escapes)} / ${n(d.culpritCases)}` },
    { label: "한 표도 안 받고 도주", value: (d) => n(d.cleanEscapes) },
    { label: "센서 대조 (가짜 칸 적중)", value: (d) => `${n(d.checks)} (${n(d.hits)})` },
    { label: "증언 / 목격한 사건", value: (d) => `${n(d.testimonies)} / ${n(d.witnessed)}` },
    { label: "결백한데 받은 표", value: (d) => n(d.framedVotes) },
  ],
  "fog-manor": [
    { label: "해결 (고발 / 새벽)", value: (d) => `${n(d.solves)} (${n(d.accuseSolves)} / ${n(d.dawnSolves)})` },
    { label: "빠른 해결 (자정의 추리)", value: (d) => n(d.fastSolves) },
    { label: "누명 쓴 횟수", value: (d) => n(d.wrongAccusations) },
    { label: "심문 / 수색", value: (d) => `${n(d.asks)} / ${n(d.searches)}` },
    { label: "찾은 단서 (괘종 단서)", value: (d) => `${n(d.clues)} (${n(d.bellClues)})` },
    { label: "비밀 통로 이용", value: (d) => n(d.passages) },
  ],
  "lantern-keepers": [
    { label: "탈출 (별 3개)", value: (d) => `${n(d.escapes)} (${n(d.threeStars)})` },
    { label: "받은 별 합계", value: (d) => n(d.stars) },
    {
      label: "숲별 최고 별",
      value: (d) => {
        const ids: [string, string][] = [
          ["trail", "🌲"],
          ["deep", "🌳"],
          ["shadow", "🌑"],
        ];
        const parts = ids.filter(([id]) => d[`maxStars_${id}`]).map(([id, l]) => `${l} ${"⭐".repeat(d[`maxStars_${id}`] ?? 0)}`);
        return parts.length > 0 ? parts.join(" · ") : null;
      },
    },
    { label: "주운 빛 조각 / 반딧불 병", value: (d) => `${n(d.shards)} / ${n(d.jars)}` },
    { label: "해제한 함정 / 퇴치한 괴물", value: (d) => `${n(d.disarms)} / ${n(d.banishes)}` },
    { label: "보낸 핑 / 다친 횟수", value: (d) => `${n(d.pings)} / ${n(d.hurt)}` },
  ],
  "time-loop-heist": [
    { label: "작전 성공 (별 3개)", value: (d) => `${n(d.clears)} (${n(d.threeStars)})` },
    { label: "받은 별 합계", value: (d) => n(d.stars) },
    {
      label: "작전별 최고 별",
      value: (d) => {
        const ids: [string, string][] = [
          ["plates", "1호"],
          ["two-keys", "2호"],
          ["patrol", "3호"],
          ["grand-vault", "4호"],
        ];
        const parts = ids.filter(([id]) => d[`maxStars_${id}`]).map(([id, l]) => `${l} ${"⭐".repeat(d[`maxStars_${id}`] ?? 0)}`);
        return parts.length > 0 ? parts.join(" · ") : null;
      },
    },
    { label: "입금한 보석 / 동전", value: (d) => `${n(d.gemsBanked)} / ${n(d.coinsBanked)}` },
    { label: "시간 역설 / 체포된 자아", value: (d) => `${n(d.paradoxes)} / ${n(d.caught)}` },
  ],
  "hide-and-seek": [
    { label: "최고 점수", value: (d) => n(d.maxScore) },
    { label: "찜 / 끝까지 숨음", value: (d) => `${n(d.homes)} / ${n(d.survives)}` },
    { label: "술래로 찾은 사람 (한 판 최다)", value: (d) => `${n(d.catches)} (${n(d.maxCatches)})` },
    { label: "싹쓸이", value: (d) => n(d.sweeps) },
    { label: "찜 막기", value: (d) => n(d.blocks) },
    { label: "꼬마 술래로 찾음", value: (d) => n(d.helperCatches) },
    { label: "술래와 같은 방에서 버팀", value: (d) => n(d.closeCalls) },
  ],
  "star-rummy": [
    { label: "최종 우승 / 라운드 승리", value: (d) => `${n(d.gamesWon)} / ${n(d.roundsWon)}` },
    { label: "러미 (손 다 비우기)", value: (d) => n(d.rummyOuts) },
    { label: "내려놓은 타일 (한 차례 최다)", value: (d) => `${n(d.tilesPlayed)} (${n(d.maxTurnTiles)})` },
    { label: "테이블 재배치한 차례", value: (d) => n(d.rearranges) },
    { label: "관측소에서 가져온 타일 / 전체 뽑기", value: (d) => `${n(d.observatoryPicks)} / ${n(d.draws)}` },
    { label: "혜성 내려놓기", value: (d) => n(d.wildsPlayed) },
    { label: "최고 합계 점수", value: (d) => n(d.maxTotal) },
  ],
  "play-dead": [
    { label: "최후의 생존", value: (d) => n(d.survived) },
    { label: "끝내기 (한 판 최다)", value: (d) => `${n(d.kills)} (${n(d.maxKills)})` },
    { label: "사격 명중 / 벌떡 기습 명중", value: (d) => `${n(d.blastHits)} / ${n(d.ambushHits)}` },
    { label: "죽은 척 폭로", value: (d) => n(d.exposes) },
    { label: "탄약 뺏기로 챙긴 탄약", value: (d) => n(d.ammoLooted) },
    { label: "살아서 죽은 척한 라운드", value: (d) => n(d.fakeRounds) },
    { label: "죽은 척하는 채로 승리", value: (d) => n(d.fakeWins) },
  ],
  "one-shot": [
    { label: "모은 별", value: (d) => `⭐ ${n(d.maxStars)} / 60` },
    { label: "클리어한 스테이지", value: (d) => `${n(d.maxCleared)} / 20` },
    { label: "찾은 묘수", value: (d) => `💎 ${n(d.maxMyosu)} / 4` },
    { label: "클리어 (도전)", value: (d) => ratio(d.clears, d.attempts) },
    { label: "실전 클리어 · ⭐⭐⭐", value: (d) => `${n(d.liveClears)} · ${n(d.threeStars)}` },
    { label: "인질 오사", value: (d) => `${n(d.hostageFails)}번` },
  ],
  "myosu-dojo": [
    { label: "모은 별", value: (d) => `⭐ ${n(d.maxStars)} / 105` },
    { label: "푼 문제 · ⭐⭐⭐", value: (d) => `${n(d.maxCleared)} / 35 · ${n(d.maxPerfect)}` },
    { label: "♟️ 체스 · 🎱 당구", value: (d) => `⭐ ${n(d.maxChessStars)}/45 · ⭐ ${n(d.maxCueStars)}/18` },
    { label: "🥏 알까기·컬링 · 🁢 도미노", value: (d) => `⭐ ${n(d.maxFlickStars)}/27 · ⭐ ${n(d.maxDominoStars)}/15` },
    { label: "성공 (도전)", value: (d) => ratio(d.clears, d.attempts) },
  ],
  "prism-five": [
    { label: "최고 점수 (한 스테이지)", value: (d) => n(d.maxScore) },
    { label: "클리어", value: (d) => ratio(d.clears, d.runs) },
    { label: "최고 스테이지 · FINAL 클리어", value: (d) => `STAGE ${n(d.maxStage)} · ${n(d.finalClears)}회` },
    { label: "최대 콤보", value: (d) => `${n(d.maxCombo)} HITS` },
    { label: "처치 (보스)", value: (d) => `${n(d.kills)} (${n(d.bossKills)})` },
    { label: "S 등급 / 노데스 클리어", value: (d) => `${n(d.sGrades)} / ${n(d.noDeathClears)}` },
    { label: "섬광 회피", value: (d) => `${n(d.perfectDodges)}회` },
  ],
  "crab-survival": [
    { label: "최고 점수 (한 판)", value: (d) => n(d.maxScore) },
    { label: "1등", value: (d) => ratio(d.firsts, d.matches) },
    { label: "3위 안", value: (d) => ratio(d.top3, d.matches) },
    { label: "최고 순위", value: (d) => (d.minRank === undefined ? null : `${n(d.minRank)}위`) },
    { label: "처치 (판당 평균 · 한 판 최다)", value: (d) => `${avg(d.kills, d.matches ?? 0) ?? "-"} · ${n(d.maxKills)}` },
    { label: "왕관 보유 시간", value: (d) => `${n(Math.round((d.kingSeconds ?? 0) / 60))}분` },
    { label: "최고 레벨", value: (d) => n(d.maxLevel) },
    { label: "현상금 / 역습", value: (d) => `${n(d.bounties)} / ${n(d.revenges)}` },
  ],
  "hungry-shark": [
    { label: "최고 점수 (한 잠수)", value: (d) => n(d.maxScore) },
    { label: "누적 잠수", value: (d) => `${n(d.dives)}회` },
    { label: "미션 올클리어", value: (d) => ratio(d.missionAllClears, d.dives) },
    { label: "최고 연속 미션 올클리어", value: (d) => `${n(d.maxMissionStreak)}회` },
  ],
  "merge-defense": [
    { label: "최고 웨이브 (전체)", value: (d) => (d.maxWave ? `WAVE ${n(d.maxWave)}` : null) },
    {
      label: "🛡️ 생존전 최고 (쉬움 · 보통 · 어려움)",
      value: (d) => waves3(d.maxWaveSurvivalEasy, d.maxWaveSurvivalNormal, d.maxWaveSurvivalHard),
    },
    {
      label: "⚔️ 유닛 대결 최고 (쉬움 · 보통 · 어려움)",
      value: (d) => waves3(d.maxWaveVersusEasy, d.maxWaveVersusNormal, d.maxWaveVersusHard),
    },
    { label: "처치 (누적 · 판당 평균)", value: (d, played) => `${n(d.kills)} · ${avg(d.kills, played) ?? "-"}` },
    { label: "😡 광폭화 보스·전쟁군주 처치", value: (d) => `${n(d.rageKills)}회` },
    { label: "⚡ 최고 치명타 콤보", value: (d) => (d.maxCritCombo ? `${n(d.maxCritCombo)}콤보` : null) },
    { label: "8콤보 보너스 달성률 (10웨이브 이후)", value: (d) => ratio(d.comboBonusWaves, d.lateWaves) },
    {
      label: "⚔️ 콤보 견제 (건 · 당함 · 막음 · 반격당함)",
      value: (d) =>
        d.jamsSent || d.jamsTaken || d.jamsBlocked || d.reflectsTaken
          ? `${n(d.jamsSent)} · ${n(d.jamsTaken)} · ${n(d.jamsBlocked)} · ${n(d.reflectsTaken)}`
          : null,
    },
    { label: "🎯 집중 단계 (판당 평균 · 최고)", value: (d, played) => `${avg(d.focusTotal, played) ?? "-"} · ${n(d.maxFocus)}` },
    { label: "🛡️ 결속 단계 (판당 평균 · 최고)", value: (d, played) => `${avg(d.braceTotal, played) ?? "-"} · ${n(d.maxBrace)}` },
  ],
  "for-sale": [
    { label: "최고 최종 자산", value: (d) => `$${n(d.maxTotal)}` },
    { label: "평균 최종 자산", value: (d, played) => (played ? `$${n(Math.round((d.totalMoney ?? 0) / played))}` : null) },
    { label: "가장 큰 수표", value: (d) => `$${n(d.maxCheck)}` },
    { label: "0원 수표 받은 횟수", value: (d) => n(d.zeroChecks) },
    { label: "30번 매물 보유한 판", value: (d) => n(d.had30) },
    { label: "30번 매물 보유 + 1위", value: (d) => n(d.won30) },
    { label: "30번 매물을 0원에 판 굴욕", value: (d) => n(d.sold30ForZero) },
  ],
};
