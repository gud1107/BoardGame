# 🎭 무지의 장막 (새 게임) — 2026-12-26 (패치 v1.322.0)

요청: "철학적인 게임을 만들 수 있을까요?" → 후보 3개(무지의 장막 · 공유지의 마을 · 테세우스의 배) 중 추천안에 "만들어주세요". 규칙 원전: [boardGameRule/무지의장막/무지의장막.md](../../../boardGameRule/무지의장막/무지의장막.md). 코드 [src/games/veilOfIgnorance/](../../../src/games/veilOfIgnorance/), id `veil-of-ignorance`.

- **규칙 요약**: 비밀 신념을 고르고, 세대마다 신분을 모른 채 법 2장에 투표 → 장막이 걷히면 신분 공개 → 법·시대를 더한 수입이 점수. 세대가 지날수록 힌트가 또렷해짐(없음 → 셋 중 하나 → 둘 중 하나 → 정확히). 격차 14 이상이면 혁명. 총점 = 수입 + 신념 점수 + 남은 📣.
- **처음 제안에서 더한 것**: 비밀 신념 5가지. 짙은 장막에서는 모두의 기대 이익이 같아 투표할 이유가 없어서, 1세대부터 의견이 갈리게 하려고 넣음.
- **엔진** [engine.ts](../../../src/games/veilOfIgnorance/engine.ts): `stage`는 단계가 바뀔 때만 오르고 `seq`가 행동마다 오른다. 동시에 투표해도 서로 거절하지 않고, 투표가 제한 시간을 다시 시작시키지 않는다(마음 주파수 등은 행동마다 `stage`가 오름).
- **카드·신념** [society.ts](../../../src/games/veilOfIgnorance/society.ts) · **봇** [bot.ts](../../../src/games/veilOfIgnorance/bot.ts) · **성향 카드** [profile.ts](../../../src/games/veilOfIgnorance/profile.ts) · **서버 판정** [secure.ts](../../../src/games/veilOfIgnorance/secure.ts)(내 신분도 공개 전엔 안 옴).
- **화면** [VeilOfIgnoranceBoard.tsx](../../../src/games/veilOfIgnorance/VeilOfIgnoranceBoard.tsx): 찬성한 법이 통과될 때의 수입·격차·신념 미리보기, 개표 → 장막 → 탄생 → 수입 연출. 폰은 마을 → 투표 → 나머지 순. 방 셸은 마음 주파수에서 파생.
- **연결**: registry, playableGames, viewModes 2d, page.tsx 폭 목록, 난이도 2, 포스터 문구, 룰 요약, 천사 짧은 문장, secureMatch, 업적 8 · 상세 3 · 요약/랭킹, 사운드 스위트 122개, 패치 노트.

**밸런스**(룰북 §13): 신념별 승률 5인 24/17/18/22/18%(공정 20%), 무조건 나눔 찬성 16%, 혁명 약 15%. 운명의 저울은 3번 섞기가 너무 세서(선두가 부자로 태어날 확률 4%) 2번으로 줄임.

**확인**
- 게임 테스트 30개와 관련 묶음(constants·stats·audio·secureMatch·registry·lobby·shared) 통과, tsc·eslint 오류 없음.
- 실제 보드 컴포넌트로 390px 5인전·360px 8인전을 클릭으로 끝까지 진행: 가로 넘침 0건, 페이지 오류 0건.

**남은 것**
- 실제 사람끼리 하는 판, 소리 귀로 듣기 (포스터·영상·공유 이미지·두 브라우저 온라인 판·소리 측정은 [2026-12-27 점검 기록](2026-12-27-quality-sweep-sound-online-clips.md)에서 마침), 3인전 정의론자 승률(40%) 관찰.
