# ⚗️ 연금술 공방 (새 게임) — 2026-12-12 (패치 v1.269.0)

요청: "새로운 게임 추천" → 비어 있는 메커니즘 6개 추천(덱빌딩·롤앤라이트·일꾼 놓기·확산 협동·정보 추리·타일 영역) → "🧪 연금술 공방 만들어서 운영배포까지". 오리지널 2~4인 덱빌딩. 규칙 원전: [boardGameRule/연금술공방/연금술공방.md](../../../boardGameRule/연금술공방/연금술공방.md). 코드 [src/games/alchemyWorkshop/](../../../src/games/alchemyWorkshop/), id `alchemy-workshop`.

- **엔진** [engine.ts](../../../src/games/alchemyWorkshop/engine.ts): 락스텝 순수 함수. 한 턴에 여러 액션(`brew`/`buy`/`purge`/`end`), `step`은 액션마다, `turnNo`는 턴마다 증가(턴 시계는 `turnNo` 기준이라 구매해도 시계가 안 돌아감). 셔플은 `state.rng`를 mulberry32 스텝으로 전진. 턴 시작에 +장 연쇄 → 풀(💰·원소·✨·녹이기) 계산 → 공명. 시간 초과 = `planStep` 자동 진행 후 턴 종료.
- **봇** [bot.ts](../../../src/games/alchemyWorkshop/bot.ts): Lv.8+는 `planStep`(주문 부분집합 최적 → 녹이기 → 가치 최고 구매·2장 조합 비교 → 끝), 저레벨은 첫 주문·녹이기 생략·무작위 구매 혼합.
- **방** [AlchemyWorkshopGame.tsx](../../../src/games/alchemyWorkshop/AlchemyWorkshopGame.tsx): MidnightTrickGame 셸 치환 복사. 무응답 투표는 "턴 단위로 2번 연속 시간 초과"로 바꿈(로그의 timeout 다음 turn 순서로 판정).
- **보드** [AlchemyWorkshopBoard.tsx](../../../src/games/alchemyWorkshop/AlchemyWorkshopBoard.tsx): 자리별 ⭐ 진행 막대·주문 수·덱 크기, 주문 4장(완성 가능하면 초록 + ✨ 사용량), 작업대(현재 차례의 자원·손패·이번 턴 구매, 공명 배지), 시장(재고 2 + 5칸, 살 수 있으면 초록 테두리), 고르기→확정(두 번 탭) 공통 흐름, 💡 추천(다음 할 일 하이라이트), 남의 차례엔 다음 내 손패 미리보기 + 덱 구성, 30초 코치 카드. 원소는 색 + ▲●■★ 모양.
- **소리** "Bubbling Cauldron" 104BPM 하프시코드·하프·류트·우드블록, 목표 6⭐ 앞이면 플루트 + 고르기/구매/주문 완성(거품 3번+벨)/공명/녹이기/내 차례/턴 넘김 SFX.
- **연결**: registry(card, brain, 2~4인), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 3, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`alw-*`), 사운드 suite 수 92, 패치 노트 v1.269.0.

**튜닝**: 원소 카드 값 인하 + 목표 ⭐20 + 손패 6장으로 15→8라운드, 출발 ⭐(차례 순서) 0/1/2/3으로 4인 승률 34/31/17/18 → 27/25/24/25%, 💰 가치를 덱의 동전 밀도로 낮춰 봇 은화 편향 완화. 수치는 룰 md §6.

**확인**
- `AlchemyWorkshop.test.ts` 10개(시작 덱·출발 ⭐, ✨ 대체, 주문 조합 최적, 공명, 구매·구매 제한·시장 보충, 녹이기, 차례 밖·묵은 액션 무시, 시간 초과 자동 진행, 인원별 완주와 같은 턴 수, 봇 합법성·사다리).
- tsc 0, eslint 0, 관련 스위트 18파일 통과. 360px 4인 내 차례 화면 1장(rolldown 번들 + 사이트 Tailwind) — 가로 넘침·런타임 오류 없음. 이 스크린샷에서 설명 문구의 목표 ⭐30(튜닝 전 값) 불일치를 발견해 ⭐20으로 고침.

**남은 것**
- 사람끼리 실제 온라인 플레이, 소리 귀로 확인, 로비 포스터·호버 영상, 고가 카드(현자의 돌·골렘·금괴) 가격 재검토, 숨김 정보(락스텝이라 덱 순서·손패가 모든 기기에 있음).
