# 🛗 공포의 엘리베이터 (새 게임) — 2026-12-20 (패치 v1.297.0)

요청: "공포의 엘리베이터게임 만들 수 있을까요?" → 처음엔 도시전설 의식(층 순서 누르기)로 읽고 솔로/협동/숨은 역할 3방향을 물었더니 "사람을 태우고 귀신이나 괴물은 태우지말라는 게임입니다" — 이상 현상 찾기(사람 흉내 내는 존재 가려내기) 장르로 확정. 오리지널 1~8인 동시 진행. 규칙 원전: [boardGameRule/공포의엘리베이터/공포의엘리베이터.md](../../../boardGameRule/공포의엘리베이터/공포의엘리베이터.md). 코드 [src/games/horrorElevator/](../../../src/games/horrorElevator/), id `horror-elevator`.

기존 카탈로그 확인: [strangeCorridor](../../../src/games/strangeCorridor/)(복도 이상 현상)는 있지만 "손님을 한 명씩 보고 태울지 말지" 메커니즘은 없음. 플랫폼에 맞게 엉킨 줄 풀기와 같은 **같은 세트 동시 진행 + 밤 단위 한 번 제출** 틀을 택함.

- **엔진** [engine.ts](../../../src/games/horrorElevator/engine.ts): 순수 함수(락스텝 + 서버 판정 공용). 징후 15종(`SIGN_INFO` — 난이도·도구·설명), 밤 5종(`NIGHTS` — 손님 수·괴물 수·초/명·난이도 풀·비/정전/방문객/도플갱어), `makeNight`(명부 16명, 입주민은 하룻밤 한 번만, 괴물은 징후 하나만 `body`에 반영, 도플갱어는 앞선 사람 복제). 액션 `SUBMIT{decisions[]}`(손님마다 태움/닫음/시간초과 + ms + 도구 비트) · `TIMEOUT`. 점수 +2(⚡+1) / −2 / −4 / 완벽한 밤 +3. `elevatorView`는 진행 중인 밤의 `monster`·`sign`·`twinOf`, 남의 판단, 시드를 숨김.
- **봇** [bot.ts](../../../src/games/horrorElevator/bot.ts): 난이도·도구·정전·레벨로 "알아챌 확률"을 굴리는 지각 모델, 사람 오판 확률, 생각 시간. 셀프플레이 표는 룰 md §9.
- **방** [HorrorElevatorGame.tsx](../../../src/games/horrorElevator/HorrorElevatorGame.tsx): RopeUntangleGame 셸 치환(서버 판정 + 락스텝 대체 + 채팅 + 무응답 2연속 투표) + `elev-progress` 방송. 옵션 5/3밤 · 속도 여유/보통/빠름. [secure.ts](../../../src/games/horrorElevator/secure.ts) 등록.
- **그림** [ElevatorScene.tsx](../../../src/games/horrorElevator/ElevatorScene.tsx): 엘리베이터 안에서 본 복도(SVG). 손님은 `look`+`body` 파라미터로 그리는 한 장짜리 인형 — 까만 눈·찢어진 입·꺾인 목·손가락 6·거꾸로 발·떠오름(둥실)·젖음(물방울)·깜빡임(사람만)·손전등 벽 그림자·볼록거울 속 모습. 정전은 허리 아래 어둠 그라데이션, 비는 창밖 빗줄기. 문 미닫이 애니메이션, 태우면 손님이 다가오며 사라짐.
- **보드** [HorrorElevatorBoard.tsx](../../../src/games/horrorElevator/HorrorElevatorBoard.tsx): 밤 안내(오늘 수칙·징후표) → 손님별 단계(도착 → 판단 → 퇴장), 손님 타이머(⚡ 초록 구간 표시), 🔦/🪞/📋/📕, 🚪/⛔ 큰 버튼 + 1·2·F·M·L 키, 명부(말한 층 강조) · 오늘 밤 기록(얼굴 썸네일), 다른 엘리베이터 진행, 밤 결과(점프 스케어 + 손님별 정체·징후·내 판단·남 판단 ✓✗⌛), 점수, 최종.
- **소리** "Night Shift" 66BPM 오르골·오르간·베이스·똑딱, 마지막 밤 심장 박동. [horrorElevatorSound.ts](../../../src/games/horrorElevator/horrorElevatorSound.ts).
- **연결**: registry(party, brain, 1~8인, 🛗), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 1, posterTaglines, roomRulebookSummaries, 업적 8 · 상세 · 매치 요약 · 랭킹(`he-*`), 사운드 suite 수 108, 패치 노트 v1.297.0.

**확인**
- `HorrorElevator.test.ts` 18개(결정성 · 밤별 인원/괴물 수/허용 징후 · 15징후 모두 실제로 그려짐 + 사람은 징후 0 · 첫 손님 사람 · 점수/⚡ 경계/다 태움·다 닫음 손해 · 정규화 · 흐름(보기 숨김 → 공개 → 다음 밤) · 시간 초과 · 불법 제출 · 순위/통계 · 봇 합법성/완주 · secure 파싱 · 소리) + `balance.sim.test.ts` 2개. tsc · eslint 통과. 전체 vitest는 무관한 시뮬 3개가 동시 부하로 타임아웃 → 따로 돌리면 통과.
- 보드를 rolldown 임시 하네스(사이트 Tailwind) + Playwright로 400px 1장 캡처(첫 밤, 까만 눈 손님): 가로 넘침 0, 런타임 에러 0. 볼록거울이 문틀에 잘려 위치만 옮김.

**남은 것**
- 사람끼리 실제 온라인 판(서버 판정 경로), 소리 귀로 확인, 로비 포스터·호버 영상, 점프 스케어 강도(움직임 줄이기 포함) 체감, 정전 밤의 어둠 정도, 거꾸로 된 발 그림이 충분히 알아보이는지.
