import { useMemo } from 'react'
import { ArrowRight, Check, Info, Plus } from 'lucide-react'
import { PriceChart, Sparkline } from '../components/Chart'
import { fmtChange, fmtPct, fmtPrice, findInstrument, indices, quote, rangeLabel, ranges, series, stocks, type Range } from '../lib/market'
import { navigate, useLocalStorage, type WatchItem } from '../lib/hooks'
import { lessons, topics } from '../content'

type Props = {
  symbol?: string
  watchlist: WatchItem[]
  loading: boolean
  completed: string[]
  displayName: string
  onAdd: (symbol: string) => void
  onOpenAdd: () => void
}

function greeting() {
  const hour = new Date().getHours()
  return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

export function Overview({ symbol, watchlist, loading, completed, displayName, onAdd, onOpenAdd }: Props) {
  const [range, setRange] = useLocalStorage<Range>('vantiv-range', '1M')
  const instrument = findInstrument(symbol ?? '') ?? indices[0]
  const data = series(instrument, range)
  const watched = new Set(watchlist.map((item) => item.symbol))
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  const select = (next: string) => navigate('overview', next, { replace: true })

  const movers = useMemo(() => stocks.map((s) => ({ s, q: quote(s) })).sort((a, b) => Math.abs(b.q.pct) - Math.abs(a.q.pct)).slice(0, 5), [])
  const nextLesson = lessons.find((lesson) => !completed.includes(lesson.id))
  const progress = Math.round((completed.length / lessons.length) * 100)

  return <div className="page">
    <header className="page-head">
      <div>
        <h1>{greeting()}{displayName ? `, ${displayName}` : ''}</h1>
        <p className="page-sub">{today}<span className="sep" />
          <span className="sample-note"><Info size={13} /> Sample data. Prices are illustrative, not live.</span></p>
      </div>
    </header>

    <div className="index-strip" role="tablist" aria-label="Market indices">
      {indices.map((index) => {
        const q = quote(index)
        const selected = index.symbol === instrument.symbol
        return <button key={index.symbol} role="tab" aria-selected={selected} className={`index-cell ${selected ? 'selected' : ''}`} onClick={() => select(index.symbol)}>
          <span className="index-name">{index.name}</span>
          <span className="index-value">{fmtPrice(index, q.last)}</span>
          <span className={`delta ${q.up ? 'up' : 'down'}`}>{fmtPct(q.pct)}</span>
        </button>
      })}
    </div>

    <div className="grid-main">
      <section className="card chart-card">
        <div className="chart-head">
          <div>
            <h2 className="chart-title">{instrument.name} <span>{instrument.symbol}</span></h2>
            <div className="chart-price">
              <strong>{fmtPrice(instrument, data.last)}</strong>
              <span className={`delta ${data.up ? 'up' : 'down'}`}>{fmtChange(instrument, data.change)} ({fmtPct(data.pct)})</span>
              <span className="muted">{rangeLabel[range]}</span>
            </div>
          </div>
          <div className="chart-actions">
            {instrument.kind === 'stock' && (watched.has(instrument.symbol)
              ? <span className="chip"><Check size={13} /> On watchlist</span>
              : <button className="btn btn-sm" onClick={() => onAdd(instrument.symbol)}><Plus size={14} /> Watch</button>)}
            <div className="segmented" role="group" aria-label="Time range">
              {ranges.map((r) => <button key={r} aria-pressed={r === range} className={r === range ? 'on' : ''} onClick={() => setRange(r)}>{r}</button>)}
            </div>
          </div>
        </div>
        <PriceChart points={data.points} format={(v) => fmtPrice(instrument, v)} label={instrument.name} />
      </section>

      <section className="card list-card">
        <div className="card-head">
          <h2>Watchlist</h2>
          <button className="icon-btn" aria-label="Add symbol" title="Add symbol" onClick={onOpenAdd}><Plus size={16} /></button>
        </div>
        {loading ? <p className="muted small">Loading…</p> : watchlist.length === 0
          ? <div className="empty"><p>No symbols yet.</p><button className="btn btn-sm" onClick={onOpenAdd}><Plus size={14} /> Add a symbol</button></div>
          : <ul className="quote-list">
            {watchlist.slice(0, 7).map((item) => {
              const inst = findInstrument(item.symbol)
              const q = inst && quote(inst)
              return <li key={item.symbol}>
                <button className={`quote-row ${inst?.symbol === instrument.symbol ? 'selected' : ''}`} disabled={!inst} onClick={() => inst && select(inst.symbol)} title={inst ? `Show ${item.symbol} chart` : 'No sample data for this symbol'}>
                  <span className="quote-id"><b>{item.symbol}</b><small>{item.name || '—'}</small></span>
                  {q ? <><Sparkline points={q.points} width={56} height={22} /><span className="quote-num"><span>{fmtPrice(inst, q.last)}</span><span className={`delta ${q.up ? 'up' : 'down'}`}>{fmtPct(q.pct)}</span></span></>
                    : <span className="quote-num muted">No data</span>}
                </button>
              </li>
            })}
          </ul>}
        <a className="card-link" href="#/watchlist">{watchlist.length > 7 ? `See all ${watchlist.length}` : 'Manage watchlist'} <ArrowRight size={14} /></a>
      </section>
    </div>

    <div className="grid-half">
      <section className="card">
        <div className="card-head"><h2>Biggest moves today</h2><span className="muted small">Sample universe</span></div>
        <table className="table compact">
          <tbody>
            {movers.map(({ s, q }) => <tr key={s.symbol}>
              <td><button className="link-cell" onClick={() => select(s.symbol)}><b>{s.symbol}</b> <span className="muted">{s.name}</span></button></td>
              <td className="num">{fmtPrice(s, q.last)}</td>
              <td className="num"><span className={`delta ${q.up ? 'up' : 'down'}`}>{fmtPct(q.pct)}</span></td>
              <td className="num action">{watched.has(s.symbol)
                ? <span className="icon-btn ghost" title="On your watchlist"><Check size={15} /></span>
                : <button className="icon-btn" aria-label={`Add ${s.symbol} to watchlist`} title="Add to watchlist" onClick={() => onAdd(s.symbol)}><Plus size={15} /></button>}</td>
            </tr>)}
          </tbody>
        </table>
      </section>

      <section className="card">
        <div className="card-head"><h2>Learning</h2><span className="muted small">{completed.length} of {lessons.length} lessons</span></div>
        <div className="progress" aria-hidden="true"><i style={{ width: `${progress}%` }} /></div>
        {nextLesson
          ? <div className="next-lesson">
            <span className="eyebrow">{completed.length ? 'Up next' : 'Start here'} · {topics.find((t) => t.id === nextLesson.path)?.name} · {nextLesson.minutes} min</span>
            <h3>{nextLesson.title}</h3>
            <p>{nextLesson.description}</p>
            <a className="btn btn-sm" href={`#/learn/${nextLesson.id}`}>{completed.length ? 'Continue' : 'Start lesson'} <ArrowRight size={14} /></a>
          </div>
          : <div className="next-lesson"><h3>You've finished every lesson.</h3><p>Revisit any lesson to take a fresh quiz set.</p><a className="btn btn-sm" href="#/learn">Open library</a></div>}
      </section>
    </div>
  </div>
}
