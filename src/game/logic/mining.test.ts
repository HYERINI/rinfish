import { describe, expect, it } from 'vitest'
import { CAVE_LIGHT, LAVA, LAVA_LADDER, LAVA_POOLS, LAVA_Y, LOWER_PILLARS, LOWER_Y, MINE, MINE_DEEP, MINE_LADDER, MINE_LAVA, MINE_LOWER, MINE_SCONCES, MINE_WALLS, ORES, ORE_NODES, ORE_RADIUS, PICK, SCONCE_COST, WALL_REACH, inLava, isLavaFloor, isLowerFloor, isUnderground, oreFloorY } from '../data/mine'
import { CAVE_MAX_LIGHTS } from '../scene/mine/caveMaterial'
import { PICK_IDLE, freshNodes, hitOre, nearestOre, nearestWall, pickHitDue, pickProgress, regrowOres, startPick, wallDistance, wallStage, type OreSpot, type WallSpot } from './mining'

const SPOTS: OreSpot[] = [
  { ore: 'stone', x: 0, z: 2 },
  { ore: 'gold', x: 0, z: -1 },
  { ore: 'iron', x: 10, z: 0 },
]

describe('nearestOre', () => {
  it('닿는 것 중 가장 가까운 광맥', () => {
    expect(nearestOre(0, 0, SPOTS, freshNodes(SPOTS), 2.2)).toBe(1)
    expect(nearestOre(0, 1.5, SPOTS, freshNodes(SPOTS), 2.2)).toBe(0)
  })
  it('멀면 없다', () => {
    expect(nearestOre(5, 5, SPOTS, freshNodes(SPOTS), 2.2)).toBeNull()
  })
  it('다 캔 광맥은 건너뛴다', () => {
    const states = freshNodes(SPOTS)
    states[1] = { left: 0, respawnAt: 100 }
    expect(nearestOre(0, 0, SPOTS, states, 2.2)).toBe(0)
  })
  it('보는 쪽을 주면 등 뒤 광맥은 안 맞는다', () => {
    expect(nearestOre(0, 0, SPOTS, freshNodes(SPOTS), 2.2, { dx: 0, dz: 1 })).toBe(0)
    expect(nearestOre(0, 0, SPOTS, freshNodes(SPOTS), 2.2, { dx: 0, dz: -1 })).toBe(1)
    expect(nearestOre(0, 0, SPOTS, freshNodes(SPOTS), 2.2, { dx: 1, dz: 0 })).toBe(1)
  })
})

describe('hitOre · regrowOres', () => {
  it('정해진 횟수만큼 치면 캐지고 다시 생길 때가 걸린다', () => {
    let s = freshNodes(SPOTS)[0]
    for (let i = 0; i < ORES.stone.hits - 1; i++) {
      const r = hitOre(s, 'stone', 10)
      expect(r.mined).toBe(false)
      s = r.state
    }
    const last = hitOre(s, 'stone', 10)
    expect(last.mined).toBe(true)
    expect(last.state).toEqual({ left: 0, respawnAt: 10 + ORES.stone.respawn })
    // 다 캔 뒤엔 더 쳐도 그대로
    expect(hitOre(last.state, 'stone', 11)).toEqual({ state: last.state, mined: false })
  })
  it('시간이 되면 다시 가득, 아니면 같은 배열', () => {
    const states = freshNodes(SPOTS)
    states[1] = { left: 0, respawnAt: 50 }
    expect(regrowOres(states, SPOTS, 49)).toBe(states)
    const grown = regrowOres(states, SPOTS, 50)
    expect(grown[1]).toEqual({ left: ORES.gold.hits, respawnAt: null })
    expect(grown[0]).toBe(states[0])
  })
})

describe('곡괭이질', () => {
  it('간격 안에는 다시 못 휘두른다', () => {
    const a = startPick(PICK_IDLE, 2, 1)
    expect(a?.swing).toEqual({ startedAt: 1, target: 2, wall: null, hitDone: false })
    // 금 간 벽을 노린 곡괭이질
    expect(startPick(PICK_IDLE, null, 1, 0)?.swing).toEqual({ startedAt: 1, target: null, wall: 0, hitDone: false })
    expect(startPick(a!, 2, 1 + PICK.cool - 0.01)).toBeNull()
    expect(startPick(a!, null, 1 + PICK.cool)).not.toBeNull()
  })
  it('진행도와 맞는 순간', () => {
    const { swing } = startPick(PICK_IDLE, 0, 0)!
    expect(pickProgress(swing, PICK.dur / 2)).toBeCloseTo(0.5)
    expect(pickProgress(swing, PICK.dur)).toBe(-1)
    expect(pickProgress(null, 0)).toBe(-1)
    expect(pickHitDue(swing, PICK.dur * PICK.hitAt - 0.01)).toBe(false)
    expect(pickHitDue(swing, PICK.dur * PICK.hitAt)).toBe(true)
    expect(pickHitDue({ ...swing!, hitDone: true }, 1)).toBe(false)
  })
})

describe('금 간 벽', () => {
  /** x 10 에 서 있는 폭 4m 벽 (z -2 ~ 2) */
  const WALLS: WallSpot[] = [{ x: 10, z: 0, width: 4 }]
  it('광맥을 need 번 캐면 금이 가고, 무너뜨리면 열린다', () => {
    expect(wallStage(7, 8, false)).toBe('solid')
    expect(wallStage(8, 8, false)).toBe('cracked')
    expect(wallStage(30, 8, false)).toBe('cracked')
    expect(wallStage(0, 8, true)).toBe('open')
  })
  it('벽면까지 거리: 통로 폭 안에서는 곧장, 옆으로 비키면 가까운 끝까지', () => {
    expect(wallDistance(8, 1, WALLS[0])).toBeCloseTo(2)
    expect(wallDistance(8, 5, WALLS[0])).toBeCloseTo(Math.hypot(2, 3))
  })
  it('닿는 거리 안의 칠 수 있는 벽만 잡는다 (금이 안 갔거나 무너진 벽은 아니다)', () => {
    expect(nearestWall(8, 0, WALLS, [true], 2.6)).toBe(0)
    expect(nearestWall(7, 0, WALLS, [true], 2.6)).toBeNull()
    expect(nearestWall(8, 0, WALLS, [false], 2.6)).toBeNull()
  })
  it('마우스로 칠 땐 보는 쪽 앞의 벽만', () => {
    expect(nearestWall(8, 0, WALLS, [true], 2.6, { dx: 1, dz: 0 })).toBe(0)
    expect(nearestWall(8, 0, WALLS, [true], 2.6, { dx: -1, dz: 0 })).toBeNull()
  })
})

describe('광산 자리 (data/mine)', () => {
  it('금 간 벽은 첫 방 동쪽 벽(x 124~125) 안에 있고, 통로는 깊은 굴 폭 안에 든다', () => {
    for (const w of MINE_WALLS) {
      expect(w.x).toBe(MINE.x1 + 0.5)
      expect(MINE_DEEP.x0).toBe(MINE.x1 + 1)
      expect(w.z - w.width / 2).toBeGreaterThanOrEqual(MINE_DEEP.z0)
      expect(w.z + w.width / 2).toBeLessThanOrEqual(MINE_DEEP.z1)
      expect(w.need).toBeGreaterThan(0)
      expect(w.hits).toBeGreaterThan(0)
    }
  })
  it('깊은 굴 광맥은 깊은 굴 안에, 아래층 광맥은 아래층 안에, 용암 굴 광맥은 용암 굴 안에, 나머지는 첫 방 안에 있다. 통로를 막지 않는다', () => {
    for (const n of ORE_NODES) {
      const room = n.lava ? MINE_LAVA : n.lower ? MINE_LOWER : n.deep ? MINE_DEEP : MINE
      expect(n.x).toBeGreaterThan(room.x0)
      expect(n.x).toBeLessThan(room.x1)
      expect(n.z).toBeGreaterThan(room.z0)
      expect(n.z).toBeLessThan(room.z1)
      // 통로 앞 2m 안에 광맥 바위(반지름 1m)가 걸치지 않는다
      for (const w of MINE_WALLS) {
        const inFront = Math.abs(n.x - w.x) < 2 + ORE_RADIUS && Math.abs(n.z - w.z) < w.width / 2 + ORE_RADIUS
        expect(inFront).toBe(false)
      }
    }
    expect(ORE_NODES.filter((n) => n.deep).length).toBeGreaterThan(0)
  })
  it('벽을 뚫기 전에는 첫 방에서 깊은 굴 광맥에 곡괭이가 닿지 않는다', () => {
    const states = freshNodes(ORE_NODES)
    // 첫 방 동쪽 벽에 바짝 붙어 선 자리들
    for (let z = MINE.z0 + 0.5; z <= MINE.z1 - 0.5; z += 0.5) {
      const near = nearestOre(MINE.x1 - 0.3, z, ORE_NODES, states, PICK.reach)
      if (near !== null) expect(ORE_NODES[near].deep).toBeUndefined()
    }
  })
  it('금 간 벽에 닿는 거리는 광맥보다 짧다 (벽면까지라서)', () => {
    expect(WALL_REACH).toBeLessThan(PICK.reach)
  })
})

describe('아래층 (data/mine)', () => {
  const inside = (x: number, z: number, margin = 0) => x > MINE_LOWER.x0 + margin && x < MINE_LOWER.x1 - margin && z > MINE_LOWER.z0 + margin && z < MINE_LOWER.z1 - margin
  it('위층 방들과 (x, z) 가 겹치지 않는다: 곡괭이가 닿는 거리만큼 떨어져 있다 (광맥 찾기는 높이를 안 본다)', () => {
    expect(MINE_LOWER.x0 - Math.max(MINE.x1, MINE_DEEP.x1)).toBeGreaterThan(PICK.reach)
    expect(MINE_LOWER.floorY).toBeLessThan(MINE.floorY - MINE_LOWER.height)
  })
  it('높이로 층을 가른다: 위층은 땅속이지만 아래층은 아니고, 아래층은 둘 다', () => {
    expect(isUnderground(MINE.floorY + 1)).toBe(true)
    expect(isLowerFloor(MINE.floorY + 1)).toBe(false)
    expect(isLowerFloor(MINE_LOWER.floorY + 1)).toBe(true)
    expect(isUnderground(MINE_LOWER.floorY + 1)).toBe(true)
    expect(LOWER_Y).toBeLessThan(MINE.floorY)
    expect(oreFloorY({ lower: true })).toBe(MINE_LOWER.floorY)
    expect(oreFloorY({})).toBe(MINE.floorY)
  })
  it('사다리: 내려가는 자리는 깊은 굴 안, 올라가는 자리는 아래층 안. 닿는 자리도 같은 방 안이고 E 자리에서 떨어져 있다 (내리자마자 다시 타지 않는다)', () => {
    for (const [x, z] of [MINE_LADDER.down, MINE_LADDER.downArrive]) {
      expect(x).toBeGreaterThan(MINE_DEEP.x0)
      expect(x).toBeLessThan(MINE_DEEP.x1)
      expect(z).toBeGreaterThan(MINE_DEEP.z0)
      expect(z).toBeLessThan(MINE_DEEP.z1)
    }
    expect(inside(...MINE_LADDER.up, 0.5)).toBe(true)
    expect(inside(...MINE_LADDER.upArrive, 0.5)).toBe(true)
    expect(Math.hypot(MINE_LADDER.down[0] - MINE_LADDER.downArrive[0], MINE_LADDER.down[1] - MINE_LADDER.downArrive[1])).toBeGreaterThan(1.8)
    expect(Math.hypot(MINE_LADDER.up[0] - MINE_LADDER.upArrive[0], MINE_LADDER.up[1] - MINE_LADDER.upArrive[1])).toBeGreaterThan(1.8)
  })
  it('횃불 받침은 아래층 안에 있고 광맥·기둥·사다리와 겹치지 않는다', () => {
    expect(MINE_SCONCES.length).toBeGreaterThan(0)
    for (const [x, z] of MINE_SCONCES) {
      expect(inside(x, z, 1.5)).toBe(true)
      for (const n of ORE_NODES) if (n.lower) expect(Math.hypot(n.x - x, n.z - z)).toBeGreaterThan(ORE_RADIUS + 1.5)
      for (const [px, pz, r] of LOWER_PILLARS) expect(Math.hypot(px - x, pz - z)).toBeGreaterThan(r + 1.2)
      expect(Math.hypot(MINE_LADDER.up[0] - x, MINE_LADDER.up[1] - z)).toBeGreaterThan(3)
    }
  })
  it('횃불을 모두 켜면 모든 아래층 광맥에 빛이 닿는다', () => {
    for (const n of ORE_NODES) {
      if (!n.lower) continue
      const nearest = Math.min(...MINE_SCONCES.map(([x, z]) => Math.hypot(n.x - x, n.z - z)))
      expect(nearest).toBeLessThan(CAVE_LIGHT.torch)
    }
  })
  it('빛은 셰이더가 셈하는 수를 넘지 않는다 (내 불빛 + 사다리 등불 + 받침 전부)', () => {
    expect(2 + MINE_SCONCES.length).toBeLessThanOrEqual(CAVE_MAX_LIGHTS)
    expect(CAVE_LIGHT.self).toBeLessThan(CAVE_LIGHT.torch)
    expect(SCONCE_COST).toBeGreaterThan(0)
  })
  it('아래층에는 금과 은이 있다 (내려올 보람)', () => {
    const ores = ORE_NODES.filter((n) => n.lower).map((n) => n.ore)
    expect(ores.filter((o) => o === 'gold').length).toBeGreaterThanOrEqual(3)
    expect(ores).toContain('silver')
  })
})

describe('용암 굴 (data/mine)', () => {
  const inRoom = (x: number, z: number, margin: number) => x > MINE_LAVA.x0 + margin && x < MINE_LAVA.x1 - margin && z > MINE_LAVA.z0 + margin && z < MINE_LAVA.z1 - margin
  it('다른 방과 (x, z) 가 겹치지 않는다 (광맥 찾기가 높이를 안 본다)', () => {
    for (const room of [MINE, MINE_DEEP, MINE_LOWER]) expect(MINE_LAVA.x0).toBeGreaterThan(room.x1 + 2)
  })
  it('높이로 층을 가른다: 용암 굴은 아래층이 아니고, 아래층은 용암 굴이 아니다', () => {
    expect(isLavaFloor(MINE_LAVA.floorY + 1)).toBe(true)
    expect(isLowerFloor(MINE_LAVA.floorY + 1)).toBe(false)
    expect(isUnderground(MINE_LAVA.floorY + 1)).toBe(true)
    expect(isLavaFloor(MINE_LOWER.floorY + 1)).toBe(false)
    expect(isLowerFloor(MINE_LOWER.floorY + 1)).toBe(true)
    expect(LAVA_Y).toBeLessThan(MINE_LOWER.floorY)
    expect(oreFloorY({ lava: true })).toBe(MINE_LAVA.floorY)
  })
  it('사다리: 내려가는 자리는 아래층 안, 올라가는 자리는 용암 굴 안. 닿는 자리는 E 자리에서 떨어져 있고 용암 밖이다', () => {
    for (const [x, z] of [LAVA_LADDER.down, LAVA_LADDER.downArrive]) {
      expect(x).toBeGreaterThan(MINE_LOWER.x0)
      expect(x).toBeLessThan(MINE_LOWER.x1)
      expect(z).toBeGreaterThan(MINE_LOWER.z0)
      expect(z).toBeLessThan(MINE_LOWER.z1)
    }
    expect(inRoom(...LAVA_LADDER.up, 0.5)).toBe(true)
    expect(inRoom(...LAVA_LADDER.upArrive, 0.5)).toBe(true)
    expect(Math.hypot(LAVA_LADDER.down[0] - LAVA_LADDER.downArrive[0], LAVA_LADDER.down[1] - LAVA_LADDER.downArrive[1])).toBeGreaterThan(1.8)
    expect(Math.hypot(LAVA_LADDER.up[0] - LAVA_LADDER.upArrive[0], LAVA_LADDER.up[1] - LAVA_LADDER.upArrive[1])).toBeGreaterThan(1.8)
    for (const [x, z] of [LAVA_LADDER.up, LAVA_LADDER.upArrive]) for (const [px, pz, r] of LAVA_POOLS) expect(Math.hypot(x - px, z - pz)).toBeGreaterThan(r + 2)
    // 아래층의 내려가는 자리는 아래층 광맥·횃불 받침·올라가는 사다리와 겹치지 않는다
    const [dx, dz] = LAVA_LADDER.down
    for (const n of ORE_NODES) if (n.lower) expect(Math.hypot(n.x - dx, n.z - dz)).toBeGreaterThan(ORE_RADIUS + 1)
    for (const [x, z] of MINE_SCONCES) expect(Math.abs(x - dx) > 2.4 || Math.abs(z + 0.9 - dz) > 2.4).toBe(true)
    expect(Math.hypot(MINE_LADDER.up[0] - dx, MINE_LADDER.up[1] - dz)).toBeGreaterThan(5)
  })
  it('웅덩이는 방 안에 있고 서로·광맥 바위와 겹치지 않는다. 웅덩이 사이로 지나갈 틈이 있다', () => {
    expect(LAVA_POOLS.length).toBeGreaterThan(2)
    LAVA_POOLS.forEach(([x, z, r], i) => {
      expect(inRoom(x, z, r + 0.6)).toBe(true)
      LAVA_POOLS.forEach(([ox, oz, or], j) => {
        if (j > i) expect(Math.hypot(x - ox, z - oz)).toBeGreaterThan(r + or + 1.2)
      })
      for (const n of ORE_NODES) if (n.lava) expect(Math.hypot(n.x - x, n.z - z)).toBeGreaterThan(r + ORE_RADIUS)
    })
  })
  it('모든 용암 굴 광맥은 용암을 밟지 않고 캘 수 있다 (곡괭이가 닿는 자리 중 용암 밖이 있다)', () => {
    for (const n of ORE_NODES) {
      if (!n.lava) continue
      let safe = false
      for (let a = 0; a < Math.PI * 2 && !safe; a += 0.2) {
        const x = n.x + Math.cos(a) * (PICK.reach - 0.6)
        const z = n.z + Math.sin(a) * (PICK.reach - 0.6)
        if (inRoom(x, z, 0.4) && !inLava(x, z, MINE_LAVA.floorY)) safe = true
      }
      expect(safe).toBe(true)
    }
  })
  it('용암에 데는 자리: 웅덩이 안쪽에 서 있을 때만. 가장자리나 뛰어넘는 중엔 안 덴다', () => {
    const [x, z, r] = LAVA_POOLS[0]
    expect(inLava(x, z, MINE_LAVA.floorY)).toBe(true)
    expect(inLava(x + r - LAVA.edge - 0.05, z, MINE_LAVA.floorY)).toBe(true)
    expect(inLava(x + r - LAVA.edge + 0.05, z, MINE_LAVA.floorY)).toBe(false)
    expect(inLava(x + r + 1, z, MINE_LAVA.floorY)).toBe(false)
    expect(inLava(x, z, MINE_LAVA.floorY + LAVA.hop + 0.1)).toBe(false)
    expect(LAVA.dmg).toBeGreaterThan(0)
    expect(LAVA.every).toBeGreaterThan(0)
  })
  it('빛은 셰이더가 셈하는 수를 넘지 않는다 (내 불빛 + 사다리 등불 + 웅덩이 전부)', () => {
    expect(2 + LAVA_POOLS.length).toBeLessThanOrEqual(CAVE_MAX_LIGHTS)
  })
  it('루비는 용암 굴에서만 나고, 가장 좋은 곡괭이가 있어야 캔다', () => {
    const ruby = ORE_NODES.filter((n) => n.ore === 'ruby')
    expect(ruby.length).toBeGreaterThanOrEqual(3)
    for (const n of ruby) expect(n.lava).toBe(true)
    expect(ORES.ruby.tier).toBe(Math.max(...Object.values(ORES).map((o) => o.tier)))
    expect(ORES.ruby.hits).toBeGreaterThan(ORES.gold.hits)
  })
})
