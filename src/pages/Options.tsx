import { useCallback, useEffect, useMemo, useState } from 'react'
import { Info, RotateCcw, Search } from 'lucide-react'
import { Term } from '../components/Term'
import { XYChart } from '../components/XYChart'
import { bsPrice, contractLabel, CONTRACT, loadChain, loadOptions, placeOption, resetOptions, type Chain, type Kind, type OptPosition, type OptState } from '../lib/options'
import { navigate, SYMBOL_PATTERN, type WatchItem } from '../lib/hooks'
import { signedUsd, usd } from '../lib/paper'
import { parseUtc } from '../lib/activity'

type Pick = { kind: Kind; strike: number }
const fmtDelta = (d: number) => (Math.abs(d) < 0.005 ? 0 : d).toFixed(2)
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export function Options({ symbol: param, watchlist, notify }: { symbol?: string; watchlist: WatchItem[]; notify: (m: string) => void }) {
  const symbol = param && SYMBOL_PATTERN.test(param.toUpperCase()) ? param.toUpperCase() : 'SPY'
  const [state, setState] = useState<OptState | null>(null)
  const [stateError, setStateError] = useState('')
  const [chain, setChain] = useState<Chain | null>(null)
  const [chainError, setChainError] = useState('')
  const [expiry, setExpiry] = useState<string | undefined>()
  const [pick, setPick] = useState<Pick | null>(null)
  const [lookup, setLookup] = useState('')
  const refresh = useCallback(() => loadOptions().then((s) => { setState(s); setStateError('') }).catch((e) => setStateError((e as Error).message)), [])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => { setExpiry(undefined); setPick(null) }, [symbol])
  useEffect(() => {
    let live = true
    setChainError('')
    loadChain(symbol, expiry).then((c) => { if (live) setChain(c) }).catch((e) => { if (live) { setChain(null); setChainError((e as Error).message) } })
    return () => { live = false }
  }, [symbol, expiry])
  const row = pick && chain?.rows.find((r) => r.strike === pick.strike)
  const atm = chain ? chain.rows.reduce((b, r) => Math.abs(r.strike - chain.underlying) < Math.abs(b.strike - chain.underlying) ? r : b, chain.rows[0])?.strike : null
  const picks = [...new Set(['SPY', 'QQQ', 'AAPL', ...watchlist.map((w) => w.symbol)])].slice(0, 10)

  return <div className="page tool-page">
    <header className="page-head">
      <div><h1>Options practice</h1><p className="page-sub">Buy calls and puts with a separate practice balance, see how they pay off, and learn what the Greeks mean. Nothing here is real money or advice.</p></div>
      <div className="row-gap"><a className="btn btn-sm" href="#/learn/options-basics">Options basics lesson</a><a className="btn btn-sm" href="#/learn/options-pricing">Pricing lesson</a></div>
    </header>
    <p className="notice"><Info size={15} /> <span>{state?.note ?? chain?.note ?? 'Estimated prices: worked out with a model, not real quotes.'}</span></p>
    {stateError && <section className="card"><p className="form-error" role="alert">{stateError}</p></section>}
    {state && <AccountStrip state={state} onReset={async (cash) => { try { setState(await resetOptions(cash)); notify('Options account reset.') } catch (e) { notify((e as Error).message) } }} />}

    <section className="card" aria-labelledby="chain-title">
      <div className="card-head"><h2 id="chain-title">Option chain: {symbol}</h2>{chain && <span className="muted small">Stock {usd(chain.underlying)} · <Term id="volatility">volatility</Term> {(chain.volatility * 100).toFixed(0)}% a year</span>}</div>
      <form className="symbol-picker" onSubmit={(e) => { e.preventDefault(); const s = lookup.trim().toUpperCase(); if (SYMBOL_PATTERN.test(s)) { navigate('options', s); setLookup('') } }}>
        <label className="input-icon"><Search size={15} /><input value={lookup} onChange={(e) => setLookup(e.target.value.toUpperCase().replace(/\s/g, ''))} placeholder="Another ticker" aria-label="Ticker for the option chain" maxLength={12} /></label>
        <div className="pick-list">{picks.map((s) => <button type="button" key={s} className={`chip-btn ${s === symbol ? 'on' : ''}`} aria-pressed={s === symbol} onClick={() => navigate('options', s)}>{s}</button>)}</div>
      </form>
      {chainError && <p className="form-error" role="alert">{chainError}</p>}
      {chain && <>
        <label className="field inline-field"><Term id="expiry">Expiry</Term>
          <select className="input" value={chain.expiry} onChange={(e) => { setExpiry(e.target.value); setPick(null) }}>
            {chain.expiries.map((d) => <option key={d} value={d}>{shortDate(d)}</option>)}
          </select>
          <span className="muted small">{chain.days_left} {chain.days_left === 1 ? 'day' : 'days'} left</span>
        </label>
        <p className="muted small">Pick a price to see the contract. Each contract covers {chain.contract} shares, so a $1.50 option costs $150.</p>
        <div className="table-scroll chain-wrap" tabIndex={0} role="region" aria-label={`Option chain for ${symbol}, ${shortDate(chain.expiry)}`}>
          <table className="table chain">
            <thead>
              <tr><th colSpan={3} scope="colgroup" className="chain-side"><Term id="call">Calls</Term></th><th rowSpan={2} scope="col" className="num"><Term id="strike">Strike</Term></th><th colSpan={3} scope="colgroup" className="chain-side"><Term id="put">Puts</Term></th></tr>
              <tr><th scope="col" className="num">Bid</th><th scope="col" className="num">Ask</th><th scope="col" className="num"><Term id="delta">Delta</Term></th><th scope="col" className="num">Bid</th><th scope="col" className="num">Ask</th><th scope="col" className="num">Delta</th></tr>
            </thead>
            <tbody>{chain.rows.map((r) => {
              const callItm = r.strike < chain.underlying, putItm = r.strike > chain.underlying
              const sel = (k: Kind) => pick?.kind === k && pick.strike === r.strike
              return <tr key={r.strike} className={r.strike === atm ? 'atm' : ''}>
                <td className={`num ${callItm ? 'itm' : ''}`}>{usd(r.call.bid)}</td>
                <td className={`num ${callItm ? 'itm' : ''}`}><button className={`chain-btn ${sel('call') ? 'on' : ''}`} aria-pressed={sel('call')} aria-label={`${r.strike} call, ask ${usd(r.call.ask)}`} onClick={() => setPick({ kind: 'call', strike: r.strike })}>{usd(r.call.ask)}</button></td>
                <td className={`num muted ${callItm ? 'itm' : ''}`}>{fmtDelta(r.call.delta)}</td>
                <th scope="row" className="num strike">{r.strike % 1 ? r.strike.toFixed(2) : r.strike}{r.strike === atm && <span className="sr-only"> (nearest the stock price)</span>}</th>
                <td className={`num ${putItm ? 'itm' : ''}`}>{usd(r.put.bid)}</td>
                <td className={`num ${putItm ? 'itm' : ''}`}><button className={`chain-btn ${sel('put') ? 'on' : ''}`} aria-pressed={sel('put')} aria-label={`${r.strike} put, ask ${usd(r.put.ask)}`} onClick={() => setPick({ kind: 'put', strike: r.strike })}>{usd(r.put.ask)}</button></td>
                <td className={`num muted ${putItm ? 'itm' : ''}`}>{fmtDelta(r.put.delta)}</td>
              </tr>
            })}</tbody>
          </table>
        </div>
        <p className="muted small">Shaded prices are <Term id="intrinsic">in the money</Term>. The bold row is closest to the stock price.</p>
      </>}
      {!chain && !chainError && <p className="muted">Loading the chain…</p>}
    </section>

    {chain && pick && row && <ContractCard key={`${chain.symbol}-${chain.expiry}-${pick.kind}-${pick.strike}`} chain={chain} kind={pick.kind} strike={pick.strike} cash={state?.account.cash ?? 0}
      onBought={(s) => { setState(s); notify('Practice option bought.') }} />}
    {state && <Positions state={state} onChange={setState} notify={notify} />}
  </div>
}

function AccountStrip({ state, onReset }: { state: OptState; onReset: (cash: number) => void }) {
  const [confirm, setConfirm] = useState(false)
  const [cash, setCash] = useState(state.account.starting_cash)
  const a = state.account
  return <section className="card stat-strip" aria-label="Options account">
    <div><span className="muted small">Cash</span><b>{usd(a.cash)}</b></div>
    <div><span className="muted small">Options value</span><b>{usd(a.positions_value)}</b></div>
    <div><span className="muted small">Total</span><b>{usd(a.equity)}</b></div>
    <div><span className="muted small">P&amp;L since start</span><b className={a.total_pnl > 0 ? 'text-up' : a.total_pnl < 0 ? 'text-down' : ''}>{signedUsd(a.total_pnl)}</b></div>
    <div className="stat-strip-action">{confirm
      ? <span className="row-gap"><label className="sr-only" htmlFor="opt-cash">Starting cash</label><select id="opt-cash" className="input input-sm" value={cash} onChange={(e) => setCash(Number(e.target.value))}>{state.cash_choices.map((c) => <option key={c} value={c}>{usd(c, 0)}</option>)}</select>
          <button className="btn btn-sm btn-danger" onClick={() => { setConfirm(false); onReset(cash) }}>Reset</button><button className="btn btn-sm" onClick={() => setConfirm(false)}>Cancel</button></span>
      : <button className="btn btn-sm" onClick={() => setConfirm(true)}><RotateCcw size={14} /> Start over</button>}</div>
    <p className="muted small stat-strip-note">A separate balance from stock paper trading, so practicing options doesn’t affect your other results.</p>
  </section>
}

function ContractCard({ chain, kind, strike, cash, onBought }: { chain: Chain; kind: Kind; strike: number; cash: number; onBought: (s: OptState) => void }) {
  const row = chain.rows.find((r) => r.strike === strike)!
  const q = row[kind]
  const [qty, setQty] = useState(1)
  const [thesis, setThesis] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cost = q.ask * CONTRACT * qty
  const breakeven = kind === 'call' ? strike + q.ask : strike - q.ask
  const maxGain = kind === 'call' ? null : (strike - q.ask) * CONTRACT * qty
  const years = Math.max(0, chain.days_left) / 365
  const fig = useMemo(() => {
    const S0 = chain.underlying
    const lo = Math.max(0.01, Math.min(S0 * 0.7, breakeven * 0.9)), hi = Math.max(S0 * 1.3, breakeven * 1.1)
    const xs = Array.from({ length: 81 }, (_, i) => lo + (hi - lo) * i / 80)
    const atExpiry = xs.map((S) => ((kind === 'call' ? Math.max(0, S - strike) : Math.max(0, strike - S)) - q.ask) * CONTRACT * qty)
    const half = xs.map((S) => (bsPrice(kind, S, strike, years / 2, chain.volatility, chain.rate) - q.ask) * CONTRACT * qty)
    return { xs, atExpiry, half }
  }, [chain, kind, strike, q.ask, qty, breakeven, years])
  const midDays = Math.round(chain.days_left / 2)
  async function buy(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try { const s = await placeOption({ symbol: chain.symbol, kind, strike, expiry: chain.expiry, side: 'buy', qty, thesis: thesis.trim() }); setThesis(''); onBought(s) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  const label = contractLabel({ symbol: chain.symbol, kind, strike, expiry: chain.expiry })
  return <section className="card contract-card" aria-labelledby="contract-title">
    <div className="card-head"><h2 id="contract-title">{label}</h2><span className="muted small">{kind === 'call' ? 'Gains if the stock rises above the strike' : 'Gains if the stock falls below the strike'}</span></div>
    <div className="contract-grid">
      <div>
        <XYChart label={`Profit or loss for ${qty} ${label} ${qty === 1 ? 'contract' : 'contracts'} bought at ${usd(q.ask)}, across stock prices`}
          xs={fig.xs} zero height={240} tableX="Stock price"
          series={[{ name: 'At expiry', values: fig.atExpiry, tone: 'accent', label: true }, ...(chain.days_left > 1 ? [{ name: `In ${midDays} ${midDays === 1 ? 'day' : 'days'} (estimate)`, values: fig.half, tone: 'muted' as const, dashed: true }] : [])]}
          markers={[{ x: chain.underlying, label: 'Now', anchor: chain.underlying <= breakeven ? 'end' as const : 'start' as const }, { x: breakeven, label: 'Breakeven', anchor: chain.underlying <= breakeven ? 'start' as const : 'end' as const }].filter((m) => m.x >= fig.xs[0] && m.x <= fig.xs[fig.xs.length - 1])}
          formatX={(v) => usd(v, v >= 100 ? 0 : 2)} formatY={(v) => signedUsd(v).replace('.00', '')} />
        <dl className="contract-facts">
          <div><dt><Term id="breakeven">Breakeven at expiry</Term></dt><dd>{usd(breakeven)} <span className="muted small">({signedPct((breakeven / chain.underlying - 1) * 100)} from now)</span></dd></div>
          <div><dt>Most you can lose</dt><dd>{usd(cost)} <span className="muted small">(what you pay)</span></dd></div>
          <div><dt>Most you can gain</dt><dd>{maxGain === null ? 'No upper limit' : `${usd(maxGain)} (if the stock went to $0)`}</dd></div>
        </dl>
      </div>
      <div>
        <h3>The Greeks for this contract</h3>
        <dl className="greeks">
          <div><dt><Term id="delta">Delta</Term> {q.delta.toFixed(2)}</dt><dd>If the stock moves $1, the option moves about {usd(Math.abs(q.delta))} a share ({usd(Math.abs(q.delta) * CONTRACT)} a contract){kind === 'put' ? ', in the opposite direction' : ''}.</dd></div>
          <div><dt><Term id="theta">Theta</Term> {q.theta.toFixed(2)}</dt><dd>Time decay: with nothing else changing, it loses about {usd(Math.abs(q.theta) * CONTRACT)} a contract each day.</dd></div>
          <div><dt><Term id="vega">Vega</Term> {q.vega.toFixed(2)}</dt><dd>If expected volatility rises one point, it gains about {usd(q.vega * CONTRACT)} a contract.</dd></div>
          <div><dt><Term id="gamma">Gamma</Term> {q.gamma.toFixed(3)}</dt><dd>How fast delta changes: after a $1 move, delta shifts by about {q.gamma.toFixed(3)}.</dd></div>
        </dl>
        <form className="ticket stack" onSubmit={buy}>
          <div className="row-gap">
            <label className="field">Contracts<input type="number" className="input input-sm" min={1} max={50} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(50, Math.floor(Number(e.target.value) || 1))))} /></label>
            <div className="field"><span>Ask</span><b>{usd(q.ask)}</b></div>
            <div className="field"><span>Cost</span><b>{usd(cost)}</b></div>
          </div>
          <label className="field">Why this trade? (optional)<textarea className="input" rows={2} maxLength={1000} value={thesis} onChange={(e) => setThesis(e.target.value)} placeholder={`e.g. I expect ${chain.symbol} to ${kind === 'call' ? 'rise above' : 'fall below'} ${usd(breakeven)} before ${shortDate(chain.expiry)}`} /></label>
          {cost > cash && <p className="form-error" role="alert">That’s more than your {usd(cash)} cash.</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary" disabled={busy || cost > cash}>Buy {qty} {qty === 1 ? 'contract' : 'contracts'} for {usd(cost)}</button>
          <p className="muted small">Practice only buys options. Writing (selling) options you don’t own can lose far more than you put in, so it isn’t offered.</p>
        </form>
      </div>
    </div>
  </section>
}

const signedPct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`

function Positions({ state, onChange, notify }: { state: OptState; onChange: (s: OptState) => void; notify: (m: string) => void }) {
  const [selling, setSelling] = useState<string | null>(null)
  const [sellQty, setSellQty] = useState(1)
  const keyOf = (p: OptPosition) => `${p.symbol}-${p.kind}-${p.strike}-${p.expiry}`
  async function sell(p: OptPosition) {
    try { onChange(await placeOption({ symbol: p.symbol, kind: p.kind, strike: p.strike, expiry: p.expiry, side: 'sell', qty: sellQty })); setSelling(null); notify('Practice option sold.') } catch (e) { notify((e as Error).message) }
  }
  return <>
    <section className="card" aria-labelledby="opt-pos-title">
      <h2 id="opt-pos-title">Your options</h2>
      {state.settled.length > 0 && <div className="notice" role="status">{state.settled.map((s, i) => <p key={i}>{contractLabel(s)} expired with the stock at {usd(s.close)}: {s.value > 0 ? `paid out ${usd(s.value)}` : 'worthless'} ({signedUsd(s.pnl)}).</p>)}</div>}
      {state.positions.length === 0 ? <p className="muted">No open options. Pick a contract from the chain above.</p> : <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="opt-pos-title">
        <table className="table">
          <thead><tr><th scope="col">Contract</th><th scope="col" className="num">Qty</th><th scope="col" className="num">Paid</th><th scope="col" className="num">Bid now</th><th scope="col" className="num">Value</th><th scope="col" className="num">P&amp;L</th><th scope="col" className="num">Breakeven</th><th scope="col" className="num">Days left</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{state.positions.map((p) => { const k = keyOf(p); return <tr key={k}>
            <th scope="row"><a href={`#/options/${p.symbol}`}>{contractLabel(p)}</a>{p.stale && <span className="muted small"> · no price</span>}</th>
            <td className="num">{p.qty}</td><td className="num">{usd(p.avg_price)}</td><td className="num">{p.quote ? usd(p.quote.bid) : '—'}</td><td className="num">{usd(p.value)}</td>
            <td className={`num ${p.unrealized > 0 ? 'text-up' : p.unrealized < 0 ? 'text-down' : ''}`}>{signedUsd(p.unrealized)}</td><td className="num">{usd(p.breakeven)}</td><td className="num">{p.days_left}</td>
            <td>{selling === k
              ? <span className="row-gap"><label className="sr-only" htmlFor={`sq-${k}`}>Contracts to sell</label><input id={`sq-${k}`} type="number" className="input input-sm qty-input" min={1} max={p.qty} value={sellQty} onChange={(e) => setSellQty(Math.max(1, Math.min(p.qty, Math.floor(Number(e.target.value) || 1))))} />
                  <button className="btn btn-sm btn-primary" disabled={!p.quote} onClick={() => void sell(p)}>Sell at {p.quote ? usd(p.quote.bid) : '—'}</button><button className="btn btn-sm" onClick={() => setSelling(null)}>Cancel</button></span>
              : <button className="btn btn-sm" onClick={() => { setSelling(k); setSellQty(p.qty) }}>Sell</button>}</td>
          </tr> })}</tbody>
        </table>
      </div>}
      <p className="muted small">Options you still hold at expiry are settled automatically at their value on the expiry date’s closing price.</p>
    </section>
    {state.orders.length > 0 && <section className="card" aria-labelledby="opt-hist-title">
      <h2 id="opt-hist-title">History</h2>
      <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="opt-hist-title"><table className="table">
        <thead><tr><th scope="col">Date</th><th scope="col">Action</th><th scope="col">Contract</th><th scope="col" className="num">Qty</th><th scope="col" className="num">Price</th><th scope="col" className="num">Realized</th></tr></thead>
        <tbody>{state.orders.slice(0, 30).map((o) => <tr key={o.id}>
          <td>{parseUtc(o.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</td>
          <td>{o.side === 'expire' ? 'Expired' : o.side === 'buy' ? 'Bought' : 'Sold'}</td><td>{contractLabel(o)}</td><td className="num">{o.qty}</td><td className="num">{usd(o.price)}</td>
          <td className={`num ${(o.realized_pnl ?? 0) > 0 ? 'text-up' : (o.realized_pnl ?? 0) < 0 ? 'text-down' : ''}`}>{o.realized_pnl === null ? '—' : signedUsd(o.realized_pnl)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </>
}
