import { describe, expect, it } from 'vitest'
import { ANIMAL_ZONE, YARD } from '../../meadow/vendor/outdoor.js'
import { TOWN } from '../../meadow/vendor/town.js'
import { ROOMS } from '../../meadow/vendor/world.js'
import { AGGRESSIVE, EUNJI_ANIMAL_ZONE, EUNJI_TOWN, EUNJI_YARD, HABITATS, HERD_PLAN, HERD_SIZE, LIVESTOCK, PASTURE, PASTURE_COST, PASTURE_GATE, ROPE, SPECIES, canChase, canLead, canRoam, hitRadius, homeOf, isLivestock } from './animals'
import { MEADOW_RECT, MEADOW_ROOMS, areaToWorld, isIndoor, toWorld } from './meadow'
import { MINE_ENTRANCE } from './mine'
import { NET } from './net'

describe('들판 동물 수치', () => {
  it('7종, 은지 animals.js 순서와 값', () => {
    expect(SPECIES.map((s) => s.id)).toEqual(['cow', 'pig', 'deer', 'hog', 'bunny', 'fox', 'chick'])
    expect(SPECIES.find((s) => s.id === 'cow')).toEqual({ id: 'cow', name: '소', scale: 0.8, hp: 3, speed: 1.0, run: 3.0, meat: 3, dmg: 15 })
    expect(SPECIES.filter((s) => s.dmg === 0).map((s) => s.id)).toEqual(['bunny', 'chick'])
  })
  it('빈터·마당·광장 값이 은지 것과 같다', () => {
    expect(EUNJI_ANIMAL_ZONE).toEqual({ minX: ANIMAL_ZONE.minX, maxX: ANIMAL_ZONE.maxX, minZ: ANIMAL_ZONE.minZ, maxZ: ANIMAL_ZONE.maxZ })
    expect(EUNJI_YARD).toEqual({ minX: YARD.minX, maxX: YARD.maxX, minZ: YARD.minZ, maxZ: YARD.maxZ })
    expect(EUNJI_TOWN).toEqual({ minX: TOWN.minX, maxX: TOWN.maxX, minZ: TOWN.minZ, maxZ: TOWN.maxZ })
  })
  it('판정 원: 소 0.52, 병아리처럼 작아도 0.35', () => {
    expect(hitRadius('cow')).toBeCloseTo(0.52)
    expect(hitRadius('chick')).toBe(0.35)
  })
})

describe('밧줄과 목장 값', () => {
  it('밧줄로는 초원 어디든 끌고 갈 수 있다 (마당·목장 안도). 집 안과 바다는 안 된다', () => {
    expect(canLead((PASTURE.x0 + PASTURE.x1) / 2, (PASTURE.z0 + PASTURE.z1) / 2)).toBe(true)
    expect(canLead(...toWorld(12, 12))).toBe(true)
    expect(canLead(...toWorld(3.5, 3.6))).toBe(false)
    expect(canLead(MEADOW_RECT.x0 - 1, 0)).toBe(false)
  })
  it('끌려오는 빠르기는 어느 가축보다 빠르고, 따라오는 거리는 거는 거리보다 짧다', () => {
    for (const sp of LIVESTOCK) expect(ROPE.speed).toBeGreaterThan(SPECIES.find((s) => s.id === sp)!.run)
    expect(ROPE.follow).toBeLessThan(ROPE.reach)
    expect(ROPE.snap).toBeGreaterThan(ROPE.reach * 3)
    expect(PASTURE_COST).toBeGreaterThan(0)
  })
})

describe('은지 집 실내', () => {
  it('방 4개가 은지 world.js ROOMS 와 같다', () => {
    expect(MEADOW_ROOMS).toEqual(ROOMS.map((r) => ({ minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ })))
  })
  it('침실·주방·사격장은 실내, 마당·들판은 밖', () => {
    expect(isIndoor(...toWorld(3.5, 3.6))).toBe(true)
    expect(isIndoor(...toWorld(9, -9))).toBe(true)
    expect(isIndoor(...toWorld(20, 0))).toBe(true)
    expect(isIndoor(...toWorld(12, 12))).toBe(false)
    expect(isIndoor(...toWorld(14, 40))).toBe(false)
  })
})

describe('사는 곳 (HABITATS)', () => {
  const center = (r: { x0: number; x1: number; z0: number; z1: number }): [number, number] => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2]
  it('7종이 모두 한 번씩 계획에 있고, 처음엔 모두 숲에 산다 (가축도: 목장은 지어야 생긴다)', () => {
    expect(HERD_PLAN.map((p) => p.sp).sort()).toEqual(SPECIES.map((s) => s.id).sort())
    expect(HERD_PLAN.filter((p) => p.home === 'pasture')).toEqual([])
    expect(LIVESTOCK).toEqual(['cow', 'pig', 'chick'])
    expect(SPECIES.filter((s) => isLivestock(s.id)).map((s) => s.id)).toEqual(['cow', 'pig', 'chick'])
    expect(AGGRESSIVE).toEqual(['hog'])
    expect(homeOf('hog')).toBe('woods')
    expect(homeOf('deer')).toBe('wild')
    expect(HERD_SIZE).toBe(HERD_PLAN.reduce((n, p) => n + p.n, 0))
    // 같이 하기 메시지 한 번에 다 실린다
    expect(HERD_SIZE).toBeLessThanOrEqual(NET.maxAnimals)
  })
  it('목장은 마당 북쪽 빈터 안에 있고 (세계 x 150..170, z -42..-28), 문은 남쪽 울타리 가운데', () => {
    expect(PASTURE).toEqual({ x0: 150, x1: 170, z0: -42, z1: -28 })
    const zone = areaToWorld(EUNJI_ANIMAL_ZONE)
    expect(PASTURE.x0).toBeGreaterThan(zone.x0)
    expect(PASTURE.x1).toBeLessThan(zone.x1)
    expect(PASTURE.z0).toBeGreaterThan(zone.z0)
    expect(PASTURE.z1).toBeLessThan(zone.z1)
    expect(PASTURE_GATE.x0).toBeGreaterThan(PASTURE.x0)
    expect(PASTURE_GATE.x1).toBeLessThan(PASTURE.x1)
    expect(PASTURE_GATE.x1 - PASTURE_GATE.x0).toBeGreaterThan(2)
  })
  it('가축은 울타리 안에서만, 야생동물은 마당·광장·목장·광산 입구에 들어가지 않는다', () => {
    expect(canRoam('pasture', ...center(PASTURE))).toBe(true)
    expect(canRoam('pasture', PASTURE.x0 - 1, -35)).toBe(false)
    expect(canRoam('wild', ...center(PASTURE))).toBe(false)
    expect(canRoam('wild', ...center(areaToWorld(EUNJI_YARD)))).toBe(false)
    expect(canRoam('wild', ...center(areaToWorld(EUNJI_TOWN)))).toBe(false)
    expect(canRoam('wild', ...MINE_ENTRANCE.spot)).toBe(false)
    expect(canRoam('wild', ...MINE_ENTRANCE.out)).toBe(false)
    // 서쪽 숲, 북쪽 숲, 동쪽 끝, 남쪽 끝은 다 산다
    for (const [x, z] of [[118, -42], [160, -56], [189, -5], [150, 24]]) expect(canRoam('wild', x, z)).toBe(true)
    // 모래밭(가장자리)에는 안 나온다
    expect(canRoam('wild', MEADOW_RECT.x0 + 2, -40)).toBe(false)
  })
  it('깊은 숲은 초원 숲의 서북쪽 한 부분이다', () => {
    const w = HABITATS.woods.area
    const f = HABITATS.wild.area
    expect(w.x0).toBeGreaterThanOrEqual(f.x0)
    expect(w.x1).toBeLessThan(f.x1)
    expect(w.z0).toBeGreaterThanOrEqual(f.z0)
    expect(w.z1).toBeLessThan(f.z1)
    expect(canRoam('woods', 118, -42)).toBe(true)
    expect(canRoam('woods', 160, -56)).toBe(false)
  })
  it('쫓을 때: 야생동물은 마당·광장까지 오지만 집 안과 목장 안은 못 들어온다. 가축은 울타리를 못 넘는다', () => {
    expect(canChase('wild', ...center(areaToWorld(EUNJI_TOWN)))).toBe(true)
    expect(canChase('wild', ...toWorld(12, 12))).toBe(true)
    expect(canChase('wild', ...toWorld(3.5, 3.6))).toBe(false)
    expect(canChase('wild', ...center(PASTURE))).toBe(false)
    expect(canChase('pasture', PASTURE.x1 + 1, -35)).toBe(false)
    expect(canChase('wild', MEADOW_RECT.x0 - 1, 0)).toBe(false)
  })
})
