import { DefaultLoadingManager } from 'three'
import hashes from 'virtual:public-hashes'

/**
 * public/ 모델·그림 주소 뒤에 내용 지문(?v=)을 붙인다. 지문이 붙은 주소는 브라우저가 1년 동안 서버에 묻지 않고 쓴다 (vercel.json).
 * 같은 서버의 public/ 파일 중 지문 표에 있는 것만 바꾸고, 나머지(blob:, data:, 다른 서버, 표에 없는 파일)는 그대로 둔다.
 * base: 앱이 올라간 경로 (import.meta.env.BASE_URL)
 */
export function versionedUrl(url: string, table: Record<string, string>, base: string, origin: string): string {
  if (!/^(\/|https?:)/.test(url) && !/^[\w.-]+\//.test(url)) return url
  let u: URL
  try {
    u = new URL(url, origin + base)
  } catch {
    return url
  }
  if (u.origin !== origin || u.search) return url
  const path = '/' + decodeURIComponent(u.pathname).slice(base.length)
  const v = table[path]
  if (!v) return url
  return `${url}?v=${v}`
}

/**
 * three.js 로더(GLTFLoader·TextureLoader 등, drei useGLTF·useTexture 포함)가 받는 주소에 지문을 붙이게 한다. 앱 시작할 때 한 번 부른다.
 * 빌드에서만 표가 차 있어서 개발 서버에선 아무것도 안 바뀐다
 */
export function installAssetVersions(): void {
  if (!Object.keys(hashes).length) return
  const base = import.meta.env.BASE_URL
  const origin = location.origin
  DefaultLoadingManager.setURLModifier((url) => versionedUrl(url, hashes, base, origin))
}
