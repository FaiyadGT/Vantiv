import { NotificationsCard } from '../components/NotificationsCard'
import { useEffect, useState } from 'react'
import { ExternalLink, LogOut, Monitor, Moon, RefreshCw, Sun } from 'lucide-react'
import { initials, type Auth } from '../lib/auth'
import { describeAgent, eventLabel, failureReason, fullTime, parseUtc, timeAgo, type LoginEvent } from '../lib/activity'
import { navigate, type Health, type StorageMode, type ThemePref } from '../lib/hooks'
import { ago, sourceName, storeSummary, useSourcePref, useStoreVersion, type Source, type SourcePref } from '../lib/marketData'
import type { SyncStatus } from '../lib/progress'
import { YourData } from '../components/YourData'

type Props = {
  auth: Auth
  notify: (message: string) => void
  theme: ThemePref
  onTheme: (pref: ThemePref) => void
  onSource: (source: SourcePref) => void
  progressStatus: SyncStatus
  displayName: string
  onDisplayName: (name: string) => void
  health: Health
  onRecheck: () => void
  storage: StorageMode
  completedCount: number
  onResetProgress: () => void
}

const themeOptions: { id: ThemePref; label: string; icon: typeof Sun }[] = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
]

const stateText = { checking: 'Checking…', online: 'Connected', degraded: 'Partially available', offline: 'Not reachable' }

export function Settings({ auth, notify, theme, onTheme, onSource, progressStatus, displayName, onDisplayName, health, onRecheck, storage, completedCount, onResetProgress }: Props) {
  const [name, setName] = useState(displayName)
  const [confirmReset, setConfirmReset] = useState(false)
  useEffect(() => setName(displayName), [displayName])
  const signedIn = auth.status === 'signed-in' && auth.user

  return <div className="page narrow">
    <header className="page-head"><div><h1>Settings</h1><p className="page-sub">Everything here is saved to your account: name, watchlist, learning progress, quiz scores and preferences.</p></div></header>

    <AccountSection auth={auth} notify={notify} />

    <section className="card settings-section">
      <div className="settings-row">
        <div><h2>Theme</h2><p>System follows your device setting.</p></div>
        <div className="segmented" role="radiogroup" aria-label="Theme">
          {themeOptions.map(({ id, label, icon: Icon }) => <button key={id} role="radio" aria-checked={theme === id} className={theme === id ? 'on' : ''} onClick={() => onTheme(id)}><Icon size={14} /> {label}</button>)}
        </div>
      </div>
      <form className="settings-row" onSubmit={(e) => { e.preventDefault(); onDisplayName(name.trim()) }}>
        <div><h2>Display name</h2><p>Used in the Overview greeting{signedIn ? ' and saved to your account' : ''}. Leave blank for none.</p></div>
        <div className="row-gap">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Your name" aria-label="Display name" />
          <button className="btn" type="submit" disabled={name.trim() === displayName}>Save</button>
        </div>
      </form>
    </section>

    <MarketSourceSection notify={notify} onSource={onSource} />

    <section className="card settings-section">
      <div className="settings-row">
        <div>
          <h2>API connection</h2>
          <p><span className={`status-dot ${health.state}`} /> {stateText[health.state]}{health.checkedAt && health.state !== 'checking' && <span className="muted"> · checked {health.checkedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>}</p>
          {Object.keys(health.services).length > 0 && <ul className="service-list">{Object.entries(health.services).map(([service, status]) => <li key={service}><span className={`status-dot ${status === 'ok' ? 'online' : 'offline'}`} /> {service}<span className="muted"> {status === 'ok' ? 'ok' : 'unavailable'}</span></li>)}</ul>}
        </div>
        <div className="row-gap">
          <button className="btn" onClick={onRecheck} disabled={health.state === 'checking'}><RefreshCw size={14} /> Recheck</button>
          <a className="btn" href="/api/docs" target="_blank" rel="noreferrer">API docs <ExternalLink size={13} /></a>
        </div>
      </div>
      <div className="settings-row">
        <div><h2>Watchlist storage</h2><p>{storage === 'api' ? 'Saved to your account.' : storage === 'loading' ? 'Loading…'
          : signedIn ? 'The API stopped responding, so changes are saved in this browser for now.'
          : auth.status === 'unavailable' ? 'The API is offline, so your watchlist is saved in this browser.'
          : 'Saved in this browser. Sign in to keep it with your account.'}</p></div>
      </div>
    </section>

    {signedIn && !signedIn.is_demo && <NotificationsCard notify={notify} />}
    {signedIn && <YourData notify={notify} />}

    <section className="card settings-section">
      <div className="settings-row">
        <div><h2>Learning progress</h2><p>{completedCount} {completedCount === 1 ? 'lesson' : 'lessons'} complete, with quiz and section test scores. {progressStatus === 'offline' ? 'Can’t reach the server right now; changes are kept in this browser and saved when it’s back.' : progressStatus === 'saving' ? 'Saving…' : progressStatus === 'loading' ? 'Loading…' : 'Saved to your account.'}</p></div>
        {confirmReset
          ? <div className="row-gap"><button className="btn btn-danger" onClick={() => { onResetProgress(); setConfirmReset(false) }}>Yes, reset</button><button className="btn" onClick={() => setConfirmReset(false)}>Cancel</button></div>
          : <button className="btn" disabled={completedCount === 0} onClick={() => setConfirmReset(true)}>Reset progress</button>}
      </div>
    </section>
  </div>
}

function RecentActivity({ userId }: { userId: number }) {
  const [events, setEvents] = useState<LoginEvent[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetch('/api/auth/activity', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((rows: LoginEvent[]) => { if (!cancelled) setEvents(rows) })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [userId])

  return <div className="settings-row activity-row">
    <div>
      <h2>Recent sign-ins</h2>
      <p>Where and when your account was used. If something looks unfamiliar, change your password.</p>
    </div>
    {failed ? <p className="muted small">Couldn’t load your activity.</p>
      : events === null ? <p className="muted small">Loading…</p>
      : <ul className="activity-list">{events.slice(0, 8).map((e) => <li key={e.id} className={e.success ? '' : 'failed'}>
        <span>{eventLabel(e)}{!e.success && e.detail ? ` · ${failureReason(e.detail)}` : ''}</span>
        <span className="muted">{describeAgent(e.user_agent)} · {e.ip || 'unknown IP'}</span>
        <span className="muted" title={fullTime(e.created_at)}>{timeAgo(e.created_at)}</span>
      </li>)}</ul>}
  </div>
}

function AccountSection({ auth, notify }: { auth: Auth; notify: (message: string) => void }) {
  const [panel, setPanel] = useState<'none' | 'password' | 'delete'>('none')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const close = () => { setPanel('none'); setCurrent(''); setNext(''); setError('') }

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    const result = await auth.changePassword(current, next)
    setBusy(false)
    if (!result.ok) { setError(result.message); return }
    close(); notify('Password changed. Other browsers have been signed out.')
  }

  async function submitDelete(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    const result = await auth.deleteAccount(current)
    setBusy(false)
    if (!result.ok) { setError(result.message); return }
    close(); notify('Your account and its saved data were deleted.'); navigate('overview')
  }

  async function signOut() {
    const result = await auth.signOut()
    notify(!result.ok ? result.message : auth.user?.is_demo ? 'Demo closed and its data deleted.' : 'Signed out.')
  }

  if (auth.status === 'loading') return <section className="card settings-section"><div className="settings-row"><div><h2>Account</h2><p>Checking…</p></div></div></section>

  // Settings only renders for signed-in users; App shows the sign-in screen otherwise.
  if (!auth.user) return null

  const user = auth.user
  return <section className="card settings-section" id="account">
    <div className="settings-row">
      <div className="account-id"><span className="avatar lg" aria-hidden="true">{initials(user.display_name || user.email)}</span>
        <div><h2>{user.display_name || 'Account'}{user.is_admin && <a className="tag tag-link" href="#/admin">Admin</a>}</h2><p>{user.is_demo ? 'Demo account · deleted when you leave, or after a day' : <>{user.email} · member since {parseUtc(user.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</>}</p></div></div>
      <button className="btn" onClick={() => void signOut()}><LogOut size={14} /> {user.is_demo ? 'Leave the demo' : 'Sign out'}</button>
    </div>

    {!user.is_demo && <>
    <div className="settings-row">
      <div><h2>Password</h2><p>Changing it signs you out everywhere else.</p></div>
      {panel !== 'password' && <button className="btn" onClick={() => { close(); setPanel('password') }}>Change password</button>}
    </div>
    {panel === 'password' && <form className="settings-form" onSubmit={submitPassword}>
      <label className="field">Current password<input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => { setCurrent(e.target.value); setError('') }} required autoFocus maxLength={128} /></label>
      <label className="field">New password<input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => { setNext(e.target.value); setError('') }} required minLength={8} maxLength={128} />
        <span className="form-hint">At least 8 characters.</span></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="row-gap"><button className="btn btn-primary" type="submit" disabled={busy || !current || next.length < 8}>{busy ? 'Saving…' : 'Update password'}</button><button type="button" className="btn" onClick={close}>Cancel</button></div>
    </form>}

    <RecentActivity userId={user.id} />

    <div className="settings-row">
      <div><h2>Delete account</h2><p>Permanently removes your account with its watchlist, learning progress, quiz scores, preferences, paper trades, journal, alerts and backups. Download your data first if you want a copy.</p></div>
      {panel !== 'delete' && <button className="btn btn-danger-outline" onClick={() => { close(); setPanel('delete') }}>Delete account</button>}
    </div>
    {panel === 'delete' && <form className="settings-form" onSubmit={submitDelete}>
      <label className="field">Enter your password to confirm<input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => { setCurrent(e.target.value); setError('') }} required autoFocus maxLength={128} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="row-gap"><button className="btn btn-danger" type="submit" disabled={busy || !current}>{busy ? 'Deleting…' : 'Delete my account'}</button><button type="button" className="btn" onClick={close}>Cancel</button></div>
    </form>}
    </>}
  </section>
}

type ProviderStatus = { last_ok: number | null; last_error: number | null; error: string; ok_count: number; error_count: number }
type ProviderInfo = { id: string; name: string; note: string; available: boolean; status?: ProviderStatus | null }

function MarketSourceSection({ notify, onSource }: { notify: (message: string) => void; onSource: (source: SourcePref) => void }) {
  const [pref] = useSourcePref()
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null)
  const [checking, setChecking] = useState(false)
  const loadProviders = () => {
    setChecking(true)
    return fetch('/api/market/providers').then((r) => (r.ok ? r.json() : null)).then((body) => { if (body) setProviders(body.providers) }).catch(() => undefined).finally(() => setChecking(false))
  }
  useEffect(() => { void loadProviders() }, [])
  const options: { id: SourcePref; name: string; note: string; available: boolean }[] = [
    { id: 'auto', name: 'Automatic', note: 'Use the first provider that works, starting with Yahoo Finance. Recommended.', available: true },
    ...(providers ?? []).map((p) => ({ id: p.id as SourcePref, name: p.name, note: p.available ? p.note : `${p.note} Not set up on this server.`, available: p.available })),
    { id: 'sample', name: 'Sample data', note: 'Generated prices for practice. Nothing is fetched.', available: true },
  ]
  return <section className="card settings-section">
    <div className="settings-row stack">
      <div><h2>Market data source</h2><p>Where prices and charts come from. Live prices may be delayed and are for learning, not trading. If the chosen source fails, built-in sample data is shown and labelled.</p></div>
      <div className="source-list" role="radiogroup" aria-label="Market data source">
        {options.map((o) => <label key={o.id} className={`source-option ${pref === o.id ? 'on' : ''} ${o.available ? '' : 'off'}`}>
          <input type="radio" name="market-source" checked={pref === o.id} disabled={!o.available} onChange={() => { onSource(o.id); notify(`Market data: ${o.name}.`) }} />
          <div><b>{o.name}</b><span>{o.note}</span></div>
        </label>)}
        {!providers && <span className="muted small">Checking which providers are set up…</span>}
      </div>
    </div>
    <DataStatus providers={providers} checking={checking} onRecheck={() => void loadProviders()} />
  </section>
}

function providerLine(p: ProviderInfo) {
  if (!p.available) return { state: 'off', text: 'Not set up on this server' }
  const s = p.status
  if (!s || (!s.last_ok && !s.last_error)) return { state: 'idle', text: 'No requests yet on this server' }
  if (s.last_error && (!s.last_ok || s.last_error > s.last_ok)) {
    const limited = /rate limit|429/i.test(s.error)
    return { state: limited ? 'limited' : 'failing', text: `${limited ? 'Rate-limited' : 'Failing'} · ${s.error} (${ago(s.last_error)})${s.last_ok ? ` · last worked ${ago(s.last_ok)}` : ''}` }
  }
  return { state: 'ok', text: `Working · last fetch ${ago(s.last_ok!)}${s.error_count ? ` · ${s.error_count} error${s.error_count === 1 ? '' : 's'} earlier` : ''}` }
}

/** Which providers are answering, and how current the prices on screen are. */
function DataStatus({ providers, checking, onRecheck }: { providers: ProviderInfo[] | null; checking: boolean; onRecheck: () => void }) {
  useStoreVersion()
  const { counts, bySource } = storeSummary()
  const loaded = counts.live + counts.delayed + counts.closed + counts.sample
  const parts = [counts.live && `${counts.live} live`, counts.closed && `${counts.closed} at the last close`, counts.delayed && `${counts.delayed} delayed`, counts.sample && `${counts.sample} sample`, counts.error && `${counts.error} unavailable`].filter(Boolean)
  return <div className="data-status">
    <div className="card-head"><h3>Provider status</h3><button className="btn btn-sm" onClick={onRecheck} disabled={checking}><RefreshCw size={13} /> {checking ? 'Checking…' : 'Recheck'}</button></div>
    <ul className="provider-status">
      {(providers ?? []).map((p) => { const line = providerLine(p); return <li key={p.id}><span className={`status-dot ${line.state === 'ok' ? 'online' : line.state === 'idle' || line.state === 'off' ? 'idle' : line.state === 'limited' ? 'degraded' : 'offline'}`} aria-hidden="true" /><b>{p.name}</b><span className="muted">{line.text}</span></li> })}
    </ul>
    <p className="muted small">{loaded ? `Quotes loaded in this tab: ${parts.join(', ')}${Object.keys(bySource).length ? ` (${Object.entries(bySource).map(([s, n]) => `${sourceName[s as Source]} ${n}`).join(', ')})` : ''}.` : 'No quotes loaded in this tab yet.'} Status comes from the server that answered; on Vercel each server instance keeps its own record, so it resets from time to time.</p>
  </div>
}
