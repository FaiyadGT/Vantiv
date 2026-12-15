import { useCallback, useEffect, useState } from 'react'
import { BookOpen, CircleCheck, CircleDashed, Flag, Target, Trophy } from 'lucide-react'
import { api, usd } from '../lib/paper'
import { lessons } from '../content'

type Check = { label: string; done: boolean; detail: string }
type TradeNote = { id: number; symbol: string; side: 'buy' | 'sell'; qty: number; price: number; value: number; setup: string; thesis: string
  stop: number | null; target: number | null; risk: number | null; risk_pct: number | null; rr: number | null }
type Progress = { checks: Check[]; done: number; total: number; complete: boolean; trades: TradeNote[]; equity: number; cash_pct: number; weights: Record<string, number> }
type Spec = { id: string; title: string; level: string; summary: string; brief: string; starting_cash: number; lessons: string[]; best: number | null; completed: boolean }
type Active = Spec & { challenge_id: string; started_at: string; backup_id: number | null; progress: Progress }
type Overview = { challenges: Spec[]; active: Active | null; history: { id: number; challenge_id: string; title: string; done: number; total: number; ended_at: string }[] }
type Review = { title: string; brief: string; lessons: string[]; review: Progress }

const call = <T,>(path: string, init?: RequestInit) => api<T>(path, init, '/api/challenges')

/** Guided practice scenarios: start one, work toward its goals on the paper account, then review the choices made. */
export function Challenges({ version, onAccountChange, notify }: { version: string; onAccountChange: () => void; notify: (m: string) => void }) {
  const [data, setData] = useState<Overview | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try { setData(await call<Overview>('')); setError('') } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load, version])

  async function run(work: () => Promise<void>) {
    setBusy(true); setError('')
    try { await work() } catch (e) { setError((e as Error).message) } finally { setBusy(false); setConfirm(null) }
  }
  const start = (id: string) => run(async () => {
    setData(await call<Overview>('/start', { method: 'POST', body: JSON.stringify({ challenge_id: id }) }))
    setReview(null); onAccountChange(); notify('Challenge started. Your previous paper account was backed up in Settings.')
  })
  const finish = () => run(async () => { setReview(await call<Review>('/finish', { method: 'POST' })); await load() })
  const abandon = () => run(async () => { await call('/abandon', { method: 'POST' }); await load(); notify('Challenge ended. Your account stays as it is.') })
  const openPast = (id: number) => run(async () => setReview(await call<Review>(`/runs/${id}`)))

  if (!data) return error ? <section className="card"><p className="form-error" role="alert">{error}</p></section> : null
  const a = data.active

  return <section className="card challenges" aria-labelledby="challenges-title">
    <div className="card-head"><h2 id="challenges-title"><Target size={15} /> Practice challenges</h2>
      <span className="muted small">{a ? `${a.progress.done} of ${a.progress.total} goals met` : 'Guided scenarios with a goal and a review'}</span></div>
    {error && <p className="form-error" role="alert">{error}</p>}

    {review && <ChallengeReview review={review} onClose={() => setReview(null)} />}

    {a && !review && <div className="challenge-active">
      <h3>{a.title} <span className="tag">{a.level}</span></h3>
      <p>{a.brief}</p>
      <ul className="challenge-checks" aria-label="Goals">
        {a.progress.checks.map((c) => <li key={c.label} className={c.done ? 'done' : ''}>
          {c.done ? <CircleCheck size={15} aria-hidden="true" /> : <CircleDashed size={15} aria-hidden="true" />}
          <span><b>{c.label}</b><span className="sr-only">{c.done ? ' (met)' : ' (not met yet)'}</span> <span className="muted">{c.detail}</span></span></li>)}
      </ul>
      <div className="row-gap">
        <button className="btn btn-primary" onClick={() => void finish()} disabled={busy}><Flag size={14} /> {a.progress.complete ? 'Finish and review' : 'Finish now and review'}</button>
        <button className="btn" onClick={() => void abandon()} disabled={busy}>Leave challenge</button>
        <LessonLinks ids={a.lessons} />
      </div>
    </div>}

    {!a && !review && <ul className="challenge-list">
      {data.challenges.map((c) => <li key={c.id}>
        <div>
          <h3>{c.title} <span className="tag">{c.level}</span>{c.completed && <span className="tag tag-good"><Trophy size={11} /> Completed</span>}</h3>
          <p className="muted">{c.summary}</p>
        </div>
        {confirm === c.id
          ? <div className="challenge-confirm" role="group" aria-label={`Start ${c.title}`}>
            <p>Starting resets your paper account to {usd(c.starting_cash, 0)}. Your current account and journal are backed up first, and you can restore them from Settings.</p>
            <div className="row-gap"><button className="btn btn-primary btn-sm" onClick={() => void start(c.id)} disabled={busy}>{busy ? 'Starting…' : 'Start challenge'}</button>
              <button className="btn btn-sm" onClick={() => setConfirm(null)}>Cancel</button></div></div>
          : <button className="btn btn-sm" onClick={() => setConfirm(c.id)} disabled={busy}>Start</button>}
      </li>)}
    </ul>}

    {!a && !review && data.history.length > 0 && <p className="footnote">Past attempts: {data.history.slice(0, 5).map((h, i) => <span key={h.id}>{i > 0 && ' · '}
      <button className="link-btn" onClick={() => void openPast(h.id)}>{h.title} ({h.done}/{h.total})</button></span>)}</p>}
  </section>
}

function LessonLinks({ ids }: { ids: string[] }) {
  const found = ids.map((id) => lessons.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => Boolean(l))
  return <>{found.map((l) => <a key={l.id} className="card-link-inline" href={`#/learn/${l.id}`}><BookOpen size={13} /> {l.title}</a>)}</>
}

function ChallengeReview({ review, onClose }: { review: Review; onClose: () => void }) {
  const r = review.review
  return <div className="challenge-review" aria-live="polite">
    <h3>{r.complete ? <><Trophy size={16} /> Challenge complete: </> : 'Review: '}{review.title}</h3>
    <p className="muted">{r.done} of {r.total} goals met. Account value {usd(r.equity, 0)}, {r.cash_pct}% in cash.</p>
    <ul className="challenge-checks">
      {r.checks.map((c) => <li key={c.label} className={c.done ? 'done' : ''}>
        {c.done ? <CircleCheck size={15} aria-hidden="true" /> : <CircleDashed size={15} aria-hidden="true" />}
        <span><b>{c.label}</b> <span className="muted">{c.done ? 'Met.' : 'Not met.'} {c.detail}</span></span></li>)}
    </ul>
    {r.trades.length > 0 && <>
      <h4>Your choices</h4>
      <div className="table-scroll"><table className="table compact">
        <thead><tr><th scope="col">Trade</th><th scope="col" className="num">Value</th><th scope="col" className="num">Stop</th><th scope="col" className="num">Risk</th><th scope="col" className="num">Target</th><th scope="col">Reason</th></tr></thead>
        <tbody>{r.trades.map((t) => <tr key={t.id}>
          <td><b>{t.side === 'buy' ? 'Buy' : 'Sell'} {t.qty} {t.symbol}</b> <span className="muted">at {usd(t.price)}</span></td>
          <td className="num">{usd(t.value, 0)}</td>
          <td className="num">{t.stop ? usd(t.stop) : '—'}</td>
          <td className="num">{t.risk !== null ? `${usd(t.risk, 0)} (${t.risk_pct}%)` : '—'}</td>
          <td className="num">{t.target ? `${usd(t.target)}${t.rr !== null ? ` · ${t.rr.toFixed(1)}R` : ''}` : '—'}</td>
          <td>{t.setup && <span className="tag">{t.setup}</span>} {t.thesis || <span className="muted">none written</span>}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
    {Object.keys(r.weights).length > 0 && <p className="muted small">Holdings at the end: {Object.entries(r.weights).map(([s, w]) => `${s} ${w}%`).join(', ')}.</p>}
    <div className="row-gap"><button className="btn" onClick={onClose}>Close review</button><LessonLinks ids={review.lessons} />
      <a className="card-link-inline" href="#/settings/your-data">Restore your previous account</a></div>
  </div>
}
