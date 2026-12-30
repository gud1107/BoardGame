# 🛷 비탈길 썰매 (새 게임) — 2026-12-31 (패치 v1.338.0)

요청: "🛷 비탈길 썰매 만들어주세요". 눈사태에 쫓기며 내려가는 1~8인 실시간 3D 썰매. 규칙 원전: [boardGameRule/비탈길썰매/비탈길썰매.md](../../../boardGameRule/비탈길썰매/비탈길썰매.md). 코드 [src/games/slopeSled/](../../../src/games/slopeSled/), id `slope-sled`.

- **물리와 코스** [body.ts](../../../src/games/slopeSled/body.ts) · [course.ts](../../../src/games/slopeSled/course.ts): 코스는 씨앗에서 나오므로 보내지 않는다. 내 썰매는 내 기기가 굴리고 방장이 거리만 확인한다.
- **방장** [sim.ts](../../../src/games/slopeSled/sim.ts) · [net.ts](../../../src/games/slopeSled/net.ts): 앞자리 봇이 먼저 밀치던 치우침은 모는 차례를 돌려 없앴다.
- **화면** [three/world.ts](../../../src/games/slopeSled/three/world.ts): 확인하다 고친 것은 노을에서 눈이 모래처럼 보이던 색, 썰매를 가리던 나무(비쳐 보이게), 출발 연출 카메라가 머리를 뚫고 지나가던 것, 출발 전 썰매가 전부 "넘어진 상태"로 그려지던 것, 가로로 든 폰에서 너무 크던 뒤 화면.
- **탈것**: 비료 포대가 경주에서 너무 자주 이겨 세 탈것의 속도를 다시 맞췄다.
- 공용 코드는 [shared/impact.ts](../../../src/games/shared/impact.ts)의 `reducedMotion`을 내보내기만 했다.

**확인**
- 게임 테스트 23개, 봇끼리 돌린 균형 테스트, 등록 · 통계 · 소리 · 패치노트 테스트, 전체 타입 검사.
- 실제 게임판(헤드리스 크롬, PC · 휴대폰 세로 · 가로, 2D, 밝은 테마, 지연 180ms 손님): 오류 0, 가로 넘침 0, 60fps.
- 봇끼리 돌린 결과는 룰북 §10.
