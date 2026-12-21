import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'

/**
 * 허브 로그인 (docs/hub/game-entry-contract.md v4 "로그인 연동"). 로비가 붙여 준 hub_token(서명된 JWT)을 확인하고,
 * 그 뒤의 로그인 상태는 이 서버가 따로 발급한 세션으로 이어 간다 (토큰은 60초짜리, 입장 확인에 한 번만 쓴다)
 */

/** 확인된 허브 계정. sub 로만 사람을 구별한다. name 은 표시용 */
export type HubUser = { sub: string; name: string | null; exp: number }

/** 계정 ID 최대 길이 (계약: 64자 이하의 불투명한 문자열) */
export const HUB_SUB_MAX = 64
/** 토큰 길이 한도 (ES256 JWT 는 몇백 자) */
export const HUB_TOKEN_MAX = 4096
/** 만료 시각의 시계 오차 (초). 계약: 30초까지만 */
const CLOCK_TOLERANCE = 30

/** 설정값의 로비 출처에서 끝 `/` 를 뗀다 (토큰의 iss 는 끝에 `/` 가 없다). 비었으면 null = 허브 로그인 꺼짐 */
export function hubOrigin(value: string | undefined): string | null {
  const s = (value ?? '').trim().replace(/\/+$/, '')
  return /^https?:\/\/[^/]+$/.test(s) ? s : null
}

const keySets = new Map<string, JWTVerifyGetKey>()
/** 로비 공개키 (<로비 출처>/.well-known/jwks.json). 받아 두고 다시 쓰며, 모르는 kid 가 와도 30초에 한 번만 다시 받는다 */
export function hubKeys(origin: string): JWTVerifyGetKey {
  let keys = keySets.get(origin)
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', origin), { cooldownDuration: 30_000, timeoutDuration: 5_000 })
    keySets.set(origin, keys)
  }
  return keys
}

/**
 * 토큰을 확인한다. 넷 중 하나라도 틀리면 null (= 토큰이 없는 것, 손님):
 * 서명(ES256 만), iss(토큰이 아니라 **설정값**의 로비 출처), aud(이 게임의 id), exp(있고, 안 지났다).
 * 공개키는 설정값의 출처에서만 받는다 (opts.keys). 토큰에 적힌 iss 를 믿고 받으면 아무나 서명한 토큰이 통과한다
 */
export async function verifyHubToken(token: string, opts: { origin: string; gameId: string; keys: JWTVerifyGetKey; now?: Date }): Promise<HubUser | null> {
  if (token.length === 0 || token.length > HUB_TOKEN_MAX) return null
  try {
    const { payload } = await jwtVerify(token, opts.keys, {
      issuer: opts.origin,
      audience: opts.gameId,
      algorithms: ['ES256'],
      clockTolerance: CLOCK_TOLERANCE,
      // 라이브러리 기본값은 있을 때만 검사한다: 없으면 거부하게 한다
      requiredClaims: ['exp', 'sub', 'iss', 'aud'],
      currentDate: opts.now,
    })
    const { sub, exp, name } = payload
    if (typeof sub !== 'string' || sub.length === 0 || sub.length > HUB_SUB_MAX || typeof exp !== 'number') return null
    return { sub, name: typeof name === 'string' ? name : null, exp }
  } catch {
    return null
  }
}

/** 이 서버가 발급한 세션 하나 (비밀값은 해시로만 보관) */
export type HubSession = { hash: string; exp: number }
/** 계정의 Save 객체가 'hub' 칸에 두는 것: 살아 있는 세션들, 이미 쓴 토큰(해시 → 잊어도 되는 때 ms) */
export type HubState = { sessions: HubSession[]; used: Record<string, number> }
export const NO_HUB_STATE: HubState = { sessions: [], used: {} }

/** 세션 수명: 60일. 로비로 다시 들어오면 새 세션을 받는다 */
export const SESSION_MS = 60 * 24 * 60 * 60 * 1000
/** 계정 하나에 살아 있는 세션 수 (기기·브라우저). 넘으면 오래된 것부터 버린다 */
export const SESSION_MAX = 8
/** 쓴 토큰을 기억하는 시간: 만료 + 시계 오차가 지나면 어차피 안 통한다 (여유 30초) */
const USED_KEEP_MS = (CLOCK_TOLERANCE + 30) * 1000

/**
 * 토큰 하나로 로그인: 이미 쓴 토큰이면 null (한 번만 쓴다. 접속 기록 등으로 샌 토큰의 재사용을 막는다).
 * 아니면 새 세션(secretHash)을 더한 상태. 지난 세션·기억은 이때 치운다
 */
export function loginHub(state: HubState, tokenHash: string, tokenExp: number, secretHash: string, now: number): HubState | null {
  const used = Object.fromEntries(Object.entries(state.used).filter(([, until]) => until > now))
  if (tokenHash in used) return null
  used[tokenHash] = tokenExp * 1000 + USED_KEEP_MS
  const sessions = [...state.sessions.filter((s) => s.exp > now), { hash: secretHash, exp: now + SESSION_MS }].slice(-SESSION_MAX)
  return { sessions, used }
}

/** 세션 하나를 끊는다 (그 브라우저에서 로그아웃). 다른 기기의 세션과 쓴 토큰 기억은 그대로. 없는 세션이면 같은 상태 */
export function logoutHub(state: HubState, secretHash: string): HubState {
  return { ...state, sessions: state.sessions.filter((s) => s.hash !== secretHash) }
}

/** 이 세션이 살아 있나 */
export function sessionAlive(state: HubState, secretHash: string, now: number): boolean {
  return state.sessions.some((s) => s.hash === secretHash && s.exp > now)
}

const SECRET = /^[A-Za-z0-9_-]{43}$/
const B64URL = /^[A-Za-z0-9_-]+$/

const toB64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** 새 세션 비밀값 (256비트 난수) */
export const makeSecret = () => toB64Url(crypto.getRandomValues(new Uint8Array(32)))

/** 브라우저에 주는 세션: hub.<계정 ID>.<비밀값>. 계정 ID 로 Save 객체를 찾고, 그 객체가 비밀값을 확인한다 */
export const formatSession = (sub: string, secret: string) => `hub.${toB64Url(new TextEncoder().encode(sub))}.${secret}`

/** Authorization: Bearer hub.<계정 ID>.<비밀값> 에서 꺼낸다. 모양이 틀리면 null */
export function bearerSession(header: string | null): { sub: string; secret: string } | null {
  const m = header?.match(/^Bearer hub\.([^.]+)\.([^.]+)$/)
  if (!m || !B64URL.test(m[1]) || !SECRET.test(m[2])) return null
  let sub: string
  try {
    sub = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(fromB64Url(m[1]))
  } catch {
    return null
  }
  return sub.length > 0 && sub.length <= HUB_SUB_MAX ? { sub, secret: m[2] } : null
}

export async function sha256Hex(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** 허브 계정의 Save 객체 이름. 복구 코드('code:')와 접두어가 달라 겹치지 않는다 */
export const hubObjectName = (sub: string) => `hub:${sub}`
