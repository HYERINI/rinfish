import { create } from 'zustand'
import type { Gender } from '../data/types'
import { landAt, type Land } from '../logic/land'
import { normalizePlace } from '../logic/place'
import { usePlaceStore } from './placeStore'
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

/** 이어서 시작할 자리가 있는 땅 (Game 이 자리를 고르는 것과 같은 검증. 처음이면 초원) */
export function startLand(): Land {
  const place = normalizePlace(usePlaceStore.getState().place, useProgressStore.getState().unlockedZones)
  return landAt(place.x, place.z) ?? 'meadow'
}

/**
 * land 의 모델을 지금 불러도 되는지. 시작하는 땅이면 바로, 다른 땅이면 로딩 화면이 닫힌 뒤에 부른다.
 * 섬과 초원은 130m 넘게 떨어져 있어 시작할 때 다른 땅은 멀리 작게 보이거나 안 보인다
 */
export function useLandModelsReady(land: Land): boolean {
  const done = useLoadingStore((s) => s.done)
  return done || startLand() === land
}
