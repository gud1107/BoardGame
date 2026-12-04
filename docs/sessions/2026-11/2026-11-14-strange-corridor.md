# 🚪 이상한 복도 (새 게임) — 2026-11-14 (패치 v1.172.0)

요청: 3D 공포게임 추천 중 두 번째, 백 개의 괴담 다음 순서. 자체 창작 "이상 현상 찾기" 파티 레이스(특정 게임 복제 아님 — 동시 진행·직접 눌러 찾기·점수 레이스). 규칙 원전: [boardGameRule/이상한복도/이상한복도.md](../../../boardGameRule/이상한복도/이상한복도.md) (§1~§10).
- **게임**: 1~8인. 시드로 복도(문 6·벽 소품 9·등 4·CCTV·비상구·창문) 생성 → 기억하기 20초 → 복도 8/12번(각 20초, 약 65%에 이상 1개) → 정답 공개 4.5초. 맞히면 100 + 속도(≤100) + 연속(25씩 ≤100). 보통/어려움(옮겨짐·기울어짐 추가), 🫣 공포 연출(그림자·붉은 깜빡임) 끄기.
- **구조** `src/games/strangeCorridor/`: `engine.ts`(`buildLayout`/`buildScript`/`shownProps` — 3D·2D가 같은 함수로 그림, 모든 행동은 `step`으로 묶음) · `bot.ts`(눈·침착함·반응 시간) · `three/CorridorScene.tsx`(자체 Canvas, 걷는 카메라 + 드래그 둘러보기, 투명 터치 상자, 등 깜빡임) · `Corridor2D.tsx`(1점 투시 SVG) · `StrangeCorridorBoard.tsx` · `StrangeCorridorGame.tsx`(백 개의 괴담 방 복제 → 동시 진행: 드라이버가 봇 답·`advance` 전송, 멍때림 투표 없음) · `strangeCorridorSound.ts`("Fluorescent Hum" 70BPM) · `RulebookModal.tsx`(5탭) · `stats.ts`.
- **등록**: registry(🚪, party/family)/playableGames/gameDifficulty(1)/posterTaglines/roomRulebookSummaries/achievements(7)/details/presentation/patchNotes v1.172.0, page max-w-3xl, proceduralSuites +1.
- **확인**: `StrangeCorridor.test.ts` 10개(배치·대본 제약·점수·흐름·봇 레벨 정답률 Lv.10>85%/Lv.1<65%) 통과, tsc 0, eslint 0(ref를 렌더 중 읽던 것 고침). 헤드리스 3D 캡처 1280(정답 공개)·360(걷기) — 가로 넘침 0, 문 번호를 이름표 알약 텍스처 대신 글자 텍스처로 고침.
- **남은 것**: 실제 다기기 온라인 미확인(동시 진행 첫 게임 패턴이라 특히), 소리 귀로 미확인, 실기기 FPS 미확인, 포스터·호버 영상 없음. 정답·남의 답이 클라이언트에 보임(락스텝 한계, 룰북 §6).
