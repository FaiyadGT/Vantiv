import { ArrowRight, CandlestickChart, Check, Info, Plus, Radio } from 'lucide-react'
import { DEFAULT_LAYOUT, heights, useLayoutIndicators } from '../components/ChartSettings'
import type { ChartLayout } from '../lib/progress'
import { PriceChart, Sparkline } from '../components/Chart'
import { AccountGlance } from '../components/AccountGlance'
import { MarketPulse } from '../components/MarketPulse'
import { Rolling } from '../components/Rolling'
import { News } from '../components/News'
import { Milestones } from '../components/Milestones'
import type { QuizRecord } from '../lib/progress'
import { FreshBadge } from '../components/Fresh'
import { GuideCard, GuideTip } from '../components/Guide'
import type { Guide } from '../lib/guide'
import { fmtChange, fmtPct, fmtPrice, indices, rangeLabel, ranges, stocks, type Range } from '../lib/market'
import { displayInstrument, freshness, instrumentFor, sourceName, sourceSummary, useQuotes } from '../lib/marketData'
import { navigate, type WatchItem } from '../lib/hooks'
import { lessons, topics } from '../content'

type Props = {
  results: Record<string, QuizRecord>; userId: number | null; notify: (message: string) => void
  symbol?: string
  watchlist: WatchItem[]
  loading: boolean
  completed: string[]
  displayName: string
  onAdd: (symbol: string) => void
  onOpenAdd: () => void
  range: Range
  layout?: ChartLayout | null
  onRange: (range: Range) => void
  guide: Guide
}

function greeting() {
  const hour = new Date().getHours()
  return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

export function Overview({ symbol, watchlist, loading, completed, displayName, onAdd, onOpenAdd, range, onRange: setRange, guide, layout, results, userId, notify }: Props) {
  const listed = watchlist.find((item) => item.symbol === symbol?.toUpperCase())
  const instrument = symbol ? instrumentFor(symbol, listed?.name) : indices[0]
  const chart = useQuotes([instrument.symbol], range)[instrument.symbol]
  const ind = useLayoutIndicators(chart?.data?.points, layout ?? DEFAULT_LAYOUT, range)
  const data = chart?.data
  const shown = displayInstrument(instrument, data)
  const daySymbols = [...new Set([...indices, ...stocks].map((i) => i.symbol).concat(watchlist.slice(0, 7).map((i) => i.symbol), [instrument.symbol]))]
  const day = useQuotes(daySymbols, '1D')
  const summary = sourceSummary([chart, ...daySymbols.map((s) => day[s])])
  const watched = new Set(watchlist.map((item) => item.symbol))
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  const select = (next: string) => navigate('overview', next, { replace: true })

  const movers = stocks.flatMap((s) => { const q = day[s.symbol]?.data; return q ? [{ s, q }] : [] }).sort((a, b) => Math.abs(b.q.pct) - Math.abs(a.q.pct)).slice(0, 5)
  const biggest = Math.max(0.01, ...movers.map(({ q }) => Math.abs(q.pct)))
  const moved = stocks.flatMap((s) => day[s.symbol]?.data ?? []), rising = moved.filter((q) => q.pct > 0).length, falling = moved.filter((q) => q.pct < 0).length
  const nextLesson = lessons.find((lesson) => !completed.includes(lesson.id))
  const progress = Math.round((completed.length / lessons.length) * 100)

  return <div className="page home">
    <header className="page-head">
      <div>
        <h1>{greeting()}{displayName ? `, ${displayName}` : ''}</h1>
        <p className="page-sub">{today}<span className="sep" />
          {summary && <span className={`sample-note ${summary.live ? 'live' : ''}`} title={summary.detail}>{summary.live ? <Radio size={13} /> : <Info size={13} />} {summary.text}</span>}</p>
      </div>
    </header>

    <MarketPulse symbols={daySymbols} day={day} onSelect={select} />

    <GuideCard guide={guide} onAddTicker={onOpenAdd} />

    <div className="index-strip" role="group" aria-label="Market indices: choose one to chart">
      {indices.map((index) => {
        const q = day[index.symbol]?.data
        const selected = index.symbol === instrument.symbol
        return <button key={index.symbol} aria-pressed={selected} className={`index-cell ${selected ? 'selected' : ''}`} onClick={() => select(index.symbol)}>
          <span className="index-name">{index.name}{q?.proxy && <small> via {q.proxy}</small>}</span>
          <span className="index-value">{q ? <Rolling value={q.last} from={q.first} format={(v) => fmtPrice(displayInstrument(index, q), v)} /> : '—'}</span>
          {q ? <span className={`delta ${q.up ? 'up' : 'down'}`}>{fmtPct(q.pct)}</span> : <span className="delta muted">{day[index.symbol]?.status === 'error' ? 'Unavailable' : 'Loading…'}</span>}
        </button>
      })}
    </div>

    <AccountGlance />

    <div className="grid-main">
      <section className="card chart-card">
        <div className="chart-head">
          <div>
            <h2 className="chart-title">{data?.name && !listed?.name && instrument.name === instrument.symbol ? data.name : instrument.name} <span>{instrument.symbol}</span></h2>
            {data ? <div className="chart-price">
              <strong><Rolling key={`${instrument.symbol}-${range}`} value={data.last} from={data.first} format={(v) => fmtPrice(shown, v)} /></strong>
              <span className={`delta ${data.up ? 'up' : 'down'}`}>{fmtChange(shown, data.change)} ({fmtPct(data.pct)})</span>
              <span className="muted">{range === '1D' ? 'today' : rangeLabel[range]} · {data.proxy ? `via ${data.proxy} · ` : ''}{sourceName[data.source]}</span>
              <FreshBadge entry={day[instrument.symbol]} />
            </div> : <div className="chart-price"><span className="muted">{chart?.status === 'error' ? chart.error : 'Loading prices…'}</span></div>}
          </div>
          <div className="chart-actions">
            {instrument.kind === 'stock' && (watched.has(instrument.symbol)
              ? <span className="chip"><Check size={13} /> On watchlist</span>
              : <button className="btn btn-sm" onClick={() => onAdd(instrument.symbol)}><Plus size={14} /> Watch</button>)}
            {instrument.kind === 'stock' && <a className="btn btn-sm" href={`#/trade/${instrument.symbol}`} title={`Paper trade ${instrument.symbol}`}><CandlestickChart size={14} /> Trade</a>}
            {instrument.kind === 'stock' && <a className="btn btn-sm" href={`#/research/${instrument.symbol}`} title={`Fundamentals and research checklist for ${instrument.symbol}`}>Research</a>}
            <div className="segmented" role="group" aria-label="Time range">
              {ranges.map((r) => <button key={r} aria-pressed={r === range} className={r === range ? 'on' : ''} onClick={() => setRange(r)}>{r}</button>)}
            </div>
          </div>
        </div>
        <GuideTip guide={guide} step="chart" onDone={guide.markChart} />
        {data && layout && (layout.sma20 || layout.sma50 || layout.rsi) && <p className="chart-layout-note muted small">Showing your default chart layout. <a href={`#/trade/${instrument.symbol}`}>Change it on the paper trading chart</a>.</p>}
        {layout?.rsi && ind.rsi !== null && <p className="muted small">RSI(14, {ind.unit}) <b>{ind.rsi.toFixed(0)}</b></p>}
        {data ? <PriceChart points={data.points} format={(v) => fmtPrice(shown, v)} label={instrument.name} drawKey={`${instrument.symbol}-${range}`} live={freshness(day[instrument.symbol]).state === 'live'} overlays={ind.overlays} height={layout ? heights[layout.size] : undefined} />
          : <div className={`chart-empty ${chart?.status === 'error' ? '' : 'loading'}`}>{chart?.status === 'error' ? `No price data for ${instrument.symbol}.` : ''}</div>}
        <News symbol={data?.proxy ?? instrument.symbol} count={4} title="In the news" />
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
              const inst = instrumentFor(item.symbol, item.name)
              const entry = day[item.symbol]
              const q = entry?.data
              return <li key={item.symbol}>
                <button className={`quote-row ${item.symbol === instrument.symbol ? 'selected' : ''}`} onClick={() => select(item.symbol)} title={`Show ${item.symbol} chart`}>
                  <span className="quote-id"><b>{item.symbol}</b><small>{item.name || q?.name || '—'}</small></span>
                  {q ? <><Sparkline points={q.points} width={56} height={22} /><span className="quote-num"><span><Rolling value={q.last} from={q.first} format={(v) => fmtPrice(inst, v)} /></span><span className={`delta ${q.up ? 'up' : 'down'}`}>{fmtPct(q.pct)}</span></span></>
                    : <span className="quote-num muted">{entry?.status === 'error' ? 'No data' : '…'}</span>}
                </button>
              </li>
            })}
          </ul>}
        <a className="card-link" href="#/watchlist">{watchlist.length > 7 ? `See all ${watchlist.length}` : 'Manage watchlist'} <ArrowRight size={14} /></a>
      </section>
    </div>

    <div className="grid-half">
      <section className="card">
        <div className="card-head"><h2>Biggest moves today</h2><span className="muted small">Among {stocks.length} large caps</span></div>
        {moved.length > 0 && <div className="breadth"><span className="delta up">{rising} up</span><div aria-hidden="true"><i className="up" style={{ flexGrow: rising }} /><i className="down" style={{ flexGrow: falling }} /></div><span className="delta down">{falling} down</span></div>}
        <table className="table compact">
          <tbody>
            {movers.length === 0 && <tr><td className="muted">Loading prices…</td></tr>}
            {movers.map(({ s, q }) => <tr key={s.symbol}>
              <td><button className="link-cell" onClick={() => select(s.symbol)}><b>{s.symbol}</b> <span className="muted">{s.name}</span></button></td>
              <td className="move-cell" aria-hidden="true"><i className={q.up ? 'up' : 'down'} style={{ width: `${(Math.abs(q.pct) / biggest) * 100}%` }} /></td>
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

    <Milestones completed={completed} results={results} userId={userId} notify={notify} />
  </div>
}
