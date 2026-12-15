// 첫 로딩 측정 (헤드리스 Chrome): 로딩 화면이 닫힐 때까지 받은 모델·그림과, 게임 시작 뒤 뒤에서 더 받은 것을 캐릭터(남·여)마다 센다.
// 크기는 public/ 의 파일을 brotli(5)로 줄인 값 (배포 Vercel 이 보내는 양에 가깝다). 개발 서버는 압축 없이 보내서 그 값은 안 쓴다.
// 준비: npx vite --port 5190 --strictPort --host 127.0.0.1
// 사용: node tools/load-measure.mjs [게임 주소] [결과 JSON]
//   환경 변수: AFTER_MS=15000 (게임 시작 뒤 더 기다릴 시간)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { openGame, wait } from './game-page.mjs'

const GAME = process.argv[2] ?? 'http://127.0.0.1:5190'
const OUT = process.argv[3] ?? join(tmpdir(), 'load-measure.json')
const AFTER_MS = Number(process.env.AFTER_MS ?? 15000)
const PUBLIC = resolve(fileURLToPath(import.meta.url), '../../public')
// [이름, 캐릭터 프리셋(0 남, 1 여), 시작 자리(null = 처음 자리, 초원)]
const CASES = [
  ['남자 캐릭터', 0, null],
  ['여자 캐릭터', 1, null],
  ['남자 캐릭터 · 섬에서 시작', 0, { x: 0, z: 15 }],
]

const brCache = new Map()
function brSize(path) {
  if (!brCache.has(path)) {
    const file = join(PUBLIC, decodeURIComponent(path))
    brCache.set(path, existsSync(file) ? zlib.brotliCompressSync(readFileSync(file), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }).length : 0)
  }
  return brCache.get(path)
}
const total = (paths) => paths.reduce((a, p) => a + brSize(p), 0)
const mb = (n) => (n / 1e6).toFixed(2) + 'MB'
const isChar = (p) => p.includes('/models/characters/')

const results = []
for (const [name, preset, place] of CASES) {
  const g = await openGame(GAME, 'mobile', { preset, place })
  await wait(AFTER_MS)
  const all = await g.evaluate(`performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => /\\.(glb|png|jpe?g|webp|ktx2)$/.test(p))`)
  const start = [...new Set(g.filesAtStart)]
  const later = [...new Set(all)].filter((p) => !start.includes(p))
  const r = { name, preset, place, start, later, startBytes: total(start), laterBytes: total(later), errors: g.errors }
  results.push(r)
  console.log(`■ ${name}`)
  console.log(`  로딩 화면 동안 ${start.length}개 · ${mb(r.startBytes)} (캐릭터 파일: ${start.filter(isChar).map((p) => p.split('/').pop()).join(', ') || '없음'})`)
  console.log(`  게임 시작 뒤 ${AFTER_MS / 1000}초 동안 더 ${later.length}개 · ${mb(r.laterBytes)} (캐릭터 파일: ${later.filter(isChar).map((p) => p.split('/').pop()).join(', ') || '없음'})`)
  console.log(`  오류 ${g.errors.length}`)
  await g.close()
}
writeFileSync(OUT, JSON.stringify(results, null, 1))
