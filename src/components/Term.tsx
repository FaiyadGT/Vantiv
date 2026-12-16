import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { termById } from '../glossary'
import { lessons } from '../content'

/**
 * A word with a short definition. Hover or focus shows it, and on touch screens a tap toggles it.
 * Escape closes it. The definition is also linked to the element for screen readers.
 */
export function Term({ id, children }: { id: string; children?: React.ReactNode }) {
  const term = termById(id)
  const [open, setOpen] = useState(false)
  const [below, setBelow] = useState(true)
  const tip = useId()
  const ref = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)
  const [shift, setShift] = useState(0)
  // Keep an open definition inside the window: nudge it sideways if it would spill off an edge.
  useLayoutEffect(() => {
    if (!open || !tipRef.current) { setShift(0); return }
    const r = tipRef.current.getBoundingClientRect()
    const over = r.right - (document.documentElement.clientWidth - 8), under = 8 - r.left
    if (over > 0) setShift((s) => s - over); else if (under > 0) setShift((s) => s + under)
  }, [open])
  useEffect(() => {
    if (!open) return
    const r = ref.current?.getBoundingClientRect()
    if (r) setBelow(r.bottom + 160 < window.innerHeight)
    const close = (e: MouseEvent | TouchEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close); document.addEventListener('touchstart', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close) }
  }, [open])
  if (!term) return <>{children}</>
  const lesson = term.lesson ? lessons.find((l) => l.id === term.lesson) : undefined
  return <span className="term" ref={ref} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <button type="button" className="term-word" aria-describedby={tip} aria-expanded={open} onClick={() => setOpen(!open)}
      onFocus={() => setOpen(true)} onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node)) setOpen(false) }}
      onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); e.stopPropagation() } }}>{children ?? term.term}</button>
    <span role="tooltip" id={tip} ref={tipRef} style={shift ? { marginLeft: shift } : undefined} className={`term-tip ${open ? 'open' : ''} ${below ? 'below' : 'above'}`}>
      <b>{term.term}</b> {term.def}
      {lesson && <> <a href={`#/learn/${lesson.id}`} tabIndex={open ? 0 : -1} onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node)) setOpen(false) }}>Lesson: {lesson.title}</a></>}
      {' '}<a href={`#/glossary/${term.id}`} tabIndex={open ? 0 : -1} onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node)) setOpen(false) }}>Glossary</a>
    </span>
  </span>
}
