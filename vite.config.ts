import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'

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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), publicHashes()],
  test: {
    exclude: [...configDefaults.exclude, '.claude/**', 'tools/**'],
  },
})
