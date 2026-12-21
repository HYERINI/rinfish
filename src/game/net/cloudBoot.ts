import { LOGIN_WAIT_MS, STARTUP_WAIT_MS, hubLoginUrl, hubLogoutUrl, saveUrl } from '../logic/cloudSync'
import { SAVE_KEY, flushProgressSave, onProgressSaved, useProgressStore } from '../stores/progressStore'
import { useCloudStore } from '../stores/cloudStore'
import { useSessionStore } from '../stores/sessionStore'
import { createCloudSave, type CloudSave } from './cloudSave'
import { ROOM_SERVER } from './serverUrl'

function localStore(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** 서버 저장. 방 서버 주소가 없으면 null (지금처럼 브라우저에만 저장) */
export const cloud: CloudSave | null = ROOM_SERVER
  ? createCloudSave({
      base: saveUrl(ROOM_SERVER),
      loginUrl: hubLoginUrl(ROOM_SERVER),
      logoutUrl: hubLogoutUrl(ROOM_SERVER),
      fetch: (...a) => fetch(...a),
      storage: localStore(),
      now: () => Date.now(),
      readSave: () => localStore()?.getItem(SAVE_KEY) ?? null,
      writeSave: (raw) => localStore()?.setItem(SAVE_KEY, raw),
      rehydrate: () => Promise.resolve(useProgressStore.persist.rehydrate()),
      flushLocal: flushProgressSave,
      onStatus: (status) => useCloudStore.setState({ status, code: cloud?.code() ?? null }),
      notify: (text) => useSessionStore.getState().notify(text),
      onBackup: (backup) => useCloudStore.setState({ backup }),
      resetLocal: () => useProgressStore.getState().resetProgress(),
      onAccount: (account) => useCloudStore.setState({ account }),
    })
  : null

let started = false

/**
 * 한 번만: 서버와 맞추기 시작. 로딩 화면은 끝나거나 3초가 지나면 닫힐 수 있다. 이 탭이 게임 잠금을 잡은 뒤에만 부른다.
 * hubToken: 허브 로비가 주소에 붙여 준 로그인 토큰 (docs/hub/game-entry-contract.md v4). 방 서버에만 보낸다.
 * 토큰이 있으면 로그인하고 계정의 진행을 받느라 로딩 화면이 조금 더(7초까지) 기다린다
 */
export function startCloud(hubToken: string | null = null) {
  if (!cloud || started) return
  started = true
  useCloudStore.setState({ ready: false, code: cloud.code(), backup: cloud.backup(), account: cloud.account() })
  onProgressSaved(() => cloud.markDirty())
  const ready = () => useCloudStore.setState({ ready: true, code: cloud.code(), backup: cloud.backup(), account: cloud.account() })
  const wait = setTimeout(ready, hubToken ? LOGIN_WAIT_MS : STARTUP_WAIT_MS)
  void cloud.start(hubToken).finally(() => {
    clearTimeout(wait)
    ready()
  })
  window.addEventListener('pagehide', () => cloud.hide())
  document.addEventListener('visibilitychange', () => document.hidden && cloud.hide())
}
