# 🧬 만지면 내 꺼! 증강 — 2026-11-24 (패치 v1.203.0)

요청: "만지면내꺼 게임 증강넣어주세요". 룰북 [boardGameRule/만지면내꺼/만지면내꺼.md](../../../boardGameRule/만지면내꺼/만지면내꺼.md) §15. 코드 `src/games/findersKeepers/`.
- **흐름**: 시작 전 · 경기 1/3 · 2/3(마감 세일 5초 전까지)에 단계 `augment` — 판 시계 `s.t`가 멈추고 모두 같은 등급 3장 중 1장(15/12초, 시간 지나면 첫 카드, 다시 뽑기 1번). 고른 증강은 공개(점수판 아이콘). 방 옵션 `augments`: 방 만들기 기본 켬, 엔진은 옵션 없으면 꺼짐(옛 방장·기존 테스트 그대로).
- **코드**: 새 `augments.ts`(30종·수치 `AUG_N`·`rollAugTier`/`rollAugOffer`, 모드·방송별 제외), `sim.ts` "🧬 증강" 섹션(`openAug`/`augAction`/`augStep`/`ramDrop`/`vacuum`/`piggy`) + 조회 `hasAug`/`maxChainOf`/`dashCdOf`/`cutCdOf`/… 훅, 입력 `PlayerInput.aug=[번호,회차,카드|−1]`(이동 입력에 실어 계속 보냄, 방장은 번호 늘 때만 처리), 새 `AugmentPicker.tsx`(무대 덮개·PC 1/2/3·R), 봇 `chooseBotAug`, 효과음 5종, 📖 룰북 🧬 탭, 상세 기록 `augBonus`.
- **밸런스**: Lv.6 봇 무작위 선택 3,000판×3번. 1차에 꽉 쥐기·반격·자물쇠(완전 면역)가 세고 터보·진공이 약해 조정 → 최종 30종 모두 "가진 사람 점수 ÷ 판 평균" 0.96~1.07. 측정 하네스는 커밋 안 함.
- **확인**: findersKeepers 테스트(새 `augments.test.ts` 9개 포함) + proceduralSuites 194개 통과, tsc·eslint 0.
- **남은 것**: 고르기 화면 실제 캡처(360px·PC) 미확인, 여러 기기 온라인 실제 확인, 효과음 귀로 미확인. 봇은 공격형 카드(들이받기·소매치기 돌진·반격)를 노려 쓰지 않아 사람 판에선 더 셀 수 있음.
