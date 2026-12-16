# 🔒 보안 점검과 강화 — 2026-12-17 (패치 v1.296.1)

요청: "보안이슈 있는 거 전부 점검" → "전부 다 고쳐주세요, 필요 없을 것 같은 건 제외" → "운영배포까지, 기능에 제한이 없게 확인".

**⚠️ 사용자 몫**: 배포가 끝난 뒤 [supabase/security_hardening.sql](../../../supabase/security_hardening.sql)을 SQL Editor에서 실행한다(재실행 가능, 마지막 표가 모두 ok면 끝). 이후 다른 SQL 파일을 다시 실행했다면 이 파일도 다시 실행한다. SQL 실행 전에도 사이트는 예전 방식으로 동작한다(RPC가 없으면 PGRST202 → 기존 경로).

- **방 코드** [roomCode.ts](../../../src/games/shared/room/roomCode.ts): 게임마다 복사돼 있던 생성·검사·입력 정리를 공용으로 모으고 6자리(crypto)로 바꿈. 새 게임도 이 파일을 쓴다.
- **공개방 목록** [activeRooms](../../../src/lib/activeRooms/): 비공개방은 테이블에도 로비 채널에도 올리지 않는다. 목록 쓰기는 `upsert_active_room`/`delete_active_room` RPC + 브라우저별 비밀 키.
- **채팅** [incoming.ts](../../../src/lib/chat/incoming.ts): 받은 메시지는 `acceptChatMessage`로 검사한다(시스템 메시지는 받지 않고 각 기기에서만 만든다). 기록은 `chat_recent` RPC.
- **버그 제보**: 연락처는 관리자 응답에만 포함(`withoutPhone`, 그 외에는 `hasPhone`). 본문·첨부를 서버에서 검사.
- **요청 제한** [rateLimit.ts](../../../src/lib/security/rateLimit.ts): 게스트 비밀번호 IP당 10회/15분, 제보 5건/10분, 서버 판정 대전 생성 40회/10분(넘으면 락스텝으로 자동 진행). 게임 중 행동에는 제한 없음.
- **서버 판정 봇 대체** [core.ts](../../../src/lib/secureMatch/core.ts) `requestBots`/`settleTakeovers`: 남의 자리는 지금 있는 다른 사람 과반이 동의해야 봇이 되고, 되찾기는 본인만. 45초 넘게 소식이 없는 사람은 투표 인원에서 빠진다.
- **그 밖**: Next.js 16.5.2 + 패키지 갱신(npm audit 0건), 보안 헤더(next.config.ts), 로그인 후 이동 주소 검사(`safeNext`), 관리자 이메일은 인증된 계정만, 통계 기록은 서버 키로만, /visitors는 관리자 로그인 전용, 쓰지 않던 클라우드 기기 식별·내기 백업 제거.

**제외(의도)**: 락스텝 게임의 서버 판정 전환, 랭킹 전적의 서버 검증, 꺼져 있는 게스트 이용 제한 테이블.

**확인**: `security.test.ts` 추가, SQL은 embedded-postgres에서 anon/authenticated/service_role 역할로 실행해 확인, 로컬 운영 빌드에서 132개 화면 로드 + 3개 게임 2인 온라인 입장·시작.
