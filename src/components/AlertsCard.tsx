import { useEffect, useRef, useState } from 'react'
import { Bell, BellRing, RotateCcw, Trash2 } from 'lucide-react'
import { alertKinds, describeAlert, parseUtc, type AlertKind, type Alerts } from '../lib/alerts'
import { fmtPct } from '../lib/market'
import type { Entry } from '../lib/marketData'

const when = (iso: string) => parseUtc(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Create and manage price alerts for watchlist symbols. */
export function AlertsCard({ alerts, symbols, quotes, preset, focus }: { alerts: Alerts; symbols: string[]; quotes: Record<string, Entry | undefined>; preset?: { symbol: string; n: number }; focus?: boolean }) {
  const [symbol, setSymbol] = useState(preset?.symbol ?? symbols[0] ?? '')
  const [kind, setKind] = useState<AlertKind>('price_above')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fresh] = useState(() => new Set((alerts.alerts ?? []).filter((a) => !a.seen).map((a) => a.id)))
  const section = useRef<HTMLElement>(null)
  const symbolField = useRef<HTMLSelectElement>(null)

  useEffect(() => { if (preset) { setSymbol(preset.symbol); section.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); symbolField.current?.focus({ preventScroll: true }) } }, [preset])
  useEffect(() => { if (!symbols.includes(symbol) && symbols.length) setSymbol(symbols[0]) }, [symbols, symbol])
  // Runs after the page's own scroll-to-top on navigation.
  useEffect(() => { if (!focus) return; const id = window.setTimeout(() => { section.current?.scrollIntoView({ block: 'start' }); section.current?.focus({ preventScroll: true }) }, 60); return () => window.clearTimeout(id) }, [focus])
  // Opening the list counts as seeing any alerts that fired.
  const { unseen, markSeen } = alerts
  useEffect(() => { if (unseen > 0) void markSeen() }, [unseen, markSeen])

  const meta = alertKinds.find((k) => k.kind === kind)!
  const q = quotes[symbol]?.data
  const extra = alerts.quotes[symbol]
  const number = Number(value)
  const valid = Boolean(symbol) && (meta.unit === null || (value.trim() !== '' && Number.isFinite(number) && number > 0))
  const already = q && valid && meta.unit && ((kind === 'price_above' && q.last >= number) || (kind === 'price_below' && q.last <= number) || (kind === 'move_up' && q.pct >= number) || (kind === 'move_down' && q.pct <= -number))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try { await alerts.create({ symbol, kind, value: meta.unit ? number : null }); setValue('') } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  const list = alerts.alerts ?? []
  const fired = list.filter((a) => !a.active), watching = list.filter((a) => a.active)

  return <section className="card alerts-card" id="alerts" ref={section} aria-labelledby="alerts-title" tabIndex={-1}>
    <div className="card-head"><h2 id="alerts-title"><Bell size={15} /> Price alerts</h2><span className="muted small">Checked about once a minute while VANTIV is open</span></div>
    {symbols.length === 0 ? <p className="muted small">Add a symbol to your watchlist to set alerts on it.</p> : <form className="alert-form" onSubmit={submit}>
      <label className="field">Symbol<select ref={symbolField} className="input select" value={symbol} onChange={(e) => setSymbol(e.target.value)}>{symbols.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
      <label className="field">Alert when
        <select className="input select" value={kind} onChange={(e) => { setKind(e.target.value as AlertKind); setValue('') }}>
          {['Price', 'Daily move', 'Indicator'].map((g) => <optgroup key={g} label={g}>{alertKinds.filter((k) => k.group === g).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</optgroup>)}
        </select>
      </label>
      {meta.unit && <label className="field">{meta.unit === 'price' ? 'Price ($)' : meta.unit === 'pct' ? 'Move (%)' : 'RSI level'}
        <input className="input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))} placeholder={meta.unit === 'price' ? (q ? q.last.toFixed(2) : 'e.g. 250') : meta.unit === 'pct' ? 'e.g. 3' : kind === 'rsi_above' ? 'e.g. 70' : 'e.g. 30'} required aria-describedby="alert-hint" />
      </label>}
      <button className="btn btn-primary" type="submit" disabled={!valid || busy}>{busy ? 'Saving…' : 'Create alert'}</button>
      <p className="form-hint" id="alert-hint">
        {q ? <>Now {`$${q.last.toFixed(2)}`}, {fmtPct(q.pct)} today{extra?.rsi != null ? `, RSI ${extra.rsi.toFixed(0)}` : ''}{extra?.sma50 != null ? `, 50-day average $${extra.sma50.toFixed(2)}` : ''}. </> : null}
        {already ? 'That’s already true, so it will fire on the next check.' : meta.unit === 'rsi' ? 'RSI above 70 is often read as overbought, below 30 as oversold.' : meta.unit === null ? 'Uses daily closes from the past 3 months.' : ''}
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>}

    {alerts.error && <p className="form-error">{alerts.error}</p>}
    {fired.length > 0 && <><h3 className="alerts-sub"><BellRing size={13} /> Triggered</h3>
      <ul className="alert-list">{fired.map((a) => <li key={a.id} className={fresh.has(a.id) ? 'new' : ''}>
        <div><b>{describeAlert(a)}</b><span>{a.message}</span><span className="muted small">{a.triggered_at ? when(a.triggered_at) : ''}{fresh.has(a.id) ? ' · new' : ''}</span></div>
        <div className="row-gap"><button className="btn btn-sm" onClick={() => void alerts.rearm(a.id)}><RotateCcw size={13} /> Re-arm</button>
          <button className="icon-btn" aria-label={`Delete alert: ${describeAlert(a)}`} title="Delete" onClick={() => void alerts.remove(a.id)}><Trash2 size={15} /></button></div>
      </li>)}</ul></>}
    {watching.length > 0 && <><h3 className="alerts-sub">Watching</h3>
      <ul className="alert-list">{watching.map((a) => <li key={a.id}>
        <div><b>{describeAlert(a)}</b><span className="muted small">Set {when(a.created_at)}</span></div>
        <button className="icon-btn" aria-label={`Delete alert: ${describeAlert(a)}`} title="Delete" onClick={() => void alerts.remove(a.id)}><Trash2 size={15} /></button>
      </li>)}</ul></>}
    {alerts.alerts && list.length === 0 && symbols.length > 0 && <p className="muted small">No alerts yet. Alerts fire once, show up under the bell at the top and stay here until you re-arm or delete them.</p>}
  </section>
}
