# 🏮 등불 지기 (새 게임) — 2026-11-08 (커밋 `de178bf`)

요청: 추천 아이디어 "🏮 등불 지기 (턴제·2~5인)"를 A-Z 개발 + 룰북. 자체 창작 협력 게임. 규칙 원전: [boardGameRule/등불지기/등불지기.md](../../../boardGameRule/등불지기/등불지기.md) (구현 현황 표·셀프플레이 수치·구현 지도 포함).
- **구조** `src/games/lanternKeepers/`: `forest.ts`(시드 숲 생성 3종 + 도달 검증 + 빛 BFS), `engine.ts`(PLAN/READY/TURN/SIGNAL/TIMEOUT, `resolveRound`, `lanternView`), `secure.ts`(서버 판정 — `src/lib/secureMatch/games.ts`에 등록, 라이어 다음 두 번째), `bot.ts`, `LanternKeepersBoard.tsx`, `three/ForestScene3D.tsx`, `LanternKeepersGame.tsx`(시간 루프 어댑터 + 라이어의 서버 판정 경로), `lanternSound.ts`.
- **숨김 정보**: 다리·함정·괴물은 같은 색 빛 아래서만. 서버 판정이면 남의 색 정보·못 본 지형·시드가 기기에 안 옴. 락스텝 대체 때도 화면·봇은 `lanternView`만 사용. 계획은 공개(경고용), 칸별 "비춘 색"(`checked`)도 공개 정보.
- **설계 중 바꾼 것(셀프플레이로)**: 빛 반경 3→4, 숲 크기 한 단계 축소, 함정 배율 0.6+0.12n, 등유/♥는 Lv.10 무제한 측정 분포로 결정. 봇: 계획 공개와 출발을 분리(마지막 봇 계획에 경고 못 하던 문제), 목표는 순수 거리·길은 조심 가중치(왕복 진동 해결), 안 비춘 골짜기 확인하러 가기, 주인은 괴물 다음 칸 무시(퇴치가 먼저), 막히면 일부러 물려서 길 열기. 결과 Lv.10 탈출률 오솔길 88~95% / 깊은 숲 58~78% / 그림자 숲 45~75%.
- **서버 모드 주의**: 계획 수정이 HTTP 요청마다 따로 가서 순서가 뒤바뀔 수 있음 → 액션에 `rev`(Date.now 기반 단조 증가), 옛 초안은 엔진이 무시.
- **등록**: registry(2~5인, 🏮)/playableGames/gameDifficulty(2)/posterTaglines/roomRulebookSummaries/achievements(8)/details/patchNotes v1.157.0, proceduralSuites 테스트 수 42(시간 루프 사운드 41 + 등불 지기). 이 절은 한 번 다른 세션 커밋(`5df7c88`)에 섞여 들어갔다가 `f89eb9a`로 빠진 뒤 다시 넣음.
- **확인**: tsc/eslint 0, `LanternKeepers.test.ts` 15개(숲 75조합×25시드 검증, 보기 누출 3, 규칙 8, 봇 완주·탈출률) + secureMatch/stats/constants 통과. rolldown 하네스로 390px 3D·2D 캡처 — 가로 넘침·콘솔 에러 0, 폰 조작부 줄바꿈 깨짐 고침.
- **남은 것**: 포스터 이미지·호버 영상 없음(🏮 이모지), 실제 2기기·운영 서버 판정 플레이 미확인, Lv.5와 Lv.10 차이 작음.
