# 🧊 3D 화질: 가볍게 열고, 여유 있는 기기만 다음 판부터 고화질 — 2026-12-25 (패치 v1.321.14)

요청: "전체적인 렉 문제없나요(허브·게임 중)" → 게임 화면 실측 → "저화질로 로드했다가 초반 렉이 풀리면 화질을 높이는 방향은?" → "테스트해보고 효율적이면 적용".

**실측(실제 GPU, [switch-run.mjs](../../../scripts/3d-perf/switch-run.mjs), 아발론 8인, 이 PC 1배속)**

| 방식 | 부드러워지기까지 | 열 때 최악 프레임 | 이후 |
|---|---|---|---|
| 고화질로 열기 | 12.8초 | 1.2초 | 42fps |
| 저화질로 열기 | 1.3초 | 0.25초 | 60fps |
| 저화질 → 10초 뒤 고화질 | — | 전환 때 메인 스레드 약 6.6초 막힘 | 29fps |

운영(눈덩이 요새, 4배 CPU 저속, 5초 구간): 21fps → 고→저 전환 순간 1.9초 멈춤 → 31~37fps. 프레임당 계산량은 고화질이 저화질의 1.3~1.9배.

**결론**: 게임 중 전환은 비효율(멈춤이 이득보다 큼) → 하지 않는다. 대신
- **열 때는 항상 저화질**(판정 기록이 없으면). [qualityVerdict.ts](../../../src/games/shared/three/qualityVerdict.ts) `savedTier`/`useOpeningTier`, [viewPref.tsx](../../../src/games/shared/three/viewPref.tsx) `preferLowDetail`.
- **측정기** [qualityProbe.ts](../../../src/games/shared/three/qualityProbe.ts): `fastShaders`가 켜서 모든 3D 캔버스에서 돈다. R3F 전역 before/after effect로 프레임당 메인 스레드 시간(useFrame + render)과 프레임 간격을 잰다. 캔버스 생성 후 5초는 버리고 3초 구간 2번 연속으로 같은 판정이면 `localStorage["bg.gfx.verdict.v1"]`에 저장:
  - 저화질에서 중앙값 ≤ 6ms이고 실제 60fps(간격 ≤ 18ms) → `high`
  - 고화질에서 간격 중앙값 ≥ 25ms(≤ 40fps) → `low`
- 저장된 판정은 **다음에 보드가 마운트될 때**만 반영(같은 판 도중에는 안 바뀜). 폭 640px 미만·코어 4개 미만은 예전처럼 항상 저화질.
- 적용 범위: `useState(preferLowDetail)`를 쓰는 테이블 게임 전부 + 실시간 20개(`touch || lowFps ? "low" : "high"` → `openTier`, 자동일 때만). 실시간 게임의 기존 `lowFps` 하향은 그대로(이제는 고화질로 기억된 기기가 버거울 때만 일어남).

**제외(의도)**: 알까기·당구·볼링·도미노·미니골프·흔들 탑(유저가 고르는 고화질/가볍게 토글, 게임별 저장), 블러프 룰렛(자체 저사양 판단). 게임 중 고화질로 올리기(셰이더 백그라운드 준비로 멈춤 없이 바꾸는 건 키 불일치 위험이 커서 보류).

**확인**: `qualityVerdict.test.ts`(판정 경계·저장·서버), 실험판 [probe-entry.tsx](../../../scripts/3d-perf/probe-entry.tsx) — 기록 없음 → 저화질로 열림·고화질 판정 안 남김(이 PC는 저화질에서도 프레임당 23ms), `high` 기록 → 고화질로 열림 → 22fps 감지 → `low`로 고쳐 저장.

재측정: `node scripts/3d-perf/switch-run.mjs [배속] [초] [전환ms] high,low,switch` / `ENTRY=probe-entry.tsx node scripts/3d-perf/switch-run.mjs 1 20 0 fresh,high`.

## 후속: ••• 메뉴 "✨ 3D 화질" (패치 v1.321.15, 2026-12-26)

요청: "유저가 직접 고르는 자동 / 고화질 / 가볍게 선택지가 테이블 게임에도 있으면?"

- **설정** [qualityVerdict.ts](../../../src/games/shared/three/qualityVerdict.ts) `readDetailPref`/`writeDetailPref`/`useDetailPref` — `localStorage["bg.gfx.pref.v1"]`(자동이면 키 없음), 모든 게임 공용, 다른 탭 변경도 반영. `savedTier`는 이 선택을 먼저 보고, 자동일 때만 판정(`autoTier`)을 따른다 → 실시간 게임의 "자동"도 다음 입장부터 따른다(실시간 게임은 게임 안 ✨ 버튼이 따로 있음).
- **보드** 55개: `useState(preferLowDetail)` → [viewPref.tsx](../../../src/games/shared/three/viewPref.tsx) `useLowDetail()` — 자동은 마운트 때 한 번, 메뉴 선택은 즉시.
- **멈춤 없이 바꾸기**: 그 자리에서 바꾸면(그림자·후처리·외곽선 재컴파일) 최악 0.65~6.9초 멈춤, 3D를 새로 열면 최악 0.12~0.13초(실험판 A/B 2회씩). 그래서 [TableScene.tsx](../../../src/games/shared/three/TableScene.tsx)가 `key={lowDetail}`로 스스로 다시 열리고(PrewarmGate + 로딩 커버), TableScene을 안 쓰는 28개 보드는 3D 요소에 같은 key를 달았다. 실제 훅 경로(`ENTRY=probe-entry.tsx … menu`): 첫 전환 최악 1.23초(그래픽 캐시가 빈 고화질 첫 입장과 같은 수준), 두 번째 0.15초.
- **메뉴** [GameMoreMenu.tsx](../../../src/components/common/GameMoreMenu.tsx): three.js 캔버스(`canvas[data-engine^="three"]`)가 있을 때만 보인다. ••• 메뉴는 전체화면 상단 바에만 있다(입장 기본이 전체화면).
