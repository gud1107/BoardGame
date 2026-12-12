# 미니게임 4종 — 선 정하기 · 탈락자 놀이

어떤 게임 방에든 붙일 수 있는 공용 "결정 장치". 2026-12-13 도입(v1.280.0).

| 종류 | 규칙 | 숨김 처리 |
|---|---|---|
| ✊ 가위바위보 | 두 가지 손만 나오면 이긴 손만 남음, 한 가지·세 가지면 비김 | 커밋→공개 |
| 🎲 주사위 대결 | 2d6 합이 가장 큰 사람, 동점자끼리 재굴림 | 각자 낸 난수(nonce)를 전부 섞어서 굴림 — 진행자도 조작 불가 |
| ⚡ 반응속도 | 「지금!」 신호 후 가장 빨리 누른 사람. 신호 전 탭·100ms 미만은 부정 출발 | 각자 기기에서 잰 시간을 보고(핑 무관, 자기 신고) |
| 🔢 숫자 맞히기 | 0~100 몰래 제출. 3명+: 평균×⅔에 가장 가까운 사람 / 2명: 제출 뒤 정해지는 비밀 숫자 | 커밋→공개 |

공통: 비김이 5라운드째까지 이어지면 남은 사람 중 추첨으로 끝낸다.

## 구조

- `src/lib/minigames/engine.ts` — 순수 규칙. `deriveSession(start, commits, reveals)`가 받은 이벤트 집합을 접어서 현재 상황을 계산한다. 도착 순서와 무관하게 같은 집합이면 같은 결과(테스트로 고정).
- `src/lib/minigames/sha256.ts` — 동기 SHA-256(커밋 검증을 렌더 중에도 순수하게 다시 돌리기 위해). Node `crypto`와 일치 테스트.
- `src/lib/minigames/useMiniGameRoom.ts` — **자기 Realtime 채널(`mg-<channelKey>`)을 직접 연다**(채팅 `useRealtimeChat`과 같은 방식). 방 채널 프로토콜·`game-start` 형식은 그대로라 기존 게임에 붙여도 락스텝 흐름이 안 바뀐다. 늦게 들어온 사람은 `sync-req`로 진행 중인 판만 받아 간다(끝난 판은 안 넘김).
- `src/lib/minigames/useFirstPlayerDecision.ts` — 선 정하기: `begin(mode, seats)`로 판을 열고, 끝나면 2.8초 뒤 승자의 좌석으로 `onDecided(seat)`.
- `src/components/minigames/MiniGameArena.tsx` — 진행 화면. `variant="modal"`(선 정하기, 모두가 봐야 함) / `"dock"`(본게임을 가리지 않는 떠 있는 카드).
- `src/components/minigames/MiniGameControls.tsx` — 대기실용 `FirstPlayerModePicker`, 자유 놀이용 `MiniGameLauncher`(🏆 이번 방 승수 포함).

## 신뢰 모델(커밋→공개)

Realtime 브로드캐스트는 먼저 보낸 값이 상대에게 먼저 보이므로, 동시 선택은 `sha256(sid|round|id|value|salt)`만 먼저 보내고 **살아있는 사람 전원의 커밋이 모인 뒤에** 원문을 공개한다. 공개값이 커밋과 다르면 그 라운드 몰수패.

진행자(세션을 연 사람, `start.by`)만 `forced` 공개를 보낼 수 있다:
- 봇 값 — 사람 전원 커밋 뒤에 공개(봇 수를 보고 낼 수 없게). 반응속도 봇은 신호 + 230~449ms.
- 안 낸 사람(시간 초과: 가위바위보 15s · 주사위 12s · 숫자 25s · 반응 신호+4s) — 무작위 값으로 대신 냄. 반응속도는 "시간 초과".
- 커밋해 놓고 공개 안 하는 사람(결과를 보고 버티기) — 6초 뒤 몰수패.

남은 한계(문서화된 의도적 한계, docs/architecture.md §2와 같은 결): 진행자가 봇 값을 고를 수 있다(하지만 사람들의 값은 모른 채로), 반응속도의 신호 시각은 시드로 정해져 개발자 도구로 미리 알 수 있다, 반응 시간은 자기 신고다. 진행자가 나가면 판이 멈추고(화면에 안내) 누구나 새 판을 열 수 있다.

## 붙이는 법

**선 정하기** (스플렌더 `SplendorGame.tsx`):
1. 엔진 `startGame(playerCount, seed, firstSeat = 0)` — 시작 좌석을 받고, "마지막 라운드는 선 바로 앞 좌석까지" 같은 판정이 0번 고정이면 `firstSeat` 기준으로 바꾼다(state-sync 호환 위해 필드는 optional).
2. `useMiniGameRoom({ channelKey: \`<game>-${roomCode}\`, me })` + `useFirstPlayerDecision({ room, onDecided: sendGameStart })`.
3. 모든 시작 경로(자동 시작·지금 시작·다시하기)를 `beginGameStart()`로: `begin()`이 false면(기본 모드·채널 미연결) 바로 `sendGameStart()`.
4. `game-start` 페이로드에 `firstSeat`. 방장의 모드는 방장 presence에 실어 게스트에게도 보인다.
5. 대기실·결과 화면에 `<MiniGameArena room={miniRoom} />`, 게임이 시작되면 결과 창 dismiss.

**탈락자 놀이** (마피아 `MafiaGame.tsx`): 죽은 사람만 `mafia-<room>-ghosts` 채널에 붙는다 — 살아있는 쪽 정보(역할 등)는 이 채널로 아무것도 흐르지 않는다. 죽은 봇·대체된 좌석도 참가자로 넣으면 판을 연 사람이 봇 값을 낸다. `MiniGameLauncher` + `MiniGameArena variant="dock"`, 위치는 채팅 바와 안 겹치게 `anchorClassName`으로.

## 검증

- `src/lib/minigames/engine.test.ts` — 규칙 · 커밋 위조/몰수 · 순서 무관 · 진행자만 대리 공개 · 5라운드 추첨 · 봇 전용 판 4종×30시드 완주.
- 2026-12-13 실제 Supabase 채널에 브라우저 두 개(360px·1000px)를 붙여 4종 모두 진행 → 두 화면 승자 일치, 반응속도 부정 출발 처리, 자리 비운 게스트가 15.9초 뒤 대리 처리되는 것 확인(임시 rolldown 하네스, 삭제함).
