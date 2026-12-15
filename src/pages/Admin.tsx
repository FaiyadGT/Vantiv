import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, Copy, KeyRound, RefreshCw, Search, ShieldCheck, X } from 'lucide-react'
import type { Auth } from '../lib/auth'
import { lessons } from '../content'
import { monthYear, reviewFor } from '../contentReview'
import { describeAgent, eventLabel, failureReason, fullTime, timeAgo, type LoginEvent } from '../lib/activity'

type AdminUser = {
  id: number; email: string; display_name: string; is_admin: boolean; disabled: boolean
  created_at: string; last_login_at: string | null; active_sessions: number; watchlist_count: number; lessons_completed: number
}
type Stats = { users: number; admins: number; disabled: number; signups_7d: number; logins_24h: number; failed_logins_24h: number; active_sessions: number }

type Props = { auth: Auth; notify: (message: string) => void }

export function Admin({ auth, notify }: Props) {
  if (auth.status === 'loading') return <div className="page"><p className="muted">Checking your session…</p></div>
  // Signed-out visitors get the admin sign-in from App before this page renders.
  if (!auth.user) return null
  if (!auth.user.is_admin) {
    return <div className="page auth-page"><section className="card auth-card">
      <span className="auth-badge"><ShieldCheck size={14} /> Admin</span>
      <h1>No admin access</h1>
      <p className="muted">You’re signed in as <b>{auth.user.email}</b>, which isn’t an admin account. Sign out and sign in with an admin account to continue.</p>
      <div className="row-gap"><button className="btn btn-primary" onClick={() => void auth.signOut()}>Sign out</button><a className="btn" href="#/overview">Back to VANTIV</a></div>
    </section></div>
  }
  return <Dashboard auth={auth} notify={notify} selfId={auth.user.id} />
}

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/admin/${path}`, { credentials: 'same-origin', ...init, headers: init?.body ? { 'Content-Type': 'application/json' } : undefined })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(typeof data?.detail === 'string' ? data.detail : 'Something went wrong. Try again.'), { status: response.status })
  return data as T
}

function Dashboard({ auth, notify, selfId }: Props & { selfId: number }) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [events, setEvents] = useState<LoginEvent[] | null>(null)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [failedOnly, setFailedOnly] = useState(false)
  const [userFilter, setUserFilter] = useState<'all' | 'admins' | 'disabled'>('all')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [resetLink, setResetLink] = useState<{ userId: number; url: string; expires_at: string } | null>(null)

  const { refresh: refreshAuth } = auth
  const onError = useCallback((err: unknown) => {
    const status = (err as { status?: number }).status
    if (status === 401 || status === 403) void refreshAuth()
    setError(err instanceof Error ? err.message : 'Something went wrong.')
  }, [refreshAuth])

  const loadEvents = useCallback(async () => {
    const params = new URLSearchParams({ limit: '100' })
    if (selectedId !== null) params.set('user_id', String(selectedId))
    if (failedOnly) params.set('failed', 'true')
    try { setEvents(await adminFetch<LoginEvent[]>(`events?${params}`)) } catch (err) { onError(err) }
  }, [selectedId, failedOnly, onError])

  const loadSummary = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const [s, u] = await Promise.all([adminFetch<Stats>('stats'), adminFetch<AdminUser[]>('users')])
      setStats(s); setUsers(u)
    } catch (err) { onError(err) } finally { setLoading(false) }
  }, [onError])

  useEffect(() => { void loadSummary() }, [loadSummary])
  // Activity reloads whenever the selected user or the failed-only filter changes.
  useEffect(() => { void loadEvents() }, [loadEvents])
  const refresh = () => { void loadSummary(); void loadEvents() }

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (users ?? []).filter((u) => (userFilter === 'all' || (userFilter === 'admins' ? u.is_admin : u.disabled))
      && (!q || u.email.includes(q) || u.display_name.toLowerCase().includes(q)))
  }, [users, query, userFilter])
  const selected = users?.find((u) => u.id === selectedId) ?? null

  async function act(path: string, init: RequestInit, message: string) {
    try {
      const updated = await adminFetch<AdminUser>(path, init)
      setUsers((list) => list?.map((u) => (u.id === updated.id ? updated : u)) ?? list)
      notify(message)
      void adminFetch<Stats>('stats').then(setStats).catch(() => {})
    } catch (err) { onError(err) }
  }
  async function createResetLink(user: AdminUser) {
    try {
      const link = await adminFetch<{ url: string; expires_at: string }>(`users/${user.id}/reset-link`, { method: 'POST' })
      setResetLink({ userId: user.id, ...link })
      notify(`Reset link created for ${user.email}.`)
    } catch (err) { onError(err) }
  }
  async function copyLink(url: string) {
    try { await navigator.clipboard.writeText(url); notify('Reset link copied.') } catch { notify('Copy failed. Select the link and copy it.') }
  }
  const patch = (user: AdminUser, body: Partial<Pick<AdminUser, 'is_admin' | 'disabled'>>, message: string) =>
    act(`users/${user.id}`, { method: 'PATCH', body: JSON.stringify(body) }, message)

  return <div className="page">
    <header className="page-head">
      <div><h1>Admin</h1><p className="page-sub">Accounts and how people sign in. Signed in as {auth.user?.email}.</p></div>
      <button className="btn" onClick={refresh} disabled={loading}><RefreshCw size={14} /> Refresh</button>
    </header>
    {error && <p className="form-error admin-error" role="alert">{error}</p>}

    <section className="stat-row" aria-label="Summary">
      <Stat label="Users" value={stats?.users} note={stats ? `${stats.admins} admin${stats.admins === 1 ? '' : 's'}${stats.disabled ? ` · ${stats.disabled} disabled` : ''}` : ''} />
      <Stat label="New this week" value={stats?.signups_7d} note="Sign-ups, last 7 days" />
      <Stat label="Sign-ins" value={stats?.logins_24h} note="Successful, last 24 h" />
      <Stat label="Failed sign-ins" value={stats?.failed_logins_24h} note="Last 24 h" />
      <Stat label="Active sessions" value={stats?.active_sessions} note="Signed-in browsers" />
    </section>

    <section className="card admin-card">
      <div className="card-head">
        <div><h2>All accounts{users ? ` (${users.length})` : ''}</h2><p className="muted small">Everyone who has created an account, newest first{shown.length !== (users?.length ?? 0) ? ` · showing ${shown.length}` : ''}.</p></div>
        <div className="segmented" role="group" aria-label="Filter accounts">
          {(['all', 'admins', 'disabled'] as const).map((f) => <button key={f} aria-pressed={userFilter === f} className={userFilter === f ? 'on' : ''} onClick={() => setUserFilter(f)}>{f === 'all' ? 'All' : f === 'admins' ? `Admins${users ? ` (${users.filter((u) => u.is_admin).length})` : ''}` : `Disabled${users ? ` (${users.filter((u) => u.disabled).length})` : ''}`}</button>)}
        </div>
        <label className="input-icon admin-search"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search email or name" aria-label="Search users" />
          {query && <button className="input-clear" aria-label="Clear search" onClick={() => setQuery('')}><X size={14} /></button>}</label>
      </div>
      <div className="table-scroll">
        <table className="table admin-table">
          <thead><tr><th>User</th><th>Joined</th><th>Last sign-in</th><th className="num">Sessions</th><th className="num">Watchlist</th><th className="num">Lessons</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {users === null ? <tr><td colSpan={7} className="muted">Loading users…</td></tr>
              : shown.length === 0 ? <tr><td colSpan={7} className="muted">{query ? `No accounts match “${query}”.` : userFilter !== 'all' ? `No ${userFilter} accounts.` : 'No accounts yet.'}</td></tr>
              : shown.map((u) => <tr key={u.id} className={u.id === selectedId ? 'selected' : ''}>
                <td><div className="user-cell"><b>{u.display_name || u.email.split('@')[0]}</b>{u.is_admin && <span className="tag">Admin</span>}{u.disabled && <span className="tag tag-down">Disabled</span>}{u.id === selfId && <span className="tag">You</span>}<span className="muted small">{u.email}</span></div></td>
                <td title={fullTime(u.created_at)}>{timeAgo(u.created_at)}</td>
                <td title={u.last_login_at ? fullTime(u.last_login_at) : undefined}>{timeAgo(u.last_login_at)}</td>
                <td className="num">{u.active_sessions}</td>
                <td className="num">{u.watchlist_count}</td>
                <td className="num">{u.lessons_completed}</td>
                <td className="actions"><button className="btn btn-sm" aria-pressed={u.id === selectedId} onClick={() => setSelectedId(u.id === selectedId ? null : u.id)}><Activity size={13} /> {u.id === selectedId ? 'Selected' : 'Manage'}</button></td>
              </tr>)}
          </tbody>
        </table>
      </div>
    </section>

    {selected && <section className="card admin-card user-panel" aria-label={`Manage ${selected.email}`}>
      <div className="card-head">
        <div><h2>{selected.display_name || selected.email}</h2><p className="muted small">{selected.email} · joined {fullTime(selected.created_at)} · last sign-in {timeAgo(selected.last_login_at).toLowerCase()}</p></div>
        <button className="icon-btn" aria-label="Close" onClick={() => setSelectedId(null)}><X size={16} /></button>
      </div>
      <div className="user-actions">
        <ConfirmButton label={`Sign out everywhere (${selected.active_sessions})`} confirm="Sign out all sessions?" disabled={selected.active_sessions === 0}
          onConfirm={() => act(`users/${selected.id}/sign-out`, { method: 'POST' }, `Signed ${selected.email} out everywhere.`)} />
        {selected.id !== selfId && (selected.disabled
          ? <button className="btn" onClick={() => void patch(selected, { disabled: false }, `${selected.email} can sign in again.`)}>Enable account</button>
          : <ConfirmButton label="Disable account" confirm="Disable and sign out?" danger onConfirm={() => patch(selected, { disabled: true }, `${selected.email} was disabled and signed out.`)} />)}
        {selected.id !== selfId && (selected.is_admin
          ? <ConfirmButton label="Remove admin access" confirm="Remove admin access?" onConfirm={() => patch(selected, { is_admin: false }, `${selected.email} is no longer an admin.`)} />
          : <ConfirmButton label="Make admin" confirm="Give full admin access?" onConfirm={() => patch(selected, { is_admin: true }, `${selected.email} is now an admin.`)} />)}
        <ConfirmButton label="Create password reset link" confirm="Create a new reset link?" disabled={selected.disabled}
          onConfirm={() => createResetLink(selected)} />
        {selected.id === selfId && <p className="muted small">You can’t disable your own account or remove your own admin access.</p>}
      </div>
      {resetLink?.userId === selected.id && <div className="notice reset-notice">
        <p><KeyRound size={14} /> <b>One-time reset link for {selected.email}.</b> Send it to them privately. It works once and expires {fullTime(resetLink.expires_at)}. Creating another link cancels this one.</p>
        <div className="reset-link">
          <input className="input" readOnly value={resetLink.url} onFocus={(e) => e.currentTarget.select()} aria-label="Reset link" />
          <button className="btn" onClick={() => void copyLink(resetLink.url)}><Copy size={14} /> Copy</button>
        </div>
      </div>}
    </section>}

    <section className="card admin-card">
      <div className="card-head">
        <div><h2>Sign-in activity</h2><p className="muted small">{selected ? `Showing ${selected.email}` : 'All accounts'} · newest first</p></div>
        <div className="row-gap">
          {selected && <button className="btn btn-sm" onClick={() => setSelectedId(null)}>Show everyone</button>}
          <div className="segmented" role="radiogroup" aria-label="Filter activity">
            <button role="radio" aria-checked={!failedOnly} className={!failedOnly ? 'on' : ''} onClick={() => setFailedOnly(false)}>All</button>
            <button role="radio" aria-checked={failedOnly} className={failedOnly ? 'on' : ''} onClick={() => setFailedOnly(true)}>Failed only</button>
          </div>
        </div>
      </div>
      <div className="table-scroll">
        <table className="table admin-table events-table">
          <thead><tr><th>When</th><th>Account</th><th>Event</th><th>Device</th><th>IP address</th></tr></thead>
          <tbody>
            {events === null ? <tr><td colSpan={5} className="muted">Loading activity…</td></tr>
              : events.length === 0 ? <tr><td colSpan={5} className="muted">{failedOnly ? 'No failed sign-ins.' : 'No activity yet.'}</td></tr>
              : events.map((e) => <tr key={e.id} className={e.success ? '' : 'failed'}>
                <td title={fullTime(e.created_at)}>{timeAgo(e.created_at)}</td>
                <td>{e.user_id !== null && !selected ? <button className="link-btn" onClick={() => setSelectedId(e.user_id)}>{e.email}</button> : e.email}</td>
                <td><span className={`event ${e.success ? '' : 'event-failed'}`}>{e.success ? null : <X size={12} strokeWidth={3} />}{eventLabel(e)}</span>{!e.success && e.detail && <span className="muted small"> · {failureReason(e.detail)}</span>}</td>
                <td title={e.user_agent}>{describeAgent(e.user_agent)}</td>
                <td className="mono">{e.ip || '—'}</td>
              </tr>)}
          </tbody>
        </table>
      </div>
    </section>
    <ContentReview />
  </div>
}

/** Every lesson with when it was last updated and when it's due for another look. Time-sensitive lessons come first. */
function ContentReview() {
  const rows = lessons.map((l) => ({ l, r: reviewFor(l.id) })).sort((a, b) => Number(b.r.overdue) - Number(a.r.overdue) || Number(b.r.timeSensitive) - Number(a.r.timeSensitive) || +a.r.due - +b.r.due)
  const overdue = rows.filter((x) => x.r.overdue).length
  return <section className="card flush">
    <div className="card-head pad"><h2>Content review</h2><span className="muted small">{overdue ? `${overdue} lesson${overdue === 1 ? '' : 's'} due for review` : 'Nothing due'} · time-sensitive lessons every 6 months, others every 2 years · dates live in src/contentReview.ts</span></div>
    <div className="table-scroll"><table className="table compact">
      <thead><tr><th>Lesson</th><th>What can change</th><th className="num">Updated</th><th className="num">Review by</th><th className="num">Sources</th></tr></thead>
      <tbody>{rows.map(({ l, r }) => <tr key={l.id}>
        <td><a className="link-cell" href={`#/learn/${l.id}`}><b>{l.title}</b></a></td>
        <td className="muted small">{r.changes ?? '—'}</td>
        <td className="num">{monthYear(new Date(`${r.updated}T00:00:00`))}</td>
        <td className="num">{r.overdue ? <span className="tag tag-down">Overdue</span> : monthYear(r.due)}</td>
        <td className="num">{l.sources.length}</td>
      </tr>)}</tbody>
    </table></div>
  </section>
}

function Stat({ label, value, note }: { label: string; value?: number; note: string }) {
  return <div className="card stat"><span className="stat-label">{label}</span><b className="stat-value">{value ?? '—'}</b><span className="muted small">{note}</span></div>
}

function ConfirmButton({ label, confirm, onConfirm, danger, disabled }: { label: string; confirm: string; onConfirm: () => Promise<void> | void; danger?: boolean; disabled?: boolean }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!asking) return <button className={`btn ${danger ? 'btn-danger-outline' : ''}`} disabled={disabled} onClick={() => setAsking(true)}>{label}</button>
  return <span className="confirm-group">
    <span className="small">{confirm}</span>
    <button className={`btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy} onClick={async () => { setBusy(true); await onConfirm(); setBusy(false); setAsking(false) }}>Yes</button>
    <button className="btn btn-sm" onClick={() => setAsking(false)}>Cancel</button>
  </span>
}
