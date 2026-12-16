// 배포 사이트 첫 방문·다시 방문 측정 (헤드리스 Chrome, 폰 4G 흉내): 로딩 화면이 닫힐 때까지 걸린 시간과 실제로 받은 양.
// load-measure.mjs 는 개발 서버에서 "어떤 파일을 기다리나"를 세고, 이건 배포 서버의 압축·캐시까지 포함한 실제 값을 잰다.
// 사용: node tools/deploy-measure.mjs [사이트 주소] [결과 JSON]
//   환경 변수: RUNS=3 (경우마다 반복 횟수, 가운데 값을 쓴다), AFTER_MS=15000 (로딩이 끝난 뒤 더 기다릴 시간)
// 로딩 화면이 닫히기 시작한 때(흐려지기 시작)를 페이지 안에서 50ms 마다 보고 __doneAt 에 남긴다
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'

const SITE = process.argv[2] ?? 'https://seommaeul.vercel.app'
const OUT = process.argv[3] ?? join(tmpdir(), 'deploy-measure.json')
const RUNS = Number(process.env.RUNS ?? 3)
const AFTER_MS = Number(process.env.AFTER_MS ?? 15000)
const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p))
// 폰 4G 정도: 왕복 150ms, 받기 1.5MB/s, 보내기 0.75MB/s (2026-12-10 측정과 같은 값)
const NET = { offline: false, latency: 150, downloadThroughput: 1.5e6, uploadThroughput: 0.75e6 }
// 어부 할아버지(LOOK_PRESETS[0], 남). 저장이 없으면 처음 온 사람이라 꾸미기 화면이 뜨고 두 성별을 다 받는다
const MALE = { gender: 'male', skinColor: '#eab892', hair: 'simpleParted', hairColor: '#bdbdbd', beard: true, top: 'peasant', bottom: 'peasant', shoes: 'peasant', hood: false, outfitColor: 'base', dye: { top: null, bottom: null, shoes: null }, height: 1, body: { head: 1, shoulders: 1, chest: 1, belly: 1, armThickness: 1, armLength: 1, legThickness: 1, legLength: 1 } }
// [이름, 캐릭터(null = 처음 온 사람), 시작 자리(null = 처음 자리, 초원)]
const CASES = [
  ['처음 온 사람 (꾸미기 화면)', null, null],
  ['남 캐릭터 · 초원에서 시작', MALE, null],
  ['남 캐릭터 · 섬에서 시작', MALE, { x: 0, z: 15 }],
]
const LOADING_TEXT = '섬과 마을 사이로'
// 내 컴퓨터의 serve-dist.mjs (자체 서명 인증서) 를 잴 때만 그 인증서 하나를 믿게 한다.
// 오류를 무시하기(--ignore-certificate-errors)만 하면 크롬이 캐시를 안 써 다시 방문 값이 틀린다
const LOCAL_TLS = /^https:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SITE) ? [`--ignore-certificate-errors-spki-list=${localSpki()}`] : []
function localSpki() {
  const cert = join(tmpdir(), 'serve-dist-cert', 'cert.pem')
  const pub = execFileSync('openssl', ['x509', '-in', cert, '-pubkey', '-noout'])
  const der = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'der'], { input: pub })
  return createHash('sha256').update(der).digest('base64')
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function openBrowser() {
  const port = 9300 + Math.floor(Math.random() * 600)
  const proc = spawn(
    CHROME,
    ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dmeasure-'))}`, '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--window-size=1000,800', '--no-first-run', ...LOCAL_TLS, 'about:blank'],
    { stdio: 'ignore' },
  )
  let target
  for (let i = 0; i < 200 && !target; i++) {
    await wait(200)
    target = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => undefined)
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.once('open', r))
  let seq = 0
  const pending = new Map()
  const errors = []
  ws.on('message', (raw) => {
    const m = JSON.parse(raw)
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m)
      pending.delete(m.id)
    }
    if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 200))
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
  const until = async (expression, ms) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await evaluate(expression).catch(() => false)) return true
      await wait(100)
    }
    return false
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Network.emulateNetworkConditions', NET)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' })
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(10000)' })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__doneAt = null
    const __watch = setInterval(() => {
      const el = [...document.querySelectorAll('div')].find((d) => d.children.length === 0 && d.textContent.startsWith(${JSON.stringify(LOADING_TEXT)}))
      if (el && !window.__seen) { window.__seen = true; window.__shownAt = performance.now() }
      let n = el, faded = false
      while (n) { if (n.style && n.style.opacity === '0') faded = true; n = n.parentElement }
      if (window.__seen && (!el || faded)) { window.__doneAt = performance.now(); clearInterval(__watch) }
    }, 50)`,
  })
  return { send, evaluate, until, errors, close: () => (ws.close(), proc.kill()) }
}

// 한 번 들어가 로딩 화면이 닫힐 때까지 잰다. 같은 브라우저로 다시 부르면 "다시 방문"이 된다
async function visit(b) {
  await b.send('Page.navigate', { url: SITE })
  const ok = await b.until(`window.__doneAt != null`, 240000)
  // 로딩이 닫힌 순간까지 받은 것 (응답이 끝난 것만). transferSize 0 은 캐시에서 바로 꺼낸 것
  const read = (beforeDone) => `(() => {
    const doneAt = window.__doneAt ?? performance.now()
    const nav = performance.getEntriesByType('navigation')[0]
    const res = performance.getEntriesByType('resource').filter((e) => ${beforeDone ? 'e.responseEnd <= doneAt' : 'true'})
    const all = [nav, ...res]
    const fromNet = all.filter((e) => e.transferSize > 0)
    // index.html 의 임시 화면 다음, 게임 코드가 돌기 시작해 진행 막대가 있는 로딩 화면이 뜬 때와 첫 모델을 받기 시작한 때
    const firstModel = Math.min(...res.filter((e) => /\\.(glb|gltf)(\\?|$)/.test(e.name)).map((e) => e.startTime))
    const code = res.filter((e) => /\\/assets\\/.*\\.(js|wasm)(\\?|$)/.test(e.name))
    return {
      ms: Math.round(doneAt),
      shownMs: Math.round(window.__shownAt ?? -1),
      firstModelMs: Number.isFinite(firstModel) ? Math.round(firstModel) : null,
      codeBytes: code.reduce((a, e) => a + e.transferSize, 0),
      files: all.length,
      bytes: fromNet.reduce((a, e) => a + e.transferSize, 0),
      fromNet: fromNet.length,
      // 서버에 "바뀌었나요?"만 묻고 304 를 받은 것: 헤더만 오가서 받은 양이 본문보다 훨씬 작다
      asked: fromNet.filter((e) => e.transferSize < 1000 && e.transferSize < e.encodedBodySize).length,
      fromCache: all.length - fromNet.length,
    }
  })()`
  const atDone = await b.evaluate(read(true))
  await wait(AFTER_MS)
  const after = await b.evaluate(read(false))
  return { ok, atDone, after }
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const mb = (n) => (n / 1e6).toFixed(2) + 'MB'
const s = (ms) => (ms / 1000).toFixed(1) + '초'

const results = []
for (const [name, look, place] of CASES) {
  const runs = []
  for (let i = 0; i < RUNS; i++) {
    const b = await openBrowser()
    // 처음 방문 전에 한 번만 저장을 심는다 (다시 방문 때는 게임이 남긴 저장을 그대로 쓴다)
    const seed = [look && `localStorage.setItem('fishing-island-save-v1', ${JSON.stringify(JSON.stringify({ state: { look }, version: 5 }))})`, place && `localStorage.setItem('fishing-island-place-v1', ${JSON.stringify(JSON.stringify({ state: { place }, version: 2 }))})`].filter(Boolean)
    if (seed.length) await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (!sessionStorage.getItem('__seeded')) { ${seed.join('; ')}; sessionStorage.setItem('__seeded', '1') }` })
    const first = await visit(b)
    const again = await visit(b)
    runs.push({ first, again, errors: [...b.errors] })
    b.close()
  }
  const pick = (f) => median(runs.map(f))
  const row = {
    name,
    look: look ? 'male' : null,
    place,
    first: { shownMs: pick((r) => r.first.atDone.shownMs), firstModelMs: pick((r) => r.first.atDone.firstModelMs), codeBytes: pick((r) => r.first.atDone.codeBytes), ms: pick((r) => r.first.atDone.ms), bytes: pick((r) => r.first.atDone.bytes), bytesAfter: pick((r) => r.first.after.bytes) },
    again: { shownMs: pick((r) => r.again.atDone.shownMs), firstModelMs: pick((r) => r.again.atDone.firstModelMs), codeBytes: pick((r) => r.again.atDone.codeBytes), ms: pick((r) => r.again.atDone.ms), bytes: pick((r) => r.again.atDone.bytes), asked: pick((r) => r.again.atDone.asked), fromCache: pick((r) => r.again.atDone.fromCache) },
    runs,
  }
  results.push(row)
  console.log(`■ ${name} (${RUNS}번 중 가운데 값)`)
  console.log(`  첫 방문: 진행 막대 화면 ${s(row.first.shownMs)} · 첫 모델 받기 시작 ${s(row.first.firstModelMs)} · 코드 ${mb(row.first.codeBytes)} · 로딩 화면 닫힘 ${s(row.first.ms)} · 받은 양 ${mb(row.first.bytes)} (${AFTER_MS / 1000}초 뒤까지 ${mb(row.first.bytesAfter)})`)
  console.log(`  다시 방문: 진행 막대 화면 ${s(row.again.shownMs)} · 로딩 화면 닫힘 ${s(row.again.ms)} · 받은 양 ${mb(row.again.bytes)} · 캐시에서 바로 ${row.again.fromCache}개 · 서버에 물은 파일 ${row.again.asked}개`)
  const errs = runs.flatMap((r) => r.errors)
  console.log(`  오류 ${errs.length}${errs.length ? ': ' + errs[0] : ''}`)
  if (runs.some((r) => !r.first.ok || !r.again.ok)) console.log('  ! 로딩 화면이 240초 안에 안 닫힌 번이 있다')
}
writeFileSync(OUT, JSON.stringify({ site: SITE, net: NET, at: new Date().toISOString(), results }, null, 1))
