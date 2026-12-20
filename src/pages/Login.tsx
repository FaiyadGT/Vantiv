import { useEffect, useState } from 'react'
import { Logo } from '../components/Logo'
import { ArrowLeft, ArrowRight, CircleCheck, CirclePlay, Eye, EyeOff, KeyRound, Lock, Mail, Moon, RefreshCw, ShieldCheck, Sun, User } from 'lucide-react'
import { LoginBackdrop } from '../components/LoginBackdrop'
import { LoginShowcase, LoginTape, useMotion } from '../components/LoginShowcase'
import { lessons, topics } from '../content'
import { marketStatus } from '../lib/market'
import type { Auth } from '../lib/auth'
import { navigate, type Route } from '../lib/hooks'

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
  const [forgot, setForgot] = useState(false)
  const [mode, setMode] = useState<'signin' | 'signup'>(route.page === 'signup' ? 'signup' : 'signin')
  // Leaving the demo lands here with the sign-up route while this screen is already showing.
  useEffect(() => { if (route.page === 'signup' || route.page === 'signin') setMode(route.page) }, [route.page])
  const signup = !admin && mode === 'signup'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const unavailable = auth.status === 'unavailable'
  const [starting, setStarting] = useState(false)
  const motion = useMotion()

  async function tryDemo() {
    setStarting(true); setError('')
    const result = await auth.startDemo()
    if (!result.ok) { setStarting(false); setError(result.message); return }
    if (route.page === 'signin' || route.page === 'signup') navigate('overview', undefined, { replace: true })
  }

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
    : signup && name.trim() ? `Nice to meet you, ${name.trim().split(/\s+/)[0]}. Your watchlist and progress will be saved here.`
    : signup ? 'It takes a minute. Your watchlist and name are saved to your account.'
    : 'Sign in to see your watchlist, charts and lessons.'

  return <div className="login">
    <LoginBackdrop motion={motion} />
    <LoginTape motion={motion} />
    <aside className="login-aside">
      <div className="login-brand"><Logo /> VANTIV</div>
      <LoginShowcase motion={motion} />
      <div className="login-foot">
        <span><Lock size={12} /> Passwords hashed, sessions revocable</span>
        <span>{lessons.length} lessons, {topics.length} section tests. General education, not investment advice.</span>
      </div>
    </aside>

    <main className="login-main">
      <div className="login-top">
        <div className="login-brand mobile-only"><Logo /> VANTIV</div>
        <MarketChip />
        <button className="icon-btn" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={onToggleTheme}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
      </div>

      {route.page === 'reset' ? <ResetPanel auth={auth} token={route.param ?? ''} notify={notify} />
      : forgot ? <ForgotPanel auth={auth} initialEmail={email} onBack={() => setForgot(false)} />
      : <div className="login-panel">
        {admin && <span className="auth-badge"><ShieldCheck size={14} /> Admin</span>}
        <h2 key={title} className="login-title">{title}</h2>
        <p className="login-sub">{subtitle}</p>

        {!admin && <div className={`login-tabs ${signup ? 'second' : ''}`} role="tablist" aria-label="Account">
          <button role="tab" aria-selected={!signup} className={!signup ? 'on' : ''} onClick={() => switchMode('signin')}>Sign in</button>
          <button role="tab" aria-selected={signup} className={signup ? 'on' : ''} onClick={() => switchMode('signup')}>Create account</button>
        </div>}

        {unavailable && <div className="notice" role="status">
          <p><b>Can’t reach VANTIV right now.</b> {auth.problem || 'The service isn’t responding, so signing in is unavailable. Check that the API is running, then try again.'}</p>
          <button type="button" className="btn btn-sm" onClick={() => void auth.refresh()}><RefreshCw size={13} /> Try again</button>
        </div>}

        {!admin && <div className="demo-start">
          <button type="button" className="btn demo-btn" onClick={() => void tryDemo()} disabled={busy || starting || unavailable} aria-describedby="demo-hint">
            {starting ? <><span className="spinner" aria-hidden="true" />Setting up your demo…</> : <><CirclePlay size={16} /> Try the demo <ArrowRight className="demo-arrow" size={15} /></>}
          </button>
          <p id="demo-hint" className="form-hint">No sign-up. Opens a sample account with trades, a journal and a watchlist.</p>
          <div className="login-or" aria-hidden="true"><span>or use your email</span></div>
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
          <label className="field"><span className="field-row">Password{!signup && <button type="button" className="field-link" onClick={() => { setForgot(true); setError('') }}>Forgot password?</button>}</span>
            <span className="password-field input-icon"><KeyRound size={16} />
              <input className="input" type={show ? 'text' : 'password'} value={password} onChange={(e) => { setPassword(e.target.value); setError('') }}
                autoComplete={signup ? 'new-password' : 'current-password'} required maxLength={128} placeholder={signup ? 'At least 8 characters' : 'Your password'}
                aria-invalid={Boolean(error)} aria-describedby={signup ? 'password-hint' : undefined} />
              <button type="button" className="icon-btn" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((v) => !v)}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </span>
            {signup && <span className={`pass-meter ${password.length >= 8 ? 'ok' : ''}`} aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, password.length / 8)})` }} /></span>}
            {signup && <span id="password-hint" className={`form-hint ${password && password.length < 8 ? 'warn' : ''}`}>{password.length >= 8 ? <><CircleCheck size={13} /> Long enough.</> : password ? `${8 - password.length} more ${password.length === 7 ? 'character' : 'characters'} to go.` : 'A short phrase is easier to remember than random symbols.'}</span>}
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary auth-submit" disabled={busy || starting || unavailable || !email || !password || (signup && password.length < 8)}>
            {busy ? <><span className="spinner" aria-hidden="true" />{signup ? 'Creating account…' : 'Signing in…'}</> : <>{admin ? 'Sign in to admin' : signup ? 'Create account' : 'Sign in'} <ArrowRight size={15} /></>}
          </button>
        </form>

        <p className="login-alt">{admin
          ? <>Not an admin? <a href="#/signin">Go to the regular sign-in</a></>
          : <>Administrator? <a href="#/admin">Admin sign in</a></>}</p>
      </div>}
      <p className="login-legal">VANTIV is for learning. Prices come from live market data and may be delayed.</p>
    </main>
  </div>
}

/** Whether the US market is open right now. */
function MarketChip() {
  const [market, setMarket] = useState(marketStatus)
  useEffect(() => { const id = window.setInterval(() => setMarket(marketStatus()), 30_000); return () => window.clearInterval(id) }, [])
  return <span className={`login-market ${market.open ? 'open' : ''}`}><i aria-hidden="true" /><b>{market.label}</b><span>{market.detail}</span></span>
}

/** Ask for a reset email, or explain how to get a reset link when email isn't set up. */
function ForgotPanel({ auth, initialEmail, onBack }: { auth: Auth; initialEmail: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ message: string; email?: boolean } | null>(null)
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    const result = await auth.forgotPassword(email)
    setBusy(false)
    if (result.ok) setDone({ message: result.message, email: result.email })
    else setError(result.message)
  }
  return <div className="login-panel">
    <div className="login-mark"><KeyRound size={20} /></div>
    <h2>Reset your password</h2>
    <p className="login-sub">Enter your account email and we’ll send you a link to choose a new password.</p>
    {done
      ? <div className={`notice ${done.email ? 'ok' : ''}`} role="status"><p>{done.email ? <><CircleCheck size={15} /> </> : null}{done.message}</p></div>
      : <form className="auth-form" onSubmit={submit} noValidate>
        <label className="field">Email
          <span className="input-icon"><Mail size={16} />
            <input className="input" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} autoComplete="email" required autoFocus maxLength={254} placeholder="you@example.com" />
          </span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary auth-submit" disabled={busy || !email}>
          {busy ? <><span className="spinner" aria-hidden="true" />Sending…</> : <>Send reset link <ArrowRight size={15} /></>}
        </button>
      </form>}
    <p className="login-alt"><button type="button" className="link-btn" onClick={onBack}><ArrowLeft size={13} /> Back to sign in</button></p>
  </div>
}

/** Opened from a reset link (#/reset/<token>): choose a new password, then you're signed in. */
function ResetPanel({ auth, token, notify }: { auth: Auth; token: string; notify: (message: string) => void }) {
  const [check, setCheck] = useState<{ valid: boolean; email?: string } | null | undefined>(undefined)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { checkReset } = auth
  useEffect(() => { let live = true; void checkReset(token).then((r) => { if (live) setCheck(r) }); return () => { live = false } }, [checkReset, token])
  const mismatch = confirm.length > 0 && confirm !== password
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (password !== confirm) { setError('The passwords don’t match.'); return }
    setBusy(true); setError('')
    const result = await auth.resetPassword(token, password)
    setBusy(false)
    if (!result.ok) { setError(result.message); return }
    notify('Password changed. You’re signed in, and other devices were signed out.')
    navigate('overview', undefined, { replace: true })
  }
  return <div className="login-panel">
    <div className="login-mark"><KeyRound size={20} /></div>
    <h2>Choose a new password</h2>
    {check === undefined ? <p className="login-sub">Checking your reset link…</p>
      : check === null ? <><p className="login-sub">VANTIV can’t be reached right now, so the link can’t be checked.</p><button className="btn" onClick={() => setCheck(undefined)}><RefreshCw size={13} /> Try again</button></>
      : !check.valid ? <><p className="login-sub">This reset link has expired or was already used. Links work once, for a limited time.</p>
        <a className="btn btn-primary auth-submit" href="#/signin">Back to sign in</a></>
      : <>
        <p className="login-sub">For <b>{check.email}</b>. Setting a new password signs you out on every other device.</p>
        <form className="auth-form" onSubmit={submit} noValidate>
          <input type="email" value={check.email} autoComplete="username" readOnly hidden />
          <label className="field">New password
            <span className="password-field input-icon"><KeyRound size={16} />
              <input className="input" type={show ? 'text' : 'password'} value={password} onChange={(e) => { setPassword(e.target.value); setError('') }} autoComplete="new-password" required autoFocus maxLength={128} placeholder="At least 8 characters" />
              <button type="button" className="icon-btn" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((v) => !v)}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </span>
            <span className={`form-hint ${password && password.length < 8 ? 'warn' : ''}`}>At least 8 characters.</span>
          </label>
          <label className="field">Confirm new password
            <span className="input-icon"><KeyRound size={16} />
              <input className="input" type={show ? 'text' : 'password'} value={confirm} onChange={(e) => { setConfirm(e.target.value); setError('') }} autoComplete="new-password" required maxLength={128} aria-invalid={mismatch} />
            </span>
            {mismatch && <span className="form-hint warn">The passwords don’t match.</span>}
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary auth-submit" disabled={busy || password.length < 8 || password !== confirm}>
            {busy ? <><span className="spinner" aria-hidden="true" />Saving…</> : <>Set new password <ArrowRight size={15} /></>}
          </button>
        </form>
      </>}
    <p className="login-alt"><a href="#/signin">Back to sign in</a></p>
  </div>
}

/** Splash shown while checking whether a session exists, so the sign-in screen doesn't flash. */
export function Splash() {
  return <div className="splash" role="status" aria-label="Loading"><Logo /><span className="splash-bar" /></div>
}

