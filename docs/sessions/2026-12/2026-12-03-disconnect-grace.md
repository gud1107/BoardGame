# 📶 잠깐 끊김 → AI 대체 투표 8초 유예 + 부정행위 좌석 겹침 — 2026-12-03 (패치 v1.243.0)

요청: "효율만 중시하느라 못 한 작업" 점검 후 "실제 버그는 수정" + "접속이 잠깐 끊겨도 바로 AI 대체 투표가 뜸 개선".
- **유예** [shared/room/disconnectGrace.ts](../../../src/games/shared/room/disconnectGrace.ts) `afterDisconnectGrace(channel, leftNow, cb)`: presence `leave` 후 `DISCONNECT_VOTE_GRACE_MS`(8초) 기다렸다가, 그 사이 같은 deviceId·seat·role로 presence에 돌아온 사람은 빼고 남은 사람만 기존 `vote-start` 로직으로 넘긴다. 채널이 닫혔으면(state≠joined) 아무것도 안 함. 차례제 77개 `*Game.tsx`의 `channel.on("presence", {event:"leave"})` 핸들러를 코드모드로 감쌌다(안쪽 로직은 그대로). 실시간 게임 17종은 원래 `LEAVE_GRACE_MS` 10초 유예가 있어 제외.
- **부정행위 좌석**: [CheatExamGame.tsx](../../../src/games/cheatExam/CheatExamGame.tsx)가 11-29 `6f5ffc6f` 이후에 만들어져 머릿수 자동 시작·봇 버리기 옛 코드였음 → `distinctSeatsFilled`·`reseatBots`로 교체(쿠·CCTV와 동일).
- **확인**: tsc 0, 변경 파일 eslint 0, vitest src/games/shared 116 통과(새 disconnectGrace.test 7개 포함). **실제 두 기기로 와이파이 끊었다 붙이는 확인은 안 함.**
- **남은 것**: 새 게임을 옛 방 코드에서 복사하면 유예가 빠질 수 있음 — 복사 원본에 이미 들어가 있으니 최신 게임에서 복사할 것. 8초 넘게 끊기면 예전처럼 투표가 열린다.
