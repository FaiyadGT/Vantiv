import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, LayoutTemplate, Trash2 } from 'lucide-react'
import type { Point, Range } from '../lib/market'
import { barUnit, rsi, rsiNote, sma, type Overlay } from '../lib/indicators'
import type { ChartLayout, ChartLayouts } from '../lib/progress'

export const DEFAULT_LAYOUT: ChartLayout = { range: '1M', sma20: false, sma50: false, rsi: false, size: 'standard' }
export const heights: Record<ChartLayout['size'], number> = { compact: 260, standard: 340, tall: 460 }

/** The chart's indicators from a layout: moving averages as overlays, RSI as a readout. */
export function useLayoutIndicators(points: Point[] | undefined, layout: ChartLayout, range: Range) {
  return useMemo(() => {
    const values = (points ?? []).map((p) => p.v)
    const unit = barUnit[range]
    const overlays: Overlay[] = []
    const short: string[] = []
    for (const [on, n] of [[layout.sma20, 20], [layout.sma50, 50]] as const) {
      if (!on) continue
      if (values.length >= n + 5) overlays.push({ name: `${n}-${unit} avg`, values: sma(values, n) })
      else short.push(`${n}-${unit}`)
    }
    return { overlays, short, rsi: layout.rsi && values.length > 15 ? rsi(values) : null, unit }
  }, [points, layout.sma20, layout.sma50, layout.rsi, range])
}

const same = (a: ChartLayout, b: ChartLayout) => a.range === b.range && a.sma20 === b.sma20 && a.sma50 === b.sma50 && a.rsi === b.rsi && a.size === b.size

/** Indicator switches, chart size, and saved layouts (a default plus up to six named ones). */
export function ChartSettings({ layout, onChange, layouts, onSave, indicators }: {
  layout: ChartLayout; onChange: (layout: ChartLayout) => void
  layouts: ChartLayouts | null | undefined; onSave: (layouts: ChartLayouts) => Promise<void>
  indicators: ReturnType<typeof useLayoutIndicators>
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const saved = layouts?.saved ?? []
  const isDefault = layouts?.default ? same(layouts.default, layout) : same(DEFAULT_LAYOUT, layout)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  async function save(next: ChartLayouts, done: string) {
    setBusy(true); setError('')
    try { await onSave(next); setName(''); setError(done) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const set = (patch: Partial<ChartLayout>) => onChange({ ...layout, ...patch })

  return <div className="chart-settings">
    <div className="indicator-bar">
      <label><input type="checkbox" checked={layout.sma20} onChange={(e) => set({ sma20: e.target.checked })} /> 20 avg</label>
      <label><input type="checkbox" checked={layout.sma50} onChange={(e) => set({ sma50: e.target.checked })} /> 50 avg</label>
      <label><input type="checkbox" checked={layout.rsi} onChange={(e) => set({ rsi: e.target.checked })} /> RSI</label>
      {indicators.short.length > 0 && <span className="muted">Not enough bars for the {indicators.short.join(' and ')} average on this range; try 3M or 1Y.</span>}
      {layout.rsi && indicators.rsi !== null && <span title="14-period relative strength index">RSI(14, {indicators.unit}) <b>{indicators.rsi.toFixed(0)}</b> · {rsiNote(indicators.rsi)}</span>}
      <div className="layout-menu" ref={menu}>
        <button type="button" className="btn btn-sm" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}><LayoutTemplate size={14} /> Layout <ChevronDown size={13} /></button>
        {open && <div className="layout-pop" role="group" aria-label="Chart layout">
          <fieldset className="layout-size"><legend>Chart size</legend>
            <div className="segmented">{(['compact', 'standard', 'tall'] as const).map((s) => <button type="button" key={s} aria-pressed={layout.size === s} className={layout.size === s ? 'on' : ''} onClick={() => set({ size: s })}>{s[0].toUpperCase() + s.slice(1)}</button>)}</div>
          </fieldset>
          <button type="button" className="btn btn-sm" disabled={busy || isDefault} onClick={() => void save({ default: layout, saved }, 'Saved as your default. Charts open like this from now on.')}>
            {isDefault ? <><Check size={13} /> This is your default</> : 'Make this my default'}</button>
          {saved.length > 0 && <ul className="layout-list" aria-label="Saved layouts">{saved.map((l) => <li key={l.name}>
            <button type="button" className={`link-btn ${same(l, layout) ? 'on' : ''}`} onClick={() => { const { name: _n, ...rest } = l; onChange(rest); setOpen(false) }}>{l.name}</button>
            <span className="muted small">{l.range} · {[l.sma20 && '20', l.sma50 && '50'].filter(Boolean).join('/') || 'no'} avg{l.rsi ? ' · RSI' : ''}</span>
            <button type="button" className="icon-btn" aria-label={`Delete layout ${l.name}`} onClick={() => void save({ default: layouts?.default ?? null, saved: saved.filter((x) => x.name !== l.name) }, 'Layout deleted.')}><Trash2 size={13} /></button>
          </li>)}</ul>}
          <form className="layout-save" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (!n) return
            void save({ default: layouts?.default ?? null, saved: [...saved.filter((x) => x.name.toLowerCase() !== n.toLowerCase()), { ...layout, name: n }].slice(-6) }, `Saved “${n}”.`) }}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Name this layout" aria-label="Layout name" />
            <button className="btn btn-sm" type="submit" disabled={busy || !name.trim()}>Save</button>
          </form>
          {saved.length >= 6 && <p className="muted small">Six layouts saved; saving another replaces the oldest.</p>}
          {error && <p className="small" role="status">{error}</p>}
        </div>}
      </div>
    </div>
  </div>
}
