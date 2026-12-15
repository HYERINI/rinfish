# 시작할 때 안 보이는 곳의 모델은 나중에 받기 (2026-12-14)

브랜치 `perf/lazy-zones` (main `78e4067` 에서 시작). 캐릭터 그림 webp(`perf/webp-textures`)와 따로 갈라서, 측정값은 jpg 캐릭터 기준이다.

## 요약

| 로딩 화면 동안 받는 것 | 전 | 후 |
|---|---|---|
| 초원에서 시작 (처음 시작·남) | 170개 · 2.56MB | **114개 · 2.22MB** (-13%) |
| 초원에서 시작 (여) | 170개 · 2.60MB | **114개 · 2.26MB** (-13%) |
| 섬에서 시작 (남) | 170개 · 2.56MB | **154개 · 2.38MB** (-7%) |

- 받는 양은 `public/` 파일을 brotli(5)로 줄여 더한 값 (`tools/load-measure.mjs`)
- 나머지는 로딩 화면이 닫힌 뒤 15초 안에 다 받는다. 전후 모두 받는 파일은 같고, 섬 어항의 "동굴" 꾸밈 바위 2개만 그 꾸밈을 고를 때로 미뤄졌다 (예전엔 안 쓰는데도 미리 받았다)
- 두 작업을 합치면 초원에서 시작할 때 약 2.0MB 가 된다 (webp 로 캐릭터 파일 -0.24MB)

## 무엇을 미뤘나

장소별로 로딩 화면 동안 받던 것 (brotli 뒤, 남 캐릭터 기준):

| 묶음 | 양 | 처리 |
|---|---|---|
| 캐릭터 | 1.62MB | 그대로 (내 캐릭터) |
| 초원 (은지 마을·자연·음식·동물) | 약 0.43MB | 초원에서 시작하면 그대로. 섬에서 시작하면 **동물만** 미룸 |
| 섬 시설·장식 (Kenney) | 약 0.33MB | 초원에서 시작하면 **미룸** |
| 광산 안 | 일부 | 늘 **미룸** (시작은 늘 땅 위) |

- 초원 건물·땅은 은지 코드(`meadow/vendor`)가 충돌체와 같이 만든다. 나누려면 크게 고쳐야 해서 이번엔 안 건드렸다
- 섬과 초원은 130m 넘게 떨어져 있어, 시작할 때 다른 땅은 멀리 작게 보이거나 안 보인다

## 어떻게

- `src/game/stores/loadingStore.ts` `useLandModelsReady(land)`: 시작하는 땅이면 바로, 아니면 로딩 화면이 닫힌 뒤 true. 시작하는 땅은 Game 이 자리를 고를 때와 같은 검증(`normalizePlace`)으로 정한다
- `src/game/scene/DeferModels.tsx`
  - `<DeferModels ready>`: 안의 **모델만** ready 전엔 받지도 그리지도 않는다. 충돌체·E 감지 상자는 바로 있다 (시설을 통째로 미루면 충돌체도 빠진다)
  - `<Deferred>`: 모델을 그리는 컴포넌트(Prop, ModelInstances, Visitor, 어항 구경꾼, FishModel, 광산 MineModel·OreGems)가 감싼다. 미루는 구역 밖이면 전과 같고, 안이면 받는 동안 그 모델만 비운다 (위쪽 Suspense 까지 올라가 시설 전체가 잠깐 빠지지 않게)
- `World.tsx`: 섬 시설·장식을 `DeferModels ready={섬}` 로, 동물은 초원 땅일 때만 그린다. `Mine.tsx`: 땅속 세 층을 `DeferModels ready={로딩 끝}` 로
- 모듈을 읽자마자 받던 미리 받기를 뺐다: 시설 전체(`preloadFacilityAssets`), 섬 장식(`preloadDecorAssets`), 동물. 곡괭이만 남겼다 (손에 들 때 처음 그려져, 그때 받으면 위쪽이 잠깐 빈다)
- 어항 화면(`AquariumView`)도 꾸밈 모델을 미리 받지 않게 되어, 받는 동안 그 모델만 비우게 했다

## 확인

- 초원에서 시작해 섬으로 순간이동: 판매함·장비점·나무·바위가 다 있다. 페이지 오류 0

  ![섬](island-after-teleport.jpg)

- 광산 점검(`tools/mine-check.mjs`) 12개 모두 통과: 들어가기·캐기·나오기. 안쪽 모델도 다 있다

  ![광산 안](mine-inside.jpg)

- 테스트 1119개, 타입 검사, 린트 통과

## 도구

- `tools/load-measure.mjs`: 섬에서 시작하는 경우를 더했다
- `tools/game-page.mjs`: `openGame(주소, 화면, { preset, place })` 시작 자리 고르기. 기다리는 시간 `WAIT_MS` 환경 변수
- 주의: 개발 서버 두 개(예: main 작업 폴더와 이 폴더)를 같은 `node_modules` 로 동시에 띄우면 의존성 캐시(`node_modules/.vite`)를 서로 다시 만들어, 한쪽 게임이 아무것도 안 받고 로딩 화면에 멈춘다. 하나씩 띄우거나 `--force` 로 다시 띄운다

원자료: `load-before.json`, `load-after.json`
