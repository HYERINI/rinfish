import { useState, type CSSProperties } from 'react'
import { summarize } from '../logic/cloudSync'
import type { CloudBackup } from '../net/cloudSave'
import { button } from './styles'

const note: CSSProperties = { margin: 0, fontSize: 13, opacity: 0.75 }

/** 11월 26일 14:05 */
function when(ms: number): string {
  const d = new Date(ms)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${two(d.getHours())}:${two(d.getMinutes())}`
}

function summary(raw: string) {
  try {
    return summarize(JSON.parse(raw)) ?? { coins: 0, dex: 0 }
  } catch {
    return { coins: 0, dex: 0 }
  }
}

/** ESC 메뉴: 서버 것으로 덮어쓰기 전 진행으로 되돌리기 (확인 뒤) 와 백업 지우기 */
export function BackupRow({ backup, onRestore, onClear }: { backup: CloudBackup; onRestore: () => Promise<boolean>; onClear: () => void }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const s = summary(backup.raw)
  if (asking) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <p style={{ margin: 0, fontSize: 14 }}>
          지금 진행을 덮어쓰기 전 진행(코인 {s.coins}, 도감 {s.dex}종)으로 되돌릴까요? 되돌린 진행이 서버에 가장 새 진행으로 올라가요.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            style={{ ...button, flex: 1 }}
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await onRestore()
              setBusy(false)
              setAsking(false)
            }}
          >
            {busy ? '되돌리는 중…' : '되돌리기'}
          </button>
          <button style={{ ...button, flex: 1, opacity: 0.8 }} disabled={busy} onClick={() => setAsking(false)}>
            취소
          </button>
        </div>
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <button style={button} onClick={() => setAsking(true)}>
        ↩️ 덮어쓰기 전 진행으로 되돌리기 (코인 {s.coins}, 도감 {s.dex}종, {when(backup.savedAt)})
      </button>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <p style={{ ...note, flex: 1 }}>다른 곳의 진행으로 바뀌기 전 이 브라우저의 진행이에요.</p>
        <button style={{ ...button, minHeight: 28, fontSize: 12, opacity: 0.8 }} onClick={onClear}>
          백업 지우기
        </button>
      </div>
    </div>
  )
}

/**
 * ESC 메뉴: 이 브라우저에서 허브 계정 나가기 (같은 브라우저를 다른 사람이 쓸 때). 한 번 더 물어본 뒤 나간다.
 * 계정의 진행은 서버에 남고, 이 브라우저는 로그인 전 손님 진행으로 돌아간다. 다시 로그인은 로비에서만 한다.
 * onLogout 이 false 면(서버에 못 닿음) 그대로 로그인 상태라 까닭을 보인다. true 면 메뉴가 복구 코드 화면으로 바뀌어 이 줄은 사라진다
 */
export function HubLogoutRow({ onLogout }: { onLogout: () => Promise<boolean> }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const leave = async () => {
    setBusy(true)
    setError(null)
    const ok = await onLogout()
    setBusy(false)
    if (!ok) {
      setAsking(false)
      setError('지금은 로그아웃하지 못했어요. 서버 연결을 확인하고 잠시 뒤 다시 해 주세요')
    }
  }
  if (asking) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <p style={{ margin: 0, fontSize: 14 }}>로그아웃할까요? 이 브라우저는 로그인하기 전의 손님 진행으로 돌아가요.</p>
        <p style={note}>계정의 진행은 서버에 남아 있어요. 허브 로비에서 로그인하고 다시 들어오면 이어 할 수 있어요.</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={{ ...button, flex: 1 }} disabled={busy} onClick={() => void leave()}>
            {busy ? '나가는 중…' : '로그아웃'}
          </button>
          <button style={{ ...button, flex: 1, opacity: 0.8 }} disabled={busy} onClick={() => setAsking(false)}>
            취소
          </button>
        </div>
      </div>
    )
  }
  return (
    <>
      {error && <p style={{ ...note, color: '#ff8a80', opacity: 1 }}>{error}</p>}
      <button style={{ ...button, opacity: 0.85 }} onClick={() => setAsking(true)}>
        🚪 이 브라우저에서 로그아웃
      </button>
    </>
  )
}
