# 🏯 한양 성곽 잇기 (새 게임) — 2026-12-13 (패치 v1.276.0)

요청: "새로운게임추천" → 비어 있는 장르 5개 추천(맞고 · 장기 · 한양 성곽 잇기 · 선거 유세 · 폭탄 해체 통신반) → "한양 성곽 잇기 운영배포까지". 오리지널 2~5인 타일 놓기. 규칙 원전: [boardGameRule/한양성곽잇기/한양성곽잇기.md](../../../boardGameRule/한양성곽잇기/한양성곽잇기.md). 코드 [src/games/hanyangWalls/](../../../src/games/hanyangWalls/), id `hanyang-walls`.

비슷한 장르의 유명 게임을 그대로 옮기지 않도록 일꾼(말)을 없애고 "놓은 타일 수 = 기여", 손 타일 2장 공개, 완성 시 2등 절반, 깃발(+2 기여, 완성 때 회수)로 바꿨다. 들판 점수·수도원류 타일 없음.

- **엔진** [engine.ts](../../../src/games/hanyangWalls/engine.ts): 순수 락스텝 리듀서. 액션 `place{hand,x,y,rot,banner}` · `timeout`. 타일 23종 67장(변 W/R/F + 세그먼트), `computeFeatures`(유니온 파인드, 열린 변·기여·깃발), `payouts`(1등 전액·2등 절반), 차례 시작 시 못 놓는 타일 자동 교체, 주머니는 종류별 개수에서 rng로 뽑음(순서가 상태에 없음).
- **봇** [bot.ts](../../../src/games/hanyangWalls/bot.ts): `scoreMoves` 기대 점수 평가 + 레벨별 잡음. 시간 초과·💡 추천은 같은 `bestMove`.
- **방** [HanyangWallsGame.tsx](../../../src/games/hanyangWalls/HanyangWallsGame.tsx): AlchemyWorkshopGame 셸 치환(락스텝, 봇, 봇 대체 투표, 디싱크 가드, 재접속).
- **보드** [HanyangWallsBoard.tsx](../../../src/games/hanyangWalls/HanyangWallsBoard.tsx) + [TileArt.tsx](../../../src/games/hanyangWalls/TileArt.tsx): SVG 지도(기와 패턴 마을, 돌담, 모래길, 성문, 우물, 🏮, 놓은 사람 모양 배지, 깃발), 놓을 칸 초록 점선, 같은 칸 재탭 회전, 놓기 전 "완성! 나 +N" 미리보기, 깃발 선택 칩, 칸 탭으로 구역 기여 현황, 줌 4단계, 상대 손 타일 공개, 최종 결과(완성/미완성 정산).
- **소리** "Stone & Gayageum" 88BPM A단조 5음계 하프·류트·우드블록, 마지막 8장 플루트. 놓기 · 깃발 · 마을/길 완성 · 교체 · 팡파르.
- **연결**: registry(strategy, brain, 2~5인), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 2, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`hyw-*`), 사운드 suite 수 99, 패치 노트 v1.276.0.

**확인**
- `HanyangWalls.test.ts` 12개 + `balance.sim.test.ts` 2개, 등록 관련 스위트 19파일 371개 통과, `tsc --noEmit` · eslint 통과.
- 보드 컴포넌트만 rolldown으로 묶어 4인 중반·막판 상태를 390px/768px로 캡처: 가로 넘침 0, 런타임 에러 0, 추천 → 고스트 타일 · 완성 미리보기 · 깃발 칩 표시 확인.

**남은 것**
- 사람끼리 실제 온라인 판, 소리 귀로 확인, 로비 포스터·호버 영상, 3D 보기(현재 2D 전용), 3인 마지막 순번 약간 유리, 40초가 적당한지.
