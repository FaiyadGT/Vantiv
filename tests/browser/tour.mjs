// The full-screen tour for new accounts.
import { sleep, errors, send, evaluate, key, click, byText, fill, go, text, wait, runAxe, shot, check, finish } from './lib.mjs'

const tourAxe = () => runAxe(`document.querySelector('.tour')`)
const signup = async (name, email) => {
  await go('#/overview')
  await click(byText('.login-tabs button', 'Create account')); await sleep(150)
  await fill('input[autocomplete=name]', name); await fill('input[type=email]', email); await fill('input[autocomplete=new-password]', 'tour test phrase')
  await click(`document.querySelector('.auth-submit')`)
}
const signout = async () => { await evaluate(`fetch('/api/auth/logout', { method: 'POST' })`); await go('#/overview'); await send('Page.reload'); await sleep(2000) }

// A new account gets the full-screen welcome
await signup('Jordan Ellis', `tour-${Date.now()}@example.com`)
check('tour takes over the screen', await wait(`!!document.querySelector('.tour.tour-full .tour-hero')`))
check('welcome uses first name', (await text('.tour-hero h1')) === 'Welcome to VANTIV, Jordan', await text('.tour-hero h1'))
check('tour is a modal dialog', await evaluate(`document.querySelector('.tour').getAttribute('role') === 'dialog' && document.querySelector('.tour').getAttribute('aria-modal') === 'true'`))
check('focus is in the tour', await evaluate(`document.querySelector('.tour').contains(document.activeElement)`))
check('page underneath is covered', await evaluate(`(() => { const el = document.elementFromPoint(innerWidth / 2, 20); return !!el.closest('.tour') })()`))
for (const theme of ['light', 'dark']) {
  await evaluate(`document.documentElement.dataset.theme = '${theme}'`); await sleep(300)
  const v = await tourAxe(); check(`axe ${theme} welcome`, v.length === 0, JSON.stringify(v))
}
await shot('tour-welcome.png')

// Walk the spotlight steps
await click(byText('.tour-hero button', 'Show me around')); await sleep(700)
check('spotlight on the menu', await wait(`!!document.querySelector('.tour-spotlight')`) && (await text('.tour-card h2')) === 'Everything starts from the menu')
check('step counter', (await text('.tour-count')) === 'Step 2 of 13', await text('.tour-count'))
const v1 = await tourAxe(); check('axe spotlight step', v1.length === 0, JSON.stringify(v1))
await shot('tour-menu.png')
await click(byText('.tour-card button', 'Next')); await sleep(600)
await click(byText('.tour-card button', 'Next')); await sleep(900)
check('watchlist step opens the watchlist behind', (await text('.tour-card h2')) === 'Watchlist' && await evaluate(`location.hash.startsWith('#/watchlist')`), await evaluate('location.hash'))
check('spotlight sits on the Watchlist link', await evaluate(`(() => { const s = document.querySelector('.tour-spotlight').getBoundingClientRect(), a = document.querySelector('.sidebar a[href="#/watchlist"]').getBoundingClientRect(); return Math.abs(s.top + 6 - a.top) < 3 && Math.abs(s.left + 6 - a.left) < 3 })()`))
check('card is beside the spotlight', await evaluate(`document.querySelector('.tour-card').getBoundingClientRect().left > document.querySelector('.tour-spotlight').getBoundingClientRect().right`))
await key('ArrowRight'); await sleep(900)
check('arrow key moves on (paper trading)', (await text('.tour-card h2')) === 'Paper trading' && await evaluate(`location.hash.startsWith('#/trade')`))
await key('ArrowLeft'); await sleep(700)
check('arrow key goes back', (await text('.tour-card h2')) === 'Watchlist')
for (let i = 0; i < 4; i++) { await click(byText('.tour-card button', 'Next')); await sleep(600) }
check('tools step spotlights the tools menu', (await text('.tour-card h2')) === 'More ways to practise' && await evaluate(`(() => { const s = document.querySelector('.tour-spotlight').getBoundingClientRect(), a = document.querySelector('.sidebar .nav-tools').getBoundingClientRect(); return Math.abs(s.top + 6 - a.top) < 3 })()`))
await click(byText('.tour-card button', 'Next')); await sleep(600)
check('search step spotlights the search box', (await text('.tour-card h2')) === 'Search anything')
await shot('tour-search.png')
for (let i = 0; i < 4; i++) { await click(byText('.tour-card button', 'Next')); await sleep(600) }
check('last step is full screen', await wait(`!!document.querySelector('.tour.tour-full')`) && (await text('.tour-hero h1')) === 'You’re all set')
await click(byText('.tour-hero button', 'Start exploring')); await sleep(800)
check('tour closes on finish', await evaluate(`!document.querySelector('.tour')`))
check('lands on the overview with the checklist', await evaluate(`location.hash.startsWith('#/overview') && !!document.querySelector('.guide')`))
check('focus back on the page', await evaluate(`!document.activeElement || document.activeElement === document.body || !!document.activeElement.closest('.shell')`))
let saved = await evaluate(`fetch('/api/progress').then(r => r.json()).then(d => d.settings.tour)`)
check('finish saved to the account', saved === 'done', saved)
await go('#/watchlist'); await go('#/overview'); await send('Page.reload'); await sleep(2500)
check('not shown again', await evaluate(`!document.querySelector('.tour')`))

// Replay from Help
await go('#/help')
await click(byText('.settings-section button', 'Take the tour')); await sleep(600)
check('help replays the tour', await wait(`!!document.querySelector('.tour .tour-hero')`))
await key('Escape'); await sleep(500)
check('Esc skips', await evaluate(`!document.querySelector('.tour')`))
check('skip returns to where you were', await evaluate(`location.hash.startsWith('#/help')`), await evaluate('location.hash'))

// Skipping a first-time tour is remembered
await signout()
await signup('Sam Ortiz', `tour-skip-${Date.now()}@example.com`)
await wait(`!!document.querySelector('.tour .tour-hero')`)
await click(byText('.tour-hero button', 'Skip tour')); await sleep(800)
saved = await evaluate(`fetch('/api/progress').then(r => r.json()).then(d => d.settings.tour)`)
check('skip saved', saved === 'skipped', saved)
await send('Page.reload'); await sleep(2500)
check('skipped tour stays away', await evaluate(`!document.querySelector('.tour')`))

// Existing (older) accounts don't get it
await signout()
const oldEmail = `tour-old-${Date.now()}@example.com`
await signup('Old Timer', oldEmail)
await wait(`!!document.querySelector('.tour')`)
const { execFileSync } = await import('node:child_process')
execFileSync(process.env.TEST_PYTHON, ['-c', `import sqlite3,sys; db=sqlite3.connect(sys.argv[1]); db.execute("update users set created_at=datetime('now','-30 days') where email=?", (sys.argv[2],)); db.commit()`, process.env.TEST_DB, oldEmail])
await send('Page.reload'); await sleep(2500)
check('older account: no tour', await evaluate(`!document.querySelector('.tour')`))

// Phone: the menu drawer opens for menu steps, the card docks at the bottom
await signout()
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await signup('Phone User', `tour-phone-${Date.now()}@example.com`)
await wait(`!!document.querySelector('.tour .tour-hero')`)
await shot('tour-m-welcome.png')
await click(byText('.tour-hero button', 'Show me around')); await sleep(900)
check('phone: drawer opens for menu step', await evaluate(`document.querySelector('.sidebar').classList.contains('open')`))
check('phone: spotlight inside the drawer', await evaluate(`(() => { const s = document.querySelector('.tour-spotlight')?.getBoundingClientRect(); return !!s && s.right <= 270 })()`))
check('phone: card docked at the bottom', await evaluate(`(() => { const c = document.querySelector('.tour-card').getBoundingClientRect(); return c.bottom > innerHeight - 40 && c.left >= 0 && c.right <= innerWidth })()`))
await shot('tour-m-menu.png')
for (let i = 0; i < 7; i++) { await click(byText('.tour-card button', 'Next')); await sleep(700) }
check('phone: drawer closes for top bar steps', (await text('.tour-card h2')) === 'Search anything' && await evaluate(`!document.querySelector('.sidebar').classList.contains('open')`))
await shot('tour-m-search.png')
await click(byText('.tour-card button', 'Skip tour')); await sleep(600)
check('phone: skip closes drawer and tour', await evaluate(`!document.querySelector('.tour') && !document.querySelector('.sidebar').classList.contains('open')`))

check('no runtime errors', errors.length === 0, errors.slice(0, 5).join(' | '))
finish()
