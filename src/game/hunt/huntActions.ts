import { PASTURE_COST, isLivestock, speciesOf } from '../data/animals'
import { GUNS, type GunId } from '../data/guns'
import { ITEMS, rollDrops } from '../data/meadowItems'
import { MELEE, type MeleeId } from '../data/melee'
import { canLeash, hitAnimal, leashAnimal, leashedBy, unleashAnimal } from '../logic/animalSim'
import { milkLeft } from '../logic/farmProduce'
import { netNow } from '../net/remoteRig'
import { useDayStore } from '../stores/dayStore'
import { useNetStore } from '../stores/netStore'
import { useProgressStore } from '../stores/progressStore'
import { useSessionStore } from '../stores/sessionStore'
import { ME, markMilked, setSoloHerd, soloHerd, spawnLoot, takeLoot, wasMilked } from './animalRig'

/**
 * 내 휘두르기가 동물 id 에 맞았다. 같이 하면 서버에 알린다 (서버가 검사·체력·전리품). 혼자면 바로 때리고, 쓰러뜨리면 전리품을 떨어뜨린다
 */
export function strikeAnimal(id: number, kind: MeleeId) {
  const net = useNetStore.getState()
  if (net.phase !== 'off') {
    net.sendAnimalHit(id, MELEE[kind].dmg, kind)
    return
  }
  hitSolo(id, MELEE[kind].dmg)
}

/**
 * 내 총알 n 알(산탄총은 여러 알)이 동물 id 에 맞았다. 알마다 은지 피해(저격 3, 나머지 1).
 * 같이 하면 서버에 알리고 (서버가 검사·체력·전리품. shot: 한 발 번호), 혼자면 바로 때린다
 */
export function shootAnimal(id: number, gun: GunId, n: number, shot?: number) {
  const net = useNetStore.getState()
  if (net.phase !== 'off') {
    net.sendAnimalHit(id, GUNS[gun].dmg * n, gun, n, shot)
    return
  }
  hitSolo(id, GUNS[gun].dmg * n)
}

/** 혼자 할 때 때리기: 쓰러뜨리면 전리품 */
function hitSolo(id: number, dmg: number) {
  const r = hitAnimal(soloHerd(), id, dmg, ME)
  setSoloHerd(r.herd)
  if (r.result !== 'killed' || !r.animal) return
  // 목장에 살던 가축이면 목장 수에서 뺀다
  if (r.animal.home === 'pasture' && isLivestock(r.animal.sp)) useProgressStore.getState().losePenned(r.animal.sp)
  spawnLoot(rollDrops(r.animal.sp), r.animal.x, r.animal.z, netNow())
  useSessionStore.getState().notify(`${speciesOf(r.animal.sp).name} 사냥 성공! 재료를 떨어뜨렸어요 (E 로 줍기)`)
}

/** 목장 터에서 E: 코인을 내고 목장을 짓는다. 지었으면 true */
export function buildPasture(): boolean {
  const session = useSessionStore.getState()
  const progress = useProgressStore.getState()
  if (progress.pastureBuilt) return false
  if (!progress.buildPasture()) {
    session.notify(`🔨 목장을 지으려면 코인 ${PASTURE_COST} 이 필요해요 (지금 ${progress.coins})`)
    return false
  }
  session.clearNearby({ kind: 'pastureSite' })
  session.notify(`🔨 목장을 지었어요! 숲의 소·돼지·병아리를 ${ITEMS.rope.name}로 묶어 데려와요 (${ITEMS.rope.name}은 잡화점)`)
  return true
}

/**
 * 가축 앞에서 E: 밧줄을 건다 (가방의 밧줄 하나에 한 마리). 이미 내가 끌고 있으면 푼다.
 * 같이 하기에선 서버가 동물을 움직여서 아직 못 쓴다
 */
export function toggleLeash(id: number): boolean {
  const session = useSessionStore.getState()
  if (useNetStore.getState().phase !== 'off') {
    session.notify('🪢 같이 하는 중에는 아직 밧줄을 쓸 수 없어요 (혼자 하기에서 돼요)')
    return false
  }
  const herd = soloHerd()
  const a = herd.animals.find((x) => x.id === id)
  if (!a) return false
  if (a.state === 'lead' && a.target === ME) {
    setSoloHerd(unleashAnimal(herd, id, ME).herd)
    session.notify(`🪢 ${speciesOf(a.sp).name}의 밧줄을 풀었어요`)
    return true
  }
  if (!canLeash(a)) return false
  const ropes = useProgressStore.getState().items.rope
  if (ropes <= 0) {
    session.notify(`🪢 ${ITEMS.rope.name}이 있으면 목장으로 데려갈 수 있어요 · 광장 잡화점에서 팔아요`)
    return false
  }
  if (leashedBy(herd, ME).length >= ropes) {
    session.notify(`🪢 ${ITEMS.rope.name} ${ropes}개로는 ${ropes}마리까지만 끌 수 있어요`)
    return false
  }
  setSoloHerd(leashAnimal(herd, id, ME).herd)
  const built = useProgressStore.getState().pastureBuilt
  session.notify(built ? `🪢 ${speciesOf(a.sp).name}를 묶었어요 · 목장 안으로 데려가요` : `🪢 ${speciesOf(a.sp).name}를 묶었어요 · 목장을 먼저 지어야 살 곳이 생겨요 (마당 북쪽 목장 터)`)
  return true
}

/**
 * 목장의 소 앞에서 E: 양동이로 우유를 짠다. 소 한 마리에 게임 하루 한 번 (혼자 하기에서만 목장에 소가 있다)
 */
export function milkCow(id: number): boolean {
  const session = useSessionStore.getState()
  const progress = useProgressStore.getState()
  const day = useDayStore.getState().day
  const cow = soloHerd().animals.find((a) => a.id === id)
  if (!cow || cow.sp !== 'cow' || cow.home !== 'pasture' || cow.state === 'dead') return false
  if (progress.items.bucket <= 0) {
    session.notify(`🪣 ${ITEMS.bucket.name}가 있으면 우유를 짤 수 있어요 · 광장 잡화점에서 팔아요`)
    return false
  }
  if (wasMilked(id, day) || !progress.milkCow(day)) {
    session.notify('🥛 이 소는 오늘 벌써 짰어요 · 내일 아침에 다시 와요')
    return false
  }
  markMilked(id, day)
  const now = useProgressStore.getState()
  const left = milkLeft(now.milked, day, now.penned.cow)
  session.clearNearby({ kind: 'milk', id })
  session.notify(`${ITEMS.milk.icon} ${ITEMS.milk.name} 획득 (${now.items.milk}개)${left > 0 ? ` · 오늘 ${left}마리 더 짤 수 있어요` : ''}`)
  return true
}

/** E 로 전리품 줍기 → 가방 (은지 그대로 "🥩 소고기 획득 (3개)") */
export function pickLoot(key: number) {
  const l = takeLoot(key)
  if (!l) return
  const progress = useProgressStore.getState()
  progress.addItem(l.item)
  const { icon, name } = ITEMS[l.item]
  const session = useSessionStore.getState()
  session.clearNearby({ kind: 'loot', key, item: l.item })
  session.notify(`${icon} ${name} 획득 (${useProgressStore.getState().items[l.item]}개)`)
}
