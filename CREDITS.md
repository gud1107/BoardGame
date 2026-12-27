# 오디오 크레딧 (CREDITS)

이 프로젝트가 사용하는(또는 사용을 제안한) 외부 오디오 리소스의 출처와 라이선스를
기록합니다. 효과음(SFX)은 전부 [src/lib/audio/soundEngine.ts](src/lib/audio/soundEngine.ts)에서
Web Audio API로 직접 합성하므로 별도 출처가 없습니다 — 아래는 배경음악(BGM)에만
해당합니다.

## 배경음악 (BGM)

실제 mp3 파일은 저장소에 포함되어 있지 않습니다. 각 파일이
[public/assets/sounds/bgm/](public/assets/sounds/bgm/)에 존재하지 않는 동안 해당
게임은 자동으로 무음 처리됩니다 — 자세한 내용은 그 폴더의 `README.md` 참고.

| 파일 | 게임 | 트랙명 | 아티스트 | 라이선스 | 링크 |
|---|---|---|---|---|---|
| `lobby.mp3` | 로비 | Lofi Jazz Trio Sunny Cafe | alex-morgan | Pixabay Content License | https://pixabay.com/music/lofi-lofi-jazz-trio-sunny-cafe-560051/ |
| `destiny-war-39.mp3` | 운명전쟁39 | Cyberpunk, synthwave | fidelfortune | Pixabay Content License | https://pixabay.com/music/synthwave-cyberpunk-synthwave-351505/ |
| `las-vegas.mp3` | 라스베가스 | Swing Jazz Midnight Club | alex-morgan | Pixabay Content License | https://pixabay.com/music/modern-jazz-swing-jazz-midnight-club-568167/ |
| `grid-poker.mp3` | 그리드포커 | Deep House | Kulakovka | Pixabay Content License | https://pixabay.com/music/upbeat-deep-house-295874/ |
| `mal-dalli-ja.mp3` | 말달리자 | Epic Action Trailer | echoes_of_lumen | Pixabay Content License | https://pixabay.com/music/orchestral-epic-action-trailer-583435/ |
| `dalmuti.mp3` | 달무티 | Harpsichord Mania (Fast action beat) | Montogoronto | Pixabay Content License | https://pixabay.com/music/upbeat-harpsichord-maniafast-action-beat-248619/ |

### 라이선스 조건 요약 — Pixabay Content License

- 상업적/비상업적 이용 무료, 크레딧 표시 의무 없음(단, 이 표는 투명성을 위해
  자발적으로 기록).
- **금지 사항**: 콘텐츠 자체를 다른 스톡/판매 플랫폼에 재판매·재배포, NFT로 발행,
  Pixabay와 경쟁하는 방식으로 재배포.
- 정확한 최신 조건은 반드시 https://pixabay.com/service/license-summary/ 에서
  재확인할 것 — 이 문서는 2026-08-27 기준 확인한 요약이며 법률 자문이 아닙니다.
- 엄밀한 CC0/퍼블릭도메인은 **아닙니다.** 완전한 CC0을 원하면 OpenGameArt.org
  (CC0/CC-BY 필터) 또는 Freesound.org(CC0 필터)에서 대체 트랙을 찾아 위 표를
  갱신하세요.

### 알려진 특이사항

- `lobby.mp3`(Lofi Jazz Trio Sunny Cafe), `destiny-war-39.mp3`(Cyberpunk,
  synthwave) 두 트랙은 Pixabay 페이지에 "AI generated"로 표시되어 있습니다 —
  라이선스 자체는 동일하게 적용되지만, AI 생성 음원 사용에 대한 내부 정책이
  있다면 교체를 검토하세요.
- `dalmuti.mp3`(Harpsichord Mania)는 원본 길이가 46초로 6곡 중 가장 짧습니다.
  `bgmManager.ts`가 `loop=true`로 재생하므로 기능상 문제는 없으나, 루프 지점이
  짧게 반복되는 느낌이 날 수 있습니다 — 더 긴 트랙으로 교체를 원하면 위 표의
  파일만 바꾸면 됩니다.

## 다른 트랙으로 교체하려면

1. 원하는 CC0 / Royalty-Free 트랙을 고르고 라이선스 조건을 확인합니다.
2. 파일명을 위 표의 파일명에 맞춰 [public/assets/sounds/bgm/](public/assets/sounds/bgm/)에 저장합니다.
3. 이 표의 해당 행(트랙명/아티스트/라이선스/링크)을 갱신합니다.

코드 변경은 필요 없습니다 — `bgmManager.ts`는 파일 존재 여부만으로 동작합니다.

## 이미지 (라스베가스 카지노 사진)

[src/games/lasVegas/CasinoPhotoArt.tsx](src/games/lasVegas/CasinoPhotoArt.tsx)가 쓰는 사진. 모두
Wikimedia Commons의 CC0/퍼블릭 도메인 파일(최대 1280×1400 축소본)이라 표기 의무는 없지만 출처를 기록해 둡니다.
간판·상호·기업 로고를 알아볼 수 없는 사진만 골랐습니다 — 라이선스가 자유여도 사진 속 상표는 별개입니다.

| 파일 | 카지노 | 원본 | 작가 | 라이선스 |
|---|---|---|---|---|
| `casino-1-manhattan.jpg` | 1 맨해튼 펜트하우스 | https://commons.wikimedia.org/wiki/File:City_of_lights_(Unsplash).jpg | Luca Bravo lucabravo | CC0 |
| `casino-2-harbour.jpg` | 2 빅토리아 하버 | https://commons.wikimedia.org/wiki/File:Victoria_Harbour_skyscrapers.jpg | Wilfredor | CC0 |
| `casino-3-crystal-tower.jpg` | 3 크리스털 타워 | https://commons.wikimedia.org/wiki/File:Glass_london_skyscrapers_(Unsplash).jpg | Samuel Zeller samuelzeller | CC0 |
| `casino-4-golden-curve.jpg` | 4 골든 커브 레지던스 | https://commons.wikimedia.org/wiki/File:Curved_skyscraper_in_sun_(Unsplash).jpg | Scott Webb scottwebb | CC0 |
| `casino-5-sunset-skyline.jpg` | 5 선셋 스카이라인 | https://commons.wikimedia.org/wiki/File:Best_City_in_the_World_(Unsplash).jpg | Matt Lamers lamerbrain | CC0 |
| `casino-6-harbourfront.jpg` | 6 하버프론트 타워 | https://commons.wikimedia.org/wiki/File:Hong_Kong_skyscrapers_in_a_night_of_typhoon.jpg | Wilfredor | CC0 |

자체 제작 SVG(`CasinoEmblem.tsx`)는 사진이 없는 카지노용 대체 이미지로 남아 있습니다.

## 이미지 (인생 상황극 무대 배경 사진)

[src/games/lifeSkit/three/SkitStage3D.tsx](src/games/lifeSkit/three/SkitStage3D.tsx)의 무대 배경
(`public/images/life-skit/sets/<세트>.webp`, 2:1로 잘라 1600×800 재인코딩). 모두 Wikimedia Commons의
CC0/퍼블릭 도메인 파일이라 표기 의무는 없지만 출처를 기록해 둡니다. 다시 만들기: `scripts/life-skit-sets/`
(fetch.mjs → 후보 시트 → build.mjs의 `PICKS`).

| 파일 | 원본 | 작가 | 라이선스 |
|---|---|---|---|
| `hut.webp` | https://commons.wikimedia.org/wiki/File:Hahoe_Folk_Village_06.jpg | Bernard Gagnon | CC0 |
| `hanok.webp` | https://commons.wikimedia.org/wiki/File:Yangdong_Village_08.jpg | Bernard Gagnon | CC0 |
| `palace.webp` | https://commons.wikimedia.org/wiki/File:Gyeongbokgung(palace)_Geunjeongjeon(hall).jpg | Brady Bellini | CC0 |
| `market.webp` | https://commons.wikimedia.org/wiki/File:Dongmun_Market_01.JPG | Abasaa | Public domain |
| `office.webp` | https://commons.wikimedia.org/wiki/File:Open_Plan_Office_of_Editors_in_Seznam_cz.jpg | Mojmir Churavy | CC0 |
| `home.webp` | https://commons.wikimedia.org/wiki/File:Living_room_(Unsplash).jpg | Jarosław Ceborski jarson | CC0 |
| `school.webp` | https://commons.wikimedia.org/wiki/File:Blackboards_%E2%80%93_UNM_Astrophysics.JPG | Anthony J. Bentley | Public domain |
| `street.webp` | https://commons.wikimedia.org/wiki/File:Cheonggyecheon,_Seoul_-_Cheonggyecheon2320.jpg | lumoplank | CC0 |
| `stage.webp` | https://commons.wikimedia.org/wiki/File:Concert_in_Gallagher_Park_(Unsplash).jpg | Redd Angelo reddangelo16 | CC0 |

## 영상 (갓생 플래너 하루 재생 브이로그)

[src/games/godLifePlanner/VlogStage.tsx](src/games/godLifePlanner/VlogStage.tsx)가 쓰는 짧은 실사 클립
(`public/assets/games/god-life-planner/vlog/<키>.webm|mp4|webp`). 5초 이하로 잘라 640×360·무음으로 다시 인코딩했습니다.
한국 사용자에게 맞게 동아시아 출연자가 나오는 클립을 골랐습니다(2026-10-21 교체 — 처음엔 Coverr 서양인 클립).

**Pexels** ([라이선스](https://www.pexels.com/license/)): 웹·앱 포함 무료 사용, 수정 허용, 출처 표기 의무 없음.
금지: 알아볼 수 있는 인물을 나쁘게·불쾌하게 묘사, 수정 없이 판매, 인물·브랜드가 제품을 보증하는 것처럼 보이게 하기,
다른 스톡 플랫폼에 재배포. 피곤함·졸음 장면은 원본 영상 자체가 그런 연출(제목 "Exhausted…", "sleeping on her desk")입니다.

| 파일 키 | 쓰는 곳 | 원본 (Pexels 영상 ID) |
|---|---|---|
| `wake` | 하루 시작 (커튼 열기, 세로 영상 얼굴 쪽 크롭) | https://www.pexels.com/video/8517524/ |
| `sleep` | 수면·낮잠 | https://www.pexels.com/video/6941196/ |
| `study` | 공부 | https://www.pexels.com/video/9198175/ |
| `exercise` | 운동 (세로 영상 + 흐린 배경 채우기) | https://www.pexels.com/video/7591713/ |
| `work` | 일(낮) | https://www.pexels.com/video/8512948/ |
| `nightWork` | 일(밤)·야근 | https://www.pexels.com/video/9364052/ |
| `meet` | 약속 성사 | https://www.pexels.com/video/5701066/ |
| `rest` | 휴식·혼자 나온 약속 | https://www.pexels.com/video/8151836/ |
| `temptation` | 유혹 (가운데 확대) | https://www.pexels.com/video/7480515/ |
| `tired` | 실패·약속 펑크 (세로 영상 크롭) | https://www.pexels.com/video/7778488/ |
| `collapse` | 탈진·번아웃·무효 (인물 쪽 확대) | https://www.pexels.com/video/7844957/ |
| `dusk` | 하루 마감 (비 오는 강남) | https://www.pexels.com/video/16046525/ |
| `idle` | 빈칸 | Coverr — https://coverr.co/videos/coverr-raindrops-on-the-window-7102 (인물 없음) |

**Coverr** ([라이선스](https://coverr.co/license)): 상업·비상업 무료, 출처 표기 의무 없음, 영상 재판매·영상 제공 서비스 금지.

## 3D 캐릭터 모델 (VRM)

3D 테이블의 인물([src/games/shared/three/VrmPerson.tsx](src/games/shared/three/VrmPerson.tsx))이 쓰는 VRM 모델입니다.
파일은 [public/models/vrm/](public/models/vrm/)에 있고, 모바일용으로 텍스처 해상도만 줄였습니다(형태·표정·뼈대는 원본 그대로).
라이선스는 각 파일에 들어 있는 VRM 메타 정보를 2026-10-27에 직접 확인한 내용입니다.

| 파일 | 모델 | 저작자 | 라이선스 | 상업 이용 | 수정 | 출처 표기 | 원본 |
|---|---|---|---|---|---|---|---|
| `pixiv-sample.vrm` | VRM1_Constraint_Twist_Sample | (c) 2022 pixiv Inc. | VRM Public License 1.0 | 법인 포함 허용 | 허용(재배포 포함) | 불필요 | https://github.com/vrm-c/vrm-specification/tree/master/samples/VRM1_Constraint_Twist_Sample |
| `three-vrm-girl.vrm` | three-vrm-girl | pixiv Inc. | VRoid Hub 라이선스 (otherPermissionUrl) | 법인 포함 허용 | 허용 | 불필요 | https://github.com/pixiv/three-vrm/tree/v0.6.11/packages/three-vrm/examples/models |
| `seed-san.vrm` | Seed-san | VirtualCast, Inc. | VRM Public License 1.0 | 법인 포함 허용 | 허용(재배포 포함) | **필요** | https://github.com/vrm-c/vrm-specification/tree/master/samples/Seed-san |


### VRoid 클래식 캐스트 (2026-10-27 추가)

pixiv VRoid 프로젝트가 VRoid Studio 초기(0.x) 버전 샘플로 공개한 모델입니다. 각 파일의 VRM 메타 정보에
VRoid Hub 라이선스(`corporate_commercial_use=allow`, `modification=allow`, `redistribution=allow`, `credit=unnecessary`)가
들어 있고, Base/Hair 샘플과 D_Darkness는 `licenseName: CC0`까지 적혀 있습니다(2026-10-27 파일에서 직접 확인).
받은 곳: https://opengameart.org/content/vroid-studio-cc0-models (저작자 표기: VRoidプロジェクト).
텍스처 해상도 축소 + 표정용 법선 데이터만 지웠고(형태·표정·뼈대는 그대로) 파일 이름은 아래처럼 바꿨습니다.

| 파일 | 원본 | 원래 이름 |
|---|---|---|
| `vroid-d.vrm` | AvatarSample_D | 千駄ヶ谷渋 |
| `vroid-d-darkness.vrm` | AvatarSample_D_Darkness | AvatarSample_D |
| `vroid-e.vrm` | AvatarSample_E | ビビ |
| `vroid-f.vrm` | AvatarSample_F | ヴィータ |
| `vroid-g.vrm` | AvatarSample_G | ヴィクトリア・ルービン |
| `vroid-hair-f.vrm` | HairSample_Female | HairSample_Female |
| `vroid-shino.vrm` | Sendagaya Shino | 千駄ヶ谷篠 |
| `vroid-hair-m.vrm` | HairSample_Male | HairSample_Male |
| `vroid-fumiriya.vrm` | Sakurada Fumiriya | 桜田史利矢 |

이 9개와 `three-vrm-girl`은 같은 뼈대(`J_Bip_*`)를 써서, 게임 안에서 헤어·옷·신발을 서로 바꿔 입힐 수 있습니다(`VRM_WARDROBE`).

### VRoid 1.x 캐스트 (2026-11-08 추가)

| 파일 | 원본 | 저작자 | 이용 조건 (2026-11-08 확인) | 받은 곳 |
|---|---|---|---|---|
| `ps-female.vrm` | VRoid_V110_Female (PerfectSync 52 blendshapes) | hinzka (VRoid 기본 모델 기반) | README: 개인·상업 이용 자유, 수정 데이터 재배포·판매 가능, 연락·출처 표기 불필요 | https://github.com/hinzka/52blendshapes-for-VRoid-face |
| `ps-male.vrm` | VRoid_V110_Male (PerfectSync 52 blendshapes) | hinzka (VRoid 기본 모델 기반) | 위와 같음 | 위와 같음 |
| `tanis-male.vrm` | TanisJr男性アバター | TanisJr (VRoid Studio 제작) | VRM 1.0 메타: 누구나 · 법인 상업 이용 허용 · 출처 표기 불필요 · 수정·재배포 허용 | https://github.com/kdt26aie40008-ux/TanisJR (assets/avatars, PR #5) |

### 실사풍 캐릭터 (Microsoft Rocketbox)

`rb-track`·`rb-stripe`·`rb-suit-m`·`rb-denim`·`rb-suit-f`·`rb-leather`(.vrm)는 [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)의
Male_Adult_10 · Male_Adult_01 · Business_Male_01 · Female_Adult_08 · Business_Female_01 · Female_Adult_04를 VRM 1.0으로 변환한 것입니다(T포즈 변환, 표정 병합, 텍스처 1024px).
Copyright (c) 2020 Microsoft, MIT License — 전문: [public/models/vrm/ROCKETBOX-LICENSE.txt](public/models/vrm/ROCKETBOX-LICENSE.txt). 저작권·라이선스 문구를 함께 배포해야 합니다.

- hinzka 두 파일의 VRM 메타 `licenseName`에는 원본 VRoid 내보내기 기본값(`Redistribution_Prohibited`)이 남아 있지만, 저작자 README가 재배포·판매를 명시적으로 허용해서 README를 따랐습니다.
- 다른 모델처럼 텍스처 해상도만 줄이고(1024, 노멀 512) 표정 데이터를 손실 없는 희소(sparse) 형식으로 바꿔 23MB → 5.5MB로 줄였습니다. 형태·표정·뼈대는 그대로입니다.
- ps-female/ps-male은 클래식 캐스트와 같은 `J_Bip_*` 뼈대·비율이라 헤어·옷·신발 바꿔 입기에 들어갑니다. tanis-male은 VRM 1.0 축이라 자기 것만 입습니다.
- **넣지 않은 것:** VRoid 공식 AvatarSample_A·B·C(와 이를 바탕으로 한 TanisJr 여성 모델)는 이용 조건에 "샘플 데이터로 캐릭터 작성 서비스(파츠 조합 등)를 만들지 말 것"이 있어, 머리·옷을 바꿔 입히는 이 사이트의 꾸미기 기능과 맞지 않아 제외했습니다.
  Polygonal Mind 100Avatars(CC0)는 로우폴리 화풍이라 제외했습니다.

- **Seed-san은 출처 표기가 필요합니다.** 2026-10-27 패치노트(v1.100.0)와 이 문서에 "Seed-san © VirtualCast, Inc."로 표기했습니다.
- 로봇 팔(`robo_arm` 메시)은 보드게임 테이블에 맞지 않아 화면에서만 숨깁니다(파일은 그대로).

## 모션캡처 걸음걸이 (CMU)

3D 게임의 서 있는 캐릭터([src/games/shared/three/VrmBody.tsx](src/games/shared/three/VrmBody.tsx))가 걷고 뛸 때 쓰는 동작은
CMU Graphics Lab Motion Capture Database의 실제 사람 모션캡처를 VRM 뼈대에 옮긴 것입니다.
[scripts/mocap/bake-gait.mjs](scripts/mocap/bake-gait.mjs)가 BVH를 받아 한 걸음 주기로 평균 내
[public/models/motion/gait.json](public/models/motion/gait.json)(약 60KB)으로 굽습니다.

| 동작 | 원본 테이크 |
|---|---|
| 걷기 | 07_01, 08_01, 16_15, 12_02 |
| 뛰기 | 16_35, 113_07 |
| 살금살금 | 77_29 |

- 이용 조건(2026-11-21 확인, cgspeed BVH 배포본 READMEFIRST): "This data is free for use in research and commercial projects worldwide." 출처 표기는 논문 발표 시에만 요청.
- 받은 곳: CMU 원본 http://mocap.cs.cmu.edu · BVH 변환(Bruce Hahne, cgspeed) 미러 https://github.com/una-dinosauria/cmu-mocap
- The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

### 한판 붙자! 무술 동작

[scripts/mocap/bake-fight.mjs](scripts/mocap/bake-fight.mjs)가 같은 곳의 원본 38개에서 55개 동작을 잘라
[public/models/motion/fight.json](public/models/motion/fight.json)으로 굽습니다(이용 조건·받은 곳은 위와 같음).

| 동작 | 원본 테이크 |
|---|---|
| 서기 · 뒷걸음 · 달리기 · 뛰기 · 막기 | 13_17, 14_02, 77_03, 02_07, 12_04, 17_10, 09_01, 16_05, 135_09, 76_04 |
| 넘어지기 · 일어나기 | 90_18, 90_17, 90_16, 140_08, 140_01 |
| 주먹 | 14_02, 144_20, 13_17, 135_09, 17_10 |
| 발차기 | 135_04, 135_07, 135_11, 75_16, 144_05, 90_05, 88_06, 87_01, 85_08 |
| 잡기 · 돌진 | 13_17, 74_07, 82_06 |
| 검 · 부적 · 탈춤 · 이긴 자세 | 79_01, 02_08, 02_09, 120_03, 111_33, 113_02, 79_94, 143_34, 90_30, 87_03, 90_02 |

## 이미지 (로비 게임 카드 사진)

[src/constants/posterPhotos.ts](src/constants/posterPhotos.ts)가 로비 포스터 카드에 쓰는 게임별 대표 사진
(`public/posters/photos/<게임 id>.webp`, 480×640으로 잘라 게임 색 보정·빛 효과·네온 테두리를 입혀 다시 인코딩). 모두 Wikimedia Commons의 CC0/퍼블릭 도메인
파일이라 표기 의무는 없지만 출처를 기록해 둡니다. 알아볼 수 있는 인물·상표·로고가 없는 사진만 골랐습니다.
고르는 도구: `scripts/poster-photos/` (fetch.mjs → 후보 시트 → picks.json → build.mjs).

| 게임 id | 원본 | 작가 | 라이선스 |
|---|---|---|---|
| `avalon` | https://commons.wikimedia.org/wiki/File:Eilain_Donan_Castle_(Unsplash).jpg | John Dancy motophoto | CC0 |
| `bang` | https://commons.wikimedia.org/wiki/File:Cowboy_shoes_in_a_cabin_(Unsplash).jpg | Melanie Mauer melaniemauer | CC0 |
| `beat-mayhem` | https://commons.wikimedia.org/wiki/File:Drum-kit_2015.jpg | Gabriel Barletta gabebarletta | CC0 |
| `billiards-party` | https://commons.wikimedia.org/wiki/File:Pool_Billard_Stillleben.jpg | Graph Pixel | CC0 |
| `bluff-roulette` | https://commons.wikimedia.org/wiki/File:Table_game_of_cards_birds_eye_view.JPG | No machine-readable author provided. Esteffect assumed (base | Public domain |
| `bowling-mayhem` | https://commons.wikimedia.org/wiki/File:Bowling_with_red_ball.jpg | Unknown (publicdomainarchive.com) | CC0 |
| `bumper-arena` | https://commons.wikimedia.org/wiki/File:Bumper_Cars_in_Lazkao.jpg | Jolaus | CC0 |
| `cargo-stack` | https://commons.wikimedia.org/wiki/File:Shipping_container_pattern_(Unsplash).jpg | Guillaume Bolduc guibolduc | CC0 |
| `cctv-alibi` | https://commons.wikimedia.org/wiki/File:Ceiling_surveillance_camera_(Unsplash).jpg | Alex Knight agkdesign | CC0 |
| `century` | https://commons.wikimedia.org/wiki/File:Do_I_look_colorful_%3F_(Unsplash).jpg | Akhil Chandran akhiltchandran | CC0 |
| `chess` | https://commons.wikimedia.org/wiki/File:Vintage_chess_pieces_(Unsplash).jpg | Lou Levit loulevit | CC0 |
| `city-chase` | https://commons.wikimedia.org/wiki/File:City_at_Night_(Unsplash).jpg | Kyle Sudu ksudu94 | CC0 |
| `cloud-squadron` | https://commons.wikimedia.org/wiki/File:Airplane_from_below_(Unsplash).jpg | Andreas Weiland aweiland | CC0 |
| `coup` | https://commons.wikimedia.org/wiki/File:Palace_of_Mafra_dome_(Unsplash).jpg | Miguel Carraça mcmiles | CC0 |
| `coyote` | https://commons.wikimedia.org/wiki/File:Howl_(cropped).jpg | USFWS Mountain-Prairie | Public domain |
| `crab-survival` | https://commons.wikimedia.org/wiki/File:Sr._Sirigueijo_(Unsplash).jpg | Felipe Portella f_portella | CC0 |
| `crown-thief` | https://commons.wikimedia.org/wiki/File:Gold_Crown_of_Silla_Kingdom_03c.jpg | Gary Todd | CC0 |
| `crumble-climb` | https://commons.wikimedia.org/wiki/File:Italian_Coast_Scene_with_Ruined_Tower-1838-Thomas_Cole.jpg | Thomas Cole | Public domain |
| `curling` | https://commons.wikimedia.org/wiki/File:Curlingstoneold.JPG | Rosser1954 at en.wikipedia | Public domain |
| `dalmuti` | https://commons.wikimedia.org/wiki/File:Throne_of_Franz_Joseph_I_of_Austria_03.jpg | Gryffindor | CC0 |
| `destiny-war-39` | https://commons.wikimedia.org/wiki/File:Crystal_ball_-_Fairbanks_Museum_and_Planetarium_-_DSC04367.JPG | Daderot | Public domain |
| `doodle-phone` | https://commons.wikimedia.org/wiki/File:Chalk_laying_on_paper_(Unsplash).jpg | Daniel Watson danielwatsondesign | CC0 |
| `era-march` | https://commons.wikimedia.org/wiki/File:Toy_Soldiers_British_Coldstream_Guards.jpg | Jcbutler at English Wikipedia | Public domain |
| `everyone-choice` | https://commons.wikimedia.org/wiki/File:Arnaud_Jaegers_2017-05-07_(Unsplash).jpg | Arnaud Jaegers ajaegers | CC0 |
| `finders-keepers` | https://commons.wikimedia.org/wiki/File:Yellow_toy_train_(Unsplash).jpg | Dan Paul idantero | CC0 |
| `five-cucumbers` | https://commons.wikimedia.org/wiki/File:Cucumbers_(Unsplash).jpg | Harshal Hirve harshalhirve | CC0 |
| `for-sale` | https://commons.wikimedia.org/wiki/File:Amsterdam_Canal_Houses_(Unsplash).jpg | Kaci Baum kacibaum | CC0 |
| `god-life-planner` | https://commons.wikimedia.org/wiki/File:Planning_over_coffee_(Unsplash).jpg | Hope House Press hopehousepress | CC0 |
| `great-legacy` | https://commons.wikimedia.org/wiki/File:Stock_market_charts_illustration.jpg | Unknown authorUnknown author | CC0 |
| `grid-poker` | https://commons.wikimedia.org/wiki/File:Gda%C5%84sk,_Poland_(Unsplash_GikVY_KS9vQ).jpg | Michał Parzuchowski mparzuchowski | CC0 |
| `hanamikoji` | https://commons.wikimedia.org/wiki/File:Line_of_lanterns_(Unsplash).jpg | kazuend kazuend | CC0 |
| `hide-and-seek` | https://commons.wikimedia.org/wiki/File:Moon_close-up_by_NASA_(Unsplash).jpg | NASA nasa | CC0 |
| `hill-of-truth` | https://commons.wikimedia.org/wiki/File:Tim_Gouw_2016-08-24_(Unsplash).jpg | Tim Gouw punttim | CC0 |
| `hundred-tales` | https://commons.wikimedia.org/wiki/File:Burning_Prayer_Candles_(Unsplash).jpg | Igor Ovsyannykov igorovsyannykov | CC0 |
| `hungry-shark` | https://commons.wikimedia.org/wiki/File:Oahu_Sharks_(Unsplash).jpg | Jakob Owens jakobowens1 | CC0 |
| `hush-night` | https://commons.wikimedia.org/wiki/File:A_worn_spiral_staircase_(Unsplash).jpg | Won Young Park pefont | CC0 |
| `hushed-ward` | https://commons.wikimedia.org/wiki/File:A_BUILDINGS,_INTERIOR_CONNECTING_HALLWAY,_LOOKING_WEST_-_Barnes_General_Hospital,_East_Fourth_Plain_Boulevard_and_O_Street,_Vancouver,_Clark_County,_WA_HABS_WA-240-58.tif | Donovan, Sally | Public domain |
| `ink-duel` | https://commons.wikimedia.org/wiki/File:Artist_drawing_(Unsplash).jpg | GoaShape goashape | CC0 |
| `island-pioneers` | https://commons.wikimedia.org/wiki/File:Pescador_Island_(Unsplash).jpg | Ken Suarez kensuarez | CC0 |
| `lantern-keepers` | https://commons.wikimedia.org/wiki/File:Child_with_a_lantern_(Unsplash).jpg | Daiga Ellaby daiga_ellaby | CC0 |
| `las-vegas` | https://commons.wikimedia.org/wiki/File:Dice_MET_38.40.93(4).jpg | - | CC0 |
| `liar-game` | https://commons.wikimedia.org/wiki/File:Venice_carnival_costume_with_mask_and_hat.jpg | Sweetaholic from Pixabay | CC0 |
| `life-skit` | https://commons.wikimedia.org/wiki/File:Movie_theater_seats_(Unsplash).jpg | Elijah Flores baesik | CC0 |
| `lightning-pair` | https://commons.wikimedia.org/wiki/File:Lightning_Ground_Storm_(Unsplash).jpg | Brandon Morgan littleppl85 | CC0 |
| `lost-cities` | https://commons.wikimedia.org/wiki/File:Ruins_of_Machu_Picchu_(Unsplash_jpMyAqHat7g).jpg | Amanda Kerr amandakerr | CC0 |
| `lotr-duel` | https://commons.wikimedia.org/wiki/File:Gold_ring-shaped_pendant.jpg | Unknown authorUnknown author | CC0 |
| `love-letter` | https://commons.wikimedia.org/wiki/File:Nina_Hardy_The_Love_Letter_1904.jpg | Nina Hardy (British, fl. 1890 - 1929) | Public domain |
| `love-wins-all` | https://commons.wikimedia.org/wiki/File:Sparkling_heart_(Unsplash).jpg | ANDRIK ↟ LANGFIELD ↟ PETRIDES jeffoa98 | CC0 |
| `mafia` | https://commons.wikimedia.org/wiki/File:BigComboTrailer.jpg | Allied Artists | Public domain |
| `magic-shop` | https://commons.wikimedia.org/wiki/File:Evelyn_De_Morgan_-_The_Love_Potion_(1903)_-_Google_Cultural_Institute.jpg | Evelyn De Morgan | Public domain |
| `mal-dalli-ja` | https://commons.wikimedia.org/wiki/File:Horse_Whispers_(Unsplash).jpg | Claire Nolan clairecapture | CC0 |
| `mannequin-mall` | https://commons.wikimedia.org/wiki/File:All_decked_up_(Unsplash).jpg | Clem Onojeghuo clemono2 | CC0 |
| `memory-feast` | https://commons.wikimedia.org/wiki/File:Elegant_dinner_table_(Unsplash).jpg | Annie Spratt anniespratt | CC0 |
| `merge-defense` | https://commons.wikimedia.org/wiki/File:Venetian_fortress_Heraklion_port.jpg | Jebulon | CC0 |
| `mine-of-oblivion-2` | https://commons.wikimedia.org/wiki/File:Hourglass_1.jpg | Suohros | CC0 |
| `mini-golf` | https://commons.wikimedia.org/wiki/File:Golfing_against_each_other_(Unsplash).jpg | Edewaa Foster edewaaf | CC0 |
| `morph-hide` | https://commons.wikimedia.org/wiki/File:Chameleon_(Unsplash).jpg | Juan Carlos Fernández Rodríguez jcfdezrguez | CC0 |
| `myosu-dojo` | https://commons.wikimedia.org/wiki/File:Zen_Garden_(Unsplash).jpg | pepe nero pepe_nero | CC0 |
| `no-thanks` | https://commons.wikimedia.org/wiki/File:Poker_chips_2.jpg | Jismab | CC0 |
| `noon-draw` | https://commons.wikimedia.org/wiki/File:Decorated_sword_in_grass_field_(Unsplash).jpg | Ricardo Cruz mavrick | CC0 |
| `parcel-panic` | https://commons.wikimedia.org/wiki/File:Open_cardboard_box_husky.png | Husky | Public domain |
| `pet-guard` | https://commons.wikimedia.org/wiki/File:Real_life_best_friends_(Unsplash).jpg | Krista Mangulsone krista | CC0 |
| `pieces-of-language` | https://commons.wikimedia.org/wiki/File:Typography_(Unsplash).jpg | Diomari Madulara diomari | CC0 |
| `play-dead` | https://commons.wikimedia.org/wiki/File:Defense.gov_photo_essay_090518-A-XXXXM-006.jpg | Spc. Nathaniel Muth | Public domain |
| `possession-night` | https://commons.wikimedia.org/wiki/File:A_bed_for_the_night_(Unsplash).jpg | Jon Butterworth jonjons | CC0 |
| `prism-five` | https://commons.wikimedia.org/wiki/File:Glass_optical_prism_001_(52277188163).jpg | Jan Helebrant | CC0 |
| `qplay` | https://commons.wikimedia.org/wiki/File:Elegant_steel_microphone_(Unsplash).jpg | Claus Grünstäudl w18 | CC0 |
| `rat-a-tat-cat` | https://commons.wikimedia.org/wiki/File:Cat_(Unsplash).jpg | Marko Blažević kerber | CC0 |
| `rope-climbers` | https://commons.wikimedia.org/wiki/File:Extreme_Climbing_(Unsplash).jpg | Cindy Chen cindychenc | CC0 |
| `show-me-the-coin` | https://commons.wikimedia.org/wiki/File:Branch_Mint_Sovereigns.jpg | Snd3054 | CC0 |
| `snowball-fort` | https://commons.wikimedia.org/wiki/File:Snowman_on_a_foggy_day.jpg | Terry.grignon | CC0 |
| `splendor` | https://commons.wikimedia.org/wiki/File:Golden_bowl_in_the_form_of_the_bird_with_precious_stones_from_Munich_Project.jpg | Wilfredor | CC0 |
| `splendor-duel` | https://commons.wikimedia.org/wiki/File:Amethyst_@_Woodsie%E2%80%99s_Gem_Shop,_Nichols_Point_20250215-123601.jpg | RegionVisitor90 | CC0 |
| `spot-difference` | https://commons.wikimedia.org/wiki/File:Magnfying_glass_book_globe.jpg | João Silas | Public domain |
| `star-rummy` | https://commons.wikimedia.org/wiki/File:Stars_(Unsplash).jpg | Alan Chen chzenan | CC0 |
| `strange-corridor` | https://commons.wikimedia.org/wiki/File:Hallway_with_pillars._(Unsplash).jpg | Serge Esteve sce767 | CC0 |
| `summoners-rift` | https://commons.wikimedia.org/wiki/File:Mallorn_forest_AI_generated.jpg | ChatGPT image generator | Public domain |
| `tagger-among-us` | https://commons.wikimedia.org/wiki/File:De_La_Salle_University_%E2%80%93_Dasmari%C3%B1as_(DLSU-D)_Julian_Felipe_Hall_room_403_classroom_%E2%80%94_fisheye_view.jpg | UndueMarmot | CC0 |
| `tavern-brawl` | https://commons.wikimedia.org/wiki/File:In_a_vintage_tavern_(Unsplash).jpg | Todd Diemer todd_diemer | CC0 |
| `telepathy` | https://commons.wikimedia.org/wiki/File:Orion_Nebula_(Hubble_Space_Telescope).jpg | NASA nasa | CC0 |
| `thin-ice-party` | https://commons.wikimedia.org/wiki/File:NWT_Ice_Road_(Unsplash).jpg | Shannon McInnes shan_mcinnes | CC0 |
| `three-day-resolve` | https://commons.wikimedia.org/wiki/File:Writing_with_a_fountain_pen_(Unsplash).jpg | Aaron Burden aaronburden | CC0 |
| `time-loop-heist` | https://commons.wikimedia.org/wiki/File:National_Museum_of_Serbia_-_safe_door.jpg | Александр Сигачёв | CC0 |
| `toy-room-race` | https://commons.wikimedia.org/wiki/File:Red_car_toy.jpg | Jebulon | CC0 |
| `wobble-tower` | https://commons.wikimedia.org/wiki/File:Block_tower_on_narrow_base.jpg | Reseletti | CC0 |
| `word-tower` | https://commons.wikimedia.org/wiki/File:Foggy_skyscrapers_(Unsplash).jpg | Matthew Henry matthewhenry | CC0 |

## 이미지 (틀린 그림 찾기 실사 사진)

`public/spot-difference/photos/<id>.webp` (4:3으로 잘라 1200×900 재인코딩, `scripts/spot-photos/build.mjs`). 모두 Wikimedia Commons의 CC0/퍼블릭 도메인 파일이라 표기 의무는 없지만 출처를 기록해 둡니다. 게임 화면 아래에도 촬영자를 표시합니다.

| 스테이지 | 원본 | 작가 | 라이선스 |
|---|---|---|---|
| 채소 가게 (`veggie-market`) | [Green shop (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Green_shop_(Unsplash).jpg) | ja ma ja_ma | CC0 |
| 가득 찬 책장 (`bookshelf`) | [Bookshelf (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Bookshelf_(Unsplash).jpg) | kazuend kazuend | CC0 |
| 요트 정박장 (`marina`) | [Just leaving (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Just_leaving_(Unsplash).jpg) | Matt Howard thematthoward | CC0 |
| 그릇 선반 (`dish-shelf`) | [DAR KHALIFA KITCHEN SHELVES.jpg](https://commons.wikimedia.org/wiki/File:DAR_KHALIFA_KITCHEN_SHELVES.jpg) | Secretum Mundi | CC0 |
| 머그잔 주방 (`mug-wall`) | [Kitchen wall with mugs.jpg](https://commons.wikimedia.org/wiki/File:Kitchen_wall_with_mugs.jpg) | Adamt | CC0 |
| 언덕 위 주택가 (`painted-houses`) | [Row of houses trees and cars (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Row_of_houses_trees_and_cars_(Unsplash).jpg) | Jakob Owens jakobowens1 | CC0 |
| 섬마을 항구 (`harbor-town`) | [Colorful houses Symi 2.jpg](https://commons.wikimedia.org/wiki/File:Colorful_houses_Symi_2.jpg) | Jebulon | CC0 |
| 작업 책상 (`workspace`) | [Workspace organization (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Workspace_organization_(Unsplash).jpg) | Jeff Sheldon ugmonk | CC0 |
| 향신료 시장 (`spice-bazaar`) | [Do I look colorful ? (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Do_I_look_colorful_%3F_(Unsplash).jpg) | Akhil Chandran akhiltchandran | CC0 |
| 빵 진열대 (`pastry-trays`) | [Trays of Baked Goods (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Trays_of_Baked_Goods_(Unsplash).jpg) | Greta Punch gretap | CC0 |
| 베이커리 카운터 (`bakery-counter`) | [Bakery products on the counter of Jacob's Bakery + Cafe 2024-04-15.jpg](https://commons.wikimedia.org/wiki/File:Bakery_products_on_the_counter_of_Jacob%27s_Bakery_%2B_Cafe_2024-04-15.jpg) | Andy Li | CC0 |
| 도시 아파트 거실 (`city-livingroom`) | [Living room in apartment of Condomínio do Edifício Zaher, Le Blond, Rio de Janeiro, Brazil.jpg](https://commons.wikimedia.org/wiki/File:Living_room_in_apartment_of_Condom%C3%ADnio_do_Edif%C3%ADcio_Zaher,_Le_Blond,_Rio_de_Janeiro,_Brazil.jpg) | Wilfredo Rodríguez (Wilfredor) | CC0 |
| 파라솔 해변 (`beach-umbrellas`) | [Cocoa Beach vibes (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Cocoa_Beach_vibes_(Unsplash).jpg) | Annie Spratt anniespratt | CC0 |
| 간판 골목 (`sign-street`) | [Colorful Asian street market (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Colorful_Asian_street_market_(Unsplash).jpg) | Steven Wei stevenwei | CC0 |
| 부둣가 야경 (`night-docks`) | [City from docks at night (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:City_from_docks_at_night_(Unsplash).jpg) | Zoltan Kovacs kovacsz1 | CC0 |
| 오래된 도서관 (`grand-library`) | [Impressive library collection (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Impressive_library_collection_(Unsplash).jpg) | Mike Wilson mkwlsn | CC0 |
| 사탕 통 (`candy-barrels`) | [Barrels of Candy in a Candy Shop in Savannah, GA.jpg](https://commons.wikimedia.org/wiki/File:Barrels_of_Candy_in_a_Candy_Shop_in_Savannah,_GA.jpg) | Islandsislands | CC0 |
| 옛날 과자점 (`sweet-shop`) | [Sweet shop, Ulverston.JPG](https://commons.wikimedia.org/wiki/File:Sweet_shop,_Ulverston.JPG) | PookieFugglestein | CC0 |
| 산호 숲 (`sea-fans`) | [Sea fans coral reef Pagan 2022.png](https://commons.wikimedia.org/wiki/File:Sea_fans_coral_reef_Pagan_2022.png) | NOAA Fisheries/Andrew Gray | Public domain |
| 열대어 산호초 (`reef-fish`) | [Coral reef fish pacific blue tan paracanthurus hepatus.jpg](https://commons.wikimedia.org/wiki/File:Coral_reef_fish_pacific_blue_tan_paracanthurus_hepatus.jpg) | Jim Maragos, U.S. Fish and Wildlife Service | Public domain |
| 장식 홀 (`ornate-hall`) | [Ornate office space (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Ornate_office_space_(Unsplash).jpg) | Crew crew | CC0 |
| 공구 벽 (`tool-wall`) | [Werkstatt Werkzeuge work shop tools 690038.jpg](https://commons.wikimedia.org/wiki/File:Werkstatt_Werkzeuge_work_shop_tools_690038.jpg) | Igor Trepeshchenok | Public domain |
| 목공소 (`carpentry`) | [Carpenter and wheelwright from Borre (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Carpenter_and_wheelwright_from_Borre_(Unsplash).jpg) | manu schwendener manuschwendener | CC0 |
