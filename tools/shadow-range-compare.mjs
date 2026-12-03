// 초원 해 그림자 범위 방안 비교 (헤드리스 Chrome): 자리·시각·시점마다 "그림자 범위만" 바꿔 그려, 아주 넓게 다 그린 화면보다 그림자가 얼마나 빠지는지 픽셀로 센다.
// 한 시점의 방안들은 한 JS 작업 안에서 잇달아 그린다 (그 사이 게임 프레임이 안 돌아 동물·풀·시각이 그대로). 방안마다 드로우 콜도 같이 센다.
// 준비: npx vite --port 5190 --strictPort --host 127.0.0.1   (개발 서버 전용)
// 사용: node tools/shadow-range-compare.mjs [게임 주소] [결과 JSON] [mobile|desktop]
//   환경 변수: TIMES='[0.02,0.1,0.25,0.4,0.48]' (하루 진행도), SAVE=3 (차이가 큰 시점 몇 개를 PNG 로 남길지)
//   결과 JSON 옆에 이름-번호-방안.png (그린 화면), 이름-번호-빠짐-방안.png (빨강: 기준보다 그림자가 빠진 덩어리, 노랑: 가장자리 차이)
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openGame, wait } from './game-page.mjs'

const GAME = process.argv[2] ?? 'http://127.0.0.1:5190'
const OUT = process.argv[3] ?? join(tmpdir(), 'shadow-range-compare.json')
const MODE = process.argv[4] ?? 'mobile'
const TIMES = JSON.parse(process.env.TIMES ?? '[0.02,0.1,0.25,0.4,0.48]')
const SAVE = Number(process.env.SAVE ?? 3)

/**
 * 방안: a = 카메라가 보는 쪽으로 가운데를 옮기는 거리(m), h = 가운데에서 한 변까지(m), map = 그림자 지도 크기(없으면 게임 설정 그대로).
 * 첫째 '기준'은 아주 넓게(±60m) 촘촘히 그린 화면: 다른 방안은 이것과 비교한다. '흔들림'은 원래 범위를 옆으로 50cm 옮긴 것으로, 가장자리 계단 같은 잔차이의 크기를 본다
 */
const CONFIGS = [
  { id: '기준', a: 0, h: 60, map: 6144 },
  { id: '원래', a: 0, h: 22 },
  { id: '앞4·±20', a: 4, h: 20 },
  { id: '앞2·±22', a: 2, h: 22 },
  { id: '앞4·±22', a: 4, h: 22 },
  { id: '앞6·±22', a: 6, h: 22 },
  { id: '흔들림', a: 0, h: 22, side: 0.5 },
]
/** 잴 자리 [이름, x, z] (초원만: 이 해는 초원 것) */
const SPOTS = [
  ['초원 시작', 160, -12],
  ['초원 가운데', 140, 20],
  ['초원 물가', 95.5, -3],
  ['초원 집 안', 159, -3.5],
]
/** 그림자가 "빠졌다"고 볼 밝기 차이(0~255)와, 가장자리 계단을 지우려고 깎는 두께(픽셀) */
const BRIGHTER = 24
const ERODE = 2
/** 눈에 띄게 빠졌다고 볼 덩어리 크기 (픽셀) */
const VISIBLE = 200

const { evaluate, teleport, setTime, close, errors } = await openGame(GAME, MODE)
await evaluate(`(async () => {
  const { playerRig } = await __mod('/src/game/scene/Player.tsx')
  const { toMeadowLocal } = await __mod('/src/game/data/meadow.ts')
  const { meadowWorld } = await __mod('/src/meadow/meadowSingleton.ts')
  window.__pr = playerRig
  window.__toLocal = toMeadowLocal
  window.__sun = meadowWorld().lights.sun
  return true
})()`)

// 페이지 안 도우미: 시점 목록과, 한 시점을 방안마다 그려 비교하기
await evaluate(`
window.__cmp = (() => {
  const T = () => window.__three
  /** 가로·세로로 r 만큼 깎아 가는 선(그림자 가장자리 계단)은 지우고 덩어리만 남긴다 */
  function erode(mask, w, h, r) {
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = r; x < w - r; x++) { let ok = 1; for (let k = -r; k <= r && ok; k++) ok = mask[y * w + x + k]; tmp[y * w + x] = ok }
    let n = 0
    for (let y = r; y < h - r; y++) for (let x = 0; x < w; x++) { let ok = 1; for (let k = -r; k <= r && ok; k++) ok = tmp[(y + k) * w + x]; out[y * w + x] = ok; n += ok }
    return { n, out }
  }
  /** 시점: 3인칭 8방향(지금 게임 카메라를 플레이어 둘레로 돌림), 1인칭 조준 8방향(눈높이, 살짝 아래) */
  function views() {
    const { camera } = T()
    const p = window.__pr.position.clone()
    const base = { pos: camera.position.clone(), q: camera.quaternion.clone() }
    const Q = camera.quaternion.constructor, V = camera.position.constructor
    const up = new V(0, 1, 0)
    const out = []
    for (let i = 0; i < 8; i++) {
      const r = new Q().setFromAxisAngle(up, (i * Math.PI) / 4)
      out.push({ name: '3인칭 ' + i * 45 + '°', set: (cam) => { cam.position.copy(base.pos).sub(p).applyQuaternion(r).add(p); cam.quaternion.copy(r).multiply(base.q) } })
    }
    const fwd = new V(0, 0, -1).applyQuaternion(base.q); fwd.y = 0; fwd.normalize()
    for (let i = 0; i < 8; i++) {
      const f = fwd.clone().applyAxisAngle(up, (i * Math.PI) / 4)
      out.push({ name: '1인칭 조준 ' + i * 45 + '°', set: (cam) => { cam.position.copy(p).add(new V(0, 1.55, 0)).addScaledVector(f, 0.35); cam.lookAt(cam.position.clone().add(f).add(new V(0, -0.08, 0))) } })
    }
    return out
  }
  /** 한 시점을 방안마다 그린다. 첫 방안(기준)보다 밝아진(그림자가 빠진) 픽셀을 센다. 그린 뒤 카메라·해는 되돌린다 */
  function view(v, configs, images) {
    const { gl, scene, camera } = T()
    const ctx = gl.getContext()
    const sun = window.__sun, sc = sun.shadow.camera
    const map0 = sun.shadow.mapSize.x
    const setMap = (n) => { if (sun.shadow.mapSize.x !== n) { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null } }
    const save = { cp: camera.position.clone(), cq: camera.quaternion.clone(), sp: sun.position.clone(), tp: sun.target.position.clone(), h: sc.right }
    const offset = save.sp.clone().sub(save.tp)
    v.set(camera)
    camera.updateMatrixWorld()
    const look = camera.getWorldDirection(camera.position.clone())
    const p = window.__pr.position
    const w = ctx.drawingBufferWidth, h = ctx.drawingBufferHeight
    const res = {}, bufs = {}, imgs = {}
    for (const c of configs) {
      const len = Math.hypot(look.x, look.z)
      const k = len < 1e-6 ? 0 : (c.a * Math.min(1, len)) / len
      let fx = p.x + look.x * k, fz = p.z + look.z * k
      if (c.side && len > 1e-6) { fx += (-look.z / len) * c.side; fz += (look.x / len) * c.side }
      const [lx, lz] = window.__toLocal(fx, fz)
      sun.target.position.set(lx, save.tp.y, lz)
      sun.position.copy(sun.target.position).add(offset)
      sc.left = sc.bottom = -c.h; sc.right = sc.top = c.h
      sc.updateProjectionMatrix()
      setMap(c.map ?? map0)
      sun.updateMatrixWorld(); sun.target.updateMatrixWorld()
      gl.shadowMap.needsUpdate = true
      gl.render(scene, camera)
      res[c.id] = { calls: gl.info.render.calls }
      const buf = new Uint8Array(w * h * 4)
      ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, buf)
      bufs[c.id] = buf
      if (images) imgs[c.id] = gl.domElement.toDataURL('image/png')
    }
    const ref = bufs[configs[0].id]
    for (const c of configs.slice(1)) {
      const b = bufs[c.id], mask = new Uint8Array(w * h)
      let edge = 0
      for (let i = 0, j = 0; i < b.length; i += 4, j++) {
        if ((b[i] + b[i + 1] + b[i + 2] - ref[i] - ref[i + 1] - ref[i + 2]) / 3 > ${BRIGHTER}) { mask[j] = 1; edge++ }
      }
      const { n, out } = erode(mask, w, h, ${ERODE})
      res[c.id].missing = n
      res[c.id].missingRaw = edge
      if (images) {
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h
        const g2 = cv.getContext('2d'), id = g2.createImageData(w, h)
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const s = (h - 1 - y) * w + x, o = (y * w + x) * 4, gray = (b[s * 4] + b[s * 4 + 1] + b[s * 4 + 2]) / 6
          const [r, g, bl] = out[s] ? [255, 0, 0] : mask[s] ? [255, 200, 0] : [gray, gray, gray]
          id.data[o] = r; id.data[o + 1] = g; id.data[o + 2] = bl; id.data[o + 3] = 255
        }
        g2.putImageData(id, 0, 0)
        imgs['빠짐-' + c.id] = cv.toDataURL('image/png')
      }
    }
    setMap(map0)
    camera.position.copy(save.cp); camera.quaternion.copy(save.cq); camera.updateMatrixWorld()
    sun.position.copy(save.sp); sun.target.position.copy(save.tp)
    sc.left = sc.bottom = -save.h; sc.right = sc.top = save.h; sc.updateProjectionMatrix()
    return { name: v.name, res, px: w * h, imgs }
  }
  return {
    run: (configs) => views().map((v) => view(v, configs, false)),
    one: (configs, i) => view(views()[i], configs, true),
  }
})();
true`)

const results = []
for (const [spot, x, z] of SPOTS) {
  await teleport(x, z)
  await wait(6000)
  for (const t of TIMES) {
    await setTime(t)
    await wait(1200)
    const rows = JSON.parse(await evaluate(`JSON.stringify(__cmp.run(${JSON.stringify(CONFIGS)}))`))
    rows.forEach((r, i) => results.push({ spot, x, z, t, view: r.name, i, px: r.px, ...r.res }))
    const worst = CONFIGS.slice(1).map((c) => `${c.id} ${Math.max(...rows.map((r) => r.res[c.id].missing))}`)
    console.log(`${spot} t=${t}: 빠진 덩어리 최대(픽셀) ${worst.join(' · ')}`)
  }
}

// 방안마다 요약: 평균 콜(원래 대비), 눈에 띄게 빠진 시점 수, 원래보다 더/덜 빠진 시점 수
const summary = {}
for (const c of CONFIGS) {
  const calls = results.map((r) => r[c.id].calls - r['원래'].calls)
  const s = { meanCalls: +(results.reduce((a, r) => a + r[c.id].calls, 0) / results.length).toFixed(1), vsOriginal: +(calls.reduce((a, b) => a + b, 0) / calls.length).toFixed(1) }
  if (c.id !== '기준') {
    const m = results.map((r) => r[c.id].missing)
    Object.assign(s, {
      visible: m.filter((v) => v > VISIBLE).length,
      over1000: m.filter((v) => v > 1000).length,
      maxMissing: Math.max(...m),
      worseThanOriginal: results.filter((r) => r[c.id].missing - r['원래'].missing > VISIBLE).length,
      betterThanOriginal: results.filter((r) => r['원래'].missing - r[c.id].missing > VISIBLE).length,
    })
  }
  summary[c.id] = s
}
console.log(`\n시점 ${results.length}개 (화면 ${results[0].px.toLocaleString()} 픽셀), 눈에 띔 = 빠진 덩어리 ${VISIBLE}픽셀 넘음`)
console.table(summary)

// 원래와 가장 크게 달라진 시점들을 다시 그려 PNG 로 남긴다 (자리로 다시 가서 같은 시각·시점)
const diffOf = (r) => Math.max(...CONFIGS.slice(2).map((c) => Math.abs(r[c.id].missing - r['원래'].missing)))
const picks = [...results].sort((a, b) => diffOf(b) - diffOf(a)).slice(0, SAVE)
const saved = []
for (const [n, p] of picks.entries()) {
  await teleport(p.x, p.z)
  await wait(5000)
  await setTime(p.t)
  await wait(1200)
  const r = JSON.parse(await evaluate(`JSON.stringify(__cmp.one(${JSON.stringify(CONFIGS)}, ${p.i}))`))
  const files = {}
  for (const [k, url] of Object.entries(r.imgs)) {
    files[k] = OUT.replace(/\.json$/, '') + `-${n + 1}-${k}.png`
    writeFileSync(files[k], Buffer.from(url.split(',')[1], 'base64'))
  }
  saved.push({ spot: p.spot, t: p.t, view: r.name, res: r.res, files })
}
writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), game: GAME, mode: MODE, configs: CONFIGS, brighter: BRIGHTER, erode: ERODE, visible: VISIBLE, summary, saved, results, errors }, null, 2))
console.log(`결과: ${OUT} · 오류 ${errors.length}`)
close()
process.exit(0)
