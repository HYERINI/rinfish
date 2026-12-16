import { useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { meadowObstacles } from '../../../meadow/meadowSingleton'
import { ANIMAL, PASTURE, ROPE, isLivestock, speciesOf } from '../../data/animals'
import { FARM, isLaidItem } from '../../data/farm'
import { isIndoor } from '../../data/meadow'
import { ITEMS } from '../../data/meadowItems'
import { isUnderground } from '../../data/mine'
import { ME, lootList, setHurtHandler, setSoloHerd, soloHerd, spawnLoot, wasMilked } from '../../hunt/animalRig'
import { canLeash, stepHerd, type Animal } from '../../logic/animalSim'
import { NO_LAY, milkLeft, stepLaying } from '../../logic/farmProduce'
import { isSameInteractable, type Interactable } from '../../logic/interaction'
import { netNow } from '../../net/remoteRig'
import { clampDelta, restStops } from '../../logic/time'
import { useDayStore } from '../../stores/dayStore'
import { useNetStore } from '../../stores/netStore'
import { useProgressStore } from '../../stores/progressStore'
import { useSessionStore } from '../../stores/sessionStore'
import { takeHit } from '../day/dayActions'
import { playerRig } from '../Player'

/** 내가 끌고 있는 가축의 "밧줄 풀기" 안내는 이만큼 다가가야 뜬다 (m). 뒤따라오는 거리(ROPE.follow)보다 짧아야 걷는 내내 뜨지 않는다 */
const UNLEASH_REACH = 1.7

/**
 * E 대상이 될 가축: 밧줄을 걸 수 있는 것(ROPE.reach 안), 내가 끌고 있는 것(UNLEASH_REACH 안), 오늘 아직 안 짠 목장의 소(FARM.milkReach 안) 중 가장 가까운 것.
 * milkDay: 오늘 우유를 더 짤 수 있으면 그 날짜, 아니면 null
 */
function nearestLivestock(animals: readonly Animal[], x: number, z: number, milkDay: number | null): Interactable | null {
  let best: Animal | null = null
  let bestD = Infinity
  let bestMilk = false
  for (const a of animals) {
    const mine = a.state === 'lead' && a.target === ME
    const milk = !mine && milkDay !== null && a.sp === 'cow' && a.home === 'pasture' && a.state !== 'dead' && a.state !== 'lead' && !wasMilked(a.id, milkDay)
    if (!mine && !milk && !canLeash(a)) continue
    const d = Math.hypot(a.x - x, a.z - z)
    if (d < (mine ? UNLEASH_REACH : milk ? FARM.milkReach : ROPE.reach) && d < bestD) {
      best = a
      bestD = d
      bestMilk = milk
    }
  }
  if (!best || !isLivestock(best.sp)) return null
  return bestMilk ? { kind: 'milk', id: best.id } : { kind: 'animal', id: best.id, sp: best.sp, led: best.state === 'lead' }
}

/** 목장 바닥에 쌓인 달걀·송로버섯 수 (울타리 안) */
function laidOnGround(): number {
  let n = 0
  for (const l of lootList()) if (isLaidItem(l.item) && l.x > PASTURE.x0 && l.x < PASTURE.x1 && l.z > PASTURE.z0 && l.z < PASTURE.z1) n++
  return n
}

/** 달걀·송로버섯을 내놓을 때까지 쌓인 시간 (이번 실행 동안만. 저장하지 않는다) */
let layTimers = NO_LAY

/**
 * 화면엔 아무것도 그리지 않는다. 혼자 할 때 초원 동물을 매 프레임 돌리고(같이 하면 서버가 돌린다), 들이받히면 체력을 깎는다.
 * 숲의 가축 가까이 가면 E 대상으로 잡는다 (밧줄 걸기·풀기). 끌고 온 가축이 목장에 들어오면 저장한다.
 * 목장의 병아리·돼지는 시간이 지나면 달걀·송로버섯을 바닥에 내놓고 (전리품처럼 E 로 줍는다), 목장의 소는 E 로 우유를 짠다.
 * 메뉴·꾸미기·로비나 잠·죽음으로 어두워지는 동안은 게임 시간처럼 멈춘다. 서버 hurt 도 같은 takeHit 로 받는다
 */
export function HerdRunner() {
  useEffect(() => {
    setHurtHandler(takeHit)
    return () => setHurtHandler(() => {})
  }, [])

  useFrame((_, delta) => {
    const session = useSessionStore.getState()
    if (useNetStore.getState().phase !== 'off') {
      // 같이 하기: 서버가 동물을 움직인다 (밧줄은 아직 혼자 할 때만)
      if (session.nearby?.kind === 'animal' || session.nearby?.kind === 'milk') session.clearNearby(session.nearby)
      return
    }
    if (restStops(session.mode, useDayStore.getState().seq?.kind)) return
    const { x, y, z } = playerRig.position
    const progress = useProgressStore.getState()
    // 광산 안에 있으면 동물에게는 내가 없다 (광산 아래층이 초원 바로 밑이라, 자리(x, z)만 보면 땅속의 나를 보고 달아나거나 들이받는다)
    const under = isUnderground(y)
    const r = stepHerd(soloHerd(), under ? [] : [{ id: ME, x, z, indoor: isIndoor(x, z), pasture: progress.pastureBuilt }], clampDelta(delta), Math.random, meadowObstacles())
    setSoloHerd(r.herd)
    for (const e of r.events) {
      if (e.type === 'attack' && e.target === ME) takeHit(e.dmg)
      else if (e.type === 'penned' && e.by === ME) {
        progress.penAnimal(e.sp)
        const penned = useProgressStore.getState().penned
        session.notify(`🏡 ${speciesOf(e.sp).name}가 목장에 살게 됐어요 · 목장 가축 ${penned.cow + penned.pig + penned.chick}마리 (${ITEMS.rope.name}은 가방에 그대로)`)
      } else if (e.type === 'loose' && e.by === ME) {
        session.notify(`🪢 ${speciesOf(e.sp).name}의 밧줄이 풀렸어요 (너무 멀어졌어요)`)
      }
    }
    // 목장의 병아리·돼지가 달걀·송로버섯을 내놓는다: 그 종의 목장 가축 한 마리 자리에 떨어진다
    const onGround = laidOnGround()
    const lay = stepLaying(layTimers, progress.penned, clampDelta(delta), onGround)
    layTimers = lay.timers
    for (const sp of lay.laid) {
      const layers = r.herd.animals.filter((a) => a.sp === sp && a.home === 'pasture' && a.state !== 'dead')
      const from = layers[Math.floor(Math.random() * layers.length)]
      if (!from) continue
      const item = FARM.lay[sp].item
      // 쓰러진 동물처럼 기다리지 않고 바로 보인다
      spawnLoot([item], from.x, from.z, netNow() - ANIMAL.corpse)
      if (onGround === 0) session.notify(`${ITEMS[item].icon} 목장에 ${ITEMS[item].name}이 생겼어요 · 가서 주워요`)
    }
    // E 대상: 가까운 가축 (내가 잡은 것만 바꾸거나 지운다. 문·전리품 같은 다른 대상이 있으면 그쪽이 먼저)
    const current = session.nearby
    if (current && current.kind !== 'animal' && current.kind !== 'milk') return
    const day = useDayStore.getState().day
    const milkDay = milkLeft(progress.milked, day, progress.penned.cow) > 0 ? day : null
    const found = session.mode === 'explore' && !under ? nearestLivestock(r.herd.animals, x, z, milkDay) : null
    if (found) {
      if (!isSameInteractable(current, found)) session.setNearby(found)
    } else if (current) {
      session.clearNearby(current)
    }
  })
  return null
}
