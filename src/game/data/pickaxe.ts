import type { OreId } from './meadowItems'

/**
 * 곡괭이 등급 (마을 대장간에서 광석과 코인으로 강화한다. 낮은 것부터 차례로).
 * power: 한 번 내려칠 때 깎는 양 (광맥의 hits 를 이만큼씩 줄인다. 클수록 빨리 캔다),
 * cost: 이 등급으로 올리는 값 (처음 곡괭이는 null), color: 창에 보이는 색
 */
export type Pickaxe = { id: 'stone' | 'copper' | 'iron'; name: string; power: number; cost: { coins: number; ores: Partial<Record<OreId, number>> } | null; color: string }

export const PICKAXES: Pickaxe[] = [
  { id: 'stone', name: '돌 곡괭이', power: 1, cost: null, color: '#8d8f96' },
  { id: 'copper', name: '구리 곡괭이', power: 2, cost: { coins: 100, ores: { stone: 6, copper: 3 } }, color: '#e07a3a' },
  { id: 'iron', name: '철 곡괭이', power: 3, cost: { coins: 300, ores: { copper: 5, iron: 5 } }, color: '#9fb0c2' },
]

/** 가장 높은 등급 번호 (PICKAXES 순서) */
export const MAX_PICK_TIER = PICKAXES.length - 1

/** 등급 번호 → 곡괭이 (범위 밖이면 가장 가까운 것) */
export const pickaxeOf = (tier: number): Pickaxe => PICKAXES[Math.min(MAX_PICK_TIER, Math.max(0, Math.trunc(tier) || 0))]
