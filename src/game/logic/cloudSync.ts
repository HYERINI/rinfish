/** 서버 저장 판단 (순수). 설계: docs/superpowers/specs/2026-11-26-server-save-design.md */

import { cleanText } from './roomKey'
import { SAVE_VERSION } from './saveMigration'

/** 서버에 있는 저장 (rev = 저장 번호, writeId = 그 저장을 만든 쓰기 요청 ID) */
export type ServerSave = { rev: number; data: unknown; savedAt: number; writeId?: string }
/** 시작할 때 할 일: 서버 것 받기, 또는 baseRev 로 올리기 (always 가 아니면 안 올린 변경이 있을 때만) */
export type StartupStep = { kind: 'adopt' } | { kind: 'push'; baseRev: number; always: boolean }

/** 마지막 변경 뒤 이만큼 조용하면 올린다 */
export const PUSH_QUIET_MS = 3000
/** 계속 바뀌어도 처음 변경 뒤 이만큼이면 올린다 */
export const PUSH_MAX_WAIT_MS = 15000
/** 로딩 화면이 서버 응답을 기다리는 최대 시간 */
export const STARTUP_WAIT_MS = 3000
/** 시작할 때 서버에 못 닿으면 다시 시도하는 간격 */
export const STARTUP_RETRY_MS = 30000
/** 서버 읽기·쓰기를 기다리는 최대 시간. 넘으면 실패로 보고 다시 시도한다 */
export const GET_TIMEOUT_MS = 8000
export const PUT_TIMEOUT_MS = 10000
const RETRY_MS = [5000, 15000, 30000]

/** 방 서버 주소(wss://…)에서 저장 주소(https://…/save) */
export function saveUrl(roomServer: string): string {
  return roomServer.replace(/\/+$/, '').replace(/^ws(s?):\/\//, 'http$1://') + '/save'
}

/** 방 서버 주소(wss://…)에서 허브 로그인 주소(https://…/hub/login) */
export function hubLoginUrl(roomServer: string): string {
  return saveUrl(roomServer).replace(/\/save$/, '/hub/login')
}

/** 방 서버 주소(wss://…)에서 허브 로그아웃 주소(https://…/hub/logout) */
export function hubLogoutUrl(roomServer: string): string {
  return saveUrl(roomServer).replace(/\/save$/, '/hub/logout')
}

/** 허브 로그인 (docs/hub/game-entry-contract.md v4): 계정 ID, 방 서버가 준 세션, 표시용 이름 */
export type HubLogin = { sub: string; session: string; name: string | null }
/**
 * 허브 로그인을 기다리는 최대 시간. 토큰은 한 번만 통해서, 서버가 받아 준 뒤에 끊으면 이번 입장의 로그인을 잃는다.
 * 로딩 중에는 화면이 바빠 응답 처리가 늦을 수 있으니 넉넉히 둔다 (토큰 수명은 60~90초)
 */
export const LOGIN_TIMEOUT_MS = 20000
/** 허브 토큰이 있을 때 로딩 화면이 기다리는 최대 시간 (로그인하고 계정의 진행을 받는다) */
export const LOGIN_WAIT_MS = 7000

/** 허브 이름 최대 길이 (계약: 1~16자) */
const HUB_NAME_MAX = 16
const SESSION = /^hub\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

/** 방 서버의 로그인 응답, 또는 브라우저에 적어 둔 로그인. 모양이 틀리면 null. 이름은 표시용이라 hub_name 처럼 다듬는다 */
export function parseHubLogin(v: unknown): HubLogin | null {
  if (!isRecord(v) || typeof v.sub !== 'string' || v.sub.length === 0 || v.sub.length > 64) return null
  if (typeof v.session !== 'string' || v.session.length > 256 || !SESSION.test(v.session)) return null
  const name = typeof v.name === 'string' ? [...cleanText(v.name)].slice(0, HUB_NAME_MAX).join('').trim() || null : null
  return { sub: v.sub, session: v.session, name }
}

/** syncedRev: 이 브라우저가 서버와 마지막으로 맞춘 번호 */
export function startupStep(server: ServerSave | null, syncedRev: number): StartupStep {
  if (!server) return { kind: 'push', baseRev: 0, always: true }
  if (server.rev > syncedRev) return { kind: 'adopt' }
  return { kind: 'push', baseRev: server.rev, always: server.rev < syncedRev }
}

/** 지금부터 올리기까지 기다릴 시간(ms) */
export function pushDelay(firstDirtyAt: number, lastChangeAt: number, now: number): number {
  return Math.max(0, Math.min(lastChangeAt + PUSH_QUIET_MS, firstDirtyAt + PUSH_MAX_WAIT_MS) - now)
}

/** attempt 번째(0부터) 실패 뒤 다시 시도까지 */
export function retryDelay(attempt: number): number {
  return RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]
}

/** 확인 창에 보일 요약. 저장본({state, version})이 아니면 null */
export function summarize(data: unknown): { coins: number; dex: number } | null {
  if (typeof data !== 'object' || data === null) return null
  const state = (data as { state?: unknown }).state
  if (typeof state !== 'object' || state === null) return null
  const { coins, dex } = state as { coins?: unknown; dex?: unknown }
  return {
    coins: typeof coins === 'number' && coins >= 0 ? coins : 0,
    dex: typeof dex === 'object' && dex !== null ? Object.keys(dex).length : 0,
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * 진행 저장본 모양: 이 게임이 읽을 수 있는 version 과, 처음부터 있던 핵심 필드(코인·장비·가방·도감)의 기본 타입.
 * 더 새 버전을 받으면 옛 탭이 모르는 필드를 버리고 덮는다. 진행 초기화도 모든 필드를 초기값으로 채우므로,
 * 핵심 필드가 빠진 저장은 망가진 것이다 (받으면 이 브라우저 사본을 덮고, 불러올 때 기본값으로 바뀐다)
 */
function isProgressSave(d: unknown): d is Record<string, unknown> {
  if (!isRecord(d) || !Number.isInteger(d.version) || (d.version as number) < 0 || (d.version as number) > SAVE_VERSION) return false
  const s = d.state
  return isRecord(s) && Number.isFinite(s.coins) && isRecord(s.gear) && Array.isArray(s.inventory) && isRecord(s.dex)
}

/** 서버가 준 저장본(읽기 200, 쓰기 409)을 쓰기 전에 검사한다. 모양이 틀리면 null */
export function parseServerSave(v: unknown): ServerSave | null {
  if (!isRecord(v) || !Number.isInteger(v.rev) || (v.rev as number) < 1 || !isProgressSave(v.data)) return null
  if (v.writeId !== undefined && typeof v.writeId !== 'string') return null
  return { rev: v.rev as number, data: v.data, savedAt: typeof v.savedAt === 'number' ? v.savedAt : 0, ...(v.writeId !== undefined && { writeId: v.writeId as string }) }
}

/** 쓰기 성공(200) 응답의 새 저장 번호. 모양이 틀리면 null */
export function parsePutReply(v: unknown): number | null {
  return isRecord(v) && Number.isInteger(v.rev) ? (v.rev as number) : null
}
