import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy, roomOrigins } from './csp.ts'

const directive = (csp: string, name: string) =>
  csp
    .split('; ')
    .find((d) => d.startsWith(name + ' '))
    ?.split(' ')
    .slice(1)

describe('roomOrigins', () => {
  it('wss 주소에서 https 와 wss 두 주소를 만든다', () => {
    expect(roomOrigins('wss://rooms.example.workers.dev')).toEqual(['https://rooms.example.workers.dev', 'wss://rooms.example.workers.dev'])
  })
  it('로컬 서버(ws)는 http 와 ws, 포트도 그대로', () => {
    expect(roomOrigins('ws://127.0.0.1:8787')).toEqual(['http://127.0.0.1:8787', 'ws://127.0.0.1:8787'])
  })
  it('경로와 끝 빗금은 뗀다', () => {
    expect(roomOrigins('wss://rooms.example.dev/some/path/')).toEqual(['https://rooms.example.dev', 'wss://rooms.example.dev'])
  })
  it('주소가 없으면 빈 목록 (혼자 하기만)', () => {
    expect(roomOrigins(undefined)).toEqual([])
    expect(roomOrigins('')).toEqual([])
  })
  it('주소 모양이 아니거나 ws 가 아니면 빌드를 멈추게 던진다', () => {
    expect(() => roomOrigins('rooms.example.dev')).toThrow()
    expect(() => roomOrigins('https://rooms.example.dev')).toThrow()
  })
})

describe('contentSecurityPolicy', () => {
  const csp = contentSecurityPolicy('wss://rooms.example.dev')

  it('코드는 같은 서버 파일만: 끼워 넣은 스크립트와 eval 을 허락하지 않는다', () => {
    const script = directive(csp, 'script-src')
    expect(script).toEqual(["'self'", "'wasm-unsafe-eval'"])
    expect(csp).not.toContain("'unsafe-eval'")
    expect(script).not.toContain("'unsafe-inline'")
  })
  it('밖으로 나가는 요청은 같은 서버와 방 서버뿐', () => {
    expect(directive(csp, 'connect-src')).toEqual(["'self'", 'blob:', 'https://rooms.example.dev', 'wss://rooms.example.dev'])
  })
  it('방 서버가 없으면 같은 서버만', () => {
    expect(directive(contentSecurityPolicy(null), 'connect-src')).toEqual(["'self'", 'blob:'])
  })
  it('어디에도 아무 곳이나(*) 또는 https: 전체를 허락하지 않는다', () => {
    expect(csp).not.toMatch(/(^|\s)(\*|https:|http:|wss:|ws:)(\s|;|$)/)
  })
  it('나머지는 같은 서버로 묶고 플러그인·base 바꾸기를 막는다', () => {
    expect(directive(csp, 'default-src')).toEqual(["'self'"])
    expect(directive(csp, 'object-src')).toEqual(["'none'"])
    expect(directive(csp, 'base-uri')).toEqual(["'self'"])
  })
  it('meta 태그에 넣어도 깨지지 않는다 (큰따옴표·꺾쇠 없음)', () => {
    expect(csp).not.toMatch(/["<>]/)
  })
})
