import { useEffect, useRef, useState } from 'react'
import { BookOpen, Hourglass } from 'lucide-react'
import type { Nudge } from '../lib/coach'
import { lessons } from '../content'
import { useFocusTrap } from '../lib/hooks'

/**
 * Shown before an order when the coach spots an emotional pattern. The user can always back out;
 * going ahead unlocks after the cool-down, which is the whole point: a few seconds to think.
 */
export function CoolDown({ nudges, cooldown, summary, onProceed, onCancel }: {
  nudges: Nudge[]; cooldown: number; summary: string; onProceed: () => void; onCancel: () => void
}) {
  const [left, setLeft] = useState(cooldown)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const trap = useFocusTrap<HTMLDivElement>()
  useEffect(() => { cancelRef.current?.focus() }, [])
  useEffect(() => {
    if (left <= 0) return
    const id = setTimeout(() => setLeft((n) => n - 1), 1000)
    return () => clearTimeout(id)
  }, [left])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])
  const lesson = nudges.map((n) => n.lesson).find(Boolean)
  const lessonTitle = lessons.find((l) => l.id === lesson)?.title
  const serious = cooldown > 0

  return <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel() }}>
    <div className="dialog cooldown" ref={trap} role="alertdialog" aria-modal="true" aria-labelledby="cooldown-title" aria-describedby="cooldown-body">
      <div className="dialog-head"><h2 id="cooldown-title"><Hourglass size={17} /> {serious ? 'Take a breath first' : 'Before you place this'}</h2></div>
      <p className="muted small">{summary}</p>
      <ul id="cooldown-body" className="nudge-list">
        {nudges.map((n) => <li key={n.code} className={n.cooldown ? 'strong' : ''}><b>{n.title}</b><span>{n.message}</span></li>)}
      </ul>
      {serious && <div className="cooldown-bar" aria-hidden="true"><i style={{ width: `${((cooldown - left) / cooldown) * 100}%` }} /></div>}
      {lesson && lessonTitle && <a className="cooldown-lesson" href={`#/learn/${lesson}`} onClick={onCancel}><BookOpen size={14} /> Read: {lessonTitle}</a>}
      <div className="dialog-actions">
        <button ref={cancelRef} type="button" className="btn btn-primary" onClick={onCancel}>Don’t place it</button>
        <button type="button" className="btn" disabled={left > 0} onClick={onProceed}>{left > 0 ? `Place anyway (${left}s)` : 'Place anyway'}</button>
      </div>
    </div>
  </div>
}
