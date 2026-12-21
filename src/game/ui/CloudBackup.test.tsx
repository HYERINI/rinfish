// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackupRow, HubLogoutRow } from './CloudBackup'
import { copyCode } from './copyCode'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('copyCode', () => {
  it('복사되면 복사했다고', async () => {
    const notify = vi.fn()
    await copyCode('ABCD-EFGH', { writeText: vi.fn(async () => {}) }, notify)
    expect(notify).toHaveBeenCalledWith('복구 코드를 복사했어요')
  })
  it('복사가 막히거나 클립보드가 없으면 직접 적어 두라고', async () => {
    const notify = vi.fn()
    await copyCode('ABCD-EFGH', { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) }, notify)
    await copyCode('ABCD-EFGH', undefined, notify)
    expect(notify.mock.calls).toEqual([['복사하지 못했어요. 코드를 직접 적어 두세요'], ['복사하지 못했어요. 코드를 직접 적어 두세요']])
  })
})

describe('BackupRow (덮어쓰기 전 진행으로 되돌리기)', () => {
  let root: Root
  let host: HTMLDivElement
  const backup = { code: 'ABCDEFGHJKMNPQRSTVWX', savedAt: new Date(2026, 10, 26, 14, 5).getTime(), raw: JSON.stringify({ state: { coins: 42, dex: { a: {}, b: {} } }, version: 5 }) }
  const click = (text: string) => act(() => [...host.querySelectorAll('button')].find((b) => b.textContent!.includes(text))!.click())
  beforeEach(() => {
    host = document.createElement('div')
    root = createRoot(host)
  })
  afterEach(() => act(() => root.unmount()))

  it('백업의 코인·도감·시각을 보이고, 확인한 뒤에만 되돌린다', async () => {
    const onRestore = vi.fn(async () => true)
    act(() => root.render(<BackupRow backup={backup} onRestore={onRestore} onClear={vi.fn()} />))
    expect(host.textContent).toContain('덮어쓰기 전 진행으로 되돌리기 (코인 42, 도감 2종, 11월 26일 14:05)')
    click('덮어쓰기 전 진행으로 되돌리기')
    expect(onRestore).not.toHaveBeenCalled()
    await act(async () => click('되돌리기'))
    expect(onRestore).toHaveBeenCalledOnce()
  })

  it('확인 창에서 취소하면 되돌리지 않는다', () => {
    const onRestore = vi.fn(async () => true)
    act(() => root.render(<BackupRow backup={backup} onRestore={onRestore} onClear={vi.fn()} />))
    click('덮어쓰기 전 진행으로 되돌리기')
    click('취소')
    expect(onRestore).not.toHaveBeenCalled()
    expect(host.textContent).toContain('덮어쓰기 전 진행으로 되돌리기 (')
  })

  it('백업 지우기', () => {
    const onClear = vi.fn()
    act(() => root.render(<BackupRow backup={backup} onRestore={vi.fn(async () => true)} onClear={onClear} />))
    click('백업 지우기')
    expect(onClear).toHaveBeenCalledOnce()
  })
})

describe('HubLogoutRow (이 브라우저에서 허브 계정 나가기)', () => {
  let root: Root
  let host: HTMLDivElement
  const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)
  const click = (text: string) => act(() => button(text)!.click())
  beforeEach(() => {
    host = document.createElement('div')
    root = createRoot(host)
  })
  afterEach(() => act(() => root.unmount()))

  it('한 번 더 물어보고, 확인한 뒤에만 나간다', async () => {
    const onLogout = vi.fn(async () => true)
    act(() => root.render(<HubLogoutRow onLogout={onLogout} />))
    click('🚪 이 브라우저에서 로그아웃')
    expect(onLogout).not.toHaveBeenCalled()
    expect(host.textContent).toContain('로그아웃할까요? 이 브라우저는 로그인하기 전의 손님 진행으로 돌아가요.')
    expect(host.textContent).toContain('계정의 진행은 서버에 남아 있어요')
    await act(async () => click('로그아웃'))
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('취소하면 나가지 않고 처음 버튼으로 돌아온다', () => {
    const onLogout = vi.fn(async () => true)
    act(() => root.render(<HubLogoutRow onLogout={onLogout} />))
    click('🚪 이 브라우저에서 로그아웃')
    click('취소')
    expect(onLogout).not.toHaveBeenCalled()
    expect(button('🚪 이 브라우저에서 로그아웃')).toBeTruthy()
    expect(host.textContent).not.toContain('로그아웃할까요?')
  })

  it('나가는 동안에는 버튼을 막아 두 번 누르지 못한다', async () => {
    let done!: (ok: boolean) => void
    const onLogout = vi.fn(() => new Promise<boolean>((r) => (done = r)))
    act(() => root.render(<HubLogoutRow onLogout={onLogout} />))
    click('🚪 이 브라우저에서 로그아웃')
    click('로그아웃')
    expect(button('나가는 중…')!.disabled).toBe(true)
    expect(button('취소')!.disabled).toBe(true)
    click('나가는 중…')
    expect(onLogout).toHaveBeenCalledOnce()
    await act(async () => done(true))
  })

  it('나가지 못했으면(서버에 못 닿음) 까닭을 보이고 다시 누를 수 있다', async () => {
    const onLogout = vi.fn(async () => false)
    act(() => root.render(<HubLogoutRow onLogout={onLogout} />))
    click('🚪 이 브라우저에서 로그아웃')
    await act(async () => click('로그아웃'))
    expect(host.textContent).toContain('지금은 로그아웃하지 못했어요. 서버 연결을 확인하고 잠시 뒤 다시 해 주세요')
    expect(button('🚪 이 브라우저에서 로그아웃')).toBeTruthy()
    click('🚪 이 브라우저에서 로그아웃')
    await act(async () => click('로그아웃'))
    expect(onLogout).toHaveBeenCalledTimes(2)
  })
})
