# 캐릭터 그림을 webp 로 (2026-12-13)

브랜치 `perf/webp-textures` (main `78e4067` 에서 시작). 첫 로딩 줄이기(`docs/perf/2026-12-10-load`) 다음 단계.

## 요약

| 로딩 화면 동안 받는 양 | 전 | 후 |
|---|---|---|
| 남 캐릭터 | 2.56MB | **2.32MB** (-9%) |
| 여 캐릭터 | 2.60MB | **2.36MB** (-9%) |

받는 양은 `public/` 파일을 brotli(5)로 줄여 더한 값 (`tools/load-measure.mjs`, 앞 보고서와 같은 방법).

## 후보 셋을 먼저 쟀다

| 후보 | 줄어드는 양 (brotli 뒤) | 판단 |
|---|---|---|
| 캐릭터 그림 webp | 파일마다 약 0.18MB + 대체 색 그림 0.06MB, 로딩 화면에서 약 0.24MB | **이번에 함** |
| 캐릭터 옷 나누기 | 레인저 옷 약 0.31MB, 머리카락 4종 약 0.1MB 를 안 입으면 안 받을 수 있다 | 뒤로. 뼈대를 나눠 쓰게 다시 묶어야 해 크고 위험하다. NPC 가 여러 옷을 입어서 실제 절감은 더 작다 |
| 애니메이션 줄이기 | 0 | 22개 클립 모두 게임이 쓴다 |
| 다른 그림 17개 webp | 0.34MB → 0.23MB | 뒤로. 대부분 Kenney 색표(작은 PNG)이고 모델 안의 주소까지 바꿔야 한다 |
| 물고기 meshopt | 작다 (앞 보고서 3번) | 크기 재는 코드부터 고쳐야 한다 |

## 품질 고르기

캐릭터 빌드(`tools/build-characters`)는 원본 PNG(1024 로 줄인 것)에서 그림을 만든다. 원본과의 차이(PSNR, 클수록 원본에 가깝다)와 크기:

| 그림 | jpg 80 (지금) | webp 80 | **webp 85** | webp 90 |
|---|---|---|---|---|
| 농부 옷 | 78KB · 41.3dB | 38KB · 41.2dB | 47KB · 42.2dB | 65KB · 43.6dB |
| 레인저 옷 | 99KB · 39.0dB | 54KB · 39.1dB | 66KB · 40.2dB | 93KB · 41.6dB |
| 머리카락 1 | 67KB · 44.1dB | 29KB · 42.6dB | 37KB · 43.7dB | 51KB · 45.2dB |
| 남자 피부 | 42KB · 44.4dB | 19KB · 44.3dB | 24KB · 45.0dB | 33KB · 45.9dB |
| 여자 피부 | 43KB · 43.7dB | 19KB · 44.0dB | 24KB · 44.7dB | 34KB · 45.8dB |

- webp 85: 머리카락만 0.4dB 낮고 나머지는 지금보다 원본에 가깝다. 크기는 약 40% 작다
- 그래서 85

## 고친 것

- `tools/build-characters/build.mjs`: `textureCompress` 를 `webp` 85 로, 대체 색 그림도 webp 85 로. `EXT_texture_webp` 를 등록해 파일에 확장 표시가 남게 한다 (등록 안 하면 그림만 webp 이고 표시가 빠진다)
- `tools/build-characters/inspect.mjs`: 새 파일을 읽게 같은 확장 등록
- `src/game/data/characters.ts`: 대체 색 그림 주소 `.jpg` → `.webp`
- 다시 만들기 전에 지금 설정으로 빌드해 보니 파일이 바이트까지 같았다. 그래서 바뀐 건 그림뿐이다
- 그림만 바뀌어 도형·뼈대·애니메이션 검사(`npm run inspect`)는 그대로 통과

| 파일 (brotli 뒤) | 전 | 후 |
|---|---|---|
| male.glb | 1.465MB | 1.287MB (-12%) |
| female.glb | 1.506MB | 1.325MB (-12%) |
| peasant_alt | 0.070MB (jpg) | 0.042MB (webp) |
| ranger_alt | 0.086MB (jpg) | 0.054MB (webp) |

webp 는 iOS 14(2020) 이상 사파리, 모든 최신 크롬·삼성 인터넷에서 열린다. three.js `GLTFLoader` 는 `EXT_texture_webp` 를 기본으로 읽는다.

## 생김새 확인

꾸미기 화면 미리보기로 프리셋 4개(남·여, 농부·레인저, 기본·대체 색)를 찍었다 (`tools/character-shots.mjs`). 각 칸 왼쪽이 전, 오른쪽이 후. 페이지 오류 0.

![캐릭터 전후](characters.jpg)

- 테스트 1119개, 타입 검사 통과
