import { useEffect, useState, type CSSProperties } from 'react'
import { gunRig } from '../guns/gunRig'
import { playerRig } from '../scene/Player'

const svg = (name: string) => `url(${import.meta.env.BASE_URL}meadow/models/crosshair/${name}.svg)`
/** 조준경 구멍 반지름 (화면 짧은 변 대비) */
const LENS = '44vmin'

/** 가운데 둥근 구멍만 비운 가림막 */
const lensHole = `radial-gradient(circle at center, transparent ${LENS}, #fff calc(${LENS} + 1px))`

/** 십자선 색, 가는 선 굵기(px), 가장자리 굵은 기둥 굵기(px)와 길이(렌즈 반지름 대비), 가운데서 아래로 내려가는 거리 눈금 [내려간 거리, 너비] (vmin) */
const LINE = 'rgba(0,0,0,0.88)'
const THIN = 1
const POST = { thick: 4, length: 0.55 }
const DROPS: [number, number][] = [[7, 5], [14, 7], [21, 9]]

/**
 * 조준경 십자선: 가운데는 가는 선 (과녁을 가리지 않는다), 왼쪽·오른쪽·아래 가장자리는 굵은 기둥 (어두운 곳에서도 가운데를 찾는다), 아래로 거리 눈금 셋.
 * 전에는 Kenney 십자 그림을 렌즈 크기로 늘려 썼는데 선 굵기가 렌즈 지름의 1/16 이라 멀리 있는 과녁을 다 가렸다
 */
function Reticle() {
  const post = `calc(${LENS} * ${POST.length})`
  return (
    <div style={{ ...centered, width: `calc(2 * ${LENS})`, height: `calc(2 * ${LENS})`, borderRadius: '50%', boxShadow: `inset 0 0 0 2px ${LINE}` }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: THIN, marginTop: -THIN / 2, background: LINE }} />
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: '50%', width: THIN, marginLeft: -THIN / 2, background: LINE }} />
      <div style={{ position: 'absolute', left: 0, width: post, top: '50%', height: POST.thick, marginTop: -POST.thick / 2, background: LINE }} />
      <div style={{ position: 'absolute', right: 0, width: post, top: '50%', height: POST.thick, marginTop: -POST.thick / 2, background: LINE }} />
      <div style={{ position: 'absolute', bottom: 0, height: post, left: '50%', width: POST.thick, marginLeft: -POST.thick / 2, background: LINE }} />
      {DROPS.map(([down, width]) => (
        <div key={down} style={{ position: 'absolute', left: '50%', top: `calc(50% + ${down}vmin)`, width: `${width}vmin`, height: THIN, marginLeft: `${-width / 2}vmin`, background: LINE }} />
      ))}
    </div>
  )
}

type Optic = { kind: 'scope' | 'holo'; label: string } | null

/**
 * 소총·저격총으로 조준하는 동안 (1인칭): 배율 단계(2.5x·4x·8x)면 둥근 조준경 화면 + 가는 십자선 (Reticle),
 * 소총 홀로(1x)면 화면 가운데 빨간 고리 (Kenney Crosshair Pack, CC0). 은지는 렌즈에 확대 화면을 따로 그렸지만 우리는 FOV 를 좁히고 화면을 덮는다 (한 번만 그린다)
 */
export function ScopeOverlay() {
  const [optic, setOptic] = useState<Optic>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const o = gunRig.optic && playerRig.firstPerson ? gunRig.optic : null
      const next: Optic = o ? { kind: o.mag > 1 ? 'scope' : 'holo', label: o.label } : null
      setOptic((prev) => (prev?.kind === next?.kind && prev?.label === next?.label ? prev : next))
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  if (!optic) return null
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 998 }} aria-label={`조준경 ${optic.label}`}>
      {optic.kind === 'scope' ? (
        <>
          {/* 둥근 구멍 바깥을 까맣게 덮는다 */}
          <div style={{ position: 'absolute', inset: 0, background: '#0a0a0a', mask: lensHole, WebkitMask: lensHole }} />
          <Reticle />
          <div style={{ ...centered, width: 4, height: 4, borderRadius: '50%', background: 'rgba(220,0,0,0.95)' }} />
        </>
      ) : (
        <div style={{ ...centered, width: 96, height: 96, background: '#ff4040', filter: 'drop-shadow(0 0 4px rgba(255,70,70,1))', mask: `${svg('holo')} center / contain no-repeat`, WebkitMask: `${svg('holo')} center / contain no-repeat` }} />
      )}
      <div style={{ position: 'absolute', left: '50%', bottom: '12%', transform: 'translateX(-50%)', color: '#fff', fontSize: 14, textShadow: '0 1px 2px #000' }}>배율 {optic.label} · 휠로 바꾸기</div>
    </div>
  )
}

const centered: CSSProperties = { position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
