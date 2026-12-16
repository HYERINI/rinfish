import { MEADOW_RECT, areaToWorld, isIndoor, type EunjiArea, type Rect } from './meadow'

/**
 * 초원 동물 (수치는 은지 animals.js 값 그대로, Kenney Cube Pets CC0). 사는 곳은 종마다 다르다 (HABITATS).
 * 서버(같이 하기)와 내 화면(혼자)이 같은 시뮬레이션(logic/animalSim)으로 움직이므로 그래픽 없는 TS 값으로 둔다
 */
export type SpeciesId = 'cow' | 'pig' | 'deer' | 'hog' | 'bunny' | 'fox' | 'chick'

/** scale: 모델 배율, hp: 맞아야 하는 횟수, speed·run: 걷기·달리기 (m/s), meat: 은지 표시용, dmg: 들이받는 피해 (0 이면 도망만) */
export type Species = { id: SpeciesId; name: string; scale: number; hp: number; speed: number; run: number; meat: number; dmg: number }

export const SPECIES: Species[] = [
  { id: 'cow', name: '소', scale: 0.8, hp: 3, speed: 1.0, run: 3.0, meat: 3, dmg: 15 },
  { id: 'pig', name: '돼지', scale: 0.6, hp: 2, speed: 1.1, run: 3.2, meat: 2, dmg: 8 },
  { id: 'deer', name: '사슴', scale: 0.8, hp: 2, speed: 1.4, run: 5.0, meat: 2, dmg: 10 },
  { id: 'hog', name: '멧돼지', scale: 0.65, hp: 3, speed: 1.2, run: 4.0, meat: 2, dmg: 14 },
  { id: 'bunny', name: '토끼', scale: 0.3, hp: 1, speed: 1.6, run: 5.0, meat: 1, dmg: 0 },
  { id: 'fox', name: '여우', scale: 0.45, hp: 1, speed: 1.6, run: 5.0, meat: 1, dmg: 6 },
  { id: 'chick', name: '병아리', scale: 0.25, hp: 1, speed: 0.8, run: 2.5, meat: 1, dmg: 0 },
]
export const SPECIES_IDS: SpeciesId[] = SPECIES.map((s) => s.id)
const BY_ID = Object.fromEntries(SPECIES.map((s) => [s.id, s])) as Record<SpeciesId, Species>
export const speciesOf = (id: SpeciesId): Species => BY_ID[id]

/** 은지 animals.js 숫자들 (거리 m, 시간 초) */
export const ANIMAL = {
  /** 죽은 뒤 새 동물이 나오기까지 */
  respawn: 25,
  /** 이 거리 안에 사람이 오면 달아난다 */
  fleeDist: 7,
  /** 이만큼 멀어지면 다시 어슬렁거린다 */
  calmDist: 14,
  /** 이 거리 안에서 들이받는다 */
  attackDist: 1.5,
  /** 들이받는 간격 */
  attackCool: 1.3,
  /** 맞고 반격을 시작할 때 첫 들이받기까지 */
  firstAttack: 0.5,
  /** 이만큼 쫓다가 포기한다 */
  giveUp: 14,
  /** 이만큼 멀어지면 포기 */
  loseDist: 30,
  /** 쓰러져 있다가 사라지기까지 (사라질 때 전리품이 보인다) */
  corpse: 1.4,
  /** 옆으로 넘어지는 시간 */
  fall: 0.5,
  /** 맞으면 빨갛게 번쩍이는 시간 */
  flash: 0.15,
  /** 전리품 줍는 거리 (E) */
  pickDist: 1.6,
  /** 새로 나올 때 사람에게서 되도록 이만큼 떨어진 곳에 (눈앞에서 불쑥 생기지 않게) */
  spawnAway: 18,
  /** 가축(소·돼지·병아리)은 사람을 덜 무서워한다: 이 거리 안에 와야 달아난다. 밧줄 거는 거리(ROPE.reach)보다 짧아서 걸어가 걸 수 있다 (바짝 붙으면 달아난다) */
  tameFlee: 2.2,
  /** 사나운 동물(AGGRESSIVE)은 사람이 이 거리 안에 오면 달아나지 않고 먼저 덤빈다 */
  aggroDist: 7,
  /** 새로 나올 자리를 고를 때 살펴보는 후보 수 (같은 곳 동물들과 가장 먼 후보를 고른다 = 골고루 퍼진다) */
  spreadTries: 10,
  /** 한 번 어슬렁거리는 거리 [가장 짧게, 가장 길게] (m). 멀리 가지 않아서 저마다 제 자리 근처에 머문다 */
  stroll: [3, 12] as [number, number],
}

/** 은지 들판 (은지 outdoor.js ANIMAL_ZONE, 은지 좌표. 같은지 테스트). 나무를 거의 안 심은 빈터다: 목장이 이 안에 있다 */
export const EUNJI_ANIMAL_ZONE: EunjiArea = { minX: -6, maxX: 34, minZ: 26, maxZ: 52 }
/** 은지 마당(울타리 안)과 광장 (은지 outdoor.js YARD · town.js TOWN, 은지 좌표. 같은지 테스트) */
export const EUNJI_YARD: EunjiArea = { minX: -10, maxX: 32.5, minZ: -17.5, maxZ: 22.5 }
export const EUNJI_TOWN: EunjiArea = { minX: 39, maxX: 67, minZ: -15, maxZ: 17 }

const grow = (r: Rect, d: number): Rect => ({ x0: r.x0 - d, x1: r.x1 + d, z0: r.z0 - d, z1: r.z1 + d })
const within = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1

/**
 * 목장: 마당 북쪽 빈터에 울타리를 친 곳 (세계 x 150..170, z -42..-28). 가축(소·돼지·병아리)이 산다. 문은 마당 쪽(남쪽 +z) 가운데
 */
export const PASTURE: Rect = areaToWorld({ minX: 2, maxX: 22, minZ: 28, maxZ: 42 })
/** 목장 문: 남쪽 울타리 가운데의 빈 칸 (세계 x 범위) */
export const PASTURE_GATE = { x0: (PASTURE.x0 + PASTURE.x1) / 2 - 1.3, x1: (PASTURE.x0 + PASTURE.x1) / 2 + 1.3 }

/** 마당 울타리의 빈 칸 (은지 outdoor.js GATE · GATE_E, 은지 좌표. 같은지 테스트): 북쪽(+z) 문과 광장 쪽(+x) 문 */
export const EUNJI_GATE = { minX: 12.5, maxX: 15 }
export const EUNJI_GATE_E = { minZ: 0, maxZ: 2.5 }

/** 울타리 한 줄 [x0, z0, x1, z1] (세계 좌표) */
export type FenceRun = [number, number, number, number]
const YARD_RECT = areaToWorld(EUNJI_YARD)
const YARD_GATE = areaToWorld({ minX: EUNJI_GATE.minX, maxX: EUNJI_GATE.maxX, minZ: EUNJI_YARD.maxZ, maxZ: EUNJI_YARD.maxZ })
const YARD_GATE_E = areaToWorld({ minX: EUNJI_YARD.maxX, maxX: EUNJI_YARD.maxX, minZ: EUNJI_GATE_E.minZ, maxZ: EUNJI_GATE_E.maxZ })
/** 마당 울타리: 세계 좌표는 은지와 x·z 가 모두 뒤집힌다. 은지 +z 변 = 북쪽(z0)에 문, 은지 +x 변 = 서쪽(x0)에 광장 가는 문 */
export const YARD_FENCE: FenceRun[] = [
  [YARD_RECT.x0, YARD_RECT.z1, YARD_RECT.x1, YARD_RECT.z1],
  [YARD_RECT.x1, YARD_RECT.z0, YARD_RECT.x1, YARD_RECT.z1],
  [YARD_RECT.x0, YARD_RECT.z0, YARD_GATE.x0, YARD_RECT.z0],
  [YARD_GATE.x1, YARD_RECT.z0, YARD_RECT.x1, YARD_RECT.z0],
  [YARD_RECT.x0, YARD_RECT.z0, YARD_RECT.x0, YARD_GATE_E.z0],
  [YARD_RECT.x0, YARD_GATE_E.z1, YARD_RECT.x0, YARD_RECT.z1],
]
/** 목장 울타리: 남쪽(마당 쪽) 가운데가 문 */
export const PASTURE_FENCE: FenceRun[] = [
  [PASTURE.x0, PASTURE.z0, PASTURE.x1, PASTURE.z0],
  [PASTURE.x0, PASTURE.z0, PASTURE.x0, PASTURE.z1],
  [PASTURE.x1, PASTURE.z0, PASTURE.x1, PASTURE.z1],
  [PASTURE.x0, PASTURE.z1, PASTURE_GATE.x0, PASTURE.z1],
  [PASTURE_GATE.x1, PASTURE.z1, PASTURE.x1, PASTURE.z1],
]
/** 동물이 못 넘는 울타리 전부 (문으로만 드나든다). 목장은 짓기 전에도 야생동물이 들어가지 않는 곳이라 늘 넣어 둔다 */
export const FENCES: FenceRun[] = [...YARD_FENCE, ...PASTURE_FENCE]

/**
 * (ax, az) 에서 (bx, bz) 로 가는 길이 울타리를 넘나. 울타리는 모두 가로·세로로 곧은 줄이다.
 * 울타리 줄 위에 딱 올라서는 것도 넘는 것으로 본다 (줄 위에 서면 다음 걸음에 어느 쪽으로든 나갈 수 있어서). 이미 줄 위에 있으면 막지 않는다
 */
export function crossesFence(ax: number, az: number, bx: number, bz: number): boolean {
  for (const [x0, z0, x1, z1] of FENCES) {
    if (z0 === z1) {
      // 가로 줄 (z 고정): 길이 그 z 를 건너고, 건너는 자리의 x 가 줄 안
      if (az === z0 || (az - z0) * (bz - z0) > 0) continue
      const x = ax + ((bx - ax) * (z0 - az)) / (bz - az)
      if (x >= x0 && x <= x1) return true
    } else {
      if (ax === x0 || (ax - x0) * (bx - x0) > 0) continue
      const z = az + ((bz - az) * (x0 - ax)) / (bx - ax)
      if (z >= z0 && z <= z1) return true
    }
  }
  return false
}

/**
 * 사는 곳. pasture = 목장 (울타리 안에서만), wild = 초원 숲 전체 (사람 사는 곳은 피한다), woods = 서쪽 깊은 숲 (광산 가는 길 북쪽).
 * area: 돌아다니는 사각형, avoid: 그 안에서 들어가지 않는 곳
 */
export type HabitatId = 'pasture' | 'wild' | 'woods'

/** 야생동물이 들어가지 않는 곳: 마당, 광장, 목장 (둘레 2m 까지), 광산 입구 앞 */
const SETTLED: Rect[] = [grow(areaToWorld(EUNJI_YARD), 2), grow(areaToWorld(EUNJI_TOWN), 2), grow(PASTURE, 2), { x0: 90, x1: 101, z0: -18, z1: -5 }]
/** 초원 가장자리 모래밭은 빼고 (6m 안쪽) */
const FOREST: Rect = { x0: MEADOW_RECT.x0 + 6, x1: MEADOW_RECT.x1 - 6, z0: MEADOW_RECT.z0 + 6, z1: MEADOW_RECT.z1 - 6 }

export const HABITATS: Record<HabitatId, { name: string; area: Rect; avoid: Rect[] }> = {
  pasture: { name: '목장', area: grow(PASTURE, -0.8), avoid: [] },
  wild: { name: '초원 숲', area: FOREST, avoid: SETTLED },
  woods: { name: '서쪽 깊은 숲', area: { x0: FOREST.x0, x1: 136, z0: FOREST.z0, z1: -21 }, avoid: SETTLED },
}

/**
 * 처음 무리: 종마다 사는 곳과 마릿수. 모두 숲에 띄엄띄엄 산다.
 * 가축(소·돼지·병아리)도 처음엔 숲에 있다: 목장을 짓고 밧줄로 데려와야 목장에 산다 (LIVESTOCK)
 */
export const HERD_PLAN: { sp: SpeciesId; home: HabitatId; n: number }[] = [
  { sp: 'cow', home: 'wild', n: 2 },
  { sp: 'pig', home: 'wild', n: 2 },
  { sp: 'chick', home: 'wild', n: 3 },
  { sp: 'deer', home: 'wild', n: 3 },
  { sp: 'bunny', home: 'wild', n: 4 },
  { sp: 'fox', home: 'wild', n: 2 },
  { sp: 'hog', home: 'woods', n: 2 },
]
/** 동시에 있는 동물 수 */
export const HERD_SIZE = HERD_PLAN.reduce((n, p) => n + p.n, 0)
/** 종이 사는 곳 */
export const homeOf = (sp: SpeciesId): HabitatId => HERD_PLAN.find((p) => p.sp === sp)?.home ?? 'wild'

/** 가축: 밧줄로 묶어 목장에 데려올 수 있는 종 */
export type LivestockId = 'cow' | 'pig' | 'chick'
export const LIVESTOCK: LivestockId[] = ['cow', 'pig', 'chick']
export const isLivestock = (sp: SpeciesId): sp is LivestockId => (LIVESTOCK as SpeciesId[]).includes(sp)
/** 사나운 종: 사람이 가까이 오면 먼저 덤빈다 (깊은 숲의 멧돼지) */
export const AGGRESSIVE: SpeciesId[] = ['hog']

/** 목장을 짓는 값 (코인) */
export const PASTURE_COST = 250
/**
 * 밧줄: reach = 이 거리 안의 가축에 건다 (m), follow = 끌려오는 가축이 내 뒤 이만큼에 선다, speed = 끌려오는 빠르기 (m/s. 내가 뛰어도 따라온다),
 * snap = 이보다 멀어지면 밧줄이 풀린다 (순간이동·광산)
 */
export const ROPE = { reach: 2.8, follow: 2.2, speed: 7.5, snap: 25 }

/** 밧줄에 끌려갈 수 있는 곳: 초원 어디든 (목장 안도). 집 안은 안 된다 */
export function canLead(x: number, z: number): boolean {
  return within(grow(MEADOW_RECT, -1), x, z) && !isIndoor(x, z)
}

/** home 에 사는 동물이 (x, z) 를 돌아다닐 수 있나 */
export function canRoam(home: HabitatId, x: number, z: number): boolean {
  const h = HABITATS[home]
  return within(h.area, x, z) && !h.avoid.some((r) => within(r, x, z))
}

/**
 * 때린 사람을 쫓을 때 갈 수 있는 곳 (사는 곳보다 넓다). 가축은 울타리를 못 넘는다.
 * 야생동물은 초원 어디든 쫓아오지만 (마당·광장까지) 집 안과 목장 안에는 못 들어온다. 울타리는 못 넘어 문으로만 드나든다 (crossesFence)
 */
export function canChase(home: HabitatId, x: number, z: number): boolean {
  if (home === 'pasture') return canRoam(home, x, z)
  return within(grow(MEADOW_RECT, -2), x, z) && !isIndoor(x, z) && !within(grow(PASTURE, 0.5), x, z)
}

/**
 * 판정 원 반지름 (m). 은지는 메시에 광선을 쐈지만 우리는 바닥의 원으로 본다:
 * 큐브 동물 몸통 반폭(배율 1 에서 약 0.65) × 배율, 병아리처럼 아주 작은 동물도 0.35 는 된다
 */
export function hitRadius(id: SpeciesId): number {
  return Math.max(0.35, 0.65 * speciesOf(id).scale)
}
