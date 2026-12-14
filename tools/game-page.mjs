// 측정 도구들이 같이 쓰는 게임 열기 (헤드리스 Chrome + 개발 서버): 브라우저를 띄우고 게임을 ?probe 로 연 뒤 '혼자 하기'로 들어가 그릴 때까지 기다린다.
// 개발 서버 전용: 게임 소스 모듈(/src/...)을 직접 불러 쓴다
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p))

/**
 * GAME 주소의 게임을 MODE(mobile: 390×844·DPR 3·터치, desktop)로 연다. preset: 저장해 둘 캐릭터 (LOOK_PRESETS 순번, 0=남 1=여)
 * 돌려주는 것: send(CDP)·evaluate(페이지에서 실행)·until(조건 기다리기)·teleport·setTime(시각 붙잡기)·readTime·close, 처음 받은 모델 수(glbAtStart)와 모델·그림 경로(filesAtStart), 페이지 오류(errors)
 */
// place: 이어서 시작할 자리 {x, z} (없으면 처음 자리, 초원)
export async function openGame(GAME, MODE = 'mobile', { preset = 0, place = null } = {}) {
  const PORT = 9300 + Math.floor(Math.random() * 600)
  const proc = spawn(
    CHROME,
    ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rmeasure-'))}`, '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--window-size=1000,800', '--no-first-run', 'about:blank'],
    { stdio: 'ignore' },
  )
  let target
  for (let i = 0; i < 200 && !target; i++) {
    await wait(200)
    target = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => undefined)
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

  await send('Page.enable')
  await send('Runtime.enable')
  if (MODE === 'mobile') {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' })
  }
  // 받은 파일 기록이 기본 250개에서 차지 않게
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(10000)' })

  const probeUrl = GAME.includes('?') ? `${GAME}&probe` : `${GAME}?probe`
  await send('Page.navigate', { url: probeUrl })
  await until(`document.readyState === 'complete'`)
  await evaluate(`(async () => {
    const { LOOK_PRESETS } = await import('/src/game/data/characterParts.ts')
    localStorage.setItem('fishing-island-save-v1', JSON.stringify({ state: { look: LOOK_PRESETS[${preset}].look }, version: 5 }))
    localStorage.removeItem('fishing-island-place-v1')
    const place = ${JSON.stringify(place)}
    if (place) localStorage.setItem('fishing-island-place-v1', JSON.stringify({ state: { place }, version: 2 }))
    return true
  })()`)
  await send('Page.navigate', { url: probeUrl })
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
  // 로딩 화면이 닫히기 시작한 때 (loadingStore.done). 닫히는 0.7초 동안 받기 시작한 건 로딩에 안 센다
  await evaluate(`(async () => {
    window.__loadDoneAt = null
    const m = await __mod('/src/game/stores/loadingStore.ts').catch(() => null)
    if (!m) return false
    if (m.useLoadingStore.getState().done) window.__loadDoneAt = 0
    else m.useLoadingStore.subscribe((s) => { if (s.done && window.__loadDoneAt === null) window.__loadDoneAt = performance.now() })
    return true
  })()`)
  await until(`document.body.innerText.includes('혼자 하기')`, Number(process.env.WAIT_MS ?? 120000))
  await until(`!document.body.innerText.includes('헤엄쳐 오는 중')`, Number(process.env.WAIT_MS ?? 240000))
  // 로딩 화면이 닫힐 때까지 받은 모델·그림 (주소에서 앞쪽 서버 부분은 뗀다)
  const filesAtStart = await evaluate(`performance.getEntriesByType('resource').filter((e) => !window.__loadDoneAt || e.startTime < window.__loadDoneAt).map((e) => new URL(e.name).pathname).filter((p) => /\\.(glb|png|jpe?g|webp|ktx2)$/.test(p))`)
  const glbAtStart = filesAtStart.filter((p) => p.endsWith('.glb')).length
  await evaluate(`__click('혼자 하기')`)
  await until(`!!window.__three && !!window.__render && window.__render.calls > 0`, 60000)
  await wait(3000)

  const teleport = (x, z) => evaluate(`(async () => { const { useSessionStore } = await __mod('/src/game/stores/sessionStore.ts'); useSessionStore.getState().requestTeleport([${x}, ${z}]); return true })()`)

  /**
   * 게임 시각을 t 에 붙잡아 둔다 (매 프레임 되돌린다: 시계는 흐르지만 해 방향은 그대로).
   * 되돌리기 전에 얼마나 흘렀는지 가장 큰 값을 __pinDrift 에 남긴다 (붙잡기가 풀리면 커진다)
   */
  const setTime = (t) =>
    evaluate(`(async () => {
      const { liveClock } = await __mod('/src/game/stores/dayStore.ts')
      window.__pinT = ${t}
      if (!window.__pinLoop) {
        window.__pinLoop = true
        const pin = () => {
          window.__pinDrift = Math.max(window.__pinDrift, Math.abs(liveClock.t - window.__pinT))
          liveClock.t = window.__pinT
          requestAnimationFrame(pin)
        }
        pin()
      }
      // 처음 붙잡을 때 원래 시각에서 건너뛴 양은 빼고, 붙잡은 뒤부터 잰다
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      window.__pinDrift = 0
      return true
    })()`)
  /** 지금 게임 시각과, 붙잡은 뒤 프레임 사이에 가장 많이 흐른 양 (값을 바꾸지 않고 읽기만) */
  const readTime = () =>
    evaluate(`(async () => {
      const { liveClock } = await __mod('/src/game/stores/dayStore.ts')
      return { t: liveClock.t, drift: window.__pinDrift }
    })()`)
  const close = () => {
    ws.close()
    proc.kill()
  }
  return { send, evaluate, until, teleport, setTime, readTime, close, errors, glbAtStart, filesAtStart }
}
