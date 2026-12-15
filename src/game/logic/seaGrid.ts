/**
 * 바다 격자. 카메라를 따라다니는 판 하나를 가까운 곳은 촘촘하게, 먼 곳은 성기게 나눈다.
 * 가로·세로 줄을 같은 간격표로 긋기 때문에(줄이 끝에서 끝까지 이어진다) 간격이 바뀌는 자리에도 틈이 생기지 않는다
 */
export const SEA_GRID = {
  /** 가장 촘촘한 칸 (m). 찌·배가 물결을 따라가는 가까운 바다 */
  fine: 1.5,
  /** 카메라에서 이 거리(m)까지 fine 칸 */
  fineHalf: 36,
  /** 그 바깥 칸 (m) */
  mid: 3,
  /** 카메라에서 이 거리(m)까지 mid 칸. 이보다 먼 곳은 물결을 그리지 않는다 (평평) */
  midHalf: 78,
  /** 평평한 먼 바다의 칸 (m). 바다 끝까지 덮는다 */
  far: [6, 12, 24, 48, 96, 192],
  /** 물결이 이 거리(m)부터 낮아져서 */
  waveFadeStart: 50,
  /** 이 거리(m)에서 완전히 평평해진다. midHalf 보다 작아야 성긴 칸에 물결이 남지 않는다 */
  waveFadeEnd: 76,
} as const

/** 판을 이 간격(m)으로만 옮긴다. 물결이 있는 칸(fine·mid)의 꼭짓점이 늘 같은 자리에 놓여 걸을 때 물결이 튀지 않는다 */
export const SEA_SNAP = SEA_GRID.mid

/** 한 축의 줄 자리 (가운데 0, 작은 값부터). 가로·세로에 똑같이 쓴다 */
export function seaAxis(): number[] {
  const g = SEA_GRID
  const half: number[] = []
  for (let v = g.fine; v <= g.fineHalf; v += g.fine) half.push(v)
  for (let v = g.fineHalf + g.mid; v <= g.midHalf; v += g.mid) half.push(v)
  let edge = g.midHalf
  for (const step of g.far) half.push((edge += step))
  return [...half.map((v) => -v).reverse(), 0, ...half]
}

/** 카메라 자리를 격자 간격에 맞춘다 */
export function snapSea(v: number): number {
  return Math.round(v / SEA_SNAP) * SEA_SNAP
}
