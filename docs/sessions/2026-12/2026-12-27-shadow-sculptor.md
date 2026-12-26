# 🏮 그림자 조각가 (새 게임) — 2026-12-27 (패치 v1.326.0)

요청: "3D 새로운 게임 추천" → 겹치지 않는 5가지 제안 → "그림자 조각가 만들어주세요". 규칙 원전: [boardGameRule/그림자조각가/그림자조각가.md](../../../boardGameRule/그림자조각가/그림자조각가.md). 코드 [src/games/shadowSculptor/](../../../src/games/shadowSculptor/), id `shadow-sculptor`.

- **기하** [geometry.ts](../../../src/games/shadowSculptor/geometry.ts): 볼록 토막에 깊이를 주어 한 각도에서만 모양이 되는 조각(한 그림자 · 두 그림자 · 두 조각). 판정은 60×60 칸 겹침, 통과 기준은 모양마다 "9도 오차"로 자동 계산. 좌표는 1/1000 정수라 서버와 기기의 계산이 같다.
- **엔진** [engine.ts](../../../src/games/shadowSculptor/engine.ts): 상태에는 제작법(`PuzzleSpec`)만 두고, `shadowView`가 완성된 조각으로 바꿔 보낸다. 정답 각도는 판이 끝난 뒤에만 나간다. 액션 `SUBMIT{quats, ms}` · `HINT` · `TIMEOUT`.
- **무대** [three/SculptScene.tsx](../../../src/games/shadowSculptor/three/SculptScene.tsx): 그림자는 그림자맵이 아니라 같은 메시를 빛 방향으로 납작하게 눌러 한지에 그린 것. 화질 설정과 상관없이 또렷하고 판정과 모양이 같다. 조각은 살짝 옆에서 보여 준다(빛 방향에서 보면 조각 자체가 정답처럼 보이므로).
- **조작** [ShadowSculptorBoard.tsx](../../../src/games/shadowSculptor/ShadowSculptorBoard.tsx): 끌기 · 두 손가락 비틀기 · ↺ ↻ · 키보드. 프레임마다 바뀌는 값은 [sim.ts](../../../src/games/shadowSculptor/sim.ts)에 두어 React 렌더를 피한다. 캔버스는 판이 바뀌어도 그대로 쓴다.
- **봇** [bot.ts](../../../src/games/shadowSculptor/bot.ts): 계산으로 풀지 않고 사람이 걸릴 시간을 흉내 낸다.
- **방 셸**: 엉킨 줄 풀기에서 파생 + `shadow-progress` · `lamp-shake` 방송(화면용).

**확인**
- 게임 테스트 18개, 관련 묶음, tsc · eslint.
- 실제 보드를 헤드리스 브라우저에서 실행: 1280px · 360px에서 다섯 상황(시작 · 정답 순간 · 등불 두 개 · 조각 두 개 · 결과). 마우스로 끌어 실제로 정답 처리됨, 페이지 오류 0, 가로 넘침 0.
- 봇 셀프플레이 표와 판정 오차 표(룰 문서 §8).

**남은 것**
- 사람끼리 실제 온라인 판, 실제 휴대폰의 두 손가락 조작, 소리 귀로 확인, 사람이 실제로 걸리는 시간에 맞춘 ⚡ 시간 · 봇 배수 조정.
- 로비 포스터 · 호버 영상 · 공유 이미지.
