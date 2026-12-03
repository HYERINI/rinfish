import { useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { meadowObstacles } from '../../../meadow/meadowSingleton'
import { ROPE, isLivestock, speciesOf } from '../../data/animals'
import { isIndoor } from '../../data/meadow'
import { ITEMS } from '../../data/meadowItems'
import { isUnderground } from '../../data/mine'
import { ME, setHurtHandler, setSoloHerd, soloHerd } from '../../hunt/animalRig'
import { canLeash, stepHerd, type Animal } from '../../logic/animalSim'
import { isSameInteractable, type Interactable } from '../../logic/interaction'
import { clampDelta, restStops } from '../../logic/time'
import { useDayStore } from '../../stores/dayStore'
import { useNetStore } from '../../stores/netStore'
import { useProgressStore } from '../../stores/progressStore'
import { useSessionStore } from '../../stores/sessionStore'
import { takeHit } from '../day/dayActions'
import { playerRig } from '../Player'

/** 내가 끌고 있는 가축의 "밧줄 풀기" 안내는 이만큼 다가가야 뜬다 (m). 뒤따라오는 거리(ROPE.follow)보다 짧아야 걷는 내내 뜨지 않는다 */
const UNLEASH_REACH = 1.7

/** E 대상이 될 가축: 밧줄을 걸 수 있는 것(ROPE.reach 안) 또는 내가 끌고 있는 것(UNLEASH_REACH 안) 중 가장 가까운 것 */
function nearestLivestock(animals: readonly Animal[], x: number, z: number): Interactable | null {
  let best: Animal | null = null
  let bestD = Infinity
  for (const a of animals) {
    const mine = a.state === 'lead' && a.target === ME
    if (!mine && !canLeash(a)) continue
    const d = Math.hypot(a.x - x, a.z - z)
    if (d < (mine ? UNLEASH_REACH : ROPE.reach) && d < bestD) {
      best = a
      bestD = d
    }
  }
  return best && isLivestock(best.sp) ? { kind: 'animal', id: best.id, sp: best.sp, led: best.state === 'lead' } : null
}

/**
 * 화면엔 아무것도 그리지 않는다. 혼자 할 때 초원 동물을 매 프레임 돌리고(같이 하면 서버가 돌린다), 들이받히면 체력을 깎는다.
 * 숲의 가축 가까이 가면 E 대상으로 잡는다 (밧줄 걸기·풀기). 끌고 온 가축이 목장에 들어오면 저장한다.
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
      if (session.nearby?.kind === 'animal') session.clearNearby(session.nearby)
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
    // E 대상: 가까운 가축 (내가 잡은 것만 바꾸거나 지운다. 문·전리품 같은 다른 대상이 있으면 그쪽이 먼저)
    const current = session.nearby
    if (current && current.kind !== 'animal') return
    const found = session.mode === 'explore' && !under ? nearestLivestock(r.herd.animals, x, z) : null
    if (found) {
      if (!isSameInteractable(current, found)) session.setNearby(found)
    } else if (current) {
      session.clearNearby(current)
    }
  })
  return null
}
