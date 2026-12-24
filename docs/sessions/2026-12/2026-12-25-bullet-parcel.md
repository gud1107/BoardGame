# 📦 탄막 택배 (새 게임) — 2026-12-25 (패치 v1.308.0)

요청: "새로운게임추천" → (메커니즘 5종 추천) → "피하는게임류로 추천해주세요" → 피하기 계열 5종 추천(기존 볼링 난장판·살얼음 파티·무너지는 탑·구름 편대·범퍼 아레나와 겹치지 않게) → "탄막 택배 만들어주세요". 탄막 피하기 + 공격 주고받기·상쇄를 섞은 오리지널 2~6인 실시간 게임. 규칙 원전: [boardGameRule/탄막택배/탄막택배.md](../../../boardGameRule/탄막택배/탄막택배.md) (§12 셀프플레이 표·조정 기록). 코드 [src/games/bulletParcel/](../../../src/games/bulletParcel/), id `bullet-parcel`.

- **결정적 탄막** [patterns.ts](../../../src/games/bulletParcel/patterns.ts): 탄막 6종(비·부채꼴·고리·회오리·탄 벽·테이프 레이저)을 {t0, 발사 지점, 각도, 탄 수, 속도, 겹, seed}만으로 직선 등속 탄 목록으로 펼침(캐시). 스냅샷엔 탄 없이 탄막 목록만 → 6인 × 수백 발도 가벼움. 뽁뽁이는 "누른 순간 나와 있던 탄"을 `wiped()`로 숨김.
- **시뮬레이션** [sim.ts](../../../src/games/bulletParcel/sim.ts): 방장 60Hz. 기본 탄막은 모든 마당 같은 시각·모양·발사 지점(조준만 각자), 20초마다 물량 단계, 2분 뒤 폭주, 4분 상한. ⭐ 생성(모든 마당 같은 자리), 발송(공격력 표 1·2·4·5·7) → 1.8초 뒤 도착, 반송(먼저 올 택배부터 상쇄), 피격(체력 −1·⭐ 절반·1.5초 무적), 탈락·순위·KO. 사람 입력은 누적 카운터를 첫 입력 기준으로만 잡음(재시작·승계·재접속 안전).
- **봇** [bot.ts](../../../src/games/bulletParcel/bot.ts): 9방향(+천천히 9방향) 후보 × 미래 시점별 위험도(맞음 1000, 근접 가산, 예고 레이저 400) + 가장자리·중앙·⭐ 끌림. 레벨 = 내다보기 개수·생각 간격·실수율·여유·모으는 ⭐ 수·반송·뽁뽁이.
- **화면** [Field.tsx](../../../src/games/bulletParcel/Field.tsx) · [BulletParcelBoard.tsx](../../../src/games/bulletParcel/BulletParcelBoard.tsx): rAF 하나로 큰 마당 + 상대 작은 마당 캔버스. 내 위치·피격·스침·⭐ 줍기는 내 기기가 판정해 보고. 기본 탄 동그라미 / 택배 탄 네모 상자(보낸 사람 색), 예고(원·부채꼴·화살표·점선), 테이프 레이저, 🚚 오는 택배 막대, 입자. HUD(하트·⭐·✨ 게이지), 상대 카드(누르면 🎯 표적, 탈락 뒤엔 관전), 발송 버튼(오는 택배가 있으면 초록 "반송"), 뽁뽁이, 카운트다운, 배너, 결과(혼자 버티기는 초 기록). 룰북 [RulebookModal.tsx](../../../src/games/bulletParcel/RulebookModal.tsx) 5탭.
- **소리** [bulletParcelSound.ts](../../../src/games/bulletParcel/bulletParcelSound.ts): "Express Delivery" E 단조 150BPM 칩튠 펑크, 단계 0 평소 / 1 폭주·결승. 효과음 발송(테이프+휙)·특급 경적·초인종 딩동(나에게 발송)·도착 쿵·반송·⭐·스침·피격(impactLayers)·탈락·KO·뽁뽁이 톡톡·레이저 예고·단계·폭주·카운트다운·승패.
- **연결**: registry(party, action+party, 2~6인, 📦), playableGames, viewModes 2d, page.tsx 6xl 폭, gameDifficulty 2, posterTaglines, roomRulebookSummaries, 업적 7 · 상세 4줄 · 요약 4/랭킹 2(`bp-sent`/`bp-kos`), 사운드 suite 수 +1, 패치 노트 v1.308.0 + 날짜 요약.

**밸런스 조정 기록** (표는 룰 md §12)
- ⭐1 = 공격력 1일 땐 택배 탄 피격 15%, 봇끼리 반송만 반복 → 공격력 표 1·2·4·5·7 + 기본 탄막 완화 + 택배 탄막 강화 → 31~35%.

**확인**
- `BulletParcel.test.ts` 22개(결정적 탄막·고리·탄 벽 틈·퇴장·뽁뽁이·같은 기본 탄막·발송/도착·반송·피격·KO·탈락자 택배 소멸·뽁뽁이 1회·자동 표적·혼자 버티기·입력 기준값·스침→⭐·줍기 검증·속도 한도·스냅샷) + `balance.sim.test.ts` 3개 통과. constants·stats·explainer·lobby·viewModes 묶음 통과.
- tsc 오류 0, eslint(새 폴더 + 건드린 공용 파일) 오류 0.
- 사운드 suite 개수 테스트: 이 커밋 기준 113. 같은 시각 다른 세션이 작업 중인 봉인 해제단(sealBreakers) 사운드가 작업 폴더에 있어 로컬에선 114로 세어짐 — 그 세션이 커밋할 때 올림.

**남은 것**
- 사람끼리 실제 온라인 판(지연 속 피격 판정 체감), 휴대폰 실기기 드래그 감도·프레임, 소리 귀로 확인, 로비 포스터·호버 영상.
