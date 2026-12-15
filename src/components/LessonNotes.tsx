import { useEffect, useMemo, useState } from 'react'
import { Bookmark, BookmarkCheck, Highlighter, Pencil, Search, Trash2, X } from 'lucide-react'
import { lessons } from '../content'
import type { LessonNote, useLessonNotes } from '../lib/notes'
import { useFocusTrap } from '../lib/hooks'

type Notes = ReturnType<typeof useLessonNotes>
const titleOf = (id: string) => lessons.find((l) => l.id === id)?.title ?? id

export function BookmarkButton({ lessonId, notes }: { lessonId: string; notes: Notes }) {
  const mark = notes.notes?.find((n) => n.lesson_id === lessonId && n.kind === 'bookmark')
  const [busy, setBusy] = useState(false)
  async function toggle() {
    setBusy(true)
    try { if (mark) await notes.remove(mark.id); else await notes.add(lessonId, 'bookmark') } finally { setBusy(false) }
  }
  return <button className={`btn btn-sm bookmark-btn ${mark ? 'on' : ''}`} aria-pressed={Boolean(mark)} disabled={busy || notes.notes === null} onClick={() => void toggle()}>
    {mark ? <BookmarkCheck size={14} /> : <Bookmark size={14} />} {mark ? 'Bookmarked' : 'Bookmark'}
  </button>
}

/** Select text inside `container` to save it as a note. A small button appears by the selection. */
export function PassageSaver({ lessonId, container, notes, notify }: { lessonId: string; container: React.RefObject<HTMLElement>; notes: Notes; notify: (m: string) => void }) {
  const [sel, setSel] = useState<{ text: string; top: number; left: number } | null>(null)
  const [form, setForm] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const formRef = useFocusTrap<HTMLFormElement>(form !== null)

  useEffect(() => {
    const check = () => {
      if (form !== null) return
      const s = window.getSelection()
      const text = s?.toString().replace(/\s+/g, ' ').trim() ?? ''
      if (!s || s.rangeCount === 0 || text.length < 12 || !container.current?.contains(s.getRangeAt(0).commonAncestorContainer)) { setSel(null); return }
      const r = s.getRangeAt(0).getBoundingClientRect()
      setSel({ text: text.slice(0, 1500), top: Math.max(8, r.top - 44), left: Math.min(Math.max(8, r.left + r.width / 2 - 80), window.innerWidth - 176) })
    }
    const onUp = () => window.setTimeout(check, 10)
    document.addEventListener('mouseup', onUp); document.addEventListener('keyup', onUp); document.addEventListener('touchend', onUp)
    const hide = () => setSel(null)
    window.addEventListener('scroll', hide, true)
    return () => { document.removeEventListener('mouseup', onUp); document.removeEventListener('keyup', onUp); document.removeEventListener('touchend', onUp); window.removeEventListener('scroll', hide, true) }
  }, [container, form])

  useEffect(() => { if (form !== null) formRef.current?.querySelector('textarea')?.focus() }, [form])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    setBusy(true); setError('')
    try { await notes.add(lessonId, 'snippet', form, note.trim()); setForm(null); setNote(''); setSel(null); window.getSelection()?.removeAllRanges(); notify('Saved to your lesson notes.') }
    catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return <>
    {sel && form === null && <button className="passage-btn" style={{ top: sel.top, left: sel.left }} onMouseDown={(e) => e.preventDefault()} onClick={() => setForm(sel.text)}>
      <Highlighter size={14} /> Save this passage</button>}
    {form !== null && <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setForm(null) }}>
      <form className="dialog" ref={formRef} onSubmit={save} role="dialog" aria-modal="true" aria-labelledby="passage-title" onKeyDown={(e) => { if (e.key === 'Escape') setForm(null) }}>
        <div className="dialog-head"><h2 id="passage-title">Save a passage</h2><button type="button" className="icon-btn" aria-label="Close" onClick={() => setForm(null)}><X size={16} /></button></div>
        <blockquote className="passage-quote">{form}</blockquote>
        <label className="field">Your note <span className="muted">(optional)</span>
          <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Why this matters to you, or when to remember it" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row-gap"><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save note'}</button><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button></div>
      </form>
    </div>}
  </>
}

/** Bookmarks and saved passages, with search; shown on Learn, in a lesson, and beside the order ticket. */
export function SavedNotes({ notes, lessonId, title = 'Your lesson notes', compact = false, empty }: { notes: Notes; lessonId?: string; title?: string; compact?: boolean; empty?: React.ReactNode }) {
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const list = useMemo(() => {
    const query = q.trim().toLowerCase()
    return (notes.notes ?? []).filter((n) => (!lessonId || n.lesson_id === lessonId) && (!lessonId || n.kind === 'snippet'))
      .filter((n) => !query || `${n.quote} ${n.note} ${titleOf(n.lesson_id)}`.toLowerCase().includes(query))
  }, [notes.notes, q, lessonId])
  if (notes.notes === null) return null
  const all = (notes.notes ?? []).filter((n) => !lessonId || (n.lesson_id === lessonId && n.kind === 'snippet'))
  if (!all.length && !empty) return null
  const bookmarks = list.filter((n) => n.kind === 'bookmark')
  const snippets = list.filter((n) => n.kind === 'snippet')

  const item = (n: LessonNote) => <li key={n.id} className="saved-note">
    {n.kind === 'snippet' && <blockquote>{n.quote}</blockquote>}
    {editing === n.id
      ? <form className="saved-edit" onSubmit={(e) => { e.preventDefault(); void notes.edit(n.id, draft).then(() => setEditing(null)) }}>
        <textarea className="input" rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} aria-label="Your note" autoFocus />
        <div className="row-gap"><button className="btn btn-sm btn-primary">Save</button><button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button></div>
      </form>
      : n.note && <p className="saved-note-text">{n.note}</p>}
    <div className="saved-meta">
      {!lessonId && <a href={`#/learn/${n.lesson_id}`}>{titleOf(n.lesson_id)}</a>}
      <span className="muted small">{new Date(n.created_at.endsWith('Z') || n.created_at.includes('+') ? n.created_at : `${n.created_at}Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
      {n.kind === 'snippet' && editing !== n.id && <button className="icon-btn" aria-label={`Edit note on “${n.quote.slice(0, 40)}”`} onClick={() => { setEditing(n.id); setDraft(n.note) }}><Pencil size={13} /></button>}
      <button className="icon-btn" aria-label={n.kind === 'bookmark' ? `Remove bookmark: ${titleOf(n.lesson_id)}` : `Delete note on “${n.quote.slice(0, 40)}”`} onClick={() => void notes.remove(n.id)}><Trash2 size={13} /></button>
    </div>
  </li>

  return <section className={`card saved-notes ${compact ? 'compact' : ''}`} aria-labelledby={`notes-${lessonId ?? 'all'}`}>
    <div className="card-head"><h2 id={`notes-${lessonId ?? 'all'}`}><Highlighter size={15} /> {title}</h2>
      {!lessonId && all.length > 3 && <label className="input-icon saved-search"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search lesson notes" /></label>}</div>
    {!all.length ? <div className="muted small">{empty}</div> : <>
      {bookmarks.length > 0 && <ul className="bookmark-list" aria-label="Bookmarked lessons">{bookmarks.map((n) => <li key={n.id}><Bookmark size={13} aria-hidden="true" /><a href={`#/learn/${n.lesson_id}`}>{titleOf(n.lesson_id)}</a>
        <button className="icon-btn" aria-label={`Remove bookmark: ${titleOf(n.lesson_id)}`} onClick={() => void notes.remove(n.id)}><X size={13} /></button></li>)}</ul>}
      {snippets.length > 0 ? <ul className="saved-list" aria-label="Saved passages">{snippets.map(item)}</ul> : q && <p className="muted small">No notes match “{q}”.</p>}
    </>}
  </section>
}
