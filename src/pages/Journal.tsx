import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMedia } from '../lib/hooks'
import { ChevronDown, Lightbulb, NotebookPen, RefreshCw } from 'lucide-react'
import { PriceChart } from '../components/Chart'
import { PostMortem, Recommended } from '../components/PostMortem'
import { TradeReplay } from '../components/TradeReplay'
import { Term } from '../components/Term'
import { TradeCalendar } from '../components/TradeCalendar'
import { ShareReports } from '../components/Reports'
import { GuideTip } from '../components/Guide'
import type { Guide } from '../lib/guide'
import { useCoach, type Coach } from '../lib/coach'
import type { Point } from '../lib/market'
import { loadJournal, mistakeLabel, saveJournalEntry, setupLabel, signedUsd, usd, type JournalInput, type Order } from '../lib/paper'

type Filter = 'all' | 'review' | 'winners' | 'losers' | 'buys'

const date = (iso: string | null) => (iso ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`) : new Date())

/** The buy that opened a sell's position, so a plan written when buying counts for the closed trade. */
function opening(sell: Order, trades: Order[]) {
  return trades.filter((t) => t.side === 'buy' && t.symbol === sell.symbol && date(t.filled_at) <= date(sell.filled_at))
    .sort((a, b) => +date(b.filled_at) - +date(a.filled_at))[0]
}

export function Journal({ notify, completed, guide, watched }: { notify: (message: string) => void; completed: string[]; guide: Guide; watched: string[] }) {
  const { coach, refresh: refreshCoach } = useCoach()
  const narrow = useMedia('(max-width: 720px)')
  const [trades, setTrades] = useState<Order[] | null>(null)
  const [setups, setSetups] = useState<string[]>([])
  const [mistakes, setMistakes] = useState<string[]>([])
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<number | null>(null)

  const load = useCallback(async () => {
    try { const data = await loadJournal(); setTrades(data.trades); setSetups(data.setups); setMistakes(data.mistakes); setError(''); void refreshCoach() }
    catch (err) { setError((err as Error).message) }
  }, [refreshCoach])
  useEffect(() => { void load() }, [load])
  const openTrade = (id: number) => {
    setFilter('all'); setOpen(id)
    window.setTimeout(() => { const row = document.getElementById(`trade-${id}`); row?.scrollIntoView({ block: 'start', behavior: 'smooth' }); row?.querySelector<HTMLElement>('.journal-row')?.focus({ preventScroll: true }) }, 50)
  }

  const stats = useMemo(() => {
    if (!trades) return null
    const closed = trades.filter((t) => t.side === 'sell' && t.realized_pnl !== null)
      .map((t) => { const buy = opening(t, trades); return { trade: t, buy, pnl: t.realized_pnl ?? 0, setup: t.setup || buy?.setup || '', mistakes: [...new Set([...(t.mistakes ?? []), ...(buy?.mistakes ?? [])])], planned: Boolean(t.thesis || buy?.thesis), stopped: Boolean(t.stop_price || buy?.stop_price) } })
    const wins = closed.filter((c) => c.pnl > 0), losses = closed.filter((c) => c.pnl < 0)
    const sum = (list: typeof closed) => list.reduce((a, c) => a + c.pnl, 0)
    const decided = wins.length + losses.length
    const winRate = decided ? (wins.length / decided) * 100 : 0
    const grossWin = sum(wins), grossLoss = -sum(losses)
    const bySetup = new Map<string, { n: number; wins: number; pnl: number }>()
    for (const c of closed) { const k = c.setup || 'none'; const s = bySetup.get(k) ?? { n: 0, wins: 0, pnl: 0 }; s.n++; s.pnl += c.pnl; if (c.pnl > 0) s.wins++; bySetup.set(k, s) }
    const byMistake = new Map<string, { n: number; pnl: number }>()
    for (const c of closed) for (const m of c.mistakes) { const s = byMistake.get(m) ?? { n: 0, pnl: 0 }; s.n++; s.pnl += c.pnl; byMistake.set(m, s) }
    // Mistakes tagged on trades that aren't closed yet still count toward how often they happen.
    for (const t of trades) if (t.side === 'buy') for (const m of t.mistakes ?? []) if (!closed.some((c) => c.buy?.id === t.id)) { const s = byMistake.get(m) ?? { n: 0, pnl: 0 }; s.n++; byMistake.set(m, s) }
    let running = 0
    const curve: Point[] = [...closed].sort((a, b) => +date(a.trade.filled_at) - +date(b.trade.filled_at)).map((c, i, list) => {
      running += c.pnl
      const d = date(c.trade.filled_at), prev = i ? date(list[i - 1].trade.filled_at) : null
      return { v: running, label: `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · ${c.trade.symbol} ${signedUsd(c.pnl)}`, tick: !prev || prev.toDateString() !== d.toDateString() ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : undefined }
    })
    const plannedRate = trades.length ? (trades.filter((t) => t.thesis || t.setup).length / trades.length) * 100 : 0
    const needsReview = closed.filter((c) => !c.trade.reviewed_at).length
    const rate = (list: typeof closed) => (list.length ? (list.filter((c) => c.pnl > 0).length / list.length) * 100 : null)
    return {
      closed, wins, losses, decided, winRate, total: sum(closed), avgWin: wins.length ? grossWin / wins.length : 0, avgLoss: losses.length ? grossLoss / losses.length : 0,
      profitFactor: grossLoss ? grossWin / grossLoss : null, expectancy: closed.length ? sum(closed) / closed.length : 0,
      bySetup: [...bySetup.entries()].sort((a, b) => b[1].pnl - a[1].pnl), byMistake: [...byMistake.entries()].sort((a, b) => b[1].n - a[1].n),
      curve, plannedRate, needsReview,
      plannedWin: rate(closed.filter((c) => c.planned)), unplannedWin: rate(closed.filter((c) => !c.planned)),
      stoppedLoss: (() => { const l = closed.filter((c) => c.stopped && c.pnl < 0); return l.length ? -sum(l) / l.length : null })(),
      unstoppedLoss: (() => { const l = closed.filter((c) => !c.stopped && c.pnl < 0); return l.length ? -sum(l) / l.length : null })(),
    }
  }, [trades])

  const insights = useMemo(() => {
    if (!stats || stats.closed.length < 3) return []
    const out: string[] = []
    const top = stats.byMistake[0]
    if (top) out.push(`Your most common mistake is “${mistakeLabel[top[0]] ?? top[0]}” (${top[1].n} trade${top[1].n === 1 ? '' : 's'}${top[1].pnl ? `, ${signedUsd(top[1].pnl)} on closed ones` : ''}).`)
    const best = stats.bySetup.find(([k, s]) => k !== 'none' && s.n >= 2)
    if (best && best[1].pnl > 0) out.push(`${setupLabel[best[0]] ?? best[0]} trades are your best setup so far: ${best[1].wins}/${best[1].n} wins, ${signedUsd(best[1].pnl)}.`)
    const worst = [...stats.bySetup].reverse().find(([k, s]) => k !== 'none' && s.n >= 2 && s.pnl < 0)
    if (worst) out.push(`${setupLabel[worst[0]] ?? worst[0]} trades are losing money (${signedUsd(worst[1].pnl)} over ${worst[1].n}). Worth a closer look.`)
    if (stats.plannedWin !== null && stats.unplannedWin !== null) out.push(`Trades with a written plan won ${stats.plannedWin.toFixed(0)}% of the time, versus ${stats.unplannedWin.toFixed(0)}% without one.`)
    if (stats.stoppedLoss !== null && stats.unstoppedLoss !== null) out.push(`Average loss with a planned stop: ${usd(stats.stoppedLoss)}. Without one: ${usd(stats.unstoppedLoss)}.`)
    if (stats.wins.length && stats.losses.length && stats.avgLoss > stats.avgWin && stats.winRate < 60) out.push(`Your average loss (${usd(stats.avgLoss)}) is bigger than your average win (${usd(stats.avgWin)}). Cutting losers sooner, or letting winners run, would help.`)
    return out
  }, [stats])

  const shown = (trades ?? []).filter((t) => filter === 'all' || (filter === 'buys' ? t.side === 'buy'
    : filter === 'review' ? t.side === 'sell' && !t.reviewed_at : filter === 'winners' ? (t.realized_pnl ?? 0) > 0 : (t.realized_pnl ?? 0) < 0))

  // On a phone the trade list comes first, so reviewing a trade doesn't mean scrolling past every chart.
  const tradeList = <>
      <section className="card flush journal-trades" id="journal-trades">
        <div className="card-head pad">
          <h2>Trades</h2>
          <div className="segmented" role="group" aria-label="Filter trades">
            {([['all', 'All'], ['review', `To review${stats?.needsReview ? ` (${stats.needsReview})` : ''}`], ['winners', 'Winners'], ['losers', 'Losers'], ['buys', 'Entries']] as [Filter, string][]).map(([f, label]) =>
              <button key={f} aria-pressed={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{label}</button>)}
          </div>
        </div>
        {trades === null ? <p className="muted pad">Loading journal…</p>
          : shown.length === 0 ? <p className="muted pad">Nothing here.</p>
          : <ul className="journal-list">{shown.map((t) => <li key={t.id} id={`trade-${t.id}`} className={open === t.id ? 'open' : ''}>
            <button className="journal-row" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
              <span className="muted">{date(t.filled_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
              <span><span className={`side ${t.side}`}>{t.side}</span> {t.qty} <b>{t.symbol}</b> @ {usd(t.fill_price ?? 0)}</span>
              <span className="journal-tags">{t.setup && <span className="tag">{setupLabel[t.setup] ?? t.setup}</span>}{(t.mistakes ?? []).map((m) => <span key={m} className="tag tag-down">{mistakeLabel[m] ?? m}</span>)}{!t.current_account && <span className="tag">earlier account</span>}</span>
              <span className="num">{t.realized_pnl !== null ? <span className={`delta ${t.realized_pnl > 0 ? 'up' : t.realized_pnl < 0 ? 'down' : ''}`}>{signedUsd(t.realized_pnl)}</span> : ''}</span>
              <span className="journal-state">{t.reviewed_at ? 'Reviewed' : t.thesis ? 'Planned' : <span className="muted">No notes</span>}<ChevronDown size={14} /></span>
            </button>
            {open === t.id && t.filled_at && <TradeReplay trade={t} trades={trades ?? []} />}
            {open === t.id && coach && (() => { const pm = coach.trades.find((x) => x.order_id === t.id); return pm ? <div className="pm-wrap"><PostMortem trade={pm} reasons={coach.correction_reasons} onChanged={() => void refreshCoach()} /></div> : null })()}
            {open === t.id && <JournalEditor trade={t} setups={setups} mistakes={mistakes} onSaved={(saved) => { setTrades((list) => list?.map((x) => (x.id === saved.id ? { ...saved, current_account: x.current_account } : x)) ?? list); notify('Journal entry saved.'); void refreshCoach() }} />}
          </li>)}</ul>}
      </section>
  </>

  return <div className="page">
    <header className="page-head">
      <div><h1>Trade journal</h1><p className="page-sub">Why you traded, how it went, and the patterns worth fixing. Built from your paper trades.</p></div>
      <div className="row-gap"><a className="btn btn-primary" href="#/trade">Place a trade</a><button className="btn" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button></div>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    <GuideTip guide={guide} step="review" />

    {trades && trades.length === 0 ? <section className="card empty large">
      <h2>No trades to review yet</h2>
      <p>Place a few paper trades and write down why you took them. Close a position to see your win rate, best setups and most common mistakes here.</p>
      <a className="btn btn-primary" href="#/trade">Open paper trading</a>
    </section> : <>
      {narrow && tradeList}
      <section className="stat-row" aria-label="Performance">
        <Tile label="Closed trades" value={stats ? String(stats.closed.length) : undefined} note={stats ? `${stats.wins.length} won · ${stats.losses.length} lost${stats.closed.length > stats.decided ? ` · ${stats.closed.length - stats.decided} even` : ''}` : ''} />
        <Tile label={<Term id="win-rate">Win rate</Term>} value={stats?.decided ? `${stats.winRate.toFixed(0)}%` : '—'} note={stats?.decided ? `Avg win ${usd(stats.avgWin)} · avg loss ${usd(stats.avgLoss)}` : 'Close a position to see this'} />
        <Tile label={<Term id="realized-pnl">Realized P&L</Term>} value={stats ? signedUsd(stats.total) : undefined} tone={stats ? Math.sign(stats.total) : 0} note={stats?.closed.length ? `${signedUsd(stats.expectancy)} per trade on average` : ''} />
        <Tile label={<Term id="profit-factor">Profit factor</Term>} value={stats?.profitFactor ? stats.profitFactor.toFixed(2) : '—'} note="Gross wins ÷ gross losses; above 1 is profitable" />
        <Tile label="Journaled" value={stats ? `${stats.plannedRate.toFixed(0)}%` : undefined} note={stats ? `of trades have a plan · ${stats.needsReview} to review` : ''} />
      </section>

      {coach && coach.recommendations.length > 0 && <Recommended items={coach.recommendations} completed={completed} />}
      {coach && <CoachHabits coach={coach} />}

      {insights.length > 0 && <section className="card insights"><h2><Lightbulb size={15} /> What your journal says</h2><ul>{insights.map((i) => <li key={i}>{i}</li>)}</ul></section>}

      <div className="grid-main">
        <section className="card chart-card">
          <div className="card-head"><h2>Cumulative realized P&L</h2><span className="muted small">After each closing trade</span></div>
          {stats && stats.curve.length >= 2 ? <PriceChart points={stats.curve} format={(v) => signedUsd(v)} label="Cumulative realized profit and loss" height={220} />
            : <div className="chart-empty">{stats?.curve.length === 1 ? 'One closed trade so far. Close another to draw the curve.' : 'Close a position to start the curve.'}</div>}
        </section>
        <section className="card">
          <div className="card-head"><h2>Mistakes</h2><span className="muted small">From your reviews</span></div>
          {stats && stats.byMistake.length ? <ul className="bars">{stats.byMistake.map(([m, s]) => <li key={m}>
            <span>{mistakeLabel[m] ?? m}</span><span className="bar"><i style={{ width: `${(s.n / stats.byMistake[0][1].n) * 100}%` }} /></span><b>{s.n}</b>
          </li>)}</ul> : <p className="muted small">Tag mistakes when you review a trade to see which ones keep coming back.</p>}
        </section>
      </div>

      {trades && <TradeCalendar trades={trades} watched={watched} onOpenTrade={openTrade} />}

      <ShareReports notify={notify} />

      {trades && stats && stats.closed.length > 0 && <CostsCard trades={trades} closed={stats.closed.map((c) => ({ sell: c.trade, buy: c.buy, pnl: c.pnl }))} />}

      {stats && stats.bySetup.length > 0 && <section className="card flush">
        <div className="card-head pad"><h2>By setup</h2><span className="muted small">Closed trades</span></div>
        <div className="table-scroll"><table className="table">
          <thead><tr><th>Setup</th><th className="num">Trades</th><th className="num">Win rate</th><th className="num">Realized P&L</th></tr></thead>
          <tbody>{stats.bySetup.map(([k, s]) => <tr key={k}><td>{k === 'none' ? <span className="muted">No setup recorded</span> : setupLabel[k] ?? k}</td><td className="num">{s.n}</td><td className="num">{((s.wins / s.n) * 100).toFixed(0)}%</td><td className="num"><span className={`delta ${s.pnl > 0 ? 'up' : s.pnl < 0 ? 'down' : ''}`}>{signedUsd(s.pnl)}</span></td></tr>)}</tbody>
        </table></div>
      </section>}

      {!narrow && tradeList}
    </>}
  </div>
}

function Tile({ label, value, note, tone = 0 }: { label: React.ReactNode; value?: string; note?: string; tone?: number }) {
  return <div className="card stat"><span className="stat-label">{label}</span><span className={`stat-value ${tone > 0 ? 'up' : tone < 0 ? 'down' : ''}`}>{value ?? '—'}</span><span className="muted small">{note}</span></div>
}

function JournalEditor({ trade, setups, mistakes, onSaved }: { trade: Order; setups: string[]; mistakes: string[]; onSaved: (order: Order) => void }) {
  const [entry, setEntry] = useState<JournalInput>({ setup: trade.setup, thesis: trade.thesis, stop_price: trade.stop_price, target_price: trade.target_price, confidence: trade.confidence, review: trade.review, mistakes: trade.mistakes ?? [], grade: trade.grade })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = <K extends keyof JournalInput>(key: K, value: JournalInput[K]) => setEntry((e) => ({ ...e, [key]: value }))
  const price = (value: string) => { const n = Number(value); return value.trim() && n > 0 ? n : null }
  async function save(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try { onSaved(await saveJournalEntry(trade.id, entry)) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return <form className="journal-editor" onSubmit={save}>
    <div className="journal-grid">
      <div>
        <h3><NotebookPen size={13} /> Plan</h3>
        <label className="field">Setup<select className="input select" value={entry.setup} onChange={(e) => set('setup', e.target.value)}><option value="">None</option>{setups.map((s) => <option key={s} value={s}>{setupLabel[s] ?? s}</option>)}</select></label>
        <label className="field">{trade.side === 'buy' ? 'Why I entered' : 'Why I exited'}<textarea className="input textarea" rows={3} maxLength={1000} value={entry.thesis} onChange={(e) => set('thesis', e.target.value)} /></label>
        <div className="ticket-row">
          <label className="field">Stop<input className="input" inputMode="decimal" defaultValue={entry.stop_price ?? ''} onChange={(e) => set('stop_price', price(e.target.value))} /></label>
          <label className="field">Target<input className="input" inputMode="decimal" defaultValue={entry.target_price ?? ''} onChange={(e) => set('target_price', price(e.target.value))} /></label>
        </div>
      </div>
      <div>
        <h3>Review</h3>
        <label className="field">What happened, and what would you do differently?<textarea className="input textarea" rows={3} maxLength={2000} value={entry.review} onChange={(e) => set('review', e.target.value)} /></label>
        <div className="field">Mistakes
          <div className="mistake-chips">{mistakes.map((m) => { const on = entry.mistakes.includes(m); return <button type="button" key={m} aria-pressed={on} className={`chip-btn ${on ? 'on down' : ''}`} onClick={() => set('mistakes', on ? entry.mistakes.filter((x) => x !== m) : [...entry.mistakes, m])}>{mistakeLabel[m] ?? m}</button> })}</div>
        </div>
        <div className="field">Followed my plan
          <div className="dots" role="radiogroup" aria-label="How well the plan was followed">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} role="radio" aria-checked={entry.grade === n} className={entry.grade !== null && n <= entry.grade ? 'on' : ''} onClick={() => set('grade', entry.grade === n ? null : n)} aria-label={`${n} of 5`} />)}</div>
        </div>
      </div>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="row-gap"><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save entry'}</button>{trade.price_source && <span className="muted small">Filled at {usd(trade.fill_price ?? 0)} using {trade.price_source === 'twelvedata' ? 'Twelve Data' : trade.price_source === 'tiingo' ? 'Tiingo' : 'Yahoo Finance'} prices.</span>}</div>
  </form>
}

type Assumptions = { commission: number; spreadPct: number; shortRate: number; longRate: number }
const DEFAULTS: Assumptions = { commission: 0, spreadPct: 0.05, shortRate: 24, longRate: 15 }
const YEAR = 365 * 24 * 3600 * 1000

/** What the closed paper trades would have kept in a real taxable account, under the user's own assumptions. */
function CostsCard({ trades, closed }: { trades: Order[]; closed: { sell: Order; buy?: Order; pnl: number }[] }) {
  const [a, setA] = useState<Assumptions>(() => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('vantiv-cost-assumptions') || '{}') } } catch { return DEFAULTS } })
  const set = (key: keyof Assumptions, value: string) => { const next = { ...a, [key]: Math.max(0, Number(value) || 0) }; setA(next); localStorage.setItem('vantiv-cost-assumptions', JSON.stringify(next)) }
  const r = useMemo(() => {
    const filled = trades.filter((t) => t.fill_price !== null)
    const costs = filled.reduce((sum, t) => sum + a.commission + (t.qty * (t.fill_price ?? 0) * a.spreadPct) / 100 / 2, 0)
    let short = 0, long = 0
    for (const c of closed) { const held = c.buy ? +date(c.sell.filled_at) - +date(c.buy.filled_at) : 0; if (held > YEAR) long += c.pnl; else short += c.pnl }
    const gross = short + long
    const costShare = (part: number) => (gross ? costs * (Math.abs(part) / (Math.abs(short) + Math.abs(long) || 1)) : 0)
    const shortNet = short - costShare(short), longNet = long - costShare(long)
    // Losses of one type offset gains of the other before tax.
    let taxShort = shortNet, taxLong = longNet
    if (taxShort < 0 && taxLong > 0) { taxLong += taxShort; taxShort = 0 } else if (taxLong < 0 && taxShort > 0) { taxShort += taxLong; taxLong = 0 }
    const tax = Math.max(0, taxShort) * a.shortRate / 100 + Math.max(0, taxLong) * a.longRate / 100
    const net = gross - costs - tax
    return { gross, costs, tax, net, short, long, loss: gross - costs < 0 ? -(gross - costs) : 0, trades: filled.length }
  }, [trades, closed, a])
  return <section className="card costs-card">
    <div className="card-head"><h2>If these were real trades</h2><span className="muted small">Estimate · U.S. federal tax · not tax advice</span></div>
    <div className="costs-grid">
      <dl className="costs-math">
        <div><dt>Realized P&L (gross)</dt><dd>{signedUsd(r.gross)}</dd></div>
        <div><dt>Trading costs <span className="muted">({r.trades} fills)</span></dt><dd>{signedUsd(-r.costs)}</dd></div>
        <div><dt>Estimated tax</dt><dd>{signedUsd(-r.tax)}</dd></div>
        <div className="total"><dt>What you’d keep</dt><dd className={r.net > 0 ? 'up' : r.net < 0 ? 'down' : ''}>{signedUsd(r.net)}</dd></div>
      </dl>
      <div className="costs-inputs">
        <label className="field">Commission per trade ($)<input className="input" inputMode="decimal" defaultValue={a.commission} onChange={(e) => set('commission', e.target.value)} /></label>
        <label className="field">Spread + slippage per round trip (%)<input className="input" inputMode="decimal" defaultValue={a.spreadPct} onChange={(e) => set('spreadPct', e.target.value)} /></label>
        <label className="field">Short-term tax rate (%)<input className="input" inputMode="decimal" defaultValue={a.shortRate} onChange={(e) => set('shortRate', e.target.value)} /></label>
        <label className="field">Long-term tax rate (%)<input className="input" inputMode="decimal" defaultValue={a.longRate} onChange={(e) => set('longRate', e.target.value)} /></label>
      </div>
    </div>
    <p className="muted small">{r.long === 0 ? 'Every closed trade was held a year or less, so all gains count as short-term and are taxed as ordinary income.' : `Short-term ${signedUsd(r.short)} · long-term (held over a year) ${signedUsd(r.long)}.`}
      {r.loss > 0 ? ` A net loss of ${usd(r.loss)} could offset other gains, then up to $3,000 of income a year, with the rest carried forward.` : ''} <a href="#/learn/capital-gains">How capital gains tax works</a> · <a href="#/learn/trading-costs">The real cost of trading</a></p>
  </section>
}

/** Habits the coach detected automatically across closed trades, with what they cost. */
function CoachHabits({ coach }: { coach: Coach }) {
  const flagged = coach.patterns.filter((p) => p.count > 0).slice(0, 6)
  if (!coach.trades.length) return null
  const clean = coach.trades.filter((t) => t.flags.length === 0).length
  return <section className="card">
    <div className="card-head"><h2>Habits the coach found</h2><span className="muted small">Across {coach.trades.length} closed trade{coach.trades.length === 1 ? '' : 's'} · {clean} with nothing flagged</span></div>
    {flagged.length ? <table className="table compact"><tbody>{flagged.map((p) => <tr key={p.code}>
      <td>{p.label}</td><td className="num">{p.count}× <span className="muted">({p.share}%)</span></td>
      <td className="num">{p.cost < 0 ? <span className="delta down">{signedUsd(p.cost)}</span> : <span className="muted">—</span>}</td>
    </tr>)}</tbody></table> : <p className="muted small">No repeat habits so far. Keep writing a plan for every trade.</p>}
    {coach.nudges.shown > 0 && <p className="muted small" style={{ marginTop: 10 }}>Cool-down prompts: shown {coach.nudges.shown}×, you reconsidered {coach.nudges.reconsidered}.</p>}
  </section>
}
