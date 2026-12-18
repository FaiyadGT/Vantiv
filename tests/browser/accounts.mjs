// Signing in and out, the watchlist, quizzes, settings that follow the account, the admin page and password resets.
import { BASE, sleep, errors, send, evaluate, key, type, click, byText, fill, text, rows, gated, check, finish, skipTour } from './lib.mjs'

await skipTour()
const email = `e2e-${Date.now()}@example.com`

// Signed out: nothing but the sign-in screen, even on a deep link
await send('Page.navigate', { url: `${BASE}/#/learn/dcf` }); await sleep(2500)
check('signed-out deep link shows only sign-in', await gated() && !(await text('.lesson-title')))
check('sign-in screen title', (await text('.login-panel h2')) === 'Welcome back' && (await evaluate('document.title')) === 'Sign in · VANTIV', await evaluate('document.title'))
check('admin sign-in link on screen', (await text('.login-alt'))?.includes('Admin sign in'))
await click(byText('.login-tabs button', 'Create account')); await sleep(150)
check('tab switches to sign-up', (await text('.login-panel h2')) === 'Create your account' && (await evaluate('location.hash')) === '#/learn/dcf')
await fill('input[autocomplete=name]', 'Jamie Rivera'); await fill('input[type=email]', email); await fill('input[autocomplete=new-password]', 'short')
check('short password blocks submit', await evaluate(`document.querySelector('.auth-submit').disabled`))
await fill('input[autocomplete=new-password]', 'a long enough phrase')
await click(`document.querySelector('.auth-submit')`); await sleep(2000)
check('sign-up keeps the deep link', (await text('.lesson-title'))?.startsWith('Discounted cash flow') && (await evaluate('location.hash')) === '#/learn/dcf', await text('.lesson-title'))
check('avatar shows initials', (await text('.account-btn .avatar')) === 'JR', await text('.account-btn .avatar'))
check('session cookie not readable by scripts', !(await evaluate('document.cookie')).includes('vantiv_session'))

await send('Page.navigate', { url: `${BASE}/#/watchlist` }); await sleep(1500)
check('new account starts with default watchlist', (await rows()).length === 5, JSON.stringify(await rows()))

// Command palette: Ctrl+K, type ticker, Enter -> add
await key('k', 2); await sleep(200)
check('Ctrl+K opens palette', await evaluate(`!!document.querySelector('.palette')`))
await type('meta'); await sleep(200)
const items = await evaluate(`[...document.querySelectorAll('.palette-item span')].map(s => s.textContent)`)
check('palette finds META symbol', items.some((t) => t.startsWith('META')), JSON.stringify(items))
await key('Escape'); await sleep(150)
check('Escape closes palette', !(await evaluate(`!!document.querySelector('.palette')`)))

// Add via dialog
await click(byText('button', 'Add symbol')); await sleep(200)
await type('meta'); await sleep(100)
await click(`document.querySelector('.dialog button[type=submit]')`); await sleep(400)
check('add META via dialog', (await rows()).includes('META'), JSON.stringify(await rows()))
check('toast shown after add', (await text('.toast span')) === 'Added META.', await text('.toast span'))

// Duplicate rejected
await click(byText('button', 'Add symbol')); await sleep(200)
await type('META'); await click(`document.querySelector('.dialog button[type=submit]')`); await sleep(300)
check('duplicate add shows error', (await text('.form-error'))?.includes('already'), await text('.form-error'))
await key('Escape'); await sleep(150)
check('Escape closes add dialog', !(await evaluate(`!!document.querySelector('.dialog')`)))

// Remove + Undo
await click(`document.querySelector('[aria-label="Remove AAPL"]')`); await sleep(300)
check('remove AAPL', !(await rows()).includes('AAPL'))
await click(`document.querySelector('.toast-action')`); await sleep(400)
check('undo restores AAPL', (await rows()).includes('AAPL'), JSON.stringify(await rows()))
check('saved to account', (await evaluate(`fetch('/api/watchlist').then(r => r.json()).then(l => l.map(i => i.symbol))`)).includes('META'))

// Sorting
await click(byText('.sort', 'Symbol')); await sleep(150)
const sorted = await rows()
check('sort by symbol ascending', JSON.stringify(sorted) === JSON.stringify([...sorted].sort()), JSON.stringify(sorted))

// Overview: range + symbol selection
await send('Page.navigate', { url: `${BASE}/#/overview/MSFT` }); await sleep(1500)
check('deep link selects MSFT', (await text('.chart-title'))?.includes('Microsoft'))
const before = await text('.chart-price .delta')
await click(byText('.segmented button', '1Y')); await sleep(2000)
check('range 1Y changes chart', (await text('.chart-price .muted'))?.startsWith('past year') && (await text('.chart-price .delta')) !== before, await text('.chart-price .muted'))
await click(byText('.index-cell', 'Dow Jones')); await sleep(300)
check('clicking index switches chart', (await text('.chart-title'))?.includes('Dow Jones'))
// chart hover
const box = await evaluate(`(() => { document.querySelector('.chart svg').scrollIntoView({ block: 'center' }); const r = document.querySelector('.chart svg').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y }); await sleep(150)
check('chart hover shows tooltip', !!(await text('.chart-tip b')), await text('.chart-tip'))

// Learn quiz: answer all correctly
await send('Page.navigate', { url: `${BASE}/#/learn/fees` }); await sleep(1500)
await click(byText('button', 'Start quiz')); await sleep(150)
for (let q = 0; q < 5; q++) {
  // pick the right answer by trying: read explanation after click; we cheat by clicking each until one is .correct (only first counts) -> instead inspect React-free: click first, then if wrong we still advance
  await click(`document.querySelector('.quiz-option')`); await sleep(100)
  await click(`document.querySelector('.quiz-feedback .btn')`); await sleep(100)
}
check('quiz reaches results', !!(await text('.quiz-score')), await text('.quiz-score'))
await click(byText('button', 'Try a new set')); await sleep(150)
check('new set restarts quiz', await evaluate(`!!document.querySelector('.quiz-option')`))

// Section test: 30 questions, best score saved
await send('Page.navigate', { url: `${BASE}/#/learn` }); await sleep(1200)
check('section cards link to tests', (await evaluate(`document.querySelectorAll('.topic-test').length`)) === 11)
await click(`document.querySelector('.topic-test[href="#/learn/test-bonds"]')`); await sleep(600)
check('section test page opens', (await text('.lesson-title')) === 'Bonds & rates' && (await evaluate('document.title')) === 'Bonds & rates test · VANTIV', await evaluate('document.title'))
await click(byText('button', 'Start test')); await sleep(150)
const prompts = []; const tiers = []
for (let q = 0; q < 30; q++) {
  prompts.push(await text('.quiz-prompt')); tiers.push(await text('.quiz-prompt .level'))
  await click(`document.querySelector('.quiz-option')`); await sleep(60)
  await click(`document.querySelector('.quiz-feedback .btn')`); await sleep(60)
}
check('test has 30 unique questions', new Set(prompts).size === 30 && prompts.every(Boolean), `${new Set(prompts).size} unique`)
check('test mix 10/12/8', ['easy', 'medium', 'hard'].map((t) => tiers.filter((x) => x === t).length).join('/') === '10/12/8', tiers.join(','))
const testScore = await text('.quiz-score b')
check('test reaches results', /\d+ \/ 30/.test(testScore ?? ''), testScore)
await sleep(800)
const saved = await evaluate(`fetch('/api/progress').then(r => r.json()).then(d => d.results['test-bonds']?.best)`)
check('best score saved to account', `${saved} / 30` === testScore, `saved ${saved}`)
check('lesson quiz score saved to account', await evaluate(`fetch('/api/progress').then(r => r.json()).then(d => d.results['fees']?.total === 5)`))
check('sidebar shows best score', (await text('.test-link.current'))?.includes(`${saved}/30`), await text('.test-link.current'))

// Theme toggle persists
const themeBefore = await evaluate(`document.documentElement.dataset.theme`)
await click(`document.querySelector('.topbar-right button[aria-label^="Switch to"]')`); await sleep(150)
const themeAfter = await evaluate(`document.documentElement.dataset.theme`)
check('theme toggle', themeBefore !== themeAfter, `${themeBefore} -> ${themeAfter}`)

// Progress and preferences follow the account: wipe this browser's storage and reload
await click(`document.querySelector('.level-filter button[aria-pressed="false"]:last-child')`); await sleep(800)
const levelPicked = await text('.level-filter button.on')
for (let i = 0; i < 40 && (await evaluate(`fetch('/api/progress').then(r => r.json()).then(d => d.settings.theme)`)) !== themeAfter; i++) await sleep(250)
await evaluate(`localStorage.clear()`)
await send('Page.navigate', { url: `${BASE}/#/learn/test-bonds` }); await send('Page.reload'); await sleep(2500)
check('section score restored from account', (await text('.test-link.current'))?.includes(`${saved}/30`), await text('.test-link.current'))
check('theme restored from account', (await evaluate(`document.documentElement.dataset.theme`)) === themeAfter, await evaluate(`document.documentElement.dataset.theme`))
check('Learn level restored from account', (await text('.level-filter button.on')) === levelPicked, `${levelPicked} vs ${await text('.level-filter button.on')}`)

// Settings display name -> greeting
await send('Page.navigate', { url: `${BASE}/#/settings` }); await sleep(1200)
await fill('[aria-label="Display name"]', 'Sam Rivera')
await click(byText('button', 'Save')); await sleep(600)
await send('Page.navigate', { url: `${BASE}/#/overview` }); await sleep(1200)
check('greeting uses account display name', (await text('.page-head h1'))?.endsWith(', Sam Rivera'), await text('.page-head h1'))
check('document title updates', (await evaluate('document.title')) === 'Overview · VANTIV', await evaluate('document.title'))

// Accounts: reload, sign out locks everything, sign back in
await send('Page.navigate', { url: `${BASE}/#/watchlist` }); await sleep(1200)
await click(`document.querySelector('[aria-label="Remove TSLA"]')`); await sleep(600)
await send('Page.reload'); await sleep(2000)
check('sign-in survives reload', (await text('.account-btn .avatar')) === 'SR', await text('.account-btn .avatar'))
check('removal saved to account', !(await rows()).includes('TSLA') && (await rows()).length === 5, JSON.stringify(await rows()))
await send('Page.navigate', { url: `${BASE}/#/settings` }); await sleep(1200)
check('settings shows account email', (await text('#account'))?.includes(email))
await click(byText('#account button', 'Sign out')); await sleep(900)
check('sign out shows sign-in screen only', await gated(), await evaluate('location.hash'))
check('sign-out toast', (await text('.toast span')) === 'Signed out.', await text('.toast span'))
await click(byText('.field-link', 'Forgot password?')); await sleep(200)
check('forgot password screen', (await text('.login-panel h2')) === 'Reset your password', await text('.login-panel h2'))
await fill('input[type=email]', email); await click(`document.querySelector('.auth-submit')`); await sleep(1000)
check('no email service: told to ask an admin', (await text('.login-panel .notice'))?.includes('Ask an administrator'), await text('.login-panel .notice'))
await click(byText('.login-alt button', 'Back to sign in')); await sleep(200)
await send('Page.navigate', { url: `${BASE}/#/watchlist` }); await sleep(1500)
check('watchlist hidden when signed out', await gated() && (await rows()).length === 0)
await fill('input[type=email]', email.toUpperCase()); await fill('input[autocomplete=current-password]', 'wrong password')
await click(`document.querySelector('.auth-submit')`); await sleep(1200)
check('wrong password shows error', (await text('.form-error')) === 'Email or password is incorrect.' && await gated(), await text('.form-error'))
await fill('input[autocomplete=current-password]', 'a long enough phrase')
await click(`document.querySelector('.auth-submit')`); await sleep(2000)
check('sign in returns to requested page', (await evaluate('location.hash')) === '#/watchlist' && (await text('.account-btn .avatar')) === 'SR')
check('watchlist restored after sign-in (no re-copy)', (await rows()).length === 5 && !(await rows()).includes('TSLA'), JSON.stringify(await rows()))
await send('Page.navigate', { url: `${BASE}/#/signin` }); await sleep(1200)
check('signed-in user skips sign-in route', (await evaluate('location.hash')) === '#/overview', await evaluate('location.hash'))

// User sees their own sign-ins in Settings
await send('Page.navigate', { url: `${BASE}/#/settings` }); await sleep(1500)
const mine = await evaluate(`[...document.querySelectorAll('.activity-list li span:first-child')].map(s => s.textContent)`)
check('settings lists recent sign-ins', mine.includes('Signed in') && mine.some((t) => t.startsWith('Sign-in failed')) && mine.includes('Created account'), JSON.stringify(mine))
check('no Admin nav for regular user', !(await evaluate(`!![...document.querySelectorAll('.nav a')].find(a => a.textContent.trim() === 'Admin')`)))

// Admin: regular user is refused, admin signs in and manages users
await send('Page.navigate', { url: `${BASE}/#/admin` }); await sleep(1200)
check('non-admin sees no-access screen', (await text('.auth-card h1')) === 'No admin access')
await click(byText('.auth-card button', 'Sign out')); await sleep(900)
check('admin sign-in screen shown', await gated() && (await text('.login-panel h2')) === 'Admin sign in' && !(await evaluate(`!!document.querySelector('.login-tabs')`)))
await fill('input[autocomplete=username]', 'admin@example.com'); await fill('input[autocomplete=current-password]', 'admin password 1')
await click(`document.querySelector('.auth-submit')`); await sleep(2000)
check('admin dashboard loads', (await text('.page-head h1')) === 'Admin' && (await evaluate('document.title')) === 'Admin · VANTIV')
check('Admin nav visible for admin', await evaluate(`!![...document.querySelectorAll('.nav a')].find(a => a.textContent.trim() === 'Admin')`))
const statVals = await evaluate(`[...document.querySelectorAll('.stat-value')].map(s => s.textContent)`)
check('stat tiles filled', statVals.length === 5 && statVals.every((v) => /^\d+$/.test(v)), JSON.stringify(statVals))
check('user table lists signed-up user', (await text('.admin-table tbody'))?.includes(email))
await click(`[...document.querySelectorAll('.admin-table tbody tr')].find(r => r.textContent.includes(${JSON.stringify(email)})).querySelector('button')`); await sleep(1000)
check('manage panel opens', (await text('.user-panel h2')) === 'Sam Rivera', await text('.user-panel h2'))
const evs = await evaluate(`[...document.querySelectorAll('.events-table tbody tr')].map(r => r.children[2].textContent)`)
check('per-user activity shows how they signed in', evs.some((t) => t.startsWith('Created account')) && evs.some((t) => t.startsWith('Signed in')) && evs.some((t) => t.includes('Wrong password')), JSON.stringify(evs))
check('activity shows device', (await text('.events-table tbody tr td:nth-child(4)'))?.includes('Chrome'), await text('.events-table tbody tr td:nth-child(4)'))
await click(byText('.segmented button', 'Failed only')); await sleep(800)
check('failed-only filter', await evaluate(`[...document.querySelectorAll('.events-table tbody tr')].every(r => r.classList.contains('failed'))`))
await click(byText('.user-actions button', 'Disable account')); await sleep(150)
await click(byText('.confirm-group button', 'Yes')); await sleep(900)
check('disable user from admin', (await text('.admin-table tr.selected'))?.includes('Disabled') && (await text('.toast span'))?.includes('disabled'), await text('.toast span'))
await click(byText('.user-actions button', 'Enable account')); await sleep(900)
check('re-enable user', !(await text('.admin-table tr.selected'))?.includes('Disabled'))

// Admin creates a one-time reset link; the user opens it and sets a new password
await click(byText('.user-actions button', 'Create password reset link')); await sleep(150)
await click(byText('.confirm-group button', 'Yes')); await sleep(900)
const resetUrl = await evaluate(`document.querySelector('.reset-link input')?.value`)
check('admin reset link uses the site address', resetUrl?.startsWith(`${BASE}/`) && /#\/reset\/[\w-]{20,}$/.test(resetUrl ?? ''), resetUrl)
await send('Page.navigate', { url: resetUrl.replace(/^https?:\/\/[^/]+/, BASE) }); await sleep(1500)
check('reset page names the account', (await text('.login-sub'))?.includes(email), await text('.login-sub'))
await fill('input[autocomplete=new-password]', 'my new password 1')
await fill('.auth-form label:nth-of-type(2) input', 'my new password 1')
await click(`document.querySelector('.auth-submit')`); await sleep(2000)
check('reset signs the user in', (await evaluate('location.hash')) === '#/overview' && (await text('.account-btn .avatar')) === 'SR', await evaluate('location.hash'))
await send('Page.navigate', { url: resetUrl.replace(/^https?:\/\/[^/]+/, BASE) }); await sleep(1500)
check('reset link works only once', (await text('.login-sub'))?.includes('expired or was already used'), await text('.login-sub'))
const relogin = await evaluate(`fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ${JSON.stringify(email)}, password: 'my new password 1' }) }).then(r => r.status)`)
check('new password works', relogin === 200, relogin)

check('no runtime errors', errors.length === 0, errors.join(' | '))
finish()
