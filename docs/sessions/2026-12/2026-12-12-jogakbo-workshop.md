# 🧵 조각보 공방 (새 게임) — 2026-12-12 (패치 v1.270.0)

요청: "새로운게임추천" → 카탈로그에 없는 메커니즘 6개 추천(패턴 타일 드래프트·일꾼 놓기·팀 단어 연상·실시간 거래·협동 위기 확산·지역 다수결) → "🧵 조각보 공방 운영배포까지". 오리지널 2~4인 패턴 드래프트 퍼즐. 규칙 원전: [boardGameRule/조각보공방/조각보공방.md](../../../boardGameRule/조각보공방/조각보공방.md). 코드 [src/games/jogakboWorkshop/](../../../src/games/jogakboWorkshop/), id `jogakbo-workshop`.

- **엔진** [engine.ts](../../../src/games/jogakboWorkshop/engine.ts): 락스텝 순수 함수. 액션 `take`(바구니/자투리 상자 → 줄/바닥) · `sew`(줄이 차면 같은 턴에 칸 선택) · `timeout`. `step`은 액션마다, `turnNo`는 턴마다. 주머니/상자 셔플은 `state.rng` 스텝. 차별점: 줄이 차면 **바로 꿰매고**(라운드 끝 일괄 아님), **줄마다 라운드당 한 번** 잠김 → 최소 5라운드, 이웃 칸 수 점수, 의뢰서 6종 중 2장, 실타래 −1.
- **봇** [bot.ts](../../../src/games/jogakboWorkshop/bot.ts): Lv.8+는 `planStep`(모든 가져오기 후보를 `takeValue`로 평가: 꿰맴 가치 + 덜 찬 줄 기대값 × 남은 공급 확률 − 바닥 한계 감점 − 실타래 비용; 칸은 `cellValue` = 점수 + 의뢰 진척 + 세로줄 유연성). 저레벨은 상위 4개/무작위 선택, 무작위 칸.
- **방** [JogakboWorkshopGame.tsx](../../../src/games/jogakboWorkshop/JogakboWorkshopGame.tsx): AlchemyWorkshopGame 셸 치환 복사(무응답 투표 = 턴 단위 2번 연속 시간 초과 그대로).
- **보드** [JogakboWorkshopBoard.tsx](../../../src/games/jogakboWorkshop/JogakboWorkshopBoard.tsx): 바구니(원형) + 자투리 상자 + 실타래 안내, 내 바느질판(계단 줄 + 5×5 조각보 + 바닥 7칸 감점 표시), 고르기→줄 고르기→확정(두 번 탭) 흐름, 넣을 칸·넘칠 칸 반투명 미리보기, 꿰맬 칸은 초록 깜빡임 + 예상 점수, 💡 추천, 의뢰서 내 진행도, 다른 공방 미니 보드, 30초 코치 카드. 천은 색 + ●▲■◆★.
- **소리** "Silk & Needle" 88BPM G 5음 음계 고토·하프·업라이트, 마지막 라운드 샤쿠하치 + 고르기/가져오기/꿰매기/보너스/실타래/바닥/내 차례 SFX.
- **연결**: registry(family, brain, 2~4인, 색각배려 태그), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 2, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`jgb-*`), 사운드 suite 수 93, 패치 노트 v1.270.0.

**확인**
- `JogakboWorkshop.test.ts` 10개(바구니 수, 가져오기·자투리·실타래, 꿰매기 대기·잠금, 가로/세로 색 규칙, 점수·보너스, 바닥 감점·라운드 전환, 의뢰서, 차례 밖·묵은 액션, 시간 초과 자동, 인원별 완주, 봇 사다리·합법성).
- tsc 0, eslint 0, 관련 스위트 16파일 308개 통과. 셀프플레이 수치는 룰 md §6(첫 시도부터 순서별 승률 균등 → 보정 없음).
- 360px 4인 내 차례(천 고른 상태) 화면 1장(rolldown 번들 + 사이트 Tailwind): 가로 넘침·런타임 오류 없음. 이 화면에서 자투리 상자/바느질판 머리글 줄바꿈이 어색해 nowrap 정리.

**남은 것**
- 사람끼리 실제 온라인 플레이, 소리 귀로 확인, 로비 포스터·호버 영상, 의뢰서 점수 재검토(셀프플레이로 달성률 미측정), 항상 정확히 5라운드라 막판 긴장 곡선이 단조로운지 체감 확인.
