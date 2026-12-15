import { useState } from 'react'
import { CandlestickChart, Plus } from 'lucide-react'
import { PriceChart } from './Chart'
import { News } from './News'
import { contextFor } from '../lessonContext'
import { fmtPct, fmtPrice, rangeLabel, ranges, type Range } from '../lib/market'
import { displayInstrument, instrumentFor, sourceName, useQuotes } from '../lib/marketData'
import { IndicatorToggle, useIndicators } from './Indicators'

/** "On a real chart": puts a lesson's idea next to live prices and headlines for real tickers. */
export function LessonChart({ lessonId, watched, onWatch }: { lessonId: string; watched: string[]; onWatch: (symbol: string) => void }) {
  const context = contextFor(lessonId)
  const [symbol, setSymbol] = useState(context.symbols[0].symbol)
  const [range, setRange] = useState<Range>(context.range)
  const active = context.symbols.some((s) => s.symbol === symbol) ? symbol : context.symbols[0].symbol
  const quote = useQuotes([active], range)[active]
  const ind = useIndicators(quote?.data?.points, range, Boolean(context.indicators))
  const instrument = displayInstrument(instrumentFor(active, quote?.data?.name ?? undefined), quote?.data)

  return <section className="lesson-market" aria-label="On a real chart">
    <div className="lesson-market-head">
      <h3>On a real chart</h3>
      <p>{context.look}</p>
    </div>
    <div className="lesson-tickers" role="tablist" aria-label="Tickers for this lesson">
      {context.symbols.map((s) => <button key={s.symbol} role="tab" aria-selected={s.symbol === active} className={s.symbol === active ? 'on' : ''} onClick={() => setSymbol(s.symbol)}>
        <b>{s.symbol}</b><span>{s.why}</span>
      </button>)}
    </div>
    <div className="lesson-chart">
      <div className="lesson-chart-bar">
        {quote?.data ? <div className="chart-price">
          <strong>{fmtPrice(instrument, quote.data.last)}</strong>
          <span className={`delta ${quote.data.up ? 'up' : 'down'}`}>{fmtPct(quote.data.pct)} {rangeLabel[range].toLowerCase()}</span>
          <span className="muted small">{quote.data.source === 'sample' ? 'Sample data' : sourceName[quote.data.source]}{quote.data.proxy ? ` · via ${quote.data.proxy}` : ''}</span>
        </div> : <span className="muted small">{quote?.status === 'error' ? quote.error : 'Loading prices…'}</span>}
        <div className="segmented" role="group" aria-label="Time range">
          {ranges.map((r) => <button key={r} aria-pressed={r === range} className={r === range ? 'on' : ''} onClick={() => setRange(r)}>{r}</button>)}
        </div>
      </div>
      <IndicatorToggle {...ind} />
      {quote?.data ? <PriceChart points={quote.data.points} format={(v) => fmtPrice(instrument, v)} label={`${active} ${rangeLabel[range]}`} height={200} overlays={ind.overlays} />
        : <div className={`chart-empty ${quote?.status === 'error' ? '' : 'loading'}`} style={{ height: 200 }}>{quote?.status === 'error' ? `No price data for ${active}.` : ''}</div>}
      <div className="row-gap lesson-chart-actions">
        <a className="btn btn-sm btn-primary" href={`#/trade/${active}`}><CandlestickChart size={14} /> Practice with {active}</a>
        {!watched.includes(active) && <button className="btn btn-sm" onClick={() => onWatch(active)}><Plus size={14} /> Add to watchlist</button>}
        <a className="btn btn-sm btn-ghost" href={`#/overview/${active}`}>Open full chart</a>
      </div>
    </div>
    <News symbol={active} count={4} title="Recent headlines" />
  </section>
}
