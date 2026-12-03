import { describe, expect, it } from 'vitest'
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial, Vector3, type Object3D } from 'three'
import { batchStatic, BATCH_CELL } from './staticBatch'

const mat = new MeshStandardMaterial()
function box(x: number, z: number, m = mat) {
  const b = new Mesh(new BoxGeometry(1, 1, 1), m)
  b.position.set(x, 0.5, z)
  b.castShadow = true
  return b
}
const drawn = (g: Object3D) => {
  const out: Mesh[] = []
  g.traverseVisible((o) => (o as Mesh).isMesh && out.push(o as Mesh))
  return out
}
function worldVerts(meshes: Mesh[]) {
  const vs: Vector3[] = []
  for (const m of meshes) {
    m.updateWorldMatrix(true, false)
    const p = m.geometry.attributes.position
    for (let i = 0; i < p.count; i++) vs.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld))
  }
  return vs.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z)
}

describe('batchStatic (안 움직이는 물체를 재질·구역별로 합쳐 한 번에 그리기)', () => {
  it('같은 재질·같은 구역 물체는 하나로 합치고 원본은 숨긴다. 그린 모양은 그대로', () => {
    const g = new Group()
    const a = box(1, 1)
    const parent = new Group()
    parent.position.set(2, 0, 0)
    parent.rotation.y = 0.5
    parent.add(box(0, 2))
    g.add(a, parent)
    const before = worldVerts(drawn(g))
    const merged = batchStatic(g, [])
    expect(merged).toBe(1)
    const after = drawn(g)
    expect(after.length).toBe(1)
    expect(after[0].castShadow).toBe(true)
    expect(a.visible).toBe(false)
    const v = worldVerts(after)
    expect(v.length).toBe(before.length)
    v.forEach((p, i) => expect(p.distanceTo(before[i])).toBeLessThan(1e-5))
  })

  it('재질 객체가 달라도 내용(색·설정·그림)이 같으면 합친다', () => {
    const g = new Group()
    g.add(box(0, 0, new MeshStandardMaterial({ color: 0xff0000 })), box(1, 0, new MeshStandardMaterial({ color: 0xff0000 })), box(2, 0, new MeshStandardMaterial({ color: 0x00ff00 })))
    batchStatic(g, [])
    expect(drawn(g).length).toBe(2)
  })

  it('재질이 다르거나 그림자 설정이 다르거나 구역이 다르면 따로', () => {
    const g = new Group()
    const noShadow = box(2, 0)
    noShadow.castShadow = false
    g.add(box(0, 0), box(1, 0), box(0, 1, new MeshStandardMaterial({ color: 0x123456 })), noShadow, box(BATCH_CELL * 2, 0), box(BATCH_CELL * 2 + 1, 0))
    batchStatic(g, [])
    // [0,0]+[1,0] 하나, 다른 재질 1, 그림자 없는 것 1, 먼 구역 둘이 하나 = 4
    expect(drawn(g).length).toBe(4)
  })

  it('빼라고 한 물체(문·따는 것·표적)와 그 아래, 묶음·투명·숨은 물체는 건드리지 않는다', () => {
    const g = new Group()
    const door = new Group()
    door.add(box(0, 0), box(0.5, 0))
    const glass = box(1, 0, new MeshStandardMaterial({ transparent: true, opacity: 0.5 }))
    const glass2 = box(1.5, 0, glass.material as MeshStandardMaterial)
    const hidden = box(2, 0)
    hidden.visible = false
    const inst = new InstancedMesh(new BoxGeometry(), mat, 2)
    g.add(door, glass, glass2, hidden, inst, box(3, 0))
    expect(batchStatic(g, [door])).toBe(0)
    expect(door.children.every((c) => c.visible)).toBe(true)
    expect(glass.visible && glass2.visible && inst.visible).toBe(true)
    expect(hidden.visible).toBe(false)
  })
})
