// 같이 하기 방에서 동물이 멈칫하는지 (헤드리스 Chrome + 개발 서버). 동물(animals)·다른 사람(state) 메시지가 오는 간격과,
// 화면이 그리는 시점(지금 - 동물 늦춤)이 마지막으로 받은 목록을 지나쳐 동물이 멈춘 시간을 1분 동안 센다.
// 준비: VITE_ROOM_SERVER=wss://... npx vite --port 5190 --strictPort --host 127.0.0.1
// 사용: node tools/herd-jitter.mjs [게임 주소] [방 서버] [초] [walk|idle] [bot|nobot] [원자료 JSON]
//   bot: 가짜 상대 하나가 새 화면처럼 20Hz 로 모습을 보낸다 (서버는 사람 메시지가 올 때 동물을 움직인다). nobot: 방에 나 혼자
import { writeFileSync } from 'node:fs'
import WebSocket from 'ws'
import { openGame, wait } from './game-page.mjs'

const [GAME = 'http://127.0.0.1:5190', SERVER = 'ws://127.0.0.1:8787', SECS = '60', MOVE = 'walk', BOT = 'bot', OUT] = process.argv.slice(2)
const secs = Number(SECS)
const { send, evaluate, close } = await openGame(GAME, 'desktop')
await evaluate(`window.__mod = async (path) => { const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes(path)); return import(url ?? path) }; true`)
// 게임이 여는 WebSocket 에서 받은 시각을 적는다
await evaluate(`(() => { const W = window.WebSocket; window.__arr = { animals: [], state: [] }; window.WebSocket = class extends W { constructor(...a) { super(...a); this.addEventListener('message', (e) => { const t = performance.now(); try { const m = JSON.parse(e.data); if (m.type in window.__arr) window.__arr[m.type].push(t) } catch {} }) } }; return true })()`)
const ROOM = 'hj-' + Date.now().toString(36)
const keys = JSON.parse(await evaluate(`(async () => {
  const { roomIdFor, passHashFor, normalizeRoomName } = await __mod('/src/game/logic/roomKey.ts')
  const { useNetStore } = await __mod('/src/game/stores/netStore.ts')
  const { useProgressStore } = await __mod('/src/game/stores/progressStore.ts')
  const id = await roomIdFor(normalizeRoomName('${ROOM}'))
  const passHash = await passHashFor(id, 'secret1')
  await useNetStore.getState().join({ mode: 'create', room: '${ROOM}', password: 'secret1', nick: 'me', look: useProgressStore.getState().look })
  return JSON.stringify({ id, passHash, look: useProgressStore.getState().look })
})()`))
await wait(2500)
let bot = null
let timer
if (BOT === 'bot') {
  bot = new WebSocket(`${SERVER}/rooms/${keys.id}`)
  await new Promise((r) => bot.once('open', r))
  bot.send(JSON.stringify({ type: 'hello', v: 1, mode: 'join', passHash: keys.passHash, nick: 'bot', look: keys.look }))
  const st = (i) => ({ p: [158 + Math.sin(i / 20) * 3, 1, -10 + Math.cos(i / 20) * 3], f: 0, v: 4, rest: false, fish: null, rod: 0.5, rodOn: true, bob: null, act: { emote: null, emoteAge: 30, airAge: null, landedAge: 30, eat: null, eatAge: 30 } })
  let i = 0
  timer = setInterval(() => bot.send(JSON.stringify({ type: 'state', s: st(i++) })), 50)
}
await wait(3000)
// 매 프레임: 그리는 시점이 마지막으로 받은 동물 목록보다 늦으면 멈춘 것 (logic/animalInterp herdAt 이 마지막 목록을 그대로 돌려준다)
await evaluate(`(async () => {
  const rig = await __mod('/src/game/hunt/animalRig.ts')
  window.__arr = { animals: [], state: [] }
  window.__fz = { frames: 0, frozen: 0, events: 0, was: false, dsum: 0, dmax: 0, adaptive: typeof rig.roomHerdDelay === 'function' }
  const tick = () => {
    const a = window.__arr.animals
    if (a.length) {
      const d = rig.roomHerdDelay ? rig.roomHerdDelay() : 0.25
      const fz = performance.now() - d * 1000 > a.at(-1)
      const f = window.__fz
      f.frames++; f.dsum += d; f.dmax = Math.max(f.dmax, d)
      if (fz) f.frozen++
      if (fz && !f.was) f.events++
      f.was = fz
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  return true
})()`)
const key = (type, k, code, vk) => send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk })
const end = Date.now() + secs * 1000
if (MOVE === 'walk') {
  while (Date.now() < end)
    for (const [k, c, v] of [['w', 'KeyW', 87], ['a', 'KeyA', 65], ['s', 'KeyS', 83], ['d', 'KeyD', 68]]) {
      await key('keyDown', k, c, v)
      await wait(1500)
      await key('keyUp', k, c, v)
    }
} else await wait(secs * 1000)

const arr = JSON.parse(await evaluate('JSON.stringify(window.__arr)'))
const gaps = (ts) => ts.slice(1).map((t, k) => t - ts[k])
const stat = (ts) => {
  const s = [...gaps(ts)].sort((a, b) => a - b)
  const q = (p) => Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))])
  return { n: ts.length, perSec: +(ts.length / secs).toFixed(1), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: Math.round(s.at(-1)) }
}
const fz = JSON.parse(await evaluate(`JSON.stringify((({ frames, frozen, events, dsum, dmax, adaptive }) => ({ adaptive, frozenSec: +(frozen / 60).toFixed(2), events, delayAvg: +(dsum / frames).toFixed(3), delayMax: +dmax.toFixed(3) }))(window.__fz))`))
const result = { move: MOVE, bot: BOT, secs, animals: stat(arr.animals), peer: arr.state.length > 1 ? stat(arr.state) : null, frozen: fz }
console.log(`${MOVE} · ${BOT === 'bot' ? '둘이' : '혼자'} (${secs}초)`)
console.log(`  동물 메시지 간격(ms): ${JSON.stringify(result.animals)}`)
if (result.peer) console.log(`  상대 모습 간격(ms): ${JSON.stringify(result.peer)}`)
console.log(`  동물 멈춤: ${fz.events}번 · 모두 ${fz.frozenSec}초 · 늦춤 평균 ${fz.delayAvg}초 (최대 ${fz.delayMax}) ${fz.adaptive ? '' : '(늦춤 고정 0.25초 판)'}`)
if (OUT) writeFileSync(OUT, JSON.stringify({ ...result, arrivals: arr }))
clearInterval(timer)
bot?.close()
await close()
process.exit()
