import { useEffect, useState } from 'react'
import { CircleCheck, CircleX, Moon, Printer, Sun } from 'lucide-react'
import { Logo } from '../components/Logo'
import { loadShared, type SharedReport } from '../lib/reports'
import { mistakeLabel, setupLabel, signedUsd, usd } from '../lib/paper'

function day(iso: string | null) {
  if (!iso) return '—'
  const dateOnly = iso.length === 10
  const d = new Date(dateOnly ? `${iso}T12:00:00Z` : /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: dateOnly ? 'UTC' : undefined })
}
const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Math.round(n)}%`)

/** The public, read-only view of a shared practice report. Needs no account. */
export function ReportView({ token, theme, onToggleTheme }: { token?: string; theme: 'light' | 'dark'; onToggleTheme: () => void }) {
  const [report, setReport] = useState<SharedReport | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!token) { setError('This link is incomplete.'); return }
    loadShared(token).then(setReport).catch((e) => setError(/not found|expired/i.test((e as Error).message) ? 'This report doesn’t exist or has expired. Ask the person who shared it for a new link.' : (e as Error).message))
  }, [token])
  useEffect(() => { if (report) document.title = `${report.title} · Practice report · VANTIV` }, [report])

  return <div className="report-page">
    <header className="report-top">
      <a href="#/" className="brand-link" aria-label="VANTIV home"><Logo size={22} /> <b>VANTIV</b></a>
      <div className="row-gap">
        {report && <button className="btn btn-sm" onClick={() => window.print()}><Printer size={14} /> Print</button>}
        <button className="icon-btn" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
      </div>
    </header>
    <main className="report-body" id="main" tabIndex={-1}>
      {error ? <section className="card empty large"><h1>Report unavailable</h1><p>{error}</p></section>
        : !report ? <p className="muted">Loading report…</p>
        : <article>
          <p className="report-flag">Private practice report · paper trading with simulated money, not real trades or investment advice</p>
          <h1>{report.title}</h1>
          <p className="muted">{report.author ? `Shared by ${report.author} · ` : ''}Made {day(report.created_at)} · link expires {day(report.expires_at)}{!report.notes_included && ' · written notes left out'}</p>
          {report.kind === 'journal' ? <JournalReport r={report} /> : <ChallengeReport r={report} />}
        </article>}
    </main>
  </div>
}

function JournalReport({ r }: { r: SharedReport }) {
  const s = r.stats!
  return <>
    <p className="report-period">Trades from {day(r.period!.start)} to {day(r.period!.end)} (New York dates)</p>
    <section className="stat-row report-stats" aria-label="Summary">
      <div className="card stat"><span className="stat-label">Entries</span><b className="stat-value">{s.entries}</b></div>
      <div className="card stat"><span className="stat-label">Closed trades</span><b className="stat-value">{s.closed}</b><small className="muted">{s.wins} won · {s.losses} lost</small></div>
      <div className="card stat"><span className="stat-label">Win rate</span><b className="stat-value">{pct(s.win_rate)}</b></div>
      <div className="card stat"><span className="stat-label">Realized P&L</span><b className={`stat-value ${s.realized > 0 ? 'up' : s.realized < 0 ? 'down' : ''}`}>{signedUsd(s.realized)}</b></div>
      <div className="card stat"><span className="stat-label">Buys with a plan</span><b className="stat-value">{pct(s.planned_pct)}</b><small className="muted">with a stop: {pct(s.stop_pct)}</small></div>
      <div className="card stat"><span className="stat-label">Closed trades reviewed</span><b className="stat-value">{pct(s.reviewed_pct)}</b></div>
    </section>
    <section className="card flush">
      <div className="card-head pad"><h2>Trades</h2></div>
      {!r.trades?.length ? <p className="muted pad">No filled trades in this period.</p> : <ul className="report-trades">{r.trades.map((t, i) => <li key={i}>
        <div className="report-trade-head"><span className="muted">{day(t.date)}</span><span><span className={`side ${t.side}`}>{t.side}</span> {t.qty} <b>{t.symbol}</b> @ {usd(t.price ?? 0)}</span>
          {t.realized_pnl !== null && <span className={`delta ${t.realized_pnl > 0 ? 'up' : t.realized_pnl < 0 ? 'down' : ''}`}>{signedUsd(t.realized_pnl)}</span>}</div>
        <div className="journal-tags">{t.setup && <span className="tag">{setupLabel[t.setup] ?? t.setup}</span>}{t.stop && <span className="tag">stop {usd(t.stop)}</span>}{t.target && <span className="tag">target {usd(t.target)}</span>}
          {t.confidence && <span className="tag">confidence {t.confidence}/5</span>}{t.grade && <span className="tag">self-grade {t.grade}/5</span>}{t.mistakes.map((m) => <span key={m} className="tag tag-down">{mistakeLabel[m] ?? m}</span>)}</div>
        {t.thesis && <p><b>Plan:</b> {t.thesis}</p>}
        {t.review && <p><b>Review:</b> {t.review}</p>}
      </li>)}</ul>}
    </section>
    {r.coach && r.coach.length > 0 && <section className="card">
      <h2>Coach review of closed trades</h2>
      <ul className="report-coach">{r.coach.map((c, i) => <li key={i}><b>{c.symbol}</b> <span className={c.pnl > 0 ? 'up' : c.pnl < 0 ? 'down' : ''}>{signedUsd(c.pnl)}</span>
        {c.positives.length > 0 && <ul>{c.positives.map((p) => <li key={p} className="good">{p}</li>)}</ul>}
        {c.flags.length > 0 && <ul>{c.flags.map((f) => <li key={f.label}><b>{f.label}.</b> {f.detail}</li>)}</ul>}
        {c.corrected.length > 0 && <p className="muted small">Marked as not applying: {c.corrected.map((x) => `${x.label} (${x.reason})`).join('; ')}</p>}
      </li>)}</ul>
    </section>}
  </>
}

function ChallengeReport({ r }: { r: SharedReport }) {
  const c = r.challenge!, v = r.review!
  return <>
    <p className="report-period">{c.level} challenge · {day(c.started_at)} to {day(c.ended_at)}</p>
    <section className="card"><h2>The brief</h2><p>{c.brief}</p></section>
    <section className="card"><h2>Result: {v.done} of {v.total} checks {v.complete ? 'met' : 'met, not complete'}</h2>
      <ul className="report-checks">{v.checks.map((x) => <li key={x.label} className={x.done ? 'good' : 'bad'}>{x.done ? <CircleCheck size={15} aria-label="Met" /> : <CircleX size={15} aria-label="Not met" />} <b>{x.label}</b> <span className="muted">{x.detail}</span></li>)}</ul>
      <p className="muted small">Ending equity {usd(v.equity)} · {v.cash_pct}% in cash{Object.keys(v.weights).length ? ` · holdings: ${Object.entries(v.weights).map(([s, w]) => `${s} ${w}%`).join(', ')}` : ''}</p>
    </section>
    {v.trades.length > 0 && <section className="card flush"><div className="card-head pad"><h2>Trades</h2></div>
      <div className="table-scroll"><table className="table">
        <thead><tr><th>Trade</th><th className="num">Value</th><th className="num">Stop</th><th className="num">Target</th><th className="num">Risk</th><th className="num">Reward : risk</th></tr></thead>
        <tbody>{v.trades.map((t) => <tr key={t.id}><td><span className={`side ${t.side}`}>{t.side}</span> {t.qty} <b>{t.symbol}</b> @ {usd(t.price ?? 0)}{t.thesis && <div className="muted small">{t.thesis}</div>}</td>
          <td className="num">{usd(t.value)}</td><td className="num">{t.stop ? usd(t.stop) : '—'}</td><td className="num">{t.target ? usd(t.target) : '—'}</td>
          <td className="num">{t.risk !== null ? `${usd(t.risk)} (${t.risk_pct}%)` : '—'}</td><td className="num">{t.rr !== null ? `${t.rr}R` : '—'}</td></tr>)}</tbody>
      </table></div></section>}
  </>
}
