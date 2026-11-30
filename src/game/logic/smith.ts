import { ORE_IDS, type OreId } from '../data/meadowItems'
import { ORES } from '../data/mine'
import { MAX_PICK_TIER, PICKAXES, pickaxeOf } from '../data/pickaxe'
import { removeItems, type ItemCounts } from './inventory'

/** 강화 못 하는 이유: 이미 가장 높은 등급, 코인이 모자람, 광석이 모자람 */
export type UpgradeBlock = 'max' | 'coins' | 'ores'
export type UpgradeResult = { ok: true; coins: number; items: ItemCounts; tier: number } | { ok: false; reason: UpgradeBlock }

/** 다음 등급으로 올리는 데 모자란 광석 (다 있으면 빈 목록) */
export function missingOres(items: ItemCounts, tier: number): { ore: OreId; need: number; have: number }[] {
  const cost = tier >= MAX_PICK_TIER ? null : PICKAXES[tier + 1].cost
  if (!cost) return []
  return ORE_IDS.filter((ore) => (cost.ores[ore] ?? 0) > items[ore]).map((ore) => ({ ore, need: cost.ores[ore] ?? 0, have: items[ore] }))
}

/**
 * 대장간에서 곡괭이를 한 등급 올린다: 코인과 광석을 내고 tier + 1.
 * 한 번에 한 등급씩만 (돌 → 구리 → 철)
 */
export function upgradePick(coins: number, items: ItemCounts, tier: number): UpgradeResult {
  if (tier >= MAX_PICK_TIER) return { ok: false, reason: 'max' }
  const cost = PICKAXES[tier + 1].cost
  if (!cost) return { ok: false, reason: 'max' }
  if (coins < cost.coins) return { ok: false, reason: 'coins' }
  let left: ItemCounts | null = items
  for (const ore of ORE_IDS) {
    const n = cost.ores[ore] ?? 0
    if (n > 0 && left) left = removeItems(left, ore, n)
  }
  if (!left) return { ok: false, reason: 'ores' }
  return { ok: true, coins: coins - cost.coins, items: left, tier: tier + 1 }
}

/** 이 등급 곡괭이로 캘 수 있는 광석인가 (ORES 의 tier 이상이어야 한다) */
export function canMineOre(tier: number, ore: OreId): boolean {
  return tier >= ORES[ore].tier
}

/** 이 등급으로 캘 수 있는 광석 목록 */
export function minableOres(tier: number): OreId[] {
  return ORE_IDS.filter((ore) => canMineOre(tier, ore))
}

/** 광석·벽을 캐려면 필요한 곡괭이 이름 (안내 글) */
export const pickNameFor = (tier: number): string => pickaxeOf(tier).name
