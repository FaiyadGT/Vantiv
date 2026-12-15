import { useCallback, useEffect, useRef, useState } from 'react'
import { ArchiveRestore, Download, FileUp, Save, Trash2 } from 'lucide-react'
import { api, usd } from '../lib/paper'
import { parseUtc } from '../lib/activity'

type Backup = { id: number; reason: string; reason_label: string; label: string; orders: number; cash: number; created_at: string }
type BackupList = { backups: Backup[]; limit: number }

const when = (iso: string) => parseUtc(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Download everything, keep backups of the paper account and journal, and restore from a backup or an export file. */
export function YourData({ notify }: { notify: (message: string) => void }) {
  const [list, setList] = useState<BackupList | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string>('')
  const [label, setLabel] = useState('')
  const [confirm, setConfirm] = useState<number | 'import' | null>(null)
  const [pending, setPending] = useState<{ name: string; body: unknown; orders: number } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try { setList(await api<BackupList>('/backups', undefined, '/api/data')); setError('') } catch (err) { setError((err as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])
  // Links such as #/settings/your-data land here.
  useEffect(() => {
    if (window.location.hash !== '#/settings/your-data') return
    const id = setTimeout(() => document.getElementById('your-data')?.scrollIntoView({ block: 'start' }), 60)
    return () => clearTimeout(id)
  }, [])

  async function run(key: string, work: () => Promise<string>) {
    setBusy(key); setError('')
    try { notify(await work()); await load() } catch (err) { setError((err as Error).message) } finally { setBusy(''); setConfirm(null) }
  }

  const save = () => run('save', async () => {
    await api('/backups', { method: 'POST', body: JSON.stringify({ label: label.trim() }) }, '/api/data')
    setLabel('')
    return 'Backup saved.'
  })
  const restore = (b: Backup) => run(`restore-${b.id}`, async () => {
    await api(`/backups/${b.id}/restore`, { method: 'POST' }, '/api/data')
    return `Restored the paper account from ${when(b.created_at)}. Your previous state was backed up first.`
  })
  const remove = (b: Backup) => run(`delete-${b.id}`, async () => {
    await api(`/backups/${b.id}`, { method: 'DELETE' }, '/api/data')
    return 'Backup deleted.'
  })
  const importFile = () => pending && run('import', async () => {
    const r = await api<{ orders: number; watchlist_added: number; lessons_added: number }>('/import', { method: 'POST', body: JSON.stringify(pending.body) }, '/api/data')
    setPending(null)
    return `Imported ${r.orders} orders${r.watchlist_added ? `, ${r.watchlist_added} watchlist symbols` : ''}${r.lessons_added ? ` and ${r.lessons_added} completed lessons` : ''}. Reload the page to see watchlist and lesson changes.`
  })

  async function pick(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = ''
    setError(''); setPending(null)
    if (!file) return
    if (file.size > 20_000_000) { setError('That file is too large to be a VANTIV export.'); return }
    try {
      const body = JSON.parse(await file.text())
      if (body?.format !== 'vantiv-export' || !body?.paper) throw new Error()
      setPending({ name: file.name, body, orders: Array.isArray(body.paper.orders) ? body.paper.orders.length : 0 })
      setConfirm('import')
    } catch { setError('That isn’t a VANTIV export file. Choose a file downloaded with “Download everything”.') }
  }

  return <section className="card settings-section" id="your-data" aria-labelledby="your-data-title">
    <div className="settings-row">
      <div><h2 id="your-data-title">Download your data</h2><p>Everything is yours to keep: trades with their journal entries, learning progress, quiz scores, watchlist, alerts and preferences.</p></div>
      <div className="row-gap">
        <a className="btn" href="/api/data/export" download><Download size={14} /> Download everything (JSON)</a>
        <a className="btn" href="/api/data/trades.csv" download><Download size={14} /> Trades and journal (CSV)</a>
      </div>
    </div>

    <div className="settings-row">
      <div><h2>Paper account backups</h2><p>A backup holds your paper account and every order with its journal entry. One is saved automatically before a reset, a restore, an import or a practice challenge. Restoring first backs up what you have now, so it can be undone.</p></div>
      <form className="row-gap" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Label (optional)" aria-label="Backup label" />
        <button className="btn" type="submit" disabled={busy !== ''}><Save size={14} /> {busy === 'save' ? 'Saving…' : 'Back up now'}</button>
      </form>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {list && (list.backups.length === 0
      ? <p className="muted backup-empty">No backups yet.</p>
      : <ul className="backup-list" aria-label="Backups">
        {list.backups.map((b) => <li key={b.id}>
          <div className="backup-main">
            <strong>{when(b.created_at)}</strong>
            <span className="muted">{b.label || b.reason_label}{b.label && b.reason !== 'manual' ? ` · ${b.reason_label}` : ''}</span>
            <span className="muted">{b.orders} {b.orders === 1 ? 'order' : 'orders'} · {usd(b.cash, 0)} cash</span>
          </div>
          {confirm === b.id
            ? <div className="row-gap"><span className="muted">Replace your paper account with this?</span>
              <button className="btn btn-sm btn-primary" onClick={() => void restore(b)} disabled={busy !== ''}>{busy === `restore-${b.id}` ? 'Restoring…' : 'Restore'}</button>
              <button className="btn btn-sm" onClick={() => setConfirm(null)}>Cancel</button></div>
            : <div className="row-gap">
              <button className="btn btn-sm" onClick={() => setConfirm(b.id)} disabled={busy !== ''} aria-label={`Restore backup from ${when(b.created_at)}`}><ArchiveRestore size={13} /> Restore</button>
              <button className="icon-btn" onClick={() => void remove(b)} disabled={busy !== ''} aria-label={`Delete backup from ${when(b.created_at)}`}><Trash2 size={14} /></button>
            </div>}
        </li>)}
      </ul>)}
    {list && list.backups.length > 0 && <p className="footnote">Up to {list.limit} backups are kept; the oldest automatic ones are removed first.</p>}

    <div className="settings-row">
      <div><h2>Import an export file</h2><p>Replaces your paper account and journal with the ones in a file from “Download everything”. Watchlist symbols and completed lessons in the file are added to yours; nothing is removed.</p></div>
      <div className="row-gap">
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void pick(e.target.files?.[0])} aria-label="Export file to import" />
        <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy !== ''}><FileUp size={14} /> Choose file…</button>
      </div>
    </div>
    {pending && confirm === 'import' && <div className="import-confirm" role="group" aria-label="Confirm import">
      <p><strong>{pending.name}</strong>: {pending.orders} {pending.orders === 1 ? 'order' : 'orders'}. Your current paper account is backed up before it’s replaced.</p>
      <div className="row-gap"><button className="btn btn-primary" onClick={() => void importFile()} disabled={busy !== ''}>{busy === 'import' ? 'Importing…' : 'Import'}</button>
        <button className="btn" onClick={() => { setPending(null); setConfirm(null) }}>Cancel</button></div>
    </div>}
  </section>
}
