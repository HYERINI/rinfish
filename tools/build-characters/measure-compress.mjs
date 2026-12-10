// 모델 압축 효과 재기 — public 아래(섬 models, 초원 meadow/models) glb 를 메모리에서만 압축해 보고 크기를 비교한다. 원본 파일은 건드리지 않는다.
// 실제로 받는 양은 Vercel 이 brotli 로 한 번 더 줄여 보내므로 "brotli 뒤 크기"로 비교한다.
// 쓰는 법: node measure-compress.mjs [결과 json 경로]
// 주의 (2026-12-10 물고기 시범): meshopt 'medium' 은 위치 좌표도 줄이는데, 뼈대가 있는 모델은 되돌리는 배율이 뼈대(inverseBindMatrices)로 간다.
//   게임은 물고기 크기를 지오메트리로만 재서(modelBounds restBox) 물고기가 점처럼 작아졌다. 위치를 빼고 줄이면 전송 절감이 1.11→1.08MB 로 거의 없다.
//   적용하려면 크기 재는 코드부터 뼈대를 따지게 고쳐야 한다 (docs/perf/2026-12-10-load)
// 바깥 그림(colormap.png)을 쓰는 파일은 json+bin 을 이어 붙여 재므로 실제 배포 glb 크기와 조금 다르다
import { Logger, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MODELS = path.resolve(HERE, '../../public')
const OUT = process.argv[2]

await MeshoptEncoder.ready
await MeshoptDecoder.ready
const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.WARN))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })

// Vercel 의 정적 파일 brotli 단계를 정확히 알 수 없어 중간(5)과 최대(11)를 둘 다 잰다
const br = (buf, q) => zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: q } }).length

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) yield* walk(p)
    else if (e.name.endsWith('.glb')) yield p
  }
}

const VARIANTS = {
  // meshopt 'medium' 은 좌표 양자화까지 같이 한다. 구조를 바꾸는 dedup·prune 은 빼고 압축만 잰다
  meshopt: async (doc) => {
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  },

}

async function packKeepingExternalImages(doc) {
  const external = doc.getRoot().listTextures().filter((t) => t.getURI())
  if (!external.length) return Buffer.from(await io.writeBinary(doc))
  // writeBinary 는 그림을 안에 넣어 버리므로, 바깥 그림을 쓰는 파일은 json + bin 만 더해 원본과 같은 기준으로 맞춘다
  const { json, resources } = await io.writeJSON(doc, { format: 'glb' })
  const imgs = new Set(external.map((t) => t.getURI()))
  const parts = [Buffer.from(JSON.stringify(json))]
  for (const [uri, data] of Object.entries(resources)) if (!imgs.has(uri)) parts.push(Buffer.from(data))
  return Buffer.concat(parts)
}

const rows = []
for (const file of walk(MODELS)) {
  const rel = path.relative(MODELS, file)
  const raw = fs.readFileSync(file)
  const row = { file: rel, raw: raw.length, br5: br(raw, 5), br11: br(raw, 11) }
  for (const [name, fn] of Object.entries(VARIANTS)) {
    // 바깥 그림(Kenney colormap.png 등)을 쓰는 파일이 있어 경로로 읽는다. 바깥 그림은 원본 크기에도 안 들어가니 밖에 둔 채 잰다
    const doc = await io.read(file)
    await fn(doc)
    const out = await packKeepingExternalImages(doc)
    row[name] = { raw: out.length, br5: br(out, 5), br11: br(out, 11) }
  }
  rows.push(row)
}

const sum = (f) => rows.reduce((a, r) => a + f(r), 0)
const mb = (n) => (n / 1e6).toFixed(2) + 'MB'
console.log(`모델 ${rows.length}개`)
console.log(`지금      파일 ${mb(sum((r) => r.raw))} · brotli(5) ${mb(sum((r) => r.br5))} · brotli(11) ${mb(sum((r) => r.br11))}`)
for (const name of Object.keys(VARIANTS)) {
  console.log(`${name.padEnd(9)} 파일 ${mb(sum((r) => r[name].raw))} · brotli(5) ${mb(sum((r) => r[name].br5))} · brotli(11) ${mb(sum((r) => r[name].br11))}`)
}
const groups = {}
for (const r of rows) {
  const g = r.file.split('/').slice(0, -1).join('/')
  groups[g] ??= { n: 0, now: 0, m: 0 }
  Object.assign(groups[g], { n: groups[g].n + 1, now: groups[g].now + r.br5, m: groups[g].m + r.meshopt.br5 })
}
console.log('\n폴더별 (brotli 5 기준, 지금 → meshopt)')
for (const [g, v] of Object.entries(groups).sort((a, b) => b[1].now - a[1].now)) {
  console.log(`  ${g.padEnd(34)} ${String(v.n).padStart(3)}개  ${mb(v.now)} → ${mb(v.m)}`)
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify(rows, null, 1))
