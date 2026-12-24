# 🔥 횃불 원정대 (새 게임) — 2026-12-24 (패치 v1.304.0)

요청: 추천 목록의 "횃불 원정대 — 협동 로그라이크. 방을 하나씩 열며 카드로 전투하고, 층마다 보상을 골라 덱을 키워 보스까지 가요 (던전·로그라이크 0건, 덱빌딩 4개는 모두 경쟁형)" → "룰북과 a-z까지 하나도 빠짐없이 상세히 설계해서 개발해주세요" + "작업이 다 끝나면 배경음과 효과음, 타격감 모든 액션의 소리를 넣어주고 운영배포까지 진행". 오리지널 1~4인 협동 로그라이크 덱빌딩. 규칙 원전: [boardGameRule/횃불원정대/횃불원정대.md](../../../boardGameRule/횃불원정대/횃불원정대.md) (부록에 카드·적·유물·사건 전체 표 — 데이터에서 생성). 코드 [src/games/torchExpedition/](../../../src/games/torchExpedition/), id `torch-expedition`.

- **데이터** [content.ts](../../../src/games/torchExpedition/content.ts): 영웅 4(기사 50 · 검객 40 · 마법사 34 · 사제 42, 시작 덱 10장), 카드 60여 장(직업별 기본/일반/희귀 + 공용 + 저주 공포), 지속 효과 6, 적 23(층마다 일반 4 · 정예 2 · 수문장, 보스 어둠을 먹는 자 + 그림자, 미믹), 층 3, 유물 12, 사건 9, `TUNING`(횃불 7/10, 어둠 HP −4·적 힘 +2, 인원별 hpMul/atkMul/allMul).
- **엔진** [engine.ts](../../../src/games/torchExpedition/engine.ts): 순수·시드 RNG. 단계 pick → map(문 투표, 동점 = 횃불잡이) → combat(동시 카드, 적 예고 + 대상 공개, 도발, 화상·기절·약화·취약, 쓰러짐/부활, 3인+ 추가 적) → reward/relic → event/campfire/shop → 수문장 → 다음 층 → 보스. 행동 PICK/VOTE/PLAY/END_TURN/REWARD/CAMP/SHOP/TIMEOUT, fx 이벤트 목록으로 연출·소리.
- **방 셸** [TorchExpeditionGame.tsx](../../../src/games/torchExpedition/TorchExpeditionGame.tsx): 전투 중 동시 카드 내기를 모든 기기에서 같은 순서로 처리하려고 wordTower의 순번 행동(`judgeOrdered`/`acceptSync`/`actingHostOf`)을 씀. 진행자가 봇·시간 초과 구동, 무응답 2회 → 봇 대체 투표, 동기화 감시, 채팅, 옵션(3층/2층, 턴 45/60/90초).
- **봇** [bot.ts](../../../src/games/torchExpedition/bot.ts): 손패 카드×대상을 엔진으로 시뮬레이션해 평가 함수로 고름. 레벨별 실수는 `COMBAT_MISTAKE`(Lv1 40% → Lv10 0%) 무작위 카드 내기로만 — 처음엔 무작위 턴 종료 때문에 Lv5 승률이 0%였음.
- **화면** [TorchExpeditionBoard.tsx](../../../src/games/torchExpedition/TorchExpeditionBoard.tsx): 적 카드(예고 말풍선에 대상 이름), 영웅 카드(⚠️ 들어올 피해, 지속 효과, 동료 손패 수), 손패, 횃불 미터, 단계별 패널, 덱 보기, 원정 일지, 숫자 팝업·흔들림·배너, 단축키 1~9/E/Esc, MY TURN. 룰북 [RulebookModal.tsx](../../../src/games/torchExpedition/RulebookModal.tsx)는 데이터에서 생성.
- **소리·타격감** "Torchlit Depths" D단조 92BPM(정예·수문장·횃불 부족일수록 타이코·금관 → 팀파니·합창) + 모든 fx에 효과음 [torchExpeditionSound.ts](../../../src/games/torchExpedition/torchExpeditionSound.ts)(베기는 연타 수만큼, 큰 타격·막힘·화상 틱·처치·쓰러짐·부활·횃불·어둠·문·보스·보상·골드·유물·상점…).
- **연결**: registry(card, coop+brain, 1~4인, 🔥), playableGames, viewModes 2d, page.tsx 폭 목록, gameDifficulty 3, posterTaglines, roomRulebookSummaries, 업적 8 · 상세 · 요약(`te-hit`/`te-boss`), 사운드 suite 수 +1, 패치 노트 v1.304.0 + 날짜 요약. 같은 날 포장마차 대소동(v1.303.0)이 먼저 나가서 버전을 v1.302.0 → v1.304.0으로 올림.

**확인**
- `TorchExpedition.test.ts` 17개 + `balance.sim.test.ts` 2개, audio·constants·stats·registry 포함 418개 통과, tsc · eslint 통과.
- 셀프플레이(룰 md §10): 최종 튜닝 Lv10 1/2/3/4인 58/73/60/72%, Lv5 50/45/53/42%, Lv3 약 23~25%. 패배는 주로 2층 히드라와 최종 보스.
- 화면 하네스(임시 엔트리) 1280·390 전투 화면: 페이지 가로 스크롤 없음, 오류 없음.

**남은 것**
- 사람끼리 실제 온라인 판(동시 카드 내기 체감, 턴 시간), 소리 귀로 확인(볼륨 밸런스), 로비 포스터·호버 영상, 2·4인 Lv3 승률은 마지막 미세 조정 전 수치.
