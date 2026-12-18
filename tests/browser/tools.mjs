// Glossary, quiz review, research, market replay, options practice, the goal planner and classes.
import { sleep, errors, send, evaluate, key, type, click, byText, fill, go, api, text, wait, visit, audit, check, finish, skipTour } from './lib.mjs'

await skipTour()
const email = `b4-${Date.now()}@example.com`

await go('#/overview')
const signup = async (name, mail) => {
  await go('#/overview')
  await click(byText('.login-tabs button', 'Create account')); await sleep(150)
  await fill('input[autocomplete=name]', name); await fill('input[type=email]', mail); await fill('input[autocomplete=new-password]', 'batch four phrase')
  await click(`document.querySelector('.auth-submit')`)
  return wait(`!!document.querySelector('.sidebar')`)
}
const signout = async () => { await evaluate(`fetch('/api/auth/logout', { method: 'POST' })`); await go('#/overview'); await send('Page.reload'); await sleep(2000) }
// React ignores plain value changes; use the native setter and fire an input event.
const setValue = (sel, v) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(String(v))}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true })()`)
let v, r

check('teacher signed up', await signup('Pat Teacher', email))
await api('/api/progress/settings', 'PATCH', { guide: 'dismissed' }).catch(() => null)

// Navigation
await go('#/overview')
check('tools nav lists five tools', (await evaluate(`[...document.querySelectorAll('.nav-tools a')].map(a => a.getAttribute('href')).join(',')`)) === '#/research,#/replay,#/options,#/planner,#/classes')
check('tools nav is labelled', (await text('#nav-tools-title')) === 'Tools')
await click(`document.querySelector('a[href="#/planner"]')`); await sleep(600)
check('tab title for planner', (await evaluate('document.title')).startsWith('Goal planner'))

// PWA files
r = await api('/manifest.webmanifest'); check('manifest served', r.status === 200 && JSON.parse(r.body).name === 'VANTIV', String(r.status))
r = await api('/sw.js'); check('service worker served', r.status === 200 && r.body.includes("addEventListener('push'"), String(r.status))
r = await api('/icons/icon-192.png'); check('icon served', r.status === 200)
check('manifest linked', await evaluate(`!!document.querySelector('link[rel=manifest]')`))

// Glossary
await visit('#/glossary/pe'); await sleep(800)
check('glossary focuses the linked term', await evaluate(`document.activeElement?.id === 'term-pe' && document.activeElement.classList.contains('focused')`), await evaluate('document.activeElement?.id'))
await fill('.glossary-search input', 'theta'); await sleep(300)
check('glossary search filters', (await evaluate(`document.querySelectorAll('.glossary-group dl > div').length`)) === 1 && (await text('.glossary-group dt')).startsWith('Theta'))
check('glossary result announced', (await text('.glossary p[aria-live]')).includes('1 term matches'))

// Hover definitions in a lesson
await visit('#/learn/etf-basics'); await sleep(800)
const termCount = await evaluate(`document.querySelectorAll('.lesson-body .term-word, article .term-word, .term-word').length`)
check('lesson links glossary terms', termCount > 0, String(termCount))
await evaluate(`document.querySelector('.term-word').focus()`); await sleep(200)
check('term tooltip opens on focus', await evaluate(`document.querySelector('.term-tip.open')?.getAttribute('role') === 'tooltip'`))
check('term tooltip linked for screen readers', await evaluate(`(() => { const b = document.querySelector('.term-word'); return document.getElementById(b.getAttribute('aria-describedby'))?.classList.contains('term-tip') })()`))
await key('Escape'); await sleep(150)
check('Escape closes the tooltip', !(await evaluate(`!!document.querySelector('.term-tip.open')`)))

// Quiz review: queue two real questions, then practise them early
await evaluate(`import('/src/lib/review.ts').then(async (m) => { const { quizBank } = await import('/src/content.ts'); const lesson = Object.keys(quizBank)[0]; await m.recordMissed(quizBank[lesson].slice(0, 2)); return true })`).catch((e) => console.log('queue error', e.message))
r = await api('/api/review'); const rev = JSON.parse(r.body)
check('missed questions queued', rev.counts.learning === 2 && rev.counts.due === 0, r.body.slice(0, 200))
await visit('#/learn/review'); await sleep(1000)
check('review page shows nothing due', (await text('.review-counts'))?.includes('0 due'), await text('.review-counts'))
const early = await evaluate(`!!${byText('button', 'Practise the next ones early')}`)
check('practise early offered', early)
if (early) {
  await click(byText('button', 'Practise the next ones early')); await sleep(600)
  check('review question shown', await wait(`!!document.querySelector('.review-quiz')`))
  await click(`document.querySelector('.review-quiz .quiz-option')`); await sleep(800)
  check('review answer gives feedback', await wait(`!!document.querySelector('.review-quiz .quiz-feedback')`))
}
v = await audit('#/learn/review'); check('axe review', v.length === 0, JSON.stringify(v))

// Research
await visit('#/research/AAPL')
check('fundamentals load', await wait(`document.querySelector('#numbers-title')?.textContent === 'Key numbers'`, 20000), await text('.research-head h2'))
check('valuation numbers shown', await evaluate(`[...document.querySelectorAll('.research-groups dt')].some(d => d.textContent.includes('P/E'))`))
await wait(`!!document.querySelector('#rq-business')`)
await fill('#rq-business', 'Phones, computers and services'); await sleep(100)
await click(byText('.radio-row label', 'Watch for a better price')); await sleep(100)
await click(byText('.research-checklist button', 'Save notes'))
check('research notes saved', await wait(`document.querySelector('.research-checklist [role=status]')?.textContent === 'Saved.'`))
r = await api('/api/research/AAPL'); const note = JSON.parse(r.body)
check('notes stored on the server', note.answers.business === 'Phones, computers and services' && note.verdict === 'watch', r.body.slice(0, 200))
await visit('#/research'); await sleep(800)
check('researched ticker listed', await evaluate(`[...document.querySelectorAll('.pick-list .chip-btn')].some(b => b.textContent.startsWith('AAPL'))`))
await visit('#/trade/AAPL'); await sleep(800)
check('trade page links to research', await evaluate(`!!document.querySelector('a[href="#/research/AAPL"]') && !!document.querySelector('a[href="#/options/AAPL"]')`))

// Market replay
await visit('#/replay'); await sleep(800)
check('replay start form', await wait(`!!document.querySelector('.replay-start')`))
await click(byText('.replay-form button', 'Start replay'))
check('blind replay started', await wait(`document.querySelector('.replay-head h2')?.textContent.includes('Mystery stock')`, 25000), await text('.replay-head'))
const day1 = await text('.replay-head p')
await click(byText('.replay-steps button', 'Next day')); await sleep(1200)
check('next day advances', (await text('.replay-head p')) !== day1 && (await text('.replay-head p')).includes('day 2'), await text('.replay-head p'))
await click(byText('.replay-ticket button', 'Max buy')); await sleep(100)
await click(byText('.replay-ticket button', 'Buy')); await sleep(1500)
check('replay buy recorded', await evaluate(`[...document.querySelectorAll('.replay-trades li')].length === 1`))
v = await audit('#/replay'); check('axe replay active', v.length === 0, JSON.stringify(v))
await click(byText('.replay-steps button', '+5')); await sleep(1500)
await click(byText('button', 'Finish now')); await sleep(2000)
check('replay result shown', await wait(`!!document.querySelector('.replay-verdict')`), await text('.replay-result'))
check('ticker revealed after blind replay', !(await text('.replay-result h2'))?.includes('Mystery'), await text('.replay-result h2'))
v = await audit('#/replay'); check('axe replay finished', v.length === 0, JSON.stringify(v))

// Options
await visit('#/options/AAPL')
check('option chain loads', await wait(`document.querySelectorAll('.chain tbody tr').length >= 10`, 20000), await text('.card .form-error'))
check('estimated prices labelled', (await text('p.notice'))?.includes('Estimated prices'))
await click(`document.querySelector('.chain tr.atm .chain-btn')`); await sleep(500)
check('contract card with payoff chart', await wait(`!!document.querySelector('.contract-card svg[role=img]')`))
check('greeks explained', await evaluate(`document.querySelectorAll('.greeks > div').length === 4`))
const before = JSON.parse((await api('/api/options')).body).account.cash
await click(byText('.contract-card button', 'Buy 1 contract'))
check('option bought', await wait(`document.querySelectorAll('#opt-pos-title ~ .table-scroll tbody tr').length === 1`), await text('.contract-card .form-error'))
const after = JSON.parse((await api('/api/options')).body).account.cash
check('cash reduced by the cost', after < before, `${before} -> ${after}`)
v = await audit('#/options/AAPL', `document.querySelector('.chain tr.atm .chain-btn')?.click()`); check('axe options', v.length === 0, JSON.stringify(v))
await click(byText('#opt-pos-title ~ .table-scroll button', 'Sell')); await sleep(200)
await click(byText('#opt-pos-title ~ .table-scroll button', 'Sell at')); await sleep(1500)
check('option sold', await wait(`document.querySelectorAll('#opt-pos-title ~ .table-scroll tbody tr').length === 0`))
check('history lists both orders', await evaluate(`document.querySelectorAll('#opt-hist-title ~ .table-scroll tbody tr').length === 2`))

// Planner
await visit('#/planner'); await sleep(800)
const mid1 = await text('.tile b')
check('planner shows an outcome', /\$/.test(mid1 ?? ''), mid1)
await setValue('.range-field input[type=range]', 10); await sleep(800)
const mid2 = await text('.tile b')
check('fewer years changes the outcome', mid2 !== mid1, `${mid1} -> ${mid2}`)
check('years saved locally', JSON.parse(await evaluate(`localStorage.getItem('vantiv-planner')`)).years === 10)
check('fee cost explained', (await text('.plan-insights'))?.includes('Fees cost about'))
await click(byText('.xy-wrap button', 'Show data as a table')); await sleep(200)
check('planner table has a row per year', (await evaluate(`document.querySelectorAll('.xy-wrap .chart-table tbody tr').length`)) === 11)
await evaluate(`document.querySelector('.xy-wrap svg').focus()`); await key('End'); await sleep(200)
check('keyboard crosshair shows a tooltip', (await text('.xy-tip b')) === 'Year 10', await text('.xy-tip b'))
v = await audit('#/planner'); check('axe planner', v.length === 0, JSON.stringify(v))

// Settings: notifications card (no VAPID keys locally)
await visit('#/settings'); await sleep(1000)
check('notifications card explains it is off', (await text('#notif-title + p'))?.includes('Not available yet'), await text('#notif-title + p'))

// Classes: teacher creates a class and an assignment
await visit('#/classes'); await sleep(800)
await fill('#class-name', 'Period 3 Finance')
await click(byText('.card button', 'Create'))
check('class created and opened', await wait(`document.querySelector('.page-head h1')?.textContent === 'Period 3 Finance'`))
const code = (await text('.join-code')).replace('-', '')
check('join code shown', /^[A-Z2-9]{8}$/.test(code), code)
await setValue('.assign-form select', 'lesson'); await sleep(100)
await setValue('.assign-form select:nth-of-type(1)', 'lesson')
await evaluate(`(() => { const s = document.querySelectorAll('.assign-form select')[1]; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'stock-basics'); s.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
await click(byText('.assign-form button', 'Add'))
check('assignment added', await wait(`document.querySelector('#assign-title') && document.querySelectorAll('.assignment-list li').length === 1`))
v = await audit(`#/classes/${(await evaluate('location.hash')).split('/')[2]}`); check('axe class teacher (empty)', v.length === 0, JSON.stringify(v))
const classHash = await evaluate('location.hash')

// Student joins
await signout()
check('student signed up', await signup('Sam Student', `b4s-${Date.now()}@example.com`))
await visit('#/classes'); await sleep(800)
await fill('#join-code', code.slice(0, 4).toLowerCase() + '-' + code.slice(4))
await click(byText('.card button', 'Join'))
check('student joined', await wait(`[...document.querySelectorAll('.card h2')].some(h => h.textContent === 'Period 3 Finance')`), await text('#join-error'))
check('student sees the assignment as not started', await evaluate(`document.querySelector('.assignment-list .status-pill')?.textContent.includes('Not started')`))
check('privacy note shown', (await text('#join-note'))?.includes('won’t see your email'))
r = await api('/api/progress/lessons/stock-basics', 'PUT'); check('student completes the lesson', r.status === 204, String(r.status))
v = await audit('#/classes'); check('axe classes student', v.length === 0, JSON.stringify(v))
r = await api(classHash.replace('#/classes/', '/api/classes/'))
check('student gets the student view only', JSON.parse(r.body).role === 'student' && !('roster' in JSON.parse(r.body)), r.body.slice(0, 120))

// Teacher sees the roster, without email
await signout()
await go('#/overview')
await fill('input[type=email]', email); await fill('input[type=password]', 'batch four phrase'); await click(`document.querySelector('.auth-submit')`)
check('teacher signed back in', await wait(`!!document.querySelector('.sidebar')`))
await visit(classHash); await sleep(1200)
check('roster lists the student by name', await evaluate(`document.querySelector('.roster tbody th')?.textContent === 'Sam Student'`), await text('.roster tbody'))
check('assignment counted as done', (await text('.assignment-list .status-pill')) === '1/1 done', await text('.assignment-list .status-pill'))
check('roster has no email', !(await text('.roster'))?.includes('@'))
v = await audit(classHash); check('axe class teacher (roster)', v.length === 0, JSON.stringify(v))

check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '))
finish()
