import { DurableObject } from 'cloudflare:workers'
import type { Env } from './room'
import { NO_HUB_STATE, loginHub, logoutHub, makeSecret, sessionAlive, sha256Hex, type HubState } from './hubAuth'
import { SAVE_MAX_BYTES, handleSave, readLimited, type StoredSave } from './saveRules'

/** 워커가 허브 계정 요청에 붙이는 머리말: 세션 비밀값. 브라우저가 보낸 같은 이름의 머리말은 워커가 지운다 */
export const HUB_SESSION_HEADER = 'X-Hub-Session'
/** 워커만 부르는 안쪽 주소: 확인된 토큰으로 세션 만들기 */
export const HUB_LOGIN_PATH = '/hub/login'
/** 워커만 부르는 안쪽 주소: 머리말의 세션을 끊기 (로그아웃) */
export const HUB_LOGOUT_PATH = '/hub/logout'

/**
 * 한 사람의 진행 저장. 객체 이름 = 'code:' + 복구 코드의 sha256 (손님) 또는 'hub:' + 허브 계정 ID (로그인).
 * 요청을 하나씩 차례로 처리하므로 저장 번호 판정이 섞이지 않는다.
 * 규칙은 saveRules.handleSave 에 있고 여기서는 저장소를 읽고 쓰기만 한다.
 * 허브 계정 객체는 'hub' 칸에 세션과 이미 쓴 토큰을 두고, 세션이 맞을 때만 저장을 읽고 쓴다
 */
export class Save extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname
    if (path === HUB_LOGIN_PATH) return this.login(request)
    const secret = request.headers.get(HUB_SESSION_HEADER)
    if (path === HUB_LOGOUT_PATH) return this.logout(secret)
    if (secret !== null) {
      const hub = (await this.ctx.storage.get<HubState>('hub')) ?? NO_HUB_STATE
      if (!sessionAlive(hub, await sha256Hex(secret), Date.now())) return Response.json({}, { status: 401 })
    }
    // 한도+1 바이트에서 읽기를 멈춘다 (본문 전체를 메모리에 올리지 않는다)
    const text = request.method === 'PUT' ? await readLimited(request.body, SAVE_MAX_BYTES) : ''
    if (text === null) return Response.json({}, { status: 413 })
    const stored = (await this.ctx.storage.get<StoredSave>('save')) ?? null
    const reply = handleSave(request.method, text, stored, Date.now())
    if (reply.store) await this.ctx.storage.put('save', reply.store)
    return Response.json(reply.body, { status: reply.status })
  }

  /** 워커가 토큰을 확인한 뒤 부른다 { tokenHash, tokenExp }. 이미 쓴 토큰이면 409, 아니면 새 세션 비밀값 */
  private async login(request: Request): Promise<Response> {
    const { tokenHash, tokenExp } = await request.json<{ tokenHash: string; tokenExp: number }>()
    const secret = makeSecret()
    const hub = (await this.ctx.storage.get<HubState>('hub')) ?? NO_HUB_STATE
    const next = loginHub(hub, tokenHash, tokenExp, await sha256Hex(secret), Date.now())
    if (!next) return Response.json({}, { status: 409 })
    await this.ctx.storage.put('hub', next)
    return Response.json({ secret })
  }

  /** 그 세션을 끊는다. 이미 없는 세션이어도 204 (다시 보내도 결과가 같다). 저장과 다른 기기의 세션은 그대로 */
  private async logout(secret: string | null): Promise<Response> {
    if (secret === null) return Response.json({}, { status: 401 })
    const hub = await this.ctx.storage.get<HubState>('hub')
    if (hub) {
      const next = logoutHub(hub, await sha256Hex(secret))
      if (next.sessions.length !== hub.sessions.length) await this.ctx.storage.put('hub', next)
    }
    return new Response(null, { status: 204 })
  }
}
