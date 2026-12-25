# 👏 짝짝짝 십이지 (새 게임) — 2026-12-25 (패치 v1.314.0)

요청: "요새 핫한 게임 추천" → 아직 없는 장르 표 → "Trio 만들어 주세요, 룰북과 A~Z까지 설계해서 개발, 끝나면 배경음·효과음·모든 액션 소리, 운영 배포까지". 원작 이름·카드 디자인은 쓰지 않고, "정렬된 손패의 양 끝과 엎어 둔 카드를 뒤집어 같은 숫자 셋을 모은다"는 메커니즘만 가져와 오리지널 테마·규칙으로 만듦. 규칙 원전: [boardGameRule/짝짝짝십이지/짝짝짝십이지.md](../../../boardGameRule/짝짝짝십이지/짝짝짝십이지.md) (§11에 셀프플레이 표와 튜닝 이력). 코드 [src/games/zodiacClap/](../../../src/games/zodiacClap/), id `zodiac-clap`.

- **엔진** [engine.ts](../../../src/games/zodiacClap/engine.ts): 순수·시드 RNG. 십이지 1~12 × 3장, `DEAL`(3인 9/9 · 4인 7/8 · 5인 6/6 · 6인 5/6). 행동은 REVEAL(누군가의 low/high, 또는 마당 index) / TIMEOUT 둘뿐. 단계 `pick` → (꽝·짝짝짝이면) `show`(2.1초/1.8초, TIMEOUT으로 넘김) → 다음 차례. 짝짝짝이면 그 띠를 판에서 통째로 지움(3장뿐이라). 점수 = 짝 1점 + 🎊 올해의 띠(무작위) 2점, `target`(3/2) 도달 즉시 우승. 시간 초과: 0장이면 넘김, 뒤집던 중이면 꽝 처리 + `idleStreak`. 모든 공개를 `history`에 남김(봇 기억용).
- **보기** `clapView`: 남의 손패는 이번 차례에 뒤집힌 자리만, 마당은 뒤집힌 것만 숫자. 🧠 기억력 모드(기본)는 `history`와 지난 차례 기록의 `values/srcs`까지 지움 — 서버 판정이면 기기에 아예 안 옴. 📝 메모 모드만 남김.
- **봇** [bot.ts](../../../src/games/zodiacClap/bot.ts): 자기 손패 + 지금 앞면 + 기억한 공개만 씀. 레벨별 `MEMORY_BASE`(Lv.1 40% → Lv.10 100%)와 반감기(2.5턴 → ∞), 이벤트 id 해시로 결정적. 출처마다 값 분포(내 끝·기억 = 확정, 나머지 = 미확인 사본/미확인 카드, Lv.8+ 손패 끝 확률) → 이번 차례에 짝짝짝까지 갈 확률 최대 + Gumbel 잡음. 올해의 띠·이기는 짝 가중. 숨은 값만 다른 두 판에서 같은 수를 두는지 테스트로 확인.
- **서버 판정** [secure.ts](../../../src/games/zodiacClap/secure.ts): REVEAL만 받고 TIMEOUT은 서버 시계. 공개 연출 단계도 서버가 넘김. 봇 지연 0.7~1.5초.
- **방 셸** [ZodiacClapGame.tsx](../../../src/games/zodiacClap/ZodiacClapGame.tsx): 봉인 해제단 셸 복제(서버 판정·락스텝·봇 대체 투표·채팅·재접속). 옵션: 승리 점수 3/2, 🧠/📝 모드, 한 장 15/20/30초. 3~6인.
- **화면** [ZodiacClapBoard.tsx](../../../src/games/zodiacClap/ZodiacClapBoard.tsx): 올해의 띠 칩, 승리 직전 경고, 상대 손패(엎은 카드 + 뒤집힌 자리) 아래 🔽/🔼 큰 버튼(터치 40px), 🏮 마당, 이번 차례 트레이(✓✕ 3칸), 내 손패, 짝짝짝(👏 세 번 순차 등장 + 올해의 띠면 꽃가루)/꽝(도장 + 흔들림) 배너, 시간 초과 토스트, 30초 규칙 카드, 📝 기억 노트, 기록, 최종 순위. 카드는 숫자를 크게(색만으로 구분 안 함).
- **소리** [zodiacClapSound.ts](../../../src/games/zodiacClap/zodiacClapSound.ts) "Zodiac Festival": C 5음계 100BPM 스윙, 가야금풍 koto·대금풍 flute·doum/tek 장구·walking bass, 승리 직전엔 taiko·박수·현 추가. 효과음: 고르기, 뒤집기(띠 번호별 음높이), 둘째 장 일치 "짝!", 셋째 장 "짝짝짝!"(실제 박수 세 번 + 타이코 + 종), 올해의 띠(박수 6번 + 징 + 금관), 꽝, 카드 되돌리기(장수만큼), 짝 가져가기, 넘김, 내 차례, 마지막 5초 똑딱, 시간 초과, 시작 징, 우승, 패배.
- **연결**: registry(party, party+brain, 3~6인, 👏), playableGames, viewModes 2d, page.tsx 폭 목록, gameDifficulty 1, posterTaglines, roomRulebookSummaries, secureMatch games, 업적 7 · 상세 3줄 · 요약/랭킹(`zc-wins`/`zc-trios`), 패치 노트 v1.314.0 + 날짜 요약, 사운드 수 119.

**밸런스**: 처음엔 올해의 띠 = 즉시 우승이었는데 3점 목표에서도 판의 44~75%가 그걸로 끝나 → 2점으로 바꿔 25~33%. 순번 승률은 1,500판 재측정에서 3%p 안쪽. 레벨(4인, Lv.5 셋 상대): Lv.1 0% · 3 5% · 4 11% · 6 36% · 7 55% · 8 80% · 10 92% — 먼저 닿는 레이스라 가파르지만 단조 증가.

**확인**
- `ZodiacClap.test.ts` 24개 + `balance.sim.test.ts` 2개 통과. constants·stats·secureMatch·proceduralSuites·레지스트리 순회 테스트 포함 23파일 503개 통과.
- tsc 오류 없음, eslint 통과.
- 서버 렌더(renderToStaticMarkup)로 진행 중·첫 장·꽝 연출·넘긴 뒤·종료 화면이 오류 없이 그려지는지 확인(임시 테스트, 지움).

**남은 것**
- 사람끼리 실제 온라인 판, 소리 귀로 확인, 로비 포스터·호버 영상, 레벨 곡선 완만화(Lv.1~3이 Lv.5 상대로 거의 못 이김).
