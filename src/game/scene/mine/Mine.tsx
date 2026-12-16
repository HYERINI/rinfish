import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier'
import { useMemo, useRef } from 'react'
import { AdditiveBlending, CanvasTexture, Vector3, type BufferAttribute, type Group, type Material, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial, type Texture } from 'three'
import { CAVE_LIGHT, LAVA, LAVA_LADDER, LAVA_POOLS, LOWER_PILLARS, MINE, MINE_DEEP, MINE_ENTRANCE, MINE_EXIT, MINE_LADDER, MINE_LAVA, MINE_LOWER, MINE_PILLARS, MINE_SCONCES, MINE_WALLS, ORES, ORE_NODES, ORE_RADIUS, inLava, isLavaFloor, isLowerFloor, isUnderground, oreFloorY } from '../../data/mine'
import type { OreId } from '../../data/meadowItems'
import type { Interactable } from '../../logic/interaction'
import { mineRig } from '../../mine/mineRig'
import { useSessionStore } from '../../stores/sessionStore'
import { useProgressStore } from '../../stores/progressStore'
import { ASSET } from '../assets'
import { InteractionZone } from '../facilities/InteractionZone'
import { restBox } from '../modelBounds'
import { takeHit } from '../day/dayActions'
import { FOOT_Y, playerRig } from '../Player'
import { DeferModels, Deferred } from '../DeferModels'
import { Prop } from '../Prop'
import { useLoadingStore } from '../../stores/loadingStore'
import { gemCluster, gemMaterial, gemTime } from './oreGems'
import { EMBERS, lavaMaterial, lavaRim, lavaSurface, lavaTime } from './lavaMaterial'
import { CAVE_LAVA, CAVE_MAX_LIGHTS, caveLights, caveMaterial, setCaveLight, toCave } from './caveMaterial'

const ENTER: Interactable = { kind: 'mineEntrance' }
const EXIT: Interactable = { kind: 'mineExit' }
const LADDER_DOWN: Interactable = { kind: 'mineLadderDown' }
const LADDER_UP: Interactable = { kind: 'mineLadderUp' }
const LAVA_DOWN: Interactable = { kind: 'lavaLadderDown' }
const LAVA_UP: Interactable = { kind: 'lavaLadderUp' }

const W = MINE.x1 - MINE.x0
const D = MINE.z1 - MINE.z0
const CX = (MINE.x0 + MINE.x1) / 2
const CZ = (MINE.z0 + MINE.z1) / 2
const FLOOR = MINE.floorY
const TOP = FLOOR + MINE.height
const WALL = 1

/** 깊은 굴 (금 간 벽 너머): 가운데와 크기 */
const DW = MINE_DEEP.x1 - MINE_DEEP.x0
const DD = MINE_DEEP.z1 - MINE_DEEP.z0
const DCX = (MINE_DEEP.x0 + MINE_DEEP.x1) / 2
const DCZ = (MINE_DEEP.z0 + MINE_DEEP.z1) / 2

/** 아래층: 가운데와 크기, 바닥·천장 높이 */
const LW = MINE_LOWER.x1 - MINE_LOWER.x0
const LD = MINE_LOWER.z1 - MINE_LOWER.z0
const LCX = (MINE_LOWER.x0 + MINE_LOWER.x1) / 2
const LCZ = (MINE_LOWER.z0 + MINE_LOWER.z1) / 2
const LFLOOR = MINE_LOWER.floorY
const LTOP = LFLOOR + MINE_LOWER.height

/** 용암 굴: 가운데와 크기, 바닥·천장 높이 */
const VW = MINE_LAVA.x1 - MINE_LAVA.x0
const VD = MINE_LAVA.z1 - MINE_LAVA.z0
const VCX = (MINE_LAVA.x0 + MINE_LAVA.x1) / 2
const VCZ = (MINE_LAVA.z0 + MINE_LAVA.z1) / 2
const VFLOOR = MINE_LAVA.floorY
const VTOP = VFLOOR + MINE_LAVA.height

/** 동쪽 벽을 금 간 벽(통로) 자리만 비우고 나눈 조각 [가운데 z, 길이]. 통로 자리는 CrackedWall 이 막고 있다가 무너지면 비운다 */
const EAST_WALL: [number, number][] = (() => {
  const out: [number, number][] = []
  let from = MINE.z0 - WALL
  for (const w of [...MINE_WALLS].sort((a, b) => a.z - b.z)) {
    const to = w.z - w.width / 2
    if (to > from) out.push([(from + to) / 2, to - from])
    from = w.z + w.width / 2
  }
  const end = MINE.z1 + WALL
  if (end > from) out.push([(from + end) / 2, end - from])
  return out
})()

/** 빛나는 자리 색 */
const GLOW = '#ffe08a'
/** 등불 색 */
const LAMP = '#ffc66b'

let haloTexture: Texture | null = null
/** 둥글게 번지는 빛 (가운데가 밝고 가장자리로 사라진다). 한 번만 그려서 같이 쓴다 */
function halo(): Texture {
  if (haloTexture) return haloTexture
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 64)
  }
  haloTexture = new CanvasTexture(c)
  return haloTexture
}

let crackTexture: Texture | null = null
/** 벽에 간 금 (투명 바탕에 가운데서 뻗어 나가는 검은 선). 한 번만 그린다 */
function cracks(): Texture {
  if (crackTexture) return crackTexture
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  if (g) {
    g.lineCap = 'round'
    g.lineJoin = 'round'
    // 정해진 순서의 수 (볼 때마다 같은 금)
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const branch = (x: number, y: number, angle: number, len: number, width: number) => {
      g.strokeStyle = 'rgba(12,8,6,0.95)'
      g.lineWidth = width
      g.beginPath()
      g.moveTo(x, y)
      let px = x
      let py = y
      const steps = 5
      for (let i = 0; i < steps; i++) {
        const a = angle + (rnd() - 0.5) * 1.1
        px += (Math.cos(a) * len) / steps
        py += (Math.sin(a) * len) / steps
        g.lineTo(px, py)
        if (width > 2.5 && rnd() < 0.45) {
          g.stroke()
          branch(px, py, a + (rnd() < 0.5 ? 0.8 : -0.8), len * 0.45, width * 0.55)
          g.strokeStyle = 'rgba(12,8,6,0.95)'
          g.lineWidth = width
          g.beginPath()
          g.moveTo(px, py)
        }
      }
      g.stroke()
    }
    for (let i = 0; i < 7; i++) branch(128, 150, (i / 7) * Math.PI * 2 + 0.3, 95 + rnd() * 30, 6)
  }
  crackTexture = new CanvasTexture(c)
  return crackTexture
}

const caveCopies = new WeakMap<Material, Material>()
/** 재질마다 동굴 재질을 한 번만 만든다 (같은 모델을 여러 번 놓아도 재질은 하나) */
function caveOf(m: Material): Material {
  let c = caveCopies.get(m)
  if (!c) caveCopies.set(m, (c = toCave(m)))
  return c
}

/** 재질 이름 → 바꿀 색 (glow: 스스로 빛나는 세기. 밤에도 캄캄하지 않게, shine: 매끈한 결정) */
type Tint = Record<string, { color: string; glow?: number; shine?: boolean }>

/**
 * 광산 안 소품 glb: 높이에 맞춰 키우고, 가운데를 맞춰 바닥에 세운다 (Kenney Space·Nature 모델은 파일 안에서 원점이 비켜 있다).
 * 그림자는 끈다 — 해 그림자 지도에 광산 위 지상의 나무가 찍혀 있어서, 받으면 땅속에 나무 그림자가 진다.
 * tint 를 주면 그 이름의 재질을 복제해 색을 바꾼다 (같은 모델을 광석마다 다른 색으로).
 * cave 면 재질을 동굴 재질로 바꾼다 (아래층: 장면의 빛을 안 받고 횃불이 닿는 곳만 밝다)
 */
function MineModel(props: { url: string; height: number; position: [number, number, number]; rotationY?: number; tint?: Tint; cave?: boolean }) {
  return (
    <Deferred>
      <MineModelInner {...props} />
    </Deferred>
  )
}

function MineModelInner({ url, height, position, rotationY = 0, tint, cave = false }: { url: string; height: number; position: [number, number, number]; rotationY?: number; tint?: Tint; cave?: boolean }) {
  const { scene } = useGLTF(url)
  const { object, scale, offset } = useMemo(() => {
    const object = scene.clone(true)
    if (tint) {
      object.traverse((o) => {
        const mesh = o as Mesh
        if (!mesh.isMesh) return
        const paint = (m: Material): Material => {
          const t = tint[m.name]
          if (!t) return m
          const c = (m as MeshStandardMaterial).clone()
          c.color.set(t.color)
          c.emissive.set(t.color)
          c.emissiveIntensity = t.glow ?? 0
          // Kenney glTF 재질은 금속성 1 이라 환경 맵 없이는 검게 나온다
          c.metalness = 0
          c.roughness = t.shine ? 0.35 : 1
          return c
        }
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(paint) : paint(mesh.material)
      })
    }
    if (cave) {
      object.traverse((o) => {
        const mesh = o as Mesh
        if (!mesh.isMesh) return
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(caveOf) : caveOf(mesh.material)
      })
    }
    const box = restBox(object)
    const size = box.getSize(new Vector3())
    const center = box.getCenter(new Vector3())
    const scale = size.y > 0 ? height / size.y : 1
    return { object, scale, offset: [-center.x * scale, -box.min.y * scale, -center.z * scale] as [number, number, number] }
  }, [scene, height, tint, cave])
  return (
    <group position={position} rotation-y={rotationY}>
      <primitive object={object} scale={scale} position={offset} />
    </group>
  )
}

/** 광산 바위 색 (벽과 어울리는 갈색 도는 회색) */
const ROCK_TINT = { rock: { color: '#6b5d52', glow: 0.25 }, rockTrack: { color: '#5c5047', glow: 0.25 } }
const PILLAR_TINT: Tint = { stone: { color: '#5a4e44', glow: 0.3 }, _defaultMat: { color: '#5a4e44', glow: 0.3 } }
/** 광석마다 결정 색을 바꾼 재질표 (돌은 빛나지 않는 회색 알갱이) */
const ORE_TINT = Object.fromEntries(Object.entries(ORES).map(([id, def]) => [id, { ...ROCK_TINT, crystal: { color: def.color, glow: id === 'stone' ? 0.1 : 0.9, shine: id !== 'stone' } }])) as Record<string, Tint>
/** 광맥 바위 모델 (번호로 돌려 쓴다) */
const ORE_MODELS = [ASSET.oreRockA, ASSET.oreRockB, ASSET.oreRockSmall]
/** 모델마다 키(m): 큰 것은 사람 키만 하게 (폭은 약 2.8m), 납작한 것은 조금 낮게. 작으면 멀리서 광맥인지 알아보기 어렵다 */
const ORE_HEIGHT = [1.9, 1.9, 1.3]

/**
 * 광맥 바위에 박힌 결정 (광석마다 생김새가 다르다: 루비는 뾰족한 육각기둥, 은은 바늘 다발, 금·구리는 덩이, 철은 각진 덩어리. scene/mine/oreGems).
 * 바위 모델의 실제 표면에 붙이고 한 덩어리로 그린다. 돌 광맥에는 없다
 */
function OreGems(props: { url: string; height: number; ore: OreId; seed: number }) {
  return (
    <Deferred>
      <OreGemsInner {...props} />
    </Deferred>
  )
}

function OreGemsInner({ url, height, ore, seed }: { url: string; height: number; ore: OreId; seed: number }) {
  const { scene } = useGLTF(url)
  const geometry = useMemo(() => (ore === 'stone' ? null : gemCluster(scene, height, ore, seed)), [scene, height, ore, seed])
  if (!geometry || ore === 'stone') return null
  return <mesh geometry={geometry} material={gemMaterial(ore)} />
}

/** E 자리 표시: 바닥의 빛나는 고리와 그 위에 떠서 도는 조각, 번지는 빛. 빛(PointLight)은 쓰지 않는다 (빛 개수를 늘리지 않는다) */
function GlowSpot({ position }: { position: [number, number, number] }) {
  const gem = useRef<Mesh>(null)
  const ring = useRef<Mesh>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (gem.current) {
      gem.current.position.y = 1.15 + Math.sin(t * 2) * 0.12
      gem.current.rotation.y = t * 1.4
    }
    if (ring.current) ring.current.scale.setScalar(1 + Math.sin(t * 2) * 0.06)
  })
  return (
    <group position={position}>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.03}>
        <ringGeometry args={[0.55, 0.75, 32]} />
        <meshBasicMaterial color={GLOW} transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <mesh ref={gem} position-y={1.15}>
        <octahedronGeometry args={[0.2, 0]} />
        <meshBasicMaterial color={GLOW} />
      </mesh>
      <sprite position-y={1.15} scale={[1.6, 1.6, 1]}>
        <spriteMaterial map={halo()} color={GLOW} transparent opacity={0.7} blending={AdditiveBlending} depthWrite={false} />
      </sprite>
    </group>
  )
}

/** 지상 입구: 바위 더미에 나무 문틀과 어두운 굴, 그 앞에 빛나는 자리 (E "광산 들어가기") */
function Entrance() {
  const [mx, mz] = MINE_ENTRANCE.mound
  const [sx, sz] = MINE_ENTRANCE.spot
  return (
    <>
      <Prop url={ASSET.mineRockC} height={3.6} position={[mx, 0, mz - 0.6]} rotationY={0.4} />
      <Prop url={ASSET.mineRockB} height={2.7} position={[mx - 2.1, 0, mz + 0.5]} rotationY={1.2} />
      <Prop url={ASSET.mineRockB} height={2.7} position={[mx + 2.1, 0, mz + 0.5]} rotationY={-2} />
      <Prop url={ASSET.mineRockA} height={1.3} position={[mx - 2.9, 0, mz + 2.2]} rotationY={0.7} />
      <Prop url={ASSET.mineRockA} height={1.1} position={[mx + 3, 0, mz + 2]} rotationY={2.6} />
      {/* 문틀 (모델 앞면이 +z) 과 그 뒤 어두운 굴 */}
      <Prop url={ASSET.mineDoorway} height={2.5} position={[mx, 0, mz + 2.15]} />
      <mesh position={[mx, 1.15, mz + 1.55]}>
        <boxGeometry args={[2.1, 2.3, 0.6]} />
        <meshBasicMaterial color="#0b0908" />
      </mesh>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[2.7, 1.7, 1.5]} position={[mx, 1.7, mz + 0.3]} />
      </RigidBody>
      <GlowSpot position={[sx, 0, sz]} />
      <InteractionZone position={[sx, 0.8, sz]} halfSize={[1.3, 1.2, 1.3]} target={ENTER} />
    </>
  )
}

/**
 * 광맥 하나: 결정이 박힌 바위 (Kenney Space Kit rock_crystals, 결정 색만 광석 색으로). 다 캐면 결정 없는 낮은 바위로 바뀐다.
 * 맞으면 잠깐 흔들린다
 */
function OreNode({ index }: { index: number }) {
  const spot = ORE_NODES[index]
  const group = useRef<Group>(null)
  const full = useRef<Group>(null)
  const spent = useRef<Group>(null)
  useFrame(({ clock }) => {
    const state = mineRig.nodes[index]
    const g = group.current
    if (!state || !g) return
    const since = clock.elapsedTime - mineRig.hitAt[index]
    // 맞은 적이 없으면 since 가 무한대다: 그대로 sin 에 넣으면 NaN 이 되어 광맥이 사라진다
    const shaking = since >= 0 && since < 0.25
    g.position.x = spot.x + (shaking ? Math.sin(since * 70) * (1 - since / 0.25) * 0.06 : 0)
    if (full.current) full.current.visible = state.left > 0
    if (spent.current) spent.current.visible = state.left <= 0
  })
  return (
    <group ref={group} position={[spot.x, oreFloorY(spot), spot.z]}>
      <group ref={full}>
        <MineModel url={ORE_MODELS[index % ORE_MODELS.length]} height={ORE_HEIGHT[index % ORE_MODELS.length]} position={[0, 0, 0]} rotationY={index * 0.9} tint={ORE_TINT[spot.ore]} cave={spot.lower || spot.lava} />
        <group rotation-y={index * 0.9}>
          <OreGems url={ORE_MODELS[index % ORE_MODELS.length]} height={ORE_HEIGHT[index % ORE_MODELS.length]} ore={spot.ore} seed={index + 1} />
        </group>
      </group>
      <group ref={spent} visible={false}>
        <MineModel url={ASSET.oreSpent} height={0.8} position={[0, 0, 0]} rotationY={index * 0.9} tint={ROCK_TINT} cave={spot.lower || spot.lava} />
      </group>
    </group>
  )
}

/** 벽 재질 값 (첫 방 · 깊은 굴: 깊은 쪽이 더 어둡고 푸르다) */
const WALL_LOOK = { color: '#4b3f36', emissive: '#2e251f' }
const DEEP_LOOK = { color: '#3d3a46', emissive: '#252330' }

/**
 * 금 간 벽 (통로 자리를 막은 벽 조각). 광맥을 need 번 캐면 금이 가고 틈으로 빛이 샌다. 곡괭이로 hits 번 치면 무너져 사라지고 돌무더기만 남는다.
 * 맞으면 잠깐 흔들린다. 무너지면 충돌체도 없앤다 (지나갈 수 있다)
 */
function CrackedWall({ index }: { index: number }) {
  const w = MINE_WALLS[index]
  const opened = useProgressStore((s) => s.mineWalls[index] === true)
  const cracked = useProgressStore((s) => s.oreMined >= w.need)
  const plug = useRef<Group>(null)
  useFrame(({ clock }) => {
    const g = plug.current
    if (!g) return
    const since = clock.elapsedTime - mineRig.wallHitAt[index]
    const shaking = since >= 0 && since < 0.25
    g.position.z = w.z + (shaking ? Math.sin(since * 70) * (1 - since / 0.25) * 0.05 : 0)
  })
  if (opened) {
    return (
      <>
        <MineModel url={ASSET.stonePile} height={0.7} position={[w.x - 0.9, FLOOR, w.z - w.width / 2 + 0.5]} rotationY={0.6} />
        <MineModel url={ASSET.stonePile} height={0.55} position={[w.x + 0.8, FLOOR, w.z + w.width / 2 - 0.5]} rotationY={2.4} />
        <MineModel url={ASSET.mineRockA} height={0.6} position={[w.x - 1.1, FLOOR, w.z + w.width / 2 - 0.3]} rotationY={1.1} />
      </>
    )
  }
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[WALL / 2, MINE.height / 2, w.width / 2]} position={[w.x, FLOOR + MINE.height / 2, w.z]} />
      </RigidBody>
      <group ref={plug} position={[w.x, FLOOR, w.z]}>
        <mesh position-y={MINE.height / 2}>
          <boxGeometry args={[WALL, MINE.height, w.width]} />
          <meshStandardMaterial color={WALL_LOOK.color} roughness={1} emissive={WALL_LOOK.emissive} emissiveIntensity={0.6} />
        </mesh>
        {cracked && (
          <>
            {/* 첫 방 쪽(-x) 벽면에 금을 붙이고, 틈으로 새는 빛 */}
            <mesh position={[-WALL / 2 - 0.02, MINE.height / 2, 0]} rotation-y={-Math.PI / 2}>
              <planeGeometry args={[w.width, MINE.height]} />
              <meshBasicMaterial map={cracks()} transparent depthWrite={false} />
            </mesh>
            <sprite position={[-WALL / 2 - 0.15, 1.9, 0]} scale={[3.4, 3.4, 1]}>
              <spriteMaterial map={halo()} color="#ffb066" transparent opacity={0.4} blending={AdditiveBlending} depthWrite={false} />
            </sprite>
            <MineModel url={ASSET.mineRockA} height={0.45} position={[-WALL / 2 - 0.5, 0, -0.9]} rotationY={0.5} />
            <MineModel url={ASSET.mineRockA} height={0.35} position={[-WALL / 2 - 0.4, 0, 0.8]} rotationY={2} />
          </>
        )}
      </group>
    </>
  )
}

/** 깊은 굴의 등불 [x, z] */
const DEEP_LAMPS: [number, number][] = [
  [128, -27],
  [134, -22],
  [134, -32],
  [140, -27],
]

/** 깊은 굴 (금 간 벽을 무너뜨려야 그린다): 바닥·천장·벽, 등불, 소품, 광맥. 충돌체는 Interior 가 늘 둔다 */
function DeepRoom() {
  return (
    <>
      <mesh position={[DCX + WALL / 2, FLOOR - 0.25, DCZ]}>
        <boxGeometry args={[DW + WALL, 0.5, DD + WALL * 2]} />
        <meshStandardMaterial color="#4a4350" roughness={1} emissive="#2c2833" emissiveIntensity={0.55} />
      </mesh>
      <mesh position={[DCX + WALL / 2, TOP + 0.25, DCZ]}>
        <boxGeometry args={[DW + WALL, 0.5, DD + WALL * 2]} />
        <meshStandardMaterial color="#2f2c36" roughness={1} emissive="#1d1b24" emissiveIntensity={0.6} />
      </mesh>
      {(
        [
          [MINE_DEEP.x1 + WALL / 2, DCZ, WALL, DD + WALL * 2],
          [DCX, MINE_DEEP.z0 - WALL / 2, DW, WALL],
          [DCX, MINE_DEEP.z1 + WALL / 2, DW, WALL],
        ] as [number, number, number, number][]
      ).map(([x, z, w, d]) => (
        <mesh key={`${x},${z}`} position={[x, FLOOR + MINE.height / 2, z]}>
          <boxGeometry args={[w, MINE.height, d]} />
          <meshStandardMaterial color={DEEP_LOOK.color} roughness={1} emissive={DEEP_LOOK.emissive} emissiveIntensity={0.6} />
        </mesh>
      ))}
      {DEEP_LAMPS.map(([x, z]) => (
        <group key={`${x},${z}`} position={[x, TOP - 0.75, z]}>
          <mesh>
            <sphereGeometry args={[0.13, 10, 8]} />
            <meshBasicMaterial color={LAMP} />
          </mesh>
          <sprite scale={[2.6, 2.6, 1]}>
            <spriteMaterial map={halo()} color={LAMP} transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} />
          </sprite>
        </group>
      ))}
      <MineModel url={ASSET.mineFrame} height={MINE.height - 0.1} position={[131, FLOOR, -27]} />
      <MineModel url={ASSET.mineFrame} height={MINE.height - 0.1} position={[138, FLOOR, -27]} />
      <MineModel url={ASSET.stonePile} height={0.5} position={[132, FLOOR, -24]} rotationY={0.8} />
      <MineModel url={ASSET.stonePile} height={0.45} position={[139, FLOOR, -34]} rotationY={2} />
      <MineModel url={ASSET.crateLong} height={0.8} position={[126.4, FLOOR, -21]} rotationY={1.5} />
      <MineModel url={ASSET.barrel} height={1} position={[141.8, FLOOR, -19.2]} />
      {ORE_NODES.map((n, i) => (n.deep ? <OreNode key={i} index={i} /> : null))}
      {/* 아래층으로 내려가는 구멍과 사다리 (동쪽 벽 앞) */}
      <mesh rotation-x={-Math.PI / 2} position={[MINE_DEEP.x1 - 0.85, FLOOR + 0.02, MINE_LADDER.down[1]]}>
        <planeGeometry args={[1.5, 1.7]} />
        <meshBasicMaterial color="#070605" />
      </mesh>
      <Ladder position={[MINE_DEEP.x1 - 0.25, FLOOR - 0.6, MINE_LADDER.down[1]]} height={2} material={LADDER_WOOD} />
      <GlowSpot position={[MINE_LADDER.down[0], FLOOR, MINE_LADDER.down[1]]} />
    </>
  )
}

/** 아래층 네 벽 [가운데 x, 가운데 z, x 길이, z 길이] */
const LOWER_WALLS: [number, number, number, number][] = [
  [MINE_LOWER.x0 - WALL / 2, LCZ, WALL, LD + WALL * 2],
  [MINE_LOWER.x1 + WALL / 2, LCZ, WALL, LD + WALL * 2],
  [LCX, MINE_LOWER.z0 - WALL / 2, LW, WALL],
  [LCX, MINE_LOWER.z1 + WALL / 2, LW, WALL],
]

/** 사다리 나무 재질 (위층: 보통 재질) */
const LADDER_WOOD = <meshStandardMaterial color="#8a5a33" roughness={1} emissive="#3a2616" emissiveIntensity={0.5} />
/** 사다리 가로대 간격 (m) */
const RUNG = 0.4

/** 벽에 기댄 나무 사다리 (원점이 발치, 벽은 +x 쪽). material: 나무 재질 (JSX 나 재질 객체) */
function Ladder({ position, height, material, flip = false }: { position: [number, number, number]; height: number; material: React.ReactNode | Material; flip?: boolean }) {
  const mat = (material as Material).isMaterial ? <primitive object={material as Material} attach="material" /> : (material as React.ReactNode)
  const rungs = Math.floor(height / RUNG)
  return (
    <group position={position} rotation-y={flip ? Math.PI : 0}>
      {[-0.32, 0.32].map((z) => (
        <mesh key={z} position={[0, height / 2, z]}>
          <boxGeometry args={[0.08, height, 0.08]} />
          {mat}
        </mesh>
      ))}
      {Array.from({ length: rungs }, (_, i) => (
        <mesh key={i} position={[0, (i + 0.5) * RUNG, 0]}>
          <boxGeometry args={[0.06, 0.06, 0.64]} />
          {mat}
        </mesh>
      ))}
    </group>
  )
}

/** 아래층 재질 (동굴 재질: 횃불이 닿는 곳만 밝다). 한 번만 만든다 */
let lowerLook: { floor: MeshBasicMaterial; wall: MeshBasicMaterial; ceiling: MeshBasicMaterial; wood: MeshBasicMaterial; iron: MeshBasicMaterial } | null = null
function lowerMaterials() {
  lowerLook ??= {
    floor: caveMaterial('#9a8a7c'),
    wall: caveMaterial('#857f92'),
    ceiling: caveMaterial('#6a6572'),
    wood: caveMaterial('#a8703f'),
    iron: caveMaterial('#6f7178'),
  }
  return lowerLook
}

/** 횃불 불빛 색 */
const FLAME = '#ffb347'
/** 횃불 받침 키 (m) */
const SCONCE_HEIGHT = 1.5

/**
 * 횃불 받침 하나: 나무 기둥 위 쇠 그릇. 불을 안 켰으면 발치에 빛나는 자리(E), 켰으면 일렁이는 불꽃과 번지는 빛.
 * 실제로 주변을 밝히는 것은 동굴 재질의 빛 셈이다 (LowerRoom 이 켜진 받침을 빛 목록에 넣는다)
 */
function Sconce({ index }: { index: number }) {
  const [x, z] = MINE_SCONCES[index]
  const lit = useProgressStore((s) => s.mineTorches[index] === true)
  const flame = useRef<Mesh>(null)
  const look = lowerMaterials()
  useFrame(({ clock }) => {
    if (flame.current) flame.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 11 + index * 2) * 0.12)
  })
  return (
    <group position={[x, LFLOOR, z]}>
      <mesh position-y={SCONCE_HEIGHT / 2} material={look.wood}>
        <cylinderGeometry args={[0.06, 0.09, SCONCE_HEIGHT, 8]} />
      </mesh>
      <mesh position-y={SCONCE_HEIGHT + 0.06} material={look.iron}>
        <cylinderGeometry args={[0.2, 0.11, 0.16, 10]} />
      </mesh>
      {lit ? (
        <>
          <mesh ref={flame} position-y={SCONCE_HEIGHT + 0.36}>
            <coneGeometry args={[0.15, 0.46, 8]} />
            <meshBasicMaterial color={FLAME} />
          </mesh>
          <sprite position-y={SCONCE_HEIGHT + 0.36} scale={[2.6, 2.6, 1]}>
            <spriteMaterial map={halo()} color={FLAME} transparent opacity={0.6} blending={AdditiveBlending} depthWrite={false} />
          </sprite>
        </>
      ) : (
        <GlowSpot position={[0, 0, 0.9]} />
      )}
    </group>
  )
}

/** 사다리 옆 등불 자리 (아래층에 내려오면 여기만 밝다) */
const LADDER_LAMP: [number, number, number] = [MINE_LADDER.up[0] - 0.9, LFLOOR + 2.7, MINE_LADDER.up[1] + 1.3]

/**
 * 아래층 (내가 아래층에 있을 때만 그린다): 바닥·천장·벽·기둥, 사다리와 등불, 횃불 받침, 광맥. 충돌체는 Interior 가 늘 둔다.
 * 모든 재질이 동굴 재질이라 장면의 빛을 안 받고, 여기서 매 프레임 채우는 빛 목록(내 불빛·사다리 등불·켠 횃불)만 받는다
 */
function LowerRoom() {
  const look = lowerMaterials()
  useFrame(({ clock }) => {
    const { x, y, z } = playerRig.position
    if (!isLowerFloor(y)) return
    let n = 0
    setCaveLight(n++, x, y + 0.5, z, CAVE_LIGHT.self)
    setCaveLight(n++, LADDER_LAMP[0], LADDER_LAMP[1], LADDER_LAMP[2], CAVE_LIGHT.ladder)
    const torches = useProgressStore.getState().mineTorches
    for (let i = 0; i < MINE_SCONCES.length && n < CAVE_MAX_LIGHTS; i++) {
      if (!torches[i]) continue
      // 불꽃이 일렁이는 만큼 빛이 닿는 거리도 조금 흔들린다
      const flicker = 1 + Math.sin(clock.elapsedTime * 11 + i * 2) * 0.03
      setCaveLight(n++, MINE_SCONCES[i][0], LFLOOR + SCONCE_HEIGHT + 0.5, MINE_SCONCES[i][1], CAVE_LIGHT.torch * flicker)
    }
    caveLights.count.value = n
  })
  return (
    <>
      <mesh position={[LCX, LFLOOR - 0.25, LCZ]} material={look.floor}>
        <boxGeometry args={[LW + WALL * 2, 0.5, LD + WALL * 2]} />
      </mesh>
      <mesh position={[LCX, LTOP + 0.25, LCZ]} material={look.ceiling}>
        <boxGeometry args={[LW + WALL * 2, 0.5, LD + WALL * 2]} />
      </mesh>
      {LOWER_WALLS.map(([x, z, w, d]) => (
        <mesh key={`${x},${z}`} position={[x, LFLOOR + MINE_LOWER.height / 2, z]} material={look.wall}>
          <boxGeometry args={[w, MINE_LOWER.height, d]} />
        </mesh>
      ))}
      {LOWER_PILLARS.map(([x, z, r]) => (
        <group key={`${x},${z}`}>
          <MineModel url={ASSET.cavePillar} height={MINE_LOWER.height + 0.1} position={[x, LFLOOR, z]} rotationY={x} tint={PILLAR_TINT} cave />
          <MineModel url={ASSET.mineRockA} height={0.9} position={[x + r * 0.9, LFLOOR, z + r * 0.5]} rotationY={x} cave />
        </group>
      ))}
      {/* 올라가는 사다리 (서쪽 벽) 와 그 옆 등불 */}
      <Ladder position={[MINE_LOWER.x0 + 0.25, LFLOOR, MINE_LADDER.up[1]]} height={MINE_LOWER.height} material={look.wood} flip />
      <group position={LADDER_LAMP}>
        <mesh>
          <sphereGeometry args={[0.13, 10, 8]} />
          <meshBasicMaterial color={LAMP} />
        </mesh>
        <sprite scale={[2.6, 2.6, 1]}>
          <spriteMaterial map={halo()} color={LAMP} transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} />
        </sprite>
      </group>
      <GlowSpot position={[MINE_LADDER.up[0], LFLOOR, MINE_LADDER.up[1]]} />
      {MINE_SCONCES.map((_, i) => (
        <Sconce key={i} index={i} />
      ))}
      <MineModel url={ASSET.stonePile} height={0.5} position={[158, LFLOOR, -30]} rotationY={0.8} cave />
      <MineModel url={ASSET.stonePile} height={0.45} position={[171, LFLOOR, -21]} rotationY={2} cave />
      <MineModel url={ASSET.crateLong} height={0.8} position={[153, LFLOOR, -17.4]} rotationY={0.2} cave />
      <MineModel url={ASSET.barrel} height={1} position={[175, LFLOOR, -39]} cave />
      {ORE_NODES.map((n, i) => (n.lower ? <OreNode key={i} index={i} /> : null))}
      {/* 용암 굴로 내려가는 구멍 (아래에서 붉은 빛이 올라온다) 과 사다리 (동쪽 벽 앞) */}
      <mesh rotation-x={-Math.PI / 2} position={[MINE_LOWER.x1 - 0.85, LFLOOR + 0.02, LAVA_LADDER.down[1]]}>
        <planeGeometry args={[1.5, 1.7]} />
        <meshBasicMaterial color="#3a0d05" />
      </mesh>
      <sprite position={[MINE_LOWER.x1 - 0.85, LFLOOR + 0.3, LAVA_LADDER.down[1]]} scale={[3, 3, 1]}>
        <spriteMaterial map={halo()} color={LAVA_GLOW} transparent opacity={0.5} blending={AdditiveBlending} depthWrite={false} />
      </sprite>
      <Ladder position={[MINE_LOWER.x1 - 0.25, LFLOOR - 0.6, LAVA_LADDER.down[1]]} height={2} material={look.wood} />
      <GlowSpot position={[LAVA_LADDER.down[0], LFLOOR, LAVA_LADDER.down[1]]} />
    </>
  )
}

/** 용암 빛깔 */
const LAVA_GLOW = '#ff5a1f'
const LAVA_HOT = '#ffb02e'

/** 용암 굴 네 벽 [가운데 x, 가운데 z, x 길이, z 길이] */
const LAVA_WALLS: [number, number, number, number][] = [
  [MINE_LAVA.x0 - WALL / 2, VCZ, WALL, VD + WALL * 2],
  [MINE_LAVA.x1 + WALL / 2, VCZ, WALL, VD + WALL * 2],
  [VCX, MINE_LAVA.z0 - WALL / 2, VW, WALL],
  [VCX, MINE_LAVA.z1 + WALL / 2, VW, WALL],
]

/** 용암 굴 재질 (동굴 재질: 검붉은 현무암). 한 번만 만든다 */
let lavaLook: { floor: MeshBasicMaterial; wall: MeshBasicMaterial; ceiling: MeshBasicMaterial; wood: MeshBasicMaterial; rim: MeshBasicMaterial } | null = null
function lavaMaterials() {
  lavaLook ??= {
    floor: caveMaterial('#7d6a66'),
    wall: caveMaterial('#8a6b6b'),
    ceiling: caveMaterial('#5f4d4f'),
    wood: caveMaterial('#a8703f'),
    rim: caveMaterial('#3d3234'),
  }
  return lavaLook
}

/** 용암 굴 사다리 옆 등불 자리 */
const LAVA_LAMP: [number, number, number] = [LAVA_LADDER.up[0] - 0.9, VFLOOR + 2.7, LAVA_LADDER.up[1] + 1.3]

/**
 * 용암 웅덩이 하나: 울퉁불퉁한 바위 턱 안에 끓는 용암 (셰이더가 흐르는 무늬를 그린다: lavaMaterial) 과 번지는 빛.
 * 밟으면 데는 것은 LavaRoom 이 본다
 */
function LavaPool({ index }: { index: number }) {
  const [x, z, r] = LAVA_POOLS[index]
  const look = lavaMaterials()
  const surface = useMemo(() => lavaSurface(r, index), [r, index])
  const rim = useMemo(() => lavaRim(r, index), [r, index])
  return (
    <group position={[x, VFLOOR, z]}>
      <mesh geometry={rim} material={look.rim} />
      <mesh geometry={surface} material={lavaMaterial()} position-y={0.03} />
      <sprite position-y={0.6} scale={[r * 3.4, r * 3.4, 1]}>
        <spriteMaterial map={halo()} color={LAVA_GLOW} transparent opacity={0.3} blending={AdditiveBlending} depthWrite={false} />
      </sprite>
    </group>
  )
}

/** 불티 하나가 떠오르는 높이(m)와 걸리는 시간(초) */
const EMBER_RISE = 2.6
const EMBER_LIFE = 3.2

/**
 * 웅덩이에서 떠오르는 불티 (점 하나짜리 묶음 = 드로우 콜 1번). 불티마다 웅덩이 하나에 매여, 그 안 아무 데서나 떠올라 흔들리며 오르다 사라지고 다시 시작한다.
 * 자리는 시계로만 정해진다 (난수를 매 프레임 뽑지 않는다)
 */
const EMBER_SEEDS = (() => {
  let s = 4242
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  return Array.from({ length: EMBERS }, (_, i) => ({ pool: i % LAVA_POOLS.length, angle: rnd() * Math.PI * 2, dist: Math.sqrt(rnd()) * 0.85, phase: rnd() * EMBER_LIFE, sway: rnd() * 6 }))
})()
const EMBER_AT = new Float32Array(EMBERS * 3)

function Embers() {
  const attr = useRef<BufferAttribute>(null)
  useFrame(({ clock }) => {
    const position = attr.current
    if (!position || !isLavaFloor(playerRig.position.y)) return
    const t = clock.elapsedTime
    EMBER_SEEDS.forEach((e, i) => {
      const [px, pz, r] = LAVA_POOLS[e.pool]
      const k = ((t + e.phase) % EMBER_LIFE) / EMBER_LIFE
      position.setXYZ(i, px + Math.cos(e.angle) * e.dist * r + Math.sin(t * 1.7 + e.sway) * 0.15 * k, VFLOOR + 0.1 + k * k * EMBER_RISE, pz + Math.sin(e.angle) * e.dist * r + Math.cos(t * 1.3 + e.sway) * 0.15 * k)
    })
    position.needsUpdate = true
  })
  return (
    <points frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute ref={attr} attach="attributes-position" args={[EMBER_AT, 3]} />
      </bufferGeometry>
      <pointsMaterial color={LAVA_HOT} size={0.07} sizeAttenuation transparent opacity={0.9} blending={AdditiveBlending} depthWrite={false} />
    </points>
  )
}

/**
 * 용암 굴 (내가 용암 굴에 있을 때만 그린다): 바닥·천장·벽, 용암 웅덩이, 사다리와 등불, 광맥. 충돌체는 Interior 가 늘 둔다.
 * 횃불 없이도 용암 빛으로 웅덩이 둘레가 붉게 밝다 (동굴 재질의 빛 목록: 내 불빛 + 사다리 등불 + 웅덩이 여섯).
 * 웅덩이를 밟고 있으면 LAVA.every 초마다 덴다
 */
function LavaRoom() {
  const look = lavaMaterials()
  const burn = useRef(0)
  const warned = useRef(false)
  useFrame(({ clock }, delta) => {
    const { x, y, z } = playerRig.position
    if (!isLavaFloor(y)) {
      burn.current = 0
      return
    }
    lavaTime.value = clock.elapsedTime
    let n = 0
    setCaveLight(n++, x, y + 0.5, z, CAVE_LIGHT.self)
    setCaveLight(n++, LAVA_LAMP[0], LAVA_LAMP[1], LAVA_LAMP[2], CAVE_LIGHT.ladder)
    for (let i = 0; i < LAVA_POOLS.length && n < CAVE_MAX_LIGHTS; i++) {
      const [px, pz, r] = LAVA_POOLS[i]
      const pulse = 1 + Math.sin(clock.elapsedTime * 1.3 + i * 1.7) * 0.06
      setCaveLight(n++, px, VFLOOR + 0.9, pz, (r * LAVA.reach + 4) * pulse, CAVE_LAVA)
    }
    caveLights.count.value = n
    // 용암을 밟고 있나 (탐험 중일 때만: 창을 열었거나 쓰러지는 중엔 세지 않는다)
    const session = useSessionStore.getState()
    if (session.mode !== 'explore' || !inLava(x, z, y + FOOT_Y)) {
      burn.current = 0
      return
    }
    // 밟자마자 한 번, 그 뒤로는 간격마다
    burn.current -= delta
    if (burn.current > 0) return
    burn.current = LAVA.every
    takeHit(LAVA.dmg)
    if (!warned.current) {
      warned.current = true
      session.notify('🔥 앗 뜨거워! 용암이에요 · 웅덩이에서 나와요')
    }
  })
  return (
    <>
      <mesh position={[VCX, VFLOOR - 0.25, VCZ]} material={look.floor}>
        <boxGeometry args={[VW + WALL * 2, 0.5, VD + WALL * 2]} />
      </mesh>
      <mesh position={[VCX, VTOP + 0.25, VCZ]} material={look.ceiling}>
        <boxGeometry args={[VW + WALL * 2, 0.5, VD + WALL * 2]} />
      </mesh>
      {LAVA_WALLS.map(([x, z, w, d]) => (
        <mesh key={`${x},${z}`} position={[x, VFLOOR + MINE_LAVA.height / 2, z]} material={look.wall}>
          <boxGeometry args={[w, MINE_LAVA.height, d]} />
        </mesh>
      ))}
      {LAVA_POOLS.map((_, i) => (
        <LavaPool key={i} index={i} />
      ))}
      <Embers />
      {/* 올라가는 사다리 (서쪽 벽) 와 그 옆 등불 */}
      <Ladder position={[MINE_LAVA.x0 + 0.25, VFLOOR, LAVA_LADDER.up[1]]} height={MINE_LAVA.height} material={look.wood} flip />
      <group position={LAVA_LAMP}>
        <mesh>
          <sphereGeometry args={[0.13, 10, 8]} />
          <meshBasicMaterial color={LAMP} />
        </mesh>
        <sprite scale={[2.6, 2.6, 1]}>
          <spriteMaterial map={halo()} color={LAMP} transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} />
        </sprite>
      </group>
      <GlowSpot position={[LAVA_LADDER.up[0], VFLOOR, LAVA_LADDER.up[1]]} />
      <MineModel url={ASSET.mineRockA} height={1.1} position={[186, VFLOOR, -19]} rotationY={0.6} cave />
      <MineModel url={ASSET.mineRockA} height={0.9} position={[199.5, VFLOOR, -24.5]} rotationY={2.1} cave />
      <MineModel url={ASSET.mineRockA} height={1.2} position={[194, VFLOOR, -36.5]} rotationY={1.2} cave />
      <MineModel url={ASSET.stonePile} height={0.5} position={[203, VFLOOR, -29]} rotationY={0.8} cave />
      <MineModel url={ASSET.stonePile} height={0.45} position={[185, VFLOOR, -38]} rotationY={2} cave />
      {ORE_NODES.map((n, i) => (n.lava ? <OreNode key={i} index={i} /> : null))}
    </>
  )
}

/** 아직 불을 안 켠 횃불 받침의 E 감지 상자 (켜면 없앤다) */
function SconceZones() {
  const torches = useProgressStore((s) => s.mineTorches)
  return (
    <>
      {MINE_SCONCES.map(([x, z], index) =>
        torches[index] ? null : <InteractionZone key={index} position={[x, LFLOOR + 0.8, z + 0.9]} halfSize={[1.2, 1.2, 1.2]} target={{ kind: 'mineSconce', index }} />,
      )}
    </>
  )
}

/** 버팀목 줄 (x 자리). 가운데 통로를 따라 세운다 */
const FRAMES: [number, number][] = [
  [102, -24],
  [102, -32],
  [112, -22],
  [113, -34],
  [120, -27],
]
/** 등불 [x, z] (버팀목과 벽에). 스스로 빛나는 구슬과 번지는 빛뿐이다 */
const LAMPS: [number, number][] = [
  [102, -24],
  [102, -32],
  [112, -22],
  [113, -34],
  [120, -27],
  [98.5, -18.5],
  [121, -38],
]

/** 광산 안: 흙바닥·바위벽·천장(충돌 포함), 버팀목, 등불, 소품, 광맥, 나가는 자리 */
function Interior() {
  const [ex, ez] = MINE_EXIT.spot
  const deepOpen = useProgressStore((s) => s.mineWalls[0] === true)
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[W / 2 + WALL, 0.5, D / 2 + WALL]} position={[CX, FLOOR - 0.5, CZ]} />
        <CuboidCollider args={[W / 2 + WALL, 0.5, D / 2 + WALL]} position={[CX, TOP + 0.5, CZ]} />
        <CuboidCollider args={[WALL / 2, MINE.height / 2, D / 2 + WALL]} position={[MINE.x0 - WALL / 2, FLOOR + MINE.height / 2, CZ]} />
        {EAST_WALL.map(([z, len]) => (
          <CuboidCollider key={z} args={[WALL / 2, MINE.height / 2, len / 2]} position={[MINE.x1 + WALL / 2, FLOOR + MINE.height / 2, z]} />
        ))}
        {/* 깊은 굴: 바닥·천장·세 벽 (첫 방 쪽은 동쪽 벽을 같이 쓴다) */}
        <CuboidCollider args={[(DW + WALL) / 2, 0.5, DD / 2 + WALL]} position={[DCX + WALL / 2, FLOOR - 0.5, DCZ]} />
        <CuboidCollider args={[(DW + WALL) / 2, 0.5, DD / 2 + WALL]} position={[DCX + WALL / 2, TOP + 0.5, DCZ]} />
        <CuboidCollider args={[WALL / 2, MINE.height / 2, DD / 2 + WALL]} position={[MINE_DEEP.x1 + WALL / 2, FLOOR + MINE.height / 2, DCZ]} />
        <CuboidCollider args={[DW / 2, MINE.height / 2, WALL / 2]} position={[DCX, FLOOR + MINE.height / 2, MINE_DEEP.z0 - WALL / 2]} />
        <CuboidCollider args={[DW / 2, MINE.height / 2, WALL / 2]} position={[DCX, FLOOR + MINE.height / 2, MINE_DEEP.z1 + WALL / 2]} />
        <CuboidCollider args={[W / 2, MINE.height / 2, WALL / 2]} position={[CX, FLOOR + MINE.height / 2, MINE.z0 - WALL / 2]} />
        <CuboidCollider args={[W / 2, MINE.height / 2, WALL / 2]} position={[CX, FLOOR + MINE.height / 2, MINE.z1 + WALL / 2]} />
        {MINE_PILLARS.map(([x, z, r]) => (
          <CylinderCollider key={`${x},${z}`} args={[MINE.height / 2, r]} position={[x, FLOOR + MINE.height / 2, z]} />
        ))}
        {/* 아래층: 바닥·천장·네 벽·기둥 */}
        <CuboidCollider args={[LW / 2 + WALL, 0.5, LD / 2 + WALL]} position={[LCX, LFLOOR - 0.5, LCZ]} />
        <CuboidCollider args={[LW / 2 + WALL, 0.5, LD / 2 + WALL]} position={[LCX, LTOP + 0.5, LCZ]} />
        {LOWER_WALLS.map(([x, z, w, d]) => (
          <CuboidCollider key={`${x},${z}`} args={[w / 2, MINE_LOWER.height / 2, d / 2]} position={[x, LFLOOR + MINE_LOWER.height / 2, z]} />
        ))}
        {LOWER_PILLARS.map(([x, z, r]) => (
          <CylinderCollider key={`${x},${z}`} args={[MINE_LOWER.height / 2, r]} position={[x, LFLOOR + MINE_LOWER.height / 2, z]} />
        ))}
        {/* 용암 굴: 바닥·천장·네 벽 (웅덩이는 막지 않는다: 밟을 수 있고, 밟으면 덴다) */}
        <CuboidCollider args={[VW / 2 + WALL, 0.5, VD / 2 + WALL]} position={[VCX, VFLOOR - 0.5, VCZ]} />
        <CuboidCollider args={[VW / 2 + WALL, 0.5, VD / 2 + WALL]} position={[VCX, VTOP + 0.5, VCZ]} />
        {LAVA_WALLS.map(([x, z, w, d]) => (
          <CuboidCollider key={`${x},${z}`} args={[w / 2, MINE_LAVA.height / 2, d / 2]} position={[x, VFLOOR + MINE_LAVA.height / 2, z]} />
        ))}
        {ORE_NODES.map((n, i) => (
          <CylinderCollider key={i} args={[0.8, ORE_RADIUS]} position={[n.x, oreFloorY(n) + 0.8, n.z]} />
        ))}
      </RigidBody>
      {/* 바닥·천장·벽. 밤에도 캄캄하지 않게 스스로 조금 빛난다 (빛을 더하지 않는다) */}
      <mesh position={[CX, FLOOR - 0.25, CZ]}>
        <boxGeometry args={[W + WALL * 2, 0.5, D + WALL * 2]} />
        <meshStandardMaterial color="#5a4a3c" roughness={1} emissive="#3a2e24" emissiveIntensity={0.55} />
      </mesh>
      <mesh position={[CX, TOP + 0.25, CZ]}>
        <boxGeometry args={[W + WALL * 2, 0.5, D + WALL * 2]} />
        <meshStandardMaterial color="#3a3029" roughness={1} emissive="#241d18" emissiveIntensity={0.6} />
      </mesh>
      {(
        [
          [MINE.x0 - WALL / 2, CZ, WALL, D + WALL * 2],
          ...EAST_WALL.map(([z, len]): [number, number, number, number] => [MINE.x1 + WALL / 2, z, WALL, len]),
          [CX, MINE.z0 - WALL / 2, W, WALL],
          [CX, MINE.z1 + WALL / 2, W, WALL],
        ] as [number, number, number, number][]
      ).map(([x, z, w, d]) => (
        <mesh key={`${x},${z}`} position={[x, FLOOR + MINE.height / 2, z]}>
          <boxGeometry args={[w, MINE.height, d]} />
          <meshStandardMaterial color={WALL_LOOK.color} roughness={1} emissive={WALL_LOOK.emissive} emissiveIntensity={0.6} />
        </mesh>
      ))}
      {/* 금 간 벽과, 무너뜨렸으면 그 너머 깊은 굴 */}
      {MINE_WALLS.map((_, i) => (
        <CrackedWall key={i} index={i} />
      ))}
      {deepOpen && <DeepRoom />}
      {/* 바위 기둥 (Kenney Nature Kit stone_tallG: 천장 높이로 키우면 반지름이 충돌 원기둥과 비슷하다), 발치에 작은 바위 */}
      {MINE_PILLARS.map(([x, z, r]) => (
        <group key={`${x},${z}`}>
          <MineModel url={ASSET.cavePillar} height={MINE.height + 0.1} position={[x, FLOOR, z]} rotationY={x} tint={PILLAR_TINT} />
          <MineModel url={ASSET.mineRockA} height={0.9} position={[x + r * 0.9, FLOOR, z + r * 0.5]} rotationY={x} />
          <MineModel url={ASSET.mineRockA} height={0.7} position={[x - r * 0.8, FLOOR, z - r * 0.7]} rotationY={z} />
        </group>
      ))}
      {/* 버팀목 */}
      {FRAMES.map(([x, z]) => (
        <MineModel key={`${x},${z}`} url={ASSET.mineFrame} height={MINE.height - 0.1} position={[x, FLOOR, z]} />
      ))}
      {/* 등불: 스스로 빛나는 구슬 + 번지는 빛 */}
      {LAMPS.map(([x, z]) => (
        <group key={`${x},${z}`} position={[x, TOP - 0.75, z]}>
          <mesh>
            <sphereGeometry args={[0.13, 10, 8]} />
            <meshBasicMaterial color={LAMP} />
          </mesh>
          <sprite scale={[2.6, 2.6, 1]}>
            <spriteMaterial map={halo()} color={LAMP} transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} />
          </sprite>
        </group>
      ))}
      {/* 소품 */}
      <MineModel url={ASSET.barrel} height={1} position={[107.5, FLOOR, -17.1]} />
      <MineModel url={ASSET.crateLong} height={0.8} position={[97.2, FLOOR, -22]} rotationY={0.3} />
      <MineModel url={ASSET.chest} height={0.7} position={[100.3, FLOOR, -17.2]} rotationY={Math.PI} />
      <MineModel url={ASSET.stonePile} height={0.5} position={[106, FLOOR, -33]} rotationY={1} />
      <MineModel url={ASSET.stonePile} height={0.45} position={[119, FLOOR, -19]} rotationY={2.2} />
      <MineModel url={ASSET.bucket} height={0.45} position={[114.2, FLOOR, -17.3]} />
      {ORE_NODES.map((n, i) => (n.deep || n.lower || n.lava ? null : <OreNode key={i} index={i} />))}
      {/* 나가는 자리: 벽의 문틀(밖의 빛이 새어 든다)과 빛나는 자리 */}
      <MineModel url={ASSET.mineDoorway} height={2.5} position={[ex, FLOOR, MINE.z1 - 0.02]} rotationY={Math.PI} />
      <mesh position={[ex, FLOOR + 1.15, MINE.z1 - 0.03]}>
        <planeGeometry args={[1.9, 2.25]} />
        <meshBasicMaterial color="#d9ecff" />
      </mesh>
      <GlowSpot position={[ex, FLOOR, ez]} />
    </>
  )
}

/**
 * 광산: 지상 입구(늘 보인다)와 땅속 안쪽. 안쪽은 내가 땅속에 있을 때만, 아래층·용암 굴은 그 층에 있을 때만 그린다
 * (지상에선 땅에 가려 안 보이는데 그리기 명령만 든다). 충돌체와 E 감지 상자는 늘 있다
 */
export function Mine() {
  const interior = useRef<Group>(null)
  const lower = useRef<Group>(null)
  const lava = useRef<Group>(null)
  const [ex, ez] = MINE_EXIT.spot
  const loaded = useLoadingStore((s) => s.done)
  useFrame(({ clock }) => {
    const y = playerRig.position.y
    if (isUnderground(y)) gemTime.value = clock.elapsedTime
    if (interior.current) interior.current.visible = isUnderground(y) && !isLowerFloor(y) && !isLavaFloor(y)
    if (lower.current) lower.current.visible = isLowerFloor(y)
    if (lava.current) lava.current.visible = isLavaFloor(y)
  })
  return (
    <>
      <Entrance />
      {/* 땅속 모델은 시작할 때 안 보이므로 로딩 화면이 닫힌 뒤에 받는다. 충돌체·E 감지 상자는 바로 있다 */}
      <DeferModels ready={loaded}>
        <group ref={interior} visible={false}>
          <Interior />
        </group>
        <group ref={lower} visible={false}>
          <LowerRoom />
        </group>
        <group ref={lava} visible={false}>
          <LavaRoom />
        </group>
      </DeferModels>
      <InteractionZone position={[LAVA_LADDER.down[0], LFLOOR + 0.8, LAVA_LADDER.down[1]]} halfSize={[1.2, 1.2, 1.2]} target={LAVA_DOWN} />
      <InteractionZone position={[LAVA_LADDER.up[0], VFLOOR + 0.8, LAVA_LADDER.up[1]]} halfSize={[1.2, 1.2, 1.2]} target={LAVA_UP} />
      <InteractionZone position={[MINE_LADDER.down[0], FLOOR + 0.8, MINE_LADDER.down[1]]} halfSize={[1.2, 1.2, 1.2]} target={LADDER_DOWN} />
      <InteractionZone position={[MINE_LADDER.up[0], LFLOOR + 0.8, MINE_LADDER.up[1]]} halfSize={[1.2, 1.2, 1.2]} target={LADDER_UP} />
      <SconceZones />
      <InteractionZone position={[ex, FLOOR + 0.8, ez]} halfSize={[1.3, 1.2, 1.3]} target={EXIT} />
    </>
  )
}
