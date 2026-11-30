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

const M = await S('({ ladder: s.mine.MINE_LADDER, sconces: s.mine.MINE_SCONCES, cost: s.mine.SCONCE_COST, upY: s.mine.MINE_ARRIVE_Y, lowY: s.mine.LOWER_ARRIVE_Y, lower: s.mine.MINE_LOWER })')
const label = async () => String(await evaluate('document.body.innerText'))

// 준비: 금 간 벽은 이미 무너졌고 철 곡괭이를 가졌다. 돌은 없다
await S('s.useProgressStore.setState({ mineWalls: [true], pickTier: 2, items: { ...s.progress().items, stone: 0 }, mineTorches: s.mine.MINE_SCONCES.map(() => false) })')

// 1) 깊은 굴의 사다리 앞: E 안내
await S(`(s.session().requestTeleport([${M.ladder.down[0]}, ${M.ladder.down[1]}, ${M.upY}]), s.sleep(3000))`)
await S('s.face(1, 0)')
await wait(1200)
check((await S('s.session().nearby?.kind ?? null')) === 'mineLadderDown', '1) 깊은 굴 사다리 앞에서 E 안내가 뜬다')
check((await label()).includes('아래층으로 내려가기'), '2) 안내 글 "아래층으로 내려가기"')
await shot('1-ladder-down.png')

// 2) E → 아래층
await key('KeyE')
await wait(3000)
const p1 = await S('s.pos()')
check(Math.abs(p1[0] - M.ladder.upArrive[0]) < 0.6 && Math.abs(p1[2] - M.ladder.upArrive[1]) < 0.6 && p1[1] < M.lower.floorY + 2 && p1[1] > M.lower.floorY, `3) E 를 누르면 아래층 사다리 앞에 선다 (${p1})`)
check(String(await S('s.session().notice?.text ?? ""')).includes('캄캄'), '4) 캄캄하다고 알린다')
await S('s.face(1, 0)')
await wait(1500)
await shot('2-lower-dark.png')
await wait(4000)
const p2 = await S('s.pos()')
check(p2[1] < M.lower.floorY + 2 && p2[1] > M.lower.floorY, `5) 아래층에 그대로 서 있다 (빠지거나 입구로 돌려보내지 않는다) (${p2})`)

// 3) 횃불 받침: 돌이 없으면 못 켠다
const [sx, sz] = M.sconces[0]
await S(`(s.session().requestTeleport([${sx}, ${sz + 0.9}, ${M.lowY}]), s.sleep(2500))`)
check((await S('JSON.stringify(s.session().nearby)')) === JSON.stringify({ kind: 'mineSconce', index: 0 }), '6) 횃불 받침 앞에서 E 안내가 뜬다')
check((await label()).includes('횃불 켜기'), '7) 안내 글 "횃불 켜기"')
await key('KeyE')
await wait(800)
check((await S('s.progress().mineTorches[0]')) === false && String(await S('s.session().notice?.text ?? ""')).includes('필요해요'), '8) 돌이 없으면 안 켜지고 돌이 필요하다고 알린다')

// 4) 돌을 주면 켜지고 돌이 빠진다
await S(`s.useProgressStore.setState({ items: { ...s.progress().items, stone: ${M.cost + 1} } })`)
await key('KeyE')
await wait(1200)
check((await S('s.progress().mineTorches[0]')) === true, '9) 돌이 있으면 횃불이 켜진다')
check((await S('s.progress().items.stone')) === 1, `10) 돌 ${M.cost}개가 빠진다`)
check((await S('s.session().nearby?.kind ?? null')) !== 'mineSconce', '11) 켠 받침은 E 안내가 사라진다')
await S('s.face(-0.2, -1)')
await wait(1500)
await shot('3-one-torch.png')

// 5) 아래층 광맥: 철 곡괭이로 금을 한 번에 3씩
const gold = await S('s.mine.ORE_NODES.findIndex((n) => n.ore === "gold" && n.lower)')
const goldAt = await S(`s.mine.ORE_NODES[${gold}]`)
await S(`(s.session().equip('pickaxe'), s.session().requestTeleport([${goldAt.x}, ${goldAt.z - 2.2}, ${M.lowY}]), s.sleep(2500))`)
const full = await S(`s.mineRig.nodes[${gold}].left`)
check((await S('JSON.stringify(s.session().nearby)')) === JSON.stringify({ kind: 'ore', index: gold }), '12) 아래층 광맥 앞에서 E 안내가 뜬다')
await S(`s.actions.requestPick(${gold})`)
await wait(1300)
check((await S(`s.mineRig.nodes[${gold}].left`)) === full - 3, `13) 철 곡괭이는 아래층 금을 한 번에 3씩 깎는다 (${full} → ${await S(`s.mineRig.nodes[${gold}].left`)})`)
await S('s.face(0, 1)')
await wait(1200)
await shot('4-lower-ore.png')

// 6) 모두 켠 모습
await S('s.useProgressStore.setState({ mineTorches: s.mine.MINE_SCONCES.map(() => true) })')
await S(`(s.session().requestTeleport([${M.lower.x0 + 4}, ${(M.lower.z0 + M.lower.z1) / 2}, ${M.lowY}]), s.sleep(2500))`)
await S('s.face(1, 0)')
await wait(1500)
await shot('5-all-torches.png')

// 7) 사다리로 다시 위층에
await S(`(s.session().requestTeleport([${M.ladder.up[0]}, ${M.ladder.up[1]}, ${M.lowY}]), s.sleep(2500))`)
check((await S('s.session().nearby?.kind ?? null')) === 'mineLadderUp', '14) 아래층 사다리 앞에서 E 안내가 뜬다')
await key('KeyE')
await wait(3000)
const p3 = await S('s.pos()')
check(Math.abs(p3[0] - M.ladder.downArrive[0]) < 0.6 && Math.abs(p3[2] - M.ladder.downArrive[1]) < 0.6 && p3[1] > -31 && p3[1] < -27, `15) E 를 누르면 깊은 굴로 올라온다 (${p3})`)
await S('s.face(1, 0)')
await wait(1200)
await shot('6-back-up.png')

// 8) 저장: 다시 읽어도 켠 횃불이 남는다
const saved = await evaluate(`(() => { for (let i = 0; i < localStorage.length; i++) { const v = localStorage.getItem(localStorage.key(i)); if (v && v.includes('mineTorches')) return JSON.parse(v).state.mineTorches } return null })()`)
check(Array.isArray(saved) && saved.every((on) => on === true), `16) 켠 횃불이 저장된다 (${JSON.stringify(saved)})`)

check(consoleErrors.length === 0, `페이지 오류 없음 ${consoleErrors.slice(0, 3).join(' | ')}`)
ws.close()
proc.kill()
process.exit(failed ? 1 : 0)
