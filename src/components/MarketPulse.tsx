import { useEffect, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { fmtPct, fmtPrice, marketClock } from '../lib/market'
import { displayInstrument, instrumentFor, type Entry } from '../lib/marketData'
import { useLocalStorage } from '../lib/hooks'
import { calm } from '../lib/motion'

const two = (n: number) => String(n).padStart(2, '0')
function left(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), days = Math.floor(s / 86400)
  return `${days ? `${days}d ` : ''}${two(Math.floor(s / 3600) % 24)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}

/** Counts down to the market's next open or close, a second at a time. */
function Countdown() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const id = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(id) }, [])
  const clock = marketClock(now)
  return <div className={`pulse-clock ${clock.open ? 'open' : ''}`}><i aria-hidden="true" />{clock.open ? 'Closes in' : 'Opens in'} <b role="timer">{left(clock.next.getTime() - now.getTime())}</b></div>
}

/**
 * The strip at the top of the Overview: the countdown, and the latest prices going by. The prices are the same ones the
 * page shows elsewhere, so the moving copy is hidden from screen readers and the Tab order; clicking one charts it.
 */
export function MarketPulse({ symbols, day, onSelect }: { symbols: string[]; day: Record<string, Entry | undefined>; onSelect: (symbol: string) => void }) {
  const [paused, setPaused] = useLocalStorage('vantiv-ticker-paused', calm)
  const items = symbols.flatMap((s) => { const q = day[s]?.data; return q ? [{ s, q, inst: displayInstrument(instrumentFor(s), q) }] : [] })
  return <div className="pulse">
    <Countdown />
    <div className={`tape-window ${paused ? '' : 'live'}`} aria-hidden="true">
      {items.length > 0 && <div className="tape-track" style={{ animationDuration: `${items.length * 4}s` }}>{[0, 1].map((copy) => <div key={copy}>{items.map(({ s, q, inst }) => <span key={s} onClick={() => onSelect(s)}>
        <b>{s}</b>{fmtPrice(inst, q.last)}<em className={q.up ? 'up' : 'down'}>{q.up ? '▲' : '▼'} {fmtPct(q.pct)}</em></span>)}</div>)}</div>}
    </div>
    <button type="button" className="icon-btn" aria-label={paused ? 'Start the moving prices' : 'Pause the moving prices'} title={paused ? 'Play' : 'Pause'} onClick={() => setPaused(!paused)}>{paused ? <Play size={14} /> : <Pause size={14} />}</button>
  </div>
}
