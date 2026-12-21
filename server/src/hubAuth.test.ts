import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWK, type JWTVerifyGetKey } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'
import { NO_HUB_STATE, SESSION_MAX, SESSION_MS, bearerSession, formatSession, hubObjectName, hubOrigin, loginHub, logoutHub, makeSecret, sessionAlive, verifyHubToken } from './hubAuth'

const HUB = 'https://lobby.example'
const GAME = 'rinfish'
const NOW = new Date('2026-12-16T03:00:00Z')
const sec = (d: Date) => Math.floor(d.getTime() / 1000)

type Key = Awaited<ReturnType<typeof generateKeyPair>>
let lobby: Key
let stranger: Key
let rsa: Key
let keys: JWTVerifyGetKey

beforeAll(async () => {
  lobby = await generateKeyPair('ES256')
  stranger = await generateKeyPair('ES256')
  rsa = await generateKeyPair('RS256')
  const jwk = async (k: Key, kid: string, alg: string): Promise<JWK> => ({ ...(await exportJWK(k.publicKey)), kid, alg, use: 'sig' })
  // 로비가 공개한 키 (RS256 키는 "다른 알고리즘 거부" 를 보려고 넣었다)
  keys = createLocalJWKSet({ keys: [await jwk(lobby, 'k1', 'ES256'), await jwk(rsa, 'k2', 'RS256')] })
})

/** 로비가 만든 것 같은 토큰. over 로 클레임·키·알고리즘을 바꾼다 */
function token(over: { claims?: Record<string, unknown>; key?: Key; alg?: string; kid?: string; iss?: string | null; aud?: string | null; sub?: string | null; exp?: number | null } = {}) {
  const jwt = new SignJWT({ name: '철수', ...over.claims }).setProtectedHeader({ alg: over.alg ?? 'ES256', kid: over.kid ?? 'k1' }).setIssuedAt(sec(NOW)).setJti('j1')
  if (over.iss !== null) jwt.setIssuer(over.iss ?? HUB)
  if (over.aud !== null) jwt.setAudience(over.aud ?? GAME)
  if (over.sub !== null) jwt.setSubject(over.sub ?? 'u_7f3k2m9x')
  if (over.exp !== null) jwt.setExpirationTime(over.exp ?? sec(NOW) + 60)
  return jwt.sign((over.key ?? lobby).privateKey)
}
const verify = (t: string, now = NOW) => verifyHubToken(t, { origin: HUB, gameId: GAME, keys, now })

describe('verifyHubToken', () => {
  it('로비가 서명한 토큰이면 계정 ID 와 이름을 준다', async () => {
    expect(await verify(await token())).toEqual({ sub: 'u_7f3k2m9x', name: '철수', exp: sec(NOW) + 60 })
  })

  it('이름이 없거나 글자가 아니면 이름만 비운다', async () => {
    expect((await verify(await token({ claims: { name: 7 } })))?.name).toBeNull()
  })

  it('글자 하나를 바꾸면 거부한다', async () => {
    const t = await token()
    const at = t.lastIndexOf('.') + 5
    expect(await verify(t.slice(0, at) + (t[at] === 'A' ? 'B' : 'A') + t.slice(at + 1))).toBeNull()
    const [h, p, s] = t.split('.')
    const forged = btoa(atob(p.replace(/-/g, '+').replace(/_/g, '/')).replace('u_7f3k2m9x', 'u_somebody1')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect(await verify(`${h}.${forged}.${s}`)).toBeNull()
  })

  it('다른 사람이 서명한 토큰은 거부한다 (iss 를 로비라고 적어도)', async () => {
    expect(await verify(await token({ key: stranger }))).toBeNull()
  })

  it('ES256 이 아니면 거부한다 (none, 로비 키로 서명한 다른 알고리즘)', async () => {
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const none = `${b64({ alg: 'none' })}.${b64({ iss: HUB, aud: GAME, sub: 'u_1', exp: sec(NOW) + 60 })}.`
    expect(await verify(none)).toBeNull()
    expect(await verify(await token({ key: rsa, alg: 'RS256', kid: 'k2' }))).toBeNull()
  })

  it('iss 가 설정한 로비 출처와 다르면 거부한다', async () => {
    expect(await verify(await token({ iss: 'https://evil.example' }))).toBeNull()
    expect(await verify(await token({ iss: HUB + '/' }))).toBeNull()
    expect(await verify(await token({ iss: null }))).toBeNull()
  })

  it('aud 가 이 게임이 아니면 거부한다 (다른 게임의 문으로 받은 토큰)', async () => {
    expect(await verify(await token({ aud: 'snake-race' }))).toBeNull()
    expect(await verify(await token({ aud: null }))).toBeNull()
  })

  it('exp 가 없거나 지났으면 거부한다. 시계 오차는 30초까지만', async () => {
    expect(await verify(await token({ exp: null }))).toBeNull()
    const t = await token()
    expect(await verify(t, new Date(NOW.getTime() + 89_000))).not.toBeNull()
    expect(await verify(t, new Date(NOW.getTime() + 91_000))).toBeNull()
    expect(await verify(t, new Date(NOW.getTime() + 120_000))).toBeNull()
  })

  it('sub 가 없거나 비었거나 64자를 넘으면 거부한다', async () => {
    expect(await verify(await token({ sub: null }))).toBeNull()
    expect(await verify(await token({ sub: '' }))).toBeNull()
    expect(await verify(await token({ sub: 'x'.repeat(65) }))).toBeNull()
    expect((await verify(await token({ sub: 'x'.repeat(64) })))?.sub).toBe('x'.repeat(64))
  })

  it('엉터리 값·빈 값·너무 긴 값은 거부한다', async () => {
    expect(await verify('abc')).toBeNull()
    expect(await verify('')).toBeNull()
    expect(await verify('a.b.c')).toBeNull()
    expect(await verify('x'.repeat(5000))).toBeNull()
  })
})

describe('hubOrigin', () => {
  it('끝의 / 를 떼고, 출처 모양이 아니면 꺼진 것으로 본다', () => {
    expect(hubOrigin('https://lobby.example/')).toBe('https://lobby.example')
    expect(hubOrigin(' https://lobby.example ')).toBe('https://lobby.example')
    expect(hubOrigin('http://127.0.0.1:8790')).toBe('http://127.0.0.1:8790')
    expect(hubOrigin(undefined)).toBeNull()
    expect(hubOrigin('')).toBeNull()
    expect(hubOrigin('lobby.example')).toBeNull()
    expect(hubOrigin('https://lobby.example/path')).toBeNull()
  })
})

describe('loginHub · sessionAlive', () => {
  const T = 1_800_000_000_000
  const exp = T / 1000 + 60

  it('로그인하면 그 세션이 60일 동안 살아 있다', () => {
    const s = loginHub(NO_HUB_STATE, 't1', exp, 's1', T)!
    expect(sessionAlive(s, 's1', T)).toBe(true)
    expect(sessionAlive(s, 's1', T + SESSION_MS - 1)).toBe(true)
    expect(sessionAlive(s, 's1', T + SESSION_MS)).toBe(false)
    expect(sessionAlive(s, 'other', T)).toBe(false)
    expect(sessionAlive(NO_HUB_STATE, 's1', T)).toBe(false)
  })

  it('같은 토큰은 두 번 못 쓴다', () => {
    const s = loginHub(NO_HUB_STATE, 't1', exp, 's1', T)!
    expect(loginHub(s, 't1', exp, 's2', T + 1000)).toBeNull()
    expect(loginHub(s, 't1', exp, 's2', T + 89_000)).toBeNull()
    // 다른 토큰은 된다 (다른 기기에서 또 들어옴). 앞 세션도 그대로
    const two = loginHub(s, 't2', exp, 's2', T + 1000)!
    expect(sessionAlive(two, 's1', T + 1000) && sessionAlive(two, 's2', T + 1000)).toBe(true)
  })

  it('쓴 토큰의 기억은 만료 뒤에 치운다', () => {
    const s = loginHub(NO_HUB_STATE, 't1', exp, 's1', T)!
    const later = loginHub(s, 't2', exp + 600, 's2', T + 600_000)!
    expect(Object.keys(later.used)).toEqual(['t2'])
  })

  it(`세션은 ${SESSION_MAX}개까지. 넘으면 오래된 것부터, 지난 것은 바로 버린다`, () => {
    let s = NO_HUB_STATE
    for (let i = 0; i <= SESSION_MAX; i++) s = loginHub(s, `t${i}`, exp, `s${i}`, T + i)!
    expect(s.sessions).toHaveLength(SESSION_MAX)
    expect(sessionAlive(s, 's0', T + 100)).toBe(false)
    expect(sessionAlive(s, `s${SESSION_MAX}`, T + 100)).toBe(true)
    const after = loginHub(s, 'late', exp, 'new', T + SESSION_MS + 100)!
    expect(after.sessions.map((x) => x.hash)).toEqual(['new'])
  })
})

describe('logoutHub', () => {
  const T = 1_800_000_000_000
  const exp = Math.floor(T / 1000) + 60

  it('그 세션만 끊는다. 다른 기기의 세션은 살아 있고, 쓴 토큰은 여전히 다시 못 쓴다', () => {
    const two = loginHub(loginHub(NO_HUB_STATE, 't1', exp, 's1', T)!, 't2', exp, 's2', T + 1)!
    const out = logoutHub(two, 's1')
    expect(sessionAlive(out, 's1', T + 2)).toBe(false)
    expect(sessionAlive(out, 's2', T + 2)).toBe(true)
    expect(loginHub(out, 't1', exp, 's3', T + 2)).toBeNull()
    // 원래 상태는 그대로 (새 상태를 돌려준다)
    expect(sessionAlive(two, 's1', T + 2)).toBe(true)
  })

  it('없는 세션을 끊어도 달라지지 않는다 (두 번 보내도 같다)', () => {
    const one = loginHub(NO_HUB_STATE, 't1', exp, 's1', T)!
    expect(logoutHub(one, 'nope')).toEqual(one)
    expect(logoutHub(logoutHub(one, 's1'), 's1').sessions).toEqual([])
    expect(logoutHub(NO_HUB_STATE, 's1')).toEqual(NO_HUB_STATE)
  })
})

describe('세션 글자', () => {
  it('만든 세션에서 계정 ID 와 비밀값을 다시 꺼낸다', () => {
    const secret = makeSecret()
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(makeSecret()).not.toBe(secret)
    expect(bearerSession(`Bearer ${formatSession('u_7f3k2m9x', secret)}`)).toEqual({ sub: 'u_7f3k2m9x', secret })
    expect(bearerSession(`Bearer ${formatSession('계정/../🙂 a.b', secret)}`)).toEqual({ sub: '계정/../🙂 a.b', secret })
  })

  it('모양이 틀리면 null', () => {
    const secret = makeSecret()
    expect(bearerSession(null)).toBeNull()
    expect(bearerSession('Bearer QX7K29PMH4TB8WNC5RDA')).toBeNull()
    expect(bearerSession(`Bearer hub.${secret}`)).toBeNull()
    expect(bearerSession(`Bearer hub..${secret}`)).toBeNull()
    expect(bearerSession(`Bearer hub.dV8x.short`)).toBeNull()
    expect(bearerSession(`Bearer hub.dV8x.${secret}.more`)).toBeNull()
    expect(bearerSession(`Bearer hub.${'eA'.repeat(60)}.${secret}`)).toBeNull()
    // UTF-8 이 아닌 바이트
    expect(bearerSession(`Bearer hub._w.${secret}`)).toBeNull()
  })

  it('계정 객체 이름은 복구 코드 객체와 겹치지 않는다', () => {
    expect(hubObjectName('u_1')).toBe('hub:u_1')
  })
})
