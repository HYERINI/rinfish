import { create } from 'zustand'
import type { Gender } from '../data/types'
import { useProgressStore } from './progressStore'

/** 첫 로딩 화면이 닫혔는지 (LoadingScreen 이 닫기 시작할 때 true) */
export const useLoadingStore = create<{ done: boolean }>()(() => ({ done: false }))

/**
 * NPC 가 gender 캐릭터 파일을 지금 불러도 되는지. 캐릭터 파일은 성별마다 약 1.5MB 라,
 * 내 캐릭터와 같은 성별(어차피 받는 파일)이면 바로, 다른 성별이면 로딩 화면이 닫힌 뒤에 부른다.
 * 그러면 로딩 화면은 내 캐릭터 파일 하나만 기다리고, 다른 성별 NPC 는 게임 시작 뒤 조금 늦게 나타난다
 */
export function useNpcModelReady(gender: Gender): boolean {
  const mine = useProgressStore((s) => s.look?.gender)
  const done = useLoadingStore((s) => s.done)
  return done || gender === mine
}
