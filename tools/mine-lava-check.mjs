// 광산 아래층 점검 (헤드리스 Chrome): 깊은 굴의 사다리로 내려가고, 캄캄한 아래층에서 돌로 횃불을 켜고, 광맥을 캐고, 다시 올라오는지.
// 준비: npx vite --port 5190 --strictPort --host 127.0.0.1
// 사용: node tools/mine-lower-check.mjs [게임 주소] [스크린샷 폴더]   (Chrome 자리는 CHROME 환경 변수)
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'

const GAME = process.argv[2] ?? 'http://127.0.0.1:5190'
const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (ok, label) => {
  console.log(ok ? 'OK  ' : 'FAIL', label)
  if (!ok) failed++
}
const consoleErrors = []
// 점검마다 다른 포트 (앞 점검의 브라우저가 덜 꺼졌어도 겹치지 않게)
const PORT = 9300 + Math.floor(Math.random() * 600)

const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'lower-'))}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1000,700', '--no-first-run', 'about:blank'], { stdio: 'ignore' })
let target
for (let i = 0; i < 200 && !target; i++) {
  await wait(200)
  target = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => undefined)
}
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.once('open', r))
let seq = 0
const pending = new Map()
ws.on('message', (raw) => {
  const m = JSON.parse(raw)
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m)
    pending.delete(m.id)
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300))
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(`[exception] ${(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300)}`)
})
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++seq
  pending.set(id, resolve)
  ws.send(JSON.stringify({ id, method, params }))
})
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(`${expression.slice(0, 80)} → ${JSON.stringify(r.result.exceptionDetails).slice(0, 300)}`)
  return r.result?.result?.value
}
const until = async (expression, ms = 60000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await evaluate(expression).catch(() => false)) return true
    await wait(300)
  }
  return false
}
const key = (code) => evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}', key: '${code}', bubbles: true, cancelable: true })), window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}', key: '${code}', bubbles: true })), true`)

await send('Page.enable')
await send('Runtime.enable')
await send('Page.navigate', { url: GAME })
await until(`document.readyState === 'complete'`)
await evaluate(`(async () => {
  const { LOOK_PRESETS } = await import('/src/game/data/characterParts.ts')
  localStorage.setItem('fishing-island-save-v1', JSON.stringify({ state: { look: LOOK_PRESETS[0].look }, version: 2 }))
  localStorage.removeItem('fishing-island-place-v1')
  return true
})()`)
await send('Page.navigate', { url: GAME })
await until(`document.readyState === 'complete'`)
await evaluate(`
window.__mod = async (path) => {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes(path))
  return import(url ?? path)
};
window.__click = (text) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === text)
  if (!b) return false
  b.click()
  return true
};
true`)
await until(`document.body.innerText.includes('혼자 하기')`, 120000)
// 로딩 화면("섬과 마을 사이로 배가 오가는 중…")이 걷힐 때까지 기다린다: 로비 앞에서 한 번, 들어간 뒤 한 번
await until(`!document.body.innerText.includes('배가 오가는 중')`, 240000)
await evaluate(`__click('혼자 하기')`)
await until(`document.body.innerText.includes('WASD')`, 240000)
await wait(1500)
await until(`!document.body.innerText.includes('배가 오가는 중')`, 240000)
await wait(3000)



const document_text = (t) => String(t)

const OUT = process.argv[3]
const shot = async (name) => {
  if (!OUT) return
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(OUT, name), Buffer.from(r.result.data, 'base64'))
}
await evaluate(`(async () => {
  const { useSessionStore } = await __mod('/src/game/stores/sessionStore.ts')
  const { useProgressStore } = await __mod('/src/game/stores/progressStore.ts')
  const { playerRig } = await __mod('/src/game/scene/Player.tsx')
  const meadow = await __mod('/src/game/data/meadow.ts')
  const mine = await __mod('/src/game/data/mine.ts')
  const { mineRig } = await __mod('/src/game/mine/mineRig.ts')
  const actions = await __mod('/src/game/mine/mineActions.ts')
  const { addLookDrag } = await __mod('/src/game/input/pointer.ts')
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  window.__s = {
    meadow, mine, mineRig, actions, useProgressStore,
    session: () => useSessionStore.getState(),
    progress: () => useProgressStore.getState(),
    pos: () => [playerRig.position.x, playerRig.position.y, playerRig.position.z].map((n) => Math.round(n * 100) / 100),
    // 시점을 돌려 (dx, dz) 쪽을 보게 한다 (끌기 감도 0.005 rad/px)
    face: async (dx, dz) => {
      const want = Math.atan2(-dx, -dz)
      for (let i = 0; i < 6; i++) {
        const d = ((playerRig.yaw - want + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI
        if (Math.abs(d) < 0.02) break
        addLookDrag(d / 0.005, 0)
        await sleep(400)
      }
    },
    sleep,
  }
  return true
})()`)
const S = (expr) => evaluate(`(async () => { const s = window.__s; return (${expr}) })()`)

const M = await S('({ ladder: s.mine.LAVA_LADDER, pools: s.mine.LAVA_POOLS, lava: s.mine.MINE_LAVA, lowY: s.mine.LOWER_ARRIVE_Y, lavaY: s.mine.LAVA_ARRIVE_Y, nodes: s.mine.ORE_NODES, ORES: s.mine.ORES })')
const label = async () => String(await evaluate('document.body.innerText'))
const hp = () => S('s.progress().survival.stamina')

// 준비: 금 간 벽은 이미 무너졌고 철 곡괭이를 가졌다. 루비는 없다
await S('s.useProgressStore.setState({ mineWalls: [true], pickTier: 2, items: { ...s.progress().items, ruby: 0 } })')

// 1) 아래층의 용암 굴 사다리 앞: E 안내
await S(`(s.session().requestTeleport([${M.ladder.down[0]}, ${M.ladder.down[1]}, ${M.lowY}]), s.sleep(3000))`)
await S('s.face(1, 0)')
await wait(1200)
check((await S('s.session().nearby?.kind ?? null')) === 'lavaLadderDown', '1) 아래층 동쪽 사다리 앞에서 E 대상 = 용암 굴 사다리')
check((await label()).includes('용암 굴로 내려가기'), '2) 안내 글 "용암 굴로 내려가기"')
await shot('lava-1-ladder-down.png')

// 2) E → 용암 굴
await key('KeyE')
await wait(4000)
const at = await S('s.pos()')
check(Math.abs(at[1] - (M.lava.floorY + 0.9)) < 0.6, `3) E 를 누르면 용암 굴 바닥에 선다 (${at})`)
check(Math.hypot(at[0] - M.ladder.upArrive[0], at[2] - M.ladder.upArrive[1]) < 1, '4) 사다리 옆 닿는 자리에 선다')
check(String(await S('s.session().notice?.text ?? ""')).includes('용암 굴이에요'), '5) 내려오면 용암을 조심하라고 알린다')
const h0 = await hp()
await wait(2500)
check((await hp()) === h0, `6) 닿는 자리에서는 데지 않는다 (${h0})`)
await S('s.face(1, 0)')
await wait(1500)
await shot('lava-2-arrive.png')
await S('s.face(0, 1)')
await wait(1500)
await shot('lava-3-south.png')

// 3) 웅덩이 가장자리 밖에 서면 안 데고, 안에 서면 덴다
const [px, pz, pr] = M.pools[0]
await S(`(s.session().requestTeleport([${px + pr + 1.4}, ${pz}, ${M.lavaY}]), s.sleep(3000))`)
await S('s.face(-1, 0)')
await wait(1500)
await shot('lava-4-pool.png')
const h1 = await hp()
check(h1 === h0, '7) 웅덩이 옆에 서 있으면 데지 않는다')
await S(`(s.session().requestTeleport([${px}, ${pz}, ${M.lavaY}]), s.sleep(4500))`)
const h2 = await hp()
check(h2 < h1, `8) 웅덩이 안에 서면 덴다 (${h1} → ${h2})`)
check(String(await S('s.session().notice?.text ?? ""')).includes('뜨거워'), '9) 처음 데면 알린다')
await S(`(s.session().requestTeleport([${px + pr + 1.4}, ${pz}, ${M.lavaY}]), s.sleep(2500))`)
const h3 = await hp()
await wait(2500)
check((await hp()) >= h3, `10) 나오면 더 데지 않는다 (${h3})`)

// 4) 루비 캐기 (철 곡괭이로 hits / 3 번)
const ruby = M.nodes.findIndex((n) => n.ore === 'ruby')
const r = M.nodes[ruby]
await S(`(s.session().equip('pickaxe'), s.session().requestTeleport([${r.x}, ${r.z - 2.2}, ${M.lavaY}]), s.sleep(3000))`)
await S('s.face(0, 1)')
await wait(1200)
check((await S('s.session().nearby?.kind ?? null')) === 'ore', '11) 루비 광맥 앞에서 E 대상 = 광맥')
await shot('lava-5-ruby.png')
for (let i = 0; i < Math.ceil(M.ORES.ruby.hits / 3) + 1 && (await S('s.progress().items.ruby')) === 0; i++) {
  await S(`s.actions.requestPick(${ruby})`)
  await wait(1500)
}
check((await S('s.progress().items.ruby')) === 1, '12) 루비를 캐서 가방에 1개')

// 4b) 방 동쪽 끝까지 갈 수 있다 (용암 굴은 초원 사각형 밖까지 뻗어 있다: 땅 가장자리로 붙잡히면 x 196 에서 막힌다)
await S(`(s.session().requestTeleport([203.8, -24, ${M.lavaY}]), s.sleep(3500))`)
const east = await S('s.pos()')
check(Math.abs(east[0] - 203.8) < 0.5 && Math.abs(east[2] + 24) < 0.5, `12b) 방 동쪽에 서 있을 수 있다 (${east})`)
await S('s.face(-1, 0.3)')
await wait(1500)
await shot('lava-6-east.png')

// 5) 올라가기
await S(`(s.session().requestTeleport([${M.ladder.up[0]}, ${M.ladder.up[1]}, ${M.lavaY}]), s.sleep(3000))`)
check((await S('s.session().nearby?.kind ?? null')) === 'lavaLadderUp', '13) 용암 굴 사다리 앞에서 E 대상 = 올라가는 사다리')
await key('KeyE')
await wait(4000)
const up = await S('s.pos()')
check(Math.abs(up[1] - (M.lowY - 0.1)) < 0.6 && Math.hypot(up[0] - M.ladder.downArrive[0], up[2] - M.ladder.downArrive[1]) < 1, `14) E 를 누르면 아래층으로 올라온다 (${up})`)
console.log('render', await evaluate('JSON.stringify(window.__render)'))

check(consoleErrors.length === 0, `페이지 오류 없음 ${consoleErrors.slice(0, 3).join(' | ')}`)
ws.close()
proc.kill()
process.exit(failed ? 1 : 0)
