# ⏳ 시간 루프 도둑단 (새 게임) — 2026-11-08

요청: "3D 협동게임 — 시간 루프 도둑단 A-Z 설계 + 룰북". 자체 창작 1~4인 협력 퍼즐. 설계·룰북: [boardGameRule/시간루프도둑단/시간루프도둑단.md](../../../boardGameRule/시간루프도둑단/시간루프도둑단.md).
- **구조** `src/games/timeLoopHeist/`: `levels.ts`(작전 4개 = 문자 지도 + 문 조건 + 경비 경로 + 인원별 필요 보석/루프/기준 + 봇 역할), `sim.ts`(한 루프 결정론 시뮬 — 엔진·화면·봇 공용), `engine.ts`(record→replay→다음 루프/ended, SUBMIT/READY/TIMEOUT), `bot.ts`(시간 확장 BFS + 역할 스크립트 + 전체 시뮬 검증), `TimeLoopHeistBoard.tsx`(녹화 조작·미리보기·재생·결과, 2D 격자), `three/HeistScene3D.tsx`(instanced 벽/바닥, 발판·레버·문·EMP·밴·경비·도둑), `TimeLoopHeistGame.tsx`(숨바꼭질 어댑터 복제, 커밋-공개 제거).
- **핵심 규칙**: 루프마다 전원 동시 녹화(같은 루프 동료는 안 보임) → 모든 자아 합쳐 재생. 유령의 녹화 이동이 막히면 ⚠️ 역설로 사라짐(녹화 때 막힌 칸 이동 불가라 역설 = 세상이 바뀜). 경비 시야 3칸 → 체포. 레버는 고정(같은 루프 두 명이 당겨도 안 꺼지게).
- **봇 측정**(작전·인원별 30판): Lv10 1~4인 전부 기준 루프 이내(테스트로 고정), Lv7 100%, Lv4 93~100%, Lv1 70~100%. 3호는 처음 36틱·EMP 6틱으로 못 깸 → 40틱·EMP 8틱.
- **등록**: registry/playableGames/gameDifficulty(3)/posterTaglines/roomRulebookSummaries/achievements(7)/details/patchNotes v1.155.0. 포스터 이미지·호버 클립·사운드 없음.
- **확인**: tsc/eslint 0, 테스트 20개(시뮬 4 + 봇 클리어 16) + stats/constants 통과. rolldown 하네스로 360px 녹화 화면 3D·2D 캡처 — 가로 넘침·에러 없음. **폰 3D에선 지도가 작게 보임**(세로 프레임에서 폭 맞춤) — 개선 여지. 실제 온라인 2기기 플레이·prod 화면은 미확인.
- **후속(같은 날) 폰 3D 확대**: `CameraRig`가 useFrame으로 부드럽게 따라가는 방식으로 바뀜 — 확대 모드(폭 640 미만이면 녹화 시 기본 켬)는 내 도둑 중심 가로 9칸, 지도 가장자리에서 멈춤. 전체 보기는 프레임 높이를 `aspectRatio = (w+0.6)/(h·sin64°+1.4)`로 지도에 맞춤(Frame3D 대신 자체 박스), 기울기 58→64°. 확대 중엔 하단 안내 문구 숨김(남쪽 줄을 가렸음). 360px 캡처로 확인 — 칸 약 2배.
