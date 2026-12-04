# 🧹 준비중 카드 11개 제거 (법적 위험 1차) — 2026-11-08

요청: 법적 위험 시안(https://claude.ai/artifact/SmMfaEEz66bhAu7a9jbnkC) 중 "준비중 숨기기"만 진행.
- `registry.ts`에서 `playable: false` 11개(catan·ticket-to-ride·dominion·codenames·uno·rummikub·halli-galli·agricola·7-wonders·dixit·jenga) **항목 자체를 삭제** + `public/games/catan.jpg` 삭제. `hiddenFromLobby`는 로비에서만 빠지고 `/games/catan` 주소로는 상세 페이지·박스 커버가 그대로 떠서 안 씀. 레지스트리 밖에서 이 id를 참조하는 코드 없음(확인).
- 이제 `playable: false` 0개. 준비중 UI(`GameCard`·`GamePosterCard`·정렬)는 관리자 "🚧 준비중" 오버라이드가 계속 쓰므로 남김.
- 남은 시안 항목: 썸네일 18장 교체, 세계관 2종 교체, 원작 이름 13개 개명, 러브레터 카드, 캐릭터 이름.
