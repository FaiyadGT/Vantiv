import { useCallback, useEffect, useMemo, useState } from 'react'
import { EyeOff, FastForward, Flag, History, Play, SkipForward, StepForward } from 'lucide-react'
import { PriceChart, type Level, type Marker } from '../components/Chart'
import { Term } from '../components/Term'
import { finishReplay, loadReplays, startReplay, stepReplay, tradeReplay, type Replay as ReplayState, type ReplayOverview } from '../lib/replay'
import { signedPct, signedUsd, usd } from '../lib/paper'
import { SYMBOL_PATTERN } from '../lib/hooks'
import type { Point } from '../lib/market'

const dayLabel = (r: ReplayState, i: number, t: number | null) =>
  t !== null ? new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }) : i < r.start ? `${r.start - i} days before` : `Day ${i - r.start + 1}`

export function Replay({ notify }: { notify: (m: string) => void }) {
  const [data, setData] = useState<ReplayOverview | null>(null)
  const [replay, setReplay] = useState<ReplayState | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => loadReplays().then((d) => { setData(d); setReplay(d.active) }).catch((e) => setError((e as Error).message)), [])
  useEffect(() => { void load() }, [load])

  async function run<T>(fn: () => Promise<T>, after?: (v: T) => void) {
    setBusy(true); setError('')
    try { const v = await fn(); after?.(v) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return <div className="page tool-page">
    <header className="page-head">
      <div><h1>Market replay</h1><p className="page-sub">Trade through real past prices one day at a time. You only see what had happened so far, so hindsight can’t help. Practice money only.</p></div>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!data ? <p className="muted">Loading…</p>
      : replay && replay.status === 'active' ? <ActiveReplay r={replay} busy={busy}
        onStep={(n) => run(() => stepReplay(replay.id, n), (v) => { setReplay(v); if (v.status === 'finished') { notify('Replay finished. Here’s how it went.'); void load().then(() => setReplay(v)) } })}
        onTrade={(side, qty, note) => run(() => tradeReplay(replay.id, side, qty, note), (v) => { setReplay(v); notify(`${side === 'buy' ? 'Bought' : 'Sold'} ${qty} at ${usd(v.price)}.`) })}
        onFinish={() => run(() => finishReplay(replay.id), (v) => { void load().then(() => setReplay(v)) })} />
      : replay && replay.status === 'finished' ? <FinishedReplay r={replay} onAgain={() => setReplay(null)} />
      : <StartReplay data={data} busy={busy} onStart={(body) => run(() => startReplay(body), setReplay)} />}
    {data && data.history.length > 0 && (!replay || replay.status !== 'active') && <section className="card flush">
      <div className="card-head pad"><h2><History size={15} /> Past replays</h2></div>
      <div className="table-scroll"><table className="table">
        <thead><tr><th>Stock</th><th>Period</th><th className="num">You</th><th className="num">Buy and hold</th><th className="num">Trades</th></tr></thead>
        <tbody>{data.history.map((h) => <tr key={h.id}><td><b>{h.symbol}</b>{h.blind && <span className="tag">blind</span>}</td><td className="muted">{h.start_date} – {h.end_date}</td>
          <td className="num"><span className={`delta ${(h.pnl_pct ?? 0) > 0 ? 'up' : (h.pnl_pct ?? 0) < 0 ? 'down' : ''}`}>{h.pnl_pct !== null ? signedPct(h.pnl_pct) : '—'}</span></td>
          <td className="num">{h.hold_pct !== null ? signedPct(h.hold_pct) : '—'}</td><td className="num">{h.trades ?? 0}</td></tr>)}</tbody>
      </table></div>
    </section>}
  </div>
}

function StartReplay({ data, busy, onStart }: { data: ReplayOverview; busy: boolean; onStart: (b: { symbol?: string; blind: boolean; cash: number }) => void }) {
  const [symbol, setSymbol] = useState('')
  const [blind, setBlind] = useState(true)
  const [cash, setCash] = useState(data.cash_choices[0])
  const [error, setError] = useState('')
  return <section className="card replay-start">
    <h2>Start a replay</h2>
    <p className="muted">VANTIV picks a random starting day in the past five years and shows the 120 trading days before it. Then you step forward a day at a time, for up to {data.max_days} days, buying and selling at each day’s close.</p>
    <form className="replay-form" onSubmit={(e) => { e.preventDefault(); const s = symbol.trim().toUpperCase(); if (s && !SYMBOL_PATTERN.test(s)) { setError('Enter a ticker like AAPL, or leave it blank.'); return } setError(''); onStart({ symbol: s || undefined, blind, cash }) }}>
      <label className="field">Ticker <span className="muted">(blank = surprise me)</span><input className="input" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/\s/g, ''))} maxLength={12} placeholder="Any, or e.g. MSFT" /></label>
      <label className="field">Practice cash<select className="input" value={cash} onChange={(e) => setCash(Number(e.target.value))}>{data.cash_choices.map((c) => <option key={c} value={c}>{usd(c).replace('.00', '')}</option>)}</select></label>
      <label className="check-row"><input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} /> Blind mode: hide the ticker and dates until the end</label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="btn btn-primary" disabled={busy}><Play size={14} /> {busy ? 'Loading prices…' : 'Start replay'}</button>
    </form>
    <p className="muted small">Blind mode is the honest test: if you can’t tell which stock or year it is, memory of what happened can’t help you. Prices are real daily closes; there are no commissions, and short selling isn’t available.</p>
  </section>
}

function ActiveReplay({ r, busy, onStep, onTrade, onFinish }: { r: ReplayState; busy: boolean; onStep: (n: number) => void; onTrade: (s: 'buy' | 'sell', q: number, note: string) => void; onFinish: () => void }) {
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const points: Point[] = useMemo(() => r.bars.map((b) => ({ v: b.v, label: dayLabel(r, b.i, b.t) })), [r])
  const markers: Marker[] = r.trades.map((t) => ({ i: t.bar, label: `${t.side === 'buy' ? 'Bought' : 'Sold'} ${t.qty}`, kind: t.side }))
  const levels: Level[] = r.avg_cost ? [{ v: r.avg_cost, label: 'Avg cost', kind: 'entry' }] : []
  const maxBuy = Math.floor(r.cash / r.price)
  const n = Number(qty)
  const valid = Number.isInteger(n) && n > 0
  const pnl = r.equity - r.starting_cash
  const left = r.max_days - r.day
  return <>
    <section className="card replay-active">
      <div className="replay-head">
        <div>
          <h2>{r.symbol ?? <><EyeOff size={16} /> Mystery stock</>}</h2>
          <p className="muted">{r.date ?? 'Date hidden'} · day {r.day} of {r.max_days}</p>
        </div>
        <div className="replay-price"><span className="muted small">Close</span><b>{usd(r.price)}</b></div>
        <div className="replay-steps" role="group" aria-label="Move forward">
          <button className="btn" disabled={busy || left <= 0} onClick={() => onStep(1)}><StepForward size={14} /> Next day</button>
          <button className="btn" disabled={busy || left <= 0} onClick={() => onStep(5)}><SkipForward size={14} /> +5 days</button>
          <button className="btn" disabled={busy || left <= 0} onClick={() => onStep(20)}><FastForward size={14} /> +20</button>
        </div>
      </div>
      <PriceChart points={points} format={(v) => usd(v)} label={`Replay chart up to day ${r.day}`} height={300} markers={markers} levels={levels} />
      <p className="muted small">The chart shows {r.start} trading days of history before day 1. Each step reveals the next close, never more.</p>
    </section>
    <div className="grid-half">
      <section className="card">
        <h2>Trade at today’s close</h2>
        <form className="replay-ticket" onSubmit={(e) => e.preventDefault()}>
          <label className="field">Shares<div className="row-gap"><input className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} placeholder="0" aria-describedby="replay-cost" />
            <button type="button" className="btn btn-sm" onClick={() => setQty(String(maxBuy))} disabled={maxBuy < 1}>Max buy ({maxBuy})</button>
            {r.qty > 0 && <button type="button" className="btn btn-sm" onClick={() => setQty(String(r.qty))}>All held ({r.qty})</button>}</div></label>
          <p className="muted small" id="replay-cost">{valid ? `${n} × ${usd(r.price)} = ${usd(n * r.price)}` : 'Enter a number of shares.'}</p>
          <label className="field">Why <span className="muted">(optional)</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. bounced off support with rising volume" /></label>
          <div className="row-gap">
            <button type="button" className="btn btn-buy" disabled={busy || !valid || n > maxBuy} onClick={() => { onTrade('buy', n, note); setQty(''); setNote('') }}>Buy</button>
            <button type="button" className="btn btn-sell" disabled={busy || !valid || n > r.qty} onClick={() => { onTrade('sell', n, note); setQty(''); setNote('') }}>Sell</button>
          </div>
        </form>
      </section>
      <section className="card">
        <h2>Your practice account</h2>
        <dl className="replay-stats">
          <div><dt>Cash</dt><dd>{usd(r.cash)}</dd></div>
          <div><dt>Shares held</dt><dd>{r.qty}{r.avg_cost ? ` at ${usd(r.avg_cost)} avg` : ''}</dd></div>
          <div><dt>Account value</dt><dd>{usd(r.equity)}</dd></div>
          <div><dt>Profit or loss</dt><dd className={pnl > 0 ? 'up' : pnl < 0 ? 'down' : ''}>{signedUsd(pnl)} ({signedPct((r.equity / r.starting_cash - 1) * 100)})</dd></div>
        </dl>
        <button className="btn" disabled={busy} onClick={onFinish}><Flag size={14} /> Finish now and see results</button>
        <p className="muted small">{left} trading days left. Finishing values any shares you hold at today’s close.</p>
      </section>
    </div>
    {r.trades.length > 0 && <section className="card flush"><div className="card-head pad"><h2>Trades so far</h2></div>
      <ul className="replay-trades">{r.trades.map((t, k) => <li key={k}><span className={`side ${t.side}`}>{t.side}</span> {t.qty} at {usd(t.price)} <span className="muted">day {t.day}</span>
        {t.pnl !== null && <span className={`delta ${t.pnl > 0 ? 'up' : t.pnl < 0 ? 'down' : ''}`}>{signedUsd(t.pnl)}</span>}{t.note && <span className="muted"> · {t.note}</span>}</li>)}</ul></section>}
  </>
}

function FinishedReplay({ r, onAgain }: { r: ReplayState; onAgain: () => void }) {
  const res = r.result!
  const points: Point[] = r.bars.map((b) => ({ v: b.v, label: dayLabel(r, b.i, b.t), t: b.t ?? undefined }))
  const markers: Marker[] = r.trades.map((t) => ({ i: t.bar, label: `${t.side === 'buy' ? 'Bought' : 'Sold'} ${t.qty}`, kind: t.side }))
  const after = r.bars.map((b) => (b.i >= r.cursor ? b.v : null))
  const beat = res.pnl_pct - res.hold_pct
  return <>
    <section className="card replay-result" aria-live="polite">
      <p className="eyebrow">Replay finished</p>
      <h2>{res.symbol}, {res.start_date} to {res.end_date}</h2>
      <p className="replay-verdict">You finished <b className={res.pnl_pct > 0 ? 'up' : res.pnl_pct < 0 ? 'down' : ''}>{signedPct(res.pnl_pct)}</b> ({signedUsd(res.pnl)}). Buying on day 1 and holding would have been <b>{signedPct(res.hold_pct)}</b>,
        so you {Math.abs(beat) < 0.05 ? 'matched it' : beat > 0 ? <>beat it by {signedPct(beat).replace('+', '')}</> : <>trailed it by {signedPct(-beat).replace('+', '')}</>}.</p>
      <dl className="replay-stats">
        <div><dt>Trades</dt><dd>{res.trades} ({res.wins} won, {res.losses} lost)</dd></div>
        <div><dt><Term id="drawdown">Worst drop</Term></dt><dd className={res.max_drawdown_pct < 0 ? 'down' : ''}>{res.max_drawdown_pct.toFixed(1)}%</dd></div>
        <div><dt>Time in the market</dt><dd>{res.exposure_pct}% of {res.days} days</dd></div>
        <div><dt>Held at the end</dt><dd>{res.open_qty} shares</dd></div>
      </dl>
      <PriceChart points={points} format={(v) => usd(v)} label={`${res.symbol} replay with what happened after`} height={300} markers={markers} overlays={[{ name: 'After you finished', values: after }]} />
      <p className="muted small">The highlighted line after your last day shows the next {r.bars.length - 1 - r.cursor} trading days, for context. One replay is a small sample: judge your process (did you have a reason, a stop, a plan?) more than the result.</p>
      <div className="row-gap"><button className="btn btn-primary" onClick={onAgain}>Start another</button><a className="btn" href="#/learn/trading-plan">Lesson: write the plan, follow the plan</a><a className="btn" href="#/learn/behavioral-biases">Lesson: behavioural biases</a></div>
    </section>
    {r.trades.length > 0 && <section className="card flush"><div className="card-head pad"><h2>Your trades</h2></div>
      <ul className="replay-trades">{r.trades.map((t, k) => <li key={k}><span className={`side ${t.side}`}>{t.side}</span> {t.qty} at {usd(t.price)} <span className="muted">{t.date}</span>
        {t.pnl !== null && <span className={`delta ${t.pnl > 0 ? 'up' : t.pnl < 0 ? 'down' : ''}`}>{signedUsd(t.pnl)}</span>}{t.note && <span className="muted"> · {t.note}</span>}</li>)}</ul></section>}
  </>
}
