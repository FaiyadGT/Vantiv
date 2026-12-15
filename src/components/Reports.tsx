import { useCallback, useEffect, useState } from 'react'
import { Copy, Link2, Share2, Trash2, X } from 'lucide-react'
import { useFocusTrap } from '../lib/hooks'
import { api } from '../lib/paper'
import { createReport, deleteReport, listReports, reportUrl, type ReportInput, type ReportSummary } from '../lib/reports'

type Run = { id: number; title: string; done: number; total: number; ended_at: string }
const etToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
const daysBefore = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10) }
const when = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** Private, expiring links to a journal period or a finished challenge, for a teacher or mentor. */
export function ShareReports({ notify }: { notify: (m: string) => void }) {
  const [reports, setReports] = useState<ReportSummary[] | null>(null)
  const [limit, setLimit] = useState(25)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(() => listReports().then((r) => { setReports(r.reports); setLimit(r.limit); setError('') }).catch((e) => setError((e as Error).message)), [])
  useEffect(() => { void load() }, [load])

  async function revoke(r: ReportSummary) {
    if (!window.confirm(`Delete “${r.title}”? Anyone with the link will no longer be able to open it.`)) return
    try { await deleteReport(r.id); notify('Report deleted. Its link no longer works.'); void load() } catch (e) { notify((e as Error).message) }
  }

  return <section className="card share-reports" aria-labelledby="reports-title">
    <div className="card-head"><h2 id="reports-title"><Share2 size={15} /> Practice reports</h2>
      <button className="btn btn-sm btn-primary" onClick={() => setOpen(true)} disabled={reports !== null && reports.length >= limit}>Create a report</button></div>
    <p className="muted small">Make a private, read-only link to a journal period or a finished challenge to go over with a teacher or mentor. Links expire, never show your email, and can be deleted at any time.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {reports && reports.length > 0 && <ul className="report-list">{reports.map((r) => <li key={r.id} className={r.expired ? 'expired' : ''}>
      <span><b>{r.title}</b><span className="muted small"> · {r.kind === 'journal' ? 'Journal' : 'Challenge'} · made {when(r.created_at)} · {r.expired ? 'expired' : `expires ${when(r.expires_at)}`} · opened {r.views} {r.views === 1 ? 'time' : 'times'}</span></span>
      <button className="icon-btn" aria-label={`Delete report: ${r.title}`} onClick={() => void revoke(r)}><Trash2 size={14} /></button>
    </li>)}</ul>}
    {reports && reports.length >= limit && <p className="muted small">You have {limit} reports, the most allowed. Delete one to make another.</p>}
    {open && <ReportDialog onClose={() => setOpen(false)} onCreated={() => void load()} />}
  </section>
}

function ReportDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const today = etToday()
  const [form, setForm] = useState<ReportInput>({ kind: 'journal', start: daysBefore(today, 29), end: today, title: '', include_notes: true, include_name: false, days_valid: 30 })
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const trap = useFocusTrap<HTMLDivElement>()

  useEffect(() => { api<{ history: Run[] }>('', undefined, '/api/challenges').then((r) => setRuns(r.history)).catch(() => setRuns([])) }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (form.kind === 'challenge' && !form.run_id) { setError('Choose a finished challenge.'); return }
    setBusy(true); setError('')
    try {
      const body: ReportInput = form.kind === 'journal' ? { ...form, run_id: undefined } : { ...form, start: undefined, end: undefined }
      const made = await createReport(body)
      setLink(reportUrl(made.token)); onCreated()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true) } catch { setCopied(false); setError('Couldn’t copy automatically. Select the link and copy it.') }
  }
  const preset = (n: number) => setForm({ ...form, start: daysBefore(today, n - 1), end: today })

  return <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <div className="dialog report-dialog" ref={trap} role="dialog" aria-modal="true" aria-labelledby="report-dialog-title" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="dialog-head"><h2 id="report-dialog-title">{link ? 'Your report link' : 'Create a practice report'}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button></div>
      {link ? <div className="report-made">
        <p>Anyone with this link can view the report until it expires. <b>This is the only time the link is shown</b>, so copy it now. You can delete the report later from the journal.</p>
        <label className="field">Link<input className="input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} autoFocus /></label>
        <div className="row-gap"><button className="btn btn-primary" onClick={() => void copy()}><Copy size={14} /> {copied ? 'Copied' : 'Copy link'}</button>
          <a className="btn" href={link} target="_blank" rel="noreferrer"><Link2 size={14} /> Preview</a><button className="btn" onClick={onClose}>Done</button></div>
        <p className="sr-only" aria-live="polite">{copied ? 'Link copied.' : ''}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div> : <form onSubmit={submit} noValidate>
        <fieldset className="field radio-row"><legend>What to share</legend>
          <label><input type="radio" name="kind" checked={form.kind === 'journal'} onChange={() => setForm({ ...form, kind: 'journal' })} /> A journal period</label>
          <label><input type="radio" name="kind" checked={form.kind === 'challenge'} onChange={() => setForm({ ...form, kind: 'challenge' })} /> A finished challenge</label>
        </fieldset>
        {form.kind === 'journal' ? <>
          <div className="row-gap wrap">
            <label className="field">From<input className="input" type="date" value={form.start} max={today} onChange={(e) => setForm({ ...form, start: e.target.value })} autoFocus /></label>
            <label className="field">To<input className="input" type="date" value={form.end} max={today} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
          </div>
          <div className="row-gap wrap">{[7, 30, 90].map((n) => <button type="button" key={n} className="btn btn-sm" onClick={() => preset(n)}>Last {n} days</button>)}</div>
        </> : runs === null ? <p className="muted small">Loading your challenges…</p>
          : runs.length === 0 ? <p className="muted small">You haven’t finished a challenge yet. Start one on the Paper trading page.</p>
          : <label className="field">Challenge<select className="input" value={form.run_id ?? ''} onChange={(e) => setForm({ ...form, run_id: Number(e.target.value) || undefined })}>
            <option value="">Choose…</option>{runs.map((r) => <option key={r.id} value={r.id}>{r.title}, {r.done}/{r.total} checks, finished {when(r.ended_at)}</option>)}</select></label>}
        <label className="field">Title <span className="muted">(optional)</span><input className="input" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={form.kind === 'journal' ? 'e.g. My first month of practice' : 'Uses the challenge name'} /></label>
        <label className="check-row"><input type="checkbox" checked={form.include_notes} onChange={(e) => setForm({ ...form, include_notes: e.target.checked })} /> Include my written plans and reviews</label>
        <label className="check-row"><input type="checkbox" checked={form.include_name} onChange={(e) => setForm({ ...form, include_name: e.target.checked })} /> Show my display name</label>
        <label className="field">Link works for<select className="input" value={form.days_valid} onChange={(e) => setForm({ ...form, days_valid: Number(e.target.value) })}>
          {[1, 7, 30, 90].map((n) => <option key={n} value={n}>{n === 1 ? '1 day' : `${n} days`}</option>)}</select></label>
        <p className="muted small">The report is a snapshot of today. Your email is never included.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row-gap"><button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create link'}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
      </form>}
    </div>
  </div>
}
