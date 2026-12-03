import type { OreId } from './meadowItems'

/**
 * 광산. 지상에는 입구(바위 더미 + 빛나는 자리)만 있고, 안은 입구 아래 땅속(y = MINE.floorY)에 따로 있다.
 * 입구의 빛나는 자리에서 E → 안으로 순간이동, 안의 빛나는 자리에서 E → 밖으로. 좌표는 모두 세계 좌표.
 * 입구는 초원 서쪽 해안(선착장 북쪽)에 둔다: 은지 숲은 가장자리 8m 안쪽부터라 나무·바위와 겹치지 않는다
 */
export const MINE_ENTRANCE = {
  /** 바위 더미 가운데 (문은 남쪽 +z 를 본다) */
  mound: [95.5, -13.4] as [number, number],
  /** 빛나는 자리 (E "광산 들어가기") */
  spot: [95.5, -10.2] as [number, number],
  /** 광산에서 나왔을 때 서는 자리 */
  out: [95.5, -8.2] as [number, number],
}

/** 광산 안 (바닥 사각형과 바닥 높이·천장 높이) */
export const MINE = { x0: 96, x1: 124, z0: -40, z1: -16, floorY: -30, height: 4.5 }

/** 깊은 굴: 금 간 벽 너머 두 번째 방 (바닥·천장 높이는 MINE 과 같다). 첫 방 동쪽 벽(두께 1m, x 124~125) 너머 */
export const MINE_DEEP = { x0: 125, x1: 143, z0: -36, z1: -18 }

/**
 * 금 간 벽 (캘수록 광산이 넓어진다): 광맥을 need 번 다 캐면 벽에 금이 가고, 곡괭이로 hits 번 치면 무너져 통로가 열린다. 한 번 열면 저장한다.
 * x: 벽 가운데, z: 통로 가운데, width: 통로 폭(m), tier: 부수는 데 필요한 곡괭이 등급 (hits 는 그 등급 기준. 더 좋은 곡괭이는 한 번에 더 깎는다).
 * 지금은 첫 방 동쪽 벽에 하나 (깊은 굴로): 구리 곡괭이부터
 */
export const MINE_WALLS: { x: number; z: number; width: number; need: number; hits: number; tier: number }[] = [{ x: 124.5, z: -27, width: 4, need: 8, hits: 6, tier: 1 }]

/**
 * 아래층: 깊은 굴의 사다리로 내려가는 세 번째 방. 등불이 없어 캄캄하다 (횃불 받침에 불을 켜야 보인다).
 * 깊은 굴보다 더 아래(floorY)에 있고, 광맥·벽 찾기가 (x, z) 만 보므로 위층과 겹치지 않게 동쪽으로 비켜 둔다
 */
export const MINE_LOWER = { x0: 150, x1: 176, z0: -40, z1: -16, floorY: -46, height: 5 }

/**
 * 사다리: 깊은 굴 동쪽 벽의 내려가는 자리(down)와 아래층 서쪽 벽의 올라가는 자리(up). E 로 오르내린다 (순간이동).
 * downArrive: 올라왔을 때 깊은 굴에서 서는 자리, upArrive: 내려왔을 때 아래층에서 서는 자리
 */
export const MINE_LADDER = {
  down: [140.8, -27] as [number, number],
  downArrive: [138.6, -27] as [number, number],
  up: [151.8, -28] as [number, number],
  upArrive: [154.4, -28] as [number, number],
}

/** 아래층 횃불 받침 자리 [x, z]. 불을 켜면 저장한다 (progressStore mineTorches, 이 순서) */
export const MINE_SCONCES: [number, number][] = [
  [157, -21],
  [167, -20.5],
  [172.5, -28],
  [166.5, -36],
  [157, -35.5],
  [163, -28.5],
]

/** 횃불 하나를 켜는 값 (부싯돌로 쓰는 돌) */
export const SCONCE_COST = 2

/**
 * 아래층의 빛 (m): self = 내가 들고 다니는 작은 불빛이 닿는 거리, torch = 켠 횃불, ladder = 사다리 옆 등불 (늘 켜져 있다),
 * ambient = 빛이 안 닿는 곳의 밝기 (0 = 새까맣다)
 */
export const CAVE_LIGHT = { self: 5, torch: 10, ladder: 6.5, ambient: 0.035 }

/** 아래층 바위 기둥 (가운데 x, z, 반지름) */
export const LOWER_PILLARS: [number, number, number][] = [
  [160.5, -25, 1.3],
  [169, -31.5, 1.3],
]

/** 금 간 벽에 곡괭이가 닿는 거리 (m, 벽면까지) */
export const WALL_REACH = 2.6

/** 광산 안에서 E "밖으로 나가기" 빛나는 자리와, 들어왔을 때 서는 자리 */
export const MINE_EXIT = { spot: [98.5, -18.5] as [number, number], arrive: [101.2, -21.2] as [number, number] }

/** 몸 가운데가 이보다 낮으면 땅속(광산 안)이다. 지상은 y ≈ 1, 광산은 y ≈ -29 */
export const UNDERGROUND_Y = -10

export const isUnderground = (y: number): boolean => y < UNDERGROUND_Y

/** 몸 가운데가 이보다 낮으면 아래층이다 (위층 바닥 -30 과 아래층 바닥 -46 사이) */
export const LOWER_Y = (MINE.floorY + MINE_LOWER.floorY) / 2

export const isLowerFloor = (y: number): boolean => y < LOWER_Y

/** 순간이동 높이: 바닥 위 1m 에 놓으면 살짝 떨어져 선다 (지상 y = 1 과 같은 방식) */
export const MINE_ARRIVE_Y = MINE.floorY + 1
export const LOWER_ARRIVE_Y = MINE_LOWER.floorY + 1

/**
 * 광석마다: 캐는 데 필요한 곡괭이질 수(hits. 돌 곡괭이 기준, 좋은 곡괭이는 한 번에 더 깎는다), 다 캔 뒤 다시 생기는 시간(respawn, 초),
 * 한 번에 나오는 개수(n), 결정 색, 캐는 데 필요한 곡괭이 등급(tier, data/pickaxe PICKAXES 순서: 0 돌 · 1 구리 · 2 철).
 * 귀할수록 오래 캐고 늦게 다시 생긴다
 */
export const ORES: Record<OreId, { hits: number; respawn: number; n: number; color: string; tier: number }> = {
  stone: { hits: 2, respawn: 45, n: 2, color: '#8d8f96', tier: 0 },
  copper: { hits: 3, respawn: 75, n: 1, color: '#e07a3a', tier: 0 },
  iron: { hits: 4, respawn: 100, n: 1, color: '#9fb0c2', tier: 1 },
  silver: { hits: 5, respawn: 150, n: 1, color: '#eef3fa', tier: 2 },
  gold: { hits: 6, respawn: 210, n: 1, color: '#ffd23f', tier: 2 },
}

/**
 * 광맥 자리 (세계 x, z). 벽을 따라 둔다. 안쪽(북동쪽)으로 갈수록 귀한 광석.
 * deep: 깊은 굴에 있다 (벽을 뚫어야 닿는다), lower: 아래층에 있다 (사다리로 내려간다. 캄캄해서 횃불을 켜야 보인다)
 */
export const ORE_NODES: { ore: OreId; x: number; z: number; deep?: true; lower?: true }[] = [
  { ore: 'stone', x: 104, z: -17.6 },
  { ore: 'stone', x: 111, z: -17.6 },
  { ore: 'stone', x: 97.6, z: -27 },
  { ore: 'stone', x: 112, z: -25.6 },
  { ore: 'copper', x: 118, z: -17.6 },
  { ore: 'copper', x: 97.6, z: -34 },
  { ore: 'copper', x: 108, z: -38.4 },
  { ore: 'iron', x: 122.4, z: -23 },
  { ore: 'iron', x: 115, z: -38.4 },
  { ore: 'iron', x: 119, z: -33.6 },
  { ore: 'silver', x: 122.4, z: -31 },
  { ore: 'gold', x: 122.4, z: -38 },
  // 깊은 굴: 귀한 광석이 많다
  { ore: 'iron', x: 129, z: -19.6, deep: true },
  { ore: 'silver', x: 136, z: -19.6, deep: true },
  { ore: 'gold', x: 141.4, z: -23, deep: true },
  { ore: 'gold', x: 141.4, z: -31, deep: true },
  { ore: 'silver', x: 135, z: -34.4, deep: true },
  { ore: 'iron', x: 128.5, z: -34.4, deep: true },
  // 아래층: 금과 은이 가장 많다
  { ore: 'gold', x: 156, z: -17.6, lower: true },
  { ore: 'silver', x: 163, z: -17.6, lower: true },
  { ore: 'gold', x: 171, z: -17.6, lower: true },
  { ore: 'gold', x: 174.4, z: -23.5, lower: true },
  { ore: 'silver', x: 174.4, z: -33, lower: true },
  { ore: 'gold', x: 170, z: -38.4, lower: true },
  { ore: 'gold', x: 162, z: -38.4, lower: true },
  { ore: 'silver', x: 155, z: -38.4, lower: true },
  { ore: 'iron', x: 151.6, z: -20.5, lower: true },
  { ore: 'iron', x: 151.6, z: -35.5, lower: true },
]

/** 광맥이 서 있는 바닥 높이 */
export const oreFloorY = (node: { lower?: true }): number => (node.lower ? MINE_LOWER.floorY : MINE.floorY)

/** 광맥 바위의 충돌 반지름(m). 바위는 사람 키만 하다 (scene/mine/Mine.tsx ORE_HEIGHT) */
export const ORE_RADIUS = 1

/** 광산 가운데 바위 기둥 (가운데 x, z, 반지름) */
export const MINE_PILLARS: [number, number, number][] = [
  [109, -28, 1.3],
  [116, -32, 1.3],
]

/**
 * 곡괭이질 (칼 베기와 같은 팔 동작을 조금 느리게). dur: 동작 시간(초), hitAt: 맞는 순간(진행도), cool: 다음 곡괭이질까지(초),
 * reach: 광맥 가운데까지 닿는 거리(m)
 */
export const PICK = { dur: 0.5, hitAt: 0.45, cool: 0.62, reach: 3 }
