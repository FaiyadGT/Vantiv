import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Tour } from './components/Tour'
import { parseUtc } from './lib/activity'
import { Logo } from './components/Logo'
import { Bell, BookOpen, CandlestickChart, CircleHelp, FileSearch, History, LayoutGrid, List, NotebookPen, Menu, Moon, School, Search, Settings as SettingsIcon, ShieldCheck, Sigma, Sun, Target, X } from 'lucide-react'
import { CommandPalette, type Command } from './components/CommandPalette'
import { Overview } from './pages/Overview'
import { Watchlist } from './pages/Watchlist'
import { Learn } from './pages/Learn'
import { Settings } from './pages/Settings'
import { ReportView } from './pages/ReportView'
import { Help } from './pages/Help'
import { Login, Splash } from './pages/Login'
import { Admin } from './pages/Admin'
import { Trade } from './pages/Trade'
import { Journal } from './pages/Journal'
import { Replay } from './pages/Replay'
import { Research } from './pages/Research'
import { Options } from './pages/Options'
import { Planner } from './pages/Planner'
import { Classes } from './pages/Classes'
import { Glossary } from './pages/Glossary'
import { lessons, topics } from './content'
import { defaultWatchlist, findInstrument, marketStatus, stocks } from './lib/market'
import { initials, useAuth } from './lib/auth'
import { navigate, SYMBOL_PATTERN, useApiHealth, useFocusTrap, useHashRoute, useLocalStorage, useTheme, useWatchlist, type Page, type Result, type ThemePref, type WatchItem } from './lib/hooks'
import { useProgress } from './lib/progress'
import { useAlerts } from './lib/alerts'
import { useGuide } from './lib/guide'
import { getSourcePref, setSourcePref, type SourcePref } from './lib/marketData'
import type { Range } from './lib/market'
import type { Level } from './content'

const NEW_ACCOUNT_MS = 3 * 24 * 60 * 60 * 1000

const nav: { page: Page; label: string; icon: typeof LayoutGrid }[] = [
  { page: 'overview', label: 'Overview', icon: LayoutGrid },
  { page: 'watchlist', label: 'Watchlist', icon: List },
  { page: 'trade', label: 'Paper trading', icon: CandlestickChart },
  { page: 'journal', label: 'Journal', icon: NotebookPen },
  { page: 'learn', label: 'Learn', icon: BookOpen },
]
// Practice and planning tools, listed under their own heading in the sidebar.
const tools: { page: Page; label: string; icon: typeof LayoutGrid; keywords: string }[] = [
  { page: 'research', label: 'Research', icon: FileSearch, keywords: 'fundamentals company checklist valuation pe' },
  { page: 'replay', label: 'Market replay', icon: History, keywords: 'history practice past prices blind bar by bar' },
  { page: 'options', label: 'Options practice', icon: Sigma, keywords: 'calls puts greeks payoff black-scholes' },
  { page: 'planner', label: 'Goal planner', icon: Target, keywords: 'retirement monte carlo compound inflation fees long term' },
  { page: 'classes', label: 'Classes', icon: School, keywords: 'teacher student classroom join code assignments' },
]
const titles: Record<Page, string> = { overview: 'Overview', watchlist: 'Watchlist', trade: 'Paper trading', journal: 'Trade journal', learn: 'Learn', replay: 'Market replay', research: 'Research', options: 'Options practice', planner: 'Goal planner', classes: 'Classes', glossary: 'Glossary', settings: 'Settings', help: 'Help', signin: 'Sign in', signup: 'Create account', admin: 'Admin', reset: 'Reset password', report: 'Practice report' }
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

type Toast = { id: number; message: string; action?: { label: string; run: () => void } }

export default function App() {
  const route = useHashRoute()
  const theme = useTheme()
  const { health, check } = useApiHealth()
  const auth = useAuth()
  const watch = useWatchlist({ ready: auth.status !== 'loading', userId: auth.user?.id ?? null, demo: auth.user?.is_demo })
  const progress = useProgress(auth.user?.id ?? null, auth.user?.is_demo)
  const completed = progress.completed
  const progressLoaded = progress.status !== 'loading'
  const [localName, setLocalName] = useLocalStorage('vantiv-display-name', '')
  const displayName = auth.user ? auth.user.display_name : localName
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  // The tour changes pages behind its overlay; those changes mustn't close its menu drawer or take focus from it.
  const touring = useRef(false)
  touring.current = tourOpen
  const [market, setMarket] = useState(marketStatus)
  const { toast, notify, dismiss } = useToast()
  const mainRef = useRef<HTMLElement>(null)
  const navigated = useRef<string | null>(null)
  const alerts = useAlerts(Boolean(auth.user), (a) => notify(`Alert: ${a.message}`, { label: 'View alerts', run: () => navigate('watchlist', 'alerts') }))

  useEffect(() => { const id = setInterval(() => setMarket(marketStatus()), 60_000); return () => clearInterval(id) }, [])
  const signedIn = Boolean(auth.user)
  useEffect(() => {
    const lesson = route.page === 'learn' && lessons.find((l) => l.id === route.param)
    const test = route.page === 'learn' && topics.find((t) => `test-${t.id}` === route.param)
    const page = lesson ? lesson.title : test ? `${test.name} test` : titles[route.page]
    // Signed out, every route shows the sign-in screen, so the tab title should say so.
    const gate = route.page === 'admin' ? 'Admin sign in' : route.page === 'signup' ? 'Create account' : route.page === 'reset' ? 'Reset password' : 'Sign in'
    if (route.page !== 'report') document.title = `${signedIn && route.page !== 'reset' ? page : gate} · VANTIV`
    if (!touring.current) setMenuOpen(false)
    window.scrollTo(0, 0)
    // Move focus to the new page so keyboard and screen reader users start at its top, not on the old link.
    if (navigated.current !== null && navigated.current !== route.page && !touring.current) mainRef.current?.focus({ preventScroll: true })
    navigated.current = route.page
  }, [route.page, route.param, signedIn])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setPaletteOpen((open) => !open) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const markWatchRef = useRef(() => {})
  const addSymbol = useCallback(async (symbol: string, name = '') => {
    const result = await watch.add(symbol, name)
    if (result.ok) { notify(result.message); markWatchRef.current() }
    return result
  }, [watch, notify])

  const removeSymbol = useCallback(async (item: WatchItem) => {
    const result = await watch.remove(item.symbol)
    notify(result.message, result.ok ? { label: 'Undo', run: () => void watch.add(item.symbol, item.name) } : undefined)
  }, [watch, notify])

  const quickAdd = useCallback((symbol: string) => { void addSymbol(symbol).then((r) => { if (!r.ok) notify(r.message) }) }, [addSymbol, notify])

  const { synced, clearSynced } = watch
  useEffect(() => {
    if (!synced) return
    notify(`Added ${synced} ${synced === 1 ? 'symbol' : 'symbols'} from this browser to your account’s watchlist.`)
    clearSynced()
  }, [synced, clearSynced, notify])

  const saveDisplayName = useCallback((name: string) => {
    if (!auth.user) { setLocalName(name); notify('Display name saved.'); return }
    void auth.updateName(name).then((r) => notify(r.ok ? 'Display name saved to your account.' : r.message))
  }, [auth, setLocalName, notify])

  const signOut = useCallback(() => { void auth.signOut().then((r) => notify(r.ok ? 'Signed out.' : r.message)) }, [auth, notify])
  const leaveDemo = useCallback(() => { void auth.signOut().then((r) => { if (r.ok) navigate('signup'); else notify(r.message) }) }, [auth, notify])

  const { markComplete, saveSetting } = progress
  const completeLesson = useCallback((id: string) => {
    markComplete(id)
    notify('Lesson complete. Saved to your account.')
  }, [markComplete, notify])

  // Preferences follow the account: apply the saved ones when they load, and save any the account doesn't have yet.
  const { setPref: setThemePref } = theme
  useEffect(() => {
    if (!progressLoaded || !auth.user) return
    const saved = progress.settings
    if (saved.theme) { if (saved.theme !== theme.pref) setThemePref(saved.theme as ThemePref) } else saveSetting('theme', theme.pref)
    if (saved.market_source) { if (saved.market_source !== getSourcePref()) setSourcePref(saved.market_source as SourcePref) } else if (getSourcePref() !== 'auto') saveSetting('market_source', getSourcePref())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progressLoaded, auth.user?.id, progress.settings.theme, progress.settings.market_source])
  const setTheme = useCallback((pref: ThemePref) => { setThemePref(pref); saveSetting('theme', pref) }, [setThemePref, saveSetting])
  const toggleTheme = useCallback(() => setTheme(theme.resolved === 'dark' ? 'light' : 'dark'), [setTheme, theme.resolved])
  const setSource = useCallback((source: SourcePref) => { setSourcePref(source); saveSetting('market_source', source) }, [saveSetting])
  // New accounts (under three days old) get the tour once, unless they've finished or skipped it.
  useEffect(() => {
    if (!progressLoaded || !auth.user || progress.settings.tour) return
    const age = Date.now() - parseUtc(auth.user.created_at).getTime()
    if (age >= 0 && age < NEW_ACCOUNT_MS) setTourOpen(true)
  }, [progressLoaded, auth.user, progress.settings.tour])
  const guide = useGuide({ signedIn: Boolean(auth.user), settings: progress.settings, loaded: progressLoaded, saveSetting, watchlist: watch.items, page: route.page })
  markWatchRef.current = guide.markWatch
  const range = (progress.settings.range as Range | undefined) ?? '1M'
  const learnLevel = (progress.settings.learn_level as Level | 'All' | undefined) ?? 'All'

  const commands = useMemo<Command[]>(() => {
    const watched = new Set(watch.items.map((i) => i.symbol))
    return [
      ...nav.map(({ page, label }) => ({ id: `go-${page}`, group: 'Pages', label, run: () => navigate(page) })),
      ...tools.map(({ page, label, keywords }) => ({ id: `go-${page}`, group: 'Pages', label, keywords, run: () => navigate(page) })),
      { id: 'go-glossary', group: 'Pages', label: 'Glossary', keywords: 'terms definitions dictionary words', run: () => navigate('glossary') },
      { id: 'go-review', group: 'Pages', label: 'Review missed questions', keywords: 'spaced repetition quiz mistakes flashcards', run: () => navigate('learn', 'review') },
      { id: 'go-settings', group: 'Pages', label: 'Settings', run: () => navigate('settings') },
      { id: 'go-help', group: 'Pages', label: 'Help', run: () => navigate('help') },
      ...(auth.user?.is_admin ? [{ id: 'go-admin', group: 'Pages', label: 'Admin', keywords: 'users sign-ins activity', run: () => navigate('admin') }] : []),
      { id: 'add', group: 'Actions', label: 'Add symbol to watchlist…', run: () => setAddOpen(true) },
      { id: 'trade', group: 'Actions', label: 'Place a paper trade…', keywords: 'buy sell order practice simulated', run: () => navigate('trade') },
      ...(auth.status === 'signed-in'
        ? [{ id: 'signout', group: 'Actions', label: auth.user?.is_demo ? 'Leave the demo' : 'Sign out', keywords: 'sign out log out account', run: signOut }]
        : [{ id: 'signin', group: 'Actions', label: 'Sign in', keywords: 'log in account', run: () => navigate('signin') },
           { id: 'signup', group: 'Actions', label: 'Create account', keywords: 'register sign up', run: () => navigate('signup') }]),
      { id: 'tour', group: 'Actions', label: 'Take the tour of VANTIV', keywords: 'tutorial walkthrough help onboarding introduction', run: () => setTourOpen(true) },
      { id: 'theme', group: 'Actions', label: `Switch to ${theme.resolved === 'dark' ? 'light' : 'dark'} theme`, keywords: 'dark light mode appearance', run: toggleTheme },
      ...lessons.map((l) => ({ id: `lesson-${l.id}`, group: 'Lessons', label: l.title, hint: topics.find((t) => t.id === l.path)?.name, keywords: l.description, searchOnly: true, run: () => navigate('learn', l.id) })),
      ...topics.map((t) => ({ id: `test-${t.id}`, group: 'Lessons', label: `${t.name}: section test`, hint: '30 questions', keywords: 'quiz exam test', searchOnly: true, run: () => navigate('learn', `test-${t.id}`) })),
      ...stocks.map((s) => ({ id: `sym-${s.symbol}`, group: 'Symbols', label: `${s.symbol}  ${s.name}`, hint: watched.has(s.symbol) ? 'On watchlist' : 'View chart', searchOnly: true, run: () => navigate('overview', s.symbol) })),
      ...stocks.map((s) => ({ id: `research-${s.symbol}`, group: 'Symbols', label: `Research ${s.symbol}`, hint: 'Fundamentals and checklist', keywords: s.name, searchOnly: true, run: () => navigate('research', s.symbol) })),
      ...stocks.map((s) => ({ id: `trade-${s.symbol}`, group: 'Symbols', label: `Trade ${s.symbol}`, hint: 'Paper trading', keywords: `buy sell ${s.name}`, searchOnly: true, run: () => navigate('trade', s.symbol) })),
    ]
  }, [watch.items, theme, toggleTheme, auth.status, signOut])

  const extraCommands = useCallback((query: string): Command[] => {
    const symbol = query.toUpperCase()
    if (!/^[A-Z][A-Z.]{0,5}$/.test(symbol) || watch.items.some((i) => i.symbol === symbol)) return []
    return [{ id: `add-${symbol}`, group: 'Actions', label: `Add ${symbol} to watchlist`, hint: findInstrument(symbol)?.name, run: () => quickAdd(symbol) }]
  }, [watch.items, quickAdd])

  // Signed-in users never need the sign-in routes; send them to the overview.
  useEffect(() => { if (auth.user && (route.page === 'signin' || route.page === 'signup')) navigate('overview', undefined, { replace: true }) }, [auth.user, route.page])

  const toastEl = toast && <div className="toast" role="status" key={toast.id}>
    <span>{toast.message}</span>
    {toast.action && <button className="toast-action" onClick={() => { toast.action?.run(); dismiss() }}>{toast.action.label}</button>}
    <button className="toast-close" aria-label="Dismiss" onClick={dismiss}><X size={14} /></button>
  </div>

  // A shared practice report is public and read-only, so it shows without signing in.
  if (route.page === 'report') return <><ReportView token={route.param} theme={theme.resolved} onToggleTheme={() => theme.setPref(theme.resolved === 'dark' ? 'light' : 'dark')} />{toastEl}</>
  // Nothing is shown until the visitor signs in.
  if (auth.status === 'loading') return <Splash />
  // A reset link shows its own screen even if someone is already signed in on this browser.
  if (!auth.user || route.page === 'reset') return <>
    <Login key={route.page === 'admin' || route.page === 'reset' ? route.page : 'user'} auth={auth} route={route} notify={notify} theme={theme.resolved} onToggleTheme={() => theme.setPref(theme.resolved === 'dark' ? 'light' : 'dark')} />
    {toastEl}
  </>

  const apiLabel = health.state === 'online' ? 'API connected' : health.state === 'degraded' ? 'API partially available' : health.state === 'checking' ? 'Connecting…' : 'Offline · saving locally'

  return <div className="shell">
    <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); const main = document.getElementById('main'); main?.focus(); main?.scrollIntoView() }}>Skip to content</a>
    <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
      <a className="brand" href="#/overview"><Logo /> VANTIV</a>
      <nav className="nav" aria-label="Main">
        {nav.map(({ page, label, icon: Icon }) => <a key={page} href={`#/${page}`} className={route.page === page ? 'active' : ''} aria-current={route.page === page ? 'page' : undefined}>
          <Icon size={17} /> {label}{page === 'watchlist' && watch.items.length > 0 && <span className="count">{watch.items.length}</span>}
        </a>)}
      </nav>
      <nav className="nav nav-tools" aria-labelledby="nav-tools-title">
        <h2 className="nav-heading" id="nav-tools-title">Tools</h2>
        {tools.map(({ page, label, icon: Icon }) => <a key={page} href={`#/${page}`} className={route.page === page ? 'active' : ''} aria-current={route.page === page ? 'page' : undefined}>
          <Icon size={17} /> {label}
        </a>)}
      </nav>
      <nav className="nav nav-bottom" aria-label="Secondary">
        {auth.user?.is_admin && <a href="#/admin" className={route.page === 'admin' ? 'active' : ''}><ShieldCheck size={17} /> Admin</a>}
        <a href="#/settings" className={route.page === 'settings' ? 'active' : ''}><SettingsIcon size={17} /> Settings</a>
        <a href="#/help" className={route.page === 'help' ? 'active' : ''}><CircleHelp size={17} /> Help</a>
      </nav>
      <a className="api-status" href="#/settings" title="Connection details"><span className={`status-dot ${health.state}`} /> {apiLabel}</a>
    </aside>
    {menuOpen && <button className="scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}

    <div className="main">
      <header className="topbar">
        <button className="icon-btn menu-btn" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu size={18} /></button>
        <button className="search-trigger" onClick={() => setPaletteOpen(true)}><Search size={15} /><span>Search lessons, symbols…</span><kbd>{isMac ? '⌘' : 'Ctrl'} K</kbd></button>
        <div className="topbar-right">
          <a className={`icon-btn bell ${alerts.unseen ? 'ringing' : ''}`} href="#/watchlist/alerts" aria-label={alerts.unseen ? `Price alerts, ${alerts.unseen} new` : 'Price alerts'} title="Price alerts">
            <Bell size={17} />{alerts.unseen > 0 && <span className="bell-count" aria-hidden="true">{alerts.unseen > 9 ? '9+' : alerts.unseen}</span>}
          </a>
          <span className={`market ${market.open ? 'open' : ''}`} title={market.detail}><span className="market-dot" />{market.label}<span className="market-detail"> · {market.detail}</span></span>
          <button className="icon-btn" aria-label={`Switch to ${theme.resolved === 'dark' ? 'light' : 'dark'} theme`} title="Toggle theme" onClick={toggleTheme}>
            {theme.resolved === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <a className="account-btn" href="#/settings" title={auth.user.is_demo ? 'Demo account' : `Signed in as ${auth.user.email}`} aria-label={`${initials(auth.user.display_name || auth.user.email)}: account settings for ${auth.user.is_demo ? 'the demo' : auth.user.email}`}><span className="avatar">{initials(auth.user.display_name || auth.user.email)}</span></a>
        </div>
      </header>
      {auth.user.is_demo && <aside className="demo-bar" aria-label="Demo account">
        <p><b>You’re in the demo.</b> The trades are examples at real past prices, picked to show wins, losses and mistakes. Change anything you like; it’s deleted when you leave.</p>
        <button className="btn btn-sm btn-primary" onClick={leaveDemo}>Create your own account</button>
      </aside>}

      <main className="content" id="main" tabIndex={-1} ref={mainRef}>
        {route.page === 'overview' && <Overview symbol={route.param} watchlist={watch.items} loading={watch.mode === 'loading'} completed={completed} displayName={displayName} onAdd={quickAdd} onOpenAdd={() => setAddOpen(true)}
          range={range} onRange={(r) => saveSetting('range', r)} guide={guide} layout={progress.chartLayouts?.default} results={progress.results} userId={auth.user?.id ?? null} notify={notify} />}
        {route.page === 'watchlist' && <Watchlist items={watch.items} mode={watch.mode} onOpenAdd={() => setAddOpen(true)} onRemove={removeSymbol} alerts={alerts} focus={route.param}
          onAddDefaults={() => { void (async () => { for (const s of [...defaultWatchlist].reverse()) await watch.add(s) })() }} />}
        {route.page === 'learn' && <Learn lessonId={route.param} completed={completed} onComplete={completeLesson} results={progress.results} onResult={progress.recordResult}
          level={learnLevel} onLevel={(l) => saveSetting('learn_level', l)} path={progress.settings.learn_path} onPath={(p) => saveSetting('learn_path', p)} watched={watch.items.map((i) => i.symbol)} onWatch={quickAdd} notify={notify} />}
        {route.page === 'trade' && <Trade symbol={route.param} watchlist={watch.items} onWatch={quickAdd} notify={notify} guide={guide} layouts={progress.chartLayouts} onSaveLayouts={progress.saveChartLayouts} />}
        {route.page === 'journal' && <Journal notify={notify} completed={completed} guide={guide} watched={watch.items.map((i) => i.symbol)} />}
        {route.page === 'replay' && <Replay notify={notify} />}
        {route.page === 'research' && <Research symbol={route.param} watchlist={watch.items} onWatch={quickAdd} />}
        {route.page === 'options' && <Options symbol={route.param} watchlist={watch.items} notify={notify} />}
        {route.page === 'planner' && <Planner />}
        {route.page === 'classes' && <Classes classId={route.param} notify={notify} />}
        {route.page === 'glossary' && <Glossary focus={route.param} />}
        {route.page === 'admin' && <Admin auth={auth} notify={notify} />}
        {route.page === 'settings' && <Settings auth={auth} notify={notify} theme={theme.pref} onTheme={setTheme} onSource={setSource} progressStatus={progress.status} displayName={displayName} onDisplayName={saveDisplayName}
          health={health} onRecheck={() => void check()} storage={watch.mode} completedCount={completed.length} onResetProgress={() => { progress.reset(); notify('Learning progress reset.') }} />}
        {route.page === 'help' && <Help onShowGuide={() => { guide.show(); navigate('overview') }} onShowTour={() => setTourOpen(true)} />}
      </main>
    </div>

    <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} extra={extraCommands} />
    {addOpen && <AddSymbolDialog existing={watch.items.map((i) => i.symbol)} onClose={() => setAddOpen(false)} onSubmit={addSymbol} />}
    {toastEl}
    {tourOpen && <Tour name={displayName.split(' ')[0] ?? ''} onMenu={setMenuOpen} onClose={(how) => { setTourOpen(false); saveSetting('tour', how) }} />}
  </div>
}

function useToast() {
  const [toast, setToast] = useState<Toast | null>(null)
  const timer = useRef<number>()
  const dismiss = useCallback(() => { window.clearTimeout(timer.current); setToast(null) }, [])
  const notify = useCallback((message: string, action?: Toast['action']) => {
    window.clearTimeout(timer.current)
    setToast({ id: Date.now(), message, action })
    timer.current = window.setTimeout(() => setToast(null), action ? 7000 : 4000)
  }, [])
  return { toast, notify, dismiss }
}

function AddSymbolDialog({ existing, onClose, onSubmit }: { existing: string[]; onClose: () => void; onSubmit: (symbol: string, name: string) => Promise<Result> }) {
  const [symbol, setSymbol] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const known = findInstrument(symbol)
  const trap = useFocusTrap<HTMLFormElement>()
  const suggestions = stocks.filter((s) => !existing.includes(s.symbol))

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    const result = await onSubmit(symbol, name)
    setBusy(false)
    if (result.ok) onClose()
    else setError(result.message)
  }

  return <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <form className="dialog" ref={trap} role="dialog" aria-modal="true" aria-labelledby="add-title" onSubmit={submit}>
      <div className="dialog-head"><h2 id="add-title">Add symbol</h2><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={17} /></button></div>
      <label className="field">Ticker
        <input className="input" autoFocus value={symbol} onChange={(e) => { setSymbol(e.target.value.toUpperCase().replace(/\s/g, '')); setError('') }} placeholder="e.g. NVDA" maxLength={12} list="known-symbols" autoComplete="off" required aria-invalid={Boolean(error)} />
        <datalist id="known-symbols">{suggestions.map((s) => <option key={s.symbol} value={s.symbol}>{s.name}</option>)}</datalist>
      </label>
      <label className="field"><span>Company name <span className="muted">optional</span></span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={known?.name ?? 'e.g. NVIDIA Corporation'} maxLength={120} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!error && symbol && !known && SYMBOL_PATTERN.test(symbol) && <p className="form-hint">Prices for {symbol} are looked up from the market data source. If the ticker doesn’t exist, it’s listed without prices.</p>}
      <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary" disabled={!symbol || busy}>{busy ? 'Adding…' : 'Add to watchlist'}</button></div>
    </form>
  </div>
}

