import { Game } from './game/Game'
import { readHubEntry, readHubToken, withoutHubToken } from './game/logic/hubParams'
import { startCloud } from './game/net/cloudBoot'
import { holdTabLock } from './game/net/tabLock'
import { TabGate } from './game/ui/TabGate'

/** 이번 탭 저장소. 막혀 있으면(사생활 보호 등) 없이 간다 */
function tabStorage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

// 팀 허브 로비는 이 페이지로 이동시키며 hub_return·hub_name·hub_room 을 붙인다 (docs/hub/game-entry-contract.md, v4)
const hub = readHubEntry(window.location.search, tabStorage())
// 로그인한 사람에게 붙는 hub_token: 읽자마자 주소창에서 지우고, 방 서버에만 보내 확인받는다 (cloudBoot). 틀렸거나 없으면 손님
const hubToken = readHubToken(window.location.search)
const cleanHref = withoutHubToken(window.location.href)
if (cleanHref) window.history.replaceState(window.history.state, '', cleanHref)

// 개발 서버에서만: 주소에 ?devfarm 을 붙이면 목장을 지은 상태로 시작한다 (debug/devFarm)
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('devfarm')) void import('./game/debug/devFarm').then((m) => m.applyDevFarm())

// 한 브라우저에서 게임 탭은 하나만. 잠금을 잡은 탭만 진행을 서버와 맞추기 시작한다 (방 서버가 없으면 아무것도 안 한다)
const tabLock = holdTabLock(typeof navigator === 'undefined' ? undefined : navigator.locks).then((ok) => {
  if (ok) startCloud(hubToken)
  return ok
})

export default function App() {
  return (
    <TabGate lock={tabLock}>
      <Game
        hub={{ name: hub.name, room: hub.room }}
        // 복귀 주소는 고치지 않고 그대로 이동한다. 허브 없이 열면 돌아가기 버튼이 없다
        onExit={hub.back ? () => window.location.assign(hub.back!) : undefined}
        onFinish={(result) => console.log('[dev] onFinish 호출됨', result)}
      />
    </TabGate>
  )
}
