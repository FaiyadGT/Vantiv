import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Check, Copy, LogOut, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import { api } from '../lib/paper'
import { navigate } from '../lib/hooks'
import { lessons, topics } from '../content'
import { parseUtc } from '../lib/activity'

type Status = 'todo' | 'tried' | 'done'
type Kind = 'lesson' | 'test' | 'challenge'
type Assignment = { id: number; kind: Kind; ref: string; title: string | null; note: string; due: string | null; created_at: string }
type StudentClass = { id: number; name: string; role: 'student'; teacher: string; members: number; assignments: (Assignment & { status: Status })[] }
type TeachingSummary = { id: number; name: string; code: string; members: number; assignments: number; created_at: string }
type Challenge = { id: string; title: string }
type RosterRow = {
  user_id: number; name: string; joined_at: string; last_active: string | null; lessons: number; tests_passed: number; challenges_done: number
  closed_trades: number; planned_pct: number | null; reviewed_pct: number | null; assignments: Record<string, Status>
}
type TeacherClass = { id: number; name: string; role: 'teacher'; code: string; created_at: string; assignments: (Assignment & { done: number })[]; roster: RosterRow[]; challenges: Challenge[] }
type Overview = { teaching: TeachingSummary[]; joined: StudentClass[]; challenges: Challenge[] }

const base = '/api/classes'
const call = <T,>(path: string, init?: RequestInit) => api<T>(path, init, base)
const post = <T,>(path: string, body?: unknown) => call<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

const fmtCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`
const statusLabel: Record<Status, string> = { todo: 'Not started', tried: 'Tried', done: 'Done' }

function itemTitle(a: Assignment, challenges: Challenge[]) {
  if (a.kind === 'lesson') return lessons.find((l) => l.id === a.ref)?.title ?? a.ref
  if (a.kind === 'test') return `${topics.find((t) => t.id === a.ref)?.name ?? a.ref} section test`
  return a.title ?? challenges.find((c) => c.id === a.ref)?.title ?? a.ref
}
function itemLink(a: Assignment) {
  if (a.kind === 'lesson') return `#/learn/${a.ref}`
  if (a.kind === 'test') return `#/learn/test-${a.ref}`
  return '#/trade'
}
const kindLabel: Record<Kind, string> = { lesson: 'Lesson', test: 'Test', challenge: 'Challenge' }
const due = (d: string | null) => d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null
const overdue = (d: string | null) => Boolean(d && d < new Date().toISOString().slice(0, 10))
const ago = (iso: string | null) => {
  if (!iso) return 'Never'
  const days = Math.floor((Date.now() - parseUtc(iso).getTime()) / 86_400_000)
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`
}

export function Classes({ classId, notify }: { classId?: string; notify: (m: string) => void }) {
  const id = classId && /^\d+$/.test(classId) ? Number(classId) : null
  return id ? <ClassDetail key={id} id={id} notify={notify} /> : <ClassList notify={notify} />
}

function ClassList({ notify }: { notify: (m: string) => void }) {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [joinError, setJoinError] = useState('')
  const [createError, setCreateError] = useState('')
  const load = useCallback(() => call<Overview>('').then(setData).catch((e) => setError((e as Error).message)), [])
  useEffect(() => { void load() }, [load])

  async function join(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setJoinError('')
    try { const c = await post<StudentClass>('/join', { code }); setCode(''); notify(`Joined ${c.name}.`); await load() } catch (err) { setJoinError((err as Error).message) } finally { setBusy(false) }
  }
  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setCreateError('')
    try { const c = await post<TeachingSummary>('', { name }); setName(''); notify(`Created ${c.name}.`); navigate('classes', String(c.id)) } catch (err) { setCreateError((err as Error).message) } finally { setBusy(false) }
  }

  return <div className="page tool-page">
    <header className="page-head"><div><h1>Classes</h1><p className="page-sub">Learn alongside a class, or run one: share a join code, set lessons and challenges, and follow progress.</p></div></header>
    {error && <section className="card"><p className="form-error" role="alert">{error}</p></section>}
    <div className="grid-half">
      <section className="card" aria-labelledby="join-title">
        <h2 id="join-title">Join a class</h2>
        <form onSubmit={join} className="stack">
          <label className="field" htmlFor="join-code">Join code from your teacher</label>
          <div className="row-gap">
            <input id="join-code" className="input code-input" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setJoinError('') }} placeholder="ABCD-EFGH" maxLength={16} autoComplete="off" aria-invalid={Boolean(joinError)} aria-describedby={joinError ? 'join-error' : 'join-note'} />
            <button className="btn btn-primary" disabled={busy || code.replace(/[\s-]/g, '').length < 4}>Join</button>
          </div>
          {joinError && <p className="form-error" id="join-error" role="alert">{joinError}</p>}
          <p className="muted small" id="join-note">Your teacher will see your display name, which lessons, tests and challenges you’ve finished, how many trades you’ve closed and how often you journal them. They won’t see your email, trades, notes or balances.</p>
        </form>
      </section>
      <section className="card" aria-labelledby="create-title">
        <h2 id="create-title">Teach a class</h2>
        <form onSubmit={create} className="stack">
          <label className="field" htmlFor="class-name">Class name</label>
          <div className="row-gap">
            <input id="class-name" className="input" value={name} onChange={(e) => { setName(e.target.value); setCreateError('') }} placeholder="e.g. Period 3 Personal Finance" maxLength={80} aria-invalid={Boolean(createError)} aria-describedby={createError ? 'create-error' : undefined} />
            <button className="btn" disabled={busy || !name.trim()}><Plus size={14} /> Create</button>
          </div>
          {createError && <p className="form-error" id="create-error" role="alert">{createError}</p>}
          <p className="muted small">You’ll get a code to share. Students join with their own VANTIV accounts.</p>
        </form>
      </section>
    </div>
    {!data && !error && <section className="card"><p className="muted">Loading your classes…</p></section>}
    {data && data.teaching.length > 0 && <section className="card" aria-labelledby="teaching-title">
      <h2 id="teaching-title">Classes you teach</h2>
      <ul className="class-list">{data.teaching.map((c) => <li key={c.id}>
        <a href={`#/classes/${c.id}`}><b>{c.name}</b></a>
        <span className="muted small"><Users size={13} /> {c.members} {c.members === 1 ? 'student' : 'students'} · {c.assignments} {c.assignments === 1 ? 'assignment' : 'assignments'} · code <span className="mono">{fmtCode(c.code)}</span></span>
      </li>)}</ul>
    </section>}
    {data && data.joined.map((c) => <StudentCard key={c.id} c={c} challenges={data.challenges} onLeft={() => { notify(`Left ${c.name}.`); void load() }} />)}
    {data && !data.teaching.length && !data.joined.length && <section className="card empty-card"><Users size={22} /><p>You’re not in any classes yet. Join one with a code, or create your own.</p></section>}
  </div>
}

function StudentCard({ c, challenges, onLeft }: { c: StudentClass; challenges: Challenge[]; onLeft: () => void }) {
  const [confirm, setConfirm] = useState(false)
  const done = c.assignments.filter((a) => a.status === 'done').length
  return <section className="card" aria-labelledby={`class-${c.id}`}>
    <div className="card-head">
      <div><h2 id={`class-${c.id}`}>{c.name}</h2><p className="muted small">Taught by {c.teacher} · {c.members} {c.members === 1 ? 'student' : 'students'}</p></div>
      {confirm
        ? <div className="row-gap"><span className="small">Leave this class?</span><button className="btn btn-sm btn-danger" onClick={() => void post(`/${c.id}/leave`).then(onLeft)}>Leave</button><button className="btn btn-sm" onClick={() => setConfirm(false)}>Cancel</button></div>
        : <button className="btn btn-sm" onClick={() => setConfirm(true)}><LogOut size={14} /> Leave</button>}
    </div>
    {c.assignments.length === 0 ? <p className="muted">No assignments yet.</p> : <>
      <p className="small"><b>{done}</b> of {c.assignments.length} done</p>
      <ul className="assignment-list">{c.assignments.map((a) => <li key={a.id} className={`status-${a.status}`}>
        <span className={`status-pill ${a.status}`}>{a.status === 'done' && <Check size={12} />}{statusLabel[a.status]}</span>
        <div><a href={itemLink(a)}><span className="muted small">{kindLabel[a.kind]}:</span> {itemTitle(a, challenges)}</a>
          {a.note && <p className="muted small">{a.note}</p>}</div>
        {a.due && <span className={`small ${overdue(a.due) && a.status !== 'done' ? 'text-down' : 'muted'}`}>Due {due(a.due)}</span>}
      </li>)}</ul>
    </>}
  </section>
}

function ClassDetail({ id, notify }: { id: number; notify: (m: string) => void }) {
  const [data, setData] = useState<TeacherClass | StudentClass | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => call<TeacherClass | StudentClass>(`/${id}`).then(setData).catch((e) => setError((e as Error).message)), [id])
  useEffect(() => { void load() }, [load])
  return <div className="page tool-page">
    <a className="back-link" href="#/classes"><ArrowLeft size={14} /> All classes</a>
    {error && <section className="card"><p className="form-error" role="alert">{error}</p></section>}
    {!data && !error && <section className="card"><p className="muted">Loading class…</p></section>}
    {data?.role === 'student' && <><header className="page-head"><h1>{data.name}</h1></header><StudentCard c={data} challenges={[]} onLeft={() => { notify(`Left ${data.name}.`); navigate('classes') }} /></>}
    {data?.role === 'teacher' && <TeacherView c={data} reload={load} notify={notify} />}
  </div>
}

function TeacherView({ c, reload, notify }: { c: TeacherClass; reload: () => Promise<void>; notify: (m: string) => void }) {
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(c.name)
  const [copied, setCopied] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmCode, setConfirmCode] = useState(false)
  const [removing, setRemoving] = useState<number | null>(null)
  const act = async (fn: () => Promise<unknown>, message?: string) => {
    try { await fn(); if (message) notify(message); await reload() } catch (e) { notify((e as Error).message) }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(fmtCode(c.code)); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { notify('Couldn’t copy. Select the code and copy it instead.') }
  }
  const lessonCount = c.assignments.length

  return <>
    <header className="page-head">
      {renaming
        ? <form className="row-gap" onSubmit={(e) => { e.preventDefault(); void act(() => call(`/${c.id}`, { method: 'PATCH', body: JSON.stringify({ name }) }), 'Class renamed.').then(() => setRenaming(false)) }}>
            <label className="sr-only" htmlFor="rename">Class name</label>
            <input id="rename" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
            <button className="btn btn-primary btn-sm" disabled={!name.trim()}>Save</button><button type="button" className="btn btn-sm" onClick={() => { setRenaming(false); setName(c.name) }}>Cancel</button>
          </form>
        : <div><h1>{c.name}</h1><p className="page-sub">You teach this class · {c.roster.length} {c.roster.length === 1 ? 'student' : 'students'}</p></div>}
      {!renaming && <div className="row-gap">
        <button className="btn btn-sm" onClick={() => setRenaming(true)}>Rename</button>
        {confirmDelete
          ? <><span className="small">Delete the class and its assignments?</span><button className="btn btn-sm btn-danger" onClick={() => void call(`/${c.id}`, { method: 'DELETE' }).then(() => { notify('Class deleted.'); navigate('classes') }).catch((e) => notify((e as Error).message))}>Delete</button><button className="btn btn-sm" onClick={() => setConfirmDelete(false)}>Cancel</button></>
          : <button className="btn btn-sm" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete</button>}
      </div>}
    </header>
    <section className="card join-card" aria-labelledby="code-title">
      <div>
        <h2 id="code-title">Join code</h2>
        <p className="join-code mono" aria-label={`Join code ${c.code.split('').join(' ')}`}>{fmtCode(c.code)}</p>
        <p className="muted small">Students open Classes in VANTIV and enter this code.</p>
      </div>
      <div className="row-gap">
        <button className="btn btn-sm" onClick={() => void copy()}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}</button>
        {confirmCode
          ? <><span className="small">The old code will stop working.</span><button className="btn btn-sm" onClick={() => { setConfirmCode(false); void act(() => post(`/${c.id}/code`), 'New code created.') }}>Make new code</button><button className="btn btn-sm" onClick={() => setConfirmCode(false)}>Cancel</button></>
          : <button className="btn btn-sm" onClick={() => setConfirmCode(true)}><RefreshCw size={14} /> New code</button>}
      </div>
    </section>
    <AssignmentEditor c={c} onAdd={(body) => act(() => post(`/${c.id}/assignments`, body), 'Assignment added.')} />
    {lessonCount > 0 && <section className="card" aria-labelledby="assign-title">
      <h2 id="assign-title">Assignments</h2>
      <ul className="assignment-list">{c.assignments.map((a) => <li key={a.id}>
        <span className="status-pill">{a.done}/{c.roster.length} done</span>
        <div><a href={itemLink(a)}><span className="muted small">{kindLabel[a.kind]}:</span> {itemTitle(a, c.challenges)}</a>{a.note && <p className="muted small">{a.note}</p>}</div>
        {a.due && <span className="muted small">Due {due(a.due)}</span>}
        <button className="icon-btn" aria-label={`Remove assignment ${itemTitle(a, c.challenges)}`} onClick={() => void act(() => call(`/${c.id}/assignments/${a.id}`, { method: 'DELETE' }), 'Assignment removed.')}><Trash2 size={15} /></button>
      </li>)}</ul>
    </section>}
    <section className="card" aria-labelledby="roster-title">
      <h2 id="roster-title">Students</h2>
      {c.roster.length === 0 ? <p className="muted">No one has joined yet. Share the code above.</p> : <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="roster-title">
        <table className="table roster">
          <thead><tr><th scope="col">Student</th><th scope="col">Last active</th><th scope="col" className="num">Lessons</th><th scope="col" className="num">Tests passed</th><th scope="col" className="num">Challenges</th><th scope="col" className="num">Closed trades</th><th scope="col" className="num">Planned</th><th scope="col" className="num">Reviewed</th>
            {c.assignments.map((a, i) => <th scope="col" key={a.id} title={itemTitle(a, c.challenges)}><span aria-hidden="true">A{i + 1}</span><span className="sr-only">{itemTitle(a, c.challenges)}</span></th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{c.roster.map((r) => <tr key={r.user_id}>
            <th scope="row">{r.name}</th><td>{ago(r.last_active)}</td><td className="num">{r.lessons}</td><td className="num">{r.tests_passed}</td><td className="num">{r.challenges_done}</td><td className="num">{r.closed_trades}</td>
            <td className="num">{r.planned_pct === null ? '—' : `${r.planned_pct}%`}</td><td className="num">{r.reviewed_pct === null ? '—' : `${r.reviewed_pct}%`}</td>
            {c.assignments.map((a) => { const s = r.assignments[a.id] ?? 'todo'; return <td key={a.id}><span className={`status-dot-label ${s}`}>{s === 'done' ? <Check size={13} aria-hidden="true" /> : s === 'tried' ? '½' : '·'}<span className="sr-only">{statusLabel[s]}</span></span></td> })}
            <td>{removing === r.user_id
              ? <span className="row-gap"><button className="btn btn-sm btn-danger" onClick={() => { setRemoving(null); void act(() => call(`/${c.id}/members/${r.user_id}`, { method: 'DELETE' }), `Removed ${r.name}.`) }}>Remove</button><button className="btn btn-sm" onClick={() => setRemoving(null)}>Cancel</button></span>
              : <button className="icon-btn" aria-label={`Remove ${r.name} from the class`} onClick={() => setRemoving(r.user_id)}><Trash2 size={15} /></button>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {c.roster.length > 0 && <p className="muted small">“Planned” is the share of buys with a written plan; “Reviewed” is the share of closed trades with a review. {c.assignments.length > 0 && 'A1, A2… are the assignments above, in order.'}</p>}
    </section>
  </>
}

function AssignmentEditor({ c, onAdd }: { c: TeacherClass; onAdd: (body: { kind: Kind; ref: string; note: string; due: string | null }) => Promise<void> }) {
  const [kind, setKind] = useState<Kind>('lesson')
  const [ref, setRef] = useState('')
  const [note, setNote] = useState('')
  const [dueDate, setDueDate] = useState('')
  const taken = new Set(c.assignments.filter((a) => a.kind === kind).map((a) => a.ref))
  const options = kind === 'lesson' ? lessons.map((l) => ({ id: l.id, label: l.title, group: topics.find((t) => t.id === l.path)?.name ?? '' }))
    : kind === 'test' ? topics.map((t) => ({ id: t.id, label: `${t.name} section test`, group: '' }))
    : c.challenges.map((ch) => ({ id: ch.id, label: ch.title, group: '' }))
  const groups = [...new Set(options.map((o) => o.group))]
  return <section className="card" aria-labelledby="add-assign-title">
    <h2 id="add-assign-title">Add an assignment</h2>
    <form className="assign-form" onSubmit={(e) => { e.preventDefault(); if (!ref) return; void onAdd({ kind, ref, note: note.trim(), due: dueDate || null }).then(() => { setRef(''); setNote(''); setDueDate('') }) }}>
      <label className="field">Type<select className="input" value={kind} onChange={(e) => { setKind(e.target.value as Kind); setRef('') }}><option value="lesson">Lesson</option><option value="test">Section test</option><option value="challenge">Trading challenge</option></select></label>
      <label className="field">Item<select className="input" value={ref} onChange={(e) => setRef(e.target.value)} required>
        <option value="">Choose…</option>
        {groups.map((g) => g ? <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map((o) => <option key={o.id} value={o.id} disabled={taken.has(o.id)}>{o.label}{taken.has(o.id) ? ' (assigned)' : ''}</option>)}</optgroup>
          : options.map((o) => <option key={o.id} value={o.id} disabled={taken.has(o.id)}>{o.label}{taken.has(o.id) ? ' (assigned)' : ''}</option>))}
      </select></label>
      <label className="field">Due (optional)<input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
      <label className="field assign-note">Note for students (optional)<input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. Write down one thing that surprised you" /></label>
      <button className="btn btn-primary" disabled={!ref}><Plus size={14} /> Add</button>
    </form>
  </section>
}
