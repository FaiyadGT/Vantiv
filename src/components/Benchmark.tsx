import { useEffect, useMemo, useState } from 'react'
import { PriceChart } from './Chart'
import { api, signedPct, usd } from '../lib/paper'
import type { Point } from '../lib/market'

type Row = { date: string; account: number; benchmark: number }
type Perf = {
  ready: boolean; message?: string; benchmark: string; benchmark_name: string; benchmarks: Record<string, string>; start: string
  starting_cash: number; yield_pct: number; weekly?: boolean; series?: Row[]; missing?: string[]
  account_return_pct?: number; benchmark_return_pct?: number; difference_pct?: number
  account_drawdown_pct?: number; benchmark_drawdown_pct?: number; dividends_missed_pct?: number; trades?: number; source?: string
}

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', opts)

/** The paper account's value since its last reset next to an index fund bought with the same cash on the same day. */
export function Benchmark({ version }: { version: string }) {
  const [symbol, setSymbol] = useState('SPY')
  const [perf, setPerf] = useState<Perf | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    api<Perf>(`/performance?benchmark=${symbol}`).then((p) => { if (live) { setPerf(p); setError('') } }).catch((e) => live && setError((e as Error).message))
    return () => { live = false }
  }, [symbol, version])

  const chart = useMemo(() => {
    if (!perf?.ready || !perf.series) return null
    const points: Point[] = perf.series.map((r) => ({ v: r.account, label: day(r.date, { month: 'short', day: 'numeric', year: 'numeric' }), tick: day(r.date, { month: 'short', day: 'numeric' }) }))
    return { points, overlays: [{ name: perf.benchmark, values: perf.series.map((r) => r.benchmark) }] }
  }, [perf])

  const diff = perf?.difference_pct ?? 0
  return <section className="card benchmark" aria-labelledby="benchmark-title">
    <div className="card-head">
      <div><h2 id="benchmark-title">Compared with an index</h2>
        <p className="muted small">Your account since {perf ? day(perf.start, { month: 'short', day: 'numeric', year: 'numeric' }) : '…'} next to {usd(perf?.starting_cash ?? 0, 0)} put into an index fund on the same day and left alone.</p></div>
      <label className="field inline">Index
        <select className="input" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
          {Object.entries(perf?.benchmarks ?? { SPY: 'S&P 500 (SPY)' }).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {perf && !perf.ready && <p className="muted">{perf.message}</p>}
    {perf?.ready && chart && <>
      <div className="stat-row">
        <div className="stat"><span className="stat-label">Your account</span><b className={`delta ${(perf.account_return_pct ?? 0) >= 0 ? 'up' : 'down'}`}>{signedPct(perf.account_return_pct ?? 0)}</b></div>
        <div className="stat"><span className="stat-label">{perf.benchmark}</span><b className={`delta ${(perf.benchmark_return_pct ?? 0) >= 0 ? 'up' : 'down'}`}>{signedPct(perf.benchmark_return_pct ?? 0)}</b></div>
        <div className="stat"><span className="stat-label">Difference</span><b>{diff > 0 ? `Ahead by ${diff.toFixed(2)} pts` : diff < 0 ? `Behind by ${Math.abs(diff).toFixed(2)} pts` : 'Level'}</b></div>
        <div className="stat"><span className="stat-label">Worst drop from a high</span><b>{(perf.account_drawdown_pct ?? 0).toFixed(1)}% <span className="muted small">vs {(perf.benchmark_drawdown_pct ?? 0).toFixed(1)}%</span></b></div>
      </div>
      <PriceChart points={chart.points} overlays={chart.overlays} format={(v) => usd(v, 0)} height={220} name="Your account"
        label={`Your paper account compared with ${perf.benchmark_name}`} />
      <details className="assumptions">
        <summary>How this is worked out</summary>
        <ul>
          <li>Your account’s value is rebuilt for each {perf.weekly ? 'week' : 'trading day'} from your filled orders and closing prices. Today’s figure on the account card uses live prices, so it can differ a little.</li>
          <li>The index line buys {usd(perf.starting_cash, 0)} of {perf.benchmark} at the close of the first trading day and never trades.</li>
          <li><b>Price return only.</b> Dividends aren’t added to either side. {perf.benchmark} pays roughly {perf.yield_pct}% a year, about {perf.dividends_missed_pct?.toFixed(2)}% over this period, so a real index fund would have done that much better. Any dividends your own holdings paid aren’t counted either.</li>
          <li>Cash earns no interest here. In a real brokerage account idle cash usually earns some.</li>
          <li>No commissions, taxes or currency effects on either side.</li>
          {perf.missing && perf.missing.length > 0 && <li>No price history for {perf.missing.join(', ')}, so those holdings are valued at the last price you traded them at.</li>}
        </ul>
      </details>
    </>}
  </section>
}
