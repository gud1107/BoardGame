# 🛟 딱 맞춰 타! (새 게임) — 2026-12-24 (패치 v1.306.0)

요청: "오징어게임의 방에 인원 맞춰 들어가기 게임 어때요? 설계부터 보여주세요" → 설계안(테마 A: 폭풍 유람선 구명보트, 기본 서바이벌, 밀치기 포함) 승인 → "룰북과 a-z까지 하나도 빠짐없이 상세히 설계해서 개발" + "배경음·효과음·타격감 모든 액션 소리 + 운영 배포". 원작의 이름·경비병·회전목마·노래·456 같은 요소는 하나도 쓰지 않고 전통 놀이 "짝짓기"의 규칙만 가져온 오리지널 3~12인 실시간 3D 게임. 규칙 원전: [boardGameRule/딱맞춰타/딱맞춰타.md](../../../boardGameRule/딱맞춰타/딱맞춰타.md) (§13에 셀프플레이 표·조정 기록). 코드 [src/games/lifeboatRush/](../../../src/games/lifeboatRush/), id `lifeboat-rush`.

- **시뮬레이션** [sim.ts](../../../src/games/lifeboatRush/sim.ts): 방장 기기 60Hz 고정 스텝, 상태는 순수 JSON(난수 포함 → 방장 승계 가능). 단계 countdown → wander(7~12초 무작위) → call → run(9/10/11초) → judge → gameOver. `pickCall`이 인원 2~5 · 열린 보트 k를 고름(항상 k×n < 남은 사람, 탈락 20% 근처 가중, 같은 숫자 연속 회피, 2명이면 1명·1척). 딱 n명 1.2초 → 잠금(문이 벽이 됨), 시간 종료 때 딱 맞는 열린 보트도 생존, 전원 실패는 무효(3연속이면 종료). 돌발 4종(정정 방송·구멍 난 보트·큰 파도·모자 규칙), 밀치기(앞 70°·1.45m, 3.5초), 댄스 원 흥 ⭐(동점 판정), 🐦 유령 갈매기 예측.
- **갑판** [deck.ts](../../../src/games/lifeboatRush/deck.ts): 인원별 반지름 7.5/9/10.5m · 보트 6/8/10척. 난간 호 + 보트 바깥 호 선분 벽, 문 현은 닫힘 상태에서만 벽. `collideWalls`가 굴뚝·벽·닫힌 문에서 밀어냄.
- **봇** [bot.ts](../../../src/games/lifeboatRush/bot.ts): Lv.1~10 표(생각 간격·반응·오차·남의 목적지 세기·양보·밀치기·구멍 눈치·흥·실수). 찬 보트 앞에서 기다리기, 늦게 온 쪽 양보 / 먼저 온 쪽 밀어내기, 마지막 3초 막차 옮기기.
- **네트워크·방** [net.ts](../../../src/games/lifeboatRush/net.ts) · [LifeboatRushGame.tsx](../../../src/games/lifeboatRush/LifeboatRushGame.tsx): 왕관 도둑 방 셸을 그대로 가져옴(초대 코드·봇 좌석·자동 시작·10초 뒤 AI 대신·방장 승계·공개방 목록). SnapBuffer는 라운드가 바뀌면 보간하지 않음, 예측은 움직이는 단계에서만. 옵션: 모드 3 · 부르는 방식 3 · 돌발 · 밀치기.
- **화면** [LifeboatRushBoard.tsx](../../../src/games/lifeboatRush/LifeboatRushBoard.tsx): 3D [three/DeckScene.tsx](../../../src/games/lifeboatRush/three/DeckScene.tsx)(폭풍 하늘·번개·비·바다·갑판·굴뚝·보트 20칸 게이지·문·데빗·거품, 판정 때 보트 하강/기울기, 탈락자 풍덩 포물선, 파도 기울기, VrmBody 캐릭터 — 9명 이상은 가벼운 몸) / 2D [Deck2D.tsx](../../../src/games/lifeboatRush/Deck2D.tsx)(보트 상태를 테두리 모양으로도). 호출 숫자(뱃고동 세기는 울린 만큼 점), 배너, 알림판, 보트 번호표(인원/n·게이지%), 이름표(모양·모자·하트·🔒), 내 보트 상태 줄, 갈매기 예측 버튼, 최종 결과 + 상 6종, 조이스틱·🤚 버튼, 가장자리 번쩍임. 룰북 [RulebookModal.tsx](../../../src/games/lifeboatRush/RulebookModal.tsx) 7탭은 data.ts 상수를 읽음.
- **소리·타격감** [lifeboatRushSound.ts](../../../src/games/lifeboatRush/lifeboatRushSound.ts): "Deck Dance" D 도리안 120BPM 3/4 뱃노래(아코디언·탬버린·바람 커스텀 악기), 단계 0 산책 / 1 호출·질주 / 2 마지막 3초·결승 / 3 판정. 효과음 40여 개(뱃고동·문·탑승·잠금·게이지 똑딱/뚝·구멍·정정·파도·밀치기·밀어냄·부딪힘·발소리·흥·판정·생존·가라앉음·풍덩·탈락·목숨·무효·결승·예측·갈매기·카운트다운·마지막 3초·승패). `impact()`로 잠김·밀치기·부딪힘·구멍·파도·탈락 손맛.
- **연결**: registry(party, action+party, 3~12인, 🛟), playableGames, viewModes both, page.tsx 폭 목록, gameDifficulty 1, posterTaglines, roomRulebookSummaries, 업적 8 · 상세 5줄 · 요약 4/랭킹 2(`lr-survived`/`lr-lastin`), 사운드 suite 수 112, 패치 노트 v1.306.0 + 날짜 요약.

**밸런스 조정 기록** (표는 룰 md §13)
- 넘친 보트에서 양보한 봇이 같은 보트로 다시 들어가 무효가 최대 30% → 찬 보트엔 안 들어가고 문 앞 1.3m에서 기다리기, 막판 옮기기는 막차만.
- 생존 목표 68~82%에선 8인전이 3라운드로 끝남 → 74~86% + 탈락 20% 가중.
- steerTo 굴뚝 피하기에서 dx를 바꾼 뒤 dz를 계산하던 버그 수정.

**확인**
- `LifeboatRush.test.ts` 22개(갑판·호출 불변식·잠금·게이지 리셋·잠긴 문·모자·구멍·정정·판정 3모드·무효·밀치기·갈매기·순위·스냅샷·옵션) + `balance.sim.test.ts` 3개 통과. constants·stats·audio·registry·viewModes 묶음 477개 통과.
- tsc 오류 0, eslint(새 폴더 + 건드린 파일) 오류 0 — 번개를 공유 ref 대신 시간 함수로 바꿔 react-hooks 규칙 통과.
- 전체 vitest: 4개 실패 — colorRecall·pyramidStack·toyRace는 병렬 부하 30초 타임아웃(단독 실행 통과), ratATatCat 6인 seed 12345는 단독으로도 실패하는 기존 문제(이번 변경과 무관, 손대지 않음).
- 셀프플레이: 서바이벌 4~12인 3.0~6.4라운드 · 58~121초 · 무효 0~6%. Lv.10 vs Lv.1 20:0, Lv.7 vs Lv.3 18:2, Lv.5 vs Lv.3 15:5.

**남은 것**
- 사람끼리 실제 온라인 판, 휴대폰 실기기 프레임(12인), 소리 귀로 확인, 로비 포스터·호버 영상, 봇 판의 라운드당 실패가 30%대(사람 판에서 너무 빨리 끝나면 생존 목표 상향).
