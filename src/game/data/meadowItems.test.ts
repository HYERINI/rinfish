import { describe, expect, it } from 'vitest'
import * as eunji from '../../meadow/vendor/items.js'
import { DROPS, FARM_DISH_IDS, FARM_ITEM_IDS, GEAR_ITEM_IDS, ITEMS, ITEM_IDS, MEADOW_DISH_IDS, ORE_IDS, RAW_ITEM_IDS, RECIPES, getRecipe, rollDrops } from './meadowItems'

describe('은지 아이템 TS 복사본', () => {
  it('25종 물건(재료 12 + 요리 13)의 이름·아이콘·태그·포만감이 은지 items.js 와 같다 (순서까지)', () => {
    // 광석·도구·목장 것은 은지 사전 뒤에 붙는다
    const eunjiIds = ITEM_IDS.slice(0, 25)
    expect(eunjiIds).toEqual(Object.keys(eunji.ITEMS))
    expect(eunjiIds).toHaveLength(25)
    for (const id of eunjiIds) expect(ITEMS[id]).toEqual(eunji.ITEMS[id])
  })
  it('광석 6종은 사전 맨 끝에 있고 먹을 수 없다 (포만감·태그 없음)', () => {
    expect(ITEM_IDS.slice(25)).toEqual([...ORE_IDS, ...GEAR_ITEM_IDS, ...FARM_ITEM_IDS, ...FARM_DISH_IDS])
    for (const id of ORE_IDS) {
      expect(ITEMS[id].sate).toBeUndefined()
      expect(ITEMS[id].tags).toEqual([])
    }
  })
  it('배합법 앞 13가지가 같고, 요리마다 배합법이 하나씩 있다', () => {
    expect(RECIPES.slice(0, 13)).toEqual(eunji.RECIPES)
    expect(MEADOW_DISH_IDS).toHaveLength(13 + FARM_DISH_IDS.length)
    expect(RECIPES.map((r) => r.result).sort()).toEqual([...MEADOW_DISH_IDS].sort())
  })
  it('목장 요리는 목장 재료(우유·송로버섯)를 쓴다', () => {
    for (const id of FARM_DISH_IDS) {
      expect(ITEMS[id].tags).toEqual(['dish'])
      expect(getRecipe(id).ingredients.some((g) => 'id' in g && (FARM_ITEM_IDS as string[]).includes(g.id))).toBe(true)
    }
  })
})

describe('전리품 (은지 DROPS)', () => {
  it('동물 7종의 전리품 표가 은지 items.js 와 같다', () => {
    expect(DROPS).toEqual(eunji.DROPS)
  })
  it('확률 없는 것은 늘, 확률 있는 것은 굴려서 (rng 가 p 보다 작을 때만)', () => {
    expect(rollDrops('cow', () => 0.99)).toEqual(['beef', 'beef', 'bone'])
    expect(rollDrops('hog', () => 0.99)).toEqual(['boar', 'boar'])
    expect(rollDrops('hog', () => 0)).toEqual(['boar', 'boar', 'fat', 'bone'])
    expect(rollDrops('chick', () => 0.4)).toEqual(['chicken', 'egg'])
  })
})

describe('RAW_ITEM_IDS', () => {
  it('요리가 아닌 재료 전부 (사전 순서). 전리품 DROPS 는 모두 그 안에 있다', () => {
    expect(RAW_ITEM_IDS).toEqual(['beef', 'pork', 'boar', 'venison', 'rabbit', 'foxmeat', 'chicken', 'egg', 'bone', 'fat', 'pumpkin', 'mushroom', ...ORE_IDS, ...GEAR_ITEM_IDS, ...FARM_ITEM_IDS])
    for (const list of Object.values(DROPS)) for (const d of list) expect(RAW_ITEM_IDS).toContain(d.id)
  })
})
