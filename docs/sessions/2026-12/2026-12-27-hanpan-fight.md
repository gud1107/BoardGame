# 👊 한판 붙자! (새 게임) — 2026-12-27 (패치 v1.329.0)

요청: "격투게임만들어주세요". 여섯 무술인(🥋 태권도 · 🐂 씨름 · 🥊 복싱 · 🧿 부적술 · 🎭 탈춤 · 🗡️ 검술)의 실시간 3D 격투. 규칙 원전: [boardGameRule/한판붙자/한판붙자.md](../../../boardGameRule/한판붙자/한판붙자.md). 코드 [src/games/hanpanFight/](../../../src/games/hanpanFight/), id `hanpan-fight`.

- **시합 계산** [sim.ts](../../../src/games/hanpanFight/sim.ts): 초당 60번, 정수만(거리 mm · 시간 프레임). `Math.random`·시각·소수를 쓰지 않아 두 기기가 똑같이 계산한다.
- **온라인 = 롤백** [rollback.ts](../../../src/games/hanpanFight/rollback.ts): 링의 두 사람은 입력만 주고받고, 내 입력은 2프레임 뒤 바로 반영한다. 늦게 온 입력은 되감아 다시 계산한다. 구경하는 사람은 확정된 프레임만 본다.
- **방 진행** [room.ts](../../../src/games/hanpanFight/room.ts) · [series.ts](../../../src/games/hanpanFight/series.ts): 2명은 1:1, 3~6명은 이긴 사람이 남는 연승전. 끊기면 AI Lv.5가 이어 싸우고, 돌아오면 다시 조종한다. 늦게 온 사람은 봇 자리를 이어받는다.
- **혼자** [LocalModes.tsx](../../../src/games/hanpanFight/LocalModes.tsx): 🏆 연승 도전(공개 랭킹) · 🤖 봇과 1:1 · 🎯 연습장(조작 배우기 9단계) · 🎮 한 키보드로 둘이.
- **동작**: CMU 모션캡처에서 55개를 잘라 [fight.json](../../../public/models/motion/fight.json)으로 구웠다([bake-fight.mjs](../../../scripts/mocap/bake-fight.mjs), 출처는 CREDITS).
- **공용 코드**: 공벼락의 방장 감시 함수를 [hostWatch.ts](../../../src/games/shared/room/hostWatch.ts)로 옮겼다(공벼락은 그대로 다시 내보낸다). `VrmPerson`은 실패한 모델 내려받기를 기억하지 않고, `prefetchVrm`으로 고르기 화면에서 미리 받는다.

**확인**
- 게임 폴더와 관련 묶음 테스트 660개(방 무작위 시험 300회 포함), tsc · eslint · `next build`.
- 로컬 운영 빌드에서 브라우저 두 대: 방 만들기 → 1:1 한 판 → 한 번 더 → 손님 새로고침(1.4초 만에 복귀) → 방장 이탈 뒤 AI가 이어받아 끝까지. 두 화면의 결과가 일치.
- 세 자리 연승전(사람 둘 + 봇): 구경 · 응원 · 다음 도전자 · 시상. 같은 사람이 두 탭으로 들어오면 새 탭만 싸운다.
- 밸런스(Lv.8, 1200판): 선수별 승률 45~57%, 왼쪽 자리 승률 49%, 봇은 한 단계 위가 65~85% 이긴다.
- 소리 `scripts/sound-check`: 배경음 −48dB, 효과음 중앙값 −30dB. 밝은 화면 가로 넘침 0.
- 다섯 작업을 합친 운영 빌드에서 두 기기 온라인 점검(`scripts/online-check`): 입장 · 시작 · 새로고침 복귀 · 이탈 알림 정상, 어긋남 0, 오류 0.

**남은 것**
- 사람 손과 귀로 하는 확인, 실제 휴대폰의 프레임과 터치 단추, 실제 인터넷 지연에서 하는 대전, 게임패드.
- 마루(씨름)가 번개(복싱)에게 74%로 상성이 치우쳐 있다.
