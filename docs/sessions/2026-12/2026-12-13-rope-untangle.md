# 🪢 엉킨 줄 풀기 (새 게임) — 2026-12-13 (패치 v1.291.0)

요청: "고리 푸는 게임 만들려고 하는데 어떤 식으로?" → 방향 4가지(엉킨 선 풀기 · 로프 정리 · 철사 고리 · 구연환) 제안 → "B. 로프 정리 만들어 주세요, 운영배포까지". 오리지널 1~8인 동시 진행 줄 풀기 레이스. 규칙 원전: [boardGameRule/엉킨줄풀기/엉킨줄풀기.md](../../../boardGameRule/엉킨줄풀기/엉킨줄풀기.md). 코드 [src/games/ropeUntangle/](../../../src/games/ropeUntangle/), id `rope-untangle`.

모바일 "줄 풀기" 장르에서 출발했지만 특정 게임의 그림·레벨을 쓰지 않고, **쌓인 순서(위 줄이 아래 줄을 누름) + 옮긴 줄은 맨 위로 + 줄 길이 3종 고정 + 같은 판 동시 레이스**로 설계했다. 기존 카탈로그에 줄/매듭 퍼즐이 없음을 registry 태그로 먼저 확인.

- **엔진** [engine.ts](../../../src/games/ropeUntangle/engine.ts): 순수 함수(락스텝 + 서버 판정 공용). 기하(`segCross` — 진짜 교차 + 남의 매듭 위를 지나감 + 같은 직선 겹침), `pinnedRopes`/`targetsFor`/`moveLegal`/`applyMove`(맨 위로)/`replay`. 퍼즐은 풀린 배치에서 **거꾸로 섞기**(맨 위 줄을 엉키게 옮기고 엇갈리는 줄들 바로 위에 끼움 → 앞으로 재생하면 합법 수) + 폭 24 빔 탐색으로 기준 수를 줄임, 판별 최소 기준 수 미달이면 재생성. 액션 `SUBMIT{moves, ms}`(수순 전체를 재생해 판정, ms는 수당 150ms 이상·제한 시간 이하로 자름) · `TIMEOUT{stage}`(풀이 → 결과, 결과 → 다음 판). 점수 5·4·3·2 + 💎 기준 수 이하 +2 + 절반 이상 풀면 +1, ⭐ 3개. `ropeView`는 시드·기준 풀이·남의 수순을 숨김.
- **봇** [bot.ts](../../../src/games/ropeUntangle/bot.ts): 자기 보기만으로 빔 탐색(기준 풀이를 안 읽는 것을 테스트로 고정). 레벨이 폭·잡음·수당 생각 시간(7.2→1.7초)을 정하고, 제한 시간 안에 둔 수까지만 제출. 셀프플레이 표는 룰 md §8.
- **방** [RopeUntangleGame.tsx](../../../src/games/ropeUntangle/RopeUntangleGame.tsx): AlleyMapGame 셸 치환(서버 판정 + 락스텝 대체 + 채팅 + 무응답 2연속 투표) + 엔진 밖 `rope-progress` 방송(남은 꼬임·수, 화면용). 방 옵션 5/3판 · 60/90/120초, 1명이면 혼자 연습. [secure.ts](../../../src/games/ropeUntangle/secure.ts)를 `src/lib/secureMatch/games.ts`에 등록.
- **보드** [RopeUntangleBoard.tsx](../../../src/games/ropeUntangle/RopeUntangleBoard.tsx): SVG 나무 못판, 줄은 쌓인 순서대로 그림자 높이를 달리해 그림, 매듭 글자 A~J(색각 배려), 들 수 있는 줄 흰 테두리 · 🔒 눌린 줄 · 꼬인 자리 빨간 ✕(매듭 위를 지나가는 꼬임은 매듭 둘레 점선 고리) · 안 엉킨 줄 초록 빛. 끌어서 놓기 + 눌러서 고르기 → 초록 구멍, 눌린 줄을 누르면 흔들림 + "B·E 줄이 덮여 있어요". 무르기 · 처음부터 · 💡 힌트(혼자) · ✋ 여기까지(여럿). 경주 패널(봇은 주장한 시간에 ✔), 판 결과, 점수, 최종 결과(판별 시간·💎), 30초 규칙.
- **소리** "Knot Workshop" 96BPM D 도리안 기타·하프·업라이트·우드블록, 마지막 판 현악+팀파니. 집기 · 놓기 · 풀림/엉킴 · 줄 하나 완전히 풀림 · 다 풂 · 남이 풂 · 판 시작 · 결과 · 팡파르.
- **연결**: registry(party, brain, 1~8인), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 1, posterTaglines, roomRulebookSummaries, 업적 8 · 상세 · 매치 요약 · 랭킹(`ru-*`), 사운드 suite 수 +1, 패치 노트 v1.291.0.

**확인**
- `RopeUntangle.test.ts` 24개(기하·눌림·길이·맨 위로·퍼즐 5단계 풀림/결정성·점수/등수 공유/ms 하한·불법 수/이중 제출·시간 초과→결과→다음 판→끝·보기 숨김·봇 합법성/정답 안 읽음/Lv.10>Lv.1·완주·힌트·secure 파싱·통계·소리) + `balance.sim.test.ts` 2개, tsc · eslint 통과.
- 보드만 rolldown 임시 하네스(사이트 Tailwind) + Playwright로 390px · 1280px 캡처(풀이 1판 · 5판, 결과, 최종): 가로 넘침 0, 런타임 에러 0. 실제 탭(매듭 → 초록 구멍)과 드래그 모두 수가 1씩 늘어남. 매듭 위 꼬임 ✕가 글자를 가리던 것을 점선 고리로 바꿔 재확인.

**남은 것**
- 사람끼리 실제 온라인 판(특히 서버 판정 경로), 소리 귀로 확인, 로비 포스터·호버 영상, 5판 90초 적당한지, Lv.10이 너무 빠른지(5판 평균 17초).
