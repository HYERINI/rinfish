// 마을 대장간 점검 (헤드리스 Chrome): 대장간 앞에서 E 로 창이 열리고, 광석과 코인이 있으면 곡괭이가 강화되고, 등급에 따라 캘 수 있는 광석이 달라지는지.
// 준비: npx vite --port 5190 --strictPort --host 127.0.0.1
// 사용: node tools/smithy-check.mjs [게임 주소] [스크린샷 폴더]   (Chrome 자리는 CHROME 환경 변수)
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

const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'smithy-'))}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1000,700', '--no-first-run', 'about:blank'], { stdio: 'ignore' })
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

// 1) 대장간 앞 (분수 쪽 = 세계 +x 로 1.9m): E 안내가 뜬다
const at = await S('s.meadow.toWorld(...s.meadow.MEADOW_SMITHY.at)')
await S(`(s.session().requestTeleport([${at[0] + 1.9}, ${at[1]}]), s.sleep(3000))`)
await S('s.face(-1, 0)')
await wait(1500)
const here = await S('s.pos()')
check(Math.abs(here[0] - (at[0] + 1.9)) < 0.5 && Math.abs(here[2] - at[1]) < 0.5, `1) 대장간 앞에 설 수 있다 (${here})`)
check((await S('s.session().nearby?.kind ?? null')) === 'smithy', '2) 대장간 앞에서 E 안내가 뜬다')
check(document_text(await evaluate('document.body.innerText')).includes('대장간 (도구 강화)'), '3) 안내 글 "대장간 (도구 강화)"')
await shot('1-smithy.png')
// 작업대를 뚫고 지나가지 못한다 (작업대 한가운데로 옮기면 밀려난다)
await S(`(s.session().requestTeleport([${at[0]}, ${at[1]}]), s.sleep(1500))`)
const inside = await S('s.pos()')
check(Math.hypot(inside[0] - at[0], inside[2] - at[1]) > 0.4 || inside[1] > 1.5, `4) 작업대 자리에는 설 수 없다 (${inside})`)
await S(`(s.session().requestTeleport([${at[0] + 1.9}, ${at[1]}]), s.sleep(2000))`)

// 2) E → 강화 창. 재료가 없으면 강화 버튼이 막혀 있다
await key('KeyE')
await wait(1000)
check((await S('s.session().mode')) === 'smith', '5) E 를 누르면 강화 창이 열린다')
const text = () => evaluate('document.body.innerText')
check((await text()).includes('구리 곡괭이') && (await text()).includes('철 곡괭이'), '6) 곡괭이 세 등급이 보인다')
await shot('2-panel-empty.png')
const button = () => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('강화하기')); return b ? { disabled: b.disabled, text: b.textContent } : null })()`)
const b0 = await button()
check(b0 && b0.disabled === true, `7) 재료가 없으면 강화 버튼이 막혀 있다 (${JSON.stringify(b0)})`)

// 3) 광석과 코인을 주면 강화된다
await S('s.useProgressStore.setState({ coins: 500, items: { ...s.progress().items, stone: 10, copper: 9, iron: 5 } })')
await wait(500)
const b1 = await button()
check(b1 && b1.disabled === false, `8) 재료가 있으면 강화 버튼이 열린다 (${JSON.stringify(b1)})`)
await evaluate(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('강화하기')).click(), true`)
await wait(600)
const p1 = await S('[s.progress().pickTier, s.progress().coins, s.progress().items.stone, s.progress().items.copper]')
check(p1.join() === '1,400,4,6', `9) 구리 곡괭이가 되고 돌 6 · 구리 3 · 100 코인이 빠진다 (${p1})`)
await shot('3-panel-copper.png')
// 철 곡괭이 카드를 골라 한 번 더
await evaluate(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('철 곡괭이')).click(), true`)
await wait(400)
await evaluate(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('강화하기')).click(), true`)
await wait(600)
const p2 = await S('[s.progress().pickTier, s.progress().coins, s.progress().items.copper, s.progress().items.iron]')
check(p2.join() === '2,100,1,0', `10) 철 곡괭이가 되고 구리 5 · 철 5 · 300 코인이 빠진다 (${p2})`)
const b2 = await button()
check(b2 === null, '11) 가장 높은 등급이면 강화 버튼이 "이미 가지고 있어요" 로 바뀐다')
await key('Escape')
await wait(600)
await S('s.session().mode === "explore" || s.session().setMode("explore")')

// 4) 광산: 등급에 따라 캘 수 있는 광석이 다르다
const iron = await S('s.mine.ORE_NODES.findIndex((n) => n.ore === "iron" && !n.deep)')
const ironAt = await S(`s.mine.ORE_NODES[${iron}]`)
await S('s.useProgressStore.setState({ pickTier: 0 })')
await S(`(s.session().equip('pickaxe'), s.session().requestTeleport([${ironAt.x - 2.2}, ${ironAt.z}, s.mine.MINE_ARRIVE_Y]), s.sleep(2500))`)
const full = await S(`s.mineRig.nodes[${iron}].left`)
await S(`s.actions.requestPick(${iron})`)
await wait(1300)
check((await S(`s.mineRig.nodes[${iron}].left`)) === full, '12) 돌 곡괭이로는 철이 캐지지 않는다')
check(String(await S('s.session().notice?.text ?? ""')).includes('구리 곡괭이'), '13) 구리 곡괭이가 필요하다고 알린다')
await S('s.useProgressStore.setState({ pickTier: 1 })')
await S(`s.actions.requestPick(${iron})`)
await wait(1300)
check((await S(`s.mineRig.nodes[${iron}].left`)) === full - 2, `14) 구리 곡괭이는 철을 한 번에 2씩 깎는다 (${full} → ${await S(`s.mineRig.nodes[${iron}].left`)})`)

check(consoleErrors.length === 0, `페이지 오류 없음 ${consoleErrors.slice(0, 3).join(' | ')}`)
ws.close()
proc.kill()
process.exit(failed ? 1 : 0)
