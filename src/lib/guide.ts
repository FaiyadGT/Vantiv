// The getting-started guide: four steps that each tick themselves off from what the user actually does.
import { useEffect, useMemo, useRef, useState } from 'react'
import { defaultWatchlist } from './market'
import { loadJournal } from './paper'
import type { UserPrefs } from './progress'
import type { WatchItem } from './hooks'

export type StepId = 'watch' | 'chart' | 'trade' | 'review'
export const steps: { id: StepId; title: string; body: string; action: string; href?: string }[] = [
  { id: 'watch', title: 'Add a ticker to your watchlist', body: 'Pick a company you know. Prices, the one-month trend and price alerts all start from the watchlist.', action: 'Add a ticker' },
  { id: 'chart', title: 'Read a price chart', body: 'Learn what the line, the colours and the time ranges tell you, and how to read exact values.', action: 'Show me', href: '#/overview/AAPL' },
  { id: 'trade', title: 'Place a paper trade', body: 'Buy a few shares with virtual money and write a short plan: why, where you’d exit if wrong, and your target.', action: 'Open paper trading', href: '#/trade' },
  { id: 'review', title: 'Review it in your journal', body: 'Write what happened, tag any mistakes and grade how well you stuck to the plan. This is where the learning happens.', action: 'Open the journal', href: '#/journal' },
]

export type Guide = ReturnType<typeof useGuide>

export function useGuide({ signedIn, settings, loaded, saveSetting, watchlist, page }: {
  signedIn: boolean; settings: UserPrefs; loaded: boolean; saveSetting: (key: keyof UserPrefs, value: string) => void; watchlist: WatchItem[]; page: string
}) {
  const [trades, setTrades] = useState<{ any: boolean; reviewed: boolean } | null>(null)
  const hidden = settings.guide === 'dismissed' || settings.guide === 'finished'
  const active = signedIn && loaded && !hidden

  // Trades are checked when the guide is showing and the user lands on a page where a step can change.
  useEffect(() => {
    if (!active) return
    let live = true
    loadJournal().then((j) => { if (live) setTrades({ any: j.trades.length > 0, reviewed: j.trades.some((t) => t.reviewed_at) }) }).catch(() => undefined)
    return () => { live = false }
  }, [active, page])

  const done = useMemo<Record<StepId, boolean>>(() => ({
    watch: settings.guide_watch === 'done' || watchlist.some((w) => !defaultWatchlist.includes(w.symbol)),
    chart: settings.guide_chart === 'done',
    trade: Boolean(trades?.any),
    review: Boolean(trades?.reviewed),
  }), [settings.guide_watch, settings.guide_chart, watchlist, trades])
  const count = steps.filter((s) => done[s.id]).length
  const current = active && trades ? steps.find((s) => !done[s.id])?.id ?? null : null

  // Someone who had already done everything before the guide existed never needs to see it.
  const first = useRef(true)
  useEffect(() => {
    if (!active || !trades) return
    if (first.current && count === steps.length && !settings.guide) saveSetting('guide', 'finished')
    first.current = false
  }, [active, trades, count, settings.guide, saveSetting])

  return {
    visible: active && trades !== null, done, count, current, total: steps.length,
    complete: count === steps.length,
    markChart: () => saveSetting('guide_chart', 'done'),
    markWatch: () => { if (settings.guide_watch !== 'done') saveSetting('guide_watch', 'done') },
    dismiss: () => saveSetting('guide', 'dismissed'),
    finish: () => saveSetting('guide', 'finished'),
    show: () => saveSetting('guide', 'shown'),
  }
}
