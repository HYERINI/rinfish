import { useEffect, useRef } from 'react'
import { fadeNow } from './screenFade'

/** 장면 전환 까만 막 (불투명도만 매 프레임 바꾼다, React 다시 그리기 없이). 클릭은 통과시킨다 */
export function FadeOverlay() {
  const fade = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      if (fade.current) fade.current.style.opacity = String(fadeNow())
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return <div ref={fade} style={{ position: 'absolute', inset: 0, zIndex: 1000, background: '#000', opacity: 0, pointerEvents: 'none' }} />
}
