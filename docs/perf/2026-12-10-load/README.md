# 첫 로딩·다시 방문 측정 보고서 (2026-12-10)

브랜치 `perf/model-load` (main `9d4bf40` 에서 시작). 모델 압축을 할지 정하려고 받는 양을 재다가,
압축보다 효과가 큰 두 가지를 먼저 고쳤다. 압축은 물고기로 시범해 보고 하지 않기로 했다.

## 요약

| | 전 | 후 |
|---|---|---|
| 로딩 화면 동안 받는 양 (남 캐릭터) | 4.07MB | **2.56MB** (-37%) |
| 로딩 화면 동안 받는 양 (여 캐릭터) | 4.07MB | **2.60MB** (-36%) |
| 다시 방문할 때 서버에 "바뀌었나요?" 묻는 파일 | 240개 (전부) | 코드·모델·그림은 0 (간판 그림 2개 등만) |
| 모델 압축 (meshopt) | 안 함 | 안 함 (시범 뒤 보류, 아래 3번) |

받는 양은 Vercel 이 보내는 brotli 크기에 가깝게, `public/` 파일을 brotli(5)로 줄여서 더했다.

## 1. 로딩 화면은 내 캐릭터 파일만 기다린다

**문제**: 캐릭터 파일은 남·여 각 약 1.5MB(brotli 뒤)로 받는 양의 60% 다. 둘 다 시작할 때 받았다.
- `PlayerModel.tsx` 가 성별을 바꿀 때를 대비해 둘 다 미리 받았다
- 미리 받기를 빼도 NPC 가 둘 다 쓴다: 섬 요리사(남), 초원 정육점·농산물(남)·잡화점(여), 대장장이(남)

**고친 것** (`src/game/stores/loadingStore.ts`)
- 미리 받기는 꾸미기 화면을 열 때만 (성별을 바로 바꿔 볼 수 있게)
- NPC 는 내 캐릭터와 같은 성별이면 바로, 다르면 로딩 화면이 닫힌 뒤에 부른다 (`useNpcModelReady`)
- 그래서 다른 성별 NPC 는 게임 시작 뒤 조금 늦게 나타난다. 시작 자리(초원 160, -12)에서 상인 노점(x 126 부근)까지는 30m 넘게 떨어져 있다

**측정** (`tools/load-measure.mjs`, 헤드리스 Chrome, 개발 서버)

| 캐릭터 | 로딩 화면 동안 | 게임 시작 뒤 15초 안에 더 |
|---|---|---|
| 전: 남 | 171개 · 4.07MB (male, female 둘 다) | 0 |
| 전: 여 | 171개 · 4.07MB (둘 다) | 0 |
| 후: 남 | 170개 · 2.56MB (male) | female.glb 1.51MB |
| 후: 여 | 170개 · 2.60MB (female) | male.glb 1.47MB |

- 모두 받는 양은 같고, 로딩 화면이 기다리는 양이 준다
- "로딩 화면 동안"은 로딩 화면이 닫히기 시작한 순간(`loadingStore.done`)보다 먼저 받기 시작한 파일이다. 처음엔 글자가 사라질 때로 셌는데, 사라지는 0.7초 사이에 다른 성별 파일을 다 받아 버려 차이가 안 보였다
- 확인: 여자 캐릭터로 시작해 정육점(남) 앞에 가면 상인이 서 있다. 페이지 오류 0. 테스트 1116개 통과

원자료: `load-before.json`, `load-after.json`

## 2. 코드·모델 파일을 오래 캐시한다

**문제**: 배포 응답이 전부 `Cache-Control: public, max-age=0, must-revalidate` 였다 (코드 `/assets/` 포함).
다시 들어오면 파일마다 서버에 묻고 답을 기다린다.

헤드리스 Chrome 으로 배포 사이트를 폰 4G 정도(왕복 150ms, 1.5MB/s)로 흉내 내 잰 값:

| | 받은 양 | 묻기만 한 파일 | 마지막 파일까지 |
|---|---|---|---|
| 첫 방문 | 5.9MB | - | 10.1초 |
| 다시 방문 | 0.07MB | 240개 | **6.5초** |

받는 양은 거의 0 인데 6.5초가 걸린다. 코드가 모델을 부르고, 모델이 그림을 부르는 식으로 여러 번 이어서 묻기 때문이다.

**고친 것**
- `vercel.json`: `/assets/` (이름에 해시가 붙는 코드) 1년 캐시
- 모델·그림은 이름에 버전이 없어 그냥 오래 두면 고친 모델이 안 바뀐다. 그래서
  - 빌드할 때 `public/` 의 glb·png·jpg 마다 내용 지문(sha256 앞 8자)을 만든다 (`vite.config.ts` public-hashes 플러그인)
  - three.js 로더가 받는 주소에 `?v=지문` 을 붙인다 (`src/game/assetVersion.ts`, `DefaultLoadingManager.setURLModifier`).
    drei `useGLTF`·`useTexture`, 초원 `GLTFLoader` 가 모두 이 길로 받는다
  - `vercel.json`: `?v` 가 붙은 주소만 1년 캐시. 파일이 바뀌면 지문이 바뀌어 새 주소로 받는다
  - 게임 모듈이 읽히자마자 모델을 받기 시작해서(`useGLTF.preload`), `main.tsx` 맨 앞 import 에서 설치한다. 처음엔 App 뒤에 두어 69개가 지문 없이 나갔다
  - 개발 서버·테스트에선 지문 표가 비어 아무것도 안 바뀐다
- 빌드(`vite preview`)로 확인: 모델·그림 244개 중 242개에 지문, 오류 0. 남은 2개는 간판 그림(`/signs/`)으로 로더를 안 써서 예전처럼 묻는다

**아직 못 본 것**: 배포 서버가 `vercel.json` 대로 답하는지. 브랜치 미리보기는 Vercel 로그인 보호가 걸려 밖에서 못 열었다. main 에 합친 뒤 확인:
`curl -sI "https://seommaeul.vercel.app/models/fish/koi.glb?v=아무거나" | grep -i cache-control` → `max-age=31536000, immutable`

## 3. 모델 압축 (meshopt): 물고기 시범 뒤 보류

**전체 효과** (`tools/build-characters/measure-compress.mjs`, 원본은 안 바꾸고 메모리에서만)

| | 파일 | brotli(5) | brotli(11) |
|---|---|---|---|
| 지금 (209개) | 13.61MB | 4.93MB | 4.40MB |
| meshopt (`level: 'medium'`) | 7.31MB | 4.45MB | 4.21MB |

- 줄어드는 양 약 0.5MB(10%). Vercel 이 이미 brotli 로 보내서 파일 크기만큼 줄지 않는다
- 캐릭터 2개가 2.97MB 인데 이미 양자화돼 있어(빌드 때 `KHR_mesh_quantization`) 2.65MB 로만 준다
  - 여자 캐릭터 안: 도형 0.71MB · 그림(JPG 7장) 0.44MB · 애니메이션 0.33MB · JSON 0.02MB (brotli 뒤). 도형에 옷차림 21벌이 다 들어 있다
- 코덱스 의견: 209개 일괄 적용은 하지 말 것. 이득에 비해 로더·좌표 처리 회귀 위험이 크다. 물고기만 따로 시범해 볼 만하다

**물고기 23개 시범** (`tools/fish-thumbs.mjs`: 어종 36개 도감 사진을 픽셀 비교)
- 아무것도 안 바꾸고 두 번 찍으면 35종이 픽셀까지 같다 (멸치떼만 무리 배치가 무작위라 다르다)
- meshopt 로 압축하면 36종 전부 달라졌다. 물고기가 점처럼 작아졌다

| 압축 전 | meshopt 압축 |
|---|---|
| ![전](fish-before.png) | ![압축](fish-meshopt.png) |

- 원인: meshopt 는 위치 좌표를 짧은 정수로 줄이고 원래 크기로 되돌리는 배율을 따로 둔다. 뼈대가 있는 모델은 그 배율이 뼈대(`inverseBindMatrices`)로 간다.
  게임은 물고기 크기를 지오메트리로만 재서(`modelBounds.ts` restBox, `fishAppearance.ts`) 아주 크다고 보고 확 줄였다
- 위치만 빼고 줄이면 사진은 그대로지만, 받는 양이 1.112MB → 1.079MB 로 33KB 만 준다. 압축 효과는 거의 위치 좌표에서 나온다
- 그래서 보류. 하려면 크기 재는 코드가 뼈대 배율까지 따지게 먼저 고치고, 같은 사진 비교로 확인한다

## 도구

- `tools/load-measure.mjs`: 캐릭터(남·여)마다 로딩 화면 동안·게임 시작 뒤 받은 파일과 양
- `tools/game-page.mjs`: `openGame(주소, 화면, { preset })` 캐릭터 고르기, `filesAtStart` 로딩이 닫힌 순간까지 받은 파일
- `tools/fish-thumbs.mjs`: 모든 어종 도감 사진 저장, 기준 폴더와 픽셀 비교 (모델 파일 바꾸기 전후)
- `tools/build-characters/measure-compress.mjs`: 모델 209개 meshopt 압축 효과 (brotli 뒤 크기)
