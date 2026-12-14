import { useState } from 'react'
import { ArrowRight, BookOpen, Eye, EyeOff, KeyRound, Lock, Mail, Moon, RefreshCw, ShieldCheck, Sun, User } from 'lucide-react'
import { Sparkline } from '../components/Chart'
import { lessons, topics } from '../content'
import type { Auth } from '../lib/auth'
import { navigate, type Route } from '../lib/hooks'
import { fmtPct, fmtPrice, indices, quote, ranges, series, stocks } from '../lib/market'

type Props = {
  auth: Auth
  route: Route
  notify: (message: string) => void
  theme: 'light' | 'dark'
  onToggleTheme: () => void
}

/** Full-screen sign-in shown to anyone who isn't signed in. Nothing else in the app renders until they are. */
export function Login({ auth, route, notify, theme, onToggleTheme }: Props) {
  const admin = route.page === 'admin'
  const [mode, setMode] = useState<'signin' | 'signup'>(route.page === 'signup' ? 'signup' : 'signin')
  const signup = !admin && mode === 'signup'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const unavailable = auth.status === 'unavailable'

  function switchMode(next: 'signin' | 'signup') {
    setMode(next); setError(''); setPassword('')
    if (route.page === 'signin' || route.page === 'signup') navigate(next, undefined, { replace: true })
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    const result = signup ? await auth.signUp(email, password, name.trim()) : await auth.signIn(email, password)
    setBusy(false)
    if (!result.ok) { setError(result.message); return }
    notify(signup ? 'Account created. Welcome to VANTIV.' : 'Signed in.')
    // Keep deep links (e.g. a lesson) but send people on the sign-in routes to the overview.
    if (route.page === 'signin' || route.page === 'signup') navigate('overview', undefined, { replace: true })
  }

  const title = admin ? 'Admin sign in' : signup ? 'Create your account' : 'Welcome back'
  const subtitle = admin ? 'For VANTIV administrators. Admin accounts are created by the site owner.'
    : signup ? 'It takes a minute. Your watchlist and name are saved to your account.'
    : 'Sign in to see your watchlist, charts and lessons.'

  return <div className="login">
    <aside className="login-aside">
      <div className="login-glow" aria-hidden="true" />
      <div className="login-brand"><Logo /> VANTIV</div>
      <div className="login-pitch">
        <h1>Follow the market.<br /><span>Learn how it works.</span></h1>
        <p>A watchlist and charts for the stocks you care about, next to {lessons.length} short lessons and {topics.length} section tests, from what a share is to how options are priced.</p>
      </div>
      <Preview />
      <div className="login-foot">
        <span><Lock size={12} /> Passwords hashed, sessions revocable</span>
        <span>General education, not investment advice.</span>
      </div>
    </aside>

    <main className="login-main">
      <div className="login-top">
        <div className="login-brand mobile-only"><Logo /> VANTIV</div>
        <button className="icon-btn" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={onToggleTheme}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
      </div>

      <div className="login-panel">
        <div className="login-mark">{admin ? <ShieldCheck size={20} /> : <Logo />}</div>
        {admin && <span className="auth-badge"><ShieldCheck size={14} /> Admin</span>}
        <h2>{title}</h2>
        <p className="login-sub">{subtitle}</p>

        {!admin && <div className="login-tabs" role="tablist" aria-label="Account">
          <button role="tab" aria-selected={!signup} className={!signup ? 'on' : ''} onClick={() => switchMode('signin')}>Sign in</button>
          <button role="tab" aria-selected={signup} className={signup ? 'on' : ''} onClick={() => switchMode('signup')}>Create account</button>
        </div>}

        {unavailable && <div className="notice" role="status">
          <p><b>Can’t reach VANTIV right now.</b> {auth.problem || 'The service isn’t responding, so signing in is unavailable. Check that the API is running, then try again.'}</p>
          <button type="button" className="btn btn-sm" onClick={() => void auth.refresh()}><RefreshCw size={13} /> Try again</button>
        </div>}

        <form className="auth-form" onSubmit={submit} noValidate>
          {signup && <label className="field"><span>Name <span className="muted">optional</span></span>
            <span className="input-icon"><User size={16} />
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" placeholder="How should we greet you?" />
            </span>
          </label>}
          <label className="field">{admin ? 'Admin email' : 'Email'}
            <span className="input-icon"><Mail size={16} />
              <input className="input" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} autoComplete={admin ? 'username' : 'email'}
                required autoFocus maxLength={254} placeholder="you@example.com" aria-invalid={Boolean(error)} />
            </span>
          </label>
          <label className="field">Password
            <span className="password-field input-icon"><KeyRound size={16} />
              <input className="input" type={show ? 'text' : 'password'} value={password} onChange={(e) => { setPassword(e.target.value); setError('') }}
                autoComplete={signup ? 'new-password' : 'current-password'} required maxLength={128} placeholder={signup ? 'At least 8 characters' : 'Your password'}
                aria-invalid={Boolean(error)} aria-describedby={signup ? 'password-hint' : undefined} />
              <button type="button" className="icon-btn" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((v) => !v)}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </span>
            {signup && <span id="password-hint" className={`form-hint ${password && password.length < 8 ? 'warn' : ''}`}>A short phrase is easier to remember than random symbols.</span>}
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary auth-submit" disabled={busy || unavailable || !email || !password || (signup && password.length < 8)}>
            {busy ? <><span className="spinner" aria-hidden="true" />{signup ? 'Creating account…' : 'Signing in…'}</> : <>{admin ? 'Sign in to admin' : signup ? 'Create account' : 'Sign in'} <ArrowRight size={15} /></>}
          </button>
        </form>

        <p className="login-alt">{admin
          ? <>Not an admin? <a href="#/signin">Go to the regular sign-in</a></>
          : <>Administrator? <a href="#/admin">Admin sign in</a></>}</p>
      </div>
      <p className="login-legal">VANTIV is for learning. The preview uses sample data; after sign-in, prices come from live market data and may be delayed.</p>
    </main>
  </div>
}

/** A small, static picture of the app: chart, watchlist and a lesson. All sample data, labelled as such. */
function Preview() {
  const spx = indices[0]
  const s = series(spx, '3M')
  const W = 440, H = 132
  const values = s.points.map((p) => p.v)
  const min = Math.min(...values), max = Math.max(...values)
  const xy = values.map((v, i) => [(i / (values.length - 1)) * W, 6 + (1 - (v - min) / (max - min || 1)) * (H - 12)] as const)
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')
  const area = `${line}L${W},${H}L0,${H}Z`
  const picks = stocks.slice(0, 3).map((inst) => ({ inst, q: quote(inst) }))
  const lesson = lessons.find((l) => l.id === 'dcf') ?? lessons[0]
  return <div className="preview" aria-label="Preview of VANTIV with sample data">
    <div className="preview-chart">
      <div className="preview-head">
        <div>
          <span className="preview-label">{spx.name} <em>Sample data</em></span>
          <b>{fmtPrice(spx, s.last)}</b>
          <span className={`preview-pct ${s.up ? 'up' : 'down'}`}>{fmtPct(s.pct)} past 3 months</span>
        </div>
        <div className="preview-ranges" aria-hidden="true">{ranges.slice(1, 5).map((r) => <span key={r} className={r === '3M' ? 'on' : ''}>{r}</span>)}</div>
      </div>
      <svg className={`preview-svg ${s.up ? 'up' : 'down'}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="preview-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".22" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} />)}
        <path className="area" d={area} fill="url(#preview-fill)" />
        <path className="stroke" d={line} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
    <div className="preview-row">
      <div className="preview-card">
        <span className="preview-label">Watchlist</span>
        {picks.map(({ inst, q }) => <div key={inst.symbol} className="preview-stock">
          <b>{inst.symbol}</b>
          <Sparkline points={q.points} width={56} height={18} />
          <span className={q.up ? 'up' : 'down'}>{fmtPct(q.pct)}</span>
        </div>)}
      </div>
      <div className="preview-card">
        <span className="preview-label"><BookOpen size={12} /> Next lesson</span>
        <b className="preview-lesson">{lesson.title}</b>
        <span className="preview-meta">{lesson.level} · {lesson.minutes} min · quiz</span>
      </div>
    </div>
  </div>
}

/** Splash shown while checking whether a session exists, so the sign-in screen doesn't flash. */
export function Splash() {
  return <div className="splash" role="status" aria-label="Loading"><Logo /><span className="splash-bar" /></div>
}

function Logo() {
  return <svg className="logo" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><rect width="22" height="22" rx="5" /><path d="M6 7l5 9 5-9" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
}
