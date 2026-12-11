# 👹 도깨비 동굴 (새 게임) — 2026-12-12 (패치 v1.271.0)

요청: "새로운게임추천" → 카탈로그에 없는 메커니즘 5개 추천(운 걸기 동굴 탐험 · 정보 제한 협동 불꽃놀이 · 팀 스펙트럼 단서 · 세관 협상 블러핑 · 실시간 협동 요리) → "도깨비 동굴 운영배포까지". 오리지널 2~8인 동시 선택 push-your-luck. 규칙 원전: [boardGameRule/도깨비동굴/도깨비동굴.md](../../../boardGameRule/도깨비동굴/도깨비동굴.md). 코드 [src/games/dokkaebiCave/](../../../src/games/dokkaebiCave/), id `dokkaebi-cave`.

- **엔진** [engine.ts](../../../src/games/dokkaebiCave/engine.ts): 순수 함수(락스텝 + 서버 판정 공용). 액션 `CHOOSE{deeper}` · `READY` · `TIMEOUT{stage}`(서버/방장 시계만). 동굴 안 전원이 고르면 `resolveStep`: 돌아가는 사람 정산(길 보석 균등, 혼자면 유물) → 다음 카드. 붕괴 시 그 위험 1장 영구 제거, 🧧 부적은 절반 보존. `caveView`는 시드·rng 0, 덱은 정렬(구성만), 남의 선택 숨김. 통계 키는 merge 규칙(max* = 최댓값)에 맞춰 `maxDepth`/`maxNight`.
- **봇** [bot.ts](../../../src/games/dokkaebiCave/bot.ts): 자기 view만 보고 결정. 한 걸음 앞 기대값(지금 나가면 주머니 + 길 몫/혼자면 유물, 들어가면 (1−p)(다음 💎 몫) − p·주머니) + Lv.6+는 다른 사람의 이탈 확률로 "혼자 나갈 확률" 추정, 마지막 밤 순위 보정. Lv.1~2는 즉흥 주머니 문턱. 레벨별 기본 용기 `BOT_NERVE` — 셀프플레이에서 공격성이 가위바위보 구조로 나와(룰 md §6) 고레벨도 작은 무작위를 남김.
- **방** [DokkaebiCaveGame.tsx](../../../src/games/dokkaebiCave/DokkaebiCaveGame.tsx): AnchorDropGame 셸 치환(서버 판정 + 락스텝 대체 + 채팅 + 무응답 2연속 투표). 방 옵션 3/5밤 · 선택 10/15/20초. [secure.ts](../../../src/games/dokkaebiCave/secure.ts)를 `src/lib/secureMatch/games.ts`에 등록.
- **보드** [DokkaebiCaveBoard.tsx](../../../src/games/dokkaebiCave/DokkaebiCaveBoard.tsx): 가로 스크롤 동굴 길(최신 카드 크게·뒤집힘 애니) · 이미 나온 위험 칩(이모지+이름+모양) · 무너질 확률/위험 카드 수 · 길 보석·유물 · ⛏️/🏃 큰 버튼(확률·예상 몫) · 탐험대 목록(👝/📦/유물/🧧/✔) · 밤 결과 · 최종 · 기록 · 첫 밤 30초 규칙 카드 · 붕괴/부적 화면 플래시.
- **소리** "Goblin Lantern" 92BPM D단조 고토·칼림바·피치카토·우드블록·타이코, 무너질 확률 ≥20%면 현악+팀파니 심장박동 + 보석/뚝딱/유물/경고/붕괴/부적/귀환 SFX.
- **연결**: registry(party, mind+party, 2~8인, 색각배려 태그), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 1, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`dkc-*`), 사운드 suite 수 94, 패치 노트 v1.271.0.

**확인**
- `DokkaebiCave.test.ts` 19개(구성·시드·옵션 클램프, 보석 분배·나머지, 이탈 정산·유물 독차지/공유 시 남김, 뚝딱, 붕괴·부적·카드 제거·다음 밤, 유물 소실/이월, 덱 소진, 시간 초과·idle·묵은 액션, view 숨김, 봇 view-only, secure 파싱, 인원별 완주·점수 합, 3밤, READY 스킵) + `balance.sim.test.ts` 2개.
- tsc 0, eslint 0, 관련 스위트 20파일 379개 통과.
- 360px 6인 선택 화면 1장(rolldown 번들 + 사이트 Tailwind): 가로 넘침·런타임 오류 없음. "동굴 안 N명" 줄바꿈만 nowrap 정리.

**후속 — 길 보석 규칙 체감 연출** (테스터 지적: 첫 판 유저가 "길 보석은 돌아가는 사람 몫"을 놓치고 끝까지 버티다 무너짐)
- 누가 길 보석/유물을 주워 돌아가면 보드 위에 배너(`SpotlightBanner`, 판정은 엔진의 순수 함수 `spotlightOf`): 혼자 유물 독차지는 보라색 + 유물 이모지 크게 + 떠오르는 +점수 + `jackpot` 팡파르(3.2초), 길 보석만이면 초록 + `pickup` 동전 소리(2.4초). 1~2번째 밤엔 "길에 떨어진 보석은 돌아가는 사람 몫 — 여럿이면 나누고, 혼자면 유물까지" 한 줄.
- 첫 밤, 아직 아무도 안 나갔는데 길에 보석/유물이 쌓이면 동굴 패널에 💡 안내.
- 🏃 돌아가기 버튼: "🎁 혼자면 +N 전부 / 여럿이면 길 💎을 나눠요"로 바꾸고, 유물이 있거나 길 보석 ≥5면 초록으로 빛남.
- 확인: 테스트 2개 추가(혼자 유물 → jackpot 배너/소리, 여럿 → pickup·빈 길 → 배너 없음), tsc·eslint 0, 360px 배너 화면 1장(넘침·오류 없음, 떠오르는 점수 칩만 배너 안쪽으로 옮김).

**남은 것**
- 사람끼리 실제 온라인 플레이(특히 서버 판정 경로), 소리 귀로 확인, 로비 포스터·호버 영상, 2인전 동점 비율(약 11%)이 납득되는지, 8인전 선택 15초가 빡빡한지 체감 확인.
