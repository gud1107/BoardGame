/**
 * Data behind the 📚 게임 도감 page (`/guide`) and the in-game 📖 first-play
 * coach (`FirstPlayCoach`). Everything per-game that a newcomer needs is
 * already elsewhere — the "30초 핵심 룰" in `roomRulebookSummaries.ts`, the
 * 1~5 star rating in `gameDifficulty.ts`, genres/players/time on `GameMeta`.
 * This file only holds what is guide-specific:
 *
 * - `STARTER_COURSE`: the "처음이라면 이 순서로" path — short, ★1 games that
 *   work solo or with bots, one per mood genre, so a first-timer sees the
 *   range of the catalog in ~40 minutes without needing friends online.
 * - `ORIGINAL_DIFFERENCES`: for games adapted from a published board game,
 *   where the app deliberately plays differently from the box rules (단판
 *   승부, 목숨 수, 차등 페널티…). Shown as "📜 원작과 다른 점" so someone who
 *   knows the original isn't surprised. Sourced from the `boardGameRule/`
 *   docs' own "원작과 다른 점 / 하우스룰 / [앱 규칙]" sections. Games this
 *   project designed itself have no entry (there is no original to differ
 *   from).
 */

export interface StarterStep {
  gameId: string;
  /** Why this game is on the path, one short sentence. */
  why: string;
}

export const STARTER_COURSE: StarterStep[] = [
  { gameId: "color-recall", why: "슬라이더 3개만 움직이면 끝. 2분이면 한 판이라 사이트에 손이 익어요." },
  { gameId: "noon-draw", why: "신호가 뜨면 누르기만 하면 돼요. 실시간 대전이 어떤 느낌인지 1분 만에 알 수 있어요." },
  { gameId: "dice-city", why: "모두 같은 주사위로 내 지도에 건물을 지어요. 💡 추천 버튼이 있어서 전략 게임 첫 판으로 부담이 없어요." },
  { gameId: "dokkaebi-cave", why: "더 들어갈까, 돌아갈까? 몰래 고르는 눈치 게임의 기본 감각을 가장 쉽게 배워요." },
  { gameId: "telepathy", why: "말없이 다 같이 숫자를 순서대로 내는 협동 게임이에요. 져도 다 같이 웃어요." },
  { gameId: "strange-corridor", why: "밤 복도에서 달라진 곳을 찾는 짧은 레이스예요. 혼자서도 되고, 추리·공포 장르 맛보기로 좋아요." },
];

/** After the starter course: needs real people, but is the best "first game with friends". */
export const STARTER_WITH_FRIENDS = { gameId: "liar-game", why: "친구 3명 이상이 모이면 첫 판으로 가장 무난해요. 제시어 하나로 바로 웃음이 터져요." };

export const ORIGINAL_DIFFERENCES: Record<string, string[]> = {
  dalmuti: ["원작은 여러 라운드를 돌며 계급이 바뀌지만, 여기서는 단판(1라운드) 승부예요."],
  coyote: [
    "하트 2개로 시작해요(원작은 3개).",
    "라운드 첫 선언은 1 이상이어야 해요(0·음수로 시작 금지).",
    "직전보다 딱 1만 올리는 선언은 사람마다 라운드당 1번만 쓸 수 있어요. 쓴 뒤로는 2 이상 올려야 해요.",
  ],
  perudo: [
    "차등 페널티: 의심이 맞으면 선언자가 (선언 − 실제)개, 틀리면 의심한 사람이 (실제 − 선언 + 1)개를 잃어요(원작은 1개씩).",
    "실제 개수가 선언과 정확히 같으면 의심한 사람 1개에 더해 선언자를 뺀 나머지 전원도 1개씩 잃어요.",
  ],
  "las-vegas": ["원작은 4라운드지만 여기서는 단판(1라운드) 승부예요."],
  "love-letter": ["원작은 여러 판 동안 호감 토큰을 모으지만, 여기서는 단판 승부예요."],
  "mal-dalli-ja": ["대각선 슬라이드는 금지, 상하좌우로만 미끄러져요(하우스룰)."],
  "five-cucumbers": ["원작은 오이 6개 이상이면 탈락이에요. 방장이 5개(하우스룰)나 6개 중에서 골라요."],
  omok: [
    "금수 자리에는 아예 둘 수 없어요(✖ 표시). 공식 렌주는 두면 패배예요.",
    "렌주 개시 규칙(스왑 등)은 없어요. 대신 다시 하기마다 흑백이 바뀌어요.",
  ],
  chess: [
    "터치무브가 없어요. 기물을 골랐다 바꿔도 되고, 놓는 순간 수가 확정돼요.",
    "3회 반복·50수 규칙은 청구하지 않아도 바로 무승부예요.",
  ],
  telepathy: [
    "2~6인에 봇과 혼자 하기도 돼요(원작 2~4인).",
    "가장 낮은 카드만 낼 수 있어요. 카드는 0.6초 꾹 눌러서 내요.",
    "0.25초 안에 거의 동시에 낸 카드는 낮은 카드를 먼저 낸 것으로 바로잡아요.",
    "진행 중엔 채팅·이모지가 잠기고, 원작에 없는 점수·랭킹이 있어요.",
  ],
  "doodle-phone": ["원작엔 승패가 없지만, 여기서는 받은 리액션 수로 '웃음왕' 순위를 매겨요."],
  "great-legacy": ["4인은 원작 그대로예요. 8인은 원작에 없는 변형이에요(110코인·특수 카드 10장으로 다시 맞춤)."],
  "memory-feast": ["기본은 라운드마다 토큰 1개씩 놓아요. 원작 방식(라운드 N에 N개)은 방 설정에서 고를 수 있어요."],
};

export function getOriginalDifferences(gameId: string): string[] {
  return ORIGINAL_DIFFERENCES[gameId] ?? [];
}

/** localStorage key: the in-game 📖 coach has been opened at least once for this game. */
export function coachSeenKey(gameId: string): string {
  return `guide-coach-seen:${gameId}`;
}
