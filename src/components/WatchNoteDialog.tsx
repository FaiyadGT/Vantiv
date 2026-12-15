import { useState } from 'react'
import { X } from 'lucide-react'
import { useFocusTrap } from '../lib/hooks'
import type { WatchNote } from '../lib/notes'

/** Edit why a symbol is on the watchlist, and the tags that group it. */
export function WatchNoteDialog({ symbol, name, value, known, onSave, onClose }: {
  symbol: string; name: string; value?: WatchNote; known: string[]
  onSave: (note: string, tags: string[]) => Promise<void>; onClose: () => void
}) {
  const [note, setNote] = useState(value?.note ?? '')
  const [tags, setTags] = useState<string[]>(value?.tags ?? [])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const trap = useFocusTrap<HTMLFormElement>()

  const addTag = (raw: string) => {
    const tag = raw.replace(/\s+/g, ' ').trim().slice(0, 24)
    if (!tag) return
    if (tags.length >= 8) { setError('Up to 8 tags per symbol.'); return }
    if (!tags.some((t) => t.toLowerCase() === tag.toLowerCase())) setTags([...tags, tag])
    setDraft('')
  }
  const suggestions = known.filter((t) => !tags.some((x) => x.toLowerCase() === t.toLowerCase()) && (!draft || t.toLowerCase().includes(draft.toLowerCase()))).slice(0, 8)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const final = draft.trim() ? [...tags, draft.trim()] : tags
    setBusy(true); setError('')
    try { await onSave(note.trim(), final); onClose() } catch (err) { setError((err as Error).message); setBusy(false) }
  }

  return <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <form className="dialog note-dialog" ref={trap} onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="note-title" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="dialog-head"><h2 id="note-title">{symbol} <span className="muted">{name}</span></h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button></div>
      <label className="field">Why it’s on your list
        <textarea className="input" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} autoFocus
          placeholder="e.g. Waiting for a pullback to the 50-day average before buying. Earnings in late January." />
        <span className="form-hint">{1000 - note.length} characters left</span></label>
      <div className="field">
        <label htmlFor="tag-input">Tags <span className="muted">(strategy, theme or sector)</span></label>
        {tags.length > 0 && <ul className="tag-edit" aria-label="Tags on this symbol">{tags.map((t) => <li key={t}>
          <span className="wtag">{t}<button type="button" aria-label={`Remove tag ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))}><X size={12} /></button></span></li>)}</ul>}
        <input id="tag-input" className="input" value={draft} maxLength={24} placeholder="Type a tag and press Enter"
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(draft) } }} />
        {suggestions.length > 0 && <div className="tag-suggest" aria-label="Your tags">{suggestions.map((t) => <button type="button" key={t} className="wtag wtag-btn" onClick={() => addTag(t)}>+ {t}</button>)}</div>}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="row-gap dialog-actions"><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </form>
  </div>
}
