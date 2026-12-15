import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Bell, Info, NotebookPen, Plus, Radio, Search, Tag, X } from 'lucide-react'
import { Sparkline } from '../components/Chart'
import { FreshBadge } from '../components/Fresh'
import { AlertsCard } from '../components/AlertsCard'
import type { Alerts } from '../lib/alerts'
import { fmtChange, fmtPct, fmtPrice } from '../lib/market'
import { instrumentFor, sourceSummary, useQuotes } from '../lib/marketData'
import { navigate, type StorageMode, type WatchItem } from '../lib/hooks'
import { useWatchNotes } from '../lib/notes'
import { WatchNoteDialog } from '../components/WatchNoteDialog'

type SortKey = 'symbol' | 'price' | 'change' | 'added'
type Props = { items: WatchItem[]; mode: StorageMode; onOpenAdd: () => void; onRemove: (item: WatchItem) => void; onAddDefaults: () => void; alerts: Alerts; focus?: string }

export function Watchlist({ items, mode, onOpenAdd, onRemove, onAddDefaults, alerts, focus }: Props) {
  const [filter, setFilter] = useState('')
  const [preset, setPreset] = useState<{ symbol: string; n: number }>()
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'added', dir: -1 })
  const notes = useWatchNotes()
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [grouped, setGrouped] = useState(false)
  const [editing, setEditing] = useState<WatchItem | null>(null)

  const symbols = items.map((item) => item.symbol)
  const days = useQuotes(symbols, '1D')
  const months = useQuotes(symbols, '1M')
  const summary = sourceSummary(symbols.map((s) => days[s]))

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return items
      .filter((item) => !q || item.symbol.toLowerCase().includes(q) || item.name.toLowerCase().includes(q) || (notes.notes[item.symbol]?.note ?? '').toLowerCase().includes(q))
      .filter((item) => !tagFilter || (notes.notes[item.symbol]?.tags ?? []).some((t) => t.toLowerCase() === tagFilter.toLowerCase()))
      .map((item) => {
        const entry = days[item.symbol]
        return { item, inst: instrumentFor(item.symbol, item.name), entry, day: entry?.data, month: months[item.symbol]?.data }
      })
      .sort((a, b) => {
        const value = (row: typeof a): string | number => {
          if (sort.key === 'symbol') return row.item.symbol
          if (sort.key === 'added') return row.item.addedAt
          if (sort.key === 'price') return row.day?.last ?? -Infinity
          return row.day?.pct ?? -Infinity
        }
        const va = value(a), vb = value(b)
        return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir
      })
  }, [items, filter, sort, days, months, notes.notes, tagFilter])

  const header = (key: SortKey, label: string, numeric = false) => {
    const on = sort.key === key
    return <th className={numeric ? 'num' : ''} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button className={`sort ${on ? 'on' : ''}`} onClick={() => setSort({ key, dir: on ? (sort.dir === 1 ? -1 : 1) : key === 'symbol' ? 1 : -1 })}>
        {label}{on && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  }

  const where = mode === 'api' ? 'Saved to your VANTIV database' : mode === 'local' ? 'Saved in this browser (API offline)' : 'Loading…'

  return <div className="page">
    <header className="page-head">
      <div><h1>Watchlist</h1><p className="page-sub">{items.length} {items.length === 1 ? 'symbol' : 'symbols'}<span className="sep" />{where}</p></div>
      <button className="btn btn-primary" onClick={onOpenAdd}><Plus size={15} /> Add symbol</button>
    </header>

    {items.length === 0 && mode !== 'loading'
      ? <section className="card empty large">
        <h2>Your watchlist is empty</h2>
        <p>Add symbols you want to keep an eye on. Any US-listed stock or ETF ticker works.</p>
        <div className="row-gap"><button className="btn btn-primary" onClick={onOpenAdd}><Plus size={15} /> Add symbol</button><button className="btn" onClick={onAddDefaults}>Add a starter set</button></div>
      </section>
      : <section className="card flush">
        <div className="toolbar">
          <label className="input-icon"><Search size={15} /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by symbol, name or note" aria-label="Filter watchlist" /></label>
          {notes.tags.length > 0 && <div className="tag-filter" role="group" aria-label="Filter by tag">
            <button className={`wtag wtag-btn ${tagFilter === null ? 'on' : ''}`} aria-pressed={tagFilter === null} onClick={() => setTagFilter(null)}>All</button>
            {notes.tags.map((t) => <button key={t} className={`wtag wtag-btn ${tagFilter === t ? 'on' : ''}`} aria-pressed={tagFilter === t} onClick={() => setTagFilter(tagFilter === t ? null : t)}><Tag size={11} aria-hidden="true" /> {t}</button>)}
          </div>}
          {notes.tags.length > 0 && <label className="group-toggle"><input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} /> Group by tag</label>}
        </div>
        <div className="table-scroll">
          <table className="table">
            <thead><tr>{header('symbol', 'Symbol')}{header('price', 'Price', true)}{header('change', 'Today', true)}<th className="num hide-sm">1 month</th><th className="hide-sm">Updated</th>{header('added', 'Added', true)}<th className="num"><span className="sr-only">Actions</span></th></tr></thead>
            {(grouped ? groups(rows, notes.notes) : [{ name: '', rows }]).map((g) => <tbody key={g.name || 'all'}>
              {g.name && <tr className="group-row"><th colSpan={7} scope="rowgroup"><Tag size={12} aria-hidden="true" /> {g.name} <span className="muted">· {g.rows.length}</span></th></tr>}
              {g.rows.map(({ item, inst, entry, day, month }) => { const n = notes.notes[item.symbol]; return <tr key={item.symbol}>
                <td><button className="link-cell" onClick={() => navigate('overview', item.symbol)} title={entry?.status === 'error' ? entry.error : 'Open chart'}>
                  <b>{item.symbol}</b><span className="muted">{item.name || day?.name}</span></button>
                  {n && (n.note || n.tags.length > 0) && <div className="watch-note">
                    {n.tags.length > 0 && <span className="watch-tags">{n.tags.map((t) => <span key={t} className="wtag small">{t}</span>)}</span>}
                    {n.note && <span className="watch-note-text" title={n.note}>{n.note}</span>}
                  </div>}</td>
                <td className="num">{day ? fmtPrice(inst, day.last) : <span className="muted">{entry?.status === 'error' ? '—' : '…'}</span>}</td>
                <td className="num">{day ? <span className={`delta ${day.up ? 'up' : 'down'}`}>{fmtChange(inst, day.change)} <span className="pct">{fmtPct(day.pct)}</span></span> : <span className="muted">—</span>}</td>
                <td className="num hide-sm">{month ? <Sparkline points={month.points} width={80} height={24} /> : <span className="muted">—</span>}</td>
                <td className="hide-sm"><FreshBadge entry={entry} compact /></td>
                <td className="num muted">{new Date(item.addedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</td>
                <td className="num action"><span className="row-actions">
                  <button className="icon-btn" aria-label={`${n ? 'Edit' : 'Add'} note and tags for ${item.symbol}`} title="Note and tags" onClick={() => setEditing(item)}><NotebookPen size={15} /></button>
                  <button className="icon-btn" aria-label={`Set an alert on ${item.symbol}`} title="Set alert" onClick={() => setPreset({ symbol: item.symbol, n: (preset?.n ?? 0) + 1 })}><Bell size={15} /></button>
                  <button className="icon-btn" aria-label={`Remove ${item.symbol}`} title="Remove" onClick={() => onRemove(item)}><X size={15} /></button></span></td>
              </tr> })}
            </tbody>)}
            {rows.length === 0 && <tbody><tr><td colSpan={7} className="muted center">{mode === 'loading' ? 'Loading watchlist…' : tagFilter ? `No symbols tagged “${tagFilter}”${filter ? ` match “${filter}”` : ''}.` : `Nothing matches “${filter}”.`}</td></tr></tbody>}
          </table>
        </div>
      </section>}
    {summary && items.length > 0 && <p className="footnote">{summary.live ? <Radio size={12} /> : <Info size={12} />} {summary.text}{summary.detail ? ` ${summary.detail}` : ''}
      {symbols.some((s) => days[s]?.status === 'error') && ' Symbols marked “—” have no price data; check the ticker.'} <a href="#/settings">Change data source</a></p>}
    {editing && <WatchNoteDialog symbol={editing.symbol} name={editing.name} value={notes.notes[editing.symbol]} known={notes.tags}
      onSave={async (note, tags) => { await notes.save(editing.symbol, note, tags) }} onClose={() => setEditing(null)} />}
    {mode !== 'loading' && <AlertsCard alerts={alerts} symbols={symbols} quotes={days} preset={preset} focus={focus === 'alerts'} />}
  </div>
}

type Row = { item: WatchItem }
/** Rows grouped under each of their tags (a symbol with two tags shows in both), then the untagged ones. */
function groups<T extends Row>(rows: T[], notes: Record<string, { tags: string[] }>) {
  const map = new Map<string, T[]>()
  const untagged: T[] = []
  for (const row of rows) {
    const tags = notes[row.item.symbol]?.tags ?? []
    if (!tags.length) untagged.push(row)
    for (const t of tags) { const key = [...map.keys()].find((k) => k.toLowerCase() === t.toLowerCase()) ?? t; map.set(key, [...(map.get(key) ?? []), row]) }
  }
  const out = [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, list]) => ({ name, rows: list }))
  if (untagged.length) out.push({ name: 'No tag', rows: untagged })
  return out
}
