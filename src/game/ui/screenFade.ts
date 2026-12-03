/** 장면 전환 시간 (초): 어두워지기 → 까만 채로 잠깐 → 밝아지기 */
export const FADE = { out: 0.18, hold: 0.14, in: 0.32 }

/** 전환이 시작된 때 (performance.now() 초). 전환 중이 아니면 null */
let startedAt: number | null = null

/** 전환 시작 뒤 t 초일 때 까만 막의 불투명도 (0 = 안 보임, 1 = 새까맘). 끝났으면 0 */
export function fadeOpacity(t: number): number {
  if (t < 0) return 0
  if (t < FADE.out) return t / FADE.out
  if (t < FADE.out + FADE.hold) return 1
  const back = (t - FADE.out - FADE.hold) / FADE.in
  return back >= 1 ? 0 : 1 - back
}

/**
 * 화면을 까맣게 덮었다가 다시 연다. 새까매진 순간에 act 를 부른다 (순간이동처럼 장면이 확 바뀌는 일).
 * 이미 전환 중이면 아무것도 하지 않는다 (E 를 연달아 눌러도 한 번만)
 */
export function fadeThrough(act: () => void) {
  if (startedAt !== null) return
  startedAt = performance.now() / 1000
  window.setTimeout(act, (FADE.out + FADE.hold / 2) * 1000)
  window.setTimeout(() => (startedAt = null), (FADE.out + FADE.hold + FADE.in) * 1000)
}

/** 지금 까만 막의 불투명도 (FadeOverlay 가 매 프레임 읽는다) */
export const fadeNow = (): number => (startedAt === null ? 0 : fadeOpacity(performance.now() / 1000 - startedAt))
