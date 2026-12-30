# 🎨 물감 총싸움 (새 게임) — 2026-12-31 (패치 v1.339.0)

요청: "🎨 물감 총싸움 (2~8인 팀전) 만들어주세요". 바닥을 더 넓게 칠한 팀이 이기는 2~8인 실시간 3D 팀 대결. 규칙 원전: [boardGameRule/물감총싸움/물감총싸움.md](../../../boardGameRule/물감총싸움/물감총싸움.md). 코드 [src/games/paintFight/](../../../src/games/paintFight/), id `paint-fight`.

- **바닥** [arena.ts](../../../src/games/paintFight/arena.ts) · [net.ts](../../../src/games/paintFight/net.ts): 0.5m 칸. 바닥 전체를 매 스냅샷에 넣는다(약 1.1KB). 부분만 보내면 한 번 놓쳤을 때 어긋난 채로 남는다.
- **내 몸과 내 물감** [local.ts](../../../src/games/paintFight/local.ts): 내 기기가 바로 움직이고, 손님은 내 얼룩도 0.65초 동안 미리 보여 준다. 명중과 점수는 방장이 정한다.
- **3D 바닥** [three/PaintFloor.tsx](../../../src/games/paintFight/three/PaintFloor.tsx): 칸 데이터를 텍스처로 올리고 셰이더에서 가장자리를 흔들어 물감처럼 보이게 한다. 팀 무늬도 여기서 그린다.
- **결과** [PaintBoard.tsx](../../../src/games/paintFight/PaintBoard.tsx) `RoundResult`: 마지막 20초는 점수를 가리고, 끝나면 카메라가 위로 올라가 막대가 차오른다.
- 만들다 고친 것: 결과 카메라가 마당 밖을 보던 것, 먹구름 게이지(0~100)를 화면이 720과 비교해 사람은 먹구름을 못 쓰던 것, 고화질에서 물감이 허옇게 뜨던 조명, 카메라를 가리던 먹구름, 음악에 묻히던 롤러 · 물총 소리.

**⚠️ 다른 실시간 게임에 남은 문제 (이번에 안 고침)**
- 방 껍데기의 "끝" 효과가 `[snap, …]`에 묶여 있어서, 결과 화면에서도 계속 오는 스냅샷이 2.5초 타이머를 매번 지운다. 그래서 `onComplete`가 안 불려 전적이 남지 않는다.
- 비탈길 썰매(혼자 도전)를 실제로 끝까지 돌려 0번 불리는 것을 확인했다. 같은 모양의 코드가 24개 게임에 더 있다(snowballFort, ballStorm, bumperArena 등). 하나씩 돌려 보지는 않았다.
- 고치는 법은 [PaintFightGame.tsx](../../../src/games/paintFight/PaintFightGame.tsx)의 `overSeed` 효과: 타이머를 스냅샷이 아니라 경기 씨앗에 묶는다.
