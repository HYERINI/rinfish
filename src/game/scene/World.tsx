import { Suspense, useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { MeadowLighting } from '../../meadow/MeadowLighting'
import { MeadowInteractions } from '../../meadow/MeadowInteractions'
import { RangeRunner } from '../../meadow/RangeRunner'
import { MeadowSmithy } from '../../meadow/MeadowSmithy'
import { MeadowVendors } from '../../meadow/MeadowVendors'
import { MeadowWorld } from '../../meadow/MeadowWorld'
import { isUnderground } from '../data/mine'
import { NetBridge } from '../net/NetBridge'
import { Animals } from './animals/Animals'
import { HerdRunner } from './animals/HerdRunner'
import { LootItems } from './animals/LootItems'
import { MeleeController } from './melee/MeleeController'
import { Mine } from './mine/Mine'
import { MineController } from './mine/MineController'
import { GunController } from './guns/GunController'
import { GunEffects } from './guns/GunEffects'
import { FirstPersonView } from './guns/FirstPersonView'
import { Docks } from './boat/Docks'
import { DayCycle } from './day/DayCycle'
import { RenderProbe } from './debug/RenderProbe'
import { FishingSpots } from './facilities/FishingSpots'
import { preloadFacilityAssets } from './assets'
import { Aquarium } from './facilities/Aquarium'
import { Bench } from './facilities/Bench'
import { Clinic } from './facilities/Clinic'
import { GearShop } from './facilities/GearShop'
import { Market } from './facilities/Market'
import { Wardrobe } from './facilities/Wardrobe'
import { SellBox } from './facilities/SellBox'
import { FishingController } from './fishing/FishingController'
import { FishingEdgeWatcher } from './fishing/FishingEdgeWatcher'
import { FishingVisuals } from './fishing/FishingVisuals'
import { Island } from './Island'
import { IslandDecor } from './decor/IslandDecor'
import { IslandLanterns } from './decor/IslandLanterns'
import { Player, playerRig } from './Player'
import { RemotePlayers } from './RemotePlayers'
import { PlayTimeTicker } from './PlayTimeTicker'
import { RepairCutscene } from './zones/RepairCutscene'
import { ZoneGates } from './zones/ZoneGates'

/** 그리기 측정: 주소 끝에 ?probe 를 붙이면 (예: .../?probe) 화면 위에 숫자를 띄운다. 개발 모드에서는 ?probe 없이도 window.__render 는 적는다 */
const PROBE_PANEL = new URLSearchParams(window.location.search).has('probe')
const PROBE = import.meta.env.DEV || PROBE_PANEL

preloadFacilityAssets()

/**
 * 땅 위의 것들 (섬·초원·마을·동물). 광산 안(땅속)에 있는 동안은 통째로 숨긴다.
 * 땅속에서 옆을 보면 땅 위 물체들도 카메라 시야(절두체) 안에 들어온다: 화면 밖 가리기로는 안 걸러지고, 동굴 벽에 가려 한 픽셀도 안 보이는데 다 그렸다
 * (바다·풀밭·주민만으로 삼각형 48만 개). 숨기면 그리기 명령도, 그림자 그리기도 나가지 않는다. 충돌체는 그대로 남는다 (보이는 것만 끈다)
 */
function Surface({ children }: { children: ReactNode }) {
  const group = useRef<Group>(null)
  useFrame(() => {
    if (group.current) group.current.visible = !isUnderground(playerRig.position.y)
  })
  return <group ref={group}>{children}</group>
}

export function World() {
  return (
    <>
      {/* 빛·하늘색은 은지 것 한 벌 (meadow/MeadowLighting) */}
      <MeadowLighting />
      <Surface>
        <MeadowWorld />
        <MeadowVendors />
        <MeadowSmithy />
        <Docks />
        <Island />
        <IslandDecor />
        <IslandLanterns />
        <ZoneGates />
        <FishingSpots />
        <SellBox />
        <GearShop />
        <Market />
        <Clinic />
        <Bench />
        <Wardrobe />
        <Aquarium />
        <FishingVisuals />
        {/* 동물 모델을 받는 동안 다른 것은 먼저 그린다 */}
        <Suspense fallback={null}>
          <Animals />
        </Suspense>
        <LootItems />
      </Surface>
      <MeadowInteractions />
      <RangeRunner />
      <RepairCutscene />
      <Player />
      <FirstPersonView />
      <NetBridge />
      <RemotePlayers />
      <FishingEdgeWatcher />
      <FishingController />
      <PlayTimeTicker />
      <HerdRunner />
      <MeleeController />
      <Mine />
      <MineController />
      <GunController />
      <GunEffects />
      <DayCycle />
      {/* 개발 모드이거나 주소에 ?probe 가 붙었을 때: 드로우 콜 수를 window.__render 에 적는다 (tools/gun-fx-check.mjs 가 읽는다) */}
      {PROBE && <RenderProbe panel={PROBE_PANEL} />}
    </>
  )
}
