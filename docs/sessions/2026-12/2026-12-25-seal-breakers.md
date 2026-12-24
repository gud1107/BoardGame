# 🔮 봉인 해제단 (새 게임) — 2026-12-25 (패치 v1.307.0)

요청: "요새 인기 있는 게임 추천" → 인원·시간·난이도 표 → "협동 추리 만들어주세요". 추천 때 참고작으로 든 협동 추리(숨긴 숫자 줄 + 짝 선언) 장르를 오리지널 테마·규칙으로 만듦. 규칙 원전: [boardGameRule/봉인해제단/봉인해제단.md](../../../boardGameRule/봉인해제단/봉인해제단.md) (§7에 셀프플레이 표와 튜닝 이력). 코드 [src/games/sealBreakers/](../../../src/games/sealBreakers/), id `seal-breakers`.

- **엔진** [engine.ts](../../../src/games/sealBreakers/engine.ts): 순수·시드 RNG. 숫자 1~N × 4 + ☠ 저주석(k.5)을 돌아가며 나누고 줄마다 정렬, 사람마다 👁 단서 1개 공개. 행동 GUESS(팀원 룬 + 내가 가진 숫자) / SOLO(남은 사본을 다 쥔 숫자) / TIMEOUT. 맞으면 두 룬 공개, 틀리면 균열 +1 + 그 룬의 `lo`/`hi`(↑/↓ 표식) + 🗣 `claims`, 저주석은 +2. 균열 한도는 난이도 × 인원(`LEVELS[*].cracks`). `sealView`는 팀원의 숨은 숫자·저주석을 0/false로 가림(끝나면 전부 공개). 🗣 기록은 그 숫자를 열면 무조건 지움 — 남겨 두면 "한 장 더 있음"이 새기 때문.
- **봇** [bot.ts](../../../src/games/sealBreakers/bot.ts): 자기 보기만으로 숨은 룬마다 분포(남은 사본 · ↑/↓ · Lv.4+ 정렬 위치 · Lv.7+ 🗣 기록 · Lv.7+ 저주석 회피) → 맞을 확률 최대 선언 + 레벨별 Gumbel 노이즈. 단독 해제는 Lv.3+ 항상.
- **서버 판정** [secure.ts](../../../src/games/sealBreakers/secure.ts): secure match 등록, GUESS/SOLO만 받음.
- **방 셸** [SealBreakersGame.tsx](../../../src/games/sealBreakers/SealBreakersGame.tsx): 도깨비 동굴 셸 복제. 옵션: 난이도(견습/정식/대마법사), 한 턴 30/45/60초. 협동이라 결과는 승리면 모두 1등, 패배면 모두 2등.
- **화면** [SealBreakersBoard.tsx](../../../src/games/sealBreakers/SealBreakersBoard.tsx): 균열 게이지, 숫자 현황판(●◆○), 팀원 줄(✓/👁/?+표식 범위/☠, 🗣 칩), 내 줄(점선 = 나만), 고르기 → 숫자 → 🗝 선언, 단독 해제 상자, 결과 배너, 뒤집기·흔들림 연출, 30초 규칙 카드, MY TURN, 기록 로그, 최종 패널. 소리 [sealBreakersSound.ts](../../../src/games/sealBreakers/sealBreakersSound.ts) "Rune Library".
- **연결**: registry(deduction, coop+brain, 2~5인, 🔮), playableGames, viewModes 2d, page.tsx 폭 목록, gameDifficulty 2, posterTaglines, roomRulebookSummaries, secureMatch games, 업적 7 · 상세 3줄 · 요약/랭킹(`sb-clears`/`sb-pairs`), 패치 노트 v1.307.0 + 날짜 요약.

**밸런스**: 균열 한도를 인원과 상관없이 5로 두자 정식 Lv.8 팀이 2인 100% / 5인 15%. 인원이 많으면 내 손의 숫자는 적고 읽을 줄은 길어서. 한도 없이 균열 분포를 재서 인원별 한도를 정함 → 정식 Lv.8 82~86%, 대마법사 40~67%, 견습 100%로 인원 차이가 거의 없어짐.

**확인**
- `SealBreakers.test.ts` 20개 + `balance.sim.test.ts` 2개 통과. constants·registry·viewModes·stats·secureMatch 묶음 포함 219개 통과.
- tsc 오류 없음, eslint 통과.
- 서버 렌더(renderToStaticMarkup)로 진행 중·종료 화면과 룰북 모달이 오류 없이 그려지는지 확인(임시 테스트, 지움).

**남은 것**
- 사람끼리 실제 온라인 판, 화면 실기 확인(360px 줄 줄바꿈·터치 크기), 소리 귀로 확인, 로비 포스터·호버 영상, Lv.9~10 추론 강화.
