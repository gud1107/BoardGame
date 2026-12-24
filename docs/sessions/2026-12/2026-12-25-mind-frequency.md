# 📻 마음 주파수 (새 게임) — 2026-12-25 (패치 v1.309.0)

요청: "요새 핫한 게임 추천" → 스펙트럼 맞히기 장르 추천 → "룰북과 A~Z까지 상세히 설계해서 개발, 배경음·효과음·모든 동작 소리, 운영 배포까지". 스펙트럼 위 숨은 지점을 단서 하나로 맞히는 장르를 오리지널 테마(늦은 밤 라디오)·규칙으로 만듦. 규칙 원전: [boardGameRule/마음주파수/마음주파수.md](../../../boardGameRule/마음주파수/마음주파수.md) (§1 참고작과 다른 점, §10 엣지 케이스, §13 셀프플레이 표). 코드 [src/games/mindFrequency/](../../../src/games/mindFrequency/), id `mind-frequency`.

- **규칙 요약**: 라운드마다 🎙 DJ만 비밀 주파수(3~97)와 채널 카드 2장을 보고, 1장을 골라 12자 이내 사연(숫자·양 끝 말·위치 말·욕설 금지)을 보냄. 청취자는 각자 몰래 바늘(0~100)을 확정, 🎯 확신 칩(바퀴 수만큼)으로 ×2·0점이면 −1. 거리 0~3/8/14/20칸 = 4/3/2/1점. DJ = 확정한 청취자 기본 점수 평균(반올림) + 모두 2점 이상이면 📶 +1. 총 라운드 = 인원 × 바퀴(1·2·3). 동점: 완벽 수신 → DJ 점수 → 바늘 오차 합.
- **채널·사전** [spectrums.ts](../../../src/games/mindFrequency/spectrums.ts): 채널 44장, 장마다 단어 8~17개를 다이얼 위치와 함께. 사연 규칙 `clueProblem`도 여기(양 끝 말은 2글자 이하면 전체, 3글자 이상이면 앞 두 글자). 테스트가 모든 사전 단어가 그 카드에서 합법인지 검사 — 봇·자동 송출 사연은 항상 합법.
- **엔진** [engine.ts](../../../src/games/mindFrequency/engine.ts): 순수·시드 RNG. 단계 clue → tune → reveal(7초) → 다음 라운드/ended. TIMEOUT: clue면 자동 송출(가장 가까운 사전 단어, DJ 0점, 대기 +1), tune이면 미확정자 0점·대기 +1, reveal이면 넘김. `freqView`는 DJ가 아닌 사람에게서 비밀 주파수·카드 2장·덱을, 공개 전엔 남의 바늘을 가림.
- **봇** [bot.ts](../../../src/games/mindFrequency/bot.ts): DJ는 사전 단어를 거리 + 굼벨 노이즈로 고름(Lv.5+ 두 카드 비교). 청취자는 사전으로 읽고(정확 / 글자 겹침 +9σ / 모름 = 가운데 +24σ) 레벨별 가우스 오차. 확신 칩은 아는 사연일 때, 남은 청취 라운드 = 칩 수면 무조건.
- **서버 판정** [secure.ts](../../../src/games/mindFrequency/secure.ts): CLUE·TUNE만 받음(사연 길이 상한, 정수 위치, boost는 true만).
- **방 셸** [MindFrequencyGame.tsx](../../../src/games/mindFrequency/MindFrequencyGame.tsx): 봉인 해제단 셸 복제(서버 판정·락스텝 대체·봇 대체 투표·채팅·재접속). 옵션: 바퀴 수, DJ 시간 45/60/90초, 튜닝 시간 20/30/45초. 기본 인원 5.
- **화면** [MindFrequencyBoard.tsx](../../../src/games/mindFrequency/MindFrequencyBoard.tsx): 옛 라디오 다이얼(88.0~108.0 MHz 눈금, 점수 숫자가 적힌 수신 띠, 자리 번호가 적힌 바늘), 끌기·탭·슬라이더·◀▶ 미세 조정, ON AIR 띠, DJ 패널(카드 2장 라디오 버튼, 사연 입력 + 규칙 위반 즉시 표시 + 봇이 아는 단어인지 표시 + 💡 근처 단어 힌트), 확신 칩 토글, 공개 연출(잡음 스윕 → 띠 펼침 → 먼 바늘부터 하나씩 떨어지며 점수 팝 → 결과 배너), 30초 규칙 카드, MY TURN("🎙 DJ 차례!" / "🎧 주파수를 맞춰요!"), 방송 기록, 최종 순위.
- **소리** [mindFrequencySound.ts](../../../src/games/mindFrequency/mindFrequencySound.ts) "Late Night Radio": 84BPM 로파이(일렉트릭 피아노 7화음·비브라폰·업라이트 베이스·브러시·바이닐 지글), 마지막 2라운드엔 현악·팀파니. 효과음: 클릭·카드 넘김·입력 틱·ON AIR·다이얼 튜닝 잡음(바늘 위치 따라 음높이)·미세 조정·확정 철컥·확신 장전·남 확정 똑딱·내 차례·5초 틱·시간 초과·공개 스윕·바늘 결과(4~0점 각각)·확신 적중/실패·전원 수신 팡파르·다음 라운드·우승·종료.
- **연결**: registry(party, party+mind, 2~8인, 📻), playableGames, viewModes 2d, page.tsx 폭 목록, gameDifficulty 1, posterTaglines, roomRulebookSummaries, secureMatch games, 업적 7 · 상세 3줄 · 요약/랭킹(`mf-perfects`/`mf-best`), 사운드 스위트 수 115, 패치 노트 v1.309.0 + 날짜 요약.

**밸런스**(룰북 §13): 처음 청취 오차로는 Lv.10이 완벽 수신 64%·전원 수신 99%라 σ를 키움(Lv.10 4.5칸) → Lv.5 완벽 수신 22%, Lv.10 49%. 한 자리만 Lv.10이면 1등 61%, Lv.1이면 7%(나머지 Lv.5). 순번별 1등 몫은 1500판에서 공정값 ±2%p. 2인전 1등 동점 21% → 세 번째 동점 규칙(바늘 오차 합) 추가 후 3%.

**확인**
- `MindFrequency.test.ts` 21개 + `balance.sim.test.ts` 2개 통과. constants·registry·viewModes·stats·secureMatch·사운드 묶음 포함 461개 통과(사운드 수 검사는 다른 세션의 미커밋 게임 2개가 디스크에 있어 117로 셌음 — 격리 작업 트리에서 115 확인).
- tsc 오류 없음, eslint 통과.
- 서버 렌더(renderToStaticMarkup)로 DJ·청취자·튜닝·공개·종료 화면이 오류 없이 그려지는지 확인(임시 테스트, 지움).

**남은 것**
- 사람끼리 실제 온라인 판(사연 난이도 체감, 봇이 모르는 사연 빈도), 360px 실기 확인, 소리 귀로 확인, 로비 포스터·호버 영상, 사전 위치를 실제 플레이 바늘 평균으로 보정.
