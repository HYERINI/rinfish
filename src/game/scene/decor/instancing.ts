import { Box3, Color, Euler, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { materialKey, shape } from '../../../meadow/staticBatch'
import type { BufferGeometry, InstancedMesh, Material, Mesh, Object3D } from 'three'
import type { Placement } from '../../logic/decor'
import { NATURE_COLORS } from './decorAssets'
import { addWind } from './wind'

/** glb 를 한 덩어리처럼 찍어 내기 위한 조각 (재질 하나당 지오메트리 하나) */
export type ModelPart = { geometry: BufferGeometry; material: Material }

/**
 * glb 장면을 키 1(밑면 y = 0)짜리 조각들로 굽는다. 노드 변환은 지오메트리에 넣고, 재질은 복제해 색을 섬에 맞춘다.
 * wind > 0 이면 재질에 바람을 넣는다
 */
export function bakeModel(scene: Object3D, wind: number): ModelPart[] {
  scene.updateWorldMatrix(false, true)
  const meshes: Mesh[] = []
  scene.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh)
  })
  const box = new Box3()
  const part = new Box3()
  for (const mesh of meshes) {
    mesh.geometry.computeBoundingBox()
    box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld))
  }
  const height = Math.max(box.max.y - box.min.y, 1e-6)
  const normalize = new Matrix4().makeScale(1 / height, 1 / height, 1 / height).multiply(new Matrix4().makeTranslation(0, -box.min.y, 0))
  return meshes.map((mesh) => {
    const geometry = mesh.geometry.clone().applyMatrix4(new Matrix4().multiplyMatrices(normalize, mesh.matrixWorld))
    const source = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial
    const material = source.clone()
    const tint = NATURE_COLORS[source.name]
    if (tint) material.color = new Color(tint)
    material.metalness = 0
    material.roughness = 0.9
    material.flatShading = true
    if (wind > 0) addWind(material, wind)
    return { geometry, material }
  })
}

const m = new Matrix4()
const q = new Quaternion()
const e = new Euler()
const p = new Vector3()
const s = new Vector3()

/** 배치 하나의 변환 (fillInstances 와 같다): 바닥 y 에 세우고 y 축으로 돌리고 키(height)만큼 키운다 */
export function placementMatrix(pl: Placement, y = 0, out = new Matrix4()): Matrix4 {
  q.setFromEuler(e.set(0, pl.rotY, 0))
  return out.compose(p.set(pl.x, y, pl.z), q, s.setScalar(pl.height))
}

/**
 * 여러 모델(종류)의 조각을 배치대로 찍어, 재질 내용·꼭짓점 모양이 같은 것끼리 지오메트리 하나로 합친다.
 * 종류마다 InstancedMesh 를 따로 쓰면 종류 수만큼 그리기(+그림자)가 나가는데, 합치면 재질 수만큼만 나간다.
 * 바람(인스턴스 자리로 위상을 정한다)을 쓰는 재질에는 쓰지 않는다. 돌려준 재질은 각 묶음의 첫 조각 재질이다 (나머지 재질은 쓰지 않는다)
 */
export function mergePlacements(kinds: { parts: ModelPart[]; placements: Placement[] }[], y = 0): ModelPart[] {
  const buckets = new Map<string, { material: Material; geos: BufferGeometry[] }>()
  const mat = new Matrix4()
  for (const { parts, placements } of kinds) {
    for (const part of parts) {
      const key = `${materialKey(part.material)}|${shape(part.geometry)}`
      let b = buckets.get(key)
      if (!b) buckets.set(key, (b = { material: part.material, geos: [] }))
      for (const pl of placements) b.geos.push(part.geometry.clone().applyMatrix4(placementMatrix(pl, y, mat)))
    }
  }
  const out: ModelPart[] = []
  for (const { material, geos } of buckets.values()) {
    const geometry = geos.length === 1 ? geos[0] : mergeGeometries(geos)
    if (geos.length > 1) for (const g of geos) g.dispose()
    if (!geometry) throw new Error('모델 조각을 합치지 못했다 (꼭짓점 속성이 다르다)')
    geometry.computeBoundingSphere()
    out.push({ geometry, material })
  }
  return out
}

/** 배치대로 인스턴스 행렬을 채운다. y = 바닥에서 띄울 높이 */
export function fillInstances(mesh: InstancedMesh, placements: Placement[], y = 0) {
  placements.forEach((pl, i) => mesh.setMatrixAt(i, placementMatrix(pl, y, m)))
  mesh.count = placements.length
  mesh.instanceMatrix.needsUpdate = true
  // 인스턴스가 섬 곳곳에 흩어져 있어서 경계 구를 다시 잰다 (안 그러면 원점 기준으로 잘려 사라진다)
  mesh.computeBoundingSphere()
}
