import { CylinderCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import type { TreeKind } from '../../data/decor'
import type { Placement } from '../../logic/decor'
import { TRUNK_RADIUS_PER_HEIGHT } from '../../logic/decorLayout'
import { TREE_URL } from './decorAssets'
import { MergedModels } from './MergedModels'

type Tree = Placement & { kind: TreeKind }

/** 나무: 모든 종류를 재질별로 합쳐 그리고, 밑동에만 가는 원기둥 콜라이더를 둔다 (가지·잎은 지나갈 수 있다) */
export function Trees({ trees }: { trees: Tree[] }) {
  const kinds = useMemo(() => (Object.keys(TREE_URL) as TreeKind[]).map((kind) => ({ url: TREE_URL[kind], placements: trees.filter((t) => t.kind === kind) })).filter((k) => k.placements.length > 0), [trees])
  return (
    <>
      {/* 종류가 달라도 재질(나무껍질·잎 색)이 같으면 한 번에 그린다 */}
      <MergedModels kinds={kinds} castShadow />
      <RigidBody type="fixed" colliders={false}>
        {trees.map((t) => (
          <CylinderCollider key={`${t.x},${t.z}`} args={[1, t.height * TRUNK_RADIUS_PER_HEIGHT]} position={[t.x, 1, t.z]} />
        ))}
      </RigidBody>
    </>
  )
}
