import { AdditiveBlending, BufferAttribute, CircleGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Sprite, SpriteMaterial, Vector3, type Object3D } from 'three'
import type { GunFx } from '../../guns/gunFx'
import { createTracerMaterial, TRACER } from './tracerMaterial'

/**
 * 벽 자국 120개 (은지 Effects 숫자), 표적판 자국 40개, 궤적 64개 (0.14초 동안 옅어진다), 총구 불꽃 8개 (0.04초).
 * 궤적·불꽃은 여럿이 같이 쏴도 서로의 것을 덮어쓰지 않을 만큼: 산탄총 한 발이 궤적 8개라 64개면 여덟 발이 겹쳐도 된다
 */
const WALL_HOLES = 120
const BOARD_HOLES = 40
const TRACERS = 64
const FLASHES = 8
const FLASH_LIFE = 0.04
/** 안 쓰는 궤적 칸의 쏜 시각 */
const NEVER = -1e6

const Z = new Vector3(0, 0, 1)
const ONE = new Vector3(1, 1, 1)
const m = new Matrix4()
const q = new Quaternion()
const p = new Vector3()

/**
 * 총알 효과 묶음 (scene/guns/GunEffects 가 하나 만들어 장면에 붙인다). 그려 둔 것을 돌려 쓴다.
 * 같은 것은 한 번에 그린다 (드로우 콜): 벽 자국은 InstancedMesh 하나, 궤적은 인스턴스 띠 묶음 하나 (tracerMaterial).
 * 표적판 자국만 따로 된 Mesh 다 (판에 붙어 같이 움직여야 해서 묶지 못한다).
 * step: 매 프레임 (궤적 시계를 돌리고, 다 된 궤적·불꽃을 숨긴다), dispose: 내릴 때
 */
export function createGunEffects(): { group: Group; api: GunFx; step: () => void; dispose: () => void } {
  const group = new Group()
  const holeMat = new MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const holeGeo = new CircleGeometry(0.022, 10)

  // 벽 자국: 자리(행렬)만 120개 들고 한 번에 그린다. count = 지금까지 찍은 수 (120 에서 멈추고 그 뒤로는 오래된 것을 덮어쓴다)
  const wallHoles = new InstancedMesh(holeGeo, holeMat, WALL_HOLES)
  wallHoles.count = 0
  // 자국이 맵 곳곳에 흩어진다: 묶음 하나로 화면 밖인지 가릴 수 없어서 늘 그린다
  wallHoles.frustumCulled = false
  group.add(wallHoles)
  let wallI = 0

  const boardHoles: Mesh[] = []
  let boardI = 0

  // 궤적: 네모 하나(x: 꼬리 0 → 머리 1, y: 폭 -1..1)를 64번 찍는다. 궤적마다 시작점·끝점·쏜 시각만 들고, 띠로 펴는 일은 셰이더가 한다
  const tracerGeo = new InstancedBufferGeometry()
  tracerGeo.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3))
  tracerGeo.setIndex([0, 1, 2, 0, 2, 3])
  tracerGeo.instanceCount = TRACERS
  const tracerStart = new InstancedBufferAttribute(new Float32Array(TRACERS * 3), 3)
  const tracerEnd = new InstancedBufferAttribute(new Float32Array(TRACERS * 3), 3)
  // 쏜 시각 (묶음을 만든 때부터 센 초). 안 쓰는 칸은 아주 먼 과거
  const tracerBorn = new InstancedBufferAttribute(new Float32Array(TRACERS).fill(NEVER), 1)
  tracerGeo.setAttribute('aStart', tracerStart)
  tracerGeo.setAttribute('aEnd', tracerEnd)
  tracerGeo.setAttribute('aBorn', tracerBorn)
  const tracerMat = createTracerMaterial()
  const tracers = new Mesh(tracerGeo, tracerMat)
  tracers.name = 'tracers'
  tracers.frustumCulled = false
  // 보이는 궤적이 없으면 통째로 숨긴다 (그리기 명령도 안 나간다)
  tracers.visible = false
  group.add(tracers)
  const tracerUntil = new Float64Array(TRACERS)
  let tracerI = 0
  let tracersLive = 0

  // 총구 불꽃: 쏘는 사람마다 하나씩 쓰게 여러 개 (돌리는 각도가 재질에 있어서 재질도 하나씩)
  const flashes = Array.from({ length: FLASHES }, () => {
    const sprite = new Sprite(new SpriteMaterial({ color: 0xffd27a, transparent: true, blending: AdditiveBlending, depthWrite: false }))
    sprite.scale.setScalar(0.18)
    sprite.visible = false
    group.add(sprite)
    return { sprite, until: 0 }
  })
  let flashI = 0

  const now = () => performance.now() / 1000
  // 궤적 시계는 묶음을 만든 때를 0 으로 (셰이더의 32비트 실수로도 밀리초가 살아 있게)
  const t0 = now()
  const api: GunFx = {
    tracer(from, to) {
      const i = tracerI
      tracerI = (tracerI + 1) % TRACERS
      if (tracerUntil[i] === 0) tracersLive++
      const t = now()
      from.toArray(tracerStart.array, i * 3)
      to.toArray(tracerEnd.array, i * 3)
      tracerBorn.array[i] = t - t0
      tracerUntil[i] = t + TRACER.life
      tracerStart.needsUpdate = tracerEnd.needsUpdate = tracerBorn.needsUpdate = true
      tracerMat.uniforms.uTime.value = t - t0
      tracers.visible = true
    },
    hole(point, normal, parent?: Object3D | null) {
      if (parent) {
        let h = boardHoles[boardI]
        if (!h) h = boardHoles[boardI] = new Mesh(holeGeo, holeMat)
        boardI = (boardI + 1) % BOARD_HOLES
        h.removeFromParent()
        parent.add(h)
        h.position.copy(parent.worldToLocal(p.copy(point)))
        h.position.z = 0.003
        h.quaternion.identity()
        return
      }
      // 원판(+z 를 본다)을 면 쪽으로 돌리고, 면에서 살짝 띄운다
      q.setFromUnitVectors(Z, normal)
      p.copy(point).addScaledVector(normal, 0.004)
      wallHoles.setMatrixAt(wallI, m.compose(p, q, ONE))
      wallHoles.instanceMatrix.needsUpdate = true
      wallI = (wallI + 1) % WALL_HOLES
      wallHoles.count = Math.min(WALL_HOLES, wallHoles.count + 1)
    },
    flash(at) {
      const f = flashes[flashI]
      flashI = (flashI + 1) % FLASHES
      f.sprite.position.copy(at)
      f.sprite.visible = true
      f.sprite.material.rotation = Math.random() * Math.PI
      f.until = now() + FLASH_LIFE
    },
  }
  const step = () => {
    const t = now()
    if (tracersLive > 0) {
      // 옅어지는 것은 셰이더가 이 시계로 계산한다: 프레임마다 고치는 것은 숫자 하나뿐
      tracerMat.uniforms.uTime.value = t - t0
      for (let i = 0; i < TRACERS; i++) {
        if (tracerUntil[i] === 0 || t < tracerUntil[i]) continue
        tracerUntil[i] = 0
        tracersLive--
        tracerBorn.array[i] = NEVER
        tracerBorn.needsUpdate = true
      }
      if (tracersLive === 0) tracers.visible = false
    }
    for (const f of flashes) if (f.sprite.visible && t >= f.until) f.sprite.visible = false
  }
  const dispose = () => {
    for (const h of boardHoles) h.removeFromParent()
    wallHoles.dispose()
    holeGeo.dispose()
    holeMat.dispose()
    tracerGeo.dispose()
    tracerMat.dispose()
    for (const f of flashes) f.sprite.material.dispose()
  }
  return { group, api, step, dispose }
}
