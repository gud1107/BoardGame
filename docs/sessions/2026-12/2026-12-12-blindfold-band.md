# 🎼 눈 가린 악단 (새 게임) — 2026-12-12 (패치 v1.272.0)

요청: "게임추천" → 장르 공백(협동 10종·추리 13종으로 가장 적음, 일꾼 놓기·팀 단어 연상·내 패를 못 보는 협동 없음) 기준으로 5개 추천 → "추천 1순위 · 🤝 눈 가린 악단 운영배포까지". 오리지널 2~5인 협동 숨겨진 정보 카드 게임. 규칙 원전: [boardGameRule/눈가린악단/눈가린악단.md](../../../boardGameRule/눈가린악단/눈가린악단.md). 코드 [src/games/blindfoldBand/](../../../src/games/blindfoldBand/), id `blindfold-band`.

- **엔진** [engine.ts](../../../src/games/blindfoldBand/engine.ts): 순수 함수(락스텝 + 서버 판정 공용). 액션 `PLAY{index}` · `DISCARD{index}` · `CUE{target, clue}` · `TIMEOUT{stage}`. 손 슬롯은 카드 + 공개 단서 표시(`parts`/`nums`/`cued`). 덱이 비면 `finalTurns = seatCount + 1`로 두고 매 턴 1씩 빼서 "모두 한 턴씩 더". 삑사리 종료도 점수 유지. `bandView`는 내 카드 앞면·덱·시드·rng를 지운다. `possibilities`/`slotOdds`는 그 좌석이 볼 수 있는 카드만 세어 화면 배지와 봇이 함께 쓴다.
- **봇** [bot.ts](../../../src/games/blindfoldBand/bot.ts): 확정 연주 → 마지막 사본 살리기 → 받는 사람 관점에서 "연주 확정"을 만드는 단서(삑사리를 부를 단서는 감점) → 계산된 도박 → 넘기기. 비밀 약속 없음. 셀프플레이 표는 룰 md §6.
- **방** [BlindfoldBandGame.tsx](../../../src/games/blindfoldBand/BlindfoldBandGame.tsx): 도깨비 동굴 셸 치환(서버 판정 + 락스텝 대체 + 채팅 + 무응답 2연속 투표). 방 옵션 리허설/정식 · 턴 30/45/60초. [secure.ts](../../../src/games/blindfoldBand/secure.ts)를 `src/lib/secureMatch/games.ts`에 등록.
- **보드** [BlindfoldBandBoard.tsx](../../../src/games/blindfoldBand/BlindfoldBandBoard.tsx): 점수/단서/삑사리/남은 악보(마지막 소절) 4칸 · 무대 5파트(다음 번호·상한 ✂) · 동료 손(앞면 + 본인이 아는 표시, 🎫 단서 주기 → 해당 카드 하이라이트 → 확인) · 내 손(가능성·🎯 연주 확정·🗑 필요 없음·가능 N%, 눌러서 연주/넘기기) · 버린 카드(⚠️ 마지막 사본) · 기록 · 직전 행동 배너 · 첫 바퀴 30초 규칙 카드.
- **소리** "Assembling Orchestra" 100BPM C장조 — 무대 5점마다 악기 한 겹, 맞게 내면 그 파트 악기가 번호 음, 완성 런, 삑사리 불협화음, 단서 지휘봉 탭.
- **연결**: registry(coop+brain, 2~5인, 색각배려 태그), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 2, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`bfb-*`), 사운드 suite 수 95, 패치 노트 v1.272.0.

**확인**
- `BlindfoldBand.test.ts`(구성·시드·옵션 클램프, 연주 성공/삑사리, 5 완성 단서 회수, 넘기기 한도, 단서 표시·빈 단서/자기 단서/토큰 0 거부, 묵은 액션·순서 밖 거부, 삑사리 종료 점수 유지, 마지막 소절 순서, 만점·공동 순위, 상한 계산, 시간 초과 두 경우, view 숨김, 확률, 봇 view-only, secure 파싱, 2~5인×2모드 완주·카드 보존, 소리 큐) + `balance.sim.test.ts` 2개.
- tsc 0, eslint 0, 관련 스위트(게임·사운드·secureMatch·registry·stats·lobby·explainer) 통과.
- 360px 4인 내 차례 + 단서 패널 열린 화면 1장(rolldown 번들 + 사이트 Tailwind): 가로 넘침·런타임 오류 없음.

**남은 것**
- 사람끼리 실제 온라인 플레이(특히 서버 판정 경로), 소리 귀로 확인, 로비 포스터·호버 영상, 첫 판 유저가 "단서는 동료 카드에 주는 것"을 바로 이해하는지 체감 확인, Lv.5~10 봇 실력 차이가 작은 점.
