import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo, useRef } from 'react'
import type { Mesh } from 'three'
import { DEFAULT_LOOK, LOOK_PRESETS } from '../game/data/characterParts'
import { MEADOW_SMITHY, toWorld } from '../game/data/meadow'
import { IDLE_ACTION } from '../game/logic/playerMotion'
import { MeadowHtml } from '../game/scene/PlaceHtml'
import { Prop } from '../game/scene/Prop'
import { PlayerModel, type PlayerModelHandle } from '../game/scene/PlayerModel'
import { useNpcModelReady } from '../game/stores/loadingStore'
import { useSessionStore } from '../game/stores/sessionStore'

/** 은지 마을 키트의 노점 모델 (키트 1단위 = 2.4m, town.js TOWN_SCALE) */
const STALL_URL = `${import.meta.env.BASE_URL}meadow/models/town/stall.glb`
const STALL_SCALE = 2.4
const town = (name: string) => `${import.meta.env.BASE_URL}meadow/models/town/${name}.glb`
const survival = (name: string) => `${import.meta.env.BASE_URL}models/kenney/survival/${name}.glb`
/** 작업장 (작업대 가운데 기준, 앞이 +x): 뒤 벽, 앞 기둥, 좌우 기둥 자리, 기둥·벽 높이 (마을 집 한 층과 같다) */
const SHED = { back: -2.4, front: 1.2, side: 2.4, height: 2.4 }
/** 지붕 (뾰족지붕 모델은 너비가 높이의 2.2배): 처마가 기둥 밖으로 조금 나온다 */
const ROOF_HEIGHT = 2.3
/** 화덕과 모루 자리 (작업대 가운데 기준) */
const FORGE: [number, number] = [-1.5, -1.55]
const ANVIL: [number, number] = [0.5, 1.5]
const CHIMNEY_TOP = 4.1
const STONE = '#77726c'
const STONE_DARK = '#5a5651'
const IRON = '#3b3f45'
/** 대장장이 팔 각도 (상인과 같다) */
const ARM_REST = 0.5
/** 화덕 불빛이 일렁이는 빠르기 */
const FLICKER = 9

/**
 * 마을 대장간 (광장 동쪽): 기둥 넷에 지붕을 얹은 열린 작업장. 안에 작업대와 대장장이, 굴뚝 달린 화덕, 모루, 물통과 상자.
 * 앞에 오면 이름표가 뜨고 E 로 강화 창을 연다. 모델은 마을과 같은 키트라 그림체가 맞는다 (모루와 화덕만 직접 만든다).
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
  const ready = useNpcModelReady(look.gender)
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
        {/* 작업대, 모루, 화덕, 뒤 벽, 기둥 넷, 물통 */}
        <CuboidCollider args={[0.7, 1, 1.2]} position={[x, 1, z]} />
        <CuboidCollider args={[0.3, 0.45, 0.45]} position={[x + ANVIL[0], 0.45, z + ANVIL[1]]} />
        <CuboidCollider args={[0.65, 0.6, 0.65]} position={[x + FORGE[0], 0.6, z + FORGE[1]]} />
        <CuboidCollider args={[0.12, SHED.height / 2, SHED.side]} position={[x + SHED.back, SHED.height / 2, z]} />
        {[-1, 1].map((side) => (
          <CuboidCollider key={side} args={[0.18, SHED.height / 2, 0.18]} position={[x + SHED.front, SHED.height / 2, z + side * SHED.side]} />
        ))}
        <CuboidCollider args={[0.35, 0.5, 0.35]} position={[x - 0.7, 0.5, z + 2.0]} />
      </RigidBody>
      <group position={[x, 0, z]}>
        {/* 기둥 넷과 뾰족지붕 */}
        {[SHED.back, SHED.front].flatMap((px) =>
          [-SHED.side, SHED.side].map((pz) => <Prop key={`${px},${pz}`} url={town('pillar-wood')} height={SHED.height} position={[px, 0, pz]} />),
        )}
        <Prop url={town('roof-point')} height={ROOF_HEIGHT} position={[(SHED.back + SHED.front) / 2, SHED.height, 0]} />
        {/* 뒤 벽 두 장 (모델이 칸 가장자리 +x 0.45 에 붙어 있다: 그만큼 당긴다) */}
        <Prop url={town('wall-wood')} height={SHED.height} position={[SHED.back - 0.45 * SHED.height, 0, -1.2]} />
        <Prop url={town('wall-wood-window-glass')} height={SHED.height} position={[SHED.back - 0.45 * SHED.height, 0, 1.2]} />
        {/* 작업대 (노점 탁자, 모델 앞면이 +z): 분수 쪽 +x 를 보게 돌린다. 위에 망치와 쇳덩이 */}
        <primitive object={stall} rotation-y={Math.PI / 2} scale={STALL_SCALE} />
        <group position={[0.1, 0.9, -0.6]} rotation-y={0.5}>
          <mesh position={[0, 0.03, 0]} castShadow>
            <boxGeometry args={[0.04, 0.04, 0.42]} />
            <meshStandardMaterial color="#8a5a34" roughness={1} />
          </mesh>
          <mesh position={[0, 0.05, 0.2]} castShadow>
            <boxGeometry args={[0.2, 0.1, 0.1]} />
            <meshStandardMaterial color={IRON} roughness={0.5} metalness={0.4} />
          </mesh>
        </group>
        {(['#b87333', '#8f959c', '#8f959c'] as const).map((color, i) => (
          <mesh key={i} position={[0.05 + (i === 2 ? 0.02 : 0), i === 2 ? 0.99 : 0.93, 0.45 + (i === 2 ? 0.07 : i * 0.14)]} rotation-y={i * 0.12} castShadow>
            <boxGeometry args={[0.3, 0.06, 0.11]} />
            <meshStandardMaterial color={color} roughness={0.45} metalness={0.5} />
          </mesh>
        ))}
        {/* 모루: 나무 밑동 위, 뿔이 달린 쇳덩이 */}
        <group position={[ANVIL[0], 0, ANVIL[1]]} rotation-y={0.3}>
          <mesh position-y={0.22} castShadow>
            <cylinderGeometry args={[0.3, 0.34, 0.44, 10]} />
            <meshStandardMaterial color="#6b4a2f" roughness={1} />
          </mesh>
          <mesh position-y={0.48} castShadow>
            <boxGeometry args={[0.34, 0.08, 0.5]} />
            <meshStandardMaterial color={IRON} roughness={0.6} metalness={0.3} />
          </mesh>
          <mesh position-y={0.6} castShadow>
            <boxGeometry args={[0.2, 0.16, 0.3]} />
            <meshStandardMaterial color={IRON} roughness={0.6} metalness={0.3} />
          </mesh>
          <mesh position-y={0.75} castShadow>
            <boxGeometry args={[0.3, 0.14, 0.62]} />
            <meshStandardMaterial color="#4a4f57" roughness={0.45} metalness={0.4} />
          </mesh>
          <mesh position={[0, 0.76, 0.48]} rotation-x={Math.PI / 2} castShadow>
            <coneGeometry args={[0.1, 0.36, 8]} />
            <meshStandardMaterial color="#4a4f57" roughness={0.45} metalness={0.4} />
          </mesh>
        </group>
        {/* 화덕: 돌 받침 위 일렁이는 숯불, 뒤로 지붕을 뚫고 올라가는 굴뚝 */}
        <group position={[FORGE[0], 0, FORGE[1]]}>
          <mesh position-y={0.4} castShadow receiveShadow>
            <boxGeometry args={[1.3, 0.8, 1.3]} />
            <meshStandardMaterial color={STONE} roughness={1} />
          </mesh>
          {/* 불 둘레 턱 (앞과 양옆) */}
          <mesh position={[0.57, 0.88, 0]} castShadow>
            <boxGeometry args={[0.16, 0.16, 1.3]} />
            <meshStandardMaterial color={STONE_DARK} roughness={1} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[0.1, 0.88, side * 0.57]} castShadow>
              <boxGeometry args={[0.78, 0.16, 0.16]} />
              <meshStandardMaterial color={STONE_DARK} roughness={1} />
            </mesh>
          ))}
          <mesh ref={fire} position={[0.1, 0.84, 0]}>
            <boxGeometry args={[0.76, 0.1, 0.96]} />
            <meshStandardMaterial color="#ff8a2b" emissive="#ff6a00" emissiveIntensity={1.6} roughness={1} />
          </mesh>
          <mesh position={[-0.4, (0.8 + CHIMNEY_TOP) / 2, 0]} castShadow>
            <boxGeometry args={[0.5, CHIMNEY_TOP - 0.8, 0.7]} />
            <meshStandardMaterial color={STONE} roughness={1} />
          </mesh>
          <mesh position={[-0.4, CHIMNEY_TOP + 0.06, 0]} castShadow>
            <boxGeometry args={[0.62, 0.12, 0.82]} />
            <meshStandardMaterial color={STONE_DARK} roughness={1} />
          </mesh>
          {/* 발치의 돌과 광석 더미 */}
          <Prop url={survival('rock-a')} height={0.45} position={[0.85, 0, 0.5]} rotationY={0.7} />
          <Prop url={survival('resource-stone-large')} height={0.32} position={[0.2, 0, 1.0]} rotationY={1.9} />
        </group>
        {/* 담금질 물통과 양동이, 뒤쪽 상자들, 벽에 기대 둔 곡괭이 */}
        <Prop url={survival('barrel')} height={0.95} position={[-0.7, 0, 2.0]} rotationY={0.4} />
        <Prop url={survival('bucket')} height={0.42} position={[-0.1, 0, 2.15]} rotationY={1.1} />
        <Prop url={survival('box-large')} height={0.6} position={[-1.85, 0, 1.75]} rotationY={0.15} />
        <Prop url={survival('chest')} height={0.55} position={[-1.8, 0, 0.75]} rotationY={Math.PI / 2 - 0.2} />
        <Prop url={survival('box-open')} height={0.5} position={[-1.8, 0.6, 1.8]} rotationY={0.6} />
        <group position={[-2.15, 0, -0.2]} rotation-z={0.22}>
          <Prop url={survival('tool-pickaxe')} height={1.05} rotationY={Math.PI / 2} />
        </group>
        {/* 분수 쪽 기둥에 건 깃발 (모델이 +x 0.4 에 붙어 있다: 기둥 앞면에 오게 당긴다) */}
        <Prop url={town('banner-red')} height={1.3} position={[SHED.front + 0.2 - 0.62, 0.95, -SHED.side + 0.75]} />
      </group>
      {/* 대장장이 (모델 앞면이 +z): +x 를 본다 */}
      <group position={[nx, 0, nz]} rotation-y={Math.PI / 2}>
        {ready && <PlayerModel ref={model} look={look} />}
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
