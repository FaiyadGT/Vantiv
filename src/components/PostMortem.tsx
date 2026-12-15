import { useState } from 'react'
import { BookOpen, CircleAlert, CircleCheck, Sparkles } from 'lucide-react'
import { writeReview, type Recommendation, type TradeReview } from '../lib/coach'
import { signedUsd } from '../lib/paper'
import { lessons } from '../content'

const held = (seconds: number | null) => {
  if (seconds === null) return ''
  const m = Math.round(seconds / 60)
  return m < 60 ? `${m} min` : m < 60 * 48 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`
}

/** The coach's review of one closed trade: flagged habits, what went well, and an optional written review. */
export function PostMortem({ trade, aiAvailable, aiProvider, onReviewed, compact = false }: {
  trade: TradeReview; aiAvailable: boolean; aiProvider?: string; onReviewed?: (text: string) => void; compact?: boolean
}) {
  const [text, setText] = useState(trade.ai_review?.text ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function generate() {
    setBusy(true); setError('')
    try { const r = await writeReview(trade.order_id); setText(r.text); onReviewed?.(r.text) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  const lessonIds = [...new Set(trade.flags.flatMap((f) => FLAG_LESSON[f.code] ?? []))].slice(0, 2)

  return <div className={`postmortem ${compact ? 'compact' : ''}`}>
    <div className="pm-head">
      <span><b>{trade.symbol}</b> {trade.qty} sh · <span className={`delta ${trade.pnl > 0 ? 'up' : trade.pnl < 0 ? 'down' : ''}`}>{signedUsd(trade.pnl)}</span>
        <span className="muted"> · {trade.pnl_pct_account > 0 ? '+' : ''}{trade.pnl_pct_account.toFixed(2)}% of account{trade.r_multiple !== null ? ` · ${trade.r_multiple > 0 ? '+' : ''}${trade.r_multiple.toFixed(1)}R` : ''}{trade.held_seconds !== null ? ` · held ${held(trade.held_seconds)}` : ''}</span></span>
    </div>
    {trade.flags.length === 0 && trade.positives.length === 0 && <p className="muted small">Nothing flagged. Add a plan (setup, stop, target) to your next trade for a fuller review.</p>}
    {trade.flags.length > 0 && <ul className="pm-list">{trade.flags.map((f) => <li key={f.code} className={`flag ${f.severity}`}><CircleAlert size={14} /><span><b>{f.label}.</b> {f.detail}</span></li>)}</ul>}
    {trade.positives.length > 0 && <ul className="pm-list">{trade.positives.map((p) => <li key={p} className="good"><CircleCheck size={14} /><span>{p}</span></li>)}</ul>}
    {lessonIds.length > 0 && <div className="pm-lessons">{lessonIds.map((id) => <a key={id} href={`#/learn/${id}`}><BookOpen size={13} /> {lessons.find((l) => l.id === id)?.title ?? id}</a>)}</div>}
    {text ? <div className="pm-ai"><span className="pm-ai-label"><Sparkles size={13} /> Coach’s review</span>{text.split(/\n{2,}/).map((para) => <p key={para}>{para}</p>)}</div>
      : aiAvailable && <div className="row-gap"><button type="button" className="btn btn-sm" onClick={() => void generate()} disabled={busy}><Sparkles size={13} /> {busy ? 'Writing review…' : 'Get a written review'}</button>
        <span className="muted small">Sends this trade and your notes to {aiProvider || 'an AI service'} to write it.</span>
        {error && <span className="form-error">{error}</span>}</div>}
  </div>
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
