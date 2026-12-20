// The demo: one click from the sign-in screen into a sample account, and back out again.
import { sleep, errors, send, evaluate, click, byText, fill, go, api, text, rows, gated, wait, runAxe, shot, check, finish } from './lib.mjs'

const themes = ['light', 'dark']
const setTheme = (t) => evaluate(`document.documentElement.dataset.theme = '${t}'`)
const phone = (on) => send('Emulation.setDeviceMetricsOverride', on ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })

// Sign-in screen
await go('#/admin')
check('no demo button on the admin sign-in', await gated() && !(await evaluate(`!!document.querySelector('.demo-btn')`)))
await go('#/signin')
check('demo button on the sign-in screen', (await text('.demo-btn'))?.includes('Try the demo'))
check('it says what it opens', (await text('#demo-hint'))?.includes('No sign-up'))
for (const t of themes) {
  await setTheme(t); await sleep(500)
  const v = await runAxe(); check(`axe ${t} sign-in`, v.length === 0, JSON.stringify(v))
  await shot(`demo-signin-${t}.png`)
}
// The samples next to the form
const line = (n) => click(`document.querySelectorAll('.show-lines button')[${n}]`)
check('samples take turns on their own', await wait(`document.querySelectorAll('.show-lines button')[1].getAttribute('aria-pressed') === 'true'`, 14_000))
await line(0); await sleep(500)
check('choosing one stops the rotation', !(await evaluate(`!!document.querySelector('.show-lines i')`)))
check('the chart ticks by itself', await (async () => { const was = await text('#show-follow .show-head b'); return wait(`document.querySelector('#show-follow .show-head b').textContent !== ${JSON.stringify(was)}`, 4000) })())
const shift = () => evaluate(`getComputedStyle(document.querySelector('.tape-track')).transform`)
const tape = await shift(); await sleep(400)
check('the ticker moves', (await shift()) !== tape)
const drift = () => evaluate(`[...document.querySelectorAll('.login-bg svg')].map(s => getComputedStyle(s).transform).join()`)
const was = await drift(); await sleep(400)
check('the background drifts', (await drift()) !== was)
const price = await text('#show-follow .show-head b')
await click(byText('.show-picks button', 'AAPL')); await sleep(1200)
check('picking a symbol changes the chart', (await text('#show-follow .show-head b')).startsWith('$2') && !price.startsWith('$2') && (await text('#show-follow .show-label')) === 'Apple Inc.')
const at = await evaluate(`(() => { const r = document.querySelector('#show-follow .show-plot').getBoundingClientRect(); return { x: r.x + r.width / 3, y: r.y + r.height / 2 } })()`)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at }); await sleep(150)
check('pointing at the chart reads a price', await evaluate(`!!document.querySelector('.show-dot')`))
await line(1); await sleep(600)
check('only one sample can be reached at a time', (await evaluate(`[...document.querySelectorAll('.show-scene')].filter(s => getComputedStyle(s).visibility === 'visible').length`)) === 1)
await click(`document.querySelector('.show-quiz li button')`); await sleep(300)
check('the score fills in', await evaluate(`document.querySelectorAll('.show-dots i.right, .show-dots i.wrong').length === 1`))
check('the sample question explains the answer', /Right|Not quite/.test(await text('.show-answer') ?? ''), await text('.show-answer'))
for (const t of themes) { await setTheme(t); await sleep(500); const v = await runAxe(); check(`axe ${t} sample question`, v.length === 0, JSON.stringify(v)); await shot(`login-learn-${t}.png`) }
await line(2); await sleep(600)
const shares = await text('#show-practice .show-head b')
await evaluate(`(() => { const r = document.querySelector('.show-slider input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '15'); r.dispatchEvent(new Event('input', { bubbles: true })) })()`); await sleep(300)
check('a wider stop means fewer shares', parseInt((await text('#show-practice .show-head b')).slice(4)) < parseInt(shares.slice(4)), `${shares} to ${await text('#show-practice .show-head b')}`)
for (const t of themes) { await setTheme(t); await sleep(500); const v = await runAxe(); check(`axe ${t} sample trade`, v.length === 0, JSON.stringify(v)); await shot(`login-practice-${t}.png`) }
await click(`document.querySelector('.show-play')`)
check('playing the trade out reaches the stop or the target', await wait(`/Stopped out|Target reached/.test(document.querySelector('#show-practice .show-pct').textContent)`, 8000), await text('#show-practice .show-pct'))
check('and keeps count', /^1 trade: /.test(await text('#show-practice .show-note') ?? ''), await text('#show-practice .show-note'))
for (const t of themes) { await setTheme(t); await sleep(500); const v = await runAxe(); check(`axe ${t} finished trade`, v.length === 0, JSON.stringify(v)); await shot(`login-played-${t}.png`) }
await click(`document.querySelector('.show-pause')`); await sleep(300)
const still = await drift(); await sleep(400)
check('pause stops the background', (await drift()) === still)
check('pause stops all movement', (await text('.show-pause'))?.includes('Play') && await evaluate(`!document.querySelector('.tape.live') && !document.querySelector('.show-now.live') && !document.querySelector('.show-lines i')`))
await click(byText('.login-tabs button', 'Create account')); await sleep(200)
await fill('input[autocomplete=name]', 'Sam Lee'); await fill('input[autocomplete=new-password]', 'short'); await sleep(400)
check('sign-up greets by name', (await text('.login-sub'))?.includes('Nice to meet you, Sam.'))
check('password hint counts down', (await text('#password-hint')) === '3 more characters to go.', await text('#password-hint'))
for (const t of themes) { await setTheme(t); await sleep(500); const v = await runAxe(); check(`axe ${t} sign-up`, v.length === 0, JSON.stringify(v)); await shot(`login-signup-${t}.png`) }
await click(byText('.login-tabs button', 'Sign in')); await sleep(200)
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await send('Page.reload'); await sleep(2000)
check('reduced motion: the background, ticker and chart hold still', await evaluate(`!document.querySelector('.login-bg.live') && !document.querySelector('.tape.live') && !document.querySelector('.show-now.live')`))
check('reduced motion: nothing rotates', (await text('.show-pause'))?.includes('Play') && !(await evaluate(`!!document.querySelector('.show-lines i')`)))
await send('Emulation.setEmulatedMedia', { features: [] })

await phone(true); await sleep(300)
check('sign-in fits a phone', (await evaluate('document.documentElement.scrollWidth')) <= 392)
await shot('demo-signin-phone.png', true)
await phone(false)

// Symbols and lessons left in this browser belong to its owner, not to the demo.
await evaluate(`localStorage.setItem('vantiv-watchlist', JSON.stringify([{ symbol: 'PFE', name: 'Pfizer', addedAt: new Date().toISOString() }])); localStorage.setItem('vantiv-learning-completed', JSON.stringify(['dcf']))`)
await click(`document.querySelector('.demo-btn')`)
check('one click opens the app', await wait(`!!document.querySelector('.sidebar') && location.hash === '#/overview'`, 20000))
check('demo notice shows', await wait(`document.querySelector('.demo-bar')?.textContent.includes('You’re in the demo')`))
await sleep(1500)
check('no tour or guide in the way', !(await evaluate(`!!document.querySelector('.tour') || !!document.querySelector('.guide')`)))
check('greets the demo account', (await text('.page-head h1'))?.includes('Demo Investor'), await text('.page-head h1'))
await go('#/watchlist')
check('sample watchlist only', await wait(`document.querySelectorAll('.table tbody tr').length === 7`) && !(await rows()).includes('PFE'), JSON.stringify(await rows()))
check('browser’s own lessons not copied in', !(await api('/api/progress')).body.includes('"dcf"'))
await go('#/trade')
check('positions and history', await wait(`document.querySelectorAll('.table tbody tr').length >= 3 && !document.body.textContent.includes('No positions yet')`))
await go('#/journal')
check('journal has sample trades', await wait(`document.querySelectorAll('.journal-row').length >= 8`), String(await evaluate(`document.querySelectorAll('.journal-row').length`)))

// Things a demo can't do say so
await go('#/classes')
await fill('#class-name', 'Demo class'); await click(byText('.card button', 'Create'))
check('creating a class explains itself', await wait(`document.body.textContent.includes('This isn’t available in the demo')`))
await go('#/settings')
check('settings show a demo account, without its made-up email', (await text('#account'))?.includes('Demo account') && !(await evaluate('document.body.textContent')).includes('vantiv.invalid'))
check('no password or delete forms', !(await text('#account')).includes('Change password') && !(await text('#account')).includes('Delete account'))

// Accessibility and phone width, with the notice on screen
for (const t of themes) {
  for (const hash of ['#/overview', '#/journal', '#/settings']) {
    await go(hash); await setTheme(t); await sleep(1200)
    const v = await runAxe(); check(`axe ${t} demo ${hash}`, v.length === 0, JSON.stringify(v))
  }
  await go('#/overview'); await setTheme(t); await sleep(1500); await shot(`demo-overview-${t}.png`)
}
await phone(true)
for (const hash of ['#/overview', '#/trade', '#/journal', '#/settings']) {
  await go(hash); await sleep(800)
  const wide = await evaluate('document.documentElement.scrollWidth'); check(`phone fits demo ${hash}`, wide <= 392, String(wide))
}
await go('#/overview'); await sleep(1000); await shot('demo-overview-phone.png')
await phone(false)

// Leaving
await click(byText('.demo-bar button', 'Create your own account'))
check('leads to sign-up', await wait(`document.querySelector('.login-panel h2')?.textContent === 'Create your account'`), await text('.login-panel h2'))
check('the demo session is over', (await api('/api/auth/me')).status === 401)
const email = `after-demo-${Date.now()}@example.com`
await fill('input[type=email]', email); await fill('input[autocomplete=new-password]', 'after the demo 1'); await click(`document.querySelector('.auth-submit')`)
check('a real account opens', await wait(`!!document.querySelector('.sidebar')`))
check('with no demo notice', !(await evaluate(`!!document.querySelector('.demo-bar')`)))
check('and none of the demo’s trades', JSON.parse((await api('/api/paper/journal')).body).trades.length === 0)
await go('#/watchlist')
check('the browser’s own symbols are copied to it', await wait(`[...document.querySelectorAll('.table tbody b')].some(b => b.textContent === 'PFE')`), JSON.stringify(await rows()))

// A deep link survives starting the demo, and a failure is explained
await evaluate(`fetch('/api/auth/logout', { method: 'POST' })`); await go('#/learn/fees'); await send('Page.reload'); await sleep(2000)
await evaluate(`(() => { const real = window.fetch; window.fetch = (u, o) => String(u).endsWith('/api/auth/demo') ? Promise.resolve(new Response(JSON.stringify({ detail: 'The demo is very busy right now.' }), { status: 429, headers: { 'Content-Type': 'application/json' } })) : real(u, o); window.restore = () => { window.fetch = real } })()`)
await click(`document.querySelector('.demo-btn')`)
check('a refusal is shown', await wait(`document.querySelector('.form-error')?.textContent === 'The demo is very busy right now.'`))
check('and the button works again', await evaluate(`(() => { window.restore(); return !document.querySelector('.demo-btn').disabled })()`))
await click(`document.querySelector('.demo-btn')`)
check('deep link is kept', await wait(`!!document.querySelector('.lesson-title') && location.hash === '#/learn/fees'`, 20000), await evaluate('location.hash'))

check('no runtime errors', errors.length === 0, errors.slice(0, 5).join(' | '))
finish()
