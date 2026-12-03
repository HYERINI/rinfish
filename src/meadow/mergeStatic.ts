import { BufferAttribute, Color, FrontSide, Matrix4, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry, type Material, type Object3D } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** 합치는 구역 한 칸의 한 변(m). 구역마다 따로 합쳐야 화면 밖 구역은 통째로 안 그린다 (하나로 다 합치면 초원 전체를 늘 그린다) */
export const MERGE_CELL = 24

type Bucket = { material: Material; plain: boolean; castShadow: boolean; receiveShadow: boolean; meshes: Mesh[] }

const center = new Vector3()
const rel = new Matrix4()
const inv = new Matrix4()
const tint = new Color()

/** 색만 있는 재질인가 (그림·빛남·투명 없음): 이런 것은 재질이 달라도 색을 정점에 구워 한 재질로 합칠 수 있다 */
function isPlain(m: Material): m is MeshStandardMaterial {
  const s = m as MeshStandardMaterial
  return (
    s.isMeshStandardMaterial === true &&
    !s.map && !s.normalMap && !s.emissiveMap && !s.alphaMap && !s.roughnessMap && !s.metalnessMap &&
    s.emissive.getHex() === 0 && !s.transparent && s.opacity === 1 && s.alphaTest === 0 && !s.vertexColors && s.side === FrontSide && !s.wireframe
  )
}

/** 합칠 수 있는 메시인가: 보이는 보통 메시, 재질 하나, 투명하지 않음 */
function mergeable(o: Object3D): o is Mesh<BufferGeometry, Material> {
  const m = o as Mesh
  if (!m.isMesh || !m.visible) return false
  if ((m as { isInstancedMesh?: boolean }).isInstancedMesh || (m as { isSkinnedMesh?: boolean }).isSkinnedMesh || (m as { isBatchedMesh?: boolean }).isBatchedMesh) return false
  if (Array.isArray(m.material)) return false
  if (m.material.transparent || m.material.alphaTest > 0) return false
  const g = m.geometry
  return !!g.getAttribute('position') && !!g.getAttribute('normal') && Object.keys(g.morphAttributes).length === 0
}

/**
 * 움직이지 않는 메시들을 구역(MERGE_CELL)·재질별로 하나씩으로 합친다 (배칭). 원래 메시는 숨긴다 (지우지 않는다: 은지 코드의 목록이 가리키고 있다).
 * 드로우 콜은 "보이는 물체 × 재질" 만큼 나가는데, 초원은 벽 한 장·지붕 한 조각·상자 하나가 저마다 물체라 수백 번이었다. 그림자 그리기도 같은 수만큼 한 번 더 나간다.
 * - dynamic: 움직이거나 켜고 끄는 것 (문, 표적, 줍는 것). 그 아래 메시는 건드리지 않는다. 뼈대 달린 모델(주민)도 통째로 뺀다
 * - 같은 재질을 쓰는 것끼리 합친다. 색만 있는 재질(상자들)은 재질이 달라도 색을 정점에 구워 거칠기별로 한 재질로 합친다
 * - 뒤집힌(거울상) 메시, 속성이 안 맞아 못 합치는 묶음은 그대로 둔다
 * root 의 자식으로 붙인다. 돌려주는 값: 합친 메시 수와 숨긴 메시 수
 */
export function mergeStaticMeshes(root: Object3D, dynamic: Object3D[]): { merged: number; hidden: number } {
  root.updateMatrixWorld(true)
  inv.copy(root.matrixWorld).invert()
  const skip = new Set<Object3D>(dynamic)
  // 뼈대 달린 모델: root 바로 아래 조상까지 통째로 뺀다 (손에 든 물건처럼 뼈에 붙은 메시도 같이 움직인다)
  root.traverse((o) => {
    if (!(o as { isSkinnedMesh?: boolean }).isSkinnedMesh && !(o as { isBone?: boolean }).isBone) return
    let top = o
    while (top.parent && top.parent !== root) top = top.parent
    skip.add(top)
  })
  const buckets = new Map<string, Bucket>()
  const visit = (o: Object3D) => {
    if (skip.has(o) || !o.visible) return
    if (mergeable(o)) {
      rel.multiplyMatrices(inv, o.matrixWorld)
      if (rel.determinant() > 0) {
        center.setFromMatrixPosition(rel)
        const cell = `${Math.floor(center.x / MERGE_CELL)},${Math.floor(center.z / MERGE_CELL)}`
        const plain = isPlain(o.material)
        const mat = o.material as MeshStandardMaterial
        const kind = plain ? `plain:${mat.roughness}:${mat.metalness}:${mat.flatShading}` : o.material.uuid
        const key = `${cell}|${kind}|${o.castShadow}|${o.receiveShadow}`
        let b = buckets.get(key)
        if (!b) buckets.set(key, (b = { material: o.material, plain, castShadow: o.castShadow, receiveShadow: o.receiveShadow, meshes: [] }))
        b.meshes.push(o)
      }
    }
    for (const c of o.children) visit(c)
  }
  for (const c of root.children) visit(c)

  let merged = 0
  let hidden = 0
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue
    const parts = b.meshes.map((m) => {
      // 색만 있는 묶음은 위치·법선·색만, 재질을 같이 쓰는 묶음은 가진 속성 그대로 (서로 다르면 mergeGeometries 가 null 을 준다)
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(rel.multiplyMatrices(inv, m.matrixWorld))
      if (b.plain) {
        for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name)
        tint.copy((m.material as MeshStandardMaterial).color)
        const n = g.getAttribute('position').count
        const colors = new Float32Array(n * 3)
        for (let i = 0; i < n; i++) tint.toArray(colors, i * 3)
        g.setAttribute('color', new BufferAttribute(colors, 3))
      }
      return g
    })
    const geometry = mergeGeometries(parts, false)
    for (const g of parts) g.dispose()
    if (!geometry) continue
    let material = b.material
    if (b.plain) {
      const src = b.material as MeshStandardMaterial
      material = new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: src.roughness, metalness: src.metalness, flatShading: src.flatShading })
    }
    const mesh = new Mesh(geometry, material)
    mesh.name = `merged:${b.meshes[0].name || 'mesh'}×${b.meshes.length}`
    mesh.castShadow = b.castShadow
    mesh.receiveShadow = b.receiveShadow
    root.add(mesh)
    for (const m of b.meshes) m.visible = false
    merged++
    hidden += b.meshes.length
  }
  return { merged, hidden }
}
