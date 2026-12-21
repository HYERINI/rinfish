# 내용 보안 정책(CSP) 붙이기 (2026-12-21)

## 왜

허브 로그인 세션은 브라우저 저장소(localStorage)에 있다. 누가 게임 페이지 안에서 스크립트를 한 번이라도 돌리면(XSS) 그 값을 읽어 밖으로 보낼 수 있고, 세션은 60일 동안 통한다. 지금까지 사이트에는 이를 막는 정책이 없었다.

CSP 는 "이 페이지에서 돌아도 되는 코드와 나가도 되는 곳"을 브라우저에 알려 준다. 스크립트를 끼워 넣는 데 성공해도 돌지 않게 하고, 돌더라도 값을 밖으로 못 보내게 하는 두 번째 겹이다. 끼워 넣을 틈 자체를 없애 주지는 않는다.

## 정책

`buildtime/csp.ts` 가 만들고, 빌드할 때 `vite.config.ts` 의 `cspMeta` 가 `index.html` 의 `<meta>` 로 넣는다.

| 줄 | 값 | 까닭 |
|---|---|---|
| `default-src` | `'self'` | 따로 적지 않은 것은 같은 서버에서만 |
| `script-src` | `'self' 'wasm-unsafe-eval'` | 코드는 같은 서버 파일만. 끼워 넣은 스크립트와 `eval` 은 막힌다 |
| `style-src` | `'self' 'unsafe-inline'` | 화면이 `style` 속성으로 꾸며져 있다 |
| `img-src` | `'self' blob: data:` | three.js 가 모델 안 그림을 꺼내 쓸 때 |
| `connect-src` | `'self' blob:` + 방 서버 (`https`, `wss`) | 저장·로그인·같이 하기 |
| `object-src` | `'none'` | 플러그인 없음 |
| `base-uri` | `'self'` | `<base>` 를 끼워 넣어 코드 주소를 돌리지 못하게 |
| `form-action` | `'self'` | 다른 곳으로 보내는 폼 없음 |

### 서버 헤더가 아니라 `<meta>` 인 까닭

방 서버 주소는 빌드 환경 변수(`VITE_ROOM_SERVER`)다. `vercel.json` 헤더에 적으면 주소를 저장소에 한 번 더 적어야 하고, 둘이 어긋나면 저장과 같이 하기가 조용히 막힌다. 빌드할 때 같은 변수에서 만들면 어긋날 수 없다. 변수가 주소 모양이 아니면 빌드가 멈춘다.

`<meta>` 로는 `frame-ancestors`(다른 사이트가 게임을 틀 안에 넣지 못하게)를 걸 수 없다. 이번에는 넣지 않았다.

개발 서버(`npm run dev`)에는 정책을 넣지 않는다. Vite 가 고친 코드를 바로 끼워 넣는 방식이 이 정책에 막힌다.

## 줄마다 빼 보기

`tools/csp-check.mjs` 는 `POLICY` 환경 변수로 정책을 바꿔 돌릴 수 있다. 허락을 하나씩 빼고 빌드한 게임을 돌린 결과다.

| 뺀 것 | 결과 | 결론 |
|---|---|---|
| `'wasm-unsafe-eval'` | 물리 엔진 wasm 을 못 돌려 로딩에서 멈춤 | 필요 |
| style 의 `'unsafe-inline'` | `style` 속성과 `<style>` 끼워 넣기가 막힘 | 필요 |
| img 의 `data:` | three.js 의 WebP 시험이 막혀 캐릭터 모델을 못 엶 | 필요 |
| img 의 `blob:` | Chrome 에서는 막힌 것 없음 | 남겨 둠 (아래) |
| connect 의 `blob:` | 모델 안 그림 읽기가 막힘 (14건) | 필요 |
| connect 의 `data:` | 막힌 것 없음 | 뺌 |
| `worker-src blob:` | 막힌 것 없음 | 줄을 뺌 |
| 방 서버 | `/save` 요청이 막힘 | 필요 |

img 의 `blob:` 은 Chrome 에서 쓰이지 않았다. three.js 는 오래된 Safari·Firefox 에서 모델 안 그림을 `<img>` 로 읽는데, 그 경우를 직접 돌려 보지 못해 남겨 두었다.

## 확인

`VITE_ROOM_SERVER=ws://127.0.0.1:8797 npm run build` → `node tools/serve-dist.mjs dist 5300` → `node tools/csp-check.mjs` : 14개 모두 통과 ([check.txt](check.txt)).

- 게임: 혼자 하기로 들어가 측정 자리 6곳을 도는 동안 정책에 막힌 것 0, 페이지 오류 0
- 막아야 할 것: 끼워 넣은 `<script>`, `onerror=` 속성, `eval`·`new Function`·글자 타이머, 다른 서버의 스크립트 파일, 다른 서버로 `fetch`·웹소켓·그림 주소로 값 보내기 → 모두 막힘

### 확인하지 못한 것

- 같이 하기(웹소켓)와 허브 로그인을 정책이 걸린 빌드에서 실제 서버와 끝까지 해 보지 않았다. 정책이 방 서버 주소를 허락하는 것과, 그 주소로 가는 `/save` 요청이 막히지 않는 것까지만 봤다
- Chrome 만 돌렸다. Safari·Firefox 는 돌려 보지 않았다
- 측정 자리 6곳 밖(광산, 가게 창 등)에서만 쓰는 것이 있다면 놓쳤을 수 있다. 배포 뒤 브라우저 콘솔에 `Content Security Policy` 오류가 보이면 그 줄을 `buildtime/csp.ts` 에 더한다

## 남은 것

- `style-src 'unsafe-inline'`: 스타일 끼워 넣기는 막지 못한다. 코드 실행보다 피해가 훨씬 작아 두었다
- 세션 수명 60일, 기기 목록 없음은 그대로다
