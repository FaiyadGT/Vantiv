import { useCallback, useEffect, useState } from 'react'
import { ClipboardList, ExternalLink, Info, Plus, Search } from 'lucide-react'
import { Term } from '../components/Term'
import { checklist, listResearch, loadFundamentals, loadResearch, saveResearch, verdicts, type Fundamentals, type ResearchNote } from '../lib/research'
import { navigate, SYMBOL_PATTERN, type WatchItem } from '../lib/hooks'
import { usd } from '../lib/paper'

const big = (v: number | null) => {
  if (v === null) return '—'
  const a = Math.abs(v)
  return `${v < 0 ? '−' : ''}$${a >= 1e12 ? `${(a / 1e12).toFixed(2)}T` : a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(0)}M` : a.toLocaleString('en-US')}`
}
const pct = (v: number | null, digits = 1) => (v === null ? '—' : `${(v * 100).toFixed(digits)}%`)
const num = (v: number | null, digits = 1) => (v === null ? '—' : v.toFixed(digits))

type Row = { label: React.ReactNode; value: string; hint: string }

export function Research({ symbol: initial, watchlist, onWatch }: { symbol?: string; watchlist: WatchItem[]; onWatch: (s: string) => void }) {
  const symbol = initial && SYMBOL_PATTERN.test(initial.toUpperCase()) ? initial.toUpperCase() : undefined
  const [lookup, setLookup] = useState('')
  const [data, setData] = useState<Fundamentals | null>(null)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<ResearchNote[]>([])
  const refreshList = useCallback(() => listResearch().then((r) => setNotes(r.notes)).catch(() => null), [])
  useEffect(() => { void refreshList() }, [refreshList])
  useEffect(() => {
    if (!symbol) { setData(null); return }
    let live = true
    setData(null); setError('')
    loadFundamentals(symbol).then((d) => { if (live) setData(d) }).catch((e) => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [symbol])
  const picks = [...new Set([...notes.map((n) => n.symbol), ...watchlist.map((w) => w.symbol)])].slice(0, 12)
  const watched = symbol ? watchlist.some((w) => w.symbol === symbol) : false

  return <div className="page tool-page">
    <header className="page-head">
      <div><h1>Research</h1><p className="page-sub">Key numbers for a company or fund, explained, and a checklist to think it through before you trade it. General education, not advice.</p></div>
    </header>
    <section className="card">
      <form className="symbol-picker" onSubmit={(e) => { e.preventDefault(); const s = lookup.trim().toUpperCase(); if (SYMBOL_PATTERN.test(s)) { navigate('research', s); setLookup('') } }}>
        <label className="input-icon"><Search size={15} /><input value={lookup} onChange={(e) => setLookup(e.target.value.toUpperCase().replace(/\s/g, ''))} placeholder="Research a ticker, e.g. COST" aria-label="Ticker to research" maxLength={12} /></label>
        {picks.length > 0 && <div className="pick-list">{picks.map((s) => <button type="button" key={s} className={`chip-btn ${s === symbol ? 'on' : ''}`} onClick={() => navigate('research', s)}>{s}{notes.find((n) => n.symbol === s) && <span className="sr-only"> (has notes)</span>}</button>)}</div>}
      </form>
      {!symbol && <p className="muted">Pick a ticker to see its numbers. Your watchlist and companies you’ve researched appear above.</p>}
    </section>
    {symbol && error && <section className="card"><p className="form-error" role="alert">{error}</p></section>}
    {symbol && !error && !data && <section className="card"><p className="muted">Loading {symbol}…</p></section>}
    {data && <>
      <section className="card research-head">
        <div>
          <h2>{data.name} <span className="muted">{data.symbol}</span></h2>
          <p className="muted">{[data.type === 'etf' ? 'ETF' : data.sector, data.industry, data.exchange, data.country].filter(Boolean).join(' · ')}{data.employees ? ` · ${data.employees.toLocaleString('en-US')} employees` : ''}</p>
        </div>
        <div className="row-gap">
          {data.price !== null && <b className="research-price">{usd(data.price)}</b>}
          {!watched && <button className="btn btn-sm" onClick={() => onWatch(data.symbol)}><Plus size={14} /> Watch</button>}
          <a className="btn btn-sm" href={`#/trade/${data.symbol}`}>Paper trade</a>
          <a className="btn btn-sm" href={`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(data.symbol)}&type=10-K`} target="_blank" rel="noreferrer">SEC filings <ExternalLink size={12} /></a>
        </div>
        {data.summary && <Summary text={data.summary} />}
      </section>
      <Numbers d={data} />
      <Checklist key={data.symbol} symbol={data.symbol} onSaved={refreshList} />
    </>}
  </div>
}

function Summary({ text }: { text: string }) {
  const [more, setMore] = useState(false)
  const long = text.length > 420
  const shown = !long || more ? text : `${text.slice(0, text.lastIndexOf(' ', 400))}…`
  return <p className="research-summary">{shown} {long && <button type="button" className="link-btn inline-link" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Show less' : 'Read more'}</button>}</p>
}

function Numbers({ d }: { d: Fundamentals }) {
  const etf = d.type === 'etf' || d.type === 'mutualfund'
  const groups: { title: string; rows: Row[] }[] = etf ? [
    { title: 'The fund', rows: [
      { label: <Term id="expense-ratio">Expense ratio</Term>, value: pct(d.expense_ratio, 2), hint: 'What you pay each year. Broad index funds often charge under 0.10%.' },
      { label: 'Assets in the fund', value: big(d.total_assets), hint: 'Bigger funds usually trade with tighter spreads.' },
      { label: <Term id="dividend-yield">Yield</Term>, value: pct(d.dividend_yield, 2), hint: 'Income paid out over the past year, as a share of the price.' },
      { label: <Term id="beta">Beta</Term>, value: num(d.beta, 2), hint: 'Above 1 has swung more than the market.' },
      { label: '52-week range', value: d.week52_low !== null && d.week52_high !== null ? `${usd(d.week52_low)} – ${usd(d.week52_high)}` : '—', hint: 'Lowest and highest prices over the past year.' },
    ] },
  ] : [
    { title: 'Valuation', rows: [
      { label: <Term id="market-cap">Market cap</Term>, value: big(d.market_cap), hint: 'What the market values the whole company at.' },
      { label: <Term id="pe">P/E (trailing)</Term>, value: num(d.pe), hint: 'Price ÷ the past year’s earnings per share. Compare with similar companies.' },
      { label: 'Forward P/E', value: num(d.forward_pe), hint: 'Using analysts’ forecast earnings, which can be wrong.' },
      { label: <Term id="peg">PEG</Term>, value: num(d.peg, 2), hint: 'P/E ÷ expected growth. Around 1 is often read as fairly priced growth.' },
      { label: <Term id="price-to-sales">Price-to-sales</Term>, value: num(d.price_to_sales), hint: 'Useful when there are no profits yet.' },
      { label: <Term id="price-to-book">Price-to-book</Term>, value: num(d.price_to_book), hint: 'Most useful for banks and asset-heavy businesses.' },
    ] },
    { title: 'Growth and profit', rows: [
      { label: <Term id="revenue">Revenue</Term>, value: big(d.revenue), hint: 'Sales over the past twelve months.' },
      { label: 'Revenue growth', value: pct(d.revenue_growth), hint: 'Latest quarter compared with the same quarter a year ago.' },
      { label: 'Earnings growth', value: pct(d.earnings_growth), hint: 'Can swing a lot from one-off items.' },
      { label: <Term id="margin-profit">Gross margin</Term>, value: pct(d.gross_margin), hint: 'Left after the direct cost of what it sells.' },
      { label: 'Operating margin', value: pct(d.operating_margin), hint: 'Left after running costs too.' },
      { label: 'Profit margin', value: pct(d.profit_margin), hint: 'Net profit as a share of revenue.' },
      { label: <Term id="roe">Return on equity</Term>, value: pct(d.roe), hint: 'Profit on the owners’ money. High debt can inflate it.' },
    ] },
    { title: 'Balance sheet and cash', rows: [
      { label: 'Cash', value: big(d.total_cash), hint: 'Cash and short-term investments.' },
      { label: 'Debt', value: big(d.total_debt), hint: 'Total borrowings.' },
      { label: <Term id="debt-to-equity">Debt-to-equity</Term>, value: d.debt_to_equity !== null ? `${(d.debt_to_equity / 100).toFixed(2)}×` : '—', hint: 'Above 2× is a lot of borrowing for most industries.' },
      { label: 'Current ratio', value: num(d.current_ratio, 2), hint: 'Short-term assets ÷ bills due within a year. Under 1 can be a squeeze.' },
      { label: <Term id="free-cash-flow">Free cash flow</Term>, value: big(d.free_cash_flow), hint: 'Cash left after investment. Negative isn’t always bad for young companies.' },
    ] },
    { title: 'Income and risk', rows: [
      { label: <Term id="dividend-yield">Dividend yield</Term>, value: pct(d.dividend_yield, 2), hint: 'A very high yield can signal the market expects a cut.' },
      { label: 'Payout ratio', value: pct(d.payout_ratio, 0), hint: 'Share of profit paid as dividends. Over 100% can’t last.' },
      { label: <Term id="beta">Beta</Term>, value: num(d.beta, 2), hint: 'Above 1 has swung more than the market.' },
      { label: '52-week range', value: d.week52_low !== null && d.week52_high !== null ? `${usd(d.week52_low)} – ${usd(d.week52_high)}` : '—', hint: 'Lowest and highest prices over the past year.' },
      { label: <Term id="eps">EPS</Term>, value: d.eps !== null ? usd(d.eps) : '—', hint: 'Earnings per share over the past year.' },
    ] },
  ]
  return <section className="card research-numbers" aria-labelledby="numbers-title">
    <div className="card-head"><h2 id="numbers-title">Key numbers</h2><span className="muted small">From {d.source}, fetched {new Date(d.fetched_at * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>
    <div className="research-groups">{groups.map((g) => <div key={g.title}><h3>{g.title}</h3><dl>{g.rows.map((r, i) => <div key={i}><dt>{r.label}</dt><dd><b>{r.value}</b><span className="muted small">{r.hint}</span></dd></div>)}</dl></div>)}</div>
    <p className="muted small research-note"><Info size={13} /> Third-party data can lag or contain errors, and no single number says whether a stock is a good buy. Check the company’s own filings before relying on any figure.</p>
  </section>
}

function Checklist({ symbol, onSaved }: { symbol: string; onSaved: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [verdict, setVerdict] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [status, setStatus] = useState('')
  const [dirty, setDirty] = useState(false)
  useEffect(() => { loadResearch(symbol).then((n) => { setAnswers(n.answers); setVerdict(n.verdict); setLoaded(true) }).catch(() => setLoaded(true)) }, [symbol])
  async function save() {
    setStatus('Saving…')
    try { await saveResearch(symbol, answers, verdict); setStatus('Saved.'); setDirty(false); onSaved() } catch (e) { setStatus((e as Error).message) }
  }
  const done = checklist.filter((c) => answers[c.id]?.trim()).length
  return <section className="card research-checklist" aria-labelledby="checklist-title">
    <div className="card-head"><h2 id="checklist-title"><ClipboardList size={16} /> Research checklist</h2><span className="muted small">{done} of {checklist.length} answered</span></div>
    <p className="muted">Writing your answers down makes gaps obvious. Keep them short; “I don’t know yet” is a useful answer too. Only you can see these notes.</p>
    {!loaded ? <p className="muted">Loading your notes…</p> : <form onSubmit={(e) => { e.preventDefault(); void save() }}>
      <ol className="checklist">{checklist.map((c) => <li key={c.id}>
        <label className="field" htmlFor={`rq-${c.id}`}>{c.q}</label>
        <p className="muted small" id={`rh-${c.id}`}>{c.hint}</p>
        <textarea id={`rq-${c.id}`} className="input" rows={2} maxLength={2000} value={answers[c.id] ?? ''} aria-describedby={`rh-${c.id}`}
          onChange={(e) => { setAnswers({ ...answers, [c.id]: e.target.value }); setDirty(true); setStatus('') }} />
      </li>)}</ol>
      <fieldset className="field radio-row"><legend>Where you landed</legend>
        {verdicts.map((v) => <label key={v.id}><input type="radio" name="verdict" checked={verdict === v.id} onChange={() => { setVerdict(v.id); setDirty(true); setStatus('') }} /> {v.label}</label>)}
        {verdict && <button type="button" className="btn btn-sm" onClick={() => { setVerdict(''); setDirty(true) }}>Clear</button>}
      </fieldset>
      <div className="row-gap"><button className="btn btn-primary" disabled={!dirty}>Save notes</button><span className="muted small" role="status">{status || (dirty ? 'Unsaved changes' : '')}</span></div>
    </form>}
  </section>
}
