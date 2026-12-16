import { useGLTF } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { Suspense, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Vector3, type Group } from 'three'
import {
  BODY_PART_LABEL, BODY_PARTS, BODY_RANGES, DEFAULT_BODY, DYE_COLORS, GENDER_LABEL, HAIR_COLORS, HAIRS, HEIGHT_RANGE, LOOK_PRESETS, OUTFITS, SKIN_COLORS,
} from '../data/characterParts'
import { CHARACTER_FILES } from '../data/characters'
import type { CharacterLook, Gender, OutfitId } from '../data/types'
import { randomLook, switchGender } from '../logic/characterLook'
import { IDLE_ACTION } from '../logic/playerMotion'
import { PlayerModel, type PlayerModelHandle } from '../scene/PlayerModel'
import { useProgressStore } from '../stores/progressStore'
import { useSessionStore } from '../stores/sessionStore'
import { button, panelBox } from './styles'
import { ROOM_SERVER } from '../net/serverUrl'
import { cloud } from '../net/cloudBoot'
import { useCloudStore } from '../stores/cloudStore'
import { CloudRestoreForm } from './CloudRestore'

/** 자동 회전 속도 (라디안/초) */
const SPIN_SPEED = 0.4
/** 기본 체격(키 1)의 대략적인 키(m). 남 1.81, 여 1.77 */
const BASE_FIGURE_HEIGHT = 1.8
/** 화면 세로에서 캐릭터가 차지하는 비율. 나머지는 머리 위·발 아래 여백 */
const FIGURE_FILL = 0.78
const PREVIEW_FOV = 35

/** 지금 모습의 대략적인 키. 다리는 키의 절반쯤, 머리는 0.25쯤을 차지한다 */
function figureHeight(look: CharacterLook): number {
  const legs = 0.5 * (look.body.legLength - 1)
  const head = 0.13 * (look.body.head - 1)
  return BASE_FIGURE_HEIGHT * look.height * (1 + legs + head)
}

/**
 * 키가 커지면 카메라를 뒤로 빼서 머리 위 여백을 지킨다.
 * 기본 키보다 작을 땐 카메라를 그대로 둬서 작아진 게 그대로 보이게 한다 (발은 늘 같은 자리)
 */
function FramingCamera({ look }: { look: CharacterLook }) {
  const target = useRef(new Vector3())
  const eye = useRef(new Vector3())
  useFrame(({ camera }, delta) => {
    const h = Math.max(figureHeight(look), BASE_FIGURE_HEIGHT)
    const distance = (h / FIGURE_FILL / 2) / Math.tan(((PREVIEW_FOV / 2) * Math.PI) / 180)
    // 가운데보다 살짝 아래를 봐서 발이 아래 버튼에 가리지 않게 한다
    target.current.set(0, h * 0.47, 0)
    // 슬라이더를 움직일 때 툭 끊기지 않게 부드럽게 따라간다
    const k = 1 - Math.exp(-delta * 8)
    camera.position.lerp(eye.current.set(0, h * 0.55, distance), k)
    camera.lookAt(target.current)
  })
  return null
}

/** 미리보기 드래그: 누른 포인터 하나와 지금까지 돌린 각도 */
type PreviewDrag = { pointer: number | null; x: number; extra: number }

/** 미리보기: 천천히 돌고(멈출 수 있음), 미리보기 칸 어디든 끌어서(마우스·손가락) 돌릴 수 있다 */
function Preview({ look, spinning, drag }: { look: CharacterLook; spinning: boolean; drag: { current: PreviewDrag } }) {
  const turn = useRef<Group>(null)
  const model = useRef<PlayerModelHandle>(null)
  /** 자동 회전으로 돈 각도. 멈추면 그 자리에서 선다 */
  const spin = useRef(0)
  useFrame(({ clock }, delta) => {
    if (spinning) spin.current += delta * SPIN_SPEED
    if (turn.current) turn.current.rotation.y = spin.current + drag.current.extra
    model.current?.update(delta, clock.elapsedTime, null, IDLE_ACTION, 0, 0.5, false)
  })
  return (
    <group ref={turn}>
      <PlayerModel ref={model} look={look} />
    </group>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ margin: '10px 0' }}>
      <div style={{ fontSize: 13, opacity: 0.75, marginBottom: 4 }}>{label}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>{children}</div>
    </div>
  )
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button style={{ ...button, opacity: active ? 1 : 0.5 }} onClick={(e) => { onClick(); e.currentTarget.blur() }}>
      {children}
    </button>
  )
}

function Swatches({ colors, value, onChange }: { colors: string[]; value: string; onChange: (c: string) => void }) {
  return (
    <>
      {colors.map((c) => (
        <button key={c} aria-label={c} onClick={(e) => { onChange(c); e.currentTarget.blur() }}
          style={{ width: 26, height: 26, borderRadius: '50%', background: c, cursor: 'pointer', border: value === c ? '3px solid #ffd166' : '2px solid #555', pointerEvents: 'auto' }} />
      ))}
      {/* 직접 고르기 */}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 34, height: 28, pointerEvents: 'auto', background: 'none', border: 'none' }} />
    </>
  )
}

/** 옷 염색: "원래 색" + 견본 + 직접 고르기 */
function DyePicker({ value, onChange }: { value: string | null; onChange: (c: string | null) => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', width: '100%', marginTop: 2 }}>
      <Choice active={value === null} onClick={() => onChange(null)}>원래 색</Choice>
      <Swatches colors={DYE_COLORS} value={value ?? '#ffffff'} onChange={onChange} />
    </div>
  )
}

function Slider({ label, value, range, onChange }: { label: string; value: number; range: [number, number]; onChange: (v: number) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, margin: '4px 0' }}>
      <span style={{ width: 84 }}>{label}</span>
      <input type="range" min={range[0]} max={range[1]} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ flex: 1, pointerEvents: 'auto' }} />
      <span style={{ width: 40, textAlign: 'right' }}>{value.toFixed(2)}</span>
    </label>
  )
}

/** 캐릭터 꾸미기. firstTime 이면 취소가 없고 완료해야 닫힌다 */
export function CharacterCreator({ firstTime }: { firstTime: boolean }) {
  const saved = useProgressStore((s) => s.look)
  const [draft, setDraft] = useState<CharacterLook>(saved ?? LOOK_PRESETS[0].look)
  const [spinning, setSpinning] = useState(true)
  const [restoring, setRestoring] = useState(false)
  // 허브 계정으로 저장하는 동안에는 복구 코드로 바꾸지 않는다
  const account = useCloudStore((s) => s.account)
  const drag = useRef<PreviewDrag>({ pointer: null, x: 0, extra: 0 })
  // 성별을 바꿔 보면 다른 캐릭터 파일이 필요하다. 꾸미기 화면을 열 때 둘 다 받아 둔다
  useEffect(() => {
    for (const file of Object.values(CHARACTER_FILES)) useGLTF.preload(`${import.meta.env.BASE_URL}models/${file}`)
  }, [])
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current.pointer === e.pointerId) drag.current.pointer = null
  }
  const set = (patch: Partial<CharacterLook>) => setDraft((d) => ({ ...d, ...patch }))
  // 처음 만든 뒤 방 서버가 있으면 혼자/같이 고르는 창으로
  const restored = () => {
    setRestoring(false)
    // 받은 진행에 생김새가 있으면 꾸미기를 건너뛰고 시작 창(방 서버가 있으면) 또는 탐험으로
    if (useProgressStore.getState().look) useSessionStore.getState().setMode(ROOM_SERVER ? 'lobby' : 'explore')
  }
  const close = () => useSessionStore.getState().setMode(firstTime && ROOM_SERVER ? 'lobby' : 'explore')
  const done = () => {
    useProgressStore.getState().setLook(draft)
    close()
  }

  return (
    <div className="cc" style={{ ...panelBox, width: 'min(960px, 96vw)', maxHeight: '92vh', padding: 16 }}>
      <style>{CC_CSS}</style>
      {/* 미리보기 칸: 끌면 돈다. 손가락으로 끌어도 페이지가 움직이지 않게 touch-action: none (CSS) */}
      <div
        className="cc-preview"
        onPointerDown={(e) => {
          // 회전 멈추기 버튼은 그대로 누르게 둔다
          if (drag.current.pointer !== null || (e.target as Element).closest('button')) return
          // 포인터를 붙잡아 두면 칸 밖에서 손을 떼도 pointerup 이 여기로 온다
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current.pointer = e.pointerId
          drag.current.x = e.clientX
        }}
        onPointerMove={(e) => {
          if (drag.current.pointer !== e.pointerId) return
          drag.current.extra += (e.clientX - drag.current.x) * 0.01
          drag.current.x = e.clientX
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        <Canvas camera={{ position: [0, 1, 5.6], fov: PREVIEW_FOV }}>
          <ambientLight intensity={1} />
          <directionalLight position={[2, 4, 3]} intensity={1.8} />
          <FramingCamera look={draft} />
          <Suspense fallback={null}>
            <Preview look={draft} spinning={spinning} drag={drag} />
          </Suspense>
        </Canvas>
        <button
          style={{ ...button, position: 'absolute', left: 10, bottom: 10, fontSize: 13 }}
          onClick={(e) => {
            setSpinning((s) => !s)
            e.currentTarget.blur()
          }}
        >
          {spinning ? '⏸ 회전 멈추기' : '▶ 다시 돌리기'}
        </button>
      </div>

      <div className="cc-options">
        <h2 style={{ margin: '0 0 4px', fontSize: 20 }}>{firstTime ? '나만의 낚시꾼 만들기' : '옷장'}</h2>

        <Row label="기본 꾸밈">
          {LOOK_PRESETS.map((p) => (
            <Choice key={p.id} active={false} onClick={() => setDraft(p.look)}>{p.name}</Choice>
          ))}
          <Choice active onClick={() => setDraft(randomLook(Math.random))}>🎲 랜덤</Choice>
        </Row>

        <Row label="성별">
          {(['male', 'female'] as Gender[]).map((g) => (
            <Choice key={g} active={draft.gender === g} onClick={() => setDraft((d) => switchGender(d, g))}>{GENDER_LABEL[g]}</Choice>
          ))}
        </Row>

        <Row label="피부색"><Swatches colors={SKIN_COLORS} value={draft.skinColor} onChange={(c) => set({ skinColor: c })} /></Row>

        <Row label="머리 모양">
          {HAIRS.map((h) => <Choice key={h.id} active={draft.hair === h.id} onClick={() => set({ hair: h.id })}>{h.name}</Choice>)}
          {draft.gender === 'male' && <Choice active={draft.beard} onClick={() => set({ beard: !draft.beard })}>수염 {draft.beard ? '있음' : '없음'}</Choice>}
        </Row>
        <Row label="머리색"><Swatches colors={HAIR_COLORS} value={draft.hairColor} onChange={(c) => set({ hairColor: c })} /></Row>

        {(['top', 'bottom', 'shoes'] as const).map((slot) => (
          <Row key={slot} label={{ top: '윗옷', bottom: '바지', shoes: '신발' }[slot]}>
            {OUTFITS.map((o) => <Choice key={o.id} active={draft[slot] === o.id} onClick={() => set({ [slot]: o.id as OutfitId })}>{o.name}</Choice>)}
            <DyePicker value={draft.dye[slot]} onChange={(c) => setDraft((d) => ({ ...d, dye: { ...d.dye, [slot]: c } }))} />
          </Row>
        ))}
        <Row label="소품·옷 색">
          <Choice active={draft.hood} onClick={() => set({ hood: !draft.hood })}>후드 {draft.hood ? '씀' : '벗음'}</Choice>
          <Choice active={draft.outfitColor === 'base'} onClick={() => set({ outfitColor: 'base' })}>기본 색</Choice>
          <Choice active={draft.outfitColor === 'alt'} onClick={() => set({ outfitColor: 'alt' })}>다른 색</Choice>
        </Row>

        <Row label="몸">
          <div style={{ width: '100%' }}>
            <Slider label="키" value={draft.height} range={HEIGHT_RANGE} onChange={(v) => set({ height: v })} />
            {BODY_PARTS.map((part) => (
              <Slider key={part} label={BODY_PART_LABEL[part]} value={draft.body[part]} range={BODY_RANGES[part]}
                onChange={(v) => setDraft((d) => ({ ...d, body: { ...d.body, [part]: v } }))} />
            ))}
            <Choice active={false} onClick={() => set({ height: 1, body: DEFAULT_BODY })}>몸 부위 초기화</Choice>
          </div>
        </Row>

        {firstTime && cloud && !account && (restoring ? <CloudRestoreForm onDone={restored} /> : (
          <button style={{ ...button, opacity: 0.85, marginTop: 12 }} onClick={() => setRestoring(true)}>
            🔑 이미 하던 진행이 있어요 (코드로 이어 하기)
          </button>
        ))}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
          {!firstTime && <button style={{ ...button, background: '#555', color: '#fff' }} onClick={close}>취소</button>}
          <button style={button} onClick={done}>완료</button>
        </div>
      </div>
    </div>
  )
}

/**
 * 넓은 화면: 왼쪽 미리보기 + 오른쪽 고르기 목록(스크롤).
 * 휴대폰 세로: 위 미리보기 + 아래 목록. 휴대폰 가로(낮은 화면): 미리보기 칸 최소 높이를 없애 패널 안에 들어가게
 */
const CC_CSS = `
.cc { display: flex; gap: 16px; }
.cc-preview { position: relative; flex: 0 0 42%; min-height: 420px; background: radial-gradient(#3a5068, #16212e); border-radius: 10px;
  touch-action: none; cursor: grab; }
.cc-options { flex: 1; min-height: 0; overflow-y: auto; padding-right: 12px; color-scheme: dark; -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain; touch-action: pan-y; }
.cc-options input[type=range] { min-height: 28px; }
@media (pointer: coarse) {
  .cc-options button { min-height: 36px; }
}
@media (max-height: 520px) {
  .cc-preview { min-height: 0; }
}
@media (max-width: 640px) {
  .cc { flex-direction: column; gap: 10px; height: 92vh; }
  .cc-preview { flex: 0 0 34%; min-height: 0; }
  .cc-options { padding-right: 4px; }
}
`
