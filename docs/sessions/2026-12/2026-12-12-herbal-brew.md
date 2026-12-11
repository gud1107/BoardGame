# 🫖 탕약 달이기 (새 게임) — 2026-12-12 (패치 v1.273.0)

요청: "게임추천" → 카탈로그에 없는 메커니즘 5개 추천(주머니 키우기 · 세관 협상 · 협동 단어 · 일꾼 놓기 · 팀 스펙트럼) → "1. 탕약 달이기 운영배포까지". 오리지널 2~8인 동시 진행 bag-building + push-your-luck. 규칙 원전: [boardGameRule/탕약달이기/탕약달이기.md](../../../boardGameRule/탕약달이기/탕약달이기.md). 코드 [src/games/herbalBrew/](../../../src/games/herbalBrew/), id `herbal-brew`.

- **엔진** [engine.ts](../../../src/games/herbalBrew/engine.ts): 순수 함수(락스텝 + 서버 판정 공용). 액션 `CHOOSE{draw}` · `SHOP{items}` · `TIMEOUT{stage}`(서버/방장 시계만). 하루 시작·매 결정 뒤 `settleAuto`가 "남은 약재 무엇을 뽑아도 안 넘치는" 사람만 자동으로 넣고, 위험한 사람이 남으면 동시 선택 단계. 정산: ⭐=약효/2(넘치면 약효 절반 기준, 보너스 없음), 🪙=원래 약효/2+대추·꿀. 장터는 비밀 동시 구매, 닫힐 때 `boughtLog`로 공개. `brewView`는 시드·rng 0, 남은 주머니 정렬, 남의 선택 숨김, 남의 장보기는 `[]`(샀음)만.
- **봇** [bot.ts](../../../src/games/herbalBrew/bot.ts): 자기 view만. 🥄/🔥는 한 번 더 뽑기의 기대값(안 넘치는 약재의 평균 약효 vs 넘칠 확률 × (약효 절반 + 이미 맞춘 처방·최고 탕약 보너스)) + Lv.6+ 처방 완성 가능성·마지막 날 순위 보정, Lv.1~2는 즉흥 독기 문턱. 장터는 셀프플레이로 잰 약재 가치(`BOT_TUNE`, Lv.6+) / 라벨 그대로(Lv.3, 부자를 과대평가) / 그 사이(Lv.4~5)로 하루 2개 조합 중 최선. 셀프플레이 결과와 설계 변경 이유는 룰 md §7.
- **방** [HerbalBrewGame.tsx](../../../src/games/herbalBrew/HerbalBrewGame.tsx): DokkaebiCaveGame 셸 치환(서버 판정 + 락스텝 대체 + 채팅 + 무응답 2연속 투표). 방 옵션 6/4일 · 선택 10/15/20초. [secure.ts](../../../src/games/herbalBrew/secure.ts)를 `src/lib/secureMatch/games.ts`에 등록.
- **보드** [HerbalBrewBoard.tsx](../../../src/games/herbalBrew/HerbalBrewBoard.tsx): 처방전 띠(오늘 ✔/다음) · 내 약탕기(넣은 순서, 약재별 +약효, 최신 크게·떨어지는 애니, 김) · 독기 게이지 7칸+넘침선 · 남은 주머니(지금 뽑으면 넘치는 약재 ⚠️) · 🥄/🔥 큰 버튼(넘칠 확률·평균 약효 / 확정 ⭐·🪙) · 견습생 목록(솥 미리보기·독기·약효·⭐·🪙·✔) · 하루 결과 + 장터(2개 선택, 예산 넘으면 비활성) · 최종(날짜별 ⭐ + 남은 엽전) · 기록 · 첫날 30초 규칙 · 넘침 화면 플래시.
- **소리** "Simmering Clinic" 84BPM G장조 펜타토닉 고토·플루트·업라이트·마림바·브러시, 내 다음 약재가 30%↑ 확률로 넘치게 할 수 있으면 현악+팀파니. 약재 퐁(강한 약재는 높게) · 독초 쉭 · 꿀 동전 · 불 끄기 · 넘침 · 하루 결과 · 구매 · 팡파르 — 내 좌석 기준.
- **연결**: registry(party, mind+brain, 2~8인, 색각배려 태그), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 2, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`hbw-*`), 사운드 suite 수 96, 패치 노트 v1.273.0.

**확인**
- `HerbalBrew.test.ts` 20개(약효·영지·인삼·독기·위험 판정·기대값, 처방전, 시작 자동 구간·시드·옵션 클램프, 🥄/🔥·넘침 정산(⭐ 절반·🪙 그대로·보너스 제외), 안전해지면 자동으로 끝까지, 시간 초과·idle·묵은 액션, 장터 합법성·비밀·이월, 밑국물, view 숨김, 봇 합법, secure 파싱, 2/3/5/8인 완주·⭐ 합계·통계, 4일 게임, 소리) + `balance.sim.test.ts` 2개.

**남은 것**
- 사람끼리 실제 온라인 플레이(특히 서버 판정 경로), 소리 귀로 확인, 로비 포스터·호버 영상, 8인전에서 장터 45초가 넉넉한지, 첫 판 유저가 자동 구간을 "내가 아무것도 안 하는데 진행된다"로 느끼지 않는지 체감 확인.
