import { describe, expect, it } from 'vitest'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { GEM_LOOK, gemCluster, gemMaterial } from './oreGems'

/** 가로 4, 높이 2, 세로 2 짜리 상자 바위 (원점이 비켜 있다: 실제 모델처럼) */
function rock() {
  const g = new Group()
  const m = new Mesh(new BoxGeometry(4, 2, 2), new MeshBasicMaterial())
  m.position.set(10, 5, -3)
  g.add(m)
  return g
}

describe('광맥 결정 (gemCluster)', () => {
  it('결정은 바위 표면에 붙는다: 높이를 맞춘 좌표에서 바위 상자 가까이에만 있다', () => {
    // 높이 2 → 1 로 줄이면 바위는 가로 ±1, 높이 0~1, 세로 ±0.5
    const g = gemCluster(rock(), 1, 'ruby', 3)!
    expect(g).not.toBeNull()
    const p = g.getAttribute('position')
    expect(p.count).toBeGreaterThan(GEM_LOOK.ruby.count * 30)
    const reach = GEM_LOOK.ruby.size[1] * 1.6
    for (let i = 0; i < p.count; i++) {
      expect(Math.abs(p.getX(i))).toBeLessThan(1 + reach)
      expect(p.getY(i)).toBeGreaterThan(-0.4)
      expect(p.getY(i)).toBeLessThan(1 + reach)
      expect(Math.abs(p.getZ(i))).toBeLessThan(0.5 + reach)
    }
    // 결정마다 밝기가 조금씩 다르다
    const shade = g.getAttribute('aShade')
    expect(new Set(Array.from(shade.array as Float32Array)).size).toBeGreaterThan(3)
  })
  it('같은 번호면 늘 같은 모양, 다른 번호면 다른 모양', () => {
    const a = gemCluster(rock(), 1.9, 'gold', 5)!
    const b = gemCluster(rock(), 1.9, 'gold', 5)!
    const c = gemCluster(rock(), 1.9, 'gold', 6)!
    expect(Array.from(a.getAttribute('position').array.slice(0, 30))).toEqual(Array.from(b.getAttribute('position').array.slice(0, 30)))
    expect(Array.from(a.getAttribute('position').array.slice(0, 30))).not.toEqual(Array.from(c.getAttribute('position').array.slice(0, 30)))
  })
  it('광석마다 생김새가 다르다 (같은 번호라도 꼭짓점 수가 다르다)', () => {
    const counts = (['copper', 'iron', 'silver', 'ruby'] as const).map((ore) => gemCluster(rock(), 1.9, ore, 2)!.getAttribute('position').count)
    expect(new Set(counts).size).toBeGreaterThan(2)
  })
  it('바위가 비어 있으면 null', () => {
    expect(gemCluster(new Group(), 1, 'iron', 1)).toBeNull()
  })
  it('재질은 광석마다 하나만 만든다', () => {
    expect(gemMaterial('ruby')).toBe(gemMaterial('ruby'))
    expect(gemMaterial('ruby')).not.toBe(gemMaterial('gold'))
  })
})
