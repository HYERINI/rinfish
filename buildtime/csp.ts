/**
 * 게임 페이지의 내용 보안 정책(CSP). 빌드할 때 index.html 의 <meta> 로 들어간다 (vite.config.ts 의 cspMeta).
 * 허락한 곳의 코드만 돌게 해서, 누가 페이지에 스크립트를 끼워 넣더라도(XSS) 돌지 않게 하고 저장소의 로그인 세션을 밖으로 못 보내게 한다.
 * 방 서버 주소는 빌드 환경 변수(VITE_ROOM_SERVER)에서 받아 넣는다: 주소가 바뀌어도 정책과 어긋나지 않는다.
 * 줄마다 왜 필요한지는 tools/csp-check.mjs 로 하나씩 빼 보며 확인했다 (docs/security/2026-12-21-csp/README.md)
 */
export function contentSecurityPolicy(roomServer?: string | null): string {
  const room = roomOrigins(roomServer)
  return [
    // 따로 적지 않은 것은 같은 서버에서만
    ["default-src", "'self'"],
    // 코드는 같은 서버의 파일만 (글로 끼워 넣은 스크립트와 eval 은 막힌다). wasm-unsafe-eval: 물리 엔진(rapier) wasm 을 돌리는 데 필요
    ["script-src", "'self'", "'wasm-unsafe-eval'"],
    // 화면 요소가 style 속성으로 꾸며져 있고(React 의 style, index.html 의 임시 화면) 코드가 <style> 을 끼워 넣는 곳도 있어 필요하다
    ["style-src", "'self'", "'unsafe-inline'"],
    // blob: 은 모델(glb) 안에 든 그림을 three.js 가 꺼내 쓸 때, data: 는 three.js 가 WebP 를 읽을 수 있는지 작은 그림으로 시험할 때 (없으면 캐릭터 모델을 못 연다)
    ["img-src", "'self'", "blob:", "data:"],
    // 같은 서버 + 방 서버(저장·로그인은 https, 같이 하기는 wss). blob: 은 three.js 가 모델 안 그림을 fetch 로 읽을 때
    ["connect-src", "'self'", "blob:", ...room],
    ["object-src", "'none'"],
    // <base> 를 끼워 넣어 코드 주소를 딴 곳으로 돌리지 못하게
    ["base-uri", "'self'"],
    // 게임에는 다른 곳으로 보내는 폼이 없다
    ["form-action", "'self'"],
  ]
    .map((d) => d.join(' '))
    .join('; ')
}

/** 방 서버 주소(wss://… 또는 ws://…)에서 CSP 에 적을 두 주소: 저장·로그인용 http(s) 와 같이 하기용 ws(s) */
export function roomOrigins(roomServer?: string | null): string[] {
  if (!roomServer) return []
  let url: URL
  try {
    url = new URL(roomServer)
  } catch {
    throw new Error(`VITE_ROOM_SERVER 가 주소 모양이 아니다: ${roomServer}`)
  }
  if (url.protocol !== 'wss:' && url.protocol !== 'ws:') throw new Error(`VITE_ROOM_SERVER 는 wss:// 또는 ws:// 로 시작해야 한다: ${roomServer}`)
  const secure = url.protocol === 'wss:'
  return [`${secure ? 'https' : 'http'}://${url.host}`, `${secure ? 'wss' : 'ws'}://${url.host}`]
}
