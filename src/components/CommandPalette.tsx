import { useEffect, useMemo, useRef, useState } from 'react'
import { useFocusTrap } from '../lib/hooks'
import { CornerDownLeft, Search } from 'lucide-react'

export type Command = { id: string; label: string; group: string; hint?: string; keywords?: string; searchOnly?: boolean; run: () => void }

export function CommandPalette({ open, onClose, commands, extra }: { open: boolean; onClose: () => void; commands: Command[]; extra?: (query: string) => Command[] }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const trap = useFocusTrap<HTMLDivElement>(open)

  useEffect(() => {
    if (!open) return
    setQuery(''); setActive(0)
    requestAnimationFrame(() => input.current?.focus())
  }, [open])

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return commands.filter((c) => !c.searchOnly)
    const matches = commands.filter((c) => {
      const haystack = `${c.label} ${c.group} ${c.keywords ?? ''}`.toLowerCase()
      return words.every((word) => haystack.includes(word))
    })
    return [...matches, ...(extra?.(query.trim()) ?? [])].slice(0, 50)
  }, [commands, extra, query])

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null

  function run(command?: Command) {
    if (!command) return
    onClose()
    command.run()
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(results.length - 1, i + 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (event.key === 'Enter') { event.preventDefault(); run(results[active]) }
    else if (event.key === 'Escape') { event.preventDefault(); onClose() }
  }

  return <div className="overlay palette-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div className="palette" ref={trap} role="dialog" aria-modal="true" aria-label="Search and commands" onKeyDown={onKeyDown}>
      <div className="palette-input">
        <Search size={16} />
        <input ref={input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search pages, lessons, symbols…" aria-label="Search" aria-controls="palette-results" aria-activedescendant={results[active] ? `cmd-${results[active].id}` : undefined} />
        <kbd>Esc</kbd>
      </div>
      <div className="palette-results" id="palette-results" role="listbox" ref={list}>
        {results.length === 0 && <p className="palette-empty">No matches for “{query}”.</p>}
        {results.map((command, index) => <div key={command.id}>
          {(index === 0 || results[index - 1].group !== command.group) && <div className="palette-group">{command.group}</div>}
          <div id={`cmd-${command.id}`} role="option" aria-selected={index === active} data-index={index} className={`palette-item ${index === active ? 'active' : ''}`}
            onMouseMove={() => setActive(index)} onClick={() => run(command)}>
            <span>{command.label}</span>
            {command.hint && <small>{command.hint}</small>}
            {index === active && <CornerDownLeft size={14} className="palette-enter" />}
          </div>
        </div>)}
      </div>
    </div>
  </div>
}
