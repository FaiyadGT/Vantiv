import { ArrowRight } from 'lucide-react'
import { signedPct, signedUsd, usd, usePaper } from '../lib/paper'
import { Rolling } from './Rolling'

/** The practice account on the Overview: its value, today's move, and what it's made of. */
export function AccountGlance() {
  const { state } = usePaper()
  // Holds its place while loading; if the account can't be loaded, the Paper trading page explains why.
  if (!state) return <section className="card glance" aria-label="Practice account" />
  const { account, positions } = state
  const held = [...positions].sort((a, b) => b.market_value - a.market_value)
  const best = held.filter((p) => p.day_change_pct !== null).sort((a, b) => Math.abs(b.day_change_pct!) - Math.abs(a.day_change_pct!))[0]
  const parts = [...held.slice(0, 5).map((p) => ({ name: p.symbol, value: p.market_value })),
    ...(held.length > 5 ? [{ name: 'Other', value: held.slice(5).reduce((sum, p) => sum + p.market_value, 0) }] : []), { name: 'Cash', value: account.cash }].filter((p) => p.value > 0)
  const share = (value: number) => (account.equity ? (value / account.equity) * 100 : 0)
  return <section className="card glance" aria-label="Practice account">
    <div className="glance-value">
      <h2>Practice account</h2>
      <strong><Rolling value={account.equity} from={account.equity - account.day_pnl || account.starting_cash} format={(v) => usd(v)} /></strong>
      <p>{held.length > 0 && <><span className={`delta ${account.day_pnl >= 0 ? 'up' : 'down'}`}>{signedUsd(account.day_pnl)} today</span> · </>}<span className={account.total_pnl === 0 ? '' : `delta ${account.total_pnl > 0 ? 'up' : 'down'}`}>{signedUsd(account.total_pnl)} ({signedPct(account.total_pnl_pct)})</span> since you started</p>
    </div>
    {held.length === 0 ? <div className="glance-mix"><p className="muted">All in cash. Buy something with practice money and watch it here.</p></div>
      : <div className="glance-mix">
        <div className="glance-bar" aria-hidden="true">{parts.map((p, i) => <i key={p.name} className={p.name === 'Cash' ? 'cash' : ''} style={{ width: `${share(p.value)}%`, opacity: p.name === 'Cash' ? 1 : 1 - i * 0.15 }} />)}</div>
        <ul>{parts.map((p, i) => <li key={p.name}><i className={p.name === 'Cash' ? 'cash' : ''} style={{ opacity: p.name === 'Cash' ? 1 : 1 - i * 0.15 }} aria-hidden="true" /><b>{p.name}</b> {share(p.value).toFixed(0)}%</li>)}</ul>
        {best && best.day_change_pct !== 0 && <p className="muted small">Biggest mover you hold: <a href={`#/trade/${best.symbol}`}>{best.symbol}</a> <span className={`delta ${best.day_change_pct! > 0 ? 'up' : 'down'}`}>{signedPct(best.day_change_pct!)}</span> today</p>}
      </div>}
    <a className="btn btn-sm" href="#/trade">{held.length ? 'Open' : 'Place a trade'} <ArrowRight size={14} /></a>
  </section>
}
