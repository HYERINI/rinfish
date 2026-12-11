import { describe, expect, it } from 'vitest'
import { versionedUrl } from './assetVersion'

const TABLE = { '/models/fish/koi.glb': 'abcd1234', '/meadow/models/kenney/Textures/colormap.png': 'ffff0000' }
const ORIGIN = 'https://seommaeul.vercel.app'
const v = (url: string, base = '/') => versionedUrl(url, TABLE, base, ORIGIN)

describe('versionedUrl', () => {
  it('표에 있는 public 파일에 지문을 붙인다 (절대·상대·전체 주소)', () => {
    expect(v('/models/fish/koi.glb')).toBe('/models/fish/koi.glb?v=abcd1234')
    expect(v('models/fish/koi.glb')).toBe('models/fish/koi.glb?v=abcd1234')
    expect(v(`${ORIGIN}/meadow/models/kenney/Textures/colormap.png`)).toBe(`${ORIGIN}/meadow/models/kenney/Textures/colormap.png?v=ffff0000`)
  })
  it('앱이 하위 경로(base)에 올라가 있어도 public 안 경로로 찾는다', () => {
    expect(v('/game/models/fish/koi.glb', '/game/')).toBe('/game/models/fish/koi.glb?v=abcd1234')
  })
  it('표에 없거나, 다른 서버·blob·data 주소, 이미 ? 가 붙은 주소는 그대로 둔다', () => {
    for (const url of ['/models/fish/none.glb', 'https://example.com/models/fish/koi.glb', 'blob:https://seommaeul.vercel.app/1234', 'data:image/png;base64,AAAA', '/models/fish/koi.glb?x=1']) {
      expect(v(url)).toBe(url)
    }
  })
})
