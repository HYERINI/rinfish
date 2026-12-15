// 빌드 결과(dist)를 배포 서버처럼 brotli 로 줄여 보내는 작은 서버. 배포 전 브랜치를 deploy-measure.mjs 로 재 보려고 쓴다.
// 사용: node tools/serve-dist.mjs [dist 폴더] [포트]  →  node tools/deploy-measure.mjs http://127.0.0.1:포트
// 압축은 brotli(5), 한 번 줄인 파일은 메모리에 둔다. 캐시 헤더는 vercel.json 과 같은 뜻으로 단순하게 흉내 낸다 (주소에 ?v 또는 /assets/ 면 1년)
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import zlib from 'node:zlib'

const DIST = process.argv[2] ?? 'dist'
const PORT = Number(process.argv[3] ?? 5300)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ktx2': 'image/ktx2', '.bin': 'application/octet-stream' }
const packed = new Map()

createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  let file = join(DIST, normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, ''))
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html')
  if (!packed.has(file)) packed.set(file, zlib.brotliCompressSync(readFileSync(file), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }))
  const longCache = url.pathname.startsWith('/assets/') || url.searchParams.has('v')
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'content-encoding': 'br',
    'cache-control': longCache ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
  })
  res.end(packed.get(file))
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT} (${DIST})`))
