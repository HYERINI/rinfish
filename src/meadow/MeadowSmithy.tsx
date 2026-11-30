import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo, useRef } from 'react'
import type { Mesh } from 'three'
import { DEFAULT_LOOK, LOOK_PRESETS } from '../game/data/characterParts'
import { MEADOW_SMITHY, toWorld } from '../game/data/meadow'
import { IDLE_ACTION } from '../game/logic/playerMotion'
import { MeadowHtml } from '../game/scene/PlaceHtml'
import { PlayerModel, type PlayerModelHandle } from '../game/scene/PlayerModel'
import { useSessionStore } from '../game/stores/sessionStore'

/** 은지 마을 키트의 노점 모델 (키트 1단위 = 2.4m, town.js TOWN_SCALE) */
const STALL_URL = `${import.meta.env.BASE_URL}meadow/models/town/stall.glb`
const STALL_SCALE = 2.4
/** 대장장이 팔 각도 (상인과 같다) */
const ARM_REST = 0.5
/** 화덕 불빛이 일렁이는 빠르기 */
const FLICKER = 9

/**
 * 마을 대장간 (광장 동쪽): 노점 작업대, 그 뒤 대장장이, 옆에 모루와 불이 든 화덕. 앞에 오면 이름표가 뜨고 E 로 강화 창을 연다.
 * 은지 원본에 없는 건물이라 은지 장면(vendor/town.js)이 아니라 여기서 그린다. 분수 쪽(세계 +x)을 본다
 */
export function MeadowSmithy() {
  const model = useRef<PlayerModelHandle>(null)
  const fire = useRef<Mesh>(null)
  const { scene } = useGLTF(STALL_URL)
  const stall = useMemo(() => {
    const o = scene.clone(true)
    o.traverse((c) => {
      if ((c as Mesh).isMesh) c.castShadow = true
    })
    return o
  }, [scene])
  const look = LOOK_PRESETS.find((p) => p.id === MEADOW_SMITHY.look)?.look ?? DEFAULT_LOOK
  const near = useSessionStore((s) => s.nearby?.kind === 'smithy')
  const [x, z] = toWorld(...MEADOW_SMITHY.at)
  const [nx, nz] = toWorld(...MEADOW_SMITHY.npc)
  useFrame(({ clock }, delta) => {
    model.current?.update(delta, clock.elapsedTime, null, IDLE_ACTION, 0, ARM_REST, false)
    if (fire.current) fire.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * FLICKER) * 0.08)
  })
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        {/* 작업대, 모루, 화덕 */}
        <CuboidCollider args={[0.7, 1, 1.2]} position={[x, 1, z]} />
        <CuboidCollider args={[0.3, 0.4, 0.45]} position={[x + 0.5, 0.4, z + 2.1]} />
        <CuboidCollider args={[0.55, 0.5, 0.55]} position={[x + 0.2, 0.5, z - 2.2]} />
      </RigidBody>
      {/* 노점 (모델 앞면이 +z): 분수 쪽 +x 를 보게 돌린다 */}
      <primitive object={stall} position={[x, 0, z]} rotation-y={Math.PI / 2} scale={STALL_SCALE} />
      {/* 모루: 나무 밑동 위 쇳덩이 */}
      <group position={[x + 0.5, 0, z + 2.1]}>
        <mesh position-y={0.25} castShadow>
          <cylinderGeometry args={[0.28, 0.32, 0.5, 10]} />
          <meshStandardMaterial color="#6b4a2f" roughness={1} />
        </mesh>
        <mesh position-y={0.6} castShadow>
          <boxGeometry args={[0.3, 0.2, 0.7]} />
          <meshStandardMaterial color="#3b3f45" roughness={0.6} metalness={0.3} />
        </mesh>
        <mesh position={[0, 0.72, 0.1]} castShadow>
          <boxGeometry args={[0.34, 0.06, 0.9]} />
          <meshStandardMaterial color="#4a4f57" roughness={0.5} metalness={0.3} />
        </mesh>
      </group>
      {/* 화덕: 돌 상자 안에 일렁이는 불 */}
      <group position={[x + 0.2, 0, z - 2.2]}>
        <mesh position-y={0.5} castShadow>
          <boxGeometry args={[1.1, 1, 1.1]} />
          <meshStandardMaterial color="#6d6a66" roughness={1} />
        </mesh>
        <mesh ref={fire} position-y={1.02}>
          <boxGeometry args={[0.7, 0.12, 0.7]} />
          <meshStandardMaterial color="#ff8a2b" emissive="#ff6a00" emissiveIntensity={1.6} roughness={1} />
        </mesh>
      </group>
      {/* 대장장이 (모델 앞면이 +z): +x 를 본다 */}
      <group position={[nx, 0, nz]} rotation-y={Math.PI / 2}>
        <PlayerModel ref={model} look={look} />
        {near && (
          <MeadowHtml center position={[0, 2.1, 0]} zIndexRange={[100, 0]} style={nameTag}>
            {MEADOW_SMITHY.name}
          </MeadowHtml>
        )}
      </group>
    </>
  )
}

const nameTag = {
  pointerEvents: 'none' as const,
  whiteSpace: 'nowrap' as const,
  background: 'rgba(255,255,255,0.9)',
  color: '#5d4037',
  padding: '2px 8px',
  borderRadius: 10,
  fontSize: 12,
  fontWeight: 800,
}
