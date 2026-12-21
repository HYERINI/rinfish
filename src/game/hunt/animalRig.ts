import type { RawItemId } from '../data/meadowItems'
import { NET } from '../data/net'
import { herdAt, initialHerdDelay, nextHerdDelay, pushHerd, type HerdSample } from '../logic/animalInterp'
import { calmHerd, herdViews, newHerd, type AnimalView, type Herd } from '../logic/animalSim'
import { dropLoot, type Loot } from '../logic/loot'
import { useProgressStore } from '../stores/progressStore'

/**
 * 들판 동물과 전리품. 매 프레임 읽고 바뀌는 값이라 React 상태가 아닌 모듈 객체에 둔다 (net/remoteRig 와 같은 방식).
 * - 혼자: 내 화면이 무리(solo)를 돌린다 (scene/animals/HerdRunner). 저장하지 않는다 (은지 그대로)
 * - 같이: 서버가 보낸 목록(들판 근처 사람이 있으면 5Hz)을 쌓아 두고 다른 사람처럼 늦게 이어 그린다 (늦춤은 받는 간격에 맞춘다: nextHerdDelay)
 * 전리품은 잡은 사람 화면에만 있다 (혼자든 같이든)
 */

/** 오늘 우유를 짠 소 (동물 번호). 다시 열면 번호가 새로 매겨져 비지만, 하루 횟수는 저장된 기록(progress.milked)이 막는다 */
const milkedToday = { day: -1, ids: new Set<number>() }
export function wasMilked(id: number, day: number): boolean {
  return milkedToday.day === day && milkedToday.ids.has(id)
}
export function markMilked(id: number, day: number) {
  if (milkedToday.day !== day) {
    milkedToday.day = day
    milkedToday.ids.clear()
  }
  milkedToday.ids.add(id)
}

/** 장면에 그려 둔 동물 수 (scene/animals/Animals 가 매 프레임 적는다. 헤드리스 점검이 모델이 붙었는지 본다) */
export const herdDrawn = { count: 0 }

/** 지금 동물을 늦게 그리는 시간(초, 측정 창·점검용) */
export const roomHerdDelay = () => roomDelay.delay

/** 혼자 할 때 시뮬레이션 속 내 id */
export const ME = 'me'

let solo: Herd | null = null
let room: HerdSample[] = []
let roomDelay = initialHerdDelay()
let loot: Loot[] = []
let lootKey = 1

/** 혼자 할 때 무리 (처음 부를 때 만든다). 목장에 데려다 둔 가축(저장된 수)은 목장에서 시작한다 */
export function soloHerd(): Herd {
  solo ??= newHerd(Math.random, useProgressStore.getState().penned)
  return solo
}

export function setSoloHerd(h: Herd) {
  solo = h
}

/** 죽어 침대에서 깨어날 때: 나를 쫓던 동물을 진정시킨다 (같이 하기에선 실내 침대로 옮겨져 서버 동물이 포기한다) */
export function calmSolo() {
  if (solo) solo = calmHerd(solo, ME)
}

/** 서버가 보낸 동물 목록 (now: 받은 때, netNow 초) */
export function receiveAnimals(list: AnimalView[], now: number) {
  const last = room[room.length - 1]
  if (last) roomDelay = nextHerdDelay(roomDelay, now - last.at)
  room = pushHerd(room, { at: now, list }, NET.bufferSize)
}

/** 방을 나오거나 새로 들어가면 받은 동물을 지운다 */
export function forgetRoomAnimals() {
  room = []
  roomDelay = initialHerdDelay()
}

/** 그릴(그리고 때릴) 동물. online: 같이 하는 중 (받은 목록을 늦게 이어 그린다), now: netNow 초 */
export function animalViews(online: boolean, now: number): AnimalView[] {
  if (online) return herdAt(room, now - roomDelay.delay)
  return solo ? herdViews(solo) : []
}

/** 전리품을 떨어뜨린다 (now: netNow 초. 쓰러진 동물이 사라질 때 보인다) */
export function spawnLoot(items: readonly RawItemId[], x: number, z: number, now: number) {
  const drops = dropLoot(items, x, z, now, lootKey)
  lootKey += drops.length
  loot = [...loot, ...drops]
}

export function lootList(): readonly Loot[] {
  return loot
}

/** 줍기: 목록에서 빼고 돌려준다 (이미 없으면 null) */
export function takeLoot(key: number): Loot | null {
  const l = loot.find((x) => x.key === key) ?? null
  if (l) loot = loot.filter((x) => x !== l)
  return l
}

/**
 * 맞았을 때 할 일 (scene/animals/HerdRunner 가 붙인다: 체력을 깎고 죽음). 서버 hurt 와 혼자 시뮬레이션이 같이 쓴다.
 * from: PvP 로 맞았으면 쏜 사람 id (쓰러지면 died 로 알린다)
 */
let hurtHandler: (dmg: number, from?: string) => void = () => {}
export function setHurtHandler(f: (dmg: number, from?: string) => void) {
  hurtHandler = f
}
export function receiveHurt(dmg: number, from?: string) {
  hurtHandler(dmg, from)
}

/** 테스트용: 다 지운다 */
export function resetAnimalRig() {
  solo = null
  room = []
  loot = []
  lootKey = 1
  milkedToday.day = -1
  milkedToday.ids.clear()
  hurtHandler = () => {}
}
