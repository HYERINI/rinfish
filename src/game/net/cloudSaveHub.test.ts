// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKUP_KEY, CLOUD_KEY, createCloudSave, type CloudDeps, type CloudStatus } from './cloudSave'

/** 허브 로그인 (docs/hub/game-entry-contract.md v4): 로비 토큰 → 방 서버 세션 → 계정으로 저장 */

const CORE = { gear: { line: 0, reel: 0, rod: 0 }, inventory: [], dex: {} }
const progress = (coins: number) => JSON.stringify({ state: { ...CORE, coins }, version: 5 })
const coinsOf = (raw: string | null) => (JSON.parse(raw!) as { state: { coins: number } }).state.coins

const GUEST = 'QX7K29PMH4TB8WNC5RDA'
const SAVE_URL = 'https://x/save'
const LOGIN_URL = 'https://x/hub/login'
const LOGOUT_URL = 'https://x/hub/logout'
const session = (sub: string, n = 1) => `hub.${btoa(sub).replace(/=+$/, '')}.secret${n}`
const A = { sub: 'u_a', name: '철수', session: session('u_a') }
const B = { sub: 'u_b', name: '영희', session: session('u_b') }

type Stored = { rev: number; data: unknown; savedAt: number; writeId?: string }
type Call = { url: string; method: string; auth: string | undefined; body: unknown }

/** 가짜 방 서버: /hub/login 은 아는 토큰에만 세션을 주고, /save 는 Bearer 값마다 저장 번호를 서버처럼 판정한다 */
function fakeServer() {
  const saves = new Map<string, Stored>()
  /** 토큰 → 로그인 응답 */
  const tokens = new Map<string, unknown>()
  /** 서버가 모르는(끝난) 세션 */
  const dead = new Set<string>()
  const calls: Call[] = []
  let down = false
  let loginDown = false
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const auth = (init.headers as Record<string, string>).Authorization
    const body = init.body ? JSON.parse(init.body as string) : undefined
    calls.push({ url, method: init.method ?? 'GET', auth, body })
    if (url === LOGIN_URL) {
      if (down || loginDown) throw new TypeError('network')
      const reply = tokens.get(body.token)
      // 토큰은 한 번만 통한다
      tokens.delete(body.token)
      return reply ? new Response(JSON.stringify(reply), { status: 200 }) : new Response('{}', { status: 401 })
    }
    if (down) throw new TypeError('network')
    if (url === LOGOUT_URL) {
      // 그 세션을 끊는다: 그 뒤로는 서버가 모른다
      dead.add(auth)
      return new Response(null, { status: 204 })
    }
    if (dead.has(auth)) return new Response('{}', { status: 401 })
    const cur = saves.get(auth)
    if (init.method === 'PUT') {
      if (cur && body.baseRev !== cur.rev) return new Response(JSON.stringify(cur), { status: 409 })
      const next: Stored = { rev: (cur?.rev ?? 0) + 1, data: body.data, savedAt: 0, ...(body.writeId && { writeId: body.writeId }) }
      saves.set(auth, next)
      return new Response(JSON.stringify({ rev: next.rev }), { status: 200 })
    }
    return cur ? new Response(JSON.stringify(cur), { status: 200 }) : new Response('{}', { status: 404 })
  })
  return { saves, tokens, dead, calls, fetch, setDown: (v: boolean) => (down = v), setLoginDown: (v: boolean) => (loginDown = v) }
}

function setup(server = fakeServer(), over: Partial<CloudDeps> = {}) {
  let raw: string | null = progress(1)
  const statuses: CloudStatus[] = []
  const notices: string[] = []
  const accounts: unknown[] = []
  const resetLocal = vi.fn(() => {
    raw = progress(0)
  })
  const deps: CloudDeps = {
    base: SAVE_URL,
    loginUrl: LOGIN_URL,
    logoutUrl: LOGOUT_URL,
    fetch: server.fetch as unknown as typeof fetch,
    storage: localStorage,
    now: () => Date.now(),
    readSave: () => raw,
    writeSave: (t) => (raw = t),
    rehydrate: vi.fn(async () => {}),
    flushLocal: vi.fn(),
    onStatus: (s) => statuses.push(s),
    notify: (t) => notices.push(t),
    onBackup: vi.fn(),
    resetLocal,
    onAccount: (a) => accounts.push(a),
    ...over,
  }
  const cloud = createCloudSave(deps)
  return { cloud, server, deps, statuses, notices, accounts, resetLocal, getRaw: () => raw, setRaw: (t: string | null) => (raw = t) }
}

const persisted = () => JSON.parse(localStorage.getItem(CLOUD_KEY)!) as { code: string; syncedRev: number; dirty: boolean; hub: typeof A | null; next: typeof A | null }
const backup = () => JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null') as { code: string; raw: string } | null
const saveCalls = (t: ReturnType<typeof setup>, method: string, auth: string) => t.server.calls.filter((c) => c.url === SAVE_URL && c.method === method && c.auth === `Bearer ${auth}`)
/** 손님으로 이미 하던 브라우저 (서버와 맞춰져 있다) */
function guestBrowser(server: ReturnType<typeof fakeServer>, coins = 1) {
  localStorage.setItem(CLOUD_KEY, JSON.stringify({ code: GUEST, syncedRev: 1, dirty: false, pending: null }))
  server.saves.set(`Bearer ${GUEST}`, { rev: 1, data: JSON.parse(progress(coins)), savedAt: 0 })
}
/** 계정 A 로 저장하던 브라우저 */
function accountBrowser(server: ReturnType<typeof fakeServer>, coins = 1) {
  localStorage.setItem(CLOUD_KEY, JSON.stringify({ code: GUEST, syncedRev: 1, dirty: false, pending: null, hub: A, next: null }))
  server.saves.set(`Bearer ${A.session}`, { rev: 1, data: JSON.parse(progress(coins)), savedAt: 0 })
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('손님 → 허브 계정', () => {
  it('계정에 저장이 없으면 이 브라우저 진행이 계정의 첫 저장으로 올라간다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    server.tokens.set('tok', A)
    const t = setup(server)
    await t.cloud.start('tok')
    expect(server.saves.get(`Bearer ${A.session}`)).toMatchObject({ rev: 1, data: { state: { coins: 1 } } })
    expect(persisted()).toMatchObject({ code: GUEST, syncedRev: 1, dirty: false, hub: A, next: null })
    expect(t.cloud.account()).toEqual(A)
    expect(t.accounts.at(-1)).toEqual(A)
    expect(t.notices).toEqual(['허브 계정으로 로그인했어요. 이 브라우저의 진행이 계정에 저장돼요'])
    expect(t.statuses.at(-1)).toBe('saved')
    expect(backup()).toBeNull()
  })

  it('안 올린 손님 진행은 손님 코드로 먼저 올려 두고 넘어간다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    localStorage.setItem(CLOUD_KEY, JSON.stringify({ code: GUEST, syncedRev: 1, dirty: true, pending: null }))
    server.tokens.set('tok', A)
    const t = setup(server)
    t.setRaw(progress(50))
    await t.cloud.start('tok')
    expect(server.saves.get(`Bearer ${GUEST}`)).toMatchObject({ rev: 2, data: { state: { coins: 50 } } })
    expect(server.saves.get(`Bearer ${A.session}`)).toMatchObject({ rev: 1, data: { state: { coins: 50 } } })
  })

  it('계정에 저장이 있으면 그것을 받고, 이 브라우저 진행은 그 계정 이름으로 백업한다', async () => {
    const server = fakeServer()
    guestBrowser(server, 7)
    server.saves.set(`Bearer ${A.session}`, { rev: 4, data: JSON.parse(progress(900)), savedAt: 0 })
    server.tokens.set('tok', A)
    const t = setup(server)
    t.setRaw(progress(7))
    await t.cloud.start('tok')
    expect(coinsOf(t.getRaw())).toBe(900)
    expect(persisted()).toMatchObject({ syncedRev: 4, dirty: false, hub: A })
    expect(backup()).toMatchObject({ code: 'hub:u_a' })
    expect(coinsOf(backup()!.raw)).toBe(7)
    expect(t.cloud.backup()).not.toBeNull()
    expect(t.notices).toEqual(['허브 계정의 진행을 불러왔어요. 이 브라우저의 이전 진행은 메뉴에서 되돌릴 수 있어요'])
    // 계정에는 아무것도 올리지 않았고, 손님 진행은 손님 코드에 그대로 있다
    expect(saveCalls(t, 'PUT', A.session)).toHaveLength(0)
    expect(server.saves.get(`Bearer ${GUEST}`)).toMatchObject({ data: { state: { coins: 7 } } })
  })

  it('백업을 되돌리면 손님 때 진행이 계정으로 올라간다', async () => {
    const server = fakeServer()
    guestBrowser(server, 7)
    server.saves.set(`Bearer ${A.session}`, { rev: 4, data: JSON.parse(progress(900)), savedAt: 0 })
    server.tokens.set('tok', A)
    const t = setup(server)
    t.setRaw(progress(7))
    await t.cloud.start('tok')
    expect(await t.cloud.restoreBackup()).toBe(true)
    await vi.advanceTimersByTimeAsync(3000)
    expect(server.saves.get(`Bearer ${A.session}`)).toMatchObject({ rev: 5, data: { state: { coins: 7 } } })
    expect(backup()).toBeNull()
  })

  it('계정의 저장이 이 브라우저 진행과 같으면 백업하지 않는다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    server.saves.set(`Bearer ${A.session}`, { rev: 2, data: JSON.parse(progress(1)), savedAt: 0 })
    server.tokens.set('tok', A)
    const t = setup(server)
    await t.cloud.start('tok')
    expect(backup()).toBeNull()
    expect(t.notices).toEqual(['허브 계정의 진행을 불러왔어요'])
  })

  it('로그인한 뒤에는 계정 세션으로 올린다 (복구 코드는 그대로 남는다)', async () => {
    const server = fakeServer()
    guestBrowser(server)
    server.tokens.set('tok', A)
    const t = setup(server)
    await t.cloud.start('tok')
    t.setRaw(progress(3))
    t.cloud.markDirty()
    await vi.advanceTimersByTimeAsync(3000)
    expect(server.saves.get(`Bearer ${A.session}`)).toMatchObject({ rev: 2, data: { state: { coins: 3 } } })
    expect(server.saves.get(`Bearer ${GUEST}`)).toMatchObject({ rev: 1, data: { state: { coins: 1 } } })
    expect(t.cloud.code()).toBe(GUEST)
  })

  it('다시 열면(토큰 없이) 적어 둔 세션으로 계정에 이어 저장한다', async () => {
    const server = fakeServer()
    accountBrowser(server, 5)
    const t = setup(server)
    t.setRaw(progress(5))
    await t.cloud.start()
    expect(t.cloud.account()).toEqual(A)
    expect(server.calls.some((c) => c.url === LOGIN_URL)).toBe(false)
    expect(server.calls.every((c) => c.auth === `Bearer ${A.session}`)).toBe(true)
    expect(t.statuses.at(-1)).toBe('saved')
  })
})

describe('토큰이 통하지 않을 때는 손님으로', () => {
  it('틀렸거나 이미 쓴 토큰(401)이면 아무 안내 없이 손님으로 저장한다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    const t = setup(server)
    await t.cloud.start('abc')
    expect(persisted()).toMatchObject({ code: GUEST, hub: null, next: null })
    expect(t.cloud.account()).toBeNull()
    expect(t.notices).toEqual([])
    expect(t.statuses.at(-1)).toBe('saved')
  })

  it('로그인 주소에 못 닿아도 손님으로 저장한다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    server.tokens.set('tok', A)
    server.setLoginDown(true)
    const t = setup(server)
    await t.cloud.start('tok')
    expect(t.cloud.account()).toBeNull()
    expect(t.statuses.at(-1)).toBe('saved')
  })

  it('로그인 응답 모양이 틀리면 받지 않는다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    server.tokens.set('tok', { sub: 'u_a', session: 'QX7K29PMH4TB8WNC5RDA', name: '철수' })
    const t = setup(server)
    await t.cloud.start('tok')
    expect(t.cloud.account()).toBeNull()
  })

  it('로그인 주소가 없으면 토큰을 어디에도 보내지 않는다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    server.tokens.set('tok', A)
    const t = setup(server, { loginUrl: undefined })
    await t.cloud.start('tok')
    expect(server.calls.some((c) => c.url === LOGIN_URL)).toBe(false)
    expect(t.cloud.account()).toBeNull()
  })

  it('토큰은 로그인 주소에 한 번만 보내고, 저장 요청이나 브라우저 저장소에는 남지 않는다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    server.tokens.set('tok-secret', A)
    const t = setup(server)
    server.setDown(true)
    await t.cloud.start('tok-secret')
    server.setDown(false)
    await vi.advanceTimersByTimeAsync(30000)
    expect(server.calls.filter((c) => c.url === LOGIN_URL)).toHaveLength(1)
    expect(JSON.stringify(server.calls.filter((c) => c.url !== LOGIN_URL))).not.toContain('tok-secret')
    expect(JSON.stringify({ ...localStorage })).not.toContain('tok-secret')
    expect(t.statuses.at(-1)).toBe('saved')
  })
})

describe('넘어가는 중 서버에 못 닿으면', () => {
  it('로그인은 적어 두고 손님 그대로 있다가, 30초 뒤 다시 맞출 때 넘어간다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    server.tokens.set('tok', A)
    const t = setup(server)
    // 로그인만 되고 그 뒤 저장 서버에 못 닿는다
    server.fetch.mockImplementationOnce((async (url: string, init: RequestInit) => {
      server.calls.push({ url, method: 'POST', auth: undefined, body: JSON.parse(init.body as string) })
      server.tokens.delete('tok')
      server.setDown(true)
      return new Response(JSON.stringify(A), { status: 200 })
    }) as never)
    await t.cloud.start('tok')
    expect(persisted()).toMatchObject({ hub: null, next: A })
    expect(t.cloud.account()).toBeNull()
    expect(t.statuses.at(-1)).toBe('pending')
    server.setDown(false)
    await vi.advanceTimersByTimeAsync(30000)
    expect(persisted()).toMatchObject({ hub: A, next: null })
    expect(server.saves.get(`Bearer ${A.session}`)).toMatchObject({ rev: 1 })
    expect(server.calls.filter((c) => c.url === LOGIN_URL)).toHaveLength(1)
  })
})

describe('같은 계정으로 다시 로그인', () => {
  it('세션만 새것으로 바꾸고 평소처럼 맞춘다', async () => {
    const server = fakeServer()
    accountBrowser(server)
    const fresh = { ...A, session: session('u_a', 2) }
    server.tokens.set('tok', fresh)
    // 서버에서는 같은 계정의 저장이다
    server.saves.set(`Bearer ${fresh.session}`, server.saves.get(`Bearer ${A.session}`)!)
    const t = setup(server)
    await t.cloud.start('tok')
    expect(persisted()).toMatchObject({ hub: fresh, next: null, syncedRev: 1, dirty: false })
    expect(t.notices).toEqual([])
    expect(saveCalls(t, 'GET', fresh.session)).toHaveLength(1)
    expect(saveCalls(t, 'GET', A.session)).toHaveLength(0)
  })
})

describe('다른 계정으로 로그인', () => {
  it('그 계정에 저장이 없으면 앞 계정의 진행을 복사하지 않고 새로 시작한다 (앞 진행은 백업)', async () => {
    const server = fakeServer()
    accountBrowser(server, 300)
    server.tokens.set('tok', B)
    const t = setup(server)
    t.setRaw(progress(300))
    await t.cloud.start('tok')
    expect(t.resetLocal).toHaveBeenCalledOnce()
    expect(server.saves.get(`Bearer ${B.session}`)).toMatchObject({ rev: 1, data: { state: { coins: 0 } } })
    expect(server.saves.get(`Bearer ${A.session}`)).toMatchObject({ rev: 1, data: { state: { coins: 300 } } })
    expect(backup()).toMatchObject({ code: 'hub:u_b' })
    expect(coinsOf(backup()!.raw)).toBe(300)
    expect(t.notices).toEqual(['허브 계정으로 로그인했어요. 이 계정은 처음이라 새로 시작해요'])
    expect(t.cloud.account()).toEqual(B)
  })

  it('그 계정에 저장이 있으면 받는다', async () => {
    const server = fakeServer()
    accountBrowser(server, 300)
    server.saves.set(`Bearer ${B.session}`, { rev: 2, data: JSON.parse(progress(40)), savedAt: 0 })
    server.tokens.set('tok', B)
    const t = setup(server)
    t.setRaw(progress(300))
    await t.cloud.start('tok')
    expect(coinsOf(t.getRaw())).toBe(40)
    expect(t.resetLocal).not.toHaveBeenCalled()
    expect(persisted()).toMatchObject({ hub: B, syncedRev: 2 })
  })

  it('앞 계정의 세션이 끝났어도 새 계정으로 넘어간다', async () => {
    const server = fakeServer()
    accountBrowser(server, 300)
    server.dead.add(`Bearer ${A.session}`)
    server.saves.set(`Bearer ${B.session}`, { rev: 2, data: JSON.parse(progress(40)), savedAt: 0 })
    server.tokens.set('tok', B)
    const t = setup(server)
    t.setRaw(progress(300))
    await t.cloud.start('tok')
    expect(persisted()).toMatchObject({ hub: B, syncedRev: 2 })
    expect(coinsOf(backup()!.raw)).toBe(300)
    expect(t.statuses.at(-1)).toBe('saved')
  })
})

describe('세션이 끝났을 때 (401)', () => {
  it('시작할 때: 한 번 안내하고, 로비로 다시 들어올 때까지 올리지 않는다. 진행과 복구 코드는 그대로', async () => {
    const server = fakeServer()
    accountBrowser(server, 5)
    server.dead.add(`Bearer ${A.session}`)
    const t = setup(server)
    t.setRaw(progress(5))
    await t.cloud.start()
    expect(t.notices).toEqual(['허브 로그인이 끝났어요. 로비에서 다시 들어오면 이어서 저장돼요'])
    expect(t.statuses.at(-1)).toBe('pending')
    t.setRaw(progress(6))
    t.cloud.markDirty()
    await vi.advanceTimersByTimeAsync(120000)
    expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(0)
    expect(server.calls.filter((c) => c.method === 'GET')).toHaveLength(1)
    expect(coinsOf(t.getRaw())).toBe(6)
    expect(persisted()).toMatchObject({ code: GUEST, hub: A, dirty: true })
    expect(t.notices).toHaveLength(1)
  })

  it('플레이 중: 새 코드를 만들지 않고 멈춘다', async () => {
    const server = fakeServer()
    accountBrowser(server)
    const t = setup(server)
    await t.cloud.start()
    server.dead.add(`Bearer ${A.session}`)
    t.setRaw(progress(2))
    t.cloud.markDirty()
    await vi.advanceTimersByTimeAsync(3000)
    expect(t.notices).toEqual(['허브 로그인이 끝났어요. 로비에서 다시 들어오면 이어서 저장돼요'])
    expect(persisted()).toMatchObject({ code: GUEST, hub: A, dirty: true })
    const n = server.calls.length
    t.cloud.markDirty()
    await vi.advanceTimersByTimeAsync(60000)
    expect(server.calls).toHaveLength(n)
  })

  it('로비로 다시 들어오면(같은 계정) 밀린 진행이 올라간다', async () => {
    const server = fakeServer()
    accountBrowser(server, 5)
    localStorage.setItem(CLOUD_KEY, JSON.stringify({ code: GUEST, syncedRev: 1, dirty: true, pending: null, hub: A, next: null }))
    server.dead.add(`Bearer ${A.session}`)
    const fresh = { ...A, session: session('u_a', 2) }
    server.tokens.set('tok', fresh)
    server.saves.set(`Bearer ${fresh.session}`, server.saves.get(`Bearer ${A.session}`)!)
    const t = setup(server)
    t.setRaw(progress(8))
    await t.cloud.start('tok')
    expect(server.saves.get(`Bearer ${fresh.session}`)).toMatchObject({ rev: 2, data: { state: { coins: 8 } } })
    expect(t.notices).toEqual([])
    expect(t.statuses.at(-1)).toBe('saved')
  })
})

describe('허브 계정으로 저장하는 동안', () => {
  it('복구 코드로 바꾸지 않는다', async () => {
    const server = fakeServer()
    accountBrowser(server)
    server.saves.set('Bearer 23456789ABCDEFGHJKMN', { rev: 1, data: JSON.parse(progress(77)), savedAt: 0 })
    const t = setup(server)
    await t.cloud.start()
    expect(await t.cloud.switchTo('23456789ABCDEFGHJKMN')).toBe(false)
    expect(coinsOf(t.getRaw())).toBe(1)
    expect(t.cloud.account()).toEqual(A)
  })

  it('손님 때의 백업은 보이지 않는다 (다른 신원의 진행을 덮지 않게)', async () => {
    const server = fakeServer()
    accountBrowser(server)
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ code: GUEST, savedAt: 1, raw: progress(9) }))
    const t = setup(server)
    await t.cloud.start()
    expect(t.cloud.backup()).toBeNull()
    expect(await t.cloud.restoreBackup()).toBe(false)
  })
})

describe('로그아웃 (이 브라우저에서 계정 나가기)', () => {
  /** 손님으로 coins 만큼 하다가 계정 A 로 로그인해 맞춰 둔 브라우저 */
  async function loggedIn(guestCoins = 1) {
    const server = fakeServer()
    guestBrowser(server, guestCoins)
    server.tokens.set('tok', A)
    const t = setup(server)
    t.setRaw(progress(guestCoins))
    await t.cloud.start('tok')
    return t
  }
  const logoutCalls = (t: ReturnType<typeof setup>) => t.server.calls.filter((c) => c.url === LOGOUT_URL)

  it('지금 진행을 계정에 올려 둔 뒤, 로그인 전 손님 진행으로 돌아가고 서버의 세션을 끊는다', async () => {
    const t = await loggedIn(3)
    t.setRaw(progress(500))
    t.cloud.markDirty()
    expect(await t.cloud.logout()).toBe(true)
    // 계정에는 나가기 직전 진행이 남는다
    expect(t.server.saves.get(`Bearer ${A.session}`)).toMatchObject({ data: { state: { coins: 500 } } })
    // 이 브라우저는 손님 진행으로
    expect(coinsOf(t.getRaw())).toBe(3)
    expect(t.cloud.account()).toBeNull()
    expect(t.accounts.at(-1)).toBeNull()
    expect(persisted()).toMatchObject({ code: GUEST, syncedRev: 1, dirty: false, hub: null, next: null })
    expect(logoutCalls(t)).toEqual([{ url: LOGOUT_URL, method: 'POST', auth: `Bearer ${A.session}`, body: undefined }])
    expect(t.notices.at(-1)).toBe('허브 계정에서 로그아웃했어요. 계정의 진행은 서버에 남아 있어요')
    expect(t.statuses.at(-1)).toBe('saved')
    // 계정 진행을 손님 이름으로 백업하지 않는다 (손님이 되돌려 가져갈 수 없게)
    expect(backup()).toBeNull()
  })

  it('나간 뒤의 진행은 복구 코드로 올리고, 계정 세션은 다시 쓰지 않는다', async () => {
    const t = await loggedIn(3)
    await t.cloud.logout()
    const before = saveCalls(t, 'PUT', A.session).length
    t.setRaw(progress(4))
    t.cloud.markDirty()
    await vi.advanceTimersByTimeAsync(3000)
    expect(t.server.saves.get(`Bearer ${GUEST}`)).toMatchObject({ rev: 2, data: { state: { coins: 4 } } })
    expect(saveCalls(t, 'PUT', A.session).length).toBe(before)
    expect(localStorage.getItem(CLOUD_KEY)).not.toContain(A.session)
  })

  it('손님 저장이 없으면 계정의 진행을 남기지 않고 새로 시작해 손님의 첫 저장으로 올린다', async () => {
    const t = await loggedIn(3)
    t.server.saves.delete(`Bearer ${GUEST}`)
    expect(await t.cloud.logout()).toBe(true)
    expect(t.resetLocal).toHaveBeenCalledTimes(1)
    expect(coinsOf(t.getRaw())).toBe(0)
    expect(t.server.saves.get(`Bearer ${GUEST}`)).toMatchObject({ rev: 1, data: { state: { coins: 0 } } })
    expect(t.server.saves.get(`Bearer ${A.session}`)).toMatchObject({ data: { state: { coins: 3 } } })
  })

  it('계정에 올려 두지 못하면(서버에 못 닿음) 나가지 않는다', async () => {
    const t = await loggedIn(3)
    t.setRaw(progress(500))
    t.cloud.markDirty()
    t.server.setDown(true)
    expect(await t.cloud.logout()).toBe(false)
    expect(t.cloud.account()).toEqual(A)
    expect(coinsOf(t.getRaw())).toBe(500)
    expect(persisted()).toMatchObject({ hub: A, dirty: true })
    expect(logoutCalls(t)).toEqual([])
  })

  it('세션 끊기 요청이 실패해도 이 브라우저에서는 나간다', async () => {
    const t = await loggedIn(3)
    const real = t.server.fetch.getMockImplementation()!
    t.server.fetch.mockImplementation(async (url: string, init: RequestInit) => {
      if (url === LOGOUT_URL) throw new TypeError('network')
      return real(url, init)
    })
    expect(await t.cloud.logout()).toBe(true)
    expect(t.cloud.account()).toBeNull()
    expect(coinsOf(t.getRaw())).toBe(3)
  })

  it('세션이 이미 끝났으면 못 올린 진행을 그 계정 이름으로 백업하고 나간다', async () => {
    const t = await loggedIn(3)
    t.server.dead.add(`Bearer ${A.session}`)
    t.setRaw(progress(500))
    t.cloud.markDirty()
    await vi.advanceTimersByTimeAsync(3000)
    expect(t.notices).toContain('허브 로그인이 끝났어요. 로비에서 다시 들어오면 이어서 저장돼요')
    expect(await t.cloud.logout()).toBe(true)
    expect(t.cloud.account()).toBeNull()
    expect(coinsOf(t.getRaw())).toBe(3)
    expect(backup()).toMatchObject({ code: `hub:${A.sub}` })
    expect(coinsOf(backup()!.raw)).toBe(500)
    // 손님에게는 그 백업이 보이지 않는다
    expect(t.cloud.backup()).toBeNull()
  })

  it('손님이거나 시작 맞추기 전에는 하지 않는다', async () => {
    const server = fakeServer()
    guestBrowser(server)
    const guest = setup(server)
    await guest.cloud.start()
    expect(await guest.cloud.logout()).toBe(false)

    localStorage.clear()
    const server2 = fakeServer()
    accountBrowser(server2)
    const early = setup(server2)
    expect(await early.cloud.logout()).toBe(false)
    expect(early.cloud.account()).toEqual(A)
  })

  it('나간 뒤 같은 계정으로 다시 로그인하면 계정의 진행을 받는다', async () => {
    const t = await loggedIn(3)
    t.setRaw(progress(500))
    t.cloud.markDirty()
    await t.cloud.logout()
    // 로비로 다시 들어온 새 탭 (새 세션)
    const again = { ...A, session: session('u_a', 2) }
    t.server.saves.set(`Bearer ${again.session}`, t.server.saves.get(`Bearer ${A.session}`)!)
    t.server.tokens.set('tok2', again)
    const t2 = setup(t.server)
    t2.setRaw(t.getRaw())
    await t2.cloud.start('tok2')
    expect(coinsOf(t2.getRaw())).toBe(500)
    expect(t2.cloud.account()).toEqual(again)
  })
})
