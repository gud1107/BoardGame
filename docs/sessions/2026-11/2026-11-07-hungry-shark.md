# 🧬 배고픈 상어 — 잠수 증강 32종 — 2026-11-07

요청: "헝그리 샤크 증강 적용"(같은 날 시대의 진격·변신 숨바꼭질·꽃게·합성 디펜스에 이어). 1인 게임이라 롤 칼바람식 3장 고르기를 **잠수 한 판 안에서만** 유지되게 붙임. 룰북 md §11에 표·측정 결과.
- **코드**: 새 `src/games/hungryShark/augments.ts`(32종 정의·수치 `AUG_N`·`AUG_TIMES`·등급 확률·`rollCards`(이미 가진 것·`minTier` 제외)·`applyAugStats`), `engine.ts` "잠수 증강" 섹션(`openAugOffer`/`pickAugment`/`rerollAugments`/`tryPhoenix`/`edibleTier`/`hasAug`) + 훅(물기·소비·접촉·폭발·독·골드 러시·허기·속도·점프). `World`에 `upgrades/augs/augOffer/augRound/augRerolls/augEnabled/phoenixUsed`, `RunSummary.augs`. 새 `AugmentPicker.tsx`(카드 화면·`AugChips`·`AugList`).
- **동작**: 생존 0:45·2:00·4:00·6:30·9:30에 `augOffer`가 서면 `step`이 아무것도 안 함(엔진 자체 일시정지) → 고르면 1초 무적 후 재개. 같은 등급 3장, 다시 뽑기 1회(R), PC 1·2·3 키. 진화(`evolveWorld`)해도 증강 유지(능력치 재적용).
- **켜는 법**: `createWorld(..., { augments: true })` — 게임 화면만 켬. 기존 테스트·봇 시뮬은 꺼진 채라 숫자 안 바뀜. 측정용 `forceAugs`.
- **밸런스**(탐욕 봇, 티어마다 64판, 무작위 픽): 코인 T1 +29% / T2 +30% / T3 +37% / T4 +46%. 1차(0:30 시작)는 +51~89%라 시각 늦추고 자석 아가미·연쇄 포식·쌍둥이 스킬·집중 하향. 강철 턱·흡혈 이빨은 T3부터(`minTier`). 하네스는 커밋 안 함(scratchpad 패턴: vitest 파일에 fs로 결과 쓰기, `SIM_SEED0`로 여러 프로세스 분할).
- **확인**: tsc/eslint 0, 상어 테스트 281개 통과(새 증강 테스트 6개). **화면 캡처는 안 함**(카드 화면은 0:45 생존해야 떠서 헤드리스로 바로 못 띄움) — 360px 카드 세로 배치·라이트 모드 결과 화면 실기기 확인 필요.
- **남은 점**: `SIM_DIVE_INCOME`(추천 진화 수치)은 증강 없는 기준 그대로. 사람은 봇보다 오래 살아 증강 효과가 더 클 수 있음. 증강 전용 효과음 없음(미션·스킬 준비 소리 재사용).
