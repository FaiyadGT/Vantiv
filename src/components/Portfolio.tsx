import { useMemo, useState } from 'react'
import { PieChart, ShieldAlert } from 'lucide-react'
import { classify } from '../lib/sectors'
import { signedUsd, usd, type PaperState } from '../lib/paper'

type View = 'ticker' | 'sector' | 'type'
const POSITION_CAP = 25, SECTOR_CAP = 40, RISK_CAP = 2

const pct = (v: number, digits = 1) => `${v.toFixed(digits)}%`

/** Where the paper account's money is, how concentrated it is, and what a drop in prices would cost. */
export function Portfolio({ state }: { state: PaperState }) {
  const [view, setView] = useState<View>('ticker')
  const [drop, setDrop] = useState(20)
  const [scope, setScope] = useState('all')
  const { account, positions, orders } = state
  const equity = account.equity || 1

  const rows = useMemo(() => positions.map((p) => {
    const stops = orders.filter((o) => o.status === 'pending' && o.order_type === 'stop' && o.side === 'sell' && o.symbol === p.symbol && o.limit_price)
    const covered = Math.min(p.qty, stops.reduce((n, o) => n + o.qty, 0))
    const stop = covered ? stops.reduce((sum, o) => sum + (o.limit_price ?? 0) * o.qty, 0) / stops.reduce((n, o) => n + o.qty, 0) : null
    return { ...p, ...classify(p.symbol), weight: (p.market_value / equity) * 100, covered, stop }
  }).sort((a, b) => b.market_value - a.market_value), [positions, orders, equity])

  const invested = rows.reduce((s, r) => s + r.market_value, 0)
  const groups = useMemo(() => {
    const key = (r: (typeof rows)[number]) => (view === 'ticker' ? r.symbol : view === 'sector' ? r.sector : r.type)
    const map = new Map<string, number>()
    for (const r of rows) map.set(key(r), (map.get(key(r)) ?? 0) + r.market_value)
    const list = [...map.entries()].map(([name, value]) => ({ name, value, weight: (value / equity) * 100 })).sort((a, b) => b.value - a.value)
    if (account.cash > 0.005) list.push({ name: 'Cash', value: account.cash, weight: (account.cash / equity) * 100 })
    return list
  }, [rows, view, equity, account.cash])

  const sectors = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of rows) map.set(r.sector, (map.get(r.sector) ?? 0) + r.market_value)
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [rows])
  const largest = rows[0]
  const top3 = rows.slice(0, 3).reduce((s, r) => s + r.weight, 0)
  const effective = invested ? 1 / rows.reduce((s, r) => s + (r.market_value / invested) ** 2, 0) : 0
  const topSector = sectors[0]
  const stopRisk = rows.reduce((s, r) => s + (r.stop !== null ? Math.max(0, r.last - r.stop) * r.covered : 0), 0)
  const unprotected = rows.filter((r) => r.covered < r.qty)

  const hit = rows.filter((r) => scope === 'all' || (scope === 'largest' ? r === largest : r.sector === scope))
  const x = drop / 100
  const scenario = hit.map((r) => {
    const plain = r.market_value * x
    const perShare = r.last * x
    const capped = r.stop !== null ? Math.min(perShare, Math.max(0, r.last - r.stop)) : perShare
    return { r, plain, withStops: r.covered * capped + (r.qty - r.covered) * perShare }
  })
  const lossPlain = scenario.reduce((s, v) => s + v.plain, 0)
  const lossStops = scenario.reduce((s, v) => s + v.withStops, 0)
  const anyStops = rows.some((r) => r.covered > 0)

  if (!rows.length) return <section className="card portfolio">
    <div className="card-head"><h2><PieChart size={15} /> Portfolio & risk</h2></div>
    <p className="muted small">All {usd(account.cash, 0)} is in cash. Buy something to see how your money is spread out and what a market drop would cost.</p>
  </section>

  return <section className="card portfolio" aria-labelledby="portfolio-title">
    <div className="card-head"><h2 id="portfolio-title"><PieChart size={15} /> Portfolio & risk</h2><span className="muted small">{pct((invested / equity) * 100, 0)} invested · {pct((account.cash / equity) * 100, 0)} cash</span></div>
    <div className="portfolio-grid">
      <div>
        <div className="segmented" role="group" aria-label="Group holdings by">
          {([['ticker', 'Ticker'], ['sector', 'Sector'], ['type', 'Asset type']] as [View, string][]).map(([v, label]) => <button key={v} aria-pressed={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}</button>)}
        </div>
        <table className="table compact alloc">
          <caption className="sr-only">Holdings by {view === 'type' ? 'asset type' : view}, as a share of account value</caption>
          <thead className="sr-only"><tr><th scope="col">{view}</th><th scope="col">Share</th><th scope="col">Value</th></tr></thead>
          <tbody>{groups.map((g) => <tr key={g.name} className={g.name === 'Cash' ? 'cash' : ''}>
            <th scope="row">{g.name}{view === 'ticker' && g.name !== 'Cash' && <span className="muted small"> {classify(g.name).sector === 'Unclassified' ? '' : classify(g.name).sector}</span>}</th>
            <td className="alloc-bar"><span className="bar"><i style={{ width: `${Math.min(100, g.weight)}%` }} /></span><b>{pct(g.weight)}</b></td>
            <td className="num">{usd(g.value, 0)}</td>
          </tr>)}</tbody>
        </table>
        {rows.some((r) => r.sector === 'Unclassified') && view !== 'ticker' && <p className="muted small">Unclassified: tickers VANTIV doesn’t have sector data for.</p>}
      </div>

      <div>
        <dl className="risk-facts">
          <div><dt>Largest position</dt><dd className={largest.weight > POSITION_CAP ? 'warn' : ''}>{largest.symbol} {pct(largest.weight)}</dd></div>
          <div><dt>Top 3 positions</dt><dd>{pct(top3)}</dd></div>
          <div><dt title="1 ÷ sum of squared weights">Effective number of positions</dt><dd>{effective.toFixed(1)} <span className="muted small">of {rows.length}</span></dd></div>
          <div><dt>Largest sector</dt><dd className={topSector && (topSector[1] / equity) * 100 > SECTOR_CAP && topSector[0] !== 'Unclassified' ? 'warn' : ''}>{topSector ? `${topSector[0]} ${pct((topSector[1] / equity) * 100)}` : '—'}</dd></div>
          <div><dt>Loss if every stop is hit</dt><dd className={(stopRisk / equity) * 100 > RISK_CAP * Math.max(1, rows.length) ? 'warn' : ''}>{anyStops ? `${usd(stopRisk, 0)} (${pct((stopRisk / equity) * 100)})` : 'No stop-loss orders'}</dd></div>
        </dl>
        <ul className="risk-notes">
          {largest.weight > POSITION_CAP && <li><ShieldAlert size={13} /> {largest.symbol} is over {POSITION_CAP}% of the account. One bad day there moves your whole account. <a href="#/learn/position-sizing">Position sizing</a></li>}
          {topSector && topSector[0] !== 'Unclassified' && (topSector[1] / equity) * 100 > SECTOR_CAP && <li><ShieldAlert size={13} /> {pct((topSector[1] / equity) * 100, 0)} is in {topSector[0]}. Stocks in one sector tend to fall together, so this is less diversified than {rows.length} positions sounds.</li>}
          {unprotected.length > 0 && <li><ShieldAlert size={13} /> No stop-loss order on {unprotected.map((r) => r.symbol).join(', ')}{unprotected.some((r) => r.covered > 0) ? ' (or only part of it)' : ''}. <a href="#/learn/stop-orders">Stop orders</a></li>}
          {rows.length >= 3 && effective >= 3 && largest.weight <= POSITION_CAP && <li className="good">Spread across {rows.length} positions with no single one over {POSITION_CAP}%.</li>}
        </ul>
      </div>
    </div>

    <div className="scenario">
      <h3>What if prices fall?</h3>
      <div className="scenario-controls">
        <label className="field">If
          <select className="input select" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">every position</option>
            <option value="largest">only {largest.symbol}</option>
            {sectors.filter(([s]) => s !== 'Unclassified').map(([s]) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="field scenario-range">falls by <b>{drop}%</b>
          <input type="range" min={5} max={60} step={5} value={drop} onChange={(e) => setDrop(Number(e.target.value))} aria-valuetext={`${drop} percent`} />
        </label>
      </div>
      <dl className="scenario-result" aria-live="polite">
        <div><dt>Without stops</dt><dd className="down">{signedUsd(-lossPlain)}</dd><span className="muted small">{pct((lossPlain / equity) * 100)} of the account</span></div>
        <div><dt>With your stop-loss orders</dt><dd className={lossStops < lossPlain ? '' : 'down'}>{signedUsd(-lossStops)}</dd><span className="muted small">{anyStops ? `${pct((lossStops / equity) * 100)} · stops assumed to fill at the stop` : 'No stops set'}</span></div>
        <div><dt>Account value after</dt><dd>{usd(account.equity - lossStops, 0)}</dd><span className="muted small">from {usd(account.equity, 0)}</span></div>
      </dl>
      <p className="muted small">A sudden gap can fill a stop well below its price, so the real loss can be bigger. For scale: in 2020 the S&P 500 fell about 34% in a month, and in 2008–09 about 57%.</p>
    </div>
  </section>
}
