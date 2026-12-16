import type { LivestockId } from './animals'
import type { RawItemId } from './meadowItems'

/** 바닥에 뭔가를 내놓는 가축: 병아리(달걀), 돼지(송로버섯) */
export type LayerId = Extract<LivestockId, 'chick' | 'pig'>
export const LAYERS: LayerId[] = ['chick', 'pig']

/**
 * 목장 가축이 내놓는 것 (혼자 하기에서만. 같이 하기는 서버가 동물을 돌려 목장 가축이 없다).
 * - lay: 목장에 사는 한 마리가 하나 내놓는 데 걸리는 플레이 시간(초). 마릿수만큼 빨라진다. 게임을 꺼 둔 동안에는 쌓이지 않는다
 * - groundMax: 목장 바닥에 이만큼 쌓이면 더 내놓지 않는다 (주워야 다시 나온다. 세워 두고 모으기 막기)
 * - milkReach: 이 거리 안의 목장 소에게서 우유를 짠다 (m). 소 한 마리에 게임 하루 한 번, 양동이가 있어야 한다
 */
export const FARM = {
  lay: {
    chick: { item: 'egg', every: 110 },
    pig: { item: 'truffle', every: 300 },
  } satisfies Record<LayerId, { item: RawItemId; every: number }>,
  groundMax: 6,
  milkReach: 2.4,
}

/** 가축이 바닥에 내놓는 물건인가 (목장 바닥에 쌓인 수를 셀 때) */
export const isLaidItem = (id: RawItemId): boolean => LAYERS.some((sp) => FARM.lay[sp].item === id)
