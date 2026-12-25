# 🐯 호랑이 고개 (새 게임) — 2026-12-25 (패치 v1.311.0)

요청: "2:2 팀 클라이밍 (티츄. 국내 모임 후기에 자주 나옴) — 룰북과 a-z까지 하나도 빠짐없이 상세히 설계해서 개발, 끝나면 배경음·효과음·타격감 모든 액션의 소리, 운영 배포까지". 참고작의 이름·카드 이름·그림은 쓰지 않고, 2:2 팀 클라이밍 장르를 오리지널 테마(산신 카드 🧭🪢🦊🐯 · 계절 무늬 🌸🌿🍁❄️ · 장담 · 💣 산사태 · 🏔️ 쌍봉 등정)로 새로 짰다. 규칙 원전: [boardGameRule/호랑이고개/호랑이고개.md](../../../boardGameRule/호랑이고개/호랑이고개.md) (§12 셀프플레이 표, §14 엣지 케이스 표). 코드 [src/games/tigerPass/](../../../src/games/tigerPass/), id `tiger-pass`.

- **엔진** [engine.ts](../../../src/games/tigerPass/engine.ts): 순수·시드 RNG. 56장(일반 0~51 = 계절×13 + 숫자−2, 산신 52~55). 조합 판정 `interpretations`(🦊 모든 읽기)·`bestCombo`(바닥을 이기는 가장 높은 읽기)·`beats`(산사태 위계), 후보 생성 `allPlays`(봇·소원 판정 공용). 단계 grand(8장, 동시) → exchange(동시 3장) → play → gift(🐯) → roundEnd(12초) → … → ended. 패스 종료 조건 `needed = topSeat 활성 ? 활성−1 : 활성`. 소원은 차례인 사람이 산사태가 아닌 합법 조합으로 낼 수 있을 때만 강제. 차례 밖 산사태는 바닥에 카드가 있을 때만, `stage` 일치 필수. 쌍봉 등정 즉시 종료, 셋째가 나가면 바닥 트릭 수거(🐯면 넘기기 먼저) 후 정산, 꼴찌 트릭→1등·손패→상대 팀. `stage`는 타이머 키(차례/단계 변화에만 증가 — 동시 단계의 부분 제출과 장담은 타이머를 다시 시작하지 않음), `seq`는 모든 행동마다.
- **봇** [bot.ts](../../../src/games/tigerPass/bot.ts): `handCost`(묶음 수 × 숫자 가중치, 산사태/🦊/🪢/🧭 보정)로 낸 뒤 비용 + 상황 벌점(🐯·산사태 낭비, 짝꿍 덮기, 장담자 막기/돕기) + 레벨별 Gumbel 노이즈. 장담 "비용 − 0.5×힘 ≤ 1.8(Lv.7+)/1.3", 큰 장담 8장 힘 ≥ 8.6(Lv.5+), 소원 = 내가 없는 가장 높은 숫자.
- **서버 판정** [secure.ts](../../../src/games/tigerPass/secure.ts): 남의 손패·큰 장담 단계 남은 6장은 기기에 오지 않음.
- **방 셸** [TigerPassGame.tsx](../../../src/games/tigerPass/TigerPassGame.tsx): 봉인 해제단 셸 복제, 4인 고정(1·3번 ☀️ / 2·4번 🌙), 옵션 목표 300/500/1000 · 한 수 20/30/45초. 결과는 이긴 팀 2명 1등, 진 팀 2등.
- **화면** [TigerPassBoard.tsx](../../../src/games/tigerPass/TigerPassBoard.tsx): 점수판, 짝꿍 위/상대 좌우 테이블, 바닥 최근 3조합 + 소원 뱃지, 손패 선택 → 조합 판정 미리보기, 내기/패스/💡 추천, 차례 밖 💣 버튼, 🗣 장담 버튼, 큰 장담·교환(▶▲◀ 칸)·소원 고르기·🐯 넘기기·정산·최종 패널, 스포트라이트 배너, 카드 떨어지는 애니메이션, 산사태 `impact("boom")` 흔들림·번쩍임, MY TURN, 기록 로그. 룰북 모달 [RulebookModal.tsx](../../../src/games/tigerPass/RulebookModal.tsx).
- **소리** [tigerPassSound.ts](../../../src/games/tigerPass/tigerPassSound.ts) "Tiger Pass": D단조 5음계 96BPM, koto·shakuhachi·taiko·doum, 3장 이하 긴장 레이어. 효과음 37종 — 고르기/해제, 나누기, 한 장/페어/런, 패스, 트릭(+동전), 🧭/소원/성취, 🪢, 🦊, 🐯 포효, 💣(타격 레이어), 장담 징, 큰 장담, 교환, 넘기기, 나감/1등, 쌍봉, 정산, 내 차례, 틱, 시간 초과, 잘못된 수, 승/패.
- **연결**: registry(card, brain+party, 4인, 🐯), playableGames, viewModes 2d, page.tsx 폭 목록(3xl), gameDifficulty 3, posterTaglines, roomRulebookSummaries, secureMatch games, 업적 8 · 상세 4줄 · 요약/랭킹(`tp-wins`/`tp-first`), suite 개수 테스트, 패치 노트 v1.311.0 + 날짜 요약.

**밸런스** (봇 셀프플레이, 표는 룰북 §12): 미러 Lv.8 200판 해 팀 51.5%(300판 47.7%) — 자리 편향 없음. 첫 장담 공식은 성공률 45%(손해) → 손 특성 3,992개 분석 후 장담자 지원/상대 장담 저지 전술 + 임계 조정으로 65~68%. Lv.8 vs Lv.3 89.5%, vs Lv.6 56%, Lv.10 vs Lv.8 50%(상위 레벨 차이 없음 — 같은 날 끝판 수읽기로 해결, [2026-12-25-tiger-pass-lookahead.md](./2026-12-25-tiger-pass-lookahead.md)). 판당 라운드 300/500/1000점 = 3.8/6.3/12.6.

**확인**
- `TigerPass.test.ts` 31개(조합·산사태 위계·🦊 읽기·교환·트릭 종료·🪢·🐯 넘기기·소원 강제/면제·차례 밖 산사태·쌍봉·꼴찌 정산·장담·동점 연장·보기 숨김·서버 액션 파싱·시간 초과·봇 무결성·봇이 엿보지 않음) + `balance.sim.test.ts` 2개 통과.
- 관련 묶음(constants·lib·registry) 테스트, tsc 0 오류, eslint 통과.
- 서버 렌더로 grand/exchange/선/따라내기/소원/🐯 넘기기/정산/종료 화면이 오류 없이 그려지는지 확인(임시 테스트, 지움).

**남은 것**
- 사람끼리 실제 온라인 판, 360px 실기 확인(손패 14장 2줄·버튼 줄바꿈), 소리 귀로 확인, 로비 포스터·호버 영상.
- ~~Lv.9~10 강화~~ (끝남: 끝판 수읽기, v1.313.1), 쌍봉 등정 빈도(~26%/라운드)가 실제 체감보다 높을 수 있음.
