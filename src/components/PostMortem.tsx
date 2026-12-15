import { useState } from 'react'
import { BookOpen, CircleAlert, CircleCheck, CircleSlash, Sparkles } from 'lucide-react'
import { correctFlag, undoCorrection, type Flag, type Recommendation, type TradeReview } from '../lib/coach'
import { signedUsd } from '../lib/paper'
import { lessons } from '../content'

const held = (seconds: number | null) => {
  if (seconds === null) return ''
  const m = Math.round(seconds / 60)
  return m < 60 ? `${m} min` : m < 60 * 48 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`
}

/** The coach's review of one closed trade: flagged habits, what went well, and lessons that cover the mistakes. */
export function PostMortem({ trade, compact = false, reasons, onChanged }: {
  trade: TradeReview; compact?: boolean
  /** Ways a user can say a flag is wrong; with `onChanged`, each flag gets a "Not right?" control. */
  reasons?: Record<string, string>; onChanged?: () => void
}) {
  const lessonIds = [...new Set(trade.flags.flatMap((f) => FLAG_LESSON[f.code] ?? []))].slice(0, 2)

  return <div className={`postmortem ${compact ? 'compact' : ''}`}>
    <div className="pm-head">
      <span><b>{trade.symbol}</b> {trade.qty} sh · <span className={`delta ${trade.pnl > 0 ? 'up' : trade.pnl < 0 ? 'down' : ''}`}>{signedUsd(trade.pnl)}</span>
        <span className="muted"> · {trade.pnl_pct_account > 0 ? '+' : ''}{trade.pnl_pct_account.toFixed(2)}% of account{trade.r_multiple !== null ? ` · ${trade.r_multiple > 0 ? '+' : ''}${trade.r_multiple.toFixed(1)}R` : ''}{trade.held_seconds !== null ? ` · held ${held(trade.held_seconds)}` : ''}</span></span>
    </div>
    {trade.flags.length === 0 && trade.positives.length === 0 && <p className="muted small">Nothing flagged. Add a plan (setup, stop, target) to your next trade for a fuller review.</p>}
    {trade.flags.length > 0 && <ul className="pm-list">{trade.flags.map((f) => <FlagItem key={f.code} flag={f} orderId={trade.order_id} reasons={reasons} onChanged={onChanged} />)}</ul>}
    {trade.corrected && trade.corrected.length > 0 && <ul className="pm-list corrected" aria-label="Observations you marked as not right">
      {trade.corrected.map((f) => <FlagItem key={f.code} flag={f} orderId={trade.order_id} reasons={reasons} onChanged={onChanged} />)}</ul>}
    {trade.positives.length > 0 && <ul className="pm-list">{trade.positives.map((p) => <li key={p} className="good"><CircleCheck size={14} /><span>{p}</span></li>)}</ul>}
    {lessonIds.length > 0 && <div className="pm-lessons">{lessonIds.map((id) => <a key={id} href={`#/learn/${id}`}><BookOpen size={13} /> {lessons.find((l) => l.id === id)?.title ?? id}</a>)}</div>}
  </div>
}

/** One observation: what was flagged, why (the rule and the trade details it used), and a way to say it's wrong. */
function FlagItem({ flag: f, orderId, reasons, onChanged }: { flag: Flag; orderId: number; reasons?: Record<string, string>; onChanged?: () => void }) {
  const [form, setForm] = useState(false)
  const [reason, setReason] = useState('had-plan')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const editable = Boolean(onChanged && reasons)

  async function run(work: () => Promise<unknown>) {
    setBusy(true); setError('')
    try { await work(); setForm(false); setNote(''); onChanged?.() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  const c = f.correction
  return <li className={`flag ${f.severity}${c ? ' is-corrected' : ''}`}>
    {c ? <CircleSlash size={14} /> : <CircleAlert size={14} />}
    <div className="flag-body">
      <span><b>{f.label}.</b> {f.detail}</span>
      {c && <p className="flag-correction">You marked this as not right. {c.reason_label}{c.note ? `: “${c.note}”` : ''}. It no longer counts toward your habits or recommendations.
        {editable && <> <button className="link-btn" disabled={busy} onClick={() => void run(() => undoCorrection(orderId, f.code))}>Undo</button></>}</p>}
      {(f.evidence?.length || f.rule) && <details className="flag-why">
        <summary>Why this was flagged</summary>
        {f.rule && <p>{f.rule}</p>}
        {f.evidence && f.evidence.length > 0 && <dl className="evidence">{f.evidence.map((e) => <div key={e.label}><dt>{e.label}</dt><dd>{e.value}</dd></div>)}</dl>}
        {editable && !c && !form && <button className="btn btn-sm" onClick={() => setForm(true)}>This isn’t right</button>}
        {editable && !c && form && <form className="correction-form" onSubmit={(e) => { e.preventDefault(); void run(() => correctFlag(orderId, f.code, reason, note.trim())) }}>
          <label className="field">What’s wrong?
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              {Object.entries(reasons!).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
          <label className="field">Note <span className="muted">(optional)</span>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. My stop was a mental stop at $190" /></label>
          <div className="row-gap"><button className="btn btn-sm btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Mark as not right'}</button>
            <button className="btn btn-sm" type="button" onClick={() => setForm(false)}>Cancel</button></div>
        </form>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </details>}
    </div>
  </li>
}

const FLAG_LESSON: Record<string, string[]> = {
  oversized: ['position-sizing'], 'big-loss': ['position-sizing', 'stop-orders'], 'no-stop': ['stop-orders'], 'ignored-stop': ['stop-orders'],
  'held-loser': ['stop-orders'], 'revenge-trade': ['trading-plan'], overtraded: ['trading-plan'], 'no-plan': ['trading-plan'], 'exited-early': ['position-sizing'],
}

/** "Recommended for you": lessons picked from the user's own trading mistakes. */
export function Recommended({ items, completed, title = 'Recommended for you', limit = 3 }: { items: Recommendation[]; completed: string[]; title?: string; limit?: number }) {
  // Lessons not yet finished first; finished ones stay as refreshers.
  const ordered = [...items].sort((a, b) => Number(completed.includes(a.lesson_id)) - Number(completed.includes(b.lesson_id))).slice(0, limit)
  if (!ordered.length) return null
  return <section className="card recommended">
    <div className="card-head"><h2><Sparkles size={15} /> {title}</h2><span className="muted small">Based on your paper trades</span></div>
    <ul>{ordered.map((r) => { const l = lessons.find((x) => x.id === r.lesson_id); if (!l) return null; const done = completed.includes(l.id)
      return <li key={l.id}><a href={`#/learn/${l.id}`}><b>{l.title}</b>{done && <span className="tag">refresher</span>}<span className="muted small">{l.minutes} min</span></a><p>{r.reason}</p></li> })}</ul>
  </section>
}
