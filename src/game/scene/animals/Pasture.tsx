import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import { BoxGeometry, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { PASTURE, PASTURE_GATE } from '../../data/animals'
import type { Interactable } from '../../logic/interaction'
import { useProgressStore } from '../../stores/progressStore'
import { InteractionZone } from '../facilities/InteractionZone'

/** 울타리: 기둥 간격·키·굵기, 가로대 높이 둘 (m) */
const POST_EVERY = 2
const POST_HEIGHT = 1.15
const POST_SIZE = 0.14
const RAILS = [0.45, 0.9]
/** 충돌 상자 두께와 키 (소가 못 넘고 사람도 못 넘는다) */
const WALL = 0.3
const WALL_HEIGHT = 1.4

const W = PASTURE.x1 - PASTURE.x0
const D = PASTURE.z1 - PASTURE.z0
const CX = (PASTURE.x0 + PASTURE.x1) / 2
const CZ = (PASTURE.z0 + PASTURE.z1) / 2

/** 울타리 한 줄 [x0, z0, x1, z1]. 남쪽은 문 자리를 비우고 둘로 나눈다 */
const RUNS: [number, number, number, number][] = [
  [PASTURE.x0, PASTURE.z0, PASTURE.x1, PASTURE.z0],
  [PASTURE.x0, PASTURE.z0, PASTURE.x0, PASTURE.z1],
  [PASTURE.x1, PASTURE.z0, PASTURE.x1, PASTURE.z1],
  [PASTURE.x0, PASTURE.z1, PASTURE_GATE.x0, PASTURE.z1],
  [PASTURE_GATE.x1, PASTURE.z1, PASTURE.x1, PASTURE.z1],
]

/** 울타리 전체를 한 덩어리 형상으로 (기둥과 가로대 상자를 합친다 = 드로우 콜 1번) */
function fenceGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = []
  for (const [x0, z0, x1, z1] of RUNS) {
    const len = Math.hypot(x1 - x0, z1 - z0)
    const alongX = z0 === z1
    const posts = Math.max(1, Math.round(len / POST_EVERY))
    for (let i = 0; i <= posts; i++) {
      const t = i / posts
      parts.push(new BoxGeometry(POST_SIZE, POST_HEIGHT, POST_SIZE).translate(x0 + (x1 - x0) * t, POST_HEIGHT / 2, z0 + (z1 - z0) * t))
    }
    for (const y of RAILS) parts.push(new BoxGeometry(alongX ? len : 0.07, 0.11, alongX ? 0.07 : len).translate((x0 + x1) / 2, y, (z0 + z1) / 2))
  }
  const merged = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  return merged
}

const SITE: Interactable = { kind: 'pastureSite' }
/** 목장 터의 E 자리: 문이 설 곳 바로 앞 (마당 쪽) */
const SITE_SPOT: [number, number] = [CX, PASTURE.z1 + 1.4]
/** 터를 표시하는 말뚝 (네 귀퉁이와 문 양옆) */
const STAKES: [number, number][] = [
  [PASTURE.x0, PASTURE.z0],
  [PASTURE.x1, PASTURE.z0],
  [PASTURE.x0, PASTURE.z1],
  [PASTURE.x1, PASTURE.z1],
  [PASTURE_GATE.x0, PASTURE.z1],
  [PASTURE_GATE.x1, PASTURE.z1],
]

/**
 * 목장 터 (아직 안 지었을 때): 귀퉁이 말뚝과 팻말, 빛나는 자리. E 로 코인을 내고 짓는다 (hunt/huntActions buildPasture).
 * 충돌은 없다 (말뚝은 가늘어서 그냥 지나간다)
 */
function PastureSite() {
  return (
    <>
      {STAKES.map(([x, z]) => (
        <mesh key={`${x},${z}`} position={[x, 0.45, z]} castShadow>
          <boxGeometry args={[0.1, 0.9, 0.1]} />
          <meshStandardMaterial color="#8a5a34" roughness={1} />
        </mesh>
      ))}
      {/* 팻말: 기둥과 판 */}
      <group position={[SITE_SPOT[0] + 1.6, 0, SITE_SPOT[1] - 0.6]} rotation-y={-0.3}>
        <mesh position-y={0.6} castShadow>
          <boxGeometry args={[0.1, 1.2, 0.1]} />
          <meshStandardMaterial color="#6b4a2f" roughness={1} />
        </mesh>
        <mesh position={[0, 1.15, 0.06]} castShadow>
          <boxGeometry args={[0.9, 0.5, 0.06]} />
          <meshStandardMaterial color="#c9a36b" roughness={1} />
        </mesh>
      </group>
      {/* 빛나는 자리 */}
      <mesh rotation-x={-Math.PI / 2} position={[SITE_SPOT[0], 0.03, SITE_SPOT[1]]}>
        <ringGeometry args={[0.55, 0.75, 32]} />
        <meshBasicMaterial color="#ffe08a" transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <InteractionZone position={[SITE_SPOT[0], 0.8, SITE_SPOT[1]]} halfSize={[1.3, 1.2, 1.3]} target={SITE} />
    </>
  )
}

/** 목장: 지었으면 울타리, 아니면 터 */
export function Pasture() {
  const built = useProgressStore((s) => s.pastureBuilt)
  return built ? <PastureBuilt /> : <PastureSite />
}

/**
 * 지은 목장 (마당 북쪽 빈터): 나무 울타리를 친 흙바닥. 밧줄로 끌고 온 소·돼지·병아리가 여기서 산다 (data/animals HABITATS.pasture).
 * 문은 마당 쪽(남쪽) 가운데가 열려 있다: 사람은 드나들지만 가축은 나오지 않는다 (움직임 규칙이 울타리 안으로 붙잡는다).
 * 물통과 건초 더미는 장식 (충돌 있음)
 */
function PastureBuilt() {
  const fence = useMemo(() => fenceGeometry(), [])
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        {RUNS.map(([x0, z0, x1, z1]) => (
          <CuboidCollider key={`${x0},${z0},${x1},${z1}`} args={[Math.abs(x1 - x0) / 2 + WALL / 2, WALL_HEIGHT / 2, Math.abs(z1 - z0) / 2 + WALL / 2]} position={[(x0 + x1) / 2, WALL_HEIGHT / 2, (z0 + z1) / 2]} />
        ))}
        <CuboidCollider args={[1.1, 0.3, 0.4]} position={[PASTURE.x0 + 2, 0.3, PASTURE.z0 + 1.2]} />
        <CuboidCollider args={[0.9, 0.5, 0.9]} position={[PASTURE.x1 - 1.8, 0.5, PASTURE.z0 + 1.6]} />
      </RigidBody>
      {/* 흙바닥 (풀밭 바로 위) */}
      <mesh rotation-x={-Math.PI / 2} position={[CX, 0.004, CZ]} receiveShadow>
        <planeGeometry args={[W - 0.2, D - 0.2]} />
        <meshStandardMaterial color="#a8926b" roughness={1} />
      </mesh>
      <mesh geometry={fence} castShadow receiveShadow>
        <meshStandardMaterial color="#8a5a34" roughness={1} />
      </mesh>
      {/* 물통 */}
      <group position={[PASTURE.x0 + 2, 0, PASTURE.z0 + 1.2]}>
        <mesh position-y={0.3} castShadow receiveShadow>
          <boxGeometry args={[2.2, 0.6, 0.8]} />
          <meshStandardMaterial color="#6b4a2f" roughness={1} />
        </mesh>
        <mesh position-y={0.61}>
          <boxGeometry args={[2, 0.02, 0.6]} />
          <meshStandardMaterial color="#5fa8d3" roughness={0.3} />
        </mesh>
      </group>
      {/* 건초 더미 */}
      <group position={[PASTURE.x1 - 1.8, 0, PASTURE.z0 + 1.6]}>
        {(
          [
            [-0.4, 0.3, -0.3, 0.1],
            [0.45, 0.3, 0.2, -0.2],
            [0, 0.9, 0, 0.5],
          ] as const
        ).map(([x, y, z, turn]) => (
          <mesh key={`${x},${y}`} position={[x, y, z]} rotation-y={turn} castShadow receiveShadow>
            <boxGeometry args={[0.9, 0.6, 0.7]} />
            <meshStandardMaterial color="#d9b85a" roughness={1} />
          </mesh>
        ))}
      </group>
    </>
  )
}
