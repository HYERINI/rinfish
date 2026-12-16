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

// 초원 동물 점검: 숲에 골고루 사는지, 목장을 짓고 밧줄로 가축을 데려올 수 있는지, 사냥이 되는지 (혼자 하기)
await evaluate(`(async () => {
  const rig = await __mod('/src/game/hunt/animalRig.ts')
  const hunt = await __mod('/src/game/hunt/huntActions.ts')
  const data = await __mod('/src/game/data/animals.ts')
  Object.assign(window.__s, { rig, hunt, animals: data })
  return true
})()`)
const A = await S('({ pasture: s.animals.PASTURE, cost: s.animals.PASTURE_COST, size: s.animals.HERD_SIZE, rope: s.animals.ROPE })')
const herd = () => S('s.rig.soloHerd().animals.map((a) => ({ id: a.id, sp: a.sp, home: a.home, x: Math.round(a.x * 10) / 10, z: Math.round(a.z * 10) / 10, state: a.state }))')
const notice = async () => String(await S('s.session().notice?.text ?? ""'))
const label = async () => String(await evaluate('document.body.innerText'))
const mid = [(A.pasture.x0 + A.pasture.x1) / 2, (A.pasture.z0 + A.pasture.z1) / 2]

// 준비: 목장 없음, 코인·밧줄 없음
await S('s.useProgressStore.setState({ pastureBuilt: false, penned: { cow: 0, pig: 0, chick: 0 }, coins: 0, items: { ...s.progress().items, rope: 0 } })')

// 1) 처음 무리: 모두 숲에, 골고루
const first = await herd()
check(first.length === A.size, `1) 동물 ${A.size}마리 (${first.length})`)
check(first.every((a) => a.home !== 'pasture'), '2) 처음엔 목장에 아무도 없다 (가축도 숲에 산다)')
let closest = Infinity
first.forEach((a, i) => first.forEach((b, j) => { if (j > i) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z)) }))
const xs = first.map((a) => a.x), zs = first.map((a) => a.z)
check(closest > 4 && Math.max(...xs) - Math.min(...xs) > 60 && Math.max(...zs) - Math.min(...zs) > 50, `3) 서로 떨어져 초원 전체에 퍼져 있다 (가장 가까운 둘 ${closest.toFixed(1)}m, 가로 ${(Math.max(...xs) - Math.min(...xs)).toFixed(0)}m, 세로 ${(Math.max(...zs) - Math.min(...zs)).toFixed(0)}m)`)
console.log('herd', JSON.stringify(first.map((a) => [a.sp, a.x, a.z])))

// 2) 목장 터: E 안내, 코인이 모자라면 못 짓는다
await S(`(s.session().requestTeleport([${mid[0]}, ${A.pasture.z1 + 1.4}]), s.sleep(3500))`)
await S('s.face(0, -1)')
await wait(1500)
check((await S('s.session().nearby?.kind ?? null')) === 'pastureSite', '4) 목장 터 앞에서 E 대상 = 목장 터')
check((await label()).includes(`목장 짓기 (코인 ${A.cost})`), `5) 안내 글 "목장 짓기 (코인 ${A.cost})"`)
await shot('animal-1-site.png')
await key('KeyE')
await wait(800)
check((await S('s.progress().pastureBuilt')) === false && (await notice()).includes('필요해요'), '6) 코인이 모자라면 못 짓고 알린다')
await S(`s.useProgressStore.setState({ coins: ${A.cost + 60} })`)
await key('KeyE')
await wait(1500)
check((await S('s.progress().pastureBuilt')) === true && (await S('s.progress().coins')) === 60, `7) 코인 ${A.cost} 을 내고 목장을 지었다`)
await wait(2500)
await shot('animal-2-built.png')

// 3) 밧줄: 목장 서쪽 숲에 소를 옮겨 놓고 밧줄 거는 거리까지 다가간다 (2.6m: 달아나는 거리 2.2m 밖)
const cow = first.find((a) => a.sp === 'cow')
const cowAt = [A.pasture.x0 - 6, mid[1]]
await S(`s.rig.setSoloHerd({ ...s.rig.soloHerd(), animals: s.rig.soloHerd().animals.map((a) => (a.id === ${cow.id} ? { ...a, x: ${cowAt[0]}, z: ${cowAt[1]}, tx: ${cowAt[0]}, tz: ${cowAt[1]}, state: 'idle', timer: 30 } : a)) })`)
await S(`(s.session().requestTeleport([${cowAt[0] + 2.6}, ${cowAt[1]}]), s.sleep(4000))`)
check((await S('s.session().nearby?.kind ?? null')) === 'animal', '8) 숲의 소 가까이 가면 E 대상 = 가축')
check((await label()).includes('밧줄로 묶기 (소)'), '9) 안내 글 "밧줄로 묶기 (소)"')
await key('KeyE')
await wait(1500)
check((await notice()).includes('잡화점') && (await herd()).find((a) => a.id === cow.id).state !== 'lead', '10) 밧줄이 없으면 못 묶고 잡화점을 알려 준다')
await S('s.useProgressStore.setState({ items: { ...s.progress().items, rope: 1 } })')
// 달아났을 수 있다: 다시 붙는다
const c1 = (await herd()).find((a) => a.id === cow.id)
await S(`(s.session().requestTeleport([${c1.x + 2.6}, ${c1.z}]), s.sleep(4000))`)
await key('KeyE')
await wait(1500)
check((await herd()).find((a) => a.id === cow.id).state === 'lead', '11) 밧줄이 있으면 E 로 묶는다')
// 조금 떨어져서 밧줄이 보이게 찍는다
const c2 = (await herd()).find((a) => a.id === cow.id)
await S(`(s.session().requestTeleport([${c2.x + 0.5}, ${c2.z + 6}]), s.sleep(6000))`)
await S('s.face(0.35, -1)')
await wait(2500)
await shot('animal-3-rope.png')
const c3 = (await herd()).find((a) => a.id === cow.id)
const me3 = await S('s.pos()')
check(c3.state === 'lead' && Math.hypot(c3.x - me3[0], c3.z - me3[2]) < A.rope.follow + 1.5, `12) 묶인 소가 내 뒤 ${A.rope.follow}m 까지 따라온다 (${Math.hypot(c3.x - me3[0], c3.z - me3[2]).toFixed(1)}m)`)

// 4) 목장 안으로 (밧줄이 안 풀리는 거리 안에서 순간이동)
await S(`(s.session().requestTeleport([${mid[0]}, ${mid[1]}]), s.sleep(9000))`)
const penned = (await herd()).find((a) => a.id === cow.id)
check(penned.home === 'pasture' && penned.state !== 'lead', `13) 목장 안까지 끌고 오면 목장에 산다 (${penned.home}, ${penned.state})`)
check((await S('s.progress().penned.cow')) === 1 && (await S('s.progress().items.rope')) === 1, '14) 저장되고 밧줄은 가방에 그대로')
check((await notice()).includes('목장에 살게 됐어요'), '15) 알림 "목장에 살게 됐어요"')
await S('s.face(0, 1)')
await wait(2000)
await shot('animal-4-penned.png')
// 목장의 소는 내가 옆에 있어도 달아나지 않는다
await S(`(s.session().requestTeleport([${penned.x + 1.2}, ${penned.z}]), s.sleep(2500))`)
check((await herd()).find((a) => a.id === cow.id).state !== 'flee', '16) 목장의 소는 다가가도 달아나지 않는다')

// 5) 사냥: 사슴을 쏘면 쓰러지고 전리품이 나온다
const deer = first.find((a) => a.sp === 'deer')
await S(`s.hunt.shootAnimal(${deer.id}, 'sniper', 1)`)
await wait(500)
check((await herd()).find((a) => a.id === deer.id)?.state === 'dead' && (await notice()).includes('사냥 성공'), '17) 저격총 한 발에 사슴이 쓰러진다')
// 쓰러진 뒤 1.4초(게임 시간)가 지나야 사라진다: 느린 기계에선 오래 걸린다
await until(`(async () => { const rig = await __mod('/src/game/hunt/animalRig.ts'); return rig.soloHerd().animals.length < ${A.size} })()`, 90000)
const loot = await S('s.rig.lootList().map((l) => l.item)')
check(loot.includes('venison'), `18) 쓰러진 자리에 전리품이 떨어진다 (${loot.join(', ')})`)
check((await herd()).length === A.size - 1, '19) 쓰러진 사슴은 사라지고 (25초 뒤 숲에 다시 나온다)')

console.log('render', await evaluate('JSON.stringify(window.__render)'))
check(consoleErrors.length === 0, `페이지 오류 없음 ${consoleErrors.slice(0, 3).join(' | ')}`)
ws.close()
proc.kill()
process.exit(failed ? 1 : 0)
