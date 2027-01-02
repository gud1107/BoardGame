import { PATCH_NOTES, type PatchNoteChange, type PatchNoteEntry, type PatchNoteGameTag } from "./patchNotes";

/**
 * The patch-notes page shows one card per **date**, not per version (2026-10-21
 * user request): one day often ships several versions, and the same game used
 * to appear in several cards that day. Within a day, all of a game's lines are
 * merged into one group; a group with this many lines or more starts folded,
 * showing only a one-line summary.
 */
export const DAY_GROUP_COLLAPSE_AT = 4;

/**
 * Whole-day fold (2026-12-13 user request: "most people don't read every
 * line, it should feel like a by-date log"). A day card whose visible rows
 * (a folded game group counts as one row) exceed `DAY_FOLD_OVER` shows only
 * its first groups up to `DAY_PREVIEW_ROWS` rows; the rest sit behind a
 * "더 보기" toggle. Short days are never folded.
 */
export const DAY_FOLD_OVER = 7;
export const DAY_PREVIEW_ROWS = 4;

/**
 * One-line summary shown for a folded day group, keyed by releaseDate then
 * game. **Required** for every group of `DAY_GROUP_COLLAPSE_AT`+ lines
 * (patchNoteDays.test.ts fails otherwise) — when you add patch-note lines
 * that push a game past that on one date, add or update its summary here.
 * Keep it short (≤ 80 chars), headline features only.
 */
export const PATCH_NOTE_DAY_SUMMARIES: Record<string, Partial<Record<PatchNoteGameTag, string>>> = {
  "2027-01-03": {
    common: "🔎 폰에서 더 잘 보이고 더 잘 눌리게 — 큰 글자 · 큰 대기실 버튼 · 새 나가기 창 · 구분되는 봇 이름",
  },
  "2027-01-02": {
    "horror-elevator": "🛗 0.3초 만에 여닫히는 문 · 반대 버튼으로 코앞에서 뒤집기 · 막판에 달려드는 괴물",
    "one-card": "🃏 원카드 새 단장 — 차례가 한눈에 보이는 둥근 테이블, 새 이펙트, 더 잘 내지는 카드",
  },
  "2026-12-30": {
    "claw-catch": "🧸 새 게임 인형뽑기 한판 — 출구 바로 앞에서 툭! 기계 한 대를 같이 쓰는 1~6인 3D 인형뽑기",
  },
  "2026-12-28": {
    "torch-expedition": "🔥 횃불 원정대가 3D 던전으로 — 처음이어도 지금 할 일과 추천 카드를 바로 알려 줘요",
    "bullet-parcel": "📦 탄막 택배, 진짜 택배 근무로 — 상자를 들고 문 앞까지, 개·폭염·소나기·부재중·클레임·야간 물량",
    "hanpan-fight": "👊 새 게임 한판 붙자! — 여섯 무술인이 링에서 맞붙는 1~6인 실시간 3D 격투",
  },
  "2026-12-27": {
    "ball-storm": "⛈️ 새 게임 공벼락 — 사방에서 쏟아지는 공을 피해 끝까지 버티는 1~8인 3D 서바이벌",
    "shadow-sculptor": "🏮 새 게임 그림자 조각가 — 조각을 돌려 한지 그림자를 맞추는 1~8인 3D 퍼즐",
  },
  "2026-12-26": {
    common: "🔊 게임 소리 총점검(작은 배경음·묻히던 효과음) · 🎬 모든 게임에 미리보기 영상",
    "windup-pretend": "🗝️ 새 게임 태엽 인형인 척 — 태엽 인형 틈에 숨어 장난치고 탈출하는 2~6인 실시간 3D 숨바꼭질",
    "veil-of-ignorance": "🎭 새 게임 무지의 장막 — 누구로 태어날지 모른 채 법에 투표하는 3~8인 철학 게임",
  },
  "2026-12-25": {
    "one-card": "🃏 새 게임 원카드 — 공격·받아치기·원카드 외치기까지, 손패를 먼저 터는 2~8인 트럼프 게임",
    "dream-sketchbook": "🎴 새 게임 꿈결 화첩 — 한 줄 이야기로 꿈 카드를 숨기고 찾는 3~8인 그림 카드 파티",
    "lifeboat-rush": "🛟 딱 맞춰 타! 렉 줄이기·부드러운 움직임 · 오르골 자장가 왈츠로 배경음을 오싹하게",
    common: "😇 처음 하는 게임에 천사 도우미 · 🔗 초대 링크가 카톡에서 게임 카드로 보이고, 폰은 공유 창이 바로 떠요",
    "zodiac-clap": "👏 새 게임 짝짝짝 십이지 — 손패 끝과 마당을 뒤집어 같은 띠 셋을 모으는 3~6인 기억력 게임 · 폰에선 마당 카드 크게, 첫 판엔 두 번 눌러 뒤집기",
    "moonless-village": "🌑 새 게임 그믐 마을 — 진행자가 이끄는 5~12인 정체 추리, 역할 23종·증언·유령표·귓속말",
    "tiger-pass": "🐯 새 게임 호랑이 고개 — 짝꿍과 2:2로 한 단계씩 올라타는 팀 클라이밍, 산사태·장담·쌍봉 등정",
    "firefly-garden": "🪲 새 게임 반딧불 정원 — 카드 한 장을 심기·씨앗·거름 세 가지로 쓰는 2~5인 엔진 빌딩",
    "mind-frequency": "📻 새 게임 마음 주파수 — DJ의 단어 하나로 비밀 주파수를 맞히는 2~8인 감 맞히기 파티",
    "bullet-parcel": "📦 새 게임 탄막 택배 — 피하면서 주운 ⭐를 상대 마당에 탄막으로 보내는 2~6인 실시간 서바이벌",
    "seal-breakers": "🔮 새 게임 봉인 해제단 — 내 숫자는 나만 아는 2~5인 협동 추리, 틀리면 균열과 ↑/↓ 표식",
  },
  "2026-12-24": {
    "lifeboat-rush": "🛟 새 게임 딱 맞춰 타! — 부른 인원만큼 딱 맞춰 구명보트에 타야 사는 3~12인 실시간 3D 서바이벌",
    "robo-vacuum": "🤖 새 게임 로봇청소기 대소동 — 카드 5장을 몰래 꽂아 동시에 움직이고, 먼지는 충전기에 비워야 점수",
    "torch-expedition": "🔥 새 게임 횃불 원정대 — 1~4명이 카드로 싸우며 던전을 내려가는 협동 로그라이크, 횃불이 꺼지기 전에 보스까지",
    "pocha-panic": "🏮 새 게임 포장마차 대소동 — 썰고·익히고·담고·서빙, 불 끄고 설거지까지 실시간 3D 협동 요리",
    common: "🔔 턴제 게임 44개에 'MY TURN!' 배너 · 동시 선택은 '골라주세요!' · 다른 탭·재접속도 OK · 크기 설정(자동·크게·작게·끔)",
  },
  "2026-12-20": {
    "fruit-bell": "🔔 과일 종 땡! — 카드 +/− 팝업 · 땡! 연출 · 같이 친 사람은 친 순서와 늦은 시간 표시",
    "horror-elevator": "🛗 새 게임 공포의 엘리베이터 — 3D 복도, 괴물 22종+히든, 그림 도감, 손님 목소리 · 화면 깜빡임 수정",
    "strange-corridor": "🏃 이상한 복도 탈출 모드 — 이상하면 뒤로·아니면 앞으로, 2층·1층·지하 계단, 출구 8까지 레이스 · 🎯 조준점 지목",
    common: "⚡ 렉 줄이기 — 로비 스크롤 가볍게 · 3D 그림자는 움직일 때만 · 테이블 입장 단계 표시 · 💭 생각 중 · 포스터 부드럽게 · 버튼 눌림",
  },
  "2026-12-14": {
    common: "⛶ 게임은 전체화면으로 시작(끄기·나가기는 늘 위에) · 화면 꺼짐 방지 · 🔔 내 차례 탭 알림 · ⋯ 메뉴 · 🌀 움직임 줄이기 · 입장 화면",
  },
  "2026-12-13": {
    "rope-untangle": "🪢 새 게임 엉킨 줄 풀기 — 같은 판 동시 레이스 · 꼰 밧줄 · 안 가려지는 매듭 · 닿는 띠와 구멍 먼저 고르기",
    "pin-panic": "🎳 새 게임 핀의 반격 — 볼링공을 피하는 핀 서바이벌(혼자 기록 · 2~6인 볼러 복수) + 맞을 때 쾅·카메라 반동 타격감",
    "diamond-duel": "⚾ 야구 수싸움 — 두 손으로 쥔 배트, 타구 궤적·수비 송구로 결과가 한눈에, 모든 판정에 큰 글씨+효과음, 상대팀 유니폼",
    "tug-race": "🪢 줄다리기 레이스 — 영차엔 두 손 같이(×2), 4인 이상 🤝 호흡 착착 보너스, 들썩이는 관중·진흙탕 연출",
    "cipher-words": "🕵️ 새 게임 암호 단어 작전 — 단어 하나 + 숫자 힌트로 우리 팀 단어를 찾는 4~10인 팀전 · 로비 포스터 · 소리 다듬기",
    common: "📚 게임 도감(장르·인원·난이도·시간 필터 + 입문 코스) · 👋 첫 판 안내와 📖 룰 버튼 · 🎮 미니게임 4종 · 💥 액션 게임 타격감",
  },
  "2026-12-12": {
    "dokkaebi-cave": "👹 새 게임 도깨비 동굴 — 카드마다 몰래 ⛏️/🏃, 같은 위험 두 번이면 붕괴, 혼자 돌아가면 유물 독차지(큰 배너로 안내)",
  },
  "2026-12-11": {
    "split-clue-escape": "🗝️ 새 게임 방탈출: 나눠진 단서 — 장치 6개를 단서를 나눠 들고 채팅으로 풀어 탈출하는 2~4인 협동",
  },
  "2026-12-06": {
    alkkagi: "⚫ 알까기 대전 — 🎒 아이템 6종, 선 플레이어 말고는 🛡️울타리로 시작, 알을 잃으면 아이템 받기",
    "color-recall": "🎨 그 색 그대로 — 몇 점 만점 표시, 라운드마다 모두의 색 공개, 한눈에 보는 순위판, 물감 제한 없음",
    "prism-five": "⚡ 프리즘파이브 — 스킬 단축키가 씹히지 않게, 거대화 전개는 3·FINAL 스테이지에만",
    common: "⚡ 3D 턴제 게임 렉 줄이기·흐린 글씨 밝게, PC에서 3D 테이블을 더 넓게",
  },
  "2026-12-05": {
    coup: "🎭 레지스탕스 쿠 — 테이블 위에 떠오르는 주장 카드(진짜/블러프 도장), 이번 턴 수순 패널, 옆에 펴 둔 능력표",
    "life-skit": "🎭 인생 상황극 — 인물이 다시 나와 앞 선택을 갚는 새 대본, 배역 그 사람의 얼굴·목소리, 몸에 맞는 한복",
    "trick-shot": "🔫 트릭샷 쇼 — 그림으로 새로 그린 6개 맵 배경·총, 실제 권총 소리, 한눈에 보이는 탄창",
    "cheat-exam": "📝 제1교시 부정행위 — 수능급 5지선다, 훔쳐봐서 답을 적는 커닝 도구 4종, 👁 감독관의 눈",
    common: "⚡ 3D 게임 첫 시작 렉 줄이기 — 캐릭터를 미리 준비해 두고 등장, 첫 화면 멈춤·로딩 중 화질 전환 멈춤 해결",
  },
  "2026-12-03": {
    "strange-corridor": "🚪 이상한 복도 — 실제 건물 맵 4종·변신 숨바꼭질식 움직임, 손가락 ✔ 체크 연출과 모든 동작 효과음",
    "one-letter-off": "🔤 한끗 차이 — ✌️ 두 글자 모드, 🧊 VRM 3D 퀴즈쇼 무대, 귓속말·넘기기 없앤 짚기/외치기 규칙",
  },
  "2026-12-02": {
    common: "🔈 앱처럼 쓰는 허브 — 메뉴 효과음, 방향키 카드 이동, 첫 소리 때 끄기 안내, 홈 화면 앱 설치",
  },
  "2026-11-29": {
    "anchor-drop": "⚓ 새 게임 닻 내리기 — 앵커링 효과 심리 추정 게임, 문제 난이도별 확신 폭과 문제 정리",
    "color-recall": "🎨 새 게임 그 색 그대로 — 기억한 색 다시 만들기, 🎨 물감 방울을 섞어 만드는 방식 추가",
    common: "✨ 허브 새 단장과 옆으로 넘기는 추천 배너(플레이 영상), 🎥 3D 1인칭 화면 멈춤 수정, 🌐 공개방 목록 자동 복구, 🤖 봇 채운 방 입장 개선",
  },
  "2026-11-25": {
    "doodle-phone": "🖍️ 봇이 밑그림을 색칠하고 한 줄 해설, 더 많이 덧그리기, 👀 손그림 오인식 수정",
    common: "🧑 실사풍 캐릭터 6명과 표정·목소리, 🗣️ 빠진 목소리 추가, 💇 3D 캐릭터 가볍게",
  },
  "2026-11-24": {
    "doodle-phone": "✏️ 봇이 앞 그림을 보고 어울리게 덧그리기 — 못 알아본 손그림도, 같은 펜 그림체, 🎩 모자·배경·반짝이",
  },
  "2026-11-23": {
    "hundred-tales": "🧭 판단 채점 코치·추천·리포트, ✨ 모든 행동 연출, 🔊 효과음 추가, ⚡ 렉 줄이기",
  },
  "2026-11-22": {
    common: "🗂️ 보드게임허브 개편 — 인기·장르별 섹션, 큰 글씨, 검색창 위로, ⚙ 필터 한 줄, 카드 표시 2개로",
  },
  "2026-11-16": {
    "spot-difference": "🎁 보너스 라운드 — 대칭 거울·기억력·흐려지는 그림·같은 그림 찾기, ✨ 화질 업, 📸 사진 판정 수정",
  },
  "2026-11-14": {
    "morph-hide": "👮 점검원이 진짜 순경 차림·자연스러운 몸짓, 🔍 더 선명한 화면·바닥 질감 2배·부드러운 노을 하늘",
    "thin-ice-party": "🧊 새 게임 살얼음 파티 — 금 가는 얼음·점프·내려찍기·해빙 경보·유령 투표, 🔊 모든 동작 효과음·3단계 BGM",
  },
  "2026-11-08": {
    "time-loop-heist": "⏳ 새 게임 시간 루프 도둑단 — 루프마다 동시 녹화, 유령·⚠️ 시간 역설, 작전 4개, 🔍 휴대폰 3D 확대",
    "morph-hide": "🃏 증강 고를 때 전체 화면 잠시 해제, 🖥️ PC 큰 화면, 🎭 숨은 모습 진열대, 🗣️ 캐릭터 목소리 감정표현·외침, 👯 분신 제자리",
    common: "🔗 온라인 판 어긋남 자동 복구, ⏳ 장고 게임 무응답 투표 2분, 🧹 준비중 게임 11종 정리",
    "play-dead": "🧬 1·4·7라운드 증강 3택 1 — 23종, 시체에서도 작동하는 부비트랩·명배우, 🪖 BGM·효과음, 🔊 증강 전용 효과음",
  },
  "2026-11-07": {
    "era-march": "✨ 전투 중 증강 3택 1 — 51종(견제 카드 포함), 같은 등급 공정 추첨, 🔍 증강 비교 창, 🤖 봇 증강 선택",
    "morph-hide": "🃏 술래·숨는 쪽 증강(28+12종), 사냥 중 증강 패널, 📋 Tab 라운드 현황, 👮 술래 경찰 모자",
    "merge-defense": "✨ 3·10·18웨이브 증강 3택 1 — 31종, 같은 등급 공정 추첨, 🔄 새로고침, 상대 증강 표시, ⚖️ 봇 2,400판 밸런스, 📈 카드별 내 보드 체감 수치, ✨ 증강 비교 창",
  },
  "2026-11-06": {
    "morph-hide": "🔨 무기·공격 모션, 🏁 꼼꼬미 규칙, ⚡ 렉 줄이기, ⚖️ 헛손질 연속 가중·잡으면 회복, 🤖 셀프플레이 AI, 🧑‍🎤 VRM 캐릭터, 👁 둘러보기·↩ 뒤돌기",
  },
  "2026-11-05": {
    "morph-hide": "🦎 새 게임 변신 숨바꼭질 — 실시간 3D 변신 숨바꼭질, 시간별 무기, 🎥 배그식 3인칭",
  },
  "2026-11-04": {
    "hide-and-seek": "🫣 새 게임 한밤의 숨바꼭질 — 3D 저택을 직접 걸어 숨기, 🔦 손전등·🏃 찜!, 🤖 AI 봇, 🎵 소리",
  },
  "2026-11-01": {
    "star-rummy": "🌌 새 게임 별빛 러미 — 숫자 타일 런·그룹, 🔭 관측소, 🧊 천문대 3D, ✨ 첫 관측 도우미",
    "play-dead": "💀 새 게임 죽은척 대작전 — 몰래 고르고 동시에 쏘는 블러프 총격전, 🪖 전장에 모두 엎드려 엄폐",
    coup: "💥 화려한 연출, 🎭 행동·방어·패스마다 캐릭터 동작, 📜 내 카드 능력, ✓ 진실 행동 하이라이트",
    qplay: "🧊 3D 퀴즈 스튜디오, 🧗 탑·🚀 받침대·⭕❌ 광장 3D 무대, 🎚️ 문제 난이도 선택",
    "era-march": "⚔️ 새 게임 시대의 진격 — 3D 레인 전쟁, 📜 시대마다 교리, 🌐 1:1 온라인, 🛒 전략 상점",
    common: "🎁 보상 69종 5등급(🥉~👑) + 게임 화면 🎁 보상 창, 🗣️ 캐릭터마다 고유 목소리",
  },
  "2026-10-31": {
    common: "🎨 내 스킨 — 뒷면·테이블(방 테마)·🏷️ 이름표·🏺 소품, ✨ 세트, 🖼️ 그림 뒷면 해금 — 같은 방 모두에게 보여요",
  },
  "2026-10-29": {
    "five-cucumbers": "🎥 1인칭(내 캐릭터가 손패를 쥐고 눌러서 내기) | 🪑 테이블 시점에도 내 캐릭터, 🏷️ 누가 낸 카드인지",
    "doodle-phone": "🤖 AI가 주제를 지어내고, 그림 45개·펜 스케치도 알아봐요, 말투, 색약 배려, 🧪 AI 시험장",
  },
  "2026-10-28": {
    common: "🏆 랭킹에 캐릭터 얼굴·👑 1위 칩, ✏️ 꾸미기·💾 저장, 🏷️ 게임 닉네임·👥 같은 이름 구분, 🤲 카드 쥐는 손",
  },
  "2026-10-27": {
    "five-cucumbers": "🧑‍🎤 VRoid 캐릭터, 🃏 3D 테이블 아래 내 손패, 👀 낸 카드는 내 자리에서 똑바로 한 줄로",
    common: "🧑‍🎤 3D 인물이 VRoid 캐릭터 12명으로 — 👗 헤어·옷·신발 바꿔 입기, 💄 메이크업·눈매·렌즈, ⚡ 렉 줄이기",
  },
  "2026-10-25": {
    common: "💡 3D 테이블 조명·선명도, 🃏 손패 쥐기·🎭 성격·🗣️ 감정 음성, 💬 말한 사람 표시, 🏛️ 고풍스러운 배경",
  },
  "2026-10-23": {
    "prism-five": "🦸 신규 변신 히어로 액션 — 고유 규칙이 다른 5명, 콤보·필살기, 괴인 보스 브레이크, 🤖 거대 로봇전",
    "city-chase": "🦹 도둑을 직접 조종해 털고 숨기, 🚓👮🚁 경찰 3종·수갑 검거, 👀 읽기 쉬운 3D·탑뷰, 🔦 화려한 수색",
    "splendor-duel": "💎 보석판은 2D 나선 그대로 반듯하게, 보석만 빛나는 입체 3D — 가져가면 들려 올라 내 자리로",
  },
  "2026-10-22": {
    common: "🧑‍🎤 3D 캐릭터가 K-pop 아이돌로, 📋 캐릭터 목록에서 내 캐릭터 선택, 🤲 손까지 자연스러운 동작",
  },
  "2026-10-21": {
    "god-life-planner": "🎧 전용 BGM·활동별 효과음, 🎬 하루 다시 보기·미리 재생, 🏆 목표 카드·상황 안내·결과 변화 보기",
    "five-cucumbers": "🥒 텃밭 3D 테이블, 🧑 어른 비율의 사실적인 인물, ✨ 이목구비 뚜렷한 미남·미녀 얼굴",
    common: "🎬 49개 게임 카드에 마우스오버 하이라이트 영상, 🖼️ 3D 게임은 '2D로' 버튼으로 예전 화면, 📝 패치노트 날짜별 보기",
  },
  "2026-10-20": {
    "merge-defense": "🧊 3D 입체 디오라마 보드(2D 전환 가능)와 렉 감소, 🗿 사색의 석상 새 디자인",
  },
  "2026-10-19": {
    common: "🎬 영화 포스터 같은 게임 카드, 🔃 정렬 뒤집기·🆕 신규만 보기",
    curling: "🔰 처음 하는 사람용 그림 안내·코치·초보 도우미, 🤖 AI 스킵 콜 개선·숨기기",
  },
  "2026-10-18": {
    chess: "♟️ 신규 게임 체스 — 국제 규칙·체스 시계·수마다 이펙트·기보, AI 봇 Lv.1~10",
    curling: "🥌 신규 게임 컬링 파티 — 다 같이 쓸기·파티 스톤, 스킵 콜·투구 예측, 색약도 구분되는 기호",
    alkkagi: "⚫ 신규 게임 알까기 대전 — 3D 바둑판 알 튕기기, 탁!/딱!/쾅! 충돌 이펙트",
    "wobble-tower": "🪵 신규 게임 와르르 타워 — 직접 잡아 빼는 3D 블록 탑, 관전 예측·리액션",
    "merge-defense": "🗽🗿 석상 타워 2종, 설치 칸 확장·초반 짝 보정, 모바일 알림·판매·자동 버튼 정리",
  },
  "2026-10-15": {
    "merge-defense": "새 타워 3종·몬스터 2종, 등급별 타워 스킬 20종과 스킬마다 전용 이펙트",
  },
  "2026-10-13": {
    "tavern-brawl": "직업 시너지 9개·새 종족 4개·유닛 33종, 시너지 표·감정표현·영웅 아바타, 전투 연출·렉 개선",
    "word-tower": "🏙️ 신규 게임 단어 마천루 — 동시 입력 3D 단어 탑, 🎯 정답 모으기 버전·주제 카테고리",
  },
  "2026-10-12": {
    "tavern-brawl": "🍺 신규 게임 여관 난투 — 2~8인 오토배틀러, 3D 여관 탁자와 타격감",
    "liar-game": "🎭 아는/모르는 라이어 버전, 동시 비공개 설명, 말을 알아듣는 AI",
  },
  "2026-10-11": {
    "bluff-roulette": "🎭 신규 3D 게임 블러프 룰렛 — 카드 블러프와 6연발 리볼버, 살롱 테이블·방아쇠 연출",
    telepathy: "📡 신규 협력 게임 텔레파시 — 꾹 눌러 내기·⚡ 번뜩임, BGM·축하 음악, 인원별 최고 기록",
    common: "🏅 15개 게임 전적 누락 수정·업적 탭, 🎵 27개 게임 BGM, 패치노트 게임별 묶음",
    "ink-duel": "🖌️ 붓 커서와 끝점 이어 그리기(끊어 그린 도형도 인식), 만화 결투 BGM",
    "hungry-shark": "🌟 4티어 각성 5단계, 내 빌드 필터·최강 상어 표시, 심해 사냥 BGM",
  },
  "2026-10-09": {
    "ink-duel": "⚙️ 모드별 방 설정·프리셋 저장·링크 공유, 🛡️ 방패 개편, 방장이 나가도 계속되는 무빙 모드",
    "merge-defense": "새 맵 3종·🤖 자동 모드·맵별 기록, 방어력·판매·웨이브 예고, AI 실력 5단계",
  },
  "2026-10-08": {
    "merge-defense": "신규 게임 랜덤 합성 디펜스 — 생존전·유닛 대결, 난이도·탈락 기준, 광폭 보스·치명타 콤보",
    "ink-duel": "그래픽 전면 개편, 캐릭터 6종·맵 4종, 무기 11종·색 효과 12종, 🏃 실시간 무빙 모드",
    "hungry-shark": "상어 15종 추가(총 41종)·진화 트리 정리, 🎯 추천 진화, 2티어 상향",
  },
  "2026-10-07": {
    common: "🌐 공개방 — 로비 공개방 목록·⚡ 빠른 참가·방 제목, 언제든 공개/비공개 전환",
  },
  "2026-10-04": {
    common: "🌗 라이트 모드 눈부심 줄이기, 🌙 다크 / ☀️ 라이트 / 🖥️ 시스템 테마 선택",
  },
  "2026-09-12": {
    common: "데스크톱 로비 카드 그리드·실시간 인원 뱃지·블랙&골드 테마",
  },
  "2026-08-29": {
    common: "끊긴 자리 봇 대체 투표, 내기 정산 장부, 모바일 로비·제스처 개선",
  },
};

export interface PatchNoteDayGroup {
  game: PatchNoteGameTag;
  /** Newest first (PATCH_NOTES order). */
  changes: PatchNoteChange[];
  /** Folded by default (`changes.length >= DAY_GROUP_COLLAPSE_AT`). */
  collapsed: boolean;
  /** Set for collapsed groups only. */
  summary?: string;
}

export interface PatchNoteDay {
  releaseDate: string;
  /** That day's versions, newest first. */
  entries: PatchNoteEntry[];
  /** One group per game, in first-appearance order. */
  groups: PatchNoteDayGroup[];
  /** Rows the card shows fully open (a folded group = 1 row). */
  rowCount: number;
  /** `rowCount > DAY_FOLD_OVER`: only `groups.slice(0, previewGroups)` show by default. */
  folded: boolean;
  /** Groups shown while folded (= groups.length when not folded). */
  previewGroups: number;
}

const groupRows = (g: PatchNoteDayGroup) => (g.collapsed ? 1 : g.changes.length);

const TYPE_LABEL = { FEAT: "새 기능", IMPROVE: "개선", FIX: "수정" } as const;

/** Fallback when a summary is missing — e.g. "새 기능 3 · 개선 2". */
function countSummary(changes: PatchNoteChange[]) {
  return (["FEAT", "IMPROVE", "FIX"] as const)
    .map((t) => [t, changes.filter((c) => c.type === t).length] as const)
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `${TYPE_LABEL[t]} ${n}`)
    .join(" · ");
}

/** PATCH_NOTES (newest first) → one `PatchNoteDay` per releaseDate. */
export function groupPatchNotesByDay(notes: PatchNoteEntry[] = PATCH_NOTES): PatchNoteDay[] {
  const days: PatchNoteDay[] = [];
  for (const entry of notes) {
    const last = days[days.length - 1];
    if (last && last.releaseDate === entry.releaseDate) last.entries.push(entry);
    else
      days.push({
        releaseDate: entry.releaseDate,
        entries: [entry],
        groups: [],
        rowCount: 0,
        folded: false,
        previewGroups: 0,
      });
  }
  for (const day of days) {
    const byGame = new Map<PatchNoteGameTag, PatchNoteChange[]>();
    for (const change of day.entries.flatMap((e) => e.changes)) {
      const group = byGame.get(change.game);
      if (group) group.push(change);
      else byGame.set(change.game, [change]);
    }
    day.groups = [...byGame].map(([game, changes]) => {
      const collapsed = changes.length >= DAY_GROUP_COLLAPSE_AT;
      if (!collapsed) return { game, changes, collapsed };
      const summary = PATCH_NOTE_DAY_SUMMARIES[day.releaseDate]?.[game] ?? countSummary(changes);
      return { game, changes, collapsed, summary };
    });
    day.rowCount = day.groups.reduce((n, g) => n + groupRows(g), 0);
    day.folded = day.rowCount > DAY_FOLD_OVER;
    if (!day.folded) day.previewGroups = day.groups.length;
    else {
      // Always at least one group; then add groups while they fit the budget.
      let rows = groupRows(day.groups[0]);
      let n = 1;
      while (n < day.groups.length && rows + groupRows(day.groups[n]) <= DAY_PREVIEW_ROWS) rows += groupRows(day.groups[n++]);
      day.previewGroups = n;
    }
  }
  return days;
}
