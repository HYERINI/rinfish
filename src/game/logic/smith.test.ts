import { describe, expect, it } from 'vitest'
import { MINE_WALLS, ORES, ORE_NODES } from '../data/mine'
import { MAX_PICK_TIER, PICKAXES, pickaxeOf } from '../data/pickaxe'
import { NO_ITEMS } from './inventory'
import { hitOre } from './mining'
import { canMineOre, minableOres, missingOres, upgradePick } from './smith'

const bag = (over: Partial<typeof NO_ITEMS>) => ({ ...NO_ITEMS, ...over })

describe('곡괭이 등급 (data/pickaxe)', () => {
  it('돌 → 구리 → 철. 처음 것은 값이 없고, 갈수록 한 번에 더 깎는다', () => {
    expect(PICKAXES.map((p) => p.id)).toEqual(['stone', 'copper', 'iron'])
    expect(PICKAXES[0].cost).toBeNull()
    for (let i = 1; i < PICKAXES.length; i++) {
      expect(PICKAXES[i].cost).not.toBeNull()
      expect(PICKAXES[i].power).toBeGreaterThan(PICKAXES[i - 1].power)
    }
    expect(pickaxeOf(99).id).toBe('iron')
    expect(pickaxeOf(-3).id).toBe('stone')
  })
  it('강화 재료는 그 전 등급 곡괭이로 캘 수 있는 광석뿐이다 (막히지 않는다)', () => {
    for (let i = 1; i < PICKAXES.length; i++) {
      for (const ore of Object.keys(PICKAXES[i].cost!.ores)) expect(canMineOre(i - 1, ore as keyof typeof ORES)).toBe(true)
    }
  })
  it('모든 광석과 금 간 벽은 어떤 등급으로든 캘 수 있다', () => {
    for (const ore of Object.keys(ORES)) expect(ORES[ore as keyof typeof ORES].tier).toBeLessThanOrEqual(MAX_PICK_TIER)
    for (const w of MINE_WALLS) expect(w.tier).toBeLessThanOrEqual(MAX_PICK_TIER)
  })
  it('금 간 벽을 부술 곡괭이(구리)는 첫 방에서 나오는 광석만으로 만든다', () => {
    const firstRoom = new Set(ORE_NODES.filter((n) => !n.deep && !n.lower && !n.lava).map((n) => n.ore))
    for (const w of MINE_WALLS) {
      for (let i = 1; i <= w.tier; i++) for (const ore of Object.keys(PICKAXES[i].cost!.ores)) expect(firstRoom.has(ore as keyof typeof ORES)).toBe(true)
    }
  })
})

describe('캘 수 있는 광석', () => {
  it('돌 곡괭이: 돌·구리 / 구리 곡괭이: 철까지 / 철 곡괭이: 은·금·루비까지', () => {
    expect(minableOres(0)).toEqual(['stone', 'copper'])
    expect(minableOres(1)).toEqual(['stone', 'copper', 'iron'])
    expect(minableOres(2)).toEqual(['stone', 'copper', 'iron', 'silver', 'gold', 'ruby'])
    expect(canMineOre(0, 'iron')).toBe(false)
    expect(canMineOre(1, 'gold')).toBe(false)
  })
  it('좋은 곡괭이는 한 번에 더 깎는다: 금(6번)을 철 곡괭이(3)는 두 번에', () => {
    const full = { left: ORES.gold.hits, respawnAt: null }
    const a = hitOre(full, 'gold', 10, 3)
    expect(a.state.left).toBe(3)
    expect(a.mined).toBe(false)
    const b = hitOre(a.state, 'gold', 11, 3)
    expect(b.mined).toBe(true)
    expect(b.state.left).toBe(0)
    // 남은 것보다 세게 쳐도 0 아래로 내려가지 않는다
    expect(hitOre({ left: 1, respawnAt: null }, 'stone', 5, 3).state.left).toBe(0)
  })
})

describe('대장간 강화 (upgradePick)', () => {
  const cost = PICKAXES[1].cost!
  it('코인과 광석을 내고 한 등급 오른다', () => {
    const r = upgradePick(250, bag({ stone: 10, copper: 5 }), 0)
    expect(r).toEqual({ ok: true, coins: 250 - cost.coins, items: bag({ stone: 10 - cost.ores.stone!, copper: 5 - cost.ores.copper! }), tier: 1 })
  })
  it('코인이 모자라면 아무것도 빼지 않는다', () => {
    expect(upgradePick(cost.coins - 1, bag({ stone: 10, copper: 5 }), 0)).toEqual({ ok: false, reason: 'coins' })
  })
  it('광석이 하나라도 모자라면 못 한다. 무엇이 모자란지 알려 준다', () => {
    const items = bag({ stone: 10, copper: 1 })
    expect(upgradePick(999, items, 0)).toEqual({ ok: false, reason: 'ores' })
    expect(missingOres(items, 0)).toEqual([{ ore: 'copper', need: cost.ores.copper, have: 1 }])
    expect(missingOres(bag({ stone: 10, copper: 5 }), 0)).toEqual([])
  })
  it('가장 높은 등급이면 더 못 올린다', () => {
    expect(upgradePick(9999, bag({ stone: 99, copper: 99, iron: 99 }), MAX_PICK_TIER)).toEqual({ ok: false, reason: 'max' })
    expect(missingOres(NO_ITEMS, MAX_PICK_TIER)).toEqual([])
  })
})
