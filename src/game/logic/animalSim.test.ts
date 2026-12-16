import { describe, expect, it } from 'vitest'
import { ANIMAL, HABITATS, HERD_PLAN, HERD_SIZE, PASTURE, ROPE, canChase, canRoam } from '../data/animals'
import { MEADOW_RECT } from '../data/meadow'
import { calmHerd, canLeash, fleeDistOf, herdViews, hitAnimal, leashAnimal, leashedBy, nearAnimalField, newHerd, stepHerd, unleashAnimal, type Animal, type Herd, type HerdEvent, type HerdPlayer, type Obstacle } from './animalSim'

/** 같은 수열을 내는 난수 (mulberry32) */
function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** 목장 (가축이 사는 곳) 과 그 가운데 */
const FIELD = HABITATS.pasture.area
const mid = { x: (FIELD.x0 + FIELD.x1) / 2, z: (FIELD.z0 + FIELD.z1) / 2 }
/** 서쪽 숲 한가운데 (사방 20m 가 숲이다) */
const forest = { x: 118, z: -42 }
/** 목장의 소 한 마리 */
const one = (a: Partial<Animal>): Herd => ({ animals: [{ id: 1, sp: 'cow', home: 'pasture', x: mid.x, z: mid.z, h: 0, hp: 3, state: 'idle', pose: 'idle', timer: 5, atkCool: 0, tx: mid.x, tz: mid.z, target: null, ...a }], respawn: [], nextId: 2 })
/** 숲의 사슴 한 마리 */
const deer = (a: Partial<Animal>): Herd => one({ sp: 'deer', home: 'wild', hp: 2, x: forest.x, z: forest.z, tx: forest.x, tz: forest.z, ...a })
const at = (id: string, x: number, z: number, indoor = false): HerdPlayer => ({ id, x, z, indoor })
/** dt 초씩 n 번 */
function run(herd: Herd, players: HerdPlayer[], n: number, dt = 0.2, rng = seeded(1)) {
  const events: HerdEvent[] = []
  for (let i = 0; i < n; i++) {
    const r = stepHerd(herd, players, dt, rng)
    herd = r.herd
    events.push(...r.events)
  }
  return { herd, events }
}

describe('newHerd', () => {
  it('종마다 정해진 수만큼, 제 사는 곳 안에 (가축은 목장, 야생동물은 숲)', () => {
    const h = newHerd(seeded(3))
    expect(h.animals).toHaveLength(HERD_SIZE)
    expect(h.animals.map((a) => a.id)).toEqual(Array.from({ length: HERD_SIZE }, (_, i) => i + 1))
    expect(h.nextId).toBe(HERD_SIZE + 1)
    for (const p of HERD_PLAN) {
      const mine = h.animals.filter((a) => a.sp === p.sp)
      expect(mine).toHaveLength(p.n)
      for (const a of mine) {
        expect(a.home).toBe(p.home)
        expect(canRoam(a.home, a.x, a.z)).toBe(true)
      }
    }
  })
  it('야생동물은 한 곳에 몰려 있지 않다 (서로 꽤 떨어져 있다)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const wild = newHerd(seeded(seed)).animals.filter((a) => a.home !== 'pasture')
      const xs = wild.map((a) => a.x)
      const zs = wild.map((a) => a.z)
      // 옛 들판은 40 × 26m 였다
      expect(Math.max(...xs) - Math.min(...xs) + (Math.max(...zs) - Math.min(...zs))).toBeGreaterThan(80)
    }
  })
})

describe('어슬렁거리기', () => {
  it('쉬는 시간이 끝나면 가까운 목적지로 걷고, 닿으면 다시 쉰다. 2초 넘게 남았으면 풀을 뜯는다', () => {
    expect(stepHerd(one({ timer: 5 }), [], 0.1).herd.animals[0].pose).toBe('eat')
    let h = stepHerd(deer({ timer: 0.1 }), [], 0.2, () => 0.5).herd
    expect(h.animals[0].state).toBe('walk')
    const far = Math.hypot(h.animals[0].tx - forest.x, h.animals[0].tz - forest.z)
    // 난수 0.5: 걷는 거리 범위의 한가운데
    expect(far).toBeCloseTo((ANIMAL.stroll[0] + ANIMAL.stroll[1]) / 2)
    expect(canRoam('wild', h.animals[0].tx, h.animals[0].tz)).toBe(true)
    h = one({ state: 'walk', tx: mid.x + 2, tz: mid.z })
    const r = run(h, [], 15)
    expect(r.herd.animals[0].state).toBe('idle')
    expect(r.herd.animals[0].x).toBeCloseTo(mid.x + 2, 0)
  })
  it('오래 두어도 제 사는 곳을 벗어나지 않고, 멀리 떠돌지 않는다 (한 번에 걷는 거리가 짧다)', () => {
    let h = newHerd(seeded(7))
    const start = h.animals.map((a) => ({ x: a.x, z: a.z }))
    for (let i = 0; i < 600; i++) {
      h = stepHerd(h, [], 0.5, seeded(i + 1)).herd
      for (const a of h.animals) expect(canRoam(a.home, a.x, a.z)).toBe(true)
    }
    // 5분 뒤에도 한 마리도 초원 반대편까지 가 있지는 않다
    h.animals.forEach((a, i) => expect(Math.hypot(a.x - start[i].x, a.z - start[i].z)).toBeLessThan(90))
  })
})

describe('달아나기', () => {
  it('7m 안에 사람이 오면 반대쪽으로 달리고, 2초 지나 14m 넘게 멀어지면 다시 쉰다', () => {
    const p = at('a', forest.x - 5, forest.z)
    let r = run(deer({}), [p], 1)
    expect(r.herd.animals[0].state).toBe('flee')
    expect(r.herd.animals[0].pose).toBe('run')
    expect(r.herd.animals[0].x).toBeGreaterThan(forest.x)
    let t = 0.2
    while (r.herd.animals[0].state === 'flee' && t < 30) {
      r = run(r.herd, [p], 1)
      t += 0.2
    }
    expect(t).toBeGreaterThan(2)
    expect(r.herd.animals[0].state).toBe('idle')
    expect(Math.hypot(r.herd.animals[0].x - p.x, r.herd.animals[0].z - p.z)).toBeGreaterThan(ANIMAL.calmDist)
  })
  it('여럿이면 가장 가까운 사람에게서 달아난다', () => {
    const r = run(deer({}), [at('far', forest.x + 6.5, forest.z), at('near', forest.x - 2, forest.z)], 3)
    expect(r.herd.animals[0].x).toBeGreaterThan(forest.x)
  })
  it('가축은 몰아도 목장 밖으로 나가지 않는다', () => {
    const r = run(one({ x: FIELD.x0 + 1 }), [at('a', FIELD.x0 + 3, mid.z)], 40)
    for (const a of r.herd.animals) expect(canRoam('pasture', a.x, a.z)).toBe(true)
  })
  it('야생동물은 몰아도 마당·광장·목장으로 들어가지 않는다 (울타리를 따라 비켜 간다)', () => {
    // 마당 북쪽 울타리 바로 밖의 사슴을 마당 쪽(+z)으로 몬다
    let h = deer({ x: 144, z: -26, tx: 144, tz: -26 })
    for (let i = 0; i < 60; i++) {
      h = stepHerd(h, [at('a', h.animals[0].x + 0.5, h.animals[0].z - 4)], 0.2, seeded(i)).herd
      expect(canRoam('wild', h.animals[0].x, h.animals[0].z)).toBe(true)
    }
    // 막힌 채 멈춰 있지 않고 옆으로 빠져나갔다
    expect(Math.abs(h.animals[0].x - 144)).toBeGreaterThan(5)
  })
})

describe('맞기·반격', () => {
  it('큰 동물은 살아남으면 때린 사람을 쫓아 0.5초 뒤 처음, 그 뒤 1.3초마다 들이받는다', () => {
    let h = hitAnimal(one({}), 1, 1, 'me').herd
    expect(h.animals[0]).toMatchObject({ hp: 2, state: 'attack', target: 'me', timer: ANIMAL.giveUp })
    const me = at('me', mid.x + 1, mid.z)
    const r = run(h, [me, at('other', mid.x - 1, mid.z)], 20, 0.1)
    const hits = r.events.filter((e) => e.type === 'attack')
    expect(hits.length).toBe(2)
    expect(hits[0]).toEqual({ type: 'attack', id: 1, target: 'me', dmg: 15 })
    h = r.herd
    expect(h.animals[0].pose).toBe('butt')
  })
  it('야생동물은 마당 울타리를 못 넘는다: 울타리 너머의 사람은 들이받지 못하고 붙어 서성이다 포기한다', () => {
    // 마당 북쪽 울타리(z -22.5) 안쪽 1m 에 선 사람, 울타리 밖의 사슴 (문은 x 157~159.5 라 여기선 멀다)
    const me = at('me', 144, -21.5)
    let h = hitAnimal(deer({ x: 144, z: -27, tx: 144, tz: -27 }), 1, 1, 'me').herd
    for (let i = 0; i < 400; i++) {
      const r = stepHerd(h, [me], 0.1, seeded(i))
      h = r.herd
      expect(r.events.some((e) => e.type === 'attack')).toBe(false)
      expect(h.animals[0].z).toBeLessThan(-22.5)
    }
    // 포기하고 숲으로 돌아갔다
    expect(h.animals[0].state).not.toBe('attack')
  })
  it('야생동물은 때린 사람을 문으로는 마당 안까지 쫓아와 들이받고, 포기하면 숲으로 돌아간다', () => {
    // 마당 북쪽 문(x 157~159.5) 바로 앞의 사슴, 문 안쪽의 사람
    const me = at('me', 158.25, -19)
    expect(canRoam('wild', me.x, me.z)).toBe(false)
    const r = run(hitAnimal(deer({ x: 158.25, z: -27, tx: 158.25, tz: -27 }), 1, 1, 'me').herd, [me], 40, 0.1)
    expect(r.events.some((e) => e.type === 'attack')).toBe(true)
    const a = r.herd.animals[0]
    expect(canRoam('wild', a.x, a.z)).toBe(false)
    expect(canChase('wild', a.x, a.z)).toBe(true)
    // 사람이 사라지면 달아났다가, 쉬고 나서 숲으로 걸어 돌아간다
    const back = run(r.herd, [], 1500, 0.2)
    expect(canRoam('wild', back.herd.animals[0].x, back.herd.animals[0].z)).toBe(true)
  })
  it('가축은 쫓을 때도 울타리를 못 넘는다 (목장 밖에 있으면 안 맞는다)', () => {
    const me = at('me', FIELD.x1 + 4, mid.z)
    const r = run(hitAnimal(one({ x: FIELD.x1 - 3 }), 1, 1, 'me').herd, [me], 40, 0.1)
    expect(r.events.filter((e) => e.type === 'attack')).toEqual([])
    expect(canRoam('pasture', r.herd.animals[0].x, r.herd.animals[0].z)).toBe(true)
  })
  it('쫓던 사람이 집 안에 들어가거나 나가거나 30m 넘게 멀어지거나 14초가 지나면 포기하고 달아난다', () => {
    const hurt = hitAnimal(one({}), 1, 1, 'me').herd
    expect(stepHerd(hurt, [at('me', mid.x + 3, mid.z, true)], 0.2).herd.animals[0].state).toBe('flee')
    expect(stepHerd(hurt, [at('other', mid.x + 3, mid.z)], 0.2).herd.animals[0].state).toBe('flee')
    expect(stepHerd(hurt, [at('me', mid.x + 31, mid.z)], 0.2).herd.animals[0].state).toBe('flee')
    expect(run(hurt, [at('me', mid.x + 20, mid.z)], Math.ceil(ANIMAL.giveUp / 0.2) + 1).herd.animals[0]).toMatchObject({ target: null })
    expect(run(hurt, [at('me', mid.x + 20, mid.z)], Math.ceil(ANIMAL.giveUp / 0.2) + 1).herd.animals[0].state).not.toBe('attack')
    const r = run(hurt, [at('me', mid.x + 3, mid.z, true)], 5)
    expect(r.events).toEqual([])
  })
  it('토끼·병아리(피해 0)는 맞으면 3초 달아나기만 한다', () => {
    const h = hitAnimal(one({ sp: 'bunny', hp: 2 }), 1, 1, 'me').herd
    expect(h.animals[0]).toMatchObject({ state: 'flee', timer: 3, target: null })
  })
  it('체력이 다하면 쓰러지고 1.4초 뒤 사라진다(gone). 25초 뒤 같은 종이 숲에 다음 번호로', () => {
    const k = hitAnimal(one({ hp: 1 }), 1, 2, 'me')
    expect(k.result).toBe('killed')
    expect(k.animal).toMatchObject({ hp: 0, state: 'dead', pose: 'dead' })
    expect(hitAnimal(k.herd, 1, 1, 'me').result).toBe('miss')
    let r = run(k.herd, [], 8)
    expect(r.events).toEqual([{ type: 'gone', id: 1, sp: 'cow', home: 'pasture', x: mid.x, z: mid.z }])
    expect(r.herd.animals).toEqual([])
    expect(r.herd.respawn).toHaveLength(1)
    r = run(r.herd, [], Math.ceil(ANIMAL.respawn / 0.2) + 1)
    // 목장에 살던 소가 죽으면 새 소는 숲에 나온다 (다시 데려와야 한다)
    expect(r.herd.animals.map((a) => [a.id, a.sp, a.home])).toEqual([[2, 'cow', 'wild']])
    expect(canRoam('wild', r.herd.animals[0].x, r.herd.animals[0].z)).toBe(true)
    expect(r.herd.nextId).toBe(3)
  })
  it('야생동물은 사람 눈앞이 아니라 먼 곳에 새로 나온다', () => {
    const me = at('me', forest.x, forest.z)
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const k = hitAnimal(deer({ hp: 1 }), 1, 2, 'me').herd
      const r = run(k, [me], Math.ceil((ANIMAL.corpse + ANIMAL.respawn) / 0.2) + 2, 0.2, seeded(seed))
      const born = r.herd.animals.find((a) => a.id === 2)!
      expect(born.sp).toBe('deer')
      expect(Math.hypot(born.x - me.x, born.z - me.z)).toBeGreaterThan(ANIMAL.spawnAway - ANIMAL.stroll[1])
    }
  })
  it('없는 동물은 miss', () => {
    expect(hitAnimal(one({}), 99, 1, 'me').result).toBe('miss')
  })
})

describe('진정·보기', () => {
  it('calmHerd: 쫓던 동물은 쉬기로. target 을 주면 그 사람을 쫓던 것만', () => {
    const h = hitAnimal(one({}), 1, 1, 'me').herd
    expect(calmHerd(h, 'other')).toBe(h)
    expect(calmHerd(h, 'me').animals[0]).toMatchObject({ state: 'idle', target: null, timer: 2 })
    expect(calmHerd(h).animals[0].state).toBe('idle')
  })
  it('herdViews 는 그리는 값만 (사는 곳은 보내지 않는다)', () => {
    expect(herdViews(one({}))).toEqual([{ id: 1, sp: 'cow', x: mid.x, z: mid.z, h: 0, pose: 'idle', hp: 3 }])
  })
  it('받은 무리는 고치지 않는다', () => {
    const h = one({})
    const copy = structuredClone(h)
    stepHerd(h, [at('a', mid.x + 1, mid.z)], 0.5)
    hitAnimal(h, 1, 1, 'a')
    expect(h).toEqual(copy)
  })
})

describe('이상한 값 막기', () => {
  it('dt 가 0·음수·NaN·Infinity 면 무리를 그대로 돌려준다', () => {
    const h = newHerd(seeded(3))
    for (const dt of [0, -1, NaN, Infinity]) {
      const r = stepHerd(h, [], dt, seeded(1))
      expect(r.herd).toBe(h)
      expect(r.events).toEqual([])
    }
  })
  it('dt 는 1초까지만 (큰 dt 는 1초 한 번과 같다)', () => {
    const h = one({ state: 'walk', tx: FIELD.x1, tz: mid.z })
    expect(stepHerd(h, [], 50, seeded(1)).herd).toEqual(stepHerd(h, [], 1, seeded(1)).herd)
  })
  it('좌표가 숫자가 아닌 사람은 없는 사람처럼 본다', () => {
    const h = one({ state: 'attack', target: 'x', timer: 10 })
    const bad = [at('x', NaN, mid.z), at('y', mid.x, Infinity)]
    const r = stepHerd(h, bad, 0.2, seeded(1)).herd
    expect(r).toEqual(stepHerd(h, [], 0.2, seeded(1)).herd)
    expect(Number.isFinite(r.animals[0].x) && Number.isFinite(r.animals[0].h)).toBe(true)
  })
  it('피해가 0·음수·NaN 이면 miss (체력도 상태도 그대로)', () => {
    const h = one({})
    for (const dmg of [0, -2, NaN]) {
      const r = hitAnimal(h, 1, dmg, 'p1')
      expect(r.result).toBe('miss')
      expect(r.herd).toBe(h)
    }
  })
})

describe('nearAnimalField', () => {
  it('초원과 그 둘레 달아나기 거리(7m) 안이면 true (동물이 초원 숲 전체에 산다)', () => {
    expect(nearAnimalField(mid.x, mid.z)).toBe(true)
    expect(nearAnimalField(forest.x, forest.z)).toBe(true)
    expect(nearAnimalField(MEADOW_RECT.x0 - ANIMAL.fleeDist + 0.1, mid.z)).toBe(true)
    expect(nearAnimalField(MEADOW_RECT.x0 - ANIMAL.fleeDist - 0.1, mid.z)).toBe(false)
    expect(nearAnimalField(mid.x, MEADOW_RECT.z1 + ANIMAL.fleeDist + 0.1)).toBe(false)
    expect(nearAnimalField(0, 0)).toBe(false)
    expect(nearAnimalField(NaN, mid.z)).toBe(false)
  })
})

describe('골고루 퍼지기', () => {
  it('숲의 동물은 서로 떨어져 나오고, 초원의 동쪽·서쪽·남쪽·북쪽에 다 있다', () => {
    const cx = (HABITATS.wild.area.x0 + HABITATS.wild.area.x1) / 2
    const cz = (HABITATS.wild.area.z0 + HABITATS.wild.area.z1) / 2
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const wild = newHerd(seeded(seed)).animals
      let closest = Infinity
      wild.forEach((a, i) => wild.forEach((b, j) => (j > i ? (closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z))) : 0)))
      expect(closest).toBeGreaterThan(4)
      expect(wild.some((a) => a.x < cx)).toBe(true)
      expect(wild.some((a) => a.x > cx + 15)).toBe(true)
      expect(wild.some((a) => a.z < cz)).toBe(true)
      expect(wild.some((a) => a.z > cz + 15)).toBe(true)
    }
  })
  it('저장된 목장 가축 수만큼은 목장에서 시작한다 (세상에 있는 수를 넘지 않는다)', () => {
    const h = newHerd(seeded(2), { cow: 1, chick: 9 })
    expect(h.animals).toHaveLength(HERD_SIZE)
    expect(h.animals.filter((a) => a.sp === 'cow').map((a) => a.home).sort()).toEqual(['pasture', 'wild'])
    expect(h.animals.filter((a) => a.sp === 'chick').every((a) => a.home === 'pasture')).toBe(true)
    expect(h.animals.filter((a) => a.sp === 'pig').every((a) => a.home === 'wild')).toBe(true)
    for (const a of h.animals) expect(canRoam(a.home, a.x, a.z)).toBe(true)
  })
})

describe('가축과 사나운 동물', () => {
  const wildCow = (a: Partial<Animal>) => one({ home: 'wild', x: forest.x, z: forest.z, tx: forest.x, tz: forest.z, ...a })
  it('숲의 가축은 2.2m 안에 와야 달아난다 (밧줄 거는 거리보다 짧다: 걸어가 걸 수 있다). 목장의 가축은 안 달아난다', () => {
    expect(fleeDistOf({ sp: 'cow', home: 'wild' })).toBe(ANIMAL.tameFlee)
    expect(fleeDistOf({ sp: 'deer', home: 'wild' })).toBe(ANIMAL.fleeDist)
    expect(fleeDistOf({ sp: 'cow', home: 'pasture' })).toBe(0)
    expect(ANIMAL.tameFlee).toBeLessThan(ROPE.reach)
    expect(stepHerd(wildCow({}), [at('a', forest.x + ROPE.reach - 0.2, forest.z)], 0.2).herd.animals[0].state).toBe('idle')
    expect(stepHerd(wildCow({}), [at('a', forest.x + 2, forest.z)], 0.2).herd.animals[0].state).toBe('flee')
    expect(stepHerd(one({}), [at('a', mid.x + 1, mid.z)], 0.2).herd.animals[0].state).toBe('idle')
  })
  it('멧돼지는 7m 안에 사람이 오면 맞지 않아도 먼저 덤빈다. 집 안 사람에게는 안 덤빈다', () => {
    const hog = (a: Partial<Animal>) => one({ sp: 'hog', home: 'woods', x: forest.x, z: forest.z, tx: forest.x, tz: forest.z, ...a })
    const me = at('me', forest.x + 6, forest.z)
    const first = stepHerd(hog({}), [me], 0.2).herd.animals[0]
    expect(first).toMatchObject({ state: 'attack', target: 'me' })
    const r = run(hog({}), [me], 40, 0.1)
    expect(r.events.some((e) => e.type === 'attack' && e.target === 'me' && e.dmg === 14)).toBe(true)
    expect(stepHerd(hog({}), [at('me', forest.x + 9, forest.z)], 0.2).herd.animals[0].state).toBe('idle')
    expect(stepHerd(hog({}), [at('me', forest.x + 3, forest.z, true)], 0.2).herd.animals[0].state).not.toBe('attack')
  })
})

describe('밧줄', () => {
  const wildCow = (a: Partial<Animal>) => one({ home: 'wild', x: forest.x, z: forest.z, tx: forest.x, tz: forest.z, ...a })
  it('숲의 가축에만 건다: 야생동물·목장 가축·쓰러진 것·쫓아오는 것·이미 묶인 것은 안 된다', () => {
    expect(canLeash(wildCow({}).animals[0])).toBe(true)
    expect(canLeash(deer({}).animals[0])).toBe(false)
    expect(canLeash(one({}).animals[0])).toBe(false)
    expect(canLeash(wildCow({ state: 'dead' }).animals[0])).toBe(false)
    expect(canLeash(wildCow({ state: 'attack', target: 'me' }).animals[0])).toBe(false)
    const led = leashAnimal(wildCow({}), 1, 'me')
    expect(led.ok).toBe(true)
    expect(led.herd.animals[0]).toMatchObject({ state: 'lead', target: 'me' })
    expect(leashAnimal(led.herd, 1, 'other').ok).toBe(false)
    expect(leashAnimal(deer({}), 1, 'me').ok).toBe(false)
    expect(leashedBy(led.herd, 'me').map((a) => a.id)).toEqual([1])
    expect(leashedBy(led.herd, 'other')).toEqual([])
  })
  it('묶인 가축은 달아나지 않고 내 뒤를 따라온다 (내가 뛰어도). 서 있으면 2.2m 뒤에 선다', () => {
    let h = leashAnimal(wildCow({}), 1, 'me').herd
    // 사람이 6 m/s 로 6초 달린다
    let px = forest.x + 2
    for (let i = 0; i < 60; i++) {
      px += 0.6
      h = stepHerd(h, [at('me', px, forest.z)], 0.1, seeded(i)).herd
      expect(h.animals[0].state).toBe('lead')
    }
    expect(Math.hypot(px - h.animals[0].x, forest.z - h.animals[0].z)).toBeLessThan(ROPE.follow + 4)
    for (let i = 0; i < 30; i++) h = stepHerd(h, [at('me', px, forest.z)], 0.1, seeded(i)).herd
    expect(Math.hypot(px - h.animals[0].x, forest.z - h.animals[0].z)).toBeCloseTo(ROPE.follow, 1)
    expect(h.animals[0].pose).toBe('idle')
  })
  it('목장을 지은 사람이 목장 안까지 끌고 오면 거기서 살기 시작한다 (penned). 안 지었으면 묶인 채 그대로', () => {
    const gate = { x: (PASTURE.x0 + PASTURE.x1) / 2, z: PASTURE.z1 }
    const start = leashAnimal(one({ home: 'wild', x: gate.x, z: gate.z + 5, tx: gate.x, tz: gate.z + 5 }), 1, 'me').herd
    // 문으로 들어가 목장 한가운데에 선다
    const inside: HerdPlayer = { ...at('me', mid.x, mid.z), pasture: true }
    const r = run(start, [inside], 60, 0.1)
    expect(r.events).toEqual([{ type: 'penned', id: 1, sp: 'cow', by: 'me' }])
    expect(r.herd.animals[0]).toMatchObject({ home: 'pasture', target: null })
    expect(r.herd.animals[0].state).not.toBe('lead')
    expect(canRoam('pasture', r.herd.animals[0].x, r.herd.animals[0].z)).toBe(true)
    const notBuilt = run(start, [at('me', mid.x, mid.z)], 60, 0.1)
    expect(notBuilt.events).toEqual([])
    expect(notBuilt.herd.animals[0]).toMatchObject({ home: 'wild', state: 'lead' })
  })
  it('풀면 그 자리에서 쉬고, 너무 멀어지거나 사람이 사라지면 저절로 풀린다 (loose)', () => {
    const led = leashAnimal(wildCow({}), 1, 'me').herd
    expect(unleashAnimal(led, 1, 'other').ok).toBe(false)
    expect(unleashAnimal(led, 1, 'me').herd.animals[0]).toMatchObject({ state: 'idle', target: null })
    const far = stepHerd(led, [at('me', forest.x + ROPE.snap + 1, forest.z)], 0.1)
    expect(far.events).toEqual([{ type: 'loose', id: 1, sp: 'cow', by: 'me' }])
    expect(far.herd.animals[0].state).toBe('idle')
    expect(stepHerd(led, [], 0.1).events).toEqual([{ type: 'loose', id: 1, sp: 'cow', by: 'me' }])
  })
  it('묶인 가축을 때리면 밧줄이 풀리고 덤빈다', () => {
    const hit = hitAnimal(leashAnimal(wildCow({}), 1, 'me').herd, 1, 1, 'me')
    expect(hit.herd.animals[0]).toMatchObject({ state: 'attack', target: 'me' })
    expect(leashedBy(hit.herd, 'me')).toEqual([])
  })
})

describe('나무·바위 비켜 가기', () => {
  it('목적지로 가는 길에 나무가 있으면 뚫지 않고 돌아서 간다', () => {
    const tree: Obstacle = { x: forest.x + 4, z: forest.z + 0.2, r: 0.6 }
    let h = deer({ state: 'walk', tx: forest.x + 8, tz: forest.z })
    for (let i = 0; i < 200 && h.animals[0].state === 'walk'; i++) {
      h = stepHerd(h, [], 0.1, seeded(i), [tree]).herd
      expect(Math.hypot(h.animals[0].x - tree.x, h.animals[0].z - tree.z)).toBeGreaterThanOrEqual(tree.r)
    }
    expect(h.animals[0].x).toBeGreaterThan(tree.x + tree.r)
  })
  it('나무를 안 주면 (서버) 예전처럼 곧장 간다', () => {
    const h = run(deer({ state: 'walk', tx: forest.x + 8, tz: forest.z }), [], 100, 0.1)
    expect(h.herd.animals[0].x).toBeCloseTo(forest.x + 8, 0)
  })
})
