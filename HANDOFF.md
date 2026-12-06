# HANDOFF — 현재 스냅샷

> **이 파일에 세션 기록 본문을 쓰지 마세요.** 세션을 마칠 때는:
> 1. `docs/sessions/YYYY-MM/YYYY-MM-DD-<주제>.md` 새 파일 하나를 만든다. 첫 줄은 `# <이모지> <제목> — YYYY-MM-DD (패치 vX.Y.Z)`, 주제는 영문 kebab-case(게임이면 registry id, 예: `2026-12-03-cheat-exam.md`).
>    본문은 예전과 같은 형식: `요청:` → 무엇을 바꿨나(파일 링크는 `../../../src/...`) → **확인** → **남은 것**.
> 2. `node scripts/handoff.mjs`를 실행한다. 아래 "최근 세션" 목록·현재 수치와 [docs/sessions/README.md](./docs/sessions/README.md) 색인이 다시 만들어진다.
>
> 오래된 기록을 옮겨 적을 필요가 없다. 목록은 날짜로 자동으로 잘리고, 본문은 처음부터 각자 파일에 있다.
> 2026-09-19·11-01·12-04 세 번이나 이 파일이 1~1.8MB로 불어났던 이유가 "직접 옮겨 적기" 규칙이었다.

## 1. 반드시 지킬 것

### 배포
- **`vercel deploy --prod`를 수동으로 실행하지 않는다.** `git push origin main`이 성공하면 GitHub 웹훅이 Vercel 운영 배포를 자동으로 시작한다(보통 1~3분). 수동 CLI 배포는 여러 세션끼리 빌드 큐에서 경합하다 `UNKNOWN` 상태로 멈췄었다. 자세한 경위와 확인 방법은 [docs/deployment.md §1](./docs/deployment.md#1-배포-플랫폼-vercel).
- 배포 확인: `curl -s https://api.github.com/repos/gud1107/BoardGame/commits/<sha>/status`에서 `Vercel – board-game` 컨텍스트가 `success`인지 본다(비인증 60회/시간이라 1분 간격). 운영 URL https://board-game-tau-navy.vercel.app

### 작업 규칙
- 여러 Claude Code 세션이 이 저장소를 **동시에** 쓴다. 시작할 때 `git status`·`git worktree list`부터 본다. 낯선 미커밋 변경은 지우지 말고 사용자에게 묻는다.
- 커밋은 **내 파일만**: `git commit -- <경로>`. 새 파일은 먼저 `git add`(pathspec 커밋은 추적 안 된 파일을 빠뜨린다). 공용 파일(patchNotes·HANDOFF·registry)은 `git diff -- <파일>`로 남의 hunk가 섞였는지 확인한다.
- 작업이 끝나면 커밋·푸시까지 따로 묻지 않고 진행한다(사용자 지시, 2026-10). 다른 세션의 커밋·푸시·배포가 진행 중일 때만 기다린다.
- 커밋은 기능 단위로 잘게(conventional commits: `feat(game):`, `fix(game):`, `docs:`).
- 작업 지시와 룰북 원문이 다르면 룰북(`boardGameRule/`)을 따르고, 그 판단을 코드·문서에 남긴다.
- React Hooks 엄격 lint: early-return 뒤 훅 호출 금지, 렌더 중 ref 쓰기 금지, effect 안 동기 setState 금지(`sessionStorage` 복원 등은 lazy `useState` 초기화로).
- `npx prettier --write` 금지(설정이 없어 파일 전체가 80열로 다시 써진다). `next dev`/Turbopack은 이 PC에서 OOM이 날 수 있으니 `tsc`·`eslint`·`vitest`로 먼저 검증한다.
- 새 의존성이 필요해 보이면 먼저 사용자에게 확인한다.
- 요청 브리프에 적힌 파일 구조가 실제와 다른 경우가 잦다. 언급된 파일·컴포넌트가 실제로 있는지 먼저 확인한다.

## 2. 현재 상태

**보드게임 허브**: 여러 보드게임을 한 곳에서 하고, 결과에 연동된 내기(베팅) 정산까지 관리하는 Next.js 웹앱. IndexedDB가 1차 저장소(오프라인 동작)이고, Supabase Realtime은 온라인 대전 통신용 선택 레이어다.

<!-- handoff:stats -->
| 항목 | 값 |
|---|---|
| `GAME_REGISTRY` 게임 | 101종 (준비중 0) |
| Vitest 테스트 파일 (`src/**/*.test.ts`) | 248개 |
| 최신 패치노트 | v1.259.0 |
| 세션 기록 (`docs/sessions/`) | 90개 |
| 주요 버전 | Next.js 16.2.12 · React 19.2.4 · TypeScript 5 · three 0.185.0 · supabase-js 2.111.0 |
<!-- /handoff:stats -->

### 핵심 구조
- **온라인 대전 = 공유 락스텝**: 방장이 시드를 브로드캐스트하면 모든 클라이언트가 같은 초기 상태를 계산하고, 이후 `EngineAction`을 같은 순수 리듀서로 재생한다([docs/architecture.md §2](./docs/architecture.md), [docs/cloud-sync.md](./docs/cloud-sync.md)). 숨김 정보가 중요한 일부 게임은 서버 판정 `src/lib/secureMatch/`(게임별 `secure.ts`)를 쓴다.
- **재접속·봇 대체**: 이탈 투표로 봇이 대신하고, 사람이 다시 들어오면 봇이 빈자리로 옮긴다. 차례제 게임은 끊김 8초 유예(`shared/room/disconnectGrace.ts`), 실시간 게임은 `LEAVE_GRACE_MS` 10초. **새 게임은 가장 최근 게임의 방 코드에서 복사할 것**(옛 게임에서 복사하면 유예·좌석 경합 수정이 빠진다).
- **파생 상태 금지**: 순위·승자 등은 항상 `computeRankings(state)`류 함수로 매번 계산한다([docs/architecture.md §1.4](./docs/architecture.md)).
- **"엔진 테스트 통과 ≠ UI 정상"**: `<Game>Board.tsx`는 자동 테스트 밖이다. 화면 변경은 Playwright 캡처(또는 rolldown 임시 하네스)로 확인한다.

### 관련 문서
| 문서 | 언제 볼 것 |
|---|---|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 신규 게임 추가 시 지켜야 할 표준 계약(모듈 레이아웃, 등록 절차, 봇 계약) |
| [docs/README.md](./docs/README.md) | `docs/` 전체 색인 + 개발 명령어 |
| [docs/sessions/README.md](./docs/sessions/README.md) | 2026-11-01 이후 세션 기록 전체(자동 생성 색인) |
| [docs/history.md](./docs/history.md) | 2026-10 이전 연대기 + 대량 이관 아카이브(동결, 더 추가하지 않음) |
| [docs/architecture.md](./docs/architecture.md) | "왜 이렇게 설계했나" — 설계 원칙·트레이드오프 |
| [docs/troubleshooting.md](./docs/troubleshooting.md) | 실제 버그 사례(증상/원인/해결/교훈) |
| [docs/deployment.md](./docs/deployment.md) | 배포 절차, 환경변수, 검증 |

## 3. 최근 세션 (자동 생성 — 최근 7일, 최소 8개)

<!-- handoff:recent -->
- 2026-12-07 [🎲 주사위 도시계획 (새 게임)](./docs/sessions/2026-12/2026-12-07-dice-city.md)
- 2026-12-05 [🎭 인생 상황극 앞뒤가 이어지는 대본 + 몸에 맞는 한복](./docs/sessions/2026-12/2026-12-05-life-skit-2.md)
- 2026-12-05 [🎭 인생 상황극 배역 캐릭터 + 또렷한 목소리](./docs/sessions/2026-12/2026-12-05-life-skit.md)
- 2026-12-04 [🗂️ HANDOFF 세션 파일 분리 + 루트 문서 정리 + 룰북 폴더 이름 바로잡기](./docs/sessions/2026-12/2026-12-04-handoff-restructure.md)
- 2026-12-03 [📶 잠깐 끊김 → AI 대체 투표 8초 유예 + 부정행위 좌석 겹침](./docs/sessions/2026-12/2026-12-03-disconnect-grace.md)
- 2026-12-03 [🎭 인생 상황극 신분 옷차림·화장 + 선택지 연기 + 목소리 + 실사 배경](./docs/sessions/2026-12/2026-12-03-life-skit.md)
- 2026-12-03 [🧊 제1교시 부정행위 3D 교실 + 교복 VRM + 행동 연출](./docs/sessions/2026-12/2026-12-03-cheat-exam.md)
- 2026-12-03 [🔤 한끗 차이 무대 배치 + 귓속말·넘기기 삭제](./docs/sessions/2026-12/2026-12-03-one-letter-off.md)
- 2026-12-03 [🧊 한끗 차이 3D 퀴즈쇼 무대](./docs/sessions/2026-12/2026-12-03-one-letter-off-2.md)
- 2026-12-03 [✌️ 한끗 차이 두 글자 모드 + 3D 무대 프리뷰](./docs/sessions/2026-12/2026-12-03-one-letter-off-3.md)
- 2026-12-03 [🎨 그 색 그대로 손으로 섞는 팔레트 + 되돌리기/삭제 + 큰 타이머](./docs/sessions/2026-12/2026-12-03-color-recall.md)
- 2026-12-03 [🎙️ 큐플레이 "문제 푸는 중" · "선택!" 연출](./docs/sessions/2026-12/2026-12-03-qplay.md)
- 2026-12-03 [🚪 이상한 복도 손가락 체크 연출 + 전 동작 효과음](./docs/sessions/2026-12/2026-12-03-strange-corridor.md)
- 2026-12-03 [🚪 이상한 복도 실제 건물 맵 4종 + 변신 숨바꼭질식 움직임](./docs/sessions/2026-12/2026-12-03-morph-hide_strange-corridor.md)
- 2026-12-01 [🔤 한끗 차이 (새 게임)](./docs/sessions/2026-12/2026-12-01-one-letter-off.md)
- 2026-11-29 [⚾ 야구 수싸움 (새 게임)](./docs/sessions/2026-11/2026-11-29-diamond-duel.md)
- 2026-11-29 [💣 시한폭탄 사격장 (새 게임)](./docs/sessions/2026-11/2026-11-29-bomb-range.md)
- 2026-11-29 [🔫 트릭샷 쇼 (새 게임)](./docs/sessions/2026-11/2026-11-29-trick-shot.md)
- 2026-11-29 [⚓ 닻 내리기 (새 게임)](./docs/sessions/2026-11/2026-11-29-anchor-drop.md)
- 2026-11-29 [🎨 그 색 그대로 (새 게임)](./docs/sessions/2026-11/2026-11-29-color-recall.md)
- 2026-11-29 [📝 제1교시 부정행위 (새 게임)](./docs/sessions/2026-11/2026-11-29-cheat-exam.md)
- 2026-11-29 [✨ 보드게임허브 새 단장 — 오늘의 추천 배너](./docs/sessions/2026-11/2026-11-29-lobby-hero-banner.md)
- 2026-11-29 [👉 추천 배너 옆으로 넘기기 + 플레이 영상](./docs/sessions/2026-11/2026-11-29-lobby-hero-swipe.md)
<!-- /handoff:recent -->

## 4. Next Action Items (우선순위 순)

여러 게임에 걸친 **시스템 수준** 항목만 적는다. 게임 하나의 "실기기 미확인" 같은 항목은 그 게임의 세션 기록 "남은 것"에 있다.

1. **(높음)** 숨김 정보: 서버 판정(secureMatch)은 운영에서 켜져 있고 라이어·닻 내리기·CCTV 알리바이·제1교시 부정행위·야구 수싸움·안개 저택·등불 지기·한끗 차이가 쓴다. 마피아·아발론·쿠·러브레터·뱅·페루도·코요테 등 기존 게임은 아직 시드를 브로드캐스트해서 개발자 도구로 손패·직업이 보인다. 다음 이전 대상은 마피아.
2. **(높음, 오래 이월)** `<Game>Board.tsx`/`<Game>Game.tsx` 테스트 인프라가 없다(jsdom 미설치). 세션마다 임시 Playwright/rolldown 하네스를 만들었다 지우는 중이라, 재사용 가능한 스크린샷 회귀 하네스로 굳힐 가치가 있다.
3. **(중간, 오래 이월)** `boardGameRule/` 폴더·파일명이 한글/영문 혼재. kebab-case(registry id) 통일은 동시 편집 충돌로 여러 번 보류됐다. 다른 세션과 겹치지 않는 시점에 한 번에 할 것.
4. **(중간)** 동시 세션 충돌(공유 git 인덱스·워킹 트리). 세션별 `git worktree` 분리가 부분적으로만 실천되고 있다.
5. **(낮음)** 원작 상표 게임 제목·일부 카드 아트(포세일·러브레터·소환사의 협곡)는 그대로다. 2026-12-04 사용자 결정: 지금은 표시 이름을 바꾸지 않음. 유료화·홍보 전에 다시 검토(로컬 전용 `저작권, 상표권.md`).
6. **(낮음)** [docs/history.md](./docs/history.md)는 2.2MB로 동결됐고 목차가 없다. 필요하면 월별 파일로 쪼개거나 목차를 생성할 것.
7. **(낮음)** history.md 아카이브에서 troubleshooting.md 형식(증상/원인/해결/교훈)에 맞는 굵직한 사례를 추려 옮기는 큐레이션이 남아 있다.

## 5. Resume Prompt

다음 세션 `/clear` 직후 그대로 붙여넣을 것:

> `HANDOFF.md`를 읽고 현재 상태를 파악한 뒤 "4. Next Action Items"의 최우선 항목부터 진행해줘. 작업 전에 `git status`와 `git worktree list`로 다른 세션의 흔적을 먼저 확인하고, 배포는 `git push origin main`까지만 해(별도 `vercel deploy` 금지). 끝나면 `docs/sessions/`에 세션 기록 파일을 만들고 `node scripts/handoff.mjs`를 실행해.
