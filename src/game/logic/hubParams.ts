import { NET } from '../data/net'
import { cleanText } from './roomKey'

/**
 * 팀 허브 로비에서 들어올 때 주소에 붙는 값 (docs/hub/game-entry-contract.md, v4).
 * back: 나갈 때 그대로 이동할 주소, name: 이름 힌트, room: 허브 방 코드. 없으면 null (혼자 실행)
 */
export type HubEntry = { back: string | null; name: string | null; room: string | null }

type TabStorage = Pick<Storage, 'getItem' | 'setItem'>

/** 이번 탭에서 받은 복귀 주소 (주소창에서 쿼리가 빠져도 끝까지 쓴다) */
const BACK_KEY = 'rinfish-hub-return'
/** 허브 방 코드: 6자, 헷갈리는 0·o·1·l·i 를 뺀 숫자+소문자 */
const ROOM_CODE = /^[23456789abcdefghjkmnpqrstuvwxyz]{6}$/

const isHttp = (s: string) => /^https?:/i.test(s)

function tryGet(storage: TabStorage | null): string | null {
  try {
    return storage?.getItem(BACK_KEY) ?? null
  } catch {
    return null
  }
}

function trySet(storage: TabStorage | null, value: string) {
  try {
    storage?.setItem(BACK_KEY, value)
  } catch {
    // 막힌 저장소: 주소의 값만 쓴다
  }
}

/** 주소 쿼리(와 이번 탭 저장소)에서 허브 값을 읽는다. 복귀 주소는 해석하거나 고치지 않는다 */
export function readHubEntry(search: string, storage: TabStorage | null): HubEntry {
  const q = new URLSearchParams(search)
  const fresh = q.get('hub_return')
  let back: string | null = null
  if (fresh && isHttp(fresh)) {
    back = fresh
    trySet(storage, fresh)
  } else {
    const saved = tryGet(storage)
    back = saved && isHttp(saved) ? saved : null
  }
  const name = [...cleanText(q.get('hub_name') ?? '')].slice(0, NET.nick[1]).join('').trim() || null
  const code = q.get('hub_room') ?? ''
  return { back, name, room: ROOM_CODE.test(code) ? code : null }
}

/** 허브 로그인 토큰 길이 한도 (서명된 JWT 는 몇백 자) */
const TOKEN_MAX = 4096

/**
 * 주소의 hub_token(허브 로그인 토큰, v4). 없거나 비었거나 너무 길면 null (= 손님).
 * 진짜인지는 브라우저가 가리지 않는다: 방 서버가 확인한다. 방 서버 말고는 어디에도 보내지 않고, 저장소에도 적지 않는다
 */
export function readHubToken(search: string): string | null {
  const token = new URLSearchParams(search).get('hub_token')
  return token && token.length <= TOKEN_MAX ? token : null
}

/**
 * 주소에서 hub_token 을 뺀 주소. 토큰이 없으면 null (바꿀 것 없음).
 * 주소창·브라우저 기록·화면 공유에 남지 않게 읽자마자 지운다
 */
export function withoutHubToken(href: string): string | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  if (!url.searchParams.has('hub_token')) return null
  url.searchParams.delete('hub_token')
  return url.toString()
}

/** 허브 방 코드로 만드는 낚시섬 방 이름 */
export const hubRoomName = (code: string) => `hub-${code}`
/** 허브 방 암호. 코드는 비밀이 아니라 암호도 비밀이 아니다 — 같은 허브 방 사람끼리 모이게 할 뿐 */
export const hubRoomPassword = (code: string) => `rinfish-hub-${code}`
