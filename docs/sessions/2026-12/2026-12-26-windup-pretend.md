# 🗝️ 태엽 인형인 척 (새 게임) — 2026-12-26 (패치 v1.323.0)

요청: 춤·쪼그려 앉는 모션이 있는 숨바꼭질 게임을 찾아 분석(OUTLIER, 한국 개발자 PEPPERTUNA) → "새 게임으로 만들어주세요". 복제하지 않고 "군중 속 NPC인 척" 장르만 가져와 이름·캐릭터·무대·규칙·음악을 새로 만들었다. 규칙 원전: [boardGameRule/태엽인형인척/태엽인형인척.md](../../../boardGameRule/태엽인형인척/태엽인형인척.md). 코드 [src/games/windupPretend/](../../../src/games/windupPretend/), id `windup-pretend`.

- **군중** [plan.ts](../../../src/games/windupPretend/plan.ts): 태엽 인형의 위치·동작은 시드와 시각의 순수 함수라 네트워크에 싣지 않는다. 멈춤 종은 "계획 시각"을 멈춘다.
- **공정한 봇** [bot.ts](../../../src/games/windupPretend/bot.ts): 시계공 AI는 보이는 몸짓만 채점한다(인형·사람 같은 함수 `oddness`). 방금 열린 단지와 출구 근처도 단서로 쓴다.
- **티 나지 않게** [three/ShopScene.tsx](../../../src/games/windupPretend/three/ShopScene.tsx): 사람과 태엽 인형이 같은 자세 함수를 쓴다. 종이 울릴 때 서 있는 사람도 걷다 굳은 자세로 보인다.
- **3D**: 인형은 부위별 InstancedMesh 8개.
- **방 셸**: 술래는 우리 중에에서 파생.

**확인**
- 게임 테스트와 관련 묶음, tsc·eslint.
- 실제 컴포넌트를 헤드리스 브라우저에서 혼자 연습으로 실행: 1280px 인형, 390px 시계공 화면. 페이지 오류 0, 가로 넘침 0, 60fps(개발 PC).
- 봇 셀프플레이 밸런스 표(룰북 §9).

**남은 것**
- 실제 사람·실제 휴대폰으로 하는 판, 소리 귀로 듣기. (포스터·영상·공유 이미지·두 브라우저 온라인 판·소리 측정은 [2026-12-27 점검 기록](2026-12-27-quality-sweep-sound-online-clips.md)에서 마침)
