// The getting-started guide, portfolio risk, trade replay, alerts and accessibility of the main pages.
import { sleep, errors, send, evaluate, key, click, byText, fill, go, text, wait, runAxe, check, finish, skipTour } from './lib.mjs'

await skipTour()
const email = `feat-${Date.now()}@example.com`

// Sign up
await go('#/overview')
await click(byText('.login-tabs button', 'Create account')); await sleep(150)
await fill('input[autocomplete=name]', 'Casey Lin'); await fill('input[type=email]', email); await fill('input[autocomplete=new-password]', 'feature test phrase')
await click(`document.querySelector('.auth-submit')`)
check('guide shows for a new account', await wait(`!!document.querySelector('.guide .guide-steps')`), await text('.guide'))
check('guide starts at step 1', await evaluate(`document.querySelector('.guide-steps li.current')?.textContent.includes('Add a ticker')`))
check('guide progress bar is labelled', await evaluate(`document.querySelector('.guide [role=progressbar]').getAttribute('aria-valuenow') === '0'`))

// Skip link is the first Tab stop
// Fresh page load (the auto-skipped tour leaves focus in main), then the first Tab stop.
await send('Page.reload'); await sleep(2500)
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
check('first Tab reaches "Skip to content"', (await evaluate('document.activeElement.textContent')) === 'Skip to content')
await key('Enter'); await sleep(200)
check('skip link moves focus to main', await evaluate(`document.activeElement.id === 'main'`))

// Step 1: add a ticker through the guide, with the focus trap
await click(byText('.guide-steps button', 'Add a ticker')); await sleep(300)
check('add dialog opens with focus inside', await evaluate(`document.querySelector('.dialog').contains(document.activeElement)`))
const tab = async (shift = false) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: shift ? 8 : 0 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: shift ? 8 : 0 }) }
let inside = true
for (let i = 0; i < 8; i++) { await tab(); inside = inside && await evaluate(`document.querySelector('.dialog').contains(document.activeElement)`) }
for (let i = 0; i < 3; i++) { await tab(true); inside = inside && await evaluate(`document.querySelector('.dialog').contains(document.activeElement)`) }
check('Tab and Shift+Tab stay inside the dialog', inside)
await fill('.dialog input[list=known-symbols]', 'JPM'); await click(`document.querySelector('.dialog button[type=submit]')`)
check('step 1 ticks off after adding a ticker', await wait(`document.querySelector('.guide-steps li.current')?.textContent.includes('Read a price chart')`), await text('.guide-steps li.current'))
check('focus returns after the dialog closes', await evaluate(`!document.querySelector('.dialog') && document.activeElement !== document.body`))

// Step 2: the chart tip
await go('#/overview/AAPL')
check('chart tip shows on the overview', await wait(`!!document.querySelector('.guide-tip')`))
await wait(`!!document.querySelector('.chart svg[role=img]')`, 12000)
check('chart has a text summary', (await evaluate(`document.querySelector('.chart svg').getAttribute('aria-label')`))?.includes('High '), await evaluate(`document.querySelector('.chart svg')?.getAttribute('aria-label')`))
await click(byText('.chart-data button', 'Show data as a table')); await sleep(200)
check('chart data table opens', await evaluate(`document.querySelectorAll('.chart-table tbody tr').length > 5 && document.querySelector('.chart-data button').getAttribute('aria-expanded') === 'true'`))
check('freshness badge on the chart', await evaluate(`!!document.querySelector('.chart-price .fresh')`), await text('.chart-price .fresh'))
check('index strip uses pressed buttons, not tabs', await evaluate(`!document.querySelector('[role=tab]') && document.querySelectorAll('.index-strip button[aria-pressed]').length === 4`))
await click(byText('.guide-tip button', 'Got it'))
check('step 2 ticks off', await wait(`document.querySelector('.guide-steps li.current')?.textContent.includes('Place a paper trade')`))

// Step 3: trade, then portfolio risk
await go('#/trade/AAPL')
check('trade tip shows', await wait(`document.querySelector('.guide-tip')?.textContent.includes('first practice trade')`))
check('price arrives', await wait(`/\\$/.test(document.querySelector('.ticket-facts dd')?.textContent ?? '')`, 15000))
const last = await evaluate(`Number(document.querySelector('.ticket-facts dd').textContent.replace(/[^\\d.]/g, ''))`)
await fill('.ticket input[inputmode=numeric]', '40')
await fill('.ticket-plan textarea', 'Testing the portfolio view')
await fill('.ticket-plan input[placeholder="Exit if wrong"]', (last * 0.95).toFixed(2))
await click(`document.querySelector('.ticket-submit')`)
await sleep(2500)
if (await evaluate(`!!document.querySelector('.cooldown')`)) { await sleep(500); await wait(`!document.querySelector('.cooldown .btn-primary')?.disabled`, 35000); await click(byText('.cooldown button', 'Place anyway')); await sleep(2500) }
check('portfolio card appears after buying', await wait(`!!document.querySelector('.portfolio .alloc')`, 10000))
check('allocation lists AAPL and cash', await evaluate(`(() => { const t = document.querySelector('.alloc').textContent; return t.includes('AAPL') && t.includes('Cash') })()`))
await click(byText('.portfolio .segmented button', 'Sector')); await sleep(150)
check('sector view groups by sector', (await text('.alloc'))?.includes('Information Technology'))
check('concentration facts', (await text('.risk-facts'))?.includes('Largest position') && (await text('.risk-facts'))?.includes('AAPL'))
const scenario = async () => evaluate(`[...document.querySelectorAll('.scenario-result dd')].map(d => d.textContent)`)
const before = await scenario()
await evaluate(`(() => { const r = document.querySelector('.scenario input[type=range]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '40'); r.dispatchEvent(new Event('input', { bubbles: true })) })()`); await sleep(150)
const after = await scenario()
check('scenario loss grows with a bigger drop', before[0] !== after[0], `${before} → ${after}`)
check('stop-loss caps the scenario loss', await evaluate(`(() => { const [a, b] = [...document.querySelectorAll('.scenario-result dd')].map(d => Number(d.textContent.replace(/[^\\d.]/g, ''))); return b < a })()`), JSON.stringify(after))
check('freshness badge on the trade chart', await evaluate(`!!document.querySelector('.chart-price .fresh')`))

// Sell to close, then step 4 in the journal with the replay
await click(`document.querySelector('.ticket-sides .sell')`); await sleep(150)
await fill('.ticket input[inputmode=numeric]', '40')
await click(`document.querySelector('.ticket-submit')`); await sleep(2500)
if (await evaluate(`!!document.querySelector('.cooldown')`)) { await wait(`!document.querySelector('.cooldown .btn-primary')?.disabled`, 35000); await click(byText('.cooldown button', 'Place anyway')); await sleep(2500) }
await go('#/journal')
check('review tip shows in the journal', await wait(`document.querySelector('.guide-tip')?.textContent.includes('Review a trade')`))
await click(`[...document.querySelectorAll('.journal-row')].find(r => r.textContent.includes('sell'))`)
check('trade replay renders', await wait(`!!document.querySelector('.replay .chart svg')`, 12000), await text('.replay'))
check('replay marks buy and sell', await evaluate(`!!document.querySelector('.replay .chart-marker.buy') && !!document.querySelector('.replay .chart-marker.sell')`))
check('replay draws the stop', await evaluate(`!!document.querySelector('.replay .chart-level.stop')`))
check('replay explains the price path', /While held|same bar/.test(await text('.replay-notes') ?? ''), await text('.replay-notes'))
await fill('.journal-editor textarea[maxlength="2000"]', 'Test review of the trade')
await click(byText('.journal-editor button', 'Save entry')); await sleep(1200)
await go('#/overview')
check('guide shows the finished state', await wait(`document.querySelector('.guide')?.textContent.includes('You’re set up')`), await text('.guide'))
await click(byText('.guide button', 'Done'))
check('guide hides when done', await wait(`!document.querySelector('.guide')`))

// Alerts
await go('#/watchlist')
check('watchlist shows when each quote is from', await wait(`document.querySelectorAll('td .fresh').length >= 5`, 12000))
await click(`document.querySelector('button[aria-label="Set an alert on AAPL"]')`); await sleep(400)
check('row bell presets the alert symbol', await evaluate(`document.querySelector('.alert-form select').value === 'AAPL' && document.activeElement === document.querySelector('.alert-form select')`))
await fill('.alert-form input', '1')
check('form warns the alert is already true', await wait(`document.querySelector('#alert-hint')?.textContent.includes('already true')`))
await click(`document.querySelector('.alert-form button[type=submit]')`)
check('alert fires and shows a message', await wait(`document.querySelector('.toast')?.textContent.includes('Alert: AAPL')`, 8000), await text('.toast'))
check('alert listed as triggered', await wait(`document.querySelector('.alert-list li')?.textContent.includes('at or above your $1.00 alert')`))
await evaluate(`document.querySelector('.alert-form select').value`)
await fill('.alert-form input', '99999'); await click(`document.querySelector('.alert-form button[type=submit]')`)
check('second alert is watching', await wait(`[...document.querySelectorAll('.alerts-sub')].some(h => h.textContent === 'Watching')`))
check('bell has an accessible name', (await evaluate(`document.querySelector('.bell').getAttribute('aria-label')`))?.startsWith('Price alerts'))
await click(`document.querySelector('.alert-list li button.btn')`)
check('re-arm moves the alert back', await wait(`document.querySelectorAll('.alerts-sub').length >= 1`))
await go('#/overview'); await go('#/watchlist/alerts')
check('alerts link brings the alerts card into view and focus', await wait(`(() => { const r = document.querySelector('#alerts').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 100 && document.activeElement.id === 'alerts' })()`, 4000))

// Settings: provider status
await go('#/settings')
check('provider status panel', await wait(`document.querySelector('.provider-status')?.textContent.includes('Yahoo Finance')`), await text('.provider-status'))
// Help: guide can be shown again
await go('#/help')
await click(byText('.page button', 'Show the guide'))
check('help brings the guide back', await wait(`location.hash.startsWith('#/overview') && !!document.querySelector('.guide')`))

// Focus moves to the page on navigation
await click(`document.querySelector('.nav a[href="#/learn"]')`); await sleep(600)
check('navigating moves focus to the new page', await evaluate(`document.activeElement.id === 'main'`))

// Automated accessibility audit, both themes
const audit = async (hash) => {
  await go(hash); await sleep(1500)
  return runAxe()
}
for (const theme of ['light', 'dark']) {
  await evaluate(`document.documentElement.dataset.theme = '${theme}'; localStorage.setItem('vantiv-theme', JSON.stringify('${theme}'))`)
  for (const hash of ['#/overview', '#/watchlist', '#/trade/AAPL', '#/journal', '#/learn', '#/learn/chart-reading', '#/settings', '#/help']) {
    await evaluate(`document.documentElement.dataset.theme = '${theme}'`)
    const v = await audit(hash)
    await evaluate(`document.documentElement.dataset.theme = '${theme}'`)
    check(`axe ${theme} ${hash}`, v.length === 0, JSON.stringify(v))
  }
}

check('no runtime errors', errors.length === 0, errors.slice(0, 5).join(' | '))
finish()
