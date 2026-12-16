import { describe, expect, it } from 'vitest'
import { FARM } from '../data/farm'
import { NO_LAY, milkLeft, stepLaying } from './farmProduce'

const pen = (chick: number, pig = 0, cow = 0) => ({ cow, pig, chick })

describe('stepLaying', () => {
  it('목장에 병아리가 없으면 아무것도 안 나오고 시간도 안 쌓인다', () => {
    const r = stepLaying({ chick: 50, pig: 20 }, pen(0), 10, 0)
    expect(r.laid).toEqual([])
    expect(r.timers).toEqual(NO_LAY)
  })

  it('한 마리면 every 초마다 하나, 세 마리면 세 배 빨리', () => {
    const every = FARM.lay.chick.every
    let one = NO_LAY
    let three = NO_LAY
    let a = 0
    let b = 0
    for (let t = 0; t < every * 3; t++) {
      const r1 = stepLaying(one, pen(1), 1, 0)
      const r3 = stepLaying(three, pen(3), 1, 0)
      one = r1.timers
      three = r3.timers
      a += r1.laid.length
      b += r3.laid.length
    }
    expect(a).toBe(3)
    expect(b).toBe(9)
  })

  it('병아리는 달걀, 돼지는 송로버섯 (따로 센다)', () => {
    const r = stepLaying({ chick: FARM.lay.chick.every - 1, pig: FARM.lay.pig.every - 1 }, pen(1, 1), 1, 0)
    expect(r.laid).toEqual(['chick', 'pig'])
    expect(FARM.lay.chick.item).toBe('egg')
    expect(FARM.lay.pig.item).toBe('truffle')
  })

  it('바닥이 꽉 차면 기다렸다가, 주우면 바로 나온다', () => {
    const full = stepLaying({ chick: FARM.lay.chick.every - 1, pig: 0 }, pen(2), 5, FARM.groundMax)
    expect(full.laid).toEqual([])
    expect(full.timers.chick).toBe(FARM.lay.chick.every)
    const after = stepLaying(full.timers, pen(2), 0.016, FARM.groundMax - 1)
    expect(after.laid).toEqual(['chick'])
  })

  it('한 자리만 남았으면 하나만 나온다', () => {
    const r = stepLaying({ chick: FARM.lay.chick.every, pig: FARM.lay.pig.every }, pen(1, 1), 1, FARM.groundMax - 1)
    expect(r.laid).toEqual(['chick'])
    expect(r.timers.pig).toBe(FARM.lay.pig.every)
  })
})

describe('milkLeft', () => {
  it('소 한 마리에 하루 한 번', () => {
    expect(milkLeft({ day: 3, n: 0 }, 3, 2)).toBe(2)
    expect(milkLeft({ day: 3, n: 1 }, 3, 2)).toBe(1)
    expect(milkLeft({ day: 3, n: 2 }, 3, 2)).toBe(0)
  })
  it('날이 바뀌면 다시 짤 수 있다. 소가 없으면 0', () => {
    expect(milkLeft({ day: 3, n: 2 }, 4, 2)).toBe(2)
    expect(milkLeft({ day: 3, n: 0 }, 3, 0)).toBe(0)
    // 소가 줄어 기록보다 적어도 음수가 되지 않는다
    expect(milkLeft({ day: 3, n: 2 }, 3, 1)).toBe(0)
  })
})
