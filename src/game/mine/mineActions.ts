import { ITEMS } from '../data/meadowItems'
import { LAVA_ARRIVE_Y, LAVA_LADDER, LOWER_ARRIVE_Y, MINE_ARRIVE_Y, MINE_ENTRANCE, MINE_EXIT, MINE_LADDER, MINE_SCONCES, MINE_WALLS, ORES, ORE_NODES, SCONCE_COST } from '../data/mine'
import { pickaxeOf } from '../data/pickaxe'
import { hitOre, wallStage, type WallStage } from '../logic/mining'
import { canMineOre, pickNameFor } from '../logic/smith'
import { useProgressStore } from '../stores/progressStore'
import { useSessionStore } from '../stores/sessionStore'
import { fadeThrough } from '../ui/screenFade'
import { mineRig } from './mineRig'

/** 입구의 빛나는 자리에서 E: 광산 안으로 */
export function enterMine() {
  const session = useSessionStore.getState()
  session.clearNearby({ kind: 'mineEntrance' })
  fadeThrough(() => {
    session.requestTeleport([MINE_EXIT.arrive[0], MINE_EXIT.arrive[1], MINE_ARRIVE_Y])
    session.notify('⛏️ 광산에 들어왔어요 · 8번 곡괭이를 들고 광맥을 클릭하거나 E 로 캐요')
  })
}

/** 광산 안의 빛나는 자리에서 E: 입구 앞으로 */
export function leaveMine() {
  const session = useSessionStore.getState()
  session.clearNearby({ kind: 'mineExit' })
  fadeThrough(() => session.requestTeleport(MINE_ENTRANCE.out))
}

/** 사다리 앞에서 E: 아래층으로 내려가거나(down) 깊은 굴로 올라온다. lava: 아래층과 용암 굴 사이 사다리 */
export function climbMineLadder(down: boolean, lava = false) {
  const session = useSessionStore.getState()
  if (lava) {
    session.clearNearby({ kind: down ? 'lavaLadderDown' : 'lavaLadderUp' })
    fadeThrough(() => {
      if (down) {
        session.requestTeleport([LAVA_LADDER.upArrive[0], LAVA_LADDER.upArrive[1], LAVA_ARRIVE_Y])
        session.notify(`🌋 용암 굴이에요 · 붉게 끓는 웅덩이를 밟으면 다쳐요. 돌아서 가면 ${ITEMS.ruby.name}가 있어요`)
      } else {
        session.requestTeleport([LAVA_LADDER.downArrive[0], LAVA_LADDER.downArrive[1], LOWER_ARRIVE_Y])
      }
    })
    return
  }
  session.clearNearby({ kind: down ? 'mineLadderDown' : 'mineLadderUp' })
  // 화면이 까매진 사이에 옮긴다
  fadeThrough(() => {
    if (down) {
      session.requestTeleport([MINE_LADDER.upArrive[0], MINE_LADDER.upArrive[1], LOWER_ARRIVE_Y])
      const lit = useProgressStore.getState().mineTorches.filter(Boolean).length
      session.notify(lit >= MINE_SCONCES.length ? '🪜 아래층이에요 · 금과 은이 많아요' : `🪜 아래층은 캄캄해요 · 빛나는 자리에서 E 로 횃불을 켜요 (${ITEMS.stone.name} ${SCONCE_COST}개)`)
    } else {
      session.requestTeleport([MINE_LADDER.downArrive[0], MINE_LADDER.downArrive[1], MINE_ARRIVE_Y])
    }
  })
}

/** 횃불 받침 앞에서 E: 돌을 내고 불을 켠다 (저장). 켰으면 true */
export function lightTorch(index: number): boolean {
  const session = useSessionStore.getState()
  const progress = useProgressStore.getState()
  if (progress.mineTorches[index] !== false) return false
  if (!progress.lightMineTorch(index)) {
    session.notify(`🔥 횃불을 켜려면 ${ITEMS.stone.name}이 ${SCONCE_COST}개 필요해요 (지금 ${progress.items.stone}개) · 위층에서 캐 와요`)
    return false
  }
  session.clearNearby({ kind: 'mineSconce', index })
  const left = useProgressStore.getState().mineTorches.filter((on) => !on).length
  session.notify(left > 0 ? `🔥 횃불을 켰어요 · 남은 받침 ${left}개` : '🔥 횃불을 모두 켰어요! 아래층이 환해졌어요')
  return true
}

/** 광맥 앞에서 E: 곡괭이를 들고(다른 걸 들고 있었으면 바꾼다) 그 광맥을 한 번 내려친다. 실제 휘두르기는 MineController 가 다음 프레임에 */
export function requestPick(index: number) {
  const session = useSessionStore.getState()
  if (session.tool !== 'pickaxe') session.equip('pickaxe')
  mineRig.want = index
}

/**
 * 곡괭이가 광맥에 꽂혔다 (now: performance.now() 초). 다 캤으면 광석을 가방에 넣고 알린다.
 * 캤으면 true (소리는 부르는 쪽이)
 */
export function strikeOre(index: number, now: number): boolean {
  const spot = ORE_NODES[index]
  const state = mineRig.nodes[index]
  if (!spot || !state || state.left <= 0) return false
  const tier = useProgressStore.getState().pickTier
  if (!canMineOre(tier, spot.ore)) {
    useSessionStore.getState().notify(`⛏️ ${ITEMS[spot.ore].name}은(는) 너무 단단해요 · ${pickNameFor(ORES[spot.ore].tier)}부터 캘 수 있어요 (마을 대장간)`)
    return false
  }
  const r = hitOre(state, spot.ore, now, pickaxeOf(tier).power)
  mineRig.nodes = mineRig.nodes.map((s, i) => (i === index ? r.state : s))
  if (r.mined) {
    const n = ORES[spot.ore].n
    const progress = useProgressStore.getState()
    progress.addItem(spot.ore, n)
    // 캔 수를 센다: 금 간 벽의 need 를 막 넘겼으면 금이 갔다고 알린다
    const before = progress.oreMined
    const after = progress.countOreMined()
    const cracked = MINE_WALLS.some((w, i) => before < w.need && after >= w.need && !progress.mineWalls[i])
    const { icon, name } = ITEMS[spot.ore]
    useSessionStore.getState().notify(cracked ? `${icon} ${name} +${n} · 쩌적! 동쪽 벽에 금이 갔어요. 곡괭이로 부숴 봐요` : `${icon} ${name} +${n} (가방 ${useProgressStore.getState().items[spot.ore]}개)`)
  }
  return true
}

/** 금 간 벽의 지금 상태 (멀쩡함·금이 감·무너짐) */
export function mineWallStage(index: number): WallStage {
  const w = MINE_WALLS[index]
  const p = useProgressStore.getState()
  return w ? wallStage(p.oreMined, w.need, p.mineWalls[index] === true) : 'solid'
}

/** 금 간 벽 앞에서 E: 곡괭이를 들고 그 벽을 한 번 내려친다 (requestPick 과 같다) */
export function requestPickWall(index: number) {
  const session = useSessionStore.getState()
  if (session.tool !== 'pickaxe') session.equip('pickaxe')
  mineRig.want = { wall: index }
}

/**
 * 곡괭이가 금 간 벽에 꽂혔다. 남은 수를 줄이고, 다 쳤으면 무너뜨려 통로를 연다 (저장).
 * 쳤으면 true (금이 안 갔거나 이미 무너졌으면 false)
 */
export function strikeWall(index: number): boolean {
  if (mineWallStage(index) !== 'cracked') return false
  const need = MINE_WALLS[index].tier
  const tier = useProgressStore.getState().pickTier
  if (tier < need) {
    useSessionStore.getState().notify(`⛏️ 벽이 너무 단단해요 · ${pickNameFor(need)}부터 부술 수 있어요 (마을 대장간)`)
    return false
  }
  // 필요한 등급이면 한 번에 1, 더 좋은 곡괭이는 그만큼 더 깎는다
  const left = (mineRig.walls[index] ?? 0) - (1 + tier - need)
  mineRig.walls[index] = left
  if (left > 0) return true
  useProgressStore.getState().openMineWall(index)
  useSessionStore.getState().notify('💥 벽이 무너졌어요! 깊은 굴이 열렸어요 · 귀한 광석이 많아요')
  return true
}
