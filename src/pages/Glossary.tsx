import { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import { glossary, type GlossaryTerm } from '../glossary'
import { lessons } from '../content'

export function Glossary({ focus }: { focus?: string }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const query = q.trim().toLowerCase()
    return [...glossary].sort((a, b) => a.term.localeCompare(b.term))
      .filter((t) => !query || `${t.term} ${(t.aliases ?? []).join(' ')} ${t.def}`.toLowerCase().includes(query))
  }, [q])
  const groups = useMemo(() => {
    const map = new Map<string, GlossaryTerm[]>()
    for (const t of list) { const k = /[a-z]/i.test(t.term[0]) ? t.term[0].toUpperCase() : '#'; map.set(k, [...(map.get(k) ?? []), t]) }
    return [...map]
  }, [list])
  useEffect(() => {
    if (!focus) return
    const id = window.setTimeout(() => { const el = document.getElementById(`term-${focus}`); el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }) }, 80)
    return () => window.clearTimeout(id)
  }, [focus])

  return <div className="page tool-page">
    <header className="page-head">
      <div><h1>Glossary</h1><p className="page-sub">{glossary.length} terms in plain language, each linked to the lesson that explains it. Underlined words around the app open these definitions too.</p></div>
    </header>
    <section className="card glossary">
      <label className="input-icon glossary-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search terms" aria-label="Search the glossary" />
        {q && <button className="input-clear" aria-label="Clear search" onClick={() => setQ('')}><X size={14} /></button>}</label>
      {!q && <nav className="glossary-letters" aria-label="Jump to letter">{groups.map(([k]) => <a key={k} href={`#/glossary`} onClick={(e) => { e.preventDefault(); document.getElementById(`letter-${k}`)?.scrollIntoView({ block: 'start' }) }}>{k}</a>)}</nav>}
      <p className="sr-only" aria-live="polite">{q ? `${list.length} ${list.length === 1 ? 'term matches' : 'terms match'}` : ''}</p>
      {list.length === 0 && <p className="muted">No terms match “{q}”.</p>}
      {groups.map(([k, items]) => <section key={k} className="glossary-group" aria-labelledby={`letter-${k}`}>
        <h2 id={`letter-${k}`}>{k}</h2>
        <dl>{items.map((t) => { const lesson = lessons.find((l) => l.id === t.lesson); return <div key={t.id} id={`term-${t.id}`} tabIndex={-1} className={focus === t.id ? 'focused' : ''}>
          <dt>{t.term}{t.aliases?.length ? <span className="muted small"> · also {t.aliases.slice(0, 3).join(', ')}</span> : null}</dt>
          <dd>{t.def}{lesson && <> <a href={`#/learn/${lesson.id}`}>Lesson: {lesson.title}</a></>}</dd>
        </div> })}</dl>
      </section>)}
    </section>
  </div>
}
