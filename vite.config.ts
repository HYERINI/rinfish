import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'
import { contentSecurityPolicy } from './buildtime/csp.ts'

/** 내용 지문을 붙일 public/ 파일 (three.js 로더로 받는 모델·그림) */
const HASHED = /\.(glb|gltf|bin|png|jpe?g|webp|ktx2)$/i
const VIRTUAL = 'virtual:public-hashes'

/**
 * 빌드할 때 public/ 모델·그림 파일마다 내용 지문(8자)을 만들어 virtual:public-hashes 로 내보낸다.
 * 게임은 받을 때 주소 뒤에 ?v=지문 을 붙이고 (src/game/assetVersion.ts), vercel.json 은 ?v 가 붙은 주소만 1년 캐시한다.
 * 파일이 바뀌면 지문도 바뀌어 새로 받는다. 개발 서버·테스트에선 빈 표 (지문 없이 그대로 받는다)
 */
function publicHashes(): Plugin {
  let build = false
  let root = ''
  return {
    name: 'public-hashes',
    configResolved(c) {
      build = c.command === 'build'
      root = c.publicDir
    },
    resolveId: (id) => (id === VIRTUAL ? '\0' + VIRTUAL : undefined),
    load(id) {
      if (id !== '\0' + VIRTUAL) return
      const map: Record<string, string> = {}
      const walk = (dir: string) => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const p = join(dir, e.name)
          if (e.isDirectory()) walk(p)
          else if (HASHED.test(e.name)) map['/' + relative(root, p).split(sep).join('/')] = createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 8)
        }
      }
      if (build && root) walk(root)
      return `export default ${JSON.stringify(map)}`
    },
  }
}

/**
 * 물리 엔진(rapier) wasm 을 코드에 글자(base64)로 넣지 않고 따로 .wasm 파일로 받게 한다 (빌드 때만).
 * @react-three/rapier 가 쓰는 rapier3d-compat 는 wasm 1.6MB 를 base64 로 rapier.mjs 안에 넣어 두어 게임 코드의 60% 를 차지했다.
 * 그래서 코드를 다 받아야 모델을 부르기 시작했다. 같은 패키지에 같은 내용의 .wasm 파일이 있어, init 이 그 주소를 받게 바꾼다.
 * 패키지가 바뀌어 모양이 안 맞으면 빌드를 멈춘다 (조용히 글자 판으로 돌아가지 않게). 개발 서버는 그대로 둔다
 */
function rapierWasmFile(): Plugin {
  const INLINED = /\b[\w$]+\.toByteArray\("[A-Za-z0-9+/=]{100000,}"\)\.buffer/g
  return {
    name: 'rapier-wasm-file',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!/rapier3d-compat[\\/]rapier\.mjs$/.test(id)) return
      const found = code.match(INLINED)
      if (found?.length !== 1) this.error(`rapier.mjs 안 wasm 글자를 ${found?.length ?? 0}곳에서 찾았다 (1곳이어야 한다). 패키지 버전을 확인할 것`)
      const wasm = join(dirname(id), 'rapier_wasm3d_bg.wasm').split(sep).join('/')
      return { code: `import __rapierWasmUrl from ${JSON.stringify(wasm + '?url')};\n` + code.replace(INLINED, '{ module_or_path: __rapierWasmUrl }'), map: null }
    },
    // 게임 코드가 돌아 Physics 가 init 을 부를 때까지 기다리지 않고, 페이지를 열자마자 wasm 을 받기 시작한다.
    // init 은 fetch(주소)로 받으므로 as="fetch" + crossorigin 이어야 같은 요청으로 쳐서 두 번 받지 않는다
    transformIndexHtml(html, ctx) {
      const wasm = Object.keys(ctx.bundle ?? {}).find((f) => /rapier_wasm3d_bg-[\w-]+\.wasm$/.test(f))
      if (!wasm) return html
      return [{ tag: 'link', attrs: { rel: 'preload', href: '/' + wasm, as: 'fetch', type: 'application/wasm', crossorigin: '' }, injectTo: 'head' }]
    },
  }
}

/**
 * 빌드한 index.html 맨 앞에 내용 보안 정책(CSP)을 <meta> 로 넣는다 (정책 내용과 까닭은 buildtime/csp.ts).
 * 서버 헤더(vercel.json)가 아니라 여기서 넣는 까닭: 방 서버 주소가 빌드 환경 변수라, 빌드할 때 같이 넣어야 주소가 바뀌어도 어긋나지 않는다.
 * 개발 서버에는 넣지 않는다 (Vite 가 고친 코드를 바로 끼워 넣는 방식이 이 정책에 막힌다)
 */
function cspMeta(): Plugin {
  const CHARSET = /<meta charset="UTF-8" ?\/?>/i
  let room: string | undefined
  return {
    name: 'csp-meta',
    apply: 'build',
    configResolved(c) {
      room = c.env.VITE_ROOM_SERVER as string | undefined
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        // 글자 판 선언 바로 뒤, 코드를 부르는 태그보다 앞. 자리를 못 찾으면 정책 없이 나가지 않게 빌드를 멈춘다
        if (!CHARSET.test(html)) throw new Error('index.html 에서 <meta charset> 을 못 찾아 CSP 를 넣지 못했다')
        return html.replace(CHARSET, (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(room)}" />`)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), publicHashes(), rapierWasmFile(), cspMeta()],
  test: {
    exclude: [...configDefaults.exclude, '.claude/**', 'tools/**'],
  },
})
