import { useEffect, useRef, useState } from 'react'
import { EventsCard } from '../components/EventsCard'
import { SavedNotes } from '../components/LessonNotes'
import { useLessonNotes } from '../lib/notes'
import { WhatIf } from '../components/WhatIf'
import { earningsSoon, relDays, shortDate, useEvents } from '../lib/events'
import { ArrowDownRight, ArrowUpRight, CalendarClock, NotebookPen, Plus, RefreshCw, RotateCcw, Search, X } from 'lucide-react'
import { PriceChart } from '../components/Chart'
import { ChartSettings, DEFAULT_LAYOUT, heights, useLayoutIndicators } from '../components/ChartSettings'
import type { ChartLayout, ChartLayouts } from '../lib/progress'
import { CoolDown } from '../components/CoolDown'
import { checkOrder, loadCoach, recordNudge, type Nudge, type TradeReview } from '../lib/coach'
import { PostMortem } from '../components/PostMortem'
import { News } from '../components/News'
import { FreshBadge } from '../components/Fresh'
import { Benchmark } from '../components/Benchmark'
import { Challenges } from '../components/Challenges'
import { Portfolio } from '../components/Portfolio'
import { GuideTip } from '../components/Guide'
import type { Guide } from '../lib/guide'
import { fmtPct, fmtPrice, rangeLabel, ranges, stocks, type Range } from '../lib/market'
import { displayInstrument, instrumentFor, sourceName, useQuotes } from '../lib/marketData'
import { navigate, SYMBOL_PATTERN, useMedia, type WatchItem } from '../lib/hooks'
import { riskReward, setupLabel, signedPct, signedUsd, usd, usePaper, type OrderType, type Side } from '../lib/paper'

type Props = { symbol?: string; watchlist: WatchItem[]; onWatch: (symbol: string) => void; notify: (message: string) => void; guide: Guide
  layouts?: ChartLayouts | null; onSaveLayouts: (layouts: ChartLayouts) => Promise<void> }

const num = (value: string) => { const n = Number(value); return value.trim() && Number.isFinite(n) && n > 0 ? n : null }

export function Trade({ symbol: routeSymbol, watchlist, onWatch, notify, guide, layouts, onSaveLayouts }: Props) {
  const paper = usePaper()
  const lessonNotes = useLessonNotes()
  const { state } = paper
  const symbol = (routeSymbol ?? watchlist[0]?.symbol ?? 'AAPL').toUpperCase()
  const [lookup, setLookup] = useState('')
  // The chart opens with the user's default layout; changes here last until they leave the page unless saved.
  const [layout, setLayout] = useState<ChartLayout>(layouts?.default ?? DEFAULT_LAYOUT)
  const touched = useRef(false)
  useEffect(() => { if (layouts?.default && !touched.current) setLayout(layouts.default) }, [layouts?.default])
  const changeLayout = (next: ChartLayout) => { touched.current = true; setLayout(next) }
  const range: Range = layout.range
  const setRange = (r: Range) => changeLayout({ ...layout, range: r })
  const select = (next: string) => navigate('trade', next.toUpperCase(), { replace: true })

  const chart = useQuotes([symbol], range)[symbol]
  const day = useQuotes([symbol], '1D')[symbol]
  const instrument = instrumentFor(symbol, watchlist.find((w) => w.symbol === symbol)?.name)
  const live = day?.data && day.data.source !== 'sample' ? day.data : undefined
  const shown = displayInstrument(instrument, chart?.data)
  const ind = useLayoutIndicators(chart?.data?.points, layout, range)
  const held = state?.positions.find((p) => p.symbol === symbol)
  const events = useEvents([symbol, ...(state?.positions.map((p) => p.symbol) ?? [])].filter((s) => SYMBOL_PATTERN.test(s)))
  const pending = state?.orders.filter((o) => o.status === 'pending') ?? []
  const history = state?.orders.filter((o) => o.status !== 'pending') ?? []
  const watched = watchlist.some((w) => w.symbol === symbol)
  const picks = [...new Set([...watchlist.map((w) => w.symbol), ...stocks.slice(0, 8).map((s) => s.symbol)])].slice(0, 10)

  const narrow = useMedia('(max-width: 720px)')
  const [ticketVisible, setTicketVisible] = useState(false)
  useEffect(() => {
    const ticket = document.getElementById('ticket')
    if (!narrow || !ticket) return
    const observer = new IntersectionObserver(([entry]) => setTicketVisible(entry.isIntersecting), { threshold: 0.15 })
    observer.observe(ticket)
    return () => observer.disconnect()
  }, [narrow, symbol])
  /** Phone shortcut: jump to the order ticket with a side chosen and the share count focused. */
  const openTicket = (side: 'buy' | 'sell') => {
    const ticket = document.getElementById('ticket')
    if (!ticket) return
    ticket.querySelector<HTMLButtonElement>(`.ticket-sides .${side}`)?.click()
    ticket.scrollIntoView({ block: 'start', behavior: 'smooth' })
    setTimeout(() => ticket.querySelector<HTMLInputElement>('input[inputmode=numeric]')?.focus({ preventScroll: true }), 350)
  }

  const [confirmReset, setConfirmReset] = useState(false)
  const [review, setReview] = useState<TradeReview | null>(null)
  const [resetCash, setResetCash] = useState(100_000)

  return <div className="page">
    <header className="page-head">
      <div>
        <h1>Paper trading</h1>
        <p className="page-sub">Practice with virtual money at real market prices. Nothing here is a real trade, and prices may be delayed.</p>
      </div>
      <div className="row-gap">
        <a className="btn" href="#/journal"><NotebookPen size={14} /> Journal</a>
        <button className="btn" onClick={() => void paper.refresh()} disabled={paper.loading}><RefreshCw size={14} /> Refresh</button>
      </div>
    </header>
    {paper.error && <p className="form-error" role="alert">{paper.error}</p>}
    <GuideTip guide={guide} step="trade" />

    <section className="stat-row" aria-label="Account">
      <Tile label="Account value" value={state ? usd(state.account.equity) : undefined} note={state ? `Started with ${usd(state.account.starting_cash, 0)}` : ''} />
      <Tile label="Cash" value={state ? usd(state.account.cash) : undefined} note="Buying power" />
      <Tile label="Total P&L" value={state ? signedUsd(state.account.total_pnl) : undefined} note={state ? signedPct(state.account.total_pnl_pct) : ''} tone={state ? Math.sign(state.account.total_pnl) : 0} />
      <Tile label="Today" value={state ? signedUsd(state.account.day_pnl) : undefined} note="Open positions, since yesterday’s close or your buy" tone={state ? Math.sign(state.account.day_pnl) : 0} />
      <Tile label="Positions" value={state ? String(state.positions.length) : undefined} note={state ? usd(state.account.positions_value) + ' invested' : ''} />
    </section>

    <div className="grid-main">
      <section className="card chart-card">
        <div className="chart-head">
          <div>
            <h2 className="chart-title">{chart?.data?.name && instrument.name === instrument.symbol ? chart.data.name : instrument.name} <span>{symbol}</span></h2>
            {chart?.data ? <div className="chart-price">
              <strong>{fmtPrice(shown, live?.last ?? chart.data.last)}</strong>
              {live && <span className={`delta ${live.up ? 'up' : 'down'}`}>{fmtPct(live.pct)} today</span>}
              <span className="muted">{chart.data.source === 'sample' ? 'Sample data' : sourceName[chart.data.source]}</span>
              <FreshBadge entry={day} />
            </div> : <div className="chart-price"><span className="muted">{chart?.status === 'error' ? chart.error : 'Loading prices…'}</span></div>}
          </div>
          <div className="chart-actions">
            {!watched && SYMBOL_PATTERN.test(symbol) && <button className="btn btn-sm" onClick={() => onWatch(symbol)}><Plus size={14} /> Watch</button>}
            {SYMBOL_PATTERN.test(symbol) && <a className="btn btn-sm" href={`#/research/${symbol}`} title={`Fundamentals and research checklist for ${symbol}`}>Research</a>}
            {SYMBOL_PATTERN.test(symbol) && <a className="btn btn-sm" href={`#/options/${symbol}`} title={`Practice options on ${symbol}`}>Options</a>}
            <div className="segmented" role="group" aria-label="Time range">
              {ranges.map((r) => <button key={r} aria-pressed={r === range} className={r === range ? 'on' : ''} onClick={() => setRange(r)}>{r}</button>)}
            </div>
          </div>
        </div>
        <form className="symbol-picker" onSubmit={(e) => { e.preventDefault(); const s = lookup.trim().toUpperCase(); if (SYMBOL_PATTERN.test(s)) { select(s); setLookup('') } }}>
          <label className="input-icon"><Search size={15} /><input value={lookup} onChange={(e) => setLookup(e.target.value.toUpperCase().replace(/\s/g, ''))} placeholder="Any ticker, e.g. NVDA" aria-label="Look up a ticker" maxLength={12} /></label>
          <div className="pick-list">{picks.map((s) => <button type="button" key={s} className={`chip-btn ${s === symbol ? 'on' : ''}`} onClick={() => select(s)}>{s}</button>)}</div>
        </form>
        <ChartSettings layout={layout} onChange={changeLayout} layouts={layouts} onSave={onSaveLayouts} indicators={ind} />
        {chart?.data ? <PriceChart points={chart.data.points} format={(v) => fmtPrice(shown, v)} label={`${symbol} ${rangeLabel[range]}`} height={heights[layout.size]} overlays={ind.overlays} />
          : <div className={`chart-empty ${chart?.status === 'error' ? '' : 'loading'}`}>{chart?.status === 'error' ? `No price data for ${symbol}.` : ''}</div>}
        {SYMBOL_PATTERN.test(symbol) && <EventsCard symbol={symbol} entry={events[symbol]} />}
      </section>

      <OrderTicket key={symbol} symbol={symbol} earnings={earningsSoon(events[symbol]?.value)} price={live?.last ?? null} held={held?.qty ?? 0} cash={state?.account.cash ?? 0} setups={state?.setups ?? []}
        onSubmit={async (order) => {
          const { protect, ...rest } = order
          const placed = await paper.placeOrder(rest)
          let message = placed.status === 'filled'
            ? `${placed.side === 'buy' ? 'Bought' : 'Sold'} ${placed.qty} ${placed.symbol} at ${usd(placed.fill_price ?? 0)}.${placed.realized_pnl !== null ? ` Realized ${signedUsd(placed.realized_pnl)}.` : ''}`
            : `${placed.order_type === 'stop' ? 'Stop' : 'Limit'} order placed: ${placed.side} ${placed.qty} ${placed.symbol} at ${usd(placed.limit_price ?? 0)}.`
          if (protect && placed.status === 'filled' && rest.stop_price) {
            try {
              await paper.placeOrder({ symbol: rest.symbol, side: 'sell', qty: placed.qty, order_type: 'stop', limit_price: rest.stop_price, setup: '', thesis: `Stop-loss for the ${placed.qty}-share buy`, stop_price: null, target_price: null, confidence: null })
              message += ` Stop-loss set at ${usd(rest.stop_price)}.`
            } catch (err) { message += ` The stop-loss wasn’t placed: ${(err as Error).message}` }
          }
          notify(message)
          if (placed.side === 'sell' && placed.status === 'filled') {
            void loadCoach().then((c) => { const t = c.trades.find((x) => x.order_id === placed.id); if (t) setReview(t) }).catch(() => null)
          }
        }} />
    </div>

    {narrow && !ticketVisible && <div className="mobile-trade-bar" role="region" aria-label="Quick order">
      <span className="mtb-quote"><b>{symbol}</b>{live && <span className="muted"> {usd(live.last)}</span>}</span>
      <button className="btn btn-buy" onClick={() => openTicket('buy')}>Buy</button>
      <button className="btn btn-sell" onClick={() => openTicket('sell')} disabled={!held}>Sell</button>
    </div>}

    {review && <section className="card trade-review" aria-live="polite">
      <div className="card-head"><h2>Trade review</h2><div className="row-gap"><a className="card-link-inline" href="#/journal">Open in journal</a><button className="btn btn-sm" onClick={() => setReview(null)}>Dismiss</button></div></div>
      <PostMortem key={review.order_id} trade={review} />
    </section>}

    <SavedNotes notes={lessonNotes} title="Lesson notes" empty={<>Bookmark lessons or select a passage in any lesson to save it. Your saved notes show up here while you trade. <a href="#/learn">Go to Learn</a></>} />

    <WhatIf symbol={symbol} />

    {state && <Challenges version={`${state.account.resets}-${state.orders.length}-${state.orders.filter((o) => o.status === 'filled').length}`}
      onAccountChange={() => void paper.refresh()} notify={notify} />}

    <section className="card flush">
      <div className="card-head pad"><h2>Positions</h2><span className="muted small">Average-cost basis</span></div>
      <div className="table-scroll">
        <table className="table">
          <thead><tr><th>Symbol</th><th className="num">Shares</th><th className="num">Avg cost</th><th className="num">Last</th><th className="num">Value</th><th className="num">Unrealized P&L</th><th className="num hide-sm">Today</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {!state ? <tr><td colSpan={8} className="muted">Loading account…</td></tr>
              : state.positions.length === 0 ? <tr><td colSpan={8} className="muted">No positions yet. Pick a ticker above and place a practice trade.</td></tr>
              : state.positions.map((p) => <tr key={p.symbol} className={p.symbol === symbol ? 'selected' : ''}>
                <td><button className="link-cell" onClick={() => select(p.symbol)}><b>{p.symbol}</b>{(() => { const e = earningsSoon(events[p.symbol]?.value); return e ? <span className="tag tag-warn" title={`Earnings ${shortDate(e.date)}${e.estimated ? ' (estimated)' : ''}`}>earnings {relDays(e.days)}</span> : null })()}{p.stale && <span className="muted small" title={p.note ?? ''}>price unavailable</span>}</button></td>
                <td className="num">{p.qty.toLocaleString('en-US')}</td>
                <td className="num">{usd(p.avg_cost)}</td>
                <td className="num">{usd(p.last)}</td>
                <td className="num">{usd(p.market_value)}</td>
                <td className="num"><span className={`delta ${p.unrealized_pnl > 0 ? 'up' : p.unrealized_pnl < 0 ? 'down' : ''}`}>{signedUsd(p.unrealized_pnl)} <span className="pct">{signedPct(p.unrealized_pct)}</span></span></td>
                <td className="num hide-sm">{p.day_change_pct !== null ? <span className={`delta ${p.day_change_pct >= 0 ? 'up' : 'down'}`}>{signedPct(p.day_change_pct)}</span> : '—'}</td>
                <td className="num action"><button className="btn btn-sm" onClick={() => select(p.symbol)}>Trade</button></td>
              </tr>)}
          </tbody>
        </table>
      </div>
    </section>

    {state && <Portfolio state={state} />}

    {state && <Benchmark version={`${state.account.resets}-${state.orders.filter((o) => o.status === 'filled').length}`} />}

    {pending.length > 0 && <section className="card flush">
      <div className="card-head pad"><h2>Open orders</h2><span className="muted small">Limits fill at your price or better; stops turn into market orders when touched</span></div>
      <div className="table-scroll"><table className="table">
        <thead><tr><th>Placed</th><th>Order</th><th>Type</th><th className="num">Price</th><th className="num">Last</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{pending.map((o) => <tr key={o.id}>
          <td className="muted">{when(o.created_at)}</td>
          <td><span className={`side ${o.side}`}>{o.side}</span> {o.qty} <b>{o.symbol}</b></td>
          <td>{o.order_type === 'stop' ? (o.side === 'sell' ? 'Stop-loss' : 'Buy stop') : 'Limit'}</td>
          <td className="num">{usd(o.limit_price ?? 0)}</td>
          <td className="num muted">{o.symbol === symbol && live ? usd(live.last) : '—'}</td>
          <td className="num action"><button className="btn btn-sm" onClick={() => void paper.cancelOrder(o.id).then(() => notify('Order cancelled.')).catch((e: Error) => notify(e.message))}><X size={13} /> Cancel</button></td>
        </tr>)}</tbody>
      </table></div>
    </section>}

    <div className="grid-half">
      <section className="card flush">
        <div className="card-head pad"><h2>Order history</h2><a className="card-link-inline" href="#/journal">Review in journal</a></div>
        <div className="table-scroll"><table className="table compact">
          <tbody>
            {history.length === 0 ? <tr><td className="muted">No trades yet.</td></tr>
              : history.slice(0, 15).map((o) => <tr key={o.id}>
                <td className="muted">{when(o.filled_at ?? o.created_at)}</td>
                <td><span className={`side ${o.side}`}>{o.side}</span> {o.qty} <b>{o.symbol}</b>{o.setup && <span className="tag">{setupLabel[o.setup] ?? o.setup}</span>}</td>
                <td className="num">{o.status === 'filled' ? <span title={o.status_note || undefined}>{o.order_type === 'stop' && <span className="tag">stop</span>} {usd(o.fill_price ?? 0)}</span> : <span className="muted" title={o.status_note}>{o.status}</span>}</td>
                <td className="num">{o.realized_pnl !== null ? <span className={`delta ${o.realized_pnl > 0 ? 'up' : o.realized_pnl < 0 ? 'down' : ''}`}>{signedUsd(o.realized_pnl)}</span> : ''}</td>
              </tr>)}
          </tbody>
        </table></div>
      </section>
      <section className="card"><News symbol={symbol} count={5} title="Headlines" /></section>
    </div>

    <section className="card settings-section">
      <div className="settings-row">
        <div><h2>Start over</h2><p>Reset to a fresh balance. Positions and open orders are cleared; your trades stay in the journal so you can still review them.</p></div>
        {confirmReset
          ? <div className="row-gap">
            <select className="input select" value={resetCash} onChange={(e) => setResetCash(Number(e.target.value))} aria-label="Starting balance">
              {(state?.cash_choices ?? [10_000, 25_000, 100_000, 1_000_000]).map((c) => <option key={c} value={c}>{usd(c, 0)}</option>)}
            </select>
            <button className="btn btn-danger" onClick={() => void paper.reset(resetCash).then(() => { setConfirmReset(false); notify(`Account reset to ${usd(resetCash, 0)}.`) }).catch((e: Error) => notify(e.message))}>Reset account</button>
            <button className="btn" onClick={() => setConfirmReset(false)}>Cancel</button>
          </div>
          : <button className="btn" onClick={() => setConfirmReset(true)}><RotateCcw size={14} /> Reset account</button>}
      </div>
    </section>
  </div>
}

function when(iso: string) {
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`)
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function Tile({ label, value, note, tone = 0 }: { label: string; value?: string; note?: string; tone?: number }) {
  return <div className="card stat">
    <span className="stat-label">{label}</span>
    <span className={`stat-value ${tone > 0 ? 'up' : tone < 0 ? 'down' : ''}`}>{value ?? '—'}</span>
    <span className="muted small">{note}</span>
  </div>
}

type TicketProps = {
  symbol: string; price: number | null; held: number; cash: number; setups: string[]
  earnings?: ReturnType<typeof earningsSoon>
  onSubmit: (order: Parameters<ReturnType<typeof usePaper>['placeOrder']>[0] & { protect?: boolean }) => Promise<void>
}

function OrderTicket({ symbol, price, held, cash, setups, earnings, onSubmit }: TicketProps) {
  const [side, setSide] = useState<Side>('buy')
  const [qty, setQty] = useState('10')
  const [type, setType] = useState<OrderType>('market')
  const [protect, setProtect] = useState(true)
  const [limit, setLimit] = useState('')
  const [setup, setSetup] = useState('')
  const [thesis, setThesis] = useState('')
  const [stop, setStop] = useState('')
  const [target, setTarget] = useState('')
  const [confidence, setConfidence] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (type === 'limit' && !limit && price) setLimit(price.toFixed(2)) }, [type, limit, price])
  useEffect(() => { setLimit('') }, [type, side])

  const shares = Math.floor(Number(qty) || 0)
  const entry = type === 'market' ? price : num(limit)
  // A stop that would trigger straight away is almost always a mistake.
  const wrongStop = type === 'stop' && entry !== null && price !== null && (side === 'sell' ? entry >= price : entry <= price)
  const estimate = entry && shares > 0 ? entry * shares : null
  const rr = riskReward(side, entry, num(stop), num(target))
  const maxLoss = rr && !rr.invalid ? rr.risk * shares : null
  const tooMuch = side === 'buy' && estimate !== null && estimate > cash
  const tooMany = side === 'sell' && shares > held
  const planned = Boolean(setup || thesis.trim())
  const valid = shares > 0 && (type === 'market' ? price !== null : entry !== null) && !tooMuch && !tooMany && !wrongStop

  const [held_, setHeld] = useState<{ nudges: Nudge[]; cooldown: number } | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    // Ask the coach first. If it can't be reached, place the order as normal.
    const check = await checkOrder({ symbol, side, qty: shares, order_type: type, limit_price: type === 'market' ? null : num(limit), stop_price: num(stop) }).catch(() => null)
    // Only real warning signs interrupt; a missing stop alone is already hinted on the ticket.
    if (check && check.nudges.some((n) => n.cooldown > 0 || n.code === 'oversized')) { setHeld(check); setBusy(false); return }
    await place()
  }

  async function place() {
    setBusy(true); setError('')
    try {
      await onSubmit({ symbol, side, qty: shares, order_type: type, limit_price: type === 'market' ? null : num(limit), setup, thesis, stop_price: num(stop), target_price: num(target), confidence, protect: side === 'buy' && type === 'market' && protect && Boolean(num(stop)) && !rr?.invalid })
      setThesis(''); setStop(''); setTarget(''); setConfidence(null); setSetup('')
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return <form className="card ticket" id="ticket" onSubmit={submit} aria-label="Order ticket">
    {held_ && <CoolDown nudges={held_.nudges} cooldown={held_.cooldown}
      summary={`${side === 'buy' ? 'Buy' : 'Sell'} ${shares.toLocaleString('en-US')} ${symbol}${type === 'market' ? ' at market' : ` at ${usd(num(limit) ?? 0)}`}. This is practice money, so it’s the safest place to build the habit of pausing.`}
      onCancel={() => { void recordNudge(held_.nudges.map((n) => n.code), symbol, 'cancelled'); setHeld(null) }}
      onProceed={() => { void recordNudge(held_.nudges.map((n) => n.code), symbol, 'proceeded'); setHeld(null); void place() }} />}
    <div className="ticket-sides" role="radiogroup" aria-label="Side">
      <button type="button" role="radio" aria-checked={side === 'buy'} className={`buy ${side === 'buy' ? 'on' : ''}`} onClick={() => setSide('buy')}><ArrowUpRight size={15} /> Buy</button>
      <button type="button" role="radio" aria-checked={side === 'sell'} className={`sell ${side === 'sell' ? 'on' : ''}`} onClick={() => setSide('sell')}><ArrowDownRight size={15} /> Sell</button>
    </div>
    <div className="ticket-row">
      <label className="field">Shares<input className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 7))} aria-invalid={tooMany} /></label>
      <label className="field">Order type
        <select className="input select" value={type} onChange={(e) => setType(e.target.value as OrderType)}><option value="market">Market</option><option value="limit">Limit</option><option value="stop">{side === 'sell' ? 'Stop-loss' : 'Buy stop'}</option></select>
      </label>
    </div>
    {type !== 'market' && <label className="field">{type === 'limit' ? 'Limit price' : 'Stop price'}<input className="input" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^\d.]/g, ''))} aria-invalid={wrongStop} placeholder={type === 'stop' && price ? (side === 'sell' ? `Below ${usd(price)}` : `Above ${usd(price)}`) : undefined} />
      <span className="form-hint">{type === 'limit' ? (side === 'buy' ? 'Buys only at this price or lower.' : 'Sells only at this price or higher.')
        : side === 'sell' ? 'Sells at the market once the price falls to this level. In a fast drop it can fill below your stop.' : 'Buys at the market once the price rises to this level, e.g. on a breakout.'}</span></label>}
    {wrongStop && <p className="form-hint warn">A {side === 'sell' ? 'stop-loss must be below' : 'buy stop must be above'} the current price{price ? ` (${usd(price)})` : ''}.</p>}
    <dl className="ticket-facts">
      <div><dt>{symbol} last</dt><dd>{price ? usd(price) : '—'}</dd></div>
      <div><dt>Estimated {side === 'buy' ? 'cost' : 'proceeds'}</dt><dd>{estimate ? usd(estimate) : '—'}</dd></div>
      <div><dt>{side === 'buy' ? 'Cash available' : 'Shares held'}</dt><dd>{side === 'buy' ? usd(cash) : held.toLocaleString('en-US')}</dd></div>
    </dl>
    {tooMuch && <p className="form-hint warn">That’s more than your cash. Try {Math.floor(cash / (entry ?? 1)).toLocaleString('en-US')} shares or fewer.</p>}
    {tooMany && <p className="form-hint warn">You hold {held} share{held === 1 ? '' : 's'}. Short selling isn’t available.</p>}
    {!price && <p className="form-hint warn">Waiting for a live price for {symbol}.</p>}
    {earnings && <p className="form-hint warn earnings-warn" role="note"><CalendarClock size={13} aria-hidden="true" /> {symbol} reports earnings {relDays(earnings.days)} ({shortDate(earnings.date)}{earnings.estimated ? ', estimated' : ''}). Prices often jump on earnings, and a stop can fill well past its price if the stock gaps.</p>}

    <fieldset className="ticket-plan">
      <legend><NotebookPen size={13} /> Trade plan <span className="muted">for your journal</span></legend>
      <label className="field">Setup
        <select className="input select" value={setup} onChange={(e) => setSetup(e.target.value)}>
          <option value="">Choose…</option>{setups.map((s) => <option key={s} value={s}>{setupLabel[s] ?? s}</option>)}
        </select>
      </label>
      <label className="field">Why this trade?<textarea className="input textarea" rows={2} maxLength={1000} value={thesis} onChange={(e) => setThesis(e.target.value)} placeholder={side === 'buy' ? 'What do you expect, and what would prove you wrong?' : 'Why are you exiting now?'} /></label>
      <div className="ticket-row">
        <label className="field">Stop<input className="input" inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value.replace(/[^\d.]/g, ''))} placeholder="Exit if wrong" /></label>
        <label className="field">Target<input className="input" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d.]/g, ''))} placeholder="Take profit" /></label>
      </div>
      {rr && (rr.invalid
        ? <p className="form-hint warn">For a {side}, the stop should be {side === 'buy' ? 'below' : 'above'} the entry price.</p>
        : <p className="rr">Risk {usd(rr.risk)}/share{maxLoss ? ` · max loss ${usd(maxLoss)}` : ''}{rr.ratio ? <> · reward:risk <b className={rr.ratio >= 2 ? 'up' : rr.ratio < 1 ? 'down' : ''}>{rr.ratio.toFixed(1)} : 1</b></> : ''}</p>)}
      {side === 'buy' && type === 'market' && num(stop) !== null && !rr?.invalid && <label className="check-row"><input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} /> Place a stop-loss order at {usd(num(stop) ?? 0)} after buying</label>}
      <div className="field">Confidence
        <div className="dots" role="radiogroup" aria-label="Confidence">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} role="radio" aria-checked={confidence === n} className={confidence !== null && n <= confidence ? 'on' : ''} onClick={() => setConfidence(confidence === n ? null : n)} aria-label={`${n} of 5`} />)}</div>
      </div>
    </fieldset>

    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="submit" className={`btn btn-primary ticket-submit ${side}`} disabled={!valid || busy}>
      {busy ? 'Placing…' : `${side === 'buy' ? 'Buy' : 'Sell'} ${shares > 0 ? shares.toLocaleString('en-US') : ''} ${symbol}${type === 'limit' ? ' (limit)' : ''}`}
    </button>
    {!planned && <p className="muted small center">Tip: writing down why you’re trading makes the journal far more useful.</p>}
  </form>
}

