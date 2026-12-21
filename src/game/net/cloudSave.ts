import { GET_TIMEOUT_MS, LOGIN_TIMEOUT_MS, PUT_TIMEOUT_MS, STARTUP_RETRY_MS, parseHubLogin, parsePutReply, parseServerSave, pushDelay, retryDelay, startupStep, type HubLogin, type ServerSave } from '../logic/cloudSync'
import { makeCode, normalizeCode } from '../logic/recoveryCode'

/** 브라우저에 두는 서버 저장 정보: 복구 코드, 맞춘 번호, 안 올린 변경 있음, 결과를 모르는 쓰기, 허브 로그인 */
export const CLOUD_KEY = 'seommaeul-cloud-v1'
/** 서버 것으로 덮어쓰기 전 이 브라우저 사본 (한 칸, 새것이 이긴다). 그 코드(허브 계정이면 'hub:' + 계정 ID)에서만 되돌린다 */
export const BACKUP_KEY = 'seommaeul-cloud-backup-v1'
export type CloudStatus = 'off' | 'syncing' | 'saved' | 'pending'
export type CloudBackup = { code: string; savedAt: number; raw: string }

export type CloudDeps = {
  /** https://…/save */
  base: string
  /** https://…/hub/login. 없으면 허브 로그인을 하지 않는다 */
  loginUrl?: string
  /** https://…/hub/logout. 로그아웃할 때 서버의 세션도 끊는다 (없으면 이 브라우저에서만 잊는다) */
  logoutUrl?: string
  fetch: typeof fetch
  storage: Storage | null
  now: () => number
  /** 진행 사본(localStorage fishing-island-save-v1) 원문 */
  readSave: () => string | null
  writeSave: (raw: string) => void
  /** 사본을 다시 읽어 게임 상태에 넣기 (progressStore.persist.rehydrate) */
  rehydrate: () => Promise<void>
  /** 미뤄 둔 사본 저장을 지금 쓰기 (flushProgressSave) */
  flushLocal: () => void
  onStatus: (s: CloudStatus) => void
  notify: (text: string) => void
  /** 덮어쓰기 전 백업이 생기거나 없어졌다 (메뉴 표시용) */
  onBackup?: (b: CloudBackup | null) => void
  /** 진행을 처음 상태로 (다른 계정으로 바꿨는데 그 계정에 저장이 없을 때). 없으면 지금 진행을 그대로 올린다 */
  resetLocal?: () => void
  /** 허브 계정으로 저장하게 됐다 (메뉴 표시용) */
  onAccount?: (a: HubLogin | null) => void
}

export type CloudSave = {
  /** hubToken: 로비가 주소에 붙여 준 로그인 토큰 (있으면 먼저 로그인한다. 틀렸으면 없는 것과 같다) */
  start(hubToken?: string | null): Promise<void>
  /** 사본이 바뀌었다 (progressStore 가 저장할 때마다) */
  markDirty(): void
  /** 탭을 숨기거나 닫는다 */
  hide(): void
  code(): string
  /** 허브 계정으로 저장하고 있으면 그 계정 (복구 코드 대신 쓴다) */
  account(): HubLogin | null
  /**
   * 이 브라우저에서 허브 계정을 나간다 (같은 브라우저를 다른 사람이 쓸 때). 지금 진행을 계정에 다 올려 둔 뒤,
   * 로그인 전 손님 진행(복구 코드의 저장)으로 돌아간다. 손님 저장이 없으면 새로 시작한다. 서버의 세션도 끊는다.
   * 시작 맞추기 전이거나, 계정에 올려 두지 못했거나, 손님 저장을 읽지 못했으면 false: 그대로 로그인 상태
   */
  logout(): Promise<boolean>
  /** 코드로 이어 하기: 확인 창에 보일 그 코드의 저장 */
  preview(input: string): Promise<'bad' | 'none' | 'error' | ServerSave>
  /** 지금 진행을 지금 코드로 올려 두고, 코드를 바꿔 그 저장을 (확인하는 지금 다시 읽어) 받는다 */
  /** 시작 맞추기 전이거나, 올려 두지 못했거나, 그 저장을 다시 읽지 못했으면 false: 코드는 그대로 */
  switchTo(code: string): Promise<boolean>
  /** 서버 것으로 덮어쓰기 전 백업 (지금 코드 것만) */
  backup(): CloudBackup | null
  /** 백업을 사본으로 되돌리고 가장 새 변경으로 올린다. 백업이 없으면 false */
  restoreBackup(): Promise<boolean>
  clearBackup(): void
}

/** 보낸 뒤 결과를 모르는 쓰기: 쓰기 요청 ID 와 그때 맞춘 번호 */
type Pending = { id: string; baseRev: number }
/**
 * hub: 허브 계정으로 저장하고 있다 (맞춘 번호·안 올린 변경은 그 계정 것). code 는 손님 때의 복구 코드로 그대로 둔다.
 * next: 로그인은 됐지만 아직 그 계정으로 못 넘어갔다 (지금 진행을 먼저 올려 두어야 한다. 다음 맞추기 때 이어 한다)
 */
type Persisted = { code: string; syncedRev: number; dirty: boolean; pending: Pending | null; hub: HubLogin | null; next: HubLogin | null }

const CONFLICT = '다른 곳에서 한 진행으로 바꿨어요'
const CONFLICT_BACKUP = `${CONFLICT}. 이전 진행은 메뉴에서 되돌릴 수 있어요`
const NO_ROOM = '저장 공간이 부족해 다른 곳에서 한 진행을 받지 못했어요. 이 브라우저 진행은 그대로예요'
const EXPIRED = '허브 로그인이 끝났어요. 로비에서 다시 들어오면 이어서 저장돼요'
const HUB_ADOPT = '허브 계정의 진행을 불러왔어요'
const HUB_ADOPT_BACKUP = `${HUB_ADOPT}. 이 브라우저의 이전 진행은 메뉴에서 되돌릴 수 있어요`
const HUB_FIRST = '허브 계정으로 로그인했어요. 이 브라우저의 진행이 계정에 저장돼요'
const HUB_FRESH = '허브 계정으로 로그인했어요. 이 계정은 처음이라 새로 시작해요'
const HUB_OUT = '허브 계정에서 로그아웃했어요. 계정의 진행은 서버에 남아 있어요'
/** 받기 결과: 백업하고 받음 / 그냥 받음 / 백업을 못 써서 받지 않음 (이 브라우저 진행을 지킨다) */
type Adopted = 'backup' | 'plain' | 'blocked'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function readPending(v: unknown): Pending | null {
  if (!isRecord(v) || typeof v.id !== 'string' || v.id.length === 0 || v.id.length > 64) return null
  return Number.isInteger(v.baseRev) && (v.baseRev as number) >= 0 ? { id: v.id, baseRev: v.baseRev as number } : null
}

function readPersisted(storage: Storage | null): Persisted | null {
  try {
    const v = JSON.parse(storage?.getItem(CLOUD_KEY) ?? 'null') as Partial<Persisted> | null
    const code = typeof v?.code === 'string' ? normalizeCode(v.code) : null
    if (!code) return null
    return { code, syncedRev: Number.isInteger(v!.syncedRev) && v!.syncedRev! >= 0 ? v!.syncedRev! : 0, dirty: v!.dirty === true, pending: readPending(v!.pending), hub: parseHubLogin(v!.hub), next: parseHubLogin(v!.next) }
  } catch {
    return null
  }
}

/** 그 코드(허브 계정이면 'hub:' + 계정 ID)의 백업. 다른 코드 것을 되돌리면 그 코드의 진행을 덮으니 없는 것으로 본다 */
function readBackup(storage: Storage | null, code: string): CloudBackup | null {
  try {
    const v = JSON.parse(storage?.getItem(BACKUP_KEY) ?? 'null') as unknown
    return isRecord(v) && v.code === code && typeof v.savedAt === 'number' && typeof v.raw === 'string' ? { code, savedAt: v.savedAt, raw: v.raw } : null
  } catch {
    return null
  }
}

export function createCloudSave(deps: CloudDeps): CloudSave {
  const saved = readPersisted(deps.storage)
  let st: Persisted = saved ?? { code: makeCode(), syncedRev: 0, dirty: false, pending: null, hub: null, next: null }
  /** 변경마다 1 씩: 올리는 도중 바뀌었는지 가린다 */
  let writeSeq = 0
  let firstDirtyAt: number | null = null
  let lastChangeAt = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let inflight: Promise<boolean> | null = null
  /** 시작 때 서버와 맞추는 일이 끝났다 (그 전에는 올리기를 잡지 않는다) */
  let ready = false
  let startTimer: ReturnType<typeof setTimeout> | null = null
  let failures = 0
  /** 서버 것을 받는 중 (그 사이 persist 저장은 변경으로 치지 않는다) */
  let applying = false
  /** 너무 큼(413) 안내는 한 번만 */
  let tooBigNoticed = false
  /** 백업 못 씀 안내는 한 번만 */
  let noRoomNoticed = false
  /** 허브 세션이 끝났다 (서버가 401). 로비로 다시 들어올 때까지 올리지 않고 이 브라우저에만 둔다 */
  let expired = false

  const persist = () => {
    try {
      deps.storage?.setItem(CLOUD_KEY, JSON.stringify(st))
    } catch {
      // 저장소를 못 쓰면 이번 탭에서만 기억한다
    }
  }
  /** 지금 누구로 저장하나: 허브 계정이면 방 서버가 준 세션, 아니면 복구 코드 (서버가 Bearer 값의 모양으로 가린다) */
  const bearer = () => st.hub?.session ?? st.code
  /** 지금 신원의 이름 (백업이 누구 것인지, 맞추는 사이 신원이 바뀌었는지 가린다) */
  const idKey = () => (st.hub ? `hub:${st.hub.sub}` : st.code)
  /** 누구인지 알리는 머리말. who: 복구 코드 또는 허브 세션 */
  const authHeader = (who: string) => `Bearer ${who}`
  /** 요청 하나: ms 안에 응답(본문까지)이 안 오면 끊고 실패(throw) */
  async function send(who: string, init: RequestInit, ms: number): Promise<{ status: number; body: unknown }> {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), ms)
    try {
      const res = await deps.fetch(deps.base, { ...init, signal: ctl.signal, headers: { Authorization: authHeader(who), 'Content-Type': 'application/json' } })
      const body: unknown = await res.json().catch(() => null)
      return { status: res.status, body }
    } finally {
      clearTimeout(t)
    }
  }

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const schedule = (ms: number) => {
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      if (st.dirty) void push()
    }, ms)
  }

  /** 읽기. 없으면 null, 못 닿거나 모양이 틀리면 'error', 서버가 누구인지 못 알아보면(401: 끝난 세션, 깨진 코드) 'denied' */
  async function getSave(who: string): Promise<ServerSave | null | 'error' | 'denied'> {
    try {
      const res = await send(who, {}, GET_TIMEOUT_MS)
      if (res.status === 404) return null
      if (res.status === 401) return 'denied'
      if (res.status < 200 || res.status >= 300) return 'error'
      return parseServerSave(res.body) ?? 'error'
    } catch {
      return 'error'
    }
  }

  /** 백업 쓰기·지우기. 쓰지 못했으면(저장소 없음·공간 부족) false */
  const setBackup = (b: CloudBackup | null): boolean => {
    try {
      if (!deps.storage) return false
      if (b) deps.storage.setItem(BACKUP_KEY, JSON.stringify(b))
      else deps.storage.removeItem(BACKUP_KEY)
    } catch {
      return false
    }
    deps.onBackup?.(b)
    return true
  }

  /** 서버 것을 받는다. keepLocal: 안 올린 진행이 있어 지금 사본을 먼저 백업한다. 백업을 못 쓰면 받지 않는다 */
  async function adopt(save: ServerSave, keepLocal: boolean): Promise<Adopted> {
    clearTimer()
    applying = true
    let backedUp = false
    try {
      // 미뤄 둔 사본 저장이 받은 것을 덮어쓰지 않게 먼저 쓴다
      deps.flushLocal()
      const next = JSON.stringify(save.data)
      const raw = keepLocal ? deps.readSave() : null
      if (raw && raw !== next) {
        if (!setBackup({ code: idKey(), savedAt: deps.now(), raw })) {
          // 백업 없이 덮으면 이 진행이 사라진다: 받지 않고 안 올린 변경으로 남긴다 (다음 변경 때 다시 시도)
          st = { ...st, dirty: true, pending: null }
          persist()
          if (!noRoomNoticed) deps.notify(NO_ROOM)
          noRoomNoticed = true
          deps.onStatus('pending')
          return 'blocked'
        }
        backedUp = true
      }
      deps.writeSave(next)
      await deps.rehydrate()
    } finally {
      applying = false
    }
    st = { ...st, syncedRev: save.rev, dirty: false, pending: null }
    firstDirtyAt = null
    persist()
    deps.onStatus('saved')
    return backedUp ? 'backup' : 'plain'
  }

  /** 허브 세션이 끝났다: 안내는 한 번만 하고, 로비로 다시 들어올 때까지 올리지 않는다 (진행은 이 브라우저에 있다) */
  function expire() {
    clearTimer()
    if (!expired) deps.notify(EXPIRED)
    expired = true
    st = { ...st, pending: null }
    persist()
    deps.onStatus('pending')
  }

  function push(keepalive = false): Promise<boolean> {
    clearTimer()
    if (inflight) return inflight
    if (expired) return Promise.resolve(false)
    const raw = deps.readSave()
    if (!raw) {
      // 올릴 사본이 없다: 안 올린 것도 없다
      if (st.dirty) {
        st = { ...st, dirty: false }
        persist()
      }
      deps.onStatus('saved')
      return Promise.resolve(false)
    }
    const seq = writeSeq
    const who = bearer()
    const hub = st.hub !== null
    // 결과를 모르는 앞 쓰기가 있으면 같은 ID 로 다시 보낸다 (들어갔으면 409 에 그 ID 가 온다)
    const pending = st.pending?.baseRev === st.syncedRev ? st.pending : { id: makeCode(), baseRev: st.syncedRev }
    st = { ...st, pending }
    persist()
    deps.onStatus('syncing')
    inflight = (async () => {
      let ok = false
      let again = false
      try {
        const res = await send(who, { method: 'PUT', body: JSON.stringify({ baseRev: pending.baseRev, data: JSON.parse(raw), writeId: pending.id }), keepalive }, PUT_TIMEOUT_MS)
        if (res.status === 409) {
          const server = parseServerSave(res.body)
          if (!server) throw new Error('bad 409')
          if (server.writeId === pending.id) {
            // 앞서 보낸 내 쓰기가 들어가 있었다 (응답만 잃었다): 그 번호에 맞추고 지금 사본을 다시 올린다
            st = { ...st, syncedRev: server.rev, dirty: true, pending: null }
            persist()
            failures = 0
            again = true
            ok = true
          } else {
            const r = await adopt(server, true)
            if (r !== 'blocked') deps.notify(r === 'backup' ? CONFLICT_BACKUP : CONFLICT)
            ok = r !== 'blocked'
          }
        } else if (res.status === 401 && hub) {
          expire()
        } else if (res.status === 401) {
          // 저장된 코드가 깨졌다: 새 코드로 처음부터 올린다
          st = { ...st, code: makeCode(), syncedRev: 0, dirty: true, pending: null }
          persist()
          schedule(0)
        } else if (res.status === 413) {
          // 다시 보내도 같다: 안내만 하고 다음 변경을 기다린다
          st = { ...st, pending: null }
          persist()
          if (!tooBigNoticed) deps.notify('진행이 너무 커서 서버에 저장하지 못했어요')
          tooBigNoticed = true
          deps.onStatus('pending')
        } else if (res.status < 200 || res.status >= 300) {
          throw new Error(`save ${res.status}`)
        } else {
          const rev = parsePutReply(res.body)
          if (rev === null) throw new Error('bad reply')
          failures = 0
          const changed = writeSeq !== seq
          st = { ...st, syncedRev: rev, dirty: changed, pending: null }
          if (!changed) firstDirtyAt = null
          persist()
          deps.onStatus(changed ? 'pending' : 'saved')
          if (changed) schedule(pushDelay(firstDirtyAt ?? deps.now(), lastChangeAt, deps.now()))
          ok = true
        }
      } catch {
        // 못 닿음·시간 초과·서버 오류(429 포함): 결과를 모르는 쓰기는 pending 에 남겨 같은 ID 로 다시 보낸다
        deps.onStatus('pending')
        schedule(retryDelay(failures++))
      } finally {
        inflight = null
      }
      if (again) schedule(0)
      return ok
    })()
    return inflight
  }

  /** 맞추기가 끝났다: 그 사이 바뀐 게 남았으면 이제 올리기를 잡는다 */
  function finishStart() {
    ready = true
    if (st.dirty && !inflight && timer === null) {
      const now = deps.now()
      schedule(pushDelay(firstDirtyAt ?? now, lastChangeAt, now))
    }
  }

  /** 로비가 준 토큰으로 방 서버에 로그인한다. 안 되면(틀린 토큰·이미 쓴 토큰·서버 없음) 아무것도 바꾸지 않는다 = 토큰 없이 온 것과 같다 */
  async function login(token: string) {
    if (!deps.loginUrl) return
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), LOGIN_TIMEOUT_MS)
    try {
      const res = await deps.fetch(deps.loginUrl, { method: 'POST', body: JSON.stringify({ token }), signal: ctl.signal, headers: { 'Content-Type': 'application/json' } })
      const got = res.status === 200 ? parseHubLogin(await res.json().catch(() => null)) : null
      if (!got) return
      // 같은 계정이면 세션만 새것으로, 다른 신원이면 지금 진행을 올려 둔 뒤에 넘어간다 (enterAccount)
      if (st.hub?.sub === got.sub) {
        st = { ...st, hub: got, next: null }
        expired = false
        deps.onAccount?.(got)
      } else st = { ...st, next: got }
      persist()
    } catch {
      // 못 닿음·시간 초과: 손님(또는 앞 계정)으로 간다
    } finally {
      clearTimeout(t)
    }
  }

  /**
   * 로그인한 허브 계정(st.next)으로 넘어간다. 지금 진행은 지금 신원(손님 코드·앞 계정)으로 먼저 다 올려 둔다.
   * 그 계정에 저장이 있으면 받고 (이 브라우저 진행이 다르면 백업: 메뉴에서 되돌리면 계정으로 올라간다),
   * 없으면 손님이던 사람은 이 브라우저 진행을 계정의 첫 저장으로 올리고, 다른 계정이던 사람은 새로 시작한다.
   * 서버에 못 닿으면 false: 아무것도 바꾸지 않는다 (다음 맞추기 때 다시)
   */
  async function enterAccount(): Promise<boolean> {
    const next = st.next
    if (!next) return true
    deps.flushLocal()
    for (;;) {
      // 앞 신원의 세션이 끝났으면 올릴 수 없다: 진행은 이 브라우저에 있고, 아래에서 백업한다
      for (;;) {
        if (inflight) await inflight
        if (expired || !st.dirty || !deps.readSave()) break
        if (await push()) continue
        // 올리다 세션이 끝난 것을 알았으면 그대로 넘어간다
        if (!expired) return false
      }
      const target = await getSave(next.session)
      if (target === 'error') return false
      if (target === 'denied') {
        // 방금 받은 세션을 서버가 모른다: 로그인을 없던 일로 한다
        st = { ...st, next: null }
        persist()
        return true
      }
      deps.flushLocal()
      if (!expired && st.dirty && deps.readSave()) continue
      const wasGuest = st.hub === null
      st = { ...st, hub: next, next: null, syncedRev: 0, dirty: false, pending: null }
      expired = false
      firstDirtyAt = null
      persist()
      deps.onAccount?.(next)
      if (target) {
        const r = await adopt(target, true)
        if (r !== 'blocked') deps.notify(r === 'backup' ? HUB_ADOPT_BACKUP : HUB_ADOPT)
      } else {
        if (!wasGuest && deps.resetLocal) {
          // 다른 사람의 계정이다: 앞 계정의 진행을 복사하지 않고 새로 시작한다 (앞 진행은 그 계정에 있고, 여기에도 백업해 둔다)
          const raw = deps.readSave()
          if (raw) setBackup({ code: idKey(), savedAt: deps.now(), raw })
          deps.resetLocal()
          deps.flushLocal()
          deps.notify(HUB_FRESH)
        } else deps.notify(HUB_FIRST)
        // 계정의 첫 저장으로 올린다. 실패해도 다시 시도하도록 안 올린 변경으로 표시해 둔다
        st = { ...st, dirty: true }
        persist()
        await push()
      }
      deps.onBackup?.(readBackup(deps.storage, idKey()))
      return true
    }
  }

  /** 시작할 때 서버에 못 닿았다: 30초 뒤 처음부터 다시 맞춘다 */
  function retryStart() {
    deps.onStatus('pending')
    if (startTimer !== null) clearTimeout(startTimer)
    startTimer = setTimeout(() => {
      startTimer = null
      void start()
    }, STARTUP_RETRY_MS)
  }

  /** 지금 신원의 서버 저장과 맞춘다. 서버에 못 닿았으면 false */
  async function sync(): Promise<boolean> {
    // 확인하는 사이 신원이 바뀌면 옛 신원의 결과는 버린다
    const who = idKey()
    // 확인하는 사이 플레이로 바뀌었는지 가린다
    const seq = writeSeq
    const server = await getSave(bearer())
    if (idKey() !== who) return true
    if (server === 'denied' && st.hub) {
      expire()
      return true
    }
    if (server === 'error' || server === 'denied') return false
    if (server && st.pending && server.writeId === st.pending.id && server.rev > st.syncedRev) {
      // 서버의 최신이 응답을 못 받은 내 쓰기다: 받지 않고 그 번호에 맞춘 뒤 지금 사본을 올린다
      st = { ...st, syncedRev: server.rev, dirty: true, pending: null }
      persist()
    }
    const step = startupStep(server, st.syncedRev)
    if (step.kind === 'adopt') {
      // 안 올린 진행이 있으면(이전에 남은 변경, 또는 확인하는 사이 플레이) 백업한 뒤 받는다
      if ((await adopt(server!, st.dirty || writeSeq !== seq)) === 'backup') deps.notify(CONFLICT_BACKUP)
      return true
    }
    // 서버에 없거나 서버가 더 낡았으면 꼭 올린다. 실패해도 다시 시도하도록 안 올린 변경으로 표시해 둔다
    st = { ...st, syncedRev: step.baseRev, dirty: st.dirty || step.always }
    persist()
    if (st.dirty) await push()
    else deps.onStatus('saved')
    return true
  }

  async function start(hubToken: string | null = null) {
    persist()
    deps.onStatus('syncing')
    // 토큰은 60초짜리라 가장 먼저 쓴다 (한 번만 통한다: 다시 맞출 때는 넘기지 않는다)
    if (hubToken) await login(hubToken)
    if (!(await sync())) return retryStart()
    if (!(await enterAccount())) return retryStart()
    finishStart()
  }

  function markDirty() {
    if (applying) return
    writeSeq++
    const now = deps.now()
    firstDirtyAt ??= now
    lastChangeAt = now
    if (!st.dirty) {
      st = { ...st, dirty: true }
      persist()
    }
    deps.onStatus('pending')
    if (ready && !inflight && !expired) schedule(pushDelay(firstDirtyAt, lastChangeAt, now))
  }

  return {
    start,
    markDirty,
    hide() {
      deps.flushLocal()
      if (!ready) return
      if (inflight) void inflight.then(() => st.dirty && push(true))
      else if (st.dirty) void push(true)
    },
    code: () => st.code,
    account: () => st.hub,
    async preview(input) {
      const code = normalizeCode(input)
      if (!code) return 'bad'
      const save = await getSave(code)
      return save === null ? 'none' : save === 'denied' ? 'error' : save
    },
    async switchTo(code) {
      // 시작 맞추기 전에는 지금 진행이 서버에 있는지 모른다. 허브 계정으로 저장하는 동안에는 코드로 바꾸지 않는다
      if (!ready || st.hub) return false
      deps.flushLocal()
      for (;;) {
        // 지금 코드로 다 올려 둔 뒤에만 바꾼다 (올리는 도중 바뀐 것까지. 409 면 서버 것을 받고 백업한 뒤 이어 간다)
        for (;;) {
          if (inflight) await inflight
          if (!st.dirty || !deps.readSave()) break
          if (!(await push())) return false
        }
        // 미리보기 뒤 바뀌었을 수 있어 확인하는 지금 다시 읽는다
        const target = await getSave(code)
        if (target === null || target === 'error' || target === 'denied') return false
        deps.flushLocal()
        if (st.dirty && deps.readSave()) continue
        st = { ...st, code, syncedRev: 0, dirty: false, pending: null }
        persist()
        await adopt(target, false)
        // 메뉴의 되돌리기를 새 코드 것으로 (옛 코드 백업은 그 코드로 돌아오면 다시 보인다)
        deps.onBackup?.(readBackup(deps.storage, code))
        return true
      }
    },
    async logout() {
      // 시작 맞추기 전에는 지금 진행이 계정에 있는지 모른다. 새로 시작할 방법이 없으면 남의 진행을 손님에게 남기게 되니 하지 않는다
      const hub = st.hub
      if (!ready || !hub || !deps.resetLocal) return false
      deps.flushLocal()
      let guest: ServerSave | null | 'denied'
      for (;;) {
        // 지금 진행을 계정에 다 올려 둔 뒤에만 나간다 (올리는 도중 바뀐 것까지)
        for (;;) {
          if (inflight) await inflight
          if (expired || !st.dirty || !deps.readSave()) break
          if (await push()) continue
          // 올리다 세션이 끝난 것을 알았으면 아래에서 백업하고 나간다
          if (!expired) return false
        }
        // 로그인하기 전의 손님 진행 (그때 복구 코드로 올려 둔 것)
        const got = await getSave(st.code)
        if (got === 'error') return false
        deps.flushLocal()
        if (!expired && st.dirty && deps.readSave()) continue
        guest = got
        break
      }
      // 세션이 끝나 계정에 못 올린 진행은 그 계정 이름으로 백업한다 (다시 로그인하면 메뉴에서 되돌린다). 백업을 못 쓰면 나가지 않는다
      if (expired && st.dirty) {
        const raw = deps.readSave()
        if (raw && !setBackup({ code: idKey(), savedAt: deps.now(), raw })) return false
      }
      // 서버의 세션을 끊는다. 못 닿아도 이 브라우저에서는 잊는다 (세션은 60일 뒤 스스로 끝난다)
      if (deps.logoutUrl) {
        const ctl = new AbortController()
        const t = setTimeout(() => ctl.abort(), GET_TIMEOUT_MS)
        try {
          await deps.fetch(deps.logoutUrl, { method: 'POST', signal: ctl.signal, headers: { Authorization: authHeader(hub.session) } })
        } catch {
          // 못 닿음·시간 초과
        } finally {
          clearTimeout(t)
        }
      }
      clearTimer()
      // 복구 코드가 깨져 있었으면(401) 새 코드로 시작한다
      st = { ...st, code: guest === 'denied' ? makeCode() : st.code, hub: null, next: null, syncedRev: 0, dirty: false, pending: null }
      expired = false
      firstDirtyAt = null
      persist()
      deps.onAccount?.(null)
      if (guest && guest !== 'denied') await adopt(guest, false)
      else {
        // 손님 저장이 없다: 계정의 진행을 손님에게 남기지 않고 새로 시작해, 그것을 손님의 첫 저장으로 올린다
        deps.resetLocal()
        deps.flushLocal()
        st = { ...st, dirty: true }
        persist()
        await push()
      }
      deps.onBackup?.(readBackup(deps.storage, idKey()))
      deps.notify(HUB_OUT)
      return true
    },
    backup: () => readBackup(deps.storage, idKey()),
    async restoreBackup() {
      const b = readBackup(deps.storage, idKey())
      if (!b) return false
      clearTimer()
      applying = true
      try {
        deps.flushLocal()
        deps.writeSave(b.raw)
        await deps.rehydrate()
      } finally {
        applying = false
      }
      setBackup(null)
      // 되돌린 진행을 새 변경으로 올린다 (서버 번호 다음 번호가 된다)
      markDirty()
      deps.notify('덮어쓰기 전 진행으로 되돌렸어요')
      return true
    },
    clearBackup: () => setBackup(null),
  }
}
