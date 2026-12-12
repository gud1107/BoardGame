# 🕵️ 암호 단어 작전 (새 게임) — 2026-12-13 (패치 v1.278.0)

요청: "새로운게임추천" → 카탈로그에 없는 장르 5개 추천(암호 단어 작전 · 장터 흥정 · 마을 일꾼 배치 · 역병 방역단 · 그림 한 장 이야기) → "암호 단어 작전 운영배포까지". 오리지널 4~10인 팀 단어 연상. 규칙 원전: [boardGameRule/암호단어작전/암호단어작전.md](../../../boardGameRule/암호단어작전/암호단어작전.md). 코드 [src/games/cipherWords/](../../../src/games/cipherWords/), id `cipher-words`.

유명한 같은 장르 게임을 그대로 옮기지 않도록 과반 투표로 열기, 🗝️ 열쇠(먼저 연 팀의 요원 1명 몫), 💣 폭탄 = 즉사 대신 상대에게 요원 2명 선물, 한국어 연상 사전으로 바꿨다.

- **단어** [words.ts](../../../src/games/cipherWords/words.ts): 주제 101개(별칭 포함) → 판 단어 335개. `relatedness`(주제 6 · 단어 힌트 주제당 2 · 모르는 힌트 글자 겹침 1), `clueKnowledge`.
- **엔진** [engine.ts](../../../src/games/cipherWords/engine.ts): 순수 리듀서. 액션 `CLUE` · `VOTE`(카드/−1 그만/null 취소) · `TIMEOUT`. 판은 주제 묶음으로 뽑음, 품는 단어 조합 제외, `clueProblem` 힌트 규칙, `clueOptions`/`bestClue`(자동 힌트), `cipherView`가 암호관 외에는 가려진 카드를 `hidden`으로.
- **봇** [bot.ts](../../../src/games/cipherWords/bot.ts): 암호관은 `safe`(다른 관련 카드보다 확실히 앞서는 우리 카드 수) 최대 힌트, 요원은 연상 점수 최상위, 레벨별 실수·과욕. 사람 팀원이 있으면 봇은 사람 표를 따라만 감(`botHasWork(s, seat, bots)`). `suggestClues` = 💡 추천.
- **방** [CipherWordsGame.tsx](../../../src/games/cipherWords/CipherWordsGame.tsx): 골목 지도 그리기 셸 치환(서버 판정 + 락스텝 대체, 봇 대체 투표, 디싱크 가드). `pickMasters` 자동/사람 우선, 다시하기 때 암호관 교대, 암호관 채팅 읽기 전용, 1명만 있어도 "지금 시작 + 봇".
- **보드** [CipherWordsBoard.tsx](../../../src/games/cipherWords/CipherWordsBoard.tsx): 남은 요원 바, 힌트 배너, 5×5 카드(색 + 아이콘, 암호관은 테두리로 정답 지도), 투표 점(좌석 번호), ✋ 그만, 힌트 입력(실시간 규칙 검사 · 봇이 아는 힌트 표시 · 💡 추천 누르면 대상 카드 강조), 팀 목록, 힌트 기록, 최종 결과.
- **소리** "Cipher Room" 108BPM D단조 스파이 라운지(비브라폰·워킹 베이스·브러시), 막판 현악·팀파니. 힌트 · 투표 · 우리/시민/상대/열쇠/폭탄 · 차례 넘김 · 승패.
- **연결**: registry(party, party+brain, 4~10인), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 2, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`cw-*`), secureMatch games, 사운드 suite 수 104, 패치 노트 v1.278.0.

**확인**
- `CipherWords.test.ts` 17개 + `balance.sim.test.ts` 2개, 등록 관련 스위트 20파일 397개 통과, `tsc --noEmit` · eslint 통과.
- 보드만 rolldown으로 묶어 6인 중반(암호관 힌트 입력 / 요원 투표 중) 360px 캡처: 가로 넘침 0, 런타임 에러 0. 판 단어 "금고"와 특수 카드 이름이 겹쳐 특수 카드를 🗝️ 열쇠로 바꿈.

**남은 것**
- 사람끼리 실제 온라인 판(특히 과반 투표 체감, 암호관 채팅 잠금), 소리 귀로 확인, 로비 포스터·호버 영상, 봇 힌트 숫자가 작음(평균 1.5), 좌석으로 팀이 정해져 팀을 고를 수 없음.
