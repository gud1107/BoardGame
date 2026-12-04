# 🕯️ 백 개의 괴담 (새 게임) — 2026-11-14 (패치 v1.171.0)

요청: 3D 공포게임 추천 중 "백 개의 괴담" 제작(이어서 이상한 복도·숨죽인 밤까지 한 세션). 자체 창작 푸시 유어 럭. 규칙 원전: [boardGameRule/백개의괴담/백개의괴담.md](../../../boardGameRule/백개의괴담/백개의괴담.md) (§1~§12).
- **게임**: 2~6인, 공유 촛불 100(또는 60)개. 차례마다 최소 1장 → 귀신 카드 공포만큼 촛불이 꺼지고 그만큼 이번 이야기 점수 · 🛑 여기까지로 모음 · 같은 귀신 두 번이면 씌임(이번 이야기 0) · 🧂 소금(최대 2, 한 번 막음)·🕯️ 새 초(+5)·🪞 거울(다음 카드 공개) · 다섯 귀신 +5 자동 모음 · 마지막 촛불을 끈 사람은 저주(이야기 잃고 점수 절반, 최소 10)로 즉시 끝. 늦은 순번 1점씩 보정. 25초 초과 = 1장+멈춤.
- **구조** `src/games/hundredTales/`: `engine.ts`(순수 규칙, `drawOdds`는 공개 정보만 셈 — 도우미·봇 공용) · `bot.ts`(Lv.1~3 목표 장수, 4~7 기대값, 8~10 판세+저주) · `three/TalesTable3D.tsx`(TableScene + 인스턴스 촛불 고리, 남은 촛불만큼 점광원·램프 어둡게, 씌면 귀신이 솟음) · `HundredTalesBoard.tsx`(2D 촛불 띠 대체, 확률 도우미, Space/S 키) · `HundredTalesGame.tsx`(화물선 쌓기 방 패턴 복제, `settleMs` 뒤 봇·턴 시계) · `hundredTalesSound.ts`("Candle Vigil" 64BPM 오르골 자장가, ⅓ 이하 심장박동 + 효과음 15종) · `RulebookModal.tsx`(5탭) · `stats.ts` · `labels.ts`.
- **셀프플레이**(`balance.sim.test.ts`, `TALES_SIM_LOG=<파일>`): 처음엔 4인 순번 승률 31/27/24/18% → 순번 보정 1점으로 24/24/26/26%. 저주 −10 고정은 2인에서 저주받고도 18~25% 우승 → 점수 절반으로 바꿔 2~4%. Lv.10 vs Lv.1 68%(운 비중 큰 장르), Lv.7 vs Lv.3 67%.
- **등록**: registry(🕯️, luck/party)/playableGames/gameDifficulty(1)/posterTaglines/roomRulebookSummaries/achievements(7)/details/presentation/patchNotes v1.171.0, page max-w-3xl, proceduralSuites +1.
- **확인**: 단위 15 + 셀프플레이 5 통과, 공용 stats/constants/audio 포함 222개 통과, tsc 0, eslint 0. rolldown+swiftshader 헤드리스(HTTP로 VRM까지)로 4인 진행 중 판 3D 1280px·360px 캡처 — 처음엔 방이 너무 밝아 env 0.06·bloom 0.9·촛불 HDR 불꽃으로 고침, 봇 이름 🤖 중복 제거, 360px 가로 넘침 0.
- **남은 것**: 실제 다기기 온라인 미확인, 소리 귀로 미확인, 휴대폰 실기기 FPS 미확인, 포스터·호버 영상 없음(🕯️ 이모지). 덱 순서는 시드로 계산 가능(락스텝 공통 한계, 룰북 §12).
