import { useEffect, useMemo, useState } from 'react'
import { Award, BookOpen, NotebookPen, ShieldCheck } from 'lucide-react'
import { milestones, type Group } from '../lib/milestones'
import { api, loadJournal, type Order } from '../lib/paper'
import type { QuizRecord } from '../lib/progress'

const groups: { id: Group; label: string; icon: typeof BookOpen }[] = [
  { id: 'learning', label: 'Learning', icon: BookOpen },
  { id: 'journaling', label: 'Journaling', icon: NotebookPen },
  { id: 'discipline', label: 'Habits', icon: ShieldCheck },
]

/** Milestones for learning and steady journaling. Announces ones earned since the last visit. */
export function Milestones({ completed, results, userId, notify }: { completed: string[]; results: Record<string, QuizRecord>; userId: number | null; notify: (m: string) => void }) {
  const [trades, setTrades] = useState<Order[] | null>(null)
  const [challengeDone, setChallengeDone] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    let live = true
    Promise.all([loadJournal(), api<{ challenges: { completed: boolean }[] }>('', undefined, '/api/challenges')])
      .then(([j, c]) => { if (live) { setTrades(j.trades); setChallengeDone(c.challenges.some((x) => x.completed)) } })
      .catch(() => { if (live) { setFailed(true); setTrades([]); setChallengeDone(false) } })
    return () => { live = false }
  }, [])

  const list = useMemo(() => milestones({ completed, results, trades, challengeDone }), [completed, results, trades, challengeDone])
  const ready = trades !== null && challengeDone !== null && !failed

  useEffect(() => {
    if (!ready || userId === null) return
    const key = `vantiv.milestones.${userId}`
    const earned = list.filter((m) => m.earned).map((m) => m.id)
    const raw = localStorage.getItem(key)
    let seen: string[] | null = null
    try { seen = raw ? (JSON.parse(raw) as string[]) : null } catch { seen = null }
    // The first time, everything already earned is recorded quietly rather than announced all at once.
    const fresh = seen ? list.filter((m) => m.earned && !seen!.includes(m.id)) : []
    if (fresh.length === 1) notify(`Milestone reached: ${fresh[0].title}. ${fresh[0].detail}`)
    else if (fresh.length > 1) notify(`${fresh.length} milestones reached: ${fresh.map((m) => m.title).join(', ')}.`)
    if (!seen || fresh.length) localStorage.setItem(key, JSON.stringify([...new Set([...(seen ?? []), ...earned])]))
  }, [ready, list, userId, notify])

  const earned = list.filter((m) => m.earned)
  return <section className="card milestones" aria-labelledby="milestones-title">
    <div className="card-head"><h2 id="milestones-title"><Award size={16} /> Milestones</h2><span className="muted small">{earned.length} of {list.length} reached</span></div>
    <p className="muted small">For learning and keeping a steady journal. Nothing here counts how much you trade or how much you make.</p>
    <div className="milestone-groups">{groups.map((g) => {
      const items = list.filter((m) => m.group === g.id)
      if (!items.length) return null
      // Show what's reached plus the next one or two to work toward, unless the whole list is open.
      const shown = showAll ? items : [...items.filter((m) => m.earned), ...items.filter((m) => !m.earned).slice(0, 2)]
      return <div key={g.id} className="milestone-group">
        <h3><g.icon size={14} /> {g.label}</h3>
        <ul>{shown.map((m) => <li key={m.id} className={m.earned ? 'earned' : ''}>
          <span className="ms-badge" aria-hidden="true">{m.earned ? <Award size={14} /> : <span>{Math.round((m.have / m.need) * 100)}%</span>}</span>
          <span className="ms-text"><b>{m.title}</b><span className="muted small">{m.detail}</span>
            {!m.earned && <span className="ms-progress"><span className="progress" aria-hidden="true"><i style={{ width: `${(m.have / m.need) * 100}%` }} /></span><span className="small muted">{m.have} of {m.need}</span></span>}</span>
          <span className="sr-only">{m.earned ? 'Reached.' : `Not yet, ${m.have} of ${m.need}.`}</span>
          {!m.earned && <a className="ms-link small" href={m.link}>Go<span className="sr-only"> to work on {m.title}</span></a>}
        </li>)}</ul>
      </div>
    })}</div>
    {trades === null && <p className="muted small">Loading your journal…</p>}
    {failed && <p className="muted small">Journal milestones couldn’t load right now.</p>}
    <button className="btn btn-sm" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}>{showAll ? 'Show fewer' : 'Show all milestones'}</button>
  </section>
}
