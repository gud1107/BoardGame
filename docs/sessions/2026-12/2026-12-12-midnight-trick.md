# 🌙 야식 트릭 (새 게임) — 2026-12-12 (패치 v1.268.0)

요청: "새로운 게임 추천" → 비어 있는 장르 6개 추천(트릭테이킹·영역 장악·타일 드래프트·협상·일꾼 놓기·실시간 협동) → "야식트릭 만들어주세요". 오리지널 3~6인 트릭테이킹 + 동시 비밀 예측. 규칙 원전: [boardGameRule/야식트릭/야식트릭.md](../../../boardGameRule/야식트릭/야식트릭.md). 코드 [src/games/midnightTrick/](../../../src/games/midnightTrick/), id `midnight-trick`.

- **엔진** [engine.ts](../../../src/games/midnightTrick/engine.ts): 락스텝 순수 함수. 48장(🍗🍕🍜🥟 × 1~12), 손패 2→7장 6라운드, 토핑 7장 중 6장(무늬 으뜸패 4 · 다이어트 · 새벽 반전(낮은 숫자 승) · 곱빼기(보너스 2배)). 예측은 동시(`bids`), 카드는 `turn` 한 명씩 — `pendingSeats`가 두 경우를 모두 돌려줘서 방 셸을 그대로 재사용. 시간 초과 = 결정적 `autoBid`/`autoPlay`.
- **봇** [bot.ts](../../../src/games/midnightTrick/bot.ts): `estimateTricks`(카드별 승률 × 인원 계수) + 레벨별 노이즈, 카드는 공통 `choosePlay`(모자라면 쫓고, 채웠으면 센 패부터 버리기) + 저레벨 랜덤 실수.
- **방** [MidnightTrickGame.tsx](../../../src/games/midnightTrick/MidnightTrickGame.tsx): LunchboxShopGame 셸 문자열 치환 복사(좌석·봇·reseat·이탈/무응답 투표·디싱크 가드·활성 방 목록), 봇 지연 550~1200ms(트릭이 눈에 보이게).
- **보드** [MidnightTrickBoard.tsx](../../../src/games/midnightTrick/MidnightTrickBoard.tsx): 토핑 배너, 자리별 가져감/예측(예측은 공개 전까지 "✔ 예측 완료"만), 테이블(지금 1등 강조, 트릭 끝나면 방금 트릭+가져간 사람), 숫자 버튼 예측 + 기대 트릭 수, 낼 수 없는 카드 흐리게, 같은 카드 두 번 탭 = 내기, 남은 필요 트릭 안내, 라운드별 점수표, 30초 코치 카드. 카드는 색 띠 + 모양 기호(♥◆♣♠) + 이모지 + 숫자.
- **소리** "Midnight Delivery" 84BPM 로파이 재즈(일렉 피아노·업라이트·브러시·LP 잡음, 마지막 라운드 비브라폰) + 고르기/내기/예측/공개/트릭 획득·뺏김/으뜸패 끊기/배분/정확·실패 SFX.
- **연결**: registry(family, brain, 3~6인), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 2, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`mtk-*`), 사운드 suite 수 91, 패치 노트 v1.268.0.

**튜닝**: 고정 +10 보너스에선 6인전 "항상 0개" 전략이 지배 → 8+2×예측. 첫 선 무작위. 수치는 룰 md §7.

**확인**
- `MidnightTrick.test.ts` 9개(으뜸패/선 무늬 판정·새벽 반전·보너스·배분·동시 예측과 무효 입력·무늬 따르기·트릭 승자 선·라운드 전환·시간 초과·전 인원 완주·봇 합법성/사다리).
- tsc 0, eslint 0, 관련 스위트 18파일 320개 통과. 360px 4인 진행 화면 1장(rolldown 번들 + 실제 보드 컴포넌트) — 가로 넘침·런타임 오류 없음.

**남은 것**
- 사람끼리 실제 온라인 플레이, 소리 귀로 확인, 로비 포스터·호버 영상, 숨김 정보 보안(락스텝이라 손패·예측이 모든 기기에 있음).
