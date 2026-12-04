# 🗂️ HANDOFF 세션 파일 분리 + 루트 문서 정리 + 룰북 폴더 이름 바로잡기 — 2026-12-04

요청: "HANDOFF.md·볼트 파일 리팩토링 점검" → "1(HANDOFF 구조 개편)·2(루트 문서 정리) 진행 + 게임 이름도 바꿔야 하는 게 있으면 바꿔줘"(범위 질문에 "문서·파일 이름만" — 플레이어가 보는 게임 표시 이름은 그대로).
- **HANDOFF 분리**: 1,007줄·254KB(방침은 "1주일치만"인데 86개 섹션 중 66개가 1주일 초과, 09-19·11-01에 이어 세 번째 비대화) → 101줄. 날짜 섹션 86개를 원문 그대로 `docs/sessions/YYYY-MM/YYYY-MM-DD-<registry id 또는 주제>.md`로 옮김(링크는 `../../../`로 다시 씀, 깨진 링크 0). 고정 안내(배포·작업 규칙·현재 상태·Next Actions·Resume Prompt)는 HANDOFF 맨 위로 올림.
- **생성 스크립트** [scripts/handoff.mjs](../../../scripts/handoff.mjs): HANDOFF의 `<!-- handoff:stats -->`(registry 게임 수·테스트 파일 수·최신 패치·버전을 실측)와 `<!-- handoff:recent -->`(최근 7일, 최소 8개)를 다시 만들고 [docs/sessions/README.md](../README.md) 월별 색인을 생성한다. `--check`는 낡았으면 exit 1. 손으로 옮겨 적는 규칙이 세 번 실패했으므로 목록은 파생값으로만 둔다.
- **가드 테스트** [src/constants/handoffDoc.test.ts](../../../src/constants/handoffDoc.test.ts): HANDOFF ≤200줄, 날짜 헤더 금지, 생성 블록 존재, 링크한 세션 파일 존재, 세션 파일명·월 폴더·첫 줄 날짜 형식. 날짜에 따라 결과가 바뀌는 검사는 넣지 않음(다른 세션이 갑자기 막히지 않게).
- **낡은 사실 수정**: HANDOFF 수치(62종/51종/준비중 11/테스트 129 → 실측 100종/준비중 0/243), Next Actions(secureMatch는 운영에서 켜져 있고 8종이 사용 중), [docs/deployment.md](../../deployment.md)가 아직 "수동 `vercel deploy --prod`로 배포"라고 적혀 있던 것을 웹훅 프로토콜 전문으로 교체. [docs/history.md](../../history.md)는 동결 안내만 추가.
- **루트 정리**: `.clinerules.md`·`instructions.md`(Cline용 "git add . 후 자동 커밋" 규칙, HANDOFF가 이미 "무시할 것"이라 적어 둔 파일) 삭제. `report.md`·`orca충돌및확인.md` → `docs/reports/`(날짜-영문 이름). 게임별 docs 7개 → `docs/games/`(`auto-battler-spec.md` → `tavern-brawl-auto-battler-spec.md`, `rat-a-tat-cat-audio-suite.md` → `rat-a-tat-cat-sound-suite.md`). 옮긴 문서 안의 상대 링크도 다시 계산.
- **룰북 폴더 이름 9개**(git mv, 코드는 주석 참조뿐이라 동작 변화 없음): 오타 `노떙스`→`노땡스`, `렛어텟켓`→`랫어탯캣`, `스플랜더`(·`스플랜더 대결`)→`스플렌더`, 내용과 안 맞던 `반지의제왕_세븐윈더스`→`반지의제왕가운데땅에서의대결`, 원작 상표 이름이던 `갈틱폰`→`그림전화기`, `더마인드`→`텔레파시`, `라이어게임`→`라이어를찾아라`, 그리고 `숨바꼭질`→`한밤의숨바꼭질`(변신 숨바꼭질과 구분). README 룰북 링크 8개는 폴더 구조로 바뀌기 전 경로라 원래부터 깨져 있었음 → 실제 경로로 고침.
- **기타**: 9월 배포용 워크트리 2개(1.8MB·510KB HANDOFF 사본) 제거(node_modules 정션 없음 확인 후), 병합된 `worktree-deploy-memory-feast` 브랜치 삭제.
- **확인**: tsc 0, eslint 0(변경 ts·새 스크립트), vitest handoffDoc 5 통과, `node scripts/handoff.mjs --check` 통과, 옮긴 파일·README·docs 링크 검사에서 깨진 링크 0.
- **남은 것**: `docs/history.md`(2.2MB) 목차/분할, `boardGameRule/` kebab-case 통일(보류 유지), 시티체이스 폴더명(`도둑과 경찰` 순서)은 틀린 게 아니라 그대로 둠. `docs/reports/2026-09-14-theme-toggle-token-review.md`는 원래 추적 안 되던 사용자 파일이라 옮기기만 하고 커밋하지 않음.
