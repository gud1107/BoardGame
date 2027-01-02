import { GAME_REGISTRY } from "@/games/registry";
import type { GameId } from "@/games/types";

/**
 * A change belongs either to one specific game (its `GameId`, e.g.
 * "grid-poker") or to `"common"` for cross-cutting changes (site-wide audio,
 * hub/lobby UI, etc.) that don't map to a single game.
 */
export type PatchNoteGameTag = GameId | "common";

export type PatchNoteChangeType = "FEAT" | "FIX" | "IMPROVE";

export interface PatchNoteChange {
  game: PatchNoteGameTag;
  type: PatchNoteChangeType;
  desc: string;
}

export interface PatchNoteEntry {
  /** SemVer string, e.g. "v1.4.0". */
  version: string;
  /** ISO date the change actually shipped (matches the HANDOFF.md session date / git commit date), e.g. "2026-08-27". */
  releaseDate: string;
  /** One-line headline for the release. */
  title: string;
  changes: PatchNoteChange[];
}

/**
 * Ordered **newest release first** — the `/patch-notes` page renders this
 * array as-is, so any new entry must be unshifted onto the front, not
 * appended.
 *
 * Coverage (confirmed with the user 2026-09-01 via AskUserQuestion): backfilled
 * from the very first commit (2026-08-01) through 2026-10-04 (latest backfill), one entry per
 * calendar date that shipped a user-facing change — derived from `git log`
 * (excluding `docs(handoff)`/internal-doc-only commits) and cross-checked
 * against HANDOFF.md for the more recent, more detailed sessions. A single
 * date with zero user-facing commits (2026-08-06, internal docs only) has no
 * entry — the array is not guaranteed to have one row per calendar day.
 *
 * Keep each `desc` short (≤ PATCH_NOTE_DESC_MAX chars, enforced by patchNotes.test.ts) —
 * one line per game per date, headline features only. Admin-only changes
 * (관리자 허브·통계·알림) never go here; add them to `adminChangelog.ts`.
 *
 * The page renders one card per date (`patchNoteDays.ts`): a game with
 * DAY_GROUP_COLLAPSE_AT+ lines on one date — counted across all that day's
 * versions — starts folded behind a one-line summary, which you must add to
 * `PATCH_NOTE_DAY_SUMMARIES` (patchNoteDays.test.ts enforces it). Versions
 * must be unique; check the newest version before adding an entry.
 *
 * Version bump rule (confirmed with the user 2026-08-27, applied
 * retroactively): a date containing any FEAT → minor (+0.1.0), reset patch to
 * 0; a date with only FIX/IMPROVE → patch (+0.0.1). v1.0.0 is the actual
 * first shipped commit (2026-08-01), not an arbitrary retroactive line —
 * this supersedes the earlier "2026-08-24 as v1.0.0 baseline" decision now
 * that full history is in scope.
 */
/**
 * Longest allowed `desc` (characters), checked by patchNotes.test.ts. Raise or
 * lower this one number to change the rule; 120 ≈ two lines on mobile.
 */
export const PATCH_NOTE_DESC_MAX = 120;

export const PATCH_NOTES: PatchNoteEntry[] = [
  {
    version: "v1.345.2",
    releaseDate: "2027-01-03",
    title: "🛗 공포의 엘리베이터 — 문 앞에서 안 기다려요, 바로 들어와요!",
    changes: [
      { game: "horror-elevator", type: "IMPROVE", desc: "🚶 손님이 문 앞에 멈춰 서지 않아요 — 걸어와서 문에 닿는 순간 그대로 들어와요 (손님당 7~5초)" },
      { game: "horror-elevator", type: "IMPROVE", desc: "💥 닫힘을 누르면 문이 0.15초 만에 쾅! 반대 버튼으로 뒤집을 수 있는 시간도 0.5초로 짧아졌어요" },
      { game: "horror-elevator", type: "FIX", desc: "🐢 방 만들기의 속도 안내가 예전 시간(13~9초)으로 적혀 있던 것을 고쳤어요" },
    ],
  },
  {
    version: "v1.345.1",
    releaseDate: "2027-01-03",
    title: "🔎 폰에서 더 잘 보이고, 더 잘 눌리게 — 모든 게임 공통",
    changes: [
      { game: "common", type: "IMPROVE", desc: "📱 폰에서 읽기 힘들던 작은 글자를 11px 이상으로 키웠어요. 긴 게임판도 80%로 줄이지 않고 원래 크기로 보여요" },
      { game: "common", type: "IMPROVE", desc: "👆 대기실의 봇 추가·초대 링크·설정 버튼이 커졌고, 전체화면에선 판 안의 소리·룰북 버튼을 숨겨 판이 넓어져요" },
      { game: "common", type: "IMPROVE", desc: "🚪 나가기 창은 '계속하기'를 오른쪽에 크게, 창은 Esc로 닫혀요. 흐렸던 글자도 진하게. 전체 룰북은 윗줄 📖 룰 안에" },
      { game: "common", type: "FIX", desc: "🤖 폰의 좁은 칸에서 봇 이름이 잘려 모두 똑같아 보이던 것을 '🤖 봇 2'처럼 번호까지 보이게 고쳤어요" },
    ],
  },
  {
    version: "v1.345.0",
    releaseDate: "2027-01-02",
    title: "🕹️ 새 게임 바닥 오락실 — 3, 2, 1… 바닥이 사라진다!",
    changes: [
      { game: "floor-arcade", type: "FEAT", desc: "🕹️ 새 게임! 라운드마다 규칙이 바뀌는 3D 오락실 바닥 — 낙하 · 구멍 · 틈 · 내 색 · 두더지 · 길 외우기 · 빨간불 · 빛 공 8가지" },
      { game: "floor-arcade", type: "FEAT", desc: "🫧 붉게 덜컹거리던 칸이 진짜로 떨어져요. 빠져도 볼풀에 퐁당, 2초면 복귀 — 탈락 없이 끝까지 함께 놀아요" },
      { game: "floor-arcade", type: "FEAT", desc: "🎪 마지막은 10초마다 모드가 바뀌는 총출동, 점수 2배! 👊 밀치기도 있는 2~8인 온라인, AI 봇 Lv.1~10" },
    ],
  },
  {
    version: "v1.344.0",
    releaseDate: "2027-01-02",
    title: "🔥 횃불 원정대 — 이제 영웅들이 스스로 싸워요",
    changes: [
      { game: "torch-expedition", type: "FEAT", desc: "⚔️ 전투에서 카드를 직접 내지 않아요 — 영웅들이 번갈아 공격하고, 막고, 서로 지켜 줘요" },
      { game: "torch-expedition", type: "IMPROVE", desc: "🎁 내가 할 일은 준비! 문 · 카드 보상 · 유물 · 모닥불 · 상인에서 고른 것이 싸움 실력이 돼요" },
      { game: "torch-expedition", type: "IMPROVE", desc: "⏱ 기다림이 줄어 한 판이 약 8~25분으로 짧아졌어요" },
    ],
  },
  {
    version: "v1.343.0",
    releaseDate: "2027-01-02",
    title: "🗝️ 태엽 인형인 척 — 더 넓은 가게, 더 티 나는 장난",
    changes: [
      { game: "windup-pretend", type: "FEAT", desc: "🤹 다 같이 춤추는 규칙을 없앴어요. 태엽 인형은 제멋대로 움직이고, 살아 있는 인형은 크고 요란한 장난으로 티가 나요" },
      { game: "windup-pretend", type: "FEAT", desc: "🫨 장난을 참으면 몸이 움찔움찔, 친 뒤엔 킥킥! 🔔 시계공의 종은 가까운 인형의 장난기를 채우는 간지럼 종이 됐어요" },
      { game: "windup-pretend", type: "IMPROVE", desc: "🗺️ 가게가 약 두 배로 넓어졌어요 — 진열장 · 로켓 · 선물 상자 뒤에 숨고, 작은 지도로 길을 찾아요. 태엽 인형은 최대 72개" },
    ],
  },
  {
    version: "v1.342.1",
    releaseDate: "2027-01-02",
    title: "🃏 원카드 — 누구 차례인지 한눈에, 카드는 손끝에서 휙!",
    changes: [
      { game: "one-card", type: "IMPROVE", desc: "🧭 둥근 테이블로 바뀌었어요 — 지금 › 다음 › 그다음 순서 줄, 차례를 따라가는 금색 테두리와 화살표, 🚩 선 표시" },
      { game: "one-card", type: "IMPROVE", desc: "✨ 원카드! 외침 · 날아가는 공격 · 점프 · 방향 전환 · 무늬 바꾸기마다 새 이펙트, 카드도 부드럽게 날아가요" },
      { game: "one-card", type: "FIX", desc: "📡 연결이 잠깐 끊기면 그 차례 내내 카드가 안 눌리던 문제를 고쳤어요 — 자동으로 다시 보내요" },
      { game: "one-card", type: "IMPROVE", desc: "👆 카드를 누르거나 위로 밀어서 내기 · 못 내는 카드는 이유 안내 · 글씨와 카드를 더 크고 또렷하게" },
    ],
  },
  {
    version: "v1.341.1",
    releaseDate: "2027-01-02",
    title: "🛗 공포의 엘리베이터 — 번개처럼 여닫고, 코앞에서 막아라!",
    changes: [
      { game: "horror-elevator", type: "IMPROVE", desc: "⚡ 문이 누르자마자 0.3초 만에 여닫혀요 · 손님 사이 기다림도 짧아졌어요" },
      { game: "horror-elevator", type: "IMPROVE", desc: "↔️ 0.7초 안에 반대 버튼을 누르면 뒤집혀요 — 들어오던 괴물을 코앞에서 막고, 닫히던 문을 다시 열어요" },
      { game: "horror-elevator", type: "IMPROVE", desc: "👹 괴물은 멀리서 머뭇거리다 막판에 달려들어요 · 문 앞에서 기다리지 않고 바로 들어와요 (손님당 8~6초)" },
      { game: "horror-elevator", type: "IMPROVE", desc: "⏱ 누를 때마다 내 반응 시간이 화면에 떠요 · ⚡ 보너스 구간은 제한 시간의 앞 절반" },
    ],
  },
  {
    version: "v1.340.0",
    releaseDate: "2026-12-31",
    title: "🔔 새 게임 벨튀 대작전 — 누르고 튀어라!",
    changes: [
      { game: "ding-dong-dash", type: "FEAT", desc: "🔔 새 게임! 벨을 누를 집을 고르면 그 집 주인이 진짜로 쫓아와요. 문 앞에서 오래 버틸수록 점수가 커지는 3D 추격전" },
      { game: "ding-dong-dash", type: "FEAT", desc: "⏸️ 문이 열리면 화면이 멈추고 도망치는 사람과 쫓는 사람의 랜덤 증강 19가지가 저절로 붙어요. 모두 확인하면 바로 추격 시작" },
      { game: "ding-dong-dash", type: "FEAT", desc: "🏃 쓰레기통을 차고 아지트로 숨으세요! 돌아가며 집주인을 맡는 2~6인 온라인, AI 봇 Lv.1~10" },
    ],
  },
  {
    version: "v1.339.0",
    releaseDate: "2026-12-31",
    title: "🎨 새 게임 물감 총싸움 — 마당을 우리 색으로!",
    changes: [
      { game: "paint-fight", type: "FEAT", desc: "🎨 새 게임! 땅을 더 넓게 칠한 팀이 이기는 3D 팀 대결 — 우리 색 위에선 🌊 미끄러지며 빨라지고 물감이 차요" },
      { game: "paint-fight", type: "FEAT", desc: "🔫 물총 · 🖌️ 롤러 · 🪣 바가지 중에 골라요. 💣 풍선으로 한 방에 덮고 🌧️ 먹구름으로 막판 뒤집기" },
      { game: "paint-fight", type: "FEAT", desc: "🙈 마지막 20초엔 점수가 가려지고 두구두구 결과 발표! 2~8인 온라인, AI 봇 Lv.1~10, 색 대신 볼 수 있는 무늬" },
    ],
  },
  {
    version: "v1.338.0",
    releaseDate: "2026-12-31",
    title: "🛷 새 게임 비탈길 썰매 — 산이 무너진다, 달아나!",
    changes: [
      { game: "slope-sled", type: "FEAT", desc: "🛷 새 게임! 눈사태에 쫓기며 내려가는 3D 썰매 — 빙하 틈 앞 점프대에서 👊 밀치고, 뜨면 🌀 돌아서 더 빨리" },
      { game: "slope-sled", type: "FEAT", desc: "🤳 뒤가 보이는 화면 · 묻히면 ⛄ 눈덩이로 복수 · 나무 썰매 · 비료 포대 · 빨간 대야 중에 골라 타요" },
      { game: "slope-sled", type: "FEAT", desc: "♾️ 혼자 끝없는 비탈(공개 랭킹) · 🏠 산장까지 경주와 🌨️ 마지막 썰매는 2~8인, AI 봇 Lv.1~10" },
    ],
  },
  {
    version: "v1.337.0",
    releaseDate: "2026-12-31",
    title: "🎣 새 게임 밤낚시 대물 대회 — 찌가 솟는다… 지금!",
    changes: [
      { game: "night-fishing", type: "FEAT", desc: "🎣 새 게임! 저수지에 둘러앉아 차례 없이 동시에 낚시하는 3D 대회 — 찌를 읽고 ❗챔질, 줄이 터지지 않게 끌어와요" },
      { game: "night-fishing", type: "FEAT", desc: "🫧 먼저 낚는 사람이 임자인 고기떼 · 🐉 남이 지치게 한 저수지의 주인 가로채기 · 🔦 남의 찌에 손전등 한 번" },
      { game: "night-fishing", type: "FEAT", desc: "🌫️ 새벽 안개에 점수가 가려졌다가 어탁으로 공개 · 🏆 혼자 기록 도전, 여럿이 1~6인, AI 봇 Lv.1~10" },
    ],
  },
  {
    version: "v1.336.0",
    releaseDate: "2026-12-30",
    title: "🧸 인형뽑기 한판 — 구경도 재밌게, 첫 판은 친절하게",
    changes: [
      { game: "claw-catch", type: "FEAT", desc: "🙏👏😱😂 남의 집게가 움직이는 동안 한마디를 띄워요 · 5~6명이면 고르는 시간이 15초로 빨라져요" },
      { game: "claw-catch", type: "FEAT", desc: "✊ 처음 세 번은 바늘이 가운데에 올 때 느려지고 단추가 「지금!」으로 바뀌어요" },
      { game: "claw-catch", type: "IMPROVE", desc: "🐷 둘이 할 때는 황금 돼지가 한 바퀴 일찍 · 🔊 툭 떨어지는 소리와 아깝게 놓친 소리가 휴대폰에서도 잘 들려요" },
    ],
  },
  {
    version: "v1.335.0",
    releaseDate: "2026-12-30",
    title: "🧸 새 게임 인형뽑기 한판 — 출구 바로 앞에서 툭!",
    changes: [
      { game: "claw-catch", type: "FEAT", desc: "🧸 새 게임! 뽑기 기계 한 대를 다 같이 쓰는 3D 인형뽑기 — 집게를 겨눠 내리고, 흔들림 한가운데서 ✊ 꽉! 딱 한 번" },
      { game: "claw-catch", type: "FEAT", desc: "🎫 남의 차례엔 뽑을지 놓칠지 예측 · 💗 나만의 소원 인형 · 🔥 힘 코인 · 마지막 바퀴의 🐷 황금 돼지" },
      { game: "claw-catch", type: "FEAT", desc: "🏆 혼자 기록 도전(공개 랭킹) · 여럿이 1~6인, AI 봇 Lv.1~10" },
    ],
  },
  {
    version: "v1.334.0",
    releaseDate: "2026-12-29",
    title: "📷 진실의 고개 — 증거 설명에 맞는 사진",
    changes: [
      { game: "hill-of-truth", type: "IMPROVE", desc: "📷 부서진 소품 상자 · 멍든 팔 · 깨진 화분 증거에 설명과 맞는 사진이 나와요 (Lv.2 이상)" },
    ],
  },
  {
    version: "v1.333.0",
    releaseDate: "2026-12-28",
    title: "🥣 새 게임 묵사발은 싫어! — 칼끝 앞의 도토리묵",
    changes: [
      { game: "muk-escape", type: "FEAT", desc: "🥣 새 게임! 도마 위의 도토리묵이 되어 좌우로만 움직여 칼을 피해요 — 닿으면 그 선대로 잘리고, 남은 %가 점수" },
      { game: "muk-escape", type: "FEAT", desc: "🏁 혼자 완주 · ♾️ 끝없는 도마(공개 랭킹) — 순한맛 · 매운맛 · 불맛 세 난이도" },
      { game: "muk-escape", type: "FEAT", desc: "👨‍🍳 돌아가며 주방장 — 친구가 도마를 그어 직접 칼을 놓아요 · 🥣 다 함께 도망 (2~6인, AI 봇 Lv.1~10)" },
    ],
  },
  {
    version: "v1.332.0",
    releaseDate: "2026-12-28",
    title: "🔥 횃불 원정대 — 3D 던전과 처음 하는 사람을 위한 안내",
    changes: [
      { game: "torch-expedition", type: "FEAT", desc: "🧊 던전이 3D가 됐어요 — 내 캐릭터가 영웅 장비를 들고 서고, 적 23종과 문·모닥불·상인·보물방이 눈앞에 (2D로 바꾸기 가능)" },
      { game: "torch-expedition", type: "FEAT", desc: "💡 지금 할 일을 한 줄로 알려 줘요 — 낼 만한 카드와 고를 만한 문에는 추천 표시, 끄고 켤 수 있어요" },
      { game: "torch-expedition", type: "FEAT", desc: "📘 새로운 방에 처음 들어가면 그 방에서 할 일을 짧게 설명해요 · ? 단추로 다시 보기" },
      { game: "torch-expedition", type: "IMPROVE", desc: "👀 적 머리 위에 다음 행동과 노리는 사람 · 카드를 고르면 줄어들 체력 미리보기 · 적이나 동료를 누르면 자세히" },
    ],
  },
  {
    version: "v1.331.0",
    releaseDate: "2026-12-28",
    title: "📦 탄막 택배 — 피하기만 하던 게임이 진짜 택배 근무로",
    changes: [
      { game: "bullet-parcel", type: "FEAT", desc: "🚪 배송 업무 — 상자를 들고(최대 3개) 송장에 적힌 호수 문 앞까지 나르면 📷 배송 완료, ⭐ 실적이 쌓여요" },
      { game: "bullet-parcel", type: "FEAT", desc: "📦 짐마다 달라요 — 💧 생수는 느려지고, 🧊 신선식품은 8초 안에, 🏺 파손주의는 맞으면 깨져요 · 🔕 부재중이면 택배함으로" },
      { game: "bullet-parcel", type: "FEAT", desc: "🕖 07:00 출근, 20초마다 바뀌는 현장 — 까대기 · 개 조심 · 엘리베이터 점검 · 폭염 · 소나기 · 퇴근길 · 야간 물량" },
      { game: "bullet-parcel", type: "FEAT", desc: "📞 상자를 3건 놓치면 클레임 탄막 · 🥤 5건 배송마다 고객이 둔 음료수 · 혼자 버티기는 ⭐ 5개로 뽁뽁이 보충" },
      { game: "bullet-parcel", type: "FEAT", desc: "📋 끝나면 오늘의 업무 일지 — 배송 건수·나른 무게·걸은 거리·파손·수수료 · 새 업적 4개 · 배송 랭킹" },
    ],
  },
  {
    version: "v1.330.0",
    releaseDate: "2026-12-28",
    title: "🛟 딱 맞춰 타! — 1인칭 시점과 공격·부상",
    changes: [
      { game: "lifeboat-rush", type: "FEAT", desc: "👁️ 내 눈으로 보는 1인칭이 기본이 됐어요 — 마우스·Q/E·터치로 둘러보고, V나 버튼으로 위에서 보기로 바꿔요" },
      { game: "lifeboat-rush", type: "FEAT", desc: "🧭 내가 보는 쪽이 위인 방향 지도 · 안 보이는 열린 보트는 화면 끝 화살표와 거리로 알려 줘요" },
      { game: "lifeboat-rush", type: "FEAT", desc: "👊 공격 추가 — 세 대 맞으면 넘어지고 🤕 부상으로 느려져요. 가만히 서서 🩹 붕대를 감으면 회복 (방 옵션으로 끄기)" },
    ],
  },
  {
    version: "v1.329.0",
    releaseDate: "2026-12-28",
    title: "👊 새 게임 한판 붙자! — 여섯 무술인의 실시간 3D 격투",
    changes: [
      { game: "hanpan-fight", type: "FEAT", desc: "👊 새 게임 한판 붙자! — 태권도 · 씨름 · 복싱 · 부적술 · 탈춤 · 검술, 여섯 무술인의 1~6인 실시간 3D 격투" },
      { game: "hanpan-fight", type: "FEAT", desc: "🏆 혼자 연승 도전(공개 랭킹) · 🥊 온라인 1:1 · 👑 3~6인 연승전 — 기다리는 동안엔 📣 응원과 승부 예측" },
      { game: "hanpan-fight", type: "FEAT", desc: "🎯 조작 배우기 아홉 단계 · 한 키보드로 둘이 · 게임패드 · 휴대폰 터치 · AI 봇 Lv.1~10 · 업적 10개" },
      { game: "hanpan-fight", type: "FEAT", desc: "🌐 상대가 멀리 있어도 내 단추는 바로 나가요 — 끊기면 AI가 이어 싸우고, 돌아오면 다시 조종해요" },
    ],
  },
  {
    version: "v1.328.2",
    releaseDate: "2026-12-28",
    title: "🛗 공포의 엘리베이터 — 안 누르면 저절로 타요",
    changes: [
      { game: "horror-elevator", type: "IMPROVE", desc: "🚶 시간 안에 버튼을 안 누르면 손님이 저절로 타요 — 괴물도요! 괴물이면 늦기 전에 ▶◀ 닫힘" },
      { game: "horror-elevator", type: "IMPROVE", desc: "👆 열림 · 닫힘 버튼이 손을 떼기 전, 누르는 순간 바로 반응해요 (벽의 버튼도)" },
    ],
  },
  {
    version: "v1.328.1",
    releaseDate: "2026-12-27",
    title: "📡 공벼락 — 방장이 나가거나 끊겨도 판이 바로 이어져요",
    changes: [
      { game: "ball-storm", type: "FIX", desc: "👑 방장이 나갔을 때 다음 사람이 이어받지 못하고 멈추던 문제를 고쳤어요" },
      { game: "ball-storm", type: "FIX", desc: "📱 방장이 앱을 내려 멈춰도 8초쯤 뒤 다른 사람이 판을 이어받아요" },
      { game: "ball-storm", type: "FIX", desc: "📡 잠깐 끊겼다 돌아오면 '연결 실패' 화면 대신 하던 판으로 바로 돌아가요" },
    ],
  },
  {
    version: "v1.328.0",
    releaseDate: "2026-12-27",
    title: "⛈️ 공벼락 다듬기 — 온라인 조작이 바로바로, 휴대폰에서 더 부드럽게",
    changes: [
      { game: "ball-storm", type: "IMPROVE", desc: "🌐 손님도 누르자마자 움직여요 — 화면에서 피했는데 맞던 일이 크게 줄었어요" },
      { game: "ball-storm", type: "IMPROVE", desc: "📱 휴대폰에서 훨씬 부드러워요 (8인전 기준 프레임 약 2배)" },
      { game: "ball-storm", type: "IMPROVE", desc: "🔊 배경음을 낮추고 대포 조준 · 새 공 알림 소리를 또렷하게" },
      { game: "ball-storm", type: "IMPROVE", desc: "🎬 로비 포스터와 미리보기 영상, 공유 카드를 넣었어요" },
      { game: "common", type: "IMPROVE", desc: "💇 일부 3D 캐릭터의 머리카락을 가볍게 그려요 — 3D 게임이 전체적으로 덜 버벅여요" },
    ],
  },
  {
    version: "v1.327.1",
    releaseDate: "2026-12-27",
    title: "🏮 그림자 조각가 — 등불 흔들기 고침 · 미리보기 영상",
    changes: [
      { game: "shadow-sculptor", type: "FIX", desc: "🏮 먼저 찾자마자 등불을 흔들면 상대 화면에 전해지지 않던 문제를 고쳤어요" },
      { game: "shadow-sculptor", type: "IMPROVE", desc: "🎬 로비 포스터와 미리보기 영상, 초대 링크 그림을 넣었어요" },
    ],
  },
  {
    version: "v1.327.0",
    releaseDate: "2026-12-27",
    title: "⛈️ 새 게임 공벼락 — 사방에서 쏟아지는 공을 피해라",
    changes: [
      { game: "ball-storm", type: "FEAT", desc: "⛈️ 새 게임 공벼락 — 사방의 대포가 쏘는 공을 피해 끝까지 살아남는 1~8인 실시간 3D 서바이벌" },
      { game: "ball-storm", type: "FEAT", desc: "🏆 혼자 기록 도전(공개 랭킹) · 🎉 3/5/7라운드 파티 · 공 6종 · 경기장 3곳 · 75초 뒤엔 공벼락" },
      { game: "ball-storm", type: "FEAT", desc: "🏪 라운드 사이 상점 — 👟 몸놀림 키우기, 🎁 상자에서 방망이 · 방패 · 얼음 종 · 순간이동 · 충격파" },
      { game: "ball-storm", type: "FEAT", desc: "🎪 탈락해도 관중 대포로 계속 참여 · AI 봇 Lv.1~10 · 업적 7개" },
    ],
  },
  {
    version: "v1.326.0",
    releaseDate: "2026-12-27",
    title: "🏮 새 게임 그림자 조각가 — 딱 한 각도에서 토끼가 돼요",
    changes: [
      { game: "shadow-sculptor", type: "FEAT", desc: "🏮 새 게임 그림자 조각가 — 뜻 모를 조각을 돌려 한지 그림자를 밑그림에 맞추는 1~8인 동시 진행 3D 퍼즐" },
      { game: "shadow-sculptor", type: "FEAT", desc: "🕯️ 그림자 34가지 · 조각 하나가 그림자 두 개를 만드는 두 개의 등불 · 두 조각을 합치는 쪼개진 조각" },
      { game: "shadow-sculptor", type: "FEAT", desc: "👆 끌어서 돌리기 · 두 손가락 비틀기 · 키보드 — 정답 가까이서는 천천히 돌고, 다 맞으면 그림이 살아나요" },
      { game: "shadow-sculptor", type: "FEAT", desc: "🏮 먼저 찾으면 남의 등불 흔들기 · 💡 힌트 · 혼자 연습 ⭐ 기록 · AI 봇 Lv.1~10 · 업적 8개" },
    ],
  },
  {
    version: "v1.325.0",
    releaseDate: "2026-12-27",
    title: "🌐 온라인 총점검 — 방장이 나가도 멈추지 않아요",
    changes: [
      { game: "common", type: "FIX", desc: "🌐 실시간 게임에서 새로고침한 직후 방장이 나가면 남은 사람 화면이 대기실에 멈추던 문제를 고쳤어요 (빙의의 밤·태엽 인형인 척 등 21개 게임)" },
      { game: "windup-pretend", type: "IMPROVE", desc: "🤖 상대가 나가 AI가 이어받거나 다시 돌아오면 알려 줘요" },
      { game: "morph-hide", type: "IMPROVE", desc: "🤖 상대가 나가 AI가 이어받거나 다시 돌아오면 알려 줘요" },
      { game: "possession-night", type: "IMPROVE", desc: "🤖 상대가 나가 AI가 이어받거나 다시 돌아오면 알려 줘요" },
      { game: "windup-pretend", type: "IMPROVE", desc: "🎬 로비 포스터와 미리보기 영상을 넣었어요" },
    ],
  },
  {
    version: "v1.324.0",
    releaseDate: "2026-12-26",
    title: "🔊 게임 소리 총점검 · 🎬 모든 게임에 미리보기 영상",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🔊 배경음이 유독 작던 게임 15개를 다른 게임과 비슷한 크기로 키웠어요 (태엽 인형인 척·한끗 차이·그 색 그대로 등)" },
      { game: "common", type: "IMPROVE", desc: "🔔 음악에 묻히던 효과음을 또렷하게 — 탄막 택배 레이저 경고, 와르르 타워 삐걱 소리, 볼링·미니골프 힘 게이지 등" },
      { game: "common", type: "FIX", desc: "⚡ 소리를 켜 둔 분은 페이지를 열 때마다 화면을 두 번 그리던 문제를 고쳤어요" },
      { game: "windup-pretend", type: "IMPROVE", desc: "🏷️ 이름표가 잘리지 않고, 가까이 가도 화면을 가리지 않아요" },
    ],
  },
  {
    version: "v1.323.0",
    releaseDate: "2026-12-26",
    title: "🗝️ 새 게임 태엽 인형인 척 — 쉿, 나는 태엽 인형입니다",
    changes: [
      { game: "windup-pretend", type: "FEAT", desc: "🗝️ 새 게임 태엽 인형인 척 — 태엽 인형 수십 개 사이에 숨어 별사탕을 모으고 탈출하는 2~6인 실시간 3D 숨바꼭질" },
      { game: "windup-pretend", type: "FEAT", desc: "🎵 오르골 곡마다 모두 걷고·돌고·인사하고·앉고·만세 — 닭걸음·들썩춤·🔩 나사 응가 같은 장난은 어울리는 곡에 묻혀요" },
      { game: "windup-pretend", type: "FEAT", desc: "🔔 시계공은 태엽을 감아 보고 멈춤 종을 쳐요 · 진짜 태엽 인형도 가끔 고장 나 똑같은 장난을 쳐요" },
      { game: "windup-pretend", type: "FEAT", desc: "🎭 잡혀도 무대 뒤에서 태엽 인형을 고장 내 친구를 도와요 · 혼자 연습 · AI 봇 Lv.1~10 · 업적 7개" },
    ],
  },
  {
    version: "v1.322.0",
    releaseDate: "2026-12-26",
    title: "🎭 새 게임 무지의 장막 — 누구로 태어날지 모른 채 법을 정하라",
    changes: [
      { game: "veil-of-ignorance", type: "FEAT", desc: "🎭 새 게임 무지의 장막 — 누구로 태어날지 모른 채 법에 투표하고, 그 법대로 살아가는 3~8인 철학 투표 게임" },
      { game: "veil-of-ignorance", type: "FEAT", desc: "🌫️ 세대가 지날수록 내 신분 힌트가 또렷해져요 · 비밀 신념 5가지 · 📣 두 표짜리 목소리 · 🔥 격차가 크면 혁명" },
      { game: "veil-of-ignorance", type: "FEAT", desc: "📜 법 카드 30장 — 숫자만 보면 신분별 이익이 바로 보이고, 카드마다 생각할 질문이 하나씩 적혀 있어요" },
      { game: "veil-of-ignorance", type: "FEAT", desc: "🗿 끝나면 알기 전과 알고 난 뒤의 투표를 비교한 철학 성향 카드 · 🔒 서버 판정 · AI 봇 Lv.1~10 · 업적 8개" },
    ],
  },
  {
    version: "v1.321.15",
    releaseDate: "2026-12-26",
    title: "✨ 3D 화질을 직접 고를 수 있어요",
    changes: [
      { game: "common", type: "FEAT", desc: "✨ ••• 메뉴에 3D 화질 추가 — 누를 때마다 자동 → 고화질 → 가볍게 · 모든 3D 게임에 함께 적용돼요" },
      { game: "common", type: "IMPROVE", desc: "🧊 화질을 바꾸면 3D 화면을 잠깐 다시 불러와요 — 그 자리에서 바꿀 때 생기던 최대 7초 멈춤 대신 로딩 화면이 잠깐 떠요" },
    ],
  },
  {
    version: "v1.321.14",
    releaseDate: "2026-12-25",
    title: "🧊 3D 테이블이 훨씬 빨리 부드러워져요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🧊 3D 게임은 가벼운 화질로 먼저 열려요 — 8인 테이블이 부드러워지기까지 약 13초 → 1초 · 게임 중엔 화질이 바뀌지 않아 멈칫하지 않아요" },
      { game: "common", type: "IMPROVE", desc: "✨ 여유 있는 기기는 플레이 중에 알아서 기억해 두고, 다음 판부터 고화질로 열어요 (버거우면 다시 가볍게)" },
    ],
  },
  {
    version: "v1.321.13",
    releaseDate: "2026-12-25",
    title: "😇 천사 도우미 — 판이 끝날 때 못 들은 진행 단계를 알려줘요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "📋 판이 짧게 끝나 못 들은 진행 단계가 있으면, 판 끝 인사가 팁 대신 그 단계를 한 줄로 알려줘요 (나머지는 📖 룰 전체에)" },
    ],
  },
  {
    version: "v1.321.12",
    releaseDate: "2026-12-25",
    title: "🎨 그 색 그대로·작심삼일 화면 출렁임 줄였어요",
    changes: [
      { game: "color-recall", type: "FIX", desc: "🎨 준비 → 기억 → 섞기 → 결과마다 전체 화면이 커졌다 작아지던 출렁임을 없앴어요 · 기억할 색 바로 앞에서 화면이 흔들리지 않아요" },
      { game: "three-day-resolve", type: "FIX", desc: "😤 결심을 내고 기다리는 동안 화면이 커졌다가 다음 날 다시 작아지던 출렁임을 없앴어요" },
    ],
  },
  {
    version: "v1.321.11",
    releaseDate: "2026-12-25",
    title: "🎲 다시 뽑기 해도 방금 본 게임은 안 나와요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🎲 랜덤에서 최근에 뽑힌 5개는 건너뛰어요 — 창을 닫았다 다시 열어도 기억해요 · 목록이 좁을 땐(8인+머리싸움 등) 같은 게임 반복이 32%→0%" },
      { game: "common", type: "FIX", desc: "🎲 룰렛이 도는 중에 창을 닫아도 틱 소리가 계속 나던 문제를 고쳤어요" },
    ],
  },
  {
    version: "v1.321.10",
    releaseDate: "2026-12-25",
    title: "😇 천사 도우미 — 흔들림은 두 번만, 오래 고민할 땐 조용히",
    changes: [
      { game: "common", type: "IMPROVE", desc: "👋 접힌 천사는 새 안내마다 30초 뒤 두 번만 흔들고 멈춰요 · 한 판에서 두 번 그냥 넘기면 그 판엔 더 안 흔들어요(! 표시는 남아요)" },
      { game: "common", type: "IMPROVE", desc: "📖 \"더 보기\"로 읽느라 건너뛴 차례 안내는 다음 차례에 그대로 이어져요 — 단계가 빠지지 않아요" },
    ],
  },
  {
    version: "v1.321.9",
    releaseDate: "2026-12-25",
    title: "👆 짝짝짝 십이지 — 폰·태블릿에서 잘못 뒤집기 줄이기",
    changes: [
      { game: "zodiac-clap", type: "IMPROVE", desc: "📱 폰·태블릿에서 마당 카드가 커지고 간격이 넓어져, 옆 카드를 잘못 뒤집기 어려워졌어요" },
      { game: "zodiac-clap", type: "FEAT", desc: "👆 첫 판엔 \"두 번 눌러 뒤집기\" — 한 번 누르면 들어 올리고 한 번 더 눌러야 뒤집혀요 · 위쪽 버튼으로 켜고 꺼요" },
      { game: "zodiac-clap", type: "IMPROVE", desc: "✨ 누른 카드는 뒤집힐 때까지 반짝여요 · 실수로 연달아 두 번 눌러도 한 장만 뒤집혀요" },
    ],
  },
  {
    version: "v1.321.8",
    releaseDate: "2026-12-25",
    title: "📱 화면을 돌리거나 전체화면을 끄면 칸 높이도 새로 맞춰요",
    changes: [
      { game: "mind-frequency", type: "FIX", desc: "📱 화면을 가로로 돌리거나 전체화면을 켜고 끄면 조작판 칸 높이를 새로 재서, 세로일 때 높이가 남아 빈 공간이 생기지 않아요" },
    ],
  },
  {
    version: "v1.321.7",
    releaseDate: "2026-12-25",
    title: "👍 2인으로 하면 특히 재밌는 게임 표시 · 📡 방장 대신 봇은 가장 쌩쌩한 화면이 맡아요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "👍 🎲 랜덤에서 스플렌더처럼 고른 인원에서 특히 재밌는 게임이 더 자주 나오고 \"2인으로 하면 특히 재밌어요\" 표시가 붙어요" },
      { game: "common", type: "IMPROVE", desc: "📡 방장이 나간 동안 봇 차례는 화면을 보고 있고 덜 버벅이는 기기가 맡아요 — 백그라운드 탭·느린 폰이 맡아 봇이 늦어지던 일이 줄어요" },
    ],
  },
  {
    version: "v1.321.6",
    releaseDate: "2026-12-25",
    title: "🛟 딱 맞춰 타! — 소리를 꺼도 보이는 음악 진행",
    changes: [
      { game: "lifeboat-rush", type: "IMPROVE", desc: "♪ 산책 중 화면 위 점 4개가 악절의 몇째 마디인지 박마다 반짝여요 — 소리를 꺼도 음악이 어디쯤인지 보여요" },
      { game: "lifeboat-rush", type: "IMPROVE", desc: "🏁 결승 구경꾼에게 '결승 관전 중' 표시 · 첫 라운드 산책은 11초로 고정 · 인터넷이 느려도 왈츠 첫 음이 잘리지 않게" },
    ],
  },
  {
    version: "v1.321.5",
    releaseDate: "2026-12-25",
    title: "🔔 봇에게서 자리를 되찾으면 내 차례를 바로 알려요",
    changes: [
      { game: "common", type: "FIX", desc: "🔔 다시 플레이하기를 눌렀을 때 이미 내 차례면 배너와 함께 벨이 한 번 울려요 (게임 전용 효과음을 쓰는 보드 포함)" },
      { game: "herbal-brew", type: "FEAT", desc: "🥄 고를 차례·🛒 장 볼 차례에 위쪽 작은 MY TURN 칩이 떠요 — 소리를 꺼도 차례를 알 수 있어요" },
      { game: "mind-frequency", type: "FIX", desc: "📻 6~8인전 결과표를 두 열로 나눠 짧아져서 빈 공간이 크게 남지 않아요 · 조작판·결과표·기다림 안내가 칸을 꽉 채워요" },
    ],
  },
  {
    version: "v1.321.4",
    releaseDate: "2026-12-25",
    title: "😇 천사 도우미 — 잘린 문장 대신 완결된 한 줄, 읽는 중엔 덮어쓰지 않아요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "✍️ 판 도중 진행 순서 안내가 \"…\"로 끊기지 않아요 — 131개 게임 359단계를 사람이 직접 쓴 한 줄(행동+결과)로" },
      { game: "common", type: "IMPROVE", desc: "📖 \"더 보기\"로 펼쳐 읽는 동안엔 다음 차례 안내가 덮어쓰지 않아요 · 판 끝 인사는 닫은 뒤에 나와요" },
      { game: "common", type: "IMPROVE", desc: "👋 접힌 천사가 30초 넘게 기다리면 살짝 흔들려 알려줘요 (움직임 줄이기를 켜면 안 흔들려요)" },
    ],
  },
  {
    version: "v1.321.3",
    releaseDate: "2026-12-25",
    title: "📡 방장이 나가도 봇 차례가 멈추지 않아요 · 🎲 2인 랜덤은 2인 전용 게임을 더 자주",
    changes: [
      { game: "common", type: "FIX", desc: "📡 턴제 게임 65종 — 방장이 튕기거나 나가면 봇 차례가 영영 멈추던 문제를 고쳤어요 · 8초 뒤 남은 사람 화면에서 봇이 이어서 둬요" },
      { game: "common", type: "IMPROVE", desc: "📡 그동안 화면 위에 \"방장 연결이 끊겼어요\" 안내가 떠요 · 방장이 돌아오면 저절로 사라져요" },
      { game: "common", type: "IMPROVE", desc: "🎲 \"몇 명이서?\"로 고른 인원에 딱 맞춘 게임이 더 자주 나와요 — 2인이면 2인 전용 게임이 13%→31% · 💯 표시도 붙어요" },
    ],
  },
  {
    version: "v1.321.2",
    releaseDate: "2026-12-25",
    title: "🛟 딱 맞춰 타! — 음악이 마디 끝에서 멈추면 뛰어요",
    changes: [
      { game: "lifeboat-rush", type: "IMPROVE", desc: "🎵 호출이 늘 왈츠 마디 끝에 떨어져요 — 절반은 악절이 끝나는 쉼표에서, 나머지는 악절 중간에서 뚝 (산책 7.5~11.3초)" },
      { game: "lifeboat-rush", type: "IMPROVE", desc: "💓 같은 방이면 소리를 켰든 껐든 심장 맥동이 같은 박자로 · 🏁 결승은 구경꾼도 긴장 음악 · 휴대폰은 맥동 테두리를 얇게" },
    ],
  },
  {
    version: "v1.321.1",
    releaseDate: "2026-12-25",
    title: "📻 결과가 뜰 때 화면이 출렁이지 않아요",
    changes: [
      { game: "mind-frequency", type: "FIX", desc: "📻 다이얼 조작판·대기 문구·결과표가 한 칸을 같이 써서 라운드마다 전체 화면이 커졌다 작아지던 출렁임이 사라졌어요" },
      { game: "herbal-brew", type: "FIX", desc: "🥄 한 줌 더/불 끄기를 고르면 화면이 커졌다가 1~2초 뒤 다시 작아지던 출렁임을 없앴어요" },
    ],
  },
  {
    version: "v1.321.0",
    releaseDate: "2026-12-25",
    title: "🃏 새 게임 원카드 — 한 장 남으면 외쳐라, 원카드!",
    changes: [
      { game: "one-card", type: "FEAT", desc: "🃏 새 게임 원카드 — 같은 무늬·같은 숫자를 내며 손패를 먼저 터는 2~8인 트럼프 게임 (AI 봇 Lv.1~10)" },
      { game: "one-card", type: "FEAT", desc: "💥 2·A·♠A·조커 공격과 받아치기 누적 · 🛡️ 같은 무늬 3으로 막기 · J 점프 · Q 방향 전환 · K 한 번 더 · 7 무늬 바꾸기" },
      { game: "one-card", type: "FEAT", desc: "🙌 원카드! / 🚨 잡았다! 3초 반응 대결 · 💸 파산(20/15장/없음) · 🏁 1등까지 / 🏃 끝까지 모드" },
      { game: "one-card", type: "FEAT", desc: "🔒 서버 판정 — 남의 손패·덱 순서는 기기에 오지 않아요 · 재즈 클럽 BGM과 공격 타격음·진동·화면 흔들림 · 업적 8개" },
    ],
  },
  {
    version: "v1.320.0",
    releaseDate: "2026-12-25",
    title: "🤖 봇이 대신 둘 때는 MY TURN 알림이 안 떠요",
    changes: [
      { game: "common", type: "FIX", desc: "🤖 내 자리를 AI 봇이 대신 둘 때 MY TURN 배너·벨소리가 매번 뜨던 문제를 고쳤어요 · 다시 플레이하기를 누르면 그때부터 알려요" },
    ],
  },
  {
    version: "v1.318.4",
    releaseDate: "2026-12-25",
    title: "😇 천사 도우미 — 판 도중엔 짧게, 화면이 붐비면 접어 두기",
    changes: [
      { game: "common", type: "IMPROVE", desc: "✂️ 판 도중 천사 말풍선은 앞부분만 짧게 보여주고, 나머지는 \"더 보기\"로 펼쳐요 (테이블을 덜 가려요)" },
      { game: "common", type: "IMPROVE", desc: "🔔 위·아래 모두 버튼과 카드로 붐비는 화면에선 말풍선을 접고 천사에 ! 표시만 — 누르면 열려요" },
      { game: "common", type: "IMPROVE", desc: "✨ 천사 말풍선이 자리를 정한 뒤에 나타나 위아래로 깜빡 튀지 않아요" },
    ],
  },
  {
    version: "v1.318.3",
    releaseDate: "2026-12-25",
    title: "🎲 랜덤 게임이 두구두구 룰렛으로 — 고른 인원에 맞춰 뽑고, 할지 말지 정해요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🎲 \"몇 명이서?\"·장르·검색으로 좁힌 목록 안에서만 뽑아요 — 2인을 골랐다면 버튼이 \"🎲 2인 랜덤\"으로 바뀌어요" },
      { game: "common", type: "IMPROVE", desc: "🎰 카드가 휘리릭 돌다 천천히 멈추고 팡! 터지며 공개 · 바로 이동하지 않고 \"이 게임 할래요 / 다시 뽑기 / 그만둘래요\" 중에 골라요" },
    ],
  },
  {
    version: "v1.318.2",
    releaseDate: "2026-12-25",
    title: "🛟 딱 맞춰 타! — 소리 없이도 보이는 심장박동, 탈락하면 차분한 음악",
    changes: [
      { game: "lifeboat-rush", type: "IMPROVE", desc: "💓 호출·질주 중 화면 가장자리가 심장박동에 맞춰 붉게 뛰어요 — 소리를 꺼도 긴장이 보이고, 마지막 3초엔 두 배로" },
      { game: "lifeboat-rush", type: "IMPROVE", desc: "🐦 탈락해 구경할 땐 심장박동 대신 낮은 합창과 먼 종소리 · 🎼 왈츠는 라운드마다 다른 악절 첫머리부터 시작" },
    ],
  },
  {
    version: "v1.318.1",
    releaseDate: "2026-12-25",
    title: "🖼️ 초대 링크 미리보기가 가로형 게임 카드로 바뀌었어요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🖼️ 카톡·디스코드 미리보기가 잘리지 않는 가로형 카드로 — 게임 이름·한 줄 소개·인원·시간과 실제 게임 화면이 한눈에" },
      { game: "common", type: "IMPROVE", desc: "📤 시대의 진격·랜덤 합성 디펜스도 폰에서 초대 링크를 누르면 공유 창이 떠요 · 복사가 실제로 됐을 때만 \"복사됨\"으로 바뀌어요" },
    ],
  },
  {
    version: "v1.318.0",
    releaseDate: "2026-12-25",
    title: "🎴 꿈결 화첩 3인전 다듬기 · 펼치기 화면 안정",
    changes: [
      { game: "dream-sketchbook", type: "IMPROVE", desc: "🌫 3인전은 덱의 주인 없는 꿈 더미 카드 1장이 탁자에 함께 섞여요(6장) — 둘 다 너무 쉽게 찾던 판이 줄었어요" },
      { game: "dream-sketchbook", type: "IMPROVE", desc: "🤖 3인전 봇 이야기꾼이 덜 뻔한 말을 골라요 · '모두 찾음' 51% → 37%" },
      { game: "dream-sketchbook", type: "FIX", desc: "✨ 펼치기 결과가 나올 때 전체 화면이 갑자기 작아지던 문제를 고쳤어요 · 결과는 탁자 바로 아래에 나와요" },
      { game: "dream-sketchbook", type: "FIX", desc: "🎵 오르골 왈츠 배경음이 너무 작게 들리던 것을 다른 게임만큼 키웠어요 · 마지막 라운드엔 조금 더 크게" },
    ],
  },
  {
    version: "v1.317.1",
    releaseDate: "2026-12-25",
    title: "😇 천사 도우미 다듬기 — 손패를 가리지 않게, 인사말은 이기는 법까지",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🃏 아래쪽에 손패·버튼이 몰린 화면에선 천사가 왼쪽 위로 비켜 앉아요 · 판을 만지면 말풍선이 바로 접혀요" },
      { game: "common", type: "FIX", desc: "👆 말풍선을 누르면 닫히기만 하고, 그 아래 카드가 실수로 눌리지 않아요" },
      { game: "common", type: "IMPROVE", desc: "🎯 천사 첫인사가 장르 소개에서 멈추지 않고 이기는 방법까지 말해요(오목 등) · 따옴표 안에서 잘리던 문장도 고쳤어요" },
    ],
  },
  {
    version: "v1.317.0",
    releaseDate: "2026-12-25",
    title: "🎴 새 게임 꿈결 화첩",
    changes: [
      { game: "dream-sketchbook", type: "FEAT", desc: "🎴 새 게임 꿈결 화첩 — 이야기꾼의 한 줄 이야기로 꿈 카드를 찾는 3~8인 그림 카드 파티 · AI 봇 Lv.1~10" },
      { game: "dream-sketchbook", type: "FEAT", desc: "🖌 손으로 그린 듯한 꿈 카드 96장 · 🔍 누르면 크게 보기 · 3인전은 2장씩 덧칠해서 탁자 5장" },
      { game: "dream-sketchbook", type: "FEAT", desc: "✨ 펼치기: 카드 주인이 한 장씩 뒤집히고 표가 내려앉은 뒤 이야기꾼 카드가 빛나요 · 너무 쉬워도 어려워도 0점" },
      { game: "dream-sketchbook", type: "FEAT", desc: "🤖 이야기를 쓰면 봇이 아는 말인지 바로 알려 줘요 · 🔄 꿈 바꾸기로 손패 교체 · 🔒 서버 판정으로 남의 카드는 안 보여요" },
      { game: "dream-sketchbook", type: "FEAT", desc: "🎵 오르골 왈츠 배경음 + 카드 고르기·뒤집기·투표·표 내려앉기까지 모든 동작에 효과음 · 업적 8개" },
    ],
  },
  {
    version: "v1.316.1",
    releaseDate: "2026-12-25",
    title: "🛟 딱 맞춰 타! — 오싹한 오르골 자장가 배경음",
    changes: [
      { game: "lifeboat-rush", type: "IMPROVE", desc: "🎼 배경음 교체 — 음이 어긋난 오르골 자장가 왈츠와 째깍 시계, 인원을 부르면 노래가 뚝 끊기고 심장박동·불협 현이 조여 와요" },
    ],
  },
  {
    version: "v1.316.0",
    releaseDate: "2026-12-25",
    title: "🔗 초대 링크가 카톡에서 게임 카드로 보여요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🔗 초대 링크를 카톡·디스코드에 붙이면 게임 이름·한 줄 소개·게임 화면이 미리보기로 떠요" },
      { game: "common", type: "IMPROVE", desc: "📤 폰에서 \"초대 링크 복사\"를 누르면 공유 창이 바로 떠요 · PC는 복사됐다고 알려 주고, 복사가 막히면 링크를 직접 보여 줘요" },
      { game: "common", type: "FEAT", desc: "👥 로비 첫 화면에서 \"몇 명이서?\"를 누르면 그 인원에 맞는 게임만 보여요 · 열린 방이 없을 땐 🎲 랜덤 게임" },
      { game: "common", type: "FIX", desc: "🧯 화면이 멈추거나 없는 주소로 들어가면 빈 오류 대신 다시 시도·로비로·버그 신고 버튼이 나와요" },
      { game: "common", type: "IMPROVE", desc: "📱 폰에서 추천 배너 영상을 두 번 받던 문제를 고치고, 배너 점·프로필 버튼을 누르기 쉽게 키웠어요" },
    ],
  },
  {
    version: "v1.315.0",
    releaseDate: "2026-12-25",
    title: "😇 천사 도우미 — \"이 게임 처음이에요\"라고 하면 옆에서 알려줘요",
    changes: [
      { game: "common", type: "FEAT", desc: "😇 처음 하는 게임에서 \"처음이에요!\"를 누르면 왼쪽 아래 천사가 목표·차례마다 할 일·알아둘 룰을 말풍선으로 알려줘요" },
      { game: "common", type: "FEAT", desc: "🎓 3판을 하면 천사가 졸업해요 · 📖 룰 버튼이나 ••• 메뉴에서 언제든 다시 켜고 끌 수 있어요" },
      { game: "common", type: "IMPROVE", desc: "🤫 천사는 내 화면에만 보이고 공개된 룰만 말해요 · 실시간 게임은 판 도중엔 조용히, 말풍선은 저절로 사라져 조작을 막지 않아요" },
    ],
  },
  {
    version: "v1.314.1",
    releaseDate: "2026-12-25",
    title: "🛟 딱 맞춰 타! — 렉 줄이기, 캐릭터가 부드럽게 움직여요",
    changes: [
      { game: "lifeboat-rush", type: "IMPROVE", desc: "🏃 다른 사람·봇이 뚝뚝 끊기지 않고 부드럽게 달려요 (연습 모드·방장 화면 포함) · 내 캐릭터도 인터넷이 느릴 때 덜 튀어요" },
      { game: "lifeboat-rush", type: "IMPROVE", desc: "⚡ 3D 무대 렉 줄이기 — 효과가 터질 때 무대 전체를 다시 그리지 않고, 바다·보트·남의 캐릭터를 가볍게" },
      { game: "lifeboat-rush", type: "FIX", desc: "🎆 판정 때 살아남은 보트 위 금빛 폭죽이 안 보이던 문제를 고쳤어요" },
    ],
  },
  {
    version: "v1.314.0",
    releaseDate: "2026-12-25",
    title: "👏 새 게임 짝짝짝 십이지 — 같은 띠 셋이면 짝짝짝!",
    changes: [
      { game: "zodiac-clap", type: "FEAT", desc: "👏 새 게임 짝짝짝 십이지 — 손패 양 끝과 마당 카드를 한 장씩 뒤집어 같은 띠 셋을 모으는 3~6인 기억력 게임 (AI 봇 Lv.1~10)" },
      { game: "zodiac-clap", type: "FEAT", desc: "🎊 올해의 띠는 2점 · 짝 하나 1점 · 3점(빠른 판 2점) 먼저 우승 — 다른 띠가 나오면 꽝, 뒤집은 카드는 모두 제자리로" },
      { game: "zodiac-clap", type: "FEAT", desc: "🧠 기억력 모드(지난 공개는 기억으로만) / 📝 메모 모드(기록·기억 노트) · 봇은 레벨마다 기억력이 달라요" },
      { game: "zodiac-clap", type: "FEAT", desc: "🔒 서버 판정 — 남의 손패·엎어 둔 카드는 기기에 오지 않아요 · 박수 세 번 '짝짝짝' 효과음과 축제 BGM · 업적 7개" },
    ],
  },
  {
    version: "v1.313.1",
    releaseDate: "2026-12-25",
    title: "🐯 호랑이 고개 — Lv.9·10 봇이 끝판을 수읽기해요",
    changes: [
      { game: "tiger-pass", type: "IMPROVE", desc: "🤖 Lv.9·10 봇이 손패가 줄어든 끝판에 안 나온 카드로 여러 판을 미리 둬 보고 고릅니다 — Lv.10이 Lv.8 팀을 72% 이겨요(전에는 50%로 차이 없음)" },
    ],
  },
  {
    version: "v1.313.0",
    releaseDate: "2026-12-25",
    title: "🌑 새 게임 그믐 마을 — 진행자가 이끄는 정체 추리",
    changes: [
      { game: "moonless-village", type: "FEAT", desc: "🌑 새 게임 그믐 마을 — 마을 속에 숨은 악령과 앞잡이를 찾아 처형하는 5~12인 정체 추리 (역할 23종, AI 봇 Lv.1~10)" },
      { game: "moonless-village", type: "FEAT", desc: "🤖 자동 진행자 또는 🧑 방장 진행자 — 그리모어를 보며 밤 정보·중독자에게 줄 거짓 정보·악의 거짓 역할·시간을 직접 정해요" },
      { game: "moonless-village", type: "FEAT", desc: "📢 증언판 · 🤫 귓속말 · 지명→변론→동시 투표 · 👻 죽어도 대화하고 유령표 한 장 · 🏹 화살 · 🥁 북 · 🐦 까치" },
      { game: "moonless-village", type: "FEAT", desc: "🔒 서버 판정(남의 역할·중독·귓속말 비공개) · 셀프플레이로 맞춘 인원별 구성 · 가야금 BGM·모든 행동 효과음·처형 타격감" },
    ],
  },
  {
    version: "v1.312.0",
    releaseDate: "2026-12-25",
    title: "🪲 새 게임 반딧불 정원 — 심을까, 낼까, 묻을까",
    changes: [
      { game: "firefly-garden", type: "FEAT", desc: "🪲 새 게임 반딧불 정원 — 카드 한 장을 🌱 심기 · 🌰 씨앗(비용) · 🍂 거름 세 가지로 쓰는 2~5인 엔진 빌딩 카드 게임" },
      { game: "firefly-garden", type: "FEAT", desc: "내 차례엔 🌱 심기 / 🔦 산책(3장) / 🍂 거름 주기 중 하나 → 모두 하면 🌙 밤, 정원 카드가 🌟·씨앗·카드를 벌어 와요" },
      { game: "firefly-garden", type: "FEAT", desc: "🌷꽃밭·🪷연못·🌳숲 33종 83장 · 🐝 옆자리 시너지 · 👀 남의 차례에도 일하는 카드 · 💫 비밀 소원 · 📜 공개 의뢰 2개" },
      { game: "firefly-garden", type: "FEAT", desc: "🔒 서버 판정(남의 손패·소원·더미 비공개) · 셀프플레이로 맞춘 AI 봇 Lv.1~10 · 밤 정원 BGM·모든 행동 효과음 · 업적 7개" },
    ],
  },
  {
    version: "v1.311.0",
    releaseDate: "2026-12-25",
    title: "🐯 새 게임 호랑이 고개 — 짝꿍과 함께 넘는 2:2 팀 클라이밍",
    changes: [
      { game: "tiger-pass", type: "FEAT", desc: "🐯 새 게임 호랑이 고개 — 마주 앉은 짝꿍과 2:2로, 같은 모양을 한 단계씩 더 높게 올라타며 손패를 비우는 팀 클라이밍 카드 게임" },
      { game: "tiger-pass", type: "FEAT", desc: "산신 카드 4장: 🧭 나침반(첫 선·소원 지목) · 🪢 밧줄(선을 짝꿍에게) · 🦊 여우(만능, −25) · 🐯 호랑이(최강, +25지만 트릭은 상대에게)" },
      { game: "tiger-pass", type: "FEAT", desc: "💣 산사태는 차례가 아니어도 끼어들기 · 🗣 장담 ±100 · 📣 큰 장담 ±200 · 🏔️ 쌍봉 등정 +200 · 카드 교환 · 목표 300/500/1000점" },
      { game: "tiger-pass", type: "FEAT", desc: "🔒 서버 판정 · AI 봇 Lv.1~10 · 💡 추천 수 · 가야금·장구풍 BGM과 모든 동작 효과음 · 산사태 타격감 · 업적 8개" },
    ],
  },
  {
    version: "v1.309.0",
    releaseDate: "2026-12-25",
    title: "📻 새 게임 마음 주파수 — 단어 하나로 비밀 주파수를 맞혀라",
    changes: [
      { game: "mind-frequency", type: "FEAT", desc: "📻 새 게임 마음 주파수 — DJ만 아는 비밀 주파수를 단어 하나로 알려 주면, 모두 각자 몰래 다이얼을 맞히는 2~8인 감 맞히기 파티" },
      { game: "mind-frequency", type: "FEAT", desc: "채널 44장(❄️ 차가운 ↔ 뜨거운 🔥 …) 중 DJ가 2장 중 1장을 골라요 · 가까울수록 📡4·3·2·1점 · 🎯 확신 칩 ×2(0점이면 −1)" },
      { game: "mind-frequency", type: "FEAT", desc: "DJ는 청취자 평균 점수만큼 + 📶 모두 2점 이상이면 +1 · 공개는 먼 바늘부터 하나씩 · 🔒 서버 판정 · AI 봇 Lv.1~10" },
      { game: "mind-frequency", type: "FEAT", desc: "늦은 밤 라디오 BGM과 튜닝 잡음·ON AIR·바늘 결과까지 모든 동작 효과음 · 30초 규칙 카드 · 업적 7개" },
    ],
  },
  {
    version: "v1.308.2",
    releaseDate: "2026-12-25",
    title: "📦 탄막 택배 — 👻 유령 돌풍 탄은 보라 고리로",
    changes: [
      { game: "bullet-parcel", type: "IMPROVE", desc: "👻 유령 돌풍 탄을 속 빈 보라 고리로 구분(가운데 점 = 쏜 사람 색) · 맞으면 누구 돌풍인지 알려 주고, 기록에 돌풍 적중 수가 남아요" },
    ],
  },
  {
    version: "v1.308.1",
    releaseDate: "2026-12-25",
    title: "📦 탄막 택배 — 탈락해도 👻 유령 돌풍, 라이트 모드에서도 또렷하게",
    changes: [
      { game: "bullet-parcel", type: "FEAT", desc: "👻 유령 돌풍 — 탈락해도 10초마다 살아 있는 모두의 마당에 똑같은 탄 비를 내려요(특정인은 못 노려요)" },
      { game: "bullet-parcel", type: "IMPROVE", desc: "상대 카드에 ♥체력·★별 숫자를 크게(체력 1칸이면 빨간 칸) · 라이트 모드에서 흐리던 패널을 짙은 색으로" },
      { game: "bullet-parcel", type: "IMPROVE", desc: "그 판 처음 ⭐를 주우면 📦 발송 버튼이 반짝여요(처음 3판은 설명도)" },
    ],
  },
  {
    version: "v1.308.0",
    releaseDate: "2026-12-25",
    title: "📦 새 게임 탄막 택배 — 피하고, 줍고, 상대 마당으로 보내라",
    changes: [
      { game: "bullet-parcel", type: "FEAT", desc: "📦 새 게임 탄막 택배 — 각자 마당에서 탄을 피하다 주운 ⭐를 발송하면 상대 마당에 탄막이 배송되는 2~6인 실시간 서바이벌" },
      { game: "bullet-parcel", type: "FEAT", desc: "⭐ 모아 보낼수록 세져요(⭐5 = 🚛 특급 컨테이너) · 🚚 오는 중에 맞발송하면 ↩️ 반송(상쇄) · 맞으면 든 ⭐ 절반을 잃어요" },
      { game: "bullet-parcel", type: "FEAT", desc: "✨ 스침으로도 ⭐ · 🫧 뽁뽁이 한 번 · 🎯 상대 마당을 눌러 표적 · 20초마다 물량 증가, 2분 뒤 🚨 택배 폭주" },
      { game: "bullet-parcel", type: "FEAT", desc: "동그라미 = 기본 탄, 네모 상자 = 택배 탄(보낸 사람 색·기호) · 혼자 버티기 · AI 봇 Lv.1~10 · 칩튠 BGM·효과음 · 업적 7개" },
    ],
  },
  {
    version: "v1.307.0",
    releaseDate: "2026-12-25",
    title: "🔮 새 게임 봉인 해제단 — 내 숫자는 나만 아는 협동 추리",
    changes: [
      { game: "seal-breakers", type: "FEAT", desc: "🔮 새 게임 봉인 해제단 — 2~5명이 한 팀, 정렬된 룬 줄을 추리해 같은 숫자끼리 짝을 맞춰 여는 협동 추리 (AI 봇 Lv.1~10)" },
      { game: "seal-breakers", type: "FEAT", desc: "💥 틀리면 ⚡ 균열 +1과 ↑/↓ 표식, '🗣 갖고 있음' 기록이 남아 다음 추리의 단서가 돼요 · ☠ 저주석은 +2 · 🌟 단독 해제" },
      { game: "seal-breakers", type: "FEAT", desc: "🌱 견습 · 🔮 정식 · 🌋 대마법사 — 인원이 많을수록 균열 한도가 커져 2~5인 모두 비슷한 난이도 (봇 셀프플레이로 맞춤)" },
      { game: "seal-breakers", type: "FEAT", desc: "🔒 서버 판정 — 팀원의 숨은 숫자는 내 기기에 오지 않아요 · 숫자 현황판 · 처음 두 턴 30초 규칙 · 전용 BGM·효과음 · 업적 7개" },
    ],
  },
  {
    version: "v1.306.6",
    releaseDate: "2026-12-24",
    title: "🤖 로봇청소기 대소동 — 효과음 음량 정리 · 마지막 라운드 음악",
    changes: [
      { game: "robo-vacuum", type: "IMPROVE", desc: "🔊 쿵·밀치기·추락이 너무 커서 줄이고, 새 먼지·가득!·회전·고양이 발소리처럼 묻히던 소리는 키웠어요" },
      { game: "robo-vacuum", type: "IMPROVE", desc: "🎺 마지막 라운드 음악이 확실히 달라져요 — 브라스·리드를 키우고 박수·킥 한 겹 추가" },
    ],
  },
  {
    version: "v1.306.5",
    releaseDate: "2026-12-24",
    title: "🛟 딱 맞춰 타! — 문 닫히는 0.3초 · 처음 두 판 안내 · 모자 배지",
    changes: [
      { game: "lifeboat-rush", type: "IMPROVE", desc: "🚪 시계가 0이 된 뒤 0.3초 '문 닫히는 중' — 휴대폰·느린 인터넷에서 막판에 탄 것도 인정돼요" },
      { game: "lifeboat-rush", type: "IMPROVE", desc: "🔒 처음 두 판은 단계마다 짧은 안내(딱 N명 1.2초면 잠김) · 게이지가 0이 되면 이유를 알려 줘요" },
      { game: "lifeboat-rush", type: "IMPROVE", desc: "🎩 모자를 흰 배지 ○/△로 크게 · 보트 번호표에 안의 모자 구성(섞이면 '섞임') · 2D는 몸 윤곽이 원/세모" },
    ],
  },
  {
    version: "v1.306.4",
    releaseDate: "2026-12-24",
    title: "🤖 로봇청소기 대소동 — 첫 판 안내 · 실행 장면 ×2 배속",
    changes: [
      { game: "robo-vacuum", type: "IMPROVE", desc: "⚠️ 2라운드부터 ⭐0인데 먼지통이 차 있으면 '먼지통은 점수가 아니에요' 안내 + 내 ⚡충전기 칸이 반짝여요 (마지막 라운드도)" },
      { game: "robo-vacuum", type: "IMPROVE", desc: "⏩ 실행 장면 ×2 배속(기억됨) · 먼저 다 본 사람은 '다른 사람이 아직 보는 중 · 늦어도 n초 뒤 시작'이 보여요" },
      { game: "robo-vacuum", type: "FIX", desc: "실행 장면 시간 제한을 화면 재생 길이에 맞춰서, 긴 라운드에서 재생 도중 다음 라운드로 넘어가지 않아요" },
    ],
  },
  {
    version: "v1.306.3",
    releaseDate: "2026-12-24",
    title: "🏮 포장마차 대소동 — 곧 타는 기구를 휴대폰에서도 놓치지 않게",
    changes: [
      { game: "pocha-panic", type: "IMPROVE", desc: "⚠️ 기구 경보 칩 — 화면 밖 기구라도 '곧 타요 · 탔어요(몇 초 뒤 불) · 불!'을 왼쪽 위에 띄우고, 곧 탈 때 삑삑 경고음" },
      { game: "pocha-panic", type: "IMPROVE", desc: "🔍 기구 위 진행 고리·재료 표시가 멀리서 봐도 일정 크기 이상 — 휴대폰에서 3배 가까이 커졌어요" },
    ],
  },
  {
    version: "v1.306.2",
    releaseDate: "2026-12-24",
    title: "🔔 내 차례 배너 — 사운드 설정에서도 바꾸고, 자주 뜨는 게임은 자동으로 작게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🔊 사운드 설정(⚙)에도 '🔔 내 차례 배너' 자동·크게·작게·끔 — 전체화면을 꺼도 바꿀 수 있어요" },
      { game: "common", type: "IMPROVE", desc: "🔔 기본은 '자동': 매번 고르는 커닝 시험·야구 수싸움, 몇 초마다 차례가 오는 과일 종은 위쪽에 작게 떠요" },
    ],
  },
  {
    version: "v1.306.1",
    releaseDate: "2026-12-24",
    title: "🔔 '다음' 확인 화면에선 내 차례 배너가 안 떠요",
    changes: [
      { game: "cheat-exam", type: "FIX", desc: "🔔 교시 시작·결과 확인 화면에선 배너 없이, 실제로 고르는 순간에만 '골라주세요!'가 떠요" },
      { game: "anchor-drop", type: "FIX", desc: "🔔 결과 공개 뒤 '다음' 기다릴 땐 내 차례 배너가 안 떠요" },
      { game: "one-letter-off", type: "FIX", desc: "🔔 결과·라운드 끝 화면에선 내 차례 배너가 안 떠요" },
    ],
  },
  {
    version: "v1.306.0",
    releaseDate: "2026-12-24",
    title: "🛟 새 게임 — 딱 맞춰 타! (인원 맞춰 구명보트 타기)",
    changes: [
      { game: "lifeboat-rush", type: "FEAT", desc: "🛟 음악이 멈추고 “3명!” 하면 구명보트로 — 열린 보트에 딱 그 인원이 타야 문이 잠겨 살아남는 3~12인 실시간 3D 서바이벌" },
      { game: "lifeboat-rush", type: "FEAT", desc: "🤚 밀치기로 넘친 보트에서 밀어내기 · 🔒 딱 맞으면 1.2초 잠금 게이지 · 두 명 남으면 🏁 결승 “1명!” · 아무도 못 타면 무효" },
      { game: "lifeboat-rush", type: "FEAT", desc: "🚨 돌발 상황 — 🔁 정정 방송 · 🕳️ 구멍 난 보트 · 🌊 큰 파도 · 🎩 같은 모자끼리 · 탈락하면 🐦 유령 갈매기로 살아남을 보트 맞히기" },
      { game: "lifeboat-rush", type: "FEAT", desc: "🛟 서바이벌 · ❤️ 목숨 3개 · 🏅 점수전 / 🔢 숫자 · 📯 뱃고동 세기 · ➗ 계산식 · 3D·2D 보기 · 혼자 연습 · AI 봇 Lv.1~10" },
      { game: "lifeboat-rush", type: "FEAT", desc: "🔊 3박자 뱃노래 배경음(호출·마지막 3초·판정마다 고조) + 뱃고동·문·잠금·밀치기·풍덩 등 모든 행동에 효과음과 타격 연출" },
    ],
  },
  {
    version: "v1.305.1",
    releaseDate: "2026-12-24",
    title: "🔔 내 차례 배너 크기 설정 · 야구는 '던질 차례!/칠 차례!'",
    changes: [
      { game: "common", type: "FEAT", desc: "⋯ 메뉴 '🔔 내 차례 배너' — 크게(가운데) · 작게(위쪽 작은 표시) · 끔 중에 골라요" },
      { game: "diamond-duel", type: "IMPROVE", desc: "⚾ 투수는 '던질 차례!', 🏏 타자는 '칠 차례!'로 떠요 · 판정 뒤 '다음' 기다릴 땐 배너가 안 떠요" },
    ],
  },
  {
    version: "v1.305.0",
    releaseDate: "2026-12-24",
    title: "🤖 새 게임 — 로봇청소기 대소동 (카드로 짜는 동시 이동)",
    changes: [
      { game: "robo-vacuum", type: "FEAT", desc: "🤖 카드 5장을 몰래 순서대로 꽂으면 모두의 로봇청소기가 동시에 움직여요 — 먼지는 내 ⚡충전기에 비워야 점수, 1~6인" },
      { game: "robo-vacuum", type: "FEAT", desc: "💥 앞길의 로봇은 밀어내고(밀린 로봇은 먼지를 흘려요) · 💧 젖은 바닥 · 🚂 장난감 레일 · ↻ 회전 러그 · 🧦 양말 · 🐈 고양이 · 계단 추락" },
      { game: "robo-vacuum", type: "FEAT", desc: "🛋️ 거실 · 🍳 주방 · 🧸 아이 방 3가지 바닥 · 먼지통이 가벼운 로봇부터 움직여서 앞선 로봇은 늦게 출발해요" },
      { game: "robo-vacuum", type: "FEAT", desc: "👣 경로 미리보기 · 한 칸씩 재생되는 실행 장면(쿵!·쾅!·으악! 연출과 화면 흔들림) · 🔒 서버 판정 · AI 봇 Lv.1~10" },
      { game: "robo-vacuum", type: "FEAT", desc: "🔊 펑키한 배경음 + 직진·후진·회전·충돌·밀치기·흡입·충전·추락·고양이 등 모든 행동에 효과음" },
    ],
  },
  {
    version: "v1.304.0",
    releaseDate: "2026-12-24",
    title: "🔥 새 게임 — 횃불 원정대 (협동 로그라이크 덱빌딩)",
    changes: [
      { game: "torch-expedition", type: "FEAT", desc: "🔥 1~4명이 함께 던전을 내려가는 협동 로그라이크 — 🛡️기사 · 🗡️검객 · 🔥마법사 · ✨사제 중 하나를 골라 문을 하나씩 열어요 (전투 · 정예 · 사건 · 보물 · 모닥불 · 상인)" },
      { game: "torch-expedition", type: "FEAT", desc: "⚔️ 전투는 모두 동시에 카드를 내는 라운드제 — 적이 누구를 노리는지 미리 보여 줘서, 엄호 · 도발 · 치유 · 부활로 서로 지켜 줘요" },
      { game: "torch-expedition", type: "FEAT", desc: "🎴 이길 때마다 카드를 골라 덱을 키우고, 정예 · 수문장을 쓰러뜨리면 원정대 공용 유물 12종 중 하나를 투표로 · 카드 60여 장 · 적 23종 · 사건 9종" },
      { game: "torch-expedition", type: "FEAT", desc: "🕯️ 방에 들어갈 때마다 횃불이 타들어가고, 다 꺼지면 어둠 속에서 다치고 적이 강해져요 — 3층 끝의 어둠을 먹는 자는 횃불까지 삼켜요" },
      { game: "torch-expedition", type: "FEAT", desc: "🔊 던전 배경음(전투 · 보스마다 더 격렬하게) + 카드 · 베기 · 큰 타격 · 막힘 · 화상 · 처치 · 쓰러짐 · 횃불 · 문 · 보상 등 모든 행동에 효과음과 타격 연출" },
    ],
  },
  {
    version: "v1.303.0",
    releaseDate: "2026-12-24",
    title: "🏮 새 게임 — 포장마차 대소동 (1~6인 실시간 3D 협동 요리)",
    changes: [
      { game: "pocha-panic", type: "FEAT", desc: "🏮 밤 포장마차를 함께 굴려요 — 재료 꺼내기 → 🔪 썰기 → 기구에 넣기 → 접시에 담기 → 테이블까지, 팀 매출로 ★3 도전" },
      { game: "pocha-panic", type: "FEAT", desc: "🍢 메뉴 6가지와 기구 5종 — 오래 두면 타고, 탄 채 두면 🔥 불이 나서 옆으로 번져요. 🧯 소화기로 꺼요" },
      { game: "pocha-panic", type: "FEAT", desc: "🧽 접시는 몇 장뿐이라 설거지도 해야 해요 · 🎯 재료를 던져 동료에게 패스하거나 기구에 바로 골인" },
      { game: "pocha-panic", type: "FEAT", desc: "🎭 역할 4종 + 🚨 돌발 사건 6종(소나기·화력 약해짐·단체 손님·길고양이·재료 품절·맛집 촬영) · 혼자 연습 · AI 봇 Lv.1~10" },
      { game: "pocha-panic", type: "FEAT", desc: "🔊 뽕짝 배경음(바쁠수록 신나게) + 칼질 탁탁·지글지글·불·서빙·설거지 소리와 진동·화면 흔들림 타격감" },
    ],
  },
  {
    version: "v1.301.1",
    releaseDate: "2026-12-24",
    title: "🔔 내 차례 배너 다듬기 — 동시 선택은 '골라주세요!', 다른 탭·재접속도 놓치지 않게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🙋 모두가 동시에 고르는 단계(커닝 시험·연금술 공방·한양성벽 등)는 'MY TURN!' 대신 '골라주세요!'가 떠요" },
      { game: "common", type: "IMPROVE", desc: "👀 다른 탭에 있다 돌아오면 그때 배너가 떠요 · 새로고침·재접속으로 들어와도 내 차례면 바로 떠요" },
      { game: "common", type: "IMPROVE", desc: "🌤️ 배너 글자 뒤에 어두운 판과 외곽선 — 밝은 테이블·라이트 모드에서도 잘 보여요" },
    ],
  },
  {
    version: "v1.301.0",
    releaseDate: "2026-12-24",
    title: "🔔 MY TURN! — 턴제 게임 44개에 내 차례 배너",
    changes: [
      { game: "common", type: "FEAT", desc: "🔔 내 차례가 오면 화면 가운데 'MY TURN!' 배너가 튀어나와요 — 오목·체스·스플렌더·쿠·러브레터 등 턴제 게임 44개 추가" },
      { game: "common", type: "IMPROVE", desc: "🔕 원래 내 차례 소리가 있던 게임은 배너만 떠서 소리가 두 번 겹치지 않아요 · 배너가 떠 있어도 바로 카드를 낼 수 있어요" },
    ],
  },
  {
    version: "v1.300.0",
    releaseDate: "2026-12-22",
    title: "🛗 공포의 엘리베이터 — 진짜 엘리베이터처럼 열림·닫힘 버튼",
    changes: [
      { game: "horror-elevator", type: "FEAT", desc: "◀▶ 열림(태우기)·▶◀ 닫힘(안 태우기) 버튼이 달린 조작반 — 화면 속 벽의 버튼도 직접 눌려요" },
      { game: "horror-elevator", type: "FEAT", desc: "잘못 닫았다면 문이 닫히는 약 1초 동안 열림을 눌러 다시 열 수 있어요" },
      { game: "horror-elevator", type: "IMPROVE", desc: "누른 버튼과 손님이 가는 층에 불이 켜지고, 이동 중엔 층 표시가 ▲▼로 넘어가요" },
    ],
  },
  {
    version: "v1.299.2",
    releaseDate: "2026-12-20",
    title: "⏳ 기다림이 덜 답답하게 — 3D 테이블 입장 단계 표시, 포스터 부드럽게, 생각 중 표시",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🪑 3D 테이블이 열리는 동안 빈 화면 대신 진짜 진행 단계(테이블 세팅 → 플레이어 입장 2/4)가 보이고, 다 되면 조명이 켜지듯 나타나요" },
      { game: "common", type: "IMPROVE", desc: "💭 상대 차례가 길어지면 그 자리 위에 '생각 중' 표시 · 🖼️ 로비 포스터는 게임 색 바탕 위로 부드럽게 · 버튼은 누르는 순간 살짝 눌려요" },
    ],
  },
  {
    version: "v1.299.1",
    releaseDate: "2026-12-20",
    title: "🛗 공포의 엘리베이터 — 하얀·까만 화면 버그 수정, 그림 도감, 히든 괴물, 목소리",
    changes: [
      { game: "horror-elevator", type: "FIX", desc: "⬜ 게임 중 복도 화면이 몇 초씩 하얗게·까맣게 사라지던 버그 수정 — 화면을 그리는 3D 장면이 계속 끊기던 원인을 막았어요" },
      { game: "horror-elevator", type: "IMPROVE", desc: "💡 전등 깜빡임·정전 연출은 1초 안으로, 깜빡여도 엘리베이터 안은 어둑하게 보여요 · 번개·입김의 하얀 번쩍임도 약하게" },
      { game: "horror-elevator", type: "FEAT", desc: "📕 괴물 도감에 괴물마다 전신 모습과 얼굴 클로즈업 그림이 붙었어요 (게임 속 3D 모습 그대로)" },
      { game: "horror-elevator", type: "FEAT", desc: "🕳 도감에 없는 히든 괴물이 셋째 밤부터 가끔 타요 — 만나면 도감의 ??? 칸이 열려요" },
      { game: "horror-elevator", type: "FEAT", desc: "🗣 손님이 문 앞에서 말을 해요(기기 음성) · 점프 스케어의 낮은 목소리 · 기다리는 동안 복도의 속삭임 — 🗣 버튼으로 끄기" },
      { game: "horror-elevator", type: "IMPROVE", desc: "🩸 더 무섭게 — 가장자리 어둠, 남은 3초엔 붉게 조여 오는 화면, 기다리는 동안 스치는 괴물의 잔상, 더 자주 흔들리는 엘리베이터 불빛" },
    ],
  },
  {
    version: "v1.299.0",
    releaseDate: "2026-12-20",
    title: "🍺 여관 난투 새 단장 — 정교한 무기·직업별 스킬 연출·탁자 맵 고르기",
    changes: [
      { game: "tavern-brawl", type: "IMPROVE", desc: "⚔️ 무기를 든 캐릭터 새 디자인: 칼날 홈·코등이·보석 폼멜, 리커브 활과 화살통, 발톱 지팡이, 리벳 방패, 견갑·흉갑·벨트·부츠까지" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "✨ 스킬 연출이 직업마다 달라요: 발밑 마법진 + 검의 환영·방벽 돔·운석·화살 비·빛기둥·투기·차원문·금화 약탈" },
      { game: "tavern-brawl", type: "FEAT", desc: "🗺️ 탁자 맵 고르기(3D 화면 위 🗺️ 맵): 여관·해적선·성채·초원·설원·화산·마법 서재 7종 + 바닥 색·밝기 조절, 내 화면에만 적용" },
    ],
  },
  {
    version: "v1.298.5",
    releaseDate: "2026-12-20",
    title: "⚡ 렉 줄이기 — 로비 스크롤이 가벼워지고 3D 테이블이 덜 버벅여요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "⚡ 로비 스크롤 렉 개선: 포스터 카드마다 쌓이던 화면 합성 레이어를 700여 개에서 30개 안팎으로 줄였어요 (휴대폰 상단 바 흐림 효과도 끔)" },
      { game: "common", type: "IMPROVE", desc: "⚡ 3D 테이블 게임: 램프 그림자를 매 프레임 다시 그리지 않고 카드·말이 움직일 때만 그리고, 스크롤로 화면 밖에 나간 테이블은 잠시 멈춰요" },
    ],
  },
  {
    version: "v1.298.4",
    releaseDate: "2026-12-20",
    title: "🎯 이상한 복도 조준점 지목 — 가운데 조준점이 가리키는 걸 클릭·E로",
    changes: [
      { game: "strange-corridor", type: "IMPROVE", desc: "🎯 손 모양 커서 대신 화면 가운데 조준점: 겨눈 물건·문이 빛나고 이름표가 뜨며, 마우스 위치와 상관없이 클릭·E로 지목해요 (휴대폰은 🎯 버튼)" },
    ],
  },
  {
    version: "v1.298.3",
    releaseDate: "2026-12-20",
    title: "🐾 멍냥 방어선 — 내 돈 크게 보기 · 남의 방어선 확대 · 들어오면 항상 전체화면",
    changes: [
      { game: "pet-guard", type: "IMPROVE", desc: "💰 설계 화면 도구 칸 맨 위에 남은 돈을 크게(🪙4 / 6 + 동전 칸) 보여줘요. 버티면 몇 점인지, 다음 라운드로 넘어가는지도 함께 적었어요" },
      { game: "pet-guard", type: "FEAT", desc: "👀 재생 화면에서 다른 사람의 작은 판을 누르면 크게 볼 수 있어요. '↩ 내 화면으로' 버튼이나 내 작은 판을 누르면 돌아와요" },
      { game: "common", type: "IMPROVE", desc: "⛶ 게임에 들어올 때마다 전체화면으로 시작해요. 끄기/Esc는 그 판에만 적용되고, 기기에 기억해 두지 않아요" },
    ],
  },
  {
    version: "v1.298.1",
    releaseDate: "2026-12-20",
    title: "🔍 틀린 그림 찾기 실사 — 힌트는 정확히, 차이는 진짜 틀린그림처럼",
    changes: [
      { game: "spot-difference", type: "FIX", desc: "💡 힌트 원이 정답보다 크게 그려져 원 가장자리를 누르면 오답이 되던 걸 고쳤어요 — 이제 바뀐 곳에 딱 맞는 원과 가운데 점, 원 안은 모두 정답" },
      { game: "spot-difference", type: "IMPROVE", desc: "📷 실사 사진의 차이가 흐릿한 얼룩 대신 작고 또렷한 디테일로 — 물건 하나가 다른 것으로, 색만 바뀌거나, 좌우·위아래로 뒤집혀요" },
      { game: "spot-difference", type: "IMPROVE", desc: "✂️ 하늘이 동그랗게 붙는 것처럼 오려 붙인 티가 나는 차이는 빼고, 사진마다 자연스러운 후보 자리를 새로 골랐어요" },
      { game: "common", type: "FIX", desc: "🔎 로비 검색이 띄어쓰기를 무시해요 — '틀린그림찾기'로 쳐도 틀린 그림 찾기가 나와요" },
    ],
  },
  {
    version: "v1.298.0",
    releaseDate: "2026-12-20",
    title: "🏃 이상한 복도 탈출 모드 — 이상하면 뒤로, 아니면 앞으로 · 2층·1층·지하",
    changes: [
      { game: "strange-corridor", type: "FEAT", desc: "🏃 새 탈출 모드: 달라진 곳이 있으면 뒤로, 없으면 앞으로 걸어가 출구 8까지 가장 먼저 탈출하는 레이스예요 (클래식도 그대로 고를 수 있어요)" },
      { game: "strange-corridor", type: "FEAT", desc: "🏢 복도 끝 계단으로 🛡️ 2층(안전, 틀려도 −2) · 🔦 지하(손전등, 맞히면 +2, 틀리면 0) — 층마다 다른 건물이에요" },
      { game: "strange-corridor", type: "IMPROVE", desc: "🎯 복도가 더 길고 넓어졌고, 목표 바·출구 칸·지난 복도 정답 알림·층 지도로 지금 할 일이 한눈에 보여요" },
    ],
  },
  {
    version: "v1.297.6",
    releaseDate: "2026-12-20",
    title: "🛗 공포의 엘리베이터 3D — 실사 복도, 멀리서 걸어오는 손님, 괴물은 괴물처럼",
    changes: [
      { game: "horror-elevator", type: "FEAT", desc: "🏚 엘리베이터 안에서 보는 3D 복도 — 사진 텍스처 바닥·벽, 깜빡이는 천장등, 번호판 달린 현관문, 비 오는 창과 번개, 정전 밤 비상등" },
      { game: "horror-elevator", type: "FEAT", desc: "🚶 문이 열리면 손님이 복도 끝에서 걸어와요 — 가까이 오기 전에 알아볼수록 ⚡, 정전 밤엔 🔦 손전등을 켜야 멀리까지 보여요" },
      { game: "horror-elevator", type: "FEAT", desc: "🧍 입주민은 실사 인물, 괴물 22종은 처녀귀신·좀비·역족귀·구미호·마네킹처럼 생김새와 걸음걸이부터 달라요" },
      { game: "horror-elevator", type: "IMPROVE", desc: "📸 기록과 결과·점프 스케어에 문 앞까지 온 손님의 실제 모습이 사진으로 남아요 · 🪞 거울 버튼은 빠지고 📕 괴물 도감으로" },
    ],
  },
  {
    version: "v1.297.5",
    releaseDate: "2026-12-20",
    title: "🔔 과일 종 땡! — 같이 친 사람은 친 순서대로 · 휴대폰에서 ± 배지 안 가리게",
    changes: [
      { game: "fruit-bell", type: "IMPROVE", desc: "🥇 두 명 이상 거의 같이 치면 테이블 위에 친 순서대로 이름이 쌓이고, 판정이 나면 1등과 '+0.04초'처럼 몇 초 늦었는지 보여 줘요" },
      { game: "fruit-bell", type: "FIX", desc: "💥 같은 판에서 뒤따라 친 사람마다 '땡!'이 다시 터지며 마지막 사람 이름만 남던 걸 고쳤어요 — 크게 터지는 건 첫 종 한 번이에요" },
      { game: "fruit-bell", type: "FIX", desc: "📱 점수판이 두 줄로 꺾이는 좁은 화면에서 +/− 배지가 윗줄 칸 이름을 가리지 않도록 자기 칸 안에 떠요" },
    ],
  },
  {
    version: "v1.297.4",
    releaseDate: "2026-12-20",
    title: "🔔 과일 종 땡! — 카드 +/− 팝업 · 종 칠 때 '땡!' 연출",
    changes: [
      { game: "fruit-bell", type: "IMPROVE", desc: "🃏 위쪽 점수판에서 가진 카드가 늘면 초록 +N, 줄면 빨간 −N 배지가 튀어 오르고, 숫자가 통통 튀거나(늘 때) 흔들려요(줄 때)" },
      { game: "fruit-bell", type: "IMPROVE", desc: "💥 누가 종을 치면 테이블 위에 번쩍임·충격파·빛살과 큰 '땡!'이 터지고, 다른 사람이 쳤을 땐 그 사람 이름이 함께 떠요. 3D 종은 친 순간 황금빛으로 빛나요" },
    ],
  },
  {
    version: "v1.297.3",
    releaseDate: "2026-12-20",
    title: "⛶ 전체화면 — 멍냥 방어선 · 랜덤 합성 디펜스가 화면 해상도에 맞춰요",
    changes: [
      { game: "pet-guard", type: "IMPROVE", desc: "🐾 전체화면에서 방어선 판이 432px에 묶여 있던 걸 풀었어요. 화면 높이에 맞춰 커지고(1080p 약 1.4배), 낮은 화면(768p)에선 살짝 줄어 스크롤이 없어요" },
      { game: "merge-defense", type: "IMPROVE", desc: "🏰 넓은 화면 전체화면은 '보드 왼쪽 | 능력치·상점 오른쪽'으로 나뉘어 스크롤 없이 한눈에 보여요. 보드는 화면 높이에 맞춰 커져요" },
    ],
  },
  {
    version: "v1.297.2",
    releaseDate: "2026-12-20",
    title: "🛗 공포의 엘리베이터 — 징후표 읽을 시간 · 판단 중엔 복도 사건 작게",
    changes: [
      { game: "horror-elevator", type: "IMPROVE", desc: "📕 밤 시작 안내가 4초에서 '새로 나온 징후 수'만큼 길어졌어요(첫 밤 약 14초, 마지막 밤 4초). 새 징후엔 NEW 표시, 읽는 시간은 밤 시간에 포함돼 손해가 없어요" },
      { game: "horror-elevator", type: "IMPROVE", desc: "🔰 처음 방을 만들면 속도가 '여유'로 미리 골라져요" },
      { game: "horror-elevator", type: "FIX", desc: "🏚 손님을 판단하는 중엔 복도 끝의 작은 사건만(첫 밤엔 없음) — 정전·입김·핏자국·흔들림은 내 근무가 끝난 뒤에만 나와서 손님을 가리거나 징후와 헷갈리지 않아요" },
    ],
  },
  {
    version: "v1.297.1",
    releaseDate: "2026-12-20",
    title: "🛗 공포의 엘리베이터 — 괴물 22종 · 더 무서운 복도와 소리",
    changes: [
      { game: "horror-elevator", type: "FEAT", desc: "👹 징후가 15가지에서 22가지로 — 얼굴 없는 달걀귀신, 데리러 온 저승사자, '예뻐요?' 빨간 마스크, 문틀에 머리가 닿는 팔척귀신, 다리가 흐려지는 유령, 잿빛 좀비, 그림자에 꼬리가 달린 구미호" },
      { game: "horror-elevator", type: "IMPROVE", desc: "🎭 밤이 끝나면 괴물마다 다른 진짜 얼굴과 이름·설화 한 줄이 공개되고, 점프 스케어는 글리치·노이즈·으르렁 소리로 더 강해졌어요" },
      { game: "horror-elevator", type: "IMPROVE", desc: "🏚 원근 복도(깜빡이는 형광등·EXIT·안개·번개)와 근무 중 무작위 복도 사건 — 지나가는 그림자, 피 손자국, 열리는 문, 정전, 천장의 핏방울" },
      { game: "horror-elevator", type: "IMPROVE", desc: "🔊 배경음을 거의 무음이던 오르골에서 끊기지 않는 공포 드론·바람·어긋난 선율로 바꾸고, 3초 남으면 심장 박동, 복도 사건 효과음 7종을 더했어요" },
    ],
  },
  {
    version: "v1.297.0",
    releaseDate: "2026-12-20",
    title: "🛗 새 게임 공포의 엘리베이터 — 사람만 태우세요",
    changes: [
      { game: "horror-elevator", type: "FEAT", desc: "🛗 새 게임 — 문이 열릴 때마다 복도의 손님을 보고 사람은 태우고 괴물은 문을 닫는 1~8인 동시 관찰 공포 게임" },
      { game: "horror-elevator", type: "FEAT", desc: "👹 징후 15가지 · 🔦 손전등 · 🪞 거울 · 📋 명부 · 비·정전·방문객·도플갱어 5밤 · 밤이 끝나면 정체 공개 · 혼자 근무 · AI 봇 Lv.1~10" },
    ],
  },
  {
    version: "v1.296.1",
    releaseDate: "2026-12-17",
    title: "초대 코드 6자리 · 방과 개인정보 보호 강화",
    changes: [
      { game: "common", type: "IMPROVE", desc: "온라인 방 초대 코드가 4자리에서 6자리로 바뀌어, 모르는 사람이 우연히 들어오기 어려워졌어요." },
      { game: "common", type: "IMPROVE", desc: "비공개방·채팅·버그 제보 연락처 보호를 강화했어요." },
    ],
  },
  {
    version: "v1.296.0",
    releaseDate: "2026-12-14",
    title: "🃏 테이블 카드가 잘 보이게 — 달무티 방식을 6개 게임에",
    changes: [
      { game: "love-letter", type: "IMPROVE", desc: "💌 방금 낸 카드가 가운데에 크게 놓이고 '누가 · 무슨 카드 → 누구에게'가 붙어요 · 자리마다 마지막 버린 카드는 크게 내 쪽을 향해요" },
      { game: "lost-cities", type: "IMPROVE", desc: "🧭 탐험 줄 카드가 더 크고 덜 겹쳐 숫자가 보여요 · 줄마다 지금 점수와 내 줄엔 다음에 낼 수 있는 숫자 · 버린 더미에 장수" },
      { game: "hanamikoji", type: "IMPROVE", desc: "🌸 선물·경쟁 제안 카드가 2배로 커지고, 경쟁은 두 묶음을 떨어뜨려 '묶음 A/B' 색 띠로 구분해요 · 행동 토큰도 크게, 쓴 건 '사용함'" },
      { game: "no-thanks", type: "IMPROVE", desc: "🙅 경매 카드가 커지고 옆에 '칩 7개'처럼 숫자로 · 마지막 행동(누구 패스/가져감) 표시 · 모은 카드는 연속 묶음끼리 붙이고 카드 점수 표시" },
      { game: "rat-a-tat-cat", type: "IMPROVE", desc: "🐱 버린 더미 맨 위 카드가 크게 내 쪽에 놓이고 누가 버렸는지 이름이 붙어요 · 바로 아래 카드도 살짝 보여요" },
      { game: "for-sale", type: "IMPROVE", desc: "🏠 판매 공개 때 수표 앞에 그 수표를 받은 부동산과 판 사람 이름이 짝지어 놓여요" },
    ],
  },
  {
    version: "v1.295.0",
    releaseDate: "2026-12-14",
    title: "🎮 더 몰입되게 — 화면 꺼짐 방지, 🔔 내 차례 알림, 입장 화면",
    changes: [
      { game: "common", type: "IMPROVE", desc: "📱 게임 중엔 폰 화면이 꺼지지 않아요 · 대전 중 새로고침·탭 닫기는 한 번 물어봐요" },
      { game: "common", type: "FEAT", desc: "🔔 다른 탭에 가 있어도 내 차례가 오면 탭 제목이 깜빡여요" },
      { game: "common", type: "IMPROVE", desc: "⋯ 전체화면에선 떠 있던 🐛·🎲 버튼이 윗줄 메뉴로 · 🔊 소리 버튼도 윗줄에 · 가만히 있으면 윗줄이 흐려져요" },
      { game: "common", type: "IMPROVE", desc: "🚪 나가기는 게임 안 확인창으로 — 대전 중이면 봇이 이어서 한다고 알려 줘요 · 시작 안내에 🔊 소리 켜기" },
      { game: "common", type: "FEAT", desc: "🌀 움직임 줄이기(⋯ 메뉴) — 흔들림·번쩍임·통통 튀는 효과를 줄여요 · 기기의 동작 줄이기 설정도 따라요" },
      { game: "common", type: "IMPROVE", desc: "🎬 게임을 불러오는 동안 포스터와 한 줄 소개가 나와요 · 실시간 게임은 폰에서 가로로 고정(안 되면 안내)" },
    ],
  },
  {
    version: "v1.294.0",
    releaseDate: "2026-12-14",
    title: "🏦 멍냥 방어선 금고 모드 — 처음 받은 코인으로 6라운드를 계획해요",
    changes: [
      { game: "pet-guard", type: "FEAT", desc: "🏦 금고 모드: 처음에 🪙40 하나로 6라운드를 버텨요 · 재난 순서 공개 · 버티면 10점, 끝에 남은 2🪙당 1점" },
    ],
  },
  {
    version: "v1.293.0",
    releaseDate: "2026-12-14",
    title: "⛶ 게임은 전체화면으로 시작 — 끄기·나가기는 늘 위에",
    changes: [
      { game: "common", type: "IMPROVE", desc: "⛶ 게임 화면이 전체화면으로 열려요 · '전체화면 끄기'를 누르면 이 기기에선 다음 게임부터 일반 화면으로, ⛶로 다시 켜요" },
      { game: "common", type: "FEAT", desc: "📌 전체화면에선 맨 위 줄에 ↙ 끄기 · 🚪 나가기가 고정돼 스크롤해도 늘 보여요 · 나가기는 한 번 더 묻고 로비로" },
    ],
  },
  {
    version: "v1.292.0",
    releaseDate: "2026-12-13",
    title: "🪢 엉킨 줄 풀기 다듬기 — 꼰 밧줄, 안 가려지는 매듭, 옮길 때 손맛",
    changes: [
      { game: "rope-untangle", type: "IMPROVE", desc: "🪢 줄을 꼰 밧줄처럼 입체적으로 · 겹쳐도 매듭 글자가 항상 맨 위에 보여요 · 옮길 때 휙 날아가 쿵 착지하는 소리와 물결·반짝임" },
      { game: "rope-untangle", type: "FEAT", desc: "📏 매듭을 들면 📌 반대쪽 끝 둘레로 닿는 띠가 보여요 · 안 닿는 구멍을 누르면 너무 멀다/가깝다고 알려 줘요" },
      { game: "rope-untangle", type: "FEAT", desc: "🕳️ 빈 구멍을 먼저 눌러도 돼요 — 거기 닿는 매듭이 깜빡이고, 하나뿐이면 바로 잡혀요" },
    ],
  },
  {
    version: "v1.291.0",
    releaseDate: "2026-12-13",
    title: "🪢 새 게임 엉킨 줄 풀기 — 같은 판을 누가 먼저 푸나",
    changes: [
      { game: "rope-untangle", type: "FEAT", desc: "🪢 새 게임 — 못판 위 엉킨 줄을 옮겨 하나도 안 겹치게 푸는 1~8인 동시 레이스 · 위에 덮인 줄부터, 옮긴 줄은 맨 위로" },
      { game: "rope-untangle", type: "FEAT", desc: "🏁 빨리 푼 순서대로 점수 + 기준 수 이하 💎 보너스 · 판마다 커지는 5판 · 혼자 연습(💡 힌트·⭐ 별) · AI 봇 Lv.1~10" },
    ],
  },
  {
    version: "v1.290.0",
    releaseDate: "2026-12-13",
    title: "💥 액션 게임 타격감 강화 — 맞으면 아프고 때리면 시원하게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "💥 공용 타격 연출 — 묵직한 타격음 레이어, 카메라 펀치(줌·반동), 화면 번쩍임, 맞으면 붉은 가장자리, 휴대폰 진동(안드로이드)" },
      { game: "bumper-arena", type: "IMPROVE", desc: "🛞 부딪힘·KO·충격파에 쿵 소리와 카메라 반동 — 내가 떨어뜨리면 금빛 번쩍 + 진동" },
      { game: "crown-thief", type: "IMPROVE", desc: "👑 왕관을 뺏고 뺏길 때, 돌진·밀어 떨어뜨리기·호령에 손맛 있는 타격 연출" },
      { game: "finders-keepers", type: "IMPROVE", desc: "✂️ 가로채기·들이받기·폭탄 펑에 쿵/쾅 소리와 카메라 반동, 당하면 붉은 가장자리" },
      { game: "thin-ice-party", type: "IMPROVE", desc: "🧊 내려찍기에 얼음 쩍 소리, 밀쳐지면 쿵, 물에 빠지면 철퍽 + 진동, KO 금빛 번쩍" },
      { game: "toy-room-race", type: "IMPROVE", desc: "🏎️ 벽·기차·차끼리 부딪힐 때 세기만큼 쿵/쾅과 카메라 흔들림, 아이템에 맞으면 펑" },
      { game: "parcel-panic", type: "IMPROVE", desc: "📦 들이받기·지게차 충돌·상자 와장창에 타격음과 카메라 반동" },
      { game: "snowball-fort", type: "IMPROVE", desc: "☃️ 눈덩이 명중 철퍽, 얼리면 쩍 + 하늘색 번쩍, 벽 부수기·눈사람 쓰러뜨리기에 손맛" },
      { game: "crumble-climb", type: "IMPROVE", desc: "🧗 주먹·낙석·발판 붕괴에 쿵/쩍 소리와 흔들림, 붕괴에 휩쓸리면 우르르" },
      { game: "noon-draw", type: "IMPROVE", desc: "⚔️ 발도 순간 칼날 울림 + 카메라 펀치 + 짧은 멈춤, 이기면 흰 번쩍, 베이면 붉은 가장자리" },
      { game: "bluff-roulette", type: "IMPROVE", desc: "🔫 실탄이 터지면 묵직한 총성, 카메라 반동, 화면 번쩍 — 내 차례면 진동까지" },
      { game: "bowling-mayhem", type: "IMPROVE", desc: "🎳 공이 핀 더미에 박히는 순간 쾅 + 카메라 반동, 스트라이크에 금빛 번쩍" },
      { game: "alkkagi", type: "IMPROVE", desc: "⚫ 세게 부딪히면 딱 소리에 몸통이 실리고, 알이 판 밖으로 날아가면 카메라 반동 + 진동" },
      { game: "billiards-party", type: "IMPROVE", desc: "🎱 브레이크 같은 강한 충돌에 묵직한 딱, 포켓에 들어가면 짧은 진동" },
      { game: "wobble-tower", type: "IMPROVE", desc: "🧱 탑이 무너질 때 우르르 소리와 카메라 흔들림, 큰 블록 충돌에 쿵" },
      { game: "play-dead", type: "IMPROVE", desc: "🔫 총성·수류탄·피격음에 저음을 더해 묵직하게, 내가 쓰러지면 붉은 가장자리 + 진동" },
      { game: "ink-duel", type: "IMPROVE", desc: "🖌️ 잉크탄이 떨어질 때 무기별 철퍽·쾅·쩍 소리, 처치하면 결정타 + 진동" },
      { game: "pin-panic", type: "IMPROVE", desc: "🎳 공에 맞으면 쾅 + 붉은 가장자리, 볼러로 맞히면 금빛 번쩍 — 카메라 반동" },
      { game: "bomb-range", type: "IMPROVE", desc: "💣 폭탄이 터지면 폭발음 레이어와 주황 번쩍, 붉은 가장자리 + 진동" },
      { game: "curling", type: "IMPROVE", desc: "🥌 스톤끼리 세게 부딪히면 묵직한 딱, 폭탄 스톤은 쾅 + 주황 번쩍" },
      { game: "mini-golf", type: "IMPROVE", desc: "⛳ 공끼리 부딪힘·남의 공 밀어내기에 타격음과 카메라 반동" },
      { game: "domino-chain", type: "IMPROVE", desc: "💥 연쇄 중 폭탄 칸이 터지면 쾅 + 카메라 반동" },
      { game: "bang", type: "IMPROVE", desc: "🤠 뱅!·개틀링·다이너마이트 소리에 묵직한 총성/폭발 레이어, 내 체력이 깎이면 붉은 가장자리 + 진동" },
      { game: "era-march", type: "IMPROVE", desc: "🏰 내 기지가 맞으면 쿵 + 붉은 가장자리, 가까운 폭발·거대 유닛 쓰러짐에 묵직한 소리" },
      { game: "diamond-duel", type: "IMPROVE", desc: "⚾ 배트에 맞는 딱! 소리에 나무 울림과 몸통을 더했어요" },
    ],
  },
  {
    version: "v1.289.0",
    releaseDate: "2026-12-13",
    title: "🎳 새 게임 핀의 반격",
    changes: [
      { game: "pin-panic", type: "FEAT", desc: "🎳 새 게임 — 내가 볼링핀이 되어 굴러오는 볼링공을 피하는 실시간 3D 서바이벌 · 점프로 넘고 대시로 빠져나가기 · AI 봇 Lv.1~10" },
      { game: "pin-panic", type: "FEAT", desc: "🏆 혼자 기록 도전(몇 초 버텼나 · 공개 랭킹) + 🎉 2~6인 파티 생존 — 쓰러지면 😈 볼러가 되어 남은 핀에게 공을 굴려요" },
      { game: "pin-panic", type: "FEAT", desc: "🌀 공 7종(총알·훅·왕 볼·볼 벽·통통·분열)과 바닥에 그려지는 지나갈 길 · 🛡️⏳⭐ 아이템 · 카메라 3종 · BGM “Strike Alley” · 업적 7종" },
    ],
  },
  {
    version: "v1.288.0",
    releaseDate: "2026-12-13",
    title: "⚾ 야구 수싸움 — 손에 쥔 배트 · 한눈에 보이는 타구 · 상대팀 유니폼",
    changes: [
      { game: "diamond-duel", type: "FIX", desc: "🏏 배트가 머리 뒤에 떠 있던 문제 — 이제 두 손이 손잡이를 꽉 쥐고 준비 자세·스윙·팔로스루·번트까지 그대로 따라가요" },
      { game: "diamond-duel", type: "FEAT", desc: "👀 타구가 어떻게 됐는지 바로 보여요 — 날아간 길이 금색(안타)·빨강(아웃)으로 남고, 수비수가 달려가 잡아 1루로 송구, 안타는 빈틈에 뚝" },
      { game: "diamond-duel", type: "FEAT", desc: "📣 스트라이크·볼·파울·헛스윙·삼진·볼넷·아웃·홈런을 공이 닿는 순간 큰 글씨와 효과음으로 — 미트 소리, 심판 콜, 관중 함성, 홈런 불꽃놀이" },
      { game: "diamond-duel", type: "FEAT", desc: "👕 상대팀 선수는 야구 유니폼 차림 — 원정은 파란 상의, 홈은 흰 유니폼에 팀색 모자와 등번호" },
      { game: "diamond-duel", type: "FIX", desc: "🎵 배경음악 점검 — 접전 때 오르간 응원 리프가 화음과 부딪히던 문제를 고치고, 평소엔 8마디 오르간 멜로디를 더했어요" },
    ],
  },
  {
    version: "v1.287.0",
    releaseDate: "2026-12-13",
    title: "🐶 멍냥 방어선 — 더 예쁜 보드 · 진짜 같은 KO와 CLEAR",
    changes: [
      { game: "pet-guard", type: "IMPROVE", desc: "🎨 보드가 더 예뻐졌어요 — 원근감 있는 언덕·햇살, 입체 블록과 그림자, 출렁이는 물, 빛나는 용암 불씨, 날개 퍼덕이는 벌, 불꽃 꼬리 운석, 폭발 화염구" },
      { game: "pet-guard", type: "FEAT", desc: "💥 펫이 맞는 순간 — 화면 흔들림·충격파·재난별 파편(물방울/불씨/모래…), 펫이 픽 쓰러지고 머리 위 별 · 유령이 둥실, 원인별 피격음 + 슬라이드 휘슬 뒤 FAIL" },
      { game: "pet-guard", type: "FEAT", desc: "🛡️ 끝까지 지키면 — 금빛 섬광·후광·충격파, 폭죽과 꽃가루, 왕관 쓴 펫이 콩콩, 팡파르 + 불꽃놀이 효과음" },
    ],
  },
  {
    version: "v1.286.0",
    releaseDate: "2026-12-13",
    title: "☁️ 구름 편대 — 맞을 때 아프고 맞힐 때 시원하게",
    changes: [
      { game: "cloud-squadron", type: "IMPROVE", desc: "💢 맞으면 바로 화면이 쿵 다가오며 흔들리고, 붉은 가장자리·기체 파편·−1 ❤ 표시·묵직한 피격음 (폰은 진동)" },
      { game: "cloud-squadron", type: "IMPROVE", desc: "🎯 내 탄이 꽂히면 섬광·불꽃이 튀고 적이 하얗게 번쩍이며 움찔, 연사엔 탁탁 타격음 · 내 격추엔 점수 팝업과 반동" },
    ],
  },
  {
    version: "v1.285.0",
    releaseDate: "2026-12-13",
    title: "🪢 줄다리기 레이스 — 두 손 영차 · 호흡 착착 · 살아 있는 운동장",
    changes: [
      { game: "tug-race", type: "FEAT", desc: "🙌 당겨! 버튼이 🫲 왼손·오른손 🫱 둘로 — 금색 영차 박자엔 두 손 같이(두 엄지 / F+J) 누르면 힘 ×2, 한 손이면 ×1.25" },
      { game: "tug-race", type: "FEAT", desc: "🤝 호흡 착착 (4인 이상) — 팀 전원이 같은 박자에 좋아 이상이면 줄이 한 번 더 끌려와요 · 업적 🤝 한마음 한뜻" },
      { game: "tug-race", type: "IMPROVE", desc: "🎪 운동장이 살아나요 — 당길 때마다 몸을 젖히고 흙먼지, 줄이 튕기고, 관중·만국기가 박자에 들썩, 영차엔 화면이 쿵" },
      { game: "tug-race", type: "IMPROVE", desc: "💦 세트가 끝나면 진 팀은 진흙탕으로 고꾸라지고 이긴 팀은 폴짝 · 끝선에 가까워지면 그 선이 번쩍여요" },
    ],
  },
  {
    version: "v1.284.0",
    releaseDate: "2026-12-13",
    title: "🫣 한밤의 숨바꼭질 — 진짜 가려지는 숨을 곳 · 변신 숨바꼭질식 움직임",
    changes: [
      { game: "hide-and-seek", type: "FEAT", desc: "🚪 옷장·상자 안, 식탁보·침대 밑, 커튼·흰 천 속으로 쏙 들어가 몸이 가려져요 (내가 숨은 가구는 나에게만 반투명)" },
      { game: "hide-and-seek", type: "IMPROVE", desc: "🔍 뒤지기가 빨라졌어요 — 문이 덜컹 활짝 열리고 숨은 사람이 튀어나와요, 판정 화면 4.8초 → 3.3초" },
      { game: "hide-and-seek", type: "IMPROVE", desc: "🕹️ 변신 숨바꼭질처럼 걸어요 — 드래그 시점, Shift 달리기, Space 점프, 어깨 너머 카메라, 부드러운 가속·감속" },
    ],
  },
  {
    version: "v1.283.0",
    releaseDate: "2026-12-13",
    title: "⚫ 오목 2D 판 + 착수 이펙트",
    changes: [
      { game: "omok", type: "IMPROVE", desc: "🖼️ 오목은 이제 한눈에 보기 좋은 2D 바둑판으로만 둬요 (3D 전환 버튼 제거, 🔢 수순 번호 항상 사용 가능)" },
      { game: "omok", type: "FEAT", desc: "💥 돌을 두면 살짝 떨어지며 튕기고, 물결 고리와 나뭇결 먼지가 퍼지는 착수 이펙트가 생겼어요" },
    ],
  },
  {
    version: "v1.282.0",
    releaseDate: "2026-12-13",
    title: "🎬 로비 카드 호버 영상 58개 추가",
    changes: [
      { game: "common", type: "FEAT", desc: "🎬 PC 로비에서 카드에 마우스를 올리면 나오는 짧은 실제 플레이 영상이 58개 게임에 새로 생겼어요 (이제 112개)" },
      { game: "common", type: "FEAT", desc: "🖼️ 이모지 그림뿐이던 26개 게임 카드에 실제 게임 장면으로 만든 키 아트가 생겼어요 (오목·산토리니·윷놀이·이상한 복도 등)" },
      { game: "strange-corridor", type: "FIX", desc: "🚪 자리가 봇으로 넘어간 뒤 화면이 '페이지를 불러올 수 없음'으로 멈추던 문제를 고쳤어요" },
    ],
  },
  {
    version: "v1.281.0",
    releaseDate: "2026-12-13",
    title: "📚 게임 도감 · 첫 판 안내",
    changes: [
      { game: "common", type: "FEAT", desc: "📚 게임 도감 — 위쪽 메뉴에서 모든 게임을 장르·인원·난이도·시간으로 골라 보고, 누르면 30초 핵심 룰이 펼쳐져요" },
      { game: "common", type: "FEAT", desc: "🌱 처음이라면 이 순서로 — 혼자 또는 봇과 바로 할 수 있는 ★1 게임 6개 입문 코스" },
      { game: "common", type: "FEAT", desc: "👋 게임을 처음 열면 목표와 '첫 턴엔 이것부터'를 한 번 알려 줘요 · 게임 중에도 위쪽 📖 룰 버튼으로 언제든 다시 보기" },
      { game: "common", type: "IMPROVE", desc: "📜 원작 보드게임과 규칙이 다른 13개 게임(달무티·코요테·페루도·체스·오목 등)은 '원작과 다른 점'을 따로 보여 줘요" },
      { game: "common", type: "IMPROVE", desc: "📱 룰 카드의 긴 특수 룰이 휴대폰에서 알약 모양으로 찌그러지지 않고 읽기 쉬운 줄 목록으로 보여요" },
    ],
  },
  {
    version: "v1.280.0",
    releaseDate: "2026-12-13",
    title: "🎮 미니게임 4종 — 선 정하기 · 유령 대기실",
    changes: [
      { game: "common", type: "FEAT", desc: "🎮 미니게임 4종 — ✊ 가위바위보 · 🎲 주사위 대결 · ⚡ 반응속도 · 🔢 숫자 맞히기(평균×⅔). 모두 낸 뒤 한꺼번에 공개돼요" },
      { game: "splendor", type: "FEAT", desc: "✊ 대기실에서 방장이 고른 미니게임으로 선(先)을 정해요 · 이긴 사람부터 시작 · 다시하기에도 적용" },
      { game: "mafia", type: "FEAT", desc: "👻 탈락하면 유령끼리 🎮 미니게임 한 판 · 죽은 봇도 함께 · 이번 방 승수 표시 · 살아있는 사람에겐 안 보여요" },
    ],
  },
  {
    version: "v1.279.0",
    releaseDate: "2026-12-13",
    title: "🎒 새 게임 보부상 장돌림",
    changes: [
      { game: "peddler-road", type: "FEAT", desc: "🎒 새 게임 — 장터 여섯 곳을 돌며 특산물을 산지에서 사서 먼 장터에 비싸게 파는 2~4인 덱빌딩 장사" },
      { game: "peddler-road", type: "FEAT", desc: "🩴 손패의 발걸음만큼 걷고 🪙 냥으로 나귀 · 주막 · 장부 · 객주 증서를 사요 · 몰려 팔면 값이 떨어지고 🎉 장날 장터는 +2" },
      { game: "peddler-road", type: "FEAT", desc: "💡 추천 · 다음 손패 미리 보기 · 시세표 · AI 봇 Lv.1~10 · 업적 6종" },
    ],
  },
  {
    version: "v1.278.1",
    releaseDate: "2026-12-13",
    title: "🕵️ 암호 단어 작전 로비 카드 · 소리 다듬기",
    changes: [
      { game: "cipher-words", type: "FEAT", desc: "🖼️ 로비 카드가 실제 게임 장면 포스터로 바뀌고, PC에서 마우스를 올리면 단어가 열리는 미리보기 영상이 재생돼요" },
      { game: "cipher-words", type: "FIX", desc: "🔊 힌트 도착 · 차례 넘김 소리를 키우고 💣 폭탄 소리는 줄였어요 · 막판 긴장 음악이 더 또렷해져요" },
    ],
  },
  {
    version: "v1.278.0",
    releaseDate: "2026-12-13",
    title: "🕵️ 새 게임 암호 단어 작전",
    changes: [
      { game: "cipher-words", type: "FEAT", desc: "🕵️ 새 게임 — 암호관의 “단어 하나 + 숫자” 힌트로 우리 팀 단어를 투표로 찾아내는 4~10인 팀 단어 연상전" },
      { game: "cipher-words", type: "FEAT", desc: "🗝️ 열쇠는 요원 한 명 몫, 💣 폭탄은 상대에게 요원 2명 선물 · 과반 투표로 열기 · 정답 지도는 서버 판정" },
      { game: "cipher-words", type: "FEAT", desc: "약 100개 주제로 힌트를 주고 알아듣는 봇 Lv.1~10 · 💡 추천 힌트 · 봇이 아는 힌트 표시 · 업적 6종" },
    ],
  },
  {
    version: "v1.277.0",
    releaseDate: "2026-12-13",
    title: "🎵 배경음악 없던 4개 게임에 BGM",
    changes: [
      { game: "liar-game", type: "FEAT", desc: "🕵️ 숨죽인 누아르 라운지 BGM — 투표 때 째깍 시계, 라이어가 정답을 맞힐 땐 심장 박동처럼 긴장 고조" },
      { game: "morph-hide", type: "FEAT", desc: "🎵 숨는 동안 살금살금 피치카토, 수색이 시작되면 드럼, 마지막 30초엔 현악 스탭 — 상단 🎵 버튼으로 켜고 끄기" },
      { game: "myosu-dojo", type: "FEAT", desc: "🎋 고토 · 샤쿠하치의 잔잔한 도장 음악 — 생각을 방해하지 않게 북 없이" },
      { game: "one-shot", type: "FEAT", desc: "🌵 해 질 녘 결투 BGM — 기타 아르페지오와 휘파람 멜로디, 4마디마다 종소리" },
    ],
  },
  {
    version: "v1.276.0",
    releaseDate: "2026-12-13",
    title: "🏯 새 게임 한양 성곽 잇기",
    changes: [
      { game: "hanyang-walls", type: "FEAT", desc: "🏯 새 게임 — 손 타일 2장 중 하나를 골라 성곽 · 길 · 풀밭을 맞물려 한양 지도를 함께 키우는 2~5인 타일 놓기" },
      { game: "hanyang-walls", type: "FEAT", desc: "🧱 말 대신 놓은 타일 수가 기여 — 구역 완성 시 1등 전부 · 2등 절반, 🚩 깃발 3개(기여 +2)로 지키거나 빼앗기" },
      { game: "hanyang-walls", type: "FEAT", desc: "놓을 칸 표시 · 같은 칸 다시 눌러 회전 · 칸을 누르면 구역 기여 현황 · 💡 추천 · 🤖 봇 Lv.1~10 · 업적 6종" },
    ],
  },
  {
    version: "v1.275.0",
    releaseDate: "2026-12-13",
    title: "🗺️ 새 게임 골목 지도 그리기",
    changes: [
      { game: "alley-map", type: "FEAT", desc: "🗺️ 새 게임 — 모두 같은 길 주사위 2개로 각자 7×7 동네 지도에 골목을 그리는 1~8인 동시 진행 롤앤드로우" },
      { game: "alley-map", type: "FEAT", desc: "🏘️ 랜드마크 7곳을 한 골목으로 이을수록 점수 폭발 · 🛵 배달 주문 1등 ⭐4 · 🚧 막다른 길 감점(고칠 수 있는 끝은 주황 ✕)" },
      { game: "alley-map", type: "FEAT", desc: "놓은 길 다시 눌러 돌리기 · 실시간 점수 미리보기 · 혼자 연습 · 🔒 서버 판정 · 🤖 봇 Lv.1~10 · 업적 6종" },
    ],
  },
  {
    version: "v1.274.0",
    releaseDate: "2026-12-12",
    title: "🔺 새 게임 피라미드 쌓기",
    changes: [
      { game: "pyramid-stack", type: "FEAT", desc: "🔺 새 게임 — 공 15개씩 번갈아 놓아 4층 피라미드를 쌓는 1:1 추상 전략, 꼭대기에 마지막 공을 올리면 승리" },
      { game: "pyramid-stack", type: "FEAT", desc: "⬆️ 내 공을 위층으로 올려 공 아끼기 · ✨ 같은 색 2×2 정사각형이면 1~2개 되찾기 · 🟫 기본/⚡ 고급 규칙" },
      { game: "pyramid-stack", type: "FEAT", desc: "🪵 공이 날아가 쌓이는 3D 나무 판 + 🖼️ 2D · 🟠 위협 표시 · 💡 추천 · ↩ 무르기 · 🤖 봇 Lv.1~10 · 업적 6종" },
    ],
  },
  {
    version: "v1.273.0",
    releaseDate: "2026-12-12",
    title: "🫖 새 게임 탕약 달이기",
    changes: [
      { game: "herbal-brew", type: "FEAT", desc: "🫖 새 게임 — 내 약재 주머니에서 하나씩 꺼내 약탕기에 넣는 2~8인 동시 진행 눈치 게임" },
      { game: "herbal-brew", type: "FEAT", desc: "☠️ 독기가 7을 넘으면 넘쳐서 그날 ⭐ 반토막 · 안전할 땐 자동, 위험해지면 모두 몰래 🥄 한 줌 더/🔥 불 끄기" },
      { game: "herbal-brew", type: "FEAT", desc: "🛒 장터에서 인삼·영지·부자로 주머니 키우기 · 📜 처방전 · 🍵 밑국물 · 🔒 서버 판정 · 🤖 봇 Lv.1~10 · 업적 6종" },
    ],
  },
  {
    version: "v1.272.0",
    releaseDate: "2026-12-12",
    title: "🎼 새 게임 눈 가린 악단",
    changes: [
      { game: "blindfold-band", type: "FEAT", desc: "🎼 새 게임 — 동료 카드는 다 보이고 내 카드만 안 보이는 2~5인 협동 연주 카드 게임" },
      { game: "blindfold-band", type: "FEAT", desc: "🎻🎺🪈🎹🥁 다섯 파트를 1→5 순서로 · 차례마다 🎵 연주/🗑 넘기기/🎫 단서 · 💥 삑사리 한도 · 리허설/정식 공연" },
      { game: "blindfold-band", type: "FEAT", desc: "🎯 연주 확정 표시 · 5점마다 BGM에 악기가 더해지는 “Assembling Orchestra” · 🔒 서버 판정 · 🤖 봇 Lv.1~10 · 업적 6종" },
    ],
  },
  {
    version: "v1.271.0",
    releaseDate: "2026-12-12",
    title: "👹 새 게임 도깨비 동굴",
    changes: [
      { game: "dokkaebi-cave", type: "FEAT", desc: "👹 새 게임 — 카드마다 모두 몰래 ⛏️ 더 들어가기/🏃 돌아가기를 고르는 2~8인 동굴 탐험 눈치 게임" },
      { game: "dokkaebi-cave", type: "FEAT", desc: "💎 보석은 남은 사람끼리 나누고 길에 떨어진 건 돌아가는 사람 몫 · 혼자 돌아가면 유물 독차지 · 같은 위험 두 번이면 붕괴" },
      { game: "dokkaebi-cave", type: "FEAT", desc: "🔨 뚝딱 · 🧧 부적 · 무너질 확률 표시 · 🔒 서버 판정 · 🤖 봇 Lv.1~10 · 🎵 BGM “Goblin Lantern” · 업적 6종" },
      { game: "dokkaebi-cave", type: "IMPROVE", desc: "🏃 혼자 돌아가 유물을 챙기면 큰 배너와 팡파르 · 첫 밤엔 '길 보석은 돌아가는 사람 몫' 안내 · 몫이 크면 돌아가기 버튼이 빛나요" },
    ],
  },
  {
    version: "v1.270.0",
    releaseDate: "2026-12-12",
    title: "🧵 새 게임 조각보 공방",
    changes: [
      { game: "jogakbo-workshop", type: "FEAT", desc: "🧵 새 게임 — 바구니에서 오방색 천을 한 색씩 가져와 5×5 조각보를 꿰매는 2~4인 퍼즐 드래프트" },
      { game: "jogakbo-workshop", type: "FEAT", desc: "✂️ 바느질 줄이 차면 바로 꿰매기 · 이웃 칸이 많을수록 점수 · 넘친 천은 🍂 바닥 감점 · 줄마다 라운드당 한 번" },
      { game: "jogakbo-workshop", type: "FEAT", desc: "📜 의뢰서 6종 중 2장 · 🧵 실타래 · 색+모양 구분 · 💡 추천 · 🤖 봇 Lv.1~10 · 🎵 BGM “Silk & Needle” · 업적 6종" },
    ],
  },
  {
    version: "v1.269.0",
    releaseDate: "2026-12-12",
    title: "⚗️ 새 게임 연금술 공방",
    changes: [
      { game: "alchemy-workshop", type: "FEAT", desc: "⚗️ 새 게임 — 약한 카드 10장으로 시작해 시장 카드를 사 모아 덱을 키우는 2~4인 덱빌딩 · 🔥💧🌿 원소로 물약 주문 완성 ⭐" },
      { game: "alchemy-workshop", type: "FEAT", desc: "🎵 한 손에 같은 원소 3개 이상이면 공명 보너스 · 🔥 녹이기로 약한 카드 영영 빼기 · ⭐20 닿으면 그 라운드 끝에 종료" },
      { game: "alchemy-workshop", type: "FEAT", desc: "🧪 주문 24장 · 시장 카드 17종 · 💡 추천 · 🤖 봇 Lv.1~10 · 🎵 BGM “Bubbling Cauldron” · 업적 6종" },
    ],
  },
  {
    version: "v1.268.0",
    releaseDate: "2026-12-12",
    title: "🌙 새 게임 야식 트릭",
    changes: [
      { game: "midnight-trick", type: "FEAT", desc: "🌙 새 게임 — 이번 판 트릭을 몇 개 가져갈지 몰래 예측하는 3~6인 트릭테이킹 · 🍗🍕🍜🥟 48장 · 손패 2→7장 6라운드" },
      { game: "midnight-trick", type: "FEAT", desc: "🌙 매 라운드 토핑 카드: 무늬 으뜸패 4종 · 🥗 다이어트(으뜸패 없음) · 🌙 새벽 반전(낮은 숫자 승) · 🍱 곱빼기(보너스 2배)" },
      { game: "midnight-trick", type: "FEAT", desc: "🎯 트릭 1개 1점 + 정확히 맞히면 8+2×예측 · 동시 비밀 예측 · 💡 추천 · 🤖 봇 Lv.1~10 · 🎵 BGM “Midnight Delivery” · 업적 6종" },
    ],
  },
  {
    version: "v1.267.0",
    releaseDate: "2026-12-12",
    title: "🍱 새 게임 도시락 가게",
    changes: [
      { game: "lunchbox-shop", type: "FEAT", desc: "🍱 새 게임 — 반찬 카드 1장 담고 나머지는 옆 가게로 넘기는 2~7인 동시 카드 드래프트 · 아침·점심·저녁 3라운드" },
      { game: "lunchbox-shop", type: "FEAT", desc: "🌶️ 김치 3장부터 장당 3점 · 🍖+🥬 짝 +3 · 🍙 주먹밥 최다 +6 · 🌈 오방색 한 벌 +6 · 📝 주문서 성공 +5/실패 −2" },
      { game: "lunchbox-shop", type: "FEAT", desc: "🔁 라운드마다 넘기는 방향 반대 · 카드별 +점수 미리보기 · 💡 추천 · 🤖 봇 Lv.1~10 · 🎵 BGM “Lunch Rush” · 업적 6종" },
    ],
  },
  {
    version: "v1.266.0",
    releaseDate: "2026-12-12",
    title: "🪢 새 게임 줄다리기 레이스",
    changes: [
      { game: "tug-race", type: "FEAT", desc: "🪢 새 게임 — 🔴 홍팀 vs 🔵 청팀 2~8인 실시간 리듬 줄다리기 · 박자에 맞춰 한 번씩 누르면 줄이 우리 쪽으로" },
      { game: "tug-race", type: "FEAT", desc: "🎯 완벽·좋아·괜찮아 판정 · 8박자마다 빨라지는 박자 · 🟡 영차 박자 힘 ×2 · 콤보 최대 ×1.5 · 연타는 헛손질" },
      { game: "tug-race", type: "FEAT", desc: "📶 박자 오차는 내 기기에서 재요(핑 무관) · 단판/3판 2선승 · 🤖 봇 Lv.1~10 · 🎵 BGM “운동회 한마당” · 업적 6종" },
    ],
  },
  {
    version: "v1.265.1",
    releaseDate: "2026-12-11",
    title: "🏠 로비 첫 화면이 덜컥 밀리지 않아요",
    changes: [
      { game: "common", type: "FIX", desc: "🏠 로비를 열 때 🔥 인기·🆕 신작 줄이 뒤늦게 끼어들며 아래 게임들이 밀리던 현상 수정 — 자리를 먼저 잡아 둬요" },
      { game: "common", type: "FIX", desc: "🖱 PC에서 추천 배너와 🔥·🆕 줄 아래에 보이던 가로 스크롤바를 숨겼어요" },
    ],
  },
  {
    version: "v1.265.0",
    releaseDate: "2026-12-11",
    title: "🗝️ 새 게임 방탈출: 나눠진 단서",
    changes: [
      { game: "split-clue-escape", type: "FEAT", desc: "🗝️ 새 게임 — 장치 6개를 제한 시간 안에 여는 2~4인 협동 방탈출 · 단서는 서로의 화면에, 조작은 한 사람만 · 채팅으로 설명하며 풀기" },
      { game: "split-clue-escape", type: "FEAT", desc: "🖼️ 상징 액자 · 💡 전선 설명서 · 🗄️ 보물 지도 · 🧰 숫자 단서 · 🕰️ 시계 쪽지 · 🚪 열쇠 조각 문 — 매 판 새로 생성 · 테마 3종 · 난이도 3단계" },
      { game: "split-clue-escape", type: "FEAT", desc: "🤖 봇이 채팅으로 자기 단서를 알려줘요 · 💡 힌트(시간 벌점) · ★ 남은 시간 별점 · 🎵 BGM “째깍째깍” · 기록·업적 6종" },
      { game: "split-clue-escape", type: "FIX", desc: "🔌 방장이 나가도 봇이 멈추지 않아요 — 남은 사람 중 한 명이 봇 진행·시간 종료를 이어받아요" },
    ],
  },
  {
    version: "v1.264.0",
    releaseDate: "2026-12-08",
    title: "🔔 새 게임 과일 종 땡!",
    changes: [
      { game: "fruit-bell", type: "FEAT", desc: "🔔 새 게임 — 펼친 카드 중 한 과일이 딱 5개면 종을 먼저 땡! 2~6인 실시간 · 3D 피크닉 테이블 · AI 봇 Lv.1~10" },
      { game: "fruit-bell", type: "FEAT", desc: "🐒 원숭이 소동 모드(원숭이가 보이면 무조건 종) · ⏱️ 3·5·8분/끝까지 · 잘못 치면 모두에게 1장씩" },
      { game: "fruit-bell", type: "FEAT", desc: "종 친 시각은 내 기기에서 재고 방장이 0.35초 모아 판정 · 바로 전 카드 유예 · 🎵 BGM “과수원 장날” · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.263.0",
    releaseDate: "2026-12-08",
    title: "⚫ 새 게임 오목",
    changes: [
      { game: "omok", type: "FEAT", desc: "⚫ 새 게임 — 3D 바둑판 1:1 오목! 렌주룰·일반룰(쌍삼 금지)·자유룰, 15×15 / 19×19, AI 봇 Lv.1~10" },
      { game: "omok", type: "FEAT", desc: "✖ 금수 표시 · 🟠 5목 위협 고리 · 💡 추천 수 · 👆 두 번 눌러 착수 · ↩ 무르기 · 🤝 무승부 · 🏳️ 기권" },
      { game: "omok", type: "FEAT", desc: "🔁 복기 슬라이더와 📜 기보 · 🔢 수순 번호 · 다시하기는 흑백 교대 · 🎵 BGM “솔바람 기원” · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.262.0",
    releaseDate: "2026-12-08",
    title: "🏛️ 새 게임 산토리니",
    changes: [
      { game: "santorini", type: "FEAT", desc: "🏛️ 새 게임 — 일꾼을 옮기고 한 층 짓기, 3층 위로 올라서면 승리! 3D 에게해 섬 · 2~3인 개인전 · 4인 2:2 팀전 · AI 봇 Lv.1~10" },
      { game: "santorini", type: "FEAT", desc: "🃏 신의 능력 10종(아폴론·아르테미스·아테나·아틀라스·데메테르·헤파이스토스·헤르메스·미노타우로스·판·프로메테우스) — 끔/무작위/드래프트" },
      { game: "santorini", type: "FEAT", desc: "⚠️ 3층 위협 깃발 · 💡 추천 수 · ↩ 되돌리기 · 블록 낙하·일꾼 점프 연출 · 🖼️ 2D 보기 · 🎵 BGM “에게해의 바람” · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.261.1",
    releaseDate: "2026-12-07",
    title: "🖱 PC 로비의 옆으로 넘기기 화살표를 크게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🖱 PC에서 오늘의 추천 배너와 🔥 인기·🆕 신작 줄의 ‹ › 화살표가 더 크고 굵어져서 누르기 쉬워졌어요 (휴대폰은 지금처럼 손가락으로 넘겨요)" },
    ],
  },
  {
    version: "v1.261.0",
    releaseDate: "2026-12-07",
    title: "🥢 새 게임 윷판 대소동",
    changes: [
      { game: "yut-party", type: "FEAT", desc: "🥢 새 게임 — 윷가락 4개로 도·개·걸·윷·모! 업기·잡기·모퉁이 지름길·빽도까지 정통 윷놀이 2~4인 · 4인 2:2 팀전 · AI 봇 Lv.1~10" },
      { game: "yut-party", type: "FEAT", desc: "🎪 대소동 모드 — 판 위 🎁 선물 · 🛡️ 방패 · 🪤 덫 · 🚀 순풍 칸 6개가 쓰일 때마다 자리를 옮겨요 · 📜 전통 모드와 말 개수·빽도·참먹이 규칙은 방장이 선택" },
      { game: "yut-party", type: "FEAT", desc: "🔰 30초 설명 · 결과 미리보기(💥잡기 🤝업기 🏁골인) · 💡 차례 전체를 따진 추천 수 · 말이 한 칸씩 뛰는 연출 · 🎵 BGM “마당 잔치” · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.260.0",
    releaseDate: "2026-12-07",
    title: "🐫 새 게임 낙타 경주 도박장",
    changes: [
      { game: "camel-derby", type: "FEAT", desc: "🐫 새 게임 — 서로 등에 업혀 달리는 낙타 5마리에 코인을 거는 2~8인 레이스 베팅 · 🎲 뽑기 · 🎫 구간 베팅 · 🌴 타일 · 🏁 최종 베팅" },
      { game: "camel-derby", type: "FEAT", desc: "🌤️ 구간마다 날씨 카드 7종 · 📊 배당판(1·2등 정확한 확률 + 기대 코인) · 💡 추천 · 🤖 AI와 바로 하기 · AI 봇 Lv.1~10" },
      { game: "camel-derby", type: "FEAT", desc: "🧊 낙타가 실제로 쌓여 깡충깡충 달리는 3D 사막 카지노 원탁 + 🖼️ 2D 트랙 · 🎵 BGM “Desert Derby Gallop” · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.259.0",
    releaseDate: "2026-12-07",
    title: "🎲 새 게임 주사위 도시계획",
    changes: [
      { game: "dice-city", type: "FEAT", desc: "🎲 새 게임 — 같은 주사위 3개 중 2개를 골라 내 5×5 지도에 도시를 짓는 1~8인 동시 진행 롤앤라이트 · 혼자 연습 · AI 봇 Lv.1~10" },
      { game: "dice-city", type: "FEAT", desc: "🏠🌳🏪🏭⛲ 건물마다 다른 점수 규칙 · ⭐ 자유 면 · 🔧 특례 허가 2장 · 먼저 이루면 +6인 공공 목표 3개(7종 중)" },
      { game: "dice-city", type: "FEAT", desc: "🔰 처음 30초 설명 · 💡 추천 수 · 빛나는 칸에 +점수 미리보기 · 칸을 누르면 점수 이유 · 🎵 BGM “Blueprint Morning” · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.258.0",
    releaseDate: "2026-12-06",
    title: "🧊 2D였던 네 게임에 3D 화면 — 야구 중계·당구대·연회 테이블·사격장 무대",
    changes: [
      { game: "diamond-duel", type: "FEAT", desc: "⚾ 3D 야구장 중계: 투수가 던진 공이 구종대로 휘어 실제 코스에 꽂히고, 스윙·번트·타구·홈런까지 보여요" },
      { game: "myosu-dojo", type: "FEAT", desc: "🎱 당구·알까기·컬링 문제를 3D 판 위에서 풀 수 있어요 — 판을 끌어 조준하고 버튼으로 0.1° 조정은 그대로" },
      { game: "memory-feast", type: "FEAT", desc: "🍽️ 3D 연회 테이블: 내가 올린 금화만 보이고, 상대 몫은 유리 덮개 아래 숨어요 — 숫자표는 2D와 같아요" },
      { game: "bomb-range", type: "FEAT", desc: "💣 3D 사격장: 폭탄이 심지가 탈수록 붉게 달아오르고 풍선·상자도 입체로 — 조준·판정은 2D와 똑같아요" },
      { game: "common", type: "IMPROVE", desc: "🖼️ 네 게임 모두 오른쪽 위 버튼으로 언제든 2D 화면으로 돌아갈 수 있어요" },
    ],
  },
  {
    version: "v1.257.0",
    releaseDate: "2026-12-06",
    title: "⚫ 알까기 대전: 🎒 아이템 6종 — 선 플레이어 싹쓸이를 막아요",
    changes: [
      { game: "alkkagi", type: "FEAT", desc: "🎒 아이템 6종: 🪨무쇠알·👻유령알·💣폭탄알·🛡️울타리·✌️한 번 더·🐣부활 — 내 차례에 튕기기 전 1개씩 써요" },
      { game: "alkkagi", type: "FEAT", desc: "🛡️ 선 플레이어를 뺀 모두가 울타리를 두르고 시작해요 — 판 끝을 넘어도 한 번은 튕겨 돌아와요" },
      { game: "alkkagi", type: "FEAT", desc: "🎁 상대가 내 알을 떨어뜨릴 때마다 아이템을 1개 받아요(최대 3개) — 밀리는 쪽의 반격 수단" },
      { game: "alkkagi", type: "IMPROVE", desc: "⚖️ 봇 대전 기준 선 플레이어 승률이 2인 63~98% → 44~49%로 내려갔어요. 방 만들 때 아이템을 끌 수도 있어요" },
    ],
  },
  {
    version: "v1.256.0",
    releaseDate: "2026-12-06",
    title: "🦎 변신 숨바꼭질: 팀원 피해·술래 체력 바닥 알림",
    changes: [
      { game: "morph-hide", type: "FEAT", desc: "📣 팀원이 잡히거나 동료 술래가 헛손질로 체력을 잃으면 화면 위쪽에 알림이 떠요 (좋은 소식 초록, 나쁜 소식 빨강)" },
      { game: "morph-hide", type: "FEAT", desc: "😵 술래 체력이 30% 아래로 떨어지거나 바닥나 쓰러지면 모두에게 알려 줘요 — 내 체력이 낮을 땐 경고와 빨간 화면 번쩍임" },
    ],
  },
  {
    version: "v1.255.0",
    releaseDate: "2026-12-06",
    title: "🌃 운명전쟁39: 3D 테이블에서 바로 카드 내기",
    changes: [
      { game: "destiny-war-39", type: "FEAT", desc: "🃏 3D 테이블 내 앞에 손패가 앞면으로 깔리고, 내 차례엔 카드가 빛나요 — 눌러서 바로 내면 테이블 가운데로 날아가요" },
    ],
  },
  {
    version: "v1.254.1",
    releaseDate: "2026-12-06",
    title: "⚡ 3D 턴제 게임 렉 줄이기 + 🔎 흐린 글씨를 더 밝게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "⚡ 3D 테이블 게임 17종 렉 감소 — 남은 시간 숫자가 1초에 4번씩 테이블 전체를 다시 그리던 것을 1초에 한 번으로 (마피아·라이어·알까기·당구 등)" },
      { game: "common", type: "IMPROVE", desc: "🔎 어두운 화면의 흐린 안내·보조 글씨 약 940곳을 더 밝게 해서 작은 글씨도 읽기 쉬워졌어요 (라이트 모드는 그대로)" },
    ],
  },
  {
    version: "v1.254.0",
    releaseDate: "2026-12-06",
    title: "🎨 그 색 그대로: 몇 점 만점인지, 모두의 색 공개, 한눈에 보는 순위",
    changes: [
      { game: "color-recall", type: "IMPROVE", desc: "💯 라운드 점수가 '87.3 / 100점', 총점이 '412.3 / 500점'처럼 몇 점 만점인지 함께 보여요" },
      { game: "color-recall", type: "FEAT", desc: "🎨 라운드가 끝나면 다른 사람이 만든 색을 큰 색 카드로 공개 — 목표 색 바로 아래에 그 사람 색·점수·물감 레시피까지, 게임이 끝나면 모두의 팔레트도 보여요" },
      { game: "color-recall", type: "IMPROVE", desc: "🏆 순위판을 한 줄씩 크게 — 1위 👑·2위 🥈·3위 🥉, 점수 막대, '1위와 12.3점 차', 이번 라운드 +점수가 바로 보여요" },
      { game: "color-recall", type: "IMPROVE", desc: "🧪 물감 섞기에서 한 물감 10방울 제한을 없앴어요 — 원하는 만큼 넣어서 비율을 더 섬세하게 맞춰요" },
    ],
  },
  {
    version: "v1.253.0",
    releaseDate: "2026-12-06",
    title: "⚡ 프리즘파이브: 스킬 단축키가 씹히지 않게 + 매 판 거대화하던 전개를 바꿈",
    changes: [
      { game: "prism-five", type: "FIX", desc: "⌨️ 평타를 헛치는 중이거나 J를 꾹 누른 채로 U·I·O(스킬)·F(필살)를 눌러도 바로 나가요 — 예전엔 평타가 맞아야만 끊을 수 있어 자주 씹혔어요" },
      { game: "prism-five", type: "IMPROVE", desc: "⌨️ 스킬 바와 '필살 OK!'에 ⚙ 키 설정에서 바꾼 키가 그대로 표시되고, 평타·강공·견제 키 안내도 한 줄로 보여요" },
      { game: "prism-five", type: "IMPROVE", desc: "🤖 매 스테이지 거대화→로봇 합체 전개를 없앴어요 — 1·2·4는 보스 격파로 클리어, 3·FINAL만 보스가 거대 기체와 융합하고 그랜드 오리온이 궤도에서 강하해요" },
      { game: "prism-five", type: "FIX", desc: "🌫 제철소 증기 배관 위에서 볼트의 카운터 자세가 증기에 반응하면 게임이 멈추던 문제를 고쳤어요" },
    ],
  },
  {
    version: "v1.252.1",
    releaseDate: "2026-12-06",
    title: "🖥 PC에서 3D 테이블이 화면을 더 넓게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🖥 PC 창(가로 1180px 이상)에서 3D 테이블이 떠 있는 동안 게임 칸이 넓어져요 — 맞은편 캐릭터가 이전보다 약 1.8배 크게 (2D 보기·휴대폰은 그대로)" },
      { game: "common", type: "IMPROVE", desc: "🃏 세로로 긴 3D 화면에선 테이블을 조금 더 내려다봐서 테이블 위 카드가 더 크게 보이고, 위쪽 빈 하늘이 줄었어요" },
    ],
  },
  {
    version: "v1.252.0",
    releaseDate: "2026-12-05",
    title: "🎥 테이블 게임 3D — 캐릭터와 카드가 더 가깝고 크게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🎥 3D 테이블 게임 29개의 테이블 시점이 화면 비율에 맞춰 다가가요 — 모두가 한 화면에 들어오는 선에서 가장 가깝게 · PC 전체화면·가로 화면은 약 1.5배 크게" },
      { game: "common", type: "IMPROVE", desc: "📐 3D 테이블 화면이 화면 높이에 맞춰 커져요 (PC는 창 높이의 약 2/3, 휴대폰은 절반쯤) · 휴대폰에서 옆자리 플레이어가 화면 밖으로 잘리던 문제도 해결" },
      { game: "coyote", type: "IMPROVE", desc: "🐺 다른 사람 이마 카드와 공개 때 테이블에 놓인 카드가 더 크게 보여요" },
    ],
  },
  {
    version: "v1.251.0",
    releaseDate: "2026-12-05",
    title: "🎭 레지스탕스 쿠 — 테이블을 보는 1인칭, 한눈에 읽히는 수순, 옆에 펴 둔 능력표",
    changes: [
      { game: "coup", type: "FEAT", desc: "🃏 누가 어떤 캐릭터를 주장하면 그 카드가 테이블 위에 크게 떠올라요 — 의심받으면 ✅ 진짜! / ❌ 블러프 도장이 찍혀요" },
      { game: "coup", type: "FEAT", desc: "📋 테이블 왼쪽 위 '이번 턴 수순' — 선언 → 의심·방어 → 카드 잃음 → 결과를 순서대로, 아직 고민 중인 사람까지 보여줘요" },
      { game: "coup", type: "FEAT", desc: "📜 캐릭터 능력표가 PC에선 테이블 옆에 늘 펼쳐져 있어요(휴대폰은 오른쪽 📜 탭) — 내 카드·지금 주장 중인 캐릭터·공개된 장수 표시" },
      { game: "coup", type: "IMPROVE", desc: "🎥 1인칭 시선이 테이블 쪽으로 조금 내려와 코인·카드·주장 카드가 한눈에 들어와요" },
    ],
  },
  {
    version: "v1.250.0",
    releaseDate: "2026-12-05",
    title: "🎭 인생 상황극 — 앞뒤가 이어지는 대본, 몸에 맞는 한복",
    changes: [
      { game: "life-skit", type: "FEAT", desc: "📖 대본을 새로 썼어요 — 먹쇠·꽃분이·월향·윤 비서·민재·소은이가 다시 나와 예전 선택을 갚고, 고른 일에 따라 장면 첫머리와 엔딩이 달라져요" },
      { game: "life-skit", type: "FIX", desc: "🧑‍💼 여자 회사원·CEO에게 '아빠'라고 부르던 대사를 '엄마'로 · 같은 상대역은 장면이 바뀌어도 같은 얼굴로 나와요" },
      { game: "life-skit", type: "IMPROVE", desc: "👘 턱까지 덮던 상자 같은 겉옷 대신 몸에 맞는 옷을 물들였어요 — 임금은 붉은 곤룡포에 금빛 보·옥대, 여자는 저고리에 긴 치마" },
    ],
  },
  {
    version: "v1.249.0",
    releaseDate: "2026-12-05",
    title: "🥁 박자 난장판 명곡 6곡 + 키 설정 어디서나",
    changes: [
      { game: "beat-mayhem", type: "FEAT", desc: "🎵 다 아는 그 멜로디로 쳐요 — 👹 산왕의 궁전 록 · 🎆 환희의 송가 록 · 🔔 징글벨 EDM · 💃 캉캉 질주 · ⚡ 운명 메탈 · 🥁 터키 행진곡 비트" },
      { game: "beat-mayhem", type: "FEAT", desc: "⌨️ 무대 왼쪽 위 ⌨️ 버튼으로 곡 도중·전체화면에서도 키를 바로 바꿔요 · 연습 설정·대기실에서도 · 빠른 배치 6가지(S D K L, 화살표 등)" },
    ],
  },
  {
    version: "v1.248.0",
    releaseDate: "2026-12-05",
    title: "🥊 범퍼 아레나 1인칭 시점 + 날아가는 세기 한눈에",
    changes: [
      { game: "bumper-arena", type: "FEAT", desc: "👀 시작 카운트다운엔 섬 전체를 보고, 싸움이 시작되면 내 눈높이 1인칭으로! W/S 앞뒤 · A/D 돌기 · 바라보는 쪽이 위인 작은 지도 · V로 전체 보기" },
      { game: "bumper-arena", type: "IMPROVE", desc: "💥 열기를 '맞으면 몇 배 날아가나'(×1.0~×3.5)로 표시 · 안정/주의/위험/초위험 단계 · 화면 위 내 게이지 · 맞으면 머리 위 🔥+N%" },
      { game: "bumper-arena", type: "IMPROVE", desc: "📖 카운트다운에 '언제 멀리 날아가나요?' 요약 — 열기·대시에 박힘·버티기·방패가 각각 몇 배인지" },
    ],
  },
  {
    version: "v1.247.1",
    releaseDate: "2026-12-05",
    title: "⚡ 3D 게임 첫 시작 렉을 크게 줄였어요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "⚡ 3D 테이블 첫 입장 때 1~3초씩 멈추던 현상을 줄였어요 — 캐릭터를 미리 준비해 두고 등장시켜요 (최대 멈춤 2.6초 → 1초)" },
      { game: "common", type: "IMPROVE", desc: "🎮 모든 3D 게임에서 첫 화면을 그릴 때 생기던 멈춤을 줄였어요" },
      { game: "common", type: "FIX", desc: "🖥 로딩 중 잠깐 끊긴 걸 느린 기기로 오해해 그래픽 효과를 끄고, 그 전환 때문에 또 멈추던 문제를 고쳤어요" },
    ],
  },
  {
    version: "v1.247.0",
    releaseDate: "2026-12-05",
    title: "📝 제1교시 부정행위 — 문제가 어려워져 훔쳐봐야 해요, 감독관의 눈이 생겼어요",
    changes: [
      { game: "cheat-exam", type: "IMPROVE", desc: "📚 문제를 수능급 5지선다로 바꿨어요 — 맞춤법·발음, 고급 영단어·어법, 한국사 연도, 원소기호, 킬러 계산. 정답 +4 (수학 +5)" },
      { game: "cheat-exam", type: "FEAT", desc: "👀 훔쳐보기가 진짜 남의 답을 보여줘요 — 짝꿍 곁눈질·🦒 목 빼고 보기·🧴 지우개 메모로 힌트를 보고 답을 적어요 (힌트도 틀릴 수 있어요)" },
      { game: "cheat-exam", type: "FEAT", desc: "🤧 헛기침 미끼 — 일부러 부스럭을 내서 감독관의 🚨 헛짚기를 유도해요 (커닝 아님, 걸리면 억울함 보상)" },
      { game: "cheat-exam", type: "FEAT", desc: "👁 감독관의 눈 — 지난 순간 본 곳과 내 의심도가 보이고, 커닝 중엔 화면이 붉게 뛰며 심장 소리가 나요" },
    ],
  },
  {
    version: "v1.246.0",
    releaseDate: "2026-12-05",
    title: "🔫 트릭샷 쇼 — 새 배경 그림, 실제 총소리, 한눈에 보이는 탄창",
    changes: [
      { game: "trick-shot", type: "IMPROVE", desc: "🔫 왼쪽 아래 탄창에 남은 총알이 큰 숫자와 탄피 줄로 보여요 — 쏜 총알은 빈 탄피로 바뀌고, 2발 이하면 빨갛게 깜빡여요" },
      { game: "trick-shot", type: "IMPROVE", desc: "🖼 6개 맵 배경을 그림으로 새로 그렸어요 — 물에 잠긴 창고 · 사격 연구소 · 네온 골목 · 노을 서부 마을 · 열대 과일 농장 · 오로라 뜬 밤 농장" },
      { game: "trick-shot", type: "IMPROVE", desc: "🔫 총을 새로 그렸어요 — 금속 광택 슬라이드, 가늠자의 야광 점, 장갑 낀 손" },
      { game: "trick-shot", type: "IMPROVE", desc: "💥 총소리를 실제 권총 녹음(CC0)으로 바꿨어요 — 무법자 반격 총성은 멀리서 들리는 소리로" },
    ],
  },
  {
    version: "v1.245.0",
    releaseDate: "2026-12-05",
    title: "🧍 마네킹 백화점 — 이기려면 뭘 해야 하는지 한눈에",
    changes: [
      { game: "mannequin-mall", type: "IMPROVE", desc: "🎯 판이 시작되면 승리 조건 카드가 떠요 — 퓨즈 찾기 → 배전반에 꽂기 → 정문으로 탈출, 자정 전에" },
      { game: "mannequin-mall", type: "IMPROVE", desc: "📋 왼쪽 위 목표에 지금 몇 단계인지와 배전반 퓨즈 칸(꽂은 것·동료가 든 것)이 보여요" },
      { game: "mannequin-mall", type: "IMPROVE", desc: "🧭 퓨즈를 들었거나 셔터가 열리면 배전반·정문 쪽을 가리키는 화살표와 남은 거리가 나와요 — 벽을 뚫지 않고 길을 따라 가리켜요" },
    ],
  },
  {
    version: "v1.244.0",
    releaseDate: "2026-12-05",
    title: "🎭 인생 상황극 — 배역 그 사람이 또렷한 목소리로 말해요",
    changes: [
      { game: "life-skit", type: "IMPROVE", desc: "🧑‍🎤 무대 주인공이 내 프로필 캐릭터 대신 배역 그 사람으로 나와요 — 돌쇠·임금은 남자, 아이돌·딸 키우는 엄마는 여자" },
      { game: "life-skit", type: "IMPROVE", desc: "🗣️ 대사를 또박또박 조금 천천히, 최대 음량으로 — 말하는 동안 배경음악은 낮추고 '(바닥에 눕는다)' 같은 괄호 지문은 읽지 않아요" },
    ],
  },
  {
    version: "v1.243.1",
    releaseDate: "2026-12-05",
    title: "🔥 인기·🆕 신작 게임을 큰 카드로",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🔥 지금 인기 있는 게임·🆕 새로 나온 게임이 큰 카드 한 줄로 보여요 — 옆으로 넘겨 보고, 'N개 모두 보기'로 전체 목록을 펼쳐요" },
    ],
  },
  {
    version: "v1.243.0",
    releaseDate: "2026-12-03",
    title: "📶 잠깐 끊겨도 바로 AI로 바뀌지 않아요",
    changes: [
      { game: "common", type: "FIX", desc: "📶 차례제 게임에서 앱 전환·와이파이 끊김으로 잠깐 나갔다 8초 안에 돌아오면 'AI로 바꿀까요?' 투표가 열리지 않아요" },
      { game: "cheat-exam", type: "FIX", desc: "🪑 두 명이 동시에 입장해도 같은 자리가 겹친 채 시작하지 않고, 사람이 봇 자리에 앉으면 봇은 빈자리로 옮겨 앉아요" },
    ],
  },
  {
    version: "v1.242.0",
    releaseDate: "2026-12-03",
    title: "🕴️ 마네킹 백화점 — 동료는 내 캐릭터로, 마네킹은 더 섬뜩하게",
    changes: [
      { game: "mannequin-mall", type: "FEAT", desc: "🧍 동료가 프로필 캐릭터(VRM)로 걷고 뛰어요 — 겁먹은 표정이 얼굴 조명에 잘 보이고, 붙잡히면 얼굴을 가린 채 굳어요" },
      { game: "mannequin-mall", type: "IMPROVE", desc: "😶 마네킹에 움푹 꺼진 눈·꿰맨 입·금 간 얼굴 — 등 돌린 사이 고개가 나를 향해 꺾여 있고, 더 다가와 있으면 화면이 움찔해요" },
    ],
  },
  {
    version: "v1.241.0",
    releaseDate: "2026-12-03",
    title: "🎭 인생 상황극 — 신분대로 차려입고, 고른 행동을 직접 연기해요",
    changes: [
      { game: "life-skit", type: "FEAT", desc: "👘 신분별 옷차림·화장 — 왕은 곤룡포, 양반은 도포·치마저고리, 노비는 삼베옷, 재벌은 정장, 아이돌은 무대 의상에 글리터 메이크업" },
      { game: "life-skit", type: "FEAT", desc: "🎬 고른 선택지를 배우가 몸으로 연기해요 — 절하기·마당 쓸기·떠나기·전화·먹기·청혼 등 36가지 동작과 빗자루·붓·휴대폰 같은 소품" },
      { game: "life-skit", type: "FEAT", desc: "🗣️ 목소리 — 장면이 열리면 상대역이 대사를, 공개되면 내 캐릭터가 고른 말을 자기 목소리로 해요. 📷 배경은 실제 사진(궁궐·한옥·시장·사무실…)" },
    ],
  },
  {
    version: "v1.240.0",
    releaseDate: "2026-12-03",
    title: "🧭 보드게임허브 — 분위기로 고르는 장르 6가지",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🧭 장르를 🧠머리싸움 · 🎭눈치싸움 · ⚡손맛 액션 · 🎉파티 · 🕯️추리·공포 · 🤝협동으로 다시 나눴어요 — 100개 게임이 한쪽에 몰리지 않아요" },
    ],
  },
  {
    version: "v1.239.0",
    releaseDate: "2026-12-03",
    title: "📝 제1교시 부정행위 — 🧊 교복 입은 3D 시험장",
    changes: [
      { game: "cheat-exam", type: "FEAT", desc: "🧊 3D 교실 — 내 캐릭터가 교복을 입고 책상에 앉아 시험을 봐요. 감독관은 명찰 달고 교탁·분단·복도를 걸어 다녀요 (🖼️ 2D 전환 가능)" },
      { game: "cheat-exam", type: "FEAT", desc: "🎬 행동 연출 — 👀 훔쳐보기·📝 쪽지·🧴 지우개·🚻 화장실, 🔦 손전등·🎒 가방 검사·🚨 지목. 교시가 끝나면 모두의 실제 행동을 다시 재생해요" },
    ],
  },
  {
    version: "v1.236.0",
    releaseDate: "2026-12-03",
    title: "🔤 한끗 차이 — 캐릭터가 잘 보이는 무대 · 짚기/외치기 둘로",
    changes: [
      { game: "one-letter-off", type: "IMPROVE", desc: "🧊 3D 무대 — 풀이자가 큰 화이트보드 양옆에 서서 칠판을 가리지 않고, 카메라가 화면에 맞춰 가까이 잡아 캐릭터가 크게 보여요 (휴대폰 세로는 보드 아래 한 줄)" },
      { game: "one-letter-off", type: "IMPROVE", desc: "✂️ 🤫 귓속말과 ⏭ 넘기기를 없앴어요 — 매 스텝 🔍 짚기 · 📣 외치기 중 하나 (시간 안에 못 고르면 그 스텝은 생각만), 라운드 스텝도 1 줄었어요" },
    ],
  },
  {
    version: "v1.235.0",
    releaseDate: "2026-12-03",
    title: "🔤 한끗 차이 — 🧊 3D 퀴즈쇼 무대",
    changes: [
      { game: "one-letter-off", type: "FEAT", desc: "🧊 3D 퀴즈쇼 무대 — 내 캐릭터가 작은 화이트보드를 들고 서서, 외칠 땐 쓴 단어를 머리 위로 번쩍 들어요 (🖼️ 2D로 전환 가능)" },
      { game: "one-letter-off", type: "IMPROVE", desc: "🔍 3D에선 큰 화이트보드 칸을 눌러 짚고, 내 짚기만 돋보기가 그 칸으로 · 남의 짚기는 보드 전체가 훑어져요 · 귓속말엔 진행자가 돌아봐요" },
    ],
  },
  {
    version: "v1.234.0",
    releaseDate: "2026-12-03",
    title: "🧱 무너지는 탑 오르기 — 착지 안내 · 더 넓은 탑 · 새 석조 기둥",
    changes: [
      { game: "crumble-climb", type: "FEAT", desc: "🎯 착지 안내 — 지금 뛰면 그리는 포물선·내려앉을 발판 테두리 빛남(못 내리면 ✕) · 공중에선 발밑 그림자" },
      { game: "crumble-climb", type: "IMPROVE", desc: "탑이 더 크고 넓어졌어요(기둥 2.3m·높이 38m·발판 키움·샛길 두 장) · 발판 밝은 테두리·받침 보 · 층 띠·아치 창·횃불 기둥 · 바닥 성벽 · 낙석 경고 원" },
    ],
  },
  {
    version: "v1.233.0",
    releaseDate: "2026-12-03",
    title: "⚡ 섬광전대 프리즘파이브 — 무한 기본 공격 · ⚙ 키 설정",
    changes: [
      { game: "prism-five", type: "FEAT", desc: "👊 기본 공격(J)을 누르고 있으면 끝없이 연타 — 5~6연격이 끝나면 바로 1타로 이어져요. 견제기(H)도 꾹 누르면 연사, 모바일은 버튼을 꾹" },
      { game: "prism-five", type: "FEAT", desc: "⚙ 게임 화면 위쪽에 항상 보이는 설정 버튼 — 누르면 게임이 멈추고 모든 키를 바꿀 수 있어요(행동마다 2개, 기본값 복원). 소리·흔들림·번쩍임도 여기서" },
    ],
  },
  {
    version: "v1.232.0",
    releaseDate: "2026-12-03",
    title: "🔤 한끗 차이 — ✌️ 두 글자가 바뀐 문제",
    changes: [
      { game: "one-letter-off", type: "FEAT", desc: "✌️ 방 옵션 '바뀐 글자 수: 두 글자' — 고무줄 → 고양이처럼 두 칸이 바뀌어요. 짚기로 두 칸 다 찾아야 하고, 문제 38개 새로 추가" },
      { game: "one-letter-off", type: "IMPROVE", desc: "🤫 두 글자 모드의 2번째 귓속말은 바뀐 글자 둘의 초성을 앞에서부터 알려 줘요 · 출제자 모드도 두 칸을 골라 적어요" },
    ],
  },
  {
    version: "v1.231.0",
    releaseDate: "2026-12-03",
    title: "🎨 그 색 그대로 — 붓으로 찍고 나이프로 섞는 물감 팔레트",
    changes: [
      { game: "color-recall", type: "IMPROVE", desc: "🖌️ 물감 섞기가 화가 동작으로 — 통에 붓을 담그고, 팔레트를 톡 눌러 떨어뜨리고, 문질러 나이프로 섞어야 진짜 색이 보여요" },
      { game: "color-recall", type: "FEAT", desc: "↩️ 되돌리기(Ctrl+Z)·✕ 한 방울 덜어내기·🗑️ 비우기(Delete) — 슬라이더 모드도 되돌리기·처음으로 가능" },
      { game: "color-recall", type: "IMPROVE", desc: "⏱ 남은 시간이 큰 원형 시계 + 굵은 막대로 위에 붙어 다니고, 5초 남으면 빨갛게 깜빡이며 콩닥거려요" },
    ],
  },
  {
    version: "v1.230.0",
    releaseDate: "2026-12-03",
    title: "🎙️ 큐플레이 — 문제 푸는 중 ✍️ · 선택! 도장",
    changes: [
      { game: "qplay", type: "IMPROVE", desc: "✍️ 문제 아래에 사람마다 '푸는 중 ···'이 움직이고, 답을 고르면 '선택!' 도장이 쾅 — 무엇을 골랐는지는 공개 때까지 비밀" },
      { game: "qplay", type: "IMPROVE", desc: "✨ 내가 보기를 고르면 버튼이 꾹 눌리며 테두리 물결·반짝이와 '✔ 선택!' 도장이 찍혀요" },
    ],
  },
  {
    version: "v1.229.0",
    releaseDate: "2026-12-03",
    title: "🚪 이상한 복도 — 손가락으로 톡, 체크! + 모든 동작에 효과음",
    changes: [
      { game: "strange-corridor", type: "IMPROVE", desc: "👆 이상한 곳을 누르면 손가락이 톡 누르고 ✔ 마커 체크를 그려요 — 고른 물건 위엔 체크 배지가 떠 있어요" },
      { game: "strange-corridor", type: "IMPROVE", desc: "🔊 걸음마다 발소리, 점프·착지, 뒤돌기, 부딪힘, 줌, 시점 전환, 등 깜빡임까지 모든 동작에 효과음이 나요" },
    ],
  },
  {
    version: "v1.228.0",
    releaseDate: "2026-12-03",
    title: "🚪 이상한 복도 — 실제 건물 맵 4종 + 변신 숨바꼭질식 움직임",
    changes: [
      { game: "strange-corridor", type: "FEAT", desc: "🏢 복도가 판마다 오피스·병원 병동·학교·호텔 중 하나로 — 카펫·인조석·다마스크 벽지·핸드레일·엘리베이터 홀까지 건물마다 달라요" },
      { game: "strange-corridor", type: "IMPROVE", desc: "✨ 문틀·레버 손잡이·번호판, 진짜 같은 시계·소화기·자판기·액자, 창밖 밤 도시와 은은한 조명 반사로 화질을 높였어요" },
      { game: "strange-corridor", type: "FEAT", desc: "🕹️ 변신 숨바꼭질처럼 부드러운 시점 · Space 점프 · 우클릭 마우스 시점 · 휠 줌 · 바닥 눌러 이동 · R 뒤돌기" },
    ],
  },
  {
    version: "v1.227.0",
    releaseDate: "2026-12-02",
    title: "🔈 앱처럼 — 메뉴 효과음",
    changes: [
      { game: "common", type: "FEAT", desc: "🔈 버튼·게임 카드를 고를 때 짧은 메뉴 효과음 — 카드 위로 마우스를 옮기면 톡, 들어가면 띠링, 닫으면 뚜둥" },
      { game: "common", type: "FEAT", desc: "⌨️ 로비에서 방향키로 게임 카드 사이를 이동 (반짝이는 테두리 + 효과음), Enter로 입장" },
      { game: "common", type: "FEAT", desc: "🤫 첫 소리가 나면 \"소리 끄기\"를 바로 물어봐요 · 헤더 스피커 버튼 🔈→🔊→🔇 · 설정에 메뉴 효과음 따로" },
      { game: "common", type: "FEAT", desc: "📱 홈 화면에 추가하면 주소창 없는 앱 화면으로 열려요 (앱 아이콘 추가)" },
    ],
  },
  {
    version: "v1.226.0",
    releaseDate: "2026-12-01",
    title: "🔤 새 게임 한끗 차이",
    changes: [
      { game: "one-letter-off", type: "FEAT", desc: "🔤 새 게임 — 화이트보드의 \"디버거\", 딱 한 글자가 틀렸어요. 원래 단어(햄버거)를 먼저 맞혀라! 2~6인 · AI 봇 Lv.1~10" },
      { game: "one-letter-off", type: "FEAT", desc: "🔍 짚은 칸은 나만, 성공·실패는 모두가 · 📣 외친 단어는 음성으로 모두에게 · 🤫 나만 듣는 귓속말 힌트 2번" },
      { game: "one-letter-off", type: "FEAT", desc: "✏️ 돌아가며 출제하는 출제자 모드 · 🔒 정답은 서버가 숨김 · 화이트보드 퀴즈 BGM · 업적 8종" },
    ],
  },
  {
    version: "v1.225.0",
    releaseDate: "2026-11-29",
    title: "⚾ 새 게임 야구 수싸움",
    changes: [
      { game: "diamond-duel", type: "FEAT", desc: "⚾ 새 게임 — 볼카운트·아웃·주자까지 진짜 야구 규칙! 공 하나마다 투수와 타자가 몰래 동시에 수를 정하는 1:1·2:2 야구 · AI 봇 Lv.1~10" },
      { game: "diamond-duel", type: "FEAT", desc: "🔥🌀🌈🪶 구종 4가지 × 존 9칸+유인구 · 🏏 노림수·체크 스윙 · 🏃 도루·🚷 피치아웃 · 🤏 번트 · 🔄 불펜 · 승부치기 연장 · 끝내기" },
      { game: "diamond-duel", type: "FEAT", desc: "🔎 공개된 공으로 쌓이는 상대 성향표 · 🔒 선택은 서버가 숨김 · 박스스코어·MVP · 오르간 응원가 BGM · 업적 9종" },
    ],
  },
  {
    version: "v1.224.0",
    releaseDate: "2026-11-29",
    title: "🎨 그 색 그대로 — 물감 섞기",
    changes: [
      { game: "color-recall", type: "FEAT", desc: "🎨 물감 섞기 방식 추가 — 슬라이더 대신 빨·노·파·흰·검 물감을 한 방울씩 섞어 색을 만들어요 (🧠 외워서·👀 보면서)" },
      { game: "color-recall", type: "FEAT", desc: "노랑+파랑=초록처럼 진짜 물감처럼 섞이고, 목표 색은 실제 레시피라 100점 가능 · 결과에 정답 레시피 공개 · 시간 +10초" },
    ],
  },
  {
    version: "v1.223.0",
    releaseDate: "2026-11-29",
    title: "💣 새 게임 시한폭탄 사격장",
    changes: [
      { game: "bomb-range", type: "FEAT", desc: "💣 새 게임 — 숫자가 0이 되기 전에 폭탄을 쏘아 해체! 1~4명이 목숨을 함께 쓰는 실시간 협동 사격 · 혼자 연습·AI 요원 Lv.1~10" },
      { game: "bomb-range", type: "FEAT", desc: "🎈 쏘면 안 되는 풍선 친구 · 🛡 장갑 · 💥 분열 · ⛓ 0.9초 안에 둘 다 맞히는 쌍둥이 폭탄 · ⏱️ 시간 멈춤 · ✚ 목숨 · 💥 폭발탄" },
      { game: "bomb-range", type: "FEAT", desc: "✂ 보스 폭탄 전선을 순서대로 끊기 — 부두 창고·야시장·시계탑 3스테이지 · 간발 해체 · 연속 명중 배율 · 업적 6종" },
    ],
  },
  {
    version: "v1.222.0",
    releaseDate: "2026-11-29",
    title: "🔫 새 게임 트릭샷 쇼",
    changes: [
      { game: "trick-shot", type: "FEAT", desc: "🔫 새 게임 — 모두가 같은 상황을 동시에 쏘는 1~8인 사격 쇼 · 6/12스테이지 · 🎪 기본 / 🔥 하드 · AI 봇 Lv.1~10" },
      { game: "trick-shot", type: "FEAT", desc: "🪢 밧줄 끊어 친구 구출 · 🍎 파이프 틈 사과 · 🥫 깡통 저글링 · 🤠 무법자 소탕 · 🍉 과일 사격 · 🛸 UFO 격추" },
      { game: "trick-shot", type: "FEAT", desc: "🎬 헤드샷 슬로 모션·줌인 · 빨간 히트마커 · N Hits 콤보 · 반격당하면 금 가는 화면 · 서부 서프 BGM · 업적 6종" },
    ],
  },
  {
    version: "v1.221.0",
    releaseDate: "2026-11-29",
    title: "⚓ 닻 내리기 문제 난이도 조정",
    changes: [
      { game: "anchor-drop", type: "IMPROVE", desc: "🟢 쉬움 · 🟡 보통 · 🔴 어려움 난이도 표시 — 쉬운 문제는 확신 폭이 좁게(🎯 ±6%), 어려운 문제는 넓게(±14%)" },
      { game: "anchor-drop", type: "IMPROVE", desc: "🧹 누구나 정확히 아는·계산되는 문제 24개 정리(한글날 연도, 하루 몇 초 등) — 모르는 숫자일수록 닻이 통해요" },
    ],
  },
  {
    version: "v1.220.0",
    releaseDate: "2026-11-29",
    title: "⚓ 새 게임 닻 내리기",
    changes: [
      { game: "anchor-drop", type: "FEAT", desc: "⚓ 새 게임 — 문제보다 숫자가 먼저 보인다! 앵커링 효과를 직접 겪는 3~8인 심리 추정 게임 · 문제 128개 · AI 봇 Lv.1~10" },
      { game: "anchor-drop", type: "FEAT", desc: "🤫 정답을 아는 앵커의 비밀 미션(정직·끌어올리기·끌어내리기) · 🎯 확신 폭 · 🕵️ 미션 추리 · 🎡 룰렛 · ⏱️ 번개 · 🐑 동조 라운드" },
      { game: "anchor-drop", type: "FEAT", desc: "🧪 라운드마다 '몇 % 끌려갔나' 심리 리포트 · 나의 심리 프로필과 🪨 바위·🎈 풍선 칭호 · 🔒 미션은 서버가 숨김 · 업적 8종" },
    ],
  },
  {
    version: "v1.219.0",
    releaseDate: "2026-11-29",
    title: "🎨 새 게임 그 색 그대로",
    changes: [
      { game: "color-recall", type: "FEAT", desc: "🎨 새 게임 — 잠깐 본 색을 색상·채도·밝기 슬라이더로 똑같이 다시 만드는 색감 대결 · 혼자 연습부터 8명까지 · AI 봇 Lv.1~10" },
      { game: "color-recall", type: "FEAT", desc: "🧠 외워서(2/3/5초) · 👀 보면서 · 🏷️ 이름만(\"라벤더\"를 만들어 봐!) 3가지 모드 · 사람 눈 기준 색차로 0~100점 · 💡 어디가 틀렸는지 힌트" },
      { game: "color-recall", type: "FEAT", desc: "📋 🟪🟩🟨 한 줄 결과 복사 · 💎 매의 눈/🎨 흔들림 없는 손 칭호 · 🔢 숫자 보기(색각 배려) · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.218.0",
    releaseDate: "2026-11-29",
    title: "✨ 게임 카드가 키아트처럼 화려하게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "✨ 게임 카드의 플레이 장면을 게임 키아트처럼 꾸몄어요 — 게임 색으로 물든 빛줄기·렌즈 플레어·반짝이에 네온 프레임까지" },
      { game: "common", type: "IMPROVE", desc: "🌈 PC에서 카드에 마우스를 올리면 홀로그램 카드처럼 무지갯빛이 흘러요 · 그림이 더 넓게 보이도록 아래 어두운 띠를 줄였어요" },
    ],
  },
  {
    version: "v1.217.0",
    releaseDate: "2026-11-29",
    title: "🎮 게임 카드에 실제 게임 화면",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🎮 허브의 게임 카드가 분위기 사진 대신 실제 플레이 장면을 보여줘요 — 최근 나온 게임 38종도 새로 찍은 인게임 화면이 들어갔어요" },
    ],
  },
  {
    version: "v1.216.0",
    releaseDate: "2026-11-29",
    title: "📝 새 게임 제1교시 부정행위",
    changes: [
      { game: "cheat-exam", type: "FEAT", desc: "📝 새 게임 — 대국민 모의수능 날, 감독관의 눈을 피해 커닝하는 3~6인 동시 진행 눈치 게임 · 모두 한 번씩 👮 감독관 · AI 봇 Lv.1~10" },
      { game: "cheat-exam", type: "FEAT", desc: "✏️ 사람마다 다른 문제 · 👀 훔쳐보기 · 📝 쪽지 · 🧴 지우개 메모 · 🚻 화장실 vs 🔦 집중 감시 · 🚶 복도 · 🎒 소지품 검사 · 🚨 적발" },
      { game: "cheat-exam", type: "FEAT", desc: "⚖️ 현행범 원칙 · 🟨 경고와 🟥 퇴실 · 공개 의심도 · 과목별 변수 6종 · 🔒 남의 행동은 서버가 숨김 · 🎵 BGM “Silent Exam Hall” · 업적 8종" },
    ],
  },
  {
    version: "v1.215.0",
    releaseDate: "2026-11-29",
    title: "✨ 보드게임허브 새 단장 — 오늘의 추천 배너",
    changes: [
      { game: "common", type: "FEAT", desc: "✨ 허브 맨 위에 오늘의 추천 배너 — 추천·인기 1~3위·신작이 7초마다 넘어가고, 큰 그림과 ▶ 지금 플레이로 바로 들어가요" },
      { game: "common", type: "FEAT", desc: "👉 추천 배너를 옆으로 넘겨 8개 게임을 빠르게 훑어봐요(PC는 ‹ › 버튼) · 보고 있는 게임의 실제 플레이 영상이 소리 없이 재생돼요" },
      { game: "common", type: "IMPROVE", desc: "🎨 빈 공개방은 한 줄로 줄이고, 인원 필터를 한 덩어리로 묶고, 섹션 제목에 색 띠를 둘러 허브가 한눈에 들어와요" },
      { game: "common", type: "FIX", desc: "🌐 로비를 오래 켜 두면 실시간 연결이 끊긴 채 새 공개방이 안 보이던 경우, 스스로 다시 연결해 목록을 되살려요" },
      { game: "common", type: "FIX", desc: "🤖 봇을 일부 채운 방에 친구가 들어오면 봇이 빈자리로 비켜 앉아 바로 시작돼요 · 공개방 카드에 봇 수(🤖)도 보여요" },
      { game: "common", type: "FIX", desc: "👥 친구 둘이 초대 링크로 동시에 들어오면 한 명이 '연결 끊김' 투표에 걸리던 문제 — 자리가 겹치지 않을 때만 시작해요" },
      { game: "dalmuti", type: "FIX", desc: "🃏 작은 폰의 3D 화면에서 손패가 많으면 오른쪽 끝 카드가 잘리던 문제 — 이제 옆으로 밀어서 고를 수 있어요" },
      { game: "lantern-keepers", type: "FIX", desc: "📱 작은 폰 화면에서 이동 계획 줄의 안내 문구가 화면 밖으로 밀리던 문제를 고쳤어요" },
      { game: "fog-manor", type: "FIX", desc: "📱 작은 폰 화면에서 수사 노트·내 카드·기록 탭이 잘리던 문제를 고쳤어요" },
      { game: "pieces-of-language", type: "FIX", desc: "📱 작은 폰 화면에서 상대 이름표와 룰북 버튼이 잘리던 문제를 고쳤어요" },
    ],
  },
  {
    version: "v1.214.1",
    releaseDate: "2026-11-29",
    title: "🛠️ 3D 테이블 1인칭 화면 멈춤 수정",
    changes: [
      { game: "common", type: "FIX", desc: "🎥 3D 테이블 게임에서 1인칭 화면이 켜지면 페이지가 \"This page couldn't load\"로 멈추던 문제를 고쳤어요" },
      { game: "mal-dalli-ja", type: "FIX", desc: "🐎 말 이동 애니메이션이 가끔 중간에 멈추던 문제와 작은 폰 화면에서 상대 이름표·룰북 버튼이 잘리던 문제를 고쳤어요" },
    ],
  },
  {
    version: "v1.214.0",
    releaseDate: "2026-11-27",
    title: "🥊 새 게임 범퍼 아레나 · 🎭 인생 상황극",
    changes: [
      { game: "bumper-arena", type: "FEAT", desc: "🥊 새 게임 — 구름 위 육각 섬에서 범퍼 튜브를 타고 서로 밀어 떨어뜨리는 2~6인 실시간 3D 난투 · 혼자 연습·AI 봇 Lv.1~10" },
      { game: "bumper-arena", type: "FEAT", desc: "💨 대시·⤴ 점프 착지 충격파·🛡 버티기, 맞을수록 🔥 열기가 올라 더 멀리 · 바깥부터 무너지는 섬과 서든데스" },
      { game: "bumper-arena", type: "FEAT", desc: "🍄⚡🛡️💥 아이템 4종 · 👻 떨어지면 유령 입김으로 방해 · 꼴찌 방패 · 방장이 나가도 다른 사람이 판을 이어받아요" },
      { game: "life-skit", type: "FEAT", desc: "🎭 새 게임 — 배역 하나를 골라 7장면짜리 인생을 동시에 사는 1~8인 콩트 게임 · 혼자 연습·AI 봇 Lv.1~10" },
      { game: "life-skit", type: "FEAT", desc: "⚡ 지름길의 대가와 굳은 성격이 뒤 장면 선택지를 바꾸고 🦋 나비효과로 돌아와요 · 👏 박수와 배역별 엔딩" },
      { game: "avalon", type: "IMPROVE", desc: "🖼️ 내 역할 공개 화면과 게임 끝 명단에 7개 역할의 유화 초상화가 나와요" },
    ],
  },
  {
    version: "v1.213.0",
    releaseDate: "2026-11-25",
    title: "⛄ 눈싸움 요새전 — 잘 보이는 상태판·진짜 앞구르기·렉 해결",
    changes: [
      { game: "snowball-fort", type: "IMPROVE", desc: "❤️ 내 체력·눈덩이와 양 팀 눈사람 체력이 게임 화면 안에 크게 보이고, 날아가는 눈덩이에 팀 색 테두리와 꼬리가 생겼어요" },
      { game: "snowball-fort", type: "FEAT", desc: "🤸 구르기가 몸을 웅크려 한 바퀴 도는 진짜 앞구르기 동작이 됐어요" },
      { game: "snowball-fort", type: "FIX", desc: "⚡ 누가 얼 때 멈추던 렉과 여럿이 할 때 끊김을 고쳤어요 (8인전 초당 화면 수 약 2배)" },
      { game: "common", type: "IMPROVE", desc: "💇 3D 캐릭터의 머리카락을 더 가볍게 그려 여러 3D 게임이 부드러워져요" },
    ],
  },
  {
    version: "v1.212.0",
    releaseDate: "2026-11-25",
    title: "🧑 실사풍 캐릭터 6명을 프로필에서 고를 수 있어요",
    changes: [
      { game: "common", type: "FEAT", desc: "🧑 프로필 → 캐릭터 선택에 실사풍 6명 추가 — 재훈·민석·태준·서연·나오미·클레어, 3D 게임에서 이 모습으로 보여요" },
      { game: "common", type: "FEAT", desc: "😀 실사풍도 눈 깜빡임·말하는 입·웃음·놀람·슬픔 표정이 움직이고 저마다 목소리가 있어요 (색·메이크업은 못 바꿔요)" },
      { game: "common", type: "FIX", desc: "🗣️ 다혜·예슬·린·시우·강민에게도 자기 목소리가 생겼어요" },
    ],
  },
  {
    version: "v1.211.0",
    releaseDate: "2026-11-25",
    title: "🖍️ 그림 전화기 봇이 밑그림을 색칠하고 이유를 말해요",
    changes: [
      { game: "doodle-phone", type: "FEAT", desc: "🖍️ 보완 모드 봇(Lv.4부터)이 검은 펜 밑그림의 닫힌 부분을 크레용으로 색칠하고 컬러로 덧그려요 — 선이 조금 벌어져 있어도 밖으로 안 번져요" },
      { game: "doodle-phone", type: "FEAT", desc: "🤖 결과 화면에 봇의 한 줄 해설 — \"하늘에 떠 있어서 색칠하고 새·구름을 그렸어요\"" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🎨 봇이 더 많이 그려요(1~2개 → 2~3개, 모자·반짝이도) · 같은 해를 또 그리거나 땅선 아래에 그리지 않아요" },
      { game: "doodle-phone", type: "FIX", desc: "👀 손그림을 엉뚱하게 확신하던 문제 수정 — 연을 꽃, 차를 돼지로 여기지 않고 생김새를 보고 반응해요" },
    ],
  },
  {
    version: "v1.210.0",
    releaseDate: "2026-11-24",
    title: "✏️ 그림 전화기 봇이 손그림에도 자연스럽게 덧그려요",
    changes: [
      { game: "doodle-phone", type: "IMPROVE", desc: "✏️ 봇이 못 알아본 손그림도 위치·모양·색을 보고 덧그려요 — 하늘에 뜬 그림엔 구름·새와 땅, 길쭉하면 꽃·공, 넓적하면 나무·해" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🖊️ 검은 펜 스케치엔 같은 펜(같은 색·굵기, 색칠 없이)으로 덧그려 그림체가 어울려요 · 집·나무가 허공에 뜨지 않아요" },
      { game: "doodle-phone", type: "FIX", desc: "🎩 확실히 알아본 동물·사람에게만 모자를 씌워요 · 반짝이가 그림 안(얼굴 한가운데 등)에 찍히지 않아요" },
    ],
  },
  {
    version: "v1.209.0",
    releaseDate: "2026-11-24",
    title: "🖍️ 그림 전화기 봇이 그림을 보고 덧그려요",
    changes: [
      { game: "doodle-phone", type: "IMPROVE", desc: "🖍️ 보완(덧그리기) 봇이 앞 그림을 알아보고 어울리는 걸 빈자리에 그려요 — 고양이 옆엔 물고기·공, 집 옆엔 나무·꽃, 로켓 주위엔 별·달" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🎩 머리에 모자 씌우기, 땅·바다·별·눈 배경, ✨ 반짝이까지 — 레벨이 높을수록 더 많이, 남의 그림 위엔 절대 덧칠 안 해요" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🌊 문장 그림도 장면을 살려요 — \"바다에서…\"면 물결, \"우주…\"면 별, 겨울엔 눈, 비 오면 빗방울 (Lv.4부터, 흐린 배경)" },
    ],
  },
  {
    version: "v1.208.0",
    releaseDate: "2026-11-24",
    title: "🌐 공개방이 목록에서 사라지던 문제 수정",
    changes: [
      { game: "common", type: "FIX", desc: "🌐 방장이 잠깐 다른 앱(카톡으로 초대 링크 보내기 등)이나 다른 탭으로 가도 공개방이 목록에서 바로 사라지지 않아요 — 45초까지 유지" },
      { game: "common", type: "FIX", desc: "📡 백그라운드 탭에서도 실시간 연결이 끊기지 않게, 돌아오면 끊긴 공개방 연결을 다시 이어요 (모든 온라인 게임 공통)" },
    ],
  },
  {
    version: "v1.207.0",
    releaseDate: "2026-11-24",
    title: "✏️ 낙서 결투 살구색(살색) 잉크",
    changes: [
      { game: "ink-duel", type: "FEAT", desc: "✋ 13번째 잉크 살구색(살색) 추가 — 맞은 적을 폭발 반대쪽으로 밀쳐내요(두 번째 색이면 절반) · 사람·손 그림도 이제 살색으로" },
    ],
  },
  {
    version: "v1.206.0",
    releaseDate: "2026-11-24",
    title: "⛄ 눈싸움 요새전 몰입 시점 · 눈 뭉치기 안내",
    changes: [
      { game: "snowball-fort", type: "IMPROVE", desc: "🎥 싸우는 동안 카메라가 내 캐릭터 어깨 뒤로 낮게 따라가요 — 캐릭터가 크게, 상대 요새가 정면에 보여요(준비·결과 때는 전체 전경)" },
      { game: "snowball-fort", type: "IMPROVE", desc: "🔍 더 선명하게 — 고해상도 화면에서 최대 2배 해상도, 저사양 모드도 계단 현상 줄이기 · PC 경기장 화면을 조금 더 크게" },
      { game: "snowball-fort", type: "FEAT", desc: "⛄ 눈더미 파란 고리 가까이 가면 \"E 꾹 눌러 눈덩이 모으기\" 안내가 뜨고, 누르는 동안 모이는 막대가 차요(휴대폰은 ⛄ 버튼 안내)" },
    ],
  },
  {
    version: "v1.205.0",
    releaseDate: "2026-11-24",
    title: "🚪 이상한 복도 — 내 캐릭터 3인칭 시점",
    changes: [
      { game: "strange-corridor", type: "FEAT", desc: "👤 내 프로필 캐릭터(VRM)가 복도를 걷고 뛰어요 — 기본 시점이 캐릭터 어깨 너머 3인칭으로 바뀌었어요" },
      { game: "strange-corridor", type: "IMPROVE", desc: "👁️ 왼쪽 위 버튼으로 1인칭 ↔ 3인칭 전환(기기에 기억) · 벽·천장에 닿으면 카메라가 앞으로 당겨져요" },
    ],
  },
  {
    version: "v1.204.0",
    releaseDate: "2026-11-24",
    title: "🐶 멍냥 방어선 재난 예보 · CLEAR 연출",
    changes: [
      { game: "pet-guard", type: "FEAT", desc: "🚨 재난 예보 — 무엇이·어디서·언제·얼마나 오는지 한눈에, 판 위에 물줄기·빗줄기·벌 날아오는 길이 움직이며 보여요" },
      { game: "pet-guard", type: "FEAT", desc: "⏩ 스킵 투표(절반 이상) · 모두 결과를 보면 다음 라운드가 자동으로 시작돼요" },
      { game: "pet-guard", type: "IMPROVE", desc: "🛡️ CLEAR! / 💥 FAIL 큰 연출, 🏆 VICTORY 화면, 하늘·지형·물 그림과 화면 전체를 새로 다듬었어요" },
    ],
  },
  {
    version: "v1.203.0",
    releaseDate: "2026-11-24",
    title: "🧬 만지면 내 꺼! 증강",
    changes: [
      { game: "finders-keepers", type: "FEAT", desc: "🧬 증강 — 시작 전 · 1/3 · 2/3 지점에 판이 잠깐 멈추고 3장 중 1장 고르기 (실버·골드·프리즘 30종, 다시 뽑기 1번, 방 옵션 기본 켬)" },
      { game: "finders-keepers", type: "FEAT", desc: "🎒 큰 가방·🐂 들이받기·🥷 소매치기 돌진·🌀 진공 청소기·🔒 자물쇠 바구니·🐷 저금통 등 — 고른 증강은 점수판 아이콘으로 모두에게 공개" },
      { game: "finders-keepers", type: "IMPROVE", desc: "⚖️ 3,000판 셀프플레이로 카드별 세기를 맞췄어요 (가진 사람 점수가 평균의 0.96~1.07배)" },
    ],
  },
  {
    version: "v1.202.0",
    releaseDate: "2026-11-23",
    title: "✏️ 낙서 결투 넓은 맵 · 그림 인식 개선 · 그림 사전",
    changes: [
      { game: "ink-duel", type: "IMPROVE", desc: "🗺️ 경기장이 1.25배 넓어졌어요(20:9) · PC에선 화면도 더 크게 보여요" },
      { game: "ink-duel", type: "IMPROVE", desc: "🎯 그린 모양대로 나오게 — 손으로 그린 세모·네모·흩뿌린 점·물결이 엉뚱한 무기로 읽히던 문제 개선(네모 11%→94%, 세모 33%→96%)" },
      { game: "ink-duel", type: "FEAT", desc: "📖 그림 사전 — 무엇을 그리면 어떤 무기가 나오는지 예시 그림·그리는 법·효과, 지금 그린 무기 강조, 색 → 효과 탭" },
    ],
  },
  {
    version: "v1.201.0",
    releaseDate: "2026-11-23",
    title: "🕯️ 백 개의 괴담 코치 · 연출 · 렉 줄이기",
    changes: [
      { game: "hundred-tales", type: "FEAT", desc: "🧭 코치 — 고를 때마다 좋은 판단/욕심/불운/이른 멈춤을 채점하고, 끝나면 나의 판단 리포트와 고칠 습관 한 줄을 보여줘요" },
      { game: "hundred-tales", type: "FEAT", desc: "🧭 추천 배지·⚠ 위험 % 맥박 버튼, 1위와 점수 차·남은 바퀴 한 줄, 첫 차례 3줄 안내" },
      { game: "hundred-tales", type: "FEAT", desc: "✨ 모든 행동에 연출 — 귀신 등장·연기, 씌임 붉은 섬광·흔들림, 부적 방패, 새 초 빛, 거울 빛, 다섯 귀신 금빛, 저주 암전, +N/−N 숫자" },
      { game: "hundred-tales", type: "IMPROVE", desc: "🔊 효과음 추가(버튼·사슬 오르골·위험 심장박동·시간 초과·채점·1위·시작) · 징·초침 소리가 거의 안 들리던 것 고침" },
      { game: "hundred-tales", type: "IMPROVE", desc: "⚡ 렉 줄이기 — 시계가 돌 때 3D 방을 다시 그리지 않고, 화면 갱신을 1초에 1번으로 줄였어요" },
    ],
  },
  {
    version: "v1.200.0",
    releaseDate: "2026-11-23",
    title: "🏁 변신 숨바꼭질 꼼꼬미 알림 · 렉 줄이기",
    changes: [
      { game: "morph-hide", type: "FEAT", desc: "🏁 꼼꼬미 — 누가 전봇대를 찍고 들어오면 모든 사람 화면 가운데에 \"꼼꼬미!\" 큰 알림과 이름이 떠요" },
      { game: "morph-hide", type: "IMPROVE", desc: "⚡ 렉 줄이기 — 화면 선명도 상한 조정(PC 1.5배·폰 1.25배), 겹친 안티에일리어싱 제거, HUD 흐림 효과 제거, 시계가 돌 때 3D 장면을 다시 그리지 않아요" },
    ],
  },
  {
    version: "v1.199.0",
    releaseDate: "2026-11-23",
    title: "🥋 새 게임 묘수 도장",
    changes: [
      { game: "myosu-dojo", type: "FEAT", desc: "🥋 새 게임 — 체스·당구·알까기·컬링·도미노 엔진 그대로, 정답이 하나뿐인 한 수를 찾는 1인용 묘수풀이 모음 35문제" },
      { game: "myosu-dojo", type: "FEAT", desc: "♟️ 1~3수 메이트(흑은 가장 오래 버티는 수로 응수) · 🎱 포켓볼·캐롬 한 큐 · 🥏 알까기 한 번 튕기기 · 🥌 컬링 마지막 스톤" },
      { game: "myosu-dojo", type: "FEAT", desc: "🁢 도미노 설계 — 최소 조각으로 종 모두 울리기 · 모든 정답을 솔버가 증명 · ⭐ 3단계 조건 · 💡 힌트 · 🔑 정답 보기" },
    ],
  },
  {
    version: "v1.198.0",
    releaseDate: "2026-11-23",
    title: "🔥 새 게임 작심삼일",
    changes: [
      { game: "three-day-resolve", type: "FEAT", desc: "🔥 새 게임 — 결심을 세우고 유혹 주머니에서 토큰을 뽑으며 일주일을 버티는 2~6인 동시 진행 운 걸기 · AI 봇 Lv.1~10" },
      { game: "three-day-resolve", type: "FEAT", desc: "🙂😤🔥 강도 × 🤫💬📢 선언 · ✊ 버티기 · 🤝 타협 · 🍰 치팅데이 · 3일차 고비는 2개 · 무너질 확률이 늘 화면에" },
      { game: "three-day-resolve", type: "FEAT", desc: "😞 자책과 📘 교훈 · 👏 응원 · 🍿 구경 · 시즌 이벤트 7종 · 🎵 BGM “Morning Routine” · 기록·업적 7종" },
    ],
  },
  {
    version: "v1.197.0",
    releaseDate: "2026-11-23",
    title: "🐶 새 게임 멍냥 방어선",
    changes: [
      { game: "pet-guard", type: "FEAT", desc: "🐶 새 게임 — 기물을 놓아 쏟아지는 재난에서 펫을 지키는 2~4인 동시 진행 배치 전략 · AI 봇 Lv.1~10" },
      { game: "pet-guard", type: "FEAT", desc: "🌊 재난 17가지 — 물·용암·산성비·모래·눈사태·독가스·산불·뇌우·유성우·벌떼·말벌·박쥐·쥐떼가 물리대로 움직여요" },
      { game: "pet-guard", type: "FEAT", desc: "🎴 옆 사람에게 몰래 보내는 변수 6종 · 🔍 시험 가동 3번 · 🎵 BGM “Rescue Patrol”과 효과음 · 기록·업적 7종" },
    ],
  },
  {
    version: "v1.196.0",
    releaseDate: "2026-11-22",
    title: "🗳️ 새 게임 모두의 선택",
    changes: [
      { game: "everyone-choice", type: "FEAT", desc: "🗳️ 새 게임 — 내 취향 말고 이 방 사람들이 고를 쪽을 맞히는 4~12인 눈치 파티 게임 · 질문 105개 · AI 봇 Lv.1~10" },
      { game: "everyone-choice", type: "FEAT", desc: "🪙 확신 칩 1~3개(+1/+2/+3, 지면 0/−1/−3) · 고른 답은 펼치기 전까지 암호로 잠겨 아무도 몰라요" },
      { game: "everyone-choice", type: "FEAT", desc: "🔄 반전(소수파 승리)·🐺 외톨이(혼자 고르면 대박)·✨ 마지막 두 배 라운드 · 대세 감별사/마이웨이 칭호 · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.195.0",
    releaseDate: "2026-11-22",
    title: "🧙 새 게임 마법 상점",
    changes: [
      { game: "magic-shop", type: "FEAT", desc: "🧙 새 게임 — 재료 카드를 사서 덱을 키우고 🔥💧🌿✨ 원소로 손님 의뢰를 채우는 2~4인 덱빌딩 · AI 봇 Lv.1~10" },
      { game: "magic-shop", type: "FEAT", desc: "🛒 진열대 5장 + 계산대 3종 · 카드 23종(🧹 폐기·🪞 거울·🐈‍⬛ 거미줄·🪧 간판) · 📜 손님 26명, 4라운드 기다리면 떠나요" },
      { game: "magic-shop", type: "FEAT", desc: "🧪 남은 원소를 다음 턴으로 보관 · 뒷자리 첫 턴 보정 · 🎵 BGM “Moonlit Apothecary”와 효과음 · 기록·업적 7종" },
    ],
  },
  {
    version: "v1.194.0",
    releaseDate: "2026-11-22",
    title: "⚡ 새 게임 번개 짝꿍",
    changes: [
      { game: "lightning-pair", type: "FEAT", desc: "⚡ 새 게임 — 어떤 두 카드든 같은 그림이 딱 하나! 먼저 찾아 누르는 2~8인 실시간 짝 찾기 · AI 봇 Lv.1~10" },
      { game: "lightning-pair", type: "FEAT", desc: "⚡ 쟁탈전(가운데 카드 모으기, ⚡ 번개 카드 2점) · 🎯 떨이전(내 카드 먼저 다 버리기) · 틀리면 ❄️ 얼음" },
      { game: "lightning-pair", type: "FEAT", desc: "반응 시간은 내 기기에서 재고 방장이 0.4초 모아서 판정 · 💡 9초 힌트 · 기록·업적 6종" },
    ],
  },
  {
    version: "v1.193.0",
    releaseDate: "2026-11-22",
    title: "🗡️ 새 게임 정오의 발도",
    changes: [
      { game: "noon-draw", type: "FEAT", desc: "🗡️ 새 게임 — ❗가 뜨는 순간 먼저 뽑는 사람이 이기는 2~8인 반응속도 결투 · 실시간 3D · AI 봇 Lv.1~10" },
      { game: "noon-draw", type: "FEAT", desc: "🐦 새·🍂 낙엽·⚡ 천둥·🥁 북소리 가짜 신호에 먼저 뽑으면 부정 출발 · 반응 시간은 내 기기에서 재서 핑 차이 없음" },
      { game: "noon-draw", type: "FEAT", desc: "⚔️ 토너먼트(2선승·결승 3선승, 탈락하면 🔮 예측) · 🌪️ 난투(부정 출발·꼴찌가 ❤️ 잃기) · 기록·업적 7종" },
    ],
  },
  {
    version: "v1.192.0",
    releaseDate: "2026-11-22",
    title: "🎯 새 게임 한 발의 묘수",
    changes: [
      { game: "one-shot", type: "FEAT", desc: "🎯 새 게임 — 정답이 있는 1인용 타이밍 사격 퍼즐 · 시간을 멈추고 되감아 읽은 뒤 그 순간에 쏘기 · 5장 20스테이지" },
      { game: "one-shot", type: "FEAT", desc: "🪞 철판 도탄·🛡️ 회전 방패·🙅 인질·🪢 밧줄과 샹들리에·🛢️ 화약통 연쇄 — 총알은 날아가는 시간이 있고 표적을 뚫어요" },
      { game: "one-shot", type: "FEAT", desc: "🧩 연습(사격 예약)·🔥 실전(실시간) · ⭐ 3개 평가 + 숨은 💎 묘수 · 💡 힌트 3단계 · 실패하면 몇 초·몇 도 어긋났는지 알려줘요" },
    ],
  },
  {
    version: "v1.191.0",
    releaseDate: "2026-11-22",
    title: "🧱 새 게임 무너지는 탑 오르기",
    changes: [
      { game: "crumble-climb", type: "FEAT", desc: "🧱 새 게임 — 아래부터 무너지는 나선 탑을 먼저 오르는 2~6인 실시간 3D 레이스 · 혼자 연습·AI 봇 Lv.1~10 · 라운드마다 새 탑" },
      { game: "crumble-climb", type: "FEAT", desc: "🟫 금 간 발판·🟩 트램펄린·🟦 움직이는 발판 · 👊 밀치기 · 🏁 첫 등정 뒤 붕괴 가속 · 🪶 깃털·⚡ 번개 신발·🛡 방패" },
      { game: "crumble-climb", type: "FEAT", desc: "🧱 뒤처지거나 휩쓸린 사람은 방해 카드(🪨 낙석·🧊 얼음판·💨 돌풍·🧱 흔들기)로 선두를 노려요 · 방장 승계" },
    ],
  },
  {
    version: "v1.190.0",
    releaseDate: "2026-11-22",
    title: "✈️ 새 게임 구름 편대",
    changes: [
      { game: "cloud-squadron", type: "FEAT", desc: "✈️ 새 게임 — 조종사 6명 중 하나를 골라 1~4명이 함께 보스를 잡는 세로 스크롤 협동 슈팅 · 혼자 하기·AI 동료 Lv.1~10" },
      { game: "cloud-squadron", type: "FEAT", desc: "⚡ 조종사마다 다른 기체·사격·스킬·궁극기 · 스침으로 게이지 충전 · 2초 안에 같이 쓰면 ✨ 합동 궁극기" },
      { game: "cloud-squadron", type: "FEAT", desc: "🗺️ 구름 바다·폭풍 협곡·하늘 요새 3스테이지와 보스 3종 · 🪂 쓰러진 동료 구하기 · 방장이 나가도 판이 이어져요" },
    ],
  },
  {
    version: "v1.189.1",
    releaseDate: "2026-11-22",
    title: "⚙ 보드게임허브 필터 한 줄 정리 + 카드 표시 2개로",
    changes: [
      { game: "common", type: "IMPROVE", desc: "⚙ 폰·태블릿 필터 4줄을 한 줄로 — [⚙ 필터] 버튼을 누르면 인원·장르·3D/2D·신규만을 고르는 창이 아래에서 올라와요 · 켠 필터는 ✕ 칩으로 표시" },
      { game: "common", type: "IMPROVE", desc: "🏷️ 게임 카드 위 표시는 최대 2개만(열린 방 > NEW > 추천 > 데스게임 > 장르) — 게임 화면이 더 잘 보여요" },
    ],
  },
  {
    version: "v1.189.0",
    releaseDate: "2026-11-22",
    title: "🗂️ 보드게임허브 섹션 정리 + 큰 글씨 + 검색창 위로",
    changes: [
      { game: "common", type: "FEAT", desc: "🗂️ 보드게임허브를 🔥 인기·데스게임·장르별 섹션으로 나눴어요 — 섹션마다 두 줄만 보이고 \"모두 보기\"로 펼쳐요" },
      { game: "common", type: "IMPROVE", desc: "🔤 카드 글씨가 커지고 진해졌어요(장르·인원·시간·플레이 수) · 태블릿은 한 줄에 3~4장으로 시원하게" },
      { game: "common", type: "IMPROVE", desc: "🔍 검색창을 맨 아래에서 맨 위로 · / 키로 바로 검색 · 검색·필터 초기화 버튼" },
    ],
  },
  {
    version: "v1.188.0",
    releaseDate: "2026-11-22",
    title: "👻 새 게임 빙의의 밤",
    changes: [
      { game: "possession-night", type: "FEAT", desc: "👻 새 게임 — 한 명은 보이지 않는 원귀, 2~5명은 퇴마사가 되는 3~6인 1인칭 3D 비대칭 공포 · 혼자 하기(퇴마사·원귀 골라서)·봇 Lv.1~10" },
      { game: "possession-night", type: "FEAT", desc: "🪆 고택 곳곳의 저주받은 물건을 마당 화로에 태우고 🔥 퇴마 의식 · 💓 공포가 차면 혼자 남은 사람이 빙의당해요 · 🔮 영기·💧 성수·🏮 등잔" },
      { game: "possession-night", type: "FEAT", desc: "🗣️ 속삭임·💥 덜컹·🕯️ 소등·👁️ 현신·👻 빙의 — 원귀의 위치는 원귀 기기만 알아요(판정을 원귀 기기가 돌림) · 판정 승계" },
    ],
  },
  {
    version: "v1.187.0",
    releaseDate: "2026-11-22",
    title: "🧍 새 게임 마네킹 백화점",
    changes: [
      { game: "mannequin-mall", type: "FEAT", desc: "🧍 새 게임 — 폐점한 백화점에서 손전등 하나로 빠져나가는 1~4인 1인칭 3D 협동 공포 · 혼자 하기·AI 동료 Lv.1~10 · 난이도 4단계" },
      { game: "mannequin-mall", type: "FEAT", desc: "👁 살아 있는 마네킹은 누군가 보는 동안 꼼짝 못 해요 — 돌아보면 자세가 바뀌어 있다 · 🔦 오래 노려보면 와르르 쓰러뜨리기" },
      { game: "mannequin-mall", type: "FEAT", desc: "⚡ 셔터 퓨즈를 배전반에 꽂아 탈출 · ⚡ 정전 · 📸 플래시·🎀 포장 끈으로 정체 밝히기 · ✚ 굳은 동료 풀어 주기 · 방장 승계" },
    ],
  },
  {
    version: "v1.186.0",
    releaseDate: "2026-11-22",
    title: "📦 새 게임 택배 대란",
    changes: [
      { game: "parcel-panic", type: "FEAT", desc: "📦 새 게임 — 컨베이어에서 쏟아지는 상자를 라벨이 맞는 트럭에 싣는 1~6인 실시간 3D 협동 · ★ 별 3개 도전 · 혼자 연습·AI 봇 Lv.1~10" },
      { game: "parcel-panic", type: "FEAT", desc: "🥚 깨지는·🧊 녹는·🛋️ 둘이 드는·⚡ 특급·❓ 라벨 없는 상자 · 🎯 던지고 받기, 트럭에 던져 넣으면 슛 보너스 · 🚚 가득 채우면 +15" },
      { game: "parcel-panic", type: "FEAT", desc: "🎭 역할 4종(배달왕·장사·투수·검수원) · 🚨 돌발 사건 6종(정전·트럭 바꾸기·지게차…) · ⚔️ 실적 경쟁 모드 · 방장이 나가도 판이 이어져요" },
    ],
  },
  {
    version: "v1.185.0",
    releaseDate: "2026-11-22",
    title: "🚪 이상한 복도 자유 이동",
    changes: [
      { game: "strange-corridor", type: "FEAT", desc: "🕹️ 복도를 직접 걸어요 — 휴대폰은 왼쪽 아래 조이스틱, PC는 WASD/방향키(Shift 빨리 걷기) · 드래그로 사방 둘러보기, 복도마다 입구에서 출발" },
      { game: "strange-corridor", type: "IMPROVE", desc: "🛋️ 자판기·화분·벤치·사람 그림자에는 몸이 부딪혀요 — 끝 벽 바로 앞까지 다가가 가까이서 살펴볼 수 있어요" },
    ],
  },
  {
    version: "v1.184.0",
    releaseDate: "2026-11-22",
    title: "🥁 박자 난장판 타격 이펙트·키 설정",
    changes: [
      { game: "beat-mayhem", type: "FEAT", desc: "💥 칠 때마다 이펙트 — 친 줄에서 판정 색 빛기둥이 솟고 불꽃·고리가 튀어요, 25콤보마다 금색 물결 · ⚙️에서 화려하게/가볍게/끄기" },
      { game: "beat-mayhem", type: "FEAT", desc: "⌨️ 키 설정 — ⚙️에서 줄 1~4와 장난 쏘기 키를 원하는 키로 바꿀 수 있어요 (겹치면 서로 바뀜, 이 기기에 저장)" },
    ],
  },
  {
    version: "v1.183.0",
    releaseDate: "2026-11-21",
    title: "🏎️ 새 게임 장난감 방 레이스",
    changes: [
      { game: "toy-room-race", type: "FEAT", desc: "🏎️ 새 게임 — 방바닥 놀이 매트 도로를 장난감 차로 달리는 2~8인 실시간 3D 레이싱 · 자동 가속이라 핸들만! · 혼자 연습·AI 봇 Lv.1~10" },
      { game: "toy-room-race", type: "FEAT", desc: "🛋️ 거실 서킷·🛁 비누 슬라이드·🧸 8자 책 다리(🚂 기차) · 🌀 드리프트 ⚡ 부스트·🚀 출발 부스트·💨 바람막이·📚 점프" },
      { game: "toy-room-race", type: "FEAT", desc: "🎁 아이템 6종 · 🧸 꼴찌의 장난감 상자(선두 앞 블록 벽) · 🏆 그랑프리 · 🧑‍🦽 주행 보조 · 방장이 나가도 판이 이어져요" },
    ],
  },
  {
    version: "v1.182.0",
    releaseDate: "2026-11-21",
    title: "🖐️ 새 게임 만지면 내 꺼!",
    changes: [
      { game: "finders-keepers", type: "FEAT", desc: "🖐️ 새 게임 — 만진 물건은 내 뒤에 줄줄이, 남의 줄을 만지면 거기서부터 내 꺼! 장난감 백화점의 2~8인 실시간 3D 줍기·뺏기 · AI 봇 Lv.1~10" },
      { game: "finders-keepers", type: "FEAT", desc: "🧺 바구니에 넣어야 점수 · ✂️ 줄 끊기·💨 돌진 · 🌈 세트 보너스 · 📢 점장 방송(타임세일·물건 비·물청소) · 🎖 공개 보너스 목표" },
      { game: "finders-keepers", type: "FEAT", desc: "🔥 마지막 30초 마감 세일(트로피·바구니 털기) · 🐣 꼴찌 보호 · 🤝 팀전(줄 넘겨주기) · 💣 폭탄 세일 · 방장이 나가도 판이 이어져요" },
    ],
  },
  {
    version: "v1.181.2",
    releaseDate: "2026-11-21",
    title: "🚶 3D 캐릭터 걸음걸이를 실제 사람 모션캡처로",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🚶 왕관 도둑·도시 추격전·눈싸움 요새·살얼음 파티·로프 등반·시간 루프 도둑단 캐릭터가 실제 사람 모션캡처로 걷고 뛰어요(도둑단은 살금살금)" },
    ],
  },
  {
    version: "v1.181.1",
    releaseDate: "2026-11-19",
    title: "⚖️ AI 봇 밸런스 점검 — 8개 게임",
    changes: [
      { game: "cctv-alibi", type: "IMPROVE", desc: "📹 기본 AI 범인이 조작 구간을 짧게 잡고 의심받으면 맞증언해요 — 봇끼리 검거율 82~84% → 66~70%" },
      { game: "fog-manor", type: "IMPROVE", desc: "🕯️ AI가 다 풀어도 바로 고발하지 않고 한 번 더 확인해요(Lv.10만 즉시) — 레벨마다 실력 차이가 생겼어요" },
      { game: "lantern-keepers", type: "IMPROVE", desc: "🏮 AI 동료 실력이 Lv.1~10에 걸쳐 고르게 올라가요 — 괴물 퇴치·반딧불 병 거리가 레벨별로 달라요" },
      { game: "thin-ice-party", type: "IMPROVE", desc: "🧊 최후의 2인이 되면 AI가 약한 얼음 위 상대를 노려요 · 2인 호수 한 고리 넓게 — 2인 KO 0.18 → 0.33회/라운드" },
      { game: "tagger-among-us", type: "IMPROVE", desc: "👹 탈 기운·봉인 시간을 조금 줄이고 AI 술래에 덮치기 반응 시간 추가 — 사람 도망자가 AI 술래에 덜 일방적으로 져요" },
      { game: "avalon", type: "FIX", desc: "⚔️ AI가 다섯 번째 제안은 꼭 찬성하고, 자기 자신을 의심하지 않아요 — 봇끼리 판의 절반이 5연속 거부로 끝나던 문제" },
      { game: "coup", type: "FIX", desc: "🃏 고수 AI가 거의 모든 주장에 이의를 걸어 카드를 잃던 문제 · 막힌 갈취를 끝없이 반복하던 문제 고침" },
      { game: "mafia", type: "FIX", desc: "🕵️ AI 시민이 지목 수와 남은 인원을 보고 처형에 찬성해요 — 봇끼리 처형이 거의 안 나던 문제(4~6인 시민 6~23% → 34~43%)" },
    ],
  },
  {
    version: "v1.181.0",
    releaseDate: "2026-11-19",
    title: "👑 새 게임 왕관 도둑",
    changes: [
      { game: "crown-thief", type: "FEAT", desc: "👑 새 게임 — 왕관을 쓴 시간만큼 점수, 왕을 만지면 내가 왕! 구름 위 왕궁 안뜰의 2~8인 실시간 3D 뺏기 액션 · 혼자 연습 · AI 봇 Lv.1~10" },
      { game: "crown-thief", type: "FEAT", desc: "💨 돌진·📣 왕의 호령 · 🛡 새 왕 무적·✋ 복수 금지·🪨 무거운 왕관 · ✨ 마지막 20초 황금 왕관 2배 · 🏛 기둥·🌳 덤불·🌀 점프대" },
      { game: "crown-thief", type: "FEAT", desc: "⚔️ 팀전(해 팀 vs 달 팀) · 💀 저주의 왕관(만져서 떠넘기기) · 🍌 바나나·🧲 자석·🎭 가짜 왕관 · 방장이 나가도 판이 이어져요" },
    ],
  },
  {
    version: "v1.180.0",
    releaseDate: "2026-11-19",
    title: "🧊 허브 3D·2D 필터",
    changes: [
      { game: "common", type: "FEAT", desc: "🧊 3D / 🖼️ 2D 필터 — 보드게임허브에서 3D로 열리는 게임과 평면 2D 게임을 골라 볼 수 있어요" },
    ],
  },
  {
    version: "v1.179.0",
    releaseDate: "2026-11-17",
    title: "👹 새 게임 술래는 우리 중에",
    changes: [
      { game: "tagger-among-us", type: "FEAT", desc: "👹 새 게임 — 한밤의 폐교, 아이들 틈에 술래 한 명이 섞여 있는 3~5인 1인칭 3D 비대칭 술래잡기 · 혼자 연습 · AI 봇 Lv.1~10" },
      { game: "tagger-among-us", type: "FEAT", desc: "🧧 도망자는 장승을 봉인해 교문을 열고 탈출 · ❄ 붙잡히면 얼음, 친구가 땡! · 🧂 소금을 뿌리면 술래가 멈추고 변장도 벗겨져요" },
      { game: "tagger-among-us", type: "FEAT", desc: "🎭 술래는 봉인하는 척 섞여 있다가 탈을 쓰고 덮쳐요 — 벽 너머 발소리가 파문으로 보이고, 탈 기운이 다하면 벗겨져요" },
    ],
  },
  {
    version: "v1.178.0",
    releaseDate: "2026-11-17",
    title: "📹 새 게임 CCTV 알리바이",
    changes: [
      { game: "cctv-alibi", type: "FEAT", desc: "📹 새 게임 — 모두의 밤 동선이 CCTV에 찍히고 범인 한 명의 영상만 일부가 가짜인 3~6인 숨은 범인 추리 · 3D 저택 · AI 봇 Lv.1~10" },
      { game: "cctv-alibi", type: "FEAT", desc: "🌙 몰래 동선 짜기 → 📼 영상 돌려 보기 → 🔎 센서 대조(그 시각 그 방의 실제 인원) · 🗣️ 증언 → 🗳️ 비밀 투표" },
      { game: "cctv-alibi", type: "FEAT", desc: "🦹 범인은 금고실 구간을 가짜 장면으로 바꾸고 거짓 증언으로 맞받아요 · 범인·실제 동선·표는 서버가 숨겨요 · 사건 1~3번" },
    ],
  },
  {
    version: "v1.177.0",
    releaseDate: "2026-11-16",
    title: "🎁 틀린 그림 찾기 보너스 라운드",
    changes: [
      { game: "spot-difference", type: "FEAT", desc: "🎁 보너스 라운드 — 스테이지 사이사이에 끼는 특별 판, 점수 2배 · 판마다 제한 시간 +30초 · 방 만들 때 없음/1/2/4판" },
      { game: "spot-difference", type: "FEAT", desc: "🪞 대칭 거울(좌우가 뒤집힌 그림) · 🧠 기억력(원본 5초 보고 가림) · 🌫️ 흐려지는 그림(점점 뿌예져요)" },
      { game: "spot-difference", type: "FEAT", desc: "🔍 같은 그림 찾기 — 4장 중 원본과 똑같은 1장을 먼저 고르면 3점 · 틀리면 4초 잠기고 그 카드는 모두에게 ❌" },
      { game: "spot-difference", type: "IMPROVE", desc: "✨ 그림 화질 업 — 테마별 조명, 네온·촛불·모닥불 빛 번짐, 더 선명한 색과 윤곽, 가장자리 비네트" },
      { game: "spot-difference", type: "FIX", desc: "📸 내 사진 모드 — 세로·정사각 사진에서 클릭 판정이 어긋나던 문제 수정(사진을 4:3으로 잘라 써요)" },
      { game: "spot-difference", type: "IMPROVE", desc: "내 오답 위치 ❌ · 그림별 진행 점(●●○○○) · 찾은 곳은 팀 색 동그라미 · 색맹도 보이게 빨강↔초록 차이 4곳 모양 추가" },
    ],
  },
  {
    version: "v1.176.0",
    releaseDate: "2026-11-15",
    title: "🎱 새 게임 당구 파티 · 🁢 새 게임 도미노 연쇄 · ⛄ 새 게임 눈싸움 요새전",
    changes: [
      { game: "billiards-party", type: "FEAT", desc: "🎱 새 게임 — 2~4명이 같은 3D 당구대에서 돌아가며 치는 턴제 당구 · 모두가 같은 물리로 결과를 다시 계산 · AI 봇 Lv.1~10" },
      { game: "billiards-party", type: "FEAT", desc: "🕳️ 럭키 포켓(낮은 번호부터, ★9 3점, 옮겨 다니는 ×2 포켓) · 🎯 캐롬 파티(빨간 공 둘, 쓰리쿠션 ⭐+2)" },
      { game: "billiards-party", type: "FEAT", desc: "🌀 밀어치기·끌어치기·좌우 회전 당점 · 반칙 뒤 🖐 프리볼 · 📐 유령 공 가이드 · 조준 시점/위에서 보기" },
      { game: "domino-chain", type: "FEAT", desc: "🁢 새 게임 — 각자 색 도미노를 세운 뒤 모두 동시에 밀어 와르르! 2~4인 3D 연쇄 퍼즐 대결 · AI 봇 Lv.1~10" },
      { game: "domino-chain", type: "FEAT", desc: "🦝 남의 사슬에 먼저 닿으면 그 뒤가 전부 내 것 · 곧게 빠르고 대각선은 느린 타이밍 싸움 · 🔔 종 1~3점" },
      { game: "domino-chain", type: "FEAT", desc: "🔀 갈림길 · 🧱 벽 · 💣 폭탄(−2 대신 주변 다 쓰러뜨림) · 🔮 '지금 쓰러지면' 미리보기 · 라운드마다 새 지도" },
      { game: "snowball-fort", type: "FEAT", desc: "⛄ 새 게임 — 🍓 딸기팀 vs 🥤 소다팀 2~8인 실시간 3D 눈싸움 · 상대 ☃️ 눈사람 대장을 먼저 무너뜨려요" },
      { game: "snowball-fort", type: "FEAT", desc: "🎯 힘 조절 포물선(세게 던지면 벽을 넘겨요) · ⛄ 눈 뭉치기 · 🧱 눈벽 · 💨 구르기 · 3번 맞으면 꽁꽁" },
      { game: "snowball-fort", type: "FEAT", desc: "🍫 핫초코 · 🧊 왕눈덩이 · ❄️ 마지막 40초 눈보라 · 적은 팀 보정 · 혼자 연습 · 방장이 나가도 판이 이어져요" },
    ],
  },
  {
    version: "v1.175.0",
    releaseDate: "2026-11-15",
    title: "🧗 새 게임 한 줄 등반대 · 🥁 새 게임 박자 난장판",
    changes: [
      { game: "rope-climbers", type: "FEAT", desc: "🧗 새 게임 — 옆 사람과 밧줄 한 줄로 묶여 암벽을 오르는 2~4인 실시간 3D 협동 등반 · 혼자 연습·AI 봇 Lv.1~10" },
      { game: "rope-climbers", type: "FEAT", desc: "🪢 떨어지면 줄이 받아 주고 당겨서 끌어올리기 · 💪 체력과 바위 턱 · 🪨 낙석 · 💨 돌풍 · 부서지는 바위 · ⛑ 팀 추락" },
      { game: "rope-climbers", type: "FEAT", desc: "🌲 뒷산·🏔️ 빙벽·🌋 화산 3곳 · ⛺ 캠프 체크포인트 · ⭐ 3단계 등급 · 방장이 나가도 판이 이어져요" },
      { game: "beat-mayhem", type: "FEAT", desc: "🥁 새 게임 — 모두가 같은 곡을 동시에 치는 1~8인 3D 리듬 대결 · 곡은 판마다 새로 만들어져요 · AI 봇 Lv.1~10" },
      { game: "beat-mayhem", type: "FEAT", desc: "⚡ 게이지를 모아 바로 위 등수에게 장난 — 🌫️ 안개·🔀 뒤집기·🐜 콩알·🌀 흔들흔들·⚡ 급가속 · 🛡 남겨 두면 자동 방어" },
      { game: "beat-mayhem", type: "FEAT", desc: "🎧 판정은 내 기기에서 — 인터넷이 느려도 박자가 안 밀려요 · 판정 보정 · 노트 빠르기 · 소리 없이도 플레이" },
    ],
  },
  {
    version: "v1.174.0",
    releaseDate: "2026-11-14",
    title: "🤫 새 게임 숨죽인 밤",
    changes: [
      { game: "hush-night", type: "FEAT", desc: "🤫 새 게임 — 불 꺼진 집에서 열쇠를 주워 지하실 문까지 가져가는 2~4인 3D 동시 선택 눈치 싸움 · AI 봇 Lv.1~10" },
      { game: "hush-night", type: "FEAT", desc: "👹 눈먼 괴물은 가장 큰 소리로 다가와요 — 숨죽이기·걷기·달리기, 🪨 돌을 던져 남에게 보내기 · 잡히면 열쇠를 떨어뜨려요" },
      { game: "hush-night", type: "FEAT", desc: "🔒 고른 행동은 펼치기 전까지 아무도 몰라요 · 😡 막판엔 괴물이 빨라져요 · 🔰 소리 도우미 · BGM과 모든 행동 효과음" },
    ],
  },
  {
    version: "v1.173.0",
    releaseDate: "2026-11-14",
    title: "🔦 새 게임 숨죽인 병동",
    changes: [
      { game: "hushed-ward", type: "FEAT", desc: "🔦 새 게임 — 문 닫은 병동에서 손전등 하나로 빠져나가는 1~4인 1인칭 3D 협동 공포 · 혼자 하기·AI 동료 Lv.1~10 · 난이도 4단계" },
      { game: "hushed-ward", type: "FEAT", desc: "👂 눈먼 귀신 '청귀'는 소리만 들어요 — 앉아 걷기·숨 참기·벽에 붙기·🍾 약병 던져 따돌리기 · 💓 공포가 오르면 심장 소리가 들켜요" },
      { game: "hushed-ward", type: "FEAT", desc: "🧧 봉인 부적을 찾아 제단에 붙이면 현관이 열려요 · 🔔 종이 세 번 울리면 멈추기 · ✚ 쓰러진 동료 일으키기 · 방장이 나가도 판이 이어져요" },
    ],
  },
  {
    version: "v1.172.0",
    releaseDate: "2026-11-14",
    title: "🚪 새 게임 이상한 복도",
    changes: [
      { game: "strange-corridor", type: "FEAT", desc: "🚪 새 게임 — 같은 밤 복도를 여러 번 걸으며 달라진 곳을 찾는 1~8인 3D 동시 레이스 · 혼자 하기·AI 봇 Lv.1~10" },
      { game: "strange-corridor", type: "FEAT", desc: "👀 처음 복도를 외우고, 사라짐·색·크기·문 번호·그림·손자국·그림자까지 · 어려움은 옮겨짐·기울어짐 · 2D 원근 보기" },
      { game: "strange-corridor", type: "FEAT", desc: "⚡ 속도·🔥 연속 보너스 · 🫣 공포 연출 조절 · 형광등 BGM과 모든 행동 효과음" },
    ],
  },
  {
    version: "v1.171.0",
    releaseDate: "2026-11-14",
    title: "🕯️ 새 게임 백 개의 괴담",
    changes: [
      { game: "hundred-tales", type: "FEAT", desc: "🕯️ 새 게임 — 촛불 100개를 켜 놓고 돌아가며 괴담을 들려주는 2~6인 3D 눈치 게임 · 촛불이 꺼질수록 방이 어두워져요 · AI 봇 Lv.1~10" },
      { game: "hundred-tales", type: "FEAT", desc: "😱 같은 귀신을 두 번 부르면 씌어서 이야기가 날아가요 · 🧂 소금 부적 · 🕯️ 새 초 · 🪞 거울 · 👻 다섯 귀신 보너스" },
      { game: "hundred-tales", type: "FEAT", desc: "💀 마지막 촛불을 끈 사람은 백 번째 이야기의 저주 · 자장가 BGM과 모든 행동 효과음 · 🔰 씌일 확률 도우미" },
    ],
  },
  {
    version: "v1.170.0",
    releaseDate: "2026-11-14",
    title: "🦎 변신 숨바꼭질 — 끊김 없이 부드러운 움직임",
    changes: [
      { game: "morph-hide", type: "FIX", desc: "🏃 다른 사람·행인·분신이 멈칫하거나 순간이동하듯 튀던 현상 수정 — 스냅샷 여러 장을 방장 시계에 맞춰 이어 그려요 (모의 측정: 달리는 사람의 멈칫 16%→0.1%, 튐 9%→0.1% 프레임)" },
      { game: "morph-hide", type: "FIX", desc: "📡 방장이 보내는 화면 정보 간격이 100·150ms로 들쭉날쭉하던 것을 일정하게 · 위치 보고와 스냅샷 주기가 어긋나 생기던 끊김을 속도로 보정" },
      { game: "morph-hide", type: "IMPROVE", desc: "🦶 멈춘 뒤에도 발이 미끄러지던 것 수정 — 걷기·멈춤 몸짓을 보이는 위치와 같은 시점으로 맞추고, 멈추는 순간 바로 알려요" },
    ],
  },
  {
    version: "v1.169.2",
    releaseDate: "2026-11-14",
    title: "🔊 살얼음 파티 — 모든 동작 효과음 · 3단계 BGM",
    changes: [
      { game: "thin-ice-party", type: "IMPROVE", desc: "🔊 얼음 위 발소리·삐걱임, 밀쳐짐·해빙 3·2·1·내려찍기 준비·아이템 사라짐·투표·최후의 2인까지 효과음 · 🎵 BGM이 경보·서든데스에 따라 3단계로" },
    ],
  },
  {
    version: "v1.169.1",
    releaseDate: "2026-11-14",
    title: "🦎 변신 숨바꼭질 — 더 선명하고 자연스러운 화면",
    changes: [
      { game: "morph-hide", type: "IMPROVE", desc: "🔍 더 선명하게 — PC는 기기 화소 그대로(최대 2배), 폰도 1.5배 + 계단 현상 없애기(안티에일리어싱) · 프레임이 떨어지면 자동으로 낮춰요" },
      { game: "morph-hide", type: "IMPROVE", desc: "🌿 바닥 질감 2배 해상도 — 풀잎·자갈·아스팔트 잔금·나뭇결·보도블록 줄눈, 비스듬히 봐도 흐려지지 않고 노을빛에 결이 살아나요" },
      { game: "morph-hide", type: "IMPROVE", desc: "🌅 노을 하늘 색 띠 없이 부드럽게 · PC는 물건과 바닥이 맞닿는 곳에 은은한 그늘(AO)" },
    ],
  },
  {
    version: "v1.169.0",
    releaseDate: "2026-11-14",
    title: "🧊 새 게임 살얼음 파티",
    changes: [
      { game: "thin-ice-party", type: "FEAT", desc: "🧊 새 게임 — 오래 서 있으면 금이 가는 호수 얼음판에서 끝까지 버티는 2~6인 실시간 3D 서바이벌 · 혼자 연습·AI 봇 Lv.1~10" },
      { game: "thin-ice-party", type: "FEAT", desc: "⤴ 점프로 구멍 건너기 · 💥 내려찍기로 얼음 깨며 밀쳐내기 · ☀️ 3초 예고 해빙 경보 · ⚠️ 60초 서든데스" },
      { game: "thin-ice-party", type: "FEAT", desc: "👻 빠지면 유령이 되어 다음에 녹일 구역 투표 · ❄️🥾🐟 아이템 · 꼴찌 아이젠 · 방장이 나가도 판이 이어져요" },
    ],
  },
  {
    version: "v1.168.0",
    releaseDate: "2026-11-14",
    title: "👮 변신 숨바꼭질 — 진짜 순경 같은 점검원",
    changes: [
      { game: "morph-hide", type: "IMPROVE", desc: "👮 점검원(과 '술래인 척' 변신)이 실제 지구대 순경 차림으로 — 형광 반사 조끼(등판 POLICE·가슴 경찰), 흉장·명찰·견장, 어깨 무전기, 권총집·경찰봉 근무벨트, 광 나는 구두" },
      { game: "morph-hide", type: "IMPROVE", desc: "🔦 팔꿈치가 굽는 자연스러운 몸짓 — 무전할 땐 어깨 무전기를 잡고, 손전등엔 희미한 빛줄기" },
    ],
  },
  {
    version: "v1.167.0",
    releaseDate: "2026-11-14",
    title: "🎬 룰 영상, 유튜브처럼 배속·고화질",
    changes: [
      { game: "common", type: "IMPROVE", desc: "⏩ 룰 영상 배속 — ⚙ 설정에서 0.25~2배 + 슬라이더로 0.05 단위 조절, 화면 길게 누르면 그동안만 2배속, Shift+>/< 단축키 · 고른 배속 기억" },
      { game: "common", type: "IMPROVE", desc: "🎞️ 룰 영상 고화질 연출 — 장면 사이 부드러운 전환, 챕터가 바뀔 땐 원형 와이프, 느린 카메라 무빙, 은은한 빛 입자 · 잔잔한 배경음악(내레이션 땐 작아져요) · 저사양 폰은 '가볍게' 화질로" },
    ],
  },
  {
    version: "v1.166.0",
    releaseDate: "2026-11-13",
    title: "🎬 유튜브처럼 보는 룰 설명 영상",
    changes: [
      { game: "common", type: "FEAT", desc: "🎬 방 만들기 화면에 '영상' 탭 — 자막·내레이션·챕터·배속·전체화면이 있는 룰 설명 영상, 30초 룰북이 있는 모든 게임" },
      { game: "common", type: "IMPROVE", desc: "🎙️ 영상 내레이션 — 첫 방문자도 소리가 나게(사이트 음소거와 분리), 더 자연스러운 음성 우선·문장 끊어 읽기·자막 박자 재조정 · 아이폰 전체화면" },
      { game: "dalmuti", type: "FEAT", desc: "🎬 애니메이션 룰 영상 — 실제 카드로 보는 계급·세금·혁명·카드 내기 예시" },
      { game: "coyote", type: "FEAT", desc: "🎬 애니메이션 룰 영상 — 이마 카드·선언·코요테 판정·특수 카드 계산 순서 예시" },
      { game: "perudo", type: "FEAT", desc: "🎬 애니메이션 룰 영상 — 컵·와일드 1·선언·페루도!/맞아! 차등 페널티 예시" },
      { game: "no-thanks", type: "FEAT", desc: "🎬 애니메이션 룰 영상 — 거절·인수·연속 숫자 보너스·점수 계산 예시" },
    ],
  },
  {
    version: "v1.165.0",
    releaseDate: "2026-11-13",
    title: "🧍 더 많은 게임에 내 3D 캐릭터",
    changes: [
      { game: "fog-manor", type: "IMPROVE", desc: "🕯️ 용의자 6명도 VRM 인물로 — 집사 중절모·주치의 흰 가운·화가 베레모처럼 직업이 보이는 옷차림 + 발밑 색 고리로 탐정과 구분" },
      { game: "time-loop-heist", type: "IMPROVE", desc: "🦹 도둑이 내 캐릭터로 — 좌석 색 비니와 자루, 보석은 두 손으로 번쩍 · 지난 루프의 유령도 같은 캐릭터가 반투명하게 빛나요" },
      { game: "city-chase", type: "IMPROVE", desc: "🚓 도둑은 도둑 플레이어의, 도보 경찰은 조종하는 플레이어의 캐릭터로 — 비니·눈가리개, 경찰모·형광 조끼 · 체포 땐 수갑 찬 손을 모아요" },
      { game: "bowling-mayhem", type: "IMPROVE", desc: "🔍 '가볍게' 모드에서도 휴대폰 화면 해상도를 1.5배까지 올려 캐릭터가 또렷하게 — 버벅이면 자동으로 낮춰요" },
      { game: "mini-golf", type: "IMPROVE", desc: "🔍 '가볍게' 모드에서도 휴대폰 화면 해상도를 1.5배까지 올려 캐릭터가 또렷하게 — 버벅이면 자동으로 낮춰요" },
    ],
  },
  {
    version: "v1.164.0",
    releaseDate: "2026-11-09",
    title: "🏝️ 새 게임 섬 개척자",
    changes: [
      { game: "island-pioneers", type: "FEAT", desc: "🏝️ 새 게임 — 숲·초원·산·바다 지형 타일을 이어 붙여 섬을 넓히는 2~5인 타일 놓기 · 🛶 항구 3장 중 골라 놓기 · AI 봇 Lv.1~10" },
      { game: "island-pioneers", type: "FEAT", desc: "🚩 개척자로 지역 차지 → 완성하면 점수·🪵🐑💎🐟 자원 · 육지로 둘러싼 🏝️ 석호 · 📜 개척 의뢰 3장 · 자원 4종 세트 +3" },
      { game: "island-pioneers", type: "FEAT", desc: "🧊 나무·산·양이 자라는 3D 섬 + 놓기 전 점수 미리보기 · 🎵 BGM “Trade Winds”와 고르기·돌리기·놓기·깃발·완성·의뢰·떠내려감 효과음" },
    ],
  },
  {
    version: "v1.163.0",
    releaseDate: "2026-11-09",
    title: "🕯️ 새 게임 안개 저택 살인사건",
    changes: [
      { game: "fog-manor", type: "FEAT", desc: "🕯️ 새 게임 — 새벽 6시 배가 오기 전에 범인·흉기·장소를 먼저 밝히는 2~6인 경쟁 추리 · 3D/2D 저택 · AI 봇 Lv.1~10" },
      { game: "fog-manor", type: "FEAT", desc: "🗣️ 대질 심문(몇 장인지는 모두가 듣고 한 장은 몰래) · 🔍 특징·알리바이 단서 수색 · 🔔 괘종 새 단서 · 🕳️ 비밀 통로" },
      { game: "fog-manor", type: "FEAT", desc: "⚖️ 고발이 틀리면 누명 · 🌅 새벽 비밀 추리 · 📒 자동 수사 노트 · 정답·손패는 서버가 숨김 · 느와르 BGM과 모든 행동 효과음" },
    ],
  },
  {
    version: "v1.162.0",
    releaseDate: "2026-11-09",
    title: "🚢 새 게임 화물선 쌓기",
    changes: [
      { game: "cargo-stack", type: "FEAT", desc: "🚢 새 게임 — 한 척의 화물선에 번갈아 컨테이너를 싣는 1~6인 턴제 균형 쌓기 · 무게×층 점수 · 3D/2D 보기 · AI 봇 Lv.1~10" },
      { game: "cargo-stack", type: "FEAT", desc: "⚖️ 높이 쌓을수록 줄어드는 기울기 한계 — 넘으면 바다로 와르르, 끝내 전복 · ⚓ 밸러스트 · 🔰 결과 미리보기" },
      { game: "cargo-stack", type: "FEAT", desc: "⚙️ 철강·🥚 유리·💎 귀중품 화물과 ☀️🌊⛈️ 날씨 예보 출항 판정 · 뱃노래 BGM과 모든 행동 효과음" },
    ],
  },
  {
    version: "v1.161.0",
    releaseDate: "2026-11-08",
    title: "👥 3D 캐릭터 3명 추가 · 메이크업 다양화 · 더 사람 같은 움직임",
    changes: [
      { game: "common", type: "FEAT", desc: "👥 3D 캐릭터 3명 추가 (남자 2·여자 1) — 단발 보브·기본 숏컷(머리·옷 색 자유), 갈색 머리 빨간 후드 · 새 프리셋 5명" },
      { game: "common", type: "FEAT", desc: "💄 메이크업 — 섀도 바르는 법 4종, 고양이·강아지 아이라인, 블러셔 위치 3종, 립 질감 3종, 하이라이터, 하트·별 스티커·콧등 밴드, 색 추가" },
      { game: "common", type: "IMPROVE", desc: "👀 더 사람 같은 움직임 — 눈이 먼저 움직이고 고개가 따라와요, 불규칙한 깜빡임, 숨쉬기, 말할 때 음절마다 입 모양이 바뀌어요" },
    ],
  },
  {
    version: "v1.159.0",
    releaseDate: "2026-11-08",
    title: "💀 죽은척 대작전 — 사망 연출 + 소생",
    changes: [
      { game: "play-dead", type: "FEAT", desc: "☠ 진짜로 죽으면 내 화면에만 붉은 섬광·흔들림·심전도 '삐—' + 살아날 방법 안내, 죽은 동안 전장이 흑백으로" },
      { game: "play-dead", type: "FEAT", desc: "💓 소생 — 쓰러진 채 🩹 붕대(탄약 2발) 또는 🎁 구급상자 낙하(5·11·17R): 시체면 50% 부활, 산 사람은 목숨 +1. 결과는 나만 알아요" },
      { game: "play-dead", type: "FEAT", desc: "🩸 쓰러진 몸은 앉은 채 축 처짐·옆으로 뻗음·웅크림 + 핏자국, 명중하면 피가 튀어요 (진짜 시체와 똑같이 보임)" },
    ],
  },
  {
    version: "v1.158.0",
    releaseDate: "2026-11-08",
    title: "⛳ 새 게임 미니골프 파티",
    changes: [
      { game: "mini-golf", type: "FEAT", desc: "⛳ 새 게임 — 하늘에 뜬 섬 9홀 3D 미니골프 1~6인, 한 타씩 번갈아 · 3/6/9홀 · AI 봇 Lv.1~10" },
      { game: "mini-golf", type: "FEAT", desc: "🏹 새총처럼 끌었다 놓거나 ◀▶·세기 막대로 정밀 조준, 내 캐릭터가 퍼터를 휘둘러요 — 난간·비탈·모래·얼음·범퍼·낭떠러지" },
      { game: "mini-golf", type: "FEAT", desc: "🎲 홀마다 꼴찌가 다음 홀에 🌀풍차·🛹점프대·🧲자석을 골라 역전 · 💥 남의 공을 섬 밖으로 밀어낼 수도" },
    ],
  },
  {
    version: "v1.157.0",
    releaseDate: "2026-11-08",
    title: "🏮 새 게임 등불 지기",
    changes: [
      { game: "lantern-keepers", type: "FEAT", desc: "🏮 새 게임 — 2~5인 협력 3D 숲 탐험. 다리·함정·괴물은 같은 색 등불 빛 아래서만 보여요 (남의 시야는 서버가 숨김)" },
      { game: "lantern-keepers", type: "FEAT", desc: "📍 핑 2개·💬 한마디 1개로만 신호, 계획한 길은 동료에게 공개 · 내 색 함정은 해제, 내 색 괴물은 옆에서 퇴치 · 🔆 밝히기" },
      { game: "lantern-keepers", type: "FEAT", desc: "🌲🌳🌑 숲 3종 자동 생성 · 색마다 문양 ▲●◆★✚ · 3D/2D 지도 · 🔍 확인 표시 · AI 봇 Lv.1~10 · Night Forest BGM" },
    ],
  },
  {
    version: "v1.156.2",
    releaseDate: "2026-11-08",
    title: "⏳ 시간 루프 도둑단 — 사운드 + 새 도둑",
    changes: [
      { game: "time-loop-heist", type: "FEAT", desc: "🎷 배경음악 Midnight Caper — 녹화 땐 잔잔한 느와르 재즈, 재생 땐 첩보 선율이 더해져요 · 시계 째깍 소리" },
      { game: "time-loop-heist", type: "FEAT", desc: "👣 움직일 때마다 발걸음 · 💎 줍기·🔧 레버·⚡ EMP·🚪 문·⚠️ 역설·🚨 체포·🚐 입금·되감기까지 모든 행동에 효과음" },
      { game: "time-loop-heist", type: "IMPROVE", desc: "🕵️ 도둑이 비니·가면·줄무늬 옷의 날렵한 캣버글러로 — 걷는 동작, 보석은 머리 위로, 유령은 홀로그램처럼" },
    ],
  },
  {
    version: "v1.156.1",
    releaseDate: "2026-11-08",
    title: "⏳ 시간 루프 도둑단 — 휴대폰 3D 확대",
    changes: [
      { game: "time-loop-heist", type: "IMPROVE", desc: "🔍 휴대폰에선 녹화할 때 카메라가 내 도둑을 따라가며 확대돼요 — 🗺️ 전체 보기로 언제든 전환" },
      { game: "time-loop-heist", type: "IMPROVE", desc: "🗺️ 3D 화면 높이를 지도 모양에 맞춰 빈 공간 없이 꽉 차게, 더 위에서 내려다보는 각도로" },
    ],
  },
  {
    version: "v1.156.0",
    releaseDate: "2026-11-08",
    title: "🎳 새 게임 볼링 난장판",
    changes: [
      { game: "bowling-mayhem", type: "FEAT", desc: "🎳 새 게임 — 3D 볼링장 1~6인, 진짜 텐핀 점수(스트라이크·스페어·마지막 프레임 3구) · 3/5/10프레임 · AI 봇 Lv.1~10" },
      { game: "bowling-mayhem", type: "FEAT", desc: "📍 위치·🎯 화살표 조준·🌀 훅 회전 + 꾹 눌렀다 떼는 세기 막대, 내 캐릭터가 어프로치해서 릴리스 — 핀은 물리로 와장창" },
      { game: "bowling-mayhem", type: "FEAT", desc: "🎲 프레임마다 얼음·범퍼·거인 핀·깃털 핀·옆바람 레인, 🎒 상대 레인에 🚧고깔·🛢️기름·🌬️선풍기 — 꼴찌는 아이템 더" },
    ],
  },
  {
    version: "v1.155.0",
    releaseDate: "2026-11-08",
    title: "⏳ 새 게임 시간 루프 도둑단",
    changes: [
      { game: "time-loop-heist", type: "FEAT", desc: "⏳ 새 게임 — 1~4인 협력 금고 털이. 루프마다 동시에 녹화하면 지난 루프의 나는 유령이 되어 똑같이 움직여요" },
      { game: "time-loop-heist", type: "FEAT", desc: "🟨 발판·🔧 레버·⚡ EMP·🤖 경비 로봇, ⚠️ 시간 역설 — 작전 4개, 루프 수·동전으로 별 3개" },
      { game: "time-loop-heist", type: "FEAT", desc: "🧊 3D 박물관(2D 격자 전환) · 👁 미리보기 슬라이더 · ↶ 되돌리기 · 🤖 AI 봇 Lv.1~10 · 혼자서도 가능" },
    ],
  },
  {
    version: "v1.154.4",
    releaseDate: "2026-11-08",
    title: "🦎 변신 숨바꼭질 — 꼼꼬미 외침도 캐릭터 목소리",
    changes: [
      { game: "morph-hide", type: "IMPROVE", desc: "🗣️ \"찾는다!\"·\"들켰다!\"·\"꼼꼬미!\" 외침도 그 사람 캐릭터 목소리와 말투로 — 성격마다 다른 대사" },
      { game: "morph-hide", type: "IMPROVE", desc: "👯 분신과 딱 겹쳐 서 있으면 술래가 칠 때 주인이 잡혀요 — 분신을 세웠으면 자리를 옮기세요" },
    ],
  },
  {
    version: "v1.154.3",
    releaseDate: "2026-11-08",
    title: "🦎 변신 숨바꼭질 — 숨은 모습 진열대 · 캐릭터 목소리 감정표현 · 분신 제자리",
    changes: [
      { game: "morph-hide", type: "IMPROVE", desc: "🎭 라운드·게임이 끝나면 숨는 사람이 무엇으로 어떤 자세였는지 작은 3D 진열대로 보여 줘요" },
      { game: "morph-hide", type: "IMPROVE", desc: "🗣️ 감정표현이 내 캐릭터 목소리·말투로 — 성격마다 다른 대사 여러 개, 억양도 사람처럼" },
      { game: "morph-hide", type: "IMPROVE", desc: "👯 분신이 옆이 아니라 내가 서 있는 그 자리에 생겨요 — 세우고 걸어 나가면 그 자리에 남아요" },
    ],
  },
  {
    version: "v1.154.2",
    releaseDate: "2026-11-08",
    title: "🦎 변신 숨바꼭질 — 증강 고를 때 전체 화면 잠시 해제 · PC 큰 화면",
    changes: [
      { game: "morph-hide", type: "IMPROVE", desc: "🃏 숨는 사람 증강 카드가 뜨면 전체 화면이 잠시 풀리고, 고르고 나면 원래 전체 화면으로 돌아와요" },
      { game: "morph-hide", type: "IMPROVE", desc: "🖥️ PC 넓은 창에선 게임 화면이 창 크기만큼 커져요(최대 1800px) — 🗗 버튼·⚙️ 설정에서 기본 크기로 바꿀 수 있어요" },
    ],
  },
  {
    version: "v1.154.1",
    releaseDate: "2026-11-08",
    title: "🧹 준비중 게임 카드 정리",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🧹 만들 계획만 있던 '준비중' 게임 11종을 허브에서 정리했어요 — 지금 바로 할 수 있는 게임만 보여요" },
    ],
  },
  {
    version: "v1.154.0",
    releaseDate: "2026-11-08",
    title: "🔊 증강 전용 효과음 — 5개 게임",
    changes: [
      { game: "play-dead", type: "IMPROVE", desc: "🔊 증강 효과음 — 보급 무전 뒤 등급별 나팔, 상자 걸쇠(고름), 카드 섞기, 다 고르면 공개 나팔 · 부비트랩·카운터 저격·파편 소리" },
      { game: "crab-survival", type: "IMPROVE", desc: "🔊 증강 효과음 — 소라고둥 호출 뒤 등급만큼 길어지는 마림바, 집게 딸깍(고름), 모래 셔플(다시 뽑기)" },
      { game: "era-march", type: "IMPROVE", desc: "🔊 증강 효과음 — 팀파니와 등급별 전쟁 나팔(프리즘은 징까지), 인장 찍기(고름), 두루마리 섞기(다시 뽑기)" },
      { game: "merge-defense", type: "IMPROVE", desc: "🔊 증강 효과음 — 하프 글리산도와 등급별 차임(프리즘은 합창), 마법 종(고름), 카드 섞기(다시 뽑기)" },
      { game: "morph-hide", type: "IMPROVE", desc: "🔊 증강 카드가 뜰 때 등급별 반짝임, 다시 뽑기 소리 추가" },
    ],
  },
  {
    version: "v1.153.0",
    releaseDate: "2026-11-08",
    title: "🧬 죽은척 대작전 증강 23종",
    changes: [
      { game: "play-dead", type: "FEAT", desc: "🧬 증강 — 1·4·7라운드 전에 같은 등급 카드 3장 중 1장(실버·골드·프리즘 23종) · 🎲 다시 뽑기 1번 · 방 옵션으로 끌 수 있어요" },
      { game: "play-dead", type: "FEAT", desc: "🪤 부비트랩·🎭 명배우는 진짜 시체에서도 똑같이 작동, 🩺 청진기는 쓰러진 사람 1명의 진짜 생사를 몰래 알려 줘요" },
      { game: "play-dead", type: "IMPROVE", desc: "📊 고른 증강은 다 고른 뒤 참가자 표에 공개 — 방탄·위장복 효과까지 ‘살아 있을 확률’에 그대로 반영돼요" },
    ],
  },
  {
    version: "v1.152.0",
    releaseDate: "2026-11-08",
    title: "🔗 온라인 판 어긋남 자동 복구 · 장고 게임 잠수 기준 완화 · 새 BGM 2곡",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🔗 턴제 온라인 46종 — 방장 화면과 내 화면의 판이 어긋나면(동시에 누른 응답 등) 몇 초 안에 방장 판으로 자동으로 맞춰져요" },
      { game: "common", type: "FIX", desc: "🔁 판을 다시 맞출 때 방장만 답해요 — 여러 명이 동시에 자기 판을 보내 사람마다 다른 판이 되던 문제" },
      { game: "common", type: "IMPROVE", desc: "⏳ 스플렌더 듀얼·센추리·반지의 제왕 결투·하나미코지·로스트 시티·아발론 등 오래 생각하는 게임은 무응답 투표가 45초 → 2분 뒤에 떠요" },
      { game: "play-dead", type: "FEAT", desc: "🪖 BGM “No Man's Land” + 판정 연출에 맞춘 효과음(구호·발사·연사·수류탄·엄폐 튕김·털썩) · 🔥 총공세부터 북소리 추가" },
      { game: "star-rummy", type: "FEAT", desc: "🌌 BGM “Constellation Table” + 타일 내기·판 재배열·첫 등록·뽑기·손패 비우기 효과음 · 누군가 3장 이하면 템포 업" },
      { game: "hungry-shark", type: "IMPROVE", desc: "🧬 증강 전용 효과음 — 카드가 뜰 때 등급별 음파 소리, 고를 때 차임, 다시 뽑기 소리" },
    ],
  },
  {
    version: "v1.151.0",
    releaseDate: "2026-11-07",
    title: "🧬 배고픈 상어 잠수 증강 32종",
    changes: [
      { game: "hungry-shark", type: "FEAT", desc: "🧬 잠수 증강 — 생존 0:45·2:00·4:00·6:30·9:30에 바다가 멈추고 카드 3장 중 1장, 실버·골드·프리즘 32종 · 🔄 다시 뽑기 1회" },
      { game: "hungry-shark", type: "FEAT", desc: "🔥 불사조 부활·⛓️ 먹이사슬 역행(한 티어 위 먹이)·💛 황금 심장·🏔️ 거대화 등 — 이번 잠수만 유지, 잠수 중 진화해도 이어져요" },
      { game: "hungry-shark", type: "IMPROVE", desc: "📋 HUD에 보유 증강·다음 증강까지 남은 초, 일시정지·결과 화면에 증강 목록 · 봇 64판씩 측정해 튀던 카드 하향" },
    ],
  },
  {
    version: "v1.150.1",
    releaseDate: "2026-11-07",
    title: "✨ 랜덤 합성 디펜스 증강 체감 수치 · 비교 창",
    changes: [
      { game: "merge-defense", type: "IMPROVE", desc: "📈 증강 카드마다 지금 내 보드 기준 효과 — “내 보드 화력 +12%”, “웨이브마다 약 +32골드”, “탈락 기준 55 → 63마리”" },
      { game: "merge-defense", type: "FEAT", desc: "✨ 증강 비교 창(위 ✨ 버튼·증강 칩 누르기) — 모두의 증강 이름·설명·합계 효과, 다음 증강 웨이브와 등급 확률" },
    ],
  },
  {
    version: "v1.150.0",
    releaseDate: "2026-11-07",
    title: "✨ 꽃게 서바이벌 증강 38종",
    changes: [
      { game: "crab-survival", type: "FEAT", desc: "✨ 증강 — Lv3·6·9·11에 처음 오르면 섬이 멈추고 카드 3장 중 1장, 실버·골드·프리즘 38종 · 🎲 새로고침 1회" },
      { game: "crab-survival", type: "FEAT", desc: "🔥 프리즘 특수 증강 — 불사조 껍질·천둥 집게·지진 집게·초신성·무기고(필드 무기 3개)·만능 열쇠·왕의 위엄·역전의 용사…" },
      { game: "crab-survival", type: "IMPROVE", desc: "🃏 고른 증강은 쓰러져도 판 끝까지 유지 · 화면 왼쪽 아래와 결과 화면·타임라인에 표시 · AI 게들도 증강을 골라요" },
    ],
  },
  {
    version: "v1.149.0",
    releaseDate: "2026-11-07",
    title: "✨ 랜덤 합성 디펜스 증강",
    changes: [
      { game: "merge-defense", type: "FEAT", desc: "✨ 증강 — 3·10·18웨이브 시작 때 카드 3장 중 1장, 실버·골드·프리즘 31종(속사·관통탄·외골수·영웅 강림·미다스의 손…)" },
      { game: "merge-defense", type: "FEAT", desc: "⚖️ 라운드마다 모두 같은 등급 · 🔄 새로고침 1회 · 게임은 안 멈추고 15초 뒤 첫 장 자동 선택 · ▾ 접기로 보드 확인" },
      { game: "merge-defense", type: "IMPROVE", desc: "👀 내 증강은 몬스터 칸 아래, 상대 증강은 미니맵 아래·결과표에 아이콘으로 · 📖 룰북에 31종 전체 목록" },
      { game: "merge-defense", type: "IMPROVE", desc: "🤖 봇끼리 2,400판으로 카드마다 승률 42~58% · 강해진 만큼 8웨이브부터 몬스터 체력 최대 +30%라 게임 길이는 그대로" },
    ],
  },
  {
    version: "v1.148.0",
    releaseDate: "2026-11-07",
    title: "🦎 변신 숨바꼭질 숨는 쪽 증강 · Tab 라운드 현황",
    changes: [
      { game: "morph-hide", type: "FIX", desc: "🖱️ 마우스 시점 고정 상태로 넘어가면 증강 카드가 안 눌리던 것 — 카드 화면에선 자동으로 풀고, 숫자 키 1·2·3으로도 골라요" },
      { game: "morph-hide", type: "FEAT", desc: "🫣 숨는 사람 증강 12종 — 변신 고른 뒤 1장(갑옷·향수·재변신·술래 추적기·위험 감지·고양이 발걸음…), 고르기 15 → 20초" },
      { game: "morph-hide", type: "IMPROVE", desc: "🃏 사냥 중 왼쪽 위에 내 증강 · 언제 발동하는지 · 남은 시간/횟수가 계속 보여요" },
      { game: "morph-hide", type: "IMPROVE", desc: "📋 Tab(🏆)에 이번 라운드 현황 — 숨는 쪽은 생존자·변신·술래별 잡은 수, 술래는 내가 잡은 사람만 · 내 증강 설명" },
    ],
  },
  {
    version: "v1.147.0",
    releaseDate: "2026-11-07",
    title: "🧬 시대의 진격 증강 51종 · 증강 비교 창",
    changes: [
      { game: "era-march", type: "FEAT", desc: "🧬 증강 28 → 51종 — 병과 특화(창술·명사수·박차), 대가 있는 프리즘(유리 대포·정예주의), 용병·복리 이자·역전의 용사 등" },
      { game: "era-march", type: "FEAT", desc: "🎯 견제 카드 — 괴저(상대 회복·부활 차단)·적응형 갑옷·방벽 결계·해상 봉쇄, 상대 증강을 견제하면 카드에 “🎯 견제” 표시" },
      { game: "era-march", type: "FEAT", desc: "✨ 증강 비교 창(위 ✨ 버튼·Tab) — 나와 상대 증강·합계 효과·다음 증강 시각과 등급 확률, 카드마다 ⚔️공격·🛡️방어·💰경제 분류" },
    ],
  },
  {
    version: "v1.146.0",
    releaseDate: "2026-11-07",
    title: "🃏 변신 숨바꼭질 술래 증강",
    changes: [
      { game: "morph-hide", type: "FEAT", desc: "🃏 술래 증강 — 눈 가린 동안 3장 중 1장을 두 번(실버·골드·프리즘 28종: 레이더·냄새 추적·방울 덫·충격파·불굴…)" },
      { game: "morph-hide", type: "FEAT", desc: "🔍 단서 증강은 정확한 위치 대신 개수·대략적인 원만 — 원에 걸린 숨는 사람은 “근처가 드러났어요” 알림 · 술래 증강은 숨는 쪽도 봐요" },
      { game: "morph-hide", type: "IMPROVE", desc: "👮 술래는 경찰 모자를 써요 — 멀리서도 술래인지 보이고, 점검원 NPC·“술래인 척” 변신도 같은 모자라 위장은 그대로" },
      { game: "morph-hide", type: "IMPROVE", desc: "⚖️ 숨는 쪽이 유리하던 밸런스를 증강으로 보정(봇 Lv10끼리 잡힘 44→50%) · 혼자 튀던 분신 감별·예민한 귀·정보원은 하향" },
    ],
  },
  {
    version: "v1.145.0",
    releaseDate: "2026-11-07",
    title: "✨ 시대의 진격 증강 모드",
    changes: [
      { game: "era-march", type: "FEAT", desc: "✨ 증강 — 0:40·2:00·3:40·5:30에 카드 3장 중 1장, 실버·골드·프리즘 28종(흡혈·연쇄 사격·쌍둥이 징집·불사 군단…)" },
      { game: "era-march", type: "FEAT", desc: "⚖️ 양쪽은 매번 같은 등급을 받고 🎲 다시 뽑기 1회 · 온라인은 전투 중 20초 안에 고르기 · 상대 증강은 기지 카드에 표시" },
      { game: "era-march", type: "IMPROVE", desc: "🤖 봇도 레벨에 맞게 증강을 골라요 — 봇끼리 800판으로 증강마다 승률 43~55%가 되게 조정" },
    ],
  },
  {
    version: "v1.144.1",
    releaseDate: "2026-11-06",
    title: "🦎 변신 숨바꼭질 밸런스 · 셀프플레이 AI · VRM",
    changes: [
      { game: "morph-hide", type: "FIX", desc: "🗣️ 감정표현 음성이 “안녕 물결표”처럼 기호까지 읽던 것 — 물결표를 빼고 자연스럽게" },
      { game: "morph-hide", type: "FIX", desc: "🏠 꼼꼼이 집 지키기 — 기지 원(바닥 노란 점선)을 벗어나는 즉시 잡기 가능, 접속 지연으로 뿅망치가 앞사람을 빗맞히던 것도 보정" },
      { game: "morph-hide", type: "IMPROVE", desc: "🔨 술래 손에 무기가 보여요 — 뿅망치는 치켜들어 내려치고, 총은 겨눠 쏘면 반동·총구 불꽃·날아가는 총알, 새총은 돌멩이" },
      { game: "morph-hide", type: "IMPROVE", desc: "🏁 꼼꼼이 모드를 골목 놀이 ‘꼼꼬미’대로 — 숨는 시간 비공개, “찾는다!”, 술래 몰래 기지 전봇대 찍기, 집 지키기 금지, 잡힌 사람이 다음 술래" },
      { game: "morph-hide", type: "IMPROVE", desc: "⚡ 렉 줄이기 — 화면 밖 사람은 안 그리고 소품을 재질별로 합쳐 그리기 횟수 약 60% 감소(휴대폰 프레임 약 1.6배)" },
      { game: "morph-hide", type: "IMPROVE", desc: "↩ 뒤돌기(R) · 👁 둘러보기(Alt 꾹) — 몸·자세는 그대로 두고 시점만 돌려 주변 살피기, 떼면 원래 방향으로" },
      { game: "morph-hide", type: "IMPROVE", desc: "🧑‍🎤 술래는 내 프로필 VRM 캐릭터로, 행인 NPC와 ‘행인’ 변신은 출연진 VRM 중 랜덤 — 누가 진짜 행인인지 모르게" },
      { game: "morph-hide", type: "IMPROVE", desc: "⚖️ 술래 헛손질이 20초 안에 이어지면 벌점이 커지고(×1.5·×2…), 숨은 사람을 잡으면 체력 +25 — 마구 두드리기 대신 관찰" },
      { game: "morph-hide", type: "IMPROVE", desc: "🤖 봇이 정답을 안 보고 움직임·새로 생긴 물건·어색한 행동으로 추리, 숨는 쪽·술래 셀프플레이로 학습한 Lv.10" },
    ],
  },
  {
    version: "v1.144.0",
    releaseDate: "2026-11-05",
    title: "🦎 새 게임 변신 숨바꼭질",
    changes: [
      { game: "morph-hide", type: "FEAT", desc: "🦎 새 게임 변신 숨바꼭질 — 카드 3장 중 골라 사물·행인·강아지·“술래인 척 점검원”으로 변신, 실시간 3D 저택·골목·건널목·공원" },
      { game: "morph-hide", type: "FEAT", desc: "👁️ 술래 무기가 시간따라 🖐️→🔨→🔫→🎯 (이전 무기 못 꺼냄), 엉뚱한 걸 치면 체력 감소 · 🚦 행인·강아지·자동차 NPC" },
      { game: "morph-hide", type: "IMPROVE", desc: "❤️ 술래 체력 100 → 150 — 엉뚱한 걸 몇 번 쳤다고 너무 빨리 탈락하지 않게" },
      { game: "morph-hide", type: "IMPROVE", desc: "🎥 배그식 어깨 너머 3인칭(부드러운 시점·벽 충돌·조준 확대) · 🌇 노을 하늘·그림자·질감 · 🧭 나침반·십자선·유리 HUD · ⚙️ 감도" },
      { game: "morph-hide", type: "FEAT", desc: "🔄 자세 바꾸기·👯 분신·😜 감정표현·🚪 문·🪟 창문·🎁 상자·⤴️ 점프 파쿠르 · 🗺️ 미니맵 · ⛶ 전체 화면 · 🏁 꼼꼼이 모드 · 🤖 봇" },
    ],
  },
  {
    version: "v1.143.0",
    releaseDate: "2026-11-04",
    title: "🫣 새 게임 한밤의 숨바꼭질",
    changes: [
      { game: "hide-and-seek", type: "FEAT", desc: "🫣 새 게임 한밤의 숨바꼭질 — 2~6인, 3D 저택의 방 10개·숨을 곳 25곳. 매 턴 몰래 고르고 동시에 공개, 모두 한 번씩 술래" },
      { game: "hide-and-seek", type: "FEAT", desc: "🔍 뒤지기·🔦 손전등 vs 🤫 숨죽이기·🐾 살금살금·🏃 찜! — 🔊 삐걱·🍃 부스럭·💓 인기척으로 추리, 잡히면 꼬마 술래" },
      { game: "hide-and-seek", type: "FEAT", desc: "🧑‍🎤 내 캐릭터가 저택을 걸어 다니며 숨고 찾아요 · 🤖 AI 봇 Lv.1~10 (공개 단서만으로 추리) · 🏅 업적 7종" },
      { game: "hide-and-seek", type: "FEAT", desc: "🕹️ 직접 걸어서 숨기 — WASD·방향키(휴대폰은 조이스틱)로 내 캐릭터를 움직여 가구 앞에서 E! 계단·사다리로 2층·다락까지, 술래는 걸어가서 뒤지기" },
      { game: "hide-and-seek", type: "FEAT", desc: "⛶ 전체 화면 · 배그처럼 가구 위 [E] 표시로 상호작용, 문 앞 F 손전등·Q 멈추기 · 뒤지면 가구가 들썩, 벽·계단·카메라 끼임 고침" },
      { game: "hide-and-seek", type: "FEAT", desc: "🎵 살금살금 오르골 BGM(막판엔 심장 박동) · 삐걱·부스럭·두근두근·찾았다! 효과음 · “꼭꼭 숨어라!” 구호 · 🖼️ 로비 포스터" },
    ],
  },
  {
    version: "v1.142.0",
    releaseDate: "2026-11-02",
    title: "🌌 별빛 러미 — 휴대폰 끌기 다듬기",
    changes: [
      { game: "star-rummy", type: "IMPROVE", desc: "✋ 휴대폰에선 타일을 살짝 꾹 눌러야 집혀요 — 타일 위에서 바로 밀면 화면이 스크롤돼요. 처음엔 받침대 위에 👆 안내가 뜨고, 한 번 끌어 놓으면 사라져요" },
      { game: "star-rummy", type: "IMPROVE", desc: "↕️ 타일을 끌고 화면 위·아래 끝으로 가면 화면이 따라 스크롤돼요 — 조합이 많아 테이블이 길어도 OK" },
      { game: "common", type: "FIX", desc: "🐛 휴대폰 게임 화면 아래에 여백 — 떠 있는 🐛 버튼이 맨 아래 내용(받침대 타일 등)을 가리지 않아요" },
    ],
  },
  {
    version: "v1.141.1",
    releaseDate: "2026-11-01",
    title: "⚔️ 새 게임: 시대의 진격",
    changes: [
      { game: "era-march", type: "FEAT", desc: "⚔️ 새 게임 — 3D 디오라마 한 줄 전장의 1:1 레인 전쟁. 유닛을 뽑아 보내고 부족→제국→항해→증기→전격 시대로 진화, AI 지휘관 Lv.1~10" },
      { game: "era-march", type: "FEAT", desc: "📜 진화할 때마다 교리 둘 중 하나 — 전용 유닛·패시브로 판마다 다른 빌드. 앞선 시대 유닛 처치 ×1.5, 뒤처지면 진화 골드 30% 할인" },
      { game: "era-march", type: "FEAT", desc: "🌐 초대 코드로 친구와 실시간 1:1 온라인 대전 — 두 화면이 같은 전투를 그대로 재생하고, 끊기면 봇이 이어받아요" },
      { game: "era-march", type: "FEAT", desc: "✚ 시대마다 치유 지원병·🎯 공성병이 더해져 유닛 5종 + 🛒 전투 전 전략 상점(지휘 노선 1개 + ★5 준비물, 상대 선택은 카운트다운 때 공개)" },
      { game: "era-march", type: "IMPROVE", desc: "🦾 팔다리가 움직이는 유닛 — 휘두르기·활시위·포신 반동, 공격이 닿는 순간에 피해 숫자" },
      { game: "era-march", type: "IMPROVE", desc: "🔊 시대마다 다른 배경음 5곡 + 전투 효과음 — 처음 들어오면 소리가 켜져 있어요" },
    ],
  },
  {
    version: "v1.141.0",
    releaseDate: "2026-11-01",
    title: "🔫 죽은척 대작전 — 이름·무기를 총격전으로, 게임 방법 패널",
    changes: [
      { game: "play-dead", type: "IMPROVE", desc: "🔫 기 모으기·파 대신 장전·엄폐·사격·연사·수류탄 — 예광탄·포물선 수류탄·총구 섬광, 구호는 “준비! 조준! 발사!” (게임 이름도 죽은척 대작전으로)" },
      { game: "play-dead", type: "IMPROVE", desc: "📖 게임 화면에 ‘게임 방법’ 패널 — 목표, 한 라운드 흐름, 서 있을 때·누워 있을 때 행동, 쓰러진 사람을 추리하는 법을 한눈에" },
    ],
  },
  {
    version: "v1.140.0",
    releaseDate: "2026-11-01",
    title: "🧗 큐플레이 — 3D 무대와 문제 난이도",
    changes: [
      { game: "qplay", type: "FEAT", desc: "🧗 3D 올라올라는 자리마다 10층 탑 — 맞히면 폴짝 한 층 위로, 틀리면 미끄러져 한 층 아래로, 꼭대기에선 만세" },
      { game: "qplay", type: "FEAT", desc: "🚀 3D 미사일은 반원 받침대 위에서 — 받침대 칸 = 하트, 미사일이 날아가 터지면 한 칸씩 꺼지고 0이면 쓰러져요" },
      { game: "qplay", type: "FEAT", desc: "⭕❌ 3D OX는 광장 자체가 3D — 내 캐릭터가 눌러/끈 곳으로 달려가고, 오답 쪽 바닥이 꺼지며 털썩 (아래 원탁은 없앴어요)" },
      { game: "qplay", type: "FEAT", desc: "🎚️ 방 만들 때 문제 난이도(쉬움/보통/어려움) — 보통부터는 쉬운 문제·한 자리 구구단 같은 쉬운 셈이 안 나와요" },
      { game: "qplay", type: "IMPROVE", desc: "🎲 미니 게임 고르기는 기본 랜덤, 하나를 누르면 그 게임만 — 원하는 게임 하나를 한 번에 골라요" },
      { game: "qplay", type: "IMPROVE", desc: "✏️ 정답 공개 전엔 답을 바꿀 수 있어요 — 바꾸면 선착순 순서는 맨 뒤로, 모두 답하면 2초 뒤 공개" },
      { game: "qplay", type: "IMPROVE", desc: "👑 유령 예측왕에게 +5점 위로 점수 · 살아 있는 사람에겐 유령이 고른 쪽을 공개 전까지 숨겨요 (따라 하기 방지)" },
      { game: "qplay", type: "FEAT", desc: "👻 미사일에서 탈락해도 유령으로 남은 문제의 정답을 계속 예측해요 — 점수와 무관, 끝나면 ‘유령 예측왕’ 발표" },
      { game: "qplay", type: "IMPROVE", desc: "❤️ 하트 옆에 ‘2/3’ 숫자도 함께, 미사일에 맞은 하트는 로켓이 터지는 순간 깎여요 (3D와 같은 타이밍)" },
      { game: "qplay", type: "IMPROVE", desc: "❤️ 미사일 중엔 ‘내 라이프’가 크게 보여요 — 잃은 하트는 깨지고, 마지막 하트면 빨갛게 깜빡, 다 닳으면 캐릭터가 털썩 쓰러지며 탈락" },
      { game: "qplay", type: "FIX", desc: "💔 미사일에서 틀리거나 안 고르면 하트 −1 — 예전엔 틀려도 하트가 그대로였어요 (모두 한꺼번에 쓰러질 땐 1개씩 남겨 줘요)" },
      { game: "qplay", type: "IMPROVE", desc: "🚀 미사일이 하늘로 솟았다가 표적 머리 위로 떨어져요 — 표적은 머리를 감싸고 웅크리고, 발밑엔 붉은 조준 원" },
    ],
  },
  {
    version: "v1.139.0",
    releaseDate: "2026-11-01",
    title: "🌌 새 게임: 별빛 러미",
    changes: [
      { game: "star-rummy", type: "FEAT", desc: "🌌 새 게임 — 1~12 숫자 타일 4색 98장으로 런·그룹 별자리를 만드는 2~4인 타일 러미. 첫 관측 24점, 그다음엔 테이블을 마음껏 재배치!" },
      { game: "star-rummy", type: "FEAT", desc: "🔭 앞면 3장 관측소에서 필요한 타일을 골라 오거나 더미에서 뒷면으로 — 1~3라운드 점수 합으로 승부" },
      { game: "star-rummy", type: "IMPROVE", desc: "✋ 타일 끌어다 놓기(휴대폰 터치 OK) + 🔰 첫 관측 24점 조건 안내판과 실시간 점수 막대" },
      { game: "star-rummy", type: "IMPROVE", desc: "✨ 첫 관측 도우미 — 내 손에 24점 이상 조합이 있을 때만 그 타일들이 금빛으로 깜빡여요" },
      { game: "star-rummy", type: "FEAT", desc: "🧊 밤의 천문대 3D 테이블 + 🤖 AI 봇 Lv.1~10 (Lv.8부터 테이블 전체 재배치) · 색마다 모양이 달라 색 구분 없이도 OK" },
    ],
  },
  {
    version: "v1.138.0",
    releaseDate: "2026-11-01",
    title: "🪖 죽은척 대작전 — 원형 무대 대신 포연 자욱한 전장",
    changes: [
      { game: "play-dead", type: "IMPROVE", desc: "🪖 해 질 녘 진흙 전장 — 포탄 구덩이·모래주머니·대전차 장애물·불타는 잔해·연기·먼 포격 섬광, 곳곳에 쓰러진 병사들 사이에 흩어져 싸워요" },
      { game: "play-dead", type: "IMPROVE", desc: "🫥 평소엔 모두 엎드려 엄폐 — 행동하는 순간에만 몸을 일으켜요. 맞은 사람·죽은 척·진짜 시체가 겉으로 똑같아 보이고, 머리 위엔 ☠ 사망 확인만 떠요" },
    ],
  },
  {
    version: "v1.137.0",
    releaseDate: "2026-11-01",
    title: "👻 큐플레이 OX — 탈락해도 유령으로 계속 놀기",
    changes: [
      { game: "qplay", type: "FEAT", desc: "👻 OX에서 탈락하면 유령이 되어 광장을 떠다니며 계속 ⭕/❌를 예측해요 — 점수엔 영향 없고, 끝나면 ‘유령 예측왕’ 발표 (탈락한 봇도 유령으로 참여)" },
      { game: "qplay", type: "IMPROVE", desc: "⏳ 시간이 0이 됐는데 판정이 늦으면 멈춘 0 대신 ‘판정 중…’을 보여 줘요 (방장 인터넷이 느릴 때)" },
      { game: "qplay", type: "IMPROVE", desc: "💡 OX 정답 공개 3초 → 5초, 해설은 광장 바로 아래로 — 휴대폰에서 스크롤 없이 결과와 해설을 함께 봐요" },
    ],
  },
  {
    version: "v1.136.0",
    releaseDate: "2026-11-01",
    title: "💀 새 게임: 죽은척 대작전",
    changes: [
      { game: "play-dead", type: "FEAT", desc: "💀 새 게임 죽은척 대작전 — 2~6인이 몰래 고른 행동을 동시에 공개하는 블러프 총격전. 맞으면 무조건 털썩, 피해량은 맞은 사람만 알아서 진짜 죽었는지 아무도 몰라요" },
      { game: "play-dead", type: "FEAT", desc: "🧊 내 VRM 캐릭터가 직접 싸워요 — 쓰러진 몸에서 탄약 뺏기, 확인사살, 벌떡 기습까지" },
      { game: "play-dead", type: "FEAT", desc: "🤖 AI 봇 Lv.1~10 (공개 정보만으로 추리) · 📊 참가자 표에 ‘살아 있을 확률’ · 🔥 8라운드부터 총공세" },
    ],
  },
  {
    version: "v1.135.0",
    releaseDate: "2026-11-01",
    title: "⭕❌ 큐플레이 OX — 막판 이동 보호 · 8명도 안 겹치는 광장",
    changes: [
      { game: "qplay", type: "FIX", desc: "🔒 OX 마감 0.6초 전엔 이동이 잠기고 방장은 0.5초 더 기다려요 — 인터넷이 느려도 화면엔 ❌인데 ⭕로 판정되는 일이 없게. 그래도 늦으면 공개 때 알려 줘요" },
      { game: "qplay", type: "IMPROVE", desc: "👥 8명이 한쪽에 몰려도 말·이름표가 안 겹쳐요 (광장 조금 더 높게, 봇 이름표는 ‘봇 1’처럼 짧게)" },
      { game: "qplay", type: "IMPROVE", desc: "🎨 정답 공개 때 오답 구역은 빗금 + ‘✘ 오답’ 표시 — 색이 잘 안 구분돼도 어느 쪽이 맞았는지 보여요" },
    ],
  },
  {
    version: "v1.133.0",
    releaseDate: "2026-11-01",
    title: "⭕❌ 큐플레이 OX — 광장을 뛰어다니며 고르기",
    changes: [
      { game: "qplay", type: "FEAT", desc: "⭕❌ OX 서바이벌이 광장으로 바뀌었어요 — 내 말을 눌러·끌어 ⭕ 구역과 ❌ 구역을 마음대로 오가고, 시간이 끝날 때 서 있는 쪽이 내 답 (←/→ 키도 OK)" },
      { game: "qplay", type: "FEAT", desc: "👀 다른 사람이 어느 쪽으로 달려가는지 실시간으로 보여요 — 따라갈지 버틸지 눈치 싸움! 봇도 가끔 반대쪽에 갔다가 넘어와요" },
      { game: "qplay", type: "IMPROVE", desc: "⏱ OX는 모두 자리를 잡아도 8초를 끝까지 써요 (막판에 옮길 수 있게) · 3D 화면에선 광장이 위, 테이블이 아래" },
    ],
  },
  {
    version: "v1.132.0",
    releaseDate: "2026-11-01",
    title: "🏷️ 카드 자리 띠에 이름 · 내 카드는 띠 없이",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🏷️ 3D 스킨 뒷면의 자리 색 띠에 주인 이름 앞 두 글자 — 색이 헷갈려도(적록 색약 등) 가까이서 누구 카드인지 읽혀요" },
      { game: "common", type: "IMPROVE", desc: "🙈 내 손패에는 자리 띠를 넣지 않아요 — 1인칭으로 내려다볼 때 눈앞을 가리지 않게" },
    ],
  },
  {
    version: "v1.131.0",
    releaseDate: "2026-11-01",
    title: "🗣️ 여러 게임에서 내 캐릭터 목소리로 외치기",
    changes: [
      { game: "perudo", type: "FEAT", desc: "🗣️ \"페루도!\" · \"맞아!\"를 외친 사람의 캐릭터 목소리·말투로" },
      { game: "coyote", type: "FEAT", desc: "🗣️ \"코요테!\" 호출을 부른 사람의 캐릭터 목소리로" },
      { game: "coup", type: "FEAT", desc: "🗣️ 행동 선언(소득 제외)·방어·의심을 그 사람의 캐릭터 목소리로" },
      { game: "no-thanks", type: "FEAT", desc: "🗣️ 칩을 내고 넘길 때 \"노땡스!\"를 그 사람의 캐릭터 목소리로" },
      { game: "curling", type: "IMPROVE", desc: "🗣️ 스위핑 외침이 그 팀 투구자의 캐릭터 목소리로" },
      { game: "god-life-planner", type: "IMPROVE", desc: "🎙️ 하루 다시 보기 내레이션을 내가 고른 캐릭터 목소리로" },
    ],
  },
  {
    version: "v1.130.0",
    releaseDate: "2026-11-01",
    title: "🔒 잠긴 스킨 누르면 얻는 법 · 3D 카드에 자리 색 띠",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🔒 잠긴 스킨을 누르면 아래에 얻는 법이 떠요 — 조건, 지금 진행도와 남은 수, 어떻게 세는지 (휴대폰에서도)" },
      { game: "common", type: "IMPROVE", desc: "🎨 3D 손패의 스킨 뒷면 위아래에 자리 색 띠 — 같은 뒷면을 낀 두 사람도 누구 카드인지 카드만 보고 알아요" },
    ],
  },
  {
    version: "v1.129.0",
    releaseDate: "2026-11-01",
    title: "🎙️ 큐플레이 3D 퀴즈 스튜디오 — 내 캐릭터로 참가",
    changes: [
      { game: "qplay", type: "FEAT", desc: "🧊 큐플레이에 3D 퀴즈 스튜디오가 생겼어요 — 내가 고른 캐릭터로 원탁에 앉아 🎥 1인칭 / 🪑 테이블 시점으로 봐요 (🖼️ 2D로 버튼으로 예전 화면)" },
      { game: "qplay", type: "FEAT", desc: "🔔 답을 내면 내 앞 버저가 켜지고, 정답 공개 때 모두의 답이 말풍선으로 — 맞히면 환호, 틀리면 낙담, 탈락하면 털썩" },
      { game: "qplay", type: "FEAT", desc: "🚀 미사일은 쏜 사람 → 맞은 사람으로 날아가고, 조준 중엔 노릴 사람의 자리를 눌러 바로 발사할 수 있어요" },
    ],
  },
  {
    version: "v1.128.0",
    releaseDate: "2026-11-01",
    title: "🎭 쿠 — 패스·방어·스킬마다 캐릭터 동작",
    changes: [
      { game: "coup", type: "FEAT", desc: "🎭 3D 캐릭터가 행동마다 몸으로 연기해요 — 🗡️ 암살 찌르기, ⚓ 갈취 낚아채기, 👑 세금 쓸어담기, 🕊️ 카드 섞기, ⚔️ 쿠데타 내리치기" },
      { game: "coup", type: "FEAT", desc: "🛡️ 방어하면 팔을 X자로 막고, 👋 패스하면 손사래 + '패스' 말풍선 (2D 화면엔 자리 옆 👋 패스 표시)" },
    ],
  },
  {
    version: "v1.127.0",
    releaseDate: "2026-11-01",
    title: "🔎 스킨 필터 · 3D에서도 구분되는 카드 뒷면",
    changes: [
      { game: "common", type: "FEAT", desc: "🔎 스킨 창 필터 — 전체 / ✅ 쓸 수 있는 것 / 🔒 잠긴 것, 무료·🥉~👑 등급별 보기(등급마다 해금 수 표시), 고른 필터는 기억해요" },
      { game: "common", type: "IMPROVE", desc: "🃏 3D 손패처럼 작게 보여도 뒷면끼리 구분되게 — 큰 문양·굵은 테두리·강조색 무늬, 비슷했던 뒷면 11종 색 변경" },
    ],
  },
  {
    version: "v1.126.0",
    releaseDate: "2026-11-01",
    title: "🗣️ 캐릭터마다 고유 목소리",
    changes: [
      { game: "common", type: "FEAT", desc: "🗣️ 프로필에서 고른 캐릭터(하린·도윤…)마다 자기 목소리·말투 — 어느 자리에 앉아도 같은 목소리, 고를 때 인사해요" },
      { game: "dalmuti", type: "IMPROVE", desc: "🗣️ 패스도 그 사람 캐릭터 목소리로 — 수줍은 \"저, 패스할게요…\"부터 \"패스 패스!\"까지 성격마다 달라요" },
      { game: "dalmuti", type: "FIX", desc: "🗣️ 봇 여러 명이 연달아 패스해도 앞사람 음성이 중간에 끊기지 않고, 차례를 기다렸다 조금 빠르게 말해요" },
      { game: "common", type: "IMPROVE", desc: "🗣️ 남자 음성이 없는 기기(윈도우 크롬 등)에서도 남자 캐릭터는 확실히 낮은 목소리로 — 여자 캐릭터와 헷갈리지 않아요" },
    ],
  },
  {
    version: "v1.125.0",
    releaseDate: "2026-11-01",
    title: "🎁 보상 69종 — 몇 판마다 하나씩 촘촘하게",
    changes: [
      { game: "common", type: "FEAT", desc: "🎁 보상 목표 25 → 69개: 판수 3·10·20·35·50…처럼 간격을 좁혀 몇 판마다 하나씩 열려요 (🥉16 · 🥈17 · 🥇14 · 💎13 · 👑9)" },
      { game: "common", type: "FEAT", desc: "🃏 새 보상 카드 뒷면 32종 · 🏷️ 이름표 12종 — 스킨 창이 넓어지고 칸이 촘촘해져 한눈에 더 많이 보이고, 보상은 등급 순으로 정렬돼요" },
    ],
  },
  {
    version: "v1.124.0",
    releaseDate: "2026-11-01",
    title: "💥 쿠 — 모든 행동·방어·의심에 화려한 연출",
    changes: [
      { game: "coup", type: "FEAT", desc: "💥 행동 선언·🛡️ 방어·🧐 의심 결과·🪙 코인 획득·💔 카드 상실마다 화면 가운데 섬광·충격파·파티클 연출 (암살·쿠데타는 베기 자국)" },
      { game: "coup", type: "IMPROVE", desc: "⚡ 행동 · 🛡️ 방어 라벨과 능력별 이모지로 내 카드 능력이 한눈에" },
    ],
  },
  {
    version: "v1.123.0",
    releaseDate: "2026-11-01",
    title: "🎁 보상 도전 — 등급 5단계 · 보상 25종 · 게임 중 진행도",
    changes: [
      { game: "common", type: "FEAT", desc: "🎁 보상 25종을 🥉브론즈~👑레전드 5등급으로 — 판수·이긴 게임 종류·강한 봇 격파·한 게임 장인·1인 도전 목표 추가, 새 뒷면 9·테이블 5·이름표 5" },
      { game: "common", type: "FEAT", desc: "🎁 게임 화면 왼쪽 위 보상 창 — 거의 다 온 목표, 등급별 전체 목표·보상, 세는 방법을 접었다 펴며 언제든 확인 (새로 열리면 NEW)" },
      { game: "common", type: "FIX", desc: "🧭 1인 게임 판은 혼자 해도 '사람과 함께 1등'으로 세져서 보상이 쉽게 열리던 문제 — 이제 1인 도전 목표로 따로 세요" },
    ],
  },
  {
    version: "v1.122.0",
    releaseDate: "2026-11-01",
    title: "✓ 쿠 — 내 카드 능력 표시 · 진실 행동 하이라이트",
    changes: [
      { game: "coup", type: "IMPROVE", desc: "📜 내 손패 아래에 카드 능력(▶ 행동 · 🛡 방어) 요약 — 무엇을 할 수 있는지 바로 보여요" },
      { game: "coup", type: "IMPROVE", desc: "✓ 내가 실제로 가진 카드의 행동·방어 버튼은 초록으로 빛나요 (의심받아도 안전한 진실 행동), 누르려 하면 해당 카드도 반짝" },
    ],
  },
  {
    version: "v1.121.0",
    releaseDate: "2026-10-31",
    title: "🌸 방 테마 · 🖼️ 그림 뒷면 해금 · 🏺 소품 스킨 · ✨ 세트",
    changes: [
      { game: "common", type: "FEAT", desc: "🌸 테이블 스킨이 방 테마로 — 조명색·의자까지 바뀌고 꽃잎·별빛·눈·거품·불씨가 흩날려요 (저사양 모드는 효과 꺼짐)" },
      { game: "common", type: "FEAT", desc: "🖼️ 그림 카드 뒷면 4종·🧊 오로라 테이블·🏆 전설 이름표 — 사람과 한 판·승리, 업적으로 해금 (봇 판은 안 세요)" },
      { game: "common", type: "FEAT", desc: "🏺 소품 스킨 8종 — 내 페루도 컵과 코인 더미 색 (자리 색 띠, 뜻이 있는 금·은·보석 색은 그대로)" },
      { game: "common", type: "FEAT", desc: "✨ 어울리는 4종 세트를 한 번에, 3D 화면 왼쪽 위 🎨 스킨 버튼으로 게임 중에도 바꿔요" },
    ],
  },
  {
    version: "v1.120.0",
    releaseDate: "2026-10-31",
    title: "🏷️ 3D 이름표 스킨",
    changes: [
      { game: "common", type: "FEAT", desc: "🏷️ 3D 이름표 스킨 8종 — 내 머리 위 이름표를 같은 방 모두가 이 스킨으로 봐요 (자리 색 테두리는 그대로)" },
    ],
  },
  {
    version: "v1.119.0",
    releaseDate: "2026-10-31",
    title: "🎨 내 스킨 — 카드 뒷면·테이블을 꾸며 모두에게 보여줘요",
    changes: [
      { game: "common", type: "FEAT", desc: "🎨 내 스킨: 카드 뒷면 8종·3D 테이블 8종 — 방 입장 화면·프로필에서 골라요 (로그인하면 다른 기기에서도)" },
      { game: "common", type: "FEAT", desc: "🃏 내 손패는 같은 방 모두에게 내 뒷면으로 보여요 (3D 손패, 쿠·러브레터·하나미코지·블러프 룰렛) — 공용 덱은 기본 뒷면" },
      { game: "common", type: "FEAT", desc: "🎲 방장이 고른 테이블 천·배경이 그 방 모두의 3D 테이블에 깔려요" },
      { game: "common", type: "IMPROVE", desc: "✨ 스킨 창: 고른 스킨은 금빛 테두리·✓ 배지로 확 눈에 띄고, 카드마다 무늬 종류 표시, 맨 위에 지금 내 스킨 미리보기" },
    ],
  },
  {
    version: "v1.118.0",
    releaseDate: "2026-10-29",
    title: "🎥 3D 테이블 게임 전부 1인칭 | 테이블 시점",
    changes: [
      { game: "common", type: "FEAT", desc: "🎥 3D 테이블 게임 23종에 '1인칭 | 테이블' 시점 선택 — 화면 왼쪽 위에서 골라요 (게임마다 기억)" },
      { game: "common", type: "FEAT", desc: "🧍 두 시점 모두 내 캐릭터가 내 자리에 앉아 있어요 — 카드 게임은 내 손패를 쥐고, 쿠·러브레터는 내 앞 카드를 내려다봐요" },
      { game: "common", type: "IMPROVE", desc: "🙋 1인칭에서는 내 이름·상태(남은 카드·점수 등)가 화면 위에 작게 떠요" },
      { game: "dalmuti", type: "FEAT", desc: "🏷️ 가운데 더미 맨 위 카드를 누가 냈는지 이름표가 떠요 (그 사람 자리 색)" },
    ],
  },
  {
    version: "v1.117.0",
    releaseDate: "2026-10-29",
    title: "🪑 5 오이 테이블 시점에도 내 캐릭터 · 누가 낸 카드인지",
    changes: [
      { game: "five-cucumbers", type: "IMPROVE", desc: "🎥 1인칭 | 🪑 테이블 — 두 시점을 헤더에서 골라요 (지금 시점이 켜져 보여요)" },
      { game: "five-cucumbers", type: "FEAT", desc: "🧍 테이블 시점에서도 내 캐릭터가 내 자리에 앉아 카드를 들고 있어요 — 내 어깨 너머로 테이블을 봐요" },
      { game: "five-cucumbers", type: "FEAT", desc: "🏷️ 가운데 낸 카드마다 아래에 누가 냈는지 이름표 (그 사람 자리 색) — 내 카드는 '나'" },
    ],
  },
  {
    version: "v1.116.0",
    releaseDate: "2026-10-29",
    title: "🎥 5 오이 1인칭 — 내 캐릭터가 직접 카드를 들어요",
    changes: [
      { game: "five-cucumbers", type: "FEAT", desc: "🎥 3D 1인칭: 내 캐릭터의 눈으로 테이블을 봐요 — 내 손이 손패를 쥐고, 빛나는 카드를 눌러 바로 내요" },
      { game: "five-cucumbers", type: "IMPROVE", desc: "👇 내 차례엔 시선이 손패로 내려가요 — '손패 보기/테이블 보기' 버튼, 드래그로 고개 돌리기 (PC는 위아래도)" },
      { game: "five-cucumbers", type: "IMPROVE", desc: "📱 손패는 화면 폭에 딱 맞게 숫자 순으로, 숫자는 왼쪽 위에 크게 — 휴대폰에서도 7장이 다 읽혀요. 예전 시점은 '🪑 테이블 시점'으로" },
    ],
  },
  {
    version: "v1.115.0",
    releaseDate: "2026-10-29",
    title: "💡 갈틱폰 AI가 새 주제를 지어내요",
    changes: [
      { game: "doodle-phone", type: "FEAT", desc: "💡 AI가 첫 주제를 직접 지어내요 — '우주에서 라면 끓이는 펭귄', '케이크를 훔친 원숭이' 같은 상황극 (레벨이 높을수록 자주)" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🗣️ 헷갈릴 때 AI마다 말투가 달라요 — '누가 봐도 강아지!', '강아지 맞죠?', '아마도 강아지' / 반반이면 '강아지와 곰 합체'" },
      { game: "doodle-phone", type: "FIX", desc: "🍉 사람이 두 개를 나란히 그리면 AI가 통째로 '수박'이라고 하던 문제 — 왼쪽·오른쪽을 따로 봐요" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🐕 '검정개'·'착한새'처럼 붙여 쓴 말, 사자·늑대·오리 같은 비슷한 동물도 AI가 알아들어요" },
      { game: "doodle-phone", type: "FEAT", desc: "🧪 /doodle-lab — 친구들과 단어 10개를 그려서 AI가 얼마나 맞히는지(자신 있게 틀린 비율) 직접 시험해 볼 수 있어요" },
    ],
  },
  {
    version: "v1.114.2",
    releaseDate: "2026-10-29",
    title: "✏️ 갈틱폰 AI가 펜 스케치도 알아봐요",
    changes: [
      { game: "doodle-phone", type: "FIX", desc: "✏️ 검은 펜으로 윤곽만 그린 그림을 AI가 전부 '공'이라고 하던 문제 — 이제 모양만으로 비교하고, 헷갈리면 '강아지 같은 원숭이'처럼 말해요" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🐶 '흰개'·'아기새'처럼 붙여 쓴 말도 AI가 알아들어요 (번개장터는 여전히 번개 + 가게)" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🎨 색약 배려: AI 그림의 사과에 테두리, 수박 껍질과 속 사이에 밝은 띠 — 빨강·초록이 같아 보여도 구분돼요" },
      { game: "doodle-phone", type: "FIX", desc: "🐕 AI가 그린 강아지의 오른쪽 귀가 칠해지지 않던 문제" },
    ],
  },
  {
    version: "v1.114.1",
    releaseDate: "2026-10-29",
    title: "🤖 갈틱폰 AI가 더 똑똑해졌어요",
    changes: [
      { game: "doodle-phone", type: "FIX", desc: "⚡ AI가 '번개장터'를 강아지로 그리던 문제 — 한 글자 낱말(개·차·해)은 단어 전체일 때만 알아봐요 (번개장터 → 번개 + 가게)" },
      { game: "doodle-phone", type: "IMPROVE", desc: "🎨 AI가 그릴 줄 아는 그림이 21개 → 45개로 (가게·비행기·새·토끼·곰·공룡·배·기차·휴대폰·성·로켓 등)" },
      { game: "doodle-phone", type: "IMPROVE", desc: "👀 AI가 그림을 맞힐 때 색깔만 세지 않고 모양과 색 배치를 보고 맞혀요 — 두 개가 나란히 있으면 둘 다 말해요" },
      { game: "doodle-phone", type: "FIX", desc: "🌙 AI가 그린 달·낮은 레벨 그림의 칠하기가 테두리 밖으로 새서 종이 전체가 칠해지던 문제" },
    ],
  },
  {
    version: "v1.114.0",
    releaseDate: "2026-10-28",
    title: "👥 같은 닉네임 구분 · 닉네임 하나로",
    changes: [
      { game: "common", type: "IMPROVE", desc: "👥 같은 방에 같은 닉네임이 둘 들어오면 늦게 앉은 쪽이 '상어 2'로 — 자리·결과·채팅에서 누가 누군지 구분돼요" },
      { game: "common", type: "IMPROVE", desc: "🏆 프로필에서 게임 닉네임을 저장하면 공개 랭킹 닉네임도 같은 이름으로 (원하면 끌 수 있어요)" },
      { game: "common", type: "IMPROVE", desc: "🏷️ 방 입장 칸이 자동으로 채워지면 '이 이름으로 들어가요' 안내가 떠요 — 모르고 들어가는 일이 없게" },
    ],
  },
  {
    version: "v1.113.0",
    releaseDate: "2026-10-28",
    title: "🏷️ 게임 닉네임을 프로필에서 한 번에",
    changes: [
      { game: "common", type: "FEAT", desc: "🏷️ 프로필에 '게임 닉네임' — 한 번 정해 두면 모든 게임 방에 들어갈 때 자동으로 입력돼요 (방마다 바꾸는 것도 그대로 가능)" },
      { game: "common", type: "IMPROVE", desc: "⭐ 방 입장 화면에서 새로 쓴 이름을 '기본 닉네임으로 저장' — 로그인 안 해도 이 기기에 기억돼요" },
    ],
  },
  {
    version: "v1.112.0",
    releaseDate: "2026-10-28",
    title: "💾 내가 꾸민 캐릭터 저장",
    changes: [
      { game: "common", type: "FEAT", desc: "💾 직접 꾸민 캐릭터를 이름 붙여 저장 — '내가 만든 캐릭터'에 최대 8개, 눌러서 바로 다시 입고 같은 이름이면 덮어써요" },
    ],
  },
  {
    version: "v1.111.0",
    releaseDate: "2026-10-28",
    title: "🤲 3D 캐릭터 손 — 카드를 진짜로 쥐어요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🤲 3D 테이블 캐릭터가 손패를 두 손으로 실제로 쥐어요 — 손가락은 카드 뒤를 감싸고, 빈손일 땐 무릎 위에 손을 얹어요" },
      { game: "common", type: "IMPROVE", desc: "✋ 손가락이 한 덩어리로 굽던 걸 사람 손처럼 — 새끼손가락 쪽으로 갈수록 더 굽고, 엄지도 마디마다 자연스럽게" },
    ],
  },
  {
    version: "v1.110.0",
    releaseDate: "2026-10-28",
    title: "✏️ 캐릭터 꾸미기를 바로 옆에서",
    changes: [
      { game: "common", type: "IMPROVE", desc: "✏️ '직접 꾸미기'가 목록 맨 아래가 아니라 버튼 하나로 — PC는 오른쪽 패널에 미리보기와 함께, 모바일은 꾸미기 화면으로 바로 열려요" },
    ],
  },
  {
    version: "v1.109.0",
    releaseDate: "2026-10-28",
    title: "🃏 3D 테이블 한 화면에 — 카드게임 6종",
    changes: [
      { game: "no-thanks", type: "IMPROVE", desc: "🃏 3D 화면에서 내 카드·칩과 노 땡스/가져오기 버튼이 테이블 아래쪽에 바로 — 겹치던 2D 경매 칸은 정리, 플레이어 줄은 '펼치기'로" },
      { game: "for-sale", type: "IMPROVE", desc: "🃏 3D 화면에서 내 현금·부동산과 입찰/포기·판매 카드 고르기가 테이블 아래쪽에 바로 — 입찰 현황은 '펼치기'로" },
      { game: "hanamikoji", type: "IMPROVE", desc: "🃏 3D 화면에서 내 손패와 행동 4개·확정 버튼이 테이블 아래 한 줄에 — 선물·경쟁 고르기는 테이블 위에 떠요" },
      { game: "love-wins-all", type: "IMPROVE", desc: "🃏 3D 화면에서 내 카드와 베팅·선언 버튼이 테이블 프레임 안에 — 겹치던 상대 카드 줄은 정리" },
      { game: "grid-poker", type: "IMPROVE", desc: "🃏 3D 화면에서 이번 카드와 내 5×5 판·라인 제출이 테이블 프레임 안에 — 상대 보드판은 '펼치기'로" },
      { game: "dalmuti", type: "IMPROVE", desc: "🃏 3D 화면에서 내 손패와 패스/카드 내기가 테이블 아래쪽에 바로 — 계급표는 '펼치기'로" },
    ],
  },
  {
    version: "v1.108.0",
    releaseDate: "2026-10-28",
    title: "🏆 랭킹에 내 캐릭터 얼굴 + 게임별 이번 달 1위",
    changes: [
      { game: "common", type: "FEAT", desc: "🏆 공개 랭킹에 프로필에서 고른 3D 캐릭터 얼굴이 나와요 — 사이트에 다시 들어오면 자동으로 반영돼요" },
      { game: "common", type: "FEAT", desc: "👑 게임 페이지 제목 아래 '이번 달 1위' — 누르면 이번 달·전체 랭킹을 캐릭터 얼굴과 함께 볼 수 있어요" },
    ],
  },
  {
    version: "v1.107.0",
    releaseDate: "2026-10-27",
    title: "🖼 프로필 이미지 업로드 제거",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🖼 프로필 사진은 이제 내 3D 캐릭터 얼굴만 — 이미지 업로드는 없어졌어요. 예전에 올린 사진은 프로필에서 삭제할 수 있어요" },
    ],
  },
  {
    version: "v1.106.0",
    releaseDate: "2026-10-27",
    title: "📡 텔레파시 3D — 테이블 한 화면에 다",
    changes: [
      { game: "telepathy", type: "IMPROVE", desc: "📡 3D 화면에서 '꾹 눌러서 내기' 카드·⚡ 번뜩임·🖐 다시 맞추기가 테이블 아래쪽에 바로 — 스크롤 없이 상대 ✋를 보면서 내요" },
      { game: "telepathy", type: "IMPROVE", desc: "🪄 준비·실수·레벨 통과 안내는 3D 테이블 위에 떠요 — 아래에 겹쳐 있던 2D 더미·버린 카드 칸은 정리, 긴 설명은 '도움말 펼치기'로" },
    ],
  },
  {
    version: "v1.105.0",
    releaseDate: "2026-10-27",
    title: "💄 캐릭터 메이크업 — 같은 얼굴도 다른 사람처럼",
    changes: [
      { game: "common", type: "FEAT", desc: "💄 프로필 '직접 꾸미기'에 메이크업 — 렌즈 색·아이섀도·블러셔·립·점/주근깨, 눈매와 얼굴형도 3D 얼굴에 실제로 보여요" },
      { game: "common", type: "IMPROVE", desc: "👯 캐릭터 목록 21명이 서로 다른 얼굴로 — 같은 모델을 쓰던 캐릭터도 눈매·렌즈·메이크업이 달라지고, 설명도 실제 모습대로 바꿨어요" },
    ],
  },
  {
    version: "v1.104.1",
    releaseDate: "2026-10-27",
    title: "🔉 3D 캐릭터 목소리는 중요한 순간에만",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🔉 봇 캐릭터가 매 턴 말하던 걸 줄였어요 — 승리·충격·패배·탈락 순간에만 목소리, 나머지 반응은 말풍선으로만 보여요" },
    ],
  },
  {
    version: "v1.104.0",
    releaseDate: "2026-10-27",
    title: "🧍 옛 캐릭터 완전 제거",
    changes: [
      { game: "common", type: "FIX", desc: "🧍 3D 테이블·프로필에서 캐릭터를 불러오는 동안 잠깐 보이던 옛 캐릭터가 더는 안 나와요 — 그동안은 빈 의자와 이름표만 보여요" },
    ],
  },
  {
    version: "v1.103.0",
    releaseDate: "2026-10-27",
    title: "🥒 오이 다섯 개 3D — 내 손패를 테이블 위에",
    changes: [
      { game: "five-cucumbers", type: "IMPROVE", desc: "🃏 3D 화면에서 내 손패가 테이블 아래쪽에 바로 펼쳐져요 — 스크롤 없이 상대·트릭을 보면서 카드를 내요" },
      { game: "five-cucumbers", type: "IMPROVE", desc: "📋 3D 테이블과 겹치던 트릭 칸·점수판은 정리 — 점수표는 '펼치기'로 언제든 볼 수 있어요" },
      { game: "five-cucumbers", type: "IMPROVE", desc: "👀 낸 카드는 누가 냈든 내 자리에서 똑바로, 낸 순서대로 한 줄로 — 숫자가 한눈에 읽혀요" },
    ],
  },
  {
    version: "v1.102.0",
    releaseDate: "2026-10-27",
    title: "👗 VRoid 캐릭터 12명 + 헤어·옷·신발 바꿔 입기",
    changes: [
      { game: "common", type: "FEAT", desc: "👗 3D 캐릭터가 12명으로 — 교복·고스 코트·사이버 수트·드레스 등, 클래식 VRoid 캐릭터끼리 헤어·옷·신발을 바꿔 입을 수 있어요" },
      { game: "common", type: "FEAT", desc: "🎨 머리·상의는 '원래 색' 또는 원하는 색으로 — 프로필 캐릭터 목록에 새 캐릭터 9명 추가" },
    ],
  },
  {
    version: "v1.101.0",
    releaseDate: "2026-10-27",
    title: "🧑‍🎤 프로필에서 VRoid 캐릭터 고르기 + 3D 렉 줄이기",
    changes: [
      { game: "common", type: "FEAT", desc: "🧑‍🎤 프로필 캐릭터도 3D 테이블과 같은 VRoid 캐릭터로 — 몸(3종)·머리색·피부톤·옷 색을 고르면 그대로 보여요" },
      { game: "common", type: "IMPROVE", desc: "⚡ 3D 테이블 렉 줄이기 — 캐릭터를 한 명씩 차례로 불러오고, 매 프레임 계산·그림자를 줄였어요(휴대폰은 머리카락 흔들림 끔)" },
    ],
  },
  {
    version: "v1.100.2",
    releaseDate: "2026-10-27",
    title: "🙌 3D 인물 손이 얼굴·몸을 뚫지 않게",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🙌 3D 인물의 손이 얼굴·머리·몸통을 뚫고 지나가지 않아요 — 환호는 V자로, 놀랄 땐 두 손이 얼굴을 감싸듯" },
      { game: "telepathy", type: "FIX", desc: "🤫 카드를 낼 사람이 손을 들 때 '잠깐만요, 저 할게요' 같은 말을 하지 않아요 — 말 없이 하는 게임이니까요" },
    ],
  },
  {
    version: "v1.100.1",
    releaseDate: "2026-10-27",
    title: "🥒 오이 다섯 개도 VRoid 캐릭터로",
    changes: [
      { game: "five-cucumbers", type: "IMPROVE", desc: "🧑‍🎤 오이 다섯 개 테이블 인물도 다른 3D 게임과 같은 VRoid 캐릭터로 — 테이블 크기·시점도 똑같이 맞췄어요" },
    ],
  },
  {
    version: "v1.100.0",
    releaseDate: "2026-10-27",
    title: "🧑‍🎤 3D 테이블 인물이 VRoid 캐릭터로",
    changes: [
      { game: "common", type: "FEAT", desc: "🧑‍🎤 3D 테이블 인물이 VRoid 표준 캐릭터로 — 표정·흔들리는 머리카락, 여자는 pixiv 샘플 2종·남자는 Seed-san(© VirtualCast)" },
    ],
  },
  {
    version: "v1.99.1",
    releaseDate: "2026-10-27",
    title: "🎙️ 브이로그 내레이션 숫자 읽기 다듬기",
    changes: [
      { game: "god-life-planner", type: "FIX", desc: "🎙️ 하루 다시 보기 내레이션이 '데이 이'처럼 숫자를 읽던 문제 — 이제 '도전 둘째 날!'처럼 자연스럽게 말해요" },
    ],
  },
  {
    version: "v1.99.0",
    releaseDate: "2026-10-26",
    title: "🏁 코요테 마지막 승부 다시 보기 + 이전 판정 기록",
    changes: [
      { game: "coyote", type: "IMPROVE", desc: "🏁 게임을 끝낸 마지막 승부도 판정 화면을 그대로 보여 줘요 — 최소 5초 뒤에 '🏆 최종 순위 보기'가 열리고, 순위 화면에서 다시 볼 수도 있어요" },
      { game: "coyote", type: "FEAT", desc: "📜 '기록' 버튼으로 이번 게임의 지난 판정을 최신순으로 — 누가 외쳤나·계산식·모두의 카드·하트 잃은 사람까지" },
    ],
  },
  {
    version: "v1.98.2",
    releaseDate: "2026-10-26",
    title: "🐺 코요테 판정에서 내 숫자 바로 확인",
    changes: [
      { game: "coyote", type: "IMPROVE", desc: "👀 판정이 나면 대진표의 내 칸('판정 승리'/'하트 −1') 아래로 내 이마 카드가 떨어져 내려와요 — 구경 중이면 대진표 아래에" },
    ],
  },
  {
    version: "v1.98.1",
    releaseDate: "2026-10-26",
    title: "🗣️ 3D 인물의 한마디를 사람처럼",
    changes: [
      { game: "common", type: "IMPROVE", desc: "🗣️ 3D 인물 대사를 실제 말투로 새로 쓰고 억양을 살렸어요 — '물결표'를 소리 내 읽지 않고, 늘이는 말은 느리게 올리고 말끝은 흐리게" },
    ],
  },
  {
    version: "v1.98.0",
    releaseDate: "2026-10-25",
    title: "💡 3D 테이블 — 조명·선명도 업그레이드, 손패를 쥐고 성격이 생긴 인물들",
    changes: [
      { game: "common", type: "IMPROVE", desc: "💡 3D 테이블 게임 24종에 은은한 환경광 — 나무·금속·컵·얼굴이 빛을 받아 입체적으로 보여요" },
      { game: "common", type: "IMPROVE", desc: "🌑 사람·의자·테이블 아래 부드러운 접지 그림자, PC에서는 틈새 음영·빛 번짐·가장자리 비네트까지 (느린 기기는 자동으로 꺼져요)" },
      { game: "common", type: "IMPROVE", desc: "🔍 휴대폰에서도 3D가 선명하게 — 화면 해상도 그대로 그리고 계단 현상 제거, 버벅이면 자동으로 낮춰요" },
      { game: "common", type: "FIX", desc: "💇 사실적인 인물의 앞머리 사이로 두피가 비치던 문제 수정" },
      { game: "common", type: "FIX", desc: "🪧 3D 테이블 가운데 안내판이 맞은편 사람 얼굴을 가리지 않게 — 얼굴 아래로 알아서 내려가요 (23종)" },
      { game: "common", type: "IMPROVE", desc: "⚡ 느린 휴대폰에서 3D 화질 조절이 수십 초 → 몇 초 만에 끝나 시작 직후 버벅임이 짧아졌어요" },
      { game: "common", type: "IMPROVE", desc: "🃏 3D 인물이 손패를 두 손으로 쥐고, 빈손은 테이블 위에 올려요 — 허공에 뜬 손 없음 (8종)" },
      { game: "common", type: "FEAT", desc: "🎭 인물마다 성격 — 뚫어지게 보는·수줍은·두리번·집중·멍때림·산만, 시선과 버릇이 달라요 · 👀 눈도 조금 더 크게" },
      { game: "common", type: "IMPROVE", desc: "💬 말풍선에 말한 사람 이름표·좌석색 테두리, 말하는 순간 머리 뒤에 같은 색 후광 — 누가 말했는지 바로 보여요 (26종)" },
      { game: "common", type: "FEAT", desc: "🗣️ 3D 인물이 환호·놀람·웃음·좌절할 때 한마디 — 성격마다 대사·목소리 높이·말투가 달라요 (효과음 음소거를 따라요)" },
      { game: "common", type: "FEAT", desc: "🏛️ 3D 배경을 고풍스럽게 — 실내는 다마스크 벽지·판넬 벽·금박 액자 유화·커튼·촛대, 야외는 돌길·난간·가로등·돌 화분 (19종)" },
      { game: "common", type: "IMPROVE", desc: "📱 휴대폰에서 이름표·말풍선이 더 크게, 옆자리 말풍선은 화면 안으로 당기고 말한 사람까지 같은 색 선으로 이어요 · 🔇 소리를 꺼도 한마디가 말풍선으로" },
      { game: "common", type: "FIX", desc: "🎨 말풍선 이름 탭 글자가 밝은 좌석색(초록 등)에서 안 보이던 문제, 밝은 창문 앞 보조 이름표가 흐리던 문제 수정" },
      { game: "love-letter", type: "FIX", desc: "🏁 라이트 모드 결과 화면에서 플레이어 이름이 어두운 배경에 묻혀 안 보이던 문제 수정" },
      { game: "for-sale", type: "FIX", desc: "🏁 라이트 모드 결과 표의 이름·점수가 어두운 배경에 묻혀 안 보이던 문제 수정" },
      { game: "five-cucumbers", type: "FIX", desc: "🏁 라이트 모드 결과 표의 이름이 어두운 배경에 묻혀 안 보이던 문제 수정" },
    ],
  },
  {
    version: "v1.97.0",
    releaseDate: "2026-10-23",
    title: "💎 스플렌더 대결 — 판은 반듯하게, 보석만 3D로",
    changes: [
      { game: "splendor-duel", type: "IMPROVE", desc: "📐 보석판 기울기를 없앴어요 — 판은 반듯하게 놓이고 나무 테두리·홈은 그대로" },
      { game: "splendor-duel", type: "IMPROVE", desc: "✨ 보석만 진짜 3D로 — 깎인 면이 빛을 받아 반짝이며 살짝 흔들려요. 모양(삼각·육각·직사각…)은 2D와 같아 색 구분도 그대로" },
    ],
  },
  {
    version: "v1.96.0",
    releaseDate: "2026-10-23",
    title: "⌨️ 프리즘파이브 — 기본 공격 추가, 스킬 쿨타임 절반, 모든 단축키 한눈에",
    changes: [
      { game: "prism-five", type: "FEAT", desc: "👊 약공격 체인 5~6연격, 띄운 뒤 K 추가타, H 견제기(검기·전격 잽·권총·암석파·물방울) — 비용·쿨타임 없음" },
      { game: "prism-five", type: "IMPROVE", desc: "⏱️ 스킬 쿨타임 절반 이하로 단축 (가장 긴 스킬도 5초)" },
      { game: "prism-five", type: "FEAT", desc: "⌨️ 룰북·메뉴·게임 중 ? / F1(모바일 ⌨️)에서 모든 단축키 표 보기, M으로 소리 끄기" },
    ],
  },
  {
    version: "v1.95.0",
    releaseDate: "2026-10-23",
    title: "🔥⚡🛠️🪨🌊 프리즘파이브 — 다섯 히어로가 완전히 다른 캐릭터로",
    changes: [
      { game: "prism-five", type: "FEAT", desc: "🎭 같은 슈트 5색 대신 블레이즈·볼트·아이언·테라·세이렌 — 투구·후드·고글·돌가면·포니테일로 실루엣부터 달라요" },
      { game: "prism-five", type: "FEAT", desc: "🔥 고유 규칙 — 열기 오버히트 · 전하 연쇄 번개 · 탄창 재장전 · 돌 피부 · 물방울 표식, 화면 왼쪽 위에 게이지로 표시" },
      { game: "prism-five", type: "FEAT", desc: "🌀 스킬 15개 전부 새로 — 불길 돌진, 등 뒤 순간이동, 뇌전 카운터, 자동 포탑·유도 미사일·실드 드론, 바위 기둥, 공명 폭발" },
      { game: "prism-five", type: "IMPROVE", desc: "🤖 합체 로봇은 그랜드 오리온, 5인 합동기는 오버드라이브 노바로 새 이름" },
    ],
  },
  {
    version: "v1.94.1",
    releaseDate: "2026-10-23",
    title: "👮 시티 체이스 — 경찰관이 건물에 안 가려져요",
    changes: [
      { game: "city-chase", type: "IMPROVE", desc: "👮 경찰관이 교차로 안쪽에 서서 앞 건물에 가려지지 않고, 더 커진 몸에 빛나는 형광 조끼 + 머리 위 표식이 붙어 어디 있는지 바로 보여요" },
    ],
  },
  {
    version: "v1.94.0",
    releaseDate: "2026-10-23",
    title: "💎 스플렌더 대결 — 보석을 판에서 집어 올려 가져가요",
    changes: [
      { game: "splendor-duel", type: "IMPROVE", desc: "✋ 보석을 가져가면 입체 판의 홈에서 쏙 들려 올라 잠깐 반짝인 뒤, 가져간 사람의 자리로 날아가요 (두루마리·능력으로 가져갈 때도)" },
    ],
  },
  {
    version: "v1.93.1",
    releaseDate: "2026-10-23",
    title: "🔦 시티 체이스 — 경찰 수색이 더 화려하게",
    changes: [
      { game: "city-chase", type: "IMPROVE", desc: "🔦 수색하면 탐조등 → 건물 스캔 → 충격파·파편 → 결과 도장 순서로 터지고 카메라가 다가가 흔들려요 — 🚓 빨강·파랑, 🚁 넓은 서치라이트" },
    ],
  },
  {
    version: "v1.93.0",
    releaseDate: "2026-10-23",
    title: "🦸 신규 게임 섬광전대 프리즘파이브 — 변신! 콤보로 졸개를 쓸고 거대 로봇으로 괴인을 벤다",
    changes: [
      { game: "prism-five", type: "FEAT", desc: "🦸 전대물 횡스크롤 액션 — 레드·블루·옐로·그린·핑크 5인 중 선택, 스테이지 5개 · 졸개 7종 · 괴인 보스 5명" },
      { game: "prism-five", type: "FEAT", desc: "💥 약공격 체인 → 띄우기 → 점프 추격 공중 콤보, 스킬 캔슬, 필살기 컷인, 팀 어시스트·5인 합체포" },
      { game: "prism-five", type: "FEAT", desc: "🤕 경직·휘청·다운·벽꽝·지면 바운드 피격 모션, 보스 브레이크 게이지, 저스트 회피 시 섬광 회피 슬로 모션" },
      { game: "prism-five", type: "FEAT", desc: "🤖 보스를 쓰러뜨리면 거대화 → 프리즘 킹로보 합체, 체력 25% 아래에서 필살 섬광 일도양단으로 마무리" },
    ],
  },
  {
    version: "v1.92.0",
    releaseDate: "2026-10-23",
    title: "🎙️ 신규 게임 큐플레이 — 8가지 퀴즈 게임을 이어서 겨루는 퀴즈 파티",
    changes: [
      { game: "qplay", type: "FEAT", desc: "신규 게임 🎙️ 큐플레이 — 2~8명이 각자 기기로 모여 미니 퀴즈 게임 3/5/8개를 이어서 겨루는 실시간 퀴즈 파티, AI 봇 Lv.1~10" },
      { game: "qplay", type: "FEAT", desc: "⭕❌ OX 서바이벌·📜 속담 이어 말하기·🀄 사자성어·🤪 넌센스·🧠 상식·🔤 초성 퀴즈 — 먼저 맞힐수록 점수가 커요" },
      { game: "qplay", type: "FEAT", desc: "🧗 올라올라(각자 계산 문제로 10층까지) · 🚀 미사일(먼저 맞히면 한 명을 골라 발사, 하트 0이면 탈락)" },
    ],
  },
  {
    version: "v1.91.0",
    releaseDate: "2026-10-23",
    title: "🪵 스플렌더 대결·가운데땅의 대결 보드에 살짝 입체감(2.5D)",
    changes: [
      { game: "splendor-duel", type: "IMPROVE", desc: "💎 보석판이 테이블 위 나무 판처럼 살짝 기울고 두께가 생겼어요 — 보석은 홈에 앉아 그림자를 드리우고, 고르면 쏙 들려요" },
      { game: "lotr-duel", type: "IMPROVE", desc: "🗺️ 가운데땅 지도가 살짝 뒤로 눕고, 지역 명패는 그 위에 그림자와 함께 똑바로 서 있어요 — 글씨는 2D 그대로 또렷하게" },
    ],
  },
  {
    version: "v1.90.0",
    releaseDate: "2026-10-23",
    title: "🧑‍🎤 3D 캐릭터마다 얼굴형·체격이 달라요 — 프로필 사진도 내 캐릭터로",
    changes: [
      { game: "common", type: "IMPROVE", desc: "💪 캐릭터마다 체격(아담한·슬림·보통·어깨 넓은)과 얼굴형(계란형·V라인·동글동글·각진 턱선)이 달라요" },
      { game: "common", type: "IMPROVE", desc: "👁️ 눈매 4종(사슴눈·여우눈·강아지눈·무쌍)과 짝이 맞는 눈썹, 콧대·코끝 음영, 윗입술·아랫입술이 나뉜 입술, 눈밑 점·주근깨 — '직접 꾸미기'에서도 골라요" },
      { game: "common", type: "FEAT", desc: "🖼️ 고른 3D 캐릭터의 얼굴이 프로필 사진(상단 바·프로필·내 구독)과 '내 3D 캐릭터' 버튼에 떠요 — 업로드한 사진과 둘 중 골라 쓸 수 있어요" },
    ],
  },
  {
    version: "v1.89.0",
    releaseDate: "2026-10-23",
    title: "🦹 시티 체이스 3D — 내가 도둑이 되어 도시를 털고 숨어요",
    changes: [
      { game: "city-chase", type: "IMPROVE", desc: "👀 낮은 상가 건물·큰 이름표·땅에 칠한 감시 구역으로 한눈에 읽혀요 — 🗺️ 탑뷰(2.5D) 버튼으로 위에서 내려다보기도 돼요" },
      { game: "city-chase", type: "FEAT", desc: "🏃 건물을 탭하면 도둑이 달려가 문으로 들어가 💰 털고, 골목 쓰레기통 뒤에 숨어요 — 이미 턴 곳엔 🚧 폴리스 라인, 누르면 🚨 경보" },
      { game: "city-chase", type: "FEAT", desc: "🚓 경찰차·👮 경찰관·🚁 헬기로 수사(규칙은 그대로) — 탐조등으로 건물을 비추고, 잡히면 🔗 수갑 철컥!" },
    ],
  },
  {
    version: "v1.88.0",
    releaseDate: "2026-10-23",
    title: "🖼️ 스플렌더 대결·가운데땅의 대결은 다시 2D 보드로",
    changes: [
      { game: "splendor-duel", type: "IMPROVE", desc: "💎 보석판을 3D에서 원래의 2D 나선 보드로 되돌렸어요 — 한눈에 읽기 쉬운 쪽이 더 낫다는 의견 반영" },
      { game: "lotr-duel", type: "IMPROVE", desc: "🗺️ 가운데땅 지도를 3D에서 원래의 2D 지도로 되돌렸어요 — 지역·유닛 수를 바로 읽을 수 있어요" },
    ],
  },
  {
    version: "v1.87.0",
    releaseDate: "2026-10-22",
    title: "💃 3D 캐릭터가 손까지 자연스럽게 — 캐릭터 목록에서 골라요",
    changes: [
      { game: "common", type: "FEAT", desc: "📋 프로필에서 K-pop 캐릭터 12명 목록 중 선택 — 다른 사람과 같은 캐릭터도 OK, 세부는 '직접 꾸미기'로" },
      { game: "common", type: "IMPROVE", desc: "🤲 말할 때 손바닥을 펴는 제스처, 응원 주먹 펌프, 손 흔들기, 손가락 톡톡 — 손목·손가락이 움직이고 동작이 스프링처럼 부드럽게 이어져요" },
      { game: "common", type: "IMPROVE", desc: "👀 반짝이는 애니 눈, 머릿결 광택 링, 따뜻한 피부 톤과 부드러운 외곽선, 자연스러운 눈 깜빡임·시선 이동" },
    ],
  },
  {
    version: "v1.86.0",
    releaseDate: "2026-10-22",
    title: "🧑‍🎤 3D 게임 캐릭터가 K-pop 아이돌로 — 내 캐릭터도 고를 수 있어요",
    changes: [
      { game: "common", type: "IMPROVE", desc: "👩‍🎤 3D 테이블 사람들이 예쁜 K-pop 여자·잘생긴 K-pop 남자로 — 시스루뱅·허쉬컷·포니테일, 쉼표머리·가르마펌·댄디컷, 애교살·블러셔·틴트" },
      { game: "common", type: "FEAT", desc: "🎨 프로필·방 입장 화면에서 내 3D 캐릭터 고르기 — 성별·헤어·머리색·피부톤·옷·입술·안경, 3D 미리보기로 바로 확인" },
      { game: "common", type: "FEAT", desc: "👀 고른 캐릭터가 같은 방 다른 사람의 3D 테이블에 그대로 보여요 (게스트도 가능, 로그인하면 다른 기기에서도 유지)" },
    ],
  },
  {
    version: "v1.85.0",
    releaseDate: "2026-10-22",
    title: "🕵️ 쿠 — 의심·방어 선택이 화면 아래로, 남은 초도 보여요",
    changes: [
      { game: "coup", type: "IMPROVE", desc: "⬇️ 의심·방어 팝업 대신 화면 하단 패널 — 테이블을 가리지 않고 내 카드·코인을 보면서 바로 결정" },
      { game: "coup", type: "IMPROVE", desc: "⏱️ 남은 시간을 숫자로 표시, 10초로 단축 — 3초 남으면 빨갛게 깜빡이고 0초면 자동 패스" },
    ],
  },
  {
    version: "v1.84.0",
    releaseDate: "2026-10-21",
    title: "✨ 5 오이 플레이어가 이목구비 뚜렷한 미남·미녀로",
    changes: [
      { game: "five-cucumbers", type: "IMPROVE", desc: "👩 여성은 아몬드 눈매·아이라인·속눈썹·립스틱·블러셔와 긴 웨이브/단발/포니테일, 귀걸이" },
      { game: "five-cucumbers", type: "IMPROVE", desc: "👨 남성은 각진 턱선·짙은 눈썹과 쉼표머리/가르마/크롭 — 매끈한 얼굴형, 큰 눈동자 하이라이트, 표정·깜빡임 그대로" },
    ],
  },
  {
    version: "v1.83.0",
    releaseDate: "2026-10-21",
    title: "⚫ 알까기 — 떨어뜨리면 한 번 더, 횟수를 방장이 정해요",
    changes: [
      { game: "alkkagi", type: "FEAT", desc: "🔥 방 만들 때 '떨어뜨리면 한 번 더' 보너스 횟수 선택 — 끔·1·2·3·5회(기본 2회), 게임 중 상단에 표시" },
    ],
  },
  {
    version: "v1.82.0",
    releaseDate: "2026-10-21",
    title: "🥒 5 오이 3D 플레이어가 진짜 사람처럼",
    changes: [
      { game: "five-cucumbers", type: "IMPROVE", desc: "🧑 어른 비율의 사실적인 사람으로 — 코·귀·눈동자·입술이 있는 얼굴, 자연스러운 머리카락, 손가락, 의자에 앉은 다리와 신발" },
      { game: "five-cucumbers", type: "IMPROVE", desc: "👕 옷감·피부 질감, 숨 쉬는 몸, 테이블에 팔을 얹은 자세, 팔짱·박수 동작도 어른 체형에 맞게" },
    ],
  },
  {
    version: "v1.81.0",
    releaseDate: "2026-10-21",
    title: "🎙️ 갓생 플래너 브이로그 — 한국 출연자·목소리",
    changes: [
      { game: "god-life-planner", type: "IMPROVE", desc: "🎬 하루 재생 영상을 동아시아 출연자 실사 클립으로 교체, 탈진·번아웃 전용 장면(책상에 엎드려 잠듦) 추가" },
      { game: "god-life-planner", type: "FEAT", desc: "🎙️ 브이로거 내레이션 — 블록마다 한국어 목소리로 하루를 이야기하고, 다 말한 뒤 다음 장면으로. 🎙️ 버튼으로 켜고 끄기" },
      { game: "god-life-planner", type: "IMPROVE", desc: "📹 브이로그 연출 — 손떨림 카메라·필름 색감·그레인, 📍 장소 태그, VLOG 인트로, 좋아요·구독 아웃트로" },
    ],
  },
  {
    version: "v1.80.0",
    releaseDate: "2026-10-21",
    title: "🧊 24개 게임 3D — 카드·보드 게임 테이블과 입체 보드",
    changes: [
      { game: "bang", type: "FEAT", desc: "🤠 황야 술집 마당 — 카우보이들이 차례대로 앉아 총알 체력·장착 카드가 보이고, 사람을 눌러 뱅! 대상 지목" },
      { game: "no-thanks", type: "FEAT", desc: "🎷 재즈 라운지 — 경매 카드에 칩이 쌓이고 노 땡스!면 칩이 날아가요. 비밀 모드에선 남의 칩이 닫힌 지갑" },
      { game: "for-sale", type: "FEAT", desc: "🏙️ 노을 진 옥상 경매 — 실제 부동산 그림 카드, 입찰 동전 팟, 2단계엔 낸 카드가 한꺼번에 뒤집혀요" },
      { game: "love-letter", type: "FEAT", desc: "💌 궁정 응접실 — 낸 카드가 줄지어 눕고, 경비병 추측·남작 대결이 말풍선과 동작으로" },
      { game: "rat-a-tat-cat", type: "FEAT", desc: "🐱 달빛 다락방 — 엎은 카드 4장, 버림 더미, 랫어탯캣! 외침과 종료 때 모든 카드 공개" },
      { game: "five-cucumbers", type: "FEAT", desc: "🥒 텃밭 옆 테이블 — 낸 카드가 가운데로 날아오고 먹은 오이가 진짜 오이로 쌓여요" },
      { game: "telepathy", type: "FEAT", desc: "📡 고요한 명상실 — 말없이 손을 얹고, 내려는 사람이 손을 들고, 실수하면 붉은 충격파" },
      { game: "show-me-the-coin", type: "FEAT", desc: "🎤 네온 금고 스튜디오 — 가림판 뒤 숫자 코인, 개수 공개 때 엎은 금화, 쇼다운에 값 공개" },
      { game: "love-wins-all", type: "FEAT", desc: "💘 장밋빛 카드 살롱 — 상대 카드는 선언한 1장만 뒤집히고, 하트 칩 더미와 팟" },
      { game: "lost-cities", type: "FEAT", desc: "🏔️ 산악 베이스캠프 — 원정 5줄과 버림 더미·덱을 테이블에서 바로 눌러 진행" },
      { game: "grid-poker", type: "FEAT", desc: "🃏 딥하우스 라운지 — 모두의 5×5 판이 테이블에 공개되고, 이번에 놓은 칸이 빛나요" },
      { game: "destiny-war-39", type: "FEAT", desc: "🌃 네온 옥상 — 예측 팻말(공개 전엔 ✓, 히든은 ❓), 낸 카드가 앞으로 날아오고 데스는 붉은 충격파" },
      { game: "great-legacy", type: "FEAT", desc: "📈 트레이딩 플로어 — 실제 사진 매물, 입찰 코인 더미, 낙찰 자산 카드, 역경매는 붉은 팻말" },
      { game: "hill-of-truth", type: "FEAT", desc: "🕵️ 수사실 원탁 — 가운데 신호등이 판정 색으로 켜지고, 질문 말풍선(히든은 🔒만)" },
      { game: "hanamikoji", type: "FEAT", desc: "🌸 교토 찻집 — 게이샤 7명 줄, 호감 마커가 이긴 쪽으로 미끄러지고 선물·경쟁 제안이 펼쳐져요" },
      { game: "las-vegas", type: "FEAT", desc: "🎰 네온 스트립 — 카지노 6곳 원형 배치, 굴린 주사위가 흩어지고 빛나는 카지노를 눌러 배치" },
      { game: "splendor", type: "FEAT", desc: "💎 보석상 원탁 — 시장 카드·보석 은행·덱을 테이블에서 바로 눌러 구매·예약·가져오기" },
      { game: "splendor-duel", type: "FEAT", desc: "💠 5×5 보석판이 벨벳 위 입체 보석으로 — 같은 규칙으로 칸을 눌러 가져와요" },
      { game: "century", type: "FEAT", desc: "🐪 사막 숙영지 — 수레에 향신료 큐브가 실제로 실리고, 점수 카드를 눌러 완성 (PC 화면)" },
      { game: "summoners-rift", type: "FEAT", desc: "⚔️ 정글 제단 — 챔피언과 아이템, 협곡 더미, 던전에서 몬스터가 하나씩 공개되며 처치·피격 충격파" },
      { game: "mine-of-oblivion", type: "FEAT", desc: "⛏️ 입체 동굴 지뢰밭 — 파인 칸에 숫자, 떠도는 보석, 체스 말이 뛰어 이동, 폭발 충격파" },
      { game: "mine-of-oblivion-2", type: "FEAT", desc: "🧨 같은 입체 지뢰밭에 시한폭탄(남은 틱)·위험 구역·폭발 자국까지 — PC·모바일 모두" },
      { game: "lotr-duel", type: "FEAT", desc: "🗺️ 가운데땅 입체 지도 — 지역별 지형, 원정대 금빛·사우론 검붉은 병력, 성탑 요새, 눌러서 배치·이동" },
      { game: "curling", type: "FEAT", desc: "📺 3D 중계 화면 — 실제 규격 빙판에서 방송 카메라가 날아가는 스톤을 따라가요(조작은 그대로)" },
      { game: "common", type: "IMPROVE", desc: "🖼️ 모두 '2D로' 버튼으로 예전 화면 전환(기기에 저장), 3D를 못 쓰는 기기는 자동 2D, 숨은 정보는 3D에도 비공개" },
    ],
  },
  {
    version: "v1.79.0",
    releaseDate: "2026-10-21",
    title: "📹 갓생 플래너 브이로그 재생 · 남은 시간 표시",
    changes: [
      { game: "god-life-planner", type: "FEAT", desc: "📹 하루 다시 보기가 실제 사람이 찍은 브이로그 영상으로 — 활동마다 다른 실사 클립, REC·시각·채널 표시와 자막" },
      { game: "god-life-planner", type: "FEAT", desc: "⏱ 남은 시간 막대 + 확정·다음 날 버튼에 남은 초 표시, 10초 이하면 빨간 경고와 '시간이 끝나면 어떻게 되는지' 안내" },
      { game: "god-life-planner", type: "IMPROVE", desc: "🔔 목표 고르기·하루 결과에서도 마감 10초 전부터 초침이 울려요" },
    ],
  },
  {
    version: "v1.78.1",
    releaseDate: "2026-10-21",
    title: "📝 패치노트 날짜별 보기",
    changes: [
      { game: "common", type: "IMPROVE", desc: "📝 패치노트를 날짜별 한 장으로 — 같은 날 같은 게임 변경이 많으면 한 줄 요약만 보이고 눌러서 펼쳐요" },
    ],
  },
  {
    version: "v1.78.0",
    releaseDate: "2026-10-21",
    title: "🎧 갓생 플래너 배경음악·효과음",
    changes: [
      { game: "god-life-planner", type: "FEAT", desc: "🎧 전용 BGM 'Morning Routine' — 일렉 피아노·칼림바 로파이 비트, 마지막 날엔 글로켄·플루트가 더해져요" },
      { game: "god-life-planner", type: "FEAT", desc: "🖌️ 활동마다 다른 효과음 — 수면·공부·운동·일·약속·휴식·빈칸·유혹을 칠할 때와 하루 재생 블록마다 그 활동 소리" },
      { game: "god-life-planner", type: "IMPROVE", desc: "🔔 목표 선택·계획 확정·공개·아침 알람·습관 형성·주간 도전·붕괴·마감 10초 초침·승패까지 모든 행동에 소리, 다른 사람 확정도 들려요" },
    ],
  },
  {
    version: "v1.77.0",
    releaseDate: "2026-10-21",
    title: "🧊 달무티·마피아·페루도·아발론·쿠 3D 테이블",
    changes: [
      { game: "dalmuti", type: "FEAT", desc: "👑 왕궁 원탁 — 왕은 왕좌에 왕관, 노예는 두건. 남은 손패는 뒷면 부채꼴, 낸 카드는 가운데로 날아와 쌓이고 패스는 말풍선" },
      { game: "mafia", type: "FEAT", desc: "🌙 마을 회관 — 낮/밤에 따라 창밖과 조명이 바뀌고 밤엔 모두 잠들어요. 채팅은 말풍선, 최후 변론자에게 스포트라이트" },
      { game: "perudo", type: "FEAT", desc: "🎲 해 질 녘 안데스 마당 — 가죽 컵 속 주사위, 내 컵만 살짝 들려 보이고 페루도!/맞아! 땐 모든 컵이 열리며 맞는 눈이 빛나요" },
      { game: "avalon", type: "FEAT", desc: "🏰 카멜롯 원탁 — 엑스칼리버와 원정 트랙, 리더는 기사를 눌러 원정대 선택, 투표 토큰이 뒤집히고 원정 카드가 펼쳐져요" },
      { game: "coup", type: "FEAT", desc: "🗡️ 르네상스 궁정 — 영향력 카드와 금화 더미, 선언·의심·방어가 말풍선과 동작으로, 공격 대상에게 붉은 화살표" },
      { game: "common", type: "IMPROVE", desc: "🖼️ 다섯 게임 모두 헤더 '2D로' 버튼으로 예전 화면 전환(기기에 저장), 끊긴 플레이어는 📴 표시, 3D 미지원 기기는 자동 2D" },
    ],
  },
  {
    version: "v1.76.0",
    releaseDate: "2026-10-21",
    title: "🎬 하이라이트 영상 17개 게임 추가",
    changes: [
      { game: "common", type: "FEAT", desc: "🎬 마피아·아발론·여관 난투·텔레파시 등 17개 게임도 실제 게임 장면 카드 + 마우스오버 하이라이트 영상 — 플레이 가능한 49개 게임 전부" },
    ],
  },
  {
    version: "v1.75.0",
    releaseDate: "2026-10-21",
    title: "🧊 코요테·라이어·말달리자·시티 체이스 3D",
    changes: [
      { game: "coyote", type: "FEAT", desc: "🌵 사막의 밤 모닥불 테이블 — 사람들이 이마 밴드에 카드를 꽂고 둘러앉아요. 선언은 말풍선, 코요테!는 손가락질, 공개 땐 카드가 테이블로" },
      { game: "liar-game", type: "FEAT", desc: "🕵️ 전등 아래 원탁 방 — 설명·채팅이 머리 위 말풍선, 쓰는 중엔 고개 숙여 적고, 공개 땐 라이어에게 붉은 조명과 투표 화살표" },
      { game: "mal-dalli-ja", type: "FEAT", desc: "🐎 데스게임 경기장의 입체 돌판 — 나이트 말 20개, 오아시스 물웅덩이·야자수, 칸마다 깡충 뛰는 이동과 큰 L자 도약" },
      { game: "city-chase", type: "FEAT", desc: "🌃 밤의 입체 도시 — 불 켜진 빌딩, 로터 돌아가는 헬기와 탐조등(감시 구역), 수색하면 빌딩이 들려 흔적·차가 보여요" },
      { game: "common", type: "IMPROVE", desc: "🖼️ 네 게임 모두 헤더의 '2D로' 버튼으로 예전 화면 전환 가능(기기에 저장), 3D를 못 쓰는 기기는 자동으로 2D" },
    ],
  },
  {
    version: "v1.74.0",
    releaseDate: "2026-10-21",
    title: "🎬 갓생 플래너 하루 재생",
    changes: [
      { game: "god-life-planner", type: "FEAT", desc: "🎬 하루 다시 보기 — 결과 화면에서 내 계획이 0시부터 24시까지 한 블록씩 애니메이션으로 재생, 체력·멘탈·트랙이 실시간으로 변해요" },
      { game: "god-life-planner", type: "FEAT", desc: "🔮 계획 미리 재생 — 확정 전에 '이 계획대로 하루 미리 재생', 칸을 바꾸면 영상도 바로 다시 계산돼요" },
      { game: "god-life-planner", type: "IMPROVE", desc: "☀️ 시간대별 하늘·활동별 동작·떠오르는 +수치·붕괴 흔들림, 일시정지·2배속·블록 골라 보기, 모션 줄이기 설정 존중" },
    ],
  },
  {
    version: "v1.73.0",
    releaseDate: "2026-10-21",
    title: "📅 갓생 플래너 — 쉬운 안내와 결과 변화 보기",
    changes: [
      { game: "god-life-planner", type: "FEAT", desc: "🏆 게임 목표 카드 + 지금 내 점수·순위·인생 목표 진행 막대 상시 표시 — 무엇을 위해 하는지 한눈에" },
      { game: "god-life-planner", type: "FEAT", desc: "📌 오늘의 상황 안내 — 이벤트 대처법, 몸살·무기력·숙취, 위험 게이지, 습관 직전·흔들림, 마지막 날 팁" },
      { game: "god-life-planner", type: "FEAT", desc: "📈 결과 화면 '오늘 달라진 점' — 점수·순위 변화, 항목별 증감, 체력·멘탈·트랙 전후, 내일 상태 예고" },
      { game: "god-life-planner", type: "IMPROVE", desc: "🧭 첫날 3단계 사용법, 활동별 효과 설명, 룰북에 상황별 Q&A·이벤트 대처법, 종료 화면 날마다 점수 흐름" },
    ],
  },
  {
    version: "v1.72.0",
    releaseDate: "2026-10-21",
    title: "🎬 로비 카드 하이라이트 영상",
    changes: [
      { game: "common", type: "FEAT", desc: "🎬 PC에서 게임 카드에 마우스를 올리면 실제 플레이 명장면이 재생 — 32개 게임, 체스 체크·젠가 붕괴·코요테 판정 등" },
      { game: "common", type: "IMPROVE", desc: "⚡ 영상은 마우스를 올렸을 때만 받아서 로비 첫 로딩은 그대로 — 휴대폰·움직임 줄이기·데이터 절약 모드에선 사진 유지" },
      { game: "merge-defense", type: "IMPROVE", desc: "🤖 자동 모드를 켜고 끌 때 버튼 아래 알림·효과음·진동 — 색만 보고 헷갈리지 않게, 설정 메뉴는 자동으로 닫혀요" },
    ],
  },
  {
    version: "v1.71.0",
    releaseDate: "2026-10-20",
    title: "🧊 랜덤 합성 디펜스·체스 3D 보드",
    changes: [
      { game: "chess", type: "FEAT", desc: "🧊 3D 체스판이 기본 — 입체 기물, 잡기 파편·화면 흔들림·승진 빛기둥·체크메이트 쓰러짐까지 수마다 3D 이펙트" },
      { game: "chess", type: "IMPROVE", desc: "✨ 광택 흑단·상아 기물과 금 장식, 나뭇결 상감 판 — 검은 기물도 잘 보이게, 헤더 '2D로' 버튼으로 평면 판" },
      { game: "merge-defense", type: "IMPROVE", desc: "🗿 사색의 석상을 흰 대리석 조각상 + 금 상감 흑요석 받침으로 — 갈색 덩어리처럼 보이던 모습 개선" },
      { game: "merge-defense", type: "FEAT", desc: "🧊 내 보드가 3D 입체 디오라마로 — 타워 10종·몬스터 11종 입체 모델, 포탈 소용돌이, 그림자와 조명" },
      { game: "merge-defense", type: "FEAT", desc: "🖼️ 2D로 / 🧊 3D로 버튼 — 기존 평면 보드로 언제든 전환(기기에 기억), WebGL이 없으면 자동으로 2D" },
      { game: "merge-defense", type: "IMPROVE", desc: "✨ 3D 보드 고급화 — 반사광·윤곽광, 자갈길과 연석, 풀숲·꽃, 금 테두리 받침, 돌 패드 문양" },
      { game: "merge-defense", type: "IMPROVE", desc: "⚡ 렉 감소 — 같은 모양끼리 한 번에 그려 몬스터가 많아도 부드럽게, 느린 기기는 해상도 자동 조절" },
    ],
  },
  {
    version: "v1.70.0",
    releaseDate: "2026-10-19",
    title: "🎬 보드게임허브 포스터 개편 — 실제 게임 화면 + 한 줄 카피",
    changes: [
      { game: "common", type: "FEAT", desc: "🎬 게임 카드를 영화 포스터처럼 — 실제 플레이 화면 32종 캡처, 큰 제목과 한 줄 카피, 호버 시 빛 반사·줌" },
      { game: "common", type: "FEAT", desc: "🔃 모든 정렬을 한 번 더 누르면 반대로 — 인기 낮은순, 오래된 업데이트순, 가나다 역순, 인원순·난이도순 ↑↓" },
      { game: "common", type: "FEAT", desc: "🆕 신규만 보기 — 최근 14일 안에 추가된 게임만 골라 보기" },
      { game: "common", type: "IMPROVE", desc: "와르르 타워로 출시된 준비중 '젠가' 카드는 허브에서 숨김" },
    ],
  },
  {
    version: "v1.69.0",
    releaseDate: "2026-10-19",
    title: "🥌 컬링 파티 — 처음 해도 쉽게: 그림 안내 · 코치 · 초보 도우미",
    changes: [
      { game: "curling", type: "FEAT", desc: "🔰 첫 판에 그림 안내 6장(목표·던지기·쓸기·점수·해머·주의) — 🔰 안내 버튼으로 언제든 다시" },
      { game: "curling", type: "FEAT", desc: "💬 코치 말풍선 — 첫 조준, 첫 쓸기, 첫 점수 계산, 호그 미달처럼 규칙이 필요한 순간에 한 번씩 알려줘요" },
      { game: "curling", type: "FEAT", desc: "🔰 초보 도우미(방 옵션) — 힘 모을 때 실제로 휘는 길과 멈출 자리, 지금 점수 나는 스톤에 번호" },
      { game: "curling", type: "IMPROVE", desc: "📖 룰북을 처음 해요(그림) · 전체 규칙 · 용어 사전 22개 탭으로, 조준 중 '지금 끝나면 누가 몇 점' 칩" },
    ],
  },
  {
    version: "v1.68.1",
    releaseDate: "2026-10-19",
    title: "🥌 컬링 AI 스킵 콜 · ♟️ 체스 시간 판정 수정",
    changes: [
      { game: "chess", type: "FIX", desc: "⏱️ 마지막 순간에 둔 수와 시간 패가 두 화면에서 다르게 판정되던 문제 — 이제 양쪽이 같은 순서로 처리해요" },
      { game: "chess", type: "FIX", desc: "🤔 시계가 있는 판에서 오래 생각하면 '봇으로 바꿀까요?' 투표가 뜨던 문제 — 무제한 판에서만 3분 뒤에" },
      { game: "chess", type: "FIX", desc: "대기실을 열자마자 고른 시간·색이 되돌아가던 문제 수정" },
      { game: "curling", type: "IMPROVE", desc: "🤖 봇 팀원의 스킵 콜이 손 떨림 없는 '의도한 샷'으로 — 판단력은 레벨만큼(Lv.1 콜은 자주 틀리고 Lv.7+는 거의 정확)" },
      { game: "curling", type: "FEAT", desc: "🙈 AI 콜 숨기기 — 하우스를 직접 읽고 싶으면 내 화면에서만 봇 콜을 끌 수 있어요(사람 팀원 콜은 그대로)" },
    ],
  },
  {
    version: "v1.68.0",
    releaseDate: "2026-10-18",
    title: "♟️ 신규 게임 체스 — 정통 FIDE 규칙 + 수마다 이펙트",
    changes: [
      { game: "chess", type: "FEAT", desc: "신규 게임 ♟️ 체스 — 캐슬링·앙파상·프로모션·스테일메이트·3회 반복·50수·기물 부족까지 국제 규칙 그대로, AI 봇 Lv.1~10" },
      { game: "chess", type: "FEAT", desc: "⏱️ 체스 시계 1+0 ~ 30+0(증초 포함)과 시간 패, 🤝 무승부 제안 · ↩️ 무르기 · 🏳️ 기권, 방장이 색·시간 선택" },
      { game: "chess", type: "FEAT", desc: "✨ 이동 이펙트 — 잔상 슬라이드, 나이트 점프, 잡기 파편, 캐슬링 금빛 궤적, 앙파상 소용돌이, 승진 빛기둥, 체크 공격선, 체크메이트 충격파" },
      { game: "chess", type: "FEAT", desc: "📜 기보(SAN) 되감기 보기·PGN 복사, 끌어서 놓기/눌러서 두기, 판 테마 3종, 🎻 BGM과 수 종류별 효과음" },
    ],
  },
  {
    version: "v1.67.0",
    releaseDate: "2026-10-18",
    title: "🥌 컬링 파티 — 기다리는 동안 콜·예측, 색약도 구분되는 스톤",
    changes: [
      { game: "curling", type: "FEAT", desc: "📣 스킵 콜 — 팀원이 시트를 탭해 🎯 여기 / 🛡️ 가드 / 💥 쳐내를 표시, 봇 팀원은 자기가 던질 샷을 콜해줘요" },
      { game: "curling", type: "FEAT", desc: "🔮 남의 투구 예측 — 하우스에 남을지 찍고 맞히면 +1, 결과 화면에 예언왕" },
      { game: "curling", type: "IMPROVE", desc: "6명 이상이면 팀당 스톤 기본 8개(1인 엔드당 2번 이상), 스톤 수 버튼에 1인 투구 수 표시" },
      { game: "curling", type: "IMPROVE", desc: "🎨 팀 기호(● ◆ ▲ ■ ★ ✚)를 크게, 뚜껑 밝기에 맞춘 대비 색으로 — 적록색약에서도 바로 구분, 미니맵도 모양으로" },
    ],
  },
  {
    version: "v1.66.1",
    releaseDate: "2026-10-18",
    title: "⚫ 알까기 대전 — 부딪힐 때 쾅!",
    changes: [
      { game: "alkkagi", type: "FEAT", desc: "💥 알끼리 부딪히면 섬광·충격파 고리·불꽃과 함께 탁!/딱!/쾅! — 세게 칠수록 크게, 맞은 알은 튀어 오르고 화면이 흔들려요" },
      { game: "alkkagi", type: "FEAT", desc: "센 충돌엔 잠깐 멈칫하는 손맛, 판 밖으로 떨어진 알은 바닥에서 먼지가 피어올라요" },
      { game: "alkkagi", type: "IMPROVE", desc: "💥 쾅!은 알을 떨어뜨린 충돌에만 — 폭발 모양·멈칫·묵직한 소리, 그냥 센 충돌은 딱!까지" },
      { game: "alkkagi", type: "IMPROVE", desc: "📱 작은 화면에서도 탁/딱/쾅 글자가 잘 보이게 최소 크기 보장, 색 말고 모양(속도선·폭발)으로도 구분" },
    ],
  },
  {
    version: "v1.66.0",
    releaseDate: "2026-10-18",
    title: "🥌 신규 게임 컬링 파티 — 다 같이 쓸어!",
    changes: [
      { game: "curling", type: "FEAT", desc: "신규 게임 🥌 컬링 파티 — 진짜 컬링 규칙(엔드·해머·호그 라인·프리 가드 존)으로 2~8인 팀전/개인전 · AI 봇과 바로" },
      { game: "curling", type: "FEAT", desc: "🧹 스톤이 가는 동안 우리 팀 모두 연타로 쓸기 — 더 멀리·더 곧게, 상대도 티 라인을 넘으면 쓸어서 밀어내기" },
      { game: "curling", type: "FEAT", desc: "🎉 엔드마다 파티 스톤 1개 — 💣 폭탄 · 🐘 묵직이 · 🍯 끈끈이 · 🌀 회오리 · 👻 유령 · 🧲 자석" },
      { game: "curling", type: "FEAT", desc: "📺 중계처럼 스톤을 따라가는 카메라, 엔드별 점수표, 버튼·더블 테이크아웃 해설과 리액션" },
    ],
  },
  {
    version: "v1.65.0",
    releaseDate: "2026-10-18",
    title: "⚫ 신규 게임 알까기 대전 — 3D 바둑판에서 알 튕기기",
    changes: [
      { game: "alkkagi", type: "FEAT", desc: "신규 게임 ⚫ 알까기 대전 — 3D 바둑판에서 내 알을 튕겨 상대 알을 판 밖으로! 마지막까지 알이 남으면 승리, 2~4인 · AI 봇과 바로" },
      { game: "alkkagi", type: "FEAT", desc: "🎯 알을 꾹 눌러 새총처럼 당겼다 놓기 — 화살표·점선 조준, 상대 알을 떨어뜨리면 🔥 한 번 더 (최대 3번)" },
      { game: "alkkagi", type: "FEAT", desc: "모든 기기가 똑같이 계산하는 물리 — 딱 부딪치고 판 아래로 굴러떨어져요 · 👑 왕알 모드, 알 개수·단판/3판 선택" },
    ],
  },
  {
    version: "v1.64.2",
    releaseDate: "2026-10-18",
    title: "🪵 신규 게임 와르르 타워 — 3D 나무 탑에서 블록 빼기",
    changes: [
      { game: "wobble-tower", type: "FEAT", desc: "신규 게임 🪵 와르르 타워 — 18층 3D 나무 탑에서 블록을 빼서 꼭대기에 올리는 2~6인 균형 게임, 무너뜨린 사람이 패배 · AI 봇과 바로" },
      { game: "wobble-tower", type: "FEAT", desc: "✋ 탑의 블록을 직접 잡고 당기거나 밀어서 빼는 손맛 — 빠르면 긴장도↑, 🔒 걸리면 기다리기, 남이 빼는 모습도 실시간으로" },
      { game: "wobble-tower", type: "IMPROVE", desc: "🙈 리액션이 탑을 가리지 않게 — 좌우 가장자리에서만 떠오르고 연타는 ×n으로 묶음, 빼는 사람 화면엔 작게 모서리에만" },
      { game: "wobble-tower", type: "FEAT", desc: "👀 남의 차례에도 할 일 — 🔮 버틴다/무너진다 예측(예언 점수), 👏😱🤫😂🙏 리액션, 💨 입김으로 탑 흔들기(화면만), 봇도 함께 관전" },
      { game: "wobble-tower", type: "IMPROVE", desc: "📡 남이 빼는 블록이 뚝뚝 끊기지 않게 — 받은 움직임 사이를 부드럽게 이어 그리고, 잠깐 늦으면 직전 속도로 이어가요" },
      { game: "wobble-tower", type: "FEAT", desc: "🌊 층마다 휘며 흔들리는 탑, 상할수록 크게 숨쉬고 무너질 땐 물리 엔진으로 블록이 우르르 · 단판/3판, 🏅 마지막 건축가" },
    ],
  },
  {
    version: "v1.64.1",
    releaseDate: "2026-10-18",
    title: "🍽️ 기억의 만찬 — 빈 접시 숨김 · 사람 같은 봇 배치",
    changes: [
      { game: "memory-feast", type: "IMPROVE", desc: "🙈 빈 접시를 더는 표시하지 않아요 — 상대가 놓은 자리가 드러나던 문제 수정, 빈 접시가 섞이면 매칭 실패" },
      { game: "memory-feast", type: "IMPROVE", desc: "🤖 봇이 쌓기·상대 접시 합류·새 접시를 섞어서 배치하고, 배치 차례는 더 빨리 둬요 · 어려움 1개씩은 16라운드로 단축" },
      { game: "memory-feast", type: "FIX", desc: "업데이트 전 화면으로 들어온 상대가 있으면 게임을 시작하지 않고 새로고침 안내를 보여줘요(규칙이 어긋나는 문제 방지)" },
    ],
  },
  {
    version: "v1.64.0",
    releaseDate: "2026-10-18",
    title: "🏰 랜덤 합성 디펜스 — 석상 타워 2종 + 모바일 알림 정리",
    changes: [
      { game: "merge-defense", type: "FEAT", desc: "🧱 설치 칸 확장 — 순환로·중앙 광장 15→20칸, 8자 교차로 12→16칸, 마름모 요새 13→20칸(칸 크기 조금 작게) · 몬스터 체력도 그만큼 강화" },
      { game: "merge-defense", type: "IMPROVE", desc: "🤝 초반 짝 보정 — W5까지 소환이 가끔 짝 없는 유닛과 같은 종류로 나와요(10종이 돼도 첫 합성이 늦어지지 않게)" },
      { game: "merge-defense", type: "FEAT", desc: "🗽 횃불의 여신(가장 긴 사거리·화상, 해방: 주변 기절 빨리 풀림)과 🗿 사색의 석상(튼튼한 몬스터 노림·묵직한 한 방, 지혜: 주변 치명타 +5%p) 추가" },
      { game: "merge-defense", type: "IMPROVE", desc: "📜 모바일에서는 보드 가운데 알림 대신 옆의 접이식 알림 기록으로 — 보스 웨이브만 아래쪽 작은 띠 + 테두리 빛 + 진동" },
      { game: "merge-defense", type: "IMPROVE", desc: "💰 유닛을 고르면 소환 옆에 큰 판매 버튼 — 도박으로 뽑은 유닛은 환급 0인 이유도 표시" },
      { game: "merge-defense", type: "IMPROVE", desc: "🤖 자동 모드는 한 번 누르면 바로 켜기/끄기, 설정은 옆의 ▾ · 타워 이름을 타워 색 칩으로 강조" },
    ],
  },
  {
    version: "v1.63.0",
    releaseDate: "2026-10-17",
    title: "🍽️ 기억의 만찬 — 토큰 1개씩 모드",
    changes: [
      { game: "memory-feast", type: "FEAT", desc: "🪙 토큰 방식 선택 — 기본 '1개씩'(매 라운드 1개, 접시 16~25개·12~20라운드), 원작의 늘어나는 토큰도 그대로 선택 가능" },
    ],
  },
  {
    version: "v1.62.0",
    releaseDate: "2026-10-16",
    title: "🍽️ 기억의 만찬 — 한 끗 차이 단계 + 사람처럼 잊는 봇",
    changes: [
      { game: "memory-feast", type: "FEAT", desc: "🔔 한 끗 차이 단계 — 같은 쌍이 떨어져도 바로 끝나지 않고 총합 ±1 → ±2까지 짝으로 인정, 점수가 뒤진 쪽부터 맞혀요" },
      { game: "memory-feast", type: "IMPROVE", desc: "🤖 봇이 더는 접시의 실제 값을 보지 않아요 — 본 것만 기억하고 레벨에 따라 잊어버려서 훨씬 덜 강해졌어요" },
    ],
  },
  {
    version: "v1.61.0",
    releaseDate: "2026-10-15",
    title: "🏰 랜덤 합성 디펜스 — 새 타워 3종·새 몬스터 2종·전체 상향",
    changes: [
      { game: "merge-defense", type: "FEAT", desc: "새 타워 💣 대포(범위 포격·연쇄 폭발) · ☀️ 성기사(큰 몬스터 특효·심판·성역) · 🌪️ 바람(초고속 연타·토네이도), 각 스킬 4개" },
      { game: "merge-defense", type: "FEAT", desc: "새 몬스터 🛡️ 철갑기사(기절·밀치기 면역, W12~) · 🧙 주술사(주변 몬스터 치유, W8~)" },
      { game: "merge-defense", type: "IMPROVE", desc: "모든 타워 공격력 +15%, 몬스터 체력 곡선 재조정 · 상대 미니맵에 큰 스킬 발동·영웅 이상 진화 표시" },
    ],
  },
  {
    version: "v1.60.0",
    releaseDate: "2026-10-15",
    title: "🏰 랜덤 합성 디펜스 — 등급별 타워 스킬 20종",
    changes: [
      { game: "merge-defense", type: "FEAT", desc: "✨ 타워 스킬 — 영웅·전설 등급에서 열리는 스킬 10종(빙결·감전 기절, 한파, 화상·전염, 취약·부식, 충격파, 처형), 신화는 강화" },
      { game: "merge-defense", type: "IMPROVE", desc: "몬스터 기절·화상·취약 표시, 스킬 발동·해금 연출, 유닛 정보와 룰북에 스킬 설명 · 후반 몬스터 체력 증가로 난이도 유지" },
      { game: "merge-defense", type: "FEAT", desc: "일반·희귀 스킬 10종 추가 — 속사·출혈·마력 증폭·중력장·냉기·얼음 파편·정전기·전도·잔류 독·쇠약, 처형은 보스에게도 5% 이하에서" },
      { game: "merge-defense", type: "FEAT", desc: "✨ 스킬 이펙트 — 처형 해골·X베기, 빙결 얼음 결정·파편, 감전 낙뢰, 충격파·마법진 등 스킬마다 전용 연출과 효과음(⚙️에서 끄기)" },
    ],
  },
  {
    version: "v1.59.0",
    releaseDate: "2026-10-14",
    title: "🏰 랜덤 합성 디펜스 — 골드로 보내기 + 보낼수록 늘어나는 웨이브 수입",
    changes: [
      { game: "merge-defense", type: "IMPROVE", desc: "⚔️ 보내기가 이제 골드로 — 고른 유닛의 복제본을 상대 길에 보내고 내 유닛은 그대로 남아요(등급이 높을수록 비쌈)" },
      { game: "merge-defense", type: "FEAT", desc: "💰 웨이브 수입 — 보내기·몬스터 구매에 쓴 골드의 10%가 매 웨이브 수입으로 영구 누적, 공격이 곧 투자" },
    ],
  },
  {
    version: "v1.58.0",
    releaseDate: "2026-10-13",
    title: "🏙️ 신규 게임 단어 마천루 — 주제 단어를 쏟아내 3D 탑 쌓기, 🍺 여관 난투 — 직업 9개·새 종족 4개·유닛 75종, 판마다 바뀌는 종족",
    changes: [
      { game: "tavern-brawl", type: "FEAT", desc: "직업 시너지 9개 — 전사·수호자·암살자·마법사·궁수·성직자·광전사·소환사·약탈자, 모든 유닛이 종족+직업 두 가지 시너지" },
      { game: "tavern-brawl", type: "FEAT", desc: "새 종족 🌊 해양 · 😈 악마 · 🌿 숲 · 🧚 요정과 새 유닛 33종(총 75종), 새 키워드 ⚡ 연타" },
      { game: "tavern-brawl", type: "FIX", desc: "전투 중 멈칫하던 렉 개선 — 이펙트가 생길 때마다 하던 셰이더 재컴파일 제거(전투당 35회→0), 화면 그리기 호출 43% 감소" },
      { game: "tavern-brawl", type: "FEAT", desc: "⚡ 롤토체스식 시너지 표 — 항상 떠 있는 종족·직업 표(짧은 설명), 마우스오버로 단계별 효과·보유 유닛·이번 판 유닛 목록" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "여관 등급·새로고침(R)·상점 잠금(F) 버튼을 크게, 보드 7칸·손패 10칸 '꽉 참' 표시" },
      { game: "tavern-brawl", type: "FEAT", desc: "😀 감정표현 8가지 — 아바타 머리 위 말풍선과 동작, 방 모두에게 보임(단축키 1~8), AI 봇도 반응" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "골드·등급업이 한눈에 — 큰 금화와 +/− 표시, 살 수 있을 때 빛나는 등급업 버튼(할인·부족 골드), 3D 유닛 머리 위 등급 별" },
      { game: "tavern-brawl", type: "FEAT", desc: "🧙 내 영웅 아바타 — 탁자를 눌러(또는 WASD) 자유롭게 걷고 점프·춤, 전투에서 이기면 상대 아바타에게 빛 구슬 공격" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "유닛 설명창 — 카드·3D 캐릭터에 마우스를 올리거나 탭하면 능력·종족·직업·시너지, 전투 중 상대 유닛도" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "끌어다 놓아 판매 — 손패·보드 유닛(3D 말 포함)을 화면 아래 💰 막대나 상점으로, 터치는 꾹 눌러 끌기" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "전투가 한눈에 — 공격 전 조준선과 표적, 맞은 쪽의 반격 동작, '공격자 → 대상' 표시" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "캐릭터별 공격·피격 연출 — 베기·할퀴기·물기·화살·불꽃·번개 등 18가지, 원거리는 제자리에서 발사, 몸 재질별 파편과 효과음" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "능력 하이라이트 — 발동한 유닛이 빛나고 능력 피드에 이름·효과 표시, 상점 강화도 표시, 영웅은 3명 중 선택" },
      { game: "tavern-brawl", type: "FEAT", desc: "판마다 종족 10개 중 7개만 상점에 나와 매번 다른 판, 새 유닛 모두 전용 3D 캐릭터" },
      { game: "word-tower", type: "FEAT", desc: "신규 게임 🏙️ 단어 마천루 — 주제가 뜨면 모두 동시에 단어를 입력해 3D 탑을 쌓는 2~8인 실시간 단어 게임, AI 봇과 혼자서도 바로" },
      { game: "word-tower", type: "FEAT", desc: "25개 주제 사전, 단어 1개 = 글자 수만큼 층(최대 4층), 사전에 없는 단어는 다른 플레이어 투표로 심사, 라운드 1등·연승 기록" },
      { game: "word-tower", type: "FEAT", desc: "🎯 정답 모으기 버전 추가 — 계절(4개)·요일(7개)·행성(8개)처럼 정답이 정해진 59개 주제, 실시간 공개·선착순, 끝나면 💡 설명" },
      { game: "word-tower", type: "FEAT", desc: "🗂️ 방 만들 때 주제 카테고리 선택 — 먹거리·생물·지리·한국 문화 등 여러 개 골라 그 안에서만 무작위 출제" },
      { game: "word-tower", type: "IMPROVE", desc: "👥 정답 모으기는 인원이 많을수록 정답이 많은 주제만 출제(7~8명 → 8개 이상), 큰 주제 6개 추가(조선 팔도·장교 계급 등)" },
      { game: "word-tower", type: "FEAT", desc: "🧊 3D 무대 — 단어 블록이 떨어져 쌓이고, 심사에서 거절되면 굴러떨어지고, 1등 탑엔 왕관 · 2D 화면 전환 버튼" },
    ],
  },
  {
    version: "v1.57.0",
    releaseDate: "2026-10-12",
    title: "🍺 신규 게임 여관 난투, 🎭 라이어를 찾아라 — 설명 동시 공개, 아는/모르는 라이어 버전, 더 똑똑해진 AI",
    changes: [
      { game: "tavern-brawl", type: "FEAT", desc: "신규 게임 🍺 여관 난투 — 하스스톤 전장·롤토체스 같은 2~8인 오토배틀러, 동시 상점 + 자동 전투, AI 봇과 혼자서도 바로" },
      { game: "tavern-brawl", type: "FEAT", desc: "유닛 42종·영웅 8명·종족 시너지 6개, 3장 합성 황금 유닛과 발견, 여관 등급업, 유령 대전, 전투 재생·관전" },
      { game: "tavern-brawl", type: "FEAT", desc: "🧊 3D 여관 탁자 — 유닛 48종이 각자 다른 3D 캐릭터로 서서 무기를 휘두르며 싸워요, 2D 화면 전환 버튼" },
      { game: "tavern-brawl", type: "IMPROVE", desc: "타격감 강화 — 도약 공격, 히트스톱, 번쩍임·넉백, 파편·충격파, 큰 피해 숫자, 화면 흔들림, 묵직한 효과음·진동" },
      { game: "liar-game", type: "FEAT", desc: "🎭 아는 라이어 / 🤪 모르는 라이어 두 버전을 방 만들기 첫 화면에서 골라요 — 대기실·게임 화면에도 버전 표시" },
      { game: "liar-game", type: "IMPROVE", desc: "설명은 모두 동시에 몰래 쓰고 전원이 내면 한꺼번에 공개 — 남의 설명을 보고 따라 쓸 수 없어요" },
      { game: "liar-game", type: "IMPROVE", desc: "AI가 사람 말을 알아들어요 — 단어별 연상어 사전과 확률 추리로 Lv.10 라이어 적중 22%→81%, 정답 추리 35%→89%" },
      { game: "liar-game", type: "IMPROVE", desc: "내 제시어를 큼직하게, 라운드 공개·최종 결과에서 시민 제시어와 라이어 제시어를 나란히 비교" },
      { game: "liar-game", type: "IMPROVE", desc: "채팅에 이름을 넣어 추궁하면 AI가 알아듣고, 지목당한 AI는 해명해요" },
    ],
  },
  {
    version: "v1.56.0",
    releaseDate: "2026-10-11",
    title: "📅 신규 게임 갓생 플래너, 🎭 신규 게임 라이어를 찾아라, 🎭 신규 3D 게임 블러프 룰렛, 🎵 27개 게임 맞춤 BGM·효과음, 📡 신규 게임 텔레파시, 🏅 전적 업적·모든 게임 전적 기록, ✏️ 낙서 결투 이어 그리기 인식 개선·붓 커서, 🦈 배고픈 상어 각성·내 빌드",
    changes: [
      { game: "god-life-planner", type: "FEAT", desc: "신규 게임 📅 갓생 플래너 — 하루 8블록을 비공개로 계획하고 동시에 실행하는 자기계발 보드게임, 1인 혼자 하기~6인·AI 봇 지원" },
      { game: "god-life-planner", type: "FEAT", desc: "습관(3일 연속), 탈진·번아웃, 약속 성사, 기회·유혹·이벤트 카드, 비밀 인생 목표·주간 도전, 실시간 체력·멘탈 예측" },
      { game: "liar-game", type: "FEAT", desc: "신규 게임 🎭 라이어를 찾아라 — 제시어를 모르는 라이어 한 명을 설명·토론·투표로 찾는 3~10인 파티 게임, AI 봇과 바로 하기 지원" },
      { game: "liar-game", type: "FEAT", desc: "8개 카테고리·130여 제시어, 바보 모드(라이어도 가짜 제시어), 6지선다/직접 입력 정답 맞히기, 동점 재투표, 라운드 점수제" },
      {
        game: "bluff-roulette",
        type: "FEAT",
        desc: "신규 3D 게임 🎭 블러프 룰렛 — 카드로 거짓말하고 걸리면 6연발 리볼버를 당기는 2~6인 서바이벌, 봇 Lv.1~10 지원",
      },
      {
        game: "bluff-roulette",
        type: "FEAT",
        desc: "3D 살롱 테이블·의심 연출 카메라·💀 해골 모드·살롱 재즈 BGM, 3D 미지원 기기는 2D 테이블로 자동 전환",
      },
      {
        game: "bluff-roulette",
        type: "IMPROVE",
        desc: "카드를 금박 테두리·모서리 표시 디자인으로, 인물을 모자·소품·표정이 있는 신사 캐릭터로 교체 (차례인 사람을 바라보고 방아쇠 때 팔을 듦)",
      },
      {
        game: "bluff-roulette",
        type: "FEAT",
        desc: "방아쇠 8단계 연출(집기·탄창 한 칸·겨누기·공이치기·숨 고르기)과 약실 다이얼, 이모트 8종, 내 캐릭터 고르기, 네온 카지노 카드 테마",
      },
      {
        game: "bluff-roulette",
        type: "IMPROVE",
        desc: "관절형 캐릭터 자세·표정 반응, 카드 날아가기·부드러운 뒤집기, 느린 기기에서 그래픽 자동 낮춤",
      },
      {
        game: "telepathy",
        type: "FEAT",
        desc: "신규 게임 📡 텔레파시 — 말 없이 1~100 카드를 작은 수부터 함께 내는 2~6인 실시간 협력 게임, 봇과 바로 하기 지원",
      },
      {
        game: "telepathy",
        type: "FEAT",
        desc: "꾹 눌러 내기(누르는 동안 ✋ 표시)·0.25초 동시 제출 보정·흐름 시계·⚡ 번뜩임 투표·레벨별 리플레이 타임라인",
      },
      {
        game: "telepathy",
        type: "IMPROVE",
        desc: "게임 안 📖 룰북 추가, ⚡ 번뜩임이 무슨 능력인지(모두 가장 낮은 카드 1장 공개·버림, 하트 안 잃음) 버튼·투표 창에 바로 표시",
      },
      {
        game: "telepathy",
        type: "IMPROVE",
        desc: "✋ 내려는 중 효과 강화(빛나는 자리·가운데 배너), 카드가 놓이면 충격파·불꽃 연출, ⚡로 나온 카드 모아 보기, 자리마다 남은 장수 크게",
      },
      {
        game: "telepathy",
        type: "IMPROVE",
        desc: "실수 순간에 누가 뭘 냈고 누구 손에 뭐가 남았는지 숫자줄로 표시, 🖐 다시 맞추기 설명·요청자 표시, 📜 레벨별 지난 기록 보기",
      },
      {
        game: "telepathy",
        type: "FEAT",
        desc: "잔잔한 앰비언트 BGM 🎐 Quiet Signal, 남은 카드가 나만 있으면 \"바로 내세요\" 알림, 레벨 보상 막대(⚡·❤️·🏆)와 보상 획득 카드",
      },
      {
        game: "telepathy",
        type: "IMPROVE",
        desc: "레벨 막대에 지금까지 받은 점수 표시, 레벨 통과 순간 짧은 축하 음악(실수 없이 통과하면 반짝임 추가)과 +점수 표시",
      },
      {
        game: "telepathy",
        type: "IMPROVE",
        desc: "최종 승리 5초 팡파르, ❤️·⚡ 보상 레벨은 다른 축하 음악, 점수 카운트업, 인원별 최고 기록·경신 표시, 실수 순간 BGM이 어둡고 느려져요",
      },
      {
        game: "telepathy",
        type: "FEAT",
        desc: "🏆 인원별 최고 기록표(점수·레벨)를 첫 화면·결과 화면에 표시, 로그인하면 계정에 저장돼 다른 기기에서도 보여요, 패배 음악 추가",
      },
      {
        game: "telepathy",
        type: "FEAT",
        desc: "최고 기록을 넘는 순간 🆕 전용 팡파르(휘익 → 글로켄 → 금관 \"짜잔\" → 동전 반짝임), 마지막 레벨에서 넘기면 승리 음악 뒤에 울려요",
      },
      {
        game: "telepathy",
        type: "FEAT",
        desc: "🏅 인원별 최고 점수 순위표(사람끼리만 보기 지원, /stats 순위에도 추가), 🤖 나만 카드가 남으면 자동으로 내기 ON/OFF",
      },
      {
        game: "common",
        type: "FIX",
        desc: "아발론·뱅·마피아·하나미코지 등 15개 게임의 승패가 전적에 안 쌓이던 문제 수정 — 이제 모든 게임 결과가 기록돼요",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "전적에 🏅 업적 탭 추가 — 게임마다 첫 승·Lv.10 봇 격파와 특수 조건 업적, 판이 끝나면 새로 딴 업적을 알려줘요",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "그림판 커서가 지금 잉크 색 붓으로 바뀌고, 이어 그릴 수 있는 선 끝에 다가가면 동그라미로 이어질 자리를 알려줘요",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "벽 그리기도 붓 커서·끝점 이어 붙이기 지원, 휴대폰에선 이어 그릴 수 있는 선 끝을 옅은 동그라미로 미리 보여줘요",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "색 팔레트 옆 🖌️ 붓 / ✏️ 연필 버튼으로 마우스 커서 모양 선택(이 브라우저에 기억), 휴대폰 동그라미는 최근 두 선 끝에만",
      },
      {
        game: "ink-duel",
        type: "FIX",
        desc: "마우스를 뗐다가 끝점에서 이어 그린 선도 한 도형으로 인식해요 (세 줄 삼각형 = 로켓, 네 줄 네모 = 모루)",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "🌟 각성 — 4티어 상어를 5단계까지 각성(체력·골드·스킬 쿨타임·배고픔·크기·자석), 단계마다 몸을 감싼 오라가 커지고 5단계엔 왕관",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "내 빌드 — 처음 산 갈래 상어로 상점·진화 선택지를 그 갈래만 보여줘요, 🔄 빌드 다시 고르기로 전체 보기",
      },
      {
        game: "hungry-shark",
        type: "IMPROVE",
        desc: "가장 센 상어 표시 — 전체 1위 👑 최강 상어, 티어별 ⭐ 최고 뱃지, 상세 창에 전체 순위(N위)",
      },
      {
        game: "common",
        type: "IMPROVE",
        desc: "패치노트에서 같은 게임 변경사항을 한 묶음으로 보여주고, 많으면 「N개 더 보기」로 접어 둬요",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "🎵 사운드가 없던 27개 게임에 게임별 맞춤 배경음악 추가 — 12개 게임은 효과음도 새로, 게임 화면의 BGM/🔔 버튼으로 켜고 끔",
      },
      {
        game: "avalon",
        type: "FEAT",
        desc: "🏰 원탁의 기사 발라드 BGM + 원정대 제안·투표·성공/실패·암살 효과음 (원정 2승/2패부터 전쟁 북)",
      },
      {
        game: "bang",
        type: "FEAT",
        desc: "🤠 서부 술집 래그타임 BGM + 뱅·회피·결투·인디언·다이너마이트·맥주 등 카드별 효과음",
      },
      {
        game: "coup",
        type: "FEAT",
        desc: "👑 궁정 음모 하프시코드 BGM + 소득·세금·암살·쿠·막기·도전(진실/허세) 효과음",
      },
      {
        game: "for-sale",
        type: "FEAT",
        desc: "🏡 보사노바 BGM(2단계는 플루트) + 입찰 코인·패스·낙찰 망치·수표 공개 효과음",
      },
      {
        game: "hanamikoji",
        type: "FEAT",
        desc: "🌸 고토·샤쿠하치 찻집 BGM + 카드 뽑기·비밀·거래·선물/경쟁 제안 효과음",
      },
      {
        game: "love-letter",
        type: "FEAT",
        desc: "💌 하프 왈츠 BGM + 경비병·사제·남작·하녀·왕자·왕·백작부인·공주 카드별 효과음",
      },
      {
        game: "memory-feast",
        type: "FEAT",
        desc: "🍽️ 가면 만찬 오르골 왈츠 BGM(맞히기 단계는 시계 소리) + 토큰·짝 맞춤·벌점 효과음",
      },
      {
        game: "no-thanks",
        type: "FEAT",
        desc: "🎷 칵테일 재즈 BGM + 노땡스 칩·카드 가져가기·연속 숫자 효과음",
      },
      {
        game: "pieces-of-language",
        type: "FEAT",
        desc: "🔤 고대 문자 칼림바 BGM + 글자마다 초록/노랑/빨강 소리로 결과가 하나씩 켜지는 효과음",
      },
      {
        game: "splendor",
        type: "FEAT",
        desc: "💎 베네치아 보석 시장 만돌린 BGM + 보석·예약·구매·귀족 방문 효과음",
      },
      {
        game: "worm",
        type: "FEAT",
        desc: "🕹️ 8비트 칩튠 BGM(마지막 30초 빨라짐) + 먹이·성장·처치·사망 효과음",
      },
      {
        game: "century",
        type: "FEAT",
        desc: "🐪 실크로드 우드·다르부카 BGM + 생산·교환·상인 카드·휴식·점수 카드 효과음",
      },
      {
        game: "city-chase",
        type: "FEAT",
        desc: "🚨 70년대 형사물 펑크 BGM 추가 (9라운드부터 사이렌)",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "✏️ 장난스러운 만화 결투 BGM 추가",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "🏰 EDM 디펜스 BGM 추가 (보스 웨이브에 금관·북)",
      },
      {
        game: "lost-cities",
        type: "FEAT",
        desc: "🗺️ 탐험대 행진 BGM 추가 (덱 8장 이하부터 긴장)",
      },
      {
        game: "love-wins-all",
        type: "FEAT",
        desc: "💘 R&B 신스팝 BGM 추가 (2차 베팅·쇼다운에 고조)",
      },
      {
        game: "show-me-the-coin",
        type: "FEAT",
        desc: "🎤 붐뱁 힙합 BGM 추가 (베팅·쇼다운에 브라스)",
      },
      {
        game: "summoners-rift",
        type: "FEAT",
        desc: "⚔️ 판타지 전투 오케스트라 BGM 추가 (협곡 판정 때 합창)",
      },
      {
        game: "mine-of-oblivion",
        type: "FEAT",
        desc: "⛏️ 어두운 동굴 오르골 BGM 추가",
      },
      {
        game: "mine-of-oblivion-2",
        type: "FEAT",
        desc: "⏱️ 시계 초침 스릴러 BGM 추가 (시한폭탄이 있으면 심장 박동)",
      },
      {
        game: "hill-of-truth",
        type: "FEAT",
        desc: "🕵️ 누아르 재즈 라운지 BGM 추가",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "🦈 심해 사냥 BGM 추가 (게임 자체 🔇에도 같이 꺼짐)",
      },
      {
        game: "destiny-war-39",
        type: "FIX",
        desc: "🌃 사이버펑크 신스웨이브 BGM — 음원 파일이 없어 무음이던 배경음악을 직접 합성한 곡으로 교체",
      },
      {
        game: "las-vegas",
        type: "FIX",
        desc: "🎰 빅밴드 스윙 BGM — 음원 파일이 없어 무음이던 배경음악을 직접 합성한 곡으로 교체",
      },
      {
        game: "grid-poker",
        type: "FIX",
        desc: "🃏 딥하우스 BGM — 음원 파일이 없어 무음이던 배경음악을 직접 합성한 곡으로 교체",
      },
      {
        game: "mal-dalli-ja",
        type: "FIX",
        desc: "🐎 경마 오케스트라 갤럽 BGM — 음원 파일이 없어 무음이던 배경음악을 직접 합성한 곡으로 교체",
      },
    ],
  },
  {
    version: "v1.55.0",
    releaseDate: "2026-10-09",
    title: "✏️ 낙서 결투 무빙 모드 방장 이어받기·설정·그림판 배치, 🎲 랜덤 합성 디펜스 새 맵 3종·자동 모드",
    changes: [
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "무빙 모드 설정 — 방장이 대기실에서 이동 속도·재장전·피해량·잉크 충전·시간(2/3/5분)을 고를 수 있어요",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "무빙 모드 프리셋(🧘 기본·⚔️ 난전·🎯 저격전·⚡ 속공전) + 🛑 스탑 모드 설정(턴 시간·라운드 수·턴당 잉크)",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "휴대폰에서 색 팔레트를 한 개의 색 버튼으로 접어 스크롤 없이 — 누르면 12색이 화면 가운데에 펼쳐져요",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "스탑 모드 프리셋(🧘 기본·⚡ 빠른 대결·🏰 장기전·🎨 큰 그림) + 방 설정 기억하기 — 다음에 방을 만들 때 지난 설정 그대로",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "⭐ 내 프리셋 — 지금 설정에 이름을 붙여 6개까지 저장, 로그인하면 기억한 설정·프리셋이 다른 기기에서도 그대로",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "🛡️ 방패를 무기와 같은 턴에 — 잉크를 나눠 쓰는 가벼운 방패(공격은 통과, 피해만 줄임), 방패 효과는 잉크에 비례",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "내 프리셋 🔗 링크 공유·📥 가져오기, 프리셋에 인원 수와 캐릭터도 함께 저장",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "무빙 모드 🛡️ 방패는 재장전 없이 바로 세울 수 있어요 — 4초 유지, 방패끼리는 6초 간격",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "봇이 상황에 맞게 방패를 골라요 — 다쳤을 땐 가벼운 방패+공격, 크게 밀리면 단단한 방패로 버티기",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "공유 링크로 들어오면 「🎲 이 설정으로 바로 방 만들기」 — 닉네임만 넣으면 친구 설정 그대로 방이 열려요",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "무빙 모드 그림판을 경기장 바로 아래 이동·발사 버튼 옆으로 — 스크롤 없이 그리고 움직이고 쏘기",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "🐌 느려짐·🕶️ 실명 상향 — 이제 발사 힘도 약해지거나 흔들려요(50% 확률, 연속으로는 안 걸림)",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "무빙 모드에서 방장이 나가도 게임이 계속돼요 — 남은 사람이 자동으로 이어받아 진행(최대 0.5초 되감김)",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "상태효과 밸런스 조정 — 혼란 무한 반복·확정 기절이 너무 강해 확률로 변경, 두 번째 색 효과는 50% 확률, 흡혈·약화·화상 소폭 하향",
      },
      {
        game: "ink-duel",
        type: "FIX",
        desc: "휴대폰에서 무빙 모드 잉크·재장전 막대가 찌그러져 숫자가 발사 버튼과 겹치던 문제 수정",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "새 맵 3종 — ⭕ 중앙 광장·♾️ 8자 교차로·🔷 마름모 요새(길 모양과 칸 수가 달라요) + 🎲 랜덤 맵과 맵 등장 카드",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "🤖 자동 모드 — 전부 또는 소환·합성·강화 등 골라 맡기기, 보석 모아 도박·골드 조건 강화, 📌 프리셋·🔗 링크 공유",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "맵별 최고 기록 + 로비 기록표(칸을 누르면 그 맵·난이도로 바로 AI 대결), 신기록 축하와 📷 기록 이미지 저장·공유",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "도박 비용·확률(전설 6%·꽝 20%)과 합성 무료 표시, 지금 누를 수 있는 버튼은 반짝여요",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "결과 화면에 🤖 자동이 한 일 요약, 초대 링크에 내 자동 프리셋을 붙여 보낼 수 있어요",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "자동 요약에 '자동이 세운 유닛이 막은 몬스터' 추정치, 📷 기록 이미지에 그 판의 웨이브 그래프",
      },
      {
        game: "merge-defense",
        type: "FIX",
        desc: "AI와 바로 대결한 판이 플레이 횟수에 잡히지 않던 문제 — 이제 게임 카드의 '이번 달 N회 플레이'에 함께 집계돼요",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "몬스터 방어력·마법 저항 추가 — 궁수·번개는 물리, 마법사·서리·독은 마법 피해. 길 위 몬스터를 누르면 체력·방어력·마저 정보",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "강화 버튼에 타워 이름·보드 위 개수 표시, 유닛을 고르면 공격력·공속·사거리·초당 피해가 보여요",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "💰 타워 판매 — 그 유닛에 골드로 쓴 금액의 80% 환급(합성 유닛은 재료 합계, 보석 몫 제외)",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "📣 웨이브 예고 — 탱커·날쌘·보스 웨이브 5초 전 구성과 물리/마법 추천, 데미지 숫자 물리 주황·마법 보라",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "🤖 자동·AI가 몬스터 방어력·마법 저항을 보고 잘 통하는 쪽 타워를 골라 강화해요",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "몬스터가 강해질수록 생김새가 바뀌어요 — W10 강화·W20 정예·W30 심연, 보스는 갑주·날개·심연의 군주로 변신",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "💎 숫자를 누르면 보석 얻는 법(보스·광폭화·20콤보)과 다음 보스까지 남은 웨이브를 보여줘요",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "🤖 자동이 보석이 있는데 빈 칸이 없으면 일반 유닛을 팔아 도박할 자리를 만들어요",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "🤖 AI 실력 5단계(입문·초보·보통·고수·달인) — 방장이 빈자리 AI의 판단 속도·배치·강화 수준을 골라요",
      },
    ],
  },
  {
    version: "v1.54.0",
    releaseDate: "2026-10-08",
    title: "🎲 랜덤 합성 디펜스 신규 추가, ✏️ 낙서 결투 무빙 모드·효과 12종·무기 11종·캐릭터·맵",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "온라인 대기실 입장 알림 — \"OO님이 입장했어요/나갔어요\" 닉네임 토스트 + 더 길고 힘찬 도어벨·팝·노크 효과음",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "랜덤 합성 디펜스 신규 추가 — 소환·합성으로 같은 웨이브를 막는 2~4인 실시간 생존전(정예 몬스터 전송, 보스, 💎 도박, AI 봇)",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "원하는 칸에 직접 건설·유닛 이동, 유닛별 사거리 추가 · ⚔️ 유닛 대결 모드 — 내 유닛을 상대 길에 침략자로 보내기",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "타워·몬스터 그래픽 전면 개편(석궁 망루·마법 첨탑·테슬라 코일 등) · 몬스터가 등장하자마자 사라지던 문제 수정",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "타워별 은은한 타격음 · 획득 골드 +N 하이라이트 · 탈락 기준(무게 80)과 현재 몬스터 수를 나와 상대 모두 표시",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "유닛 대결: 골드로 몬스터(🦇 박쥐 떼·👻 망령·🪨 골렘·👹 전쟁군주) 사서 상대에게 보내기 · 🧭 칸별 길 커버리지 배치 가이드 · 합성 진화 연출",
      },
      {
        game: "merge-defense",
        type: "FIX",
        desc: "모바일에서 🎲 버튼이 ⚔️ 보내기 버튼을 가리던 문제 — 공격 버튼을 상대 판 바로 아래로 옮김",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "탈락 기준을 무게 80 → 몬스터 50마리(순수 마릿수)로 변경 · 보스·전쟁군주는 졸개 소환, 골렘은 쓰러지면 2마리로 분열",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "🔉 타격음 크기 4단계 조절 · 상대 판 타격음 작게 · 상대가 보낸 몬스터 포털 등장 연출 · 🧭 가이드 자동(3웨이브까지) 모드",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "탈락 기준 인원별 차등(2인 55 · 3인 50 · 4인 45마리) · 보스·전쟁군주 졸개 소환 마법진 연출+효과음 · 🧭 가이드 자동 2·3·5웨이브 선택",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "방장이 방을 만들 때 탈락 기준 선택(자동·35·45·55·70마리) · 골렘 분열 연출+효과음",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "후반 웨이브 난이도 완만하게 — 15웨이브부터 몬스터 체력 증가폭 17% → 12%",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "웨이브 난이도 선택(🌱 쉬움 ×0.7 · ⚖️ 보통 · 🔥 어려움 ×1.3) · 대기실에서 방장이 시작 전까지 난이도·탈락 기준 변경",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "대기실·결과 화면에서 방장이 모드도 변경 · 🔥 어려움은 몬스터 체력 ×1.2 + 수 ×1.25 · 난이도별 🏅 최고 웨이브 기록(이 기기)",
      },
      {
        game: "merge-defense",
        type: "FIX",
        desc: "10웨이브 보스를 못 잡으면 졸개가 끝없이 불어나 초반에 무너지던 문제 — 보스·전쟁군주 졸개 소환 최대 4마리",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "🏅 최고 웨이브 기록을 생존전·유닛 대결로 나눠서 저장",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "졸개를 다 부른 보스·전쟁군주 😡 광폭화 — 6초마다 가까운 타워 2초 기절 · 졸개 상한 난이도별(쉬움 2 · 보통 4 · 어려움 6)",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "/stats 전적에 랜덤 합성 디펜스 상세 기록 — 모드·난이도별 최고 웨이브, 누적 처치",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "⚡ 기절 해제(골드로 기절한 타워 즉시 깨우기) · 광폭화 보스·전쟁군주 처치 시 골드 50% 보너스 + 💎1 · /stats 공개 랭킹(최고 웨이브·난이도별·누적 처치)",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "🛡️ 결속 강화(기절 시간 단계마다 25% 감소, 최대 3단계) · /stats에 광폭 보스 처치 횟수 기록·랭킹",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "타격감 강화 — 몬스터 피격 번쩍임·찌그러짐, 착탄 불꽃, 데미지 숫자, 타워 반동, 처치 시 코인 튀김, 보스·광폭화·강타·신화 합성 화면 흔들림",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "치명타 추가(12% 확률 2배 피해, 금색 숫자·불꽃·효과음) · 보스 처치 순간 화면 멈춤(히트스톱) · ⚙️ 흔들림·데미지 숫자·멈춤 끄기 설정",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "🎯 집중 강화(치명타 확률 +3%p·배율 +0.15, 최대 5단계) · 광폭 보스 처치 슬로모션+줌 · 데미지 숫자는 내 보드에서만",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "치명타 콤보 표시(연속 치명타마다 숫자·음높이 상승) · 신화 합성 슬로모션 · /stats에 집중·결속 단계(평균·최고) 기록",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "치명타 콤보 보상 — 10콤보 골드 보너스 · 20콤보 💎1(웨이브마다 한 번) · 결과 화면 최고 콤보 · /stats 최고 콤보 기록·랭킹",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "콤보 조정(0.45초 안에 이어지면 콤보 · 8콤보 골드 · 20콤보 💎) · 콤보 종료 정산 연출 · ⚔️ 유닛 대결 콤보 견제(상대 강한 타워 2~3개 기절)",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "🛡️ 결속 3단계 = 콤보 견제 면역 · 결과 화면에 견제 건·당함·막음 횟수 · /stats에 콤보 보너스 달성률·견제 기록",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "견제 반격 — 결속 3단계로 콤보 견제를 막으면 보낸 사람의 가장 강한 타워가 0.7초 기절",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "AI가 콤보 견제를 자주 당하면 결속 3단계를 노림 · 결과 화면·/stats에 반격당한 횟수",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "생존전 AI도 광폭 보스 강타를 자주 맞으면 결속 강화 · 결과 화면에 이번 판 8콤보 보너스 달성률 · 모바일 결과 표 한 화면에 맞춤",
      },
      {
        game: "merge-defense",
        type: "FEAT",
        desc: "결과 화면 웨이브별 몬스터 수 그래프(터치하면 웨이브별 수치·표로 보기) · 모바일 상단 버튼줄·방 만들기 화면 정리 · 색약에도 구분되는 플레이어 색",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "결과 그래프에 👑 보스 웨이브 표시 · 👾 몬스터 / 🪙 누적 골드 / ⚔️ 웨이브별 처치 탭",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "결과 그래프 수치를 그래프 아래로 옮겨 선을 가리지 않게 · 내가 🎯 집중·🛡️ 결속을 올린 시점 표시",
      },
      {
        game: "merge-defense",
        type: "IMPROVE",
        desc: "결과 그래프 \"강화 나만/모두\" 전환 · 보스 웨이브에 누가 보스를 잡았는지 표시 · 아주 좁은 휴대폰(320px)에서도 화면이 넘치지 않게",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "그래픽 전면 개편 — 캐릭터 4종(마법사·고양이·개구리·토끼), 수채화 배경·지층 지형, 잉크 폭발 파티클·화면 흔들림·속성 이펙트, 카드형 무기 판정",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "턴마다 잉크를 써서 좌우로 최대 80px 이동 가능 — 많이 걸을수록 그릴 잉크가 줄어요",
      },
      {
        game: "ink-duel",
        type: "IMPROVE",
        desc: "AI 봇이 상황에 따라 창·폭탄·번개를 골고루 쓰고, 더 좋은 각도를 찾아 이동해요 · 모바일에서 경기장과 그림판이 한 화면에",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "캐릭터 6종 중 직접 선택(병아리·펭귄 추가) + 맵 4종(들판·사막·눈 덮인 산·화산) — 맵마다 바람·구덩이 규칙과 날씨가 달라요",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "새 무기 🪃 부메랑(C자 호 — 돌아와서 내가 받아요)과 🛡️ 방패(그린 모양이 방패로 서고 다음 차례까지 받는 피해 −40%)",
      },
      {
        game: "ink-duel",
        type: "FIX",
        desc: "모바일에서 🎲 버튼이 발사 버튼을 가리던 문제 수정",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "그릴 수 있는 무기 11종으로 확대 — 세모=로켓, 네모=모루, 별=표창, 소용돌이=드릴, S자=파도, 점점이=산탄 추가 · 두 색을 섞으면 효과 2개",
      },
      {
        game: "ink-duel",
        type: "FIX",
        desc: "그림판에 그릴 때 선이 손가락보다 살짝 위·아래로 그려지던 문제 수정, 빠르게 그려도 선이 매끄럽게",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "🏃 무빙 모드 추가 — 모두 동시에 실시간으로 뛰어다니며 공격(이동·점프, 잉크 자동 충전, 드래그 후 놓으면 발사, 3분) · 기존 방식은 🛑 스탑 모드",
      },
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "색 12종 = 효과 12종 — 기절·느려짐·약화·취약·흡혈·혼란·실명 추가(화상·빙결·독·전기·강철 포함), 머리 위 아이콘과 연출로 표시",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "계통마다 상어 3종씩 15종 추가(총 41종) — 3티어 세 번째 갈래가 4티어에서 다시 둘로 갈라져요(장완흉상어→둔클레오스테우스/진홍의 폭군 등), 모두 고유 스킬",
      },
      {
        game: "hungry-shark",
        type: "IMPROVE",
        desc: "진화 트리에 계통별 색 테두리와 갈래(라인)별 점선 상자를 그려 어떤 상어가 어디서 이어지는지 한눈에 보여요",
      },
      {
        game: "hungry-shark",
        type: "IMPROVE",
        desc: "진화 트리를 티어별 가로 줄로 정렬(①②③ 라인 표시), 진화 선택 창에도 계통 색 테두리",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "보유 상어마다 🎯 추천 진화 — 봇 시뮬레이션 수익 기준으로 다음에 진화할 상어를 금색으로 강조하고 최종 진화까지의 경로를 보여줘요(진화 선택 창에도 표시)",
      },
      {
        game: "hungry-shark",
        type: "IMPROVE",
        desc: "2티어 샌드타이거·청상아리·그린란드·황소상어 상향 — 먹이 흡입 범위·입 크기·골드 배율↑(황소상어는 체력도↑), 일렉트릭 레이 상어와 수익 격차 축소",
      },
    ],
  },
  {
    version: "v1.53.0",
    releaseDate: "2026-10-07",
    title: "✏️ 낙서 결투 신규 추가, 🌐 공개방 — 로비에서 방 목록 보고 바로 입장, 배고픈 상어 신규 상어 16종",
    changes: [
      {
        game: "ink-duel",
        type: "FEAT",
        desc: "낙서 결투 신규 추가 — 그린 낙서가 그대로 무기가 되는 2~4인 턴제 포격전(창·폭탄·번개·몽둥이, 색 속성, 잉크 벽, AI 봇)",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "방 만들 때 🌐 공개방 / 🔒 비공개방 선택 — 공개방은 로비와 게임 화면의 공개방 목록에 떠서 누구나 눌러서 바로 입장, 비공개방은 지금처럼 초대 코드로만",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "로비 공개방 목록: 게임별 필터, 인원/만원 표시, ⚡ 빠른 참가(빈자리 있는 공개방 중 사람이 가장 많은 방으로 바로 입장)",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "공개방 제목 입력(최대 30자, 목록에 표시) + 방장은 대기실 오른쪽 위 🌐/🔒 버튼으로 공개·비공개와 제목을 언제든 바꿀 수 있어요",
      },
      {
        game: "common",
        type: "FIX",
        desc: "방을 만들어도 공개방 목록에 안 뜨던 문제 수정 — 이제 방이 열리면 2초 안에 목록에 뜨고, 방장이 나가면 바로 사라져요",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "새 진화 계통 2개·상어 6종 추가 — 🧊 빙하 수호자(그린란드→잠꾸러기→크라이오돈), 🧪 맹독 사냥꾼(황소→환도→바실리스크), 각자 고유 스킬",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "모든 계통이 3티어에서 두 갈래로 나뉘어 상어 10종 추가(총 26종, 상어마다 다른 스킬) — 뱀상어·헬리코프리온·히드라 상어 등, 진화 선택 창은 한 화면에 모두 표시",
      },
    ],
  },
  {
    version: "v1.52.0",
    releaseDate: "2026-10-04",
    title: "꽃게 서바이벌 현상수배·종류별 기록·첫 플레이 팁, 배고픈 상어 맵 지형 분리·맵 전용 몬스터",
    changes: [
      {
        game: "common",
        type: "IMPROVE",
        desc: "라이트 모드에서 하얗게 남아 있던 게임판·연한 색 패널(하나미코지·아발론·뱅·페루도 등)을 차분한 톤으로 맞추고, 헤더 로고·게스트 표시·빈 별 글씨를 진하게",
      },
      {
        game: "common",
        type: "IMPROVE",
        desc: "라이트 모드를 덜 눈부시게 조정 — 다른 사이트들과 화면 밝기를 직접 재서 바탕·패널을 차분한 회색으로 낮추고(약 16%), 흐린 글씨·장르 태그는 더 진하게",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "테마 버튼에서 🌙 다크 / ☀️ 라이트 / 🖥️ 시스템(기기 설정 따라감) 선택, 첫 방문자는 기기 설정·기존 방문자는 쓰던 테마 유지, 로그인하면 다른 기기와 동기화",
      },
      {
        game: "common",
        type: "IMPROVE",
        desc: "선택 상자·날짜 선택기·스크롤바 등 브라우저 기본 UI와 모바일 주소창 색이 테마를 따라가도록 개선, '동작 줄이기' 설정 시 테마 전환 애니메이션 생략",
      },
      {
        game: "crab-survival",
        type: "FEAT",
        desc: "현상금 1만 점 이상 전설 보유자 '🚨 현상수배' 표시(미니맵·화면 밖 화살표), 현상금 기록, 첫 플레이 팁 카드, 꽃게·해변 생물 디자인 리뉴얼과 진화할수록 화려해지는 종류별 등딱지 무늬·진화 효과음",
      },
      {
        game: "crab-survival",
        type: "IMPROVE",
        desc: "화면 흔들림 끄기·깜빡임 줄이기 옵션, 왕관 등극·빼앗김·탈환 화면 연출, 왕관 도둑 15초 역습 보너스와 분노 버프(봇·나 모두), 결과 화면 경기 타임라인(순간별 상세·이미지 저장·공유)",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "얼음 해협·난파선 무덤을 지형부터 다른 맵으로 분리하고 맵 전용 몬스터 8종 추가, 몬스터 1.4배·진화 비용 1.3배, 상어 선택 화면 정렬·필터(설정 유지) 추가",
      },
    ],
  },
  {
    version: "v1.51.1",
    releaseDate: "2026-10-03",
    title: "라이트 모드 배경 눈부심 완화",
    changes: [
      {
        game: "common",
        type: "IMPROVE",
        desc: "라이트 모드 배경을 새하얀색에서 부드러운 회청색과 은은한 비네트로 바꾸고 흰 패널 톤도 한 단계 낮춰 눈부심 완화 (다크 모드는 그대로)",
      },
    ],
  },
  {
    version: "v1.51.0",
    releaseDate: "2026-10-02",
    title: "꽃게 서바이벌 하이퍼 성장, 배고픈 상어 진화 트리, 개인 전적·소셜 로그인",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "소셜 로그인(카카오·구글·깃허브·디스코드)과 개인 전적 페이지(/stats) 추가 — 게스트 기록은 로그인 시 계정에 합쳐지고, 공개 랭킹·판 종료 후 기록 카드·10개 게임 세부 기록 지원",
      },
      {
        game: "common",
        type: "FIX",
        desc: "일부 재방문자에게 생기던 화면 불일치 오류 수정, 로비 채팅은 30일 지나면 자동 정리",
      },
      {
        game: "crab-survival",
        type: "FEAT",
        desc: "성장 속도 약 2배, 진화 4티어와 E키 특수기, 자동 발사 해저 무기 7종(★강화·전설 현상수배와 현상금), 강화·리스크 변이 아이템 8종 추가",
      },
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "상어 10종 3계통 진화 트리와 상어별 스킬, 코인 경제 개편, 다이브 도중 🧬 진화, 다이브 맵 3종(딥 블루·얼음 해협·난파선 무덤) 선택",
      },
    ],
  },
  {
    version: "v1.50.0",
    releaseDate: "2026-10-01",
    title: "로비 인기순 정렬·이번 달 플레이 횟수·NEW/UPDATED 배지",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "로비에 '인기순' 정렬(기본값)과 카드별 '🔥 이번 달 N회 플레이'·NEW/UPDATED 배지 추가, '업데이트순'은 최근 업데이트 날짜 기준으로 변경",
      },
    ],
  },
  {
    version: "v1.49.0",
    releaseDate: "2026-09-30",
    title: "틀린 그림 찾기 테마 10종·정답 해설, 카카오톡 인앱 브라우저 자동 전환",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "카카오톡 인앱 브라우저로 접속하면 하단 툴바가 게임 화면을 가리지 않도록 기본 브라우저로 자동 전환",
      },
      {
        game: "spot-difference",
        type: "FEAT",
        desc: "테마 10종으로 확장(최근 테마 재등장 방지), 종료 시 '이번에 바뀐 곳' 정답 해설, 팀별 정답 효과음·마지막 10초 연출·클리어 연출 추가, 남의 오답 소음 완화 (기존 도형 장면 3종 제거)",
      },
      {
        game: "doodle-phone",
        type: "IMPROVE",
        desc: "결과 화면에서 이전과 똑같은 그림이 넘어온 장면을 표시하고, 페이지마다 그림/문장 종류 라벨 추가",
      },
    ],
  },
  {
    version: "v1.48.0",
    releaseDate: "2026-09-29",
    title: "틀린 그림 찾기 테마 장면·사람 같은 봇·탐정 BGM, 그림 전화기 애니메이션 프레임 수정",
    changes: [
      {
        game: "spot-difference",
        type: "FEAT",
        desc: "4가지 테마 그림 장면(판마다 바뀌는 곳 무작위), 사람처럼 훑어보고 가끔 빗나가는 봇, 탐정 왈츠 BGM과 효과음 추가",
      },
      {
        game: "doodle-phone",
        type: "FIX",
        desc: "애니메이션 프레임이 이전 그림의 편집 가능한 사본에서 시작하고, 시간 초과 시 빈 화면 대신 이전 그림이 보이도록 수정",
      },
    ],
  },
  {
    version: "v1.47.0",
    releaseDate: "2026-09-28",
    title: "라스베가스 카지노 타일 리뉴얼, 달무티·페루도 BGM, 최고의 투자로 이름 변경",
    changes: [
      {
        game: "las-vegas",
        type: "FEAT",
        desc: "실제 카지노 사진·이름을 가상의 카지노로 교체하고, 아르데코 디자인과 자유 라이선스(CC0) 야경·타워 사진으로 타일 리뉴얼",
      },
      {
        game: "dalmuti",
        type: "FEAT",
        desc: "누락되어 있던 BGM을 신분 서사 테마의 BGM으로 새로 추가",
      },
      {
        game: "perudo",
        type: "FEAT",
        desc: "잉카 미스터리 테마 BGM 추가, BGM/효과음 개별 조절 패널 도입",
      },
      {
        game: "great-legacy",
        type: "IMPROVE",
        desc: "게임 이름을 '위대한 투자'에서 '최고의 투자'로 변경",
      },
    ],
  },
  {
    version: "v1.46.0",
    releaseDate: "2026-09-27",
    title: "그림 전화기·꽃게 서바이벌 신규 추가, 최고의 투자 시너지 시스템, 센추리 카드 일러스트",
    changes: [
      {
        game: "doodle-phone",
        type: "FEAT",
        desc: "그림 전화기 신규 추가 — 4~14인 릴레이 드로잉 게임, 게임 모드 9종·테마 팩, 도형·선택·확대 등 그리기 도구, 로파이 BGM과 효과음",
      },
      {
        game: "crab-survival",
        type: "FEAT",
        desc: "꽃게 서바이벌 신규 추가 — 13마리 AI 꽃게와 겨루는 1인용 해변 배틀로얄, 12단계 성장 로드맵과 트로피로 해금하는 8종 게",
      },
      {
        game: "great-legacy",
        type: "FEAT",
        desc: "매물 카탈로그 이미지, 컬렉션 시너지 시스템(트래커·완성 팡파르·붕괴 경고·종료 요약), 체임버 심포니 BGM과 경매 효과음, 봇 입찰 전략 개선",
      },
      {
        game: "century",
        type: "FEAT",
        desc: "카드에 실크로드 풍경 유화 일러스트·금박 프레임 추가, 향신료 보석 디자인과 획득 반짝임 효과, 손패 카드 크기 불일치 수정",
      },
      {
        game: "five-cucumbers",
        type: "FEAT",
        desc: "카바레 왈츠 BGM과 트릭테이킹 효과음 추가, 오이를 먹은 사람이 나인지 남인지에 따라 다른 효과음",
      },
      {
        game: "rat-a-tat-cat",
        type: "FEAT",
        desc: "살금살금 피치카토 BGM과 카드 액션 효과음 추가",
      },
      {
        game: "coyote",
        type: "FEAT",
        desc: "스파게티 웨스턴 밴조 BGM과 블러핑 효과음 추가",
      },
      {
        game: "lotr-duel",
        type: "FEAT",
        desc: "모든 행동에 시네마틱 효과, 붉은 군사 카드 전투 장면 일러스트 6종 추가, 1장 카드 밸런스 조정",
      },
      {
        game: "splendor-duel",
        type: "IMPROVE",
        desc: "BGM을 누아르 체임버 4성부 편곡으로 교체",
      },
    ],
  },
  {
    version: "v1.45.0",
    releaseDate: "2026-09-26",
    title: "배고픈 상어 신규 추가, 반지의 제왕 대결 트랙 규칙 개편, 스플렌더 대결 르네상스 아트",
    changes: [
      {
        game: "hungry-shark",
        type: "FEAT",
        desc: "배고픈 상어: 딥 에볼루션 신규 추가 — 1인용 실시간 해양 생존 게임, 먹이 조준 표시와 먹이 도감",
      },
      {
        game: "lotr-duel",
        type: "FEAT",
        desc: "0~14 단일 트랙·먼저 14 도달 시 승리 규칙으로 개편, 전술 지도·추격 파노라마·동맹 토큰 도감·비용 이중 표시 등 화면 개선",
      },
      {
        game: "splendor-duel",
        type: "FEAT",
        desc: "카드를 르네상스 명화 스타일로 리뉴얼, 류트 BGM과 효과음 추가(승리가 가까울수록 긴장감 상승)",
      },
    ],
  },
  {
    version: "v1.44.0",
    releaseDate: "2026-09-25",
    title: "스플렌더 대결·시티 체이스·반지의 제왕 대결 신규 추가",
    changes: [
      {
        game: "splendor-duel",
        type: "FEAT",
        desc: "스플렌더 대결 신규 추가 — 2인용 나선형 보석 보드, 크라운 트랙, 초보자 가이드, 구매 카드/토큰 분리 트레이",
      },
      {
        game: "city-chase",
        type: "FEAT",
        desc: "시티 체이스 신규 추가 — 2~4인 비대칭 도둑 vs 경찰 헬리콥터 추격 게임, 종료 후 도주 경로 리플레이",
      },
      {
        game: "lotr-duel",
        type: "FEAT",
        desc: "반지의 제왕: 가운데땅에서의 대결 신규 추가 — 2인용 피라미드 드래프트 카드 게임, 챕터별 BGM·행동 연출·종료 쇼다운",
      },
    ],
  },
  {
    version: "v1.43.0",
    releaseDate: "2026-09-23",
    title: "마피아 봇 투표 개선, 아침 브리핑 확장",
    changes: [
      {
        game: "mafia",
        type: "FEAT",
        desc: "봇이 상황에 따라 투표를 건너뛰도록 개선, 아침 브리핑에 경찰 조사 결과 요약 추가",
      },
    ],
  },
  {
    version: "v1.42.0",
    releaseDate: "2026-09-22",
    title: "마피아 11~12인 밸런스 조정 및 밤 연출",
    changes: [
      {
        game: "mafia",
        type: "FEAT",
        desc: "11~12인 판 마피아 3명으로 밸런스 조정, 밤 시네마틱 연출, 의사 치료 실패 알림 추가, 첫째 날 안내 문구·정체 비공개 기본값 수정",
      },
    ],
  },
  {
    version: "v1.41.0",
    releaseDate: "2026-09-21",
    title: "마피아 스마트 봇 AI·국면별 BGM",
    changes: [
      {
        game: "mafia",
        type: "FEAT",
        desc: "의심도 기반 봇 AI, 국면별 BGM, 경찰 조사 결과 익명 공개, 스파이 접선 시 마피아 팀 뱃지 추가, 모바일 채팅창이 전송 후 닫히던 문제 수정",
      },
    ],
  },
  {
    version: "v1.40.0",
    releaseDate: "2026-09-20",
    title: "마피아 신규 추가, 위대한 투자 개편, 페루도 액션 연출·정확 적중 룰",
    changes: [
      {
        game: "mafia",
        type: "FEAT",
        desc: "마피아 신규 추가 — 클래식/확장 모드, 채팅하는 봇, 상시 역할 HUD, 과반수 국면 스킵, 접이식 역할표, 모바일 전체화면 채팅",
      },
      {
        game: "great-legacy",
        type: "FEAT",
        desc: "주식 경매 테마의 '위대한 투자'로 개편, 베팅 코인 더미 시각화와 연출 추가",
      },
      {
        game: "perudo",
        type: "FEAT",
        desc: "액션 버튼 시네마틱 연출, 두도 정확 적중 하우스 룰 추가, 모바일 세로 스크롤 복원 및 레이아웃 재배치",
      },
      {
        game: "dalmuti",
        type: "FEAT",
        desc: "게임 종료 시 마지막으로 낸 카드를 5초간 조명하는 연출 추가",
      },
      {
        game: "rat-a-tat-cat",
        type: "FIX",
        desc: "인원이 다 차기 전에 시작하면 준비 단계에서 무한 대기하던 문제 수정",
      },
    ],
  },
  {
    version: "v1.39.0",
    releaseDate: "2026-09-16",
    title: "로비 게임 정렬 필터 추가, 모바일 검색창 개선",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "로비 게임 정렬 필터 추가(기본값: 업데이트 많은 순), 모바일 고정 검색창 복원, 뒤로 가기 시 검색·필터 상태 유지",
      },
    ],
  },
  {
    version: "v1.38.0",
    releaseDate: "2026-09-15",
    title: "로비 게임 카드 클릭 연출",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "로비에서 게임 카드를 클릭하면 금빛 파티클이 터지는 연출 추가",
      },
    ],
  },
  {
    version: "v1.37.0",
    releaseDate: "2026-09-14",
    title: "사이트 전체 다크/라이트 테마 전환 도입, 달무티 자동 패스 설정창 모바일 잘림 수정",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "로비 및 전 30개 온라인 게임에 다크/라이트 테마 전환 기능 추가, 새로고침 없이 즉시 전환되며 선택값 저장",
      },
      {
        game: "dalmuti",
        type: "FIX",
        desc: "자동 패스 설정창이 모바일 좁은 화면에서 화면 밖으로 잘리던 문제 수정, 화면 중앙 모달 방식으로 전환",
      },
    ],
  },
  {
    version: "v1.36.0",
    releaseDate: "2026-09-13",
    title: "기억의 만찬·위대한 유산 신규 추가, 달무티 엔딩 쇼다운 연출",
    changes: [
      {
        game: "memory-feast",
        type: "FEAT",
        desc: "기억의 만찬 신규 추가 — 2인용 카드 위치 기억 매칭 게임, 이지/노멀/하드 난이도(접시 수·라운드 수·힌트 노출 시간 차등) 지원",
      },
      {
        game: "great-legacy",
        type: "FEAT",
        desc: "위대한 유산 신규 추가 — 4인/8인 모드 지원",
      },
      {
        game: "dalmuti",
        type: "FEAT",
        desc: "게임 종료 직전 마지막까지 공개되지 않은 패를 여는 쇼다운 연출 추가",
      },
      {
        game: "dalmuti",
        type: "FIX",
        desc: "모바일에서 다른 좌석의 패스 음성이 재생되지 않던 오디오 잠금 문제 수정",
      },
    ],
  },
  {
    version: "v1.35.0",
    releaseDate: "2026-09-12",
    title: "로비 데스크톱 대시보드 전면 개편, 다크 럭셔리 테마 적용",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "데스크톱 화면에 실시간 참여 가능한 방 목록(활성 방) 인프라 신규 구축",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "데스크톱 로비를 카드 그리드 중심 레이아웃으로 재편, 게임 카드에 실시간 인원수 뱃지 표시",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "로비 전반을 블랙&골드 톤의 다크 럭셔리 테마로 리스킨",
      },
      {
        game: "common",
        type: "FIX",
        desc: "데스크톱 대시보드 개편 과정에서 빠졌던 인원수 필터 칩(전체/2인/3~4인/5~7인/8인) 복원",
      },
    ],
  },
  {
    version: "v1.34.0",
    releaseDate: "2026-09-11",
    title: "진실의 고개 오탐 판정 수정 및 오답 연출 강화",
    changes: [
      {
        game: "hill-of-truth",
        type: "FIX",
        desc: "특정 이름만 언급해도 무조건 정답 처리되던 오판정 버그 수정, 관련 키워드 65곳 점검 및 오탐 유발 시나리오 문구 보정",
      },
      {
        game: "hill-of-truth",
        type: "FEAT",
        desc: "오답 선언 시 화면 흔들림·경고 배너·효과음 연출 추가",
      },
      {
        game: "hill-of-truth",
        type: "FIX",
        desc: "복기 모달이 3초 후 자동으로 닫히거나 배경 클릭으로 닫히던 동작 제거, 버튼으로만 닫히도록 변경",
      },
    ],
  },
  {
    version: "v1.33.1",
    releaseDate: "2026-09-10",
    title: "말달리자 백그라운드 복귀 애니메이션 및 페루도 모바일 조작 버튼 위치 수정",
    changes: [
      {
        game: "mal-dalli-ja",
        type: "FIX",
        desc: "탭을 벗어났다가 돌아왔을 때 이동 중이던 말이 잠시 사라지던 문제 수정",
      },
      {
        game: "mal-dalli-ja",
        type: "FIX",
        desc: "탭 복귀 시 정상 진행 중인 이동 애니메이션까지 강제 중단되던 문제 수정",
      },
      {
        game: "perudo",
        type: "FIX",
        desc: "모바일에서 헤더가 인원수에 따라 늘어나 보드/조작부를 밀어내던 문제 수정, 플레이어 주사위 현황을 하단 독으로 이동",
      },
      {
        game: "perudo",
        type: "FIX",
        desc: "언제든 호출 가능한 '맞아!' 버튼이 모바일 내부 스크롤 영역에 갇혀있던 문제 수정",
      },
    ],
  },
  {
    version: "v1.33.0",
    releaseDate: "2026-09-09",
    title: "페루도 모바일 보드 재구축, 인게임 패치노트 열람 시 접속 끊김 방지",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "게임 진행 중 패치노트를 열어도 페이지 이동 없이 오버레이 창으로만 표시해 소켓 접속 끊김·강제 퇴장 없이 확인 가능",
      },
      {
        game: "perudo",
        type: "FEAT",
        desc: "모바일 보드를 데스크톱과 동등한 단일 무스크롤 화면으로 전면 재구축",
      },
      {
        game: "perudo",
        type: "FEAT",
        desc: "좌석별 색상 코드 주사위 카운터 추가, 색상 변경 팔레트를 주사위 트레이 바로 아래로 재배치",
      },
      {
        game: "perudo",
        type: "FIX",
        desc: "보드와 주사위 트레이 사이 여백을 압축해 모바일 화면 밀도 개선",
      },
      {
        game: "mal-dalli-ja",
        type: "FIX",
        desc: "애니메이션 멈춤 복구 로직을 모든 이동 동작에 일반화 적용, 고정 좌석 태그 복원",
      },
      {
        game: "common",
        type: "FIX",
        desc: "방장이 이탈 후 재접속해도 AI 봇 턴이 영구 정지되지 않도록 봇 진행 권한을 접속 좌석 기준으로 자동 이양",
      },
    ],
  },
  {
    version: "v1.32.0",
    releaseDate: "2026-09-08",
    title: "코요테 인상 룰 개정, 봇 대타 전 게임 확장, 페루도 모바일 레이아웃 재정비",
    changes: [
      {
        game: "coyote",
        type: "FEAT",
        desc: "첫 선언 음수/0 금지, 라운드당 1인 1회 '+1 인상' 찬스 룰 개정 및 집중 연출 FX 추가",
      },
      {
        game: "coyote",
        type: "FIX",
        desc: "'+1 인상' 찬스가 방 전체가 아닌 좌석별로 개별 적용되도록 수정",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "투표 기반 봇 대타 시스템을 남은 14개 온라인 게임에 확장해 전 28개 게임에 적용",
      },
      {
        game: "worm",
        type: "FEAT",
        desc: "조이스틱을 좌측으로 복귀시키고 부스트 버튼을 우측에 미러 배치, 모바일 GPU 블러 효과 제거",
      },
      {
        game: "worm",
        type: "IMPROVE",
        desc: "스냅샷 간 렌더 보간과 핫루프 좌표 반올림으로 이동 애니메이션 성능 개선",
      },
      {
        game: "perudo",
        type: "FEAT",
        desc: "우측 주사위/색상 레일 배치의 무스크롤 모바일 레이아웃 적용",
      },
      {
        game: "perudo",
        type: "FIX",
        desc: "모바일 물리 배팅 트랙을 복원하고 사이드바를 토글형 드로어로 교체",
      },
      {
        game: "perudo",
        type: "FIX",
        desc: "사각 트랙 중앙 행 높이를 고정해 4면 정렬이 흐트러지지 않도록 수정",
      },
    ],
  },
  {
    version: "v1.31.0",
    releaseDate: "2026-09-07",
    title: "라스베가스 모바일 대시보드 개편, 망각의 지뢰2 즉시 격발 추가",
    changes: [
      {
        game: "las-vegas",
        type: "FEAT",
        desc: "모바일에서 6개 카지노를 한 화면에 담는 무스크롤 컴팩트 대시보드와 원터치 주사위 배정 트레이 도입",
      },
      {
        game: "mine-of-oblivion-2",
        type: "FEAT",
        desc: "시한폭탄을 예약 대기 없이 즉시 터뜨리는 원격 격발 기능과 규칙 안내 UI 추가",
      },
      {
        game: "mine-of-oblivion-2",
        type: "FEAT",
        desc: "모바일 화면을 3단 구성의 무스크롤 레이아웃으로 재구성",
      },
      {
        game: "century",
        type: "IMPROVE",
        desc: "카드/향신료 아트를 인라인 SVG로 전면 개편하고 모바일 전용 컴팩트 대시보드, 카드 탭 미리보기 추가",
      },
      {
        game: "perudo",
        type: "FIX",
        desc: "모바일 사각 배팅 트랙에서 발생하던 가로 스크롤 밀림 현상 제거",
      },
    ],
  },
  {
    version: "v1.30.0",
    releaseDate: "2026-09-06",
    title: "전 게임 MY TURN 알림 배너 및 방 만들기 룰북 열람 연동",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "본인 차례 도래 시 화면 중앙 'MY TURN' 네온 팝업과 Web Audio 차임 사운드를 턴제 게임 전반에 공통 적용",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "전 온라인 게임의 방 만들기 화면에 📖 룰북/게임 규칙 열람 탭+아코디언 추가",
      },
      {
        game: "dalmuti",
        type: "FEAT",
        desc: "패스 시 음성/말풍선을 방 전체 좌석에 브로드캐스트하고 TTS 음소거 버그 수정",
      },
      {
        game: "common",
        type: "IMPROVE",
        desc: "모바일에서 검색어 입력 시 가로 스크롤 캐러셀/쇼케이스를 숨기고 검색 결과를 최상단에 바로 노출",
      },
    ],
  },
  {
    version: "v1.29.0",
    releaseDate: "2026-09-05",
    title: "달무티 카드 이펙트·보이스 자동패스, 지렁이 조작성 개선",
    changes: [
      {
        game: "dalmuti",
        type: "FEAT",
        desc: "카드 출도 시 충격파 이펙트와 화면 흔들림 연출, 브라우저 TTS 기반 '패스!' 음성, 4가지 조건의 스마트 자동 패스 모드 추가",
      },
      {
        game: "worm",
        type: "IMPROVE",
        desc: "가상 조이스틱을 우측 중앙으로 재배치, 마디 길이별 성장 진화 비주얼 및 킬 성공 시 승리 표정 애니메이션 추가",
      },
      {
        game: "lost-cities",
        type: "FEAT",
        desc: "현재 턴 플레이어에게 네온 글로우 테두리와 프로필 강조 효과 추가",
      },
      {
        game: "rat-a-tat-cat",
        type: "IMPROVE",
        desc: "교체된 카드의 본인 손패 공개 시간을 최대 5초로 제한하고 반짝임(shimmer) 효과 적용",
      },
    ],
  },
  {
    version: "v1.28.0",
    releaseDate: "2026-09-04",
    title: "랫어탯캣 확인 시작 시스템 및 페루도 UI 다수 개선",
    changes: [
      {
        game: "rat-a-tat-cat",
        type: "FEAT",
        desc: "게임 시작 시 플레이어가 준비 확인 버튼을 눌러야 초기 카드가 공개·시작되도록 변경, 최초 확인 보장 시간을 5초로 연장",
      },
      {
        game: "rat-a-tat-cat",
        type: "FEAT",
        desc: "실제 플레이 시작 순간 마지막 카드를 3초간 자동 공개, 확인해둔 카드가 대기 중에도 계속 보이도록 유지",
      },
      {
        game: "rat-a-tat-cat",
        type: "FEAT",
        desc: "게임 종료 시 순위별(1등~꼴찌) 카드 공개 정렬 및 순위 뱃지·승리/꼴찌 연출 추가",
      },
      {
        game: "perudo",
        type: "FEAT",
        desc: "내 턴 알림 배너 펄스 연출과 차임 사운드 추가, 수량 20을 넘는 바퀴에서도 기존 30칸 트랙 재사용",
      },
      {
        game: "perudo",
        type: "FIX",
        desc: "상대방 턴 중에도 현재 입찰 마커가 트랙에서 계속 보이도록 수정, 이미 선택된 색상 스와치의 잠금 아이콘 오표시 제거",
      },
      {
        game: "dalmuti",
        type: "IMPROVE",
        desc: "버튼 클릭 반응성 개선 및 동적 리플 클릭 이펙트 추가",
      },
    ],
  },
  {
    version: "v1.27.0",
    releaseDate: "2026-09-03",
    title: "진실의 고개 난이도·히스토리 시스템, 코요테 연출 강화, 대기실 AI 봇 일괄 생성",
    changes: [
      {
        game: "hill-of-truth",
        type: "FEAT",
        desc: "3단계 난이도 시스템, 사진 증거 뷰어, 모순 추론 도구 도입 및 룰북 갱신",
      },
      {
        game: "hill-of-truth",
        type: "FEAT",
        desc: "정답 선언 히스토리 및 오답 사유 자동 분석 복기 탭을 게임 종료 모달에 추가",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "방 만들기·대기실에서 원하는 레벨(1~10Lv)의 AI 봇으로 빈자리를 한 번에 채우는 일괄 생성 기능 추가",
      },
      {
        game: "coyote",
        type: "FEAT",
        desc: "'?' 카드 등장 시 전체화면 팝업 리빌, MAX→0 슬래시 연출, 총합 비교 포뮬러 바 추가",
      },
      {
        game: "coyote",
        type: "IMPROVE",
        desc: "'?' 카드 덱 교체 애니메이션을 3초 통합 유지+스킵 방식으로 정비, 탈락자 아이콘을 해골로 교체하고 사망 연출 추가",
      },
      {
        game: "destiny-war-39",
        type: "FEAT",
        desc: "히든 예측 카드 공개 시점을 게임 종료에서 라운드 종료 시점으로 변경",
      },
      {
        game: "common",
        type: "FIX",
        desc: "관련 없는 이벤트로 연결 끊김 봇 대체 타이머가 리셋되던 문제 수정 및 워치독 추가",
      },
      {
        game: "common",
        type: "IMPROVE",
        desc: "모바일 게임 검색창을 화면 상단에 고정(sticky)",
      },
    ],
  },
  {
    version: "v1.26.0",
    releaseDate: "2026-09-02",
    title: "진실의 고개 신규 추가, 지렁이 맵 확장, 로비 모바일 검색 개편",
    changes: [
      {
        game: "hill-of-truth",
        type: "FEAT",
        desc: "진실의 고개 신규 추가 — 2~8인 멀티플레이 엔진, 10개 확정 시나리오 DB, 라운드로빈+패스 진행 방식, 20초 쿨다운 룰 구현",
      },
      {
        game: "worm",
        type: "FEAT",
        desc: "맵을 1.75배로 확장하고 미니맵/성장 단계 비주얼·1등 왕관 추가, 연결 끊김 봇 대체 시스템을 확장 적용",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "모바일에서 전체 게임 목록이 노출되지 않던 문제 해결 및 태그/설명 기반 실시간 검색 필터 추가",
      },
      {
        game: "dalmuti",
        type: "FIX",
        desc: "5인 귀족↔거지 세금 교환 트랜잭션 버그 조사 및 대형 카드 교환 하이라이트 팝업 추가",
      },
      {
        game: "dalmuti",
        type: "FEAT",
        desc: "개인별 비공개 세금 교환 히스토리 패널(우측) 추가",
      },
      {
        game: "rat-a-tat-cat",
        type: "FIX",
        desc: "스킵 버튼을 눌러도 본인 카드 3초 확인이 보장되도록 수정",
      },
    ],
  },
  {
    version: "v1.25.0",
    releaseDate: "2026-09-01",
    title: "쇼미더코인 동전 공개 규칙 개편, 망각의 지뢰 룰 반전, 러브 윈즈 올 버그 수정",
    changes: [
      {
        game: "show-me-the-coin",
        type: "FEAT",
        desc: "제출된 정확한 동전 개수를 양측에 공개하고, 후공은 선공이 낸 개수의 ±1 범위 안에서만 제출하도록 규칙 변경(동시 제출 → 순차 제출로 전환)",
      },
      {
        game: "mine-of-oblivion",
        type: "FEAT",
        desc: "지뢰 설치를 양측 시작 칸 모두에서 금지하도록 룰 반전, 플레이어 말을 색상별 체스 폰 디자인으로 교체",
      },
      {
        game: "love-wins-all",
        type: "FIX",
        desc: "매우 드문 경로에서 종료 결과창이 영원히 뜨지 않던 버그 수정, 매칭 팟(사이드팟) 정산 룰 구현, 베팅 퀵버튼과 체크·레이즈·선언 액션 연출 추가",
      },
      {
        game: "love-wins-all",
        type: "FIX",
        desc: "기본 모드에서 카드 선택 영역을 클릭할 때마다 카드가 아래로 계속 쌓이던 렌더링 버그 수정",
      },
    ],
  },
  {
    version: "v1.24.0",
    releaseDate: "2026-08-31",
    title: "망각의 지뢰 신규 추가 및 다수 게임 비주얼 전면 개편",
    changes: [
      {
        game: "mine-of-oblivion",
        type: "FEAT",
        desc: "망각의 지뢰 신규 추가 후 즉시 11×11 마인스위퍼 스타일 보물 경쟁전으로 전면 개편",
      },
      {
        game: "show-me-the-coin",
        type: "FEAT",
        desc: "엔진 전면 재작성 및 전 액션 시각효과 구현, 실시간 배팅 뱃지·비공개 칩 환전 HUD·무제한 레이즈 퀵버튼·코인 슬램 FX 추가, 동전과 칩을 분리 표시",
      },
      {
        game: "lost-cities",
        type: "FEAT",
        desc: "비주얼 테마 리뉴얼, 액션 이펙트 및 실시간 원정 점수 HUD 구현",
      },
      {
        game: "love-wins-all",
        type: "FEAT",
        desc: "실시간 족보 조합 표시 및 액션 시각효과 전반 추가",
      },
      {
        game: "rat-a-tat-cat",
        type: "FIX",
        desc: "카드 플립 버그 수정, 획득 연출과 콜(call) 선언 연출 추가, 턴 액션 완료 후 콜 허용하도록 규칙 수정",
      },
      {
        game: "for-sale",
        type: "FIX",
        desc: "저해상도 이미지가 늘어나 깨져 보이던 수표·코인을 선명한 벡터(SVG) 화폐 컴포넌트로 교체",
      },
      {
        game: "show-me-the-coin",
        type: "FIX",
        desc: "상대 배팅 금액이 실시간으로 표시되지 않던 문제 수정",
      },
      {
        game: "lost-cities",
        type: "FIX",
        desc: "AI 봇이 원정을 적극적으로 진행하고 카드 배치를 최적화하도록 의사결정 엔진 개편",
      },
    ],
  },
  {
    version: "v1.23.0",
    releaseDate: "2026-08-30",
    title: "로스트 시티즈·쇼미더코인·랫어탯캣·러브 윈즈 올 신규 추가",
    changes: [
      { game: "lost-cities", type: "FEAT", desc: "로스트 시티즈(Lost Cities) 신규 추가" },
      { game: "show-me-the-coin", type: "FEAT", desc: "쇼미더코인 신규 추가" },
      { game: "rat-a-tat-cat", type: "FEAT", desc: "랫어탯캣 신규 추가" },
      {
        game: "love-wins-all",
        type: "FEAT",
        desc: "러브 윈즈 올 신규 추가(갱신된 룰북 기준 전면 재작성)",
      },
      {
        game: "summoners-rift",
        type: "FEAT",
        desc: "던전 몬스터/카드 리빌을 3~5초 유지 후 스킵 버튼으로 넘기는 방식 도입, HP바 히트 연출·패스 슬램 이펙트 및 상태 표시 추가",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "로비에서 엔터키로 방 즉시 생성/입장 가능, 프로필 기본 아바타를 전 게임 공통 적용",
      },
      {
        game: "five-cucumbers",
        type: "FEAT",
        desc: "트릭 결과를 3초간 유지하고 스킵 버튼 제공",
      },
    ],
  },
  {
    version: "v1.22.0",
    releaseDate: "2026-08-29",
    title: "연결 끊김 봇 대체 시스템 및 내기 정산 장부 개편",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "플레이어 연결 끊김 시 투표 기반으로 봇이 대신 플레이하는 시스템 도입(방 붕괴 방지)",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "슬롯 기반 내기 정산 장부 및 엑셀 스타일 사후 별칭 병합 UI 신규 구현",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "모바일 아래로 스와이프 닫기 제스처, 채팅/배팅 패널 터치 영역 확대, 넷플릭스 스타일 카테고리 가로 스크롤 로비 UI 추가",
      },
      {
        game: "pieces-of-language",
        type: "FEAT",
        desc: "한글 자모 실시간 트래커를 갖춘 직접 텍스트 입력 방식 추가",
      },
      {
        game: "grid-poker",
        type: "FEAT",
        desc: "라운드 채점/결과 연출에 빨리감기 스킵 버튼 추가 및 이펙트 배치 재설계",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "게스트도 비밀번호를 걸어 버그 리포트를 제출할 수 있도록 허용",
      },
      {
        game: "common",
        type: "FIX",
        desc: "로비의 세로로 쪼개져 보이던 텍스트 줄바꿈 및 모바일 타이포그래피 수정",
      },
    ],
  },
  {
    version: "v1.21.0",
    releaseDate: "2026-08-28",
    title: "SFX 공백 보완 및 모바일 이탈 가드 강화",
    changes: [
      { game: "common", type: "FEAT", desc: "6개 게임에 남아있던 액션 SFX 공백을 전부 보완" },
      {
        game: "common",
        type: "FEAT",
        desc: "전 게임 공통 이탈 가드(leave guard) 및 백그라운드 소켓 재연결 안정성 강화",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "버그 리포트에 작성자/관리자 권한 기반 수정·삭제 기능 추가",
      },
      {
        game: "no-thanks",
        type: "FIX",
        desc: "카드/칩 획득 로그가 게임 채팅에 그대로 노출되던 문제 수정",
      },
    ],
  },
  {
    version: "v1.20.0",
    releaseDate: "2026-08-27",
    title: "게임별 BGM/SFX 시스템 및 패치노트 모달 도입",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "게임별 전용 BGM과 액션 SFX 시스템 도입(기본 음소거 모드)",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "헤더에 최신순 패치노트 모달 및 신규 알림 뱃지 추가",
      },
      {
        game: "common",
        type: "FIX",
        desc: "Web Audio 버퍼 풀링으로 SFX 끊김/누락 현상 해결, 허브 박스아트·라스베가스 카지노 사진을 원래대로 롤백",
      },
      {
        game: "mal-dalli-ja",
        type: "FIX",
        desc: "말 이동 로그가 게임 채팅에 노출되던 문제 수정",
      },
    ],
  },
  {
    version: "v1.19.0",
    releaseDate: "2026-08-26",
    title: "실시간 채팅 18개 게임 확장",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "실시간 글로벌 로비 채팅 및 게임 내 플로팅 채팅(액션 로그 포함)을 18개 온라인 게임 전체로 확장",
      },
    ],
  },
  {
    version: "v1.18.0",
    releaseDate: "2026-08-25",
    title: "말달리자 질주 연출 및 달무티 5대 신분 체계 개편",
    changes: [
      {
        game: "mal-dalli-ja",
        type: "FEAT",
        desc: "역동적인 질주 애니메이션, 흙먼지 트레일, 착지 임팩트 연출 추가",
      },
      {
        game: "dalmuti",
        type: "FEAT",
        desc: "왕·귀족·평민·거지·노예 5대 신분 체계로 개편, 세금·조공 및 평민 상호 카드 교환 페이즈 신설",
      },
      {
        game: "dalmuti",
        type: "FEAT",
        desc: "평민 카드 선택 모달, 상대에게 교환 카드 비공개 처리, 카드 이동 글로우 VFX 추가",
      },
      {
        game: "mal-dalli-ja",
        type: "FIX",
        desc: "재접속 시 상태 동기화 경쟁 조건(스테일 스냅샷)으로 말이 사라지거나 남는 버그 및 슬라이드 전환 속도 문제 수정",
      },
    ],
  },
  {
    version: "v1.17.0",
    releaseDate: "2026-08-24",
    title: "라스베가스 배팅존 정렬 및 그리드포커 승리 연출 개선",
    changes: [
      {
        game: "las-vegas",
        type: "FEAT",
        desc: "배팅존 지폐 카드 겹침을 제거하고 나란히 정렬해 순위별 금액을 가림 없이 확인 가능하도록 개선",
      },
      {
        game: "grid-poker",
        type: "FEAT",
        desc: "라운드 승리 시 골드 파티클·화면 흔들림 연출과 승자 프로필 표시, 라운드 승수 카운터 추가",
      },
    ],
  },
  {
    version: "v1.16.0",
    releaseDate: "2026-08-23",
    title: "라스베가스 카지노 테마 전면 개편",
    changes: [
      {
        game: "las-vegas",
        type: "FEAT",
        desc: "카지노 테마 아트워크로 배팅존 전면 개편, 실사 이미지·개별 주사위 행 렌더링, 동점 무효 처리, 상대 굴림 뷰어 및 실시간 배당 표시 추가",
      },
      {
        game: "destiny-war-39",
        type: "FIX",
        desc: "모바일 화면 가독성 강화(역방향 카드/폰트 확대), 상대 예측·히든 카드 정보 차단 및 뒤로가기 방지",
      },
    ],
  },
  {
    version: "v1.15.0",
    releaseDate: "2026-08-22",
    title: "운명전쟁39·뱅 8인 모드 및 다수 게임 시각효과 강화",
    changes: [
      {
        game: "destiny-war-39",
        type: "FEAT",
        desc: "좌측 랭킹 리더보드/우측 예측 패널 분리, 턴 순서 뱃지 및 카드플레이 임팩트 연출, 히든 공개 연출 추가, 6인·7인 모드 지원",
      },
      {
        game: "bang",
        type: "FEAT",
        desc: "8인 모드 공식 역할 분배 및 무법자 2인 밸런스 지원",
      },
      {
        game: "worm",
        type: "FEAT",
        desc: "먹이 섭취·자폭·꼬리 절단 파티클 연출과 대형 처치 이펙트·전멸 배너 추가",
      },
      {
        game: "avalon",
        type: "FEAT",
        desc: "영웅 능력·투표 제출·퀘스트 결과 시각효과 추가",
      },
      {
        game: "destiny-war-39",
        type: "FIX",
        desc: "트릭 판정 중 플레이된 카드가 순간적으로 사라지거나 그림자 겹침으로 투명해지던 버그 수정",
      },
    ],
  },
  {
    version: "v1.14.0",
    releaseDate: "2026-08-21",
    title: "8인 모드 확장 및 페루도·뱅·소환사의 협곡 대규모 개편",
    changes: [
      {
        game: "perudo",
        type: "FEAT",
        desc: "사각 4변 테두리 트랙(1~20)으로 전면 개편, 30칸 트랙 순서 및 역행 입찰 방지 적용",
      },
      {
        game: "bang",
        type: "FEAT",
        desc: "카드 호버 UX 재설계, 체력/역할 가시성 강화, 중앙 카드플레이 배너 및 액션 연출 추가",
      },
      {
        game: "summoners-rift",
        type: "FEAT",
        desc: "던전 덱 카운트, 장비 해제 오버레이, 히어로 카드 UI, 룰 가이드 패널, 이전 라운드 히스토리 및 공용 던전 전투 뷰어 추가",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "운명전쟁39·그리드포커·코요테를 8인 모드로 확장하고 허브에 8인 필터 옵션 추가",
      },
      {
        game: "avalon",
        type: "FEAT",
        desc: "역할 능력과 팀 목표를 보여주는 우측 사이드바 패널 추가",
      },
    ],
  },
  {
    version: "v1.13.1",
    releaseDate: "2026-08-20",
    title: "페루도 보드 재설계 및 버그 수정",
    changes: [
      {
        game: "perudo",
        type: "IMPROVE",
        desc: "중앙 다이스 무덤 + 사각 트랙으로 보드 재설계, 보라색 주사위 확대 및 우측 트랙 잘림 현상 수정",
      },
      {
        game: "perudo",
        type: "FIX",
        desc: "동일 수량에서 눈 증가 입찰 허용 및 2눈 보드 마커 매핑 버그 수정",
      },
    ],
  },
  {
    version: "v1.13.0",
    releaseDate: "2026-08-19",
    title: "그리드포커 시각효과 및 페루도 보드 개편",
    changes: [
      {
        game: "grid-poker",
        type: "FEAT",
        desc: "카드 배치 펄스 및 라인 완성 시 족보 시각효과 추가",
      },
      {
        game: "perudo",
        type: "IMPROVE",
        desc: "보드 UI를 신규 트랙 이미지로 교체하고 선형 트랙 순서 적용, 역행 입찰 방지",
      },
      {
        game: "pieces-of-language",
        type: "FIX",
        desc: "힌트 공개 글자 수를 정확히 절반으로 내림 계산하도록 수정",
      },
    ],
  },
  {
    version: "v1.12.0",
    releaseDate: "2026-08-18",
    title: "운명전쟁39 신규 추가",
    changes: [
      {
        game: "destiny-war-39",
        type: "FEAT",
        desc: "운명전쟁39 신규 추가 — 예측 스코어보드, 트릭 전환 딜레이, 라운드 카드 히스토리 뷰",
      },
      {
        game: "destiny-war-39",
        type: "FIX",
        desc: "0카드 트릭 판정 로직 오류 및 역방향 카드 시각 표시 개선",
      },
    ],
  },
  {
    version: "v1.11.2",
    releaseDate: "2026-08-17",
    title: "언어의 조각 힌트 규칙 및 페루도 룰 정비",
    changes: [
      {
        game: "pieces-of-language",
        type: "FIX",
        desc: "힌트는 1회 이상 실패한 뒤에만 열리도록 하고 글자 50% 공개로 조정",
      },
      {
        game: "perudo",
        type: "IMPROVE",
        desc: "팔라피코 규칙 제거, 정확히 부르기(exact call) 시 주사위 제한 해제 등 최신 룰북에 맞춰 정비",
      },
    ],
  },
  {
    version: "v1.11.1",
    releaseDate: "2026-08-16",
    title: "말달리자 이동 제한 및 페루도 주사위 UI 정비",
    changes: [
      {
        game: "mal-dalli-ja",
        type: "FIX",
        desc: "슬라이드 이동을 상하좌우 4방향으로 제한(하우스룰)",
      },
      {
        game: "perudo",
        type: "IMPROVE",
        desc: "실사 사진 스타일의 탑다운 주사위 UI 적용, 입찰 진행 회귀 테스트 보강",
      },
    ],
  },
  {
    version: "v1.11.0",
    releaseDate: "2026-08-15",
    title: "장르 필터 도입 및 AI 봇 알고리즘 고도화",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "대시보드에 넷플릭스 데스게임 시리즈 그룹핑 및 장르 필터 카테고리 추가",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "PIMC·ISMCTS·알파-베타 가지치기 알고리즘을 도입하고 Web Worker로 오프로드해 AI 봇을 강화",
      },
      {
        game: "common",
        type: "FIX",
        desc: "전 게임 공통 난이도 1~10단계 선택/로직이 정상 반영되지 않던 문제 수정",
      },
      {
        game: "perudo",
        type: "IMPROVE",
        desc: "실제 페루도 보드 디자인 및 플레이어별 주사위 색상 반영",
      },
      {
        game: "five-cucumbers",
        type: "IMPROVE",
        desc: "카드 크기를 키우고 원작 카드 비주얼에 맞춰 디자인 조정",
      },
    ],
  },
  {
    version: "v1.10.0",
    releaseDate: "2026-08-14",
    title: "말달리자 오아시스 존 하우스룰 복원",
    changes: [
      {
        game: "mal-dalli-ja",
        type: "FEAT",
        desc: "오아시스 존을 복원하고 넷플릭스 데스게임 L자 이동 제한 하우스룰 적용, 참조 이미지 기준으로 보드 레이아웃 정정",
      },
    ],
  },
  {
    version: "v1.9.0",
    releaseDate: "2026-08-13",
    title: "AI 봇 난이도 시스템 11개 게임 전면 적용 및 계정 시스템 구축",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "AI 봇 난이도 1~10단계 시스템을 포세일·코요테·라스베가스·그리드포커·소환사의 협곡·5개의 오이·달무티·러브레터·쿠데타·언어의 조각·말달리자 11개 게임에 전면 적용",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "계정·구독 이용권(entitlement)·게스트 모드를 신규 구축",
      },
    ],
  },
  {
    version: "v1.8.0",
    releaseDate: "2026-08-12",
    title: "웜 신규 추가 및 범용 AI 봇 시스템 도입",
    changes: [
      {
        game: "worm",
        type: "FEAT",
        desc: "웜(Worm) 신규 추가 후 주사위 방식에서 실시간 캔버스 슬리더 방식으로 전면 리팩터",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "전 게임 공통 범용 AI 봇 시스템 도입 — 인간·봇 혼합 로비 구성 지원",
      },
      {
        game: "pieces-of-language",
        type: "FEAT",
        desc: "공유 자원 풀, 캐릭터별 라이트 인디케이터, 2×N 그리드 히스토리 UI로 개편",
      },
    ],
  },
  {
    version: "v1.7.0",
    releaseDate: "2026-08-11",
    title: "언어의 조각·쿠데타 신규 추가 및 버그 리포트 기능 도입",
    changes: [
      {
        game: "pieces-of-language",
        type: "FEAT",
        desc: "언어의 조각 신규 추가 후 공유 정답 단어·턴제 색상 힌트 방식으로 개편",
      },
      { game: "coup", type: "FEAT", desc: "쿠데타(레지스탕스: 쿠) 신규 추가" },
      {
        game: "common",
        type: "FEAT",
        desc: "파일 첨부가 가능한 버그 리포트 제출 폼 및 게시판 페이지 신규 추가",
      },
      {
        game: "mal-dalli-ja",
        type: "FIX",
        desc: "말 초기 배치를 대각선 4코너 기준으로 정정",
      },
    ],
  },
  {
    version: "v1.6.0",
    releaseDate: "2026-08-10",
    title: "달무티·코요테·포세일·러브레터·말달리자 신규 추가",
    changes: [
      { game: "dalmuti", type: "FEAT", desc: "달무티 신규 추가" },
      {
        game: "coyote",
        type: "FEAT",
        desc: "코요테 신규 추가(인디언 포커, 목숨을 3깃털에서 2하트로 조정)",
      },
      {
        game: "for-sale",
        type: "FEAT",
        desc: "포세일 신규 추가 — 입찰 코인 애니메이션, 실시간 입찰가·수표 합계 표시",
      },
      { game: "love-letter", type: "FEAT", desc: "러브레터 신규 추가" },
      {
        game: "mal-dalli-ja",
        type: "FEAT",
        desc: "말달리자 신규 추가 — 넷플릭스 데스게임 하우스룰 기반",
      },
      {
        game: "five-cucumbers",
        type: "FIX",
        desc: "마지막 트릭 동점 시 후공에게 오이를 배정하는 타이브레이커 규칙 적용",
      },
    ],
  },
  {
    version: "v1.5.0",
    releaseDate: "2026-08-09",
    title: "스플렌더·5개의 오이·라스베가스·소환사의 협곡 신규 추가",
    changes: [
      { game: "splendor", type: "FEAT", desc: "스플렌더 신규 추가" },
      {
        game: "five-cucumbers",
        type: "FEAT",
        desc: "5개의 오이 신규 추가 — 카드플레이·오이 획득 연출 포함",
      },
      { game: "las-vegas", type: "FEAT", desc: "라스베가스 신규 추가" },
      {
        game: "summoners-rift",
        type: "FEAT",
        desc: "소환사의 협곡(던전오브맨덤 패러디) 신규 추가",
      },
      {
        game: "common",
        type: "IMPROVE",
        desc: "준비중 게임을 목록 뒤로 정렬, 누락돼 있던 게임 이미지 보완",
      },
    ],
  },
  {
    version: "v1.4.0",
    releaseDate: "2026-08-08",
    title: "페루도·센추리·스팟 더 디퍼런스 신규 추가",
    changes: [
      {
        game: "perudo",
        type: "FEAT",
        desc: "페루도 신규 추가 — 원형 배팅 트랙, 실물 보드 리스킨, 3D WebGL 주사위, 차등 다이스 페널티 룰까지 당일 대규모 반복 개선",
      },
      {
        game: "century",
        type: "FEAT",
        desc: "센추리: 스파이스 로드 신규 추가 — 카드 마켓 UI, 카트 인벤토리, 현실적 카드 디자인",
      },
      {
        game: "spot-difference",
        type: "FEAT",
        desc: "스팟 더 디퍼런스 신규 추가 — 사진 업로드 모드, 팀 합산 점수",
      },
      {
        game: "grid-poker",
        type: "FEAT",
        desc: "방 설정에 타이머 시간 커스터마이징 옵션 추가",
      },
      {
        game: "common",
        type: "IMPROVE",
        desc: "5개 게임에 박스아트 실사진 썸네일 적용, 이미지 크롭 방식 개선",
      },
    ],
  },
  {
    version: "v1.3.0",
    releaseDate: "2026-08-07",
    title: "노 땡스 신규 추가 및 사운드 엔진 도입",
    changes: [
      {
        game: "no-thanks",
        type: "FEAT",
        desc: "노 땡스! 신규 추가 — 룰 엔진·보드 UI·온라인 방, 코인토스 연출, 칩 공개 범위(chipVisibility) 선택 모드, 카드 카운트 시각화까지 당일 완주",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "합성 사운드 엔진(BGM/SFX) 신규 도입",
      },
      {
        game: "grid-poker",
        type: "FEAT",
        desc: "보드/카드 확대, 딜러 리빌 연출, 타이머 추가",
      },
      {
        game: "common",
        type: "FEAT",
        desc: "뱅·아발론·하나미코지 방 닉네임을 내기 명단에 매핑, 내기 빠른 정산 버튼·스테퍼 추가",
      },
    ],
  },
  {
    version: "v1.2.0",
    releaseDate: "2026-08-05",
    title: "그리드포커 실시간 공용카드 표시 및 뱅 버그 수정",
    changes: [
      {
        game: "grid-poker",
        type: "FEAT",
        desc: "상대방의 실시간 공용 카드 배치를 표시하고 제출 시 완성된 포커 족보를 함께 표기",
      },
      {
        game: "bang",
        type: "FIX",
        desc: "부관 처치 시 장비 손실 처리 및 마지막 총알 맥주 생존 룰 수정",
      },
      {
        game: "bang",
        type: "FIX",
        desc: "손패가 생명력을 초과할 때 중간에 카드 플레이가 막히던 버그 수정",
      },
    ],
  },
  {
    version: "v1.1.0",
    releaseDate: "2026-08-04",
    title: "뱅·그리드포커·아발론 신규 추가",
    changes: [
      { game: "bang", type: "FEAT", desc: "뱅! 신규 추가" },
      { game: "grid-poker", type: "FEAT", desc: "그리드포커 신규 추가" },
      { game: "avalon", type: "FEAT", desc: "아발론 엔진·UI·테스트 신규 추가" },
      {
        game: "common",
        type: "FEAT",
        desc: "재접속 상태 동기화 및 방 정원 초과 체크 기능 추가",
      },
    ],
  },
  {
    version: "v1.0.1",
    releaseDate: "2026-08-02",
    title: "하나미코지 제안 액션 버그 수정",
    changes: [
      {
        game: "hanamikoji",
        type: "FIX",
        desc: "경합(제안) 액션이 제출되지 않던 버그 수정 및 보드 비주얼 리디자인",
      },
    ],
  },
  {
    version: "v1.0.0",
    releaseDate: "2026-08-01",
    title: "보드게임 허브 최초 오픈",
    changes: [
      {
        game: "common",
        type: "FEAT",
        desc: "보드게임 허브 최초 오픈, 내기 정산 사이드바 시스템 도입",
      },
      {
        game: "hanamikoji",
        type: "FEAT",
        desc: "하나미코지를 Supabase Realtime 기반 실시간 온라인 대전으로 전환, 룰북·툴팁 추가",
      },
    ],
  },
];

/** Newest version — drives both the header button label and the "New" badge check. */
export const LATEST_PATCH_VERSION = PATCH_NOTES[0].version;

/**
 * Resolves a change's game tag to display metadata. `"common"` gets a fixed
 * 🎮 badge; any real `GameId` is looked up in the single source of truth
 * (`GAME_REGISTRY`) so labels/emoji never drift out of sync with the game
 * catalog. Falls back to the raw tag if a game is ever removed from the
 * registry without its old patch-note entries being pruned.
 */
export function getPatchNoteGameMeta(tag: PatchNoteGameTag): { emoji: string; label: string } {
  if (tag === "common") return { emoji: "🎮", label: "공통" };
  const meta = GAME_REGISTRY.find((g) => g.id === tag);
  return meta ? { emoji: meta.thumbnail.emoji, label: meta.name } : { emoji: "🎲", label: tag };
}
