import { useState } from 'react'
import { MEADOW_SMITHY } from '../data/meadow'
import { ITEMS, ORE_IDS } from '../data/meadowItems'
import { PICKAXES } from '../data/pickaxe'
import { minableOres } from '../logic/smith'
import { useProgressStore } from '../stores/progressStore'
import { BigButton, Kiosk, KioskDetail } from './Kiosk'
import { useFlash } from './useFlash'

function Pick({ size, color }: { size: number; color: string }) {
  return <span style={{ fontSize: size * 0.8, lineHeight: 1, filter: `drop-shadow(0 0 6px ${color})` }}>⛏️</span>
}

/** 강화 값 한 줄: "돌 6 · 구리 3 · 100 코인" */
function costText(tier: number): string {
  const cost = PICKAXES[tier]?.cost
  if (!cost) return '처음부터 가진 곡괭이'
  const ores = ORE_IDS.filter((id) => cost.ores[id]).map((id) => `${ITEMS[id].name} ${cost.ores[id]}`)
  return [...ores, `${cost.coins} 코인`].join(' · ')
}

/**
 * 마을 대장간 (E): 광석과 코인으로 곡괭이를 한 등급씩 강화한다 (돌 → 구리 → 철).
 * 좋은 곡괭이일수록 단단한 광석을 캐고 한 번에 더 많이 깎는다. 지금은 곡괭이만 (다른 도구는 나중에 줄을 더한다)
 */
export function SmithPanel() {
  const coins = useProgressStore((s) => s.coins)
  const items = useProgressStore((s) => s.items)
  const tier = useProgressStore((s) => s.pickTier)
  const next = Math.min(tier + 1, PICKAXES.length - 1)
  const [selected, setSelected] = useState(next)
  const [toast, flash] = useFlash()
  const pick = PICKAXES[selected]
  const cost = pick.cost
  const owned = selected <= tier
  const isNext = selected === tier + 1
  const lackCoins = !!cost && coins < cost.coins
  const lackOres = cost ? ORE_IDS.filter((id) => (cost.ores[id] ?? 0) > items[id]) : []
  const ores = minableOres(selected).map((id) => ITEMS[id].name).join(' · ')
  return (
    <Kiosk
      title={`⚒️ ${MEADOW_SMITHY.name}`}
      subtitle={MEADOW_SMITHY.greet}
      accent="#8d5a2b"
      coins={coins}
      cards={PICKAXES.map((p, i) => ({
        id: String(i),
        name: p.name,
        image: <Pick size={56} color={p.color} />,
        price: i <= tier ? '가지고 있어요' : costText(i),
        badge: i === tier ? '지금 쓰는 것' : undefined,
        dimmed: i > tier + 1,
        checked: i <= tier,
      }))}
      selectedId={String(selected)}
      onSelect={(id) => setSelected(Number(id))}
      detail={
        <KioskDetail
          image={<Pick size={96} color={pick.color} />}
          title={pick.name}
          lines={[
            `캘 수 있는 광석: ${ores}`,
            `한 번에 깎는 양 ${pick.power} (돌 곡괭이의 ${pick.power}배 빠르기)`,
            // 아직 없는 등급은 가진 양/드는 양을 한 줄로 (폰 가로 화면은 낮아서 줄을 아낀다)
            !cost ? '처음부터 가진 곡괭이' : owned ? `강화 값: ${costText(selected)}` : `재료: ${[...ORE_IDS.filter((id) => cost.ores[id]).map((id) => `${ITEMS[id].name} ${items[id]}/${cost.ores[id]}`), `${cost.coins} 코인`].join(' · ')}`,
          ]}
        >
          <BigButton
            label={owned ? '이미 가지고 있어요' : '강화하기'}
            sub={owned ? undefined : !isNext ? `${PICKAXES[selected - 1].name}부터 만들어야 해요` : lackOres.length ? `${lackOres.map((id) => ITEMS[id].name).join('·')}이(가) 모자라요 · 광산에서 캐요` : lackCoins ? '코인이 모자라요' : costText(selected)}
            disabled={owned || !isNext || lackCoins || lackOres.length > 0}
            onClick={() => {
              if (useProgressStore.getState().upgradePickaxe() === null) flash(`${pick.name} 완성! 더 단단한 광석을 캘 수 있어요`)
            }}
          />
        </KioskDetail>
      }
      toast={toast}
    />
  )
}
