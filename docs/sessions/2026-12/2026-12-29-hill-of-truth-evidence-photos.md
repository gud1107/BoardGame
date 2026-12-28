# 📷 진실의 고개 증거 사진 3장 — 2026-12-29 (패치 v1.334.0)

요청: `boardGame-deploy-tmp`·`boardGame-hot-photos` 폴더가 왜 생겼는지 확인하고, 필요한 내용이면 반영.

- 9월 5일 브랜치 `feat/hill-of-truth-evidence-photos`(커밋 `16668c4f`)가 main에 병합되지 않은 채 남아 있었다. 사진 5장을 직접 열어 보고 증거 설명과 맞는 3장만 반영했다.
- [scenarios.ts](../../../src/games/hillOfTruth/scenarios.ts): c-02 부서진 소품 상자(멀쩡한 퍼즐 상자 사진 교체), c-06 멍든 팔("손목"에서 변경), c-18 깨진 화분. 정답·판정은 그대로다.
- **뺀 것**: c-05 노트북(사진이 스마트폰), c-26 화랑 사무실(사진이 폐가). 원본은 위 브랜치에 있다.
- 빈 폴더 `boardGame-deploy-tmp`는 지웠다. `boardGame-hot-photos` 워크트리는 그대로 둔다.

**확인**
- `tsc`·`eslint`·진실의 고개와 패치노트 테스트 통과.

**남은 것**
- 깨진 유리 사진이 c-05 화재감지기·c-12 도로 표지판·c-13 빙판 흠집에도 쓰이는데 설명과 맞지 않는다.
