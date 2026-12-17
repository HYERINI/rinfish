import { describe, expect, it } from 'vitest'
import type { AnimalView } from './animalSim'
import { NET } from '../data/net'
import { herdAt, initialHerdDelay, nextHerdDelay, pushHerd, type HerdSample } from './animalInterp'

const cow = (x: number, over: Partial<AnimalView> = {}): AnimalView => ({ id: 1, sp: 'cow', x, z: -40, h: 0, pose: 'walk', hp: 3, ...over })

describe('pushHerd', () => {
  it('뒤에 붙이고 max 개만 남긴다. 늦게 도착한 옛 목록은 버린다', () => {
    let buf: HerdSample[] = []
    for (let i = 0; i < 5; i++) buf = pushHerd(buf, { at: i, list: [cow(i)] }, 3)
    expect(buf.map((b) => b.at)).toEqual([2, 3, 4])
    expect(pushHerd(buf, { at: 3.5, list: [] }, 3)).toBe(buf)
  })
})

describe('herdAt', () => {
  const buf: HerdSample[] = [
    { at: 0, list: [cow(180, { h: 3 }), { ...cow(170), id: 2 }] },
    { at: 0.2, list: [cow(181, { h: -3, pose: 'dead', hp: 0 })] },
  ]
  it('비어 있으면 빈 목록, 범위 밖은 끝 목록', () => {
    expect(herdAt([], 1)).toEqual([])
    expect(herdAt(buf, -1)).toBe(buf[0].list)
    expect(herdAt(buf, 9)).toBe(buf[1].list)
  })
  it('두 목록 사이 위치는 선형, 방향은 짧은 쪽으로 돌고, 동작·체력은 앞 값', () => {
    const [a] = herdAt(buf, 0.1)
    expect(a.x).toBeCloseTo(180.5)
    expect(Math.abs(a.h)).toBeGreaterThan(3)
    expect([a.pose, a.hp]).toEqual(['walk', 3])
  })
  it('뒤 목록에 없는 동물(사라짐)은 앞 값 그대로, 너무 멀리 뛴 것도 잇지 않는다', () => {
    expect(herdAt(buf, 0.1)[1]).toEqual({ ...cow(170), id: 2 })
    const jump: HerdSample[] = [{ at: 0, list: [cow(180)] }, { at: 0.2, list: [cow(190)] }]
    expect(herdAt(jump, 0.1)[0].x).toBe(180)
  })
})

describe('nextHerdDelay', () => {
  const feed = (gaps: number[]) => gaps.reduce((d, g) => nextHerdDelay(d, g), initialHerdDelay())
  it('고르게 0.15초마다 오면 가장 짧은 늦춤 그대로', () => {
    expect(feed(Array(40).fill(0.15)).delay).toBe(NET.herdDelayMin)
  })
  it('가끔 긴 간격이 오면 그 간격 + 여유까지 천천히 늘리고, 최대를 넘지 않는다', () => {
    const one = nextHerdDelay(initialHerdDelay(), 0.35)
    expect(one.delay).toBeCloseTo(NET.herdDelayMin + NET.interpShift * 0.35)
    expect(feed([0.35, ...Array(20).fill(0.2)]).delay).toBeCloseTo(0.35 + NET.herdDelayPad)
    expect(feed([0.8, ...Array(20).fill(0.2)]).delay).toBe(NET.herdDelayMax)
  })
  it('긴 간격이 창(herdGapWindow 개) 밖으로 나가면 다시 줄인다', () => {
    expect(feed([0.35, ...Array(NET.herdGapWindow + 30).fill(0.2)]).delay).toBe(NET.herdDelayMin)
  })
  it('아무도 안 보내 멈춰 있던 뒤(herdGapIgnore 초과)나 0 이하 간격은 세지 않는다', () => {
    const d = initialHerdDelay()
    expect(nextHerdDelay(d, NET.herdGapIgnore + 0.5)).toBe(d)
    expect(nextHerdDelay(d, 0)).toBe(d)
  })
})
