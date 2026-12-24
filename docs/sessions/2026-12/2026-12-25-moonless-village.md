# 🌑 그믐 마을 (새 게임) — 2026-12-25 (패치 v1.313.0)

요청: "진행자가 있는 정체 추리 (시계탑에 흐른 피. 국내 후기에 자주 나옴) — 룰북과 a-z까지 하나도 빠짐없이 상세히 설계해서 개발, 끝나면 배경음·효과음·타격감 모든 액션의 소리, 운영 배포까지". 참고작의 이름·역할 이름·그림은 쓰지 않고, 진행자가 있는 정체 추리 장르를 오리지널 테마(그믐밤 마을, 한국 민담 역할 23종 — 🏮등불지기·🔮무당·🐦까치·🗿장승지기 … 악령 🌑어둑시니·👤그슨대, 앞잡이 🧪독초꾼·🦊둔갑여우·🕵️밀정·📣선동꾼)로 새로 짰다. 규칙 원전: [boardGameRule/그믐마을/그믐마을.md](../../../boardGameRule/그믐마을/그믐마을.md) (§10 셀프플레이 표). 코드 [src/games/moonlessVillage/](../../../src/games/moonlessVillage/), id `moonless-village`.

- **역할** [roles.ts](../../../src/games/moonlessVillage/roles.ts): 마을 13 · 골칫거리 4(몽유병자는 자기를 마을 역할로 믿음) · 앞잡이 4 · 악령 2. 인원별 구성표 `COMPOSITION`(5~12인)은 셀프플레이로 조정.
- **엔진** [engine.ts](../../../src/games/moonlessVillage/engine.ts): 순수·시드 RNG. 단계 night → (방장 진행자면 stNight) → dawn → day → nominate → defense → vote → execution → … → ended. 밤 처리 순서 중독 → 머슴 주인 → 포졸 보호 → 밀정 → 악령 처치(보호·장승지기 생존) → 정보 초안. 자동 진행자는 중독/몽유병자에게 85% 거짓, 정상이라도 오독 가능 정보는 50% 흐림. 투표는 살아있는 수의 절반(올림) 이상 + 직전 최다보다 많아야 단두대, 같으면 비움. 죽은 사람은 대화·유령표 1장. 둔갑여우 계승(악령 사망 시 5명 이상), 2명 남으면 악 승, 촌장은 3명 남고 처형 없으면 선 승. `step`은 타이머 키, `rev`는 모든 행동마다.
- **추리·봇** [deduce.ts](../../../src/games/moonlessVillage/deduce.ts) · [bot.ts](../../../src/games/moonlessVillage/bot.ts): (악령, 앞잡이 집합) 세계 전체를 가능도 가중으로 열거. 악 봇은 진짜 악 팀을 뺀 "마을이 가장 믿을 만한 세계"(`bestWorld`) 안에서 서로 맞춰 거짓말. 레벨별 오류율·노이즈·날카로움.
- **서버 판정** [secure.ts](../../../src/games/moonlessVillage/secure.ts): 남의 역할·중독·밤 선택·진행자 초안·남의 귓속말·진행 중 투표는 기기에 오지 않음. 방장 진행자 좌석만 그리모어 전체.
- **방 셸** [MoonlessVillageGame.tsx](../../../src/games/moonlessVillage/MoonlessVillageGame.tsx): 봉인 해제단 셸 복제. 옵션 참가 인원·진행자(자동/방장)·속도·악령·사망 공개. 방장 진행자는 역할 없이 📜 표시, 순위 제외.
- **화면** [MoonlessVillageBoard.tsx](../../../src/games/moonlessVillage/MoonlessVillageBoard.tsx): 원형 마을([VillageCircle.tsx](../../../src/games/moonlessVillage/VillageCircle.tsx)), 역할 카드, 코치 안내, 단계별 행동 패널, 증언 작성기([ClaimBuilder.tsx](../../../src/games/moonlessVillage/ClaimBuilder.tsx)), 진행자 그리모어([StorytellerPanel.tsx](../../../src/games/moonlessVillage/StorytellerPanel.tsx)), 대화/귓속말/진행자 피드, 수첩·증언판·지명 기록, 📜 역할표·📖 룰북 모달, 최종 그리모어 공개.
- **소리·타격감** [moonlessVillageSound.ts](../../../src/games/moonlessVillage/moonlessVillageSound.ts): 66BPM 가야금·대금 BGM, 처형 임박/막판 긴장 레이어(타이코·현·합창). 효과음 34종 — 밤/새벽, 죽음, 처형, 처형 없음, 지명, 변론, 투표 열림/찬반, 단두대/동률/부결, 증언, 대화, 귓속말, 화살 명중/역화/불발, 북/침묵, 까치, 밤 행동, 수첩, 진행자 공지, 내 차례, 틱, 시간 초과, 선/악 승리. 죽음·처형·화살에 흔들림·번쩍임·붉은 비네트·진동.
- **연결**: registry(party, mind+party, 5~12인, 🌑), playableGames, viewModes 2d, page.tsx 폭 목록(5xl), gameDifficulty 4, posterTaglines, roomRulebookSummaries, secureMatch games, 업적 7 · 상세 4줄 · 요약/랭킹(`mv-wins`/`mv-sharp`), suite 개수 테스트, 패치 노트 v1.313.0 + 날짜 요약.

**밸런스** (Lv.6 미러 셀프플레이 60판씩, 표는 룰북 §10): 처음 선 승률 7인 85%·8인 80% → 악 봇 공유 거짓 세계 + `bestWorld` 거짓말 + 구성표 조정 후 선 승률 5인 45%, 6인 60%, 7인 63%, 8인 53%, 9인 47%, 10인 60%, 11인 53%, 12인 60%.

**확인**
- `MoonlessVillage.test.ts` 31개(인원별 구성·몽유병자·방장 진행자 좌석·보기 숨김·귓속말/투표 비공개·수첩 판정 숨김·첫날 밤 정보·포졸/장승지기/중독·그슨대 2명 처치·투표 문턱/동률/부결·유령표·머슴·지명 제한·화살/북/까치·처형 승리·여우 계승·2명 악 승·촌장 승·진행자 단계·서버 액션 파싱·봇 5~12인 완주(자동/방장 진행자)·추리·소리 큐) 통과.
- 전체 vitest 5,922개 통과(부하 중 타임아웃 2개 — colorRecall·pyramidStack 시뮬 — 단독 재실행 통과), tsc 0 오류, eslint 통과, `next build` 통과.

**남은 것**
- 사람끼리 실제 온라인 판(특히 방장 진행자 흐름), 360px 실기 확인, 소리 귀로 확인, 로비 포스터·호버 영상.
- 봇의 거짓말이 사람 상대로도 통하는지, 9인(47%)·5인(45%) 쪽 악 우세 여부는 실제 판 데이터로 다시 볼 것.
