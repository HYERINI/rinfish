// 허브 로그인 확인 (docs/hub/game-entry-contract.md v4 자가 점검 중 hub_token 을 쓰는 게임의 항목): 헤드리스 Chrome 으로
// 손님 진행 → 로비 토큰으로 들어오면 계정으로 올라감 · 주소창에 토큰이 안 남음 · 다른 브라우저에서 같은 계정으로 이어 함 ·
// 토큰 없이 다시 열어도 계정 · 엉터리 토큰과 이미 쓴 토큰은 오류 없이 손님.
// 준비: npx wrangler dev --config server/wrangler.toml --port 8797 --var HUB_ORIGIN:http://127.0.0.1:8791 --var HUB_GAME_ID:rinfish
//       VITE_ROOM_SERVER=ws://127.0.0.1:8797 npx vite --host 127.0.0.1 --port 5190 --strictPort
// 사용: node tools/hub-login-check.mjs [게임 주소] [스크린샷 폴더]   (가짜 로비는 이 스크립트가 8791 에 띄운다. Chrome 자리는 CHROME 환경 변수)
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'
import WebSocket from 'ws'

const GAME = process.argv[2] ?? 'http://127.0.0.1:5190'
const OUT = process.argv[3] ?? join(tmpdir(), 'hub-login-check')
const SAVE_URL = process.env.SAVE_URL ?? 'http://127.0.0.1:8797/save'
const HUB_PORT = Number(process.env.HUB_PORT ?? 8791)
const HUB = `http://127.0.0.1:${HUB_PORT}`
const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p))
mkdirSync(OUT, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (ok, label) => {
  console.log(ok ? 'OK  ' : 'FAIL', label)
  if (!ok) failed++
}

// 가짜 로비: 공개키만 내준다. 방 서버가 앞서 받아 둔 키와 헷갈리지 않게 kid 를 매번 새로 짓는다
const lobby = await generateKeyPair('ES256')
const KID = `k${Date.now()}`
const jwks = { keys: [{ ...(await exportJWK(lobby.publicKey)), kid: KID, alg: 'ES256', use: 'sig' }] }
const hub = createServer((req, res) => (req.url === '/.well-known/jwks.json' ? res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(jwks)) : res.writeHead(404).end()))
await new Promise((r) => hub.listen(HUB_PORT, '127.0.0.1', r))
const SUB = `u_check_${Date.now()}`
let seq = 0
const token = (sub = SUB, name = '철수') =>
  new SignJWT({ name })
    .setProtectedHeader({ alg: 'ES256', kid: KID })
    .setIssuer(HUB)
    .setAudience('rinfish')
    .setSubject(sub)
    .setIssuedAt()
    .setJti(`c${Date.now()}-${seq++}`)
    .setExpirationTime('60s')
    .sign(lobby.privateKey)
const BACK = 'https://example.com/lobby?x=1'
const enter = (t) => `${GAME}/?hub_return=${encodeURIComponent(BACK)}&hub_name=${encodeURIComponent('철수')}${t ? `&hub_token=${encodeURIComponent(t)}` : ''}`

/** CDP 로 탭 하나에 붙는다 */
async function attach(target) {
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
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.result.data, 'base64'))
  }
  await send('Page.enable')
  await send('Runtime.enable')
  const tab = { send, evaluate, until, shot, closeWs: () => ws.close() }
  tab.goto = async (url) => {
    await send('Page.navigate', { url })
    await until(`document.readyState === 'complete'`)
    await evaluate(HELPERS)
  }
  return tab
}

/** Chrome 하나를 띄우고 첫 탭에 CDP 로 붙는다 (프로필은 매번 새것 = 빈 저장소) */
async function browser(port) {
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'cc-'))}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1000,700', '--no-first-run', 'about:blank'], { stdio: 'ignore' })
  let target
  for (let i = 0; i < 50 && !target; i++) {
    await wait(200)
    target = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => undefined)
  }
  const tab = await attach(target)
  // Windows 는 proc.kill() 이 Chrome 의 자식 프로세스를 남긴다: 가지째 끝낸다
  const kill = () => (process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }) : proc.kill())
  const b = { ...tab, proc, close: () => { tab.closeWs(); kill() } }
  /** 같은 프로필(같은 localStorage)에 탭을 하나 더 연다 */
  b.newTab = async (url) => {
    const t = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json())
    const other = await attach(t)
    return { ...other, close: async () => { other.closeWs(); await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {}) } }
  }
  return b
}

const HELPERS = `
window.__click = (text) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === text)
  if (!b) return false
  b.click()
  return true
};
window.__hasButton = (text) => [...document.querySelectorAll('button')].some((x) => x.textContent.trim().includes(text));
true`
const cloudKey = `JSON.parse(localStorage.getItem('seommaeul-cloud-v1') ?? 'null')`
const copy = `JSON.parse(localStorage.getItem('fishing-island-save-v1') ?? 'null')`
const account = `import('/src/game/stores/cloudStore.ts').then((m) => m.useCloudStore.getState().account)`
const setCoins = (b, n) => b.evaluate(`import('/src/game/stores/progressStore.ts').then((m) => (m.useProgressStore.setState({ coins: ${n} }), true))`)
const setLook = (b) => b.evaluate(`Promise.all([import('/src/game/stores/progressStore.ts'), import('/src/game/data/characterParts.ts')]).then(([m, c]) => (m.useProgressStore.getState().setLook(c.LOOK_PRESETS[0].look), true))`)
const serverGet = (bearer) => fetch(SAVE_URL, { headers: { Authorization: `Bearer ${bearer}`, Origin: new URL(GAME).origin } }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
const serverCoins = async (bearer, n) => {
  let s = null
  for (let i = 0; i < 25 && s?.data?.state?.coins !== n; i++) {
    await wait(1000)
    s = await serverGet(bearer)
  }
  return s?.data?.state?.coins === n
}

let A, B, C
try {
  // 1) 손님으로 하던 브라우저: 복구 코드가 생기고 진행이 코드로 올라가 있다
  A = await browser(9741)
  await A.goto(GAME)
  check(await A.until(`/^[2-9A-HJKMNP-TV-Z]{20}$/.test((${cloudKey})?.code ?? '')`, 60000), '1) 손님: 처음 열면 복구 코드')
  const CODE = await A.evaluate(`(${cloudKey}).code`)
  await wait(5000)
  await setLook(A)
  await setCoins(A, 1234)
  check(await serverCoins(CODE, 1234), '   손님 진행(코인 1234)이 복구 코드로 서버에 있다')

  // 2) 로비에서 로그인하고 들어온다: 토큰이 주소창에서 지워지고, 이 브라우저 진행이 계정의 첫 저장으로 올라간다
  const T1 = await token()
  await A.goto(enter(T1))
  check(await A.until(`(${cloudKey})?.hub?.sub === ${JSON.stringify(SUB)}`, 60000), '2) 로비 토큰으로 들어오면 허브 계정으로 저장한다')
  const href = await A.evaluate(`location.href`)
  check(!href.includes('hub_token') && href.includes('hub_return'), `   주소창에 hub_token 이 남지 않는다 (${href.slice(0, 70)}…)`)
  const SESSION = await A.evaluate(`(${cloudKey}).hub.session`)
  check(await serverCoins(SESSION, 1234), '   손님 때 진행(코인 1234)이 계정에 올라갔다')
  check((await A.evaluate(account))?.name === '철수', '   메뉴에 보일 계정 이름 = 철수')
  check((await A.evaluate(`(${cloudKey}).code`)) === CODE, '   복구 코드는 그대로 남는다')
  check(!JSON.stringify(await A.evaluate(`({ ...localStorage, ...sessionStorage })`)).includes(T1), '   토큰은 브라우저 저장소에 남지 않는다')
  await A.shot('2-logged-in')
  await setCoins(A, 1500)
  check(await serverCoins(SESSION, 1500), '   그 뒤 변경도 계정으로 올라간다 (코인 1500)')
  check((await serverGet(CODE))?.data?.state?.coins === 1234, '   손님 코드의 저장은 그대로 1234')

  // 3) 다른 브라우저(새 기기)에서 같은 계정으로 들어온다: 계정의 진행을 받는다
  //    소프트웨어 렌더링 Chrome 둘이 같이 돌면 요청이 수십 초씩 밀린다: 앞 브라우저를 닫고 연다
  A.close()
  A = undefined
  await wait(2000)
  B = await browser(9742)
  await B.goto(enter(await token()))
  check(await B.until(`(${copy})?.state?.coins === 1500`, 60000), '3) 다른 브라우저에서 로그인하면 계정의 진행(코인 1500)을 받는다')
  const bKey = await B.evaluate(cloudKey)
  check(bKey?.hub?.sub === SUB, `   같은 계정으로 알아본다 (${JSON.stringify({ hub: bKey?.hub?.sub ?? null, next: bKey?.next?.sub ?? null, rev: bKey?.syncedRev })}, 코인 ${(await B.evaluate(copy))?.state?.coins}, 서버 ${(await serverGet(SESSION))?.data?.state?.coins})`)
  await B.shot('3-other-device')

  // 4) 토큰 없이 다시 열어도 (게임 주소로 바로) 계정으로 이어 저장한다
  await B.goto(GAME)
  check(await B.until(`import('/src/game/stores/cloudStore.ts').then((m) => m.useCloudStore.getState().account?.sub === ${JSON.stringify(SUB)} && m.useCloudStore.getState().status === 'saved')`, 60000), '4) 토큰 없이 다시 열어도 계정으로 저장한다')
  const BSESSION = await B.evaluate(`(${cloudKey}).hub.session`)
  await wait(3000)
  await setCoins(B, 1700)
  check(await serverCoins(BSESSION, 1700), '   변경이 계정으로 올라간다 (코인 1700)')

  // 5) 엉터리 토큰·이미 쓴 토큰: 오류 없이 손님으로 시작한다
  B.close()
  B = undefined
  await wait(2000)
  C = await browser(9743)
  await C.goto(enter('abc'))
  check(await C.until(`/^[2-9A-HJKMNP-TV-Z]{20}$/.test((${cloudKey})?.code ?? '') && !!document.querySelector('canvas')`, 60000), '5) 엉터리 토큰 → 게임이 손님으로 시작한다')
  await wait(4000)
  check((await C.evaluate(`(${cloudKey})?.hub ?? null`)) === null && (await C.evaluate(account)) === null, '   계정 없음 (손님)')
  check(!(await C.evaluate(`location.href`)).includes('hub_token'), '   주소창에서 토큰은 지워진다')
  check(!(await C.evaluate(`document.body.innerText`)).includes('오류'), '   오류 화면 없음')
  await C.goto(enter(T1))
  await C.until(`!!document.querySelector('canvas')`, 60000)
  await wait(5000)
  check((await C.evaluate(`(${cloudKey})?.hub ?? null`)) === null, '   이미 쓴 토큰(다른 브라우저가 주워도) → 손님')
  await C.shot('5-guest')
} catch (e) {
  console.log('FAIL', e.message)
  failed++
} finally {
  for (const b of [A, B, C]) b?.close()
  hub.close()
}
console.log(`스크린샷: ${OUT}`)
process.exit(failed ? 1 : 0)
