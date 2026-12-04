# 🧊 제1교시 부정행위 3D 교실 + 교복 VRM + 행동 연출 — 2026-12-03 (패치 v1.239.0)

요청: "제1교시 부정행위 3d캐릭터로, vrm이지만 교복 입은 모습" + "실제 행동에 대한 액션연출도". 원전 [boardGameRule/제1교시부정행위/제1교시부정행위.md](../../../boardGameRule/제1교시부정행위/제1교시부정행위.md) §11.
- **새 파일** [three/CheatExamClassroom3D.tsx](../../../src/games/cheatExam/three/CheatExamClassroom3D.tsx): 3분단×2줄 책상·의자·가방, 교탁, 복도 쪽 앞/뒷문, 창문, 뒷 게시판(교시·과목·순간) + 벽시계(`beatClock`). 학생은 공용 `VrmBody`를 앉힌 자세(허벅지 −1.45, DROP 0.27), 감독관은 서서 통로(앞줄 레인·분단 사이 통로·앞문) 경로로 걸어감 + 가슴 "감독관" 명찰. 보드는 기본 3D, 🖼️ 2D 전환(`cheat-exam-view`) — 2D는 예전 `Classroom` 그대로.
- **교복** [three/uniform.ts](../../../src/games/cheatExam/three/uniform.ts) `inUniform`: 클래식/ps 몸은 `outfitFrom`/`shoesFrom` = vroid-d·vroid-shino(여, 좌석 번호로) / vroid-fumiriya(남), `outfitDye:false`. 그 밖 몸은 교복 모델로 교체. 이를 위해 `VrmPerson.modelFor`를 export.
- **행동 연출**: 순간 중 = 직전 기록(🔦 손전등 원뿔+분단 바닥 빛, 🎒 가방 열림, 🚨 지목 말풍선, 🫨 들썩, 🚻 뒷문 왕복, 😤 항의, 🟨/🟥 책상 카드) + 내 행동만(👀📝🧴🚻) + 감독관 본인 선택 미리 걷기. review 단계에선 `history` 마지막 교시의 `moves`와 `records[i]`를 순간별로 재생(최대 3초/순간).
- **확인**: tsc·eslint 0, 기존 cheat-exam vitest 25개 통과. 임시 하네스(rolldown 번들, 지운 뒤 커밋)로 5인 '순간' 장면 1100×600 캡처 → 교복 VRM 착석, 🔦 가운데 분단 빛, 📝 쪽지 팔 뻗기, 🚻·🫨 아이콘 확인. 첫 캡처에서 이름표가 뒷줄 학생 것처럼 보여 낮추고 카메라 쪽으로 당긴 뒤 1장 재확인. **휴대폰 세로 화면, review 재생·적발/검사 장면, 실제 온라인 방은 캡처 안 함.**
- **남은 것**: 감독관이 분단 이름표 위에 서면 바닥 글씨를 가림, 화장실 동선은 책상 사이 직선이라 옆 의자를 스칠 수 있음, 남학생 교복이 한 종류뿐.
