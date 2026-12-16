import { useGLTF } from '@react-three/drei'
import { useEffect, useMemo } from 'react'
import type { Placement } from '../../logic/decor'
import { Deferred } from '../DeferModels'
import { bakeModel, mergePlacements } from './instancing'

type Props = {
  /** 종류마다 모델 주소와 그 배치 */
  kinds: { url: string; placements: Placement[] }[]
  castShadow?: boolean
}

/**
 * 안 움직이는 여러 종류 모델(나무·바위)을 재질이 같은 것끼리 메시 하나로 합쳐 그린다. 충돌 없음.
 * ModelInstances 는 종류마다 조각마다 InstancedMesh 를 하나씩 써서 종류 수만큼 그리기·그림자 그리기가 나간다.
 * 바람(인스턴스 자리를 쓴다)이 있는 것에는 쓰지 않는다
 */
export function MergedModels(props: Props) {
  return (
    <Deferred>
      <Merged {...props} />
    </Deferred>
  )
}

function Merged({ kinds, castShadow = false }: Props) {
  const gltfs = useGLTF(kinds.map((k) => k.url))
  const parts = useMemo(() => {
    const baked = gltfs.map((g) => bakeModel(g.scene, 0))
    const merged = mergePlacements(kinds.map((k, i) => ({ parts: baked[i], placements: k.placements })))
    // 합친 뒤 안 쓰는 조각(지오메트리는 합칠 때 복제했다)과 재질을 정리한다
    const used = new Set(merged.map((m) => m.material))
    for (const list of baked)
      for (const part of list) {
        part.geometry.dispose()
        if (!used.has(part.material)) part.material.dispose()
      }
    return merged
  }, [gltfs, kinds])
  useEffect(
    () => () => {
      for (const part of parts) {
        part.geometry.dispose()
        part.material.dispose()
      }
    },
    [parts],
  )
  return (
    <>
      {parts.map((part, i) => (
        <mesh key={i} geometry={part.geometry} material={part.material} castShadow={castShadow} receiveShadow />
      ))}
    </>
  )
}
