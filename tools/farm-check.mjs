// 목장 점검 (헤드리스 Chrome): 목장의 병아리·돼지가 달걀·송로버섯을 내놓고, 소에게서 양동이로 우유를 짜고, 새 요리가 되는지.
// 준비: npx vite --port 5190 --strictPort --host 127.0.0.1
// 사용: node tools/farm-check.mjs [게임 주소] [스크린샷 폴더]   (Chrome 자리는 CHROME 환경 변수)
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

// 목장 점검: 목장의 병아리·돼지가 달걀·송로버섯을 내놓는지, 소에게서 양동이로 우유를 짜는지, 새 요리가 되는지 (혼자 하기)
// 준비: npx vite --port 5190 --strictPort --host 127.0.0.1
// 사용: node tools/farm-check.mjs [게임 주소] [스크린샷 폴더]
await evaluate(`(async () => {
  const rig = await __mod('/src/game/hunt/animalRig.ts')
  const hunt = await __mod('/src/game/hunt/huntActions.ts')
  const data = await __mod('/src/game/data/animals.ts')
  const farm = await __mod('/src/game/data/farm.ts')
  const sim = await __mod('/src/game/logic/animalSim.ts')
  const items = await __mod('/src/game/data/meadowItems.ts')
  const { useDayStore } = await __mod('/src/game/stores/dayStore.ts')
  Object.assign(window.__s, { rig, hunt, animals: data, farm, sim, items, day: () => useDayStore.getState().day })
  return true
})()`)
const A = await S('({ pasture: s.animals.PASTURE, groundMax: s.farm.FARM.groundMax, every: s.farm.FARM.lay })')
const herd = () => S('s.rig.soloHerd().animals.map((a) => ({ id: a.id, sp: a.sp, home: a.home, x: a.x, z: a.z, state: a.state }))')
const notice = async () => String(await S('s.session().notice?.text ?? ""'))
const label = async () => String(await evaluate('document.body.innerText'))
const loot = () => S('s.rig.lootList().map((l) => ({ key: l.key, item: l.item, x: l.x, z: l.z }))')
const inPasture = (l) => l.x > A.pasture.x0 && l.x < A.pasture.x1 && l.z > A.pasture.z0 && l.z < A.pasture.z1
const mid = [(A.pasture.x0 + A.pasture.x1) / 2, (A.pasture.z0 + A.pasture.z1) / 2]

// 준비: 목장을 지었고 소 1 · 돼지 1 · 병아리 2 가 산다. 양동이·재료 없음
await S(`(s.useProgressStore.setState({ pastureBuilt: true, penned: { cow: 1, pig: 1, chick: 2 }, milked: { day: 0, n: 0 }, coins: 0, items: { ...s.progress().items, bucket: 0, egg: 0, milk: 0, truffle: 0, custard: 0 } }), s.rig.setSoloHerd(s.sim.newHerd(Math.random, s.progress().penned)), true)`)
const first = await herd()
check(first.filter((a) => a.home === 'pasture').map((a) => a.sp).sort().join() === 'chick,chick,cow,pig', `1) 목장에 소 1 · 돼지 1 · 병아리 2 (${first.filter((a) => a.home === 'pasture').map((a) => a.sp).join(', ')})`)
check(A.every.chick.every === 110 && A.every.pig.every === 300, `2) 달걀 110초 · 송로버섯 300초에 한 마리당 하나`)

// 1) 달걀: 기다리는 시간을 줄여 놓고 본다 (헤드리스는 느리다)
await S(`(s.session().requestTeleport([${mid[0]}, ${A.pasture.z1 + 3}]), s.sleep(3000))`)
await S('(s.farm.FARM.lay.chick.every = 1.5, true)')
check(await until(`(async () => { const rig = await __mod('/src/game/hunt/animalRig.ts'); return rig.lootList().some((l) => l.item === 'egg') })()`, 120000), '3) 목장의 병아리가 달걀을 낳는다')
check((await notice()).includes('목장에 달걀이 생겼어요'), `4) 알림 "목장에 달걀이 생겼어요" (${await notice()})`)
const eggs1 = (await loot()).filter((l) => l.item === 'egg')
check(eggs1.every(inPasture), '5) 달걀은 울타리 안에 떨어진다')
// 바닥이 꽉 차면 멈춘다
await S('(s.farm.FARM.lay.chick.every = 0.3, true)')
await until(`(async () => { const rig = await __mod('/src/game/hunt/animalRig.ts'); return rig.lootList().length >= ${A.groundMax} })()`, 180000)
await wait(8000)
const full = await loot()
check(full.length === A.groundMax, `6) 바닥에 ${A.groundMax}개까지만 쌓인다 (${full.length})`)
await S('(s.farm.FARM.lay.chick.every = 110, true)')
// 줍기
const egg = full.find((l) => l.item === 'egg')
await S(`(s.session().requestTeleport([${egg.x}, ${egg.z + 0.4}]), s.sleep(3500))`)
await S('s.face(0, -1)')
await wait(1500)
await shot('farm-1-eggs.png')
check((await S('s.session().nearby?.kind ?? null')) === 'loot' && (await label()).includes('달걀 줍기'), `7) 달걀 앞에서 E 안내 "달걀 줍기" (${await S('s.session().nearby?.kind ?? null')})`)
await key('KeyE')
await wait(1200)
check((await S('s.progress().items.egg')) === 1, '8) E 로 달걀을 줍는다')

// 2) 송로버섯
await S('(s.farm.FARM.lay.pig.every = 1, true)')
check(await until(`(async () => { const rig = await __mod('/src/game/hunt/animalRig.ts'); return rig.lootList().some((l) => l.item === 'truffle') })()`, 120000), '9) 목장의 돼지가 송로버섯을 캐낸다')
await S('(s.farm.FARM.lay.pig.every = 300, true)')
const truffle = (await loot()).find((l) => l.item === 'truffle')
await S(`(s.session().requestTeleport([${truffle.x}, ${truffle.z + 0.4}]), s.sleep(3500))`)
await S('s.face(0, -1)')
await wait(1500)
await shot('farm-2-truffle.png')
// 가장 가까운 것이 달걀일 수도 있다: 송로버섯을 주울 때까지 E
for (let i = 0; i < 8 && (await S('s.progress().items.truffle')) === 0; i++) {
  await key('KeyE')
  await wait(900)
}
check((await S('s.progress().items.truffle')) === 1, '10) E 로 송로버섯을 줍는다')

// 3) 우유: 목장의 소 옆으로
const cowAt = async () => (await herd()).find((a) => a.sp === 'cow' && a.home === 'pasture')
// 바닥의 것이 E 를 먼저 가져가지 않게 치운다
await S('(s.rig.lootList().map((l) => l.key).forEach((k) => s.rig.takeLoot(k)), true)')
let cow = await cowAt()
// 소가 걸어가 버리지 않게 세워 둔다
await S(`s.rig.setSoloHerd({ ...s.rig.soloHerd(), animals: s.rig.soloHerd().animals.map((a) => (a.id === ${cow.id} ? { ...a, tx: a.x, tz: a.z, state: 'idle', timer: 600 } : a)) })`)
await S(`(s.session().requestTeleport([${cow.x + 1.6}, ${cow.z}]), s.sleep(3500))`)
cow = await cowAt()
await S(`(s.session().requestTeleport([${cow.x + 1.6}, ${cow.z}]), s.sleep(2500))`)
check((await S('s.session().nearby?.kind ?? null')) === 'milk', `11) 목장의 소 옆에서 E 대상 = 우유 (${await S('s.session().nearby?.kind ?? null')})`)
check((await label()).includes('우유 짜기 (소)'), '12) 안내 글 "우유 짜기 (소)"')
await S(`s.face(${cow.x} - s.pos()[0], ${cow.z} - s.pos()[2])`)
await wait(1500)
await shot('farm-3-milk.png')
await key('KeyE')
await wait(1200)
check((await S('s.progress().items.milk')) === 0 && (await notice()).includes('양동이'), `13) 양동이가 없으면 못 짜고 잡화점을 알려 준다 (${await notice()})`)
await S('s.useProgressStore.setState({ items: { ...s.progress().items, bucket: 1 } })')
cow = await cowAt()
await S(`(s.session().requestTeleport([${cow.x + 1.6}, ${cow.z}]), s.sleep(2500))`)
await key('KeyE')
await wait(1200)
check((await S('s.progress().items.milk')) === 1 && (await S('s.progress().items.bucket')) === 1, `14) 양동이가 있으면 우유를 짠다 (양동이는 그대로) (${await notice()})`)
const day = await S('s.day()')
check((await S('s.progress().milked.n')) === 1 && (await S('s.progress().milked.day')) === day, '15) 오늘 짠 기록이 저장된다')
await wait(2500)
check((await S('s.session().nearby?.kind ?? null')) !== 'milk', '16) 오늘 짠 소는 다시 E 대상이 아니다')
check((await S(`s.hunt.milkCow(${cow.id})`)) === false && (await S('s.progress().items.milk')) === 1, '17) 같은 날 다시 짤 수 없다')
// 다음 날이면 다시
await S(`(s.useProgressStore.setState({ milked: { day: ${day} - 1, n: 1 } }), true)`)
check((await S(`s.progress().milkCow(${day})`)) === true && (await S('s.progress().items.milk')) === 2, '18) 날이 바뀌면 다시 짤 수 있다')

// 4) 새 요리: 우유 + 달걀 = 달걀 푸딩
const recipes = await S('s.items.RECIPES.map((r) => r.id)')
check(['custard', 'creamstew', 'trufflesteak'].every((id) => recipes.includes(id)), '19) 요리법에 달걀 푸딩 · 크림 스튜 · 송로 스테이크')

console.log('render', await evaluate('JSON.stringify(window.__render)'))
check(consoleErrors.length === 0, `페이지 오류 없음 ${consoleErrors.slice(0, 3).join(' | ')}`)
ws.close()
proc.kill()
process.exit(failed ? 1 : 0)
