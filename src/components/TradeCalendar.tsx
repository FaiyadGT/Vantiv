import { useMemo, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEvents } from '../lib/events'
import { signedUsd, usd, type Order } from '../lib/paper'

type Kind = 'entry' | 'exit' | 'review' | 'earnings' | 'dividend'
type Item = { kind: Kind; symbol: string; text: string; orderId?: number; estimated?: boolean }

const kindLabel: Record<Kind, string> = { entry: 'Entry', exit: 'Exit', review: 'Review', earnings: 'Earnings', dividend: 'Ex-dividend' }
const kindMark: Record<Kind, string> = { entry: 'B', exit: 'S', review: 'R', earnings: 'E', dividend: 'D' }
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const parse = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`)
/** The New York calendar date of a timestamp, as YYYY-MM-DD. */
const etDay = (iso: string) => parse(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
const key = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

/** Symbols still held in the current account, worked out from fills. */
function heldSymbols(trades: Order[]) {
  const qty = new Map<string, number>()
  for (const t of trades) if (t.status === 'filled' && t.current_account !== false) qty.set(t.symbol, (qty.get(t.symbol) ?? 0) + (t.side === 'buy' ? t.qty : -t.qty))
  return [...qty].filter(([, q]) => q > 0).map(([s]) => s)
}

export function TradeCalendar({ trades, watched, onOpenTrade }: { trades: Order[]; watched: string[]; onOpenTrade: (id: number) => void }) {
  const now = todayKey()
  const [month, setMonth] = useState(() => ({ y: Number(now.slice(0, 4)), m: Number(now.slice(5, 7)) - 1 }))
  const [selected, setSelected] = useState<string>(now)
  const held = useMemo(() => heldSymbols(trades), [trades])
  const symbols = useMemo(() => [...new Set([...held, ...watched])].slice(0, 40), [held, watched])
  const events = useEvents(symbols)

  const byDay = useMemo(() => {
    const map = new Map<string, Item[]>()
    const add = (day: string, item: Item) => { const list = map.get(day) ?? []; list.push(item); map.set(day, list) }
    for (const t of trades) {
      if (t.status !== 'filled' || !t.filled_at) continue
      add(etDay(t.filled_at), t.side === 'buy'
        ? { kind: 'entry', symbol: t.symbol, orderId: t.id, text: `Bought ${t.qty} at ${usd(t.fill_price ?? 0)}${t.thesis ? '' : ' (no plan written)'}` }
        : { kind: 'exit', symbol: t.symbol, orderId: t.id, text: `Sold ${t.qty} at ${usd(t.fill_price ?? 0)}${t.realized_pnl !== null ? `, ${signedUsd(t.realized_pnl)}` : ''}` })
      if (t.reviewed_at) add(etDay(t.reviewed_at), { kind: 'review', symbol: t.symbol, orderId: t.id, text: `Reviewed the ${t.side === 'buy' ? 'buy' : 'sale'}${t.grade ? `, graded ${t.grade}/5` : ''}` })
    }
    for (const s of symbols) {
      const ev = events[s]?.value
      if (!ev) continue
      const why = held.includes(s) ? 'held' : 'on your watchlist'
      if (ev.earnings) add(ev.earnings.date, { kind: 'earnings', symbol: s, estimated: ev.earnings.estimated, text: `Earnings${ev.earnings.estimated ? ' (estimated date)' : ''} · ${why}` })
      if (ev.last_earnings) add(ev.last_earnings, { kind: 'earnings', symbol: s, text: `Earnings reported · ${why}` })
      if (ev.ex_dividend) add(ev.ex_dividend, { kind: 'dividend', symbol: s, text: `Ex-dividend date${ev.dividend_rate ? `, ${usd(ev.dividend_rate)} a year` : ''} · ${why}` })
    }
    return map
  }, [trades, symbols, events, held])

  const first = new Date(Date.UTC(month.y, month.m, 1))
  const days = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate()
  const lead = first.getUTCDay()
  const title = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const shift = (n: number) => setMonth(({ y, m }) => { const d = new Date(Date.UTC(y, m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() } })
  const items = byDay.get(selected) ?? []
  const loadingEvents = symbols.some((s) => events[s]?.loading)
  const fetched = symbols.map((s) => events[s]?.value?.fetched_at).filter((n): n is number => Boolean(n))
  const sel = new Date(`${selected}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })

  function onKey(e: React.KeyboardEvent, day: number) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    if (!step) return
    e.preventDefault()
    const d = new Date(Date.UTC(month.y, month.m, day + step))
    const k = key(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
    if (d.getUTCMonth() !== month.m) setMonth({ y: d.getUTCFullYear(), m: d.getUTCMonth() })
    setSelected(k)
    window.setTimeout(() => (document.querySelector(`[data-day="${k}"]`) as HTMLElement | null)?.focus(), 0)
  }

  return <section className="card trade-calendar" aria-labelledby="cal-title">
    <div className="card-head">
      <h2 id="cal-title"><CalendarDays size={16} /> Trade calendar</h2>
      <div className="cal-nav">
        <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
        <b aria-live="polite">{title}</b>
        <button className="icon-btn" onClick={() => shift(1)} aria-label="Next month"><ChevronRight size={16} /></button>
        <button className="btn btn-sm" onClick={() => { setMonth({ y: Number(now.slice(0, 4)), m: Number(now.slice(5, 7)) - 1 }); setSelected(now) }}>Today</button>
      </div>
    </div>
    <ul className="cal-legend" aria-label="Legend">{(Object.keys(kindLabel) as Kind[]).map((k) => <li key={k}><span className={`cal-mark ${k}`} aria-hidden="true">{kindMark[k]}</span>{kindLabel[k]}</li>)}</ul>
    <div className="cal-grid" role="grid" aria-label={`${title}. Use arrow keys to move between days.`}>
      <div role="row" className="cal-row cal-head">{WEEKDAYS.map((d) => <span key={d} role="columnheader" aria-label={d}>{d.slice(0, 2)}</span>)}</div>
      {Array.from({ length: Math.ceil((lead + days) / 7) }, (_, w) => <div role="row" className="cal-row" key={w}>
        {Array.from({ length: 7 }, (_, c) => {
          const day = w * 7 + c - lead + 1
          if (day < 1 || day > days) return <span role="gridcell" key={c} className="cal-day empty" />
          const k = key(month.y, month.m, day)
          const list = byDay.get(k) ?? []
          const kinds = [...new Set(list.map((i) => i.kind))]
          const label = `${new Date(`${k}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })}${list.length ? `: ${kinds.map((x) => `${list.filter((i) => i.kind === x).length} ${kindLabel[x].toLowerCase()}`).join(', ')}` : ', nothing scheduled'}`
          // The letters sit beside the button, not in it, so its name (the full summary) contains all of its visible text.
          return <span role="gridcell" key={c} aria-selected={k === selected} className="cal-cell">
            <button data-day={k} tabIndex={k === selected ? 0 : -1} className={`cal-day ${k === selected ? 'on' : ''} ${k === now ? 'today' : ''} ${list.length ? 'has' : ''}`}
              aria-label={label} onClick={() => setSelected(k)} onKeyDown={(e) => onKey(e, day)}>
              <span className="cal-num">{day}</span>
            </button>
            {kinds.length > 0 && <span className="cal-marks" aria-hidden="true">{kinds.slice(0, 4).map((x) => <i key={x} className={`cal-mark ${x}`}>{kindMark[x]}</i>)}</span>}
          </span>
        })}
      </div>)}
    </div>
    <div className="cal-detail" aria-live="polite">
      <h3>{sel}</h3>
      {items.length === 0 ? <p className="muted small">Nothing on this day.</p>
        : <ul>{items.map((i, n) => <li key={n}><span className={`cal-mark ${i.kind}`} aria-hidden="true">{kindMark[i.kind]}</span>
          <span><b>{i.symbol}</b> <span className="muted">{kindLabel[i.kind]}</span> · {i.text}</span>
          {i.orderId !== undefined && <button className="btn btn-sm" onClick={() => onOpenTrade(i.orderId!)}>Open</button>}</li>)}</ul>}
    </div>
    <p className="muted small cal-source">
      Entries, exits and reviews come from your paper trades (New York dates). Earnings and ex-dividend dates cover {symbols.length ? `${symbols.length} held or watched ${symbols.length === 1 ? 'symbol' : 'symbols'}` : 'held and watched symbols'}{loadingEvents ? ', loading…' : fetched.length ? `, from Yahoo Finance, fetched ${new Date(Math.min(...fetched) * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}. Companies can move earnings dates; check their investor relations page.
    </p>
  </section>
}
