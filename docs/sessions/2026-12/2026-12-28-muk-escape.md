# 🥣 묵사발은 싫어! (새 게임) — 2026-12-28 (패치 v1.333.0)

요청: "참격두부같은 게임 만들어줄 수 있나요?". 도마 위의 도토리묵이 묵집 할머니의 칼질을 좌우로 피하는 실시간 게임. 규칙 원전: [boardGameRule/묵사발은싫어/묵사발은싫어.md](../../../boardGameRule/묵사발은싫어/묵사발은싫어.md). 코드 [src/games/mukEscape/](../../../src/games/mukEscape/), id `muk-escape`.

- **참고한 것**: 「斬撃豆腐」([게임](https://zangeki-tofu.kumao.app/) · [설명](https://kumao.app/zangeki-tofu/)). 틀만 가져오고 이름 · 그림 · 숫자 · 칼질 · 점수는 새로 만들었다.
- **방식 넷**: 🏁 혼자 완주 · ♾️ 끝없는 도마 · 🥣 다 함께 도망(2~6명) · 👨‍🍳 돌아가며 주방장(2~6명).
- **베이기** [geom.ts](../../../src/games/mukEscape/geom.ts) · [body.ts](../../../src/games/mukEscape/body.ts): 묵은 볼록 다각형, 칼은 선. 자르기 · 판정 · 남은 %가 같은 계산 하나에서 나온다.
- **칼질** [pattern.ts](../../../src/games/mukEscape/pattern.ts): 씨앗 하나로 모든 기기가 같은 순서를 만든다. 안 베이는 길을 먼저 잇고 칼을 놓는다.
- **온라인** [net.ts](../../../src/games/mukEscape/net.ts) · [local.ts](../../../src/games/mukEscape/local.ts): 내 묵은 내 기기가 판정하고 방장에게 알린다. 방장 승계는 공용 `hostHeir` · `hostWatch`.
- **화면** [three/world.ts](../../../src/games/mukEscape/three/world.ts): 3D 기본, [Stage2D.tsx](../../../src/games/mukEscape/Stage2D.tsx)로 바꿀 수 있다.

**확인**
- 게임 폴더 테스트 24개(셀프플레이 포함). 룰북 §11에 봇 결과.
- 실제 화면(헤드리스 크롬, PC · 휴대폰 크기)에서 혼자 · 다 함께 · 주방장 판을 돌려 오류 0, 가로 넘침 0. 끌어서 움직이기 · 그어서 칼 놓기 · 깍둑 대기 시간 정상.
- 배포된 사이트에서 두 기기 점검(`scripts/online-check`, 손님이 나가는 경우와 방장이 나가는 경우): 입장 · 시작 · 새로고침 복귀 · 이탈 알림 · 방장 승계 정상, 어긋남 0, 오류 0.
- 소리(`scripts/sound-check`): 배경음 −50dB, 효과음 중앙값 −31dB, 이상 없음.
- 함께 고친 것: 탄막 택배 개편 뒤 😇 도우미의 짧은 안내가 한 단계 밀려 있던 것(`angelShortLines.ts`).

**남은 것**
- 사람 손으로 하는 난이도 확인, 실제 휴대폰의 프레임, 귀로 듣는 소리 확인.
- 자기 묵은 자기 기기를 믿는 방식이라 고친 프로그램까지 막지는 못한다.
