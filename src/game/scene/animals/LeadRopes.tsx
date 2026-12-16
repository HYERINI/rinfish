import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { Matrix4, Quaternion, Vector3, type InstancedMesh } from 'three'
import { hitRadius } from '../../data/animals'
import { ME, soloHerd } from '../../hunt/animalRig'
import { leashedBy } from '../../logic/animalSim'
import { useNetStore } from '../../stores/netStore'
import { playerRig } from '../Player'

/** 한 번에 그리는 밧줄 수와, 밧줄 하나를 이루는 토막 수 (처진 곡선) */
const MAX_ROPES = 6
const PIECES = 7
/** 밧줄 굵기와, 가운데가 처지는 깊이 (길이 대비) */
const THICK = 0.035
const SAG = 0.12
/** 내 손 높이 (몸 가운데 기준) */
const HAND_Y = -0.15

const UP = new Vector3(0, 1, 0)
const a = new Vector3()
const b = new Vector3()
const p0 = new Vector3()
const p1 = new Vector3()
const mid = new Vector3()
const dir = new Vector3()
const q = new Quaternion()
const scale = new Vector3()
const m = new Matrix4()

/**
 * 밧줄에 묶어 끌고 가는 가축과 나를 잇는 밧줄 (혼자 할 때). 토막 상자를 인스턴스로 그린다 (밧줄이 몇 개든 드로우 콜 1번).
 * 가운데가 살짝 처진 곡선이고, 끌고 있는 것이 없으면 아무것도 그리지 않는다 (count 0)
 */
export function LeadRopes() {
  const mesh = useRef<InstancedMesh>(null)
  useFrame(() => {
    const im = mesh.current
    if (!im) return
    const led = useNetStore.getState().phase === 'off' ? leashedBy(soloHerd(), ME).slice(0, MAX_ROPES) : []
    let n = 0
    for (const animal of led) {
      a.set(playerRig.position.x, playerRig.position.y + HAND_Y, playerRig.position.z)
      // 목 높이쯤 (몸통 반지름만큼 위)
      b.set(animal.x, hitRadius(animal.sp) * 1.1, animal.z)
      const len = a.distanceTo(b)
      const point = (t: number, out: Vector3) => out.lerpVectors(a, b, t).setY(out.y - Math.sin(t * Math.PI) * len * SAG)
      for (let i = 0; i < PIECES; i++) {
        point(i / PIECES, p0)
        point((i + 1) / PIECES, p1)
        dir.subVectors(p1, p0)
        const d = dir.length()
        if (d < 1e-4) continue
        q.setFromUnitVectors(UP, dir.divideScalar(d))
        im.setMatrixAt(n++, m.compose(mid.addVectors(p0, p1).multiplyScalar(0.5), q, scale.set(1, d, 1)))
      }
    }
    im.count = n
    im.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, MAX_ROPES * PIECES]} count={0} frustumCulled={false}>
      <boxGeometry args={[THICK, 1, THICK]} />
      <meshStandardMaterial color="#b08a55" roughness={1} />
    </instancedMesh>
  )
}
