# 🔦 숨죽인 병동 (새 게임) — 2026-11-14 (패치 v1.173.0)

요청: "3D 공포게임 추천하는 걸로 A-Z 상세 설계해서 만들어 주세요". 자체 창작 1~4인 **1인칭 협동 공포**(특정 게임 복제 아님 — 눈먼 귀신·소리 반경·공포↔심장 소리·종(정적)은 새로 설계). 규칙·설계 원전: [boardGameRule/숨죽인병동/숨죽인병동.md](../../../boardGameRule/숨죽인병동/숨죽인병동.md) (§1~§14).
- **게임**: 잠긴 병동(2m 격자 29×19칸, 방 12 + 고리 복도)에서 서랍 26개를 뒤져 🧧 봉인 부적(인원별 3~6장)을 기도실 제단에 붙이면 현관이 열린다. 귀신 "청귀"는 **소리만** 듣는다(길 따라 잰 거리 vs 소리 반경: 앉아 걷기 0 · 걷기 5 · 달리기 13 · 문 7 · 심장 4/6.5m). 손전등 건전지 ↔ 어둠 공포 ↔ 심장 소리 ↔ 숨 참기(6초). 🔔 종이 세 번 울리면 5초 동안 소리 ×3. 붙잡히면 쓰러짐 → 동료가 4초 일으킴(70초). 난이도 4단계, 12분 제한.
- **구조** `src/games/hushedWard/`: `data.ts`(수치) · `map.ts`(격자·문·가구·다익스트라 거리장·원-상자 충돌·약병 착지) · `sim.ts`(방장 20Hz 판정: 소리→경계심→확인/추격, 정적, 공포·숨·건전지, 서랍·제단·탈출; `MatchState`는 순수 JSON) · `bot.ts`(AI 동료) · `localBody.ts`(**내 몸은 내 기기가 직접 움직임** — `pos` 10번/초 보고, 문·약병·진정제는 `act`) · `net.ts`(스냅샷·보간) · `HushedWardGame.tsx`(살얼음 파티 방 셸 복사: 방장 승계·나간 자리 AI) · `HushedWardBoard.tsx`(HUD·조작·지도·결과) · `three/WardScene.tsx`·`Ghost.tsx`·`textures.ts`(전부 절차 생성, 이미지 파일 없음) · `hushedWardSound.ts`(3단계 BGM + 효과음 40여 개).
- **등록**: registry(🔦, 1~4인, party)/playableGames/gameDifficulty(2)/posterTaglines/roomRulebookSummaries/achievements(7)/details/presentation/patchNotes v1.173.0, page max-w-6xl, proceduralSuites +1.
- **확인**: `HushedWard.test.ts` 28개 + `balance.sim.test.ts`(봇 셀프플레이 표는 룰북 §13) 통과, tsc 0, eslint 0. 헤드리스 3D 캡처 2장(로비 시작 화면 · 손전등에 비친 청귀) — 이때 "첫 보고가 (0,0)이라 구석 벽 속으로 끌려가 화면이 깜깜한" 버그를 찾아 고침(보고 전에 `syncLocal`).
- **함정**: `distField`의 거리 배열이 Float32라 힙에 넣는 값도 `Math.fround`로 맞춰야 한다(안 그러면 대각선 칸에서 탐색이 끊김). vitest는 **드라이브 문자가 대문자인 경로**(`cmd /c "cd /d C:\projectoardGame && npx vitest run …"`)에서 돌려야 한다 — Git Bash의 `/c/…`에서는 모든 스위트가 "reading 'config'"로 죽는다.
- **남은 것**: 실제 다기기 온라인·방장 승계 미확인, 소리 귀로 미확인(좌우 방향감 없음), 휴대폰 실기기 FPS·조작감 미확인, 포스터·호버 영상 없음, 사람 플레이 기준 난이도 재조정.
