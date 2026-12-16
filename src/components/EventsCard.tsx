import { Term } from './Term'
import { CalendarClock, Info } from 'lucide-react'
import { daysUntil, fetchedLabel, relDays, shortDate, type MarketEvents } from '../lib/events'

/** Upcoming earnings and dividend dates for one symbol, with where they came from and when. */
export function EventsCard({ symbol, entry }: { symbol: string; entry?: { value: MarketEvents | null; error?: string; loading: boolean } }) {
  const ev = entry?.value
  return <section className="events" aria-labelledby={`events-${symbol}`}>
    <h3 id={`events-${symbol}`}><CalendarClock size={14} aria-hidden="true" /> Coming up for {symbol}</h3>
    {!entry || entry.loading ? <p className="muted small">Checking earnings and dividend dates…</p>
      : !ev ? <p className="muted small">{entry.error ?? `No earnings or dividend dates found for ${symbol}.`}</p>
      : <>
        <dl className="events-list">
          <div><dt><Term id="earnings">Next earnings</Term></dt><dd>{ev.earnings
            ? <>{shortDate(ev.earnings.date, true)}{ev.earnings.end && ev.earnings.end !== ev.earnings.date ? ` – ${shortDate(ev.earnings.end)}` : ''} <span className="muted">({relDays(daysUntil(ev.earnings.date))})</span>
              {ev.earnings.estimated && <span className="tag" title="The company hasn’t confirmed this date; it’s estimated from past reports.">estimated</span>}</>
            : <span className="muted">{ev.last_earnings ? `Not announced yet (last ${shortDate(ev.last_earnings, true)})` : 'None scheduled'}</span>}</dd></div>
          <div><dt><Term id="ex-dividend">Ex-dividend</Term></dt><dd>{ev.ex_dividend
            ? <>{shortDate(ev.ex_dividend, true)} <span className="muted">({ev.ex_dividend_upcoming ? relDays(daysUntil(ev.ex_dividend)) : 'past'})</span></>
            : <span className="muted">None scheduled</span>}</dd></div>
          <div><dt><Term id="dividend-yield">Dividend</Term></dt><dd>{ev.dividend_rate
            ? <>${ev.dividend_rate.toFixed(2)} a year{ev.dividend_yield ? <span className="muted"> · {(ev.dividend_yield * 100).toFixed(2)}% yield</span> : ''}</>
            : ev.last_dividend ? <>Last paid ${ev.last_dividend.amount.toFixed(2)} <span className="muted">(ex {shortDate(ev.last_dividend.date, true)})</span></> : <span className="muted">Doesn’t pay one</span>}</dd></div>
        </dl>
        <p className="events-source"><Info size={12} aria-hidden="true" /> From {ev.source}, fetched {fetchedLabel(ev.fetched_at)}. Dates can move; the company’s investor relations page has the final word.
          {ev.ex_dividend_upcoming && ' Buy before the ex-dividend date to receive the dividend; the share price usually drops by about the dividend on that day. Paper trades don’t receive dividends.'}</p>
      </>}
  </section>
}
