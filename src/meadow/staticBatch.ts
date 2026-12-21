import { BufferAttribute, Material, Matrix4, Mesh, type BufferGeometry, type MeshStandardMaterial, type Object3D } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** 합치는 구역 한 변 (m). 한 덩어리로 합치면 화면 밖 판정이 통째로라, 구역마다 따로 합쳐 멀리 있는 건 여전히 안 그린다 */
export const BATCH_CELL = 24

/** 꼭짓점 속성 모양 (같아야 합칠 수 있다) */
export function shape(g: BufferGeometry): string {
  const attrs = Object.keys(g.attributes)
    .sort()
    .map((k) => {
      const a = g.attributes[k]
      return `${k}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`
    })
  return `${attrs.join(',')}|${g.index ? 'i' : 'n'}|${Object.keys(g.morphAttributes).length}`
}

/**
 * 재질 내용 (같으면 같은 재질로 본다). 객체마다 새로 만든 재질이라도 색·설정·그림이 같으면 같은 문자열.
 * noColor: 바탕색(color)은 빼고 견준다 (색만 다른 재질을 한 재질로 합칠 때)
 */
const matKeys = new WeakMap<Material, string>()
const matKeysNoColor = new WeakMap<Material, string>()
const SKIP = new Set(['uuid', 'name', 'id', 'version', 'userData', 'uniforms', '_listeners'])
export function materialKey(m: Material, noColor = false): string {
  const cache = noColor ? matKeysNoColor : matKeys
  let k = cache.get(m)
  if (k !== undefined) return k
  // 셰이더를 고쳐 쓰는 재질(onBeforeCompile)은 내용으로 비교할 수 없어 그 재질 객체끼리만
  if (m.onBeforeCompile !== Material.prototype.onBeforeCompile) {
    cache.set(m, m.uuid)
    return m.uuid
  }
  const parts = [m.type]
  for (const [name, v] of Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (SKIP.has(name) || typeof v === 'function' || (noColor && name === 'color')) continue
    if (v === null || typeof v !== 'object') parts.push(`${name}=${String(v)}`)
    else if ('uuid' in v) parts.push(`${name}=#${(v as { uuid: string }).uuid}`) // 그림(텍스처)은 같은 그림이어야
    else if ('getHexString' in v) parts.push(`${name}=${(v as { getHexString(): string }).getHexString()}`)
    else if ('toArray' in v) parts.push(`${name}=${(v as { toArray(): number[] }).toArray().join(',')}`)
    else parts.push(`${name}=${JSON.stringify(v)}`)
  }
  k = parts.join(';')
  cache.set(m, k)
  return k
}

/**
 * 바탕색만 다른 재질끼리 한 재질로 합칠 수 있나: 그림 없는 표준 재질이고, 꼭짓점 색을 아직 안 쓴다.
 * 이런 재질은 바탕색을 꼭짓점마다 적어 두고(color 속성) 흰 재질 하나로 그려도 화면이 같다 (바탕색 × 꼭짓점 색)
 */
function tintable(m: Mesh, mat: Material): mat is MeshStandardMaterial {
  const s = mat as MeshStandardMaterial
  return s.isMeshStandardMaterial === true && !s.map && !s.vertexColors && !m.geometry.attributes.color && mat.onBeforeCompile === Material.prototype.onBeforeCompile
}

const shownIn = (o: Object3D, root: Object3D) => {
  for (let p: Object3D | null = o; p && p !== root; p = p.parent) if (!p.visible) return false
  return true
}

/**
 * 안 움직이는 물체를 재질(내용이 같으면 같은 재질)·그림자 설정·구역(BATCH_CELL)이 같은 것끼리 메시 하나로 합친다 (나무·울타리처럼 같은 모델을 여러 번 놓은 것이 한 번에 그려진다).
 * 그림 없는 재질은 바탕색이 달라도 같이 합친다: 색을 꼭짓점에 적고 흰 재질 하나로 그린다 (집마다 색이 다른 벽·가구가 구역마다 한 번에 그려진다).
 * 원본은 숨기기만 한다 (충돌·피격 목록이 원본을 그대로 쓴다). 합친 메시는 root 바로 아래 (root 좌표).
 * 빼는 것: exclude 물체와 그 아래(문·따는 것·표적처럼 움직이거나 숨는 것), 묶음(InstancedMesh)·뼈대·투명·여러 재질·숨은·뒤집힌 물체.
 * 만든 합친 메시 수를 돌려준다
 */
export function batchStatic(root: Object3D, exclude: Object3D[]): number {
  const skip = new Set<Object3D>()
  for (const e of exclude) e.traverse((o) => skip.add(o))
  root.updateMatrixWorld(true)
  const toRoot = new Matrix4().copy(root.matrixWorld).invert()
  const buckets = new Map<string, Mesh[]>()
  root.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh || skip.has(m) || (m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh || (m as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) return
    const mat = m.material
    if (Array.isArray(mat) || mat.transparent || !shownIn(m, root)) return
    // 거울처럼 뒤집힌 물체는 꼭짓점만 옮기면 앞뒷면이 바뀌어 빼 둔다
    if (m.matrixWorld.determinant() < 0) return
    m.geometry.computeBoundingSphere()
    const c = m.geometry.boundingSphere!.center.clone().applyMatrix4(m.matrixWorld).applyMatrix4(toRoot)
    const cell = `${Math.floor(c.x / BATCH_CELL)},${Math.floor(c.z / BATCH_CELL)}`
    const look = tintable(m, mat) ? `tint:${materialKey(mat, true)}` : materialKey(mat)
    const key = `${look}|${m.castShadow}|${m.receiveShadow}|${shape(m.geometry)}|${cell}`
    const list = buckets.get(key) ?? []
    list.push(m)
    buckets.set(key, list)
  })
  /** 색을 꼭짓점으로 옮긴 흰 재질 (색 뺀 내용마다 하나: 구역이 달라도 같은 재질 객체를 쓴다) */
  const tinted = new Map<string, Material>()
  let made = 0
  for (const list of buckets.values()) {
    if (list.length < 2) continue
    const first = list[0].material as Material
    const tint = tintable(list[0], first)
    const geos = list.map((m) => {
      const g = m.geometry.clone().applyMatrix4(new Matrix4().multiplyMatrices(toRoot, m.matrixWorld))
      if (tint) {
        // 재질 색은 계산용(선형) 값으로 들어 있고 꼭짓점 색도 선형으로 읽히므로 그대로 적는다
        const { r, g: green, b } = (m.material as MeshStandardMaterial).color
        const colors = new Float32Array(g.attributes.position.count * 3)
        for (let i = 0; i < colors.length; i += 3) {
          colors[i] = r
          colors[i + 1] = green
          colors[i + 2] = b
        }
        g.setAttribute('color', new BufferAttribute(colors, 3))
      }
      return g
    })
    const merged = mergeGeometries(geos)
    for (const g of geos) g.dispose()
    if (!merged) continue
    let material = first
    if (tint) {
      const k = materialKey(first, true)
      let white = tinted.get(k)
      if (!white) {
        white = first.clone()
        ;(white as MeshStandardMaterial).color.setRGB(1, 1, 1)
        white.vertexColors = true
        tinted.set(k, white)
      }
      material = white
    }
    const batch = new Mesh(merged, material)
    batch.name = 'static-batch'
    batch.castShadow = list[0].castShadow
    batch.receiveShadow = list[0].receiveShadow
    root.add(batch)
    for (const m of list) m.visible = false
    made++
  }
  return made
}
