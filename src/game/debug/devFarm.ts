import { HERD_PLAN, LIVESTOCK } from '../data/animals'
import { useProgressStore } from '../stores/progressStore'

/**
 * 개발 서버 전용 (npm run dev 에서 주소에 ?devfarm 을 붙였을 때만 App 이 불러온다. 배포본에는 들어가지 않는다).
 * 목장을 지은 상태로 만든다: 가축을 모두 목장에 넣고, 코인 1000 과 밧줄 2 · 양동이 1 을 준다.
 * 무리는 게임에 들어갈 때 저장된 수(penned)로 만들어지므로, 게임에 들어가기 전에 바꿔 둔다
 */
export function applyDevFarm() {
  const s = useProgressStore.getState()
  const penned = Object.fromEntries(LIVESTOCK.map((sp) => [sp, HERD_PLAN.find((p) => p.sp === sp)?.n ?? 0])) as typeof s.penned
  useProgressStore.setState({
    pastureBuilt: true,
    penned,
    coins: Math.max(s.coins, 1000),
    items: { ...s.items, rope: Math.max(s.items.rope, 2), bucket: Math.max(s.items.bucket, 1) },
  })
}
