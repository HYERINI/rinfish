// 로컬 방 서버의 허브 로그인 확인 (docs/hub/game-entry-contract.md v4 "로그인 연동"): 가짜 로비(공개키만 내주는 서버)를 띄우고
// 서명한 토큰으로 로그인 → 세션으로 저장·읽기 → 같은 토큰 두 번째 거절 → 틀린 토큰(서명·aud·iss·만료·알고리즘) 거절 → 세션 위조 거절 → 로그아웃.
// 준비: npx wrangler dev --config server/wrangler.toml --port 8797 --var HUB_ORIGIN:http://127.0.0.1:8791 --var HUB_GAME_ID:rinfish
// 사용: node tools/hub-login-smoke.mjs [http://127.0.0.1:8797] [가짜 로비 포트 8791]
import { createServer } from 'node:http'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'

const base = process.argv[2] ?? 'http://127.0.0.1:8797'
const hubPort = Number(process.argv[3] ?? 8791)
const HUB = `http://127.0.0.1:${hubPort}`
const GAME = 'rinfish'
const origin = 'http://127.0.0.1:5190'

const lobby = await generateKeyPair('ES256')
const stranger = await generateKeyPair('ES256')
const rsa = await generateKeyPair('RS256')
const jwks = { keys: [{ ...(await exportJWK(lobby.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' }, { ...(await exportJWK(rsa.publicKey)), kid: 'k2', alg: 'RS256', use: 'sig' }] }
let jwksHits = 0
const hub = createServer((req, res) => {
  if (req.url !== '/.well-known/jwks.json') return res.writeHead(404).end()
  jwksHits++
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(jwks))
})
await new Promise((r) => hub.listen(hubPort, '127.0.0.1', r))

const now = () => Math.floor(Date.now() / 1000)
let seq = 0
function token(over = {}) {
  const jwt = new SignJWT({ name: over.name ?? '철수' })
    .setProtectedHeader({ alg: over.alg ?? 'ES256', kid: over.kid ?? 'k1' })
    .setIssuer(over.iss ?? HUB)
    .setAudience(over.aud ?? GAME)
    .setSubject(over.sub ?? 'u_smoke')
    .setIssuedAt(over.iat ?? now())
    .setJti(`j${Date.now()}-${seq++}`)
  if (over.exp !== null) jwt.setExpirationTime(over.exp ?? now() + 60)
  return jwt.sign((over.key ?? lobby).privateKey)
}
const login = (body, o = origin) => fetch(`${base}/hub/login`, { method: 'POST', headers: { Origin: o, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const save = (method, session, body, extra = {}) =>
  fetch(`${base}/save`, { method, headers: { Authorization: `Bearer ${session}`, Origin: origin, 'Content-Type': 'application/json', ...extra }, body: body && JSON.stringify(body) })
const assert = (ok, label) => {
  console.log(ok ? 'OK  ' : 'FAIL', label)
  if (!ok) process.exitCode = 1
}
const data = (coins) => ({ state: { coins }, version: 5 })

try {
  // 계정마다 저장이 따로라, 돌릴 때마다 새 계정으로 한다
  const sub = `u_smoke_${Date.now()}`
  const t1 = await token({ sub })
  const r1 = await login({ token: t1 })
  const b1 = await r1.json()
  assert(r1.status === 200 && b1.sub === sub && b1.name === '철수' && /^hub\.[\w-]+\.[\w-]{43}$/.test(b1.session), `로비가 서명한 토큰 → 세션 (${r1.status})`)
  assert(r1.headers.get('access-control-allow-origin') === origin, '로그인 응답에 CORS 허용 머리말')
  assert((await login({ token: t1 })).status === 401, '같은 토큰을 두 번째 쓰면 401')

  assert((await save('GET', b1.session)).status === 404, '세션으로 읽기: 처음엔 404')
  const put = await save('PUT', b1.session, { baseRev: 0, data: data(7) })
  assert(put.status === 200 && (await put.json()).rev === 1, '세션으로 저장 → 1번')
  const got = await (await save('GET', b1.session)).json()
  assert(got.rev === 1 && got.data.state.coins === 7, '세션으로 읽기 → 저장한 진행')
  const stale = await save('PUT', b1.session, { baseRev: 0, data: data(1) })
  assert(stale.status === 409, '낡은 번호 → 409 (복구 코드 저장과 같은 규칙)')

  // 다른 기기에서 또 로그인: 같은 계정의 저장이 보이고, 앞 세션도 그대로 통한다
  const r2 = await login({ token: await token({ sub }) })
  const b2 = await r2.json()
  assert(r2.status === 200 && b2.session !== b1.session, '새 토큰 → 다른 세션')
  assert((await (await save('GET', b2.session)).json()).data?.state.coins === 7, '새 세션으로도 같은 계정의 진행')
  assert((await save('GET', b1.session)).status === 200, '앞 세션도 그대로 통한다')

  // 세션 위조
  const [, subPart, secret] = b1.session.split('.')
  const flipped = secret.slice(0, -1) + (secret.at(-1) === 'A' ? 'B' : 'A')
  assert((await save('GET', `hub.${subPart}.${flipped}`)).status === 401, '비밀값이 한 글자 다른 세션 → 401')
  const otherSub = Buffer.from('u_someone_else').toString('base64url')
  assert((await save('GET', `hub.${otherSub}.${secret}`)).status === 401, '내 비밀값에 남의 계정 ID 를 붙인 세션 → 401')
  assert((await save('PUT', `hub.${otherSub}.${secret}`, { baseRev: 0, data: data(1) })).status === 401, '남의 계정에 쓰기 → 401')
  assert((await save('GET', `hub.${subPart}`)).status === 401, '모양이 틀린 세션 → 401')
  // 안쪽 머리말을 브라우저가 보내도 서버가 지운다: 복구 코드 요청은 그대로 복구 코드 저장으로 간다
  const ALPHA = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
  const code = Array.from({ length: 20 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('')
  assert((await save('GET', code, undefined, { 'X-Hub-Session': secret })).status === 404, '복구 코드 요청에 세션 머리말을 끼워도 복구 코드 저장(404)')
  assert((await save('GET', code)).status === 404, '복구 코드 저장은 예전 그대로 (손님)')

  // 틀린 토큰은 모두 401
  assert((await login({ token: 'abc' })).status === 401, '엉터리 토큰 → 401')
  const t = await token({ sub })
  const at = t.lastIndexOf('.') + 5
  assert((await login({ token: t.slice(0, at) + (t[at] === 'A' ? 'B' : 'A') + t.slice(at + 1) })).status === 401, '글자 하나를 바꾼 토큰 → 401')
  assert((await login({ token: await token({ sub, key: stranger }) })).status === 401, '다른 키로 서명한 토큰 → 401')
  assert((await login({ token: await token({ sub, aud: 'snake-race' }) })).status === 401, '다른 게임용 토큰(aud) → 401')
  assert((await login({ token: await token({ sub, iss: 'https://evil.example' }) })).status === 401, '다른 발급처(iss) → 401')
  assert((await login({ token: await token({ sub, iat: now() - 200, exp: now() - 120 }) })).status === 401, '2분 지난 토큰 → 401')
  assert((await login({ token: await token({ sub, exp: null }) })).status === 401, 'exp 없는 토큰 → 401')
  assert((await login({ token: await token({ sub, key: rsa, alg: 'RS256', kid: 'k2' }) })).status === 401, 'ES256 이 아닌 토큰 → 401')
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  assert((await login({ token: `${b64({ alg: 'none' })}.${b64({ iss: HUB, aud: GAME, sub, exp: now() + 60 })}.` })).status === 401, 'alg none → 401')
  assert((await login({ token: await token({ sub, exp: now() - 20, iat: now() - 80 }) })).status === 200, '만료 뒤 30초 안(시계 오차)은 통한다')

  // 로그아웃: 그 세션만 끊긴다. 계정의 진행과 다른 기기의 세션은 그대로
  const logout = (session, method = 'POST', o = origin) => fetch(`${base}/hub/logout`, { method, headers: { Origin: o, ...(session && { Authorization: `Bearer ${session}` }) } })
  const b2Secret = b2.session.split('.')[2]
  const b2Flipped = b2Secret.slice(0, -1) + (b2Secret.at(-1) === 'A' ? 'B' : 'A')
  assert((await logout(`hub.${subPart}.${b2Flipped}`)).status === 204 && (await save('GET', b2.session)).status === 200, '비밀값이 한 글자 다른 로그아웃은 아무것도 못 끊는다')
  assert((await logout(`hub.${otherSub}.${b2Secret}`)).status === 204 && (await save('GET', b2.session)).status === 200, '남의 계정 ID 를 붙인 로그아웃도 못 끊는다')
  const out = await logout(b1.session)
  assert(out.status === 204 && out.headers.get('access-control-allow-origin') === origin, `로그아웃 → 204 (${out.status})`)
  assert((await save('GET', b1.session)).status === 401, '로그아웃한 세션으로 읽기 → 401')
  assert((await save('PUT', b1.session, { baseRev: 1, data: data(9) })).status === 401, '로그아웃한 세션으로 쓰기 → 401')
  const kept = await save('GET', b2.session)
  assert(kept.status === 200 && (await kept.json()).data?.state.coins === 7, '다른 기기의 세션은 그대로 통하고 계정의 진행도 그대로')
  assert((await logout(b1.session)).status === 204, '같은 세션을 또 로그아웃해도 204')
  assert((await logout(null)).status === 401 && (await logout('abc')).status === 401, '세션 없이, 모양이 틀린 값으로 로그아웃 → 401')
  assert((await logout(b2.session, 'GET')).status === 405, '로그아웃 GET → 405')
  const preOut = await fetch(`${base}/hub/logout`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' } })
  assert(preOut.status === 204 && /authorization/i.test(preOut.headers.get('access-control-allow-headers') ?? ''), '로그아웃 OPTIONS 미리 요청에 Authorization 허용')
  // 로그아웃한 뒤에도 로비로 다시 들어오면 새 세션을 받는다
  const r3 = await login({ token: await token({ sub }) })
  const b3 = await r3.json()
  assert(r3.status === 200 && (await (await save('GET', b3.session)).json()).data?.state.coins === 7, '로그아웃 뒤 다시 로그인 → 새 세션으로 같은 진행')

  // 요청 모양
  assert((await login({})).status === 400, '토큰 없이 → 400')
  assert((await login({ token: 7 })).status === 400, '토큰이 글자가 아니면 → 400')
  assert((await fetch(`${base}/hub/login`, { headers: { Origin: origin } })).status === 405, 'GET → 405')
  const pre = await fetch(`${base}/hub/login`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } })
  assert(pre.status === 204 && /POST/.test(pre.headers.get('access-control-allow-methods') ?? ''), 'OPTIONS 미리 요청에 POST 허용')
  const evil = await login({ token: await token({ sub }) }, 'https://evil.example')
  assert(evil.headers.get('access-control-allow-origin') === null, '다른 주소에는 CORS 허용 안 함')
  assert(jwksHits >= 1 && jwksHits <= 4, `공개키는 받아 두고 다시 쓴다 (받은 횟수 ${jwksHits})`)
} finally {
  hub.close()
}
