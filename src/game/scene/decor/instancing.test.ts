import { BoxGeometry, Matrix4, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { Placement } from '../../logic/decor'
import { mergePlacements, placementMatrix, type ModelPart } from './instancing'

const at = (x: number, z: number, height = 1, rotY = 0): Placement => ({ x, z, height, rotY, variant: 0 })
const mat = (color: string) => new MeshStandardMaterial({ color, flatShading: true })
const strip = (g: ModelPart['geometry']) => {
  g.deleteAttribute('uv')
  return g
}

describe('mergePlacements', () => {
  it('종류가 달라도 재질 내용이 같으면 하나로 합치고, 다른 재질은 따로 둔다', () => {
    const bark = '#a8714f'
    const kindA = [
      { geometry: strip(new BoxGeometry(1, 1, 1)), material: mat(bark) },
      { geometry: strip(new SphereGeometry(1, 4, 4)), material: mat('#5bb04a') },
    ]
    const kindB = [{ geometry: strip(new BoxGeometry(1, 2, 1)), material: mat(bark) }]
    const out = mergePlacements([
      { parts: kindA, placements: [at(0, 0), at(10, 0)] },
      { parts: kindB, placements: [at(-5, 3)] },
    ])
    expect(out).toHaveLength(2)
    const boxVerts = kindA[0].geometry.attributes.position.count
    const trunk = out.find((p) => p.material === kindA[0].material)!
    expect(trunk.geometry.attributes.position.count).toBe(boxVerts * 3)
    const leaves = out.find((p) => p.material === kindA[1].material)!
    expect(leaves.geometry.attributes.position.count).toBe(kindA[1].geometry.attributes.position.count * 2)
  })

  it('꼭짓점이 배치 자리·돌림·키대로 옮겨진다 (InstancedMesh 와 같은 변환)', () => {
    const part = { geometry: strip(new BoxGeometry(1, 1, 1)), material: mat('#fff') }
    const pl = at(4, -2, 3, Math.PI / 2)
    const [merged] = mergePlacements([{ parts: [part], placements: [pl] }], 0.5)
    const want = new Vector3().fromBufferAttribute(part.geometry.attributes.position, 0).applyMatrix4(placementMatrix(pl, 0.5, new Matrix4()))
    const got = new Vector3().fromBufferAttribute(merged.geometry.attributes.position, 0)
    expect(got.distanceTo(want)).toBeLessThan(1e-6)
    expect(merged.geometry.boundingSphere).not.toBeNull()
  })
})
