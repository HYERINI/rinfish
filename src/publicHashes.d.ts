/** vite.config.ts 의 public-hashes 플러그인: public/ 안 경로('/models/a.glb') → 내용 지문 8자. 개발·테스트에선 빈 표 */
declare module 'virtual:public-hashes' {
  const hashes: Record<string, string>
  export default hashes
}
