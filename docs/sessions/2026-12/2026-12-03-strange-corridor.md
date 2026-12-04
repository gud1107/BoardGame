# 🚪 이상한 복도 손가락 체크 연출 + 전 동작 효과음 — 2026-12-03 (패치 v1.229.0)

요청: "이상현상을 마우스로 클릭하면 손으로 체크하는 방식으로 찾을 수 있게 연출" + "모든 액션, 이펙트마다 효과음". 원전 [boardGameRule/이상한복도/이상한복도.md](../../../boardGameRule/이상한복도/이상한복도.md) §7·§10.
- **손 체크**: 새 `HandCheck.tsx`(DOM 오버레이, CSS 키프레임 1.4초) — 보드가 무대 div의 `onPointerDownCapture`로 마지막 누른 좌표를 기억했다가 `pick` 때 그 자리에 👆 탭 + 물결 + 마커 ✔ 그리기(마우스 고정 중엔 화면 가운데). 3D는 고른 소품 위 `CheckBadge` 스프라이트(팝 + 둥실), 2D는 오른쪽 위 ✔ 원형 배지. 고를 수 있을 때 커서는 SVG 👆(`HAND_CURSOR`, 안 되면 pointer).
- **효과음**(`strangeCorridorSound.ts`): select(톡+슥슥+딩), calm(이상 없음), step(arg 1=달리기), jump/land, turn, bump, moveTo, zoom(arg 1=축소), cam, lock/unlock, page. `rigFrame`이 `w.sfx` 큐에 넣고 `CameraRig`의 `playQueued`가 재생(발소리 = `floor(phase/π)` 바뀔 때, 부딪힘 = 막히기 시작한 프레임 한 번). `flickerFrame`이 꺼짐 여부를 돌려줘 `Lights`가 꺼지는 순간 flicker(0.7초 제한).
- **확인**: tsc·eslint 0, vitest 복도 10. HandCheck만 rolldown 번들로 렌더해 0.33초(손 톡)·0.83초(✔) 캡처 확인. 3D 배지·소리는 화면/귀로 확인 못 함.
- **남은 것**: 운영 게임 화면에서 3D ✔ 배지 크기·위치(천장 등은 회전돼 배지가 옆으로 붙을 수 있음), 발소리 크기가 BGM 대비 적당한지 사람 귀 확인.
