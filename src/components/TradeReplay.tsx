import { useMemo, useState } from 'react'
import { PriceChart, pointIndexAt, type Level, type Marker } from './Chart'
import { ranges, type Range } from '../lib/market'
import { useQuotes } from '../lib/marketData'
import { usd, type Order } from '../lib/paper'

const parse = (iso: string | null) => (iso ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`) : null)
const DAY = 86400
const etKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })

/** The smallest chart range that still shows the trade's entry. */
function rangeFor(entry: Date): Range {
  const age = (Date.now() - entry.getTime()) / 1000
  if (etKey.format(entry) === etKey.format(new Date()) && age < DAY) return '1D'
  if (age < 6 * DAY) return '1W'
  if (age < 29 * DAY) return '1M'
  if (age < 88 * DAY) return '3M'
  if (age < 360 * DAY) return '1Y'
  return '5Y'
}

const change = (from: number, to: number) => `${to >= from ? '+' : '−'}${Math.abs(((to - from) / from) * 100).toFixed(1)}%`

/** The price around one trade: where it was bought and sold, the plan's stop and target, and how far it moved while held. */
export function TradeReplay({ trade, trades }: { trade: Order; trades: Order[] }) {
  const { buy, sell } = useMemo(() => {
    const at = (o: Order) => parse(o.filled_at)?.getTime() ?? 0
    if (trade.side === 'sell') {
      const opening = trades.filter((t) => t.side === 'buy' && t.symbol === trade.symbol && at(t) <= at(trade)).sort((a, b) => at(b) - at(a))[0]
      return { buy: opening, sell: trade }
    }
    const closing = trades.filter((t) => t.side === 'sell' && t.symbol === trade.symbol && at(t) >= at(trade)).sort((a, b) => at(a) - at(b))[0]
    return { buy: trade, sell: closing }
  }, [trade, trades])

  const entryAt = parse(buy?.filled_at ?? null) ?? parse(sell?.filled_at ?? null)!
  const [range, setRange] = useState<Range>(() => rangeFor(entryAt))
  const entry = useQuotes([trade.symbol], range)[trade.symbol]
  const points = entry?.data?.points

  const replay = useMemo(() => {
    if (!points?.length || points[0].t === undefined) return null
    const buyIdx = buy ? pointIndexAt(points, (parse(buy.filled_at)!.getTime()) / 1000) : null
    const sellIdx = sell ? pointIndexAt(points, (parse(sell.filled_at)!.getTime()) / 1000) : null
    const markers: Marker[] = []
    if (buy && buyIdx !== null) markers.push({ i: buyIdx, kind: 'buy', label: `Bought ${buy.qty} at ${usd(buy.fill_price ?? 0)}` })
    if (sell && sellIdx !== null) markers.push({ i: sellIdx, kind: 'sell', label: `Sold ${sell.qty} at ${usd(sell.fill_price ?? 0)}` })
    const stop = buy?.stop_price ?? sell?.stop_price ?? null
    const target = buy?.target_price ?? sell?.target_price ?? null
    const cost = sell?.avg_cost ?? buy?.fill_price ?? null
    const levels: Level[] = []
    if (stop) levels.push({ v: stop, kind: 'stop', label: 'Stop' })
    if (target) levels.push({ v: target, kind: 'target', label: 'Target' })
    if (cost && !buy) levels.push({ v: cost, kind: 'entry', label: 'Avg cost' })
    // Prices while the position was open, at this chart's resolution.
    const from = buyIdx ?? 0, to = sellIdx ?? points.length - 1
    const held = points.slice(Math.min(from, to), Math.max(from, to) + 1)
    let best = held[0], worst = held[0]
    for (const p of held) { if (p.v > best.v) best = p; if (p.v < worst.v) worst = p }
    const notes: string[] = []
    if (held.length <= 1 && buyIdx !== null && sellIdx !== null) notes.push('Bought and sold within the same bar, so there’s no price path in between. Try a shorter range if one is available.')
    if (cost && held.length > 1) notes.push(`While held: best ${usd(best.v)} (${change(cost, best.v)} vs cost, ${best.label}), worst ${usd(worst.v)} (${change(cost, worst.v)}, ${worst.label}).`)
    if (stop && held.some((p) => p.v <= stop)) notes.push(`The price traded at or below your ${usd(stop)} stop while you held${sell && (sell.fill_price ?? 0) < stop ? ', and you sold below it' : ''}.`)
    else if (stop && cost) notes.push(`It never reached your ${usd(stop)} stop at this chart’s resolution.`)
    if (target && held.some((p) => p.v >= target)) notes.push(`It reached your ${usd(target)} target${sell && (sell.fill_price ?? 0) < target ? `, but you sold at ${usd(sell.fill_price ?? 0)}` : ''}.`)
    if (sell && sellIdx !== null && sellIdx < points.length - 1) { const now = points[points.length - 1].v; notes.push(`Since you sold: ${usd(now)} (${change(sell.fill_price ?? now, now)}).`) }
    if (!sell) notes.push('Still open: the chart runs to the latest price.')
    if (buy && buyIdx === null) notes.push('The entry is before this chart’s range; pick a longer one to see it.')
    return { markers, levels, notes }
  }, [points, buy, sell])

  return <div className="replay">
    <div className="replay-head">
      <h3>Trade replay</h3>
      <div className="segmented" role="group" aria-label="Replay range">
        {ranges.map((r) => <button key={r} aria-pressed={r === range} className={r === range ? 'on' : ''} onClick={() => setRange(r)}>{r}</button>)}
      </div>
    </div>
    {!entry?.data ? <div className={`chart-empty small ${entry?.status === 'error' ? '' : 'loading'}`}>{entry?.status === 'error' ? `No price data for ${trade.symbol}.` : ''}</div>
      : !replay ? <p className="muted small">Replay needs live prices with times. {trade.symbol} is showing sample data right now.</p>
      : <>
        <PriceChart points={entry.data.points} format={(v) => usd(v)} label={`${trade.symbol} around this trade`} height={220} markers={replay.markers} levels={replay.levels} />
        <ul className="replay-notes">{replay.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        <p className="muted small">{range === '1D' ? '5-minute' : range === '1W' ? '30-minute' : range === '5Y' ? 'Weekly' : 'Daily'} prices, so moves inside each bar aren’t shown. B = buy, S = sell.</p>
      </>}
  </div>
}
