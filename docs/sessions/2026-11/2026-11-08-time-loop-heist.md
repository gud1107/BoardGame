# ⏳ 시간 루프 도둑단 — BGM·효과음 + 새 도둑 모델 — 2026-11-08 (패치 v1.156.2)

요청: "움직일 때마다 소리, 어울리는 배경음악, 모든 액션에 효과음, 좀 더 섬세하고 세련된 도둑 이미지".
- **사운드** `timeLoopHeistSound.ts`(공용 procedural suite): BGM "Midnight Caper" D단조 104BPM 느와르 재즈(워킹 베이스·브러시·비브라폰·시계 째깍), intensity 1(재생·결과 단계)에 피치카토 선율·현악·킥 추가. SFX 26종 — step/ghostStep(좌우 발 번갈아)·wait/waitMany·blocked·undo·pick·coin·drop·lever·emp·plateOn/Off·doorOpen/Close·bank/bankCoin·paradox·caught·submit·mateDone·rewind·loopStart·loopEnd·timeWarn·ui·victory·fail.
- **어디서 나나**: 녹화 중 내 조작은 `act()`에서 즉시(내 기기만) — 이동 = 발걸음, 막힌 칸 = blocked, 그리고 새 행동으로 다시 시뮬해 그 틱의 사건(유령 것 포함)+문/발판 변화를 `tickSfx`로. 재생은 틱마다 사건 + 누가 움직였으면 발걸음 한 번(⏭ 건너뛰기는 무음), 끝나면 victory/fail/loopEnd. 단계 전환(rewind/loopStart)·동료 제출/준비는 보드 `useSoundCues`. 녹화 제한 10초 전부터 매 초 삑. 헤더에 `SuiteSoundHud`.
- **도둑** `three/Thief3D.tsx`: 비니(방울)·도미노 가면+흰 눈빛·터틀넥 좌석색 줄무늬·장갑·벨트 버클·등 자루, 골반/어깨 피벗 걷기 동작, 보석 들면 두 팔로 머리 위, 유령 = 좌석색 발광 반투명 + 일렁임, 들키면 강조색 빨강. 기하는 모듈 공유. 2D 격자는 `ThiefToken.tsx` SVG 얼굴(나 = 노란 고리, 유령 = 점선·반투명, 💎·! 배지).
- 확인: tsc/eslint 0, 도둑단·audio 테스트 통과(`proceduralSuites` 개수는 커밋 기준 41; 작업트리엔 다른 세션의 등불 지기·미니골프 suite가 있어 로컬 숫자가 다름). rolldown+swiftshader 헤드리스 1장으로 3D 4종 상태·2D 토큰 확인, 콘솔 에러 0. **실제 소리는 귀로 확인 못 함**, prod 게임 화면 캡처는 안 함.
