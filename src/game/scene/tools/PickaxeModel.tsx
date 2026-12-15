import { useGLTF } from '@react-three/drei'
import { useEffect, useMemo } from 'react'
import { MeshStandardMaterial, type BufferGeometry, type Mesh } from 'three'
import { pickaxeOf } from '../../data/pickaxe'
import { ASSET } from '../assets'

/** Kenney 곡괭이는 키 0.24. 이만큼 키워 0.72m */
const SCALE = 3
/** 자루 아래쪽을 쥔다 (주먹 아래로 이만큼 나온다) */
const GRIP = 0.14
/** 모델 색 그림(colormap)에서 머리(쇠)는 u 0.34, 자루(나무)는 u 0.59 칸을 쓴다. 이보다 왼쪽이면 머리 */
const HEAD_U = 0.47

/**
 * 삼각형을 자루 → 머리 순서로 다시 늘어놓고 재질 묶음 둘로 나눈다 (0 = 자루, 1 = 머리).
 * 모델은 한 덩어리·한 재질이라, 머리만 등급 색으로 칠하려면 이렇게 갈라야 한다
 */
function splitHead(source: BufferGeometry): BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source.clone()
  const uv = geometry.getAttribute('uv')
  const count = geometry.getAttribute('position').count
  const shaft: number[] = []
  const head: number[] = []
  for (let i = 0; i < count; i += 3) (uv.getX(i) < HEAD_U ? head : shaft).push(i, i + 1, i + 2)
  geometry.setIndex([...shaft, ...head])
  geometry.clearGroups()
  geometry.addGroup(0, shaft.length, 0)
  geometry.addGroup(shaft.length, head.length, 1)
  return geometry
}

// 곡괭이는 손에 들 때 처음 그려진다. 그때 받으면 위쪽 Suspense 까지 비므로 미리 받아 둔다 (작은 파일 하나)
useGLTF.preload(ASSET.pickaxe)

/**
 * 손에 든 곡괭이 (원점이 주먹 가운데, 머리가 위로. 칼처럼 그룹을 x 축으로 기울이면 앞으로 숙여진다).
 * 모델의 머리는 x 쪽으로 뻗어 있어 90° 돌려 앞뒤(z)로 둔다. 내 캐릭터와 다른 사람이 같이 쓴다.
 * tier: 곡괭이 등급 (data/pickaxe). 머리가 그 등급 색이 된다 (돌 = 회색, 구리 = 주황, 철 = 푸른 은빛)
 */
export function PickaxeModel({ tier = 0 }: { tier?: number }) {
  const { scene } = useGLTF(ASSET.pickaxe)
  const head = useMemo(() => new MeshStandardMaterial({ roughness: 0.6, metalness: 0.05 }), [])
  useEffect(() => () => head.dispose(), [head])
  const object = useMemo(() => {
    const o = scene.clone(true)
    o.traverse((c) => {
      const mesh = c as Mesh
      if (!mesh.isMesh || Array.isArray(mesh.material)) return
      mesh.castShadow = true
      mesh.geometry = splitHead(mesh.geometry)
      mesh.material = [mesh.material, head]
    })
    return o
  }, [scene, head])
  useEffect(() => {
    head.color.set(pickaxeOf(tier).color)
  }, [head, tier])
  return <primitive object={object} scale={SCALE} position={[0, -GRIP, 0]} rotation-y={Math.PI / 2} />
}
