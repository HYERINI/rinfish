import { describe, expect, it } from 'vitest'
import { SEA_GRID, SEA_SNAP, seaAxis, snapSea } from './seaGrid'

describe('seaAxis', () => {
  const axis = seaAxis()

  it('가운데를 기준으로 대칭이고 작은 값부터 늘어선다', () => {
    for (let i = 1; i < axis.length; i++) expect(axis[i]).toBeGreaterThan(axis[i - 1])
    axis.forEach((v, i) => expect(v).toBeCloseTo(-axis[axis.length - 1 - i]))
    expect(axis).toContain(0)
  })

  it('가까운 곳은 촘촘한 칸, 그 바깥은 중간 칸이다', () => {
    const near = axis.filter((v) => Math.abs(v) <= SEA_GRID.fineHalf)
    for (let i = 1; i < near.length; i++) expect(near[i] - near[i - 1]).toBeCloseTo(SEA_GRID.fine)
    const mid = axis.filter((v) => v >= SEA_GRID.fineHalf && v <= SEA_GRID.midHalf)
    for (let i = 1; i < mid.length; i++) expect(mid[i] - mid[i - 1]).toBeCloseTo(SEA_GRID.mid)
  })

  it('물결이 있는 칸의 줄은 판을 옮겨도 같은 격자 위에 놓인다', () => {
    // 촘촘한 칸은 fine 의 배수, 중간 칸은 옮기는 간격(SEA_SNAP)의 배수
    for (const v of axis.filter((a) => Math.abs(a) <= SEA_GRID.fineHalf)) expect(Math.abs((v / SEA_GRID.fine) % 1)).toBeCloseTo(0)
    for (const v of axis.filter((a) => Math.abs(a) >= SEA_GRID.fineHalf && Math.abs(a) <= SEA_GRID.midHalf)) expect(Math.abs((v / SEA_SNAP) % 1)).toBeCloseTo(0)
    expect((SEA_SNAP / SEA_GRID.fine) % 1).toBe(0)
  })

  it('물결은 성긴 칸에 닿기 전에 평평해진다', () => {
    expect(SEA_GRID.waveFadeEnd).toBeLessThanOrEqual(SEA_GRID.midHalf)
    expect(SEA_GRID.waveFadeStart).toBeLessThan(SEA_GRID.waveFadeEnd)
  })

  it('어디에 서 있어도 바다 판(450 x 340m) 끝까지 덮는다', () => {
    expect(axis[axis.length - 1]).toBeGreaterThanOrEqual(450 + SEA_SNAP)
  })

  it('삼각형 수가 예전 고른 격자(138,000)보다 훨씬 적다', () => {
    const cells = axis.length - 1
    expect(cells * cells * 2).toBeLessThan(20000)
  })
})

describe('snapSea', () => {
  it('격자 간격의 배수로 맞춘다', () => {
    expect(snapSea(0.4)).toBe(0)
    expect(snapSea(4.6)).toBe(6)
    expect(snapSea(-7.4)).toBe(-6)
  })
})
