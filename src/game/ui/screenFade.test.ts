import { describe, expect, it } from 'vitest'
import { FADE, fadeOpacity } from './screenFade'

describe('장면 전환 까만 막 (fadeOpacity)', () => {
  it('어두워졌다가, 까만 채로 잠깐 있다가, 다시 밝아진다', () => {
    expect(fadeOpacity(-1)).toBe(0)
    expect(fadeOpacity(0)).toBe(0)
    expect(fadeOpacity(FADE.out / 2)).toBeCloseTo(0.5)
    expect(fadeOpacity(FADE.out)).toBe(1)
    expect(fadeOpacity(FADE.out + FADE.hold / 2)).toBe(1)
    expect(fadeOpacity(FADE.out + FADE.hold + FADE.in / 2)).toBeCloseTo(0.5)
    expect(fadeOpacity(FADE.out + FADE.hold + FADE.in)).toBe(0)
    expect(fadeOpacity(99)).toBe(0)
  })
  it('전체가 1초를 넘지 않는다 (기다리게 하지 않는다)', () => {
    expect(FADE.out + FADE.hold + FADE.in).toBeLessThan(1)
  })
})
