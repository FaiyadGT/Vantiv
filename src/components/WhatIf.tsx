import { useMemo, useState } from 'react'
import { FlaskConical, History } from 'lucide-react'
import { PriceChart, pointIndexAt, type Level, type Marker } from './Chart'
import { useQuotes, sourceName } from '../lib/marketData'
import { SYMBOL_PATTERN } from '../lib/hooks'
import { signedPct, signedUsd, usd } from '../lib/paper'
import type { Point } from '../lib/market'

const DAY = 86400
const iso = (d: Date) => d.toISOString().slice(0, 10)
const toSeconds = (date: string) => Date.parse(`${date}T16:00:00Z`) / 1000
const dateOf = (p: Point) => (p.t ? new Date(p.t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : p.label)

export type WhatIfResult = {
  entryIndex: number; exitIndex: number; entry: number; exit: number; shares: number; cost: number
  pnl: number; pct: number; reason: 'stop' | 'target' | 'end'; days: number
  worst: number; best: number; holdExit: number; holdPct: number; stop?: number; target?: number
}

/** Replays a hypothetical buy on past closes. Stops and targets are checked against closes only. */
export function simulate(points: Point[], entryAt: number, exitAt: number, amount: number, stopPct: number | null, targetPct: number | null): WhatIfResult | string {
  if (points.length < 2 || points[0].t === undefined) return 'Prices for this ticker don’t include dates, so a what-if can’t be run.'
  const entryIndex = pointIndexAt(points, entryAt)
  if (entryIndex === null) return 'That entry date is outside the price history available here.'
  let exitIndex = pointIndexAt(points, exitAt) ?? points.length - 1
  if (exitIndex <= entryIndex) return 'Pick an exit date after the entry date.'
  const entry = points[entryIndex].v
  const shares = Math.floor(amount / entry)
  if (shares < 1) return `${usd(amount)} doesn’t buy a whole share at ${usd(entry)}.`
  const stop = stopPct ? entry * (1 - stopPct / 100) : undefined
  const target = targetPct ? entry * (1 + targetPct / 100) : undefined
  let reason: WhatIfResult['reason'] = 'end'
  let worst = 0, best = 0
  const holdExitIndex = exitIndex
  for (let i = entryIndex + 1; i <= holdExitIndex; i++) {
    const v = points[i].v
    worst = Math.min(worst, (v - entry) / entry)
    best = Math.max(best, (v - entry) / entry)
    if (stop !== undefined && v <= stop) { reason = 'stop'; exitIndex = i; break }
    if (target !== undefined && v >= target) { reason = 'target'; exitIndex = i; break }
  }
  const exit = points[exitIndex].v
  const holdExit = points[holdExitIndex].v
  return {
    entryIndex, exitIndex, entry, exit, shares, cost: shares * entry,
    pnl: shares * (exit - entry), pct: ((exit - entry) / entry) * 100, reason,
    days: Math.round((points[exitIndex].t! - points[entryIndex].t!) / DAY),
    worst: worst * 100, best: best * 100, holdExit, holdPct: ((holdExit - entry) / entry) * 100, stop, target,
  }
}

export function WhatIf({ symbol: initial }: { symbol: string }) {
  const today = new Date()
  const yearAgo = new Date(today.getTime() - 365 * DAY * 1000)
  const [form, setForm] = useState({ symbol: SYMBOL_PATTERN.test(initial) ? initial : 'SPY', entry: iso(new Date(today.getTime() - 180 * DAY * 1000)), exit: '', amount: '1000', stop: '8', target: '15' })
  const [run, setRun] = useState<typeof form | null>(null)
  const [error, setError] = useState('')
  const long = run ? toSeconds(run.entry) < yearAgo.getTime() / 1000 + 5 * DAY : false
  const quotes = useQuotes(run ? [run.symbol] : [], long ? '5Y' : '1Y')
  const entry = run ? quotes[run.symbol] : undefined

  const result = useMemo(() => {
    if (!run || !entry?.data) return null
    const pct = (s: string) => { const n = Number(s); return s.trim() && n > 0 ? n : null }
    return simulate(entry.data.points, toSeconds(run.entry), run.exit ? toSeconds(run.exit) : Date.now() / 1000, Number(run.amount), pct(run.stop), pct(run.target))
  }, [run, entry?.data])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const symbol = form.symbol.trim().toUpperCase()
    if (!SYMBOL_PATTERN.test(symbol)) { setError('Enter a ticker, like AAPL.'); return }
    if (!form.entry || form.entry >= iso(today)) { setError('Pick an entry date in the past.'); return }
    if (form.entry < iso(new Date(today.getTime() - 5 * 365 * DAY * 1000))) { setError('Entry dates can go back up to five years.'); return }
    if (form.exit && form.exit <= form.entry) { setError('The exit date has to come after the entry date.'); return }
    const amount = Number(form.amount)
    if (!(amount >= 10 && amount <= 10_000_000)) { setError('Enter an amount between $10 and $10,000,000.'); return }
    for (const [k, label] of [['stop', 'Stop'], ['target', 'Target']] as const) {
      const v = Number(form[k]); if (form[k].trim() && !(v > 0 && v < (k === 'stop' ? 100 : 1000))) { setError(`${label} has to be a positive percentage${k === 'stop' ? ' below 100' : ''}.`); return }
    }
    setError(''); setRun({ ...form, symbol })
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: k === 'symbol' ? e.target.value.toUpperCase().replace(/\s/g, '') : e.target.value })
  const r = result && typeof result !== 'string' ? result : null
  const points = entry?.data?.points ?? []
  const markers: Marker[] = r ? [{ i: r.entryIndex, label: 'Hypothetical buy', kind: 'buy' }, { i: r.exitIndex, label: r.reason === 'stop' ? 'Stop hit' : r.reason === 'target' ? 'Target hit' : 'Exit', kind: 'sell' }] : []
  const levels: Level[] = r ? [{ v: r.entry, label: 'Entry', kind: 'entry' as const }, ...(r.stop ? [{ v: r.stop, label: 'Stop', kind: 'stop' as const }] : []), ...(r.target ? [{ v: r.target, label: 'Target', kind: 'target' as const }] : [])] : []

  return <section className="card whatif" aria-labelledby="whatif-title">
    <div className="card-head"><h2 id="whatif-title"><History size={16} /> What if? <span className="tag tag-sim"><FlaskConical size={12} /> Simulation</span></h2></div>
    <p className="muted small">See how a hypothetical buy would have played out on past prices. Nothing is traded and your paper account doesn’t change. Results use hindsight, so they say nothing about what will happen next.</p>
    <form className="whatif-form" onSubmit={submit} noValidate>
      <label className="field">Ticker<input className="input" value={form.symbol} onChange={set('symbol')} maxLength={12} /></label>
      <label className="field">Buy on<input className="input" type="date" value={form.entry} onChange={set('entry')} max={iso(today)} /></label>
      <label className="field">Sell on<input className="input" type="date" value={form.exit} onChange={set('exit')} max={iso(today)} aria-describedby="whatif-exit-hint" /></label>
      <label className="field">Amount ($)<input className="input" inputMode="decimal" value={form.amount} onChange={set('amount')} /></label>
      <label className="field">Stop (% below)<input className="input" inputMode="decimal" value={form.stop} onChange={set('stop')} placeholder="none" /></label>
      <label className="field">Target (% above)<input className="input" inputMode="decimal" value={form.target} onChange={set('target')} placeholder="none" /></label>
      <button className="btn btn-primary">Run simulation</button>
    </form>
    <p className="muted small" id="whatif-exit-hint">Leave “Sell on” blank to hold until the latest close. Dates can go back five years.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div aria-live="polite">
      {run && !entry?.data && entry?.status !== 'error' && <p className="muted small">Loading past prices for {run.symbol}…</p>}
      {run && entry?.status === 'error' && <p className="form-error">Couldn’t load prices for {run.symbol}: {entry.error}</p>}
      {typeof result === 'string' && <p className="form-error">{result}</p>}
      {r && run && entry?.data && <>
        {entry.data.source === 'sample' && <p className="warn-note">These are generated sample prices, not real history, so this result is only an illustration.</p>}
        <h3 className="whatif-headline">Simulated result: <span className={r.pnl >= 0 ? 'up' : 'down'}>{signedUsd(r.pnl)} ({signedPct(r.pct)})</span></h3>
        <dl className="whatif-stats">
          <div><dt>Hypothetical buy</dt><dd>{r.shares.toLocaleString('en-US')} shares at {usd(r.entry)} on {dateOf(points[r.entryIndex])}</dd></div>
          <div><dt>{r.reason === 'stop' ? 'Stopped out' : r.reason === 'target' ? 'Target reached' : 'Sold'}</dt><dd>{usd(r.exit)} on {dateOf(points[r.exitIndex])}, {r.days} days later</dd></div>
          <div><dt>Worst point while held</dt><dd className={r.worst < 0 ? 'down' : ''}>{signedPct(r.worst)}</dd></div>
          <div><dt>Best point while held</dt><dd className={r.best > 0 ? 'up' : ''}>{signedPct(r.best)}</dd></div>
          {r.reason !== 'end' && <div><dt>Holding to {run.exit ? 'your exit date' : 'the latest close'} instead</dt><dd>{signedPct(r.holdPct)}</dd></div>}
        </dl>
        <PriceChart points={points} format={(v) => usd(v)} label={`${run.symbol} what-if simulation`} height={240} markers={markers} levels={levels} />
        <ul className="whatif-notes muted small">
          <li>Stops and targets are checked against {long ? 'weekly' : 'daily'} closes only. Real stops can fill worse, for example when a price gaps down overnight.</li>
          <li>No commissions, dividends or taxes are included.</li>
          <li>Prices from {entry.data.source === 'sample' ? 'generated sample data' : sourceName[entry.data.source]}.</li>
        </ul>
      </>}
    </div>
  </section>
}
