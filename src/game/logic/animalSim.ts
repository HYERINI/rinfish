import { AGGRESSIVE, ANIMAL, HABITATS, HERD_PLAN, ROPE, canChase, canLead, canRoam, crossesFence, homeOf, isLivestock, speciesOf, type HabitatId, type LivestockId, type SpeciesId } from '../data/animals'
import { MEADOW_RECT } from '../data/meadow'
import type { Rng } from './rng'

/**
 * 초원 동물 시뮬레이션 (은지 animals.js 의 상태 기계를 그래픽 없이 옮긴 것). 세계 좌표.
 * 은지는 들판 한 곳에 모두 뒀지만 우리는 숲 전체에 띄엄띄엄 산다 (data/animals HABITATS).
 * 가축(소·돼지·병아리)은 밧줄로 묶어 목장으로 데려올 수 있고 (lead), 목장에 들어가면 거기서 산다.
 * 같이 하기에선 서버(rinfish-rooms)가 사람 메시지가 올 때(0.15초에 한 번까지), 혼자 할 때는 내 화면이 매 프레임 같은 함수로 돌린다.
 * 받은 무리(herd)는 고치지 않고 새 무리를 돌려준다
 */

/** idle: 서서 풀 뜯기·쉬기, walk: 목적지로 어슬렁, flee: 사람 반대쪽으로 달아남, attack: 사람을 쫓아 들이받음, lead: 밧줄에 묶여 따라옴, dead: 쓰러짐 */
export type AnimalState = 'idle' | 'walk' | 'flee' | 'attack' | 'lead' | 'dead'
/** 그릴 동작 (클립): idle·eat(풀 뜯기)·walk·run, butt = 들이받기(eat 클립), dead = 쓰러짐 */
export type AnimalPose = 'idle' | 'eat' | 'walk' | 'run' | 'butt' | 'dead'
export const ANIMAL_POSES: AnimalPose[] = ['idle', 'eat', 'walk', 'run', 'butt', 'dead']

export type Animal = {
  id: number
  sp: SpeciesId
  /** 사는 곳 (여기서만 어슬렁거린다). 가축이 목장에 들어오면 pasture 로 바뀐다 */
  home: HabitatId
  x: number
  z: number
  /** 바라보는 각도 (0 = +z, atan2(dx, dz)) */
  h: number
  hp: number
  state: AnimalState
  pose: AnimalPose
  /** 지금 상태에서 남은 시간 (idle 쉬기·flee 최소 시간·attack 포기까지·dead 사라지기까지) */
  timer: number
  /** 다음 들이받기까지 */
  atkCool: number
  /** 어슬렁거릴 목적지 */
  tx: number
  tz: number
  /** 쫓는 사람 (attack) 또는 밧줄을 쥔 사람 (lead) */
  target: string | null
}

/** 동물들과 다시 나올 차례 (남은 초와 종: 잡힌 종이 숲에 다시 나온다), 다음 번호 */
export type Herd = { animals: Animal[]; respawn: { t: number; sp: SpeciesId }[]; nextId: number }
/** 사람 한 명 (세계 좌표). indoor: 은지 집 안 (쫓던 동물이 포기한다), pasture: 이 사람은 목장을 지었다 (끌고 온 가축이 목장에 들어가 산다) */
export type HerdPlayer = { id: string; x: number; z: number; indoor: boolean; pasture?: boolean }
/**
 * attack: 들이받았다 (target 에게 dmg), gone: 쓰러져 있던 동물이 사라졌다 (home: 살던 곳),
 * penned: 끌고 온 가축이 목장에 들어가 살기 시작했다 (by: 끌고 온 사람), loose: 밧줄이 풀렸다 (너무 멀어졌거나 사람이 사라졌다)
 */
export type HerdEvent =
  | { type: 'attack'; id: number; target: string; dmg: number }
  | { type: 'gone'; id: number; sp: SpeciesId; home: HabitatId; x: number; z: number }
  | { type: 'penned'; id: number; sp: LivestockId; by: string }
  | { type: 'loose'; id: number; sp: SpeciesId; by: string }
/** 동물이 비켜 가는 것 (나무·바위): 가운데와 반지름. 혼자 할 때만 준다 (서버는 은지 숲 배치를 모른다) */
export type Obstacle = { x: number; z: number; r: number }

/** 한 번에 진행하는 최대 시간(초). 오래 멈췄다 와도 한꺼번에 뛰지 않는다 */
const MAX_DT = 1
const NO_OBSTACLES: readonly Obstacle[] = []
/** 사는 곳 밖에서 돌아가는 길 한 번에 쓰는 시간(초) */
const HOME_TRY = 10
/** 길이 막혔을 때 틀어 보는 각도 (rad): 곧장, 조금 옆, 더 옆, 직각 너머 */
const TURNS = [0, 0.6, -0.6, 1.2, -1.2, 1.75, -1.75]

/**
 * 동물이 이 사람을 볼 수 있는 곳: 초원과 그 둘레 달아나기 거리 (동물이 초원 숲 전체에 산다).
 * 같이 하기에선 이 안에 있는 사람이 가만히 있어도 NET.animalEvery 로 모습을 보낸다 (서버가 그 메시지에 맞춰 동물을 움직인다)
 */
export function nearAnimalField(x: number, z: number): boolean {
  const R = MEADOW_RECT
  const m = ANIMAL.fleeDist
  return x >= R.x0 - m && x <= R.x1 + m && z >= R.z0 - m && z <= R.z1 + m
}

type Point = { x: number; z: number }

/**
 * home 안에서 돌아다닐 수 있는 자리 하나. 후보를 여럿 뽑아 그중 같은 곳 동물들(others)에게서 가장 먼 것을 고른다 (한쪽에 몰리지 않고 골고루 퍼진다).
 * 사람들(players)에게서 ANIMAL.spawnAway 안인 후보는 뒤로 미룬다 (눈앞에서 불쑥 생기지 않게)
 */
function spotIn(home: HabitatId, rng: Rng, players: readonly Point[], others: readonly Point[]): Point {
  const r = HABITATS[home].area
  let best: Point | null = null
  let bestScore = -Infinity
  let found = 0
  for (let i = 0; i < 60 && found < ANIMAL.spreadTries; i++) {
    const p = { x: r.x0 + rng() * (r.x1 - r.x0), z: r.z0 + rng() * (r.z1 - r.z0) }
    if (!canRoam(home, p.x, p.z)) continue
    found++
    let score = 1000
    for (const o of others) score = Math.min(score, Math.hypot(o.x - p.x, o.z - p.z))
    if (players.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < ANIMAL.spawnAway)) score -= 10000
    if (score > bestScore) {
      best = p
      bestScore = score
    }
  }
  return best ?? { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 }
}

function spawn(id: number, sp: SpeciesId, home: HabitatId, rng: Rng, players: readonly Point[], others: readonly Animal[]): Animal {
  // 목장 안은 좁아서 서로 붙어도 된다. 숲에서는 숲에 사는 동물끼리 떨어져 나온다
  const p = spotIn(home, rng, players, home === 'pasture' ? [] : others.filter((a) => a.home !== 'pasture' && a.state !== 'dead'))
  return { id, sp, home, x: p.x, z: p.z, h: rng() * Math.PI * 2, hp: speciesOf(sp).hp, state: 'idle', pose: 'idle', timer: 1 + rng() * 3, atkCool: 0, tx: p.x, tz: p.z, target: null }
}

/** 처음 무리: HERD_PLAN 대로 숲에 골고루. penned (종마다 목장에 사는 수: 저장된 값)만큼은 숲이 아니라 목장에 둔다 */
export function newHerd(rng: Rng = Math.random, penned: Partial<Record<LivestockId, number>> = {}): Herd {
  const animals: Animal[] = []
  for (const p of HERD_PLAN) {
    const inPen = isLivestock(p.sp) ? Math.max(0, Math.min(p.n, Math.floor(penned[p.sp] ?? 0))) : 0
    for (let i = 0; i < p.n; i++) animals.push(spawn(animals.length + 1, p.sp, i < inPen ? 'pasture' : p.home, rng, [], animals))
  }
  return { animals, respawn: [], nextId: animals.length + 1 }
}

/** a 에서 p 까지 곧장 걸어갈 수 있나 (1m 마다 짚어 본다: 집 안·목장처럼 못 지나가는 곳이 없다) */
function straightWay(a: Animal, p: Point): boolean {
  const d = Math.hypot(p.x - a.x, p.z - a.z)
  if (crossesFence(a.x, a.z, p.x, p.z)) return false
  for (let t = 1; t < d; t += 1) if (!canChase(a.home, a.x + ((p.x - a.x) * t) / d, a.z + ((p.z - a.z) * t) / d)) return false
  return true
}

/**
 * 어슬렁거릴 다음 목적지: 지금 자리에서 ANIMAL.stroll 거리 안, 사는 곳 안. 못 찾으면 null (그 자리에서 더 쉰다).
 * 사는 곳 밖에 나와 있으면 (쫓다가 포기했거나 밧줄이 풀린 뒤) 사는 곳 안 가까운 곳으로 돌아간다
 */
function strollTarget(a: Animal, rng: Rng): Point | null {
  if (!canRoam(a.home, a.x, a.z)) {
    // 곧장 걸어갈 수 있는 (집이나 목장이 가로막지 않는) 자리 가운데 가장 가까운 곳. 그런 자리가 없으면 그냥 가장 가까운 곳
    let best: Point | null = null
    let bestD = Infinity
    for (let i = 0; i < 10; i++) {
      const p = spotIn(a.home, rng, [], [])
      const d = Math.hypot(p.x - a.x, p.z - a.z) + (straightWay(a, p) ? 0 : 1000)
      if (d < bestD) {
        best = p
        bestD = d
      }
    }
    return best
  }
  const [near, far] = ANIMAL.stroll
  // 목장은 좁다: 짧게 걷는다
  const reach = a.home === 'pasture' ? 0.6 : 1
  for (let i = 0; i < 8; i++) {
    const angle = rng() * Math.PI * 2
    const d = (near + rng() * (far - near)) * reach
    const p = { x: a.x + Math.sin(angle) * d, z: a.z + Math.cos(angle) * d }
    if (canRoam(a.home, p.x, p.z)) return p
  }
  return null
}

/** 가장 가까운 사람까지 거리와 그 사람 (없으면 Infinity) */
function nearest(a: Animal, players: readonly HerdPlayer[]): { d: number; p: HerdPlayer | null } {
  let best: HerdPlayer | null = null
  let d = Infinity
  for (const p of players) {
    const dd = Math.hypot(p.x - a.x, p.z - a.z)
    if (dd < d) {
      d = dd
      best = p
    }
  }
  return { d, p: best }
}

/** 사람을 보고 달아나기 시작하는 거리: 목장에 사는 가축은 안 달아난다 (길들었다), 숲의 가축은 가까이 와야, 야생동물은 멀리서도 */
export function fleeDistOf(a: Pick<Animal, 'sp' | 'home'>): number {
  if (a.home === 'pasture') return 0
  return isLivestock(a.sp) ? ANIMAL.tameFlee : ANIMAL.fleeDist
}

/** 한 마리 dt 초. a 는 이미 복사본이라 고친다. 들이받거나 목장에 들어가면 사건을 넣는다 */
function stepOne(a: Animal, players: readonly HerdPlayer[], dt: number, rng: Rng, events: HerdEvent[], obstacles: readonly Obstacle[]) {
  const sp = speciesOf(a.sp)
  const near = nearest(a, players)
  if (a.state === 'idle' || a.state === 'walk') {
    if (AGGRESSIVE.includes(a.sp) && near.p && !near.p.indoor && near.d < ANIMAL.aggroDist) {
      // 사나운 동물: 달아나지 않고 먼저 덤빈다
      Object.assign(a, { state: 'attack', timer: ANIMAL.giveUp, atkCool: ANIMAL.firstAttack, target: near.p.id })
    } else if (near.d < fleeDistOf(a)) {
      a.state = 'flee'
      a.timer = 2
    }
  }
  let speed = 0
  if (a.state === 'lead') {
    // 밧줄: 쥔 사람 뒤 ROPE.follow 까지 따라온다. 사람이 사라졌거나 너무 멀어지면 풀린다. 목장을 지은 사람이 목장 안까지 끌고 오면 거기서 산다
    const t = players.find((p) => p.id === a.target)
    const dT = t ? Math.hypot(t.x - a.x, t.z - a.z) : Infinity
    if (!t || dT > ROPE.snap) {
      events.push({ type: 'loose', id: a.id, sp: a.sp, by: a.target ?? '' })
      Object.assign(a, { state: 'idle', pose: 'idle', timer: 1 + rng(), target: null })
    } else if (t.pasture && isLivestock(a.sp) && canRoam('pasture', a.x, a.z)) {
      events.push({ type: 'penned', id: a.id, sp: a.sp, by: t.id })
      Object.assign(a, { home: 'pasture', state: 'idle', pose: 'idle', timer: 2 + rng() * 2, target: null })
    } else if (dT > ROPE.follow) {
      a.h = Math.atan2(t.x - a.x, t.z - a.z)
      // 가까우면 걷고 멀면 뛴다. 한 번에 사람을 지나치지 않게 남은 거리까지만
      const hurry = dT > ROPE.follow + 2.5
      speed = Math.min(hurry ? ROPE.speed : Math.max(sp.speed, 2.2), (dT - ROPE.follow) / dt)
      a.pose = hurry ? 'run' : 'walk'
    } else {
      a.pose = 'idle'
    }
  }
  if (a.state === 'attack') {
    // 사람을 향해 달리고, 닿으면 간격을 두고 들이받는다. 너무 오래·멀리·실내(또는 나감)면 포기하고 달아난다
    a.timer -= dt
    const t = players.find((p) => p.id === a.target)
    const dT = t ? Math.hypot(t.x - a.x, t.z - a.z) : Infinity
    if (!t || t.indoor || a.timer <= 0 || dT > ANIMAL.loseDist) {
      a.state = 'flee'
      a.timer = 2.5
      a.target = null
    } else {
      a.h = Math.atan2(t.x - a.x, t.z - a.z)
      a.atkCool -= dt
      // 울타리 너머의 사람은 닿는 거리여도 못 들이받는다 (울타리에 붙어 서성이다 포기한다)
      if (dT > ANIMAL.attackDist || crossesFence(a.x, a.z, t.x, t.z)) {
        speed = sp.run
        a.pose = 'run'
      } else {
        a.pose = 'butt'
        if (a.atkCool <= 0) {
          a.atkCool = ANIMAL.attackCool
          events.push({ type: 'attack', id: a.id, target: t.id, dmg: sp.dmg })
        }
      }
    }
  }
  if (a.state === 'flee') {
    // 가장 가까운 사람 반대쪽으로. 사는 곳 가장자리나 마당 울타리, 나무에 막히면 그 선을 따라 미끄러진다 (아래 이동)
    if (near.p) {
      const vx = a.x - near.p.x
      const vz = a.z - near.p.z
      if (vx !== 0 || vz !== 0) a.h = Math.atan2(vx, vz)
    }
    speed = sp.run
    a.pose = 'run'
    a.timer -= dt
    // 야생동물은 14m, 숲의 가축은 7m 넘게 멀어져야 마음을 놓는다. 사나운 동물은 포기하고 달아난 뒤 14m 는 떨어져야 다시 덤빈다
    const calm = AGGRESSIVE.includes(a.sp) ? ANIMAL.calmDist : Math.min(ANIMAL.calmDist, fleeDistOf(a) * 2)
    if (a.timer <= 0 && near.d > calm) {
      a.state = 'idle'
      a.timer = 1 + rng() * 2
    }
  } else if (a.state === 'walk') {
    const dx = a.tx - a.x
    const dz = a.tz - a.z
    if (Math.hypot(dx, dz) < 0.3) {
      a.state = 'idle'
      a.timer = 1.5 + rng() * 3
    } else {
      a.h = Math.atan2(dx, dz)
      // 사는 곳 밖에 나와 있으면 (쫓다가 포기했거나 밧줄이 풀렸다) 뛰어서 돌아간다
      const away = !canRoam(a.home, a.x, a.z)
      speed = away ? sp.run : sp.speed
      a.pose = away ? 'run' : 'walk'
      // 돌아가는 길이 너무 오래 걸리면 (건물에 막혔다) 멈추고 다른 길을 고른다
      if (away) {
        a.timer -= dt
        if (a.timer <= 0) {
          a.state = 'idle'
          a.timer = 0.3
          speed = 0
        }
      }
    }
  } else if (a.state === 'idle') {
    a.pose = a.timer > 2 ? 'eat' : 'idle'
    a.timer -= dt
    if (a.timer <= 0) {
      const p = strollTarget(a, rng)
      if (p) {
        a.state = 'walk'
        a.tx = p.x
        a.tz = p.z
        // 사는 곳 밖에서 돌아가는 길이면 이 시간 안에 못 닿았을 때 다시 고른다
        a.timer = HOME_TRY
      } else {
        a.timer = 1 + rng()
      }
    }
  }
  if (speed > 0) {
    // 사는 곳 안에서만 걷는다. 쫓을 때와, 사는 곳 밖에 남았을 때(돌아가는 길)는 더 넓게 (canChase). 밧줄에 묶이면 초원 어디든 (canLead).
    // 나무·바위는 비켜 가고, 울타리는 못 넘는다 (문으로만. 밧줄에 끌려올 때만 넘어온다)
    const wide = a.state === 'attack' || !canRoam(a.home, a.x, a.z)
    const ok = (x: number, z: number) =>
      (a.state === 'lead' ? canLead(x, z) : (wide ? canChase(a.home, x, z) : canRoam(a.home, x, z)) && !crossesFence(a.x, a.z, x, z)) && !obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r)
    // 곧장 못 가면 조금씩 옆으로 틀어 본다 (왼쪽 먼저: 늘 같은 쪽으로 돌아야 나무 앞에서 떨지 않는다). 다 막혔으면 그 자리에
    let moved = false
    for (const turn of TURNS) {
      const nx = a.x + Math.sin(a.h + turn) * speed * dt
      const nz = a.z + Math.cos(a.h + turn) * speed * dt
      if (!ok(nx, nz)) continue
      a.x = nx
      a.z = nz
      moved = true
      break
    }
    if (!moved && a.state === 'walk') {
      // 길이 막혔다: 쉬었다가 다른 데로
      a.state = 'idle'
      a.timer = 0.5 + rng()
    }
  }
}

/**
 * dt 초 진행. 쓰러진 동물은 ANIMAL.corpse 초 뒤 사라지고(gone) ANIMAL.respawn 초 뒤 같은 종이 숲에 새로 나온다 (사람과 다른 동물에게서 먼 자리).
 * players: 초원에 있는 모든 사람, obstacles: 비켜 갈 나무·바위 (없어도 된다)
 */
export function stepHerd(herd: Herd, players: readonly HerdPlayer[], dt: number, rng: Rng = Math.random, obstacles: readonly Obstacle[] = NO_OBSTACLES): { herd: Herd; events: HerdEvent[] } {
  // 시간이 안 갔거나 이상한 값이면 그대로. 좌표가 숫자가 아닌 사람은 없는 사람처럼 본다
  if (!(dt > 0) || !Number.isFinite(dt)) return { herd, events: [] }
  dt = Math.min(dt, MAX_DT)
  if (players.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.z))) players = players.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z))
  const events: HerdEvent[] = []
  const animals: Animal[] = []
  const respawn: Herd['respawn'] = []
  for (const r of herd.respawn) respawn.push({ t: r.t - dt, sp: r.sp })
  for (const old of herd.animals) {
    const a = { ...old }
    if (a.state === 'dead') {
      a.timer -= dt
      if (a.timer <= 0) {
        events.push({ type: 'gone', id: a.id, sp: a.sp, home: a.home, x: a.x, z: a.z })
        respawn.push({ t: ANIMAL.respawn, sp: a.sp })
        continue
      }
    } else {
      stepOne(a, players, dt, rng, events, obstacles)
    }
    animals.push(a)
  }
  let nextId = herd.nextId
  const waiting: Herd['respawn'] = []
  for (const r of respawn) {
    if (r.t > 0) waiting.push(r)
    else animals.push(spawn(nextId++, r.sp, homeOf(r.sp), rng, players, animals))
  }
  return { herd: { animals, respawn: waiting, nextId }, events }
}

/** 맞은 결과: miss = 없거나 이미 쓰러짐, hurt = 살아남음 (큰 동물은 때린 사람에게 반격, 작은 동물은 도망), killed = 쓰러짐 */
export type HitResult = { herd: Herd; result: 'miss' | 'hurt' | 'killed'; animal: Animal | null }

/** 동물 id 를 dmg 만큼 때렸다 (by: 때린 사람). 피해가 0 이하·숫자가 아니면 miss. 밧줄에 묶여 있었으면 풀린다 */
export function hitAnimal(herd: Herd, id: number, dmg: number, by: string): HitResult {
  const old = herd.animals.find((a) => a.id === id)
  if (!old || old.state === 'dead' || !(dmg > 0) || !Number.isFinite(dmg)) return { herd, result: 'miss', animal: old ?? null }
  const a: Animal = { ...old, hp: Math.max(0, old.hp - dmg) }
  let result: HitResult['result'] = 'hurt'
  if (a.hp > 0) {
    if (speciesOf(a.sp).dmg > 0) Object.assign(a, { state: 'attack', timer: ANIMAL.giveUp, atkCool: ANIMAL.firstAttack, target: by })
    else Object.assign(a, { state: 'flee', timer: 3, target: null })
  } else {
    Object.assign(a, { state: 'dead', pose: 'dead', timer: ANIMAL.corpse, target: null })
    result = 'killed'
  }
  return { herd: { ...herd, animals: herd.animals.map((x) => (x.id === id ? a : x)) }, result, animal: a }
}

/** 밧줄을 걸 수 있나: 살아 있는 숲의 가축이고, 쫓아오는 중이 아니고, 아직 아무도 안 묶었다 */
export function canLeash(a: Animal | undefined): a is Animal {
  return !!a && isLivestock(a.sp) && a.home !== 'pasture' && a.state !== 'dead' && a.state !== 'attack' && a.state !== 'lead'
}

/** 가축 id 에 밧줄을 건다 (by: 거는 사람). 못 걸면 무리를 그대로 돌려준다 */
export function leashAnimal(herd: Herd, id: number, by: string): { herd: Herd; ok: boolean } {
  const a = herd.animals.find((x) => x.id === id)
  if (!canLeash(a)) return { herd, ok: false }
  return { herd: { ...herd, animals: herd.animals.map((x): Animal => (x.id === id ? { ...x, state: 'lead', pose: 'idle', target: by } : x)) }, ok: true }
}

/** 밧줄을 푼다 (by 가 쥔 것만). 그 자리에서 쉬다가 제 사는 곳으로 돌아간다 */
export function unleashAnimal(herd: Herd, id: number, by: string): { herd: Herd; ok: boolean } {
  const a = herd.animals.find((x) => x.id === id)
  if (!a || a.state !== 'lead' || a.target !== by) return { herd, ok: false }
  return { herd: { ...herd, animals: herd.animals.map((x): Animal => (x.id === id ? { ...x, state: 'idle', pose: 'idle', timer: 2, target: null } : x)) }, ok: true }
}

/** by 가 밧줄로 끌고 있는 동물들 */
export function leashedBy(herd: Herd, by: string): Animal[] {
  return herd.animals.filter((a) => a.state === 'lead' && a.target === by)
}

/** 쫓던 동물을 진정시킨다 (죽어 침대에서 깨어날 때). target 을 주면 그 사람을 쫓던 동물만 */
export function calmHerd(herd: Herd, target?: string): Herd {
  if (!herd.animals.some((a) => a.state === 'attack' && (target === undefined || a.target === target))) return herd
  const animals = herd.animals.map((a): Animal => (a.state === 'attack' && (target === undefined || a.target === target) ? { ...a, state: 'idle', pose: 'idle', timer: 2, target: null } : a))
  return { ...herd, animals }
}

/** 그리는 데 필요한 것만 (서버가 보내는 값) */
export type AnimalView = { id: number; sp: SpeciesId; x: number; z: number; h: number; pose: AnimalPose; hp: number }

export function herdViews(herd: Herd): AnimalView[] {
  return herd.animals.map((a) => ({ id: a.id, sp: a.sp, x: a.x, z: a.z, h: a.h, pose: a.pose, hp: a.hp }))
}
