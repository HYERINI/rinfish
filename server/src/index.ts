import type { Env } from './room'
import { HUB_TOKEN_MAX, bearerSession, formatSession, hubKeys, hubObjectName, hubOrigin, sha256Hex, verifyHubToken } from './hubAuth'
import { HUB_LOGIN_PATH, HUB_LOGOUT_PATH, HUB_SESSION_HEADER } from './save'
import { allowOrigin, bearerCode, contentTooLarge, readLimited, saveObjectName } from './saveRules'

export { Room } from './room'
export { Save } from './save'

function withCors(res: Response, origin: string | null): Response {
  const out = new Response(res.body, res)
  out.headers.set('Vary', 'Origin')
  if (origin) {
    out.headers.set('Access-Control-Allow-Origin', origin)
    out.headers.set('Access-Control-Allow-Methods', 'GET, PUT, POST, OPTIONS')
    out.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    out.headers.set('Access-Control-Max-Age', '86400')
  }
  return out
}

/** 남용 막기: IP 마다 1분에 60번 (바인딩이 없는 곳에서는 건너뛴다). 넘었으면 true */
async function tooMany(request: Request, env: Env): Promise<boolean> {
  if (!env.SAVE_LIMIT) return false
  const { success } = await env.SAVE_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' })
  return !success
}

/**
 * 누구의 Save 객체인지와, 그 객체에 넘길 세션 비밀값. Bearer hub.… 는 허브 계정(객체가 세션을 확인한다), 아니면 복구 코드.
 * 모양이 틀리면 null
 */
async function whoseSave(header: string | null): Promise<{ name: string; secret: string | null } | null> {
  const session = bearerSession(header)
  if (session) return { name: hubObjectName(session.sub), secret: session.secret }
  const code = bearerCode(header)
  return code ? { name: await saveObjectName(code), secret: null } : null
}

/** /save: 진행 저장 (복구 코드 또는 허브 계정별 Save 객체) */
async function save(request: Request, env: Env): Promise<Response> {
  const origin = allowOrigin(request.headers.get('Origin'))
  if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), origin)
  if (await tooMany(request, env)) return withCors(Response.json({}, { status: 429 }), origin)
  // 큰 본문은 읽기 전에 거절한다 (길이를 속여도 Save 객체가 한도까지만 읽는다)
  if (contentTooLarge(request.headers.get('Content-Length'))) return withCors(Response.json({}, { status: 413 }), origin)
  const who = await whoseSave(request.headers.get('Authorization'))
  if (!who) return withCors(Response.json({}, { status: 401 }), origin)
  // 세션 머리말은 여기서만 정한다: 브라우저가 보낸 것은 지우고, 허브 계정일 때만 붙인다
  const inner = new Request(request)
  inner.headers.delete(HUB_SESSION_HEADER)
  if (who.secret !== null) inner.headers.set(HUB_SESSION_HEADER, who.secret)
  return withCors(await env.SAVE.get(env.SAVE.idFromName(who.name)).fetch(inner), origin)
}

/**
 * /hub/login: 로비가 붙여 준 hub_token 을 확인하고 이 서버의 세션을 준다 (POST { token }).
 * 토큰이 틀렸거나 이미 썼으면 401 (브라우저는 손님으로 간다). 로비 출처 설정(HUB_ORIGIN)이 없으면 404
 */
async function hubLogin(request: Request, env: Env): Promise<Response> {
  const origin = allowOrigin(request.headers.get('Origin'))
  if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), origin)
  if (request.method !== 'POST') return withCors(Response.json({}, { status: 405 }), origin)
  const hub = hubOrigin(env.HUB_ORIGIN)
  const gameId = (env.HUB_GAME_ID ?? '').trim()
  if (!hub || !gameId) return withCors(Response.json({}, { status: 404 }), origin)
  if (await tooMany(request, env)) return withCors(Response.json({}, { status: 429 }), origin)
  const text = await readLimited(request.body, HUB_TOKEN_MAX + 64)
  let token: unknown
  try {
    token = (JSON.parse(text ?? '') as { token?: unknown } | null)?.token
  } catch {
    token = null
  }
  if (typeof token !== 'string') return withCors(Response.json({}, { status: 400 }), origin)
  const user = await verifyHubToken(token, { origin: hub, gameId, keys: hubKeys(hub) })
  if (!user) return withCors(Response.json({}, { status: 401 }), origin)
  // 계정의 Save 객체가 토큰을 한 번만 받아 주고 세션을 만든다 (토큰 원문은 넘기지 않는다)
  const made = await env.SAVE.get(env.SAVE.idFromName(hubObjectName(user.sub))).fetch(
    new Request(`https://save${HUB_LOGIN_PATH}`, { method: 'POST', body: JSON.stringify({ tokenHash: await sha256Hex(token), tokenExp: user.exp }) }),
  )
  if (!made.ok) return withCors(Response.json({}, { status: 401 }), origin)
  const { secret } = await made.json<{ secret: string }>()
  return withCors(Response.json({ session: formatSession(user.sub, secret), sub: user.sub, name: user.name }), origin)
}

/**
 * /hub/logout: 이 브라우저의 세션을 끊는다 (POST, Authorization: Bearer hub.…). 끊은 뒤 그 세션으로는 저장을 읽고 쓸 수 없다.
 * 세션 모양이 아니면 401, 이미 끊긴 세션이어도 204. 계정의 저장과 다른 기기의 세션은 그대로다
 */
async function hubLogout(request: Request, env: Env): Promise<Response> {
  const origin = allowOrigin(request.headers.get('Origin'))
  if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), origin)
  if (request.method !== 'POST') return withCors(Response.json({}, { status: 405 }), origin)
  if (await tooMany(request, env)) return withCors(Response.json({}, { status: 429 }), origin)
  const session = bearerSession(request.headers.get('Authorization'))
  if (!session) return withCors(Response.json({}, { status: 401 }), origin)
  const done = await env.SAVE.get(env.SAVE.idFromName(hubObjectName(session.sub))).fetch(
    new Request(`https://save${HUB_LOGOUT_PATH}`, { method: 'POST', headers: { [HUB_SESSION_HEADER]: session.secret } }),
  )
  return withCors(new Response(null, { status: done.status }), origin)
}

/** /rooms/<방 id 32자> 는 그 방(Durable Object)으로, /save 는 진행 저장으로, /hub/login·/hub/logout 은 허브 로그인·로그아웃으로 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname
    if (path === '/save') return save(request, env)
    if (path === '/hub/login') return hubLogin(request, env)
    if (path === '/hub/logout') return hubLogout(request, env)
    const match = path.match(/^\/rooms\/([0-9a-f]{32})$/)
    if (!match) return new Response('not found', { status: 404 })
    return env.ROOM.get(env.ROOM.idFromName(match[1])).fetch(request)
  },
} satisfies ExportedHandler<Env>
