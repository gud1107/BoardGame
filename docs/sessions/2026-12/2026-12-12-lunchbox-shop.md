# 🍱 도시락 가게 (새 게임) — 2026-12-12 (패치 v1.267.0)

요청: "새로운 게임 추천" → 비어 있는 장르 5개 추천(드래프트·트릭테이킹 비딩·프로그래밍·타일·주머니) → "이어서 1. 도시락 가게 만들어주세요". 오리지널 2~7인 동시 카드 드래프트. 규칙 원전: [boardGameRule/도시락가게/도시락가게.md](../../../boardGameRule/도시락가게/도시락가게.md). 코드 [src/games/lunchboxShop/](../../../src/games/lunchboxShop/), id `lunchbox-shop`.

- **엔진** [engine.ts](../../../src/games/lunchboxShop/engine.ts): 락스텝 순수 함수. 오방색 반찬 5종 + 📝 주문서, 라운드마다 74장 새로 섞기, 동시 선택(`chosen`) → 전원 고르면 공개·넘기기(1·3라운드 ➡️, 2라운드 ⬅️), 마지막 1장 자동, 3라운드. 시간 초과 = 결정적 `autoPick`.
- **봇** [bot.ts](../../../src/games/lunchboxShop/bot.ts): 공통 휴리스틱 `cardValue` + 레벨별 lookahead·견제·노이즈.
- **방** [LunchboxShopGame.tsx](../../../src/games/lunchboxShop/LunchboxShopGame.tsx): DiceCityGame 셸 문자열 치환 복사(좌석·봇·reseat·이탈/무응답 투표·디싱크 가드·활성 방 목록), 혼자 연습 버튼만 제거(최소 2인).
- **보드** [LunchboxShopBoard.tsx](../../../src/games/lunchboxShop/LunchboxShopBoard.tsx): 손패 카드(이모지+이름+색 이름 텍스트 — 색만으로 구분하지 않음), 카드별 지금 +점수(주먹밥은 "1등 다툼"), 💡 추천/🍱 담기, 넘길 사람·받을 사람 표시, 내 도시락 칸별 점수·짝·세트·김치 익힘·주문서 상태, 다른 도시락 공개, 라운드 정산, 점수표, 30초 코치 카드.
- **소리** "Lunch Rush" D장조 칼림바 BGM(마지막 라운드 글로켄슈필) + 고르기/담기/넘기기/배분/정산/세트/익은 김치/주문 성공·실패 SFX.
- **연결**: registry(family, brain, 2~7인), playableGames, viewModes 2d, page.tsx 폭 3xl, gameDifficulty 2, posterTaglines, roomRulebookSummaries, 업적 6 · 상세 · 매치 요약 · 랭킹(`lbs-*` — `ls-*`는 인생 상황극이 씀), 사운드 suite 수 90, 패치 노트 v1.267.0.

**튜닝**: 불고기 3점이 계란말이를 완전히 지배 → 2점. 자리 공정성·레벨 사다리·점수 출처 수치는 룰 md §8.

**확인**
- `LunchboxShop.test.ts` 10개(김치 임계치·짝·세트·주문 공유·주먹밥 동점/2인·손패 수·넘기기 방향·동시 대기/무효 입력·마지막 장 자동·시간 초과·전 인원 완주·봇 합법성/사다리).
- tsc 0, eslint 0. 관련 스위트 18파일 348개 통과. `next build` 성공, 360px 4인 봇 게임 화면 1장 확인(가로 넘침 없음).

**남은 것**
- 사람끼리 실제 온라인 플레이, 소리 귀로 확인, 로비 포스터·호버 영상, 숨김 정보 보안(락스텝이라 손패가 모든 기기에 있음).
