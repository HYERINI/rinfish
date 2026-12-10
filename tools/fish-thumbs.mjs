// 물고기 사진 비교 (헤드리스 Chrome): 모든 어종의 도감 사진(fishThumbnail)을 PNG 로 저장하고, 기준 폴더가 있으면 픽셀을 비교한다.
// 모델 파일을 바꾸기(압축 등) 전후에 돌려서 생김새·크기·소품 위치가 그대로인지 본다.
// 준비: npx vite --port 5190 --strictPort --host 127.0.0.1
// 사용: node tools/fish-thumbs.mjs <저장 폴더> [기준 폴더] [게임 주소]
//   비교: 같은 이름 PNG 끼리 채널 차이가 THRESHOLD(기본 24) 넘는 픽셀 수. 0 에 가까우면 같다
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openGame } from './game-page.mjs'

const OUT = process.argv[2]
const BASE = process.argv[3]
const GAME = process.argv[4] ?? 'http://127.0.0.1:5190'
const THRESHOLD = Number(process.env.THRESHOLD ?? 24)
if (!OUT) throw new Error('저장 폴더를 주세요')
mkdirSync(OUT, { recursive: true })

const g = await openGame(GAME, 'desktop')
const shots = await g.evaluate(`(async () => {
  const { FISH_LOOKS } = await __mod('/src/game/data/fishLooks.ts')
  const { fishThumbnail } = await __mod('/src/game/scene/fishing/fishThumbnail.ts')
  const out = {}
  for (const id of Object.keys(FISH_LOOKS)) {
    try { out[id] = await fishThumbnail(id) } catch (e) { out[id] = 'ERR ' + e.message }
  }
  return out
})()`)

// 비교는 페이지의 캔버스로 PNG 를 풀어서 한다 (따로 PNG 라이브러리 없이)
const diff = BASE
  ? await g.evaluate(`(async () => {
      const shots = ${JSON.stringify(shots)}
      const base = ${JSON.stringify(Object.fromEntries(Object.keys(shots).map((id) => [id, existsSync(join(BASE, id + '.png')) ? 'data:image/png;base64,' + readFileSync(join(BASE, id + '.png')).toString('base64') : null])))}
      const pixels = async (url) => { const img = new Image(); img.src = url; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, c.width, c.height).data }
      const out = {}
      for (const [id, url] of Object.entries(shots)) {
        if (!base[id] || url.startsWith('ERR')) { out[id] = null; continue }
        const [a, b] = [await pixels(url), await pixels(base[id])]
        if (a.length !== b.length) { out[id] = -1; continue }
        let n = 0
        for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3])) > ${THRESHOLD}) n++
        out[id] = n
      }
      return out
    })()`)
  : null

let errors = 0
for (const [id, url] of Object.entries(shots)) {
  if (url.startsWith('ERR')) {
    errors++
    console.log(`  ${id}: ${url}`)
    continue
  }
  writeFileSync(join(OUT, id + '.png'), Buffer.from(url.split(',')[1], 'base64'))
}
console.log(`어종 ${Object.keys(shots).length}개 · 실패 ${errors} · 페이지 오류 ${g.errors.length}`)
if (diff) {
  const vals = Object.entries(diff).filter(([, n]) => n !== null)
  const changed = vals.filter(([, n]) => n !== 0).sort((a, b) => b[1] - a[1])
  console.log(`기준과 비교 (320×180 중 달라진 픽셀): 같음 ${vals.length - changed.length}개 · 다름 ${changed.length}개`)
  for (const [id, n] of changed.slice(0, 15)) console.log(`  ${id}: ${n}px`)
}
await g.close()
