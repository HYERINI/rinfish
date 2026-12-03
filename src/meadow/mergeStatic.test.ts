import { describe, expect, it } from 'vitest'
import { Bone, BoxGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from 'three'
import { MERGE_CELL, mergeStaticMeshes } from './mergeStatic'

const box = (x: number, z: number, material: MeshStandardMaterial, parent: Object3D) => {
  const m = new Mesh(new BoxGeometry(1, 1, 1), material)
  m.position.set(x, 0.5, z)
  parent.add(m)
  return m
}
const shown = (root: Object3D) => {
  const out: Mesh[] = []
  root.traverse((o) => {
    let visible = true
    for (let p: Object3D | null = o; p; p = p.parent) visible &&= p.visible
    if ((o as Mesh).isMesh && visible) out.push(o as Mesh)
  })
  return out
}
const triangles = (m: Mesh) => (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3

describe('움직이지 않는 메시 합치기 (mergeStaticMeshes)', () => {
  it('같은 재질·같은 구역의 메시는 하나로 합치고 원래 것은 숨긴다. 삼각형 수와 자리는 그대로', () => {
    const root = new Group()
    const shared = new MeshStandardMaterial({ color: 0x884422 })
    shared.map = null
    const tex = new MeshStandardMaterial({ color: 0xffffff, emissive: 0x111111 })
    const a = box(1, 1, tex, root)
    const b = box(3, 2, tex, root)
    const r = mergeStaticMeshes(root, [])
    expect(r).toEqual({ merged: 1, hidden: 2 })
    expect(a.visible || b.visible).toBe(false)
    const left = shown(root)
    expect(left).toHaveLength(1)
    expect(left[0].material).toBe(tex)
    expect(triangles(left[0])).toBe(24)
    left[0].geometry.computeBoundingBox()
    const bb = left[0].geometry.boundingBox!
    expect([bb.min.x, bb.max.x, bb.min.z, bb.max.z]).toEqual([0.5, 3.5, 0.5, 2.5])
    void shared
  })
  it('색만 있는 재질은 재질이 달라도 색을 정점에 구워 하나로 합친다', () => {
    const root = new Group()
    box(1, 1, new MeshStandardMaterial({ color: 0xff0000, roughness: 0.7 }), root)
    box(2, 1, new MeshStandardMaterial({ color: 0x0000ff, roughness: 0.7 }), root)
    box(3, 1, new MeshStandardMaterial({ color: 0x00ff00, roughness: 0.9 }), root)
    expect(mergeStaticMeshes(root, [])).toEqual({ merged: 1, hidden: 2 })
    const left = shown(root)
    // 거칠기가 다른 하나는 그대로 남는다
    expect(left).toHaveLength(2)
    const merged = left.find((m) => m.name.startsWith('merged:'))!
    expect((merged.material as MeshStandardMaterial).vertexColors).toBe(true)
    const colors = merged.geometry.getAttribute('color')
    expect([colors.getX(0), colors.getZ(0)]).toEqual([1, 0])
    expect([colors.getX(colors.count - 1), colors.getZ(colors.count - 1)]).toEqual([0, 1])
  })
  it('구역이 다르면 따로 합친다 (화면 밖 구역은 안 그리게)', () => {
    const root = new Group()
    const mat = new MeshStandardMaterial({ color: 0x888888 })
    box(1, 1, mat, root)
    box(2, 1, mat, root)
    box(MERGE_CELL + 1, 1, mat, root)
    box(MERGE_CELL + 2, 1, mat, root)
    expect(mergeStaticMeshes(root, [])).toEqual({ merged: 2, hidden: 4 })
  })
  it('움직이는 것(문·표적·줍는 것), 뼈대 달린 모델, 투명한 것, 그림자 설정이 다른 것은 건드리지 않는다', () => {
    const root = new Group()
    const mat = new MeshStandardMaterial({ color: 0x888888 })
    box(1, 1, mat, root)
    box(2, 1, mat, root)
    const door = new Group()
    root.add(door)
    const panel = box(3, 1, mat, door)
    const npc = new Group()
    root.add(npc)
    npc.add(new Bone())
    const hat = box(4, 1, mat, npc)
    const glass = box(5, 1, new MeshStandardMaterial({ color: 0x888888, transparent: true, opacity: 0.4 }), root)
    const noShadow = box(6, 1, mat, root)
    for (const m of shown(root)) m.castShadow = m !== noShadow
    expect(mergeStaticMeshes(root, [door])).toEqual({ merged: 1, hidden: 2 })
    expect([panel.visible, hat.visible, glass.visible, noShadow.visible]).toEqual([true, true, true, true])
  })
  it('부모가 돌아가 있거나 커져 있어도 보이던 자리 그대로 합친다', () => {
    const root = new Group()
    const mat = new MeshStandardMaterial({ color: 0x888888 })
    const g = new Group()
    g.position.set(10, 0, 4)
    g.rotation.y = Math.PI / 2
    g.scale.setScalar(2)
    root.add(g)
    box(1, 0, mat, g)
    box(1, 0, mat, root)
    mergeStaticMeshes(root, [])
    const merged = shown(root).find((m) => m.name.startsWith('merged:'))!
    merged.geometry.computeBoundingBox()
    const bb = merged.geometry.boundingBox!
    // g 안의 상자: (1, 0.5, 0) 을 2배 → (2, 1, 0), y 로 90° → (0, 1, -2), 옮겨서 (10, 1, 2). 한 변 2m
    expect(bb.max.x).toBeCloseTo(11)
    expect(bb.max.z).toBeCloseTo(3)
    expect(bb.max.y).toBeCloseTo(2)
  })
})
