import type { LivestockId } from '../data/animals'
import { FARM, LAYERS, type LayerId } from '../data/farm'

/** 종마다 다음 것을 내놓을 때까지 쌓인 시간 (초 × 마릿수) */
export type LayTimers = Record<LayerId, number>
export const NO_LAY: LayTimers = { chick: 0, pig: 0 }

/**
 * 목장 가축이 달걀·송로버섯을 내놓을 때를 센다. penned: 목장에 사는 수, onGround: 지금 목장 바닥에 쌓인 것.
 * 한 번에 종마다 하나까지. 바닥이 꽉 차면(FARM.groundMax) 내놓지 않고 기다린다 (주우면 바로 나온다).
 * 목장에 그 종이 없으면 쌓인 시간을 버린다
 */
export function stepLaying(timers: LayTimers, penned: Record<LivestockId, number>, dt: number, onGround: number): { timers: LayTimers; laid: LayerId[] } {
  const next = { ...timers }
  const laid: LayerId[] = []
  for (const sp of LAYERS) {
    const n = penned[sp]
    if (n <= 0) {
      next[sp] = 0
      continue
    }
    const every = FARM.lay[sp].every
    const t = next[sp] + dt * n
    if (t < every) next[sp] = t
    else if (onGround + laid.length >= FARM.groundMax) next[sp] = every
    else {
      next[sp] = t - every
      laid.push(sp)
    }
  }
  return { timers: next, laid }
}

/** 오늘 우유를 짠 기록: day 날에 n 번 */
export type Milked = { day: number; n: number }

/** 오늘(day) 더 짤 수 있는 횟수: 목장의 소 한 마리에 하루 한 번 */
export function milkLeft(milked: Milked, day: number, cows: number): number {
  return Math.max(0, cows - (milked.day === day ? milked.n : 0))
}
