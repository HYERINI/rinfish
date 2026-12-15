import { createContext, Suspense, useContext, type ReactNode } from 'react'

/** null: 미루는 구역 밖 (평소처럼 바로 그린다). false/true: 미루는 구역 안에서 아직/이제 불러도 되는지 */
const Ready = createContext<boolean | null>(null)

/**
 * 안의 모델(glb)을 ready 가 될 때까지 받지도 그리지도 않는다. 충돌체·E 감지 상자 같은 나머지는 그대로 바로 있다.
 * 첫 로딩 화면이 지금 안 보이는 곳(다른 땅의 시설, 땅속 광산)의 모델까지 기다리지 않게 쓴다
 */
export function DeferModels({ ready, children }: { ready: boolean; children: ReactNode }) {
  return <Ready.Provider value={ready}>{children}</Ready.Provider>
}

/**
 * 모델 하나를 감싼다. 미루는 구역 안이면 ready 전엔 비워 두고, 뒤에 받는 동안엔 이 모델만 비운다
 * (받는 동안 위쪽 Suspense 까지 올라가 시설 전체·충돌체가 잠깐 빠지지 않게)
 */
export function Deferred({ children }: { children: ReactNode }) {
  const ready = useContext(Ready)
  if (ready === null) return <>{children}</>
  return ready ? <Suspense fallback={null}>{children}</Suspense> : null
}
